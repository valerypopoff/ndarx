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
- `creation-views.bench.ts` OOM in full bench run. (resolved in Phase C)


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
- [x] Public compatibility matrix in docs updates automatically from test coverage. (resolved in Phase D: `npm run compat:matrix`)

Validation completed:

- [x] `npm run build:debug`
- [x] `npm run test:ci`
- [x] `node scripts/run-vitest.mjs --force-wasm tests/spec/p2-completeness.test.ts tests/spec/phase-b-parity.test.ts tests/crossval/phase-b-crossval.test.ts`
- [x] `cargo test -p ndarx-core`
- [x] `npm run test:ci:wasm:all`


### Phase C (P1): Performance and Memory Leadership (DONE)

1. Fix benchmark reliability.
2. Reduce allocation-driven slowdowns in common pipelines.
3. Keep a sustainable advantage vs pure JS alternatives and close remaining NumPy gap.

Deliverables completed (February 12, 2026):

- [x] Stabilized `creation-views.bench.ts` so standard `vitest bench benchmarks/ --run` is OOM-safe.
  - Added bounded benchmark execution wrapper and reduced pathological large-allocation cases to `256K`.
  - Local validation: full suite completed successfully (`npx vitest bench benchmarks/ --run`).
  - CI wiring: `.github/workflows/bench-regression.yml` now runs `npx vitest bench benchmarks/ --run`.
- [x] Added dedicated Wasm slowdown report with native:wasm ratios per op/size.
  - New scripts: `benchmarks/wasm-report-worker.mjs`, `benchmarks/wasm-report.mjs`.
  - New npm command: `npm run bench:wasm:report`.
  - Report outputs: `benchmarks/reports/wasm-slowdown.md`, `benchmarks/reports/wasm-slowdown.json`.
- [x] Added CI regression guard for core perf KPIs including indexing.
  - Extended KPI set in `benchmarks/regression.mjs` with `index_take_1K_100K`.
  - Added `perf-guard` job in `.github/workflows/ci.yml`.
  - Added CI baseline file: `benchmarks/baseline.ci.native.linux-x64-node20.json`.
- [x] Expanded fast paths from contiguous-only to high-impact non-contiguous/strided scenarios.
  - `crates/core/src/ufunc.rs`: same-shape 2-D strided binary fast path (`float64`, `float32`, `int32`) and 2-D strided unary fast path (`float64`).
  - `crates/core/src/reduce.rs`: 2-D strided `float64` axis reduction fast path for transposed/sliced views.
  - Added regression tests for transposed and stepped-slice cases in Rust unit tests.
- [x] Added practical memory/performance guidance and reinforced allocation-control surfaces.
  - Existing APIs (`addInto/subtractInto/multiplyInto/divideInto`, in-place methods, `Arena`) are now explicitly tied into Phase C documentation and benchmarking workflows.

Acceptance criteria:

- [x] Full bench suite is part of CI benchmark workflow and runs green locally (`npx vitest bench benchmarks/ --run`).
- [x] Wasm slowdown envelope is documented and tracked via generated report + weekly CI artifact upload.
- [x] No unexplained regression >10% on tracked KPIs in current baseline comparison (`node benchmarks/regression.mjs --threshold 10`).

Validation completed:

- [x] `cargo test -p ndarx-core`
- [x] `npm run test:ci`
- [x] `npx vitest bench benchmarks/creation-views.bench.ts --run`
- [x] `npx vitest bench benchmarks/ --run`
- [x] `node benchmarks/regression.mjs --threshold 10`
- [x] `node benchmarks/wasm-report.mjs`

### Phase D (P2): Trust, Adoption, and Positioning as "NumPy for Node" (DONE)

1. Publish a strict compatibility matrix (implemented, partial, unsupported).
2. Add migration guide focused on NumPy-to-ndarx mechanical translation.
3. Improve docs discoverability for performance caveats and tier behavior.

Deliverables completed (February 13, 2026):

- [x] Machine-generated compatibility matrix tied to tests.
  - Script: `scripts/generate-compat-matrix.mjs` (run via `npm run compat:matrix`).
  - Output: `docs/compatibility-matrix.md` (human-readable) + `docs/compatibility-matrix.json` (machine-readable).
  - Tracks 127 NumPy APIs: 113 implemented, 0 partial, 14 unsupported.
  - Includes per-category tables, summary statistics, and deviation documentation.
- [x] NumPy-to-ndarx migration guide in `documentation.md` (§ NumPy Migration Guide).
  - Mechanical translation tables for creation, indexing, operations, reductions, linalg, random, FFT, I/O.
  - Side-by-side Python↔TypeScript code examples for common patterns.
  - Key differences highlighted (shapes as arrays, `where_` naming, FFT split-complex output).
- [x] "NumPy compatibility modes" guidance (exact parity vs intentional deviations).
  - Documented in `documentation.md` (§ NumPy Compatibility Reference → Exact Parity vs Intentional Deviations).
  - 7 intentional deviations catalogued with rationale.
- [x] Performance caveats and tier behavior documentation.
  - Documented in `documentation.md` (§ Performance Caveats & Tier Behavior).
  - Covers tier architecture, native vs Wasm characteristics, best practices, Wasm slowdown envelope.
- [x] Versioned performance reports by date/platform/Node version.
  - Script: `scripts/generate-perf-report.mjs` (run via `npm run perf:report`).
  - Stamps environment metadata + optional KPIs to `docs/performance-reports.md`.
- [x] Release notes template with compatibility, performance, and tier-parity deltas.
  - Template: `docs/RELEASE_TEMPLATE.md`.
  - Includes sections for compatibility matrix delta, performance KPI changes, Wasm tier report, and a release checklist.
- [x] Public compatibility matrix in docs updates automatically from test coverage (tracked from Phase B).
  - `npm run compat:matrix` regenerates from test scan + API surface definition.

Acceptance criteria:

- [x] Users can answer "is feature X NumPy-compatible?" from docs in under 1 minute.
  - `docs/compatibility-matrix.md` provides searchable table with status per API.
  - `documentation.md` § NumPy Compatibility Reference provides quick-lookup guidance.
- [x] Release notes always include compatibility, performance, and tier-parity deltas.
  - `docs/RELEASE_TEMPLATE.md` enforces the three-delta protocol.

Validation completed:

- [x] `npm run test:ci` (full suite: 1992 tests, 28 files, all passing)
- [x] `npm run compat:matrix` (127 APIs tracked, outputs generated)
- [x] No existing tests broken by Phase D additions (documentation-only + scripts)

Post-implementation audit fixes (February 13, 2026):

- [x] Fixed `generate-perf-report.mjs`: baseline KPI parsing now navigates into `results` object (was reading top-level metadata as KPIs) and uses locale-independent number formatting (was using `toLocaleString()`).
- [x] Fixed stale test count tables in `documentation.md` (Rust: 573/615→629, JS spec: 1144/1149→1226, Crossval: 688→692, Total: 2479→2621).
- [x] Added `compat-matrix` CI job in `.github/workflows/ci.yml` to enforce compatibility matrix freshness via structural entry comparison.
- [x] Documented CI enforcement in `documentation.md` § NumPy Compatibility Reference → Compatibility Matrix.
- [x] Fixed remaining `unwrap_or([0;N])` silent decode fallbacks in `crates/core/src/ufunc.rs` and `crates/core/src/blas.rs` — replaced with invariant-failing `expect()` messages, matching the Phase A fix already applied to `reduce.rs`.
- [x] Fixed stale crossval count (688→692) in three places in `documentation.md` § Cross-validation, § Exact Parity, § Cross-Validation Against NumPy.
- [x] Added data-length-vs-shape validation in `load()` (`js/p2.ts`) — malformed files with mismatched data length now throw instead of passing silently to the native binding.
- [x] Added regression test for `load()` data/shape mismatch in `tests/spec/phase-b-parity.test.ts`.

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
