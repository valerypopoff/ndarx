# ndarx Performance Improvements

Compact historical record of completed improvements and observed outcomes.

1. **Preallocated binary ufunc path restored** ✅
   - `add` prealloc 1K: `59,597 -> 1,247,142` ops/s (**20.9x**)
   - `add` prealloc 100K: `602 -> 6,893` ops/s (**11.4x**)

2. **View/copy and flatten fast paths improved** ✅
   - transpose view: `600K -> 733K` ops/s (+22%)
   - flatten (transposed 100x100): `8,845 -> 18,272` ops/s (**2.1x**)

3. **Reduction kernels accelerated (min/max/argmin/argmax family)** ✅
   - min 100K: `6,988 -> 9,166` (+31%)
   - max 100K: `8,114 -> 9,712` (+20%)

4. **Broadcasting fast paths landed** ✅
   - `(100,100) + (100,1)`: `16,530` ops/s
   - 3-D broadcast `(10,1,100) * (1,10,1)`: `4,908` ops/s

5. **SIMD + conversion path upgrades** ✅
   - `astype` int32 10K: `15,676` ops/s
   - sort 1K: `46,811 -> 54,811`

6. **Memory/allocation architecture improvements** ✅
   - Size-class pooled buffers integrated across hot paths.
   - Arena-scoped native allocation reuse.
   - Explicit zero-copy export API: `toF64View()`.

7. **Linear algebra backend work** ✅
   - Feature-gated backend routing for matmul/decompositions.
   - Backend descriptors exposed and validated.
   - Targeted linalg throughput improvements (solve/det).

8. **Unary `out=` support** ✅
   - `negativeInto`, `absInto`, `sqrtInto`, `expInto`, `logInto` integrated end-to-end.

9. **Benchmark stability/reliability fixes** ✅
   - `--section` benchmark execution correctly scoped.
   - Ufunc dispatch tuning reduced order-dependent regressions.
   - Full-run recovery confirmed after regression investigation.

10. **FFT improved vs prior baseline** ✅
    - `fft` 256/1024/4096: `3,987/1,140/255 -> 13,076/4,463/1,103`
    - `rfft` 256/1024/4096: `6,647/1,674/407 -> 13,760/5,178/927`

11. **Ufunc `exp` improved strongly** ✅
    - 1K: `34,121 -> 46,645`
    - 100K: `160 -> 1,304`
    - 1M: `17 -> 82`

12. **Ufunc `add` (alloc output) improved** ✅
    - 1K: `119,920 -> 141,690`
    - 100K: `1,542 -> 2,130`
    - 1M: `311 -> 317`

13. **Creation improved** ✅
    - `array` from JS data (1K): `55,026 -> 68,846`
    - `zeros` (1K): `138,398 -> 160,262`

14. **Indexing (`getItem("...,0")`) improved materially** ✅
    - `234,901 -> 494,231` ops/s
    - Moved from trailing numjs to leading numjs in matrix.

15. **Targeted rework across hot regression paths** ✅
    - Pooling: raised small-allocation bypass threshold, O(1) size-class lookup.
    - Zero-copy output: hot Float64 paths write directly into byte buffers.
    - Sort: removed radix-sort branch, standardized on `sort_unstable_by(total_cmp)` for Float64.
    - Concat: unified contiguous fast paths, removed redundant same-dtype/promoted probing.
    - FFT: flattened TLS buffer access, simplified output assembly.
    - Reshape: added 0-D/1-D fast paths, reduced hot-path f-contiguity overhead.
    - Parallel ufunc: split cheap vs heavy transcendental thresholds for earlier parallelization.
    - All regressions fixed upstream in core kernels, not via downstream workarounds.

16. **Multiply benchmark harness fix** ✅
    - Added dedicated cross-library multiply benchmark with aligned input construction.
    - Fixed compatibility-matrix metric mapping.
    - Cross-library `multiply` 100K (`1,900`) vs ndarx-only (`1,987`) now ~4.4% gap. Previously apples-to-oranges.

17. **FFT rewrite / fft.js integration** — partial ❌
    - Integrated `fft.js` fast path for power-of-2 1-D `fft`/`ifft`/`rfft`.
    - Added instance/buffer caching and zero-copy view input extraction.
    - Kept JS Cooley-Tukey + Rust kernel fallbacks for non-eligible paths.
    - Improved vs old baseline: `fft` 256 `14,146 -> 27,070`; `rfft` 1024 `5,248 -> 14,588`. ✅
    - Still far below targets: `fft` 256/1024/4096 `27,070/13,766/3,833` vs `>=200K/>=50K/>=12K`; `rfft` 256/1024/4096 `29,366/14,588/3,144` vs `>=200K/>=60K/>=18K`. ❌

18. **JS-side creation fast paths** — target not met ❌
    - Implemented small-size JS float64 fast paths for `zeros`/`ones`/`full`/`arange` via `fromFloat64Array` bridge.
    - JS-side creation did not beat native end-to-end because NdArray construction still crosses FFI. Thresholds neutralized.
    - `zeros` 1K: `128,271` vs `>=300K` ❌ | `arange` 1K: `141,018` vs `>=300K` ❌ | `array` from JS 1K: `67,045` vs `>=250K` ❌

19. **JS-side small ufunc fast paths** — target not met ❌
    - Added small contiguous float64 JS fast paths for unary and selected binary ops with op-specific thresholds.
    - JS compute + result construction overhead often underperformed native paths. Strategy revised.
    - `sin` 1K: `11,864` vs `>=40K` ❌ | `exp` 1K: `28,676` vs `>=80K` ❌ | `multiply` 1K: `66,053` vs `>=250K` ❌

20. **Cumsum zero-copy output path** — target not met ❌
    - Reworked cumulative kernels to write directly into pooled byte buffers.
    - `cumsum` 100K: `1,865` vs `>=3,800` ❌ | `cumsum` 1M: `367` vs `>=420` ❌

21. **Concatenate small-array JS fast path** — target not met ❌
    - Added axis-0 contiguous float64 JS concat fast path via `Float64Array.set()`.
    - JS path remained slower than expected; guard overhead and construction cost dominated. Fast path effectively disabled.
    - `concatenate` 2x1K: `71,320` vs `>=200K` ❌

22. **Ufunc allocation reduction (`pooled: true`)** ✅
    - Extended pooled output to unary ops (`negative`, `abs`, `sqrt`, `exp`, `log`) alongside existing binary pooled paths.
    - Preserved `opts.out` precedence and native `*Into` behavior.
    - Full long-horizon pool architecture (LRU + finalization-driven return) remains future work.

23. **REFACTOR_PLAN implementation summary (phases validated + documented)** ✅
    - Completed and documented the NdArrayLite rollout + dispatch hardening in `REFACTOR_PLAN.md`:
      - creation fast path enabled for small float64 arrays;
      - NdArrayLite view-chain fixes (`getItem`/`getItemSpecs` string-slice handling, shared-memory semantics);
      - universal NdArrayLite→native binding auto-promotion safety net;
      - raw internal hot-path bindings preserved for low-overhead ufunc internals.
    - Benchmarks/regression workflow rerun and captured in the plan:
      - full compatibility matrix regenerated across ndarx/js/numjs/numpy/tfjs/mathjs/fftjs;
      - regression baseline refreshed (`--samples 3`), no regressions detected.
    - Measured impact recorded in `REFACTOR_PLAN.md`:
      - major wins: `fft` 256 `27,070 -> 75,540`, `cumsum` 100K `1,865 -> 4,111`, `zeros` 1K `128,271 -> 170,971`;
      - mixed/limited gains where allocation dominates: alloc-output small ufuncs and small creation targets.
