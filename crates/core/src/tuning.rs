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
/// Minimum matrix work (`m * k * n`) before the portable GEMM backend is
/// split across Rayon workers. Smaller calls stay inside one tuned kernel;
/// distributing a 64x64 multiply is substantially slower than running it
/// serially.
pub const PARALLEL_DGEMM_MIN_FLOPS: usize = 4_000_000;

/// Minimum output rows assigned to each outer Rayon GEMM task.
///
/// The portable matrixmultiply backend loses badly when 256-512 row matrices
/// are split into many tiny tasks. Keeping each task at least this wide still
/// allows larger matrices to use more workers without making the crossover
/// depend on one machine's logical CPU count.
pub const PARALLEL_DGEMM_MIN_ROWS_PER_THREAD: usize = 128;

// --- Linalg thresholds ---
pub const PARALLEL_LINALG_CONVERT_MIN_ELEMS: usize = 64 * 1024;
