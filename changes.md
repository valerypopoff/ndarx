# ndarx Performance Improvements

1. This is a compact historical record of completed improvements and observed outcomes.

## Prior improvements (implemented)

1. **Preallocated binary ufunc path restored**
   - `add` prealloc 1K: `59,597 -> 1,247,142` ops/s (**20.9x**)
   - `add` prealloc 100K: `602 -> 6,893` ops/s (**11.4x**)

2. **View/copy and flatten fast paths improved**
   - transpose view: `600K -> 733K` ops/s (+22%)
   - flatten (transposed 100x100): `8,845 -> 18,272` ops/s (**2.1x**)

3. **Reduction kernels accelerated (min/max/argmin/argmax family)**
   - min 100K: `6,988 -> 9,166` (+31%)
   - max 100K: `8,114 -> 9,712` (+20%)

4. **Broadcasting fast paths landed**
   - `(100,100) + (100,1)`: `16,530` ops/s in phase validation
   - 3-D broadcast `(10,1,100) * (1,10,1)`: `4,908` ops/s in phase validation

5. **SIMD + conversion path upgrades**
   - `astype` int32 10K reached `15,676` ops/s in targeted runs
   - sort 1K improved over baseline (`46,811 -> 54,811`)

6. **Memory/allocation architecture improvements**
   - size-class pooled buffers integrated across hot paths
   - arena-scoped native allocation reuse
   - explicit zero-copy export API: `toF64View()`

7. **Linear algebra backend work completed**
   - feature-gated backend routing for matmul/decompositions
   - backend descriptors exposed and validated
   - targeted linalg throughput improvements (solve/det in phase runs)

8. **Unary `out=` support completed**
   - `negativeInto`, `absInto`, `sqrtInto`, `expInto`, `logInto` integrated end-to-end

9. **Benchmark stability/reliability fixes completed**
   - `--section` benchmark execution now correctly scoped
   - ufunc dispatch tuning reduced order-dependent regressions
   - full-run recovery confirmed after regression investigation

10. **FFT improved significantly vs prior baseline (snapshot 2026-02-16)**
   - `fft` 256/1024/4096: `3,987/1,140/255 -> 13,076/4,463/1,103`
   - `rfft` 256/1024/4096: `6,647/1,674/407 -> 13,760/5,178/927`

11. **Ufunc `exp` improved strongly (snapshot 2026-02-16)**
   - 1K: `34,121 -> 46,645`
   - 100K: `160 -> 1,304`
   - 1M: `17 -> 82`

12. **Ufunc `add` (alloc output) improved (snapshot 2026-02-16)**
   - 1K: `119,920 -> 141,690`
   - 100K: `1,542 -> 2,130`
   - 1M: `311 -> 317`

13. **Creation improved (snapshot 2026-02-16)**
   - `array` from JS data (1K): `55,026 -> 68,846`
   - `zeros` (1K): `138,398 -> 160,262`

14. **Indexing (`getItem("...,0")`) improved materially (snapshot 2026-02-16)**
   - `234,901 -> 494,231` ops/s
   - moved from trailing numjs in prior baseline to leading numjs in latest matrix

15. **Cumsum and concatenate remained known weak spots at that time (snapshot 2026-02-16)**
   - cumsum 100K currently trails Float64 prealloc loop in matrix
   - concatenate 2x1K currently trails Float64 `set+set` significantly

16. **Targeted rework completed across hot regression paths**
   - Pooling rework: raised small-allocation bypass threshold and made size-class lookup O(1).
   - Zero-copy output rework: switched hot Float64 paths to write directly into byte buffers.
   - Sort rework: removed radix-sort branch and standardized on `sort_unstable_by(total_cmp)` for Float64.
   - Concat rework: unified contiguous fast paths and removed redundant same-dtype/promoted probing.
   - FFT rework: flattened TLS buffer access and simplified output assembly.
   - Reshape rework: added 0-D/1-D fast paths and reduced hot-path f-contiguity overhead.
   - Parallel ufunc rework: split cheap vs heavy transcendental thresholds for earlier parallelization of expensive ops.

   **How these changes were implemented**
   - Regressions were fixed upstream in core kernels (allocation strategy, dispatch, and copy behavior), not via downstream workarounds.
   - Buffering strategy was unified around pool helpers and direct-write paths to avoid repeated reinterpret/copy overhead.
   - Per-op behavior and thresholds were tuned where cost models differ (cheap arithmetic vs transcendental math).
   - Safety/correctness guardrails remained intact (no public API changes; existing tests preserved).

   **Benchmark outcomes from latest regenerated compatibility matrix (vs REFACTOR_PLAN targets)**

   **Successful / improved**
   - Multiply harness consistency is now healthy: cross-library `multiply` 100K is `1,900` vs ndarx-only `1,987` (~4.4% gap), resolving the prior large discrepancy. ✅
   - FFT throughput improved materially vs older snapshot values in the plan (e.g. `fft` 256: `14,146 -> 27,070`; `rfft` 1024: `5,248 -> 14,588`). ✅

   **Still below REFACTOR_PLAN target goals**
   - `fft` 256/1024/4096: `27,070 / 13,766 / 3,833` (targets `>=200,000 / >=50,000 / >=12,000`) ❌
   - `rfft` 256/1024/4096: `29,366 / 14,588 / 3,144` (targets `>=200,000 / >=60,000 / >=18,000`) ❌
   - Creation 1K: `zeros 128,271` (target `>=300,000`), `arange 141,018` (target `>=300,000`), `array from JS 67,045` (target `>=250,000`) ❌
   - Ufunc small-size targets: `sin` 1K `11,864` (target `>=40,000`), `exp` 1K `28,676` (target `>=80,000`), `multiply` 1K `66,053` (target `>=250,000`) ❌
   - `cumsum` 100K/1M: `1,865 / 367` (targets `>=3,800 / >=420`) ❌
   - `concatenate` 2x1K: `71,320` (target `>=200,000`) ❌

   **Bottom line**
   - The latest run shows meaningful progress in a few areas (especially FFT vs old baseline and benchmark correctness), but the overall REFACTOR_PLAN success bar is not met yet.

## REFACTOR_PLAN implementation ledger (authoritative)

This section is intended to be the planning-grade historical record for future refactors.
It mirrors implemented phases in `REFACTOR_PLAN.md` and captures both implementation status and latest measured outcomes.

### Phase 0 — Multiply benchmark harness inconsistency (**implemented**)

**What was changed**
- Added dedicated cross-library multiply benchmark path (`multiply` alloc output) with aligned input construction.
- Updated compatibility-matrix metric mapping so cross-library multiply references the correct benchmark source.
- Regenerated compatibility outputs after mapping fix.

**Why it matters**
- Removed prior apples-to-oranges discrepancy in multiply reporting.

**Latest status**
- Cross-library `multiply` 100K (`1,900`) vs ndarx-only `multiply` 100K (`1,987`) are now close (~4.4% variance). ✅

### Phase 1 — FFT rewrite / fft.js integration (**implemented, partial target attainment**)

**What was changed**
- Integrated `fft.js` fast path for power-of-2 1-D `fft`/`ifft`.
- Added power-of-2 `rfft` fast path via FFT.js complex transform truncation.
- Kept JS Cooley-Tukey + Rust kernel fallbacks for non-eligible/error paths.
- Added FFT.js instance/buffer caching and switched hot input extraction to zero-copy view path where possible.
- Updated compatibility-matrix FFT notes to reflect hybrid dispatch (fft.js fast path + rustfft fallback).

**Why it matters**
- Delivered clear gains vs old FFT baseline while preserving API and fallback correctness.

**Latest status vs targets**
- Improved vs old baseline: e.g. `fft` 256 `14,146 -> 27,070`; `rfft` 1024 `5,248 -> 14,588`. ✅
- Still below aggressive phase targets:
  - `fft` 256/1024/4096: `27,070 / 13,766 / 3,833` vs targets `>=200,000 / >=50,000 / >=12,000` ❌
  - `rfft` 256/1024/4096: `29,366 / 14,588 / 3,144` vs targets `>=200,000 / >=60,000 / >=18,000` ❌

### Phase 2 — JS-side creation fast paths (**implemented, target not met; strategy revised**)

**What was changed**
- Implemented small-size JS float64 fast paths for `zeros`/`ones`/`full`/`arange` in loader wrappers.
- Used `fromFloat64Array` bridge for NdArray construction.
- Preserved native fallback for non-float64 and larger cases.

**Post-implementation finding / revision**
- JS-side creation did not beat native end-to-end because constructing NdArray still crosses FFI.
- Thresholds were effectively neutralized in hot paths where they hurt performance.

**Latest status vs targets**
- `zeros` 1K: `128,271` vs target `>=300,000` ❌
- `arange` 1K: `141,018` vs target `>=300,000` ❌
- `array` from JS 1K: `67,045` vs target `>=250,000` ❌

### Phase 3 — JS-side small ufunc fast paths (**implemented, target not met; strategy revised**)

**What was changed**
- Added small contiguous float64 JS fast paths for unary and selected binary ops.
- Added op-specific thresholds (`cheap` vs `transcendental`).
- Added matching `sin` small-input fast path in `p2` wrappers.

**Post-implementation finding / revision**
- For current architecture, JS compute + result construction overhead often underperformed native paths.
- Threshold strategy was revised to avoid counterproductive fast-path dispatch in hot benchmarks.

**Latest status vs targets**
- `sin` 1K: `11,864` vs target `>=40,000` ❌
- `exp` 1K: `28,676` vs target `>=80,000` ❌
- `multiply` 1K: `66,053` vs target `>=250,000` ❌

### Phase 4 — Cumsum zero-copy output path (**implemented, target not met**)

**What was changed**
- Reworked cumulative kernels to write directly into pooled byte buffers.
- Added missing typed byte-buffer allocation helpers for non-f64 branches.

**Why it matters**
- Removed extra typed-buffer reinterpret overhead in cumulative paths.

**Latest status vs targets**
- `cumsum` 100K: `1,865` vs target `>=3,800` ❌
- `cumsum` 1M: `367` vs target `>=420` ❌

### Phase 5 — Concatenate small-array JS fast path (**implemented, target not met; strategy revised**)

**What was changed**
- Added axis-0 contiguous float64 JS concat fast path for small inputs.
- Implemented copy via `Float64Array.set()` and typed-array bridge construction.
- Added strict fallback behavior for non-eligible cases.

**Post-implementation finding / revision**
- JS concat path remained slower than expected end-to-end; guard overhead and construction cost mattered.
- Fast path was effectively disabled for current thresholds and wrappers were simplified to reduce overhead.

**Latest status vs targets**
- `concatenate` 2x1K: `71,320` vs target `>=200,000` ❌

### Phase 6 — Ufunc allocation reduction (`pooled: true`) (**implemented immediate-win scope**)

**What was changed**
- Extended pooled output support to unary ops (`negative`, `abs`, `sqrt`, `exp`, `log`) in addition to existing binary pooled paths.
- Preserved `opts.out` precedence and native `*Into` behavior with safe fallback assignment.
- Added regression coverage for pooled unary/binary behavior and arena tracking.

**Why it matters**
- Reduced allocation churn for repeated-call patterns and preserved correctness under arena scope usage.

**Latest status**
- Implementation objective achieved for immediate-win scope. ✅
- Full long-horizon pool architecture (LRU + finalization-driven return) remains future work.

### Cross-phase conclusion for planning

- **Implemented status:** All REFACTOR_PLAN phases marked done were implemented at code level.
- **Outcome status:** Benchmark target attainment is mixed; several aggressive throughput targets remain unmet.
- **Planning implication:** Next refactors should prioritize architecture-level reductions in JS↔native construction overhead and wrapper-call overhead rather than adding more JS compute-side fast paths that still require FFI object materialization.


