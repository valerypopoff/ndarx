# Testing and safety

[Development and CI](development.md#required-local-checks) lists the
ordinary checks. Use this guide for focused investigations.

Run one full Windows suite at a time. Parallel suites can exhaust the
five-second Git fixture timeout even in separate clones. Keep the limits
unchanged and isolate any failure before accepting the run.

The compatibility inventory counts direct `it` and `test` declarations
in TypeScript syntax, including one declaration per `each`, `runIf` or
`skipIf` table. Method calls such as `RegExp.test` do not count. Refresh
with `npm run compat:matrix` and verify with `npm run compat:check`.

For the [CSV worker](../examples/preview-consumer/README.md), compare a
single native pass with repeated passes over the same large file in each
precision. Above 32,768 rows, repeated native Float64 uses `corrcoef` and
Float32 uses block cross products. The installed 100,000-row cases check
input reuse and a partial final block. Check all 80 outputs against the
independent oracle on every pass. For the million-row control, retain
the 1 GiB sampled ceiling and 128 MiB growth limit from pass 3 to 10.
The equal-norm correlation test also checks exact positive and negative
unit correlations and undefined correlations with a constant channel.
The kernel divides by the common sum of squares directly when the two
sums agree, avoiding rounding twice through a square root.

| Change | Checks |
| --- | --- |
| Facade or adapter | [Supported contract](#supported-alpha-contract-gates), [experimental boundaries](#experimental-boundaries) |
| Storage or shape arithmetic | [Views](#focused-storage-and-view-contract), [shapes](#checked-shape-arithmetic), [Miri](#miri), [sanitizer](#linux-addresssanitizer) and [fuzzing](#bounded-cargo-fuzz-targets) |
| Numerical behavior | [Numerical regressions](#numeric-semantics-regressions), [precision](#application-precision-controls) and [fixtures](#float32-fixture-reproducibility) |
| Memory | [Native controls](#native-memory-controls), [external accounting](#native-external-memory-accounting) and [persistent worker](worker-validation.md) |
| Packaged applications | [Install matrix](#installed-application-matrix) and [blind evaluations](#blind-integration-evaluations) |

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
Each built Wasm flavor runs in a separate process. Only SIMD and relaxed SIMD
export `selectDenseXYZ`. Required capabilities must be present on both tiers.
Optional accelerators may differ. Diagnostic and raw-storage exposures remain
outside the supported contract. Required descriptor kinds must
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

### Experimental boundaries

Use the [domain map](architecture.md#experimental-modules) to select tests.
Run the affected suites on native and forced Wasm. Keep these checks separate
from supported-root parity evidence.

- [Boundary tests](../tests/spec/p2-internal-boundary.test.ts) import domains
  directly, reject dependency cycles and compare exported identities with
  compatibility paths. Preserve private helper boundaries when moving code.
- [Completeness tests](../tests/spec/p2-completeness.test.ts) exercise
  compatibility calls and guard shape and stride arithmetic before allocation.
- Check the [experimental entry point](../js/experimental.ts) in both import
  orders. Run `npm run api:check` and packed CommonJS and ESM probes for
  namespace or prototype changes. Check both optional native kernels and
  their fallbacks, including errors, output mutation and dtype handling.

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

With both backends built and NumPy 2.2.6 available, run
`python tests/crossval/check_workflow_selection.py`. The seeded check
compares raw Float32 depth maps and coordinates, stable Float64 alert
ordering, fresh and reused fallback columns in both row orders, and
same-precision fault repair. It checks the actual backend, input bytes
and signed zeros. Eight row counts cover single rows, tile boundaries,
the 8,192-row switch and the large-pair path above 131,072 rows.
The check uses binary input and output so NaNs and subnormals survive.
Python is only needed for this independent test.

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
Run the ordinary gate first. A separate regression repeats the workload
in a fresh process with background marking disabled. A third process
keeps 1.2 million small JS objects reachable to exercise serial marking
with more work per cycle. All three runs retain the
same inputs, three event-loop turns, ten batches, numerical assertions,
768 MiB absolute RSS and 128 MiB growth limits. A fourth process copies
a 900,000-by-8 Float64 input three times after import. Four logical owners
arrive in rapid succession without the time spent computing statistics.
Apply the same ten batches, event-loop turns, peak and warm-growth checks.
The error includes the runtime, batch number and samples up to the failure.

#### Windows Node 24 and 26 serial marking

On Windows x64 Node 24 and 26 the serial `composition` child also samples RSS
immediately after computation, before the three turns. Both readings must
stay below 768 MiB. Compare every batch from 4 through 10 to batch 3 at
each boundary. Growth of 128 MiB or more fails. The only baseline
adjustment applies after the turns. If batch 3 is at least 128 MiB below
**both** earlier readings, use the lower of those two readings for that
boundary. Keep the unadjusted batch 10 minus batch 3 delta in
`growth.afterYield`. The pre-turn baseline never changes. The ordinary,
live-object, copy-burst and 100-batch checks keep their existing rules.

On Windows Node 24.15.0 the first two post-turn samples were about 368 MiB,
batch 3 fell to 124 MiB and batches 4 through 10 returned to about 368 MiB.
The original post-turn check reported 244 MiB growth. It did not sample
before yielding, so only a new paired run can verify that boundary.
The child integration test now verifies the paired report on both versions.

On Node 26.8.1 the original diagnostic failed in six of ten fresh
processes. In each failure the native ledger showed zero live backing
bytes at batch 3 and 256,001,152 at batch 10. The 244 MiB swing matched
one batch of four matrices released early by the collector. The ledger
does not establish a growing live set. The regression tests exercise this
dip, missing corroboration, the absolute ceiling and a rise at either
boundary that disappears before batch 10.

Local retest in `target/mem26` used 40 serial runs, ten ordinary runs
and ten additional serial runs with the ledger. All passed. The largest
pre-turn growth was 0.25 MiB. No paired run needed the baseline adjustment.
Both 100-batch schedules grew about 2 MiB, with 8,000 exact comparisons
each. Six fresh processes per timing variant alternated the original
and paired sampler on the same library build. Across 60 batches per
variant, median compute time was 109.9 and 111.1 ms respectively, with
p95 of 122.6 and 119.5 ms. Timers exclude memory sampling. This change
affects test diagnostics only. Collection timing can still vary.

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

For the [write-heavy comparison](native-memory-ownership.md#write-heavy-batches-and-worker-recovery),
run these two schedules in fresh processes against the same diagnostic build.

```sh
node --no-concurrent-marking scripts/reproduce-native-overlap.mjs . cow write-all
node --no-concurrent-marking scripts/reproduce-native-overlap.mjs . cow write-yield
```

Both schedules mutate all four owners in each batch. Only `write-yield`
gives Node a turn between batches. Compare the live backing counts, sampled
peak and final RSS. Neither forces GC. The optional schedule leaves the
original synchronous assertion and default diagnostic suite unchanged.

The JSON report includes the live ledger and RSS at every sample. Exit
zero means the [specified ownership schedules](native-memory-ownership.md#local-reproduction)
were reproduced. RSS threshold crossings are observations. The burst
children omit intermediate turns and the controlled pair uses explicit
GC. The extra `write-all` schedule forces independent allocations in
every batch and can exceed 768 MiB. Keep this evidence separate from
ordinary acceptance. See the [measured results](native-memory-ownership.md#development-checkout-validation).

### Native external memory accounting

The private `benchmark-diagnostics` snapshot includes cumulative
`finalizerNanos` per environment. Rebuild older diagnostic binaries before
running the [mixed worker trace](worker-validation.md#isolating-contention-and-native-cleanup).
The timer and snapshot are absent from ordinary builds.

The native binding charges each backing once per environment. Small
backings need one adjustment and shared views need none. For capacity
above 128 KiB, a [zero adjustment](https://github.com/nodejs/node/blob/v22.23.5/deps/v8/src/api/api.cc#L9334-L9352)
reads the isolate's external memory counter. Use this only as a
[scheduling hint](https://nodejs.org/api/n-api.html#napi_adjust_external_memory).
The default threshold is 320 MiB. On Linux, use 96 MiB for backing
capacities above 8 MiB through 16 MiB inclusive. Check both sides of
each boundary and compare the [100-job latency and RSS runs](development.md#summary-worker-latency)
alongside the controls below. The first charge covers available space
up to the applicable threshold or one 2 KiB step,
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
The preview worker stops at 1 GiB sampled RSS or five minutes.
Run `npm run test:preview-consumer` for the checkout checks. Repeat the
full CSV suite in an installed consumer to include the worker and package
cases skipped in the checkout. Use the [batch tests](worker-validation.md#batch-memory-and-recovery)
for queue reentrancy, cancellation, malformed replies and recovery.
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

Release-only distribution checks are intentionally separate from source tests. `npm run registry:rehearse -- --release-directory release-packages` uses authenticated mutation and anonymous reads against isolated Verdaccio, installs the retained root through every declared npm `os`/`cpu`/`libc` selector, and rehearses withdrawal plus a synthetic forward-fix retarget while proving a seeded `latest` never moves. Release CI runs it on Node 22, 24 and 26. A successful rehearsal then creates a 30-day `candidate-evidence-<run-id>-<run-attempt>` artifact; `candidate-record.json` binds its run/attempt, full source SHA, toolchain, prerequisite results, manifest, all eight archives, and packaged JavaScript identity. The separate promotion workflow confirms the cited GitHub run is the completed manual rehearsal, verifies that exact tuple before npm credentials are available and again after approval, without compiling or repacking. After a real publication, `npm run release:verify-published -- --release-directory candidate-evidence/release-packages --provenance public` compares registry and downloaded bytes with the retained manifest, audits npm signatures, and runs credential-free CommonJS, ESM, declaration, and diagnostic consumers. See [`releasing.md`](releasing.md) for authority, private-provenance, and matrix rules.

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

## Full-size signal and regression soaks

Use an installed consumer containing the current `array-apps` sources and
its own package.json. Run each combination in a fresh Node process on
Node 22, 24 and 26, first as shown and then with `--long` appended.

```powershell
node tests/support/array-soak.mjs $native native spectrum
node tests/support/array-soak.mjs $wasm wasm spectrum
node tests/support/array-soak.mjs $native native signal
node tests/support/array-soak.mjs $native native regression
node tests/support/array-soak.mjs $wasm wasm signal
node tests/support/array-soak.mjs $wasm wasm regression
```

One worker reuses one monitor or model for 1,000 or 5,000 requests.
Every 100 requests, reject a constant frame or an overflowing prediction
at the last row immediately before a valid request. Check every output,
yield once per success, and keep ordinary GC. Require completion within
60 seconds, peak process RSS below 1 GiB and growth below 128 MiB from
both request 1 and request 100 to the last. The JSON report precedes the
growth assertion, so check the exit code. Timings cover successful calls
after the first 100, including conversions and excluding setup, input
generation, verification and the yield.

The FFT monitor checks 64 bins (`signal`) and 2,047 bins (`spectrum`).
Both import 32,768 bytes per frame and zero at setup. Exports are 1,024
and 32,752 bytes respectively. Sweep 64 different dominant frequencies
with a weaker secondary tone and check every bin.

### Node 26 Wasm monitor lifetime

At `7a53a67`, repeated imports alone grew Wasm linear memory. Adding the
FFT reproduced the growth before slicing or exporting. In a diagnostic
copy of the bindings, each real FFT frame registered five handles and
relied on finalizers for all five. A separate scoped probe released all
25,000 handles synchronously in 5,000 frames. Linear memory stayed at
1.375 MiB on both hosts. Process RSS also includes JavaScript, the
worker and the test harness. Run [signal-lifetime.test.ts](../tests/spec/signal-lifetime.test.ts)
to check the actual monitor on success and failure, including the full
FFT and borrowed projection bank.

Local x64 comparison with identical relaxed-SIMD Wasm binaries and the
updated JS and monitor. Each cell shows the median across six fresh
processes per version for 5,000 frames. Order was ABBA, BAAB, ABBA
with A as the original build. Growth starts at frame 100. Timing runs
used uninstrumented bindings and ordinary GC.

| Host and bins | RSS growth MiB, before → after | Peak RSS MiB, before → after | Median µs, before → after | p95 µs, before → after |
| --- | ---: | ---: | ---: | ---: |
| Windows 26.8.1, 64 | 206.5 → 1.4 | 293.8 → 86.9 | 93.7 → 46.0 | 335.3 → 65.5 |
| Windows 26.8.1, 2,047 | 237.0 → 1.9 | 327.3 → 87.6 | 158.1 → 82.4 | 391.3 → 129.1 |
| Ubuntu WSL2 26.15.1, 64 | 239.6 → 7.8 | 341.2 → 102.1 | 75.2 → 47.0 | 108.6 → 83.3 |
| Ubuntu WSL2 26.15.1, 2,047 | 183.3 → 7.7 | 284.5 → 103.5 | 104.4 → 84.7 | 176.7 → 152.1 |

All 24 original long runs crossed the 128 MiB growth limit. All 24
updated runs passed with 1,200 successful recoveries and the same
maximum absolute amplitude error (1.564e-13). Extending the loop to
50,000 frames once per host and width kept growth from frame 100 below
13 MiB on Windows and 21 MiB on Linux. The extended diagnostic retained
all timing samples and kept the same 60-second deadline. Scalar and
standard SIMD Wasm also passed both 5,000-frame workloads on both hosts.

### Earlier Windows FFT measurements

Windows x64 installed builds on Node 22.22.3 and 24.15.0 passed both
schedules with 480 total
recoveries and maximum absolute amplitude error below 1.57e-13.
Long runs with ordinary GC gave these results. Growth starts at request
100. Growth from request 1 reached at most 85.2 MiB.

| Node | Backend | 64 bins median / p95 us | Peak / growth MiB | 2,047 bins median / p95 us | Peak / growth MiB |
| --- | --- | ---: | ---: | ---: | ---: |
| 22 | Native | 143 / 211 | 149.0 / 32.6 | 231 / 316 | 117.2 / 36.0 |
| 22 | Wasm relaxed SIMD | 112 / 211 | 116.2 / 40.0 | 204 / 320 | 121.0 / 43.8 |
| 24 | Native | 150 / 207 | 168.5 / 59.6 | 246 / 335 | 149.2 / 63.1 |
| 24 | Wasm relaxed SIMD | 123 / 227 | 155.2 / 71.1 | 210 / 316 | 157.5 / 71.9 |

### Historical projection and regression baseline

Before the scalar vector fix, Windows x64, Node 22.22.3 and 24.15.0, local installed development builds
under `target/power-check/`. Each row is a single long run. Wasm selected
relaxed SIMD. RSS growth is measured from request 100.

| Task | Node | Backend | Median / p95 ms | Peak MiB | Growth MiB |
| --- | --- | --- | --- | ---: | ---: |
| Signal | 22 | Native | 0.220 / 0.449 | 145.0 | +47.2 |
| Signal | 22 | Wasm | 0.597 / 0.943 | 125.7 | +48.6 |
| Signal | 24 | Native | 0.211 / 0.437 | 187.5 | +65.1 |
| Signal | 24 | Wasm | 0.586 / 0.930 | 177.7 | +82.4 |
| Regression | 22 | Native | 1.348 / 2.449 | 205.5 | −15.1 |
| Regression | 22 | Wasm | 1.285 / 2.343 | 670.3 | **+497.2** |
| Regression | 24 | Native | 1.357 / 2.365 | 197.2 | −9.0 |
| Regression | 24 | Wasm | 1.250 / 2.139 | 392.2 | **+148.1** |

All 480 recoveries across the two schedules passed. Each 4,096-sample
frame imported 32,768 bytes and exported 1,024. All 64 bins agreed with
the two-tone formula within 8.3e-15 absolute error. The 100,000-row fit
and equally sized prediction batches gave exact coefficients, predictions,
residuals and RMSE. Each batch imported and exported 800,000 bytes each way.

Both Wasm regression processes already failed the short schedule with
166.4 and 153.2 MiB warm growth respectively. In the long runs Node 22
median RSS rose from 225 to 643 MiB across ten consecutive 500-request
windows. Node 24 stayed within 345–352 MiB after the first two windows.
RSS alone cannot distinguish live arrays from retained allocator capacity.

### Wasm scalar vector follow-up

On the original builds, 1,000 imports and exports alone ended at 138
and 162 MiB on Node 22 and 24. Applying the five prediction operations
without export or failed requests ended at 331 and 330 MiB. Each eager
step created another 800,000-byte result waiting for wrapper cleanup.
The [bounded vector path](storage-invariants.md#large-wasm-float64-vectors)
executes the operations at export using one private Wasm buffer.

The revised installed builds passed both schedules. The 1,000-request
runs grew 10.6 and 21.3 MiB after warmup. For the long comparison, run
the original, revised, revised and original builds in separate processes
on each Node version. The ranges below cover those two observations per
build on Windows x64 with relaxed SIMD. See local `target/vector/pair-*`.

| Node | Build | Median ms | p95 ms | Peak MiB | Warm growth MiB |
| --- | --- | ---: | ---: | ---: | ---: |
| 22.22.3 | Original | 1.282–1.372 | 2.273–2.337 | 661–668 | +491 to +497 |
| 22.22.3 | Revised | 0.863–0.871 | 1.284–1.289 | 159–161 | +22 to +29 |
| 24.15.0 | Original | 1.318–1.332 | 1.929–1.978 | 378–381 | +128 to +131 |
| 24.15.0 | Revised | 0.812 | 1.104–1.120 | 177–178 | −8.5 to +18 |

Every revised long run passed both RSS growth bounds, including the
first-to-last check. All original long runs failed that check. Both
builds gave exact results and recovered after every failure. Each request
still imports and exports 800,000 bytes per direction. Deferred work is
included in the export timer, so compare complete requests. These local
results do not qualify a release or change the preview worker limits.

### Linux Node 22 native regression memory

The local x64 qualification of `42f1453` saw 133.1 MiB growth from
request 1 to 5,000. One of four repeats exceeded 128 MiB on each of
`7a53a67` and `42f1453`. Use the native regression command above with
`--long`. Retain each process exit and its JSON, including failed runs.

The two shifts, multiplication and two additions previously created five
native output vectors per request. On Linux x64 Node 22, a scalar
subtraction on a fresh private Float64 vector of at least 65,536 elements
now snapshots the values once. Matching operations share those immutable
bytes. Each export evaluates its own prefix in order. Other operations
materialize their operand first. Avoid rewriting this as slope times input
plus intercept, which loses precision on shifted data.

Local Ubuntu WSL2, Node 22.22.2, 100,000 rows per call. The installed
control and development copy used the same native binary and client.
Only the compiled stable API differed. Six fresh processes per version
ran in ABBA, BAAB, BAAB order, with A as the control. These are medians
of the per-process measurements after the original 100-call warm-up.

| Metric | Control | Fused |
| --- | ---: | ---: |
| Median request, ms | 0.716 | 0.385 |
| p95 request, ms | 1.103 | 0.879 |
| Process peak RSS, MiB | 207.9 | 179.4 |
| RSS growth from request 1, MiB | 92.1 | 82.6 |
| RSS growth from request 100, MiB | 14.5 | 10.9 |

All six controls passed in this series. An earlier control reached
132.3 MiB growth. Across the six paired and six additional fused runs,
growth from request 1 stayed at 77.1–88.3 MiB. All 60,000 revised calls
returned exact predictions and residuals with 600 successful recoveries.
The separate diagnostic retaining all intermediate results counted 100
native scalar calls for 20 control chains and zero for the fused chains.
Local logs are in `target/reg22`. Repeat on rebuilt packages before
release. The earlier qualification evidence remains tied to its commit.

### Linux Node 26 native regression memory

On Ubuntu WSL2 x64 with Node 26.15.1, local qualification of `db47ac4`
saw 140.64 MiB growth over 1,000 requests. All 12 immediate repeats passed.
Reproduce with the [full-size regression workload](#full-size-signal-and-regression-soaks)
and keep failed processes in the comparison. Extending the Node 22 host
snapshot approach still exceeded the limit once in 30 concurrent processes.
The [private native owner](storage-invariants.md#native-regression-vectors-on-linux-x64)
avoids the extra snapshot without delaying unrelated native imports.

The control and revised consumer differed only in compiled `stable-api.js`.
Both used the same installed native binary, 100,000 rows per request,
default allocator and ordinary GC. Run four fresh processes per side in
balanced order for each sequential case. For contention pin both the
worker process and a CPU-bound Node process to CPU 4. For concurrency
run 12 waves with three controls and three revised processes together,
alternating launch order. Values are medians of per-process measurements
in control / revised order. Growth is the **maximum** from request 1.

| Schedule | Median ms | p95 ms | Peak RSS MiB | Max growth MiB | Failures |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 0.716 / 0.329 | 1.120 / 0.710 | 240.6 / 200.6 | 129.7 / 93.0 | 1 / 0 |
| 5,000 | 0.723 / 0.337 | 1.141 / 0.974 | 240.5 / 176.7 | 122.7 / 87.0 | 0 / 0 |
| 1,000 contended | 0.710 / 0.331 | 4.670 / 0.804 | 181.7 / 180.5 | 82.3 / 89.4 | 0 / 0 |
| 1,000 concurrent | 0.807 / 0.428 | 2.519 / 1.456 | 237.8 / 190.0 | 131.2 / 96.2 | 3 / 0 |

All 64,000 revised requests returned exact predictions, residuals, fit
and RMSE, including 640 recoveries. Maximum growth from request 100 was
16.0 MiB. A separate 24-request diagnostic kept all 120 intermediates
alive. Native scalar calls fell from 120 to zero and RSS growth from
114.4 to 42.3 MiB. This isolates allocation pressure. It does not establish
a leak or bound RSS on other systems.

### Linux Node 26 standalone subtraction

The preceding revision materialized one or two native subtractions for
fresh exports. Compare it with the [bounded scratch path](storage-invariants.md#native-regression-vectors-on-linux-x64)
using installed consumers with the same native binary. Time import through
fresh export of 100,000 Float64 values. Use separate processes with ordinary
GC, 100 warm-up requests, then 500 measurements. The mixed control alternates
the two lengths for 1,800 total requests and verifies every value after timing.

```sh
node tests/support/regression-shifts.mjs "$consumer" 1
node tests/support/regression-shifts.mjs "$consumer" 2
node tests/support/regression-shifts.mjs "$consumer" mixed
```

Repeat with `taskset -c 4` on a host with CPU 4 available. On Ubuntu WSL2 x64
Node 26.15.1, eight processes per side in balanced order gave these medians
of per-process results. Each cell shows previous / revised.

| Subtractions | CPU | Median ms | p95 ms | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| One | Unrestricted | 0.228 / 0.213 | 0.578 / 0.569 | 160.1 / 157.2 |
| Two | Unrestricted | 0.324 / 0.167 | 0.813 / 0.374 | 175.8 / 172.5 |
| One | Pinned | 0.230 / 0.203 | 0.597 / 0.450 | 142.9 / 139.9 |
| Two | Pinned | 0.313 / 0.160 | 1.071 / 0.332 | 144.7 / 136.3 |

The small unrestricted one-step p95 difference varied across trials.
Treat that case as comparable. Early detachment of single-shift scratch
raised peak RSS in exploratory runs. In-place JS subtraction alone raised
the pinned peak to about 170 MiB.

A separate run of the mixed control used four processes per side on each
schedule. All 14,400 revised batches matched at every position. Unrestricted
p95 fell from 0.684 to 0.538 ms and median peak RSS from 168.4 to 160.6 MiB.
Pinned p95 fell from 0.610 to 0.371 ms while median peak RSS rose from
150.9 to 154.0 MiB. These runs include verification outside the timer.

The complete model still uses its existing direct output path. All 30
revised application processes passed across short, sustained, contended
and concurrent schedules, with 46,000 exact batches and 460 recoveries.
Maximum growth was 102.1 MiB. The 5,000-batch median / p95 changed from
0.327 / 0.717 to 0.334 / 0.664 ms. Short-run p95 moved from 0.766 to
0.811 ms. Local logs under `target/reg26` use `accepted*` for the earlier
regression comparison and `shift*` for this follow-up. Repeat on rebuilt
archives before using the results for a release.

### Linux and macOS regression comparison

The [comparison snapshot](https://github.com/valerypopoff/ndarx/tree/408beecf62d8bf2c1a74fc0f9135bd4bcd028ae6)
contains the hashed runtime files from both Windows development builds,
the regression client and the unchanged soak. Run `node check.mjs 22`
and `node check.mjs 24` with the corresponding Node binaries. Each process
uses relaxed-SIMD Wasm. A 1,000-request check per build precedes four
5,000-request runs in original, revised, revised, original order. The
table averages the two long runs per build. Each arrow goes from original
to revised. RSS is in MiB and latency in ms.

| Host and Node | Peak RSS | Growth from request 1 | Growth from request 100 | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Ubuntu 24.04 x64 WSL2, 22.22.2 | 612 → 169 | 516 → 69 | 414 → 13 | 1.229 → 0.641 | 2.601 → 1.560 |
| Ubuntu 24.04 x64 WSL2, 24.22.3 | 395 → 183 | 288 → 67 | 176 → 23 | 1.148 → 0.559 | 2.235 → 1.400 |
| macOS 15.8.3 ARM64, 22.23.5 | 851 → 255 | 763 → 168 | 624 → 69 | 1.469 → 0.871 | 3.977 → 2.234 |
| macOS 15.8.3 ARM64, 24.23.0 | 560 → 331 | 464 → 237 | 326 → 138 | 1.151 → 0.817 | 2.809 → 2.098 |

All 88,000 requests produced exact results, with 880 successful recoveries.
The revised Linux runs passed both schedules. Use `target/vector-linux-final/`
for those reports. The pilot truncated original-build reports on exit through
a pipe. The comparison writes each child report directly to a file.

The [Mac job](https://github.com/valerypopoff/ndarx/actions/runs/50189309639)
failed both Node steps. All six revised runs exceeded 128 MiB from the
first request. Long-run warm growth was 63.09 and 74.98 MiB on Node 22,
149.56 and 127.36 MiB on Node 24. The latter pair straddles the limit.
The aggregate JSON omits failed runs. Use the individual reports in
`target/vector-mac-results.zip` (SHA-256
`14c0f26b42709be51c5ceb927edccfe6c6d3ac5a12a1a1b50d9ae5af715623b9`).
Endpoint growth alone does not identify which allocations remain live.

### macOS Wasm vector buffer lifetime

The [allocation controls](https://github.com/valerypopoff/ndarx/actions/runs/50243145187)
sampled 5,000 requests on macOS 15.8.3 ARM64. Wasm linear memory stayed
at 6.75 MiB on Node 22.23.5 and 24.23.0. The JavaScript-only control
allocating three 800,000-byte arrays per call grew 104 and 260 MiB.
Reusing all three grew 3 and 4 MiB. This isolates host buffer churn.
The reuse control cannot serve callers who retain results. Giving all
three arrays bounded resizable backing reduced growth to 71 and 63 MiB
but increased median latency.

The [verification run](https://github.com/valerypopoff/ndarx/actions/runs/50244370780)
compared the previous vector path (`after` in the artifact) to the
[revised buffer policy](storage-invariants.md#large-wasm-float64-vectors)
and updated regression client (`candidate`). To reproduce, use the
[test snapshot](https://github.com/valerypopoff/ndarx/tree/bc96e2c7746fa79e13060a2d02473fa2293f664d)
on Apple Silicon. Run `node ownership.mjs` and `node verify.mjs 22`
or `node verify.mjs 24` under the matching Node major. The harness checks
both sets of file hashes. Node patches differ from diagnosis. Compare
only within the verification run.

The table averages two 5,000-request runs per build in the same order
as the preceding comparison. RSS is in MiB and latency in ms.

| Node | Peak RSS | Growth from request 1 | Growth from request 100 | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 22.24.0 | 272 → 178 | 186 → 26 | 102 → −44 | 0.845 → 0.560 | 2.160 → 1.434 |
| 24.24.0 | 353 → 183 | 260 → 33 | 146 → 17 | 0.701 → 0.523 | 1.617 → 1.332 |

All six revised runs passed, including the 1,000-request checks.
Every previous run exceeded 128 MiB from the first request. Peak RSS
stayed below 1 GiB throughout. The revised build produced exact answers
on 22,000 batches and recovered after all 220 injected failures. Earlier
results survived resizing, detachment and later calls. These relaxed-SIMD
results measure the whole change. They cannot attribute the speedup to
the allocator alone. Local artifact copies are `target/vector-diag-mac.zip`
and `target/vector-mapped-mac.zip`.

### Windows and Linux checks after the macOS buffer fix

The [same snapshot](https://github.com/valerypopoff/ndarx/tree/bc96e2c7746fa79e13060a2d02473fa2293f664d)
and `verify.mjs` schedule ran on Windows x64 and Ubuntu 24.04 x64
under WSL2. The runtime and client hashes matched the Mac comparison.
These hosts use fixed buffers. The separate ownership check asserted
fixed backing and detached the first export by transfer instead of
shrinking it. Repeated exports, branches, rejected inputs and subsequent
calls preserved independent results.

Each arrow compares the previous scalar vector build to the updated
runtime and client. Values are means of the two 5,000-request runs per
build, each scoring 100,000 rows per request with relaxed SIMD. Timing
includes the output read. RSS is in MiB and latency in ms.

| Host and Node | Peak RSS | Growth from request 1 | Growth from request 100 | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Windows 22.22.3 | 160.6 → 165.6 | 71.2 → 79.4 | 47.8 → 49.0 | 0.872 → 0.568 | 1.344 → 0.990 |
| Windows 24.15.0 | 178.2 → 178.5 | 80.6 → 56.4 | 41.2 → 20.7 | 0.817 → 0.594 | 1.053 → 0.759 |
| Linux 22.22.2 | 167.0 → 169.1 | 71.5 → 65.8 | 12.0 → 9.8 | 0.589 → 0.335 | 1.290 → 1.005 |
| Linux 24.22.3 | 177.3 → 181.8 | 73.5 → 61.3 | 25.8 → −4.1 | 0.524 → 0.322 | 1.250 → 1.067 |

Peak RSS increased slightly on each host. On Windows Node 22, the
largest increase, updated 500-request median RSS stayed between 125
and 131 MiB after the first window in both long runs. All 24 runs,
including the 1,000-request checks, passed the 1 GiB peak and both
128 MiB growth limits. The new build also passed 1,000 requests per
host and Node version on scalar and SIMD. Across the three flavors
the new build produced exact results for 52,000 batches and recovered
after 520 injected failures. Only relaxed SIMD had paired timing runs.
Local reports and the sample audit are in `target/vector-validation/`.

## Signal, image and regression controls

### Measured regression input

`npm run test:app` also runs the [regression client](../examples/array-apps/regression.mjs)
on [120 measured observations](../tests/support/worker-observations.json) from
the [Windows worker check](worker-validation.md#standalone-application-check-on-windows-x64).
The MIT-licensed fixture contains only pairs of row count and elapsed
compute milliseconds, in collection order. It uses every full eight-feature
job from the Node 22.22.3 Float64 extended schedule on 21 December 2026.
The requests were generated and the responses are measured times. This is
an example of fitting observed runtime at two sizes, with no extrapolation
or speed claim.

To reproduce the extraction, filter `jobs` from
`target/check-28f/soak-22.22.3-float64.json` to `mode === 'full'` and
`features === 8`, then retain `[rows, computeMs]` without rounding.
The checked-in fixture SHA-256 is
`0f0ae87b7454117356b7f3087315643f6ad4767efb9f2e9327d9c8d9306d5585`.
Replaying it needs no private inputs. New timings will differ.

The [check](../tests/support/check-observed-regression.mjs) trains on the
first 80 rows and scores the last 40 after injecting an invalid response.
The independent pair-difference reference checks coefficients, predictions,
residuals and RMSE with the existing absolute and relative tolerances.
It must reject a one-millisecond error in the final prediction. Run
`node tests/support/check-observed-regression.mjs <consumer>` to replay it
with an installed consumer containing the array application files.

Run the [three standalone clients](../examples/array-apps/README.md)
against a trusted local archive directory containing `local-preview.json`
and both tarballs. Use a populated npm cache. Run once per Node major
with a new output directory. Keep the frozen release matrix separate.

```powershell
node tests/support/application-controls.mjs --array-apps $archives $output
```

The runner checks archive hashes and makes separate native and root-only
Wasm installations offline. It copies the checkout clients, keeps
[scalar references](../tests/support/array-reference.mjs) outside the
consumers, and records source and runtime hashes, input digests, exit
status, timing, RSS and transfer counts. Compute time includes validation
and JS conversions and excludes public array imports and exports. Setup
includes fitting or matrix preparation. The verifier checks every result,
including the request following a rejected input. No explicit GC is used.

The 18 December extreme-scale follow-up used local Windows installs
under `target/power-check/` on Node 22.22.3 and 24.15.0, native and
relaxed-SIMD Wasm. Each passed eight tests and the three independent
application probes. A four-sample cosine at 25 Hz must return its exact
amplitude even at the smallest positive and largest finite Float64.
Calibration checks identity fits, unequal training scales, finite RMS
errors whose squares overflow or underflow, and recovery after an
unrepresentable residual. A separate 100,000-row check recovered slope
two and zero error for alternating zero and 2^700 predictors. These
checks use analytical expectations because the ordinary scalar reference
also squares differences directly.

On 18 December 2026 Windows x64 Node 22.22.3 and 24.15.0 each passed
three tasks on native and Wasm. The December 16 local root and native
archive hashes begin `09333fbf` and `8bb79266`. All 36 graded requests
passed. The 12 probe processes peaked at 45.16–57.60 MiB with at most
1.76 MiB growth. All four PPM files matched byte for byte. See local
`target/apps-22-d` and `target/apps-24-d`. These bounded synthetic checks
leave the six-client freeze and a redistributable real-world input open.

| Application | Setup import | Import per request | Export per request | Porting observation |
| --- | ---: | ---: | ---: | --- |
| Vibration | 102,000 B | 2,040 B | 400 B | Reusing the basis avoids another 102,000-byte import per frame. |
| Camera | 36 B | 43,200 B | 43,200 B | Widen the byte view to Float32, reverse matrix rows for BGR and export clamped bytes. |
| Power | 8,192 B | 1,024 B | 1,024 B | Reuse the fit. Subtract predictions from targets in JS to avoid a 1,024-byte target import and a 1,024-byte residual export. |

The table describes current clients. Camera output previously crossed
the boundary as 345,600 Float64 bytes before JS clamping. Each corrected
channel depends only on its input and green. The installed tests cover
all 65,536 pairs per channel and an uneven BGR split. All four offline
installs passed the three probes and matched the prior PPM byte for byte.

On 18 December 2026, local Windows x64 comparisons alternated direct
export and `new Uint8ClampedArray(np.toTypedArray(a))` on the same build
after 16 warmup pairs. For Float32 and Float64 at 160 × 90 (300 pairs)
and 640 × 360 (80 pairs), median export time fell 56–86% across Node
22.22.3 and 24.15.0, native and relaxed-SIMD Wasm. All p95 times fell too.

For the whole camera, compare the previous byte-import client with
the current one in separate processes. Reuse the transform for 160
640 × 360 RGB frames, byte `i * 37 % 256`, yielding with `setImmediate`
between requests. Include validation and conversions. Sample peak RSS
with `process.resourceUsage().maxRSS` without forced collection.

| Node and backend | Median ms before → after | p95 ms before → after | Peak RSS MiB before → after |
| --- | ---: | ---: | ---: |
| 22 native | 8.40 → 2.56 | 9.84 → 3.13 | 130.3 → 119.3 |
| 24 native | 8.12 → 2.47 | 9.27 → 2.98 | 135.5 → 125.2 |
| 22 Wasm | 15.38 → 2.28 | 20.63 → 4.38 | 253.2 → 189.6 |
| 24 Wasm | 13.86 → 2.07 | 18.81 → 3.96 | 265.6 → 202.7 |

These local diagnostics include the exact Float32 projection and two
native blocks above 131,072 pixels. The blocks add a byte assembly copy.
RSS depends on collection timing and view lifetimes. The separate
[Float64 regression](#repeated-wasm-byte-projections) led to a Wasm optimization.

Keep the fixed-band projection and centered dot products as small controls.
The [full spectrum](benchmarking.md#vibration-monitor) and multiple
predictor example exercise the supported Fourier and least-squares APIs.

### Repeated Wasm byte projections

Run each [control](../tests/support/wasm-byte-projection.mjs) in a fresh
process against a local root-only installation. The input changes on every
frame. Each 640 × 360 result is checked against independent scalar math
and JavaScript clamping outside the timer. Include the export in timings
because the facade can defer multiplication until the first use.

```powershell
node tests/support/wasm-byte-projection.mjs $consumer 160
node tests/support/wasm-byte-projection.mjs $consumer 1000
```

Before the repair a 320-frame Node 24 diagnostic showed Wasm linear
memory growing to 358 MiB with clamped export versus 140 MiB with the
old Float64 export. Finalizers ran, but more unreachable matrices
accumulated between collections. Keeping just the byte input compact
still allowed the product to accumulate. The [ownership change](storage-invariants.md)
keeps the large floating intermediates inside one Rust call.

Local Windows x64 relaxed-SIMD installs on 18 December 2026, two runs
per build in old/new/new/old order, without explicit GC. The baseline
already uses clamped export. Ranges show both 160-frame runs.

| Node | Peak RSS MiB before → after | Median ms before → after | p95 ms before → after |
| --- | ---: | ---: | ---: |
| 22.22.3 | 316.5–318.7 → 130.9–131.6 | 4.32–4.57 → 4.05–4.20 | 8.30–10.27 → 5.69–5.73 |
| 24.15.0 | 313.1–317.3 → 132.3–132.7 | 3.62–3.78 → 3.48–3.49 | 6.98–7.25 → 4.96–5.03 |

Over 1,000 frames peak RSS rose from 132.7 MiB at frame 160 to 136.2 MiB
on Node 24 and stayed at 130.7 MiB on Node 22. Node 24 scalar and SIMD
also passed 160 frames. The Float32 camera retained identical PPM output.
These results cover byte imports with small weights and clamped export.
The [installed lifetime checks](#installed-wasm-lifetime) cover a different workflow.

### Installed Wasm lifetime

Use an offline root-only installation. Copy the preview consumer files
with `copyConsumerExamples` from `scripts/packed-consumer.mjs` into the
consumer directory. Run from the repository root with each Node major.
Generate the input once and use fresh processes for three repetitions of
each worker. The diagnostic switch lifts only the preview admission cap.
Keep the RSS stop, ordinary collection, deadline and event-loop turns.

```powershell
node "$consumer/generate-csv.mjs" "$consumer/telemetry.csv" 1000000
node "$consumer/run-worker.mjs" "$consumer/telemetry.csv" 10 wasm --diagnostic-wasm
node "$consumer/run-worker.mjs" "$consumer/telemetry.csv" 10 wasm --diagnostic-wasm --dtype float32
node tests/support/wasm-memory-soak.mjs $consumer
```

Check that the reported package entry belongs to the installation.
Require sampled RSS below 1 GiB and growth below 128 MiB from CSV
iterations 3 to 10 and soak batches 20 to 100. The [Wasm runner](../tests/support/wasm-memory-soak.mjs)
uses the native schedule and its 80-value analytic oracle unchanged.
Use `tests/spec/dense-lifetime.test.ts` for escaped aliases, mutation,
independent copies, error recovery and comparison with eager arithmetic.

For a separate synchronous stress test, run
`node tests/support/wasm-memory-soak.mjs $consumer --synchronous`.
This omits all three turns between batches. It records `afterCompute`
samples and enforces the same schedule, oracle, deadline and RSS limits.
The ordinary check still requires `afterYield` samples. Compare
`processPeakRss` (the OS high-water mark in bytes) across fresh processes.
The parent timer can miss short spikes between imports.

Use a fresh process per command. On Linux choose a CPU in the current
affinity mask for the pinned run. The fixed-size controls use the same
80-value oracle on every batch and compare batches 20 and 100 at the
requested size. Both the OS peak and the timer samples must stay under
1 GiB. Keep the default allocator and alternate builds between runs.

```sh
taskset -c 4 node tests/support/wasm-memory-soak.mjs "$consumer" --synchronous
node tests/support/wasm-memory-soak.mjs "$consumer" --synchronous --rows=250000
node tests/support/wasm-memory-soak.mjs "$consumer" --synchronous --rows=1000000
```

Windows x64, 18 December 2026, relaxed SIMD, three installed runs per cell.
Ranges are sampled peak RSS and growth in MiB. All twelve runs passed.

| Node | CSV peak | CSV growth | 100-batch peak | 100-batch growth |
| --- | ---: | ---: | ---: | ---: |
| 22.22.3 | 515.7–523.7 | 51.6–53.7 | 406.8–415.5 | −1.0–0.7 |
| 24.15.0 | 528.2–528.5 | 60.0–60.3 | 563.3–569.6 | −0.02–29.3 |

The maximum CSV error was 3.0 × 10⁻¹⁵. Node 24 scalar and SIMD also
passed one million-row analytic composition each. Separate 250,000-row
checks timed 12 complete analytic batches per process in old/new/new/old
order. Median time fell from 31.84–32.04 to 26.85–26.93 ms on Node 24
and from 27.62–28.63 to 24.44–27.35 ms on Node 22. These are local
diagnostics. The earlier byte projection still passed 1,000 frames on
both majors. See local `target/dense` and `target/lifetime` for receipts.

### Linux Node 24 Float32 CSV worker

The original loaded 137.65 MiB increase stopped by pass 5. The standalone
worker held a full native row-major import while copying its transpose and
created three 1 MiB matrices per full correlation block. A diagnostic
65,536-row block increased measured growth to 152.16 MiB. Retaining the
full native input and slicing views reached 214.12 MiB. These results show
sensitivity to allocation size and lifetime. They do not establish a leak
or identify a particular allocator as the cause.

For repeated native Float32 jobs above 32,768 rows on Linux x64 Node 24
with multiple CPUs available, the initial fix packed the statistics vectors
once, detached the private packing buffer immediately after copying it
and used 16,384-row correlation blocks. A 22,528-row trial reached 123.20 MiB
growth under load. On a single allowed CPU the smaller blocks raised peak
RSS in long runs, so that case keeps the previous implementation.

Reproduce with the signed `6b47d10` packages on Ubuntu x64 under WSL.
Compare the original and checkout consumers with the same million-row
telemetry file and default allocator and GC. Run
`node run-worker.mjs telemetry.csv 10 native --dtype float32` on Node
24.22.3 alongside Node 22 and 26 native CSV workers and the ordinary Node
26 Wasm soak below. Alternate the order of the two consumers in fresh
processes. Check RSS after yield on pass 10 minus pass 3 against 128 MiB
and peak sampled RSS against 1 GiB. A zero process exit alone does not
check growth. Retain the per-pass numerical oracle and check all channels
at the 32,768-row threshold and with a one-row tail.

The initial memory fix was measured in eight loaded pairs against the
original worker, before the channel mean optimization below.
Times are milliseconds. The p95 uses nearest rank. With eight whole
jobs per variant the upper endpoint is the observed maximum.

| Node 24 loaded | Original | Updated |
| --- | ---: | ---: |
| Largest pass 3–10 increase (MiB) | 92.12 | 31.55 |
| Median / maximum sampled peak (MiB) | 395.84 / 476.16 | 348.37 / 401.77 |
| Job median / maximum | 1506 / 1630 | 1472 / 1552 |
| Numerical p95 including setup | 127.84 | 85.04 |
| Passes 2–10 median / mean / p95 | 41.47 / 45.44 / 67.86 | 42.93 / 44.60 / 61.45 |

The original limit breach did not recur in the paired controls. The
updated worker traded a slower warm median for lower mean and tail times
under this load. In four unrestricted 100-pass diagnostic pairs with
only the iteration cap raised, the same compact path had warm median
31.70 vs 31.79 ms and p95 40.51 vs 39.55 ms. Maximum growth from pass
3 to 100 fell from 34.36 to 3.64 MiB. These timings vary with contention.
Do not infer universal latency gains. Means and scales matched exactly.
Correlation changed by at most 3.58e-7 from regrouping the products.
Both used at most 13.83% of the numerical error budget.

Local reports in `target/linux24-csv-check` use `checkbase` and
`checkcurrent` for the final comparison, `singleoldlong` and `singlelonger`
for the unrestricted diagnostic. The earlier 12 loaded pairs also passed
on the compact path with at most 32.07 MiB growth. All 33 CSV tests passed
on each backend on Node 22, 24 and 26 and on pinned Node 24 native.

#### Warm channel reductions

On the compact path, each row of the packed statistics input is one
contiguous channel. The native whole-vector Float32 mean uses the dense
pairwise sum. The axis reduction uses indexed reads. Keep eight shared
views for the file and recompute the means on every iteration. Caching
all imported correlation blocks instead raised peak RSS in local trials.

For the three-way comparison, rotate the original worker, memory fix
and dense means through the same four-worker load for nine rounds.
Use fresh processes on each run. Preserve the materialized input,
conditioning and independent numerical reference. Check warm latency
on passes 2–10 separately from all passes and whole-job elapsed time.

| Loaded timing, ms | Original | Memory fix | Dense means |
| --- | ---: | ---: | ---: |
| Warm channel means, median | 10.28 | 9.09 | 2.46 |
| Warm numerical pass, median | 42.82 | 42.80 | 36.07 |
| Whole job, median | 1549 | 1525 | 1447 |
| Warm numerical pass, p95 | 61.23 | 58.11 | 52.26 |

The three-way run did not reproduce the earlier 3.5% gap between the
two controls. The updated worker beat both. Four additional alternating
100-pass pairs with only the iteration cap raised reduced warm median
from 33.50 to 28.71 ms and p95 from 41.54 to 39.20 ms. The largest
pass 3–100 RSS increase fell from 3.98 to 3.07 MiB.

Ten more alternating pairs showed sensitivity to contention. Across
the 19 sequential comparisons warm median fell from 43.24 to 36.70 ms,
but warm p95 rose from 60.83 to 63.32 ms. Whole-job median fell from
1,504 to 1,487 ms and the slowest job increased from 1,882 to 1,915 ms.

To compare the same periods of load, run both Node 24 workers together.
Swap CPU sets 2–4 and 8–10 each round, with the Node 22 CSV worker on
5,11–13 and Node 26 Wasm soak on 0–1,6–7. This changes the background
workload from the earlier protocol. Across 16 simultaneous pairs:

| Metric | Memory fix | Dense means |
| --- | ---: | ---: |
| Warm median / p95 (ms) | 42.91 / 62.48 | 35.28 / 53.76 |
| First pass median / maximum (ms) | 90.82 / 117.27 | 88.13 / 123.71 |
| All passes p95 (ms) | 89.30 | 87.62 |
| Whole job median / maximum (ms) | 1502 / 2026 | 1432 / 1946 |
| Sampled peak RSS median / maximum (MiB) | 371.80 / 416.09 | 317.06 / 380.65 |
| Maximum pass 3–10 growth (MiB) | 98.77 | 65.74 |

The speedup held across schedules. Tail latency did not improve in
every schedule. All channel statistics, correlations, top pairs and
error metrics matched the memory fix exactly. See local reports in
`target/linux24-csv-warm` including `summary.json` and `concurrent.json`.

#### Sequential Float32 variance and correlation

Large contiguous Float32 variance and standard deviation now borrow
aligned slices. The squared deviations are computed inside the same
128-element leaves as dense sums. Keep the shifted center, 8,192-element
blocks, irregular tail, degrees of freedom and scaled standard deviation
fallback. Smaller, unaligned and strided inputs retain indexed reads.
No array of deviations is materialized.

For a matched native comparison, build `ndarx-node` twice with
`cargo build --locked --release -p ndarx-node` on Ubuntu x64 under WSL
using Rust 1.95. Use `6b47d10` for the control and change only
`accumulation.rs`, `float32.rs` and `stats.rs` in the core crate for
the candidate. In separate copies of the installed consumer, substitute
the respective `libndarx_node.so` for `ndarx.linux-x64-gnu.node`.
These development binaries have no signed build identity. Retain the
signed packages unchanged for the other three background processes.

Run the four-worker protocol above with one Node 24 job at a time.
Rotate all six orders twice for the axis means control, dense means
control and dense means with the new variance path. Across 12 jobs
each, warm median / nearest-rank p95 was 40.92 / 57.83, 33.72 / 56.04
and 26.95 / 45.50 ms respectively. The last two still had individual
RSS growth failures of 175.83 and 158.55 MiB. An unrestricted trial
caching the native correlation inputs instead reached a median peak
of 364 MiB, so the worker continues to import blocks on demand.

Two worker experiments were discarded. Relying on GC to release the
packing array reduced median peak RSS, but one of 20 jobs grew by
177.34 MiB. Yielding every eight blocks added scheduling delays and
warm p95 reached 142.71 ms across six jobs under heavy load. Keep
the original worker, default allocator and GC, and all growth checks.

Adding eight alternating pairs under heavier contention brought the
dense means comparison to 20 jobs per build (180 warm samples each).
In 16 pairs the new build had a lower warm median. Results for all
20 pairs include the slowest processes. Host load varied substantially.

| Linux Node 24.22.3, one million rows | Control | Dense variance |
| --- | ---: | ---: |
| Warm calculation median / p95 (ms) | 42.54 / 90.87 | 38.60 / 77.22 |
| Warm standard deviation median / p95 (ms) | 12.94 / 24.37 | 5.98 / 15.38 |
| First pass median (ms) | 95.41 | 86.31 |
| All passes p95 (ms) | 119.87 | 117.50 |
| Whole job median (ms) | 1555.47 | 1512.13 |
| Sampled peak RSS median / maximum (MiB) | 319.64 / 471.41 | 319.76 / 472.19 |
| Pass 3–10 growth above 128 MiB | 1 of 20 | 1 of 20 |

Treat the intermittent growth as unresolved. Both builds matched the
signed reference's statistics, correlation matrix, top pairs and error
metrics exactly. Local reports in `target/linux24-csv-tail/summary.json`
use `racecontrol` and `racecandidate` for these jobs.

Four alternating 100-pass pairs without competing workers (only the
iteration limit raised) had warm median / p95 of 29.42 / 38.25 ms
before and 25.43 / 36.02 ms after the Rust change. Maximum pass 3–100
growth fell from 4.20 to 3.01 MiB. A separate Node 24 comparison checked
1,080 variance and standard deviation outputs byte for byte across
whole arrays, axes, transposes, offset slices, extreme scales, nonfinite
inputs and both population and sample statistics.

#### Bounded correlation scratch

Use the [scoped Float32 operation](development.md#scoped-float32-computation)
on the compact Linux x64 Node 24 worker path. Previously, 62 blocks
per million-row pass each created an imported array, a centered array
and a normalized array. The three sets of eight-channel Float32 arrays
total 96,000,000 bytes per pass, even though the worker only needs the
current block. Native wrappers can survive until finalization.

Compare two local release-mode builds with dense variance enabled.
Use the previous JS and native pair for the control. For the new pair
compile TypeScript and rebuild the native addon with the standardized
Gram kernel. Keep the same input, channel means, scales, 16,384-row
product order, partial block, Float32 additions and final division.
The new native normalization buffer is at most 512 KiB for eight
channels. This excludes matrix multiplication's internal scratch.
No forced GC, heap limit or allocator setting is needed.

For an allocation trace only, build the native addon with
`--features benchmark-diagnostics`. Compare the differences in
`wrapperRegistrations` and `bytesRegistered` from
`__ndarxNativeMemorySnapshot()` immediately before and after
`blockCorrelation` for each worker. These counters measure native
array wrappers and their charged backing stores, not total RSS.
Run timing and RSS measurements separately without diagnostics.

On each of ten diagnostic passes, native registrations fell from 372
wrappers and 96,074,752 bytes to two wrappers and 512 bytes. The latter
are the imported 8×8 sum and its division result. The native scratch
and returned typed array are outside these counters.

On Linux x64 Node 24.22.3 under WSL, alternate 12 fresh pairs with
the three background processes above. Then run four unrestricted
100-pass pairs without background jobs, changing only the iteration cap.
Keep every pass in the numerical checks. Pool warm passes starting
at pass 2 and use nearest-rank p95. Times are specific to this host load.

| Million rows × eight channels | Previous | Scoped Gram |
| --- | ---: | ---: |
| Loaded correlation median / p95 (ms) | 42.17 / 82.40 | 10.65 / 17.69 |
| Loaded warm calculation median / p95 (ms) | 59.05 / 98.03 | 22.35 / 36.48 |
| Loaded whole job median (ms) | 2726 | 2118 |
| Loaded maximum sampled RSS (MiB) | 384.95 | 289.81 |
| Maximum growth from pass 3 to 10 (MiB) | 66.26 | 0.00 |
| Unrestricted warm median / p95 (ms) | 31.95 / 56.03 | 14.86 / 24.41 |
| Unrestricted maximum sampled RSS (MiB) | 476.92 | 288.32 |
| Maximum growth from pass 3 to 100 (MiB) | 160.33 | 2.82 |

The second long control reproduced the step increase on passes 4–5.
All optimized jobs passed the unchanged 128 MiB growth and 1 GiB peak
checks. The statistics, correlation matrix, strongest pairs and errors
matched the reference exactly. No pass used more than 13.83% of the
numerical budget. Local reports in `target/linux24-csv-gram/summary.json`
label the previous dense variance build `candidate` and the new one
`gram`. These are local development measurements only.

### Linux memory follow-up for a42e7eb

On Ubuntu x64 under WSL, repeat the ordinary Wasm soak on Node 26.15.1
and the native million-row CSV worker with `10 native --dtype float32`
on Node 22.22.2, 24.22.3 and 26.15.1. For each command run twice
unrestricted, twice pinned to CPU 4 and three times alongside the other
three commands. Start fresh processes with default allocation and GC.
Keep the 1 GiB ceiling and 128 MiB growth limit per process.

| Fresh controls | Passed | Largest growth | Largest peak |
| --- | ---: | ---: | ---: |
| Wasm composition, batches 20 to 100 | 7/7 | 62.44 MiB | 503.28 MiB OS |
| Native Float32 CSV, passes 3 to 10 | 21/21 | 32.07 MiB | 393.70 MiB sampled |

Preserve the larger observations from the original qualification.
In `wasm26-extra-4.log`, RSS rose 123.09 MiB from a low batch 20.
Node's ArrayBuffer counter rose 122.07 MiB, equivalent to two full
inputs. Batch 10 was already within 2 MiB of batch 100. These counters
can overlap. Their changes alone cannot identify which buffers survived.

For diagnosis, cycle the same schedule ten times in one worker, keeping
the three event-loop turns per batch. The 1,000-batch OS peaks were
517.30 MiB ordinarily and 514.89 MiB with tracing. Neither rose after
batch 750. Sampled Wasm linear memory stepped from 77.81 to 138.88 MiB
at batch 230 and stayed there. A separate 400-batch trace still saw
123.85 MiB growth within a 100-batch window. Reusing one input per shape
in a diagnostic copy reduced the 400-batch peak from 511 to 465 MiB
but left 61 MiB swings. All 80 results per batch were exact.

The original Node 22 and 24 CSV outliers grew 112.77 and 116.42 MiB.
Both added less than 1 MiB from pass 5 to 10. Reparse the same file
30 times in one worker, with ten passes per job, to check for accumulation.
Default OS peaks reached 574.59, 641.29 and 575.53 MiB on Node 22, 24
and 26. The largest increase in the high-water mark over jobs 21–30 was
0.26 MiB. A separate process per version with
`MALLOC_MMAP_THRESHOLD_=131072` peaked at 417.31, 491.32 and 430.92 MiB.
This indicates allocator sensitivity. Keep production defaults unchanged.
CSV outputs matched across workers and used at most 13.83% of the error
budget. Concurrent runs provide no speed comparison.

Where retained, `python -X utf8 target/qmem-p0/audit.py` checks the 28
controls and 14 diagnostics against their saved summary. Keep the original
near-limit cases in future qualification. The observed plateaus cannot
guarantee that every short run will pass.

### Node 26 CSV memory

22 December 2026, Windows x64 26.8.1 and Ubuntu x64 under WSL2 26.15.1.
Compared the working builds immediately before and after scoped transpose
with the same local Wasm binaries, generated CSV, ordinary GC and 1 GiB stop.
The installed development copies include changes since `7a53a67`. The
binding revision alone cannot identify this JavaScript. Keep this diagnostic
separate from qualification of a packed release.

On Float64 the deferred row subtraction captured a 61 MiB host snapshot
per million rows. The old growth varied with collection. It reached
311 MiB on Windows and 185 MiB on Linux across the initial and paired
trials, though the paired Linux controls alone stayed below 1 MiB growth.
On Float32 the original worker left 11 more Wasm wrappers to finalizers
per pass. Linear memory grew by 153 MiB per pass after the first.
Both ten-pass attempts per host hit the RSS stop at one million rows.

The worker now drops private file bytes after parsing and runs each Wasm
pass in its own scope. Using the transpose view for correlation recovered
the time lost to a scoped copy. Keep the Float32 statistics copy for
contiguous reductions. In separate `--trace-memory` runs, check
`wasmOutstanding === 0` at every `afterYield` and stable linear capacity.
Float64 reserved 245 MiB of Wasm memory, up from 184 MiB, while total RSS
fell. Float32 held at 154 MiB. See [ownership](storage-invariants.md) and
[the worker](../examples/preview-consumer/analyze.mjs).

The paired comparisons alternate fresh processes in balanced order.
Peak is the median of sampled process maxima. Times pool all ten numerical
passes per worker, including the first. Warm p95 excludes only the first.
Use nearest-rank p95. Float64 used eight workers per build and host.
Float32 used six at a size both builds could complete.

| Host | Precision and rows | Peak MiB before → after | Median ms | p95 ms | Warm p95 ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Windows | Float64 1M | 652 → 410 | 59.0 → 43.8 | 103.2 → 101.8 | 72.3 → 47.9 |
| Linux | Float64 1M | 547 → 424 | 54.3 → 46.4 | 96.0 → 95.5 | 86.0 → 58.2 |
| Windows | Float32 250k | 484 → 187 | 53.4 → 28.0 | 69.1 → 51.0 | 60.0 → 32.6 |
| Linux | Float32 250k | 502 → 204 | 50.4 → 27.4 | 60.7 → 46.1 | 60.4 → 35.3 |

Including parsing, reference calculations and startup, median time for
the full Float64 worker fell from 1,604 to 1,491 ms on Windows and 1,521
to 1,467 ms on Linux. At 250k rows the Float32 worker fell from 871 to
611 ms on Windows and 786 to 569 ms on Linux.

At one million rows, three-pass Float32 controls gave median peaks of
770 → 286 MiB on Windows and 640 → 304 MiB on Linux. Four full ten-pass
Float32 runs per host then completed at median peaks of 286 and 304 MiB.
Across all 24 updated ten-pass million-row relaxed-SIMD workers, growth
from pass 3 to 10 stayed below 0.5 MiB. All 80 exported values and top
pairs matched the corresponding completed Wasm controls. The independent
oracle checked every pass. Scalar, SIMD and native also completed both
precisions once per host. Repeated 10,000-row controls within preview
limits showed no consistent numerical p95 loss. Single cold starts varied.

The separate unscoped 100-batch check passed on both Node 26 hosts.
The [Linux Node 24 follow-up](#linux-node-24-dense-snapshots) covers the
intermittent growth seen on both builds. CSV reports and input hashes
are in `target/csv26/results.json`. The ordinary Wasm preview limit remains
100,000 row visits.

### Linux Node 24 dense snapshots

22 December 2026, local Ubuntu x64 under WSL2, Node 24.22.3, relaxed SIMD.
Use the [installed worker](#installed-wasm-lifetime) in both modes. It
computes column means, standard deviations, normalization and a Gram
product over 100 batches of 1,024, 250,000 and 1,000,000 rows. A large
input and its private snapshot each take 61 MiB.

The first [snapshot cleanup](storage-invariants.md#large-wasm-float64-matrices)
change solved the three-turn growth failures (5/12 to 0/12, reports in
`target/soak24`). In synchronous calls, the registry could still hold
three large buffers while waiting for a turn. The new adapter drops those
holdings before a second copy and uses bounded backing for the private
broadcast rows. Early cancellation alone still failed once in six runs.
Pooling or changing just the large snapshot allocator also left spikes.

A separate trace caught a full input clone during column means. Borrowing
the private matrix for the same reduction kernel reduced maximum Wasm
capacity from 154.2 to 77.9 MiB. Test both ownership and allocation with
`tests/spec/dense-snapshot.test.ts` and the core `preallocated_allocations`
suite. Public outputs remain independent.

The synchronous comparison used fresh local consumers, with the earlier
cleanup as the baseline. Eight workers per build and a four-worker repeat
ran in balanced order. A diagnostic copy retained failures after validation.
The OS recorded peak RSS for each process. Times pool the indicated batches
with nearest-rank p95. All 192,000 analytic comparisons were exact.

| Synchronous metric | Before | After |
| --- | ---: | ---: |
| Workers exceeding 128 MiB growth from batch 20 to 100 | 5/12 | 0/12 |
| Worst growth | 184.2 MiB | 1.3 MiB |
| Peak RSS range | 636.6–711.8 MiB | 409.8–442.9 MiB |
| Median peak RSS | 639.4 MiB | 439.7 MiB |
| Median 100-batch time | 5.36 s | 5.06 s |
| Million-row median / p95 | 114.5 / 156.4 ms | 107.3 / 147.4 ms |
| All sizes median / p95 | 26.6 / 149.3 ms | 23.2 / 141.9 ms |

The 1,024-row p95 including startup rose from 1.31 to 1.43 ms. The
repeat alone went from 1.18 to 0.69 ms. Across all workers after batch 20
it went from 0.62 to 0.57 ms. Four ordinary workers per build passed,
with median peaks of 518 and 442 MiB and million-row p95 of 137 and 116 ms.

The earlier controls in `target/sync24` also covered fixed sizes and CPU
pinning. After that change CPU 4 still ranged from 410 to 441 MiB. Two
workers running only million-row batches peaked at 455 and 515 MiB.

#### CPU affinity and fixed sizes

A follow-up comparison used that version as its baseline. Allocation
traces showed small results splitting a freed matrix slot. Wasm capacity
then rose from 62.25 to 123.31 MiB by the second million-row batch. Leaving
[temporary space for results](storage-invariants.md#large-wasm-float64-matrices)
held it at 63.25 MiB through batch 100 in the trace. A 64 KiB reservation
only delayed the expansion. The other change copies consecutive large
snapshots into a private page-backed buffer. Neither change adds a yield,
requests collection or changes a numerical kernel.

Reserving before a smaller import on multiple CPUs could split a later
large allocation across turns. Four ordinary workers peaked at 490–493 MiB
in that trial. Reducing the size of the reservation did not fix it.
Keep the 8 MiB threshold for one available CPU and 32 MiB elsewhere.
Using page-backed copies on every size also slowed the 250,000-row case.

Final runs used fresh local development consumers, the default allocator
and balanced order. Each row compares four workers per build before and
after the change. Peak ranges use the OS high-water mark, time is the median for
100 batches, and p95 pools the individual calls including startup. The
mixed schedule includes all three sizes. Only the last row yields.

| Schedule | Peak RSS range (MiB) | Median peak (MiB) | Time (s) | p95 (ms) |
| --- | ---: | ---: | ---: | ---: |
| CPU 4, mixed | 407.7–438.8 → 378.8–381.0 | 409.1 → 380.3 | 5.46 → 5.01 | 126.2 → 118.0 |
| CPU 4, 250k | 284.3–288.6 → 239.9–242.5 | 286.5 → 241.8 | 2.40 → 2.35 | 31.9 → 30.4 |
| CPU 4, 1M | 393.1–517.7 → 333.3–455.7 | 454.6 → 364.6 | 11.86 → 11.67 | 142.3 → 136.2 |
| Unpinned, 1M | 452.6–513.8 → 395.3–456.6 | 457.5 → 396.7 | 10.33 → 10.11 | 118.1 → 115.9 |
| Unpinned, 250k | 288.4–315.7 → 301.5–320.7 | 310.1 → 314.5 | 2.19 → 2.17 | 27.5 → 25.4 |
| Unpinned, mixed | 441.3–441.8 → 440.6–441.7 | 441.6 → 441.2 | 4.78 → 4.81 | 111.1 → 111.6 |
| Unpinned, mixed with turns | 441.1–444.6 → 440.0–457.0 | 442.4 → 441.9 | 4.72 → 4.77 | 108.3 → 110.1 |

All 56 workers passed the growth and RSS limits with 448,000 exact
comparisons. The CPU-pinned mixed peaks narrowed substantially. At one
million rows the reserved space lowered the typical peak, but a private
copy or input can still overlap the next batch before collection.
Unpinned 250,000-row batches stay on the ordinary path. Their median
peak rose by 4.4 MiB. With turns, p95 rose from 108.3 to 110.1 ms including
startup and was 107.5 and 107.6 ms after batch 20. Keep reporting both
short peaks and warmed growth.

The strict runner passed all four schedules on Linux Node 24 with scalar,
SIMD and relaxed SIMD, the three CPU-pinned schedules with relaxed SIMD,
and the mixed schedules on Windows Node 24. Each Linux flavor also kept
originals, derived arrays, transposes and exports intact through 30 more
batches and recovery from a bad shape. Ordinary Linux checks passed on
Node 22 and 26. Ten CSV iterations of a million rows each matched the previous
outputs for both dtypes. Local reports, capacity traces and input hashes
are in `target/peak24`. Repeat on packaged builds before qualification.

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
node tests/support/float32-application-proof.mjs batch conditioned $csv native
node tests/support/float32-application-proof.mjs csv conditioned $csv native
$env:NDARX_FORCE_WASM = '1'
node tests/support/float32-application-proof.mjs batch conditioned $csv wasm
node tests/support/float32-application-proof.mjs csv conditioned $csv wasm
Remove-Item Env:NDARX_FORCE_WASM
```

Inspect the reported backend and Wasm flavor. Each proof compares eight
million standardized values against compensated binary64 arithmetic on the
represented Float32 inputs. Also check all 64 correlations or the analytic
four-pattern projection and its four summary vectors. `conditioned` uses
the [current worker transform](development.md#preprocessing-at-extreme-scales).
Use `translated` to reproduce first-row translation or `direct` and `fast`
for unshifted diagnostic comparisons. The direct batch must pass after the
[column correction](implementation/07-numerical-correctness.md#column-statistics).
Unshifted CSV can still fail because the exported Float32 mean rounds.
Keep those failures and require the conditioned application to pass.
The proof uses one process per formula. A million-row arithmetic probe
does not authorize the same job through the Wasm preview.

- Measure input rounding separately. Reject overflow and columns constant
  after rounding. Limit centering error to 1e-5 of a population standard
  deviation and relative scale error to 1e-5. The CSV report additionally
  allows 2^-23 times the absolute reference mean plus 1e-6 for rounding
  the restored mean. That allowance never applies to centering.
- Compare standardized values, projections, summary and correlation cells
  using 1e-6 absolute plus 1e-5 relative. The absolute term covers zeros
  and cancellation. Keep the Float64 CSV 1e-6 absolute check on reported
  outputs and the batch soak 1e-10 absolute plus 1e-10 relative controls.
  Test [large Float64 reports](development.md#preprocessing-at-extreme-scales)
  against analytical results in both row orders and reject excessive
  corrections to either estimate.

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
