use crate::error::{NdarxError, NdarxResult};
use crate::shape::checked_shape_size;

/// Result of broadcasting two shapes together.
#[derive(Debug, Clone)]
pub struct BroadcastResult {
    /// The output shape after broadcasting.
    pub shape: Vec<usize>,
    /// Stride adjustments for the first operand (0 for broadcast dimensions).
    pub strides_a: Vec<isize>,
    /// Stride adjustments for the second operand (0 for broadcast dimensions).
    pub strides_b: Vec<isize>,
}

/// Compute the broadcast shape for two input shapes following NumPy rules:
///
/// 1. Shapes are right-aligned
/// 2. Dimensions are compatible if equal or one is 1
/// 3. Missing dimensions are treated as 1
///
/// Returns the output shape, or an error if shapes are incompatible.
pub fn broadcast_shapes(shape_a: &[usize], shape_b: &[usize]) -> NdarxResult<Vec<usize>> {
    let ndim = shape_a.len().max(shape_b.len());
    let mut result = Vec::with_capacity(ndim);

    for i in 0..ndim {
        let da = if i < ndim - shape_a.len() {
            1
        } else {
            shape_a[i - (ndim - shape_a.len())]
        };
        let db = if i < ndim - shape_b.len() {
            1
        } else {
            shape_b[i - (ndim - shape_b.len())]
        };

        if da == db {
            result.push(da);
        } else if da == 1 {
            result.push(db);
        } else if db == 1 {
            result.push(da);
        } else {
            return Err(NdarxError::BroadcastError(
                format_shape(shape_a),
                format_shape(shape_b),
            ));
        }
    }

    checked_shape_size(&result, "broadcast")?;
    Ok(result)
}

/// Compute broadcast strides for an operand given its original shape/strides
/// and the broadcast output shape.
///
/// For dimensions where the operand has size 1 but the output has size > 1,
/// the stride is set to 0 (broadcast dimension).
pub fn broadcast_strides(
    orig_shape: &[usize],
    orig_strides: &[isize],
    out_shape: &[usize],
) -> Vec<isize> {
    let ndim = out_shape.len();
    let orig_ndim = orig_shape.len();
    let leading = ndim.saturating_sub(orig_ndim);
    let mut strides = vec![0isize; ndim];

    for i in 0..ndim {
        if i < leading {
            // Prepended dimension — stride is 0 (broadcast)
            strides[i] = 0;
        } else {
            let oi = i - leading;
            if orig_shape[oi] == out_shape[i] {
                strides[i] = orig_strides[oi];
            } else {
                // orig_shape[oi] must be 1, broadcast -> stride 0
                strides[i] = 0;
            }
        }
    }

    strides
}

/// Broadcast two operands' shapes and compute adjusted strides.
pub fn broadcast_binary(
    shape_a: &[usize],
    strides_a: &[isize],
    shape_b: &[usize],
    strides_b: &[isize],
) -> NdarxResult<BroadcastResult> {
    let out_shape = broadcast_shapes(shape_a, shape_b)?;
    let adj_a = broadcast_strides(shape_a, strides_a, &out_shape);
    let adj_b = broadcast_strides(shape_b, strides_b, &out_shape);

    Ok(BroadcastResult {
        shape: out_shape,
        strides_a: adj_a,
        strides_b: adj_b,
    })
}

/// Broadcast multiple shapes together (variadic).
pub fn broadcast_shapes_multi(shapes: &[&[usize]]) -> NdarxResult<Vec<usize>> {
    if shapes.is_empty() {
        return Ok(vec![]);
    }
    let mut result = shapes[0].to_vec();
    checked_shape_size(&result, "broadcast")?;
    for shape in &shapes[1..] {
        result = broadcast_shapes(&result, shape)?;
    }
    Ok(result)
}

fn format_shape(shape: &[usize]) -> String {
    if shape.is_empty() {
        "()".to_string()
    } else {
        format!(
            "({})",
            shape
                .iter()
                .map(|s| s.to_string())
                .collect::<Vec<_>>()
                .join(",")
        )
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn test_same_shape() {
        let r = broadcast_shapes(&[3, 4], &[3, 4]);
        assert_eq!(r.ok(), Some(vec![3, 4]));
    }

    #[test]
    fn test_scalar_broadcast() {
        let r = broadcast_shapes(&[3, 4], &[]);
        assert_eq!(r.ok(), Some(vec![3, 4]));
    }

    #[test]
    fn test_1d_broadcast() {
        let r = broadcast_shapes(&[3, 4], &[4]);
        assert_eq!(r.ok(), Some(vec![3, 4]));
    }

    #[test]
    fn test_dimension_1_broadcast() {
        let r = broadcast_shapes(&[3, 1], &[1, 4]);
        assert_eq!(r.ok(), Some(vec![3, 4]));
    }

    #[test]
    fn test_different_ndim() {
        let r = broadcast_shapes(&[2, 3, 4], &[4]);
        assert_eq!(r.ok(), Some(vec![2, 3, 4]));
    }

    #[test]
    fn test_incompatible() {
        let r = broadcast_shapes(&[3], &[4]);
        assert!(r.is_err());
    }

    #[test]
    fn test_zero_dim() {
        let r = broadcast_shapes(&[0, 4], &[1, 4]);
        assert_eq!(r.ok(), Some(vec![0, 4]));
    }

    #[test]
    fn test_broadcast_strides_simple() {
        // shape (1, 4), strides (32, 8) broadcast to (3, 4)
        let strides = broadcast_strides(&[1, 4], &[32, 8], &[3, 4]);
        assert_eq!(strides, vec![0, 8]);
    }

    #[test]
    fn test_broadcast_strides_prepend() {
        // shape (4,), strides (8,) broadcast to (3, 4)
        let strides = broadcast_strides(&[4], &[8], &[3, 4]);
        assert_eq!(strides, vec![0, 8]);
    }

    #[test]
    fn test_broadcast_binary_result() {
        let r = broadcast_binary(&[3, 1], &[8, 8], &[1, 4], &[32, 8]);
        assert!(r.is_ok());
        let r = r.unwrap(); // OK in test
        assert_eq!(r.shape, vec![3, 4]);
        assert_eq!(r.strides_a, vec![8, 0]);
        assert_eq!(r.strides_b, vec![0, 8]);
    }

    #[test]
    fn test_broadcast_multi() {
        let r = broadcast_shapes_multi(&[&[3, 1], &[1, 4], &[1, 1]]);
        assert_eq!(r.ok(), Some(vec![3, 4]));
    }

    // -- 5+ dimension broadcasting (B.3) --

    #[test]
    fn test_broadcast_5d() {
        // (2,1,1,1,3) broadcast with (1,1,4,1,1) → (2,1,4,1,3)
        let r = broadcast_shapes(&[2, 1, 1, 1, 3], &[1, 1, 4, 1, 1]);
        assert_eq!(r.ok(), Some(vec![2, 1, 4, 1, 3]));
    }

    #[test]
    fn test_broadcast_6d() {
        // (1,2,1,4,1,6) broadcast with (3,1,1,4,5,1) → (3,2,1,4,5,6)
        let r = broadcast_shapes(&[1, 2, 1, 4, 1, 6], &[3, 1, 1, 4, 5, 1]);
        assert_eq!(r.ok(), Some(vec![3, 2, 1, 4, 5, 6]));
    }

    #[test]
    fn test_broadcast_shape_mismatch_5d() {
        // (2,3,4,5,6) vs (2,3,4,5,7) — last dim incompatible
        let r = broadcast_shapes(&[2, 3, 4, 5, 6], &[2, 3, 4, 5, 7]);
        assert!(r.is_err());
    }

    #[test]
    fn test_broadcast_multi_5_shapes() {
        // 5 shapes, each contributing one non-1 dimension
        let r =
            broadcast_shapes_multi(&[&[3, 1, 1], &[1, 4, 1], &[1, 1, 5], &[1, 1, 1], &[3, 4, 5]]);
        assert_eq!(r.ok(), Some(vec![3, 4, 5]));
    }
}
