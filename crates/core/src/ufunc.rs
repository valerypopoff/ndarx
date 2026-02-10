// Ufunc (universal function) dispatch engine — Phase 4 implementation
//
// Architecture (from plan section 4.1):
//   ufunc_call(op, a, b, out?)
//     -> broadcast shapes
//     -> promote dtypes
//     -> allocate output (or validate `out`)
//     -> dispatch to kernel:
//          if both contiguous + same dtype -> SIMD kernel (fastest)
//          elif both contiguous, different dtype -> cast + SIMD
//          else -> generic strided kernel (correct, slower)
//
// Phase 4a: auto-vectorization-friendly scalar loops first (let LLVM vectorize)
// Phase 4b: explicit SIMD for measured bottlenecks only

/// Supported unary ufunc operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UnaryOp {
    Negative,
    Abs,
    Sqrt,
    Exp,
    Log,
    // TODO: more unary ops
}

/// Supported binary ufunc operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BinaryOp {
    Add,
    Subtract,
    Multiply,
    Divide,
    Power,
    // TODO: more binary ops
}

/// Supported comparison operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CompareOp {
    Equal,
    NotEqual,
    Less,
    LessEqual,
    Greater,
    GreaterEqual,
}

// TODO: Phase 4 implementation
// - Contiguity-based dispatch (SIMD fast path vs strided fallback)
// - Dtype-generic kernel via Rust generics + monomorphization
// - Threading via rayon for nelements > 500_000
// - `out` parameter support
