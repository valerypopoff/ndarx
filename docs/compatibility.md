# Compatibility contract

Last reviewed: 2026-07-14

ndarx has two compatibility views with different purposes:

1. [`tier1-compatibility.json`](tier1-compatibility.json) is the release-facing, evidence-backed contract for the narrow operation families defined in [`PRODUCT.md`](../PRODUCT.md). Only a `parity-tested` record in this manifest may be described as NumPy-compatible, and only within its declared arguments, dtypes, layouts, errors, backends, and deviations.
2. [`compatibility-matrix.md`](compatibility-matrix.md) is a generated broad inventory of NumPy names and related ndarx exports. Its `analogue exists` count is a namespace inventory, not a compatibility percentage.

The Tier-1 contract takes precedence whenever the two views appear to disagree.

## Current Tier-1 milestone

The initial manifest contains 53 operation records:

| Status | Count | What the count establishes |
|---|---:|---|
| `parity-tested` | 43 | The record's narrow scope is backed by checked-in NumPy 2.2.6 fixtures and both native and forced-Wasm test paths. |
| `supported subset` | 4 | Direct ndarx behavior tests exist, but mapped NumPy fixture evidence or full option coverage is incomplete. |
| `intentional analogue` | 2 | A JavaScript/Node-specific API serves a similar purpose with deliberately different semantics. |
| `exists` | 4 | The export or a narrow local behavior exists without a NumPy parity promise. |
| `stub` | 0 | No Tier-1 operation is currently represented only by a placeholder. |
| `unsupported` | 0 | Out-of-scope broad APIs are documented below rather than counted as Tier-1 operations. |

This is an evidence milestone, not the completed `v0.1` dtype and option matrix. Most parity records currently cover float64 C-contiguous cases. The manifest deliberately exposes those limits instead of promoting a passing example into a whole-API claim.

## Status vocabulary

The validator accepts exactly the six statuses from the product contract:

| Status | Meaning |
|---|---|
| `exists` | A related ndarx export exists; no parity promise. |
| `supported subset` | Documented arguments or behaviors are intentionally narrower. |
| `parity-tested` | The declared scope has direct NumPy fixture and backend evidence. |
| `intentional analogue` | Similar purpose with deliberately different semantics or format. |
| `stub` | Placeholder or diagnostic surface; not an implementation. |
| `unsupported` | Outside the current contract. |

Do not use `implemented` as a Tier-1 status. It does not say which arguments, dtypes, layouts, errors, or backends were tested.

## Evidence model

Every manifest record identifies:

- its public ndarx API and corresponding NumPy surface;
- the supported scope, arguments, dtypes, layouts, errors, and execution backends;
- known deviations;
- concrete test files plus source markers that prove the referenced tests still exist; and
- the backends on which that evidence is expected to run.

Every `parity-tested` record additionally maps to:

- concrete IDs in [`tests/crossval/fixtures.json`](../tests/crossval/fixtures.json);
- the fixture groups and operation dispatch keys those IDs must belong to;
- the dynamic fixture runner in [`tests/crossval/crossval.test.ts`](../tests/crossval/crossval.test.ts); and
- both the native and forced-Wasm runners declared at the top of the manifest.

The fixture metadata pins NumPy 2.2.6 as the current oracle. That version applies to the checked scope only; it is not a claim of whole-library NumPy 2.2.6 compatibility.

## Validation

Run the manifest validator directly:

```bash
node scripts/validate-tier1-compatibility.mjs
```

Run its negative-path tests in one-shot mode:

```bash
npx vitest run tests/spec/tier1-compatibility-manifest.test.ts
```

CI runs the validator in the compatibility job before checking the generated broad inventory and compatibility drift.

When only broad-inventory statuses or notes change, regenerate without remeasuring benchmarks:

```bash
node scripts/generate-compat-matrix.mjs --inventory-only
```

Run the generator without `--inventory-only` only when intentionally refreshing the benchmark snapshot. Benchmark commands must remain non-interactive as required by the repository agent instructions.

Validation fails when:

- an operation uses a status outside the six-value vocabulary;
- an API is declared more than once;
- the initial manifest leaves the 40–60 operation range;
- a referenced evidence file or test marker does not exist;
- a fixture ID, group, or operation key is missing or mismatched;
- a fixture file uses a different NumPy version from the manifest; or
- a `parity-tested` record lacks NumPy fixtures or native/Wasm backend evidence.

Validation proves that evidence links are structurally live. It does not infer semantic parity from test names, global test counts, or export presence; reviewers must still judge whether the declared scope matches the assertions and fixtures.

## Updating compatibility evidence

When behavior changes:

1. Update or add the relevant native/Wasm behavior test.
2. Generate or review NumPy fixtures when making a parity claim.
3. Narrowly update the corresponding manifest record, including deviations and supported errors.
4. Run the validator and focused tests.
5. Run the full native and forced-Wasm suites when the change affects shared semantics.
6. Update this document and other owning developer documentation in the same change.

Promote a record to `parity-tested` only when its fixture IDs exercise the exact scope stated in the record. Conversely, downgrade a record immediately when an implementation, backend, or fixture no longer establishes that scope.

## Explicitly non-compatible broad surfaces

The generated broad inventory now records the following honestly:

- `fromfile` is unsupported; `fromstring` is not file I/O.
- `datetime64` and `timedelta64` are unsupported dtypes. JS Date helpers are separate analogues.
- `save`, `load`, `savez*`, `loadz`, and `NpzFile` use private ndarx JSON/gzip formats and are not `.npy`/`.npz` interchange.
- `memmap` is a throwing stub and memory mapping is outside `v0.1`.
- `to_dlpack` and `from_dlpack` copy through a private JavaScript object and are not DLPack.
- `array_api` is a metadata placeholder; ndarx has not established Array API conformance.
- `info`, `source`, and `lookfor` are placeholders rather than NumPy introspection implementations.

These names may remain exported while pre-alpha cleanup is underway. Export presence must not be converted into a compatibility claim.
