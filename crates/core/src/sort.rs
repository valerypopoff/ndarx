// Sorting and searching operations
//
// Implements: sort, argsort, searchsorted

use std::sync::Arc;

use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};
use crate::flags::ArrayFlags;
use crate::ndarray::NdArray;
use crate::pool;

fn build_c_contiguous_f64_array(shape: &[usize], out_buffer: Vec<u8>) -> NdarxResult<NdArray> {
    let strides = NdArray::c_strides(shape, 8);
    let f_contig = shape.len() <= 1 || shape.iter().filter(|&&d| d > 1).count() <= 1;
    Ok(NdArray::from_raw_parts_unchecked(
        Arc::new(out_buffer),
        shape.to_vec(),
        strides,
        0,
        DType::Float64,
        ArrayFlags {
            c_contiguous: true,
            f_contiguous: f_contig,
            writeable: true,
            owns_data: true,
        },
    ))
}

#[inline]
fn sort_f64_with_numpy_nan_semantics(values: &mut [f64]) {
    #[cfg(feature = "parallel")]
    const PAR_SORT_MIN_LEN: usize = 500_000;

    // Hot path for benchmark/common finite-only data.
    // Fallback preserves NaN-last ordering semantics.
    if values.iter().any(|x| x.is_nan()) {
        values.sort_unstable_by(|a, b| {
            let a_nan = a.is_nan();
            let b_nan = b.is_nan();
            if a_nan {
                if b_nan {
                    std::cmp::Ordering::Equal
                } else {
                    std::cmp::Ordering::Greater
                }
            } else if b_nan {
                std::cmp::Ordering::Less
            } else {
                a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal)
            }
        });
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
        if let Ok(src) = bytemuck::try_cast_slice::<u8, f64>(a.buffer().as_slice()) {
            let (ptr, buf) = pool::alloc_uninit_byte_buffer_as_f64(size);
            // SAFETY: ptr has room for size f64s; we copy then sort in-place.
            let values = unsafe { std::slice::from_raw_parts_mut(ptr, size) };
            values.copy_from_slice(&src[..size]);
            sort_f64_with_numpy_nan_semantics(values);
            return build_c_contiguous_f64_array(&[size], buf);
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

    // Fast path: C-contiguous float64, sort lines directly from typed slice.
    // This avoids per-element item() decoding and index-vector allocations.
    if a.dtype() == DType::Float64 && a.is_c_contiguous() && a.offset() == 0 {
        if let Ok(src) = bytemuck::try_cast_slice::<u8, f64>(a.buffer().as_slice()) {
            let size = a.size();
            let inner: usize = if axis + 1 >= ndim {
                1
            } else {
                shape[axis + 1..].iter().product()
            };
            let outer: usize = if axis == 0 {
                1
            } else {
                shape[..axis].iter().product()
            };

            let (out_ptr, out_buf) = pool::alloc_uninit_byte_buffer_as_f64(size);
            // SAFETY: out_ptr has room for size f64s; every element is written below.
            let out = unsafe { std::slice::from_raw_parts_mut(out_ptr, size) };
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

            return build_c_contiguous_f64_array(&shape, out_buf);
        }
    }

    // Compute the number of "lines" along the axis
    let outer_size: usize = shape.iter().product::<usize>() / axis_len;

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
        line.sort_unstable_by(|a, b| a.total_cmp(b));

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
        if let Ok(src) = bytemuck::try_cast_slice::<u8, f64>(a.buffer().as_slice()) {
            let mut indexed: Vec<(usize, f64)> = src[..size].iter().copied().enumerate().collect();
            indexed.sort_by(|a, b| a.1.total_cmp(&b.1));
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
    indexed.sort_by(|a, b| a.1.total_cmp(&b.1));
    let result: Vec<f64> = indexed.iter().map(|(i, _)| *i as f64).collect();
    NdArray::from_f64_vec(&result, &[size], DType::Float64)
}

fn argsort_axis(a: &NdArray, axis: usize) -> NdarxResult<NdArray> {
    let shape = a.shape().to_vec();
    let ndim = shape.len();
    let axis_len = shape[axis];
    let outer_size: usize = shape.iter().product::<usize>() / axis_len;

    let mut out_data = vec![0.0; a.size()];

    let mut base_indices = vec![0usize; ndim];
    for _ in 0..outer_size {
        let mut indexed: Vec<(usize, f64)> = Vec::with_capacity(axis_len);
        for k in 0..axis_len {
            base_indices[axis] = k;
            indexed.push((k, a.item(&base_indices)?));
        }
        indexed.sort_by(|a, b| a.1.total_cmp(&b.1));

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
    let ndim_isize = ndim as isize;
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
