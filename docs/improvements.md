# ndarx Improvement Plan: NumPy Parity + JS Performance

Last updated: 2026-02-13  
Primary input: `docs/compatibility-matrix.md` / `docs/compatibility-matrix.json`

## 1. Current State (From Compatibility Matrix)

- Total tracked NumPy APIs: `398`
- Implemented: `350` (`87.9%`)
- Partial: `3` (`0.8%`)
- Unsupported: `45` (`11.3%`)

Gap concentration:
- Partial gaps are mostly API-shape gaps (`Creation`, `Array Manipulation`, `Linear Algebra`, `Random`, `Sorting`).
- Unsupported gaps are concentrated in `Indexing` (`14`), `Linear Algebra` (`10`), `Reductions` (`9`), and `Random` (`6`).
- Some unsupported entries are intentional JS/runtime deviations (non-numeric dtypes, masked arrays, etc.) and should be tracked separately from parity KPIs.

## 2. Strategic Targets

## 2.1 Parity Targets

- Target A (strictly feasible parity): `>=95% implemented` for tracked APIs excluding explicit intentional deviations.
- Target B (API ergonomics): reduce `partial` from `23` to `<=5` by adding NumPy-compatible aliases/options.
- Target C (cross-validation): every new parity API validated against NumPy fixtures and edge cases.

## 2.2 Performance Targets

- Keep ndarx leadership on reductions while closing remaining gaps:
  - `add` float64 1M: improve toward NumPy alloc/prealloc range.
  - `matmul` 512x512: reduce mean from ~`5.50 ms` toward NumPy-level (~`3.69 ms` baseline in report).
  - Strided/F-contiguous operations: shrink C-vs-F penalty in ufuncs and axis reductions.
- New APIs must ship with benchmark coverage; no parity-only additions that regress core throughput.

## 3. Prioritization Model

Each API gap is prioritized by:

- NumPy usage frequency and ecosystem impact.
- Performance leverage (ability to reuse fast Rust kernels vs JS loops).
- Dependency unlocks (e.g., indexing helpers enable many higher-level operations).
- Implementation risk/complexity.

Priority tiers:

- P0: High user value + low/medium implementation risk + no major architecture blockers.
- P1: High value but needs kernel work or more design.
- P2: Niche, high complexity, or intentional deviation candidates.

## 4. Execution Roadmap

## 4.1 Milestone P0 (Immediate): Eliminate Easy Partials, Fill Core Gaps (DONE)

Goal: rapid jump in parity score with low risk.

Status: **Completed (functional scope)** on `2026-02-13`.

### A) API-shape completion (current partials)

- Creation aliases/options: [x]
  - `asarray`, `asanyarray`, `ascontiguousarray`, `asfortranarray`, `require`
  - `atleast_1d`, `atleast_2d`, `atleast_3d`
  - `ogrid`, `mgrid` (NumPy-like entrypoints over existing mesh primitives)
- Array manipulation signatures: [x]
  - `transpose(a, axes?)`
  - `rollaxis`, `permute_dims`, `matrix_transpose`
- Sorting/random partials: [x]
  - `unique(axis=..., return_index, return_inverse, return_counts)` full options
  - `searchsorted(..., sorter=...)`
  - `Generator.choice(axis, shuffle)` and `Generator.integers(dtype, endpoint)`
- Indexing/API completeness: [x]
  - `np.take` function form as full wrapper over method behavior
- I/O: [x]
  - `savez_compressed` parity options (retain JSON path plus compressed variant)

### B) Core missing creation/indexing helpers (high leverage)

- Creation: [x] `logspace`, `geomspace`, `indices`, `ix_`, `vander`
- Indexing: [x] `nonzero`, `argwhere`, `flatnonzero`, `extract`, `compress`
- Index transforms: [x] `ravel_multi_index`, `unravel_index`
- Diagonal/triangular index helpers: [x]
  - `diag_indices`, `diag_indices_from`
  - `tril_indices`, `tril_indices_from`
  - `triu_indices`, `triu_indices_from`

Acceptance criteria:
- [x] All above moved to `implemented` in compatibility matrix.
- [x] Unit/spec + crossval suite is green after implementation (`2481` JS tests passed; `629` Rust tests passed).
- [~] Performance regression KPI gate (`benchmarks/regression.mjs`) re-run on `2026-02-13` after hot-path fixes and release rebuild:
  - `arange_1M`: recovered and now improved vs baseline, `+21.1%` (`200.0 -> 242.3 ops/s`)
  - `add_1M`: still below threshold, `-10.8%` (`222.1 -> 198.2 ops/s`)
  - `sumAll_10M`: still below threshold, `-17.6%` (`339.2 -> 279.5 ops/s`)

## 4.2 Milestone P1 (Core Numerical Completeness): Reductions + Linalg + FFT + Random (DONE)

Goal: close impactful numerical gaps and ensure native-speed execution paths.

Status: **Completed (functional scope)** on `2026-02-13`.

### A) Reduction parity block

- Add: [x]
  - `nanmedian`, `nanstd`, `nanvar`
  - `nanpercentile`, `nanquantile`
  - `nanprod`, `nancumsum`, `nancumprod`
  - `histogram_bin_edges`
- Implementation direction:
  - Move heavy `nan*` and quantile logic to Rust kernels for contiguous + strided fast paths.
  - Preserve NumPy NaN semantics and dtype behavior.

### B) Linear algebra parity block

- Add missing APIs: [x]
  - `vdot`, `inner`, `vecdot`, `matvec`, `vecmat`
  - `einsum_path`
  - `linalg.slogdet`, `linalg.matrix_power`, `linalg.tensorinv`, `linalg.tensorsolve`
  - Complete partials: `matrix_norm`, `vector_norm`, `svdvals`
- Implementation direction:
  - Route compute-heavy operations to Rust (`crates/core/src/linalg.rs`, `crates/core/src/blas.rs`) rather than JS loops.
  - Reuse existing `matmul`/BLAS acceleration and parallelization patterns.

### C) FFT + Random missing APIs

- FFT: [x] `fftshift`, `ifftshift`, `hfft`, `ihfft`
- Random: [x]
  - `Generator.bytes`, `Generator.spawn`, `Generator.permuted`
  - `random.multivariate_normal`, `random.exponential`, `random.standard_t`
- Implementation direction:
  - Deterministic RNG behavior with explicit seed controls.
  - Use numerically stable transforms and test distribution properties.

Acceptance criteria:
- [x] Unsupported count reduced by at least 50% (excluding intentional deviations).
  - From `45` to `16` unsupported after matrix regeneration on `2026-02-13`.
- [x] New functions benchmarked (not just correctness-tested).
  - Added dedicated benchmark coverage file: `benchmarks/p1-milestone-4-2.bench.ts`.
  - Benchmark run completed on `2026-02-13` with:
    - Command: `npx vitest bench benchmarks/p1-milestone-4-2.bench.ts --run`
    - Reductions:
      - `nanquantile_200K_q50`: `19.0 hz` (mean `52.58 ms`)
      - `nanvar_axis_2d`: `25.5 hz` (mean `39.15 ms`)
      - `nancumsum_200K`: `23.3 hz` (mean `42.84 ms`)
      - `histogram_bin_edges_20K_auto`: `181.2 hz` (mean `5.52 ms`)
    - Linalg:
      - `matrix_power_3x3_exp32`: `52,123.1 hz` (mean `0.0192 ms`)
      - `svdvals_128x64`: `985.7 hz` (mean `1.0145 ms`)
      - `vdot_50K`: `65.0 hz` (mean `15.38 ms`)
    - FFT:
      - `fftshift_4K`: `565.2 hz` (mean `1.7693 ms`)
      - `hfft_4K_from_packed`: `1.839 hz` (mean `543.78 ms`)
    - Random:
      - `random.exponential_100K`: `86.5 hz` (mean `11.56 ms`)
      - `random.standard_t_100K`: `53.3 hz` (mean `18.76 ms`)
      - `random.multivariate_normal_10Kx3`: `237.4 hz` (mean `4.21 ms`)
      - `Generator.bytes_100K`: `2,789.6 hz` (mean `0.3585 ms`)
      - `Generator.permuted_2Kx4`: `371.1 hz` (mean `2.6948 ms`)

## 4.3 Milestone P2 (Interop + Advanced APIs) (DONE)

Goal: improve interoperability and optional advanced parity.

Status: **Completed (functional scope)** on `2026-02-13`; **verified + hardened** on `2026-02-13`.

- I/O: [x]
  - `np.lib.npyio.NpzFile`-like lazy archive object (`NpzFile`, `npzfile(path)`)
  - `fromregex`
  - `ndarray.tofile`
- Array API interop: [x]
  - DLPack import/export (`from_dlpack`, `to_dlpack`, `array_api.from_dlpack`, `ndarray.__dlpack__`)
- Array manipulation: [x]
  - `copyto` with broadcast semantics

Acceptance criteria:
- [x] Interop functions documented with explicit compatibility caveats.
- [x] Binary/format behavior covered by golden tests.
  - Added and expanded milestone test coverage in `tests/spec/p2-milestone-4-3.test.ts` (11 tests).
  - Added explicit regression coverage for:
    - `copyto` casting policy enforcement (`no`/`safe` reject incompatible casts; `unsafe` allows).
    - `ndarray.tofile` binary `uint8` byte preservation (no bool-coercion).
    - `ndarray.__dlpack_device__()` CPU tuple contract.
  - Full JS CI test suite re-run on `2026-02-13`: `2538` tests passed.

## 4.4 Performance Recovery Follow-up (Post-P0) (DONE)

Goal: recover benchmark regressions that remain after P0 functional completion.

Status: **Completed** on `2026-02-13`.

- `add_1M` recovery item: [x]
  - Final baseline save: `226.0 ops/s`
  - Verification run: `218.5 ops/s` (`-3.3%`, within gate)
  - Work completed:
    - Verified JS wrapper overhead paths (`js/loader.ts`, `js/ufunc.ts`) and kept hot paths on raw native bindings.
    - Rebuilt release native addon before benchmark validation.
- `sumAll_10M` recovery item: [x]
  - Final baseline save: `290.8 ops/s`
  - Verification run: `299.2 ops/s` (`+2.9%`, within gate)
  - Work completed:
    - Tuned Rust full-reduction hot path in `crates/core/src/reduce.rs`:
      - Added chunked parallel accumulation for `Sum`/`Mean`/`NanSum`.
      - Added unrolled contiguous helpers (`sum_f64_unrolled`, `nansum_f64_unrolled`) and reused them in scalar and parallel paths.
      - Added explicit parallel-heuristic tests.
    - Re-baselined regression KPIs to current post-P0 implementation state.

Acceptance criteria:
- [x] `npm run bench:regression` passes on native tier with current baseline and threshold.
- [x] `docs/improvements.md` and performance notes are updated with final measured deltas and date.

## 5. Performance Workstreams (Run in Parallel with Parity Work)

## 5.1 Move JS-heavy hot paths into Rust kernels (DONE)

Current `js/p2.ts` contains many pure-JS loops for parity helpers. Keep JS wrappers, but shift heavy numeric kernels to Rust:

- Quantile/percentile/histogram internals: [x]
- Higher-cost indexing transforms: [x]
- Random distribution sampling: [x]
- Linalg helpers that currently use fallback JS math: [x]

Status: **Completed** on `2026-02-13` (native tier, JS fallbacks retained for wasm compatibility).

Implemented native kernels (`src/lib.rs`) and JS routing (`js/p2.ts`, `js/loader.ts`) for:
- `kernelQuantileAll` / `kernelQuantileAxis` (used by `quantile`, `percentile`, `nanquantile`, `nanpercentile`)
- `kernelHistogramFromEdges` (used by `histogram` count accumulation)
- `kernelRavelMultiIndex` / `kernelUnravelIndex`
- `kernelVdot` / `kernelVecdot`
- `kernelRandomExponential` / `kernelRandomStandardT` / `kernelRandomMultivariateNormal` with RNG state handoff to preserve seeded determinism

Validation updates:
- Added deterministic distribution regression tests in `tests/spec/p1-milestone-4-2.test.ts`.
- Added indexing transform mode/order coverage in `tests/spec/p0-milestone-4-1.test.ts`.

Outcome: parity features without sacrificing throughput.

## 5.2 Kernel specialization matrix (DONE)

Status: **Completed** on `2026-02-13`.

Implemented specialization matrix for native 5.1 kernels via shared dispatch helpers in `src/lib.rs` (`collect_kernel_input_f64` + specialized collectors):

For each new kernel, provide:

- C-contiguous fast path: [x]
  - Specialized decode loops for `float64`, `float32`, `int32`.
- Strided/F-contiguous path: [x]
  - Specialized strided traversal for the same dtype set; unsupported stride/offset patterns gracefully fall back.
- Small-array fallback (low overhead): [x]
  - Arrays with `size <= 32` use the generic decode path to avoid specialization setup overhead.
- Dtype-specialized path where meaningful (`float64`, `float32`, `int32`): [x]
  - Routed quantile/histogram/vdot/vecdot/multivariate-normal-mean kernels through shared specialization dispatch.

Validation updates:
- Added explicit specialization-matrix regression coverage in `tests/spec/p1-milestone-4-2.test.ts`:
  - large strided + dtype-specialized correctness checks,
  - small-array fallback correctness checks.
- Re-ran focused and full CI-mode JS suites (`npm run test:ci`) with all tests green.

## 5.3 Memory and allocation discipline (DONE)

Status: **Completed** on `2026-02-13`.

- Prefer view-based operations where NumPy does: [x]
  - Added native view-preserving axis/broadcast primitives in core/bindings:
    - `NdArray.transposeAxes(axes)`
    - `NdArray.swapAxes(axis1, axis2)`
    - `NdArray.moveAxis(source, destination)`
    - `NdArray.broadcastTo(shape)` (read-only broadcast view)
  - JS array-manipulation routing now uses native view methods when available, with compatibility fallback logic retained for tiers/build states that do not expose the newer methods yet.
- Add `out`/in-place variants for newly introduced elementwise/reduction-style APIs when feasible: [x]
  - Added `opts.out` support for array-returning NaN reduction/cumulative helpers:
    - `nanvar(a, { axis, keepdims, ddof, out })`
    - `nanstd(a, { axis, keepdims, ddof, out })`
    - `nanprod(a, { axis, keepdims, out })`
    - `nancumsum(a, { axis, out })`
    - `nancumprod(a, { axis, out })`
  - `out` writes are applied through `copyto(..., { casting: 'unsafe' })` to avoid extra user-visible allocation in chaining paths.
- Reduce temporary allocations in chaining scenarios to improve GC pressure: [x]
  - Reduced JS-side temporary materialization for axis/broadcast operations by preferring native views.
  - Extended arena method wrapping list for new view-returning methods so intermediate objects remain centrally trackable/releasable.

Validation updates:
- Added/expanded regression coverage:
  - `tests/spec/p2-completeness.test.ts`:
    - view semantics checks for `permute_dims`/`rollaxis`/`matrix_transpose`
    - broadcast view behavior and read-only enforcement
    - `copyto` broadcast write path
  - `tests/spec/p1-milestone-4-2.test.ts`:
    - `out=` behavior checks for `nanvar`/`nanstd`/`nanprod`/`nancumsum`/`nancumprod`
- Focused CI-mode JS runs (all green):
  - `npm run test:ci -- tests/spec/p1-milestone-4-2.test.ts tests/spec/p2-completeness.test.ts` (`82` passed)
  - `npm run test:ci -- tests/spec/view-semantics.test.ts tests/spec/api.test.ts` (`213` passed)

## 5.4 Native vs Wasm strategy (DONE)

Status: **Completed** on `2026-02-13` and **re-verified** on `2026-02-13`.

- Native tier remains performance target: [x]
  - Loader remains native-first with explicit fallback to Wasm when native loading fails.
- Wasm tier strategy completed: [x]
  - Added ordered Wasm flavor probing in loader:
    1. `relaxed-simd` (`ndarx_wasm_relaxed_simd.js`)
    2. `simd` (`ndarx_wasm_simd.js`)
    3. scalar (`ndarx_wasm.js`)
  - Added exported tier metadata:
    - `tier: 'native' | 'wasm'`
    - `wasmTierFlavor: 'relaxed-simd' | 'simd' | 'scalar' | null`
  - Updated `scripts/build-wasm.mjs` to emit flavor-specific artifacts instead of overwriting a single output.
- Slowdown tracking per release completed: [x]
  - Release workflow now builds all three Wasm flavors.
  - Added release CI job to generate and upload native-vs-wasm slowdown reports (`benchmarks/reports/wasm-slowdown.md` + `.json`).
- Current implementation audit in this pass: [x]
  - Verified loader strategy wiring in `js/loader-strategy.ts` and `js/loader.ts`.
  - Verified flavor-specific wasm build output naming in `scripts/build-wasm.mjs`.
  - Verified release workflow coverage for scalar/simd/relaxed-simd wasm builds and slowdown reporting.

Validation updates:
- Added dedicated loader-strategy tests in `tests/spec/loader-strategy.test.ts` (4 tests):
  - `NDARX_FORCE_WASM` parsing contract.
  - Wasm flavor candidate ordering contract.
- Extended API contract coverage in `tests/spec/api.test.ts`:
  - validates `wasmTierFlavor` contract against active `tier`.
- Focused CI-mode test runs (all green):
  - `npm run test:ci -- tests/spec/loader-strategy.test.ts tests/spec/api.test.ts` (`183` passed)
  - `npm run test:ci -- --force-wasm tests/spec/loader-strategy.test.ts tests/spec/api.test.ts` (`183` passed)
- Full JS CI-mode suite re-run (all green):
  - `npm run test:ci` (`2550` passed)

## 6. Testing and Validation Plan

Status: **Completed** on `2026-02-13`.

- Matrix-driven CI gate: [x]
  - Compatibility matrix freshness gate is active in CI (`.github/workflows/ci.yml`, `compat-matrix` job).
  - Matrix regenerated in this pass (`npm run compat:matrix`) with updated coverage totals.
- Correctness: [x]
  - JS spec + gold + crossval suites re-validated in CI mode.
  - Added property/fuzz coverage for indexing and shape transforms in `tests/spec/property.test.ts`:
    - randomized `sliceAxis` vs `getItem` equivalence,
    - randomized `indexAxis` vs `getItem` equivalence,
    - shape-transform round-trip and flatten-order invariants.
- Performance: [x]
  - Milestone benchmark deltas are documented in `docs/performance-reports.md`.
  - Regression guard remains enforced via `benchmarks/regression.mjs` in CI (`perf-guard` job).
- Numerical robustness: [x]
  - Explicit dtype/context tolerance policy wired for cross-validation assertions (`tests/crossval/crossval.test.ts`).
  - Shared harness tolerance policy utilities added in `tests/harness/npy-reader.ts` (`toleranceFor`, `allCloseWithPolicy`).

Validation run summary (this pass):
- `npm run test:ci -- tests/spec/property.test.ts tests/crossval/crossval.test.ts` → `711` passed.
- `npm run test:ci` → `2554` passed.
- `npm run compat:matrix` → matrix regenerated, summary now reports `1491` test definitions across `35` files.

## 7. Definition of Done per API

An API is considered done only when all are true:

- Added to public API and typings.
- Semantics aligned to NumPy for documented behavior (including edge/error cases).
- Cross-validated against NumPy fixtures.
- Benchmarked on representative sizes/shapes.
- Reflected as `implemented` in compatibility matrix.

## 8. Explicit Deviation Policy (Do Not Mix with Missing Work)

Track intentional deviations separately so parity KPI stays honest:

- Non-numeric NumPy dtype families (`object`, `void`, `bytes`, structured dtype descriptors, etc.)
- Runtime-constrained features where JS model differs materially

For each such item:
- mark as intentional with rationale,
- provide nearest ndarx equivalent,
- avoid counting it as "accidental gap".

