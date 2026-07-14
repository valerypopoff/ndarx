// Concatenation and stacking operations
//
// Implements: concatenate, stack, vstack, hstack, split, vsplit, hsplit

use crate::dtype;
use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};
use crate::ndarray::NdArray;
use crate::shape::{allocation_error, checked_nbytes, checked_shape_size, try_vec_with_capacity};
use half::f16;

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
        return Err(NdarxError::AxisError { axis, ndim });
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
    out_shape[axis] = arrays.iter().try_fold(0usize, |sum, array| {
        sum.checked_add(array.shape()[axis]).ok_or_else(|| {
            NdarxError::ValueError("concatenate: output axis length overflow".to_string())
        })
    })?;

    // Build output data
    let out_size = checked_shape_size(&out_shape, "concatenate")?;
    checked_nbytes(&out_shape, out_dtype.itemsize(), "concatenate")?;

    if let Some(out) = concatenate_contiguous(arrays, axis, &out_shape, out_dtype)? {
        return Ok(out);
    }

    // Preserve exact bit patterns for strided same-dtype inputs. Routing this
    // case through f64 would corrupt large integers and discard complex
    // imaginary components even though concatenation itself is only a storage
    // operation.
    if arrays.iter().all(|array| array.dtype() == out_dtype) {
        let out_nbytes = checked_nbytes(&out_shape, out_dtype.itemsize(), "concatenate")?;
        let mut out_buffer = crate::pool::try_take_buffer(out_nbytes)
            .map_err(|error| allocation_error("concatenate", out_nbytes, error))?;
        let itemsize = out_dtype.itemsize();
        let mut indices = vec![0usize; ndim];
        let mut source_indices = vec![0usize; ndim];

        for _ in 0..out_size {
            let mut axis_pos = indices[axis];
            let mut source_arr = arrays[0];
            for arr in arrays {
                let axis_len = arr.shape()[axis];
                if axis_pos < axis_len {
                    source_arr = arr;
                    break;
                }
                axis_pos -= axis_len;
            }

            source_indices.copy_from_slice(&indices);
            source_indices[axis] = axis_pos;
            let source_offset = source_arr.flat_byte_offset(&source_indices)?;
            let source_end = source_offset.checked_add(itemsize).ok_or_else(|| {
                NdarxError::ValueError("concatenate: source byte span overflow".to_string())
            })?;
            let source = source_arr.read_buffer();
            out_buffer.extend_from_slice(&source[source_offset..source_end]);

            for d in (0..ndim).rev() {
                indices[d] += 1;
                if indices[d] < out_shape[d] {
                    break;
                }
                indices[d] = 0;
            }
        }

        return NdArray::try_from_contiguous_output(out_buffer, out_shape, out_dtype);
    }

    let mut out_data = try_vec_with_capacity::<f64>(out_size, "concatenate temporary")?;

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

/// Unified contiguous fast path: handles both same-dtype (memcpy) and
/// promoted-dtype (per-element cast) cases in a single pass.
fn concatenate_contiguous(
    arrays: &[&NdArray],
    axis: usize,
    out_shape: &[usize],
    out_dtype: DType,
) -> NdarxResult<Option<NdArray>> {
    if arrays.iter().any(|a| !a.is_c_contiguous()) {
        return Ok(None);
    }
    if arrays
        .iter()
        .any(|a| !a.offset().is_multiple_of(a.dtype().itemsize()))
    {
        return Ok(None);
    }

    let all_same_dtype = arrays.iter().all(|a| a.dtype() == out_dtype);
    let out_itemsize = out_dtype.itemsize();
    let total_bytes = checked_nbytes(out_shape, out_itemsize, "concatenate")?;

    // A zero-sized result can still have a very large non-zero dimension.
    // Return before deriving loop counts from individual axes so empty
    // concatenations remain constant-time in their metadata dimensions.
    if total_bytes == 0 {
        return NdArray::try_from_contiguous_output(Vec::new(), out_shape.to_vec(), out_dtype)
            .map(Some);
    }

    if all_same_dtype {
        // Same-dtype path: direct memcpy, use pool for buffer reuse
        let mut out_buffer = crate::pool::try_take_buffer(total_bytes)
            .map_err(|error| allocation_error("concatenate", total_bytes, error))?;
        // Establish initialized storage before creating safe destination
        // slices. Checked source-span errors below may return before every
        // output chunk is copied, so pre-claiming uninitialized capacity as
        // Vec<u8> length would violate Vec's initialization invariant.
        out_buffer.resize(total_bytes, 0);

        #[inline]
        fn copy_bytes(dst: &mut [u8], src: &[u8]) {
            dst.copy_from_slice(src);
        }

        if axis == 0 {
            let mut write_off = 0usize;
            for arr in arrays {
                let src_start = arr.offset();
                let src_end = src_start.checked_add(arr.nbytes()).ok_or_else(|| {
                    NdarxError::ValueError("concatenate: source byte span overflow".to_string())
                })?;
                let source = arr.read_buffer();
                let src = &source[src_start..src_end];
                let write_end = write_off.checked_add(src.len()).ok_or_else(|| {
                    NdarxError::ValueError("concatenate: output byte span overflow".to_string())
                })?;
                copy_bytes(&mut out_buffer[write_off..write_end], src);
                write_off = write_end;
            }
        } else {
            let ndim = out_shape.len();
            let inner: usize = if axis + 1 >= ndim {
                1
            } else {
                checked_shape_size(&out_shape[axis + 1..], "concatenate inner span")?
            };
            let outer: usize = if axis == 0 {
                1
            } else {
                checked_shape_size(&out_shape[..axis], "concatenate outer span")?
            };

            let mut write_off = 0usize;
            for o in 0..outer {
                for arr in arrays {
                    let axis_len = arr.shape()[axis];
                    let chunk_elems = axis_len.checked_mul(inner).ok_or_else(|| {
                        NdarxError::ValueError(
                            "concatenate: chunk element count overflow".to_string(),
                        )
                    })?;
                    let chunk_bytes = chunk_elems.checked_mul(out_itemsize).ok_or_else(|| {
                        NdarxError::ValueError("concatenate: chunk byte count overflow".to_string())
                    })?;
                    let outer_offset = o.checked_mul(chunk_bytes).ok_or_else(|| {
                        NdarxError::ValueError(
                            "concatenate: source byte offset overflow".to_string(),
                        )
                    })?;
                    let src_start = arr.offset().checked_add(outer_offset).ok_or_else(|| {
                        NdarxError::ValueError(
                            "concatenate: source byte offset overflow".to_string(),
                        )
                    })?;
                    let source = arr.read_buffer();
                    let src_end = src_start.checked_add(chunk_bytes).ok_or_else(|| {
                        NdarxError::ValueError("concatenate: source byte span overflow".to_string())
                    })?;
                    let src = &source[src_start..src_end];
                    let write_end = write_off.checked_add(chunk_bytes).ok_or_else(|| {
                        NdarxError::ValueError("concatenate: output byte span overflow".to_string())
                    })?;
                    copy_bytes(&mut out_buffer[write_off..write_end], src);
                    write_off = write_end;
                }
            }
        }

        return NdArray::try_from_contiguous_output(out_buffer, out_shape.to_vec(), out_dtype)
            .map(Some);
    }

    // Promoted-dtype path: per-element casting
    let mut out_buffer = crate::pool::try_take_buffer(total_bytes)
        .map_err(|error| allocation_error("concatenate", total_bytes, error))?;

    if axis == 0 {
        for arr in arrays {
            let src_start = arr.offset();
            let src_end = src_start.checked_add(arr.nbytes()).ok_or_else(|| {
                NdarxError::ValueError("concatenate: source byte span overflow".to_string())
            })?;
            let source = arr.read_buffer();
            append_casted_contiguous(
                &source[src_start..src_end],
                arr.dtype(),
                out_dtype,
                &mut out_buffer,
            )?;
        }
    } else {
        let ndim = out_shape.len();
        let inner: usize = if axis + 1 >= ndim {
            1
        } else {
            checked_shape_size(&out_shape[axis + 1..], "concatenate inner span")?
        };
        let outer: usize = if axis == 0 {
            1
        } else {
            checked_shape_size(&out_shape[..axis], "concatenate outer span")?
        };

        for o in 0..outer {
            for arr in arrays {
                let axis_len = arr.shape()[axis];
                let chunk_elems = axis_len.checked_mul(inner).ok_or_else(|| {
                    NdarxError::ValueError("concatenate: chunk element count overflow".to_string())
                })?;
                let src_itemsize = arr.dtype().itemsize();
                let chunk_bytes = chunk_elems.checked_mul(src_itemsize).ok_or_else(|| {
                    NdarxError::ValueError("concatenate: chunk byte count overflow".to_string())
                })?;
                let outer_offset = o.checked_mul(chunk_bytes).ok_or_else(|| {
                    NdarxError::ValueError("concatenate: source byte offset overflow".to_string())
                })?;
                let src_start = arr.offset().checked_add(outer_offset).ok_or_else(|| {
                    NdarxError::ValueError("concatenate: source byte offset overflow".to_string())
                })?;
                let src_end = src_start.checked_add(chunk_bytes).ok_or_else(|| {
                    NdarxError::ValueError("concatenate: source byte span overflow".to_string())
                })?;
                let source = arr.read_buffer();
                append_casted_contiguous(
                    &source[src_start..src_end],
                    arr.dtype(),
                    out_dtype,
                    &mut out_buffer,
                )?;
            }
        }
    }

    NdArray::try_from_contiguous_output(out_buffer, out_shape.to_vec(), out_dtype).map(Some)
}

fn append_casted_contiguous(
    src: &[u8],
    src_dtype: DType,
    dst_dtype: DType,
    out: &mut Vec<u8>,
) -> NdarxResult<()> {
    let src_itemsize = src_dtype.itemsize();
    if src_itemsize == 0 || !src.len().is_multiple_of(src_itemsize) {
        return Err(NdarxError::ValueError(
            "invalid contiguous source byte span for dtype conversion".to_string(),
        ));
    }
    let count = src.len() / src_itemsize;
    for i in 0..count {
        let off = i * src_itemsize;
        let v = decode_to_f64(&src[off..off + src_itemsize], src_dtype)?;
        encode_from_f64(v, dst_dtype, out);
    }
    Ok(())
}

fn decode_to_f64(bytes: &[u8], dtype: DType) -> NdarxResult<f64> {
    let v = match dtype {
        DType::Bool => bytes.first().copied().unwrap_or(0) as f64,
        DType::Int8 => i8::from_ne_bytes([bytes[0]]) as f64,
        DType::Int16 => i16::from_ne_bytes([bytes[0], bytes[1]]) as f64,
        DType::Int32 => i32::from_ne_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) as f64,
        DType::Int64 => i64::from_ne_bytes([
            bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
        ]) as f64,
        DType::Uint8 => bytes[0] as f64,
        DType::Uint16 => u16::from_ne_bytes([bytes[0], bytes[1]]) as f64,
        DType::Uint32 => u32::from_ne_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) as f64,
        DType::Uint64 => u64::from_ne_bytes([
            bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
        ]) as f64,
        DType::Float16 => f16::from_ne_bytes([bytes[0], bytes[1]]).to_f64(),
        DType::Float32 => f32::from_ne_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) as f64,
        DType::Float64 => f64::from_ne_bytes([
            bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
        ]),
        DType::Complex64 => f32::from_ne_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) as f64,
        DType::Complex128 => f64::from_ne_bytes([
            bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
        ]),
    };
    Ok(v)
}

fn encode_from_f64(val: f64, dtype: DType, out: &mut Vec<u8>) {
    use crate::dtype::{wrap_signed_from_f64, wrap_unsigned_from_f64};
    match dtype {
        DType::Bool => out.push(if val != 0.0 { 1 } else { 0 }),
        DType::Int8 => out.extend_from_slice(&(wrap_signed_from_f64(val, 8) as i8).to_ne_bytes()),
        DType::Int16 => {
            out.extend_from_slice(&(wrap_signed_from_f64(val, 16) as i16).to_ne_bytes())
        }
        DType::Int32 => {
            out.extend_from_slice(&(wrap_signed_from_f64(val, 32) as i32).to_ne_bytes())
        }
        DType::Int64 => out.extend_from_slice(&wrap_signed_from_f64(val, 64).to_ne_bytes()),
        DType::Uint8 => {
            out.extend_from_slice(&(wrap_unsigned_from_f64(val, 8) as u8).to_ne_bytes())
        }
        DType::Uint16 => {
            out.extend_from_slice(&(wrap_unsigned_from_f64(val, 16) as u16).to_ne_bytes())
        }
        DType::Uint32 => {
            out.extend_from_slice(&(wrap_unsigned_from_f64(val, 32) as u32).to_ne_bytes())
        }
        DType::Uint64 => out.extend_from_slice(&wrap_unsigned_from_f64(val, 64).to_ne_bytes()),
        DType::Float16 => out.extend_from_slice(&f16::from_f64(val).to_ne_bytes()),
        DType::Float32 => out.extend_from_slice(&(val as f32).to_ne_bytes()),
        DType::Float64 => out.extend_from_slice(&val.to_ne_bytes()),
        DType::Complex64 => {
            out.extend_from_slice(&(val as f32).to_ne_bytes());
            out.extend_from_slice(&0.0f32.to_ne_bytes());
        }
        DType::Complex128 => {
            out.extend_from_slice(&val.to_ne_bytes());
            out.extend_from_slice(&0.0f64.to_ne_bytes());
        }
    }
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
    let out_size = checked_shape_size(&out_shape, "stack")?;
    checked_nbytes(&out_shape, out_dtype.itemsize(), "stack")?;
    let mut out_data = try_vec_with_capacity::<f64>(out_size, "stack temporary")?;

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
pub fn split(a: &NdArray, indices: &[usize], axis: usize) -> NdarxResult<Vec<NdArray>> {
    let ndim = a.ndim();
    if axis >= ndim {
        return Err(NdarxError::AxisError { axis, ndim });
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
        return Err(NdarxError::AxisError { axis, ndim });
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
    let start = isize::try_from(start)
        .map_err(|_| NdarxError::ValueError("split start exceeds the index range".to_string()))?;
    let end = isize::try_from(end)
        .map_err(|_| NdarxError::ValueError("split end exceeds the index range".to_string()))?;
    a.slice_axis(axis, Some(start), Some(end), 1)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dtype::DType;
    use crate::flags::ArrayFlags;
    use std::sync::Arc;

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
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let b = NdArray::from_f64_vec(&[7.0, 8.0, 9.0], &[1, 3], DType::Float64).unwrap();
        let result = concatenate(&[&a, &b], 0).unwrap();
        assert_eq!(result.shape(), &[3, 3]);
        assert!((result.item(&[2, 0]).unwrap() - 7.0).abs() < 1e-10);
    }

    #[test]
    fn test_concatenate_promoted_contiguous_fast_path() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Int32).unwrap();
        let b = NdArray::from_f64_vec(&[0.5, 1.5], &[2], DType::Float64).unwrap();
        let result = concatenate(&[&a, &b], 0).unwrap();
        assert_eq!(result.shape(), &[5]);
        assert_eq!(result.dtype(), DType::Float64);
        let vals = result.to_f64_vec().unwrap();
        assert_eq!(vals, vec![1.0, 2.0, 3.0, 0.5, 1.5]);
    }

    #[test]
    fn strided_same_dtype_concatenate_preserves_exact_integer_bits() {
        let values = [9_007_199_254_740_993_i64, 2, 3, 4];
        let base = NdArray::from_raw_parts(
            Arc::new(bytemuck::cast_slice(&values).to_vec()),
            vec![2, 2],
            vec![16, 8],
            0,
            DType::Int64,
            ArrayFlags::new_c_contiguous(),
        )
        .unwrap();
        let transposed = base.transpose();

        let result = concatenate(&[&transposed, &transposed], 0).unwrap();
        let buffer = result.snapshot_buffer();
        let exact = bytemuck::try_cast_slice::<u8, i64>(&buffer).unwrap();
        assert_eq!(
            exact,
            &[
                9_007_199_254_740_993_i64,
                3,
                2,
                4,
                9_007_199_254_740_993,
                3,
                2,
                4
            ]
        );

        let parts = split(&transposed, &[1], 0).unwrap();
        assert!(parts.iter().all(|part| part.shares_storage(&base)));
        let first_offset = parts[0].flat_byte_offset(&[0, 0]).unwrap();
        let first_buffer = parts[0].snapshot_buffer();
        assert_eq!(
            i64::from_ne_bytes(
                first_buffer[first_offset..first_offset + 8]
                    .try_into()
                    .unwrap()
            ),
            9_007_199_254_740_993_i64
        );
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
        let a =
            NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[6], DType::Float64).unwrap();
        let parts = split(&a, &[2, 4], 0).unwrap();
        assert_eq!(parts.len(), 3);
        assert_eq!(parts[0].shape(), &[2]);
        assert_eq!(parts[1].shape(), &[2]);
        assert_eq!(parts[2].shape(), &[2]);
    }

    #[test]
    fn test_split_equal() {
        let a =
            NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[6], DType::Float64).unwrap();
        let parts = split_equal(&a, 3, 0).unwrap();
        assert_eq!(parts.len(), 3);
        assert_eq!(parts[0].shape(), &[2]);
    }
}
