# ndarx Performance Improvements Plan

## Chosen Worst Area: FFT

From `docs/compatibility-matrix.md` (2026-02-18), FFT is currently the weakest ndarx area against both NumPy and JS alternatives:

- Global summary shows `fft.js: 0W/6L` (ndarx loses every comparable FFT cell).
- `fft` (ops/s):
  - 256: ndarx `69,266` vs fft.js `338,620` (4.9x slower)
  - 1024: ndarx `18,469` vs NumPy `44,533` (2.4x slower)
  - 4096: ndarx `3,356` vs NumPy `16,238` (4.8x slower)
- `rfft` (ops/s):
  - 256: ndarx `43,197` vs fft.js `479,630` (11.1x slower)
  - 4096: ndarx `4,252` vs NumPy `23,413` (5.5x slower)

This is the highest-confidence target for substantial speed gains with broad user impact.

## Why FFT Underperforms Today

Code-path review (`js/p2.ts`, `src/lib.rs`, `crates/core/src/fft.rs`) indicates the main costs are overhead around the transform, not just the transform kernel itself:

- JS fast path still does per-call pack/unpack loops between split-complex API (`{ real, imag }`) and interleaved engine buffers.
- Native fallback paths perform repeated conversions (`to_f64_vec`, `Array.from`, `makeArray`, per-row FFI calls).
- Multi-row transforms are handled row-by-row with repeated marshaling.
- API lacks `out`/workspace variants for FFT, so repeated calls allocate and convert aggressively.

## Objective

Make FFT a top-tier NumPy-style option on Node.js without regressions outside FFT.

Primary objective:
- Remove the current severe FFT gap (especially `rfft`) and move ndarx into consistent competitiveness with NumPy on 1-D power-of-2 sizes.

Secondary objective:
- Reduce overhead versus raw `fft.js` enough to avoid `0W/6L` in matrix head-to-head.

## Problems Found In Previous Plan (and Fixes Applied)

1. Targets were too absolute (`beat NumPy at all 256/1024/4096 points`) and could force risky shortcuts.
   - Fix: changed to staged competitiveness goals and hard no-regression gates.
2. The plan jumped to major refactor too early.
   - Fix: added a "quick wins first" phase before deeper representation work.
3. Native zero-copy wording was too strong for current N-API boundaries.
   - Fix: reframed as "min-copy + reusable buffers" unless true zero-copy is technically proven.
4. Regression protection was too FFT-focused.
   - Fix: added explicit guardrails for Ufuncs, Reductions, Linalg, Indexing, Creation.

## Remaining Issues Found In This Revision (and Fixes Applied)

1. Phase ordering still mixed low-risk and deeper native work.
   - Fix: keep Phase 1 purely JS/allocation quick wins; move batched native entry points to Phase 3.
2. Wording still implied possible "zero-copy" in places.
   - Fix: normalize wording to "min-copy" throughout.
3. Acceptance criteria were still somewhat ambiguous.
   - Fix: added explicit milestone thresholds and anti-regression thresholds.
4. Benchmark noise was not explicitly handled.
   - Fix: require repeated runs and median-based acceptance decisions.

## Comprehensive Refactor Plan

### Phase 0: Baseline, profiling, and guardrails (no behavior change)

1. Add dedicated FFT microbench suite (beyond matrix numbers):
   - 1-D: `fft`, `ifft`, `rfft`, `irfft` at 256/1024/4096/16384.
   - Batched last-axis transforms (e.g. `[64,1024]`, `[256,4096]`).
   - Contiguous and strided views.
2. Add perf assertions for FFT in regression tooling (warn/fail thresholds per size).
3. Capture current baseline artifacts before refactor.
4. Add CPU/heap profiling snapshots so each phase has measured attribution (copying, FFI calls, kernel time, GC time).

### Phase 1: Low-risk quick wins in current paths

1. Remove avoidable per-row allocations in `js/p2.ts` FFT paths:
   - eliminate `Array.prototype.slice.call(...)` / `Array.from(...)` in hot loops where reusable typed buffers are possible,
   - reduce repeated `makeArray(...)` churn in native fallback loops.
2. Normalize fast-path and fallback selection to avoid multi-fallback copy cascades.
3. Add micro-optimizations that do not change architecture (buffer reuse, branch simplification, hot-loop shape checks hoisting).

Expected gain: meaningful speedup quickly, lower GC pressure, lower implementation risk.

### Phase 2: Introduce packed-complex internal execution representation

1. Add an internal packed format for FFT execution: interleaved complex buffer (`re0, im0, re1, im1, ...`).
2. Keep public API unchanged (`{ real, imag }`), but perform conversion only at API boundaries.
3. Add lightweight conversion helpers that can reuse cached buffers instead of allocating.
4. Route all FFT family functions (`fft/ifft/rfft/irfft/fft2/ifft2/hfft/ihfft`) through shared packed helpers.

Expected gain: removes repeated split<->interleaved work duplication and enables min-copy paths in later phases.

### Phase 3: Add min-copy native kernels and `Into` variants

1. Add Rust N-API kernels that minimize conversion and reuse caller memory where possible:
   - `kernelFftInto`, `kernelIfftInto`, `kernelRfftInto`, `kernelIrfftInto`.
2. Support caller-provided output buffers to avoid per-call allocations.
3. Add batch kernels for last-axis FFT to process outer dimension in one native call (moves per-row FFI calls to per-batch calls).
4. In Rust core, avoid temporary `Vec<f64>` unless required by API safety/binding constraints.

Expected gain: removes marshaling overhead and N-API call amplification.

### Phase 4: Optimize JS fast path around fft.js

1. Remove avoidable copies in 1-D fast path:
   - reuse packed buffers and wrappers for both `fft` and `rfft` consistently.
2. Optimize `rfft` unpack:
   - convert interleaved output to split arrays using minimized loops and reusable storage.
3. Add batched fast path for power-of-2 shapes without per-row object churn.
4. If `fft.js` path fails, avoid fallback cascades that re-copy inputs.

Expected gain: large improvement specifically in currently worst `rfft` metrics.

### Phase 5: Plan/workspace API for repeated transforms

1. Add JS-visible FFT plan API (experimental first):
   - `fftPlan(shapeOrN, opts)` returns reusable plan/workspace.
   - `plan.fft(input, out?)`, `plan.rfft(input, out?)`, etc.
2. Cache per-size plans plus work buffers across calls.
3. Allow direct reuse in hot loops (streaming/DSP workloads).

Expected gain: stable high throughput in repeated-call workloads and lower GC pressure.

### Phase 6: Native kernel specialization and parallel batched FFT

1. Keep existing cached planners/scratch (`crates/core/src/fft.rs`), and add:
   - contiguous f64 fast path for batch processing,
   - optional parallel outer-axis execution behind size threshold.
2. Fuse normalization/scaling into output-write loops.
3. Add specialized kernels for common matrix sizes used in benchmarks.

Expected gain: improved non-power-of-2 and large-batch performance while controlling overhead.

### Phase 7: Correctness and non-regression hardening

1. Add property tests:
   - roundtrip (`ifft(fft(x)) ~= x`, `irfft(rfft(x)) ~= x`),
   - Hermitian symmetry for real-input FFT,
   - Parseval-style energy invariants,
   - shape/dtype edge cases and zero/one-length behavior.
2. Run full compatibility tests plus benchmark matrix sections beyond FFT.
3. Add explicit regression gate for key non-FFT sections (Creation, Ufuncs, Reductions, Linalg, Indexing).

## Implementation Sequencing

1. Phase 0 first.
2. Phase 1 first (quick wins) and release if it yields clear gains safely.
3. Phases 2+3 as the core architecture shift.
4. Phase 4 before Phase 5 unless profiling proves plan API first is higher ROI.
5. Phases 5-6 tuned iteratively with profiler data.
6. Phase 7 required before merge.

## Risk Management

- API compatibility risk:
  - Mitigation: keep existing `{ real, imag }` public contract; new packed/plan APIs are additive.
- Numerical correctness risk:
  - Mitigation: property tests + NumPy parity tests at every phase.
- Cross-module perf regression risk:
  - Mitigation: regression guard on non-FFT KPI set before and after each phase.

## Acceptance Criteria

1. `docs/compatibility-matrix.md` FFT section improves materially, with non-FFT regressions capped at agreed threshold (default 5% unless explicitly relaxed).
2. Milestone A (after Phases 1-3): at least +30% throughput on ndarx `rfft` at 256/1024 and +20% at 4096 versus current baseline.
3. Milestone B (after Phases 4-6): no `0W/6L` against fft.js (target at least 2 wins) and parity-or-better versus NumPy on at least one of `fft` or `rfft` at 1024 and 4096.
4. Non-FFT regressions: no more than 5% on Creation/Ufuncs/Reductions/Linalg/Indexing median throughput unless explicitly accepted.
5. Memory allocation rate and GC pressure in repeated FFT loops are significantly reduced (validated via profiler + microbench traces).

## Verification Commands

After each phase:

```bash
node scripts/generate-compat-matrix.mjs --bench ndarx,fftjs,numpy --section FFT --quiet --python-bin python
```

For acceptance decisions, run each benchmark command at least 3 times and compare medians.

Before merge:

```bash
node scripts/generate-compat-matrix.mjs --quiet --python-bin python
node benchmarks/regression.mjs --threshold 10
```
