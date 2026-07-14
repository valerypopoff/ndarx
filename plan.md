# Critical findings (pre-recovery snapshot)

> **Execution status (2026-07-14):** This document preserves the audit that initiated the
> recovery work. The findings below describe the checkout before that work and are not current
> release blockers. The implemented product contract and remaining gates now live in
> [`PRODUCT.md`](PRODUCT.md), [`ROADMAP.md`](ROADMAP.md), and the canonical documents under
> [`docs/`](docs/).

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

- Freeze new APIs and performance optimizations.
- Create a concise `PRODUCT.md` defining the user, workload, Tier-1 API, supported dtypes, non-goals and alpha exit criteria.
- Decide whether Wasm is a Node fallback or a future browser product.
- Pin one NumPy reference version—using the existing 2.2.6 fixtures initially is simplest.
- Replace “97% compatible” positioning with an accurate prototype-status statement.
- Decide whether the existing `TUNING.md` and `refactor.md` deletions are intentional; migrate useful unfinished items rather than blindly restoring “completed” plans.
- Create a current roadmap instead of embedding phase history in the manual.

Exit: an agreed product contract that tells you what not to build.

## Phase 1 — Sound storage and scalar semantics

Estimated: 1–3 weeks; this has the most uncertainty.

- Replace the pool’s cross-type `Vec` ownership conversions.
- Redesign shared storage and view mutation around a documented soundness model.
- Disable or copy through unsafe zero-copy paths until their invariants are proven.
- Add checked shape, stride, offset and byte-size arithmetic.
- Fuzz construction, slicing, reshaping, broadcasting and mutation.
- Add Miri-compatible storage/view tests and a Linux sanitizer job.
- Decide complex and 64-bit integer contracts; correct exports and documentation immediately if they are deferred.
- Add aliasing tests: base/view mutation, overlapping views, immutable exposure, `out=`, reshape and external buffer lifetime.

Exit: storage is sound by construction, not merely covered by passing functional tests.

## Phase 2 — Reproducible green engineering baseline

Estimated: 3–5 days.

- Pin Rust with `rust-toolchain.toml`.
- Track a reviewed `Cargo.lock` for reproducible npm/native builds.
- Apply formatting and resolve current Clippy failures.
- Clean output directories before compilation.
- Remove tracked generated JS/source maps and local-only configuration.
- Fix compatibility CI so it builds required artifacts first.
- Test the declared Node support range—18, 20 and 22—or raise the minimum.
- Add checks for default and optional Rust features.
- Upgrade Vitest/coverage and isolate or remove legacy benchmark-only dependencies causing dev advisories.
- Add production npm audit and reviewed Rust audit checks.

Exit: a clean clone passes every required check using pinned tooling, without relying on local artifacts.

## Phase 3 — Make package assembly boring and deterministic

Estimated: 4–7 days.

- Choose one platform-package naming convention and generate loader, optional dependencies and manifests from the same source.
- Keep target binaries only in their platform packages.
- Explicitly build and include the Wasm fallback, or stop advertising it.
- Define a minimal root-package `files` contract.
- Add `exports`, types, repository/homepage/bugs metadata and LICENSE.
- Replace implicit prepublish behavior with explicit build, assemble, verify and publish steps.
- Remove swallowed publication failures and duplicate publishing.
- Enforce tag, npm package, Cargo and platform-package version equality.
- Add clean tarball tests that install into an empty project and verify:
  - CommonJS import.
  - Named exports and type declarations.
  - Native execution.
  - Forced-Wasm fallback.
  - Missing-platform-package errors.
  - Node 22/24 behavior.

Exit: the exact tested tarball is the tarball published, and every required artifact is present exactly once.

## Phase 4 — Build an evidence-backed compatibility contract

Estimated: 1–2 weeks for the Tier-1 surface.

Replace the binary matrix status with:

- `exists`
- `supported subset`
- `parity-tested`
- `intentional analogue`
- `stub`
- `unsupported`

For every Tier-1 operation, store:

- Supported arguments.
- Dtypes.
- Shapes and layouts.
- Native/Lite/Wasm support.
- Known deviations.
- Direct test and NumPy-fixture identifiers.

Make CI reject any `parity-tested` entry without mapped evidence. Remove or downgrade `memmap`, fake DLPack, datetime aliases, `fromfile`, Array API and introspection stubs.

Exit: every supported claim has direct behavioral evidence, and no throwing or approximate implementation is called NumPy-compatible.

## Phase 5 — Consolidate the architecture and public types

Estimated: 2–4 weeks, potentially incremental.

- Define one public `NDArray` facade/interface with stable identity.
- Make `NdArrayLite` an internal storage/backend optimization.
- Centralize promotion and dispatch rules.
- Treat Rust as the Tier-1 semantic owner.
- Split `p2-core.ts` into construction, indexing, reductions, linalg, I/O and experimental compatibility modules.
- Generate or contract-test N-API and Wasm adapter parity.
- Replace `NdArrayLike = any` with precise input, dtype, shape and result types.
- Define a stable error taxonomy.
- Add backend diagnostics without exposing backend-dependent semantics.
- Keep long-tail JS compatibility functions behind an explicit experimental entry point if they remain.

Exit: users cannot observe semantic or concrete-type differences merely because an array crossed a dispatch threshold.

## Phase 6 — Conformance, memory and documentation

Estimated: 2–3 weeks.

Expand tests around risk rather than raw count:

- Dtype × layout × axis × broadcasting matrices.
- Empty and zero-dimensional arrays.
- Non-contiguous and negative-stride views.
- Overlapping mutation and `out=`.
- NaN, infinity, signed zero and overflow.
- Shape arithmetic and hostile allocation sizes.
- Native/Lite/Wasm differential tests.
- NumPy randomized differential tests.
- Bounded-memory loops and temporary-heavy pipelines.
- Tarball-level consumer tests.

Rewrite the docs into canonical, smaller documents:

- `README.md`: two-minute quick start, status and limitations.
- `docs/getting-started.md`
- `docs/architecture.md`
- `docs/development.md`
- `docs/testing.md`
- `docs/compatibility.md`
- `docs/benchmarking.md`
- `docs/releasing.md`
- Generated API reference.
- `examples/`
- `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`.

Add link checks, executable examples, generated-matrix drift and stale version/count checks. Per your repo instruction, every code change affecting behavior or ownership should update the relevant developer documentation in the same change.

Exit: a new contributor can find the owning code path and a new user can complete a realistic workflow without reading historical phase notes.

## Phase 7 — Honest performance work and alpha release

Estimated: ongoing after correctness gates hold.

- Rebuild separate, environment-matched native and Wasm baselines.
- Fail when a required baseline is missing or incomparable.
- Record compiler, target features, hardware, Node and backend.
- Benchmark general workload families and randomized slices, not exact literals.
- Prioritize current broad gaps: non-contiguous materialization, `astype`, allocating ufuncs, sorting, matmul and temporary memory.
- Protect correctness and memory before median runtime.
- Publish `0.1.0-alpha.1`, not a stable release.
- Recruit 2–3 canary users doing actual Node preprocessing.
- Expand the API only from observed workload demand.

Exit: reproducible installation plus successful real use, not an API-count milestone.

## Suggested first four work packets

1. **Baseline/truth:** product charter, supported versions, pinned toolchain, lockfile, green format/Clippy/CI, and matching docs.
2. **Storage safety:** pool allocation replacement, shared-view mutation model, overflow checks, Miri/fuzz coverage.
3. **Compatibility reset:** Tier-1 manifest, honest statuses, complex/int64 decisions, removal of false claims.
4. **Distribution:** loader/package naming, clean tarball, native/Wasm install smoke and deterministic release workflow.

The key strategic change is to stop asking “How much of NumPy has a matching name?” and start asking “Which numerical Node workflows can users depend on without knowing which backend executed them?”

No repository files were changed during the original audit that produced this plan. The later
implementation is recorded in [`CHANGELOG.md`](CHANGELOG.md) and the canonical developer docs.
