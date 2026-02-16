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

   **Benchmark outcomes from regenerated compatibility matrix (vs REFACTOR_PLAN targets)**
   - `sort` 100K: `318` (target `>=200`) ✅
   - `sort` 1M: `31` (target `>=18`) ✅
   - `concatenate` 2x1K: `80,636` (target `>=35,000`) ✅
   - `sin` 1M: `66` (target `>=60`) ✅
   - `reshape`: `569,860` (target `>=560,000`) ✅
   - `matmul` 256x256: `1,359` (target `>=1,200`) ✅
   - `rfft` 1024: `5,248` (target `>=5,200`) ✅
   - `zeros` 1K: `157,189` (target `>=160,000`) ⚠️ slightly below target


