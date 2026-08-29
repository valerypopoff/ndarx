# Critical findings (pre-recovery snapshot)

> **Execution status (2026-07-14):** This document preserves the audit that initiated the
> recovery work. The findings below describe the checkout before that work and are not current
> release blockers. The implemented product contract and remaining gates now live in
> [`PRODUCT.md`](PRODUCT.md), [`ROADMAP.md`](ROADMAP.md), and the canonical documents under
> [`docs/`](docs/).

> **Status reconciliation (2026-08-03):** `DONE` means the recovery work is implemented in
> this checkout and has its documented local evidence; `DONE locally` explicitly excludes hosted,
> registry, and external-user proof. `PARTIAL` means a meaningful subset exists but local
> acceptance work or external evidence remains. `OPEN` is deliberately not completed. `BLOCKED`
> means work must not start until its named dependency is complete. The current
> detailed source of truth for remaining implementation work is the
> [remaining-work map](#remaining-work-implementation-map); [`ROADMAP.md`](ROADMAP.md) is the
> synchronized milestone/release summary. The findings and phase estimates before that map are
> historical.

> **Local reassessment (2026-08-05):** completed local claims were rechecked against their
> source seams, generated package declarations, native and forced-Wasm suites, retained-package
> consumers, manifests, and current dependency audits. The remaining `PARTIAL`/`OPEN` statuses
> continue to require the external evidence named in their exit criteria.

> **Latest verified completion (2026-08-06):** **DONE** for the current cleanup slice:
> the loader capability projection and optional-capability behavior, intrinsic Arrow callback
> binding, `searchsorted` forwarding, optional FFT/fallback guards, indexing-domain extraction,
> construction/grid `p2-array` extraction, elementwise/logical/bitwise `p2-ufunc` extraction,
> statistics/reduction `p2-stats` extraction, FFT-domain extraction, linalg/einsum-domain extraction,
> I/O-domain extraction, random-domain extraction, compatibility namespace preservation, generated
> package freshness verification, and cross-backend coordinate mode/order validation are
> implemented and covered by native and forced-Wasm validation. The remaining raw per-export casts and broader
> `p2-core.ts` ownership split remain intentionally open under R3.3/R3.4.

> **Fresh reassessment (2026-08-06):** **DONE locally** for the linalg/einsum and I/O extraction
> follow-up:
> the `p2Linalg` entrypoint identity, compatibility-barrel identity, private eigenvalue-fallback
> isolation, the `p2Io` entrypoint identity, generated declarations, documentation links, and
> native/forced-Wasm behavior were rechecked. A follow-up audit also tightened I/O archive
> own-key handling and malformed-envelope rejection without changing the ordinary result shape;
> the remaining `PARTIAL`/`OPEN` items below are unchanged and still require their stated external
> evidence.

> **Fresh reassessment (2026-08-06):** **DONE locally** for the first miscellaneous domain-owner
> slice: `p2-misc.ts` now owns flat iteration, `nditer`/`ndindex`/`ndenumerate`/`nested_iters`,
> broadcast shape/iterator helpers, `i0`, buffer-size controls, and `show_runtime`; `p2-core.ts`
> re-exports the moved identities and `p2-misc-compat.ts` preserves the complete experimental
> namespace for deferred helpers. The shared `i0Scalar` approximation is private to
> `p2-misc-internal.ts`. Direct-domain, barrel-identity, experimental-entrypoint,
> native, forced-Wasm, TypeScript, and documentation-link validation passed. Remaining array,
> miscellaneous, and long-tail helpers stay OPEN until separately characterized.

> **Latest verified completion (2026-08-26):** **DONE locally** for the next R3.3 sorting and
> stacking/composition sub-slices. `p2-stats.ts` owns the existing experimental flattened
> `partition`, `argpartition`, and `lexsort` helpers alongside `sortComplex`; `p2-stack.ts` owns
> `block`, `dstack`, `columnStack`, `rowStack`, `vsplit`, `hsplit`, `dsplit`, and `unstack`.
> `p2-core.ts` preserves every deep-import identity, while `p2Misc` re-exports those functions
> directly from their focused owners without gaining a new namespace or member. Direct-domain
> behavior, p2Stats/p2Misc identity, generated ESM/CommonJS package loading, native and
> forced-Wasm suites, API/type/adapter checks, and documentation-link validation passed. The
> unrelated miscellaneous and long-tail helpers remain OPEN.
> A final cleanup review centralized the stacking owner's active-backend casts, removed duplicated
> split dispatch, and hardened flattened sorting `kth` and special-number handling without widening
> the experimental namespace.

> **Plan integrity reassessment (2026-08-26):** completed recovery, contract, storage,
> packaging, adapter, and characterized domain-owner claims were traced to their current source
> owners and validation seams. R4.1 remains **DONE locally** with 170 manifest-selected fixtures.
> R5.1-A was **PARTIAL** at that reassessment. It is now **DONE locally**: Wasm and memory consume
> the same retained archive record as comparison, all three use the shared fail-closed eligibility
> policy, and focused retained-runner boundary tests cover argument ownership, realpath isolation,
> dispatch, and immutable archives. R5.1-B remains blocked by the explicitly named controlled-host
> and reviewed-baseline evidence. R1/R2 are also explicitly coupled below: the
> `0.1.0-alpha.1` candidate commit must exist before final hosted proof, and the exact
> canary-tested archive manifest must be promoted to publication without a second build.

### Critical-findings reconciliation

1. **DONE locally:** storage now uses layout-preserving owned storage plus guarded shared views;
   the soundness model and focused tests are documented in
   [`docs/storage-invariants.md`](docs/storage-invariants.md) and
   [`docs/testing.md`](docs/testing.md). Hosted detector acceptance remains an alpha gate.
2. **DONE as a product decision:** complex and 64-bit scalar arithmetic are explicitly outside
   the Tier-1 alpha contract rather than being presented as complete support.
3. **DONE:** the old percentage claim is replaced by the evidence-backed Tier-1 manifest and
   compatibility statuses.
4. **PARTIAL:** the supported root has one facade and an experimental boundary, but the large
   experimental `p2-core.ts` and some ownership consolidation are intentionally deferred.
5. **PARTIAL:** toolchain, locks, CI, format, lint, audit, and feature checks are implemented;
   a clean immutable hosted candidate is still required.
6. **PARTIAL:** deterministic package/release machinery and clean-consumer smoke tests are
   implemented, but no alpha package has been published.
7. **PARTIAL:** fail-closed functional regression tooling and operation-aligned reports exist;
   controlled, immutable-candidate performance baselines and the selected production matmul
   backend remain open.
8. **DONE locally:** canonical focused documentation, generated reference, examples, and link
   checks replaced the former historical-documentation ownership model.

## 1. Rust storage has genuine undefined-behavior risk

This is the first release blocker.

In [pool.rs](crates/core/src/pool.rs), pooled allocations repeatedly transfer ownership between `Vec<u8>` and `Vec<T>` using `Vec::from_raw_parts`.

A `Vec<u8>` allocation uses alignment 1, while `Vec<f64>` expects alignment 8. Even when the returned pointer happens to be suitably aligned, deallocating it through a `Vec` with a different allocation layout violates the allocator contract. Reverse conversions have the same problem. Capacity calculations can also change the expected allocation size.

Separately, [ndarray.rs](crates/core/src/ndarray.rs) stores owned data as `Arc<Vec<u8>>`, casts shared storage into mutable bytes, and exposes a public immutable buffer handle alongside safe mutation methods. Safe code can hold an immutable slice from `buffer()` and then call `set_item_scalar()`, producing overlapping immutable and mutable Rust references. Shared views make that easier to trigger.

“Node is single-threaded” does not make violated Rust aliasing rules sound.

Required remediation:

- Remove all cross-type `Vec::from_raw_parts` ownership transfers.
- Use typed storage or an aligned allocation abstraction that records and reuses its original `Layout`.
- Stop producing `&mut [u8]` from shared `Arc<Vec<u8>>`.
- Introduce guarded shared storage or an audited raw-pointer model that never manufactures conflicting Rust references.
- Temporarily copy across JS zero-copy boundaries if necessary.
- Document whether arrays are `Send`/`Sync`, how views share mutations, and how JS typed-array aliases behave.
- Add Miri-compatible core tests, Linux sanitizer jobs, fuzz targets and shape-overflow tests.

Exit criterion: no raw allocation-layout mismatches, no safe API capable of creating overlapping Rust references, and a written soundness invariant reviewed alongside tests.

## 2. Complex dtype support is largely storage-only

The public story advertises all 14 dtypes, but complex arithmetic currently loses the imaginary component.

[codec.rs](crates/core/src/codec.rs) decodes complex values through their real lane and writes an imaginary lane of zero. Corresponding ufunc and item paths follow the same real-only representation.

For `v0.1`, choose one of two honest options:

- Fully design complex scalars, promotion, ufuncs, reductions, FFT/linalg output and JS representation; or
- Mark complex dtypes experimental/storage-only and exclude them from Tier-1 compatibility.

I recommend the second until the real-number core is stable. Similarly, `int64`/`uint64` need an explicit BigInt or loss-of-precision contract because JavaScript `Number` cannot exactly represent the full range.

## 3. “97% NumPy compatible” is not supported by the evidence

The generated matrix reports 453 of 467 APIs as implemented in [compatibility-matrix.md](docs/compatibility-matrix.md). But:

- Statuses are manually assigned.
- “Test coverage” is a global regex count of `it(`/`test(`, not a per-API evidence mapping, in [generate-compat-matrix.mjs](scripts/generate-compat-matrix.mjs).
- Similarity scores are heavily name-based.
- The drift checker detects structural changes and some unsupported tested symbols, but cannot detect falsely labelled implementations: [check-compat-drift.mjs](scripts/check-compat-drift.mjs).

Examples of inflated entries include:

- `fromfile` mapped to `fromstring`.
- `datetime64` mapped to Date/string helpers without a datetime dtype.
- `ndarray.real` mapped to `real_if_close`.
- `memmap` marked implemented even though it always throws.
- `info`, `source`, `lookfor` and Array API namespace stubs marked implemented.
- “DLPack” represented as a copied `{shape, dtype, data}` JS object.
- `save`/`load` and `savez` using private JSON/gzip formats rather than `.npy`/`.npz`.

These implementations are visible in [p2-core.ts](js/p2-core.ts).

The defensible current claim is: “453 entries in a hand-curated NumPy inventory have some ndarx analogue.” It is not 97% semantic compatibility.

## 4. The architecture has too many semantic owners

The same operation may be implemented or dispatched through Rust, N-API, Wasm, `NdArrayLite`, or the JS long-tail layer.

Consequences include:

- Size-dependent runtime array types.
- Native/Wasm/Lite parity risk.
- Backend-specific edge cases hidden behind loose TypeScript types.
- Multiple representations of complex values.
- Unclear view and ownership semantics.
- High maintenance cost for every additional API.

Several public seams use `any`, including `NdArrayLike`, while the loader destructures a very large untyped binding surface. The types therefore do not describe the actual backend or array representation.

The preferred architecture is one stable public JS facade. `NdArrayLite` may remain an internal optimization, but it should not alter public identity or semantics. The Rust core should own Tier-1 numerical semantics; JS-only long-tail functionality should be explicitly modular and experimental.

## 5. CI is not currently reproducible or green

Current stable Rust exposes two problems:

- `cargo fmt --check` fails in `fft.rs`, `ufunc.rs`, and `src/lib.rs`.
- Clippy with denied warnings fails on two Rust 1.95 `manual_is_multiple_of` lints.

There is no pinned Rust toolchain, and `Cargo.lock` is ignored. A stale local lock and a newly resolved lock produce materially different audit results, demonstrating dependency drift.

The compatibility CI job also invokes the generator without first producing `dist/index.js`; the generator explicitly fails when that file is absent. See [ci.yml](.github/workflows/ci.yml).

At the time of this audit, Node `>=18` was promised while CI tested only Node 20.

## 6. npm distribution is presently broken

Package assembly has several independent blockers:

- The generated loader requires unscoped platform packages such as `ndarx-win32-x64-msvc`.
- Root optional dependencies and platform manifests use scoped names such as `@ndarx/win32-x64-msvc`.
- A clean TypeScript build does not generate the native loader required by `dist/index.js`.
- The Wasm directory is ignored, so the advertised fallback is absent from the tarball.
- `napi artifacts` copies binaries into platform directories and the root, while root `files` includes `*.node`, defeating platform splitting.
- Stale `dist/tests`, `dist/benchmarks`, generated declarations and local binaries can enter the package because builds do not clean `dist`.

A clean built tarball was small but unusable because the loader and runtime artifacts were absent. The artifact-heavy checkout produced a 13.56 MB compressed/67.14 MB unpacked tarball containing stale output and multiple native binaries.

The release workflow compounds this:

- It invokes a prepublish path before authenticated publication.
- It attempts platform publication more than once.
- The second platform loop hides failures with `|| true`.
- There is no tag/package/Cargo version consistency check.

See [release.yml](.github/workflows/release.yml) and [package.json](package.json).

## 7. Performance governance gives false confidence

The performance infrastructure is impressive, but its current gates are not dependable:

- `bench:phase0:native` and `bench:phase0:wasm` reference nonexistent baselines.
- Missing or incomparable baselines do not reliably fail protected rows.
- At the time of this audit, the weekly Linux/Node 20 job defaulted to a Windows/Node 18 baseline, skipped comparison, and then recorded the current result.
- Another wrapper reduces regression failures to warnings.
- Documentation claims a strict failing 10% guard that CI does not actually enforce.

Some recorded fast paths also target exact benchmark slice strings such as `"::2"` instead of improving the general indexing engine.

I did not treat the historical performance numbers as current measurements. When baselines are reconstructed, benchmark commands should follow the repository instruction: existing noninteractive npm scripts or explicit `vitest bench --run`, never plain watch-mode `vitest bench`.

## 8. Documentation is extensive but no longer canonical

[documentation.md](docs/documentation.md) is approximately 100 KB of API notes, phase histories, migration advice, architecture and release material accumulated chronologically.

It currently contains:

- Stale test counts.
- Conflicting NumPy target versions.
- Missing document references.
- Incorrect architecture ownership.
- Obsolete release instructions.
- Broken relative links.
- Outdated performance-gate claims.
- A claim that `where` is a reserved JavaScript word, which it is not.

The README says Wasm is portable to any environment, while the loader and `node:fs`/`node:zlib` imports make the current fallback Node-specific. There is also no LICENSE file despite MIT package metadata, no current roadmap, examples, contributing guide, security policy or generated API reference.

# Recommended product direction

For `v0.1`, position ndarx as:

> Dense CPU numerical arrays for Node.js, with familiar NumPy semantics and no Python runtime.

Recommended primary workload: numerical and data preprocessing in Node backends.

Recommended Tier-1 dtypes:

- Boolean.
- 8/16/32-bit signed and unsigned integers.
- `float32` and `float64`.

Initially experimental or unsupported:

- `int64`/`uint64` public scalar round-tripping until the BigInt contract is settled.
- Complex arithmetic.
- Structured/object/string/datetime dtypes.
- Masked arrays.
- Browser support.
- GPU execution.
- Memory mapping.
- DLPack and Array API claims.
- NumPy introspection and long-tail convenience functions.

Prioritize about 40–60 dependable operations covering:

- Construction and TypedArray/Buffer input.
- Shape, strides, views, reshape, transpose and copying.
- Basic, boolean and fancy indexing.
- Arithmetic and comparison ufuncs.
- Reductions and common statistics.
- Concatenate and stack.
- Dot and matmul.
- Explicit dtype promotion and casting.

If NumPy migration remains central, real `.npy`/`.npz` interoperability is more valuable than dozens of shallow compatibility aliases.

# Thorough recovery plan

## Phase 0 — Product truth reset

Estimated: 2–3 days.

- **DONE:** Freeze speculative public-API work; exceptions must complete the alpha contract or a measured performance plan.
- **DONE:** Create [`PRODUCT.md`](PRODUCT.md) with the user, workload, Tier-1 API, supported dtypes, non-goals, and alpha exit criteria.
- **DONE:** Define Wasm as a Node.js fallback, not a browser product.
- **DONE:** Pin NumPy 2.2.6 as the reference-fixture oracle.
- **DONE:** Replace the “97% compatible” positioning with the prototype and direct-evidence status model.
- **DONE:** Confirm the `TUNING.md` and `refactor.md` removals were intentional; the completed structural refactor was retired in commit `c44b333` rather than restored as a current plan.
- **DONE:** Create [`ROADMAP.md`](ROADMAP.md) as the current execution plan instead of embedding phase history in the manual.

Exit: **DONE locally.** The product contract states both the supported direction and what not to build; external approval is a release gate.

## Phase 1 — Sound storage and scalar semantics

Estimated: 1–3 weeks; this has the most uncertainty.

- **DONE — local evidence:** Replace the pool’s cross-type `Vec` ownership conversions with layout-preserving storage ownership.
- **DONE — local evidence:** Redesign shared storage and view mutation around the documented guard/snapshot soundness model.
- **DONE — local evidence:** Copy external JavaScript typed-array input into Rust-owned storage at the native boundary.
- **DONE — local evidence:** Add checked shape, stride, offset, byte-size, and allocation-limit arithmetic.
- **DONE — harnesses and seed corpora:** Add bounded fuzz targets for construction, views, metadata, and numeric-layout operations.
- **DONE — local workflow:** Add Miri-compatible storage/metadata targets plus the pinned Linux AddressSanitizer and rustc UB-check workflow. **OPEN:** immutable-SHA hosted detector results.
- **DONE:** Defer complex and 64-bit scalar arithmetic from Tier-1, with the decision recorded in the product and dtype contracts.
- **DONE — local evidence:** Add aliasing, overlapping-view, immutable-exposure, `out=`, reshape, and external-buffer-lifetime coverage.

Exit: **DONE — local implementation and invariant documentation. OPEN:** a clean hosted Miri/ASan/fuzz campaign remains an alpha release gate.

## Phase 2 — Reproducible green engineering baseline

Estimated: 3–5 days.

- **DONE:** Pin Rust with [`rust-toolchain.toml`](rust-toolchain.toml).
- **DONE:** Track a reviewed `Cargo.lock` for reproducible npm/native builds.
- **DONE — local evidence:** Apply formatting and resolve the then-current Clippy failures; format and denied-warning checks are CI gates.
- **DONE:** Clean generated output before TypeScript and Wasm compilation.
- **DONE:** Keep generated artifacts and local-only configuration out of the tracked source contract.
- **DONE:** Make compatibility CI build the required artifacts before generating or checking the matrix.
- **DONE:** Raise and test the declared Node support policy at Node 22 and 24.
- **DONE:** Add default, scalar, native, Wasm, and optional-feature checks across CI workflows.
- **DONE:** Pin the current Vitest/coverage tooling and isolate benchmark dependencies from production dependency checks.
- **DONE:** Add production npm and RustSec audit workflows.

Exit: **OPEN:** the local reproducible baseline and automation are DONE, but one clean immutable hosted candidate SHA must still provide final evidence.

## Phase 3 — Make package assembly boring and deterministic

Estimated: 4–7 days.

- **DONE:** Choose one platform-package naming convention and generate loader, optional dependencies, and manifests from the same contract.
- **DONE:** Keep target binaries only in their platform packages.
- **DONE:** Explicitly build, package, and verify the Node.js Wasm fallback.
- **DONE:** Define and validate a minimal root-package `files` contract.
- **DONE:** Add `exports`, types, repository/homepage/bugs metadata, and [`LICENSE`](LICENSE).
- **DONE:** Replace implicit prepublish behavior with explicit build, assemble, verify, pack, and publish steps.
- **DONE:** Remove swallowed publication failures and duplicate publishing paths.
- **DONE:** Enforce tag, npm package, Cargo, and platform-package version equality.
- **DONE — local retained-archive/consumer automation:** Add clean tarball tests that install into an empty project and verify:
  - **DONE:** CommonJS import.
  - **DONE:** Named exports and type declarations.
  - **DONE:** Native execution.
  - **DONE:** Forced-Wasm fallback.
  - **DONE:** Missing-platform-package errors.
  - **DONE:** Node 22/24 behavior.

Exit: **OPEN:** retained-artifact machinery is implemented, but no exact alpha tarball has been published.

## Phase 4 — Build an evidence-backed compatibility contract

Estimated: 1–2 weeks for the Tier-1 surface.

Replace the binary matrix status with:

- **DONE:** `exists`
- **DONE:** `supported subset`
- **DONE:** `parity-tested`
- **DONE:** `intentional analogue`
- **DONE:** `stub`
- **DONE:** `unsupported`

For every Tier-1 operation, store:

- **DONE:** Supported arguments.
- **DONE:** Dtypes.
- **DONE:** Shapes and layouts.
- **DONE:** Native/Wasm support; Lite is intentionally quarantined from Tier-1 rather than presented as a peer public backend.
- **DONE:** Known deviations.
- **DONE:** Direct test and NumPy-fixture identifiers.

**DONE:** CI rejects every `parity-tested` entry without mapped evidence. **DONE:** `memmap`, fake DLPack, datetime aliases, `fromfile`, Array API, and introspection stubs are downgraded or kept outside the supported root.

Exit: **DONE — local alpha contract evidence. OPEN:** hosted exact-candidate confirmation remains a release gate.

## Phase 5 — Consolidate the architecture and public types

Estimated: 2–4 weeks, potentially incremental.

- **DONE:** Define one public `NDArray` facade/interface with stable identity at the supported root.
- **DONE:** Quarantine `NdArrayLite` from supported public results; it remains an internal/experimental optimization.
- **PARTIAL:** Centralize promotion and dispatch rules for the supported facade. Remaining experimental-path duplication is a later architecture task.
- **DONE:** Treat Rust as the Tier-1 semantic owner.
- **PARTIAL:** Split `p2-core.ts` into characterized domain owners incrementally. The construction/grid, indexing, ufunc, statistics, FFT, linalg, I/O, random, and lower-level internal seams are **DONE locally**; the remaining array helpers, miscellaneous, and long-tail compatibility ownership split stays OPEN until each seam is characterized.
- **DONE — current alpha scope:** Generate and contract-test the native/Wasm adapter capability boundary. Full adapter parity beyond the alpha scope remains open.
- **DONE — supported public boundary:** Replace `NdArrayLike = any` with precise input, dtype, shape, and result types. Long-tail experimental types remain out of the stable contract.
- **DONE:** Define a stable error taxonomy.
- **DONE:** Add backend diagnostics without exposing backend-dependent semantics.
- **DONE:** Keep long-tail JS compatibility functions behind an explicit experimental entry point.

Exit: **PARTIAL.** The supported root has the intended boundary; broader ownership consolidation and the `p2-core.ts` split remain open.

## Phase 6 — Conformance, memory and documentation

Estimated: 2–3 weeks.

Expand tests around risk rather than raw count:

- **DONE — local evidence:** Dtype × layout × axis × broadcasting matrices.
- **DONE — local evidence:** Empty and zero-dimensional arrays.
- **DONE — local evidence:** Non-contiguous and negative-stride views.
- **DONE — local evidence:** Overlapping mutation and `out=`.
- **DONE — local evidence:** NaN, infinity, signed zero, and overflow.
- **DONE — local evidence:** Shape arithmetic and hostile allocation sizes.
- **PARTIAL:** Native/Wasm differential evidence exists for the alpha contract; Lite is quarantined, so full Native/Lite/Wasm differential parity is not complete.
- **DONE locally:** Broad randomized NumPy differential tests now add 336 deterministic, manifest-bounded cases across all 50 `parity-tested` APIs without replacing the 708 direct fixtures or 170-case alpha selection.
- **DONE — local evidence:** Bounded-memory loops and temporary-heavy pipelines.
- **DONE — local retained-archive automation:** Tarball-level consumer tests.

Rewrite the docs into canonical, smaller documents:

- **DONE:** `README.md`: two-minute quick start, status, and limitations.
- **DONE:** `docs/getting-started.md`
- **DONE:** `docs/architecture.md`
- **DONE:** `docs/development.md`
- **DONE:** `docs/testing.md`
- **DONE:** `docs/compatibility.md`
- **DONE:** `docs/benchmarking.md`
- **DONE:** `docs/releasing.md`
- **DONE:** Generated API reference.
- **DONE:** `examples/`
- **DONE:** `CHANGELOG.md`, `CONTRIBUTING.md`, and `SECURITY.md`.

**DONE:** Add link checks, executable examples, generated-matrix drift, and generated-reference freshness checks. **PARTIAL:** a complete generic stale version/count gate is not yet evidenced. Per the repository instruction, every code change affecting behavior or ownership updates the relevant developer documentation in the same change.

Exit: **PARTIAL.** The local documentation and workflow material is complete; retained-package and independent-canary confirmation remain open.

## Phase 7 — Honest performance work and alpha release

Estimated: ongoing after correctness gates hold.

- **DONE — diagnostic evidence:** Rebuild separate, environment-matched native and Wasm reports.
- **DONE:** Fail the functional regression harness when a required baseline is missing or incomparable.
- **DONE:** Record compiler, target features, hardware, Node, backend, artifact, thread, and lifecycle provenance.
- **DONE — local evidence:** Add a manifest-driven, operation-aligned cross-library comparison
  runner with strict schema validation, atomic in-progress/success/failure output lifecycle,
  recovery of interrupted reports, and retained diagnostics for unexpected top-level failures.
- **DONE — current benchmark policy:** Benchmark operation-aligned workload families rather than exact literal-only claims. **OPEN:** randomized benchmark slices remain future work.
- **PARTIAL:** Prioritize the broad performance gaps. The general portable-matmul task-granularity fix is complete; allocating ufuncs, sorting, non-contiguous materialization, `astype`, and temporary-memory work remain open.
- **DONE:** Protect correctness and bounded memory before accepting a runtime optimization.
- **OPEN:** Publish `0.1.0-alpha.1`, not a stable release.
- **OPEN:** Recruit 2–3 canary users doing actual Node preprocessing.
- **OPEN:** Expand the API only from observed workload demand.

Exit: **OPEN.** Reproducible public installation and successful independent real use require the alpha release and canaries.

## Suggested first four work packets

1. **DONE — local implementation:** **Baseline/truth:** product charter, supported versions, pinned toolchain, lockfile, green format/Clippy/CI, and matching docs. **OPEN:** immutable hosted candidate evidence.
2. **DONE — local implementation:** **Storage safety:** pool allocation replacement, shared-view mutation model, overflow checks, Miri/fuzz coverage. **OPEN:** hosted detector campaigns.
3. **DONE — local implementation:** **Compatibility reset:** Tier-1 manifest, honest statuses, complex/int64 decisions, and removal of false claims.
4. **DONE — local implementation:** **Distribution:** loader/package naming, clean tarball, native/Wasm install smoke, and deterministic release workflow. **OPEN:** real alpha publication.

## Remaining-work implementation map

The phase notes above preserve the recovery history. This section is the executable map for
every item still marked **PARTIAL**, **OPEN**, or **BLOCKED**. It names the owner that should change, the
evidence that must be produced, and the companion documentation that must change with a
behavioral or release-policy change. A local green run is not a substitute for an item whose
exit calls for an immutable candidate, a hosted workflow, a registry operation, or independent
users.

`plan.md` is the detailed status ledger; [`ROADMAP.md`](ROADMAP.md) is the concise milestone and
release-gate view. A status change is valid only when both documents agree. `DONE locally` never
means hosted, published, or externally exercised. Historical test counts record a past run and do
not become current acceptance facts.

### Current completion order

1. R4.2, R4.3, and R5.1-A are DONE locally. The next performance prerequisite is R5.1-B:
   collect controlled retained-package repetitions and review explicit baselines before making a
   quantitative claim. R3 cleanup may continue in bounded slices, but its full exit is a beta
   maintainability gate and must not block the alpha candidate.
2. Make the single release-candidate change described in R2.1: synchronize
   `0.1.0-alpha.1`, the changelog, limitations, checklist, workflows, and any candidate-evidence
   schema. Review and freeze that commit before collecting final hosted evidence.
3. Run R1 and R2.2-R2.4 as one exact-SHA candidate campaign. The release rehearsal must run the
   full quality and extended safety workflows, assemble one root plus seven platform archives,
   validate them, and retain one manifest-bound candidate bundle.
4. Run controlled performance evidence under R5.1-B from that retained bundle when making any
   performance claim. Kernel work in R5.2 remains blocked until those baselines exist.
5. Give the unchanged retained bundle to the R6.1 canaries. If code, package metadata, generated
   output, workflow policy, or an archive changes, discard the candidate evidence and restart at
   step 2 with a new SHA.
6. Tag the approved SHA and promote the already-tested manifest bytes through the protected
   publication path. Publication must not rebuild or repack. Then verify public installs and
   operate the alpha before beta work.

### R1 — Prove one clean hosted candidate (P0; Phases 1, 2, and 4)

**Status: OPEN.** This is evidence work, not a reason to rewrite already-passing code. Start
from a clean, reviewed commit, record its full SHA, and invalidate the evidence if any source,
lockfile, generated contract, or release input changes.

1. Finish and review every required workflow change before freezing the candidate, then run the
   exact SHA through the existing cross-platform matrix:
   [`ci.yml`](.github/workflows/ci.yml) must cover its Node 22/24 native matrix, fixture
   freshness, supported-root API/declaration checks, native tests, forced-Wasm tests, examples,
   package checks, documentation links, and production audits.
2. **DONE locally:** Trigger the non-publishing `rehearsal` path in
   [`.github/workflows/release.yml`](.github/workflows/release.yml) against that exact ref. It
   composes the CI/safety/package matrix and produces the retained-artifact evidence without
   reaching npm. The reusable safety workflow now accepts `fuzz_campaign: smoke|extended`, and
   the release rehearsal passes `extended` for the 900-second campaign; a moving branch name or a
   local output directory is still not candidate evidence. **OPEN:** the exact immutable-SHA run.
3. Run [`safety.yml`](.github/workflows/safety.yml) on the same SHA. Retain the Miri result,
   the full scalar `ndarx-core --no-default-features` ASan/UB-check result, and a clean bounded
   campaign for every target in [`fuzz/fuzz_targets/`](fuzz/fuzz_targets/). **DONE locally:** the
   reusable workflow accepts `smoke|extended` and the release rehearsal selects the 900-second
   `extended` campaign for all three targets. **OPEN:** retain a successful exact-SHA run. If a
   detector fails, fix the owning core/fuzz target and add a minimized deterministic regression
   before rerunning a new candidate; do not waive it as runner noise.
4. Preserve the exact toolchain and dependency inputs used by those jobs:
   [`rust-toolchain.toml`](rust-toolchain.toml), [`Cargo.lock`](Cargo.lock),
   [`package-lock.json`](package-lock.json), [`requirements-fixtures-ci.txt`](requirements-fixtures-ci.txt),
   and the pinned action/container references in the workflows. Candidate audit proof comes from
   the CI audit job; keep [`.github/workflows/dependency-audit.yml`](.github/workflows/dependency-audit.yml)
   for scheduled advisory surveillance. A required matrix or audit gap belongs in the relevant
   workflow, not in an ad-hoc release shell command.
5. Put the full SHA, workflow URLs, tool versions, audit reports, fuzz duration/corpus revision,
   and any reviewed informational warning in the candidate record referenced by
   [`docs/alpha-release-checklist.md`](docs/alpha-release-checklist.md). Keep the operational
   policy synchronized with [`docs/testing.md`](docs/testing.md),
   [`docs/development.md`](docs/development.md), and [`ROADMAP.md`](ROADMAP.md).

**Done when:** all CI and safety jobs are green on the frozen `0.1.0-alpha.1` candidate SHA; npm
and RustSec audits have no unreviewed high-severity/security finding; the policy tests still
prove that `0.0.1` and invalid channels cannot publish; and the candidate record binds the SHA,
workflow run IDs, tool versions, detector/audit results, and retained manifest digest. Only then
may the corresponding Phase 1/2/4 hosted evidence be marked `DONE`.

### R2 — Produce exact release archives and exercise release authority (P0; Phases 3 and 6)

**Status: OPEN.** This packet converts the locally tested assembly pipeline into evidence for
one retained candidate. R2.1 runs before final R1 proof; R1 and R2.2-R2.4 then run on the same
frozen SHA. It is the prerequisite for an alpha canary, not permission to publish.

#### R2.1-A — Candidate-evidence chain and promotion firewall (source implementation DONE; hosted evidence OPEN)

**Why this is next.** R5.1-B is correctly blocked on a controlled host, whereas this is the
largest remaining source-owned alpha gate. It converts the current rehearsal from a successful
but ephemeral build matrix into one immutable candidate bundle that a later protected promotion
can consume without rebuilding. That directly advances the `0.1.0-alpha.1` path and removes the
most dangerous release-path ambiguity: a tag-triggered publication currently builds fresh bytes
instead of promoting the reviewed bytes.

**Completion status.** The source-owned producer, candidate-record contract, promotion firewall,
policy tests, alpha-version synchronization, and developer documentation are **DONE locally**.
The retained seven-platform candidate artifact, its hosted rehearsal, protected-environment
approval, real publication, public verification, canaries, and soak observations remain **OPEN**
external evidence. This status does not claim that `ndarx@next` has been published.

**Outcome contract.** One reviewed source commit at `0.1.0-alpha.1` produces exactly one
30-day retained candidate artifact containing a versioned record plus the unchanged root and
seven platform archives. The record binds the repository, full candidate SHA, package version,
release-workflow run ID and attempt, reviewed toolchain inputs, every required job's successful
result and URL, manifest SHA-256, archive identities, and the root archive's clean JavaScript
build identity. A separate manually dispatched, protected workflow may publish only that artifact
after an exact tag/SHA/digest/age match; it has no source-build, assembly, pack, or current-run
fallback path. A reproducible rebuild is deliberately rejected as a different candidate.

**Not in this packet.** Do not publish to npm, create/tag a GitHub release, configure the
protected `npm-publication` environment or npm trusted publishers, contact canaries, activate
public-install wording, generate controlled-host performance baselines, or mark any external
R1/R2/R5.1-B/R6 evidence complete. Those require the named authority or observed external state
after this source-owned packet is reviewed and committed.

**Implementation map.**

| Boundary | Primary files | Required result |
|---|---|---|
| Candidate-record contract | New `scripts/candidate-record.mjs`; extend `scripts/npm-archive.mjs` only with a bounded root-archive metadata reader; reuse `scripts/release-archives.mjs` | Parse/create/verify schema v1 with no unchecked paths, no abbreviated SHA, no ambiguous package set, and no identity detached from the retained root archive. |
| Non-publishing evidence producer | `.github/workflows/release.yml` | Manual rehearsal only; after every quality, safety, archive, native, Wasm, Linux-runtime, and temporary-registry job succeeds, produce `candidate-evidence` containing `candidate-record.json` and `release-packages/`, each retained for 30 days. |
| Promotion consumer | New `.github/workflows/publish-candidate.yml`; `scripts/publish-release.mjs`; `scripts/verify-published-release.mjs` | Manual dispatch with candidate run ID, run attempt, tag, and manifest digest; download/revalidate the named prior-run artifact, publish platform-first/root-last, then run the current public-install and GitHub-prerelease sequence without compiling or repacking. |
| Version and user-facing candidate source | `package.json`, `package-lock.json`, `Cargo.toml`, `crates/core/Cargo.toml`, `crates/wasm/Cargo.toml`, generated `npm/*/package.json`, `CHANGELOG.md`, `README.md`, `PRODUCT.md`, `ROADMAP.md`, `docs/alpha-limitations.md`, `docs/alpha-release-checklist.md`, `docs/releasing.md`, `docs/development.md`, `docs/runtime-support.md` | Move every source-controlled version owner to `0.1.0-alpha.1`, add a dated factual changelog section and limitations link, keep every external checklist item unchecked, and keep `npm install ndarx@next` labelled inactive until post-publication verification. |
| Validation and policy tests | New `tests/spec/candidate-record.test.ts` and `tests/spec/release-workflow-policy.test.ts`; extend `tests/spec/release-policy.test.ts`, `tests/spec/temporary-registry-rehearsal.test.ts`, `tests/spec/runtime-support.test.ts`, and `scripts/validate-runtime-support.mjs` | Prove the record and workflow policies fail closed, and move the public runtime-matrix owner from the rehearsal workflow to the promotion workflow without weakening the exact tuple validation. |

**Detailed implementation order.**

1. Define `CANDIDATE_RECORD_SCHEMA = 1` in `scripts/candidate-record.mjs` with a library API and
   CLI subcommands for `create` and `verify`. Require canonical lower-case 40-character Git SHAs,
   a repository `owner/name`, positive safe run/attempt numbers, the exact `release.yml` workflow
   identity, a 30-day `createdAt`/`expiresAt` window, exact `0.1.0-alpha.1` package identity,
   sorted unique eight-archive entries, lowercase SHA-256 values, and an explicit required-job
   list. Treat unknown fields, duplicate job names, missing URLs, non-success conclusions, future
   timestamps, expired evidence, and cross-repository/run references as errors.
2. Make record creation call `loadReleaseArchives` rather than duplicate archive checks. Extend
   the bounded npm-archive reader only enough to read
   `dist/release-metadata/build-identity.json` from the retained root tarball; verify schema,
   complete clean source revision, and all recorded JavaScript closures before recording that its
   source revision equals the candidate SHA. Never extract an archive to the checkout or trust a
   caller-supplied sidecar path.
3. Create fixture-backed `candidate-record` tests before wiring CI. Cover the valid exact record;
   changed root/platform archive bytes; manifest/package/version mismatch; missing/extra archive;
   stale/invalid root build identity; dirty/null identity; abbreviated SHA; duplicate/failed/missing
   required job; wrong repository/workflow/run/attempt; stale/future record; traversal or link
   attempts; and a record whose valid JSON names a different retained artifact. Reuse the existing
   release-archive fixtures instead of manufacturing a second tar parser.
4. Refactor `release.yml` into a non-publishing rehearsal. Remove `push`/tag invocation and all
   npm-publication, public-registry verification, and GitHub-release jobs. Keep its existing
   quality/safety/native/Wasm/temporary-registry matrix unchanged, add explicit `retention-days: 30`
   to the retained release artifact, and add a final `candidate-evidence` job that needs every
   required aggregate job. Grant that job only the read permission required to retrieve the current
   run's completed-job metadata, serialize the exact successful job URLs/results into the record,
   download only the current-attempt `release-packages-<run-id>-<run-attempt>` artifact, verify it,
   and upload one `candidate-evidence-<run-id>-<run-attempt>` artifact containing both record and
   unchanged archive tree. Give every intermediate native/Wasm/release artifact the same
   run/attempt suffix so a retry fails instead of selecting prior-attempt bytes.
5. Add `publish-candidate.yml` as the sole promotion authority. It accepts only `candidate_run_id`,
   `candidate_run_attempt`, `tag`, and `manifest_sha256`; validates each before the protected
   environment is entered; checks out the exact tag with full history; proves the tag commit and
   package version equal the record; reads GitHub's run metadata to prove that the cited run is the
   completed manual `release.yml` rehearsal at that SHA and attempt; downloads the attempt-qualified
   `candidate-evidence` from that specified repository run; and invokes `candidate-record verify`
   with all dispatch expectations. The promotion job
   must not contain `napi`, `cargo build`, `wasm-pack`, `tsc`, `package:assemble-native`,
   `release:pack`, `npm pack`, or a fallback to artifacts from its own run.
6. Move the existing publish, credential-free native/Wasm/Linux registry verification, and GitHub
   prerelease steps from `release.yml` into the new promotion workflow. Preserve their Node 22/24
   and platform matrices, timeout limits, credential stripping, runtime-floor assertions, and
   platform-first/root-last release order. Update `scripts/validate-runtime-support.mjs` and its
   tests to validate post-publication jobs in `publish-candidate.yml`, while rehearsal checks stay
   attached to `release.yml`.
7. Synchronize `0.1.0-alpha.1` only after the producer/consumer contract and its tests pass:
   update the root npm/Cargo manifests and lockfile, the core/Wasm Cargo manifests, and regenerate
   platform manifests through `npm run package:sync-platforms`. Add the dated alpha section to
   `CHANGELOG.md`, make source-controlled checklist/version wording factual, and update every
   marked current-document value until `npm run docs:claims` passes. Do not tick hosted, canary,
   registry, publication, or soak checkboxes merely because the source change exists.
8. Add workflow-policy tests that inspect both workflow scopes rather than relying on comments:
   rehearsal must be dispatch-only and incapable of publishing; promotion must be dispatch-only,
   protected, exact-artifact-only, and build-free; every required prerequisite must be recorded;
   artifact retention must be 30 days; and tag/SHA/run/attempt/digest mismatches must stop before
   npm receives credentials. Update release documentation to describe the two workflows and the
   one-way artifact handoff, replacing the current single-distribution-path wording.

**Source-implementation evidence (DONE).** The record/workflow-policy tests, full native and
forced-Wasm suites, `cargo test --locked -p ndarx-core`,
`cargo clippy --locked --workspace -- -D warnings`, all three Wasm builds, `npm run build:rs`,
`npm run build:ts`, `npm run api:check`, `npm run typecheck:public`, `npm run adapter:check`,
`npm run runtime:check`, local package verification, `npm run docs:api -- --check`,
`npm run docs:claims`, local-link validation, and `git diff --check` have passed for this packet.

**Hosted-evidence gate (OPEN).** `npm run package:verify:release`, packed native/Wasm smokes
against the retained seven-platform candidate, and
`npm run registry:rehearse -- --release-directory release-packages` require the first hosted
`release-packages` artifact; they must run before promotion. The hosted rehearsal, protected
promotion, canaries, real npm verification, and soak remain later R1/R2.2-R2.4/R6 evidence and
are not implied by the source implementation.

1. In the release-candidate change, synchronize `0.1.0-alpha.1` across the root manifests
   ([`package.json`](package.json), [`package-lock.json`](package-lock.json), and
   [`Cargo.toml`](Cargo.toml)), the core/Wasm manifests
   ([`crates/core/Cargo.toml`](crates/core/Cargo.toml) and
   [`crates/wasm/Cargo.toml`](crates/wasm/Cargo.toml)), and every generated platform manifest.
   The target list and names are owned by [`scripts/package-contract.mjs`](scripts/package-contract.mjs);
   regenerate through [`scripts/sync-platform-packages.mjs`](scripts/sync-platform-packages.mjs)
   rather than hand-editing `npm/*/package.json`.
2. Build the native, scalar-Wasm, SIMD-Wasm, relaxed-SIMD-Wasm, TypeScript, loader, root archive,
   and all seven platform archives once from that SHA through the hosted matrix. The
   orchestration/validation owners are
   [`scripts/assemble-native-packages.mjs`](scripts/assemble-native-packages.mjs),
   [`scripts/build-wasm.mjs`](scripts/build-wasm.mjs),
   [`scripts/generate-native-loader.mjs`](scripts/generate-native-loader.mjs),
   [`scripts/verify-package-layout.mjs`](scripts/verify-package-layout.mjs), and
   [`scripts/pack-release.mjs`](scripts/pack-release.mjs). Retain `release-packages/manifest.json`
   and the archive hashes; never rebuild after a canary has started. **DONE in R2.1-A source:**
   [`release.yml`](.github/workflows/release.yml) retains the rehearsal package artifact for 30
   days and emits a final `candidate-evidence` artifact after every required rehearsal job.
   [`scripts/candidate-record.mjs`](scripts/candidate-record.mjs) binds the candidate SHA,
   release workflow/run/attempt, manifest SHA-256, archive identities, required job results/URLs,
   reviewed toolchain inputs, and root-archive build identity; fail-closed record tests cover the
   retained-artifact contract. Producing the first hosted artifact is still open.
3. Run the exact-archive matrix, not source-tree imports: package-platform validation,
   [`scripts/smoke-packed-native.mjs`](scripts/smoke-packed-native.mjs),
   [`scripts/smoke-packed-wasm.mjs`](scripts/smoke-packed-wasm.mjs), and the temporary-registry
   rehearsal in [`scripts/rehearse-temporary-registry.mjs`](scripts/rehearse-temporary-registry.mjs).
   Exercise CommonJS, ESM named imports, strict declarations, natural native selection,
   forced-Wasm selection, missing optionals, every declared OS/CPU/libc class, and Node 22/24.
4. Keep authority checks in [`scripts/release-policy.mjs`](scripts/release-policy.mjs),
   [`scripts/release-archives.mjs`](scripts/release-archives.mjs),
   [`scripts/publish-release.mjs`](scripts/publish-release.mjs),
   [`scripts/verify-published-release.mjs`](scripts/verify-published-release.mjs), and
   [`.github/workflows/release.yml`](.github/workflows/release.yml). Configure the protected
   GitHub `npm-publication` environment, npm package ownership, bootstrap credential, and later
   trusted publishers outside the repository; document the resulting authority and any
   provenance limitation in [`docs/releasing.md`](docs/releasing.md) and the release checklist.
   The protected approval must display and bind the same manifest digest recorded by the canaries;
   a deterministic rebuild is still a different artifact and must be rejected.
   Implement publication in a separate new `.github/workflows/publish-candidate.yml`, manually
   dispatched with the approved rehearsal run ID, tag, and manifest digest. It must check out the
   tag, prove the tag commit equals the candidate record SHA, download the named artifact from
   that run, revalidate the record/manifest/archives, and call the existing retained publisher.
   It must contain no native/Wasm/TypeScript build, assembly, `npm pack`, or fallback-to-current-run
   path. Remove tag-triggered building/publication from `release.yml` so there is one publication
   authority. Extend release workflow-policy tests to reject a source-build step in the promotion
   workflow, a mismatched/expired run, wrong repository/workflow, tag/SHA mismatch, digest mismatch,
   missing job result, or modified archive.

**Done when:** one candidate record and manifest describe the bytes that passed the hosted matrix,
temporary-registry rehearsal, and two R6.1 retained-archive canaries; the protected workflow can
publish only those bytes without rebuilding; and post-publication verification can install
root-only packages without credentials. Do not call the tarball/publishing phase complete merely
because a local `npm pack` succeeds.

### R3 — Finish the supported ownership seams without broad rewrites (P1; Phase 5)

**Status: PARTIAL.** The supported root is already isolated. Preserve that result while making
the remaining duplication explicit. Architectural cleanup may run in small independent changes;
it must not delay R1/R2 or change the supported contract accidentally.

#### R3.1 — Centralize supported promotion and dispatch

**Status: PARTIAL.** The experimental promotion matrix extraction is **DONE locally**. The
operation-by-operation supported dispatch inventory and removal of proven duplicate route rules
remain bounded cleanup work; they are not an alpha release blocker unless an audit finds a
contract ambiguity.

1. Inventory one supported operation at a time across
   [`js/stable-api.ts`](js/stable-api.ts), [`js/ufunc.ts`](js/ufunc.ts),
   [`js/dtypes.ts`](js/dtypes.ts), [`js/dispatch-policy.ts`](js/dispatch-policy.ts), and
   [`js/loader.ts`](js/loader.ts). Match that inventory against the core semantic owner
   (normally [`crates/core/src/dtype.rs`](crates/core/src/dtype.rs),
   [`crates/core/src/ufunc.rs`](crates/core/src/ufunc.rs), or the operation module) and the thin
   adapters ([`src/lib.rs`](src/lib.rs) and [`crates/wasm/src/lib.rs`](crates/wasm/src/lib.rs)).
2. Keep root validation, argument snapshots, public type narrowing, and error normalization in
   `stable-api.ts` / [`js/errors.ts`](js/errors.ts). `crates/core/src/dtype.rs` is already the
   authoritative NEP-50 promotion/weak-scalar owner; retain it as the sole semantic matrix.
   **DONE locally:** the complete experimental 14×14 promotion registry now lives in the
   experimental-only [`js/experimental-dtype-policy.ts`](js/experimental-dtype-policy.ts),
   while `js/p2-core.ts` retains only a thin `promote_types` compatibility delegate and the
   supported root does not initialize the matrix. Native and forced-Wasm CI both run the
   root-first/experimental-first isolation probe; focused tests cover every matrix cell and the
   unknown-label errors. Keep Lite conversion to the active backend separate from dtype
   promotion, and route any future Lite selection only through `dispatch-policy.ts`.
3. Do not create a third hand-maintained registry: root membership remains in
   [`docs/public-api-contract.json`](docs/public-api-contract.json) and operation scope/evidence
   remains in [`docs/tier1-compatibility.json`](docs/tier1-compatibility.json). Delete a duplicate
   supported-route rule only after the root/native/forced-Wasm tests prove it unused. Experimental
   JavaScript fallbacks may remain experimental, but must not become an implicit root fallback.
   Update [`docs/architecture.md`](docs/architecture.md) whenever the semantic owner moves.

**Required evidence:** add characterization cases before each move in
[`tests/spec/alpha-public-api.test.ts`](tests/spec/alpha-public-api.test.ts),
[`tests/spec/numeric-contract.test.ts`](tests/spec/numeric-contract.test.ts),
[`tests/spec/alpha-direct-evidence.test.ts`](tests/spec/alpha-direct-evidence.test.ts), and
[`tests/types/`](tests/types/); run the public API/isolation checks and
[`scripts/check-alpha-backend-parity.mjs`](scripts/check-alpha-backend-parity.mjs). A supported
operation is complete only when it has one documented semantic owner and identical contracted
native/Wasm dtype, shape, values, aliasing/mutability, and error-code behavior. Expand
[`tests/spec/dtype-promotion.test.ts`](tests/spec/dtype-promotion.test.ts) to the complete
experimental 14x14 promotion matrix plus safe-integer, fractional, NaN, and infinity scalar
boundaries before deleting the JavaScript copy.

#### R3.2 — Make adapter differences intentional and testable

**Status: PARTIAL.** Items 1–3 and the binary-writer, in-place arithmetic, and unary `*Into` waves
in item 4 are **DONE locally**. The final reassessment, cross-layer validation, and documentation
sync for those waves are also **DONE locally**; the remaining optional raw methods stay deferred.

1. **DONE locally:** Keep the generated alpha capability boundary as the source of truth for root behavior:
   [`scripts/alpha-backend-snapshot.mjs`](scripts/alpha-backend-snapshot.mjs),
   [`scripts/check-alpha-backend-parity.mjs`](scripts/check-alpha-backend-parity.mjs), and the
   public contract tests must fail if a contracted root method is missing or behaves differently
   under forced Wasm. Extract the shared fixture operation/serialization path into a pure new
   `tests/crossval/alpha-fixture-runner.ts` so the Vitest oracle and process-isolated snapshot
   cannot drift in what they compare: dtype, shape, logical values/tolerance, read-only/view/alias
   behavior, normalized error code, facade invariants, and diagnostics. **DONE locally:** the
   injected-API runner now owns manifest selection, all 170 referenced fixture IDs,
   special-number serialization, NumPy/backend tolerance checks, exact metadata/facade checks,
   and the supplemental ownership, error, and diagnostics observations. The root-only Vitest
   suite and fresh native/Wasm processes both use that runner; the old nine-case snapshot copy is
   gone. The shared selector also rejects stale corpus counts and mismatched manifest fixture
   source/version metadata, so the parity boundary cannot silently move underneath the evidence.
2. **DONE locally:** Add `docs/adapter-capabilities.json` and
   `scripts/check-adapter-capabilities.mjs`. Load raw
   bindings in fresh native and forced-Wasm processes using the approach in
   [`scripts/check-entrypoint-isolation.mjs`](scripts/check-entrypoint-isolation.mjs), then
   classify every raw export/raw `NdArray` method as `required`, `optional-accelerator`, or
   `native-only-diagnostic`. Make CI run this checker after both artifacts build, and document the
   raw-versus-supported distinction in [`docs/architecture.md`](docs/architecture.md),
   [`docs/development.md`](docs/development.md), and [`docs/testing.md`](docs/testing.md). **DONE
   locally:** the checker validates the checked-in category descriptions, rejects stale or
   ambiguous names, and verifies that the snapshot process loads the direct raw surfaces.
3. **DONE locally:** Do **not** require raw export counts to match merely to make a count look tidy. The current
   native binding exposes roughly 124 raw exports versus Wasm's 68; its remaining native-only
   top-level `*Into`,
   in-place, paired-index, raw-view, arena, and `kernel*` paths need an explicit classification,
   not automatic promotion. `toF64View` must remain an internal observation (or return `null` on
   both tiers), never a live Rust-storage exposure. The checker fails on an unclassified
   discrepancy or a missing required capability; focused tests cover both fail-closed cases. **DONE
   locally:** required descriptor kinds must be callable/accessor-compatible and match across
   adapters; the raw prototype walk preserves property-key identity; and `toF64View` is probed on
   base and transposed arrays, including non-function properties, with non-null results rejected.
4. **DONE locally — binary-writer, in-place arithmetic, and unary `*Into` waves:** Promote optional raw writers only after
   the same thin core delegation exists in `src/lib.rs` and `crates/wasm/src/lib.rs`, the stable
   facade/type wiring and manifest records exist, and native/Wasm tests pass. `addInto`,
   `subtractInto`, `multiplyInto`, and `divideInto` now have Wasm delegations to the shared
   `binary_ufunc_into` owner; [`js/loader.ts`](js/loader.ts) retains typed capability checks and
   snapshot-safe fallback behavior. Existing aliases, broadcasts, views, dtype errors, and
   non-contiguous output coverage in [`tests/spec/ufuncs.test.ts`](tests/spec/ufuncs.test.ts)
   protects the shared semantics. The eight in-place arithmetic methods now have matching Wasm
   delegations to `binary_ufunc_inplace` and `binary_ufunc_scalar_inplace`, with broadcast,
   scalar, dtype-rejection, and no-mutation-on-error coverage in the same focused suite. The
   packed native/Wasm runtime smokes and declaration-consumer checks also exercise the promoted
   experimental methods after packaging. The focused unary coverage now checks both the raw
   adapter writers and the facade `out=` dispatch for all five operations. **DONE locally:** the
   binary-writer and in-place arithmetic waves are complete, including the five unary writers
   (`negativeInto`, `absInto`, `sqrtInto`, `expInto`, and `logInto`); the shared core now guards
   native SIMD/scalar `exp`/`log` semantics and uses a Wasm `libm` target-safe path instead of
   trapping or mis-handling transcendental edge values. Paired-index,
   raw scalar-reduction, arena, and
   backend-control methods stay deferred until a workload justifies them.

#### R3.3 — Split the long tail only after it is characterized

**Status: PARTIAL.** The lower-level internal seam and the characterized construction/grid,
indexing, ufunc, statistics, FFT, linalg, I/O, random, and first miscellaneous iteration/runtime
domain-owner slices are **DONE locally**; the broader
`p2-core.ts` ownership split and remaining miscellaneous/long-tail domains stay OPEN.

1. First pin the current experimental behavior with focused tests in
   [`tests/spec/public-array-contract.test.ts`](tests/spec/public-array-contract.test.ts),
   [`tests/spec/experimental-entrypoint.test.ts`](tests/spec/experimental-entrypoint.test.ts),
   [`tests/spec/p2-completeness.test.ts`](tests/spec/p2-completeness.test.ts),
   [`tests/spec/numpy-compat-partials.test.ts`](tests/spec/numpy-compat-partials.test.ts),
   [`tests/spec/phase-b-parity.test.ts`](tests/spec/phase-b-parity.test.ts),
   [`tests/spec/phase-h-j-parity.test.ts`](tests/spec/phase-h-j-parity.test.ts), and the existing
   broad cross-validation suites. Add a regression before moving any discovered behavior. The
   original pre-extraction baseline recorded after the set-operation and indexing slices had
   `js/p2-core.ts` at about 7,500 lines while several `p2-*` files remained re-export veneers;
   subsequent domain moves must continue to reduce ownership rather than merely rename files.
 2. **DONE:** Add a lower-level internal seam (new `js/p2-internal.ts`, and `js/p2-types.ts` only if
   necessary). It owns experimental raw-array types, checked shape/axis helpers, `makeArray`,
   `asNdArray`, flat-data access, conversion to the active backend, and shared checked broadcast,
   integer, and dtype-casting helpers. Rename misleading
   `ensureNative` helpers to `toActiveBackend` so forced Wasm never appears to be native. This
   internal module imports low-level loader/core utilities plus the experimental dtype-policy
   table; it must not import a domain module.
   **DONE:** `js/p2-internal.ts` now owns those shared seams, including checked shape
   products and C-stride arithmetic, and shares checked nested-number normalization through the
   low-level `js/nested-array.ts` utility rather than importing the broad API; `p2-core.ts`
   consumes them through a compatibility import,
   and the focused experimental suites plus entrypoint isolation remain green without widening
   the supported root.
3. Turn the current veneer files into real domain owners, one namespace per change:
   [`js/p2-array.ts`](js/p2-array.ts) (construction/array helpers),
   [`js/p2-indexing.ts`](js/p2-indexing.ts), [`js/p2-ufunc.ts`](js/p2-ufunc.ts),
   [`js/p2-stats.ts`](js/p2-stats.ts), [`js/p2-linalg.ts`](js/p2-linalg.ts),
   [`js/p2-io.ts`](js/p2-io.ts), [`js/p2-fft.ts`](js/p2-fft.ts),
   [`js/p2-random.ts`](js/p2-random.ts), [`js/p2-setops.ts`](js/p2-setops.ts), and
   [`js/p2-misc.ts`](js/p2-misc.ts). Reduce [`js/p2-core.ts`](js/p2-core.ts) to a temporary
   compatibility/re-export layer, then remove it only after all experimental imports migrate.
   Preserve `p2-core.ts` as a deep-import compatibility barrel while it remains supported; move
   one domain with no semantic or performance change in the same commit.
   **DONE:** `js/p2-setops.ts` now owns the six membership and
   one-dimensional set operations; `p2-core.ts` only re-exports them for deep-import compatibility.
   **DONE:** `js/p2-indexing.ts` now owns axis transforms,
   broadcasting, copy/fill indexing, coordinate conversion, and index-selection helpers;
   `p2-core.ts` re-exports those functions for deep-import compatibility and may consume them from
   remaining domains, but does not implement them. Its coordinate helpers validate mode/order before
   optional kernel dispatch, so native and forced-Wasm calls reject malformed requests identically.
   The moved module depends on the low-level seam and loader kernels directly, with no domain cycle.
  **DONE (construction/grid slice):** `js/p2-array.ts` now owns array conversion and layout
  helpers, dimensionality promotion, spacing, index/grid creation, and Vandermonde construction.
  `p2-core.ts` only re-exports these functions for deep-import compatibility; the remaining
  array helpers stay deferred until their own coherent slice is characterized. Direct-domain
  execution, no-`p2-core` dependency, and barrel-identity checks run in native and forced-Wasm
  processes without widening the supported root.
  **DONE (elementwise/logical/bitwise ufunc slice):** `js/p2-ufunc.ts` now owns the characterized
  unary, binary, logical, comparison, and bitwise helpers. Its private broadcast-map helpers live
  in `js/p2-ufunc-internal.ts`; `p2-core.ts` re-exports the moved functions and shared
  `ComplexArray` type for deep-import compatibility. Direct-domain execution, no-`p2-core`
  dependency, and barrel-identity checks preserve the existing experimental namespace under
  native and forced-Wasm validation. The remaining sorting and miscellaneous helpers remain
  deferred until their own coherent slices are characterized.
  **DONE (statistics/reduction and sorting slice):** `js/p2-stats.ts` now owns unique,
  quantile/NaN-reduction, histogram, covariance/correlation, axis-reduction, counting,
  `sortComplex`, and the experimental flattened `partition`/`argpartition`/`lexsort` helpers.
  `p2-stats-internal.ts` keeps the private range helper used by still-unmoved compatibility code;
  `p2-core.ts` re-exports the moved statistics surface for deep-import compatibility. Direct-domain
  execution, no-`p2-core` dependency, private-helper isolation, and barrel-identity checks pass
  under native and forced-Wasm validation. Remaining miscellaneous helpers remain deferred
  until separately characterized. **Follow-up hardening:** a private shared pivot helper now
  rejects non-safe-integer `kth` values before partitioning, and partition/argpartition/lexsort
  reuse the domain's total numeric comparator so NaN and signed-zero ordering cannot drift from
  `sortComplex`.
  **DONE (FFT slice):** `js/p2-fft.ts` now owns one-dimensional, two-dimensional, N-dimensional,
  real/Hermitian, frequency, and shift helpers, including the JS fast paths and optional native
  kernels. `p2-core.ts` re-exports the moved surface for deep-import compatibility. Direct-domain
  execution, no-`p2-core` dependency, and barrel-identity checks pass under native and forced-Wasm
  validation; remaining miscellaneous helpers remain deferred.
  **DONE (random-generation slice):** `js/p2-random.ts` now owns the experimental `random`
  module and `Generator`/`default_rng` adapter, including seeded state, distribution fallbacks,
  optional native kernels, axis-aware sampling, and shared categorical/weighted-selection helpers
  used by both module-level and per-instance choice APIs. `p2-core.ts` only re-exports this
  surface for deep-import compatibility. Direct-domain execution, no-`p2-core` dependency, and
  barrel-identity checks pass under native and forced-Wasm validation; remaining miscellaneous helpers remain
  deferred.
  **DONE (linear-algebra/einsum slice):** `js/p2-linalg.ts` now owns the experimental LU/eigen,
  contraction, norm, matrix/tensor, `einsum`, and diagonal helpers, including their optional
  native kernels and JS fallbacks. `p2-core.ts` only re-exports this surface for deep-import
  compatibility; the extracted owner keeps dtype-result/casting helpers local, while the private
  `js/p2-linalg-internal.ts` seam preserves the deterministic eigenvalue fallback for polynomial
  roots without exporting a new experimental helper. Direct-domain, no-`p2-core` dependency,
  barrel-identity, native, forced-Wasm, and linalg/einsum parity checks pass; remaining miscellaneous helpers
  remain deferred.
  **DONE (I/O slice):** `js/p2-io.ts` now owns the experimental persistence, text/regex, iterator/
  function/string construction, archive, and intentional `memmap` stub helpers. `p2-core.ts` only
  re-exports this surface for deep-import compatibility; private JSON/gzip formats, checked staging,
  no-`p2-core` dependency, direct-domain behavior, barrel identity, and native/forced-Wasm checks
  are preserved. Remaining miscellaneous helpers stay deferred.
  **DONE (miscellaneous iteration/runtime slice):** `js/p2-misc.ts` now owns `FlatIter`/`flatiter`,
  `nditer`/`ndindex`/`ndenumerate`/`nested_iters`, broadcast shape and iterator helpers, `i0`,
  buffer-size controls, and `show_runtime`. `p2-core.ts` only re-exports this characterized
  surface; `p2-misc-internal.ts` keeps the shared scalar approximation private, while
  `p2-misc-compat.ts` re-exports the statistics-owned partition helpers and combines it with
  deferred datetime, polynomial, window, error-state, and testing helpers. Direct-domain, no-`p2-core`,
  barrel-identity, experimental-entrypoint, native, and forced-Wasm checks pass. Remaining
  miscellaneous and long-tail helpers stay OPEN for later characterization.
  **DONE (stacking/composition slice — 8 APIs):** `js/p2-stack.ts` now owns `block`, `dstack`,
  `columnStack`, `rowStack`, `vsplit`, `hsplit`, `dsplit`, and `unstack` as one coherent
  array-composition wave. It imports only `p2-internal.ts` for active-backend conversion, shape/
  axis normalization, and raw-array identification; `loader.ts` for concatenate/stack/split
  kernels; and `p2-indexing.ts` for the `unstack` fallback squeeze. It imports neither
  `p2-core.ts` nor `p2-misc-compat.ts`.
  `p2-core.ts` is a re-export-only compatibility barrel for all eight functions, and
  `p2-misc-compat.ts` forwards them directly from `p2-stack.ts`. The exact 76-member `p2Misc`
  namespace, root identities, and experimental-only status remain intact: no `p2Stack` namespace
  was added, and `append`/`insert`/`resize` plus supported `concatenate`/`stack` retain their
  existing ownership. The historical recursive `block` depth-to-axis rule, scalar/1-D/2-D stack
  normalization, rank guards, numeric versus explicit-index split paths, and the
  `indexAxis`/`take` plus `squeeze` `unstack` fallback are preserved.
  The three public split entrypoints now share one private dispatch helper, removing duplicated
  active-backend conversion without changing rank or split-index behavior.
  Direct-domain tests now cover nested assembly, normal and error paths, scalar/1-D/2-D stack
  preparation, both split forms, and both unstack paths; entrypoint and fresh ESM/CommonJS probes
  prove the compatibility identities. `npm run build:ts`, focused native and forced-Wasm tests,
  complete native and forced-Wasm suites (3,334 tests each), `api:check`, `typecheck:public`,
  `adapter:check`, documentation-link validation, and `git diff --check` all passed.
4. Update [`js/p2.ts`](js/p2.ts) and [`js/experimental.ts`](js/experimental.ts) for each move,
    then run [`scripts/check-entrypoint-isolation.mjs`](scripts/check-entrypoint-isolation.mjs) to
    prove a root import still does not load or patch the experimental graph. Keep every moved API
    explicitly experimental in [`docs/architecture.md`](docs/architecture.md) and
    [`docs/compatibility.md`](docs/compatibility.md).
    **DONE:** existing `p2.ts` and `experimental.ts` routing
    already reaches the compatibility re-exports and the `p2Setops` namespace, so no entrypoint
    source change was required; isolation and experimental-boundary checks passed.
    **DONE:** existing entrypoint routing continues through the
    compatibility barrel and `p2Indexing` namespace; native and forced-Wasm focused suites plus
    entrypoint isolation passed without widening the supported root.
    **DONE (construction/grid slice):** `p2.ts` now routes its `p2Array` namespace through the
    thin `p2-array-compat.ts` adapter. The adapter preserves deferred array helpers from the
    compatibility barrel while the moved construction/grid functions come directly from
    `p2-array.ts`; the direct-domain boundary and experimental-entrypoint tests confirm the
    moved functions remain experimental without reintroducing a domain-to-barrel dependency or
    dropping a historical `p2Array` member.
    **DONE (elementwise/logical/bitwise ufunc slice):** the existing `p2Ufunc` namespace already
    routes directly through `p2-ufunc.ts`; `p2-core.ts` remains its deep-import compatibility
    barrel. The direct-domain boundary and barrel-identity checks confirm that every moved ufunc
    remains experimental and no root entrypoint is widened.
    **DONE (statistics/reduction and sorting slice):** the existing `p2Stats` namespace now routes
    directly through `p2-stats.ts`, including the flattened partition/argpartition/lexsort
    identities; `p2-core.ts` remains the deep-import compatibility barrel. Boundary, identity,
    and entrypoint-isolation checks preserve the experimental-only status.
    **DONE (FFT slice):** the existing `p2Fft` namespace now routes directly through `p2-fft.ts`;
    `p2-core.ts` remains the deep-import compatibility barrel. Boundary, identity, and
    entrypoint-isolation checks preserve the experimental-only status.
    **DONE (linear-algebra/einsum slice):** the existing `p2Linalg` namespace routes directly
    through `p2-linalg.ts`; `p2-core.ts` remains its deep-import compatibility barrel. Boundary,
    identity, and native/forced-Wasm linalg checks preserve the experimental-only status.
    **DONE (I/O slice):** the existing `p2Io` namespace now routes directly through `p2-io.ts`;
    `p2-core.ts` remains its deep-import compatibility barrel. Boundary, identity, file-roundtrip,
    and native/forced-Wasm checks preserve the experimental-only status.
    **DONE (miscellaneous iteration/runtime slice):** `p2.ts` now routes `p2Misc` through the
    `p2-misc-compat.ts` adapter. The adapter exposes the extracted owner identities alongside
    statistics-owned partition helpers, stacking-owner composition helpers, and deferred
    miscellaneous names without reintroducing a
    domain-to-barrel dependency; boundary,
    identity, experimental-entrypoint, native, and forced-Wasm checks preserve the complete
    experimental namespace.
    **DONE (stacking/composition slice):** existing `p2.ts` and `experimental.ts` routing through
    `p2-misc-compat.ts` required no entrypoint source change. The adapter now forwards the eight
    composition functions directly from `p2-stack.ts`; boundary, identity, generated-package,
    native, forced-Wasm, and entrypoint-isolation checks preserve the experimental-only status and
    exact 76-member `p2Misc` namespace.
    **DONE (generated package verification):** `tests/spec/phase-a-api-contract.test.ts` now
    watches every TypeScript source for stale generated output and probes the compiled
    `dist/experimental.js` namespace, so a package smoke cannot pass against an outdated
    experimental-domain build.

#### R3.4 — Finish raw/experimental type ownership without widening the root

**Status: PARTIAL.** The named experimental interfaces, loader capability projection, Arrow
boundary, Lite/ufunc narrowing, and public type tests are **DONE locally**. Per-export raw casts
and the remaining `p2-*` dynamic boundaries stay OPEN as a beta maintainability gate.

1. Rename or clearly alias the broad raw interface in [`js/ndarray.ts`](js/ndarray.ts) as
   `ExperimentalNdArray`/`RawNdArray`; it is not the stable public `INdArray`. Export explicit
   experimental names from [`js/typing.ts`](js/typing.ts) and [`js/experimental.ts`](js/experimental.ts),
   retaining old aliases only as documented experimental compatibility aliases.
   **DONE locally:** `ExperimentalNdArray` is now the named raw interface, `RawNdArray` is its
   explicit alias, and `INdArray`/`NDArray` remain documented compatibility aliases under the
   experimental entrypoint. Dedicated experimental type cases compile alongside the supported
   consumer cases.
2. Replace `_wrappedBinding as any` in [`js/loader.ts`](js/loader.ts) with the typed raw-binding
   capability interface from R3.2. At dynamic boundaries in [`js/ndarray-lite.ts`](js/ndarray-lite.ts),
   [`js/ufunc.ts`](js/ufunc.ts), [`js/interop.ts`](js/interop.ts), and the `p2-*` modules, use
   `unknown` plus guards rather than `any`; keep Arrow's optional dynamic integration isolated
   from shared supported-array helpers.
   **DONE locally for the loader capability slice:** `js/loader.ts` now projects its wrapped
   native/Wasm exports through the local `WrappedBindingCapabilities` interface via `unknown`,
   with optional accelerator kernels represented explicitly. Raw unary/binary calls now share
   one `promoteBindingArg` adapter boundary. Optional direct exports in that projection have
   unavailable-capability wrappers, while the diagnostic export remains feature-detectable when
   absent. The generated backend declarations remain intentionally separate from the experimental
   `INdArray` contract; specialized per-export raw extraction casts, including their own fallback
   or ownership rules, and broader `p2-*` dynamic-boundary cleanup stay open.
3. Add `tests/types/experimental-api.ts` and extend
   [`tests/types/tsconfig.json`](tests/types/tsconfig.json) to compile it beside the existing
   supported-root positives/negatives. Prove experimental dtype/array types cannot widen root
   signatures, then run `npm run typecheck:public` and `npm run api:check`. Update
   [`docs/development.md`](docs/development.md) and generated API reference only if exported
   names change; pure internal moves do not need a user-facing changelog entry.
   **DONE:** The optional Arrow interop portion is complete: `js/interop.ts` now keeps optional Arrow
   modules and tables as `unknown`, resolves methods through a guarded receiver-preserving
   capability helper backed by captured intrinsic binding, and reads fallback methods only when
   needed. Native and forced-Wasm
   ecosystem cases cover malformed and hostile accessors. Remaining per-export raw extraction
   casts and `p2-*` dynamic-boundary cleanup stay open; the Lite/ufunc consumer slice is complete
   below.
   **DONE:** The Lite/ufunc, loader `*Into`, and Phase 2 consumer slice is complete:
   `js/ndarray-lite.ts` and `js/ufunc.ts` now use `isNdArrayLite` with module-private identity
   plus an `unknown`-narrowed record for brand and fast-factory boundaries; loader `*Into` and
   Phase 2 consumers use its narrowing, and dead Lite pooled-output state was removed. Native
   and forced-Wasm ufunc/public-contract cases cover the preserved fast paths and reject forged
   marker-only values; remaining per-export raw extraction casts and `p2-*` boundary cleanup stay
   open.
   **DONE locally:** `experimental-api.ts` now compiles with the supported consumer cases,
   rejects the raw names from the supported root, exercises the broad experimental `NDArray`
   alias, and the requested type/API checks pass against regenerated declarations.

**Done when:** beta work can add a Tier-1 operation by touching its contract, facade, one core
owner, thin adapters, and focused evidence without editing an unrelated monolith. Full cleanup
is a beta maintainability gate, not a reason to re-enable `NdArrayLite` or expand alpha scope.

### R4 — Close conformance and documentation evidence gaps (P0/P1; Phase 6)

**Status: PARTIAL.** Existing direct fixtures are the alpha claim. The remaining work must make
those fixtures broader and documentation facts mechanically defensible without turning a
deterministic release suite into an unbounded fuzz job.

#### R4.1 — Deepen contract-selected native/Wasm evidence

  **Status: DONE locally.** The direct alpha evidence, shared runner, process-isolated native/Wasm
  comparison, and associated manifest/fixture integrity checks are implemented and locally verified.

  1. Extract the operation dispatch and result serialization currently embedded in
   [`tests/crossval/alpha-crossval.test.ts`](tests/crossval/alpha-crossval.test.ts) into a pure
   new `tests/crossval/alpha-fixture-runner.ts`. It receives a selected fixture and returns only
   contracted observations: dtype, shape, logical values with documented tolerance, read-only/
   view/alias behavior, normalized error code, facade invariants, and diagnostics. **DONE
   locally:** the injected-API runner owns this operation and observation policy and is compiled
   by `npm run typecheck:harness` in CI.
2. Reuse that helper from the Vitest oracle and
   [`scripts/alpha-backend-snapshot.mjs`](scripts/alpha-backend-snapshot.mjs). Extend
   [`scripts/check-alpha-backend-parity.mjs`](scripts/check-alpha-backend-parity.mjs) from its
   compact hand-picked snapshot to contract-selected fixture families plus direct evidence; it
   must fail if either fresh native or forced-Wasm process cannot execute a selected case.
   **DONE locally:** both fresh processes execute and validate all 170 manifest-selected fixture
   IDs, compare exact metadata/facade/ownership/error/diagnostic observations, and use the shared
   dtype-aware numeric tolerance.
3. Keep the direct alpha evidence in [`docs/public-api-contract.json`](docs/public-api-contract.json),
   [`docs/tier1-compatibility.json`](docs/tier1-compatibility.json),
   [`tests/spec/alpha-public-api.test.ts`](tests/spec/alpha-public-api.test.ts),
   [`tests/spec/alpha-direct-evidence.test.ts`](tests/spec/alpha-direct-evidence.test.ts), and
   [`tests/spec/numeric-contract.test.ts`](tests/spec/numeric-contract.test.ts). Run the shared
   suite through native and forced Wasm in [`.github/workflows/ci.yml`](.github/workflows/ci.yml)
   from the same candidate artifacts. **DONE locally:** the existing native matrix and full-Wasm
   jobs build their candidate artifacts before the root suite, and the Wasm job runs the
     process-isolated comparison after both artifacts exist. The diagnostics probe compares
     JSON-escaped values so Windows path separators cannot hide a leaked working directory.

     The worker is bounded by a two-minute timeout and 16 MiB output limit, rejects
     missing/unexpected fixture keys, and validates the authoritative manifest fixture path,
     NumPy version, and corpus count. The manifest validator and legacy cross-validation suite
     also enforce fixture-source and `total_cases` integrity.

#### R4.2 — Add deterministic, manifest-bounded randomized NumPy differential coverage

**Status: DONE locally (2026-08-26).** The checked-in NumPy 2.2.6 corpus contains exactly 336
deterministic cases across all 50 `parity-tested` operations and eight non-empty families, while
the original 708 direct fixtures and 170-case alpha selection remain byte-for-byte and
behavior-for-behavior unchanged. The native and forced-Wasm root suites both pass 3,693 tests;
fresh process parity passes 170 direct plus 336 randomized observations using relaxed-SIMD Wasm
locally. This is source-checkout evidence, not hosted candidate proof. R4.3 is now the sole
remaining local R4 gate before candidate freeze.

**Scope and non-goals**

- Exercise only the supported package root and only combinations owned by a `parity-tested`
  record in [`docs/tier1-compatibility.json`](docs/tier1-compatibility.json). Do not infer a test
  matrix from the manifest's prose: add a small structured randomized contract and generate from
  that contract. A dtype, rank, layout, axis, special value, or error class is eligible only when
  the owning operation explicitly allows it.
- Preserve [`tests/crossval/fixtures.json`](tests/crossval/fixtures.json), its 708 direct NumPy
  cases, and the R4.1 selection of 170 cases byte-for-byte and behavior-for-behavior. The new
  corpus is additional discovery evidence, not a replacement for named direct evidence.
- Use checked-in NumPy 2.2.6 results. Ordinary tests must not invoke Python, install NumPy, or
  generate inputs at runtime. `Math.random`, Python's salted `hash()`, current time, platform
  ordering, and unseeded NumPy state are forbidden.
- Do not add `NdArrayLite`, experimental exports, unsupported dtypes/layouts, a generic arbitrary
  operation graph, exact NumPy error prose, or allocator-specific stride equality. Invalid inputs
  are eligible only for an already documented normalized error category; otherwise keep them in
  the existing direct contract.
- Keep the workload reviewable and CI-safe: exactly 336 initial cases, no operand above 256
  logical elements, no rank above three, no unbounded shape/product construction, and no corpus
  record above a validator-enforced serialized-size limit. Change those budgets only through a
  reviewed manifest edit, never as an incidental generator change.

**1. DONE locally — Declare and validate the randomized contract before generating cases**

1. Extend [`docs/tier1-compatibility.json`](docs/tier1-compatibility.json) with a top-level
   `randomizedReference` containing the schema version, NumPy version, corpus path, generator path,
   RNG algorithm, fixed seed-set ID, total case budget, operand-size bound, and family budgets.
   Start with 36 construction (6 per API), 36 shape/layout (9 per API), 30 indexing (10 per API),
   112 elementwise (7 per API), 78 reduction (6 per API), 16 joining (4 per API),
   16 linear-algebra (8 per API), and 12 conversion cases (6 per API): 336 total across all 50
   current `parity-tested` operations. Broadcasting cases remain attached to the elementwise
   operations that own them; the empty top-level `broadcasting` family is not evidence by itself.
2. Map each `parity-tested` operation exactly once through the top-level
   `randomizedReference.families` records. Centralizing the API lists avoids duplicating the same
   family policy across 50 evidence objects while the validator still rejects missing, duplicate,
   non-parity, or wrong-family ownership. None of the current 50 operations has an exemption. The
   structured family definition owns API names, per-API budget, permitted scenario classes, and
   explicit seeds and may narrow the existing support contract, never expand it.
3. Extend [`scripts/validate-tier1-compatibility.mjs`](scripts/validate-tier1-compatibility.mjs)
   to reject unknown or duplicate family IDs, missing operation mappings, unused declarations,
   mismatched API/family ownership, duplicate case IDs, wrong NumPy/schema/seed metadata,
   reused family seeds, undeclared scenario classes, malformed expected results, widened
   tolerances, ranks above three, over-budget operands or records, family/count drift, and a corpus
   not referenced by the randomized test. The validator must not accept an inapplicability reason
   that is empty or combined with family evidence, and completion must reject any such exemption
   for the current 50-operation manifest.
4. Add focused malformed-data coverage in a new
   `tests/spec/randomized-alpha-corpus.test.ts`.
   Test missing mappings, duplicate IDs, stale counts, out-of-scope API/family pairs, bad seed
   metadata, oversized shapes/records, and the valid checked-in manifest/corpus. Keep the core
   validator callable with injected data so these tests do not rewrite repository files.

**2. DONE locally — Generate a deterministic, reviewable NumPy corpus**

1. Extend [`tests/crossval/generate_crossval.py`](tests/crossval/generate_crossval.py) to write a
   separate new `tests/crossval/randomized-alpha-fixtures.json`
   atomically while leaving the existing direct output unchanged. The cohesive scenario builders
   live in new `tests/crossval/randomized_alpha.py`; the owning generator computes both documents
   before replacing either target and uses one temporary-file/flush/replace writer for both.
2. Use an explicit family seed table and derive one
   `numpy.random.Generator(numpy.random.PCG64(SeedSequence([family seed, API index])))` substream
   per API. Independent substreams prevent a new draw in one operation from cascading through the
   rest of its family. Do not derive seeds with Python `hash()`. Emit cases in a canonical
   `(family ID, API, scenario class, ordinal)` order with IDs such as
   `rnd-v1-<api>-<scenario>-<ordinal>`. Each record includes its family, API, seed ID, draw ordinal,
   scenario class, closed runner-operation ID, normalized input recipe(s), normalized invocation
   arguments/options, expected result or normalized error, and explicit comparison policy. The
   validator maps the public API to the allowed runner-operation IDs (for example, `sum` to
   `sumAll`/`sumAxis`) rather than trusting arbitrary executable names. The top level records the
   generator/schema/NumPy/RNG versions and exact counts.
3. Draw small values from reviewed domains rather than unrestricted floats: finite small integers
   and fractions for ordinary arithmetic; nonzero divisors where divide-by-zero is not the named
   class; safe exponents for `power`; representable values for casts/ranges; and separately named
   signed-zero, NaN, and infinity scenarios only where the manifest permits them. Shape generation
   must use a bounded catalog covering scalar, empty, rank-1, rank-2, and the specifically supported
   higher ranks, with compatible inner dimensions for `dot`/`matmul` and valid axes/indices.
4. Reuse the existing closed `group`/`op`/`args` fixture vocabulary instead of adding a second
   generic recipe interpreter. Reviewed operation IDs represent the supported transforms
   (`transpose`, `flatten_transposed`, reverse `getItem`, and declared broadcast cases), and the
   validator cross-checks every generated group/operation pair against the owning operation's
   selected direct fixture IDs rather than accepting the Cartesian product of separately declared
   groups and operations. This keeps rank/layout limits enforced by the stable facade and manifest.
5. Run the generator twice and require identical bytes and hashes. Also require that the direct
   `fixtures.json` hash is unchanged by this work. NumPy remains pinned by the existing
   requirements files; do not add another oracle dependency unless the generator demonstrably
   needs one.

**3. DONE locally — Reuse the stable runner without creating a second semantics layer**

1. Extend [`tests/crossval/alpha-fixture-runner.ts`](tests/crossval/alpha-fixture-runner.ts) with
   optional randomized provenance and explicit comparison policy on the existing fixture record.
   The existing operation dispatch already accepts the emitted closed arguments, so no second
   materializer or duplicate 50-API switch is needed. Number encoding, facade checks, and
   dtype-aware comparison remain shared.
2. Add root-only
   `tests/crossval/alpha-randomized-crossval.test.ts`.
   It loads the checked-in corpus, validates it against the manifest during module collection
   before defining cases, imports only `../../js/index.js`, and runs every case through `observeAlphaFixture`/
   `validateAlphaFixture`. A failure must print the stable case ID, family, API, seed/draw,
   scenario, normalized inputs, expected observation, and actual observation.
   Apply the same collection-time selection failure rule to the existing
   `tests/crossval/alpha-crossval.test.ts` and derive its direct fixture path
   from the manifest after rejecting paths outside the repository.
3. Make comparison policy explicit per case. Compare result kind, dtype, shape, logical C-order
   values, signed zero, NaN/infinity semantics, and documented facade/layout invariants. Use the
   existing float32 versus float64 tolerances unless a reviewed operation-specific rule is stored
   in the corpus. Do not compare NumPy's physical strides or prose messages, and do not silently
   widen a tolerance after a failure.
4. Expose focused package commands through [`package.json`](package.json) using
   [`scripts/run-vitest.mjs`](scripts/run-vitest.mjs), including native and forced-Wasm randomized
   runs. The normal full native and full forced-Wasm suites must continue to discover the new test
   automatically; focused commands are for diagnosis, not a weaker CI substitute.

**4. DONE locally — Bind the same corpus to fresh native and Wasm processes**

1. Extend [`scripts/alpha-backend-snapshot.mjs`](scripts/alpha-backend-snapshot.mjs) to load and
   validate both direct and randomized corpora and emit separately named observations. Preserve
   the current two-minute child timeout and 16 MiB output ceiling; fail before execution if the
   declared budget could exceed either bound.
2. Extend [`scripts/check-alpha-backend-parity.mjs`](scripts/check-alpha-backend-parity.mjs) so
   fresh native and forced-Wasm processes must select the same randomized IDs and produce the same
   contracted logical observations. Keep the stricter existing direct-fixture comparison intact;
   use the randomized comparison projection to exclude allocator-specific physical strides. Add a
   `--case <stable-id>` diagnostic path that still launches both fresh processes and rejects an ID
   absent from the checked-in corpus.
3. Treat backend unavailability, selection drift, missing/extra observations, invalid provenance,
   timeout, output overflow, or a family with zero executed cases as a hard failure. Do not mark a
   case skipped based on the active backend.

**5. DONE locally — Wire reproducibility, execution, and documentation into CI**

1. Update [`.github/workflows/ci.yml`](.github/workflows/ci.yml) so the pinned-Python fixture job
   regenerates and byte-compares the new corpus as well as the existing fixtures. The normal JS
   matrix executes the root-only randomized test against native builds, the full Wasm job executes
   it with forced Wasm, and the process-isolated parity step compares both built backends.
2. Document the corpus schema, seed/budget policy, regeneration command, single-case reproduction,
   minimization workflow, and CI ownership in [`docs/testing.md`](docs/testing.md),
   [`docs/compatibility.md`](docs/compatibility.md),
   [`docs/development.md`](docs/development.md), and
   [`docs/validation-dependency-map.md`](docs/validation-dependency-map.md). State clearly that
   randomized evidence is bounded breadth within the declared alpha subset, not full NumPy
   compatibility.
3. When a case finds a product defect, first preserve its case ID and minimize it into a named
   deterministic fixture or direct regression, then fix the owning `js/` or `src/` path and rerun
   both backends. Do not make the corpus pass by deleting the family, changing its seed, weakening
   comparison, or broadening tolerance. If the behavior is intentionally unsupported, narrow the
   manifest and user-facing compatibility text explicitly instead.

**Completed implementation order:** manifest schema and negative validator tests → deterministic generator
and checked-in corpus → shared runner/input recipe and root-only suite → process-isolated backend
comparison → CI/package commands → developer documentation → full validation. Keep each boundary
green before adding the next layer so a generator defect cannot masquerade as a runtime defect.

**Acceptance gates — DONE locally**

- All 50 current `parity-tested` operations have a valid randomized mapping with no exemptions;
  all eight non-empty operation families and every API meet their declared budgets; the corpus
  contains exactly 336 unique, canonically ordered, reachable cases and no out-of-scope scenario.
- Two consecutive pinned generations are byte-identical, the legacy direct fixture is unchanged,
  and CI's fixture-freshness diff covers both corpora.
- `npm run typecheck:harness`, the manifest/corpus validator tests, the full native suite, the full
  forced-Wasm suite, and `node scripts/check-alpha-backend-parity.mjs` all pass. The parity report
  names the direct and randomized counts separately and proves the expected native and Wasm tiers.
- The existing documentation link/generated-reference checks and `git diff --check` pass; the
  four developer documents name the same source-of-truth files and commands. R4.3's bounded claim
  checker remains the next packet and is not a hidden prerequisite for marking only R4.2 done.
- Any discovered discrepancy has a minimized deterministic regression and a product fix or an
  explicit compatibility-scope correction. R4.2 is not `DONE` while a failure is merely hidden by
  seed, budget, tolerance, skip, or evidence changes.

`NdArrayLite` is intentionally not a third Tier-1 backend. Do not spend alpha time making a
Native/Lite/Wasm matrix equal. If Lite is ever proposed for public dispatch, first add its exact
capability/identity/mutation cases to the public suite and make it meet the same adapter evidence
as native and Wasm; otherwise retain its isolated regression coverage only.

#### R4.3 — Replace vague stale-doc checks with bounded contract-claim checks

**Status: DONE locally.** The declaration, narrow checker, focused negative fixtures, package
command, compatibility-freshness CI gate, and canonical-document markers below are implemented.
The checker reports 35 declared current claims across all nine canonical documents without
interpreting unmarked historical narrative as a contract.

1. Keep [`scripts/check-doc-links.mjs`](scripts/check-doc-links.mjs) for links and
   [`scripts/generate-api-reference.mjs`](scripts/generate-api-reference.mjs) for generated API
   freshness. Do not add a repository-wide regex that guesses whether prose is stale.
2. Instead add a narrow claim checker (new `scripts/check-documentation-claims.mjs`) and a
   reviewed declaration (new `docs/documentation-claims.json`). Derive only volatile claims from
   [`package.json`](package.json), [`rust-toolchain.toml`](rust-toolchain.toml),
   [`docs/public-api-contract.json`](docs/public-api-contract.json),
   [`docs/tier1-compatibility.json`](docs/tier1-compatibility.json), and the fixture pins; make
   a marked version/count/contract claim in canonical docs fail when it disagrees.
3. Scope the checker to canonical user/developer documents: `README.md`, `PRODUCT.md`,
   `ROADMAP.md`, `docs/getting-started.md`, `docs/compatibility.md`, `docs/runtime-support.md`,
   `docs/api-reference.md`, `docs/alpha-limitations.md`, and `docs/releasing.md`. Exclude
   historical material (`CHANGELOG.md`, `docs/documentation.md`, old compatibility matrices, and
   `docs/perf-artifacts/**`) and represent current package version versus planned release version
   as separate typed claims rather than a false equality check.
4. Add a focused script test (new `tests/spec/documentation-claims.test.ts`), expose the check in
   `package.json`, run it in the documentation job in
   [`.github/workflows/ci.yml`](.github/workflows/ci.yml), and document the allowed claim markers
   in [`docs/development.md`](docs/development.md), [`docs/testing.md`](docs/testing.md), and
   [`docs/validation-dependency-map.md`](docs/validation-dependency-map.md). Migrate existing
   dynamic counts/versions only where they are user-facing or release-relevant; narrative
   historical text remains historical.

**Done when:** every declared marked current fact in the canonical documents is derived from its
named source, stale/malformed markers fail a focused test and CI, and historical narrative stays
outside the checker. **DONE locally**; immutable-candidate evidence remains owned by R1/R2/R4.2,
not by this documentation guard.

### R5 — Turn performance diagnostics into protected, operation-specific evidence (P1; Phase 7)

**Status: PARTIAL.** The current reports are useful diagnosis, not release claims. First make
the measurement artifact trustworthy, then optimize one dominant layer at a time. All benchmark
commands remain non-interactive: use existing `npm run bench...` scripts or `vitest bench --run`.

#### R5.1 — Establish a clean controlled benchmark baseline

**Status: PARTIAL.** Native and Wasm bindings now expose a clean full-SHA-or-null raw
identity; generated TypeScript records stable, experimental, and combined emitted-closure
identities; and the comparison report fails closed on stale/missing/mismatched provenance.
Comparison, Wasm, and memory scripts accept an installed package root and the retained-package
runner validates the immutable archive manifest before installing a disposable consumer.
Package-root resolution rejects linked runtime artifacts, `release:pack` verifies the clean
sidecar against all emitted closures, and the Wasm report records the actual selected flavor
files. All three report families now consume one versioned retained-manifest record and the same
fail-closed eligibility components; the runner has an injected no-npm boundary test. This closes
the R5.1-A artifact/provenance packet. [`benchmarks/baselines/README.md`](benchmarks/baselines/README.md)
remains correct: there is no protected controlled-host baseline.

**DONE locally (R5.1-A — artifact provenance and retained-package benchmark execution):** all
three workstreams and their focused report/runner tests below are complete. Do not start R5.2
kernel work until R5.1-B has controlled repetitions and accepted baselines: otherwise a faster
number could still compare different host conditions.

**Outcome contract.** Any comparison, Wasm, or memory report used for a baseline or release
decision may claim an established source/artifact match only when all three loaded layers—the
selected native or Wasm binding, the compiled JavaScript closure, and the package/archive
metadata—prove the same full, clean Git revision.
Any unavailable Git metadata, dirty source, stale generated identity, mismatched binding, modified
compiled file, custom/subset run, or checkout-mode report must fail closed with a specific
machine-readable reason. A retained-package run must never silently fall back to checkout `dist/`.

**Workstream A — build identities at the Rust boundary (DONE locally).** The shared Rust emitter
and both adapter exports are implemented. `crates/core/tests/build_identity.rs` now covers clean,
dirty/staged, no-Git, detached-HEAD, linked-worktree `.git`, ref/index mutation, and unchanged
second-observation behavior; `tests/spec/wasm-build-identity.test.ts` covers invalid and mixed
shipped flavor diagnostics.

1. Replace root [`build.rs`](build.rs)'s setup-only body with a small, testable provenance emitter.
   It may emit `NDARX_BUILD_IDENTITY=<full SHA>` only when Git resolves `HEAD` and reports a clean
   tracked/untracked worktree; detached heads are valid, absent Git/worktrees are not. Resolve a
   worktree `.git` file as well as a `.git` directory, use an explicit source-input watch set (or
   a similarly non-self-invalidating conservative rerun policy) that excludes generated build
   outputs, and never reuse a prior identity after a dirty rebuild. An
   unavailable or dirty source must compile with an explicit no-identity value, not a branch name,
   timestamp, abbreviated SHA, environment override, or best-effort guess.
2. Export that value from [`src/lib.rs`](src/lib.rs) as the raw
   `__ndarxBuildIdentity` property expected by [`js/loader.ts`](js/loader.ts). Extend the local
   raw-binding capability type with an optional, `unknown`-narrowed member before sanitizing it to
   `string | null`; do not widen the stable root API merely for diagnostics.
3. Add `crates/wasm/build.rs` with the same clean-SHA/no-identity contract,
   expose the same name from [`crates/wasm/src/lib.rs`](crates/wasm/src/lib.rs), and make
   [`scripts/build-wasm.mjs`](scripts/build-wasm.mjs) retain/verify it for scalar, SIMD, and
   relaxed-SIMD outputs. Native and every shipped Wasm flavor must report either the identical
   full SHA or no identity; a flavor-specific fallback is an error, not a separate provenance.

**Workstream B — compiled JavaScript closure identity (DONE locally).**

4. Add `scripts/write-build-identity.mjs` plus an ignored,
   atomically written `js/build-identity.ts` input. Before every `tsc`, the
   script must overwrite—not preserve—the current clean full SHA or `null`; it must run after
   `clean:ts` and before `tsc` from [`package.json`](package.json), and be invoked by
   [`scripts/run-vitest.mjs`](scripts/run-vitest.mjs) so source-mode tests never import a stale or
   missing module. Keep the generated source ignored, remove it on a clean failure path, and
   document that direct bare `tsc` is not a supported build entrypoint.
5. After TypeScript emits `dist/`, have the writer/finalizer record a versioned identity sidecar
   for the loaded JavaScript closure: full source SHA plus a deterministic SHA-256 over the
   relevant emitted `dist/**/*.js` graph, excluding the sidecar itself to avoid a self-reference.
   [`js/loader.ts`](js/loader.ts) must consume the generated identity through a narrow internal
   record and expose the binding/JavaScript comparison only to diagnostics and benchmark tooling.
   The report must recompute the closure digest from the actual files it imports; it must never
   trust timestamps, `process.cwd()`, or the sidecar alone. Preserve `showRuntime()`'s existing
   supported diagnostic shape unless an additive, documented field is necessary.

**Workstream C — fail-closed reports and exact-package execution (DONE locally).**

6. Replace the hard-coded JavaScript verdict in
   [`benchmarks/comparison-report.mjs`](benchmarks/comparison-report.mjs),
   [`benchmarks/wasm-report.mjs`](benchmarks/wasm-report.mjs), and
   [`benchmarks/wasm-report-worker.mjs`](benchmarks/wasm-report-worker.mjs). Extend
   [`benchmarks/comparison-schema.mjs`](benchmarks/comparison-schema.mjs) with explicit recorded
   components for native/Wasm identity, JavaScript identity, observed closure digest, package
   metadata/manifest digest, and report mode. Permit `javascriptSourceMatch: established` only
   when every recorded value derives from the loaded artifact and agrees with the clean revision.
   Retain a canonical ordered reasons list so missing identity, stale JS, dirty source, custom
   manifest, subset, skipped NumPy, and quick mode remain independently visible. Update
   [`benchmarks/environment.mjs`](benchmarks/environment.mjs) and the memory path to propagate the
   same provenance rather than inventing a parallel policy.
   **DONE locally:** comparison, Wasm, and memory use
   `scripts/artifact-provenance.mjs` for the retained-record parser and the ordered shared
   source/artifact eligibility prerequisite. Wasm adds both selected binding identities; memory
   adds its loaded native identity. Report-specific selection reasons remain comparison-owned.
7. Give comparison, Wasm-worker, and memory entrypoints an explicit `--package-root <path>` mode.
   Resolve package metadata, JavaScript closure, optional native package, and Wasm artifacts below
   that root only; reject traversal, incomplete package roots, and any checkout fallback. Add
   `scripts/benchmark-retained-package.mjs` that reads
   the immutable `release-packages/manifest.json` through the
   existing release-archive validator, installs the exact root/platform archives into a fresh
   temporary consumer, and launches the reports there. It must record every archive SHA-256 and
   leave retained archives untouched; this becomes the only mode eligible for a release decision.

   **DONE locally:** all three entrypoints load below an explicit installed package root, reject
   the checkout as that root, validate the same retained-manifest record, and retain the same
   package/archive/loaded-artifact eligibility boundary. A plain installed directory remains
   diagnostic.

**Tests, documentation, and acceptance (DONE locally).**

8. Add focused build-identity and report tests (new
   `tests/spec/build-identity.test.ts` plus extensions to
   [`tests/spec/loader-strategy.test.ts`](tests/spec/loader-strategy.test.ts),
   [`tests/spec/runtime-support.test.ts`](tests/spec/runtime-support.test.ts),
   [`benchmarks/comparison-schema.test.mjs`](benchmarks/comparison-schema.test.mjs), and
   [`tests/spec/benchmark-comparison-schema.test.ts`](tests/spec/benchmark-comparison-schema.test.ts)).
   Cover clean match; dirty/no-Git identity; stale generated JS; one mismatched native/Wasm flavor;
   changed emitted closure; forged sidecar; malformed package root; and a retained package run
   that proves its child process did not load checkout files. Use fixture directories and injected
   child-process/file-system seams—never mutate the real checkout or retained artifacts during a
   unit test.
   **DONE locally:** JavaScript clean/dirty/no-Git identity, stale closure, forged sidecar,
   incomplete and linked package roots, comparison-schema mismatch, selected/mismatched Wasm
   flavors, Rust dirty/index/ref/detached/linked-worktree identity, and the injected retained
   runner boundary all have focused tests. The runner test proves each launched suite receives
   only its installed package root and validated release record, leaves the archive bytes
   unchanged, rejects passthrough overrides of those runner-owned arguments, and never receives a
   checkout runtime argument; package-root resolver tests cover link escapes independently. The
   shared policy is unit-tested directly rather than copied into schema tests.
9. **DONE locally.** Updated [`docs/benchmarking.md`](docs/benchmarking.md),
   [`docs/performance-catch-up-plan.md`](docs/performance-catch-up-plan.md),
   [`docs/development.md`](docs/development.md), [`docs/releasing.md`](docs/releasing.md), and
   [`docs/validation-dependency-map.md`](docs/validation-dependency-map.md) to distinguish local
   diagnostics from eligible retained-package evidence. Add the source files and CI hooks to the
   source inventory and validation map. Required verification is native plus forced-Wasm focused
   identity/report tests, the benchmark schema suite, `npm run build:rs`, all three Wasm builds,
   `npm run build:ts`, package smoke in package-root mode, `npm run api:check`,
   `npm run typecheck:public`, `npm run adapter:check`, documentation links, and `git diff --check`.
   The focused command list now includes the Rust emitter, Wasm identity, retained-runner, and
   claim-checker tests.

**Non-goals for R5.1-A.** Do not tune kernels, publish a benchmark floor, auto-refresh any
baseline, alter the stable public facade, make Lite a third production backend, or treat a clean
checkout-mode report as retained-package evidence. Controlled-host repetitions, MAD gating, and
accepted baselines remain R5.1-B; only after those gates are real should R5.2 optimize a measured
hot path.

#### R5.1-B — Controlled baseline and enforcement (BLOCKED; tooling DONE locally)

**Status: BLOCKED by the absence of a controlled host, retained repeated observations, and reviewed
baselines.** The local gate and diagnostic tooling is now implemented, but R5.1-B is not complete
until the external host and baseline evidence exist. R5.1-A is complete; R5.1-B must now collect controlled retained-package evidence and
turn reviewed results into explicit regression policy. It must not reuse checkout diagnostics or
auto-accept a fresh machine as a baseline.

1. On a controlled host, retain three fixed-one-thread and three inherited-thread full reports
   from the same package build, keeping the policies and Wasm flavors separate. Reject every
   decision row above 5% median absolute deviation. Bind reviewed native, per-flavor Wasm, and
   repeat-workload memory baselines under [`benchmarks/baselines/`](benchmarks/baselines/) to the
   exact host/tier/identity; never auto-refresh. Extend
   [`benchmarks/regression.mjs`](benchmarks/regression.mjs) and the memory guard only as needed to
   fail closed against those baselines, including the 10% steady-state/peak-RSS beta policy.
   **DONE locally:** gate-mode runs now require a clean worktree, a full native build identity
   matching the current source SHA, three distinct baseline files, unique UUID observation IDs,
   one shared source/native/JavaScript identity across those observations, and baseline files whose
   own clean source/native/JavaScript identities agree. Repeated `--save` runs treat only the
   evidence directory as output; gate runs still require the complete worktree to be clean.
   **OPEN:** the controlled retained repetitions, memory
   baseline extension, and reviewed files still require the dedicated host.
2. Keep [`.github/workflows/bench-regression.yml`](.github/workflows/bench-regression.yml)
   trend-only. **DONE locally:** `.github/workflows/benchmark-gate.yml` now takes explicit
   accepted baseline paths and runs only on the `self-hosted, ndarx-benchmark` label; its
   cross-platform launcher enforces baseline path containment/tracking and the required count,
   while the regression runner rejects missing files before timing, and it never substitutes
   `ubuntu-latest`. **DONE locally:**
   `benchmarks/diagnostic-slices.mjs` generates a strict-schema custom manifest with deterministic
   threshold-adjacent size neighbors plus a provenance/layout sidecar. Its output is explicitly
   report-only; promotion into [`benchmarks/comparison-cases.json`](benchmarks/comparison-cases.json)
   remains a reviewed action, and planned strided layouts are not silently treated as measured.
   This local tooling checkpoint was verified on 2026-08-29; it does not alter the blocked
   controlled-host status.
3. Record the actual selected host policy and thresholds in
   [`docs/benchmarking.md`](docs/benchmarking.md),
   [`docs/performance-catch-up-plan.md`](docs/performance-catch-up-plan.md),
   [`docs/architecture.md`](docs/architecture.md), [`docs/releasing.md`](docs/releasing.md),
   [`ROADMAP.md`](ROADMAP.md), and runtime diagnostics where the selected backend is
   user-relevant. **DONE locally:** those documents now describe the fixed 10% regression,
   5% baseline-MAD, three-baseline policy, explicit runner label, and report-only slice boundary.
   **OPEN:** record the real host's CPU/OS/power/toolchain profile and accepted baseline identities
   after the controlled host is provisioned.

#### R5.2 — Work through the measured kernel backlog

**Status: BLOCKED by R5.1-B.** Preserve current wins and do not select a kernel, crossover, or
threading policy from checkout diagnostics or an unaccepted host.

| Priority target | Change only after layer profiling | Primary source owners | Required preservation evidence |
|---|---|---|---|
| Matmul | Preserve the current general 128-row policy until a 64/128/256/512/1024, tall/wide/batched diagnostic matrix proves a better crossover; then compare `matrixmultiply`, faer, and a packageable tuned BLAS, never wrapping a self-threading backend in outer Rayon. | [`crates/core/src/blas.rs`](crates/core/src/blas.rs), [`crates/core/src/tuning.rs`](crates/core/src/tuning.rs), [`benchmarks/linalg.bench.ts`](benchmarks/linalg.bench.ts), root/core Cargo manifests; if exposing backend identity, then `src/lib.rs`, `crates/wasm/src/lib.rs`, `js/loader.ts`, and `js/diagnostics.ts`. | Core boundary-dispatch/matmul tests plus native/Wasm correctness, fixed 256/512 >=80% of NumPy, stable >=95% of experimental, inherited MAD <=5%, and no add/reduction/join/memory canary regression. |
| Allocating add / `astype` / materialization | Separate facade, adapter, allocation, core kernel, and result-wrap time; remove a copy only with preserved storage layout ownership and general fallback behavior. | [`js/stable-api.ts`](js/stable-api.ts), `src/lib.rs`, [`crates/core/src/ufunc.rs`](crates/core/src/ufunc.rs), [`crates/core/src/ndarray.rs`](crates/core/src/ndarray.rs), [`crates/core/src/pool.rs`](crates/core/src/pool.rs), and dtype/cast core owners. | Same-shape/broadcast/strided/aliasing/integer/Wasm tests; protect the strong 1M add canary and the bounded-memory check. |
| Concatenate | Measure pair snapshot, list marshalling, allocation, lock order, and copies; consider an internal two-source adapter only if marshalling dominates, always delegating to the same core operation. | `js/stable-api.ts`, `src/lib.rs`, `crates/wasm/src/lib.rs`, [`crates/core/src/concat.rs`](crates/core/src/concat.rs). | Axis/promotion/strided/empty/aliasing/multi-input tests; stable bulk >= matched JavaScript baseline and >=95% of experimental. |
| Sort | Separate finite scan, copy, comparator, parallel sort, storage construction, and wrapping; retain NaN-last/signed-zero semantics before a finite fast path or dependency. | [`crates/core/src/sort.rs`](crates/core/src/sort.rs), `ndarray.rs`, `pool.rs`. | Exact ordering/membership/axis/dtype/allocation tests; 1K canary and memory remain protected. Keep it experimental until it earns a contract decision. |
| Indexing | First build fair `take` cases with the same source/index/allocation contract; only consider a typed-index binding when marshalling demonstrably dominates. | `js/stable-api.ts`, `src/lib.rs`, `crates/wasm/src/lib.rs`, and the relevant core indexing path. | Negative-index/bounds/axis/snapshot tests; no public `Int32Array`/`BigInt64Array` shortcut solely for a benchmark. |
| Wasm fallback | Measure each scalar/SIMD/relaxed-SIMD flavor separately and separate conversion/wrapping from core execution; prefer shared-core or SIMD compilation before a Wasm-only kernel. | `crates/wasm/src/lib.rs`, shared core kernels, [`scripts/build-wasm.mjs`](scripts/build-wasm.mjs), `js/loader.ts`, [`benchmarks/wasm-report.mjs`](benchmarks/wasm-report.mjs), [`benchmarks/wasm-report-worker.mjs`](benchmarks/wasm-report-worker.mjs). | All shipped flavors pass the full root contract and package smoke; improve add/take/matmul without hurting reductions, memory, scalar fallback, or loading. |

For the indexing row, first add the matched `take` workload to
[`benchmarks/comparison-cases.json`](benchmarks/comparison-cases.json),
[`benchmarks/comparison-schema.mjs`](benchmarks/comparison-schema.mjs),
[`benchmarks/comparison-report.mjs`](benchmarks/comparison-report.mjs), and
[`benchmarks/numpy-baseline.py`](benchmarks/numpy-baseline.py), with schema failures in both
benchmark schema tests. Preserve public behavior with
[`tests/spec/advanced-indexing.test.ts`](tests/spec/advanced-indexing.test.ts),
[`tests/spec/public-array-contract.test.ts`](tests/spec/public-array-contract.test.ts), and
cross-validation before profiling the gather/output core path. For every accepted workstream
change, run the focused Rust/TypeScript tests, native and forced-Wasm contract suites, the full
canonical comparison report, the protected regression comparison, and the memory guard from the
same built candidate; a fast benchmark alone is not acceptance evidence.

**Done when:** the exact release artifact has repeatable, source-matched, operation-aligned
native and per-flavor Wasm reports; protected baselines fail closed on regression; and only
measured general policies, never literal benchmark tricks, enter the codebase. The complete
matmul-backend selection is a beta gate, not a prerequisite for an honest alpha.

### R6 — Operate an alpha, then earn beta scope from evidence (P0/P1; Phase 7 and M6–M8)

**Status: OPEN.** These are operational milestones, so some owners are external systems rather
than source files. Repository changes must not pretend that a protected environment, npm
publisher, archive installation, or external user report has happened.

#### R6.1 — `0.1.0-alpha.1`

**Status: OPEN.** R3's remaining broad architecture cleanup is not an alpha prerequisite. The
local conformance/documentation gates, the frozen candidate, R1 exact-SHA evidence, and R2 exact
archive promotion are prerequisites.

1. After the remaining local alpha gates in R4 are complete, create the frozen
   release-candidate change described in R2.1. Update the synchronized version owners, add a
   factual alpha section to [`CHANGELOG.md`](CHANGELOG.md), and complete
   [`docs/alpha-release-checklist.md`](docs/alpha-release-checklist.md). Keep known limitations
   in [`docs/alpha-limitations.md`](docs/alpha-limitations.md), not in a vague release note. Then
   complete R1 and R2.2-R2.4 on that exact commit; any later source or release-input edit creates
   a new candidate. If `alpha.1` will make a retained performance claim, R5.1-A and R5.1-B are
   additional prerequisites; otherwise they remain mandatory beta-path work.
2. Give the single manifest-bound retained bundle to two independent users on different
   environments. Their reports
   use [`.github/ISSUE_TEMPLATE/alpha-canary.yml`](.github/ISSUE_TEMPLATE/alpha-canary.yml) and
   must cite the archive-manifest digest, empty-project install, documented preprocessing example,
   diagnostics, backend, Node/OS/libc, and whether they used natural native or Wasm fallback.
3. Resolve every severity-0/1 report on a new SHA and newly retained archives. Only then tag the
   candidate and run the protected `next` promotion path in `release.yml`. The tag path must
   download and verify the approved candidate bundle and must not rebuild or repack it. After publication,
   run [`scripts/verify-published-release.mjs`](scripts/verify-published-release.mjs) and activate
   the public install wording in [`README.md`](README.md) and
   [`docs/getting-started.md`](docs/getting-started.md).
4. Treat the protected GitHub `npm-publication` environment, all eight npm package names, the one
   approved `alpha.1` bootstrap credential, `NDARX_PROVENANCE_MODE`, and trusted-publisher/OIDC
   configuration as external-only evidence. After the first publication, configure the publisher
   for every package, revoke the bootstrap credential, and retain the post-publish JSON report;
   `latest` must never move during alpha.

#### R6.2 — Alpha operation (M7)

**Status: OPEN; starts only after the verified `alpha.1` publication.**

Ship at least `alpha.2` and later focused corrections through the trusted publisher only. Track
reports by contract cell/backend/platform/severity in the issue tracker; keep the user-facing
process in [`CONTRIBUTING.md`](CONTRIBUTING.md), [`SECURITY.md`](SECURITY.md),
[`docs/releasing.md`](docs/releasing.md), and the checklist. Re-run the controlled comparison and
memory report from the exact published artifact, conduct one withdrawal/forward-fix drill with
the release scripts, and use real canary workload/interchange requests to decide beta work. Do
not expand the root merely because an experimental analogue has a familiar NumPy name.

#### R6.3 — Beta hardening (M8; starts only after the M7 exit)

**Status: OPEN; blocked by the M7 adoption and soak exit.**

1. Freeze the supported-root, dtype, error, Node/OS, and SemVer/deprecation policy in
   [`PRODUCT.md`](PRODUCT.md), [`ROADMAP.md`](ROADMAP.md),
   [`docs/public-api-contract.json`](docs/public-api-contract.json),
   [`docs/tier1-compatibility.json`](docs/tier1-compatibility.json),
   [`docs/versioning.md`](docs/versioning.md), and [`docs/releasing.md`](docs/releasing.md).
   Update [`scripts/release-policy.mjs`](scripts/release-policy.mjs) and `release.yml` so beta
   prereleases are accepted only after that reviewed policy change.
2. Complete or deliberately narrow the final nine-real-dtype matrix at its true owners:
   `crates/core/src/dtype.rs`, `crates/core/src/codec.rs`, `ufunc.rs`, `reduce.rs`, indexing and
   linalg modules, both adapters, `js/dtypes.ts`, stable declarations, and the manifest/fixture
   suites. Every promoted dtype needs exact scalar, cast/promotion, overflow, reduction,
   indexing, and round-trip behavior on all claimed backends.
3. Choose exactly one real interoperability path from alpha evidence. For `.npy`/`.npz`, create a
   dedicated checked core parser/writer module (new `crates/core/src/npy.rs` or `npz.rs`) with
   registration in the core/adapters and stable `js/interop.ts` wiring; for Arrow, promote the
   currently optional [`js/interop.ts`](js/interop.ts) path with explicit dtype/copy/error rules.
   In either case add malformed-input, size-limit, security, round-trip, native/Wasm policy, and
   NumPy/Arrow fixture tests before adding it to the root contract. Do not ship both shallowly.
4. Complete R3 architecture exit, R5 controlled performance/memory gates, release notices/SBOM
   and attestations, exact-package conformance on every declared platform, and the public
   withdrawal/forward-fix rehearsal. Beta requires at least three alpha releases, five external
   applications across three OS families and both Node majors, and a 30-day window with no open
   severity-0/1 issue.

**Done when:** alpha and beta are earned by retained evidence and external use, not by a version
string. `0.1.0-beta.1` remains blocked until every M8 exit in [`ROADMAP.md`](ROADMAP.md) is
attached to the exact candidate.

The key strategic change is to stop asking “How much of NumPy has a matching name?” and start asking “Which numerical Node workflows can users depend on without knowing which backend executed them?”

No repository files were changed during the original audit that produced this plan. The recovery
history was status-reconciled on 2026-08-03, and the active remaining-work map was audited again
on 2026-08-26. Implementation history belongs in [`CHANGELOG.md`](CHANGELOG.md); milestone status
must stay synchronized with [`ROADMAP.md`](ROADMAP.md) and behavior with the canonical developer
docs.
