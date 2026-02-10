// Indexing engine — Phase 3 implementation
//
// Implementation order (from plan):
// 1. Basic slicing -> view (start:stop:step, negative indices, multi-dim)
// 2. Scalar integer indexing -> dimension reduction
// 3. Ellipsis -> expands to fill remaining dims
// 4. np.newaxis -> inserts length-1 dimension
// 5. Boolean mask indexing -> always copy
// 6. Integer array indexing (fancy) -> always copy
// 7. Mixed basic + advanced indexing -> LAST
//
// Setitem only after getitem is fully gold-tested.

use crate::error::{NdarxError, NdarxResult};

/// A single slice specification along one axis.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Slice {
    pub start: Option<isize>,
    pub stop: Option<isize>,
    pub step: isize,
}

impl Slice {
    pub fn new(start: Option<isize>, stop: Option<isize>, step: isize) -> NdarxResult<Self> {
        if step == 0 {
            return Err(NdarxError::ValueError(
                "slice step cannot be zero".to_string(),
            ));
        }
        Ok(Self { start, stop, step })
    }

    /// Resolve a slice against a dimension size, returning (start, stop, step, length).
    ///
    /// Follows NumPy's slice resolution rules including negative indices and steps.
    /// Note: `start` and `stop` are returned as `isize` because `stop` can be -1
    /// for negative-step slices (meaning "past the beginning").
    pub fn resolve(self, dim_size: usize) -> (isize, isize, isize, usize) {
        let n = dim_size as isize;
        let step = self.step;

        // Resolve start
        let mut start = match self.start {
            Some(s) => {
                if s < 0 {
                    (s + n).max(0)
                } else {
                    s.min(n)
                }
            }
            None => {
                if step > 0 {
                    0
                } else {
                    n - 1
                }
            }
        };

        // Resolve stop
        let mut stop = match self.stop {
            Some(s) => {
                if s < 0 {
                    (s + n).max(if step > 0 { 0 } else { -1 })
                } else {
                    s.min(if step > 0 { n } else { n - 1 })
                }
            }
            None => {
                if step > 0 {
                    n
                } else {
                    -1
                }
            }
        };

        // Clamp
        if step > 0 {
            start = start.max(0).min(n);
            stop = stop.max(0).min(n);
        } else {
            start = start.max(-1).min(n - 1);
            stop = stop.max(-1).min(n - 1);
        }

        // Compute length
        let length = if step > 0 {
            if stop > start {
                ((stop - start - 1) / step + 1) as usize
            } else {
                0
            }
        } else if start > stop {
            ((start - stop - 1) / (-step) + 1) as usize
        } else {
            0
        };

        (start, stop, step, length)
    }
}

/// An index specification for one dimension.
#[derive(Debug, Clone)]
pub enum IndexSpec {
    /// Single integer index — reduces dimension.
    Index(isize),
    /// Slice — produces a view.
    Slice(Slice),
    /// Ellipsis — expands to fill remaining dims with full slices.
    Ellipsis,
    /// NewAxis — inserts a length-1 dimension.
    NewAxis,
    // TODO (Phase 3, step 5): BooleanMask
    // TODO (Phase 3, step 6): IntegerArray
}

/// Normalize a single integer index, supporting negative indices.
/// Returns the normalized (non-negative) index.
pub fn normalize_index(index: isize, dim_size: usize) -> NdarxResult<usize> {
    let n = dim_size as isize;
    let normalized = if index < 0 { index + n } else { index };
    if normalized < 0 || normalized >= n {
        return Err(NdarxError::IndexError {
            index,
            axis: 0, // caller should adjust
            size: dim_size,
        });
    }
    Ok(normalized as usize)
}

/// Parse a slice string like "1:3", "::2", "1::-1" into a Slice.
///
/// Follows Python/NumPy slice syntax: start:stop:step
pub fn parse_slice_str(s: &str) -> NdarxResult<Slice> {
    let parts: Vec<&str> = s.split(':').collect();

    let parse_part = |p: &str| -> NdarxResult<Option<isize>> {
        let trimmed = p.trim();
        if trimmed.is_empty() {
            Ok(None)
        } else {
            trimmed.parse::<isize>().map(Some).map_err(|_| {
                NdarxError::ValueError(format!("invalid slice component: '{trimmed}'"))
            })
        }
    };

    match parts.len() {
        1 => {
            // Just a number — this is an index, not a slice
            Err(NdarxError::ValueError(format!(
                "'{s}' is not a valid slice (use ':' for slicing)"
            )))
        }
        2 => {
            // start:stop
            let start = parse_part(parts[0])?;
            let stop = parse_part(parts[1])?;
            Slice::new(start, stop, 1)
        }
        3 => {
            // start:stop:step
            let start = parse_part(parts[0])?;
            let stop = parse_part(parts[1])?;
            let step = parse_part(parts[2])?.unwrap_or(1);
            Slice::new(start, stop, step)
        }
        _ => Err(NdarxError::ValueError(format!(
            "invalid slice syntax: '{s}'"
        ))),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn test_slice_forward() {
        let s = Slice::new(Some(1), Some(4), 1).unwrap(); // OK in test
        let (start, _stop, step, len) = s.resolve(5);
        assert_eq!((start, step, len), (1isize, 1, 3));
    }

    #[test]
    fn test_slice_backward() {
        let s = Slice::new(None, None, -1).unwrap(); // OK in test
        let (start, stop, step, len) = s.resolve(5);
        assert_eq!((start, stop, step, len), (4, -1, -1, 5));
    }

    #[test]
    fn test_slice_step2() {
        let s = Slice::new(Some(0), None, 2).unwrap(); // OK in test
        let (_start, _stop, _step, len) = s.resolve(5);
        assert_eq!(len, 3); // indices 0, 2, 4
    }

    #[test]
    fn test_slice_negative_indices() {
        let s = Slice::new(Some(-3), Some(-1), 1).unwrap(); // OK in test
        let (start, _stop, _step, len) = s.resolve(5);
        assert_eq!((start, len), (2isize, 2)); // indices 2, 3
    }

    #[test]
    fn test_slice_empty() {
        let s = Slice::new(Some(3), Some(1), 1).unwrap(); // OK in test
        let (_start, _stop, _step, len) = s.resolve(5);
        assert_eq!(len, 0);
    }

    #[test]
    fn test_normalize_index() {
        assert_eq!(normalize_index(2, 5).ok(), Some(2));
        assert_eq!(normalize_index(-1, 5).ok(), Some(4));
        assert_eq!(normalize_index(-5, 5).ok(), Some(0));
        assert!(normalize_index(5, 5).is_err());
        assert!(normalize_index(-6, 5).is_err());
    }

    #[test]
    fn test_parse_slice_str() {
        let s = parse_slice_str("1:3").unwrap(); // OK in test
        assert_eq!(s.start, Some(1));
        assert_eq!(s.stop, Some(3));
        assert_eq!(s.step, 1);

        let s = parse_slice_str("::2").unwrap(); // OK in test
        assert_eq!(s.start, None);
        assert_eq!(s.stop, None);
        assert_eq!(s.step, 2);

        let s = parse_slice_str("::-1").unwrap(); // OK in test
        assert_eq!(s.step, -1);
    }

    #[test]
    fn test_parse_slice_str_invalid() {
        assert!(parse_slice_str("abc").is_err());
        assert!(parse_slice_str("1:2:3:4").is_err());
    }

    #[test]
    fn test_step_zero_rejected() {
        assert!(Slice::new(Some(0), Some(5), 0).is_err());
    }

    #[test]
    fn test_slice_resolve_full_forward() {
        // ":" on dim_size=5 -> start=0, stop=5, step=1, length=5
        let s = Slice::new(None, None, 1).unwrap(); // OK in test
        let (start, stop, step, len) = s.resolve(5);
        assert_eq!((start, stop, step, len), (0, 5, 1, 5));
    }

    #[test]
    fn test_slice_resolve_single_element() {
        // "2:3" on dim_size=5 -> length=1
        let s = Slice::new(Some(2), Some(3), 1).unwrap(); // OK in test
        let (start, _stop, _step, len) = s.resolve(5);
        assert_eq!((start, len), (2, 1));
    }

    #[test]
    fn test_slice_resolve_large_step() {
        // "0:10:3" on dim_size=10 -> indices 0, 3, 6, 9 -> length=4
        let s = Slice::new(Some(0), Some(10), 3).unwrap(); // OK in test
        let (_start, _stop, _step, len) = s.resolve(10);
        assert_eq!(len, 4);
    }

    #[test]
    fn test_slice_resolve_negative_step_explicit_bounds() {
        // "3:0:-1" on dim_size=5 -> indices 3, 2, 1 -> length=3
        let s = Slice::new(Some(3), Some(0), -1).unwrap(); // OK in test
        let (start, stop, step, len) = s.resolve(5);
        assert_eq!((start, stop, step, len), (3, 0, -1, 3));
    }

    #[test]
    fn test_slice_resolve_out_of_bounds_clamped() {
        // "0:100" on dim_size=5 -> clamped to 0:5, length=5
        let s = Slice::new(Some(0), Some(100), 1).unwrap(); // OK in test
        let (_start, _stop, _step, len) = s.resolve(5);
        assert_eq!(len, 5);
    }

    #[test]
    fn test_slice_resolve_negative_start_beyond_dim() {
        // "-10:" on dim_size=5 -> start clamped to 0
        let s = Slice::new(Some(-10), None, 1).unwrap(); // OK in test
        let (start, _stop, _step, len) = s.resolve(5);
        assert_eq!((start, len), (0, 5));
    }

    #[test]
    fn test_slice_resolve_dim_size_zero() {
        let s = Slice::new(None, None, 1).unwrap(); // OK in test
        let (_start, _stop, _step, len) = s.resolve(0);
        assert_eq!(len, 0);
    }

    #[test]
    fn test_parse_slice_str_step_zero() {
        // "0:5:0" should produce a Slice::new error
        assert!(parse_slice_str("0:5:0").is_err());
    }

    #[test]
    fn test_normalize_index_zero_dim() {
        // Normalizing against dim_size=0 should always fail
        assert!(normalize_index(0, 0).is_err());
    }

    #[test]
    fn test_slice_resolve_dim_size_one() {
        // ":" on dim_size=1 -> start=0, stop=1, step=1, length=1
        let s = Slice::new(None, None, 1).unwrap();
        let (start, stop, step, len) = s.resolve(1);
        assert_eq!((start, stop, step, len), (0, 1, 1, 1));

        // "::-1" on dim_size=1 -> start=0, stop=-1, step=-1, length=1
        let s = Slice::new(None, None, -1).unwrap();
        let (start, _stop, step, len) = s.resolve(1);
        assert_eq!((start, step, len), (0, -1, 1));
    }

    #[test]
    fn test_normalize_index_dim_size_one() {
        assert_eq!(normalize_index(0, 1).ok(), Some(0));
        assert_eq!(normalize_index(-1, 1).ok(), Some(0));
        assert!(normalize_index(1, 1).is_err());
    }
}
