use crate::error::{NdarxError, NdarxResult};

/// Maximum byte allocation made for one ndarray.
///
/// This cross-backend ceiling keeps hostile but arithmetically valid shapes
/// from turning a JavaScript call into a multi-gigabyte allocation attempt.
pub const MAX_ARRAY_BYTES: usize = 1024 * 1024 * 1024;

/// Largest dimension representable without changing meaning between the
/// native signed metadata contract and wasm32.
pub const MAX_CROSS_BACKEND_DIMENSION: usize = i32::MAX as usize;

/// Largest rank accepted by every public backend. Bounding rank keeps shape,
/// stride, and index metadata proportional to a small product-wide constant.
pub const MAX_CROSS_BACKEND_RANK: usize = 64;

/// Largest signed byte stride representable by both the native and wasm32
/// backends. Zero-sized shapes still carry strides, so the allocation byte
/// limit alone is not enough to keep their metadata portable.
pub const MAX_CROSS_BACKEND_STRIDE_BYTES: usize = i32::MAX as usize;

fn shape_error(context: &str, detail: impl std::fmt::Display) -> NdarxError {
    NdarxError::ValueError(format!("{context}: {detail}"))
}

/// Convert allocator rejection into the same recoverable error family as
/// invalid shape arithmetic.
pub fn allocation_error(
    context: &str,
    nbytes: usize,
    error: std::collections::TryReserveError,
) -> NdarxError {
    shape_error(
        context,
        format!("could not reserve {nbytes} bytes: {error}"),
    )
}

/// Return the number of elements described by `shape` without allowing
/// platform-sized arithmetic to wrap.
///
/// An empty shape is a scalar and therefore has one element. Dimensions must
/// fit in `isize` because ndarray byte strides and traversal offsets use
/// `isize` internally.
pub fn checked_shape_size(shape: &[usize], context: &str) -> NdarxResult<usize> {
    if shape.len() > MAX_CROSS_BACKEND_RANK {
        return Err(shape_error(
            context,
            format!(
                "rank {} exceeds the cross-backend limit of {MAX_CROSS_BACKEND_RANK}",
                shape.len()
            ),
        ));
    }

    let mut size = 1usize;
    for (axis, &dim) in shape.iter().enumerate() {
        if dim > MAX_CROSS_BACKEND_DIMENSION {
            return Err(shape_error(
                context,
                format!(
                    "dimension {dim} at axis {axis} exceeds the cross-backend limit of {MAX_CROSS_BACKEND_DIMENSION}"
                ),
            ));
        }
        isize::try_from(dim).map_err(|_| {
            shape_error(
                context,
                format!("dimension {dim} exceeds this platform's addressable index range"),
            )
        })?;
        size = size.checked_mul(dim).ok_or_else(|| {
            shape_error(
                context,
                format!("shape product overflow for shape {shape:?}"),
            )
        })?;
        if size > isize::MAX as usize {
            return Err(shape_error(
                context,
                format!(
                    "shape {shape:?} contains {size} elements, exceeding this platform's addressable element range"
                ),
            ));
        }
    }
    Ok(size)
}

/// Return the logical byte size for a shape and item size.
///
/// The byte count is restricted to `isize::MAX` because all reachable byte
/// offsets are represented as `isize` before being converted back to `usize`.
pub fn checked_nbytes(shape: &[usize], itemsize: usize, context: &str) -> NdarxResult<usize> {
    let size = checked_shape_size(shape, context)?;
    let nbytes = size.checked_mul(itemsize).ok_or_else(|| {
        shape_error(
            context,
            format!("byte-size overflow for shape {shape:?} and itemsize {itemsize}"),
        )
    })?;
    if nbytes > isize::MAX as usize {
        return Err(shape_error(
            context,
            format!(
                "array requires {nbytes} bytes, exceeding this platform's addressable byte range"
            ),
        ));
    }
    if nbytes > MAX_ARRAY_BYTES {
        return Err(shape_error(
            context,
            format!(
                "array byte size {nbytes} exceeds ndarx's temporary per-array limit of {MAX_ARRAY_BYTES} bytes"
            ),
        ));
    }
    Ok(nbytes)
}

/// Validate the byte size of a newly allocated ndarray against the product's
/// explicit per-array allocation ceiling.
pub fn checked_allocation_nbytes(
    shape: &[usize],
    itemsize: usize,
    context: &str,
) -> NdarxResult<usize> {
    checked_nbytes(shape, itemsize, context)
}

/// Allocate capacity for a shape-derived vector without invoking Rust's
/// infallible allocation path. `count` is checked as a one-dimensional shape,
/// so the product-wide byte ceiling applies to typed temporaries as well as
/// ndarray byte storage.
pub fn try_vec_with_capacity<T>(count: usize, context: &str) -> NdarxResult<Vec<T>> {
    let nbytes = checked_allocation_nbytes(&[count], std::mem::size_of::<T>(), context)?;
    let mut values = Vec::new();
    values
        .try_reserve_exact(count)
        .map_err(|error| allocation_error(context, nbytes, error))?;
    Ok(values)
}

/// Fallible zero-initialized typed allocation for shape-derived outputs and
/// scratch space.
pub fn try_zeroed_vec<T>(count: usize, context: &str) -> NdarxResult<Vec<T>>
where
    T: Clone + Default,
{
    let mut values = try_vec_with_capacity(count, context)?;
    values.resize(count, T::default());
    Ok(values)
}

pub fn checked_c_strides(
    shape: &[usize],
    itemsize: usize,
    context: &str,
) -> NdarxResult<Vec<isize>> {
    checked_nbytes(shape, itemsize, context)?;
    let ndim = shape.len();
    if ndim == 0 {
        return Ok(vec![]);
    }

    let mut strides = vec![0isize; ndim];
    strides[ndim - 1] = isize::try_from(itemsize)
        .map_err(|_| shape_error(context, format!("itemsize {itemsize} exceeds isize::MAX")))?;
    if itemsize > MAX_CROSS_BACKEND_STRIDE_BYTES {
        return Err(shape_error(
            context,
            "itemsize exceeds the cross-backend byte-stride range",
        ));
    }
    for i in (0..ndim - 1).rev() {
        let dim = isize::try_from(shape[i + 1]).map_err(|_| {
            shape_error(
                context,
                format!("dimension {} exceeds isize::MAX", shape[i + 1]),
            )
        })?;
        strides[i] = strides[i + 1].checked_mul(dim).ok_or_else(|| {
            shape_error(
                context,
                format!("C-order stride overflow for shape {shape:?}"),
            )
        })?;
        if strides[i] > i32::MAX as isize {
            return Err(shape_error(
                context,
                format!("C-order byte stride exceeds the cross-backend range for shape {shape:?}"),
            ));
        }
    }
    Ok(strides)
}

pub fn checked_f_strides(
    shape: &[usize],
    itemsize: usize,
    context: &str,
) -> NdarxResult<Vec<isize>> {
    checked_nbytes(shape, itemsize, context)?;
    let ndim = shape.len();
    if ndim == 0 {
        return Ok(vec![]);
    }

    let mut strides = vec![0isize; ndim];
    strides[0] = isize::try_from(itemsize)
        .map_err(|_| shape_error(context, format!("itemsize {itemsize} exceeds isize::MAX")))?;
    if itemsize > MAX_CROSS_BACKEND_STRIDE_BYTES {
        return Err(shape_error(
            context,
            "itemsize exceeds the cross-backend byte-stride range",
        ));
    }
    for i in 1..ndim {
        let dim = isize::try_from(shape[i - 1]).map_err(|_| {
            shape_error(
                context,
                format!("dimension {} exceeds isize::MAX", shape[i - 1]),
            )
        })?;
        strides[i] = strides[i - 1].checked_mul(dim).ok_or_else(|| {
            shape_error(
                context,
                format!("F-order stride overflow for shape {shape:?}"),
            )
        })?;
        if strides[i] > i32::MAX as isize {
            return Err(shape_error(
                context,
                format!("F-order byte stride exceeds the cross-backend range for shape {shape:?}"),
            ));
        }
    }
    Ok(strides)
}

/// Compute a byte offset for already-bounds-checked indices.
pub fn checked_byte_offset(
    strides: &[isize],
    base_offset: usize,
    indices: &[usize],
    context: &str,
) -> NdarxResult<usize> {
    if strides.len() != indices.len() {
        return Err(shape_error(
            context,
            format!(
                "index rank {} does not match stride rank {}",
                indices.len(),
                strides.len()
            ),
        ));
    }

    let mut offset = isize::try_from(base_offset).map_err(|_| {
        shape_error(
            context,
            format!("base offset {base_offset} exceeds isize::MAX"),
        )
    })?;
    for (&idx, &stride) in indices.iter().zip(strides) {
        let idx = isize::try_from(idx)
            .map_err(|_| shape_error(context, "index exceeds this platform's addressable range"))?;
        let delta = idx
            .checked_mul(stride)
            .ok_or_else(|| shape_error(context, "byte-offset multiplication overflow"))?;
        offset = offset
            .checked_add(delta)
            .ok_or_else(|| shape_error(context, "byte-offset addition overflow"))?;
    }
    usize::try_from(offset).map_err(|_| shape_error(context, "computed byte offset is negative"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scalar_and_zero_sized_shapes_are_preserved() {
        assert_eq!(checked_shape_size(&[], "test").ok(), Some(1));
        assert_eq!(checked_shape_size(&[7, 0, 9], "test").ok(), Some(0));
        assert_eq!(checked_nbytes(&[7, 0, 9], 8, "test").ok(), Some(0));
    }

    #[test]
    fn rejects_dimension_product_and_byte_size_overflow() {
        assert!(checked_shape_size(&[usize::MAX], "test").is_err());
        assert!(checked_shape_size(&[isize::MAX as usize, 2], "test").is_err());
        assert!(checked_shape_size(&[MAX_CROSS_BACKEND_DIMENSION + 1, 0], "test").is_err());
        assert!(checked_nbytes(&[isize::MAX as usize], 2, "test").is_err());
    }

    #[test]
    fn enforces_the_temporary_per_array_limit_without_allocating() {
        assert_eq!(
            checked_nbytes(&[MAX_ARRAY_BYTES], 1, "test").ok(),
            Some(MAX_ARRAY_BYTES)
        );
        assert!(checked_nbytes(&[MAX_ARRAY_BYTES + 1], 1, "test").is_err());
        assert!(checked_allocation_nbytes(&[MAX_ARRAY_BYTES + 1], 1, "test").is_err());
    }

    #[test]
    fn rejects_stride_and_offset_overflow() {
        assert!(checked_c_strides(&[2, isize::MAX as usize], 8, "test").is_err());
        assert!(checked_f_strides(&[isize::MAX as usize, 2], 8, "test").is_err());
        assert!(checked_byte_offset(&[isize::MAX], 0, &[2], "test").is_err());
        assert!(checked_c_strides(&[0, i32::MAX as usize, 2], 8, "test").is_err());
        assert!(checked_f_strides(&[2, i32::MAX as usize, 0], 8, "test").is_err());
    }
}
