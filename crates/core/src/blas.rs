// BLAS/LAPACK integration — Phase 4 implementation
//
// From plan section 4.3:
// - Linux/macOS: OpenBLAS via openblas-src or blas-src
// - macOS alternative: Accelerate framework (feature flag)
// - Windows: MKL or pure-Rust matrixmultiply crate fallback
//
// Priority functions:
// - np.dot(vec, vec) -> ddot/sdot (High)
// - np.matmul(A, B) -> dgemm/sgemm (High)
// - LAPACK routines deferred to Phase 7
//
// Critical notes:
// - Set OPENBLAS_NUM_THREADS=1 when calling BLAS from within Rayon tasks
// - BLAS dgemm expects Fortran-order; test exhaustively with all contiguity combos
// - Do NOT hand-roll GEMM

// TODO: Phase 4 implementation
// - BLAS feature flags in Cargo.toml
// - matmul dispatch (contiguity check -> BLAS call or fallback)
// - dot product for 1D arrays
// - Thread-safety: OPENBLAS_NUM_THREADS management
// - np.set_num_threads() support
