# Validation Dependency Map

This document describes how ndarx parity and compatibility artifacts are connected, and what depends on what.

## Primary Artifacts

- `tests/crossval/generate_crossval.py`
  - Generates NumPy-backed fixtures in `tests/crossval/fixtures.json`.
  - Hard dependency: Python + NumPy (>= 2.1).
- `tests/crossval/fixtures.json`
  - Data contract used by `tests/crossval/crossval.test.ts`.
  - Contains concrete inputs + expected outputs serialized from NumPy.
- `tests/crossval/crossval.test.ts`
  - Runtime parity executor for ndarx vs NumPy fixtures.
  - Uses `runCase()` dispatch by fixture `group`/`op`.
  - Includes a feature-sweep pass that runs one representative parity case per mapped operation.
- `scripts/generate-compat-matrix.mjs`
  - Generates:
    - `docs/compatibility-matrix.json` (machine-readable source of truth)
    - `docs/compatibility-matrix.md` (human-readable report)
  - Pulls API/test/benchmark information and status metadata.
- `docs/compatibility-matrix.json`
  - Canonical feature inventory (`entries[]`, status, category, notes).
  - Input for audits and downstream coverage checks.
- `docs/compatibility-matrix.md`
  - Rendered output for humans.
  - Auto-generated; only the manual-notes block should be edited by hand.

## Dependency Graph

1. Source implementation (`js/*.ts`, Rust crates) defines actual behavior.
2. `tests/crossval/generate_crossval.py` runs NumPy and produces `tests/crossval/fixtures.json`.
3. `tests/crossval/crossval.test.ts` consumes `tests/crossval/fixtures.json` and validates ndarx outputs.
4. `scripts/generate-compat-matrix.mjs` generates `docs/compatibility-matrix.json` and `docs/compatibility-matrix.md`.
5. Humans and CI consume:
   - `npm run test:crossval` for numerical parity checks.
   - `node scripts/generate-compat-matrix.mjs ...` for feature/benchmark status reporting.

## What Depends on What

- If ndarx behavior changes:
  - Crossval tests may fail until code is fixed or fixtures are intentionally regenerated.
- If NumPy reference behavior coverage changes:
  - Update `tests/crossval/generate_crossval.py`, regenerate `tests/crossval/fixtures.json`, then rerun crossval tests.
- If feature inventory/status changes:
  - Regenerate matrix outputs via `scripts/generate-compat-matrix.mjs`.
- If matrix structure (`entries` schema) changes:
  - Any test/tool reading `docs/compatibility-matrix.json` must be updated.
- If fixture `group`/`op` names change:
  - `runCase()` dispatch in `tests/crossval/crossval.test.ts` must be updated in lockstep.

## Execution Order For Reliable Updates

1. Update implementation.
2. Update/extend crossval generator cases if new parity coverage is needed.
3. Regenerate crossval fixtures (`python tests/crossval/generate_crossval.py`).
4. Run parity tests (`npm run test:crossval`).
5. Regenerate compatibility matrix (`node scripts/generate-compat-matrix.mjs --quiet --python-bin python`).
6. Commit generated outputs together with code/test changes.

## Environment Dependencies

- Crossval fixture generation:
  - `python` executable available
  - NumPy installed in that interpreter
- JS/TS parity execution:
  - Node + npm dependencies installed
  - ndarx build artifacts available for the current platform
- Matrix generation:
  - Node runtime
  - optional Python runtime for benchmark baselines

## Failure Modes To Expect

- `ModuleNotFoundError: No module named 'numpy'`
  - Fixture generation cannot run; parity fixtures will be stale.
- Feature exists in matrix but missing crossval fixture op
  - Feature-sweep/coverage checks should fail until fixture coverage is added.
- Changed op semantics without fixture regen
  - Crossval tests fail due to expected-value drift.
