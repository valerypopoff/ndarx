// Statistical functions: std, var, cumsum, cumprod, median
//
// Implements NumPy-compatible statistical operations.

use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};
use crate::ndarray::NdArray;
use crate::pool;
use crate::shape::{
    allocation_error, checked_byte_offset, checked_nbytes, checked_shape_size,
    try_vec_with_capacity,
};

/// Compute variance of all elements.
///
/// `ddof` is degrees of freedom correction (0 = population, 1 = sample).
/// Matches NumPy: var = mean((x - mean(x))^2) with ddof correction.
pub fn var_all(a: &NdArray, ddof: usize) -> NdarxResult<f64> {
    let size = a.size();
    if size == 0 {
        return Err(NdarxError::ValueError(
            "cannot compute variance of empty array".to_string(),
        ));
    }
    if ddof >= size {
        return Ok(f64::NAN);
    }

    // Contiguous fast path: avoid per-element unflatten_index allocation
    if let Some(result) = var_all_contiguous(a, ddof) {
        return Ok(result);
    }

    // Non-contiguous/general fallback: single-pass Welford.
    var_all_welford(a, ddof)
}

fn var_all_welford(a: &NdArray, ddof: usize) -> NdarxResult<f64> {
    let size = a.size();
    if size == 0 {
        return Err(NdarxError::ValueError(
            "cannot compute variance of empty array".to_string(),
        ));
    }
    if ddof >= size {
        return Ok(f64::NAN);
    }

    let mut mean = 0.0;
    let mut m2 = 0.0;
    for i in 0..size {
        let x = read_element_f64(a, i)?;
        let n = (i + 1) as f64;
        let delta = x - mean;
        mean += delta / n;
        let delta2 = x - mean;
        m2 += delta * delta2;
    }

    Ok(m2 / (size - ddof) as f64)
}

/// Fast contiguous variance: two-pass (mean then sum-of-squares) on typed slices.
fn var_all_contiguous(a: &NdArray, ddof: usize) -> Option<f64> {
    let size = a.size();
    match a.dtype() {
        DType::Float64 => contiguous_typed_slice::<f64>(a).map(|slice| {
            let mean = slice.iter().sum::<f64>() / size as f64;
            let mut sum_sq = 0.0;
            for &v in &slice {
                let d = v - mean;
                sum_sq += d * d;
            }
            sum_sq / (size - ddof) as f64
        }),
        DType::Float32 => contiguous_typed_slice::<f32>(a).map(|slice| {
            let mean = slice.iter().map(|&v| v as f64).sum::<f64>() / size as f64;
            let mut sum_sq = 0.0;
            for &v in &slice {
                let d = v as f64 - mean;
                sum_sq += d * d;
            }
            sum_sq / (size - ddof) as f64
        }),
        DType::Int32 => contiguous_typed_slice::<i32>(a).map(|slice| {
            let mean = slice.iter().map(|&v| v as f64).sum::<f64>() / size as f64;
            let mut sum_sq = 0.0;
            for &v in &slice {
                let d = v as f64 - mean;
                sum_sq += d * d;
            }
            sum_sq / (size - ddof) as f64
        }),
        _ => None,
    }
}

trait NdArrayElement: bytemuck::Pod {
    const DTYPE: DType;
}

impl NdArrayElement for f64 {
    const DTYPE: DType = DType::Float64;
}

impl NdArrayElement for f32 {
    const DTYPE: DType = DType::Float32;
}

impl NdArrayElement for i32 {
    const DTYPE: DType = DType::Int32;
}

impl NdArrayElement for i64 {
    const DTYPE: DType = DType::Int64;
}

/// Element types whose cumulative semantics must be preserved when a layout
/// cannot use the contiguous typed-slice path.
///
/// Reading native-endian bytes directly avoids routing fixed-width integers
/// through `f64`, and keeps Float32 rounding at each cumulative step.
trait TypedCumulativeElement: NdArrayElement + Copy {
    fn read_native(bytes: &[u8]) -> Option<Self>;
}

impl TypedCumulativeElement for f64 {
    fn read_native(bytes: &[u8]) -> Option<Self> {
        Some(Self::from_ne_bytes(bytes.try_into().ok()?))
    }
}

impl TypedCumulativeElement for f32 {
    fn read_native(bytes: &[u8]) -> Option<Self> {
        Some(Self::from_ne_bytes(bytes.try_into().ok()?))
    }
}

impl TypedCumulativeElement for i32 {
    fn read_native(bytes: &[u8]) -> Option<Self> {
        Some(Self::from_ne_bytes(bytes.try_into().ok()?))
    }
}

impl TypedCumulativeElement for i64 {
    fn read_native(bytes: &[u8]) -> Option<Self> {
        Some(Self::from_ne_bytes(bytes.try_into().ok()?))
    }
}

#[inline]
fn contiguous_typed_slice<T: NdArrayElement>(a: &NdArray) -> Option<Vec<T>> {
    if a.dtype() != T::DTYPE || !a.is_c_contiguous() {
        return None;
    }
    let buffer = a.read_buffer();
    let nbytes = a.size().checked_mul(std::mem::size_of::<T>())?;
    let end = a.offset().checked_add(nbytes)?;
    let logical_bytes = buffer.get(a.offset()..end)?;
    bytemuck::try_cast_slice(logical_bytes)
        .ok()
        .map(<[T]>::to_vec)
}

fn build_c_contiguous_array(
    shape: &[usize],
    dtype: DType,
    out_buffer: Vec<u8>,
) -> NdarxResult<NdArray> {
    NdArray::try_from_contiguous_output(out_buffer, shape.to_vec(), dtype)
}

fn read_typed_cumulative_element<T: TypedCumulativeElement>(
    bytes: &[u8],
    offset: usize,
    context: &str,
) -> NdarxResult<T> {
    let itemsize = std::mem::size_of::<T>();
    let end = offset.checked_add(itemsize).ok_or_else(|| {
        NdarxError::ValueError(format!("{context}: cumulative byte span overflow"))
    })?;
    let encoded = bytes.get(offset..end).ok_or_else(|| {
        NdarxError::InternalError(format!(
            "{context}: cumulative byte span is outside the backing storage"
        ))
    })?;
    T::read_native(encoded).ok_or_else(|| {
        NdarxError::InternalError(format!(
            "{context}: cumulative element has an invalid byte width"
        ))
    })
}

/// Typed cumulative fallback for layouts that cannot be borrowed as one
/// contiguous slice.
///
/// The complete source allocation is locked once. Input elements are decoded
/// at their logical strided offsets, while output bytes are appended in C
/// order. Axis operations read the already-written typed predecessor instead
/// of staging the result through `f64`.
fn cumulative_strided_typed<T, F>(
    a: &NdArray,
    axis: Option<usize>,
    initial: T,
    combine: F,
    context: &'static str,
) -> NdarxResult<NdArray>
where
    T: TypedCumulativeElement,
    F: Fn(T, T) -> T,
{
    debug_assert_eq!(a.dtype(), T::DTYPE);

    let size = a.size();
    let output_shape = match axis {
        Some(_) => a.shape().to_vec(),
        None => vec![size],
    };
    let itemsize = std::mem::size_of::<T>();
    let nbytes = checked_nbytes(&output_shape, itemsize, context)?;
    let mut output =
        pool::try_take_buffer(nbytes).map_err(|error| allocation_error(context, nbytes, error))?;
    let axis_layout = match axis {
        Some(axis) => Some((axis, checked_shape_size(&a.shape()[axis + 1..], context)?)),
        None => None,
    };
    let source = a.read_buffer();
    let mut indices = vec![0usize; a.ndim()];
    let mut flat_accumulator = initial;

    for flat_index in 0..size {
        // `indices` is generated from `a.shape()` below and is therefore
        // already bounds-checked by construction.
        let source_offset = checked_byte_offset(a.strides_bytes(), a.offset(), &indices, context)?;
        let value = read_typed_cumulative_element::<T>(&source, source_offset, context)?;
        let accumulator = match axis_layout {
            Some((axis, stride)) => {
                let previous = if indices[axis] == 0 {
                    initial
                } else {
                    let previous_index = flat_index.checked_sub(stride).ok_or_else(|| {
                        NdarxError::InternalError(format!(
                            "{context}: cumulative predecessor index underflow"
                        ))
                    })?;
                    let previous_offset =
                        previous_index.checked_mul(itemsize).ok_or_else(|| {
                            NdarxError::ValueError(format!(
                                "{context}: cumulative predecessor byte offset overflow"
                            ))
                        })?;
                    read_typed_cumulative_element::<T>(&output, previous_offset, context)?
                };
                combine(previous, value)
            }
            None => {
                flat_accumulator = combine(flat_accumulator, value);
                flat_accumulator
            }
        };
        output.extend_from_slice(bytemuck::bytes_of(&accumulator));

        for dimension in (0..indices.len()).rev() {
            indices[dimension] += 1;
            if indices[dimension] < a.shape()[dimension] {
                break;
            }
            indices[dimension] = 0;
        }
    }

    debug_assert_eq!(output.len(), nbytes);
    build_c_contiguous_array(&output_shape, a.dtype(), output)
}

fn cumulative_flat_contiguous<T, F>(
    a: &NdArray,
    initial: T,
    combine: F,
    context: &'static str,
) -> NdarxResult<Option<NdArray>>
where
    T: NdArrayElement + Copy,
    F: Fn(T, T) -> T,
{
    if a.dtype() != T::DTYPE || !a.is_c_contiguous() {
        return Ok(None);
    }

    let shape = [a.size()];
    let nbytes = checked_nbytes(&shape, std::mem::size_of::<T>(), context)?;
    if nbytes == 0 {
        return Ok(Some(build_c_contiguous_array(
            &shape,
            a.dtype(),
            Vec::new(),
        )?));
    }

    let mut output =
        pool::try_take_buffer(nbytes).map_err(|error| allocation_error(context, nbytes, error))?;
    let source = a.read_buffer();
    let end = a
        .offset()
        .checked_add(nbytes)
        .ok_or_else(|| NdarxError::ValueError(format!("{context}: source byte span overflow")))?;
    let Some(source_bytes) = source.get(a.offset()..end) else {
        return Ok(None);
    };
    let Ok(values) = bytemuck::try_cast_slice::<u8, T>(source_bytes) else {
        return Ok(None);
    };

    let mut acc = initial;
    for (index, &value) in values.iter().enumerate() {
        acc = combine(acc, value);
        let bytes = bytemuck::bytes_of(&acc);
        let byte_offset = index * std::mem::size_of::<T>();
        // SAFETY: `output` has at least `nbytes` capacity, and each iteration
        // initializes exactly one disjoint element-sized region.
        unsafe {
            std::ptr::copy_nonoverlapping(
                bytes.as_ptr(),
                output.as_mut_ptr().add(byte_offset),
                bytes.len(),
            );
        }
    }
    // SAFETY: the loop above initialized every byte in the logical output.
    unsafe {
        output.set_len(nbytes);
    }

    Ok(Some(build_c_contiguous_array(&shape, a.dtype(), output)?))
}

fn cumulative_axis_contiguous<T, F>(
    a: &NdArray,
    axis: usize,
    initial: T,
    combine: F,
    context: &'static str,
) -> NdarxResult<Option<NdArray>>
where
    T: NdArrayElement + Copy,
    F: Fn(T, T) -> T,
{
    if a.dtype() != T::DTYPE || !a.is_c_contiguous() {
        return Ok(None);
    }

    let shape = a.shape();
    let axis_len = shape[axis];
    let inner = checked_shape_size(&shape[axis + 1..], context)?;
    let outer = checked_shape_size(&shape[..axis], context)?;
    let nbytes = checked_nbytes(shape, std::mem::size_of::<T>(), context)?;
    if nbytes == 0 {
        return Ok(Some(build_c_contiguous_array(
            shape,
            a.dtype(),
            Vec::new(),
        )?));
    }

    let mut output =
        pool::try_take_buffer(nbytes).map_err(|error| allocation_error(context, nbytes, error))?;
    let source = a.read_buffer();
    let end = a
        .offset()
        .checked_add(nbytes)
        .ok_or_else(|| NdarxError::ValueError(format!("{context}: source byte span overflow")))?;
    let Some(source_bytes) = source.get(a.offset()..end) else {
        return Ok(None);
    };
    let Ok(values) = bytemuck::try_cast_slice::<u8, T>(source_bytes) else {
        return Ok(None);
    };

    let itemsize = std::mem::size_of::<T>();
    let mut written = 0usize;
    for outer_index in 0..outer {
        for inner_index in 0..inner {
            let mut acc = initial;
            let mut index = outer_index * axis_len * inner + inner_index;
            for _ in 0..axis_len {
                acc = combine(acc, values[index]);
                let bytes = bytemuck::bytes_of(&acc);
                let byte_offset = index * itemsize;
                // SAFETY: each logical output index is visited exactly once;
                // the checked output allocation covers every written byte.
                unsafe {
                    std::ptr::copy_nonoverlapping(
                        bytes.as_ptr(),
                        output.as_mut_ptr().add(byte_offset),
                        bytes.len(),
                    );
                }
                written += 1;
                index += inner;
            }
        }
    }
    debug_assert_eq!(written, values.len());
    // SAFETY: the nested loops initialized every element exactly once.
    unsafe {
        output.set_len(nbytes);
    }

    Ok(Some(build_c_contiguous_array(shape, a.dtype(), output)?))
}

fn cumsum_flat_contiguous(a: &NdArray) -> NdarxResult<Option<NdArray>> {
    match a.dtype() {
        DType::Float64 => cumulative_flat_contiguous(a, 0.0f64, |x, y| x + y, "cumsum"),
        DType::Float32 => cumulative_flat_contiguous(a, 0.0f32, |x, y| x + y, "cumsum"),
        DType::Int32 => cumulative_flat_contiguous(a, 0i32, i32::wrapping_add, "cumsum"),
        DType::Int64 => cumulative_flat_contiguous(a, 0i64, i64::wrapping_add, "cumsum"),
        _ => Ok(None),
    }
}

fn cumprod_flat_contiguous(a: &NdArray) -> NdarxResult<Option<NdArray>> {
    match a.dtype() {
        DType::Float64 => cumulative_flat_contiguous(a, 1.0f64, |x, y| x * y, "cumprod"),
        DType::Float32 => cumulative_flat_contiguous(a, 1.0f32, |x, y| x * y, "cumprod"),
        DType::Int32 => cumulative_flat_contiguous(a, 1i32, i32::wrapping_mul, "cumprod"),
        DType::Int64 => cumulative_flat_contiguous(a, 1i64, i64::wrapping_mul, "cumprod"),
        _ => Ok(None),
    }
}

fn cumsum_axis_contiguous(a: &NdArray, axis: usize) -> NdarxResult<Option<NdArray>> {
    match a.dtype() {
        DType::Float64 => cumulative_axis_contiguous(a, axis, 0.0f64, |x, y| x + y, "cumsum"),
        DType::Float32 => cumulative_axis_contiguous(a, axis, 0.0f32, |x, y| x + y, "cumsum"),
        DType::Int32 => cumulative_axis_contiguous(a, axis, 0i32, i32::wrapping_add, "cumsum"),
        DType::Int64 => cumulative_axis_contiguous(a, axis, 0i64, i64::wrapping_add, "cumsum"),
        _ => Ok(None),
    }
}

fn cumprod_axis_contiguous(a: &NdArray, axis: usize) -> NdarxResult<Option<NdArray>> {
    match a.dtype() {
        DType::Float64 => cumulative_axis_contiguous(a, axis, 1.0f64, |x, y| x * y, "cumprod"),
        DType::Float32 => cumulative_axis_contiguous(a, axis, 1.0f32, |x, y| x * y, "cumprod"),
        DType::Int32 => cumulative_axis_contiguous(a, axis, 1i32, i32::wrapping_mul, "cumprod"),
        DType::Int64 => cumulative_axis_contiguous(a, axis, 1i64, i64::wrapping_mul, "cumprod"),
        _ => Ok(None),
    }
}

fn with_ordered_cumulative_buffers<R>(
    input: &NdArray,
    output: &NdArray,
    operation: impl FnOnce(&[u8], &mut [u8]) -> R,
) -> R {
    debug_assert!(!input.shares_storage(output));

    if input.storage_id() < output.storage_id() {
        let input_buffer = input.read_buffer();
        let mut output_buffer = output.write_buffer();
        operation(&input_buffer, &mut output_buffer)
    } else {
        let mut output_buffer = output.write_buffer();
        let input_buffer = input.read_buffer();
        operation(&input_buffer, &mut output_buffer)
    }
}

fn cumulative_into_contiguous<T, F>(
    input: &NdArray,
    output: &NdArray,
    axis: Option<usize>,
    initial: T,
    combine: F,
    context: &'static str,
) -> NdarxResult<bool>
where
    T: NdArrayElement + Copy,
    F: Fn(T, T) -> T,
{
    let shape_matches = match axis {
        None => output.shape() == [input.size()],
        Some(_) => output.shape() == input.shape(),
    };
    if input.dtype() != T::DTYPE
        || output.dtype() != T::DTYPE
        || !shape_matches
        || !input.is_c_contiguous()
        || !output.is_c_contiguous()
        || !output.is_writeable()
        || input.shares_storage(output)
    {
        return Ok(false);
    }

    let axis_layout = match axis {
        Some(axis) => Some((
            input.shape()[axis],
            checked_shape_size(&input.shape()[axis + 1..], context)?,
            checked_shape_size(&input.shape()[..axis], context)?,
        )),
        None => None,
    };
    let itemsize = std::mem::size_of::<T>();
    let nbytes = checked_nbytes(output.shape(), itemsize, context)?;
    if nbytes == 0 {
        return Ok(true);
    }

    let input_end = input
        .offset()
        .checked_add(nbytes)
        .ok_or_else(|| NdarxError::ValueError(format!("{context}: input byte span overflow")))?;
    let output_end = output
        .offset()
        .checked_add(nbytes)
        .ok_or_else(|| NdarxError::ValueError(format!("{context}: output byte span overflow")))?;

    Ok(with_ordered_cumulative_buffers(
        input,
        output,
        |input_buffer, output_buffer| {
            let Some(input_bytes) = input_buffer.get(input.offset()..input_end) else {
                return false;
            };
            let Ok(values) = bytemuck::try_cast_slice::<u8, T>(input_bytes) else {
                return false;
            };
            let Some(output_bytes) = output_buffer.get_mut(output.offset()..output_end) else {
                return false;
            };
            if values.len() != input.size() || output_bytes.len() != nbytes {
                return false;
            }

            match axis_layout {
                None => {
                    let mut acc = initial;
                    for (&value, destination) in
                        values.iter().zip(output_bytes.chunks_exact_mut(itemsize))
                    {
                        acc = combine(acc, value);
                        destination.copy_from_slice(bytemuck::bytes_of(&acc));
                    }
                }
                Some((axis_len, inner, outer)) => {
                    for outer_index in 0..outer {
                        for inner_index in 0..inner {
                            let mut acc = initial;
                            let mut index = outer_index * axis_len * inner + inner_index;
                            for _ in 0..axis_len {
                                acc = combine(acc, values[index]);
                                let byte_offset = index * itemsize;
                                output_bytes[byte_offset..byte_offset + itemsize]
                                    .copy_from_slice(bytemuck::bytes_of(&acc));
                                index += inner;
                            }
                        }
                    }
                }
            }

            true
        },
    ))
}

fn validate_cumulative_axis(input: &NdArray, axis: Option<usize>) -> NdarxResult<()> {
    if let Some(axis) = axis {
        let ndim = input.ndim();
        if axis >= ndim {
            return Err(NdarxError::AxisError { axis, ndim });
        }
    }
    Ok(())
}

/// Try to write a cumulative sum directly into an existing output array.
///
/// Returns `false` without modifying `output` when the direct path cannot be
/// used (including aliasing, unsupported dtypes, or non-C-contiguous layouts).
pub fn cumsum_into(input: &NdArray, output: &NdArray, axis: Option<usize>) -> NdarxResult<bool> {
    validate_cumulative_axis(input, axis)?;
    match input.dtype() {
        DType::Float64 => {
            cumulative_into_contiguous(input, output, axis, 0.0f64, |x, y| x + y, "cumsum out")
        }
        DType::Float32 => {
            cumulative_into_contiguous(input, output, axis, 0.0f32, |x, y| x + y, "cumsum out")
        }
        DType::Int32 => {
            cumulative_into_contiguous(input, output, axis, 0i32, i32::wrapping_add, "cumsum out")
        }
        DType::Int64 => {
            cumulative_into_contiguous(input, output, axis, 0i64, i64::wrapping_add, "cumsum out")
        }
        _ => Ok(false),
    }
}

/// Try to write a cumulative product directly into an existing output array.
///
/// Returns `false` without modifying `output` when the direct path cannot be
/// used (including aliasing, unsupported dtypes, or non-C-contiguous layouts).
pub fn cumprod_into(input: &NdArray, output: &NdArray, axis: Option<usize>) -> NdarxResult<bool> {
    validate_cumulative_axis(input, axis)?;
    match input.dtype() {
        DType::Float64 => {
            cumulative_into_contiguous(input, output, axis, 1.0f64, |x, y| x * y, "cumprod out")
        }
        DType::Float32 => {
            cumulative_into_contiguous(input, output, axis, 1.0f32, |x, y| x * y, "cumprod out")
        }
        DType::Int32 => {
            cumulative_into_contiguous(input, output, axis, 1i32, i32::wrapping_mul, "cumprod out")
        }
        DType::Int64 => {
            cumulative_into_contiguous(input, output, axis, 1i64, i64::wrapping_mul, "cumprod out")
        }
        _ => Ok(false),
    }
}

/// Compute standard deviation of all elements.
pub fn std_all(a: &NdArray, ddof: usize) -> NdarxResult<f64> {
    var_all(a, ddof).map(|v| v.sqrt())
}

/// Compute variance along an axis. Returns a new array.
pub fn var_axis(a: &NdArray, axis: usize, ddof: usize, keepdims: bool) -> NdarxResult<NdArray> {
    let ndim = a.ndim();
    if axis >= ndim {
        return Err(NdarxError::AxisError { axis, ndim });
    }

    let axis_len = a.shape()[axis];
    if axis_len == 0 {
        return Err(NdarxError::ValueError(
            "cannot compute variance along zero-length axis".to_string(),
        ));
    }

    // Try contiguous fast path
    if let Some(result) = var_axis_contiguous(a, axis, ddof, keepdims)? {
        return Ok(result);
    }

    // Build output shape
    let mut out_shape: Vec<usize> = Vec::with_capacity(ndim);
    for (i, &dim) in a.shape().iter().enumerate() {
        if i == axis {
            if keepdims {
                out_shape.push(1);
            }
        } else {
            out_shape.push(dim);
        }
    }

    let out_size = checked_shape_size(&out_shape, "variance output")?;
    let mut out_data = Vec::with_capacity(out_size);

    // Iterate over all output positions
    let mut indices = vec![0usize; ndim];
    for _ in 0..out_size {
        // Compute mean along axis
        let mut sum = 0.0;
        for k in 0..axis_len {
            indices[axis] = k;
            let v = a.item(&indices)?;
            sum += v;
        }
        let mean = sum / axis_len as f64;

        // Compute variance
        let mut sum_sq = 0.0;
        for k in 0..axis_len {
            indices[axis] = k;
            let v = a.item(&indices)?;
            let diff = v - mean;
            sum_sq += diff * diff;
        }
        let denom = if ddof >= axis_len {
            0.0
        } else {
            (axis_len - ddof) as f64
        };
        let variance = if denom == 0.0 {
            f64::NAN
        } else {
            sum_sq / denom
        };
        out_data.push(variance);

        // Increment indices (skip axis dimension)
        for d in (0..ndim).rev() {
            if d == axis {
                continue;
            }
            indices[d] += 1;
            if indices[d] < a.shape()[d] {
                break;
            }
            indices[d] = 0;
        }
    }

    NdArray::from_f64_vec(&out_data, &out_shape, DType::Float64)
}

/// Contiguous fast path for axis variance on C-contiguous f64 arrays.
fn var_axis_contiguous(
    a: &NdArray,
    axis: usize,
    ddof: usize,
    keepdims: bool,
) -> NdarxResult<Option<NdArray>> {
    let slice = match contiguous_typed_slice::<f64>(a) {
        Some(s) => s,
        None => return Ok(None),
    };

    let shape = a.shape();
    let ndim = shape.len();
    let axis_len = shape[axis];

    // Build output shape
    let mut out_shape: Vec<usize> = Vec::with_capacity(ndim);
    for (i, &dim) in shape.iter().enumerate() {
        if i == axis {
            if keepdims {
                out_shape.push(1);
            }
        } else {
            out_shape.push(dim);
        }
    }

    // Compute stride along axis and inner/outer sizes
    let inner = checked_shape_size(&shape[axis + 1..], "variance inner span")?;
    let outer = checked_shape_size(&shape[..axis], "variance outer span")?;
    let denom = if ddof >= axis_len {
        0.0
    } else {
        (axis_len - ddof) as f64
    };

    let out_size = outer.checked_mul(inner).ok_or_else(|| {
        NdarxError::ValueError("variance output element count overflow".to_string())
    })?;
    let mut out_data = vec![0.0f64; out_size];

    for o in 0..outer {
        for i in 0..inner {
            let base = o * axis_len * inner + i;
            // Two-pass: mean then sum-of-squares
            let mut sum = 0.0;
            for k in 0..axis_len {
                sum += slice[base + k * inner];
            }
            let mean = sum / axis_len as f64;
            let mut sum_sq = 0.0;
            for k in 0..axis_len {
                let d = slice[base + k * inner] - mean;
                sum_sq += d * d;
            }
            out_data[o * inner + i] = if denom == 0.0 {
                f64::NAN
            } else {
                sum_sq / denom
            };
        }
    }

    Ok(Some(NdArray::from_f64_vec(
        &out_data,
        &out_shape,
        DType::Float64,
    )?))
}

/// Compute standard deviation along an axis.
pub fn std_axis(a: &NdArray, axis: usize, ddof: usize, keepdims: bool) -> NdarxResult<NdArray> {
    let var = var_axis(a, axis, ddof, keepdims)?;
    // Apply sqrt elementwise — var result is always contiguous f64
    if let Some(var_slice) = contiguous_typed_slice::<f64>(&var) {
        let result: Vec<f64> = var_slice.iter().map(|&v| v.sqrt()).collect();
        return NdArray::from_f64_vec(&result, var.shape(), DType::Float64);
    }
    // Fallback
    let size = var.size();
    let mut result = Vec::with_capacity(size);
    for i in 0..size {
        let v = read_element_f64(&var, i)?;
        result.push(v.sqrt());
    }
    NdArray::from_f64_vec(&result, var.shape(), DType::Float64)
}

/// Cumulative sum along an axis (or flattened if axis is None).
pub fn cumsum(a: &NdArray, axis: Option<usize>) -> NdarxResult<NdArray> {
    match axis {
        None => cumsum_flat(a),
        Some(ax) => cumsum_axis(a, ax),
    }
}

/// Cumulative product along an axis (or flattened if axis is None).
pub fn cumprod(a: &NdArray, axis: Option<usize>) -> NdarxResult<NdArray> {
    match axis {
        None => cumprod_flat(a),
        Some(ax) => cumprod_axis(a, ax),
    }
}

fn cumsum_flat(a: &NdArray) -> NdarxResult<NdArray> {
    if let Some(out) = cumsum_flat_contiguous(a)? {
        return Ok(out);
    }

    match a.dtype() {
        DType::Float64 => return cumulative_strided_typed(a, None, 0.0f64, |x, y| x + y, "cumsum"),
        DType::Float32 => return cumulative_strided_typed(a, None, 0.0f32, |x, y| x + y, "cumsum"),
        DType::Int32 => {
            return cumulative_strided_typed(a, None, 0i32, i32::wrapping_add, "cumsum")
        }
        DType::Int64 => {
            return cumulative_strided_typed(a, None, 0i64, i64::wrapping_add, "cumsum")
        }
        _ => {}
    }

    let size = a.size();
    let mut result = try_vec_with_capacity::<f64>(size, "cumsum fallback")?;
    let mut acc = 0.0;
    for i in 0..size {
        let v = read_element_f64(a, i)?;
        acc += v;
        result.push(acc);
    }
    NdArray::from_f64_vec(&result, &[size], a.dtype())
}

fn cumprod_flat(a: &NdArray) -> NdarxResult<NdArray> {
    if let Some(out) = cumprod_flat_contiguous(a)? {
        return Ok(out);
    }

    match a.dtype() {
        DType::Float64 => {
            return cumulative_strided_typed(a, None, 1.0f64, |x, y| x * y, "cumprod")
        }
        DType::Float32 => {
            return cumulative_strided_typed(a, None, 1.0f32, |x, y| x * y, "cumprod")
        }
        DType::Int32 => {
            return cumulative_strided_typed(a, None, 1i32, i32::wrapping_mul, "cumprod")
        }
        DType::Int64 => {
            return cumulative_strided_typed(a, None, 1i64, i64::wrapping_mul, "cumprod")
        }
        _ => {}
    }

    let size = a.size();
    let mut result = try_vec_with_capacity::<f64>(size, "cumprod fallback")?;
    let mut acc = 1.0;
    for i in 0..size {
        let v = read_element_f64(a, i)?;
        acc *= v;
        result.push(acc);
    }
    NdArray::from_f64_vec(&result, &[size], a.dtype())
}

fn cumsum_axis(a: &NdArray, axis: usize) -> NdarxResult<NdArray> {
    let ndim = a.ndim();
    if axis >= ndim {
        return Err(NdarxError::AxisError { axis, ndim });
    }

    if let Some(out) = cumsum_axis_contiguous(a, axis)? {
        return Ok(out);
    }

    match a.dtype() {
        DType::Float64 => {
            return cumulative_strided_typed(a, Some(axis), 0.0f64, |x, y| x + y, "cumsum")
        }
        DType::Float32 => {
            return cumulative_strided_typed(a, Some(axis), 0.0f32, |x, y| x + y, "cumsum")
        }
        DType::Int32 => {
            return cumulative_strided_typed(a, Some(axis), 0i32, i32::wrapping_add, "cumsum")
        }
        DType::Int64 => {
            return cumulative_strided_typed(a, Some(axis), 0i64, i64::wrapping_add, "cumsum")
        }
        _ => {}
    }

    let shape = a.shape().to_vec();
    let size = a.size();
    let mut out_data = try_vec_with_capacity::<f64>(size, "cumsum axis fallback")?;
    let axis_stride = checked_shape_size(&shape[axis + 1..], "cumsum axis stride")?;

    // Iterate in C-order and apply cumsum along the axis
    let mut indices = vec![0usize; ndim];
    for flat in 0..size {
        let v = a.item(&indices)?;
        let prev_val = if indices[axis] == 0 {
            0.0
        } else {
            out_data[flat - axis_stride]
        };
        out_data.push(prev_val + v);

        // Increment indices
        for d in (0..ndim).rev() {
            indices[d] += 1;
            if indices[d] < shape[d] {
                break;
            }
            indices[d] = 0;
        }
    }

    NdArray::from_f64_vec(&out_data, &shape, a.dtype())
}

fn cumprod_axis(a: &NdArray, axis: usize) -> NdarxResult<NdArray> {
    let ndim = a.ndim();
    if axis >= ndim {
        return Err(NdarxError::AxisError { axis, ndim });
    }

    if let Some(out) = cumprod_axis_contiguous(a, axis)? {
        return Ok(out);
    }

    match a.dtype() {
        DType::Float64 => {
            return cumulative_strided_typed(a, Some(axis), 1.0f64, |x, y| x * y, "cumprod")
        }
        DType::Float32 => {
            return cumulative_strided_typed(a, Some(axis), 1.0f32, |x, y| x * y, "cumprod")
        }
        DType::Int32 => {
            return cumulative_strided_typed(a, Some(axis), 1i32, i32::wrapping_mul, "cumprod")
        }
        DType::Int64 => {
            return cumulative_strided_typed(a, Some(axis), 1i64, i64::wrapping_mul, "cumprod")
        }
        _ => {}
    }

    let shape = a.shape().to_vec();
    let size = a.size();
    let mut out_data = try_vec_with_capacity::<f64>(size, "cumprod axis fallback")?;
    let axis_stride = checked_shape_size(&shape[axis + 1..], "cumprod axis stride")?;

    let mut indices = vec![0usize; ndim];
    for flat in 0..size {
        let v = a.item(&indices)?;
        let prev_val = if indices[axis] == 0 {
            1.0
        } else {
            out_data[flat - axis_stride]
        };
        out_data.push(prev_val * v);

        for d in (0..ndim).rev() {
            indices[d] += 1;
            if indices[d] < shape[d] {
                break;
            }
            indices[d] = 0;
        }
    }

    NdArray::from_f64_vec(&out_data, &shape, a.dtype())
}

/// Compute median of all elements.
pub fn median_all(a: &NdArray) -> NdarxResult<f64> {
    let size = a.size();
    if size == 0 {
        return Err(NdarxError::ValueError(
            "cannot compute median of empty array".to_string(),
        ));
    }

    // Contiguous fast path: copy typed slice directly
    let mut values: Vec<f64> = if let Some(slice) = contiguous_typed_slice::<f64>(a) {
        slice
    } else if let Some(slice) = contiguous_typed_slice::<f32>(a) {
        slice.iter().map(|&v| v as f64).collect()
    } else if let Some(slice) = contiguous_typed_slice::<i32>(a) {
        slice.iter().map(|&v| v as f64).collect()
    } else {
        let mut v = Vec::with_capacity(size);
        for i in 0..size {
            v.push(read_element_f64(a, i)?);
        }
        v
    };

    if values.iter().any(|value| value.is_nan()) {
        return Ok(f64::NAN);
    }
    values.sort_unstable_by(|a, b| a.total_cmp(b));

    if size % 2 == 1 {
        Ok(values[size / 2])
    } else {
        Ok((values[size / 2 - 1] + values[size / 2]) / 2.0)
    }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/// Read the i-th element (in C-order) of an array as f64.
fn read_element_f64(a: &NdArray, flat_index: usize) -> NdarxResult<f64> {
    let indices = unflatten_index(flat_index, a.shape());
    a.item(&indices)
}

/// Convert a flat index to multi-dimensional indices (C-order).
fn unflatten_index(flat: usize, shape: &[usize]) -> Vec<usize> {
    let ndim = shape.len();
    if ndim == 0 {
        return vec![];
    }
    let mut indices = vec![0usize; ndim];
    let mut remaining = flat;
    for d in (0..ndim).rev() {
        indices[d] = remaining % shape[d];
        remaining /= shape[d];
    }
    indices
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::flags::ArrayFlags;
    use std::sync::Arc;

    #[test]
    fn test_var_all() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0], &[5], DType::Float64).unwrap();
        let v = var_all(&a, 0).unwrap();
        assert!((v - 2.0).abs() < 1e-10);

        let v_sample = var_all(&a, 1).unwrap();
        assert!((v_sample - 2.5).abs() < 1e-10);
    }

    #[test]
    fn test_std_all() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0], &[5], DType::Float64).unwrap();
        let s = std_all(&a, 0).unwrap();
        assert!((s - 2.0f64.sqrt()).abs() < 1e-10);
    }

    #[test]
    fn test_cumsum_flat() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[4], DType::Float64).unwrap();
        let result = cumsum(&a, None).unwrap();
        assert_eq!(result.shape(), &[4]);
        assert!((result.item(&[0]).unwrap() - 1.0).abs() < 1e-10);
        assert!((result.item(&[1]).unwrap() - 3.0).abs() < 1e-10);
        assert!((result.item(&[2]).unwrap() - 6.0).abs() < 1e-10);
        assert!((result.item(&[3]).unwrap() - 10.0).abs() < 1e-10);
    }

    #[test]
    fn test_cumprod_flat() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[4], DType::Float64).unwrap();
        let result = cumprod(&a, None).unwrap();
        assert!((result.item(&[0]).unwrap() - 1.0).abs() < 1e-10);
        assert!((result.item(&[1]).unwrap() - 2.0).abs() < 1e-10);
        assert!((result.item(&[2]).unwrap() - 6.0).abs() < 1e-10);
        assert!((result.item(&[3]).unwrap() - 24.0).abs() < 1e-10);
    }

    #[test]
    fn test_median_odd() {
        let a = NdArray::from_f64_vec(&[3.0, 1.0, 2.0], &[3], DType::Float64).unwrap();
        assert!((median_all(&a).unwrap() - 2.0).abs() < 1e-10);
    }

    #[test]
    fn test_median_even() {
        let a = NdArray::from_f64_vec(&[4.0, 1.0, 3.0, 2.0], &[4], DType::Float64).unwrap();
        assert!((median_all(&a).unwrap() - 2.5).abs() < 1e-10);
    }

    #[test]
    fn test_cumsum_axis() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let result = cumsum(&a, Some(1)).unwrap();
        assert_eq!(result.shape(), &[2, 3]);
        assert!((result.item(&[0, 0]).unwrap() - 1.0).abs() < 1e-10);
        assert!((result.item(&[0, 1]).unwrap() - 3.0).abs() < 1e-10);
        assert!((result.item(&[0, 2]).unwrap() - 6.0).abs() < 1e-10);
        assert!((result.item(&[1, 0]).unwrap() - 4.0).abs() < 1e-10);
        assert!((result.item(&[1, 1]).unwrap() - 9.0).abs() < 1e-10);
        assert!((result.item(&[1, 2]).unwrap() - 15.0).abs() < 1e-10);
    }

    #[test]
    fn test_cumsum_flat_int32() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[4], DType::Int32).unwrap();
        let result = cumsum(&a, None).unwrap();
        assert_eq!(result.dtype(), DType::Int32);
        assert!((result.item(&[0]).unwrap() - 1.0).abs() < 1e-10);
        assert!((result.item(&[1]).unwrap() - 3.0).abs() < 1e-10);
        assert!((result.item(&[2]).unwrap() - 6.0).abs() < 1e-10);
        assert!((result.item(&[3]).unwrap() - 10.0).abs() < 1e-10);
    }

    #[test]
    fn test_cumprod_axis_int32() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Int32).unwrap();
        let result = cumprod(&a, Some(1)).unwrap();
        assert_eq!(result.dtype(), DType::Int32);
        assert!((result.item(&[0, 0]).unwrap() - 1.0).abs() < 1e-10);
        assert!((result.item(&[0, 1]).unwrap() - 2.0).abs() < 1e-10);
        assert!((result.item(&[1, 0]).unwrap() - 3.0).abs() < 1e-10);
        assert!((result.item(&[1, 1]).unwrap() - 12.0).abs() < 1e-10);
    }

    #[test]
    fn direct_cumulative_outputs_preserve_exact_int64_arithmetic() {
        let values = [9_007_199_254_740_993_i64, 2, i64::MAX, 1];
        let source = NdArray::from_raw_parts(
            Arc::new(bytemuck::cast_slice(&values).to_vec()),
            vec![2, 2],
            vec![16, 8],
            0,
            DType::Int64,
            ArrayFlags::new_c_contiguous(),
        )
        .unwrap();

        let flat_sum = cumsum(&source, None).unwrap();
        let flat_values = flat_sum.snapshot_buffer();
        assert_eq!(
            bytemuck::try_cast_slice::<u8, i64>(&flat_values).unwrap(),
            &[
                9_007_199_254_740_993,
                9_007_199_254_740_995,
                -9_214_364_837_600_034_814,
                -9_214_364_837_600_034_813,
            ]
        );

        let axis_sum = cumsum(&source, Some(1)).unwrap();
        let axis_values = axis_sum.snapshot_buffer();
        assert_eq!(
            bytemuck::try_cast_slice::<u8, i64>(&axis_values).unwrap(),
            &[
                9_007_199_254_740_993,
                9_007_199_254_740_995,
                i64::MAX,
                i64::MIN
            ]
        );
        assert!(!axis_sum.shares_storage(&source));

        let axis_product = cumprod(&source, Some(1)).unwrap();
        let product_values = axis_product.snapshot_buffer();
        assert_eq!(
            bytemuck::try_cast_slice::<u8, i64>(&product_values).unwrap(),
            &[
                9_007_199_254_740_993,
                18_014_398_509_481_986,
                i64::MAX,
                i64::MAX,
            ]
        );
    }

    #[test]
    fn direct_cumulative_float32_rounds_after_each_step() {
        let source =
            NdArray::from_f64_vec(&[16_777_216.0, 1.0, 1.0], &[3], DType::Float32).unwrap();
        let result = cumsum(&source, None).unwrap();
        let bytes = result.snapshot_buffer();
        assert_eq!(
            bytemuck::try_cast_slice::<u8, f32>(&bytes).unwrap(),
            &[16_777_216.0, 16_777_216.0, 16_777_216.0]
        );
    }

    #[test]
    fn strided_float32_cumulative_rounds_after_each_step() {
        let source = NdArray::from_f64_vec(
            &[16_777_216.0, 0.0, 1.0, 0.0, 1.0, 0.0],
            &[3, 2],
            DType::Float32,
        )
        .unwrap()
        .transpose();
        assert!(!source.is_c_contiguous());

        let result = cumsum(&source, Some(1)).unwrap();
        assert_eq!(
            result.to_f64_vec().unwrap(),
            vec![16_777_216.0, 16_777_216.0, 16_777_216.0, 0.0, 0.0, 0.0]
        );
    }

    #[test]
    fn strided_int64_cumulative_preserves_values_above_f64_precision() {
        let exact = 9_007_199_254_740_993_i64;
        let values = [exact, 3, 2, 4];
        let source = NdArray::from_raw_parts(
            Arc::new(bytemuck::cast_slice(&values).to_vec()),
            vec![2, 2],
            vec![16, 8],
            0,
            DType::Int64,
            ArrayFlags::new_c_contiguous(),
        )
        .unwrap()
        .transpose();
        assert!(!source.is_c_contiguous());

        let flat_sum = cumsum(&source, None).unwrap().snapshot_buffer();
        let flat_sum = flat_sum
            .chunks_exact(8)
            .map(|bytes| i64::from_ne_bytes(bytes.try_into().unwrap()))
            .collect::<Vec<_>>();
        assert_eq!(
            flat_sum,
            vec![
                exact,
                9_007_199_254_740_995,
                9_007_199_254_740_998,
                9_007_199_254_741_002,
            ]
        );

        let axis_product = cumprod(&source, Some(1)).unwrap().snapshot_buffer();
        let axis_product = axis_product
            .chunks_exact(8)
            .map(|bytes| i64::from_ne_bytes(bytes.try_into().unwrap()))
            .collect::<Vec<_>>();
        assert_eq!(axis_product, vec![exact, 18_014_398_509_481_986, 3, 12]);
    }

    #[test]
    fn reversed_integer_cumulative_wraps_at_the_declared_width() {
        let int64_values = [i64::MAX, 2_i64];
        let int64_source = NdArray::from_raw_parts(
            Arc::new(bytemuck::cast_slice(&int64_values).to_vec()),
            vec![2],
            vec![8],
            0,
            DType::Int64,
            ArrayFlags::new_c_contiguous(),
        )
        .unwrap()
        .slice_axis(0, None, None, -1)
        .unwrap();
        assert!(!int64_source.is_c_contiguous());

        for (result, expected) in [
            (
                cumsum(&int64_source, None).unwrap(),
                vec![2_i64, i64::MIN + 1],
            ),
            (cumprod(&int64_source, None).unwrap(), vec![2_i64, -2]),
        ] {
            let bytes = result.snapshot_buffer();
            let actual = bytes
                .chunks_exact(8)
                .map(|value| i64::from_ne_bytes(value.try_into().unwrap()))
                .collect::<Vec<_>>();
            assert_eq!(actual, expected);
        }

        let int32_source = NdArray::from_f64_vec(&[i32::MAX as f64, 2.0], &[2], DType::Int32)
            .unwrap()
            .slice_axis(0, None, None, -1)
            .unwrap();
        assert!(!int32_source.is_c_contiguous());

        for (result, expected) in [
            (
                cumsum(&int32_source, None).unwrap(),
                vec![2_i32, i32::MIN + 1],
            ),
            (cumprod(&int32_source, None).unwrap(), vec![2_i32, -2]),
        ] {
            let bytes = result.snapshot_buffer();
            let actual = bytes
                .chunks_exact(4)
                .map(|value| i32::from_ne_bytes(value.try_into().unwrap()))
                .collect::<Vec<_>>();
            assert_eq!(actual, expected);
        }
    }

    #[test]
    fn cumulative_into_writes_exact_supported_dtypes() {
        let int_values = [i64::MAX, 1, 9_007_199_254_740_993_i64, 2];
        let int_source = NdArray::from_raw_parts(
            Arc::new(bytemuck::cast_slice(&int_values).to_vec()),
            vec![2, 2],
            vec![16, 8],
            0,
            DType::Int64,
            ArrayFlags::new_c_contiguous(),
        )
        .unwrap();
        let int_output = NdArray::try_zeros(&[2, 2], DType::Int64).unwrap();

        assert!(cumsum_into(&int_source, &int_output, Some(1)).unwrap());
        let int_bytes = int_output.snapshot_buffer();
        assert_eq!(
            bytemuck::try_cast_slice::<u8, i64>(&int_bytes).unwrap(),
            &[
                i64::MAX,
                i64::MIN,
                9_007_199_254_740_993,
                9_007_199_254_740_995,
            ]
        );

        let float_source =
            NdArray::from_f64_vec(&[16_777_216.0, 1.0, 1.0], &[3], DType::Float32).unwrap();
        let float_output = NdArray::try_zeros(&[3], DType::Float32).unwrap();
        assert!(cumsum_into(&float_source, &float_output, None).unwrap());
        let float_bytes = float_output.snapshot_buffer();
        assert_eq!(
            bytemuck::try_cast_slice::<u8, f32>(&float_bytes).unwrap(),
            &[16_777_216.0, 16_777_216.0, 16_777_216.0]
        );

        let product_source =
            NdArray::from_f64_vec(&[i32::MAX as f64, 2.0], &[2], DType::Int32).unwrap();
        let product_output = NdArray::try_zeros(&[2], DType::Int32).unwrap();
        assert!(cumprod_into(&product_source, &product_output, None).unwrap());
        let product_bytes = product_output.snapshot_buffer();
        assert_eq!(
            bytemuck::try_cast_slice::<u8, i32>(&product_bytes).unwrap(),
            &[i32::MAX, -2]
        );
    }

    #[test]
    fn cumulative_into_supports_contiguous_output_views() {
        let input = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[4], DType::Float64).unwrap();
        let owner = NdArray::try_zeros(&[6], DType::Float64).unwrap();
        let output = owner.slice_axis(0, Some(1), Some(5), 1).unwrap();
        assert!(output.is_c_contiguous());
        assert_ne!(output.offset(), 0);

        assert!(cumsum_into(&input, &output, None).unwrap());
        assert_eq!(
            owner.to_f64_vec().unwrap(),
            vec![0.0, 1.0, 3.0, 6.0, 10.0, 0.0]
        );
    }

    #[test]
    fn cumulative_into_accepts_zero_sized_outputs() {
        let flat_input = NdArray::try_zeros(&[0], DType::Float32).unwrap();
        let flat_output = NdArray::try_zeros(&[0], DType::Float32).unwrap();
        assert!(cumsum_into(&flat_input, &flat_output, None).unwrap());

        let axis_input = NdArray::try_zeros(&[2, 0, 3], DType::Int32).unwrap();
        let axis_output = NdArray::try_zeros(&[2, 0, 3], DType::Int32).unwrap();
        assert!(cumprod_into(&axis_input, &axis_output, Some(1)).unwrap());
    }

    #[test]
    fn cumulative_into_declines_without_modifying_output() {
        let input = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();

        let alias_before = input.to_f64_vec().unwrap();
        assert!(!cumsum_into(&input, &input, Some(1)).unwrap());
        assert_eq!(input.to_f64_vec().unwrap(), alias_before);

        let transposed_input = input.transpose();
        let contiguous_output =
            NdArray::from_f64_vec(&[9.0, 9.0, 9.0, 9.0], &[2, 2], DType::Float64).unwrap();
        assert!(!cumsum_into(&transposed_input, &contiguous_output, Some(1)).unwrap());
        assert_eq!(
            contiguous_output.to_f64_vec().unwrap(),
            vec![9.0, 9.0, 9.0, 9.0]
        );

        let output_owner =
            NdArray::from_f64_vec(&[8.0, 8.0, 8.0, 8.0], &[2, 2], DType::Float64).unwrap();
        let transposed_output = output_owner.transpose();
        assert!(!cumprod_into(&input, &transposed_output, Some(1)).unwrap());
        assert_eq!(output_owner.to_f64_vec().unwrap(), vec![8.0, 8.0, 8.0, 8.0]);

        let unsupported_input =
            NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[4], DType::Uint8).unwrap();
        let unsupported_output =
            NdArray::from_f64_vec(&[7.0, 7.0, 7.0, 7.0], &[4], DType::Uint8).unwrap();
        assert!(!cumsum_into(&unsupported_input, &unsupported_output, None).unwrap());
        assert_eq!(
            unsupported_output.to_f64_vec().unwrap(),
            vec![7.0, 7.0, 7.0, 7.0]
        );

        let wrong_dtype = NdArray::from_f64_vec(&[6.0, 6.0, 6.0, 6.0], &[4], DType::Int32).unwrap();
        assert!(!cumsum_into(&input, &wrong_dtype, None).unwrap());
        assert_eq!(wrong_dtype.to_f64_vec().unwrap(), vec![6.0, 6.0, 6.0, 6.0]);
    }

    #[test]
    fn axis_cumulative_fast_path_accepts_nonzero_offset_contiguous_views() {
        let owner =
            NdArray::from_f64_vec(&[99.0, 1.0, 2.0, 3.0, 4.0, 88.0], &[6], DType::Float64).unwrap();
        let view = owner.slice_axis(0, Some(1), Some(5), 1).unwrap();
        assert!(view.is_c_contiguous());
        assert_ne!(view.offset(), 0);

        let result = cumsum(&view, Some(0)).unwrap();
        assert_eq!(result.to_f64_vec().unwrap(), vec![1.0, 3.0, 6.0, 10.0]);
        assert!(!result.shares_storage(&owner));
    }

    #[test]
    fn contiguous_prefix_view_uses_only_its_logical_bytes() {
        let owner = NdArray::from_f64_vec(
            &[0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0],
            &[10],
            DType::Float64,
        )
        .unwrap();
        let prefix = owner.slice_axis(0, Some(0), Some(5), 1).unwrap();

        assert!((var_all(&prefix, 0).unwrap() - 2.0).abs() < 1e-10);
        assert_eq!(
            cumsum(&prefix, None).unwrap().to_f64_vec().unwrap(),
            vec![0.0, 1.0, 3.0, 6.0, 10.0]
        );
        assert_eq!(
            cumprod(&prefix, None).unwrap().to_f64_vec().unwrap(),
            vec![0.0, 0.0, 0.0, 0.0, 0.0]
        );
    }

    #[test]
    fn typed_fast_paths_never_reinterpret_another_dtype() {
        let int32 = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Int32).unwrap();
        assert_eq!(median_all(&int32).unwrap(), 2.5);
        assert_eq!(
            var_axis(&int32, 1, 0, false).unwrap().to_f64_vec().unwrap(),
            vec![0.25, 0.25]
        );

        let int64 = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Int64).unwrap();
        assert_eq!(median_all(&int64).unwrap(), 2.0);
    }

    #[test]
    fn median_propagates_nan() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, f64::NAN], &[4], DType::Float64).unwrap();
        assert!(median_all(&a).unwrap().is_nan());
    }
}
