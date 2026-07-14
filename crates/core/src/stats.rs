// Statistical functions: std, var, cumsum, cumprod, median
//
// Implements NumPy-compatible statistical operations.

use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};
use crate::ndarray::NdArray;
use crate::pool;
use crate::shape::checked_shape_size;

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

/// Copy a typed vector into byte-owned storage.
#[inline]
pub fn vec_typed_into_bytes<T: bytemuck::Pod>(v: Vec<T>) -> Vec<u8> {
    pool::vec_pod_into_bytes(v)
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

fn cumsum_flat_contiguous(a: &NdArray) -> NdarxResult<Option<NdArray>> {
    let shape = [a.size()];
    let out = match a.dtype() {
        DType::Float64 => contiguous_typed_slice::<f64>(a).map(|src| {
            let mut dst = pool::take_f64_buffer_uninit(src.len());
            let mut acc = 0.0f64;
            for (&value, output) in src.iter().zip(&mut dst) {
                acc += value;
                *output = acc;
            }
            vec_typed_into_bytes(dst)
        }),
        DType::Float32 => contiguous_typed_slice::<f32>(a).map(|src| {
            let mut dst = pool::take_f32_buffer_uninit(src.len());
            let mut acc = 0.0f32;
            for (&value, output) in src.iter().zip(&mut dst) {
                acc += value;
                *output = acc;
            }
            vec_typed_into_bytes(dst)
        }),
        DType::Int32 => contiguous_typed_slice::<i32>(a).map(|src| {
            let mut dst = pool::take_i32_buffer_uninit(src.len());
            let mut acc = 0i32;
            for (&value, output) in src.iter().zip(&mut dst) {
                acc = acc.wrapping_add(value);
                *output = acc;
            }
            vec_typed_into_bytes(dst)
        }),
        DType::Int64 => contiguous_typed_slice::<i64>(a).map(|src| {
            let mut dst = pool::take_i64_buffer_uninit(src.len());
            let mut acc = 0i64;
            for (&value, output) in src.iter().zip(&mut dst) {
                acc = acc.wrapping_add(value);
                *output = acc;
            }
            vec_typed_into_bytes(dst)
        }),
        _ => None,
    };

    match out {
        Some(buf) => Ok(Some(build_c_contiguous_array(&shape, a.dtype(), buf)?)),
        None => Ok(None),
    }
}

fn cumprod_flat_contiguous(a: &NdArray) -> NdarxResult<Option<NdArray>> {
    let shape = [a.size()];
    let out = match a.dtype() {
        DType::Float64 => contiguous_typed_slice::<f64>(a).map(|src| {
            let mut dst = pool::take_f64_buffer_uninit(src.len());
            let mut acc = 1.0f64;
            for (&value, output) in src.iter().zip(&mut dst) {
                acc *= value;
                *output = acc;
            }
            vec_typed_into_bytes(dst)
        }),
        DType::Float32 => contiguous_typed_slice::<f32>(a).map(|src| {
            let mut dst = pool::take_f32_buffer_uninit(src.len());
            let mut acc = 1.0f32;
            for (&value, output) in src.iter().zip(&mut dst) {
                acc *= value;
                *output = acc;
            }
            vec_typed_into_bytes(dst)
        }),
        DType::Int32 => contiguous_typed_slice::<i32>(a).map(|src| {
            let mut dst = pool::take_i32_buffer_uninit(src.len());
            let mut acc = 1i32;
            for (&value, output) in src.iter().zip(&mut dst) {
                acc = acc.wrapping_mul(value);
                *output = acc;
            }
            vec_typed_into_bytes(dst)
        }),
        DType::Int64 => contiguous_typed_slice::<i64>(a).map(|src| {
            let mut dst = pool::take_i64_buffer_uninit(src.len());
            let mut acc = 1i64;
            for (&value, output) in src.iter().zip(&mut dst) {
                acc = acc.wrapping_mul(value);
                *output = acc;
            }
            vec_typed_into_bytes(dst)
        }),
        _ => None,
    };

    match out {
        Some(buf) => Ok(Some(build_c_contiguous_array(&shape, a.dtype(), buf)?)),
        None => Ok(None),
    }
}

fn cumsum_axis_contiguous(a: &NdArray, axis: usize) -> NdarxResult<Option<NdArray>> {
    if !a.is_c_contiguous() || a.offset() != 0 {
        return Ok(None);
    }

    let shape = a.shape();
    let ndim = shape.len();
    let axis_len = shape[axis];
    if axis_len == 0 {
        return Ok(None);
    }

    let inner: usize = if axis + 1 >= ndim {
        1
    } else {
        checked_shape_size(&shape[axis + 1..], "cumsum inner span")?
    };
    let outer: usize = if axis == 0 {
        1
    } else {
        checked_shape_size(&shape[..axis], "cumsum outer span")?
    };

    let out = match a.dtype() {
        DType::Float64 => contiguous_typed_slice::<f64>(a).map(|src| {
            let mut dst = pool::take_f64_buffer_uninit(src.len());
            for o in 0..outer {
                for i in 0..inner {
                    let mut acc = 0.0f64;
                    let mut idx = o * axis_len * inner + i;
                    for _ in 0..axis_len {
                        acc += src[idx];
                        dst[idx] = acc;
                        idx += inner;
                    }
                }
            }
            vec_typed_into_bytes(dst)
        }),
        DType::Float32 => contiguous_typed_slice::<f32>(a).map(|src| {
            let mut dst = pool::take_f32_buffer_uninit(src.len());
            for o in 0..outer {
                for i in 0..inner {
                    let mut acc = 0.0f32;
                    let mut idx = o * axis_len * inner + i;
                    for _ in 0..axis_len {
                        acc += src[idx];
                        dst[idx] = acc;
                        idx += inner;
                    }
                }
            }
            vec_typed_into_bytes(dst)
        }),
        DType::Int32 => contiguous_typed_slice::<i32>(a).map(|src| {
            let mut dst = pool::take_i32_buffer_uninit(src.len());
            for o in 0..outer {
                for i in 0..inner {
                    let mut acc = 0i32;
                    let mut idx = o * axis_len * inner + i;
                    for _ in 0..axis_len {
                        acc = acc.wrapping_add(src[idx]);
                        dst[idx] = acc;
                        idx += inner;
                    }
                }
            }
            vec_typed_into_bytes(dst)
        }),
        DType::Int64 => contiguous_typed_slice::<i64>(a).map(|src| {
            let mut dst = pool::take_i64_buffer_uninit(src.len());
            for o in 0..outer {
                for i in 0..inner {
                    let mut acc = 0i64;
                    let mut idx = o * axis_len * inner + i;
                    for _ in 0..axis_len {
                        acc = acc.wrapping_add(src[idx]);
                        dst[idx] = acc;
                        idx += inner;
                    }
                }
            }
            vec_typed_into_bytes(dst)
        }),
        _ => None,
    };

    match out {
        Some(buf) => Ok(Some(build_c_contiguous_array(shape, a.dtype(), buf)?)),
        None => Ok(None),
    }
}

fn cumprod_axis_contiguous(a: &NdArray, axis: usize) -> NdarxResult<Option<NdArray>> {
    if !a.is_c_contiguous() || a.offset() != 0 {
        return Ok(None);
    }

    let shape = a.shape();
    let ndim = shape.len();
    let axis_len = shape[axis];
    if axis_len == 0 {
        return Ok(None);
    }

    let inner: usize = if axis + 1 >= ndim {
        1
    } else {
        checked_shape_size(&shape[axis + 1..], "cumprod inner span")?
    };
    let outer: usize = if axis == 0 {
        1
    } else {
        checked_shape_size(&shape[..axis], "cumprod outer span")?
    };

    let out = match a.dtype() {
        DType::Float64 => contiguous_typed_slice::<f64>(a).map(|src| {
            let mut dst = pool::take_f64_buffer_uninit(src.len());
            for o in 0..outer {
                for i in 0..inner {
                    let mut acc = 1.0f64;
                    let mut idx = o * axis_len * inner + i;
                    for _ in 0..axis_len {
                        acc *= src[idx];
                        dst[idx] = acc;
                        idx += inner;
                    }
                }
            }
            vec_typed_into_bytes(dst)
        }),
        DType::Float32 => contiguous_typed_slice::<f32>(a).map(|src| {
            let mut dst = pool::take_f32_buffer_uninit(src.len());
            for o in 0..outer {
                for i in 0..inner {
                    let mut acc = 1.0f32;
                    let mut idx = o * axis_len * inner + i;
                    for _ in 0..axis_len {
                        acc *= src[idx];
                        dst[idx] = acc;
                        idx += inner;
                    }
                }
            }
            vec_typed_into_bytes(dst)
        }),
        DType::Int32 => contiguous_typed_slice::<i32>(a).map(|src| {
            let mut dst = pool::take_i32_buffer_uninit(src.len());
            for o in 0..outer {
                for i in 0..inner {
                    let mut acc = 1i32;
                    let mut idx = o * axis_len * inner + i;
                    for _ in 0..axis_len {
                        acc = acc.wrapping_mul(src[idx]);
                        dst[idx] = acc;
                        idx += inner;
                    }
                }
            }
            vec_typed_into_bytes(dst)
        }),
        DType::Int64 => contiguous_typed_slice::<i64>(a).map(|src| {
            let mut dst = pool::take_i64_buffer_uninit(src.len());
            for o in 0..outer {
                for i in 0..inner {
                    let mut acc = 1i64;
                    let mut idx = o * axis_len * inner + i;
                    for _ in 0..axis_len {
                        acc = acc.wrapping_mul(src[idx]);
                        dst[idx] = acc;
                        idx += inner;
                    }
                }
            }
            vec_typed_into_bytes(dst)
        }),
        _ => None,
    };

    match out {
        Some(buf) => Ok(Some(build_c_contiguous_array(shape, a.dtype(), buf)?)),
        None => Ok(None),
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

    let size = a.size();
    let mut result = Vec::with_capacity(size);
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

    let size = a.size();
    let mut result = Vec::with_capacity(size);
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

    let shape = a.shape().to_vec();
    let size = a.size();
    let mut out_data = vec![0.0; size];

    // Iterate in C-order and apply cumsum along the axis
    let mut indices = vec![0usize; ndim];
    for flat in 0..size {
        let v = a.item(&indices)?;
        let prev_val = if indices[axis] == 0 {
            0.0
        } else {
            let mut prev_idx = indices.clone();
            prev_idx[axis] -= 1;
            // Read from output
            let prev_flat = flat_index_from_indices(&prev_idx, &shape);
            out_data[prev_flat]
        };
        out_data[flat] = prev_val + v;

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

    let shape = a.shape().to_vec();
    let size = a.size();
    let mut out_data = vec![0.0; size];

    let mut indices = vec![0usize; ndim];
    for flat in 0..size {
        let v = a.item(&indices)?;
        let prev_val = if indices[axis] == 0 {
            1.0
        } else {
            let mut prev_idx = indices.clone();
            prev_idx[axis] -= 1;
            let prev_flat = flat_index_from_indices(&prev_idx, &shape);
            out_data[prev_flat]
        };
        out_data[flat] = prev_val * v;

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

/// Convert multi-dimensional indices to flat index (C-order).
fn flat_index_from_indices(indices: &[usize], shape: &[usize]) -> usize {
    let mut flat = 0;
    let mut stride = 1;
    for d in (0..shape.len()).rev() {
        flat += indices[d] * stride;
        stride *= shape[d];
    }
    flat
}

#[cfg(test)]
mod tests {
    use super::*;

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
