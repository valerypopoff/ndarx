// Reduction engine — Phase 4 implementation
//
// From plan section 4.2:
// - Strided iteration along the reduction axis
// - Fast path: contiguous along reduction axis -> SIMD accumulate
// - `keepdims`: reshape output to preserve rank
// - NaN variants: separate kernels that skip NaN values
// - Summation accuracy: sequential first, pairwise later for contiguous
// - Multi-axis: reduce in descending order to avoid axis renumbering
// - Empty array reductions: explicit identity-value rules per dtype/function

/// Supported reduction operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReduceOp {
    Sum,
    Mean,
    Min,
    Max,
    ArgMin,
    ArgMax,
    Prod,
    // TODO: Tier 2 — Std, Var, CumSum, CumProd
    // TODO: NaN-aware variants: NanSum, NanMean, NanMin, NanMax
}

/// Options for reduction operations.
#[derive(Debug, Clone, Default)]
pub struct ReduceOptions {
    /// Axis or axes to reduce along. None = reduce all axes.
    pub axis: Option<Vec<usize>>,
    /// Whether to keep the reduced dimensions with size 1.
    pub keepdims: bool,
    /// Optional output dtype override.
    pub dtype: Option<crate::dtype::DType>,
}

// TODO: Phase 4 implementation
// - Strided iteration engine
// - Contiguous fast path with SIMD accumulation
// - Multi-axis reduction (descending order)
// - Empty array identity values per op × dtype
// - `keepdims` output reshape
// - `out` parameter support
// - NaN-aware kernels
