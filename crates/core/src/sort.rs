// Sorting and searching operations
//
// Implements: sort, argsort, searchsorted

use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};
use crate::ndarray::NdArray;
use crate::pool;
use crate::shape::checked_shape_size;

fn build_c_contiguous_f64_array(shape: &[usize], out_buffer: Vec<u8>) -> NdarxResult<NdArray> {
    NdArray::try_from_contiguous_output(out_buffer, shape.to_vec(), DType::Float64)
}

#[inline]
fn numpy_f64_cmp(a: &f64, b: &f64) -> std::cmp::Ordering {
    match (a.is_nan(), b.is_nan()) {
        (true, true) => std::cmp::Ordering::Equal,
        (true, false) => std::cmp::Ordering::Greater,
        (false, true) => std::cmp::Ordering::Less,
        (false, false) => a.total_cmp(b),
    }
}

#[inline]
fn sort_f64_with_numpy_nan_semantics(values: &mut [f64]) {
    #[cfg(feature = "parallel")]
    const PAR_SORT_MIN_LEN: usize = 500_000;

    // Hot path for benchmark/common finite-only data.
    // Fallback preserves NaN-last ordering semantics.
    if values.iter().any(|x| x.is_nan()) {
        values.sort_unstable_by(numpy_f64_cmp);
    } else {
        #[cfg(feature = "parallel")]
        {
            if values.len() >= PAR_SORT_MIN_LEN && rayon::current_num_threads() > 1 {
                use rayon::prelude::*;
                values.par_sort_unstable_by(|a, b| a.total_cmp(b));
                return;
            }
        }
        values.sort_unstable_by(|a, b| a.total_cmp(b));
    }
}

/// Sort an array along an axis (or flattened).
/// Returns a new sorted array.
pub fn sort(a: &NdArray, axis: Option<isize>) -> NdarxResult<NdArray> {
    match axis {
        None => sort_flat(a),
        Some(ax) => {
            let ndim = a.ndim();
            let norm_ax = normalize_axis(ax, ndim)?;
            sort_axis(a, norm_ax)
        }
    }
}

/// Return the indices that would sort an array.
pub fn argsort(a: &NdArray, axis: Option<isize>) -> NdarxResult<NdArray> {
    match axis {
        None => argsort_flat(a),
        Some(ax) => {
            let ndim = a.ndim();
            let norm_ax = normalize_axis(ax, ndim)?;
            argsort_axis(a, norm_ax)
        }
    }
}

/// Binary search in a sorted 1-D array.
///
/// Returns indices where values should be inserted to maintain order.
/// `side`: "left" or "right" (default "left").
pub fn searchsorted(a: &NdArray, v: &NdArray, side: &str) -> NdarxResult<NdArray> {
    if a.ndim() != 1 {
        return Err(NdarxError::ValueError(
            "searchsorted requires a 1-D sorted array".to_string(),
        ));
    }
    if side != "left" && side != "right" {
        return Err(NdarxError::ValueError(format!(
            "searchsorted side must be 'left' or 'right', got '{side}'"
        )));
    }

    let n = a.shape()[0];
    let sorted_vals: Vec<f64> = (0..n)
        .map(|i| a.item(&[i]))
        .collect::<NdarxResult<Vec<_>>>()?;

    let v_size = v.size();
    let mut result = Vec::with_capacity(v_size);

    for i in 0..v_size {
        let indices = unflatten_index(i, v.shape());
        let val = v.item(&indices)?;

        let idx = match side {
            "right" => {
                // Find rightmost position where val could be inserted.
                // NaN sorts to end: all non-NaN values come before NaN,
                // and NaN <= NaN is treated as true.
                // Predicate must be monotonic: true, ..., true, false, ..., false.
                sorted_vals.partition_point(|&x| x <= val || val.is_nan())
            }
            _ => {
                // "left" — find leftmost position.
                // NaN sorts to end: non-NaN < NaN is true, NaN < NaN is false.
                sorted_vals.partition_point(|&x| if val.is_nan() { !x.is_nan() } else { x < val })
            }
        };
        result.push(idx as f64);
    }

    let out_shape = v.shape().to_vec();
    NdArray::from_f64_vec(&result, &out_shape, DType::Float64)
}

fn sort_flat(a: &NdArray) -> NdarxResult<NdArray> {
    let size = a.size();

    // Fast path: contiguous float64 — extract typed slice, sort, rebuild bytes directly
    if a.is_c_contiguous() && a.offset() == 0 && a.dtype() == DType::Float64 {
        let buffer = a.read_buffer();
        if let Ok(src) = bytemuck::try_cast_slice::<u8, f64>(&buffer) {
            let mut values = src[..size].to_vec();
            sort_f64_with_numpy_nan_semantics(&mut values);
            return build_c_contiguous_f64_array(&[size], pool::vec_f64_into_bytes(values));
        }
    }

    // Generic path for non-contiguous or non-float64 arrays
    let mut values = Vec::with_capacity(size);
    for i in 0..size {
        let indices = unflatten_index(i, a.shape());
        values.push(a.item(&indices)?);
    }
    sort_f64_with_numpy_nan_semantics(&mut values);
    NdArray::from_f64_vec(&values, &[size], a.dtype())
}

fn sort_axis(a: &NdArray, axis: usize) -> NdarxResult<NdArray> {
    let shape = a.shape().to_vec();
    let ndim = shape.len();
    let axis_len = shape[axis];

    // Empty arrays may carry a large axis next to a zero axis. Avoid both a
    // capacity reservation based on that large axis and empty outer loops.
    if a.size() == 0 {
        return NdArray::try_from_contiguous_output(Vec::new(), shape, a.dtype());
    }

    // Fast path: C-contiguous float64, sort lines directly from typed slice.
    // This avoids per-element item() decoding and index-vector allocations.
    if a.dtype() == DType::Float64 && a.is_c_contiguous() && a.offset() == 0 {
        let buffer = a.read_buffer();
        if let Ok(src) = bytemuck::try_cast_slice::<u8, f64>(&buffer) {
            let size = a.size();
            let inner: usize = if axis + 1 >= ndim {
                1
            } else {
                checked_shape_size(&shape[axis + 1..], "sort inner span")?
            };
            let outer: usize = if axis == 0 {
                1
            } else {
                checked_shape_size(&shape[..axis], "sort outer span")?
            };

            let mut out = pool::take_f64_buffer_uninit(size);
            let mut line = Vec::with_capacity(axis_len);

            for o in 0..outer {
                for i in 0..inner {
                    let base = o * axis_len * inner + i;
                    line.clear();
                    for k in 0..axis_len {
                        line.push(src[base + k * inner]);
                    }

                    sort_f64_with_numpy_nan_semantics(&mut line);

                    for k in 0..axis_len {
                        out[base + k * inner] = line[k];
                    }
                }
            }

            return build_c_contiguous_f64_array(&shape, pool::vec_f64_into_bytes(out));
        }
    }

    // Compute the number of "lines" along the axis
    if axis_len == 0 {
        return NdArray::from_f64_vec(&[], &shape, a.dtype());
    }
    let outer_size = checked_shape_size(&shape, "sort")? / axis_len;

    let mut out_data = vec![0.0; a.size()];

    // For each line along the axis, extract, sort, write back
    let mut base_indices = vec![0usize; ndim];
    for _ in 0..outer_size {
        // Extract values along this axis line
        let mut line = Vec::with_capacity(axis_len);
        for k in 0..axis_len {
            base_indices[axis] = k;
            line.push(a.item(&base_indices)?);
        }
        line.sort_unstable_by(numpy_f64_cmp);

        // Write back
        for (k, &val) in line.iter().enumerate() {
            base_indices[axis] = k;
            let flat = flat_index_from_indices(&base_indices, &shape);
            out_data[flat] = val;
        }

        // Increment base_indices (skip axis dimension)
        for d in (0..ndim).rev() {
            if d == axis {
                continue;
            }
            base_indices[d] += 1;
            if base_indices[d] < shape[d] {
                break;
            }
            base_indices[d] = 0;
        }
    }

    NdArray::from_f64_vec(&out_data, &shape, a.dtype())
}

fn argsort_flat(a: &NdArray) -> NdarxResult<NdArray> {
    let size = a.size();

    // Fast path: contiguous float64 — extract typed slice directly
    if a.is_c_contiguous() && a.offset() == 0 && a.dtype() == DType::Float64 {
        let buffer = a.read_buffer();
        if let Ok(src) = bytemuck::try_cast_slice::<u8, f64>(&buffer) {
            let mut indexed: Vec<(usize, f64)> = src[..size].iter().copied().enumerate().collect();
            indexed.sort_by(|a, b| numpy_f64_cmp(&a.1, &b.1));
            let result: Vec<f64> = indexed.iter().map(|(i, _)| *i as f64).collect();
            return NdArray::from_f64_vec(&result, &[size], DType::Float64);
        }
    }

    // Generic path
    let mut indexed: Vec<(usize, f64)> = Vec::with_capacity(size);
    for i in 0..size {
        let indices = unflatten_index(i, a.shape());
        indexed.push((i, a.item(&indices)?));
    }
    indexed.sort_by(|a, b| numpy_f64_cmp(&a.1, &b.1));
    let result: Vec<f64> = indexed.iter().map(|(i, _)| *i as f64).collect();
    NdArray::from_f64_vec(&result, &[size], DType::Float64)
}

fn argsort_axis(a: &NdArray, axis: usize) -> NdarxResult<NdArray> {
    let shape = a.shape().to_vec();
    let ndim = shape.len();
    let axis_len = shape[axis];
    if axis_len == 0 {
        return NdArray::from_f64_vec(&[], &shape, DType::Float64);
    }
    let outer_size = checked_shape_size(&shape, "argsort")? / axis_len;

    let mut out_data = vec![0.0; a.size()];

    let mut base_indices = vec![0usize; ndim];
    for _ in 0..outer_size {
        let mut indexed: Vec<(usize, f64)> = Vec::with_capacity(axis_len);
        for k in 0..axis_len {
            base_indices[axis] = k;
            indexed.push((k, a.item(&base_indices)?));
        }
        indexed.sort_by(|a, b| numpy_f64_cmp(&a.1, &b.1));

        for (k, &(orig_idx, _)) in indexed.iter().enumerate() {
            base_indices[axis] = k;
            let flat = flat_index_from_indices(&base_indices, &shape);
            out_data[flat] = orig_idx as f64;
        }

        for d in (0..ndim).rev() {
            if d == axis {
                continue;
            }
            base_indices[d] += 1;
            if base_indices[d] < shape[d] {
                break;
            }
            base_indices[d] = 0;
        }
    }

    NdArray::from_f64_vec(&out_data, &shape, DType::Float64)
}

fn normalize_axis(axis: isize, ndim: usize) -> NdarxResult<usize> {
    let ndim_isize = isize::try_from(ndim).map_err(|_| {
        NdarxError::ValueError("array rank exceeds this platform's index range".to_string())
    })?;
    let normalized = if axis < 0 { axis + ndim_isize } else { axis };
    if normalized < 0 || normalized >= ndim_isize {
        return Err(NdarxError::ValueError(format!(
            "axis {axis} is out of bounds for array of dimension {ndim}"
        )));
    }
    Ok(normalized as usize)
}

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
    fn test_sort_flat() {
        let a = NdArray::from_f64_vec(&[3.0, 1.0, 4.0, 1.0, 5.0], &[5], DType::Float64).unwrap();
        let s = sort(&a, None).unwrap();
        assert_eq!(s.shape(), &[5]);
        assert!((s.item(&[0]).unwrap() - 1.0).abs() < 1e-10);
        assert!((s.item(&[1]).unwrap() - 1.0).abs() < 1e-10);
        assert!((s.item(&[2]).unwrap() - 3.0).abs() < 1e-10);
        assert!((s.item(&[3]).unwrap() - 4.0).abs() < 1e-10);
        assert!((s.item(&[4]).unwrap() - 5.0).abs() < 1e-10);
    }

    #[test]
    fn test_sort_axis() {
        let a = NdArray::from_f64_vec(&[3.0, 1.0, 2.0, 6.0, 4.0, 5.0], &[2, 3], DType::Float64)
            .unwrap();
        let s = sort(&a, Some(1)).unwrap();
        assert_eq!(s.shape(), &[2, 3]);
        assert!((s.item(&[0, 0]).unwrap() - 1.0).abs() < 1e-10);
        assert!((s.item(&[0, 1]).unwrap() - 2.0).abs() < 1e-10);
        assert!((s.item(&[0, 2]).unwrap() - 3.0).abs() < 1e-10);
    }

    #[test]
    fn test_argsort_flat() {
        let a = NdArray::from_f64_vec(&[3.0, 1.0, 2.0], &[3], DType::Float64).unwrap();
        let idx = argsort(&a, None).unwrap();
        assert!((idx.item(&[0]).unwrap() - 1.0).abs() < 1e-10); // index of 1.0
        assert!((idx.item(&[1]).unwrap() - 2.0).abs() < 1e-10); // index of 2.0
        assert!((idx.item(&[2]).unwrap() - 0.0).abs() < 1e-10); // index of 3.0
    }

    #[test]
    fn sort_and_argsort_keep_all_nan_payloads_at_the_end() {
        let negative_nan = f64::from_bits(f64::NAN.to_bits() | (1_u64 << 63));
        let a = NdArray::from_f64_vec(&[negative_nan, 1.0, -1.0, f64::NAN], &[4], DType::Float64)
            .unwrap();

        let sorted = sort(&a, None).unwrap().to_f64_vec().unwrap();
        assert_eq!(&sorted[..2], &[-1.0, 1.0]);
        assert!(sorted[2].is_nan() && sorted[3].is_nan());

        let indices = argsort(&a, None).unwrap().to_f64_vec().unwrap();
        assert_eq!(&indices[..2], &[2.0, 1.0]);
        assert_eq!(&indices[2..], &[0.0, 3.0]);
    }

    #[test]
    fn test_searchsorted() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0], &[5], DType::Float64).unwrap();
        let v = NdArray::from_f64_vec(&[2.5, 0.0, 5.5], &[3], DType::Float64).unwrap();
        let idx = searchsorted(&a, &v, "left").unwrap();
        assert!((idx.item(&[0]).unwrap() - 2.0).abs() < 1e-10);
        assert!((idx.item(&[1]).unwrap() - 0.0).abs() < 1e-10);
        assert!((idx.item(&[2]).unwrap() - 5.0).abs() < 1e-10);
    }

    #[test]
    fn test_searchsorted_invalid_side() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let v = NdArray::from_f64_vec(&[2.0], &[1], DType::Float64).unwrap();
        assert!(searchsorted(&a, &v, "middle").is_err());
    }
}
