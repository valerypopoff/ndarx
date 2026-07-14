# ndarx Recovery Roadmap

Last reviewed: 2026-07-14

This is the current execution view of the recovery program. [PRODUCT.md](PRODUCT.md) owns the product and support contract. [plan.md](plan.md) contains the detailed audit, rationale, and full recovery plan. [docs/development.md](docs/development.md) and [docs/releasing.md](docs/releasing.md) own the reproducible build and distribution procedures. [changes.md](changes.md) is historical and should not be used as the current roadmap.

## Current focus

| Phase | Status | Outcome |
|---|---|---|
| 0. Product truth reset | Complete | Narrow `v0.1` contract, Node-only Wasm decision, NumPy 2.2.6 reference, honest README, and current roadmap |
| 1. Sound storage and scalar semantics | Implemented locally; detector CI pending | Byte-only pooling, guarded shared storage, checked arithmetic, explicit dtype deferrals, focused safety tests, and bounded fuzzing |
| 2. Reproducible engineering baseline | Implemented locally; hosted CI pending | Pinned Rust/dependency resolution, clean builds, Node/platform matrix, feature checks, and isolated legacy benchmark dependencies |
| 3. Deterministic package assembly | Implemented locally; tagged CI pending | One seven-target contract, minimal root tarball, explicit Node Wasm fallback, packed-consumer smokes, and one publish path |
| 4. Evidence-backed compatibility | Initial Tier-1 contract complete | 53 machine-validated records with direct evidence; the 467-name generated artifact remains an analogue inventory only |
| 5. Architecture and public type consolidation | Public-identity tranche complete | Public results use the active backend at every size and native/Wasm facade suites agree; long-tail modularization and type/error cleanup remain |
| 6. Conformance, memory, and documentation | Active | Canonical docs, hostile-shape/aliasing/view tests, link checks, executable examples, safety CI, and packed-consumer checks are in place; broader matrices remain |
| 7. Honest performance and alpha | Governance ready; evidence pending | Fail-closed comparison tooling and report-only observations exist, but there is no protected baseline, alpha artifact, or canary use yet |

The implementation is substantially healthier, but publication remains blocked
until hosted detector/platform workflows pass, Tier-1 evidence covers the
promised dtype/argument matrix, reviewed performance baselines exist, and real
canary users complete the workflow.

## Phase 0 - Product truth reset

Delivered:

- the product is dense CPU numerical arrays for Node.js, not a complete NumPy implementation;
- the initial Tier-1 dtype and operation families are defined in `PRODUCT.md`;
- Wasm is a Node.js fallback, not a browser target;
- NumPy 2.2.6 is the pinned reference for the existing fixture oracle;
- broad prototype exports and the generated matrix are no longer presented as parity guarantees;
- new API breadth and speculative tuning are frozen; and
- unfinished safety, reproducibility, packaging, compatibility, architecture, conformance, and performance work is represented here rather than in the removed historical tuning/refactor plans.

## Phase 1 - Sound storage and scalar semantics

Delivered in this recovery pass:

- cross-type `Vec::from_raw_parts` ownership transfers were replaced by a byte-only pool and typed-copy boundary;
- native views share `Arc<SharedBuffer>` storage guarded by `Mutex<Vec<u8>>`, with snapshot-before-write semantics for aliasing operations;
- JavaScript TypedArray inputs and outputs use explicit copy boundaries rather than persistent raw aliases;
- shape products, strides, offsets, capacities, and byte sizes use checked helpers and a temporary 1 GiB logical-array limit;
- random and FFT staging allocations reject hostile sizes before JS or Rust allocation, and raw/indexed views derive trusted contiguity flags;
- public hostile-shape, storage/view, Miri-compatible, sanitizer, and bounded fuzz targets exist; and
- complex and 64-bit integer behavior is explicitly outside Tier-1 rather than silently advertised as complete.

Remaining proof: run the pinned Miri, AddressSanitizer, and fuzz jobs in hosted
CI, review their artifacts, and continue replacing trusted infallible scratch
allocations where workload evidence shows memory pressure.

Exit: storage is sound by construction and the invariant is documented beside focused tests.

## Phase 2 - Reproducible engineering baseline

Delivered in this recovery pass:

- Rust 1.95.0 and Cargo resolution are pinned, and release-affecting Rust commands use `--locked`;
- generated TypeScript output is cleaned before compilation and tracked build debris/local configuration was removed;
- format, production Clippy, core tests, workspace/default/scalar/faer checks, native facade tests, and forced-Wasm facade tests pass locally;
- CI declares Node 22/24 on Linux, Node 24 on Windows/macOS, and a fresh full Wasm-facade job;
- compatibility generation builds its required artifacts and validates evidence, drift, links, and the executable example; and
- the root npm tree audits clean while unmaintained comparison-only packages are isolated under `benchmarks/` with their risk documented.

Remaining proof: let the full hosted matrix run from a clean checkout and
review RustSec output and platform-specific failures before calling the exit
criterion complete.

Exit: every required command passes from a clean clone without relying on ignored local artifacts.

## Phase 3 - Deterministic package assembly

The current package contract and release procedure are documented in [`docs/releasing.md`](docs/releasing.md). Publication stays blocked by the release gates below even though deterministic assembly can now be exercised independently.

Deliverables:

- generate loader names, optional dependencies, and platform manifests from one convention;
- place each native binary only in its matching platform package;
- explicitly ship and test the Node.js Wasm fallback, or remove the fallback promise;
- define a minimal root-package file contract and include license and package metadata;
- make build, assemble, verify, and publish separate explicit steps;
- enforce matching npm, Cargo, platform-package, and git-tag versions; and
- install the packed tarballs into empty Node 22 and 24 consumers.

Exit: CI publishes the same artifacts it tested, with every runtime file present exactly once.

All assembly steps and consumer smokes above are implemented. The remaining
gate is a real tagged workflow across all seven native targets plus Node
22/24, followed by inspection of the exact artifacts before publication.

## Phase 4 - Evidence-backed compatibility

Delivered in this recovery pass:

- `docs/tier1-compatibility.json` defines 53 scoped records: 43 `parity-tested`, four `supported subset`, two `intentional analogue`, and four `exists`;
- records map arguments, dtypes, layouts, errors, backends, deviations, direct tests, and NumPy fixture identifiers where parity is claimed;
- schema validation and negative tests reject parity claims without suitable direct evidence;
- CI validates the manifest and the generated-inventory drift; and
- misleading memory-mapping, DLPack, datetime, file-format, Array API, introspection, and related rows were downgraded in the broad inventory.

Remaining work: expand direct evidence across every promised Tier-1 dtype and
argument/layout combination. The broad 467-name document is deliberately not a
completion metric.

Exit: every compatibility claim can be traced to behavioral evidence.

## Phase 5 - Architecture and public type consolidation

Delivered in this recovery pass:

- public array-producing calls return the selected native or Wasm `NdArray` regardless of size, dtype, or former Lite threshold;
- `NdArrayLite` is quarantined to internal/legacy deep imports and cannot leak from public factories or fast paths;
- metadata is frozen and cached, value exports are detached snapshots, and bounds behavior has a public contract;
- public test imports exercise the TypeScript facade in native and forced-Wasm modes;
- Wasm view adapters delegate transpose/swap/move/broadcast semantics to the Rust core, and safe facade fallbacks cover currently missing Wasm kernels; and
- important array factory and helper seams now use `INdArray` instead of `any`.

Remaining work: split the long-tail `p2-core.ts` surface, complete raw adapter
method parity, centralize the remaining promotion rules, replace residual
boundary `any` types, and define a stable error taxonomy.

Exit: backend thresholds cannot change observable array identity or supported behavior.

## Phase 6 - Conformance, memory, and documentation

Delivered so far:

- focused tests cover empty/scalar arrays, metadata/bounds, shared and negative-stride views, overlap and `out=`, NaN cases, hostile arithmetic, and selected broadcasting/layout cases;
- the full public suite runs through both native and forced-Wasm facades;
- bounded fuzzing and clean tarball consumers exercise memory-risk and distribution boundaries;
- focused getting-started, architecture, development, testing, compatibility, benchmarking, storage, and release documents now own current behavior; and
- CI checks local links, runs the preprocessing example through both backends, validates generated inventory freshness, and enforces compatibility evidence.

Remaining work: systematic dtype-by-layout-by-axis matrices, broader randomized
NumPy differential tests, long-running bounded-memory loops, stale version/count
checks, and a generated API reference.

Exit: a contributor can identify the owning implementation and a new user can complete the Tier-1 workflow from current documentation.

## Phase 7 - Honest performance and alpha release

Governance groundwork is in place: invalid Phase-0 CI gates and fabricated/incomparable baselines are quarantined, regression scripts fail closed, legacy competitor dependencies are isolated, and the scheduled workflow is explicitly report-only. There is still no protected baseline, so Phase 7 is not complete.

Deliverables:

- rebuild native and Wasm baselines for comparable environments;
- fail when protected baselines are absent or incomparable;
- record compiler, CPU, target features, Node version, backend, and measurement policy;
- benchmark workload families rather than exact benchmark literals;
- optimize non-contiguous materialization, casting, allocating ufuncs, sorting, matmul, and temporary memory only after correctness gates hold; and
- release `0.1.0-alpha.1` to at least two canary users.

Exit: installation, Tier-1 behavior, memory use, and performance are reproducible in real Node.js preprocessing work.

## Release gates

No npm release may be called alpha-ready while any of these are true:

- known Rust storage or aliasing soundness issues remain;
- required checks fail on the pinned toolchain;
- packed artifacts have not passed clean-consumer tests;
- broad inventory counts are used as a parity percentage;
- native, Wasm, and small-array paths differ observably inside Tier-1; or
- the user and developer documentation describes an aspirational state as current behavior.
