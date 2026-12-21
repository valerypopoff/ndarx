// Concatenation and stacking operations
//
// Implements: concatenate, stack, vstack, hstack, split, vsplit, hsplit

use crate::dtype;
use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};
use crate::ndarray::{BufferReadGuard, NdArray};
use crate::shape::{allocation_error, checked_nbytes, checked_shape_size};
use half::f16;

struct LockedSources<'a> {
    storage_ids: Vec<usize>,
    guards: Vec<BufferReadGuard<'a>>,
}

impl<'a> LockedSources<'a> {
    fn new(arrays: &[&'a NdArray]) -> Self {
        let mut unique = arrays.to_vec();
        unique.sort_unstable_by_key(|array| array.storage_id());
        unique.dedup_by_key(|array| array.storage_id());
        let storage_ids = unique.iter().map(|array| array.storage_id()).collect();
        let guards = unique.into_iter().map(NdArray::read_buffer).collect();
        Self {
            storage_ids,
            guards,
        }
    }

    fn get(&self, array: &NdArray) -> NdarxResult<&[u8]> {
        let index = self
            .storage_ids
            .binary_search(&array.storage_id())
            .map_err(|_| {
                NdarxError::InternalError("concatenate source storage was not locked".to_string())
            })?;
        Ok(&self.guards[index])
    }
}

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
    if arrays
        .iter()
        .all(|a| a.dtype() == out_dtype && has_contiguous_rows(a))
    {
        return concatenate_rows(arrays, axis, out_shape, out_dtype);
    }

    // Strided inputs use one ordered lock per distinct storage allocation.
    // Repeated views of the same allocation share a guard, avoiding both
    // inner-loop lock churn and self-deadlock.
    let out_nbytes = checked_nbytes(&out_shape, out_dtype.itemsize(), "concatenate")?;
    let mut out_buffer = crate::pool::try_take_buffer(out_nbytes)
        .map_err(|error| allocation_error("concatenate", out_nbytes, error))?;
    let sources = LockedSources::new(arrays);
    let all_same_dtype = arrays.iter().all(|array| array.dtype() == out_dtype);
    let mut indices = vec![0usize; ndim];
    let mut source_indices = vec![0usize; ndim];

    for _ in 0..out_size {
        let mut axis_pos = indices[axis];
        let mut source_index = 0;
        for (i, arr) in arrays.iter().enumerate() {
            let arr_axis_len = arr.shape()[axis];
            if axis_pos < arr_axis_len {
                source_index = i;
                break;
            }
            axis_pos -= arr_axis_len;
        }

        let source_array = arrays[source_index];
        source_indices.copy_from_slice(&indices);
        source_indices[axis] = axis_pos;
        let source_offset = source_array.flat_byte_offset(&source_indices)?;
        let source_itemsize = source_array.dtype().itemsize();
        let source_end = source_offset.checked_add(source_itemsize).ok_or_else(|| {
            NdarxError::ValueError("concatenate: source byte span overflow".to_string())
        })?;
        let source = sources.get(source_array)?;
        let source_element = source.get(source_offset..source_end).ok_or_else(|| {
            NdarxError::ValueError("concatenate: source byte span is out of bounds".to_string())
        })?;

        if all_same_dtype {
            // Concatenation is a storage operation: preserve exact integer and
            // complex bit patterns when no promotion is required.
            out_buffer.extend_from_slice(source_element);
        } else {
            let value = decode_to_f64(source_element, source_array.dtype())?;
            encode_from_f64(value, out_dtype, &mut out_buffer);
        }

        for d in (0..ndim).rev() {
            indices[d] += 1;
            if indices[d] < out_shape[d] {
                break;
            }
            indices[d] = 0;
        }
    }

    NdArray::try_from_contiguous_output(out_buffer, out_shape, out_dtype)
}

/// A cropped or row-subsampled matrix can still be copied a row at a time.
/// The Wasm adapter uses the same predicate to avoid packing these views.
pub fn has_contiguous_rows(a: &NdArray) -> bool {
    if a.ndim() != 2 {
        return false;
    }
    if a.size() == 0 || a.is_c_contiguous() {
        return true;
    }
    let item = a.dtype().itemsize();
    let width = a.shape()[1];
    (width == 1 || a.strides_bytes()[1] == item as isize)
        && usize::try_from(a.strides_bytes()[0]).is_ok_and(|step| step >= a.nbytes() / a.shape()[0])
}

// Dense inputs have a separate bulk path. Here gaps between rows must
// never be copied, even at the end of a shared or offset allocation.
fn concatenate_rows(
    arrays: &[&NdArray],
    axis: usize,
    shape: Vec<usize>,
    dtype: DType,
) -> NdarxResult<NdArray> {
    let bytes = checked_nbytes(&shape, dtype.itemsize(), "concatenate rows")?;
    if bytes == 0 {
        return NdArray::try_from_contiguous_output(Vec::new(), shape, dtype);
    }
    let mut out = crate::pool::try_take_buffer(bytes)
        .map_err(|error| allocation_error("concatenate rows", bytes, error))?;
    let sources = LockedSources::new(arrays);
    let mut inputs = crate::shape::try_vec_with_capacity(arrays.len(), "concatenate row spans")?;
    for a in arrays {
        if a.size() == 0 {
            continue;
        }
        let width = a.nbytes() / a.shape()[0];
        let step = if a.is_c_contiguous() {
            width
        } else {
            a.strides_bytes()[0] as usize
        };
        let invalid = || NdarxError::ValueError("concatenate: invalid source row span".into());
        let end = (a.shape()[0] - 1)
            .checked_mul(step)
            .and_then(|x| x.checked_add(width))
            .and_then(|x| x.checked_add(a.offset()))
            .ok_or_else(invalid)?;
        let span = sources.get(a)?.get(a.offset()..end).ok_or_else(invalid)?;
        let rows = span.chunks(step).map(move |row| &row[..width]);
        if axis == 0 {
            if step == width {
                out.extend_from_slice(span);
            } else {
                for row in rows {
                    out.extend_from_slice(row);
                }
            }
        } else {
            inputs.push(rows);
        }
    }
    if axis == 1 {
        for _ in 0..shape[0] {
            for source in &mut inputs {
                out.extend_from_slice(source.next().ok_or_else(|| {
                    NdarxError::InternalError("concatenate: missing source row".into())
                })?);
            }
        }
    }
    NdArray::try_from_contiguous_output(out, shape, dtype)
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

    let mut out_buffer = crate::pool::try_take_buffer(total_bytes)
        .map_err(|error| allocation_error("concatenate", total_bytes, error))?;
    let sources = LockedSources::new(arrays);

    if all_same_dtype {
        // Same-dtype path: append directly into reserved output capacity. This
        // avoids zero-filling the full result before immediately overwriting it.
        let outer = checked_shape_size(&out_shape[..axis], "concatenate outer span")?;
        // Each dense source consists of exactly "outer" whole rows. Resolve
        // its lock and checked byte span once, even for a very tall matrix.
        let span = |arr: &NdArray| {
            let end = arr.offset().checked_add(arr.nbytes()).ok_or_else(|| {
                NdarxError::ValueError("concatenate: source byte span overflow".to_string())
            })?;
            sources.get(arr)?.get(arr.offset()..end).ok_or_else(|| {
                NdarxError::ValueError("concatenate: source byte span is out of bounds".to_string())
            })
        };
        if outer == 1 {
            for arr in arrays {
                out_buffer.extend_from_slice(span(arr)?);
            }
        } else {
            let mut rows = crate::shape::try_vec_with_capacity(arrays.len(), "concatenate rows")?;
            for arr in arrays {
                let bytes = span(arr)?;
                if !bytes.is_empty() {
                    rows.push(bytes.chunks_exact(bytes.len() / outer));
                }
            }
            for _ in 0..outer {
                for source in &mut rows {
                    out_buffer.extend_from_slice(source.next().ok_or_else(|| {
                        NdarxError::InternalError("concatenate: missing source row".to_string())
                    })?);
                }
            }
        }

        return NdArray::try_from_contiguous_output(out_buffer, out_shape.to_vec(), out_dtype)
            .map(Some);
    }

    // Promoted-dtype path: per-element casting
    if axis == 0 {
        for arr in arrays {
            let src_start = arr.offset();
            let src_end = src_start.checked_add(arr.nbytes()).ok_or_else(|| {
                NdarxError::ValueError("concatenate: source byte span overflow".to_string())
            })?;
            let source = sources.get(arr)?;
            let source_span = source.get(src_start..src_end).ok_or_else(|| {
                NdarxError::ValueError("concatenate: source byte span is out of bounds".to_string())
            })?;
            append_casted_contiguous(source_span, arr.dtype(), out_dtype, &mut out_buffer)?;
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
                let source = sources.get(arr)?;
                let source_span = source.get(src_start..src_end).ok_or_else(|| {
                    NdarxError::ValueError(
                        "concatenate: source byte span is out of bounds".to_string(),
                    )
                })?;
                append_casted_contiguous(source_span, arr.dtype(), out_dtype, &mut out_buffer)?;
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

    // Add a zero-copy length-one view axis to each input, then let concatenate
    // own dtype promotion and copying. This keeps transposed and arbitrary
    // strided inputs out of the old per-element f64 staging path and avoids a
    // temporary C-order copy before the final output allocation.
    let mut expanded = Vec::with_capacity(arrays.len());
    for array in arrays {
        expanded.push(array.insert_axis(axis)?);
    }
    let refs: Vec<&NdArray> = expanded.iter().collect();
    concatenate(&refs, axis)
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
    fn dense_middle_axis_interleaves_repeated_and_empty_sources() -> NdarxResult<()> {
        let a = NdArray::from_f64_vec(&[1., 2., 3., 4.], &[2, 1, 2], DType::Float32)?;
        let b = NdArray::from_f64_vec(
            &[5., 6., 7., 8., 9., 10., 11., 12.],
            &[2, 2, 2],
            DType::Float32,
        )?;
        let empty = NdArray::from_f64_vec(&[], &[2, 0, 2], DType::Float32)?;
        let result = concatenate(&[&a, &empty, &b, &a], 1)?;
        assert_eq!(result.shape(), &[2, 4, 2]);
        assert_eq!(
            result.to_f64_vec()?,
            vec![1., 2., 5., 6., 7., 8., 1., 2., 3., 4., 9., 10., 11., 12., 3., 4.]
        );
        Ok(())
    }

    #[test]
    fn cropped_rows_preserve_offsets_gaps_and_aliases() -> NdarxResult<()> {
        for dtype in [DType::Float32, DType::Float64, DType::Int32] {
            let data: Vec<f64> = (0..30).map(f64::from).collect();
            let a = NdArray::from_f64_vec(&data, &[6, 5], dtype)?;
            let odd = a.slice_axis(0, Some(1), None, 2)?;
            let right = odd.slice_axis(1, Some(3), None, 1)?;
            let left = odd.slice_axis(1, None, Some(2), 1)?;
            let empty = NdArray::try_zeros(&[3, 0], dtype)?;
            assert!(has_contiguous_rows(&right));
            assert!(!has_contiguous_rows(&right.transpose()));
            let wide = concatenate(&[&right, &empty, &left, &right], 1)?;
            assert_eq!(
                wide.to_f64_vec()?,
                vec![
                    8., 9., 5., 6., 8., 9., 18., 19., 15., 16., 18., 19., 28., 29., 25., 26., 28.,
                    29.
                ]
            );
            let dense = NdArray::from_f64_vec(&[70., 71.], &[1, 2], dtype)?;
            let tall = concatenate(&[&left, &dense, &right], 0)?;
            assert_eq!(
                tall.to_f64_vec()?,
                vec![5., 6., 15., 16., 25., 26., 70., 71., 8., 9., 18., 19., 28., 29.]
            );
        }
        Ok(())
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
    fn contiguous_concatenate_reuses_one_lock_for_aliased_inputs() {
        let source = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let result = concatenate(&[&source, &source], 1).unwrap();

        assert_eq!(result.shape(), &[2, 4]);
        assert_eq!(
            result.to_f64_vec().unwrap(),
            vec![1.0, 2.0, 1.0, 2.0, 3.0, 4.0, 3.0, 4.0]
        );
        assert!(!result.shares_storage(&source));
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
    fn strided_promoted_concatenate_writes_directly_in_c_order() {
        let ints = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Int32)
            .unwrap()
            .transpose();
        let floats = NdArray::from_f64_vec(&[0.5, 1.5, 2.5, 3.5], &[2, 2], DType::Float64)
            .unwrap()
            .transpose();

        let result = concatenate(&[&ints, &floats], 1).unwrap();
        assert_eq!(result.dtype(), DType::Float64);
        assert_eq!(result.shape(), &[2, 4]);
        assert_eq!(
            result.to_f64_vec().unwrap(),
            vec![1.0, 3.0, 0.5, 2.5, 2.0, 4.0, 1.5, 3.5]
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
    fn stack_strided_inputs_preserves_logical_order_without_materializing_inputs() {
        let base = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let transposed = base.transpose();

        let result = stack(&[&transposed, &transposed], 1).unwrap();
        assert_eq!(result.shape(), &[3, 2, 2]);
        assert!(result.is_c_contiguous());
        assert_eq!(
            result.to_f64_vec().unwrap(),
            vec![1.0, 4.0, 1.0, 4.0, 2.0, 5.0, 2.0, 5.0, 3.0, 6.0, 3.0, 6.0]
        );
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
