// Concatenation and stacking operations
//
// Implements: concatenate, stack, vstack, hstack, split, vsplit, hsplit

use crate::dtype;
use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};
use crate::flags::ArrayFlags;
use crate::ndarray::NdArray;
use half::f16;
use std::sync::Arc;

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
    out_shape[axis] = arrays.iter().map(|a| a.shape()[axis]).sum();

    // Build output data
    let out_size: usize = out_shape.iter().product();

    if let Some(out) = concatenate_contiguous_same_dtype(arrays, axis, &out_shape, out_dtype)? {
        return Ok(out);
    }

    if let Some(out) = concatenate_contiguous_promoted(arrays, axis, &out_shape, out_dtype)? {
        return Ok(out);
    }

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

fn concatenate_contiguous_promoted(
    arrays: &[&NdArray],
    axis: usize,
    out_shape: &[usize],
    out_dtype: DType,
) -> NdarxResult<Option<NdArray>> {
    if arrays.iter().any(|a| !a.is_c_contiguous()) {
        return Ok(None);
    }
    if arrays.iter().all(|a| a.dtype() == out_dtype) {
        return Ok(None);
    }
    if arrays
        .iter()
        .any(|a| !a.offset().is_multiple_of(a.dtype().itemsize()))
    {
        return Ok(None);
    }

    let out_itemsize = out_dtype.itemsize();
    let total_elems: usize = out_shape.iter().product();
    let mut out_buffer = Vec::with_capacity(total_elems * out_itemsize);

    if axis == 0 {
        for arr in arrays {
            let src_start = arr.offset();
            let src_end = src_start + arr.nbytes();
            append_casted_contiguous(
                &arr.buffer()[src_start..src_end],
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
            out_shape[axis + 1..].iter().product()
        };
        let outer: usize = if axis == 0 {
            1
        } else {
            out_shape[..axis].iter().product()
        };

        for o in 0..outer {
            for arr in arrays {
                let axis_len = arr.shape()[axis];
                let chunk_elems = axis_len * inner;
                let src_itemsize = arr.dtype().itemsize();
                let chunk_bytes = chunk_elems * src_itemsize;
                let src_start = arr.offset() + o * chunk_bytes;
                let src_end = src_start + chunk_bytes;
                append_casted_contiguous(
                    &arr.buffer()[src_start..src_end],
                    arr.dtype(),
                    out_dtype,
                    &mut out_buffer,
                )?;
            }
        }
    }

    let strides = NdArray::c_strides(out_shape, out_itemsize);
    let c_contig = true;
    let f_contig = out_shape.len() <= 1 || out_shape.iter().filter(|&&d| d > 1).count() <= 1;
    let out = NdArray::from_raw_parts(
        Arc::new(out_buffer),
        out_shape.to_vec(),
        strides,
        0,
        out_dtype,
        ArrayFlags {
            c_contiguous: c_contig,
            f_contiguous: f_contig,
            writeable: true,
            owns_data: true,
        },
    )?;
    Ok(Some(out))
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

fn concatenate_contiguous_same_dtype(
    arrays: &[&NdArray],
    axis: usize,
    out_shape: &[usize],
    out_dtype: crate::dtype::DType,
) -> NdarxResult<Option<NdArray>> {
    if arrays.iter().any(|a| a.dtype() != out_dtype || !a.is_c_contiguous()) {
        return Ok(None);
    }

    let itemsize = out_dtype.itemsize();
    if arrays.iter().any(|a| !a.offset().is_multiple_of(itemsize)) {
        return Ok(None);
    }

    let total_elems: usize = out_shape.iter().product();
    let total_bytes = total_elems
        .checked_mul(itemsize)
        .ok_or_else(|| NdarxError::ValueError("concatenate output size overflow".to_string()))?;
    // Use pool to reuse buffers from prior operations; skip zero-initialization
    // since every byte is overwritten by copy_from_slice below.
    let mut out_buffer = crate::pool::take_buffer(total_bytes);
    // SAFETY: all bytes in 0..total_bytes will be written before being read.
    // The axis==0 path writes sequentially; the axis>0 path writes all chunks.
    unsafe { out_buffer.set_len(total_bytes); }

    if axis == 0 {
        let mut write_off = 0usize;
        for arr in arrays {
            let src_start = arr.offset();
            let src_end = src_start + arr.nbytes();
            let src = &arr.buffer()[src_start..src_end];
            let dst_end = write_off + src.len();
            out_buffer[write_off..dst_end].copy_from_slice(src);
            write_off = dst_end;
        }
    } else {
        let ndim = out_shape.len();
        let inner: usize = if axis + 1 >= ndim {
            1
        } else {
            out_shape[axis + 1..].iter().product()
        };
        let outer: usize = if axis == 0 {
            1
        } else {
            out_shape[..axis].iter().product()
        };

        let mut write_off = 0usize;
        for o in 0..outer {
            for arr in arrays {
                let axis_len = arr.shape()[axis];
                let chunk_elems = axis_len * inner;
                let chunk_bytes = chunk_elems * itemsize;
                let src_start = arr.offset() + o * chunk_bytes;
                let src_end = src_start + chunk_bytes;
                let src = &arr.buffer()[src_start..src_end];
                let dst_end = write_off + chunk_bytes;
                out_buffer[write_off..dst_end].copy_from_slice(src);
                write_off = dst_end;
            }
        }
    }

    // Output is always fresh C-contiguous — skip compute_contiguity
    let strides = NdArray::c_strides(out_shape, itemsize);
    let out = NdArray::from_raw_parts(
        Arc::new(out_buffer),
        out_shape.to_vec(),
        strides,
        0,
        out_dtype,
        ArrayFlags {
            c_contiguous: true,
            f_contiguous: out_shape.len() <= 1,
            writeable: true,
            owns_data: true,
        },
    )?;
    Ok(Some(out))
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
