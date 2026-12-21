/// Array property flags matching NumPy's ndarray flags.
///
/// These flags track memory layout and mutability properties of an array.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ArrayFlags {
    /// Row-major (C-style) contiguous layout
    pub c_contiguous: bool,
    /// Column-major (Fortran-style) contiguous layout
    pub f_contiguous: bool,
    /// Whether the array data can be modified
    pub writeable: bool,
    /// Whether the array owns its data buffer (vs being a view)
    pub owns_data: bool,
}

impl ArrayFlags {
    /// Flags for a newly created **multi-dimensional** array that owns its data in C order.
    ///
    /// **Warning:** This sets `f_contiguous = false`, which is incorrect for 1-d
    /// and 0-d arrays (which are both C- and F-contiguous). For production use,
    /// prefer constructing flags via [`compute_contiguity`] or [`Self::new_scalar`].
    pub fn new_c_contiguous() -> Self {
        Self {
            c_contiguous: true,
            f_contiguous: false,
            writeable: true,
            owns_data: true,
        }
    }

    /// Flags for a newly created array that owns its data in Fortran order.
    pub fn new_f_contiguous() -> Self {
        Self {
            c_contiguous: false,
            f_contiguous: true,
            writeable: true,
            owns_data: true,
        }
    }

    /// Flags for a 0-d or 1-element array (both C and F contiguous).
    pub fn new_scalar() -> Self {
        Self {
            c_contiguous: true,
            f_contiguous: true,
            writeable: true,
            owns_data: true,
        }
    }

    /// Flags for a freshly-allocated C-order array, computed from shape
    /// without iterating strides. 0-d and 1-d shapes are both C and F contiguous.
    /// Multi-dimensional shapes are only C-contiguous (unless all-1 or zero-size).
    pub fn new_c_owned(shape: &[usize]) -> Self {
        let ndim = shape.len();
        // 0-d, 1-d, zero-size, or all-size-1 → both C and F contiguous
        let both =
            ndim <= 1 || shape.contains(&0) || shape.iter().filter(|&&d| d != 1).count() <= 1;
        Self {
            c_contiguous: true,
            f_contiguous: both,
            writeable: true,
            owns_data: true,
        }
    }

    /// Flags for a view (does not own data).
    pub fn new_view(c_contiguous: bool, f_contiguous: bool) -> Self {
        Self {
            c_contiguous,
            f_contiguous,
            writeable: true,
            owns_data: false,
        }
    }

    /// Flags for a read-only view (e.g., broadcast arrays).
    pub fn new_readonly_view(c_contiguous: bool, f_contiguous: bool) -> Self {
        Self {
            c_contiguous,
            f_contiguous,
            writeable: false,
            owns_data: false,
        }
    }
}

impl Default for ArrayFlags {
    fn default() -> Self {
        Self::new_c_contiguous()
    }
}

/// Compute contiguity flags from shape and byte strides.
///
/// Returns (c_contiguous, f_contiguous).
pub fn compute_contiguity(shape: &[usize], strides: &[isize], itemsize: usize) -> (bool, bool) {
    let ndim = shape.len();

    // 0-d arrays are always both C and F contiguous
    if ndim == 0 {
        return (true, true);
    }

    // Check for any zero-size dimension -> trivially both contiguous
    if shape.contains(&0) {
        return (true, true);
    }

    // C-contiguous check: strides[ndim-1] == itemsize, strides[i] == strides[i+1] * shape[i+1]
    let c_contig = {
        let mut contig = true;
        let mut expected = itemsize as isize;
        for i in (0..ndim).rev() {
            if shape[i] != 1 && strides[i] != expected {
                contig = false;
                break;
            }
            if shape[i] != 1 {
                expected *= shape[i] as isize;
            }
        }
        contig
    };

    // F-contiguous check: strides[0] == itemsize, strides[i] == strides[i-1] * shape[i-1]
    let f_contig = {
        let mut contig = true;
        let mut expected = itemsize as isize;
        for i in 0..ndim {
            if shape[i] != 1 && strides[i] != expected {
                contig = false;
                break;
            }
            if shape[i] != 1 {
                expected *= shape[i] as isize;
            }
        }
        contig
    };

    (c_contig, f_contig)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn test_scalar_contiguity() {
        assert_eq!(compute_contiguity(&[], &[], 8), (true, true));
    }

    #[test]
    fn test_1d_c_contiguous() {
        assert_eq!(compute_contiguity(&[5], &[8], 8), (true, true));
    }

    #[test]
    fn test_2d_c_contiguous() {
        // shape (3, 4), strides (32, 8), itemsize 8 (f64)
        assert_eq!(compute_contiguity(&[3, 4], &[32, 8], 8), (true, false));
    }

    #[test]
    fn test_2d_f_contiguous() {
        // shape (3, 4), strides (8, 24), itemsize 8
        assert_eq!(compute_contiguity(&[3, 4], &[8, 24], 8), (false, true));
    }

    #[test]
    fn test_empty_dim() {
        assert_eq!(compute_contiguity(&[0, 4], &[32, 8], 8), (true, true));
    }

    #[test]
    fn test_1_element() {
        assert_eq!(compute_contiguity(&[1, 1], &[8, 8], 8), (true, true));
    }

    #[test]
    fn test_non_contiguous_stride() {
        // stride pattern that is neither C nor F contiguous
        // e.g., shape (3, 4) with strides (64, 16) — gaps between elements
        assert_eq!(compute_contiguity(&[3, 4], &[64, 16], 8), (false, false));
    }

    #[test]
    fn test_3d_c_contiguous() {
        // shape (2, 3, 4), strides (96, 32, 8), itemsize 8
        assert_eq!(
            compute_contiguity(&[2, 3, 4], &[96, 32, 8], 8),
            (true, false)
        );
    }

    #[test]
    fn test_3d_f_contiguous() {
        // shape (2, 3, 4), strides (8, 16, 48), itemsize 8
        assert_eq!(
            compute_contiguity(&[2, 3, 4], &[8, 16, 48], 8),
            (false, true)
        );
    }

    #[test]
    fn test_1d_is_both_c_and_f() {
        assert_eq!(compute_contiguity(&[5], &[4], 4), (true, true));
    }

    #[test]
    fn test_size1_dims_both_contiguous() {
        // shape (1, 5, 1), any strides for size-1 dims
        // The non-1 dim must have stride = itemsize
        assert_eq!(
            compute_contiguity(&[1, 5, 1], &[999, 4, 999], 4),
            (true, true)
        );
    }

    #[test]
    fn test_flags_constructors() {
        let c = ArrayFlags::new_c_contiguous();
        assert!(c.c_contiguous && !c.f_contiguous && c.writeable && c.owns_data);

        let f = ArrayFlags::new_f_contiguous();
        assert!(!f.c_contiguous && f.f_contiguous && f.writeable && f.owns_data);

        let s = ArrayFlags::new_scalar();
        assert!(s.c_contiguous && s.f_contiguous && s.writeable && s.owns_data);

        let v = ArrayFlags::new_view(true, false);
        assert!(v.c_contiguous && !v.f_contiguous && v.writeable && !v.owns_data);

        let rv = ArrayFlags::new_readonly_view(false, true);
        assert!(!rv.c_contiguous && rv.f_contiguous && !rv.writeable && !rv.owns_data);

        let d = ArrayFlags::default();
        assert_eq!(d, ArrayFlags::new_c_contiguous());
    }
}
