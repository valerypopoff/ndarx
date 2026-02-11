// Concatenation and stacking operations
//
// Implements: concatenate, stack, vstack, hstack, split, vsplit, hsplit

use crate::dtype;
use crate::error::{NdarxError, NdarxResult};
use crate::ndarray::NdArray;

/// Concatenate arrays along an existing axis.
///
/// All arrays must have the same shape except along the concatenation axis.
pub fn concatenate(arrays: &[&NdArray], axis: usize) -> NdarxResult<NdArray> {
    if arrays.is_empty() {
        return Err(NdarxError::ValueError(
            "need at least one array to concatenate".to_string(),
        ));
    }

    let ndim = arrays[0].ndim();
    if ndim == 0 {
        return Err(NdarxError::ValueError(
            "zero-dimensional arrays cannot be concatenated".to_string(),
        ));
    }
    if axis >= ndim {
        return Err(NdarxError::AxisError {
            axis,
            ndim,
        });
    }

    // Validate shapes match on all non-concat axes
    let ref_shape = arrays[0].shape();
    for (i, arr) in arrays.iter().enumerate().skip(1) {
        if arr.ndim() != ndim {
            return Err(NdarxError::ValueError(format!(
                "all input arrays must have same number of dimensions, but array at index {i} has {} (expected {ndim})",
                arr.ndim()
            )));
        }
        for (d, (&ref_dim, &arr_dim)) in ref_shape.iter().zip(arr.shape().iter()).enumerate() {
            if d != axis && arr_dim != ref_dim {
                return Err(NdarxError::ValueError(format!(
                    "all input array dimensions except for the concatenation axis must match exactly, but along dimension {d}, the array at index {i} has size {arr_dim} (expected {ref_dim})"
                )));
            }
        }
    }

    // Promote dtypes across all inputs (NumPy behavior)
    let mut out_dtype = arrays[0].dtype();
    for arr in arrays.iter().skip(1) {
        out_dtype = dtype::promote(out_dtype, arr.dtype());
    }

    // Compute output shape
    let mut out_shape = ref_shape.to_vec();
    out_shape[axis] = arrays.iter().map(|a| a.shape()[axis]).sum();

    // Build output data
    let out_size: usize = out_shape.iter().product();
    let mut out_data = Vec::with_capacity(out_size);

    // For each position in the output, figure out which source array and index it comes from
    let mut indices = vec![0usize; ndim];
    for _ in 0..out_size {
        // Determine which array this output position belongs to
        let mut axis_pos = indices[axis];
        let mut source_arr = 0;
        for (i, arr) in arrays.iter().enumerate() {
            let arr_axis_len = arr.shape()[axis];
            if axis_pos < arr_axis_len {
                source_arr = i;
                break;
            }
            axis_pos -= arr_axis_len;
        }

        let mut src_indices = indices.clone();
        src_indices[axis] = axis_pos;
        out_data.push(arrays[source_arr].item(&src_indices)?);

        // Increment indices
        for d in (0..ndim).rev() {
            indices[d] += 1;
            if indices[d] < out_shape[d] {
                break;
            }
            indices[d] = 0;
        }
    }

    NdArray::from_f64_vec(&out_data, &out_shape, out_dtype)
}

/// Stack arrays along a new axis.
///
/// All arrays must have the same shape. The output has one more dimension.
pub fn stack(arrays: &[&NdArray], axis: usize) -> NdarxResult<NdArray> {
    if arrays.is_empty() {
        return Err(NdarxError::ValueError(
            "need at least one array to stack".to_string(),
        ));
    }

    let ndim = arrays[0].ndim();
    if axis > ndim {
        return Err(NdarxError::AxisError {
            axis,
            ndim: ndim + 1,
        });
    }

    // Validate all shapes match
    let ref_shape = arrays[0].shape();
    for (i, arr) in arrays.iter().enumerate().skip(1) {
        if arr.shape() != ref_shape {
            return Err(NdarxError::ValueError(format!(
                "all input arrays must have the same shape, but array at index {i} has shape {:?} (expected {:?})",
                arr.shape(), ref_shape
            )));
        }
    }

    // Promote dtypes across all inputs (NumPy behavior)
    let mut out_dtype = arrays[0].dtype();
    for arr in arrays.iter().skip(1) {
        out_dtype = dtype::promote(out_dtype, arr.dtype());
    }

    // Build output shape: insert len(arrays) at the axis position
    let mut out_shape = Vec::with_capacity(ndim + 1);
    for &dim in &ref_shape[..axis] {
        out_shape.push(dim);
    }
    out_shape.push(arrays.len());
    for &dim in &ref_shape[axis..] {
        out_shape.push(dim);
    }

    let out_ndim = out_shape.len();
    let out_size: usize = out_shape.iter().product();
    let mut out_data = Vec::with_capacity(out_size);

    let mut indices = vec![0usize; out_ndim];
    for _ in 0..out_size {
        let arr_idx = indices[axis];
        let mut src_indices: Vec<usize> = Vec::with_capacity(ndim);
        for (d, &idx) in indices.iter().enumerate() {
            if d != axis {
                src_indices.push(idx);
            }
        }
        out_data.push(arrays[arr_idx].item(&src_indices)?);

        for d in (0..out_ndim).rev() {
            indices[d] += 1;
            if indices[d] < out_shape[d] {
                break;
            }
            indices[d] = 0;
        }
    }

    NdArray::from_f64_vec(&out_data, &out_shape, out_dtype)
}

/// Vertical stack (row-wise). Equivalent to concatenate along axis 0.
/// 1-D arrays are promoted to 2-D (1, n) before concatenation.
pub fn vstack(arrays: &[&NdArray]) -> NdarxResult<NdArray> {
    if arrays.is_empty() {
        return Err(NdarxError::ValueError(
            "need at least one array to vstack".to_string(),
        ));
    }

    // If all 1-D, reshape each to (1, n) then concatenate along axis 0
    let all_1d = arrays.iter().all(|a| a.ndim() == 1);
    if all_1d {
        let reshaped: Vec<NdArray> = arrays
            .iter()
            .map(|a| {
                let n = a.shape()[0];
                a.reshape(&[1, n as isize])
            })
            .collect::<NdarxResult<Vec<_>>>()?;
        let refs: Vec<&NdArray> = reshaped.iter().collect();
        return concatenate(&refs, 0);
    }

    concatenate(arrays, 0)
}

/// Horizontal stack (column-wise). Equivalent to concatenate along axis 1 for 2-D+.
/// For 1-D arrays, concatenates along axis 0.
pub fn hstack(arrays: &[&NdArray]) -> NdarxResult<NdArray> {
    if arrays.is_empty() {
        return Err(NdarxError::ValueError(
            "need at least one array to hstack".to_string(),
        ));
    }

    let ndim = arrays[0].ndim();
    if ndim == 1 {
        concatenate(arrays, 0)
    } else {
        concatenate(arrays, 1)
    }
}

/// Split an array into sub-arrays along an axis.
///
/// `indices_or_sections`: if a single number, split into that many equal parts.
/// If a list of indices, split at those positions.
pub fn split(
    a: &NdArray,
    indices: &[usize],
    axis: usize,
) -> NdarxResult<Vec<NdArray>> {
    let ndim = a.ndim();
    if axis >= ndim {
        return Err(NdarxError::AxisError {
            axis,
            ndim,
        });
    }

    let axis_len = a.shape()[axis];
    let mut result = Vec::new();
    let mut prev = 0;

    for &idx in indices {
        let end = idx.min(axis_len);
        result.push(slice_along_axis(a, axis, prev, end)?);
        prev = end;
    }
    // Last segment
    result.push(slice_along_axis(a, axis, prev, axis_len)?);

    Ok(result)
}

/// Split into equal sections along an axis.
pub fn split_equal(a: &NdArray, sections: usize, axis: usize) -> NdarxResult<Vec<NdArray>> {
    if sections == 0 {
        return Err(NdarxError::ValueError(
            "number of sections must be greater than 0".to_string(),
        ));
    }
    let ndim = a.ndim();
    if axis >= ndim {
        return Err(NdarxError::AxisError {
            axis,
            ndim,
        });
    }
    let axis_len = a.shape()[axis];
    if !axis_len.is_multiple_of(sections) {
        return Err(NdarxError::ValueError(format!(
            "array split does not result in an equal division: axis {axis} has length {axis_len}, cannot split into {sections} equal parts"
        )));
    }

    let chunk = axis_len / sections;
    let mut indices = Vec::with_capacity(sections - 1);
    for i in 1..sections {
        indices.push(i * chunk);
    }
    split(a, &indices, axis)
}

/// Extract a sub-array by slicing along one axis [start..end].
fn slice_along_axis(a: &NdArray, axis: usize, start: usize, end: usize) -> NdarxResult<NdArray> {
    let ndim = a.ndim();
    let shape = a.shape();
    let slice_len = end.saturating_sub(start);

    let mut out_shape = shape.to_vec();
    out_shape[axis] = slice_len;

    let out_size: usize = out_shape.iter().product();
    let mut out_data = Vec::with_capacity(out_size);

    let mut indices = vec![0usize; ndim];
    for _ in 0..out_size {
        let mut src_indices = indices.clone();
        src_indices[axis] += start;
        out_data.push(a.item(&src_indices)?);

        for d in (0..ndim).rev() {
            indices[d] += 1;
            if indices[d] < out_shape[d] {
                break;
            }
            indices[d] = 0;
        }
    }

    NdArray::from_f64_vec(&out_data, &out_shape, a.dtype())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dtype::DType;

    #[test]
    fn test_concatenate_1d() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let b = NdArray::from_f64_vec(&[4.0, 5.0], &[2], DType::Float64).unwrap();
        let result = concatenate(&[&a, &b], 0).unwrap();
        assert_eq!(result.shape(), &[5]);
        assert!((result.item(&[3]).unwrap() - 4.0).abs() < 1e-10);
        assert!((result.item(&[4]).unwrap() - 5.0).abs() < 1e-10);
    }

    #[test]
    fn test_concatenate_2d_axis0() {
        let a =
            NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
                .unwrap();
        let b = NdArray::from_f64_vec(&[7.0, 8.0, 9.0], &[1, 3], DType::Float64).unwrap();
        let result = concatenate(&[&a, &b], 0).unwrap();
        assert_eq!(result.shape(), &[3, 3]);
        assert!((result.item(&[2, 0]).unwrap() - 7.0).abs() < 1e-10);
    }

    #[test]
    fn test_stack_1d() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let b = NdArray::from_f64_vec(&[4.0, 5.0, 6.0], &[3], DType::Float64).unwrap();
        let result = stack(&[&a, &b], 0).unwrap();
        assert_eq!(result.shape(), &[2, 3]);
        assert!((result.item(&[0, 0]).unwrap() - 1.0).abs() < 1e-10);
        assert!((result.item(&[1, 0]).unwrap() - 4.0).abs() < 1e-10);
    }

    #[test]
    fn test_vstack() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let b = NdArray::from_f64_vec(&[4.0, 5.0, 6.0], &[3], DType::Float64).unwrap();
        let result = vstack(&[&a, &b]).unwrap();
        assert_eq!(result.shape(), &[2, 3]);
    }

    #[test]
    fn test_hstack_1d() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0], &[2], DType::Float64).unwrap();
        let b = NdArray::from_f64_vec(&[3.0, 4.0], &[2], DType::Float64).unwrap();
        let result = hstack(&[&a, &b]).unwrap();
        assert_eq!(result.shape(), &[4]);
    }

    #[test]
    fn test_split() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[6], DType::Float64)
            .unwrap();
        let parts = split(&a, &[2, 4], 0).unwrap();
        assert_eq!(parts.len(), 3);
        assert_eq!(parts[0].shape(), &[2]);
        assert_eq!(parts[1].shape(), &[2]);
        assert_eq!(parts[2].shape(), &[2]);
    }

    #[test]
    fn test_split_equal() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[6], DType::Float64)
            .unwrap();
        let parts = split_equal(&a, 3, 0).unwrap();
        assert_eq!(parts.len(), 3);
        assert_eq!(parts[0].shape(), &[2]);
    }
}
