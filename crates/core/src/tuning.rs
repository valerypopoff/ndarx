//! Parallel dispatch thresholds.
//!
//! All values tuned for ~0.5-2µs FFI + rayon spawn overhead on x64.
//! Centralised here so tuning is a single-file concern.

// --- Ufunc thresholds ---
pub const PARALLEL_UFUNC_MIN_ELEMS_CHEAP: usize = 500_000;
pub const PARALLEL_UFUNC_MIN_ELEMS_HEAVY: usize = 500_000;
pub const PARALLEL_UFUNC_CHUNK_ELEMS: usize = 65_536;

// --- Reduction thresholds ---
pub const PARALLEL_REDUCE_ALL_MIN_ELEMS: usize = 100_000;
pub const PARALLEL_REDUCE_CHUNK_ELEMS: usize = 65_536;
pub const PARALLEL_REDUCE_ALL_ARGMINMAX_MIN_ELEMS: usize = 500_000;
pub const PARALLEL_REDUCE_ALL_MINMAX_MIN_ELEMS: usize = 200_000;

// --- BLAS thresholds ---
pub const PARALLEL_DGEMM_MIN_FLOPS: usize = 256_000;

// --- Linalg thresholds ---
pub const PARALLEL_LINALG_CONVERT_MIN_ELEMS: usize = 64 * 1024;
