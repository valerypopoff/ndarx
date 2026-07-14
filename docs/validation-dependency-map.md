# Validation Dependency Map

This document describes how ndarx compatibility evidence and generated inventory artifacts are connected. Read [`PRODUCT.md`](../PRODUCT.md) for the support vocabulary and product boundary. Generated totals are not parity evidence.

## Primary Artifacts

- `tests/crossval/generate_crossval.py`
  - Generates NumPy-backed fixtures in `tests/crossval/fixtures.json`.
  - Hard dependency: Python + the pinned NumPy 2.2.6 reference environment.
- `tests/crossval/fixtures.json`
  - Data contract used by `tests/crossval/crossval.test.ts`.
  - Contains concrete inputs + expected outputs serialized from NumPy.
  - Each record supports only the behavior it directly exercises.
- `tests/crossval/crossval.test.ts`
  - Runtime parity executor for ndarx vs NumPy fixtures.
  - Uses `runCase()` dispatch by fixture `group`/`op`.
  - Includes a feature-sweep pass for mapped operations; one representative case is not proof of all arguments, dtypes, layouts, errors, or backends.
- `scripts/generate-compat-matrix.mjs`
  - Generates:
    - `docs/compatibility-matrix.json` (machine-readable generated inventory)
    - `docs/compatibility-matrix.md` (human-readable report)
  - Pulls API/test/benchmark information and status metadata.
- `docs/compatibility-matrix.json`
  - Generated feature inventory (`entries[]`, status, category, notes).
  - Input for audits and downstream coverage checks, not a product support contract.
- `docs/compatibility-matrix.md`
  - Rendered output for humans.
  - Auto-generated; only the manual-notes block should be edited by hand.

## Dependency Graph

1. [`PRODUCT.md`](../PRODUCT.md) defines the support language and intended product boundary.
2. Source implementation (`js/*.ts`, Rust crates) defines actual behavior.
3. `tests/crossval/generate_crossval.py` runs NumPy 2.2.6 and produces `tests/crossval/fixtures.json`.
4. `tests/crossval/crossval.test.ts` consumes `tests/crossval/fixtures.json` and validates selected ndarx outputs.
5. `scripts/generate-compat-matrix.mjs` generates `docs/compatibility-matrix.json` and `docs/compatibility-matrix.md`.
6. Humans and CI consume:
   - `npm run test:crossval` for numerical parity checks.
   - `node scripts/generate-compat-matrix.mjs ...` for feature/benchmark status reporting.

## What Depends on What

- If ndarx behavior changes:
  - Crossval tests may fail until code is fixed or fixtures are intentionally regenerated.
- If NumPy reference behavior coverage changes:
  - Update `tests/crossval/generate_crossval.py`, regenerate `tests/crossval/fixtures.json`, then rerun crossval tests.
- If the NumPy reference version changes:
  - Make an explicit compatibility decision, update `PRODUCT.md` and this document, regenerate all affected fixtures, and review behavioral diffs before accepting them.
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
5. Regenerate the inventory-only compatibility matrix (`npm run compat:matrix`).
6. Commit generated outputs together with code/test changes.

Regenerating the matrix does not promote an entry to `parity-tested`. That status requires the per-API evidence described in [`PRODUCT.md`](../PRODUCT.md) and planned in [`ROADMAP.md`](../ROADMAP.md) Phase 4.
Run `npm run compat:matrix:bench` only for a deliberate benchmark refresh after installing the
isolated comparison dependencies; routine code and evidence updates must not silently replace the
committed measurement tables.

## Environment Dependencies

- Crossval fixture generation:
  - `python` executable available
  - NumPy 2.2.6 installed in that interpreter
- JS/TS parity execution:
  - Node + npm dependencies installed
  - ndarx build artifacts available for the current platform
- Matrix generation:
  - Node runtime
  - optional Python runtime for benchmark baselines

## Failure Modes To Expect

- `ModuleNotFoundError: No module named 'numpy'`
  - Fixture generation cannot run; parity fixtures will be stale.
- Feature exists in matrix but has no mapped compatibility evidence
  - Keep it at `exists`, `supported subset`, `stub`, or `unsupported`; do not infer parity from an export or global test count.
- Changed op semantics without fixture regen
  - Crossval tests fail due to expected-value drift.
