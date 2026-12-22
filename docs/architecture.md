# Architecture and ownership

Use this guide to trace a call and find the code responsible for its behavior.
[PRODUCT.md](../PRODUCT.md) defines scope and [plan.md](../plan.md) sets priorities.

## System shape

The package has two intentionally different TypeScript entry points over the
same implementation layers:

```text
consumer
   |
   +-- ndarx ----------------> js/index.ts (exact supported inventory)
   |                              |
   |                              +--> js/stable-api.ts
   |                                   +--> js/api.ts / js/ufunc.ts / js/interop.ts
   |                                   +--> js/errors.ts / js/diagnostics.ts
   |                                   +--> js/loader.ts
   |
   +-- ndarx/experimental ---> js/experimental.ts
                                  +--> supported inventory
                                  +--> js/p2*.ts and domain modules
                                  +--> broad prototype compatibility patch

js/loader.ts
   +-- native binding ------> src/lib.rs ------+
   +-- Node Wasm binding ---> crates/wasm/ ----+--> crates/core/

internal/deep-import tests only --> js/ndarray-lite.ts
```

There are five semantic implementation paths beneath the public facade. They share names in places, but they do not yet form one fully consolidated contract.

| Path | Current responsibility | Important boundary |
|---|---|---|
| Rust core (`crates/core/`) | Dense array metadata and storage, indexing, broadcasting, Tier-1 kernels, reductions, concatenation, statistics, sorting, linalg, and FFT foundations | Intended Tier-1 semantic owner, but not every exported JavaScript operation reaches it |
| Native adapter (`src/lib.rs`) | napi-rs conversion, JavaScript-visible native `NdArray`, metadata and method exposure, native error translation | Must translate rather than redefine core semantics |
| Node Wasm adapter (`crates/wasm/`) | wasm-bindgen conversion and a Node-targeted binding surface over the Rust core | It is a fallback for Node.js, not a browser compatibility layer; its surface is not yet identical to native |
| Quarantined small-array path (`js/ndarray-lite.ts`) | A `Float64Array`-backed implementation retained for direct internal regression tests and future optimization work | Public factories and operations do not return it; re-enabling dispatch requires the public identity, metadata, storage, bounds, and backend-parity contract tests to stay green |
| Long-tail JavaScript path (`js/p2*.ts` and related modules) | Experimental analogues, fallbacks, I/O, domain helpers, and broad prototype API coverage | Export presence is not Tier-1 support or NumPy parity |

`js/index.ts` is the supported export inventory, not an implementation path by
itself. It deliberately has no dependency on `js/p2.ts` or
`js/experimental.ts`. `js/stable-api.ts` is the runtime enforcement seam: it
narrows signatures, validates each operation's recorded dtype, value, shape,
layout, option, and arity role, and wraps every supported result in an exact
facade proxy. Each proxy uses a fresh blank, null-prototype target and reports a
shared null-rooted prototype containing only the 23 contracted members. Its
getters and methods are shared, receiver-sensitive functions rather than
per-instance closures. The facade neither inherits from nor mutates the raw
native/Wasm prototype. Facade-local weak maps retain the raw receiver and load
its complete immutable metadata through one captured backend `metadata()` call:
shape, strides, dtype, rank, element/byte counts, item size, view state, and
C/F contiguity. Shape and strides are copied and frozen with the metadata, so
repeated facade validation and property reads do not repeat native/Wasm getter
crossings.

Caller-controlled containers cross the supported boundary through detached
snapshots. Nested array data, shapes, index lists, option objects, and join pairs
are read once per accepted entry before validation and backend dispatch. This
prevents changing accessors from making validation observe one value while the
selected backend consumes another, and keeps native and Wasm coercion behavior
out of the supported contract.

The exported supported `NdArray` value is a non-constructible instance token.
Its `Symbol.hasInstance` recognizes supported facade proxies, while factories
remain the only construction route. A private symbol unwraps a supported proxy
when it is intentionally passed to `ndarx/experimental`; experimental raw
arrays can likewise be accepted only when `js/loader.ts` has recorded their
identity in its private trusted-array `WeakSet`. Loader-owned stable calls use
backend getters and methods captured before experimental or caller prototype
mutation, require that trusted receiver identity, and brand only results of
those verified invocations. `instanceof` alone is never treated as a raw-array
brand. After the stable facade has validated both operands, supported binary
ufuncs, comparisons, `dot`, and `matmul` call the corresponding captured raw
kernel directly and brand/arena-track its result. This keeps the trust boundary
while avoiding a second generic promotion and wrapper pass. This handshake
supports mixed-entry calls without making
raw methods such as `bufferPtr()`, mutation helpers, file I/O, or DLPack-like
analogues observable on a supported array. Importing `ndarx` leaves the raw
binding exports and prototype descriptors unchanged. Importing
`ndarx/experimental` explicitly installs the broad compatibility extensions.

[`public-api-contract.json`](public-api-contract.json) is the exact machine-readable
root inventory. `scripts/check-public-api.mjs` checks CommonJS, ESM, generated
declarations, all 23 `SupportedNdArray` members and their method/property kind,
forbidden protocol members, declaration `any` leaks, the stable source graph,
and that the experimental entry is a strict superset. Type-level positive and
negative cases live under `tests/types/`.

## Request flow

### Loading a backend

1. `js/loader.ts` asks the generated root `index.js` loader for the current platform's native addon.
2. The generated loader maps the runtime platform to one exact optional platform package or a same-directory development binary.
3. If native loading fails, `js/loader.ts` probes the built Node Wasm artifacts in the order defined by `js/loader-strategy.ts`.
4. `NDARX_FORCE_WASM=1` skips native loading and is used for forced-Wasm tests.
5. The public `tier` and `wasmTierFlavor` diagnostics report the selected binding.

The native addon selects faer's GEMM backend by default for matmul via the
`faer-matmul` feature, without changing the default nalgebra decomposition
path. Its `linalgBackendConfig` diagnostic reports both actual backends.
OpenBLAS remains an explicit feature override, while the broader
`faer-backend` feature stays opt-in. Standalone `ndarx-core` and the Wasm
adapter keep the portable `matrixmultiply` default. Faer owns its own
parallelism, so the outer Rayon row split is limited to the portable backend.

The owning release target list is `scripts/package-contract.mjs`. Loader generation, optional dependencies, platform manifests, artifact assembly, and publication must derive from that contract rather than growing separate target lists.

### Raw adapter capability boundary

The raw binding surfaces are intentionally not a symmetric public API. The reviewed
[`adapter-capabilities.json`](adapter-capabilities.json) manifest classifies every raw top-level
export and `NdArray` prototype member observed in the native and Node-targeted Wasm artifacts:

- `required` capabilities are needed by the supported facade and must exist on both adapters.
- `wasm-simd-only` functions must appear on both SIMD variants and stay absent from scalar Wasm and native.
- `optional-accelerator` capabilities are fallback hooks, experimental operations, or backend
  lifecycle helpers that may be absent on either adapter.
- `native-only-diagnostic` capabilities are raw implementation/diagnostic exposures that never
  promote a method into the supported root.

[`scripts/check-adapter-capabilities.mjs`](../scripts/check-adapter-capabilities.mjs) captures the
direct raw bindings in separate native and forced-Wasm processes, walks the complete raw
`NdArray` prototype chain, and probes `toF64View` on both a base array and a transposed view.
It fails closed on an unclassified discrepancy, an ambiguous raw member name, a stale manifest
entry, a missing required capability, a required descriptor-kind mismatch, or a non-null
raw-storage result. This keeps
native-only `*Into`, in-place, paired-index, arena, kernel, and raw-view paths explicit without
requiring raw export counts to match. In particular, `bufferPtr` and `toF64View` remain outside
the supported facade; they are not evidence of a safe live storage view. Both adapters must
provide `toF64TypedArray` for the supported `toTypedArray` owned-copy path; classify it as
`required`, not as a raw storage-view diagnostic. Run
`npm run adapter:check` after both artifacts have been built.

### Creating and operating on an array

1. `js/stable-api.ts` snapshots caller-controlled containers once, reads each
   raw array's complete immutable metadata at most once, and validates the
   supported signature and operation-specific dtype/layout role.
2. `js/api.ts` validates nested JavaScript input, infers a shape, and normalizes a requested dtype.
3. `js/dispatch-policy.ts` currently disables every Lite result threshold.
   Some Wasm imports defer backend materialization. See the
   [vector and matrix ownership rules](storage-invariants.md#large-wasm-float64-vectors).
4. Validated supported binary kernels use the loader's captured trusted raw
   dispatch. `js/ufunc.ts` still owns broader elementwise options such as
   experimental `out` handling and promotes deep-imported Lite operands when a
   backend kernel is needed. JavaScript fallbacks materialize results through
   the active backend.
5. Native calls cross `src/lib.rs` and Wasm calls cross `crates/wasm/src/lib.rs`.
   Both use `crates/core/`. The Wasm adapter also applies bounded scalar
   and row transforms directly to private input buffers.
6. Calls from `ndarx/experimental` may instead reach `js/p2.ts`, stay in JavaScript, or use a mixture of JavaScript orchestration and lower-level kernels.

The native and Wasm adapters both expose `transposeAxes`, `swapAxes`, `moveAxis`, and `broadcastTo` as thin core delegations. The core therefore owns their shared-storage behavior and the read-only flag on broadcast views; adapters only validate JavaScript arguments and translate errors.

The correctness-first posture is that dispatch thresholds cannot change the
facade identity, metadata immutability, storage exposure, or bounds behavior a
caller observes. Every supported public result is a proxy recognized by the
non-constructible `NdArray` instance token. Native and Wasm retain separate raw
constructors internally; the supported proxy, private unwrapping handshake,
and `NdarxError` normalization keep backend selection from changing the public
surface, result kind, or failure taxonomy.

`js/diagnostics.ts` owns the supported `showRuntime()`/`show_runtime()` result.
It exposes package, backend, Wasm flavor, target, and sanitized fallback
categories without forwarding native loader paths or raw backend errors.
`js/errors.ts` owns the backend-independent error taxonomy. Free functions and
supported methods normalize native, Wasm, and JavaScript failures there while
preserving genuine `Error` values as `cause`. Normalization reads thrown
`message` and `code` properties defensively, so a hostile accessor or an
unprintable thrown value cannot replace the public `NdarxError` with a secondary
arbitrary exception.

Vitest resolves exact public-suite imports of `../../index.js` to `js/index.ts` in both native and forced-Wasm modes. This prevents source tests from bypassing the facade through the generated development loader. `js/loader.ts` still uses that generated loader internally as the raw native adapter boundary. Tests that intentionally inspect a raw adapter must opt into that boundary explicitly rather than using the public-suite import path.

## Ownership map

Start an investigation at the row that matches the behavior. The listed seam is where a change should normally begin, although adapters and evidence often need corresponding updates.

| Concern | Owning seam | Required companions |
|---|---|---|
| Product scope, supported runtime, Tier-1 definition | `PRODUCT.md` | `ROADMAP.md`, README, compatibility manifest |
| Supported export name and TypeScript surface | `docs/public-api-contract.json`, `js/index.ts`, `js/stable-api.ts`, `js/supported-array.ts` | `npm run api:check`, public type tests, generated API reference |
| Supported dtype-role enforcement | `js/stable-api.ts` | matching `docs/tier1-compatibility.json` record, native/forced-Wasm facade tests |
| Supported error and runtime diagnostics | `js/errors.ts`, `js/diagnostics.ts` | backend adapter messages, alpha facade tests |
| Broad constructor and reduction implementation | `js/api.ts` | core/adapter behavior and experimental spec tests |
| Buffer, stream, and optional Arrow interop | `js/interop.ts` | `p3-ecosystem` tests; keep Arrow modules/tables as guarded opaque inputs and do not widen the supported root |
| Elementwise dispatch, promotion, and `out` | `js/ufunc.ts`, `js/experimental-dtype-policy.ts` | stable facade allowlist, Rust dtype rules, native/Wasm differential tests |
| Small-array quarantine and future selection thresholds | `js/dispatch-policy.ts` | `js/ndarray-lite.ts`, public identity/mutability/bounds tests, native/Wasm facade tests |
| Native backend loading and fallback order | `js/loader.ts`, `js/loader-strategy.ts` | generated root loader and packed-consumer tests |
| Native JavaScript conversion and exposed methods | `src/lib.rs` | Rust core contract and native API tests |
| Wasm conversion and exposed methods | `crates/wasm/src/lib.rs` | Rust core contract and forced-Wasm tests |
| Array metadata, views, indexing, and shared storage | `crates/core/src/ndarray.rs` | [`storage-invariants.md`](storage-invariants.md) and focused safety tests |
| Dtype representation and scalar encoding | `crates/core/src/dtype.rs`, `crates/core/src/codec.rs` | `js/dtypes.ts`, `js/experimental-dtype-policy.ts`, promotion tests, compatibility evidence |
| Broadcasting | `crates/core/src/broadcast.rs` | ufunc/indexing callers and native/Wasm tests |
| Kernels and reductions | matching module under `crates/core/src/` | both adapters, facade dispatch, direct evidence |
| Matmul backend selection and threading | `crates/core/src/blas.rs`, Cargo features | runtime diagnostics, feature-matrix checks, controlled comparison report |
| Experimental entry and long-tail behavior | `js/experimental.ts`, `js/p2-internal.ts`, and matching `js/p2*.ts` or domain module | experimental tests; do not silently promote it to Tier-1 |
| Compatibility status | `docs/tier1-compatibility.json` | validator, direct tests/fixtures, [`compatibility.md`](compatibility.md) |
| Stable NumPy fixture execution and backend observations | `tests/crossval/alpha-fixture-runner.ts` | root-only Vitest oracle, fresh-process native/Wasm snapshot, Tier-1 manifest |
| Cross-library performance cases | `benchmarks/comparison-cases.json`, `benchmarks/comparison-schema.mjs` | `benchmarks/comparison-report.mjs`, [`benchmarking.md`](benchmarking.md) |
| Controlled performance evidence and diagnostics | [Benchmark enforcement](benchmarking.md#current-enforcement-status), `benchmarks/regression.mjs`, `scripts/run-regression-gate.mjs` | Separate checkout diagnostics from reviewed retained-package evidence. Use only the dedicated runner for the manual gate. |
| Package platforms and artifacts | `scripts/package-contract.mjs` | platform manifests, loader, release workflow, [`releasing.md`](releasing.md) |
| Build and CI commands | `rust-toolchain.toml`, lockfiles, package scripts | [`development.md`](development.md) and workflows |

### Experimental modules

The supported entry point must load without initializing the experimental
promotion matrix or extending backend prototypes. Keep the promotion table
in [experimental-dtype-policy.ts](../js/experimental-dtype-policy.ts) and
the stable dtype allowlist in [stable-api.ts](../js/stable-api.ts).

[Shared helpers](../js/p2-internal.ts) own array checks, conversion to
the active backend, shape and index validation and flat-data access.
[Nested data normalization](../js/nested-array.ts) also serves the broad
array constructors. These utilities must stay independent of domain modules.

| Domain | Implementation |
| --- | --- |
| Construction, grids, indexing and set operations | [Array](../js/p2-array.ts), [indexing](../js/p2-indexing.ts), [sets](../js/p2-setops.ts) |
| Elementwise operations and broadcasting | [Ufuncs](../js/p2-ufunc.ts) and [private helpers](../js/p2-ufunc-internal.ts) |
| Statistics, counting and sorting | [Statistics](../js/p2-stats.ts) and [shared range calculations](../js/p2-stats-internal.ts) |
| Transforms, contractions and numerical fallbacks | [FFT](../js/p2-fft.ts), [linear algebra](../js/p2-linalg.ts) and [fallbacks](../js/p2-linalg-internal.ts) |
| Persistence and random sampling | [I/O](../js/p2-io.ts) and [random](../js/p2-random.ts) |
| Iteration, runtime helpers and composition | [Miscellaneous](../js/p2-misc.ts), [scalar helpers](../js/p2-misc-internal.ts) and [stacking](../js/p2-stack.ts) |

Keep compatibility re-exports in [p2-core.ts](../js/p2-core.ts). Domain
implementations must not import that barrel or the [array](../js/p2-array-compat.ts)
and [miscellaneous](../js/p2-misc-compat.ts) namespace adapters. Preserve
function identity through the adapters. Run the [experimental boundary
checks](testing.md#experimental-boundaries) after a move.

### Dense kernels and typed transfers

For contiguous same-dtype concatenation, resolve each input's byte span
once under its ordered storage guard. The axis-zero path appends whole
spans. Inner-axis joins interleave row chunks, skipping zero-width inputs
before constructing the chunk iterators. Repeated views share one guard.
Keep the promoted and strided cases on their checked conversion paths.

Rank-2 Float64 matmul accepts dense C/F layouts. The core borrows checked,
aligned physical spans under storage-ID-ordered locks (one lock for aliases),
passing column/row layout to faer, portable GEMM or optional OpenBLAS transpose
flags. Portable F input requires the original leading dimensions. Keep
row splitting on the C/C path. The core can decode unaligned inputs or
copy non-dense inputs. The supported facade rejects non-dense rank-2
inputs.

Matrix multiplication selects `openblas` when enabled, then `faer` with
`faer-matmul`, otherwise `matrixmultiply`. The native addon enables
`faer-matmul` by default and uses `nalgebra` for decompositions.
The optional `faer-backend` feature includes `faer-matmul` and additionally
selects faer for supported decompositions. Standalone `ndarx-core` and Wasm
retain their portable defaults. `--no-default-features --features parallel`
on the root package selects the former portable native matmul path for
comparison.
OpenBLAS and faer own their internal threads. Only the portable path
uses an outer Rayon row split. OpenBLAS requires the system library.
The legacy MKL selector uses the nalgebra fallback for solve and inverse.

`crates/core/src/accumulation.rs` owns the shared f32/f64 summation order.
Global and fast-axis sums use eight lanes inside 128-element pairwise blocks,
then add 8192-element partial sums in order. Native parallel Float64 sum, mean
and nansum use bounded stack batches of 64 partials. Rayon scheduling cannot
reorder their final fold. The 65,536 tuning chunk remains relevant to index
and extrema operations. Keep NaNs as zero placeholders for nansum/nanmean
and divide by the valid count for nanmean. Preserve first-index arg ties.

For `sum` and `nansum`, a single-axis reduction saves the original fast-axis
choice across the owning C-order copy. Means, variance and standard deviation
use pairwise groups on every axis. [Offset-aware statistics](implementation/07-numerical-correctness.md#column-statistics)
keep a reference value and a mean residual separate until the last step.
Float32 reads, accumulation and results stay in f32. JS scalar results round
in that precision before conversion to numbers. Keep integer accumulation
separate.

The three public typed imports share `typedArrayFactory` in `js/loader.ts`.
Validate the genuine view, attachment and element count, then give the
adapter a fixed view over the exact byte range. This keeps shadowed instance
properties out of wasm-bindgen. Snapshot shared input before entering Rust.
Callers still need to synchronize concurrent writers. A detached view is
`NDARX_E_TYPE` even at length zero. Shape mismatches are `NDARX_E_VALUE`.
Native export fills the JS-owned destination under one read guard.
Wasm can copy aligned contiguous Float32 values directly from an
exclusively owned byte buffer into a new JS array. Shared, strided or
unaligned inputs still stage through Rust. Keep Float32 values in
their requested precision and preserve logical C order. Check the
[allocation and view tests](development.md#float64-view-statistics).

## Core array and storage model

The Rust core represents dtype-erased dense arrays as guarded storage plus
dtype, shape, stride, offset, and layout metadata. Most allocations are
`Storage::Bytes(Vec<u8>)`; audited `float64` output kernels can retain their
native `Vec<f64>` as `Storage::F64` instead of copying it into byte-owned
storage. Both variants expose a scoped byte view through the same guard, but
only byte-owned allocations enter the thread-local byte pool. Reshape,
transpose, slicing, and broadcasting can create views rather than copies.
Multiple arrays may therefore refer to the same storage with different
metadata.

The native copy-on-write prototype lets large, complete C-contiguous
owners share immutable bytes while each copy keeps its own lock. A write
detaches the entire logical owner together with its views. The
[ownership rules](storage-invariants.md#shared-storage-and-mutation-invariant)
define eligibility, capacity accounting and failure behavior.

The byte cache preserves eight baseline slots per bucket and can use spare space
for up to 64 entries in an explicit size class, with a separate 32 MiB surplus cap.
Medium fresh allocations round to 16 KiB quanta within the existing coarse classes,
instead of always rounding to a power of two; 4/8/16 KiB and large capacities retain
their original policy. Mixed explicit buckets use best-fit with an exact-normalized
LIFO fast path. Each global pool/arena still caps retained buffer capacity at
79.96875 MiB; no single retained buffer exceeds 8 MiB.
Baseline admissions may reclaim only surplus slots. If append budgets are full,
a bucket may strictly upgrade its smallest protected entry; this prevents small
capacities from permanently excluding larger returned buffers. The eight-entry
large bucket still uses best-fit reuse. When protected slots cannot improve,
an explicit bucket may replace one or two strictly smaller surplus buffers in
that same bucket, within both byte limits. These local cache bounds exclude live
arrays, metadata and other thread/arena pools. The detailed
accounting, ownership and return/merge rules below are correctness requirements,
not evidence of a performance floor or unchanged typical RSS. The current candidate
has a measured native idle-retention cost; see the local assessment in
[`performance-catch-up-plan.md`](performance-catch-up-plan.md).

The authoritative safety rules are in [`storage-invariants.md`](storage-invariants.md). In particular, JavaScript typed-array inputs cross an ownership boundary by copying, views share managed Rust storage, and no long-lived raw JavaScript view of native storage is part of the supported contract. Changes to pooling, mutation, view lifetimes, or raw exposure must update that document and its focused tests.

The [native memory assessment](native-memory-ownership.md) separates
live storage, finalizer timing and resident pages. It includes a local
reproduction of overlapping copy batches and the limits of RSS guarantees.

Binary preallocated-output calls borrow metadata directly when input shapes are
equal, while differing shapes use the existing owned broadcast result. Both feed
the same output validation and ordered-lock/snapshot implementation. Borrowed
metadata does not bypass shape-size checks or change integer error atomicity,
view strides, alias semantics, or typed kernel alignment requirements.

Shape products, byte sizes, offsets, and stride calculations are security and correctness boundaries, not ordinary convenience arithmetic. New constructors and view operations must use the core's checked validation path and add hostile-shape coverage.

## Semantic ownership and parity

The target architecture is simple: the Rust core defines each Tier-1 operation once, adapters translate values and errors, and TypeScript supplies a backend-independent facade. The current architecture has exceptions:

- `NdArrayLite` remains a directly testable internal implementation but is quarantined from public results; public conversions and view helpers promote deep-imported Lite inputs at the facade boundary;
- `js/p2*.ts` contains broad JavaScript implementations and analogues reachable only through the experimental entry or deep imports;
- native and Wasm adapters expose different-sized surfaces; and
- the facade temporarily supplies correctness fallbacks for optional raw
  kernels that are not present in every artifact, and copies Wasm list
  operands before owned-array conversion so concatenate/stack calls do not
  consume caller objects. Native and Wasm now expose best-effort
  `cumsumInto`/`cumprodInto` methods for the experimental cumulative `out`
  API; aliases, unsupported dtypes, or incompatible layouts deliberately fall
  back to compute-then-copy.

Do not resolve those differences by documenting them as permanent public behavior. In-place
arithmetic methods and the five unary `negativeInto`, `absInto`, `sqrtInto`, `expInto`, and
`logInto` writers now have thin native/Wasm translations over the shared core owners and are
covered by the adapter contract. Other optional raw methods remain intentionally deferred;
compatibility evidence must name the backends and cases actually tested until those capabilities
are promoted.

## Adding or changing Tier-1 behavior

For a new Tier-1 case:

1. Define the exact supported inputs, dtype promotion, shape/layout behavior, output, errors, and deviations in the compatibility record.
2. Implement the semantic operation in the Rust core unless the product contract explicitly calls for a JavaScript-only analogue.
3. Expose thin native and Wasm translations without duplicating the algorithm.
4. Add or update the TypeScript facade and keep dispatch thresholds from changing observable results.
5. Add focused core tests, public spec tests, NumPy fixture/differential evidence where applicable, and native/Wasm contract coverage.
6. Update the owning developer documentation in the same change.

An experimental export follows a different rule: keep it outside the Tier-1 promise, label deviations directly, and do not infer support from its name or from unrelated global test counts.

## Generated and historical material

- Root `index.js` and `index.d.ts` are generated loader/binding artifacts. Change their generators or binding declarations, not generated output by hand.
- `dist/`, `wasm-dist/`, and native `.node` files are build outputs.
- [The developer index](documentation.md) links to the focused guides and their source files.
- [`changes.md`](../changes.md) is historical work-log material. [`CHANGELOG.md`](../CHANGELOG.md) records user-facing release history from the recovery milestone onward.
