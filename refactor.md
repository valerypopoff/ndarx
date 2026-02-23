# ndarx Refactor Plan (2x-10x Performance Program)

## 1) Worst Spot Identified

From `docs/compatibility-matrix.md`, the single worst apples-to-apples gap is:

- `Ufuncs -> Fused multiply-add (a*b + c)`, 100K elements
  - ndarx `fma(a,b,c)`: **544 ops/s**
  - NumPy `a*b+c`: **6,915 ops/s**
  - ndarx is **~12.7x slower**

Secondary large gaps worth addressing in the same program:

- `Array Manipulation -> flatten() transposed (100x100)`: ndarx **15,562** vs NumPy **162,336** (~10.4x)
- `Indexing -> getItem("::2") 1-D slice (100K)`: ndarx **537,634** vs NumPy **5,037,943** (~9.4x)

## 2) Root Cause Hypothesis (for FMA)

Current FMA path is likely dominated by data marshaling/copying overhead, not compute:

- JS path calls `nativeKernelFma` in `js/ufunc.ts`.
- `kernel_fma` in `src/lib.rs` currently:
  - calls `collect_kernel_input_f64()` for `a`, `b`, and `c` (materializes 3 vectors),
  - computes,
  - then allocates output array from a new vector.
- That is multiple full passes and allocations before/after the actual fused math kernel.

This architecture can erase the expected benefit of fusion.

## 3) Target Outcomes

Primary targets:

- `fma` 100K: **>= 2,000 ops/s** (minimum, 3.7x)
- `fma` 100K stretch: **>= 4,000 ops/s** (7.3x)
- `fma` 1M: **>= 180 ops/s** (2.2x)

Program targets:

- Eliminate 2x-10x deficits in top hotspots by moving hot paths to zero-copy, contiguous-specialized kernels with optional preallocated output.

## 4) Refactor Roadmap

### Phase A: Re-architect FMA as a First-Class Ternary Ufunc

1. Add core ternary ufunc engine in `crates/core/src/ufunc.rs`:
   - `ternary_ufunc` and `ternary_ufunc_into`
   - broadcast + dtype promotion + alias-safe semantics
   - contiguous fast path and general strided path
2. Implement `TernaryOp::Fma` with fused `mul_add`.
3. Add specialized contiguous kernels:
   - float64 contiguous
   - float32 contiguous
   - parallel threshold tuned independently from binary ufunc thresholds
4. Add SIMD path (AVX2/FMA when available) for contiguous f64/f32 loops.

Expected gain: remove materialization overhead and recover fused-kernel advantage.

### Phase B: N-API and JS Surface Changes

1. In `src/lib.rs`:
   - replace `kernel_fma` materializing route with direct core ternary ufunc dispatch
   - add `kernelFmaInto(a,b,c,out)` for preallocated output
2. In `js/ufunc.ts`:
   - make `fma(a,b,c, opts?)` support `{ out, pooled }`, matching other ufuncs
   - route through native `...Into` when `out` exists
3. Keep existing fallback behavior for tiers lacking native support.

Expected gain: cut JS<->Rust overhead and allocation churn in repeated calls.

### Phase C: Memory and Allocation Policy

1. Add pooled output support for ternary ops (keyed by op/dtype/shape, same as binary/unary pattern).
2. Reuse Rust-side temporary buffers via existing pool utilities where safe.
3. Audit aliasing behavior (`out` overlapping any input) and choose safe fast path vs guarded fallback.

Expected gain: strong uplift in loop-heavy workloads and benchmark stability.

### Phase D: Secondary Hotspots (same program window)

1. `flatten(transposed)` fast path:
   - add stride-aware contiguous gather kernel in Rust to avoid generic per-element decode path
2. `getItem` string indexing:
   - cache parsed index expressions (AST/compiled slices)
   - short-circuit simple slice patterns to direct view construction

Expected gain: move secondary ~9-10x gaps materially closer to parity.

## 5) Benchmark and Validation Plan

Use one-shot benchmark commands only.

1. Baseline capture:
   - `npm run bench:elementwise`
   - `vitest bench --run benchmarks/creation-views.bench.ts`
   - `vitest bench --run benchmarks/indexing.bench.ts`
2. After each phase, rerun same commands and record deltas.
3. Regenerate matrix after stabilization:
   - `node scripts/generate-compat-matrix.mjs --quiet --python-bin python`
4. Add regression guards:
   - hard fail if `fma` regresses >10% from phase-best
   - warn thresholds for flatten/indexing hotspots.

## 6) Correctness and Risk Controls

Add/extend tests before enabling aggressive paths by default:

1. `fma` correctness:
   - dtype coverage (`float32`, `float64`, ints via promotion)
   - broadcast semantics
   - NaN/Inf behavior
   - `out` behavior + aliasing cases
2. Layout coverage:
   - contiguous, transposed, sliced, broadcasted inputs
3. Determinism checks for SIMD/parallel execution across seeds/sizes.

## 7) Implementation Sequence (Recommended)

1. Land core ternary engine + direct `kernelFma` refactor.
2. Add `fma(..., { out, pooled })` plumbing end-to-end.
3. Tune thresholds and SIMD gating with benchmarks.
4. Address `flatten(transposed)` fast path.
5. Address indexing parse/cache fast paths.
6. Regenerate matrix and publish before/after metrics.

## 8) Definition of Done

1. `fma` throughput improved by at least **2x** on both 100K and 1M, with stretch toward **7x-10x** on 100K.
2. No correctness regressions in existing test suite.
3. At least one secondary hotspot (`flatten` or `getItem` slice) improved by **>=2x**.
4. Updated compatibility matrix shows clear closure of worst-gap cells.
