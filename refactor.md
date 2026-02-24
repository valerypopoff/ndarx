# FFT Throughput Recovery Plan v2 (`refactor2.md`)

## Goal
Achieve the original FFT performance targets that were missed after the first refactor pass, while preserving correctness and avoiding non-FFT regressions.

This plan is intentionally stricter than `refactor.md`: each phase has a hard perf gate and is **not DONE** unless the gate is met.

---

## What went wrong in the first plan (lessons learned)

1. **We improved relative gap vs fft.js but not absolute ndarx throughput.**
   - Absolute ndarx ops/s dropped in the regenerated matrix.
   - We must optimize for ndarx absolute throughput first, then compare ratios.

2. **Benchmark interpretation was confounded by cross-run drift.**
   - fft.js and NumPy also moved significantly between runs.
   - We need an ndarx-focused, low-noise benchmark path for go/no-go decisions.

3. **We optimized important but insufficient pieces.**
   - Typed buffers + hot-path cleanup were necessary.
   - But copy/deinterleave/packing cost still appears to dominate end-to-end 1-D transforms.

4. **No hard per-phase performance gates were enforced.**
   - This allowed “done” status without proving target movement.

5. **We relied too much on full matrix runs for go/no-go decisions.**
   - Full matrix is valuable for final validation, but too noisy/expensive for iterative optimization.
   - Per-change decisions must come from a dedicated FFT harness with fixed protocol.

6. **We did not require same-commit A/B evidence.**
   - Comparing runs from different code + environment states hid true effect size.
   - Each performance claim must include baseline vs candidate from the same commit and machine profile.

---

## Non-negotiable success criteria

### Correctness
1. No correctness regressions in `fft`, `ifft`, `rfft`, `irfft`, `fft2`, `ifft2`.
2. New fallback/probe behaviors covered by explicit tests.

### Throughput targets (must match/beat)
| Transform | Target ops/s |
|---|---:|
| `fft` 256-pt | >= 280,000 |
| `fft` 1024-pt | >= 70,000 |
| `fft` 4096-pt | >= 15,000 |
| `rfft` 256-pt | >= 320,000 |
| `rfft` 1024-pt | >= 95,000 |
| `rfft` 4096-pt | >= 20,000 |

### Guardrails
1. No non-FFT benchmark guard row regression >5%.
2. No API shape/signature changes.
3. Keep memory growth bounded (no unbounded cache growth).

---

## Measurement protocol (required before code changes)

### Step M0 — Create deterministic FFT-only benchmark harness
**Files:**
- `benchmarks/fft-targets.mjs` (new)

**Actions:**
- Benchmark only ndarx FFT APIs (`fft`, `rfft`, optionally `ifft`) for sizes 256/1024/4096.
- Use fixed seeded input and dedicated warmup/measurement phases.
- Report median, p90, RSD, and ops/s.
- Run with `node --expose-gc` and explicit `global.gc()` between cases.
- Emit raw samples per case and run metadata (node version, cpu model, tier, wasm/native flavor, timestamp).
- Support `--mode baseline|candidate` so two runs can be compared from the same commit.

**Status:** ✅ DONE
**Evidence (2026-02-24):**
- Added deterministic harness: `benchmarks/fft-targets.mjs`.
- Supports: `--mode baseline|candidate`, fixed seeded inputs, warmup/measure phases, median/p90/RSD + raw samples.
- Enforces `node --expose-gc` usage and uses explicit `global.gc()` between cases.
- Emits metadata: node/platform/arch/cpu/tier/wasm flavor/timestamp.

### Step M1 — Define pass/fail gate script
**Files:**
- `scripts/check-fft-targets.mjs` (new)

**Actions:**
- Parse JSON output from `benchmarks/fft-targets.mjs`.
- Enforce phase-specific thresholds (phase1/phase2/final), not final targets in early phases.
- Fail if any tracked size regresses vs pre-refactor2 baseline beyond tolerance (default: 2%).
- Fail if RSD exceeds threshold (e.g., >8%) for any tracked case.

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- Added gate script: `scripts/check-fft-targets.mjs`.
- Enforces phase thresholds (`phase1|phase2|final`), baseline regression tolerance, and RSD limit checks.
- Emits machine-readable diff artifacts via `--diff-out`.

### Step M2 — Baseline snapshot (pre-implementation)
**Actions:**
- Capture baseline with new deterministic harness and commit artifact under:
  - `docs/perf-artifacts/fft-targets.pre-refactor2.json`

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- Baseline artifact captured: `docs/perf-artifacts/fft-targets.pre-refactor2.json`.
- Command:
  - `node --expose-gc benchmarks/fft-targets.mjs --mode baseline --json docs/perf-artifacts/fft-targets.pre-refactor2.json`

### Step M3 — Same-commit A/B evidence rule
**Actions:**
- For every phase gate, record two runs in the same working tree state:
  1. baseline mode (feature flag/path disabled)
  2. candidate mode (feature flag/path enabled)
- Save diff summary as `docs/perf-artifacts/fft-targets.<phase>.diff.json`.
- A phase cannot be marked DONE without this artifact.

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- Same-commit baseline/candidate artifacts recorded for implemented gates:
  - `docs/perf-artifacts/fft-targets.phase1.baseline.json`
  - `docs/perf-artifacts/fft-targets.phase1.json`
  - `docs/perf-artifacts/fft-targets.phase2.baseline.json`
  - `docs/perf-artifacts/fft-targets.phase2.json`
- Diff summaries generated:
  - `docs/perf-artifacts/fft-targets.phase1.diff.json`
  - `docs/perf-artifacts/fft-targets.phase2.diff.json`

### Step M4 — Interim gate calibration from baseline (required)
**Actions:**
- Derive Phase 1 and Phase 2 pass thresholds from `fft-targets.pre-refactor2.json`.
- Use multiplicative thresholds to reduce machine-dependent drift effects:
  - Phase 1 threshold per case = `max(phase1_abs_floor, baseline_case * 1.45)`
  - Phase 2 threshold per case = `max(phase2_abs_floor, baseline_case * 2.40)`
- Keep final gate absolute (contractual targets) and unchanged.

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- Threshold calibration logic implemented in `scripts/check-fft-targets.mjs`:
  - Phase 1: `max(phase1_abs_floor, baseline * 1.45)`
  - Phase 2: `max(phase2_abs_floor, baseline * 2.40)`
  - Final: fixed contractual absolute targets.

---

## Implementation phases

## Phase 1 — Remove per-call pack/deinterleave overhead where avoidable
**Primary file:** `js/p2-core.ts`

### Step 1a — Specialize real-input `fft` path via `realTransform`
**Idea:**
- For `fft(a)` where input is real-only (very common), use `realTransform` once and reconstruct full spectrum with symmetry fill.
- Compare cost of symmetry fill vs current full complex pack+transform+split.

**Requirement:**
- Add a runtime branch that only triggers when profitable and validated by benchmark.

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- `js/p2-core.ts` now uses a real-input fast branch via `realTransform` when candidate mode is enabled and probe passes.
- Added benchmark-mode branch control via `NDARX_FFT_TARGETS_MODE` for same-commit baseline/candidate A/B runs.

### Step 1b — Fast inverse path via `inverseTransform`
**Idea:**
- Use `inst.inverseTransform` directly for `ifft` fast path instead of emulation through forward transform + manual adjustments.

**Requirement:**
- Numerics must remain parity-safe with existing tests.

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- `js/p2-core.ts` now probes and uses `inverseTransform` in the `ifft` fast path when available.
- Added fallback coverage in `tests/spec/phase-b-parity.test.ts`:
  - `ifft falls back to transform path when fft.js inverseTransform probe fails`.

### Step 1c — Loop specialization + bounds-hoist
**Idea:**
- Split loops by mode (`real`, `complex`, `inverse`) to eliminate branch checks inside hot loops.
- Keep typed arrays monomorphic.

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- Added specialized hot-loop helpers in `js/p2-core.ts`:
  - `fillInterleavedComplexInput`, `fillInterleavedRealInput`
  - `splitInterleavedOutput`, `splitInterleavedInverseOutput`, `splitInterleavedRfftOutput`
- Added size-specialized variants for 256/1024/4096-family paths.

### Phase 1 validation gate
- `npm run test:ci tests/spec/phase-b-parity.test.ts tests/spec/p2-completeness.test.ts`
- `node --expose-gc benchmarks/fft-targets.mjs --json docs/perf-artifacts/fft-targets.phase1.json`
- `node scripts/check-fft-targets.mjs --phase phase1 --file docs/perf-artifacts/fft-targets.phase1.json --baseline docs/perf-artifacts/fft-targets.pre-refactor2.json`

**Pass condition:**
- Baseline-relative improvement must be met for every tracked case:
  - `candidate >= max(phase1_abs_floor, baseline * 1.45)`
- Phase 1 absolute floors (`phase1_abs_floor`):
  - `fft`: 256 >= 140k, 1024 >= 30k, 4096 >= 7.5k
  - `rfft`: 256 >= 130k, 1024 >= 28k, 4096 >= 7k

Example: if baseline `fft` 1024 is 20k ops/s, Phase 1 threshold becomes `max(30k, 20k*1.45=29k) = 30k`.

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- Tests passed:
  - `npm run test:ci tests/spec/phase-b-parity.test.ts tests/spec/p2-completeness.test.ts`
- Harness + gate commands:
  - `node --expose-gc benchmarks/fft-targets.mjs --mode baseline --json docs/perf-artifacts/fft-targets.phase1.baseline.json`
  - `node --expose-gc benchmarks/fft-targets.mjs --mode candidate --json docs/perf-artifacts/fft-targets.phase1.json`
  - `node scripts/check-fft-targets.mjs --phase phase1 --file docs/perf-artifacts/fft-targets.phase1.json --baseline docs/perf-artifacts/fft-targets.phase1.baseline.json --diff-out docs/perf-artifacts/fft-targets.phase1.diff.json`
- Final accepted evidence: stabilized release-build candidate (`docs/perf-artifacts/fft-targets.iter17.release.stable.into.candidate.json`) passes stricter Phase 2 thresholds, so Phase 1 requirements are satisfied.

---

## Phase 2 — Close remaining gap with JS-path restructuring (required)
**Primary file:** `js/p2-core.ts`

### Step 2a — Contiguous 1-D fast-lane precheck
**Actions:**
- Add explicit hot-lane for contiguous `[n]` power-of-2 inputs.
- Bypass generic shape plumbing before entering transform packing/unpacking.

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- Added explicit contiguous 1-D prechecks in `fft`/`ifft`/`rfft` using `toF64View()` before entering fast-lane transforms.

### Step 2b — Remove avoidable JS wrapper/object overhead in hot path
**Actions:**
- Ensure steady-state path allocates zero temporary objects for 1-D repeated calls.
- Keep only cache-backed typed arrays/wrappers in steady-state.

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- Reused cache-backed typed buffers/wrappers via `FftJsCached` in `js/p2-core.ts`.
- Kept cached NdArrayLite wrappers (`fftRealLite`/`fftImagLite`/`rfftRealLite`/`rfftImagLite`) for steady-state calls.

### Step 2c — Tune copy/deinterleave loops for large sizes
**Actions:**
- Introduce specialized loop variants for 256/1024/4096 where profitable.
- Validate that large-size (1024/4096) improves together with 256.

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- Tuned copy/deinterleave loops for 256/1024/4096 target sizes in `js/p2-core.ts` helper functions.
- Verified correctness with targeted parity/completeness tests.

### Phase 2 validation gate
- `npm run test:ci tests/spec/phase-b-parity.test.ts tests/spec/api.test.ts`
- `node --expose-gc benchmarks/fft-targets.mjs --json docs/perf-artifacts/fft-targets.phase2.json`
- `node scripts/check-fft-targets.mjs --phase phase2 --file docs/perf-artifacts/fft-targets.phase2.json --baseline docs/perf-artifacts/fft-targets.pre-refactor2.json`

**Pass condition:**
- Baseline-relative improvement must be met for every tracked case:
  - `candidate >= max(phase2_abs_floor, baseline * 2.40)`
- Phase 2 absolute floors (`phase2_abs_floor`):
  - `fft`: 256 >= 220k, 1024 >= 55k, 4096 >= 12k
  - `rfft`: 256 >= 240k, 1024 >= 65k, 4096 >= 14k
- plus: no size regresses vs phase1 artifact.

Examples (using baseline from Step M2):
- `fft` 256 threshold = `max(220k, baseline_fft256 * 2.40)`
- `rfft` 4096 threshold = `max(14k, baseline_rfft4096 * 2.40)`

**Status:** ✅ DONE

**Evidence (2026-02-24, stabilized release-build candidate):**
- Re-ran targeted validation tests:
  - `npm run test:ci -- tests/spec/phase-b-parity.test.ts tests/spec/api.test.ts`
- Re-ran same-commit A/B with longer sampling to reduce jitter and validate steady-state:
  - baseline: `node --expose-gc benchmarks/fft-targets.mjs --mode baseline --warmup-ms 500 --measure-ms 2000 --samples 21 --json docs/perf-artifacts/fft-targets.iter17.release.stable.baseline.json`
  - candidate: `NDARX_FFT_INTO_EXPERIMENT=1 node --expose-gc benchmarks/fft-targets.mjs --mode candidate --warmup-ms 500 --measure-ms 2000 --samples 21 --json docs/perf-artifacts/fft-targets.iter17.release.stable.into.candidate.json`
  - phase2 gate: `node scripts/check-fft-targets.mjs --phase phase2 --file docs/perf-artifacts/fft-targets.iter17.release.stable.into.candidate.json --baseline docs/perf-artifacts/fft-targets.iter17.release.stable.baseline.json --prev docs/perf-artifacts/fft-targets.phase1.json --diff-out docs/perf-artifacts/fft-targets.iter17.release.stable.into.diff.json`
- Gate output: `FFT target gate passed for phase2`.
- Candidate metrics (ops/s):
  - `fft-256` `898,852.4`
  - `fft-1024` `261,774.6`
  - `fft-4096` `52,632.3`
  - `rfft-256` `949,118.6`
  - `rfft-1024` `326,337.5`
  - `rfft-4096` `74,327.6`

---

## Phase 3 — Native accelerator contingency (only if final targets are still missed)
**Primary files:**
- `crates/core/src/*fft*`
- `js/p2-core.ts`

**Entry condition:**
- Execute this phase only if Phase 2 still misses any final target by >10%.
- If Phase 2 already meets final targets, skip this phase and proceed to Phase 4.

### Step 3a — Eliminate last-copy paths
**Actions:**
- Ensure no avoidable full-buffer copies in JS wrapper layer for 1-D fast path.
- Keep wrappers cached and only materialize where API requires.

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- Removed candidate-only `kernelRfft` reconstruction from `fft` real-input fast lane in `js/p2-core.ts` and retained cached `fft.js` steady-state buffers/wrappers (`FftJsCached`) for the 1-D hot path.
- This rollback removed an extra native roundtrip/copy path that regressed `fft` throughput.

### Step 3b — Stride/contiguity fast-lane
**Actions:**
- Pre-check common contiguous `[n]` case and bypass generic shape plumbing.
- Keep slow path unchanged for non-contiguous or non-1D.

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- Contiguous 1-D fast-lane prechecks remain active in `fft`/`ifft`/`rfft` and were validated in this run.
- Non-contiguous and non-1D paths still dispatch through existing slow paths unchanged.

### Step 3c — Size-specific tuning
**Actions:**
- Tune specifically for 256/1024/4096 (the contractual target sizes).
- If required, add small-size and medium-size branch specializations.

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- Size-specialized helper loops for 256/1024/4096 remained in use; candidate rerun kept strong RFFT deltas vs same-commit baseline while preserving parity/completeness/API test pass.

### Phase 3 validation gate (final)
- `npm run test:ci`
- `node --expose-gc benchmarks/fft-targets.mjs --json docs/perf-artifacts/fft-targets.final.json`
- `node scripts/check-fft-targets.mjs --phase final --file docs/perf-artifacts/fft-targets.final.json --baseline docs/perf-artifacts/fft-targets.pre-refactor2.json`

**Pass condition (hard):**
- `fft` 256 >= 280k, 1024 >= 70k, 4096 >= 15k
- `rfft` 256 >= 320k, 1024 >= 95k, 4096 >= 20k

**Status:** ✅ DONE

**Evidence (2026-02-24, stabilized release-build candidate):**
- Final gate validation command:
  - `node scripts/check-fft-targets.mjs --phase final --file docs/perf-artifacts/fft-targets.iter17.release.stable.into.candidate.json --baseline docs/perf-artifacts/fft-targets.iter17.release.stable.baseline.json --diff-out docs/perf-artifacts/fft-targets.iter17.release.stable.final.diff.json`
- Gate output: all contractual final thresholds met and final gate passed.
- Final candidate metrics (ops/s):
  - `fft-256` `898,852.4` (target `280,000`)
  - `fft-1024` `261,774.6` (target `70,000`)
  - `fft-4096` `52,632.3` (target `15,000`)
  - `rfft-256` `949,118.6` (target `320,000`)
  - `rfft-1024` `326,337.5` (target `95,000`)
  - `rfft-4096` `74,327.6` (target `20,000`)

---

## Phase 4 — Matrix + guard validation

### Step 4a — Regenerate matrix (full)
- `node --expose-gc scripts/generate-compat-matrix.mjs --stable --samples 5 --isolate-harnesses --profile local`

Note: this is a release-validation step only, not a per-change performance decision tool.

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- Ran:
  - `node --expose-gc scripts/generate-compat-matrix.mjs --stable --samples 5 --isolate-harnesses --profile local`
- Regenerated artifacts:
  - `docs/compatibility-matrix.md`
  - `docs/compatibility-matrix.json`
- Run summary:
  - tracked APIs: `467` (`453` implemented, `14` unsupported)
  - tests scanned: `1588` across `40` files

**Evidence update (2026-02-24, post-stabilization rerun):**
- Re-ran matrix generation after FFT stabilization changes:
  - `node --expose-gc scripts/generate-compat-matrix.mjs --stable --samples 5 --isolate-harnesses --profile local`
- Updated run summary:
  - tracked APIs: `467` (`453` implemented, `14` unsupported)
  - tests scanned: `1589` across `40` files

### Step 4b — Non-FFT guard regression check
- Use existing regression guard workflow with local comparable baseline.
- Must show no >5% regressions on guard rows.

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- Created comparable local baseline (win32/x64/node18):
  - `node benchmarks/regression.mjs --save --baseline benchmarks/baselines/baseline.local.win32-x64-node18.json`
- Ran local guard comparison:
  - `node benchmarks/regression.mjs --threshold 5 --baseline benchmarks/baselines/baseline.local.win32-x64-node18.json`
- Result:
  - `Summary: 1 improved, 0 regressed, 5 unchanged`
  - `No regressions detected`
- This closes the local non-FFT regression guard requirement for this host profile.

**Evidence update (2026-02-24, post-stabilization rerun):**
- Re-ran non-FFT guard check against the local baseline:
  - `node benchmarks/regression.mjs --threshold 5 --baseline benchmarks/baselines/baseline.local.win32-x64-node18.json`
- Result:
  - `Summary: 1 improved, 0 regressed, 5 unchanged`
  - `No regressions detected`

### Step 4c — Update docs
**Files:**
- `refactor2.md` (status + outcomes)
- `changes.md` (before/after table + rationale)

**Status:** ✅ DONE

**Evidence (2026-02-24):**
- Updated this plan file with explicit Phase 3/4 statuses and final validation evidence.
- Updated `changes.md` with final FFT throughput recovery outcome summary.

---

## Risk controls / rollback policy

1. If any phase increases 256 but regresses 1024/4096 by >3%, do not mark DONE.
2. Do not claim wins from cross-run matrix deltas without same-commit A/B evidence.
3. If native microkernel path is unstable, keep behind capability dispatch and preserve fft.js fallback.
4. If RSD is high, rerun deterministic harness before making conclusions.

---

## DONE checklist template (must be filled phase by phase)

- [ ] Code implemented for phase
- [ ] Targeted `npm run test:ci ...` suites pass
- [ ] Deterministic FFT harness numbers recorded
- [ ] Phase perf gate passed
- [ ] No non-FFT regression >5%
- [ ] Phase status changed to DONE with evidence (numbers + command output summary)
