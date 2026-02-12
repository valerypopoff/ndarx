# ndarx Improvements Plan (Post-Evaluation Triage)

Date: February 12, 2026

## Goal
Make ndarx the strongest practical NumPy substitute for Node.js by closing remaining API/behavior gaps, preserving current correctness advantages, and improving real-world performance and tier parity.

ndarx should be considered ready when all of the following are true:
- API: high-usage NumPy surface is complete or clearly documented as partial.
- Correctness: crossval + gold + spec pass on both native and Wasm tiers.
- Performance: ndarx remains clearly ahead of pure JS competitors for large arrays and within a narrow factor of NumPy for supported operations.
- Reliability: no silent invariant fallbacks in core math paths.
- Usability: namespace import, CJS, and familiar NumPy method/function names work predictably.


High-priority gaps:
- Multi-axis reductions were still unsupported. (resolved in Phase B)
- `einsum` lacked ellipsis support. (resolved in Phase B)
- `linalg.eig` was partial (real symmetric only). (resolved in Phase B with explicit real/imag outputs)
- `random.shuffle` was 1-D only. (resolved in Phase B)
- `random.choice(..., replace=false, p=...)` was unsupported. (resolved in Phase B)
- FFT API was missing. (resolved in Phase B)
- NumPy-style I/O APIs (`save/load/savez/loadtxt/...`) were missing. (`save/load` resolved in Phase B)
- `creation-views.bench.ts` still OOMs in full bench run.


## Execution Plan

### Phase A (P0): API and Correctness Contract Completion (DONE)

1. Finalize NumPy-facing API compatibility surface.
2. Harden invariant/error behavior so failures are explicit and actionable.
3. Make import patterns and tier parity first-class tested contracts.

Deliverables:

- [x] Add `array()` nested-input behavior as primary NumPy-style entrypoint.
- [x] Keep current low-level constructor but rename/export as `arrayFromFlat(data, shape, dtype?)` (or equivalent explicit name).
- [x] Add `NdArray.prototype.tolist()` and keep free `tolist(a)` as convenience wrapper.
- [x] Replace all `unwrap_or([0;N])` decode fallbacks in `crates/core/src/reduce.rs` with invariant-failing `expect(...)` messages.
- [x] Add import contract tests for ESM named import, ESM namespace import (`import * as np from 'ndarx'`), and CommonJS require.
- [x] Add explicit error-message snapshot tests for top 30 invalid-call scenarios.
- [x] Add forced-Wasm local test mode (env flag) and tier-specific test script.
- [x] Update `documentation.md` for the new public contract (`array(data, dtype?)`, `arrayFromFlat(...)`, `NdArray.prototype.tolist()`, forced-Wasm parity mode).

Validation completed (February 12, 2026):
- [x] `npm run test:ci` (full native suite)
- [x] `npm run test:ci:native` (Phase A contract suite)
- [x] `npm run test:ci:wasm` (Phase A contract suite with `NDARX_FORCE_WASM=1`)

Acceptance criteria:

- All API contract tests pass on native and Wasm.
- No silent zero fallback in core decode paths.
- `array(...)` and `a.tolist()` are available in public API and documented.

### Phase B (P0/P1): Fill Highest-Value NumPy Feature Gaps (DONE)

1. Multi-axis reductions (`axis: number[] | tuple-like`) with keepdims.
2. `einsum` ellipsis support.
3. `linalg.eig` general real matrix support (with documented output semantics).
4. Random API parity for missing combinations (`shuffle` N-D semantics, weighted without replacement).
5. FFT module (`fft`, `ifft`, `fft2`, `rfft` minimal first slice).
6. NumPy I/O essentials (`save/load` first, then `savez/loadtxt`).

Deliverables completed (February 12, 2026):

- [x] Multi-axis reductions exposed on public JS API (`axis: number | number[]`) for `sum/mean/min/max/prod/argmin/argmax` and NaN-aware variants, with keepdims parity.
- [x] `einsum` supports ellipsis in inputs and output (`...`) including broadcasted contraction cases.
- [x] `linalg.eig` generalized to real square matrices with explicit output semantics:
  - `valuesReal`, `valuesImag`, `vectorsReal`, `vectorsImag`
  - Backward-compatible aliases: `values` → `valuesReal`, `vectors` → `vectorsReal`
- [x] Random parity gaps closed:
  - `random.shuffle(a)` now supports N-D arrays (shuffles axis 0).
  - `random.choice(a, size, replace=false, p)` now supports weighted without replacement.
- [x] FFT minimal module shipped: `fft`, `ifft`, `fft2`, `rfft`.
- [x] NumPy-style I/O baseline shipped: `save(path, a)`, `load(path)`.
- [x] NumPy cross-validation fixtures added for Phase B deterministic features (`tests/crossval/phase_b_fixtures.json`, `tests/crossval/phase-b-crossval.test.ts`).

Acceptance criteria:

- [x] Each new deterministic feature has cross-validation fixtures vs NumPy.
- [x] Wasm/native parity tests include the new APIs (`tests/crossval/phase-b-crossval.test.ts`, `tests/spec/phase-b-parity.test.ts`).
- [ ] Public compatibility matrix in docs updates automatically from test coverage. (tracked follow-up in Phase D)

Validation completed:

- [x] `npm run build:debug`
- [x] `npm run test:ci`
- [x] `node scripts/run-vitest.mjs --force-wasm tests/spec/p2-completeness.test.ts tests/spec/phase-b-parity.test.ts tests/crossval/phase-b-crossval.test.ts`
- [x] `cargo test -p ndarx-core`
- [x] `npm run test:ci:wasm:all`


### Phase C (P1): Performance and Memory Leadership

1. Fix benchmark reliability.
2. Reduce allocation-driven slowdowns in common pipelines.
3. Keep a sustainable advantage vs pure JS alternatives and close remaining NumPy gap.

Deliverables:

- Stabilize `creation-views.bench.ts` (no OOM in standard bench run).
- Add dedicated Wasm benchmark report with native:wasm slowdown per op/size.
- Add CI regression guard for core perf KPIs (add, reductions, matmul, indexing).
- Expand contiguous fast paths to high-impact non-contiguous/strided scenarios.
- Add practical memory guidance and APIs for allocation control (`out`, in-place, arena usage patterns).

Acceptance criteria:

- Full bench suite runs green in CI on target hardware class.
- Wasm slowdown envelope documented and tracked.
- No unexplained regression >10% on core KPIs.

### Phase D (P2): Trust, Adoption, and Positioning as "NumPy for Node"

1. Publish a strict compatibility matrix (implemented, partial, unsupported).
2. Add migration guide focused on NumPy-to-ndarx mechanical translation.
3. Improve docs discoverability for performance caveats and tier behavior.

Deliverables:

- Machine-generated compatibility table tied to tests.
- "NumPy compatibility modes" guidance (exact parity vs pragmatic behavior where intentionally different).
- Versioned performance reports by date/platform/Node version.

Acceptance criteria:

- Users can answer "is feature X NumPy-compatible?" from docs in under 1 minute.
- Release notes always include compatibility, performance, and tier-parity deltas.

## Prioritized Backlog (Next 3 Milestones)

### Milestone 1 (Immediate)

- Ship `array()` alias + `a.tolist()` method.
- Remove `unwrap_or([0;N])` fallbacks.
- Add import contract tests (named, namespace, CJS).
- Add forced-Wasm test mode and dedicated script.

### Milestone 2

- Implement multi-axis reductions.
- Implement `einsum` ellipsis support.
- Fill random API parity gaps.
- Start Wasm benchmark tracking.

### Milestone 3

- FFT minimal module.
- `linalg.eig` generalization.
- NumPy I/O (`save/load`) baseline.
- Stabilize OOM-prone benchmark workflow.
