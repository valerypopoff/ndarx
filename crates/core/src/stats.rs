// Statistical functions: std, var, cumsum, cumprod, median
//
// Implements NumPy-compatible statistical operations.

use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};
use crate::ndarray::NdArray;
use crate::reduce::{reduce_to_scalar, ReduceOp};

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
    let mean = reduce_to_scalar(ReduceOp::Mean, a)?;
    let mut sum_sq = 0.0;
    for i in 0..size {
        let v = read_element_f64(a, i)?;
        let diff = v - mean;
        sum_sq += diff * diff;
    }
    Ok(sum_sq / (size - ddof) as f64)
}

/// Compute standard deviation of all elements.
pub fn std_all(a: &NdArray, ddof: usize) -> NdarxResult<f64> {
    var_all(a, ddof).map(|v| v.sqrt())
}

/// Compute variance along an axis. Returns a new array.
pub fn var_axis(a: &NdArray, axis: usize, ddof: usize, keepdims: bool) -> NdarxResult<NdArray> {
    let ndim = a.ndim();
    if axis >= ndim {
        return Err(NdarxError::AxisError {
            axis,
            ndim,
        });
    }

    let axis_len = a.shape()[axis];
    if axis_len == 0 {
        return Err(NdarxError::ValueError(
            "cannot compute variance along zero-length axis".to_string(),
        ));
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

    let out_size: usize = if out_shape.is_empty() {
        1
    } else {
        out_shape.iter().product()
    };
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
        let variance = if denom == 0.0 { f64::NAN } else { sum_sq / denom };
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

/// Compute standard deviation along an axis.
pub fn std_axis(a: &NdArray, axis: usize, ddof: usize, keepdims: bool) -> NdarxResult<NdArray> {
    let var = var_axis(a, axis, ddof, keepdims)?;
    // Apply sqrt elementwise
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
    let size = a.size();
    let mut result = Vec::with_capacity(size);
    let mut acc = 0.0;
    for i in 0..size {
        let v = read_element_f64(a, i)?;
        acc += v;
        result.push(acc);
    }
    NdArray::from_f64_vec(&result, &[size], DType::Float64)
}

fn cumprod_flat(a: &NdArray) -> NdarxResult<NdArray> {
    let size = a.size();
    let mut result = Vec::with_capacity(size);
    let mut acc = 1.0;
    for i in 0..size {
        let v = read_element_f64(a, i)?;
        acc *= v;
        result.push(acc);
    }
    NdArray::from_f64_vec(&result, &[size], DType::Float64)
}

fn cumsum_axis(a: &NdArray, axis: usize) -> NdarxResult<NdArray> {
    let ndim = a.ndim();
    if axis >= ndim {
        return Err(NdarxError::AxisError {
            axis,
            ndim,
        });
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

    NdArray::from_f64_vec(&out_data, &shape, DType::Float64)
}

fn cumprod_axis(a: &NdArray, axis: usize) -> NdarxResult<NdArray> {
    let ndim = a.ndim();
    if axis >= ndim {
        return Err(NdarxError::AxisError {
            axis,
            ndim,
        });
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

    NdArray::from_f64_vec(&out_data, &shape, DType::Float64)
}

/// Compute median of all elements.
pub fn median_all(a: &NdArray) -> NdarxResult<f64> {
    let size = a.size();
    if size == 0 {
        return Err(NdarxError::ValueError(
            "cannot compute median of empty array".to_string(),
        ));
    }

    let mut values = Vec::with_capacity(size);
    for i in 0..size {
        values.push(read_element_f64(a, i)?);
    }
    values.sort_unstable_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));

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
        let a =
            NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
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
}
