# Safety testing

This is the canonical guide for ndarx memory-safety checks and fuzzing. The ordinary build, lint, unit, JavaScript, compatibility, audit, and package checks are documented in [`development.md`](development.md). None of the checks below proves that the implementation is sound; each exercises a bounded set of code paths under a different detector.

## Supported alpha contract gates

The supported `ndarx` root and the broad `ndarx/experimental` surface are
different test domains. `tests/spec/alpha-public-api.test.ts` snapshots the
exact root exports and 23-member null-rooted array facade, checks immutable
metadata, one-read snapshots of caller-owned data/shapes/options/indices/join
lists, trusted raw-array boundaries, dtype/value/layout/option guards,
normalized hostile errors, and explicit rank-zero result deviations.
`tests/crossval/alpha-crossval.test.ts` imports
only `js/index.ts` and executes every NumPy fixture ID referenced by the 50
`parity-tested` manifest records. The manifest validator requires that stable
runner and rejects experimental imports as parity evidence.
The direct suite derives its fixture path from `numpyReference` after checking
that the resolved path stays inside the repository, then fails during module
collection if the manifest cannot resolve every selected ID exactly once.
`tests/crossval/alpha-fixture-runner.ts` owns fixture selection, root-operation
execution, special-number serialization, dtype-aware NumPy tolerances, and the
array metadata/facade observation schema. It has no backend or test-runner side
effects: Vitest injects `js/index.ts`, while `scripts/alpha-backend-snapshot.mjs`
injects `dist/index.js` in fresh native and forced-Wasm processes. The snapshot
therefore covers the same manifest-selected fixtures as the oracle instead of a
second hand-written workload. It also uses the shared alias/view, read-only
facade, normalized-error, and immutable diagnostics observations.
The manifest validator and both consumers verify `numpyReference.fixtureFile`,
its NumPy version, and the corpus count before selecting cases, so a regenerated
fixture file cannot silently drift away from the compatibility record. The
legacy cross-validation suite also checks the fixture corpus count metadata
against the records it actually loaded. Runtime diagnostic sanitization checks
compare JSON-escaped values, including Windows paths, so platform-specific
escaping cannot hide a path leak.
The parity driver bounds each fresh worker to two minutes and a 16 MiB JSON
result, and rejects both missing and unexpected fixture keys so a hung or
truncated worker cannot look like a partial pass.

`scripts/run-vitest.mjs`, which owns `npm run test:ci` and the forced-Wasm
variant, defaults to one Vitest worker. Full validation combines fresh-process
native/package contracts with exhaustive million-element layout checks; an
unconstrained fork count can close a child IPC channel before the affected
contract reports its result on high-core Windows hosts. A maintainer explicitly
investigating parallelism can append `-- --maxWorkers=N`. Vitest 4 removed the
minimum worker option. The selected tests stay the same.

The build-identity suite deletes only its own `mkdtemp` fixtures, with five
bounded filesystem retries for short-lived Windows/Git handle locks. Cleanup
failure still fails the test; retries do not rerun or suppress source-identity
assertions.

`tests/crossval/randomized-alpha-fixtures.json` adds 336 deterministic NumPy
2.2.6 cases across all 50 `parity-tested` APIs. Its eight family maps, fixed
PCG64 seed substreams, per-API budgets, scenario vocabulary, 256-element
operand bound, rank-three bound, and 32 KiB record bound are owned by
`randomizedReference` in `docs/tier1-compatibility.json`.
`tests/crossval/alpha-randomized-crossval.test.ts` loads those checked-in
records through the same stable runner, resolving both breadth and direct
fixture paths from the manifest after rejecting paths outside the repository;
it never invokes Python or chooses new inputs at test time. It validates the
complete contract during module collection, before defining or executing
per-case tests. The validator rejects
missing/duplicate API ownership, stale metadata/counts, reused family seeds,
group/operation pairs absent from the API's selected direct evidence, malformed
expected-result records, undeclared scenarios, non-canonical ordering,
rank/size overflow, and widened tolerances before the corpus is evidence.
Its traversal is iterative and rejects cyclic or shared injected containers, so
a malformed diagnostic input cannot consume the validator call stack.
Nested `tolist` observations and integer/index results compare exactly. The
direct 204-case snapshot keeps exact reviewed metadata comparison. Randomized
native/Wasm comparison excludes allocator-specific physical stride values but
still compares result kind, dtype, shape, logical values, facade invariants,
view/contiguity flags, size, and byte metadata.
The fresh-process checker also rejects unknown worker arguments and requires
the selected IDs and per-family execution counts to match the checked-in
corpus exactly, so two identically incomplete backend snapshots cannot pass.
Both workers resolve the direct and randomized fixture paths from the validated
manifest rather than maintaining parallel path constants.

Run the focused contract through both backends after changing the supported
facade, types, compatibility records, or fixtures:

```bash
npm run build:ts
npm run api:check
npm run adapter:check
npm run typecheck:public
npm run typecheck:harness
npm run compat:validate
npm run test:crossval:randomized
npm run test:crossval:randomized:wasm
npx vitest run tests/spec/alpha-public-api.test.ts tests/crossval/alpha-crossval.test.ts
node scripts/run-vitest.mjs --force-wasm tests/spec/alpha-public-api.test.ts tests/crossval/alpha-crossval.test.ts
node scripts/check-alpha-backend-parity.mjs
```

To reproduce one randomized discrepancy through fresh native and forced-Wasm
processes, use its stable checked-in ID:

```bash
node scripts/check-alpha-backend-parity.mjs --case rnd-v1-add-broadcast-02
```

Preserve a failing ID, minimize it into a named direct fixture or focused
regression, and then fix the owning behavior. Do not delete a scenario, change
its family seed, widen tolerance, or skip one backend to make the corpus green.

`api:check` includes fresh-process root-first and experimental-first probes. It
snapshots the direct raw native or Wasm binding before loading the root, proving
that a supported import does not alter raw exports or prototype descriptors;
the broad prototype installer belongs to the experimental import. CI runs this
probe through both its native matrix and the forced-Wasm job, including the
assertion that the supported root does not initialize experimental-only dtype
policy. The backend parity snapshot covers only contracted root behavior and
facade invariants. Every selected fixture must independently satisfy the NumPy
oracle in both processes; native/Wasm metadata and facade observations compare
exactly, while numeric values use the same float32/float64 tolerances as the
oracle. This deliberately permits backend-level transcendental rounding noise
that remains inside the documented parity tolerance.

`tests/spec/phase-a-api-contract.test.ts` also imports generated `dist/` modules in fresh Node
processes. Its build freshness check watches every TypeScript source file, so package-entrypoint
tests cannot accidentally exercise a stale `dist/` after an experimental-domain move. The
experimental probe verifies that the `p2Array` namespace retains its construction and deferred
array helpers in the generated package.

`adapter:check` is a separate raw-boundary gate. It snapshots the direct native and forced-Wasm
bindings before any TypeScript facade or experimental prototype code runs, walks the complete raw
`NdArray` prototype chain, and checks every top-level export/member against
[`adapter-capabilities.json`](adapter-capabilities.json).
Required capabilities must be present on both tiers; optional accelerators may differ; diagnostic
and raw-storage exposures remain outside the supported contract, required descriptor kinds must
match, and any present `toF64View` must resolve to `null` on both base and transposed raw arrays.
Run it only after building both artifacts, so a missing Wasm directory cannot be mistaken for a
classified capability gap.
The in-place arithmetic methods are present in both fresh raw bindings: array operands
(`addInPlace`, `subtractInPlace`, `multiplyInPlace`, `divideInPlace`) and scalar operands
(`addScalarInPlace`, `subtractScalarInPlace`, `multiplyScalarInPlace`, `divideScalarInPlace`).
The five unary writers (`negativeInto`, `absInto`, `sqrtInto`, `expInto`, and `logInto`) are also
present in both raw bindings. The raw adapter check confirms only that capability presence. The
focused ufunc suite runs the in-place methods through the experimental facade in native and
forced-Wasm processes, validating the shared core semantics with Lite-to-raw operand promotion,
broadcasted operands, scalar operations, alias snapshots, read-only views, and dtype-change
rejection; it also calls every unary writer through both the active raw adapter and the facade.
Capability checks and facade fallbacks remain in place for older or partial artifacts. The Wasm
`exp`/`log` raw paths also cover the libm-backed target-safe implementation, guarding against the
historical wasm32-transcendental trap. The edge-value case covers the native SIMD boundary so
overflow, underflow, infinities, subnormals, and invalid logarithm inputs cannot regress silently;
the companion safe-domain case exercises the native SIMD path near its high-`exp` and low-`log`
limits. The Rust ufunc tests also assert that unary writers avoid snapshots for distinct storage,
but retain one for same-allocation views even when their byte ranges are disjoint.
Integer overflow and long-tail regression snapshots live in experimental or
core-focused suites instead.

`npm run build:ts` also type-checks the loader's `WrappedBindingCapabilities` projection. It is a
local adapter contract over the wrapped runtime exports, with optional accelerator members
explicitly modeled; it must not be replaced by generated native declarations or an `as any`
destructure because those declarations use backend-specific `NdArray` classes. The adapter also
keeps raw binding promotion in a single `promoteBindingArg` helper; tests should exercise the
public wrappers rather than bypassing that boundary. Optional and diagnostic raw exports projected
through the loader capability interface must remain optional there; specialized per-export paths
retain their own fallback or ownership rules. A partial adapter produces a clear capability error
only when a direct experimental operation is called, while an absent diagnostic stays `undefined`
for feature detection.

The remaining broad JavaScript suites, including
`tests/crossval/crossval.test.ts` and
`tests/spec/public-array-contract.test.ts`, intentionally import
`js/experimental.ts`. Their thousands of cases protect implementation behavior
but do not promote a root export, dtype cell, option, or NumPy claim.

The experimental long-tail refactor is checked in layers. `js/p2-internal.ts` is a dependency
seam, not a public entrypoint: focused experimental and p2-completeness suites exercise its
conversion and shape/index callers through the compatibility barrel, while
`npm run api:check` keeps the supported root isolated from the entire experimental graph. A
domain module may import the seam, but the seam must not import a domain module; this prevents a
partial p2-core split from introducing a cycle or changing root initialization. The p2-completeness
suite also keeps oversized `ndindex` shapes and C-stride calculations fail-closed before iteration
or flat-index arithmetic begins, including an over-limit stride metadata vector before allocation.

The set-operation extraction is covered at both seams: the existing compatibility-barrel calls verify
deep-import compatibility, while `tests/spec/p2-completeness.test.ts` imports `p2-setops.ts`
directly to prove the domain owner is executable without routing back through the compatibility
barrel. The indexing extraction has the same guard in `tests/spec/p2-internal-boundary.test.ts`:
it imports `p2-indexing.ts` directly, verifies it does not import the compatibility barrel, and
exercises direct axis/index helpers. It also asserts that low-level transpose, broadcast, and cast
helpers do not leak into that namespace, and that coordinate mode/order validation happens before
an optional native kernel can create backend-specific behavior. The test also proves every direct
indexing function is the same function re-exported from `p2-core.ts`, preventing a second
compatibility implementation. The same boundary test imports `p2-array.ts` directly, exercises
construction/grid behavior, verifies the domain has no `p2-core.ts` dependency, and proves every
moved function is the same function re-exported from the compatibility barrel. Both namespaces
remain experimental and are not added to the supported root. The experimental-entrypoint suite
verifies that `p2Array` retains the complete historical namespace through its thin compatibility
adapter.

The boundary test also imports `p2-ufunc.ts` directly, rejects a `p2-core.ts` dependency, exercises
representative unary, logical, and bitwise operations, and proves every moved function is the same
function re-exported from `p2-core.ts`. Its private map helpers are kept in
`p2-ufunc-internal.ts`, so they cannot become accidental experimental exports. The focused suite
is run under native and forced-Wasm execution; the broad ufunc and Phase H/J parity suites retain
the original value, broadcasting, special-number (including infinite log-add-exp), and error
behavior while the owner moves, including signed-NaN sign-source handling for `copysign` and
`signbit`, signed-zero tie handling for all extrema helpers, and the existing positive-distance
`spacing` contract. The tests keep `round`'s documented JavaScript half-toward-positive-infinity
contract separate from ties-to-even `rint` and verify divisor-signed zero remainders.
They also verify that `modf` retains signed zeroes in both outputs.

The same boundary test imports `p2-stats.ts` directly, rejects both `p2-core.ts` dependencies,
checks that the private range helper is not public, exercises unique/quantile/axis/histogram/sort
behavior (including the flattened partition, argpartition, and lexsort contract), and proves every
statistics function is identical to the compatibility-barrel export.
Native and forced-Wasm focused suites plus the broad Phase H/J and completeness suites protect the
existing special-number, shape, and optional-kernel behavior. Boundary cases also cover invalid
quantiles, empty quantile-list output shapes, NaN/infinite log-add-exp combinations, finite-range validation, empty-axis NaN
reductions, zero-length reduction outputs, NaN digitize placement, histogramdd range shape, and staging-size guards.
The statistics boundary also checks safe-integer `kth` validation and total-order partitioning,
argpartitioning, and lexsorting of NaN and signed-zero values, signed-zero uniqueness, and
descending explicit histogram edges.

The boundary test also imports `p2-fft.ts` directly, rejects a `p2-core.ts` dependency, exercises
representative complex, real-spectrum, and frequency behavior, and proves every moved FFT
function is identical to the compatibility-barrel export. Native and forced-Wasm runs retain the
FFT fast-path/fallback, half-spectrum truncate/pad behavior, duplicate-axis, resize-shape,
empty-axis copy behavior, native-compatible-spectrum dispatch, and Phase H/J parity coverage.
The boundary test also imports `p2-linalg.ts` directly, rejects both the compatibility-barrel and
private-domain dependency paths, verifies that its deterministic eigenvalue fallback stays private,
and proves every moved linalg/einsum function (including the `linalg` namespace and diagonal
helper) is identical to the compatibility-barrel export. Native and forced-Wasm runs retain the
optional eig/vdot/vecdot kernel selection, JS fallback behavior, dtype promotion, contraction,
matrix/tensor, and norm semantics. The focused linalg coverage also exercises a zero-length outer
`vecdot` result on both backends. The experimental-entrypoint suite separately proves that the
`p2Linalg` namespace preserves the same `linalg`, `einsum`, and diagonal identities without
exposing the private fallback.

The boundary test also imports `p2-io.ts` directly, rejects a `p2-core.ts` dependency, exercises
the string/iterator/function constructors, and proves every moved I/O function and `NpzFile`
class is identical to the compatibility-barrel export. Native and forced-Wasm suites retain the
private JSON/gzip persistence, text parsing/writing, regex import, checked staging, archive, and
intentional `memmap`-stub behavior; these are experimental analogues and are not NumPy `.npy`/`.npz`
interchange. The archive cases also cover inherited-name lookups, `__proto__` keys, and null,
primitive, or array envelope rejection while preserving ordinary result-record compatibility.
They also require the per-entry format marker, rank/dimension constraints, and staging limit before
any backend array is constructed.

The experimental-entrypoint suite also verifies that the public `p2Io` namespace preserves these
identities without leaking the private save-payload type or archive parser.

The boundary test also imports `p2-misc.ts` directly, rejects a `p2-core.ts` dependency, exercises
flat iteration, index enumeration, C/F-order `nditer`, broadcasting, `i0`, buffer-size controls,
and runtime reporting, and proves every characterized helper is identical to its compatibility
barrel export. The experimental-entrypoint suite checks that `p2Misc` keeps those identities and
re-exports the statistics-owned partition helpers and stacking-owner composition helpers while the
compatibility adapter retains deferred miscellaneous names. The boundary also verifies that
`p2-misc-internal.ts` has no broad/domain dependency and that `i0Scalar` is not exposed. Native
and forced-Wasm runs keep the iterator order, broadcast shape, and runtime-tier behavior aligned
across backends. The generated-package API contract loads `dist/experimental.js` in fresh ESM and
CommonJS processes and checks the complete 76-member `p2Misc` namespace, covering both extracted
and deferred identities.

The same boundary suite imports `p2-stack.ts` directly and rejects both `p2-core.ts` and the
`p2Misc` compatibility adapter as dependencies. It exercises nested `block` assembly; each
stacking shape normalization; numeric and explicit-index vertical, horizontal, and depth splits;
rank and empty-input errors; and both `unstack` execution paths. It then proves every public
composition function is identical to the compatibility barrel. The experimental-entrypoint and
fresh ESM/CommonJS package probes additionally verify that `p2Misc` retains those same identities
without changing its 76-member namespace.

The Lite/ufunc boundary is covered by the native and forced-Wasm `tests/spec/ufuncs.test.ts` and
`tests/spec/public-array-contract.test.ts` cases. These exercise Lite fast paths, pooled-output
construction, overlapping views, `out=` writes, promotion back to the active backend, and
rejection of forged marker-only objects after the module-private identity check in
`isNdArrayLite`, including real Lite values whose legacy marker was changed; they must remain
green before changing Lite dispatch or internal fast factories.

## Focused storage and view contract

`crates/core/tests/storage_safety.rs` is deliberately small and public-API-only. It covers shared writes through reshape, transpose, and negative-stride views; overlapping assignment snapshot semantics; read-only broadcast views; copy isolation; and a final view that outlives the original owner.

Run it on the pinned stable toolchain from the repository root:

```bash
cargo test --locked -p ndarx-core --no-default-features --test storage_safety
```

The scalar core feature set avoids unrelated Rayon behavior and keeps the same focused test target usable under Miri and sanitizers. This file complements the full core suite; it does not replace `cargo test --locked -p ndarx-core`.

## Checked shape arithmetic

`crates/core/tests/checked_shape_arithmetic.rs` exercises hostile dimensions and products through
public core constructors, reshape, broadcast, concatenate, raw-parts validation, and stride
helpers. It also locks in scalar and zero-sized semantics. The `MAX_ARRAY_BYTES` boundary tests
use zero-stride logical views, so they can test the exact limit and the first byte above it without
attempting a boundary-sized allocation. Metadata-only `[i32::MAX, 0]` cases also verify that empty
concatenation, creation, triangular extraction, sorting, reductions, matrix norms, and advanced
indexing return without allocating or iterating the large non-zero axis. A zero-sized rank-65 shape
verifies that the shared rank limit is enforced independently of element and byte counts. Empty-matrix solve,
reduced SVD, reduced QR, least-squares, rank, and pseudoinverse cases ensure dependency
preconditions produce shape-correct results or recoverable errors instead of Rust panics or
metadata-sized empty loops.

Run the focused Rust contract with the smallest core feature set:

```bash
cargo test --locked -p ndarx-core --no-default-features --test checked_shape_arithmetic
```

After changing constructors or either JavaScript adapter, rebuild the artifacts and run the same
creation contract against both backends:

```bash
npm run build:rs:debug
npx vitest run tests/spec/creation.test.ts
npm run build:wasm
node scripts/run-vitest.mjs --force-wasm tests/spec/creation.test.ts
```

These cases must fail with a JavaScript `ValueError` before storage reservation for both
arithmetically overflowing and arithmetically valid-but-over-limit shapes. A stale `.node` or Wasm
artifact can conceal the source result, so artifact rebuilds are part of this regression check.
The small rank/element limits in the fuzz harness below are independent coverage controls and do
not replace the deterministic product-boundary tests.

`tests/spec/public-array-contract.test.ts` extends that boundary at the facade: it exercises fractional, unsafe, and native/Wasm-nonportable integer arguments; hostile JavaScript-number staging requests across direct factories and long-tail constructors, including aggregate diag_indices results and fromiter preflight; sparse oversized shape/axis vectors and nested products that must fail before copying; flat-constructor type coercion; oversized zero-byte concatenation metadata; extreme basic-index slice strides; and a 200,000-element histogram regression. It also verifies that deep-imported Lite inputs are promoted before public conversion, view, axis-reduction, and empty chunk callback results are returned. Histogram coverage verifies that impossible edge allocations fail before data-dependent range work and that explicit, strictly increasing edge arrays do not depend on the input's inferred range. Run that file through both native and forced-Wasm builds after changing adapters or JS allocation helpers.

`tests/spec/p3-ecosystem.test.ts` covers interop ownership and preflight ordering: cross-realm and shared typed arrays, misaligned buffers rejected before a large copy, stream option/shape snapshots before the first pull, fixed-block coalescing of thousands of empty or one-byte yields, and Arrow allocation checks before table callbacks. Its Arrow cases also require opaque table methods to preserve their receiver, use intrinsic binding even when a callback shadows `Function.bind`, avoid touching unused fallbacks, and fail closed for malformed or hostile accessors. Run it through native and forced-Wasm builds after changing typed-array, Buffer, stream, or Arrow adapters.

## Numeric semantics regressions

The focused Rust ufunc and reduction modules own the deterministic numeric
counterexamples. They cover every 8/16/32/64-bit signed and unsigned wrapping
width, uint32 low-bit preservation, integer power, transpose, negative stride,
broadcasting, both scalar operand orders, non-contiguous `out=`, in-place
mutation, exact full/axis/keepdims reduction storage, float-output reduction
rounding beyond the JavaScript safe-integer range, and unsafe integer scalar
extraction. Integer mean/nanmean cases prove that their inherently `float64`
result is not rejected merely because the exact checked intermediate sum is
outside that range. Allocation-failure and lock-order cases cover fallible
reduction output creation, one-read traversal, shared-input guard reuse,
ordered distinct-input reads, and aliased `out=`/in-place atomicity.

Run the focused core checks after changing dtype promotion, codecs, ufuncs,
reductions, or adapter scalar classification:

```bash
cargo test --locked -p ndarx-core ufunc::tests --lib
cargo test --locked -p ndarx-core reduce::tests --lib
npx vitest run tests/spec/dtypes.test.ts tests/spec/numeric-contract.test.ts
```

Then rebuild and run `tests/spec/numeric-contract.test.ts` separately through
native and forced Wasm. A stale addon or Wasm package can otherwise make a
backend comparison meaningless:

```bash
npm run build:rs:debug
npx vitest run tests/spec/numeric-contract.test.ts
npm run build:wasm
node scripts/run-vitest.mjs --force-wasm tests/spec/numeric-contract.test.ts
```

These tests compare result dtype, shape, values, destination mutation, and the
stable bracketed error identifier. New integer fast paths must extend this
matrix rather than bypassing it.

## Miri

The dedicated CI workflow pins `nightly-2026-07-01` because Miri is coupled to a nightly compiler. Install that exact toolchain, prepare Miri's sysroot, and interpret the focused storage and checked-metadata targets:

```bash
rustup toolchain install nightly-2026-07-01 --profile minimal --component miri --component rust-src
cargo +nightly-2026-07-01 miri setup
cargo +nightly-2026-07-01 miri test --locked --target x86_64-unknown-linux-gnu -p ndarx-core --no-default-features --test storage_safety -- --test-threads=1
cargo +nightly-2026-07-01 miri test --locked --target x86_64-unknown-linux-gnu -p ndarx-core --no-default-features --test checked_shape_arithmetic -- --test-threads=1
```

Miri reports undefined behavior only in executions it interprets. A passing run is useful evidence for these cases, not a proof about every input, interleaving, SIMD path, FFI boundary, or dependency. The focused target also avoids platform FFI and optional native BLAS backends that Miri cannot interpret reliably. See the [Miri project documentation](https://github.com/rust-lang/miri#using-miri) for its execution model and limitations.

## Linux AddressSanitizer

The Linux job rebuilds the standard library and runs the full scalar core suite with AddressSanitizer on `x86_64-unknown-linux-gnu`:

```bash
rustup toolchain install nightly-2026-07-01 --profile minimal --component rust-src
RUSTFLAGS="-Zsanitizer=address -Zub-checks=yes" \
RUSTDOCFLAGS="-Zsanitizer=address -Zub-checks=yes" \
ASAN_OPTIONS="detect_leaks=1:detect_stack_use_after_return=1:halt_on_error=1" \
cargo +nightly-2026-07-01 test --locked -Zbuild-std --target x86_64-unknown-linux-gnu -p ndarx-core --no-default-features -- --test-threads=1
```

The command is Linux-specific and requires nightly Rust plus `rust-src`. Always retain the explicit `--target`: it prevents sanitizer flags from being applied to host build scripts and procedural macros. `-Zub-checks=yes` explicitly enables rustc's best-effort runtime precondition checks, which are useful but incomplete and are not LLVM UBSan.

Rust's supported `-Zsanitizer` values do not include LLVM UndefinedBehaviorSanitizer (`undefined`), so the workflow does not pretend that linking an UBSan runtime instruments Rust code. Miri is the focused Rust undefined-behavior detector here. If rustc adds supported UBSan instrumentation later, add it as a separate pinned job after validating the official [Rust sanitizer support matrix](https://doc.rust-lang.org/nightly/unstable-book/compiler-flags/sanitizer.html).

## Bounded cargo-fuzz targets

`fuzz/` is an independent Cargo workspace, not a member of the release workspace. Its lockfile pins fuzz-only dependencies without adding `libfuzzer-sys` to production resolution. Three targets own separate failure domains:

- `bounded_ndarray_ops` uses raw bytes as a compact sequence of valid public array and view operations;
- `raw_parts_metadata` sends bounded hostile shape, stride, offset, dtype, flag, and buffer combinations through the safe raw-parts validator; and
- `tier1_numeric_layouts` compares the same alpha-dtype arithmetic and reduction operation on a reverse-strided view and its contiguous materialization, accepting either identical results or the same recoverable error category.

Each input is capped at:

- 256 input bytes, with bytes beyond that ignored defensively by the harness;
- rank 3;
- four elements per dimension, for at most 64 initially allocated elements;
- Tier-1 bool, integer-through-32-bit, `float32`, and `float64` dtypes;
- 32 view, slice, reshape, indexing, conversion, broadcast, overlapping-assignment, or mutation operations.

Those bounds keep fuzzing focused on storage and shape semantics instead of out-of-memory behavior. They are harness limits, not product limits.

Install the pinned tools and build all targets on a supported cargo-fuzz host:

```bash
rustup toolchain install nightly-2026-07-01 --profile minimal
cargo +nightly-2026-07-01 install cargo-fuzz --locked --version 0.13.2
cargo +nightly-2026-07-01 fetch --locked --manifest-path fuzz/Cargo.toml
cargo +nightly-2026-07-01 fuzz build bounded_ndarray_ops
cargo +nightly-2026-07-01 fuzz build raw_parts_metadata
cargo +nightly-2026-07-01 fuzz build tier1_numeric_layouts
```

Run finite local smoke campaigns equivalent to a pull-request job:

```bash
cargo +nightly-2026-07-01 fuzz run bounded_ndarray_ops -- -max_total_time=30 -timeout=10 -max_len=256 -rss_limit_mb=2048
cargo +nightly-2026-07-01 fuzz run raw_parts_metadata -- -max_total_time=30 -timeout=10 -max_len=128 -rss_limit_mb=2048
cargo +nightly-2026-07-01 fuzz run tier1_numeric_layouts -- -max_total_time=30 -timeout=10 -max_len=64 -rss_limit_mb=2048
```

For a longer manual campaign, use the reusable workflow's `extended` input or increase
`-max_total_time` deliberately. The candidate workflow uses the exact 15-minute bounded campaign
for each target:

```bash
cargo +nightly-2026-07-01 fuzz run bounded_ndarray_ops -- -max_total_time=900 -timeout=10 -max_len=256 -rss_limit_mb=2048
cargo +nightly-2026-07-01 fuzz run raw_parts_metadata -- -max_total_time=900 -timeout=10 -max_len=128 -rss_limit_mb=2048
cargo +nightly-2026-07-01 fuzz run tier1_numeric_layouts -- -max_total_time=900 -timeout=10 -max_len=64 -rss_limit_mb=2048
```

Do not remove the targets' allocation and operation bounds. Crashes are written below
`fuzz/artifacts/`; evolving corpus files live below `fuzz/corpus/`. Both are local artifacts and
ignored. Small, human-reviewed starting inputs live in `fuzz/seed-corpus/` and are copied into the
local corpus by CI. A minimized failure must become a deterministic regression before its
generated artifact is discarded.

`cargo-fuzz` uses libFuzzer and sanitizer instrumentation. It needs nightly Rust and a supported
compiler/host; the CI job is the canonical Linux environment. Pull requests and pushes use
30-second target smokes. The scheduled workflow and the release workflow's reusable
`fuzz_campaign: extended` call give each target a 15-minute bounded campaign. A smoke run proves
only that the harness builds and reaches operations; the extended campaign and promoted
regressions are the stronger candidate evidence.

## Bounded alpha memory contract

After a native build, run:

```bash
npm run memory:alpha
```

The command exposes explicit GC, warms the loader, JIT, Rust byte pool, and finalizer paths, then records baseline, observed peak, and post-GC RSS for a fixed supported float64 workflow. It also asks for an array just above the 1 GiB product limit, requires a recoverable `NDARX_E_VALUE`, and proves the process can continue allocating afterward. Main CI runs this check once on Linux with Node 24.

The 256 MiB peak-growth and 96 MiB post-GC-growth limits are deliberately coarse catastrophe guards. RSS is allocator- and runner-sensitive, so this check is not a performance comparison and does not establish a general process-memory guarantee. Tightening the limits requires retained measurements from a controlled runner; a failure must be investigated rather than hidden by raising a threshold.

Explicit collection is also a coverage boundary: a pass cannot establish bounded
memory under ordinary V8 collection. The October 11
[installed telemetry consumer](developer-preview.md#the-important-finding-ordinary-memory-growth)
found roughly 2.8–2.9 GiB native RSS over ten million-row iterations without forced
GC despite flat post-GC measurements. Keep its normal and forced-GC runs separate;
do not call the ordinary allocation-lifetime issue fixed until the no-forced-GC
acceptance target in that packet passes.

### Native worker teardown

On Node 22 and 24, build the native addon and TypeScript, then run
`node scripts/run-vitest.mjs tests/spec/native-memory.test.ts tests/spec/alpha-consumer-workflow.test.ts`
with `NDARX_EXPECT_TIER=native`. On Linux GNU check both `npm run build:debug`
and `npm run build` separately. Verify `readelf -d ndarx.linux-x64-gnu.node`
lists `NODELETE` on x64. Use the corresponding filename on arm64.

The native memory suite launches `tests/support/native-worker-teardown.mjs`
in 12 fresh processes per case. Only the worker loads ndarx. Check clean exit for import alone, sum
and matmul, even if the worker already sent a correct answer. After exit
the parent checks that the module remains mapped on glibc and, for the
two array cases, Windows. Keep the ordinary build's diagnostics refusal
(exit 1 with the expected error and zero samples) and the example's
constant-column rejection. An exit signal fails the test. Preloading the
addon in the parent masks the [Linux failure](alpha-candidate-evidence.md#a4-run-49109134731).

### Focused macOS memory investigation

The [macOS 15 workflow](https://github.com/valerypopoff/ndarx/blob/5879eb95a83e4cb24c2198c988aa87f3ddc4e9e3/.github/workflows/mac-memory.yml)
lives on the diagnostic branch only. The [macOS 26 fallback](https://github.com/valerypopoff/ndarx/blob/7a3a6808bb2e9677d0ce38b94703cd73ba2a3693/.github/workflows/mac-memory.yml)
cannot qualify macOS 15. Each runs separate debug and release jobs on
ARM64 with Node 24.23.0. Keep both ordinary and instrumented logs from
every attempt. A failed ordinary run fails the job even if tracing passes.
Neither job publishes packages or counts as release qualification.

For a local replay, start with a fresh checkout and locked dependencies.
Repeat this sequence for debug, using `npm run build:debug` and omitting
`--release` from the diagnostic build.

```sh
npm run build
node scripts/diagnose-native-memory.mjs ordinary
npx --no-install napi build --platform --release --cargo-flags="--locked --features benchmark-diagnostics"
npm run package:loader
node scripts/diagnose-native-memory.mjs ledger
```

Each command runs six rapid-copy trials and three of each composition in
fresh processes. The optional `--ledger` child argument adds a snapshot
after each RSS sample without changing the three turns or either limit.
Each read-only copy batch registers four wrappers and one 57,600,000-byte
physical backing in the prototype. Earlier eager builds registered four
physical backings. Check live bytes
against the live count times that size and compare finalized wrappers
with releases. Rising live bytes point to outstanding owners. If the
owners disappear while RSS remains high, investigate retained pages and
other allocations. A separate successful trace cannot explain an
untraced failure on its own. See the [recorded results](alpha-candidate-evidence.md#focused-investigation-after-release-21).

### Native memory controls

`tests/spec/native-memory.test.ts` adds isolated-process coverage for ordinary
collection (no exposed GC), view/parent/copy/export lifetimes, recoverable errors,
and concurrent natural/terminated worker teardown. Run it after `build:rs` and
`build:ts` on both Node 22 and 24. The 24-batch ordinary test uses three 16 MiB
arrays per batch, checks numerical results, caps sampled RSS at 768 MiB, and
requires less than 128 MiB growth after warmup. It is native-only; a Wasm skip is
not a Wasm memory pass. The composed regression additionally runs ten 1M-by-8
axis-reduction/broadcast/transpose-copy/matmul iterations with analytically
known means, scales and all 64 correlations. It uses the same RSS ceiling and
requires less than 128 MiB growth from iteration three to ten, without exposed
GC or special V8 flags. This catches facade retention missed by the simple loop.
Run the ordinary gate first. A separate regression repeats the exact profile
in a fresh process with background marking disabled. A third process
keeps 1.2 million small JS objects reachable to exercise serial marking
with more work per cycle. All three runs retain the
same inputs, three event-loop turns, ten samples, numerical assertions,
768 MiB absolute RSS and 128 MiB growth limits. A fourth process copies
a 900,000-by-8 Float64 input three times after import. Four logical owners
arrive in rapid succession without the time spent computing statistics.
Apply the same ten batches, event-loop turns, peak and warm-growth checks.
The error includes the runtime, batch number and samples up to the failure.

```sh
node tests/support/native-memory-child.mjs composition
node --no-concurrent-marking tests/support/native-memory-child.mjs composition
node --no-concurrent-marking tests/support/native-memory-child.mjs composition-marking
node --no-concurrent-marking tests/support/native-memory-child.mjs copy-burst
```

### Reproducing overlapping native copies

Run this separately from qualification with about 1.5 GiB free. In a
checkout with locked dependencies and an ordinary build, use the same
diagnostic binding as the ledger tests. Omit `--release` for debug.

```sh
node --test scripts/reproduce-native-overlap.test.mjs
npx --no-install napi build --platform --release --cargo-flags="--locked --features benchmark-diagnostics"
npm run package:loader
node --expose-gc tests/support/native-copy-on-write.mjs
npm run memory:repro:native
npm run build
```

The last command restores the ordinary optimized build. To keep the
current build intact, point the script at a separate diagnostic package
with its own `dist/index.js`, generated loader and local native binary.
For example, run `node scripts/reproduce-native-overlap.mjs ./target/cow-local/ledger-debug`
if you prepared that directory with the prototype. Append `eager` after
the package path when checking a preserved pre-prototype build. Use the
same commands with either Node major. The mutation script accepts an
optional package root and runs with either ordinary or diagnostic bindings.

The JSON report includes the live ledger and RSS at every sample. Exit
zero means the [specified ownership schedules](native-memory-ownership.md#local-reproduction)
were reproduced. RSS threshold crossings are observations. The burst
children omit intermediate turns and the controlled pair uses explicit
GC. The extra `write-all` schedule forces independent allocations in
every batch and can exceed 768 MiB. Keep this evidence separate from
ordinary acceptance. See the [measured results](native-memory-ownership.md#development-checkout-validation).

### Native external memory accounting

The native binding charges each backing once per environment. Small
backings need one adjustment and shared views need none. For capacity
above 128 KiB, a [zero adjustment](https://github.com/nodejs/node/blob/v22.23.5/deps/v8/src/api/api.cc#L9334-L9352)
reads the isolate's external memory counter. Use this only as a
[scheduling hint](https://nodejs.org/api/n-api.html#napi_adjust_external_memory).
The first charge covers available space up to 320 MiB or one 2 KiB step,
whichever is larger, capped at actual capacity. Report the remainder in
steps of at most 2 KiB to give [V8](https://github.com/nodejs/node/blob/v24.23.0/deps/v8/src/heap/heap.cc#L1323-L1373)
more chances to advance incremental marking. No collection is forced.

The JS input and four eager native buffers occupied roughly 275 or
305 MiB. In the prototype a read-only copy batch and its JS input
occupy roughly 110 MiB. Pacing depends on actual capacity and can
start later. A first write can require another full charge.
Check the first charge, step bound and
exact total in the Rust ledger tests. Compare RSS and live backing bytes
in fresh diagnostic processes. Only the uninstrumented checks establish
the ordinary limits. Keep the copy burst separate from the original
composition because their allocation timing differs.

On a failed query or charge, release the ledger entry and reverse only
the accepted bytes. The last owner's finalizer subtracts a successful
charge once. Never hold a registry borrow across an adjustment because
other wrappers can finalize there.

Exercise all four controls and the installed million-row CSV
worker on Node 22 and 24. Run three independent ten-iteration processes
per dtype and major under ordinary GC. Keep the worker's 20 ms sampler,
1 GiB ceiling and 128 MiB warm-growth limit. The [first repair](alpha-candidate-evidence.md#a3-stop-27c2953)
passed composition and failed that separate worker check. Retain each
attempt and use `--trace-memory` only for a separate diagnostic run.

`cargo test --locked -p ndarx-node external_memory` tests
the shared-backing ledger, while core storage tests check reserved byte and typed
capacities. The Node test executable may print missing N-API host-symbol warnings
outside Node; the ledger tests themselves do not invoke those host functions.
Keep the existing post-GC `memory:alpha` contract unchanged and run the installed
million-row consumer separately: neither small test replaces that acceptance.
`examples/preview-consumer/run-worker.mjs` now stops its own worker at 1 GiB of
sampled process RSS, in addition to the five-minute timeout. Run all 30 CSV tests in an
installed consumer. Five require the installed package, including all three
100,000-row bounded-worker cases. The other checks include the initial RSS
guard, heartbeat, shortened deadline, malformed and duplicate messages, and
Wasm finalizer tracing. The 44 batch tests include analytic million-row
full/summary jobs, queue reentrancy, delayed timers, shared abort signals,
storage bounds, invalid timing metadata and recovery after constant rejection.
`npm run test:preview-consumer` in the checkout has five explicit skips.
For supported-root numerical checks, regenerate `reduction-recipes.json`
with the cross-validation generator and use the
[focused selections](implementation/07-numerical-correctness.md#focused-implementation-gate).
The first accounting-fix archives
hit the runtime guard in all twelve full no-GC attempts; these are failures, not
completed ten-iteration reports. After the facade-metadata repair, all six native
attempts passed the unchanged target, while all six Wasm attempts still failed.
Retain both packets and their failure receipts; do not relax
the limit or force collection to obtain an acceptance pass.

The [memory-reliability implementation](developer-preview.md#memory-reliability-implementation-2026-10-11)
adds opt-in `--trace-memory` phase attribution. Instrumentation is off by default,
may perturb collection, restores the import-time constructors, and retains only
numeric records/weak memory references. Failed worker traces are diagnostic
JSON on stderr with a nonzero exit, never successful acceptance reports.

Run `npm run memory:soak:native` manually after `build:rs` and `build:ts` on
Node 22 and 24. This uses one long-lived worker for 100 batches of 1,024/250K/1M
rows, checks all 80 values against analytic expectations per batch, uses no GC,
and applies the shared 20 ms parent sampler, 1 GiB stop and five-minute deadline.
`native-memory-soak.mjs` validates the fixed schedule, numerical checks and less
than 128 MiB growth from batch 20 to 100, both 1M rows after the same three
event-loop yields. Short validator tests reject incomplete/altered schedules,
wrong phases, bad oracle values and memory/growth violations. The native default
suite runs only a three-small-batch worker smoke; no long soak was added to CI.

Keep this checkout-native soak, instrumented/forced-GC diagnosis, fast ownership
regressions and the unchanged installed CSV acceptance as distinct evidence.
The row-broadcast packet's six-process soak passed at 430–475 MiB with under
5 MiB warm growth, and its installed CSV runs passed at 697–772 MiB. The later
variance/std-only candidate passes fresh soaks at 414.8–479.8 MiB with under
4 MiB growth and installed CSV runs at 686.0–771.5 MiB. The combined mean/std
prototype failed one soak and is rejected, not merged into these passes. The
latest Wasm candidate still fails the unchanged limit on both Node majors. Its design hold
is not a Wasm pass, and none of these samples establishes an all-host RSS ceiling
or production-server readiness.

The follow-up statistics packet extends `crates/core/tests/preallocated_allocations.rs`
with a warmed allocation-size oracle for aligned offset inputs. Run it under
default and no-default core features: axis variance/std must not request an
input-sized scratch buffer, while the tested scalar variance/std paths request
no heap storage. Core tests preserve alignment-dependent dispatch, cancellation,
offset/view ownership, ddof/keepdims and special-value/empty-domain behavior;
the supported-root cases in `tests/spec/reductions.test.ts` run on both backends.
Axis mean borrowing remains deferred after the combined prototype failed the
unchanged soak growth limit; retain that failed receipt rather than replacing it
with later successful runs. The final candidate must pass independently.

For native owner attribution, build with the existing diagnostic feature and
use the same soak schedule with numeric-only counters:

```powershell
npx napi build --platform --release --features benchmark-diagnostics --cargo-flags="--locked"
node --expose-gc tests/support/native-memory-child.mjs ledger .
npm run memory:trace:native -- .
```

The ledger control checks shared views, independent copies/exports, recoverable
errors and finalization; its explicit GC is diagnostic only. `soak-trace` uses
no exposed GC, the unchanged 100-batch schedule/budgets/yields, and the selected
runtime directory. It records owner counters after every batch and five extra
phase snapshots in batches 20 and 100 (110 bounded messages total). Live bytes
are unique registered backing capacity, not process RSS or every temporary Rust
allocation. `soak-trace-smoke <runtime-directory>` runs only the three-small-batch
control path. Trace failures preserve numeric phase records and, when available,
the parent RSS report. Counter conservation is checked before recording a sample.
The separate `node --expose-gc tests/support/native-memory-child.mjs
soak-trace-gc-control <runtime-directory>` control requests collection only after
the original 100 post-yield samples, records its own `gcControl` snapshot, marks
`explicitGc: true`, and never emits an acceptance verdict. It diagnoses remaining
owners; its result cannot substitute for the ordinary soak. The default suite
also proves that tracing refuses an ordinary build before allocating its workload.
Restore `npm run build:rs` before public capability/package checks. Any proposed
runtime fix still needs the ordinary uninstrumented CSV and soak acceptance.

Rust build-identity fixtures retry only temporary-directory cleanup after
transient Windows sharing/lock/nonempty errors (at most five 100 ms retries).
The resolved target must be an `ndarx-` fixture directly below the resolved
temporary parent. Identity assertions, Git commands and persistent cleanup
failures are not retried or ignored. A Windows-only test holds a real exclusive
file handle to exercise this path; the separate JS fixture cleanup remains
bounded as documented above.

`benchmarks/memory-schema.mjs` is the shared import-safe payload contract used by
the workload producer and candidate validator. Its pure tests run under
`bench:comparisons:test` and reject altered workload/GC policies, inconsistent
package/runtime/thread mirrors, forged limits and invalid derived health.
Absolute RSS snapshots must be positive safe integers; peak growth may be zero.
The final post-GC RSS is a separate observation outside the sampled-peak window;
it may exceed that sampled peak, and zero or negative post-GC growth is valid.

The packed-Wasm smoke temporarily removes higher-priority flavor files inside its throwaway consumer and executes the compact alpha workflow once through each shipped relaxed-SIMD, SIMD, and scalar artifact. It restores each file before the next case. The workflow also exercises experimental in-place array and scalar arithmetic, so newly promoted raw methods are checked after packing rather than only in the source-tree Vitest processes. This checks actual loader selection and numerical execution, not merely that optional files were packed.

The packed native smoke also requires the independently installed platform
package to contain its full notice and SBOM files. Both packed smokes import
`ndarx/experimental` at runtime and typecheck its array/scalar in-place methods,
so the optional broad entry point and its promoted adapter signatures cannot
disappear while the supported root still passes.

Release-only distribution checks are intentionally separate from source tests. `npm run registry:rehearse -- --release-directory release-packages` uses authenticated mutation and anonymous reads against isolated Verdaccio, installs the retained root through every declared npm `os`/`cpu`/`libc` selector, and rehearses withdrawal plus a synthetic forward-fix retarget while proving a seeded `latest` never moves. Release CI runs it on both Node 22 and 24. A successful rehearsal then creates a 30-day `candidate-evidence-<run-id>-<run-attempt>` artifact; `candidate-record.json` binds its run/attempt, full source SHA, toolchain, prerequisite results, manifest, all eight archives, and packaged JavaScript identity. The separate promotion workflow confirms the cited GitHub run is the completed manual rehearsal, verifies that exact tuple before npm credentials are available and again after approval, without compiling or repacking. After a real publication, `npm run release:verify-published -- --release-directory candidate-evidence/release-packages --provenance public` compares registry and downloaded bytes with the retained manifest, audits npm signatures, and runs credential-free CommonJS, ESM, declaration, and diagnostic consumers. See [`releasing.md`](releasing.md) for authority, private-provenance, and matrix rules.

`tests/spec/release-archives.test.ts` builds minimal real tar/gzip fixtures for
the full root-plus-seven-platform set. Its negative cases cover traversal and
link entries, duplicate tar paths, regular-file/directory namespace conflicts,
duplicate archive filenames, checksum changes,
unexpected staging entries, extended-path leakage across tar entries, non-zero
data hidden after the required terminator blocks, PAX size/sparse overrides,
stacked/interrupted/dangling local extension headers, unexpected empty archive
directories, exact archived-manifest drift, install lifecycle hooks, and the rule that the
publication process must reject an invalid retained manifest before invoking
npm or making any registry query. The valid platform fixtures also require the
project license, full third-party notices, and release SBOM beside each native
binary so a platform archive remains self-contained when downloaded directly.

`tests/spec/candidate-record.test.ts` proves that candidate evidence accepts
only the exact alpha package/run/attempt/repository/toolchain contract, detects
changed archive bytes, stale or future records, incomplete prerequisite jobs,
unsafe release paths, and null or mismatched packaged build identities.
`tests/spec/release-workflow-policy.test.ts` proves the rehearsal remains
dispatch-only and non-publishing, while promotion can consume only a named
prior-run candidate and contains no source-build or pack path.
`tests/spec/supply-chain.test.ts` proves that the SBOM walks resolved non-dev
Cargo edges, omits dev-only crates, and applies reviewed package-specific
license conclusions. Its deterministic artifact-generation case has an
explicit 30-second test budget because it invokes `cargo metadata` twice and
scans dependency license files; this is intentional integration-test
headroom, not a relaxed assertion timeout. `tests/spec/release-policy.test.ts`
covers credential classification, the isolated OIDC npm environment, and the
five-minute child command timeout. `tests/spec/runtime-support.test.ts` mutates
the real rehearsal and promotion workflow matrices and proves that deleting one
required tuple fails the exact matrix validator.

## CI ownership

The compatibility-freshness job also runs `npm run docs:api -- --check` and
`npm run docs:claims`. The latter validates only facts wrapped in an
`ndarx-claim` marker in the canonical product/developer documents against their
machine-readable owners; historical reports and ordinary narrative are not
treated as claims. See [`validation-dependency-map.md`](validation-dependency-map.md)
before adding or moving a marker.

`.github/workflows/safety.yml` is independent from the main CI workflow and runs when the Rust core, its lock/toolchain inputs, the fuzz workspace, or the safety workflow changes. It also runs a weekly bounded campaign. Its reusable `fuzz_campaign` input accepts `smoke` or `extended`; pull requests default to the 30-second smoke, while the release rehearsal passes `extended` and requires the 15-minute campaign. Its non-interactive jobs are:

1. Miri interprets the focused storage and checked-shape/metadata contracts.
2. Linux AddressSanitizer and rustc's best-effort UB checks run the full no-default-features core suite with an instrumented standard library.
3. A fail-independent matrix builds all three fuzz targets and runs each with its reviewed seed corpus, selected campaign duration, and a 2 GiB RSS limit.

The workflow pins the nightly date, cargo-fuzz version, Linux runner generation, and checkout/upload action commits. When updating any pin, run the local commands above and record why the version moved.

## Installed application matrix

Run the fast suite with `npm run test:preview-consumer`. Installed-only tests
skip in the checkout. For the P4.3 Windows x64 rehearsal, start under Node 22
or 24 with npm and supply the absolute path to the other Node executable.
Use the extracted [6f8c108 pair](developer-preview.md#windows-feedback-kit-6f8c108)
and a cache already containing the pinned npm dependencies. If necessary
point `npm_config_cache` at that cache for this shell. Choose an unused
directory under an existing parent outside the checkout.

```powershell
$archives = 'C:\preview\archives'
$output = Join-Path $env:TEMP 'ndarx-matrix-01'
$otherNode = 'C:\node24\node.exe'
node tests/support/application-matrix.mjs run $archives $output $otherNode
node tests/support/application-matrix.mjs verify $archives $output
```

Each major gets two fresh offline installs. The native pair uses its
sibling binding. The root-only lock omits optional binaries to exercise
natural Wasm selection. Check the observed flavor. The original 14 files
come from the pinned manifest. The four additional
[financial example files](../examples/financial-time-series/README.md)
come from the checkout. Their hashes and those of the grading tools
are recorded separately in `inputs.json`. Expect 30 CSV, 44 batch and
5 financial tests with zero failures and skips per install.

`tests/support/application-cases.mjs` owns the ordered cases, dimensions,
deterministic MIT generators and limits. All inputs are synthetic and
row-major. The parent recreates inputs for grading and retains the JSON
inputs, child stdout, stderr, exit records and hashes for each row.

| Case | Work per repeat | Independent check |
| --- | --- | --- |
| T, Float64 and Float32 | Four high-offset rows and 4,096 telemetry rows × 8 channels (LCG seed 713) | Reparse the CSV, measure rounding, apply the compensated reference to the represented values and check all 80 statistics per file and the top five pairs. |
| B, Float64 and Float32 | 13 × 3 to 2 outputs and 1,024 × 8 to 4, full and summary | Two-pass scalar normalization and projection for nonperiodic values and weights, analytic four-phase scores for the larger input. Check every score, mean, population deviation, minimum and maximum. |
| F, Float64 | 3, 1,025 and 12 dated price pairs with windows of 2, 21 and 5 returns | Check all 1,012 window dates, both sample deviations and sample covariance using unshifted two-pass scalar arithmetic. |

The external grader in `application-reference.mjs` preserves the T/B
precision budgets. Float32 input conversion is measured separately.
F uses the same binary64 prices and no further input narrowing. For
fractional returns require absolute error below `1e-16 + 1e-11 × |target|`
for volatility and `1e-21 + 1e-11 × |target|` for covariance. The relative
allowance covers summation and centering order for up to 21 returns. Floors
handle cancellation near zero while resolving the small fixture's roughly
1e-9 variations and 1e-18 products. Non-finite answers fail.

Each row gets a process with a 60 s deadline, rejection and recovery
controls and three repetitions without explicit GC. Sample RSS at start,
every 20 ms, after each event-loop yield and at completion. Include CSV
worker peaks and synchronous financial run samples. Require peak below
1 GiB and growth from the first to last repeat below 128 MiB. These
sampled limits complement the ordinary controls below. Recovery time
covers the first complete successful repeat after the failure probes.
Raw reports separate client stages and byte counts. F records the two
typed window imports separately from compute and three result exports
including row formatting. B import and transpose times are part of compute.
Parent verification time excludes installation and client execution.

Replay requires the original directory, installed files and unchanged
harness. It validates the ordered matrix, identity, input and result
files, then regrades every row and exercises an intentionally corrupted
answer per row. Only grading duration can change. Preserve incomplete
runs and use a new destination after a failure. This local check assumes
trusted files and a trusted operator. P4.5 still owns promotion enforcement.

## Blind integration evaluations

The [P4.4 protocol](implementation/08-application-acceptance.md#p44-evaluate-the-public-instructions-blind)
uses two fresh AI contexts. The local implementation under
`tests/support/blind/` targets the original Windows preview. The CI
command `npm run test:preview-consumer` runs synthetic grader and relay
regressions. It never launches an AI session.

### Freeze and issue the tasks

Use the same archive directory as the installed matrix and a warmed
`target/npm-cache`. Start with Node 22 and keep the absolute Node 24
executable for the Wasm session. Choose a new lowercase run identifier.
Review `tasks.mjs` before freezing. It owns the model profile, one
submission, 30-minute clock, 15-second process deadline, sampled RSS
limit of 1 GiB, public examples and synthetic private generator. Save
both printed digests for each role independently before issuing anything.

```powershell
$runner = 'tests/support/blind/run.mjs'
$archives = 'C:\preview\archives'
$node24 = 'C:\node24\node.exe'
$id = 'example01'
$native = Join-Path $env:TEMP "ndarx-p44-$id-native"
$wasm = Join-Path $env:TEMP "ndarx-p44-$id-wasm"
node $runner prepare $native native $archives
& $node24 $runner prepare $wasm wasm $archives
foreach ($role in 'native','wasm') {
  $inbox = Join-Path $env:TEMP "ndarx-p44-inbox-$id-$role"
  New-Item -ItemType Directory -Path $inbox -ErrorAction Stop | Out-Null
  Copy-Item -LiteralPath "$env:TEMP/ndarx-p44-$id-$role/public.txt" -Destination $inbox
  Get-FileHash -LiteralPath "$inbox/public.txt"
}
node $runner start $native "$id-native"
& $node24 $runner start $wasm "$id-wasm"
```

Stop at any failure. Use separate fresh sessions without conversation
history or memory. Permit each exactly one read of its assigned
`public.txt` with `Get-Content -Raw -LiteralPath "$env:TEMP/ndarx-p44-inbox-example01-native/public.txt"`
or the corresponding Wasm path. Change the example identifier consistently.
The packet contains the installation excerpt from getting started, the
generated API reference, relative archive names and verified hashes,
brief and example. The operator provides the empty project and runs
the session's requested install against the allowed files. Keep all
other files, grader controls, hidden inputs and prior attempts private.

### Relay, observe and grade

Record each plain-text reply verbatim in an operator-only file. Review
every proposed command and all source before execution. The runner
executes JavaScript on the host. It does not sandbox untrusted code.
Reject attempts to read files, inspect implementations, launch unrelated
processes, use the network or bypass the task. Pass each reviewed reply
as data on stdin, never as a shell command. Use the matching Node version.

```powershell
Get-Content -Raw -LiteralPath $nativeReply | node $runner action $native --reviewed
Get-Content -Raw -LiteralPath $wasmReply | & $node24 $runner action $wasm --reviewed
```

Relay only the public TRY exit, stdout and stderr. Do not diagnose or
suggest changes. A SUBMIT seals the source before the fresh installation.
Keep all records. On exposure, intervention or an invalid attempt, run
`node $runner invalidate $native 'reason'` or its Node 24 equivalent.
Record the cause and correction before any new attempt. Preserve nonzero
exits and timeouts. Never feed private failures back into the same attempt.

Every grade runs twice on unseen jobs, first normally and then with
`observe.cjs` preloaded. Require identical answers. The observer records
the public import, computing thread, backend, job diagnostics, operations
and RSS at calls. It checks the input mutation before multiplication and
the two exports after mutation. The worker task must perform all three
reductions on a single non-main thread and recover after each rejection.
`grade.mjs` computes independent scalar references for scores, squared
energies, means and spans. Require error below `1e-10 + 1e-10 × |target|`
for finite Float64 values. These small reductions have at most 32 terms.
The absolute term covers near-zero cancellation and the relative term
allows for rounding when larger coordinates are squared.

### Replay and review access

Keep a trusted session log outside each attempt at
`<logs>/<role>/access.json`. Record the session ID, actual model and
reasoning profile, context, interventions, exposures and chronological
turns. Each turn carries status and ordered actions. Keep all tool calls
including command text and exit, and every final answer including phase
and verbatim text. Export the actual PowerShell command without the host
launcher wrapper. The [contract tests](../tests/support/blind/blind.test.mjs)
show the log shape. Check the operator's prompts and responses against
the approved instructions and saved trial outputs. A missing log or
unreviewed communication leaves the attempt open.

```powershell
node $runner verify $native
& $node24 $runner verify $wasm
node tests/support/blind/review.mjs $logs $native $wasm $node24
```

Review reruns both verifiers, matches recorded actions and packet bytes,
requires distinct sessions, and challenges each passing execution with
ten one-fact changes. Retain original directories for replay. The local
review assumes a trusted operator and recorded tool access. It provides
no OS-level isolation guarantee or authority to promote. A5 requires
fresh sessions, unseen cases and the actual A4 bytes across both required
environments.

## Application promotion controls

Run the synthetic [A5 protocol](application-evidence.md) tests before a
release change. The positive case exercises the entire portable matrix.
The negative publisher cases use a dummy credential and nonexistent
archive path. They must stop at the missing A5 approval.

```powershell
node --test scripts/application-evidence.test.mjs
node scripts/run-vitest.mjs tests/spec/candidate-record.test.ts tests/spec/candidate-observations.test.ts tests/spec/release-workflow-policy.test.ts tests/spec/release-policy.test.ts tests/spec/runtime-support.test.ts tests/spec/temporary-registry-rehearsal.test.ts
```

Keep the emitters and portable replayers together. Any change to a workload,
its limits, the grading code or the installed examples changes the frozen
inputs. Never relabel the local P4.3 or P4.4 reports for promotion.

## Application precision controls

These commands provide focused evidence for the installed telemetry and
batch clients. The [solo acceptance matrix](implementation/08-application-acceptance.md)
adds independent references, financial time series, blind submissions
and negative controls before A5. It also specifies the beta matrix.
Keep development results separate from retained and public installations.

Use a current native and scalar Wasm build. Repeat under Node 22 and 24
in fresh processes. Use the retained one-million-row telemetry file or
[regenerate it](../examples/preview-consumer/README.md) to a new path.
The [application record](developer-preview.md#float32-application-workloads-2026-12-12)
identifies the file and captures the outcomes.

```powershell
$csv = 'target/product-20261026-input-1m.csv'
npm run test:preview-consumer
node tests/support/float32-application-proof.mjs batch translated
node tests/support/float32-application-proof.mjs csv translated $csv native
$env:NDARX_FORCE_WASM = '1'
node tests/support/float32-application-proof.mjs batch translated $csv wasm
node tests/support/float32-application-proof.mjs csv translated $csv wasm
Remove-Item Env:NDARX_FORCE_WASM
```

Inspect the reported backend and Wasm flavor. Each proof compares eight
million standardized values against compensated binary64 arithmetic on the
represented Float32 inputs. Also check all 64 correlations or the analytic
four-pattern projection and its four summary vectors. `direct` and `fast`
replace `translated` for diagnostic comparisons. Expect nonzero exit for
the current direct layouts and unshifted fast CSV. Keep their failures.
The proof uses one process per formula. A million-row arithmetic probe
does not authorize the same job through the Wasm preview.

- Measure input rounding separately. Reject overflow and columns constant
  after rounding. Limit centering error to 1e-5 of a population standard
  deviation and relative scale error to 1e-5. The CSV report additionally
  allows 2^-23 times the absolute reference mean plus 1e-6 for rounding
  the restored mean. That allowance never applies to centering.
- Compare standardized values, projections, summary and correlation cells
  using 1e-6 absolute plus 1e-5 relative. The absolute term covers zeros
  and cancellation. Keep the Float64 CSV 1e-6 absolute and batch soak
  1e-10 absolute plus 1e-10 relative controls.

Run the installed tests via `prepare-local.mjs` on both majors with the
pair and root alone. Also force Wasm with native installed. Then use each
native receipt with its matching Node version, no forced GC, a fresh output
directory and no overlapping work. For example, from the repository root

```powershell
node tests/support/application-controls.mjs target/p53b-native22 $csv target/p53-repeat22
```

Use a fresh normal installation with `runtimeFiles`. The controller verifies
the Node executable and version, input hash, receipt paths, archives, loaded
files and copied examples. It probes actual module resolution before measurement
and matches the full set of example hashes against the recorded checkout.
It retains exit details, stdout and stderr per
child and writes a summary only after all four runs pass. It enforces the 1 GiB sampled RSS and 128 MiB
warm growth bounds, the ten-iteration CSV, one-generation batch and exact
checked/returned counts. For CSV parser or lifetime changes, repeat each
dtype in three fresh native processes per Node major. Compare post-yield
iterations 3 and 10 within each report. Preserve every failure even when
the peak remains under 1 GiB.

For P4.1 append `--include-native-controls` on each major. This performs
the four runs above once, reproduces the original installed 100-batch soak
and runs four 100-batch C/reverse export controls across both dtypes.
All 100 job reports must carry finite, nonnegative stage times. Keep
controller verification separate from worker compute and export. Import
and transpose copies are subsets of compute. The verifier must still check
every value at the original tolerances even when error text is deferred.
Use a dedicated fresh install. Three test-only files are copied with exclusive
creation under its package root and verified against the source receipt.
Keep that manifest and the separate unmodified checkout result from
`npm run memory:soak:native`. No diagnostic GC or timing runs may overlap.
A failed export check exits nonzero. Keep its stdout report with the exit
record and stderr. Growth failures carry all 100 samples, and interrupted
worker runs may contain partial samples. The receiver retains strict
numeric equality, including signed zero, and only formats mismatch messages
on failure. Never substitute a diagnostic trace for ordinary qualification.
Run `node --test examples/preview-consumer/prepare-local.test.mjs` for the
identity, skipped-flavor and isolation failure cases.
Use the [freeze checklist](../plan.md#one-qualification-pass) before handoff.

## Float32 fixture reproducibility

Run these checks in a clean candidate checkout. Use the Windows build
environment and repeat on Linux x64 with CPython 3.12.10 and the
`requirements-fixtures-ci.txt` wheel from CI. For Linux, install with
`python -m pip install --only-binary=:all: --require-hashes -r requirements-fixtures-ci.txt`.
Record the actual Python and NumPy builds with the SHA.

```sh
python -c "import sys, numpy as np; print(sys.version, np.__version__)"
python tests/crossval/test_float32_references.py
npm run fixtures:generate
git diff --exit-code -- tests/crossval/fixtures.json tests/crossval/randomized-alpha-fixtures.json tests/crossval/float32-kernel-reference.json tests/crossval/reduction-recipes.json tests/gold/fixtures
git status --porcelain=v1 --untracked-files=all
```

The last command must print nothing. The regression tests replay the weak
power and transposed matrix entries from [the failed rehearsal](alpha-candidate-evidence.md#a4-run-49105615890).
They also exercise rejection of excessive drift, signed-zero changes,
invalid shape, dtype and nonfinite outputs. Keep the native NumPy calculation
in the [generator](../tests/crossval/generate_crossval.py). The independent
runtime tests still compare both backends with the committed corpus. Preserve
unexpected differences and diagnose them before changing any fixtures.

## View and tooling regressions

Run `python tests/crossval/generate_crossval.py` with NumPy 2.2.6. The 36
`materialize` cases use the same source and explicit view transforms in
the supported runner and broad suite. Each operation covers both precisions
and six layouts. The direct parity selection includes 24 copy and flatten
cases. The broad suite exercises all 36 through the supported root including
the 12 `ascontiguousarray` subset cases. Direct tests also check identity,
independence, metadata, empty storage and rejection of non-C reshape.
Repeat on a fresh native and scalar Wasm build.

```powershell
cargo test --locked -p ndarx-core --no-default-features --test storage_safety
node scripts/run-vitest.mjs tests/spec/alpha-direct-evidence.test.ts tests/crossval/alpha-crossval.test.ts tests/crossval/crossval.test.ts
node scripts/run-vitest.mjs --force-wasm tests/spec/alpha-direct-evidence.test.ts tests/crossval/alpha-crossval.test.ts tests/crossval/crossval.test.ts
node --test benchmarks/vitest-discovery.test.mjs benchmarks/run-vitest-benches.test.mjs
npm run bench:layout:test
npm run test:ci
npm run test:ci:wasm:all
```

The Vitest 4 launcher bounds workers with `--maxWorkers=1` and isolates
the exhaustive native layout suite. Test and benchmark discovery share
a copy of the default exclusions plus dist, target and benchmark reports.
Keep the selected fixture setup and cleanup checks in
`tests/spec/reduction-benchmark-lifecycle.test.ts`. They inject a collector
into the same registration function as the one-shot benchmark.

The workflow tests in `tests/spec/release-workflow-policy.test.ts` exercise
main push and PR triggers for changes in either binding, the existing Miri,
ASan, full native/Wasm commands and dependency audit policies. CI sets
`NDARX_EXPECT_TIER` for each full suite. The assertion in
`tests/spec/native-memory.test.ts` runs outside the native-only skip guard.
Miri and ASan test the core. Trigger coverage alone supplies no hosted
execution evidence for native or Wasm. See the [local record](developer-preview.md#views-and-dependency-repair-2026-12-13).
