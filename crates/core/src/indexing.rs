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
use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::Arc;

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
        // Empty dimensions always produce an empty slice.
        // Keep start at 0 to avoid producing negative byte offsets in view creation
        // for cases like `[::-1]` on an axis of length 0.
        if dim_size == 0 {
            return (0, if self.step > 0 { 0 } else { -1 }, self.step, 0);
        }

        let n = dim_size as isize;
        let step = self.step;

        // Resolve start
        let mut start = match self.start {
            Some(s) => {
                if s < 0 {
                    if step > 0 {
                        (s + n).max(0)
                    } else {
                        // For negative-step slices, very negative starts clamp to -1
                        // (e.g. slice(-10, None, -1).indices(5) -> (-1, -1, -1)).
                        (s + n).max(-1)
                    }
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
                let distance = (stop - start - 1) as usize;
                distance / step.unsigned_abs() + 1
            } else {
                0
            }
        } else if start > stop {
            let distance = (start - stop - 1) as usize;
            distance / step.unsigned_abs() + 1
        } else {
            0
        };

        (start, stop, step, length)
    }
}

/// A full slice (`:`) — selects all elements along a dimension.
pub const FULL_SLICE: Slice = Slice {
    start: None,
    stop: None,
    step: 1,
};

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
}

/// Expand ellipsis in index specs and validate against array ndim.
///
/// After expansion:
/// - No Ellipsis entries remain
/// - The number of Slice + Index entries equals `ndim`
/// - NewAxis entries are preserved in position
///
/// If no ellipsis is present and fewer than `ndim` axes are indexed,
/// trailing full slices are appended (matching NumPy behavior).
pub fn expand_index_specs(specs: &[IndexSpec], ndim: usize) -> NdarxResult<Vec<IndexSpec>> {
    let mut n_consumed = 0usize;
    let mut ellipsis_count = 0usize;

    for spec in specs {
        match spec {
            IndexSpec::Index(_) | IndexSpec::Slice(_) => n_consumed += 1,
            IndexSpec::NewAxis => {}
            IndexSpec::Ellipsis => ellipsis_count += 1,
        }
    }

    if ellipsis_count > 1 {
        return Err(NdarxError::ValueError(
            "an index can only have a single ellipsis ('...')".to_string(),
        ));
    }

    if n_consumed > ndim {
        return Err(NdarxError::ValueError(format!(
            "too many indices for array: array is {ndim}-dimensional, but {n_consumed} were indexed"
        )));
    }

    let n_fill = ndim - n_consumed;

    let mut expanded = Vec::with_capacity(specs.len() + n_fill);
    let mut did_expand = false;

    for spec in specs {
        match spec {
            IndexSpec::Ellipsis => {
                did_expand = true;
                for _ in 0..n_fill {
                    expanded.push(IndexSpec::Slice(FULL_SLICE));
                }
            }
            other => expanded.push(other.clone()),
        }
    }

    // If no ellipsis was present, append trailing full slices
    if !did_expand {
        for _ in 0..n_fill {
            expanded.push(IndexSpec::Slice(FULL_SLICE));
        }
    }

    Ok(expanded)
}

/// Parse a multi-dimensional index string like "1:3, :, 0" into a Vec<IndexSpec>.
///
/// Supports: integer indices, slices, ellipsis ("..."), newaxis ("newaxis"/"None").
pub fn parse_index_str(s: &str) -> NdarxResult<Vec<IndexSpec>> {
    let parts: Vec<&str> = s.split(',').map(|p| p.trim()).collect();
    let mut specs = Vec::with_capacity(parts.len());

    for part in parts {
        if part == "..." || part == "Ellipsis" {
            specs.push(IndexSpec::Ellipsis);
        } else if part == "newaxis" || part == "None" {
            specs.push(IndexSpec::NewAxis);
        } else if part.contains(':') {
            specs.push(IndexSpec::Slice(parse_slice_str(part)?));
        } else {
            let trimmed = part.trim();
            let idx = trimmed
                .parse::<isize>()
                .map_err(|_| NdarxError::ValueError(format!("invalid index: '{trimmed}'")))?;
            specs.push(IndexSpec::Index(idx));
        }
    }

    Ok(specs)
}

// ---------------------------------------------------------------------------
// Thread-local LRU cache for parsed+expanded index specs
// ---------------------------------------------------------------------------

const INDEX_CACHE_MAX_ENTRIES: usize = 64;

thread_local! {
    static INDEX_CACHE: RefCell<HashMap<(u64, usize), Arc<Vec<IndexSpec>>>> =
        RefCell::new(HashMap::with_capacity(INDEX_CACHE_MAX_ENTRIES));
}

#[inline]
fn hash_index_str(s: &str) -> u64 {
    // FNV-1a hash — fast, no dependencies
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in s.as_bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

/// Parse an index string and expand it for the given ndim, using a thread-local cache.
/// This avoids re-parsing and re-expanding the same string on repeated calls.
pub fn parse_and_expand_cached(s: &str, ndim: usize) -> NdarxResult<Arc<Vec<IndexSpec>>> {
    let key = (hash_index_str(s), ndim);

    // Check cache
    let cached = INDEX_CACHE.with(|cache| cache.borrow().get(&key).cloned());
    if let Some(expanded) = cached {
        return Ok(expanded);
    }

    // Parse + expand
    let specs = parse_index_str(s)?;
    let expanded = Arc::new(expand_index_specs(&specs, ndim)?);

    // Store in cache (evict all if full — simple but effective for benchmarks)
    INDEX_CACHE.with(|cache| {
        let mut cache = cache.borrow_mut();
        if cache.len() >= INDEX_CACHE_MAX_ENTRIES {
            cache.clear();
        }
        cache.insert(key, expanded.clone());
    });

    Ok(expanded)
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
    fn test_slice_resolve_minimum_negative_step() {
        let s = Slice::new(None, None, isize::MIN).unwrap();
        let (start, stop, step, len) = s.resolve(5);
        assert_eq!((start, stop, step, len), (4, -1, isize::MIN, 1));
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
    fn test_slice_resolve_negative_step_start_beyond_dim() {
        // "-10::-1" on dim_size=5 -> empty; Python slice.indices gives (-1, -1, -1).
        let s = Slice::new(Some(-10), None, -1).unwrap();
        let (start, stop, step, len) = s.resolve(5);
        assert_eq!((start, stop, step, len), (-1, -1, -1, 0));
    }

    #[test]
    fn test_slice_resolve_negative_step_start_beyond_dim_with_stop() {
        // "-10:0:-1" on dim_size=5 -> empty
        let s = Slice::new(Some(-10), Some(0), -1).unwrap();
        let (start, stop, step, len) = s.resolve(5);
        assert_eq!((start, stop, step, len), (-1, 0, -1, 0));
    }

    #[test]
    fn test_slice_resolve_dim_size_zero() {
        let s = Slice::new(None, None, 1).unwrap(); // OK in test
        let (start, stop, step, len) = s.resolve(0);
        assert_eq!((start, stop, step, len), (0, 0, 1, 0));
    }

    #[test]
    fn test_slice_resolve_dim_size_zero_negative_step() {
        let s = Slice::new(None, None, -1).unwrap(); // OK in test
        let (start, stop, step, len) = s.resolve(0);
        assert_eq!((start, stop, step, len), (0, -1, -1, 0));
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

    // -- expand_index_specs tests --

    #[test]
    fn test_expand_no_ellipsis_fills_trailing() {
        // 3-d array, specs = [Index(0)] → expanded should have 3 specs
        let specs = vec![IndexSpec::Index(0)];
        let expanded = expand_index_specs(&specs, 3).unwrap();
        assert_eq!(expanded.len(), 3);
        assert!(matches!(expanded[0], IndexSpec::Index(0)));
        assert!(matches!(expanded[1], IndexSpec::Slice(_)));
        assert!(matches!(expanded[2], IndexSpec::Slice(_)));
    }

    #[test]
    fn test_expand_ellipsis_at_start() {
        // 3-d, specs = [Ellipsis, Index(0)] → [Slice, Slice, Index(0)]
        // Ellipsis expands to 2 Slices (3 - 1 = 2 dims to fill), then Index(0)
        let specs = vec![IndexSpec::Ellipsis, IndexSpec::Index(0)];
        let expanded = expand_index_specs(&specs, 3).unwrap();
        assert_eq!(expanded.len(), 3);
        assert!(matches!(expanded[0], IndexSpec::Slice(_)));
        assert!(matches!(expanded[1], IndexSpec::Slice(_)));
        assert!(matches!(expanded[2], IndexSpec::Index(0)));
    }

    #[test]
    fn test_expand_ellipsis_in_middle() {
        // 4-d, specs = [Index(0), Ellipsis, Index(1)]
        let specs = vec![
            IndexSpec::Index(0),
            IndexSpec::Ellipsis,
            IndexSpec::Index(1),
        ];
        let expanded = expand_index_specs(&specs, 4).unwrap();
        // 2 Index specs → 4-2=2 fill slices
        assert_eq!(expanded.len(), 4); // Index + Slice + Slice + Index
        assert!(matches!(expanded[0], IndexSpec::Index(0)));
        assert!(matches!(expanded[1], IndexSpec::Slice(_)));
        assert!(matches!(expanded[2], IndexSpec::Slice(_)));
        assert!(matches!(expanded[3], IndexSpec::Index(1)));
    }

    #[test]
    fn test_expand_double_ellipsis_error() {
        let specs = vec![IndexSpec::Ellipsis, IndexSpec::Ellipsis];
        assert!(expand_index_specs(&specs, 2).is_err());
    }

    #[test]
    fn test_expand_too_many_indices_error() {
        let specs = vec![
            IndexSpec::Index(0),
            IndexSpec::Index(1),
            IndexSpec::Index(2),
        ];
        assert!(expand_index_specs(&specs, 2).is_err());
    }

    #[test]
    fn test_expand_newaxis_not_counted() {
        // NewAxis doesn't consume a dimension
        let specs = vec![IndexSpec::NewAxis, IndexSpec::Index(0)];
        let expanded = expand_index_specs(&specs, 2).unwrap();
        // NewAxis + Index + 1 trailing full slice
        assert_eq!(expanded.len(), 3);
        assert!(matches!(expanded[0], IndexSpec::NewAxis));
        assert!(matches!(expanded[1], IndexSpec::Index(0)));
        assert!(matches!(expanded[2], IndexSpec::Slice(_)));
    }

    #[test]
    fn test_expand_0d() {
        // 0-d array: no indices needed
        let specs: Vec<IndexSpec> = vec![];
        let expanded = expand_index_specs(&specs, 0).unwrap();
        assert_eq!(expanded.len(), 0);
    }

    #[test]
    fn test_expand_ellipsis_0d() {
        // 0-d with ellipsis: expands to nothing
        let specs = vec![IndexSpec::Ellipsis];
        let expanded = expand_index_specs(&specs, 0).unwrap();
        assert_eq!(expanded.len(), 0);
    }

    // -- parse_index_str tests --

    #[test]
    fn test_parse_index_str_basic() {
        let specs = parse_index_str("0, 1:3").unwrap();
        assert_eq!(specs.len(), 2);
        assert!(matches!(specs[0], IndexSpec::Index(0)));
        match &specs[1] {
            IndexSpec::Slice(s) => {
                assert_eq!(s.start, Some(1));
                assert_eq!(s.stop, Some(3));
                assert_eq!(s.step, 1);
            }
            _ => panic!("expected Slice"),
        }
    }

    #[test]
    fn test_parse_index_str_ellipsis() {
        let specs = parse_index_str("..., 0").unwrap();
        assert_eq!(specs.len(), 2);
        assert!(matches!(specs[0], IndexSpec::Ellipsis));
        assert!(matches!(specs[1], IndexSpec::Index(0)));
    }

    #[test]
    fn test_parse_index_str_newaxis() {
        let specs = parse_index_str("newaxis, :").unwrap();
        assert_eq!(specs.len(), 2);
        assert!(matches!(specs[0], IndexSpec::NewAxis));
        assert!(matches!(specs[1], IndexSpec::Slice(_)));
    }

    #[test]
    fn test_parse_index_str_negative() {
        let specs = parse_index_str("-1, ::-1").unwrap();
        assert_eq!(specs.len(), 2);
        assert!(matches!(specs[0], IndexSpec::Index(-1)));
        match &specs[1] {
            IndexSpec::Slice(s) => {
                assert_eq!(s.start, None);
                assert_eq!(s.stop, None);
                assert_eq!(s.step, -1);
            }
            _ => panic!("expected Slice"),
        }
    }
}
