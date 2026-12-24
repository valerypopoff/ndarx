// Statistical functions: std, var, cumsum, cumprod, median
//
// Implements NumPy-compatible statistical operations.

use crate::accumulation::{axis_base, logical_offset, squared_deviations};
use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};
use crate::ndarray::NdArray;
use crate::pool;
use crate::shape::{
    allocation_error, checked_byte_offset, checked_nbytes, checked_shape_size,
    try_vec_with_capacity,
};

// One scan for valid count and exponent, then pairwise centered moments.
// Rescale by an exact power of two before subtracting the origin. This
// preserves adjacent high-offset values and opposite signs near f64::MAX.
fn nan_spread_line(len: usize, ddof: usize, std: bool, read: impl Fn(usize) -> f64) -> f64 {
    let mut n = 0usize;
    let mut first = 0.0;
    let mut peak = 0.0_f64;
    for i in 0..len {
        let x = read(i);
        if x.is_nan() {
            continue;
        }
        if !x.is_finite() {
            return f64::NAN;
        }
        if n == 0 {
            first = x;
        }
        n += 1;
        peak = peak.max(x.abs());
    }
    if n <= ddof {
        return f64::NAN;
    }
    let scale = f64::from_bits(peak.max(f64::MIN_POSITIVE).to_bits() & (0x7ff_u64 << 52));
    let inv = scale.recip();
    let origin = first * inv;
    let mean = crate::accumulation::sum(len, true, |i| {
        let x = read(i);
        if x.is_nan() {
            0.0
        } else {
            x * inv - origin
        }
    }) / n as f64;
    let moment = crate::accumulation::sum(len, true, |i| {
        let x = read(i);
        if x.is_nan() {
            return 0.0;
        }
        let d = (x * inv - origin) - mean;
        d * d
    }) / (n - ddof) as f64;
    if std {
        moment.sqrt() * scale
    } else {
        (moment * scale) * scale
    }
}

/// Missing values contribute zero at their original tree positions.
/// Binary rescaling is only needed when the translated squares overflow
/// or individual squares might underflow. Replay those lines independently.
fn finish_spread(rows: usize, n: usize, squares: f64, read: impl Fn(usize) -> f64) -> f64 {
    if n == 0 {
        return f64::NAN;
    }
    if squares.is_finite() && squares >= n as f64 * f64::MIN_POSITIVE {
        (squares / n as f64).sqrt()
    } else {
        nan_spread_line(rows, 0, true, read)
    }
}

// Reduce adjacent channels together. Reuse the same tree as the shaped
// reductions, and never allocate a mask or a widened copy of the frame.
fn spread_tile<const N: usize, T: Copy + Into<f64>>(data: &[T], out: &mut Vec<f64>) {
    use crate::accumulation::sum_column_values;
    let rows = data.as_chunks::<N>().0;
    let mut counts = [0usize; N];
    let origins: [f64; N] = std::array::from_fn(|j| {
        rows.iter()
            .map(|row| row[j].into())
            .find(|v| !v.is_nan())
            .unwrap_or(0.)
    });
    for row in rows {
        for j in 0..N {
            counts[j] += (!row[j].into().is_nan()) as usize;
        }
    }
    let mut means: [f64; N] =
        sum_column_values(data, |x, j| if x.is_nan() { 0. } else { x - origins[j] });
    for j in 0..N {
        means[j] /= counts[j] as f64;
    }
    let squares: [f64; N] = sum_column_values(data, |x, j| {
        let d = (x - origins[j]) - means[j];
        if x.is_nan() {
            0.
        } else {
            d * d
        }
    });
    for j in 0..N {
        out.push(finish_spread(rows.len(), counts[j], squares[j], |i| {
            rows[i][j].into()
        }));
    }
    out.push((data.len() - counts.iter().sum::<usize>()) as f64);
}

/// Raw row-major channels. The final entry carries the total number of
/// missing samples, so the caller never needs a full boolean mask.
pub fn channel_spread<T: Copy + Into<f64>>(data: &[T], width: usize) -> NdarxResult<Vec<f64>> {
    if data.is_empty() || width == 0 || !data.len().is_multiple_of(width) {
        return Err(NdarxError::ValueError(
            "expected complete sensor rows".into(),
        ));
    }
    let rows = data.len() / width;
    checked_nbytes(&[width + 1], 8, "sensor spread")?;
    let mut out = try_vec_with_capacity::<f64>(width + 1, "sensor spread")?;
    if width == 8 && rows >= 128 {
        spread_tile::<8, T>(data, &mut out);
        return Ok(out);
    }
    let mut missing = 0;
    for col in 0..width {
        let read = |i: usize| data[i * width + col].into();
        let Some(origin) = (0..rows).map(read).find(|x| !x.is_nan()) else {
            missing += rows;
            out.push(f64::NAN);
            continue;
        };
        let mut absent = 0;
        // Translate before summing to preserve fluctuations at a large
        // baseline. Missing positions remain zero in the pairwise tree.
        let sum = crate::accumulation::sum(rows, true, |i| {
            let x = read(i);
            absent += x.is_nan() as usize;
            if x.is_nan() {
                0.
            } else {
                x - origin
            }
        });
        missing += absent;
        let count = (rows - absent) as f64;
        let mean = sum / count;
        let squares = crate::accumulation::sum(rows, true, |i| {
            let x = read(i);
            let d = (x - origin) - mean;
            if x.is_nan() {
                0.
            } else {
                d * d
            }
        });
        out.push(finish_spread(rows, rows - absent, squares, read));
    }
    out.push(missing as f64);
    Ok(out)
}

fn floating_reader<'a>(a: &NdArray, bytes: &'a [u8]) -> NdarxResult<impl Fn(usize) -> f64 + 'a> {
    let dtype = a.dtype();
    if !matches!(dtype, DType::Float32 | DType::Float64) {
        return Err(NdarxError::ValueError(
            "expected floating-point input".into(),
        ));
    }
    Ok(move |at| match dtype {
        DType::Float32 => f64::from(crate::float32::read(bytes, at)),
        _ => bytemuck::pod_read_unaligned(&bytes[at..at + 8]),
    })
}

#[derive(Clone, Copy)]
enum Statistic {
    Spread { ddof: usize, std: bool },
    Magnitude { rms: bool },
}

impl Statistic {
    fn line(self, len: usize, read: impl Fn(usize) -> f64) -> f64 {
        match self {
            Self::Spread { ddof, std } => nan_spread_line(len, ddof, std, read),
            Self::Magnitude { rms } => magnitude_line(len, rms, read),
        }
    }
}

fn magnitude_line(len: usize, rms: bool, read: impl Fn(usize) -> f64) -> f64 {
    if len == 0 {
        return if rms { f64::NAN } else { 0.0 };
    }
    let sum = crate::accumulation::sum(len, true, |i| {
        let x = read(i);
        x * x
    });
    finish_magnitude(sum, len, rms, read)
}

fn finish_magnitude(sum: f64, len: usize, rms: bool, read: impl Fn(usize) -> f64) -> f64 {
    let divisor = if rms { len as f64 } else { 1.0 };
    // An ordinary sum needs no second input pass. Guard even a normal
    // total if individual subnormal squares can materially affect it.
    if sum.is_nan() || (sum.is_finite() && sum >= len as f64 * f64::MIN_POSITIVE) {
        return (sum / divisor).sqrt();
    }
    let peak = (0..len).fold(0.0_f64, |p, i| p.max(read(i).abs()));
    if peak == 0.0 || peak.is_infinite() {
        return peak;
    }
    // Divide directly: the reciprocal of a subnormal peak may overflow.
    let scaled = crate::accumulation::sum(len, true, |i| {
        let x = read(i) / peak;
        x * x
    });
    peak * (scaled / divisor).sqrt()
}

/// Euclidean norm or root mean square across all elements.
pub fn magnitude_all(a: &NdArray, rms: bool) -> NdarxResult<f64> {
    statistic_all(a, Statistic::Magnitude { rms })
}

/// Reduce independent vectors along one axis.
pub fn magnitude_axis(a: &NdArray, axis: usize, keepdims: bool, rms: bool) -> NdarxResult<NdArray> {
    // Read adjacent channels together. Each column retains the same pairwise
    // order and rescales independently, including when just one overflows.
    if axis == 0 && a.ndim() == 2 && a.shape()[0] > 0 && matches!(a.shape()[1], 2 | 3 | 4 | 8) {
        let rows = a.shape()[0];
        let width = a.shape()[1];
        if let Some(result) = with_contiguous_typed_slice::<f64, _>(a, |data| {
            use crate::accumulation::sum_columns;
            let square = |x: f64, _: usize| x * x;
            let mut sums = match width {
                2 => sum_columns::<2>(data, square).to_vec(),
                3 => sum_columns::<3>(data, square).to_vec(),
                4 => sum_columns::<4>(data, square).to_vec(),
                8 => sum_columns::<8>(data, square).to_vec(),
                _ => unreachable!(),
            };
            for (j, sum) in sums.iter_mut().enumerate() {
                *sum = finish_magnitude(*sum, rows, rms, |i| data[i * width + j]);
            }
            let shape = if keepdims {
                vec![1, width]
            } else {
                vec![width]
            };
            NdArray::try_from_f64_contiguous_output(sums, shape)
        }) {
            return result;
        }
    }
    statistic_axis(a, axis, keepdims, Statistic::Magnitude { rms })
}

/// Whole-array variance or standard deviation ignoring only NaNs.
pub fn nan_spread_all(a: &NdArray, ddof: usize, std: bool) -> NdarxResult<f64> {
    statistic_all(a, Statistic::Spread { ddof, std })
}

fn statistic_all(a: &NdArray, statistic: Statistic) -> NdarxResult<f64> {
    let bytes = a.read_buffer();
    let read = floating_reader(a, &bytes)?;
    let dense = a.is_c_contiguous() || a.is_f_contiguous();
    let result = statistic.line(a.size(), |i| {
        read(if dense {
            a.offset() + i * a.dtype().itemsize()
        } else {
            logical_offset(a, i)
        })
    });
    Ok(if a.dtype() == DType::Float32 {
        f64::from(result as f32)
    } else {
        result
    })
}

/// Reduce each line independently without compacting or widening the input.
pub fn nan_spread_axis(
    a: &NdArray,
    axis: usize,
    ddof: usize,
    keepdims: bool,
    std: bool,
) -> NdarxResult<NdArray> {
    statistic_axis(a, axis, keepdims, Statistic::Spread { ddof, std })
}

fn statistic_axis(
    a: &NdArray,
    axis: usize,
    keepdims: bool,
    statistic: Statistic,
) -> NdarxResult<NdArray> {
    if axis >= a.ndim() {
        return Err(NdarxError::AxisError {
            axis,
            ndim: a.ndim(),
        });
    }
    let len = a.shape()[axis];
    let mut shape = a.shape().to_vec();
    if keepdims {
        shape[axis] = 1;
    } else {
        shape.remove(axis);
    }
    let size = checked_shape_size(&shape, "floating statistic")?;
    let capacity = checked_nbytes(&shape, a.dtype().itemsize(), "floating statistic")?;
    let bytes = a.read_buffer();
    let read = floating_reader(a, &bytes)?;
    let mut out = try_vec_with_capacity(capacity, "floating statistic")?;
    let stride = a.strides_bytes()[axis];
    for i in 0..size {
        let result = if len == 0 {
            statistic.line(0, |_| unreachable!())
        } else {
            let base = axis_base(a, axis, i);
            statistic.line(len, |j| {
                read(base.wrapping_add_signed(stride.wrapping_mul(j as isize)))
            })
        };
        if a.dtype() == DType::Float32 {
            out.extend_from_slice(&(result as f32).to_ne_bytes());
        } else {
            out.extend_from_slice(&result.to_ne_bytes());
        }
    }
    NdArray::try_from_contiguous_output(out, shape, a.dtype())
}

/// Compute variance of all elements.
///
/// `ddof` is degrees of freedom correction (0 = population, 1 = sample).
/// Compact floating-point inputs use translated deviations, which can
/// differ from NumPy when the unshifted mean loses precision.
pub fn var_all(a: &NdArray, ddof: usize) -> NdarxResult<f64> {
    let size = a.size();
    if size == 0 {
        return Err(NdarxError::ValueError(
            "cannot compute variance of empty array".to_string(),
        ));
    }
    if a.dtype() == DType::Float32 {
        let buffer = a.read_buffer();
        let dense = a.is_c_contiguous() || a.is_f_contiguous();
        if dense {
            if let Some(result) = crate::float32::dense_variance(&buffer, a.offset(), size, ddof) {
                return Ok(f64::from(result));
            }
        }
        return Ok(f64::from(crate::float32::variance(size, ddof, |i| {
            let at = if dense {
                a.offset() + i * 4
            } else {
                logical_offset(a, i)
            };
            crate::float32::read(&buffer, at)
        })));
    }
    if ddof >= size {
        return Ok(f64::NAN);
    }

    // Contiguous fast path: avoid per-element unflatten_index allocation
    if let Some(result) = var_all_contiguous(a, ddof) {
        return Ok(result);
    }

    if a.dtype() == DType::Float64 {
        // Keep all passes on the same storage. Unaligned dense spans use
        // physical order, other views use the logical order of copy_f64_into.
        let buffer = a.read_buffer();
        let dense = a.is_c_contiguous() || a.is_f_contiguous();
        return Ok(variance_f64(size, ddof, |i| {
            let at = if dense {
                a.offset() + i * 8
            } else {
                logical_offset(a, i)
            };
            bytemuck::pod_read_unaligned(&buffer[at..at + 8])
        }));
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

/// Fast contiguous variance on typed slices.
fn var_all_contiguous(a: &NdArray, ddof: usize) -> Option<f64> {
    let size = a.size();
    match a.dtype() {
        DType::Float64 => {
            with_typed_contiguous_span::<f64, _>(a, true, |slice| variance_f64_slice(slice, ddof))
        }
        DType::Int32 => with_contiguous_typed_slice::<i32, _>(a, |slice| {
            let mean = slice.iter().map(|&v| v as f64).sum::<f64>() / size as f64;
            let mut sum_sq = 0.0;
            for &v in slice {
                let d = v as f64 - mean;
                sum_sq += d * d;
            }
            sum_sq / (size - ddof) as f64
        }),
        _ => None,
    }
}

fn variance_f64_slice(values: &[f64], ddof: usize) -> f64 {
    variance_f64(values.len(), ddof, |i| values[i])
}

fn variance_f64(count: usize, ddof: usize, value: impl Fn(usize) -> f64) -> f64 {
    if ddof >= count {
        return f64::NAN;
    }
    squared_deviations(count, count as f64, value) / (count - ddof) as f64
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod global_view_variance_tests {
    use super::*;
    use crate::flags::ArrayFlags;
    use std::sync::Arc;

    #[test]
    fn float64_high_offset_variance_uses_translated_dense_order_even_when_unaligned() {
        let values = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6].map(|value| 1e12 + value);
        let owner = NdArray::from_f64_vec(&values, &[3, 2], DType::Float64).unwrap();
        let expected = var_all(&owner, 1).unwrap();
        // Exact input offsets in units of 2^-13. Keep the fractional
        // center even though it cannot be added back to 1e12 exactly.
        let units = [819., 1638., 2458., 3277., 4096., 4915.];
        let mean = units.iter().sum::<f64>() / 6.;
        let reference =
            units.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / (5. * 8192. * 8192.);
        assert!((expected - reference).abs() < 1e-15);
        assert_eq!(var_all(&owner.transpose(), 1).unwrap(), expected);
        let mut bytes = vec![0; 48 + 8];
        let offset = bytes.as_ptr().align_offset(8) + 1;
        for (target, value) in bytes[offset..offset + 48].chunks_exact_mut(8).zip(values) {
            target.copy_from_slice(&value.to_ne_bytes());
        }
        let unaligned = NdArray::from_raw_parts(
            Arc::new(bytes),
            vec![3, 2],
            vec![16, 8],
            offset,
            DType::Float64,
            ArrayFlags::new_c_owned(&[3, 2]),
        )
        .unwrap();
        assert_eq!(var_all(&unaligned, 1).unwrap(), expected);
        assert_eq!(var_all(&unaligned.transpose(), 1).unwrap(), expected);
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

/// Keep the storage guard alive for a read-only calculation, without copying
/// the input. Consumers that mutate values (median) must explicitly own a copy.
#[inline]
fn with_contiguous_typed_slice<T: NdArrayElement, R>(
    a: &NdArray,
    read: impl FnOnce(&[T]) -> R,
) -> Option<R> {
    with_typed_contiguous_span(a, false, read)
}

#[inline]
fn with_typed_contiguous_span<T: NdArrayElement, R>(
    a: &NdArray,
    allow_fortran: bool,
    read: impl FnOnce(&[T]) -> R,
) -> Option<R> {
    if a.dtype() != T::DTYPE || !(a.is_c_contiguous() || allow_fortran && a.is_f_contiguous()) {
        return None;
    }
    let buffer = a.read_buffer();
    let nbytes = a.size().checked_mul(std::mem::size_of::<T>())?;
    let end = a.offset().checked_add(nbytes)?;
    let logical_bytes = buffer.get(a.offset()..end)?;
    bytemuck::try_cast_slice(logical_bytes).ok().map(read)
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
        DType::Float64 => cumulative_flat_contiguous(a, -0.0f64, |x, y| x + y, "cumsum"),
        DType::Float32 => cumulative_flat_contiguous(a, -0.0f32, |x, y| x + y, "cumsum"),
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
        DType::Float64 => cumulative_axis_contiguous(a, axis, -0.0f64, |x, y| x + y, "cumsum"),
        DType::Float32 => cumulative_axis_contiguous(a, axis, -0.0f32, |x, y| x + y, "cumsum"),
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
) -> NdarxResult<R> {
    debug_assert!(!input.shares_storage(output));

    if input.storage_id() < output.storage_id() {
        let input_buffer = input.read_buffer();
        let mut output_buffer = output.write_buffer()?;
        Ok(operation(&input_buffer, &mut output_buffer))
    } else {
        let mut output_buffer = output.write_buffer()?;
        let input_buffer = input.read_buffer();
        Ok(operation(&input_buffer, &mut output_buffer))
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

    with_ordered_cumulative_buffers(input, output, |input_buffer, output_buffer| {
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
    })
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
            cumulative_into_contiguous(input, output, axis, -0.0f64, |x, y| x + y, "cumsum out")
        }
        DType::Float32 => {
            cumulative_into_contiguous(input, output, axis, -0.0f32, |x, y| x + y, "cumsum out")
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

// A representable standard deviation can have an unrepresentable variance.
// Revisit only exceptional lines. Power-of-two division keeps adjacent large
// inputs distinct and also works when the smallest input is subnormal.
#[cold]
fn scaled_std(a: &NdArray, line: Option<(usize, usize)>, ddof: usize) -> f64 {
    let bytes = a.read_buffer();
    let (count, base, stride) = match line {
        Some((axis, i)) => (
            a.shape()[axis],
            axis_base(a, axis, i),
            Some(a.strides_bytes()[axis]),
        ),
        None => (
            a.size(),
            a.offset(),
            (a.is_c_contiguous() || a.is_f_contiguous()).then_some(a.dtype().itemsize() as isize),
        ),
    };
    let read = |i: usize| {
        let at = match stride {
            Some(step) => base.wrapping_add_signed(step.wrapping_mul(i as isize)),
            None => logical_offset(a, i),
        };
        if a.dtype() == DType::Float32 {
            f64::from(crate::float32::read(&bytes, at))
        } else {
            bytemuck::pod_read_unaligned::<f64>(&bytes[at..at + 8])
        }
    };
    let first = read(0);
    let mut largest = 0.0_f64;
    let mut constant = true;
    for i in 0..count {
        let x = read(i);
        if !x.is_finite() {
            return f64::NAN;
        }
        constant &= x == first;
        largest = largest.max(x.abs());
    }
    if constant {
        return 0.0;
    }
    let scale = f64::from_bits(largest.max(f64::MIN_POSITIVE).to_bits() & (0x7ff_u64 << 52));
    let sum = squared_deviations(count, count as f64, |i| read(i) / scale);
    scale * (sum / (count - ddof) as f64).sqrt()
}

fn finish_std(a: &NdArray, line: Option<(usize, usize)>, ddof: usize, v: f64) -> f64 {
    let single = a.dtype() == DType::Float32;
    let minimum = if single {
        f64::from(f32::MIN_POSITIVE)
    } else {
        f64::MIN_POSITIVE
    };
    if (!v.is_finite() || v < minimum)
        && matches!(a.dtype(), DType::Float32 | DType::Float64)
        && ddof < line.map_or_else(|| a.size(), |(axis, _)| a.shape()[axis])
    {
        let result = scaled_std(a, line, ddof);
        return if single {
            f64::from(result as f32)
        } else {
            result
        };
    }
    if single {
        f64::from((v as f32).sqrt())
    } else {
        v.sqrt()
    }
}

/// Compute standard deviation of all elements.
pub fn std_all(a: &NdArray, ddof: usize) -> NdarxResult<f64> {
    Ok(finish_std(a, None, ddof, var_all(a, ddof)?))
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

    if a.dtype() == DType::Float32 {
        let shape: Vec<usize> = a
            .shape()
            .iter()
            .enumerate()
            .filter_map(|(i, &size)| {
                if i != axis {
                    Some(size)
                } else if keepdims {
                    Some(1)
                } else {
                    None
                }
            })
            .collect();
        let bytes = checked_nbytes(&shape, 4, "Float32 variance output")?;
        let count = checked_shape_size(&shape, "Float32 variance output")?;
        let mut output = try_vec_with_capacity::<u8>(bytes, "Float32 variance output")?;
        let buffer = a.read_buffer();
        let stride = a.strides_bytes()[axis];
        for i in 0..count {
            let base = axis_base(a, axis, i);
            if stride == 4 {
                if let Some(result) = crate::float32::dense_variance(&buffer, base, axis_len, ddof)
                {
                    output.extend_from_slice(&result.to_ne_bytes());
                    continue;
                }
            }
            let base = base as isize;
            let result = crate::float32::variance(axis_len, ddof, |k| {
                crate::float32::read(&buffer, (base + k as isize * stride) as usize)
            });
            output.extend_from_slice(&result.to_ne_bytes());
        }
        return NdArray::try_from_contiguous_output(output, shape, DType::Float32);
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
    let mut out_data = try_vec_with_capacity(out_size, "variance output")?;
    if a.dtype() == DType::Float64 {
        let bytes = a.read_buffer();
        let stride = a.strides_bytes()[axis];
        for i in 0..out_size {
            let base = axis_base(a, axis, i) as isize;
            out_data.push(variance_f64(axis_len, ddof, |k| {
                let at = (base + k as isize * stride) as usize;
                bytemuck::pod_read_unaligned(&bytes[at..at + 8])
            }));
        }
        return NdArray::from_f64_vec(&out_data, &out_shape, DType::Float64);
    }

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

// Accumulate the same squared_deviations trees in adjacent columns
// while each block of rows is hot. Keep the translated center split.
fn dense_column_variances(slab: &[f64], rows: usize, ddof: usize, output: &mut [f64]) {
    use crate::accumulation::{column_centers, pair, sum_columns, BLOCK, COLUMN_TILE};
    let cols = output.len();
    for (index, tile) in output.chunks_mut(COLUMN_TILE).enumerate() {
        let start = index * COLUMN_TILE;
        let centers = column_centers(slab, rows, cols, start);
        let square = |x: f64, j: usize| {
            let (origin, center) = centers[j];
            let d = (x - origin) - center;
            d * d
        };
        match cols {
            2 => tile.copy_from_slice(&sum_columns::<2>(slab, square)),
            8 => tile.copy_from_slice(&sum_columns::<8>(slab, square)),
            _ => {
                tile.fill(0.);
                for block in slab.chunks(BLOCK * cols) {
                    let len = block.len() / cols;
                    for (j, total) in tile.iter_mut().enumerate() {
                        *total += pair(len, 0, &mut |k| square(block[k * cols + start + j], j));
                    }
                }
            }
        }
        for value in tile {
            *value /= (rows - ddof) as f64;
        }
    }
}

/// Contiguous fast path for axis variance on C-contiguous f64 arrays.
fn var_axis_contiguous(
    a: &NdArray,
    axis: usize,
    ddof: usize,
    keepdims: bool,
) -> NdarxResult<Option<NdArray>> {
    with_contiguous_typed_slice::<f64, _>(a, |slice| {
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
        let out_size = outer.checked_mul(inner).ok_or_else(|| {
            NdarxError::ValueError("variance output element count overflow".to_string())
        })?;
        let mut out_data = vec![0.0f64; out_size];

        if ddof >= axis_len {
            out_data.fill(f64::NAN);
        } else if axis_len > crate::accumulation::BLOCK && inner > 1 && outer > 0 {
            for (slab, output) in slice
                .chunks_exact(axis_len * inner)
                .zip(out_data.chunks_mut(inner))
            {
                dense_column_variances(slab, axis_len, ddof, output);
            }
        } else {
            for o in 0..outer {
                for i in 0..inner {
                    let base = o * axis_len * inner + i;
                    out_data[o * inner + i] =
                        variance_f64(axis_len, ddof, |k| slice[base + k * inner]);
                }
            }
        }

        NdArray::from_f64_vec(&out_data, &out_shape, DType::Float64)
    })
    .transpose()
}

/// Compute standard deviation along an axis.
pub fn std_axis(a: &NdArray, axis: usize, ddof: usize, keepdims: bool) -> NdarxResult<NdArray> {
    let var = var_axis(a, axis, ddof, keepdims)?;
    // var_axis always returns a fresh contiguous output, never an input view.
    // Keep fixed-width loads and sqrt in the common loop, particularly
    // for matrices with thousands of short rows.
    if var.dtype() == DType::Float32 {
        for (i, slot) in var.write_buffer()?.chunks_exact_mut(4).enumerate() {
            let v = bytemuck::pod_read_unaligned::<f32>(slot);
            let result = if v.is_normal() {
                v.sqrt()
            } else {
                finish_std(a, Some((axis, i)), ddof, f64::from(v)) as f32
            };
            slot.copy_from_slice(&result.to_ne_bytes());
        }
    } else {
        for (i, slot) in var.write_buffer()?.chunks_exact_mut(8).enumerate() {
            let v = bytemuck::pod_read_unaligned::<f64>(slot);
            let result = if v.is_normal() {
                v.sqrt()
            } else {
                finish_std(a, Some((axis, i)), ddof, v)
            };
            slot.copy_from_slice(&result.to_ne_bytes());
        }
    }
    Ok(var)
}

/// Positive-order forward differences. The facade handles order zero
/// as an identity, without acquiring storage or creating a new handle.
pub fn diff(a: &NdArray, axis: usize, n: usize) -> NdarxResult<NdArray> {
    validate_cumulative_axis(a, Some(axis))?;
    if n == 0 {
        return Err(NdarxError::ValueError(
            "expected positive difference order".into(),
        ));
    }
    match a.dtype() {
        DType::Float64 => diff_typed::<f64>(a, axis, n),
        DType::Float32 => diff_typed::<f32>(a, axis, n),
        _ => Err(NdarxError::ValueError("expected floating input".into())),
    }
}

fn diff_typed<T: TypedCumulativeElement + std::ops::Sub<Output = T>>(
    a: &NdArray,
    axis: usize,
    n: usize,
) -> NdarxResult<NdArray> {
    let mut shape = a.shape().to_vec();
    let len = shape[axis];
    shape[axis] = len.saturating_sub(n);
    if shape[axis] == 0 || a.size() == 0 {
        return build_c_contiguous_array(&shape, a.dtype(), Vec::new());
    }
    let inner = checked_shape_size(&shape[axis + 1..], "diff")?;
    let width = len * inner;
    let outer = a.size() / width;
    let item = std::mem::size_of::<T>();
    let bytes = checked_nbytes(a.shape(), item, "diff")? - outer * inner * item;
    let mut out = pool::try_take_buffer(bytes).map_err(|e| allocation_error("diff", bytes, e))?;
    // Adjacent axis slices overlap. Borrow the owner once, even for a
    // negative stride, and write the differences directly in logical order.
    if with_contiguous_typed_slice::<T, _>(a, |values| {
        for block in values.chunks_exact(width) {
            for (&x, &y) in block.iter().zip(&block[inner..]) {
                out.extend_from_slice(bytemuck::bytes_of(&(y - x)));
            }
        }
    })
    .is_none()
    {
        let source = a.read_buffer();
        for block in 0..outer {
            for i in 0..width - inner {
                let offset = logical_offset(a, block * width + i);
                let next = offset.wrapping_add_signed(a.strides_bytes()[axis]);
                let x = read_typed_cumulative_element::<T>(&source, offset, "diff")?;
                let y = read_typed_cumulative_element::<T>(&source, next, "diff")?;
                out.extend_from_slice(bytemuck::bytes_of(&(y - x)));
            }
        }
    }
    // Compact each later pass forwards. The write cursor never overtakes
    // the current pair. Round after each subtraction in the source dtype.
    let step = inner * item;
    for order in 1..n {
        let span = (len - order) * step;
        let mut dest = 0;
        for block in 0..outer {
            let start = block * span;
            for i in (start..start + span - step).step_by(item) {
                let x = bytemuck::pod_read_unaligned::<T>(&out[i..i + item]);
                let y = bytemuck::pod_read_unaligned::<T>(&out[i + step..i + step + item]);
                out[dest..dest + item].copy_from_slice(bytemuck::bytes_of(&(y - x)));
                dest += item;
            }
        }
        out.truncate(dest);
    }
    build_c_contiguous_array(&shape, a.dtype(), out)
}

/// Cumulative sum along an axis (or flattened if axis is None).
/// Negative zero is the additive identity that preserves a leading -0.0.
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
        DType::Float64 => {
            return cumulative_strided_typed(a, None, -0.0f64, |x, y| x + y, "cumsum")
        }
        DType::Float32 => {
            return cumulative_strided_typed(a, None, -0.0f32, |x, y| x + y, "cumsum")
        }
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
            return cumulative_strided_typed(a, Some(axis), -0.0f64, |x, y| x + y, "cumsum")
        }
        DType::Float32 => {
            return cumulative_strided_typed(a, Some(axis), -0.0f32, |x, y| x + y, "cumsum")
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

// Interpolate from the nearer endpoint. Opposite signs can overflow
// the difference even when the answer is finite.
fn interpolate(lo: f64, hi: f64, t: f64) -> f64 {
    if t == 0.0 || lo == hi {
        return lo;
    }
    let diff = hi - lo;
    if !diff.is_finite() {
        lo * (1.0 - t) + hi * t
    } else if t == 0.5 && lo.abs().max(hi.abs()) <= f64::MAX / 2.0 {
        (lo + hi) / 2.0
    } else if t < 0.5 {
        lo + diff * t
    } else {
        hi - diff * (1.0 - t)
    }
}

fn order_stat(values: &mut [f64], q: f64, sorted: bool) -> f64 {
    let pos = (values.len() - 1) as f64 * q;
    let index = pos.floor() as usize;
    let t = pos - index as f64;
    if sorted {
        return interpolate(values[index], values[pos.ceil() as usize], t);
    }
    let (_, lo, right) = values.select_nth_unstable_by(index, f64::total_cmp);
    if t == 0.0 {
        return *lo;
    }
    let hi = right.iter().copied().fold(f64::INFINITY, f64::min);
    interpolate(*lo, hi, t)
}

fn select_levels<const UNIT: bool>(
    values: &mut [f64],
    levels: &[f64],
    output: &mut [f64],
    stride: usize,
) {
    if values.is_empty() {
        return;
    }
    let sorted = levels.len() > 4;
    if sorted {
        values.sort_unstable_by(f64::total_cmp);
    }
    for (i, &q) in levels.iter().enumerate() {
        output[i * stride] = order_stat(values, if UNIT { q } else { q / 100.0 }, sorted);
    }
}

pub fn percentile_vector(
    values: Vec<f64>,
    levels: &[f64],
    keep: bool,
    list: bool,
) -> NdarxResult<NdArray> {
    percentile_vector_with_policy(values, levels, keep, list, false)
}

/// The adapter owns this snapshot. Reuse it directly as selection scratch.
pub fn percentile_vector_with_policy(
    values: Vec<f64>,
    levels: &[f64],
    keep: bool,
    list: bool,
    omit_nan: bool,
) -> NdarxResult<NdArray> {
    select_vector_with_policy::<false>(values, levels, keep, list, omit_nan)
}

/// UNIT accepts fractions directly so exact sample indices survive rounding.
pub fn select_vector_with_policy<const UNIT: bool>(
    mut values: Vec<f64>,
    levels: &[f64],
    keep: bool,
    list: bool,
    omit_nan: bool,
) -> NdarxResult<NdArray> {
    let limit = if UNIT { 1.0 } else { 100.0 };
    if values.is_empty()
        || (!list && levels.len() != 1)
        || levels.iter().any(|q| !(0.0..=limit).contains(q))
    {
        return Err(NdarxError::ValueError(format!(
            "expected nonempty data and levels in [0, {limit}]"
        )));
    }
    let mut shape = Vec::new();
    if list {
        shape.push(levels.len());
    }
    if keep {
        shape.push(1);
    }
    let mut output = try_vec_with_capacity(levels.len(), "percentile output")?;
    output.resize(levels.len(), f64::NAN);
    if omit_nan {
        values.retain(|v| !v.is_nan());
        select_levels::<UNIT>(&mut values, levels, &mut output, 1);
    } else if !values.iter().any(|x| x.is_nan()) {
        select_levels::<UNIT>(&mut values, levels, &mut output, 1);
    }
    NdArray::from_f64_vec_owned(output, &shape, DType::Float64)
}

pub fn percentile(
    a: &NdArray,
    levels: &[f64],
    axis: Option<usize>,
    keep: bool,
    list: bool,
) -> NdarxResult<NdArray> {
    percentile_with_policy(a, levels, axis, keep, list, false)
}

/// Reduce a contiguous Float64 array over one axis or all elements.
/// A list of percentile levels contributes a leading output dimension.
pub fn percentile_with_policy(
    a: &NdArray,
    levels: &[f64],
    axis: Option<usize>,
    keep: bool,
    list: bool,
    omit_nan: bool,
) -> NdarxResult<NdArray> {
    select_with_policy::<false>(a, levels, axis, keep, list, omit_nan)
}

/// UNIT accepts fractions directly so exact sample indices survive rounding.
pub fn select_with_policy<const UNIT: bool>(
    a: &NdArray,
    levels: &[f64],
    axis: Option<usize>,
    keep: bool,
    list: bool,
    omit_nan: bool,
) -> NdarxResult<NdArray> {
    let limit = if UNIT { 1.0 } else { 100.0 };
    if a.dtype() != DType::Float64
        || !a.is_c_contiguous()
        || (!list && levels.len() != 1)
        || levels.iter().any(|q| !(0.0..=limit).contains(q))
    {
        return Err(NdarxError::ValueError(format!(
            "expected contiguous Float64 data and levels in [0, {limit}]"
        )));
    }
    let mut shape = a.shape().to_vec();
    let width = if let Some(ax) = axis {
        if ax >= shape.len() {
            return Err(NdarxError::ValueError("invalid percentile axis".into()));
        }
        if keep {
            std::mem::replace(&mut shape[ax], 1)
        } else {
            shape.remove(ax)
        }
    } else {
        shape.clear();
        a.size()
    };
    if width == 0 {
        return Err(NdarxError::ValueError(
            "cannot reduce an empty percentile domain".into(),
        ));
    }
    if list {
        shape.insert(0, levels.len());
    }
    let count = checked_shape_size(&shape, "percentile output")?;
    if count == 0 {
        return NdArray::try_zeros(&shape, DType::Float64);
    }
    let stride = match axis {
        Some(ax) => checked_shape_size(&a.shape()[ax + 1..], "percentile stride")?,
        None => 1,
    };
    let groups = count / levels.len();
    let mut output = try_vec_with_capacity(count, "percentile output")?;
    output.resize(count, f64::NAN);
    let mut scratch = try_vec_with_capacity(width, "percentile scratch")?;
    let compact = cfg!(target_arch = "wasm32") && omit_nan && groups > 1;
    if compact {
        scratch.resize(width, 0.0);
    }
    let mut reduce = |src: &[f64]| {
        for group in 0..groups {
            let base = group / stride * stride * width + group % stride;
            if compact {
                // Reuse initialized slots across slices. A NaN leaves the
                // cursor in place, so only the valid prefix enters selection.
                let mut n = 0;
                for &x in src[base..].iter().step_by(stride).take(width) {
                    scratch[n] = x;
                    n += usize::from(!x.is_nan());
                }
                select_levels::<UNIT>(&mut scratch[..n], levels, &mut output[group..], groups);
                continue;
            }
            scratch.clear();
            if omit_nan {
                // Compact while gathering. Reuse one column across all slices.
                for i in 0..width {
                    let x = src[base + i * stride];
                    if !x.is_nan() {
                        scratch.push(x);
                    }
                }
            } else if stride == 1 {
                scratch.extend_from_slice(&src[base..base + width]);
            } else {
                scratch.extend((0..width).map(|i| src[base + i * stride]));
            }
            if omit_nan || !scratch.iter().any(|x| x.is_nan()) {
                select_levels::<UNIT>(&mut scratch, levels, &mut output[group..], groups);
            }
        }
    };
    if with_contiguous_typed_slice::<f64, _>(a, &mut reduce).is_none() {
        reduce(&a.to_f64_vec()?);
    }
    NdArray::from_f64_vec_owned(output, &shape, DType::Float64)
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
    let mut values: Vec<f64> =
        if let Some(slice) = with_contiguous_typed_slice::<f64, _>(a, <[f64]>::to_vec) {
            slice
        } else if let Some(values) = with_contiguous_typed_slice::<f32, _>(a, |slice| {
            slice.iter().map(|&v| v as f64).collect()
        }) {
            values
        } else if let Some(values) = with_contiguous_typed_slice::<i32, _>(a, |slice| {
            slice.iter().map(|&v| v as f64).collect()
        }) {
            values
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
    Ok(order_stat(&mut values, 0.5, false))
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
    fn tiled_variances_match_individual_lines_in_offset_slabs() -> NdarxResult<()> {
        use crate::accumulation::BLOCK;
        for (rows, cols) in [
            (BLOCK, 2),
            (BLOCK + 7, 2),
            (2 * BLOCK + 129, 8),
            (BLOCK + 1, 8),
            (2 * BLOCK, 3),
            (2 * BLOCK + 131, 11),
        ] {
            let data: Vec<_> = (0..3 * rows * cols)
                .map(|i| {
                    let r = i / cols % rows;
                    let slab = i / (rows * cols);
                    match i % cols {
                        0 => 1e16 + ((r + slab) % 2) as f64 * 2.,
                        1 => [-1e16, 3., 1e16, -0.][(r + slab) % 4],
                        2 if r == rows - 1 => -1e12,
                        2 => 1e12 + (r % 7) as f64,
                        3 if r == BLOCK => f64::NAN,
                        4 if r == 1 => f64::INFINITY,
                        5 => -0.,
                        6 => ((r + slab) % 7) as f64 * 1e-160,
                        _ => ((i * 13) % 211) as f64 / 11. - 10.,
                    }
                })
                .collect();
            let owner = NdArray::from_f64_vec(&data, &[3, rows, cols], DType::Float64)?;
            let view = owner.slice_axis(0, Some(1), None, 1)?;
            assert!(view.is_c_contiguous() && view.offset() > 0);
            for ddof in [0, 1, rows - 1, rows] {
                let var = var_axis(&view, 1, ddof, true)?;
                let std = std_axis(&view, 1, ddof, false)?;
                assert_eq!(var.shape(), &[2, 1, cols]);
                assert_eq!(std.shape(), &[2, cols]);
                for slab in 0..2 {
                    for j in 0..cols {
                        let base = (slab + 1) * rows * cols + j;
                        let expected = variance_f64(rows, ddof, |r| data[base + r * cols]);
                        // Column 6 has a quantized subnormal variance. Compute
                        // its spread independently in integer units of 1e-160.
                        let standard = if j == 6 && ddof < rows {
                            let (mut sum, mut squares) = (0., 0.);
                            for r in 0..rows {
                                let unit = ((r + slab + 1) % 7) as f64;
                                sum += unit;
                                squares += unit * unit;
                            }
                            let reference =
                                ((squares - sum * sum / rows as f64) / (rows - ddof) as f64).sqrt()
                                    * 1e-160;
                            assert!((std.item(&[slab, j])? / reference - 1.).abs() < 2e-15);
                            std_all(
                                &NdArray::from_f64_vec(
                                    &(0..rows).map(|r| data[base + r * cols]).collect::<Vec<_>>(),
                                    &[rows],
                                    DType::Float64,
                                )?,
                                ddof,
                            )?
                        } else {
                            expected.sqrt()
                        };
                        for (actual, target) in [
                            (var.item(&[slab, 0, j])?, expected),
                            (std.item(&[slab, j])?, standard),
                        ] {
                            assert!(
                                actual.to_bits() == target.to_bits()
                                    || actual.is_nan() && target.is_nan(),
                                "{rows} × {cols}, slab {slab}, column {j}, ddof {ddof}"
                            );
                        }
                    }
                }
            }
        }
        Ok(())
    }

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
    fn borrowed_statistics_preserve_offset_views_and_sorting_ownership() {
        for dtype in [DType::Float64, DType::Float32, DType::Int32] {
            let values: Vec<f64> = (0..35).map(|i| f64::from((i * 13) % 29 - 14)).collect();
            let owner = NdArray::from_f64_vec(&values, &[5, 7], dtype).unwrap();
            let view = owner.slice_axis(0, Some(1), Some(4), 1).unwrap();
            assert!(view.offset() > 0 && view.is_c_contiguous());
            let logical = view.to_f64_vec().unwrap();
            let variance = |line: &[f64], ddof: usize| {
                if dtype == DType::Float32 {
                    let mean = line.iter().map(|&v| v as f32).sum::<f32>() / line.len() as f32;
                    let squared = line
                        .iter()
                        .map(|&v| {
                            let d = v as f32 - mean;
                            d * d
                        })
                        .sum::<f32>();
                    return f64::from(squared / line.len().saturating_sub(ddof) as f32);
                }
                if ddof >= line.len() {
                    return f64::NAN;
                }
                let mean = line.iter().sum::<f64>() / line.len() as f64;
                line.iter()
                    .map(|value| (value - mean) * (value - mean))
                    .sum::<f64>()
                    / (line.len() - ddof) as f64
            };
            // Float32's frozen default intentionally rounds every arithmetic
            // step. Independent sequential reference and pairwise grouping
            // can differ by an ulp; Float64/integer expectations stay exact.
            let equal = |actual: f64, expected: f64| {
                actual.to_bits() == expected.to_bits()
                    || actual.is_nan() && expected.is_nan()
                    || dtype == DType::Float32
                        && (actual - expected).abs()
                            <= expected.abs() * 4. * f64::from(f32::EPSILON)
            };
            for ddof in [0, 1, logical.len()] {
                let expected = variance(&logical, ddof);
                let actual = var_all(&view, ddof).unwrap();
                assert!(equal(actual, expected));
                let actual = std_all(&view, ddof).unwrap();
                assert!(equal(actual, expected.sqrt()));
            }
            for axis in [0, 1] {
                for keepdims in [false, true] {
                    for ddof in [0, 1, view.shape()[axis]] {
                        let output = var_axis(&view, axis, ddof, keepdims).unwrap();
                        let standard = std_axis(&view, axis, ddof, keepdims).unwrap();
                        let shape = match (axis, keepdims) {
                            (0, false) => vec![7],
                            (0, true) => vec![1, 7],
                            (1, false) => vec![3],
                            _ => vec![3, 1],
                        };
                        assert_eq!(output.shape(), shape);
                        assert_eq!(standard.shape(), shape);
                        assert!(!output.shares_storage(&owner) && !standard.shares_storage(&owner));
                        for (index, (&actual, &std)) in output
                            .to_f64_vec()
                            .unwrap()
                            .iter()
                            .zip(standard.to_f64_vec().unwrap().iter())
                            .enumerate()
                        {
                            let line: Vec<f64> = (0..view.shape()[axis])
                                .map(|k| {
                                    if axis == 0 {
                                        logical[k * 7 + index]
                                    } else {
                                        logical[index * 7 + k]
                                    }
                                })
                                .collect();
                            let expected = variance(&line, ddof);
                            assert!(equal(actual, expected));
                            assert!(equal(std, expected.sqrt()));
                        }
                    }
                }
            }
            let mut sorted = logical;
            sorted.sort_by(f64::total_cmp);
            assert_eq!(median_all(&view).unwrap(), sorted[sorted.len() / 2]);
            assert_eq!(
                owner.to_f64_vec().unwrap(),
                values,
                "median must sort an owned copy"
            );
            owner.set_item_scalar(&[1, 0], 123.0).unwrap();
            assert_eq!(
                view.item(&[0, 0]).unwrap(),
                123.0,
                "borrowed read guard must be released"
            );
        }
    }

    #[test]
    fn borrowed_statistics_preserve_ieee_and_empty_domain_behavior() {
        for values in [
            vec![0.0, -0.0, 0.0],
            vec![1.0, f64::NAN, 2.0],
            vec![f64::INFINITY, 1.0, 2.0],
            vec![f64::NEG_INFINITY, 1.0, 2.0],
        ] {
            for dtype in [DType::Float64, DType::Float32] {
                let input = NdArray::from_f64_vec(&values, &[3], dtype).unwrap();
                let expected_nan = values.iter().any(|value| !value.is_finite());
                for value in [
                    var_all(&input, 0).unwrap(),
                    std_all(&input, 0).unwrap(),
                    var_axis(&input, 0, 0, false).unwrap().item(&[]).unwrap(),
                    std_axis(&input, 0, 0, false).unwrap().item(&[]).unwrap(),
                ] {
                    if expected_nan {
                        assert!(value.is_nan());
                    } else {
                        assert_eq!(value.to_bits(), 0.0f64.to_bits());
                    }
                }
            }
        }
        let empty = NdArray::try_zeros(&[2, 0, 3], DType::Float64).unwrap();
        assert!(var_all(&empty, 0).is_err());
        assert!(std_all(&empty, 0).is_err());
        assert!(var_axis(&empty, 1, 0, false).is_err());
        assert!(std_axis(&empty, 1, 0, false).is_err());
        for operation in [var_axis, std_axis] {
            assert_eq!(operation(&empty, 0, 0, false).unwrap().shape(), &[0, 3]);
            assert_eq!(operation(&empty, 2, 0, true).unwrap().shape(), &[2, 0, 1]);
        }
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
    fn percentile_extremes_and_input_ownership() {
        let a = NdArray::from_f64_vec(&[f64::MAX, -f64::MAX], &[2], DType::Float64).unwrap();
        let q = percentile(&a, &[50., 100., 0.], None, false, true).unwrap();
        assert_eq!(q.to_f64_vec().unwrap(), [0., f64::MAX, -f64::MAX]);
        assert_eq!(a.to_f64_vec().unwrap(), [f64::MAX, -f64::MAX]);
        let b = NdArray::from_f64_vec(&[f64::MAX, f64::MAX], &[2], DType::Float64).unwrap();
        assert_eq!(median_all(&b).unwrap(), f64::MAX);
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
