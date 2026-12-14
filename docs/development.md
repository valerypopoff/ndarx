# Development and CI

This document is the canonical setup and verification guide for contributors.
Product scope lives in [PRODUCT.md](../PRODUCT.md). **Current execution order
(2026-12-13) lives only in [plan.md](../plan.md)**, with implementation detail in
[the competitive product plan](competitive-improvement-plan.md).
For bounded implementation context, use the
[task guides](implementation/README.md): prerequisites, source symbols, exact
checks and failure rules for one packet at a time. They distinguish existing
commands from proposed interfaces and design-gated work.

The [numerical repair](implementation/07-numerical-correctness.md) covers
large-input grouping, independent application checks and worker admission.
Use its [focused commands](implementation/07-numerical-correctness.md#focused-implementation-gate)
when changing those paths. Renew integrated acceptance at the
[reviewed source freeze](../plan.md#one-qualification-pass).

The accepted native control has ordinary installed-consumer and worker-soak
evidence; [the preview record](developer-preview.md#native-owner-lifetime-diagnosis)
retains its hashes, diagnoses and failures. Native export scratch is removed;
Float64 composition now covers bounded symmetric broadcasting, dense transpose
matmul, view reductions, sample statistics and rank-3 reshape. Wasm lifetime has
an explicit design hold; axis borrowing stays deferred. No new speed claim, candidate freeze,
field experience or hosted rehearsal follows from local product work.

The [solo application protocol](implementation/08-application-acceptance.md)
owns P4.3–4.5 and A5. Repeat the [installed application matrix](testing.md#installed-application-matrix)
for telemetry, batch and financial statistics. Preserve the
[blind evaluations](testing.md#blind-integration-evaluations) and use the
[A5 verifier and promotion runbook](application-evidence.md). The local Windows kit
is useful for rehearsal. Only the retained A4 bundle can qualify for A5.
Use focused checks during edits and the full current inventory at source freeze.

Any behavior change must update its owning contract, generated fixtures/reference,
native/Wasm tests and developer documentation together. Reuse the validation
commands here and the CI-owned inventory; do not create another release or
benchmark framework. Timing work must remain isolated from builds and test runs.

### Native backing-memory ownership

On Windows, `src/module_lifetime.rs` pins the native module on the first
array-producing N-API conversion. Process-global Rayon/faer threads can outlive
a worker-only Node environment; unloading their code/TLS callbacks can crash
even after a successful numerical report. `GetModuleHandleExW` uses the
documented FROM_ADDRESS+PIN flags from a normal invocation, never DllMain.
The module/code and global pools therefore remain loaded until process exit;
per-environment ndarray finalization/accounting and thread-local storage are
not retained by this pin. In-process hot-unload/replacement of an addon binary
is not supported. No public API or new dependency is introduced.

On GNU/Linux the last worker can unload the addon even if it only
imports the package or rejects input before allocating an array. The
first array conversion would be too late to protect that exit path.
`build.rs` sets the [GNU linker NODELETE flag](https://sourceware.org/binutils/docs/ld/Options.html#index-nodelete)
on the [native cdylib](https://doc.rust-lang.org/cargo/reference/build-scripts.html#rustc-link-arg-cdylib)
when the Cargo target is Linux GNU. The loader keeps the addon mapping and
its global state for the life of the process. Each environment still owns
its arrays and must release them normally. Restart the process to replace
the binary. This flag does not apply to musl, macOS, Windows or Wasm.

The [worker teardown regression](testing.md#native-worker-teardown) checks
both process exit and the retained mapping. Importing ndarx in the parent
would hide the worker-only failure.

`src/external_memory.rs` owns N-API pressure accounting. Array-producing binding
functions return `ArrayOutput`, which converts to the existing JavaScript
`NdArray` class and registers the backing allocation with V8. Keep their explicit
`ts_return_type` annotations: the return-only Rust helper is not a JavaScript
class or a public TypeScript type. Do not return an unaccounted `NdArray` directly.

Charge actual `storage_capacity_bytes()`, not logical `nbytes`: a small or empty
view can retain a large backing, and a vector may have spare capacity. The
thread-local registry keys by environment and storage identity, counts views
once, and releases the charge in the last wrapper's N-API finalizer. Never hold
its borrow across `adjust_external_memory` (which can trigger collection), call
N-API from core/Rayon destructors, or move a charged wrapper between threads.
Keep the small-backing fast path independent of the high-pressure reporting
step. When changing either, repeat the [serial marking controls](testing.md#native-memory-controls)
and the installed CSV worker. A change can help one and delay collection in the other.
Typed-array exports are independent JS-owned copies and have their own runtime
accounting. Each thread-local byte pool/arena has a 79.96875 MiB total
retained-capacity ceiling, with a separate 32 MiB surplus allowance inside it.
These bounds exclude live arrays and other pools; they are not a process-RSS cap.
This follows [Node-API's external-memory pressure contract](https://github.com/nodejs/node-addon-api/blob/main/doc/memory_management.md),
not an immediate-free guarantee. Node/V8's reported `external` statistic is not
an exact observation of these N-API pressure adjustments; use owner-level tests
and ordinary-run RSS behavior together. Accounting alone fixed the small loop;
the facade repair below was also needed for native telemetry acceptance.
Wasm's linear memory and generated finalization registry remain open.

Native `toF64TypedArray` now allocates the JS-owned ArrayBuffer before calling
`NdArray::copy_f64_into`. The core fill holds one scoped storage guard, copies
contiguous Float64 bytes directly and decodes other layouts/dtypes in logical
C order with stack-bounded index metadata. It makes no input-sized Rust staging
vector and no N-API calls under the guard. `toF64Array` and Int32's final public
conversion remain unchanged. Allocation tests in `preallocated_allocations.rs`
measure only the fill: the JS-owned destination still allocates.

### Dense joins and reductions

For contiguous same-dtype concatenation, resolve each input's byte span
once under its ordered storage guard. The axis-zero path appends whole
spans. Inner-axis joins interleave row chunks, skipping zero-width inputs
before constructing the chunk iterators. Repeated views share one guard.
Keep the promoted and strided cases on their checked conversion paths.

`accumulation::sum_dense` specializes complete 8,192-element buffers into
64 fixed 128-element leaves. The indexed implementation handles the tail.
Preserve the eight-lane grouping, binary split order, and ordered outer fold
in both precisions. Run the bitwise equivalence test in `accumulation.rs`
and the cross-validation recipes after changing either path.

### Dense transpose matmul

Rank-2 Float64 matmul accepts dense C/F layouts. The core borrows checked,
aligned physical spans under storage-ID-ordered locks (one lock for aliases),
passing column/row layout to faer, portable GEMM or optional OpenBLAS transpose
flags. The C/C case retains the previous dispatch and row splitting; portable
F input uses its original full leading dimensions instead of the C-only row
split. Unaligned/non-dense core inputs retain safe decode/copy fallback; the
supported facade rejects non-dense rank-2 inputs. Vector/equal-batch rank-3
layout rules and `dot` remain unchanged. Backend GEMM packing is permitted;
allocation tests distinguish it from full-sized input staging. No new speed
claim or axis-reduction borrowing follows from this path.

### Float64 composition and repeated jobs

The facade uses one trailing-axis broadcast rule for all five arithmetic and
six comparison operations through rank 3, preserving older higher-rank equal
shapes. Comparison layout limits are unchanged. All nine axis reductions and
variance/std accept `keepdims`; all-axis forms still return numbers and reject
`keepdims`. Statistics accept only ddof 0/1. Reductions accept actual strided
views, not fixture-materialized copies. Global Float64 variance uses the same
two-pass calculation for C/F dense data; other strided data gets one fallible
normalization buffer. Axis reduction ownership remains unchanged. Rank-3
C-contiguous reshape remains a shared view with checked shape arithmetic.

`examples/batch-preprocessing/` is a separate persistent-worker application,
not an asynchronous ndarray API. Its contract bounds each matrix and total
input payload to 64 MiB, with one active and one pending request. Submission
copies caller input; only controller-owned copies and result buffers transfer.
The controller owns timeout/abort settlement and generation failure; the worker
owns synchronous normalization/projection. Summary mode exports four vectors,
not a full matrix. Read its README for termination limitations. Both package
smokes and the local-consumer helper copy the complete example closure and run
its tests against the installed package. `npm run test:preview-consumer` runs
all three application suites and matrix regressions. The separate `soak.mjs` runs the fixed uninterrupted
100-job schedule without changing the original CSV/native-soak gates.

### Materializing a supported view

For Float32 and Float64, `copy()` preserves shape and `flatten()` returns
rank one. Each has storage independent of the input. Both traverse in C order
even when traversing negative or zero strides. `ascontiguousarray` preserves
identity for C-contiguous inputs, including contiguous offset views. It uses
the same copy path otherwise. Direct reshape and tolist keep their C guards.

```js
const even = np.arange(10).getItem('::2')
const column = np.ascontiguousarray(even).reshape([5, 1])
```

Keep the dtype, arity and receiver checks in `js/stable-api.ts`. The native
and Wasm adapters call `NdArray::try_copy` and `try_flatten`. The core
checks the shape and 1 GiB byte ceiling, reserves fallibly, skips reads for
empty views, and copies contiguous byte ranges or walks logical strides.
The independent contiguous result uses checked metadata. Compare with the
[NumPy fixtures and layout tests](testing.md#view-and-tooling-regressions).

### Float32 owned interchange and dtype contract

The [frozen Float32 contract](competitive-improvement-plan.md#frozen-float32-slice-contract--2026-10-26)
selects NumPy2.2.6 default Float32 result/accumulator semantics for the
numerical pipeline. Owned `fromFloat32Array`, T/reshape/slice/broadcast/copy/list
and `toTypedArray` Float32 roles are implemented separately from arithmetic,
reductions/statistics and true Float32 GEMM. P5.2 now implements those numerical
roles. The December large-input repair supplements the earlier H corpus. P5.3 adds opt-in Float32 computation to the CSV and batch examples.
Both default to Float64. Neither changes the package root or the loader.

`crates/core/src/accumulation.rs` owns the shared f32/f64 summation order.
Global and fast-axis sums use eight lanes inside 128-element pairwise blocks,
then add 8192-element partial sums in order. Native parallel Float64 sum, mean
and nansum use bounded stack batches of 64 partials. Rayon scheduling cannot
reorder their final fold. The 65,536 tuning chunk remains relevant to index
and extrema operations. Keep NaNs as zero placeholders for nansum/nanmean
and divide by the valid count for nanmean. Preserve first-index arg ties.

Both passes of variance use the same grouping as the mean. A single-axis
reduction saves the original fast-axis choice across the owning C-order copy.
`float32.rs` keeps f32 byte reads and two-pass variance in f32. JS scalar
results round in that precision before conversion to numbers. Keep integer
accumulation separate. Sequential column reductions can agree with NumPy
while reporting nonzero scale on constant input. Each application
compares represented values, translates columns before reduction and checks
finite positive scales. Keep the CSV and batch references independent of
ndarx. The batch controller reserves admission synchronously while it reads
options, validates the request, clones it and publishes a job. A nested
submission rejects before inspecting its payload. Charge the intrinsic view
length and check its real backing buffer before copying. Use Node's
`addAbortListener` so another listener cannot suppress cancellation. Check
the monotonic deadline when dispatching, accepting replies and promoting
queued work. Timers alone can lose a race on a busy event loop. A queued
expiry releases only that slot. Active expiry ends the generation.

The three public typed imports share `typedArrayFactory` in `js/loader.ts`.
Validate the genuine view, attachment and element count, then give the
adapter a fixed view over the exact byte range. This keeps shadowed instance
properties out of wasm-bindgen. Snapshot shared input before entering Rust.
Callers still need to synchronize concurrent writers. A detached view is
`NDARX_E_TYPE` even at length zero. Shape mismatches are `NDARX_E_VALUE`.

The inner grouping was checked against the pinned
[NumPy 2.2.6 reduction source](https://github.com/numpy/numpy/blob/v2.2.6/numpy/_core/src/umath/loops_utils.h.src).

### Application precision and backend checks

- The CSV CLI forwards `--dtype float32` to `analyzeCsv`. `readTelemetry`
  counts LF bytes before allocating the matrix and decodes one row at a time.
  Avoid full-file string splitting because it leaves a large temporary JS heap
  during native allocation. The parser rounds before checking variation and
  uses a separate `maxInputRounding`
  metric. The compensated binary64 reference operates on represented
  observations. The Float32 pipeline uses a Float32Array shift, owned
  import, `samples.T.copy()` for mean and std on axis 1, and broadcasts
  those vectors over the original orientation. The final correlation keeps
  the accepted `standardized.T.copy()`. Only reported means restore offsets.
- Batch requests use `dtype` and two matching typed arrays. The fifth
  argument to `generateRequest` selects precision. `arrayType` and `sizes`
  in `contract.mjs` determine byte counts before allocation. Snapshot once,
  transfer controller-owned copies and check worker dtype, backend, distinct
  exact-size output buffers and finite values before settlement. Float32
  summaries reduce contiguous score rows after transposing. Full mode
  skips the score copy. Keep Float64 on its original axis and tolerances.
- The executing worker enforces the [local preview limits](runtime-support.md#node-targeted-wasm).
  A host-side import or expected tier alone supplies no proof of selection.
  Preserve invalid-job recovery, no replay, one queued job and timing from
  admission. Use `prepare-local.mjs` for fresh installs. The example files
  belong to the consumer and are hashed separately from the package.
- The [application tests](testing.md#application-precision-controls) and
  [P5.3 record](developer-preview.md#float32-application-workloads-2026-12-12)
  separate input rounding, error against represented observations, ordinary
  memory and transfer size. Preserve intermediate f32 dtypes. Changing
  reduction layout or precision requires a fresh proof.

### Float32 arithmetic and adapter boundaries

Float32 scalar/array and generic strided arithmetic now compute in f32, not
through f64 arithmetic followed by a cast. The five unary kernels retain f32
results. Same-floating-dtype root guards reject mixing; Float32 index reductions,
comparisons, joins and dot remain excluded. Dense rank-2 Float32 matmul uses
SGEMM on the configured backend with ordered shared-storage guards. Aligned
inputs borrow physical spans; unaligned byte spans stage only f32. Output uses
an owned f32-to-byte copy, not a reinterpreted allocation with an invalid layout.
No complete-workflow half-memory or speed claim follows from element width.

The loader validates intrinsic TypedArray type/length/attachment, then passes a
clean view (not caller-shadowed metadata) to both adapters. Shared memory is
snapshotted in JS before adapter access, with no multi-element atomicity promise.
Native ingress copies raw bytes; export allocates/roots the JS destination first
and fills via `copy_f32_into` under one read guard with fixed stack traversal.
It preserves logical C order without f64 staging. Wasm ingress uses generated
Float32 marshalling plus an owned byte copy; export uses one Rust Float32 staging
vector and copies to JS-owned output. Neither aliases growable linear memory.
`toF32TypedArray` stays a private raw method, absent from the supported facade.

`tests/spec/float32-interop.test.ts` exercises both public adapters, transfer,
hostile metadata, detached/empty input and all 12 direct NumPy interchange/view
cases. `tests/spec/float32-kernels.test.ts` executes 257 promoted numerical
cases through the shared supported-root runner, including all 110 frozen
expectations, 88 bounded PCG64 seed71009 cases and cancellation/pairwise/layout
controls. The 336-case randomized alpha corpus and its substreams stay unchanged.
The generator retains the separate 110-case `float32-kernel-reference.json`
source oracle; that file alone is not counted as runtime evidence.
The separate `reduction-recipes.json` holds 17 compact size and layout
cases with NumPy values and centered `math.fsum` references. Tests reconstruct
typed inputs in `tests/spec/reductions.test.ts`. These supplement the main
corpus without changing the promoted Float32 count.
The generator computes all four JSON outputs before replacing any, then writes
each atomically. CI freshness includes that reference. Keep the main direct
corpus, randomized corpus and planned reference counts distinct.

The existing `tests/support/native-export-soak.mjs` accepts `float32-c` and
`float32-reverse` as additive variants. They retain the original 100 alternating
100K/1M-element batches, per-value receiver checks, transfer acknowledgements,
natural worker exit and ordinary <1-GiB RSS/<128-MiB warm-growth limits.
`float32-smoke` and `float32-smoke-reverse` check only the tiny protocol, not full
acceptance. Default Float64 variants and their report format stay unchanged.
Run large controls in isolation after builds/installs/tests, using the exact
installed package root and both supported Node executables. Do not infer a
Float32 application-memory win from these export-only checks.

### Local control and export checks

`node examples/preview-consumer/prepare-local.mjs --pack --destination <fresh-directory>`
retains the current root/current-platform tarballs, prepares a normal consumer,
checks CJS/ESM, installed Float64 workflow/Float32 interop smoke and strict declarations, and writes `local-consumer.json`
with runtime, archive/native hashes and a conservative source inventory. It is
local engineering evidence, not a complete A3/A4 bundle. Builds must be run and
recorded separately; an inventory cannot retrospectively establish build inputs.
`--root-archive <path> [--native-archive <path>]` installs explicit archives
instead; omit native for a separate fallback consumer. It defaults to cached
`--offline` installs; opt into registry access with `--online` only when needed.
Use `--benchmark-layout` only for a separate disposable diagnostic consumer: it
colocates and hash-checks the installed native binary for existing benchmark
selectors, while normal-install acceptance retains its original package layout.
Existing destinations are never overwritten. Invoke with each exact supported
Node executable; the helper's npm/test/type subprocesses use that same executable.

For P4.1 use a fresh detached worktree, a dedicated Cargo target and no
inherited host tuning. Follow the [ordered matrix](alpha-candidate-preparation.md#52-ordered-verification-matrix).
Pass `--expected-revision <full-lowercase-SHA>` on the one pack and every
reinstallation. This checks the physical clean checkout, compiled JavaScript
closures and installed binding, then repeats the source and runtime inventory
checks. The receipt covers Git-visible inputs (including `build-support`,
examples and docs), actual loaded modules and the selected Wasm binary.
Inspect ignored files, ancestor and user Cargo configuration and compiler
environment separately. Every strict install, including a paired pack, probes
all three Wasm flavors in a disposable copy against the requested revision.
Engineering builds can still use a null `verifiedRevision`.

Keep destinations outside the source tree, with no parent ndarx installation.
The pack writes `archives/local-preview.json` with relative SHA-256 entries
for the two tarballs and 14 `consumerFiles` under `archives/examples`.
Keep that directory as a unit. [Verify the files](getting-started.md#local-windows-engineering-preview)
using a trusted manifest. On a strict normal paired install the two suites
also run with forced Wasm. Edit `scripts/packed-consumer.mjs` to change the
shared example inventory. Local preparation and both package smokes reject
empty or skipped suites. Never include the helper,
node_modules, benchmark copy or ordinary-soak harness in that delivery.
Use [application controls](testing.md#application-precision-controls) on a
separate normal installation. Compare archive and consumer hashes across
every receipt before combining evidence.

The separate ordinary export/transfer control is:

```powershell
node tests/support/native-export-soak.mjs <installed-package-root> c
node tests/support/native-export-soak.mjs <installed-package-root> reverse
```

Each case runs 100 alternating 100K/1M exports in one worker, verifies every
received value, releases it before acknowledgement, then samples after one
declared event-loop turn. It binds installed JS/native identities and retains
the five-minute/<1-GiB/<128-MiB warm-growth limits. `smoke`/`smoke-reverse` are
three tiny protocol checks, explicitly not full acceptance. No forced GC is
allowed. The original native soak and CSV workload remain unchanged.

For offline Wasm builds with an already installed matching `wasm-bindgen` on
PATH, append `-- --no-install` to each `build:wasm` script. This forwards
`wasm-pack --mode no-install`, which also skips downloadable wasm-opt; record
that difference and do not treat its artifacts as an identical optimized build.
The builder loads each staged glue/binary pair and checks its revision against
the flavors that will remain installed before replacing files. Compilation,
missing output, load and revision failures preserve the previous set. File
replacement itself is sequential. Do not run concurrent builds or consumers
during a rebuild. `node --test scripts/build-wasm.test.mjs` covers tool failure,
mixed revisions and CLI rejection. Build scalar before SIMD/relaxed-SIMD,
then rebuild TypeScript.

Packed native/Wasm smokes use the selected Node executable to run npm's CLI
directly. Package verification and the archive fixture use the same resolver
so Windows paths containing spaces remain single arguments. The smoke scripts
bound each subprocess to five minutes and hide helper windows. Offline local checks can set `npm_config_offline=true` and
`npm_config_cache=<repo>/target/npm-cache`; defaults retain ordinary npm behavior.

The `benchmark-diagnostics` feature additionally compiles the private raw-binding
`__ndarxNativeMemorySnapshot` function. It reports per-environment live wrapper,
unique backing and capacity counts plus cumulative registrations, releases and
finalizations. Views charge one backing; releases also include conversion
rollbacks. Zero-capacity wrappers are outside this ledger. The counters contain
only numbers/storage identities, hold no array references, and are absent from
ordinary builds and the supported facade. The snapshot constructs a numeric Rust
value under a short immutable borrow; N-API conversion happens after that borrow
ends. Calling N-API while mutably borrowing the registry can trigger reentrant
finalization. See the
[owner-lifetime diagnostic packet](developer-preview.md#native-owner-lifetime-diagnosis)
for observations and the axis-borrowing decision.

### Supported-facade lifetime

`js/stable-api.ts` keeps cached immutable metadata in each facade's private
ownership record, alongside its backend array. Do not restore a third global
raw-array metadata WeakMap: the composed large-buffer diagnostic retained old
batches under normal incremental GC with that cache. The two identity/brand
maps remain private; no raw backend properties or public manual-free API are
added. Trusted experimental arrays that have no supported facade read fresh
metadata. Preserve frozen shape/stride identity, receiver branding, view
ownership and experimental interoperability when changing this boundary.
The unchanged installed CSV native matrix passed on Node 22/24 (three fresh
processes each), but the corresponding Wasm matrix did not. See the exact
archive identities and limits in the developer-preview packet.

The [candidate-preparation record](alpha-candidate-preparation.md) records the completed
A1.4 repair and source dispositions plus A3's ordered validation matrix, including the
distinction between local package smokes and hosted root-plus-seven archive evidence. It
references this guide and CI as command authority and does not introduce a second runner.

## Supported development toolchain

- Rust `1.95.0`, selected by the committed `rust-toolchain.toml`.
- Node.js `22.x` or `24.x`. These are the only current target majors. CI tests both on Linux, Windows, and macOS, and retained-package Wasm smokes also run on both majors. Root and platform manifests use the disjoint `>=22 <23 || >=24 <25` range to mark untested Node 23/25 lines unsupported. npm warns on an engine mismatch by default and rejects it when `engine-strict` is enabled. The runtime `@types/node` dependency stays on the Node 22 declaration line because public declarations must compile against the oldest supported major.
- npm with the committed `package-lock.json`.
- Python is optional for ordinary TypeScript/Rust work. It is required for NumPy reference-fixture regeneration and for cross-library comparisons. Fixture work installs the exact oracle with `python -m pip install -r requirements-fixtures.txt`; both generators reject every version except NumPy 2.2.6. The historical canonical comparison uses `benchmarks/requirements-comparison.txt` (NumPy 2.2.6 and threadpoolctl 3.6.0). The separate current-alpha scorecard uses `benchmarks/comparison-cases-current.json` and `benchmarks/requirements-comparison-current.txt` (NumPy 2.5.3 and threadpoolctl 3.6.0); `comparison-report.mjs` selects the requirements from the manifest and its validator receives that exact pinned version. Never use a current-alpha report as fixture evidence or substitute the historical requirements for it. Hosted fixture freshness uses CPython 3.12.10 and the hash-locked Linux wheel in `requirements-fixtures-ci.txt`.

The cross-validation generator computes all four outputs before replacing any
target, then flushes same-directory temporary files with fixed LF newlines and
atomically replaces `fixtures.json`, `randomized-alpha-fixtures.json`,
`float32-kernel-reference.json` and `reduction-recipes.json` only after each complete document has been written
and synced. This is per-file atomicity, not a four-file transaction. The direct
1,317-case output remains the named evidence corpus. The deterministic 336-case
output uses manifest-owned PCG64 seed substreams and does not require Python
during ordinary tests. The separate 110-case Float32 reference retains the frozen
expectation source; promoted runtime cases live in the main corpus. The gold generator builds a complete sibling
staging directory and replaces `tests/gold/fixtures` only after successful
generation. Removed fixture definitions therefore cannot leave stale committed
data. If a process is interrupted during the Windows directory swap, the next
invocation recovers the orphaned backup before generating again, preserving the
prior corpus.

The same NumPy version can select different power and matrix kernels on
different hosts. For the small Float32 fixtures, `float32_binary` evaluates
the usual NumPy operation and checks it against a reproducible result before
writing either corpus. Power rounds both operands to Float32, evaluates with
guard digits, then rounds the result to Float32. The observed NumPy power must
agree within one Float32 step. Matrix products use separate Float32 products
and additions in increasing inner-index order. Both paths check shape, dtype,
special values, exact zero signs and the existing numerical budget. This
choice only affects fixture generation. Keep the [cross-host checks](testing.md#float32-fixture-reproducibility)
and the exact Git diff gate.

The support floor follows the [official Node.js release status](https://nodejs.org/en/about/previous-releases): Node 22 and 24 are LTS, while the former Node 18 and 20 lines are end-of-life. Do not restore an EOL runtime merely because N-API remains binary-compatible.

### Isolated comparison profiles

The historical comparison and current-alpha scorecard require incompatible exact NumPy pins
(`2.2.6` and `2.5.3`). Keep them in separate virtual environments; do not update the
fixture or historical-comparison interpreter in place. For the current-alpha profile on
Windows, create it from the supported CPython line and select it explicitly:

```powershell
py -3.12 -m venv .venv\comparison-current
$python = '.venv\comparison-current\Scripts\python.exe'
& $python -m pip install -r benchmarks/requirements-comparison-current.txt
node --expose-gc benchmarks/comparison-report.mjs --manifest benchmarks/comparison-cases-current.json --python-bin $python --threads 1 --preflight
```

The equivalent platform-specific virtual-environment path is valid elsewhere. A successful
read-only preflight checks the exact NumPy/threadpoolctl/BLAS profile, but it is not permission
to time a contended host or a checkout in place of a retained package.
The [current-scorecard instructions](benchmarking.md#current-alpha-scorecard) document
the completed A1.4 evaluator repair and the retained-package timing commands. The
historical Q1/Q2 experiments, optional current scorecard, mandatory A4 alpha observations
and protected beta floors are different evidence gates.

Run identity-generating validation entrypoints sequentially in one checkout.
`scripts/run-vitest.mjs` refreshes `js/build-identity.ts` before each suite; simultaneous
launches can contend on its atomic replacement on Windows. Parallel read-only checks are
fine when they do not consume artifacts another process is regenerating. Use isolated
checkouts for concurrent full build/test jobs, and never overlap either with measurements.

The root test stack pins Vitest and both coverage providers together at `4.1.12`, with Vite pinned at `6.4.6`, so the test runner and coverage plugins resolve reproducibly. `vitest.config.ts` strips a hashbang only while Vite transforms a repository-owned `.mjs` Node CLI outside `node_modules`: Vite otherwise hoists imports ahead of the hashbang and produces invalid test code. Keep the hashbang in the actual CLI source, keep the transform scoped to repository modules rather than dependencies, and preserve its behavior-level regression test. Update those coupled packages deliberately and verify both supported Node majors.

Release Linux build and runtime images are pinned by digest in `.github/workflows/release.yml` and `.github/workflows/publish-candidate.yml`. Treat their refresh like a toolchain dependency update: inspect the candidate, review architecture/compiler/libc changes, update every matching digest in both rehearsal and promotion matrices, and rerun the full release contract validation.

Run Rust commands from the repository root so rustup sees `rust-toolchain.toml`. Do not override the pinned toolchain in routine development or CI. `Cargo.lock` is committed because the native addon and Wasm bundle are shipped applications; builds and checks use `--locked` so dependency resolution cannot drift silently.

## Clean setup

```bash
npm ci
rustc --version
cargo --version
```

Both Rust version commands should report `1.95.0`. If rustup has not installed the pinned toolchain yet, running either command from the repository root installs the minimal toolchain and its `clippy` and `rustfmt` components.

The root lockfile retains metadata for all seven not-yet-published optional
native packages, even though a source-checkout `npm ci` may omit their actual
install. npm 11 rejects the lockfile as out of sync when those entries are
absent. `npm run package:check-platforms` checks both the root declarations and
each platform entry; verify a clean install with npm 11 when changing package
metadata. Keep `fuzz/Cargo.lock` synchronized with the core crate before the
locked nightly fuzz jobs (`cargo fetch --locked --manifest-path fuzz/Cargo.toml`).
The supply-chain generator validates these lock entries but inventories the
optional platform packages once from the root release manifest, not again as
metadata-only npm dependencies with no license field.

Hosted candidate rehearsals also exercise empty-array view indexing and the
public API contract on Node 22 and 24. A valid index into a nonempty axis of a
zero-element array must retain an in-buffer anchor for the empty result;
`slice_axis`, `index_axis`, general basic indexing, and the last-axis fast path
share this invariant, including nonempty slices of transposed empty parents.
Node 24's synthetic CommonJS `module.exports` namespace marker is
checked for identity with the CommonJS object, then excluded from ndarx's
supported export snapshot. If the CI compatibility-matrix freshness job fails
after adding tests, run `npm run compat:matrix` and commit both generated files;
inventory-only generation preserves historical benchmark tables.
Run `npm run compat:check` before candidate freeze. It performs the same
read-only freshness comparison as CI, ignoring the volatile generation date
and Markdown line-ending representation; semantic content must still match.
`compat:drift` is a separate contract check and cannot replace it.
The active local product exercise is the
[standalone developer-preview packet](developer-preview.md); it uses packaged
archives in a fresh consumer and does not replace clean-SHA or hosted gates.
Run `npm run test:preview-consumer` for the example's parser, independent-oracle,
trace and bounded-worker tests. There are twenty tests; one installed-package
integration is explicitly skipped in the checkout and must pass in each fresh
consumer. These fast controls also run in the existing Linux/Node 24 CI job;
they do not substitute for its numerical stress job. The README gives normal,
forced-GC and opt-in `--trace-memory` commands. Run `npm run memory:soak:native`
manually after native/TypeScript builds on Node 22 and 24, with no exposed GC:
one worker, 100 varying-size batches, all 80 analytic outputs each batch, 1 GiB
RSS/five-minute stops and less than 128 MiB equal-shape batch-20-to-100 growth.
The default suite runs only its short control smoke, not the full soak.
The raw adapter capability snapshot identifies the well-known `Symbol.dispose`
by symbol identity, not its runtime-dependent description (`nodejs.dispose` on
Node 22 and `Symbol.dispose` on Node 24); other symbols still use their
descriptions and require explicit classification.
The symbol-name regression exercises the same canonicalization function used
by the raw snapshot subprocess without loading Wasm in native-only JS jobs;
the dedicated Wasm facade job builds Wasm and runs the full adapter contract.
The bounded-array fuzzer treats a repeated slice that exceeds the cross-backend
byte-stride limit as a required `ValueError`, even for an empty view. A valid
axis and nonzero step alone do not override this portability guard.
An empty view may have a valid end-of-buffer anchor while its row stride would
lead beyond that buffer if a nonexistent element were addressed. The core
strided-to-C copy must return without reading row starts when `size() == 0`;
the regression constructs a `[3, 0]` view anchored at the buffer end and
requires `to_c_contiguous()` to produce an owned empty result without a panic.
The native `test:ci` command runs the exhaustive million-element layout
fixture in a separate one-worker Vitest process from the other tests. This
preserves full coverage while avoiding a Windows Node 24 worker-channel close
observed after the long fixture in a crowded hosted process. A direct
`scripts/run-vitest.mjs <test>` call still runs only the requested selection.
The Git-environment isolation test has its own 20-second timeout because it
starts two temporary repositories and many Git subprocesses; other tests keep
Vitest's default timeout. A timeout elsewhere is not silently waived.

## Building

For a native debug build equivalent to the JS test jobs:

```bash
npm run build:rs:debug
npm run build:ts
```

`npm run build:ts` removes `dist/` before invoking TypeScript. It then writes an ignored
`js/build-identity.ts` input from a clean full Git revision (or `null`), compiles, and writes
`dist/release-metadata/build-identity.json`. The sidecar records deterministic static closures
for the stable, experimental, and combined comparison entrypoints. This prevents stale test,
benchmark, declaration, source-map, or provenance output from leaking into later builds and
package inspection. Bare `tsc` is not a supported build entrypoint because it can bypass that
generation boundary.

For a native release build:

```bash
npm run build:rs
npm run build:ts
```

The Node-targeted Wasm fallback has a separate build:

```bash
npm run build:wasm
npm run build:ts
```

To run the raw adapter boundary check locally, build both artifacts before
running the shared TypeScript and contract checks:

```bash
npm run build:rs:debug
npm run build:wasm
npm run build:ts
npm run adapter:check
```

The scalar Wasm build first removes every generated scalar/SIMD flavor and package-control file, builds into a temporary directory, verifies the expected files, and then installs only the completed scalar artifacts. It recreates the intentionally empty `wasm-dist/.npmignore` so wasm-pack's generated `.gitignore` cannot hide the selected `wasm-dist/` files from the root npm package. SIMD and relaxed-SIMD commands replace only their own flavor through the same temporary-directory boundary. Each flavor exports the internal `__ndarxBuildIdentity` diagnostic and the builder rejects a mixed full-SHA/null or mismatched-SHA flavor set. The Wasm package manifest enables Binaryen validation for every instruction family that these three Rust targets may emit; those validator flags do not add SIMD instructions to the scalar module. This prevents a failed or scalar-only build from packaging stale optional flavors, makes clean-checkout packing independent of ignored local files, and prevents optional flavor builds from failing only at the optimizer step.

`dist/`, `wasm-dist/`, generated napi loader files, and native `.node` binaries are build artifacts and remain ignored. Do not commit them. `Cargo.lock` is the deliberate exception: review and commit lockfile changes whenever dependency resolution changes. The native and Wasm identity build scripts explicitly watch source-controlled worktree paths, including `.claude` and `.gitattributes`, plus focused Git `HEAD`/index/ref state instead of recursively watching the repository root: that preserves dirty-worktree and checkout detection while excluding `target/`, generated distributions, and dependency directories that would make every build invalidate itself on its own output.
The core build-identity test checks that every tracked top-level entry is covered by
the watch list, so a newly tracked root file or directory cannot silently omit it.
Both the Rust and JavaScript identity generators ignore inherited `GIT_*` overrides and
require Git's physical top-level directory to equal the source root. An exported tree,
nested subdirectory, failed Git probe, or dirty checkout emits no source identity; do not
substitute a nearby clean repository's SHA. Git's repository-ownership checks still apply:
if Git refuses the checkout, resolve ownership or trusted-directory configuration through
normal operator setup rather than forcing an identity into build output.

The native build scripts regenerate `index.js` from the same seven-platform contract that owns optional dependency names and `npm/*/package.json` manifests. Linux release containers compile the `cdylib` with pinned Cargo directly, so their cross-toolchain images' bundled Node versions are not used. Consumer and registry release evidence runs on Node 22 and 24; artifact assembly and the protected publisher use Node 24. Do not run `napi prepublish`: in the pinned CLI it publishes platform packages as a side effect. Release assembly and publication are separate, explicit commands documented in [`releasing.md`](releasing.md).

## Required local checks

For a release freeze follow the [ordered A3 matrix](alpha-candidate-preparation.md#52-ordered-verification-matrix)
and [campaign review](qualification-campaign.md). A workflow change that
alters runner counts or time limits requires a fresh cost estimate and
the release workflow policy tests. Recheck generated compatibility counts
after adding tests.

Run these before submitting a change:

```bash
cargo fmt --all -- --check
cargo clippy --locked --workspace -- -D warnings
cargo clippy --locked -p ndarx-core --examples --test preallocated_allocations --test preallocated_add_placements -- -D warnings
cargo test --locked -p ndarx-core
cargo test --locked -p ndarx-core --no-default-features
cargo test --locked -p ndarx-core --example add_lifetime --example pool_transitions --example preallocated_layout --example layout_matmul --example sum_dispatch
cargo test --locked -p ndarx-core --no-default-features --example add_lifetime --example pool_transitions --example preallocated_layout --example layout_matmul --example sum_dispatch
cargo test --locked -p ndarx-core --no-default-features --test preallocated_allocations --test preallocated_add_placements
cargo check --locked --workspace --all-targets
cargo check --locked -p ndarx-core --no-default-features
cargo check --locked -p ndarx-core --no-default-features --features faer-backend
npm run build:ts
npm run api:check
npm run adapter:check
npm run typecheck:public
npm run typecheck:harness
npm run runtime:check
npm run compat:validate
npm run docs:api:test
npm run docs:api -- --check
npm run docs:claims
node --test scripts/check-doc-links.test.mjs
node scripts/check-doc-links.mjs
npm run test:ci
npm run compat:drift
npm audit --audit-level=high
npm audit --omit=dev --audit-level=high
cargo audit
```

The API-reference freshness check treats CRLF and LF as equivalent, so a normal
Windows checkout cannot fail solely because Git converted the generated file's
line endings. Its regression test still rejects semantic reference drift.
Workflow-policy tests likewise normalize checkout line endings before applying
literal negative-control mutations; mutation fixtures must exercise their intended
workflow change on Windows as well as LF-only checkouts.
The Phase-A Vitest snapshot and all four NumPy 2.2.6 cross-validation fixture JSON files
are explicitly checked out with LF through `.gitattributes`. Vitest and the fixture generator
may rewrite unchanged files during a full suite or freshness check; without this policy, a
Windows `core.autocrlf` checkout can become semantically unchanged but operationally dirty, and
the provenance guard must correctly withhold a later build identity. Keep the policy and its
Git-attribute regression test when adding a rewritten snapshot or fixture output.
Native/Rust and JavaScript build identity require the physical repository root, a full
HEAD revision, a clean tracked/untracked status, and a Git index without
`assume-unchanged` or `skip-worktree` entries. Git status alone does not reveal
edits hidden by those index flags. Checkout-facing benchmark diagnostics and the
regression gate use the same fail-closed JavaScript probe, which strips inherited
`GIT_*` overrides. A scoped `--save` regression capture may ignore only
untracked baseline JSON outputs; changes to tracked baseline files still make
the checkout dirty. The legacy `perf:report` command labels its full
revision from that same checkout probe and records dirty state explicitly; its
historical report is still diagnostic, not protected release evidence.
The regression-gate launcher's separate tracked-baseline lookup also strips
ambient Git repository/index overrides. Release SBOM timestamps resolve a
revision from the physical checkout and query that exact commit under the same
sanitized Git environment. `release:pack` checks the live checkout against the
compiled identity before replacing retained archives; a stale but internally
consistent `dist/` cannot bless later source or documentation edits. After
generating legal metadata, it snapshots the complete dry-run root package
inventory and each contracted platform payload before replacing staging;
the packed bytes must match those snapshots exactly.

The documentation-link check excludes generated/dependency directories and the exact
repository-relative `benchmarks/reports/local/` historical snapshot tree. Ordinary docs,
other report documentation, and unrelated directories named `local` remain checked;
links from checked documents into the excluded tree still require valid targets.

For a provenance-affecting build or benchmark change, also run the focused identity and report
checks in native and forced-Wasm modes, then build every shipped Wasm flavor:

```bash
npm run test:ci -- tests/spec/build-identity.test.ts tests/spec/wasm-build-identity.test.ts tests/spec/retained-benchmark-provenance.test.ts tests/spec/benchmark-comparison-schema.test.ts
npm run test:ci -- --force-wasm tests/spec/build-identity.test.ts tests/spec/wasm-build-identity.test.ts tests/spec/retained-benchmark-provenance.test.ts tests/spec/benchmark-comparison-schema.test.ts
cargo test --locked -p ndarx-core --test build_identity
npm run bench:comparisons:test
npm run build:wasm
npm run build:wasm:simd
npm run build:wasm:relaxed-simd
```

`api:check` compares CommonJS, ESM, generated declarations, every supported
array method/property, forbidden members, and the supported source graph with
`docs/public-api-contract.json`. Its fresh-process isolation probe snapshots the
direct raw binding before loading the root in both import orders, so eager
loader/prototype mutations cannot hide behind a post-loader baseline. The root-first
probe also verifies that experimental-only modules, including the long-tail dtype
promotion policy, are not initialized by the supported entry point.
It also compiles the stable and experimental consumer cases against generated
`dist` declarations, so source-only path aliases cannot hide a stale package
type barrel. `typecheck:public` runs the same positive and negative cases
against source modules.
`typecheck:harness` compiles the shared stable-alpha fixture runner and its
root-only consumers so the process snapshot cannot rely on Vitest transpilation
to hide a type error. `runtime:check` parses and validates the exact declared
Node/platform matrix rows and the owned runtime-assertion steps; missing, duplicate, extra, or
comment-spoofed coverage fails. Run the API
checks after `build:ts`; they inspect the generated package declarations and
runtime modules.

`adapter:check` must run after both the native addon and Node-targeted Wasm artifacts are built.
It loads each raw binding in a fresh process and validates the reviewed
[`docs/adapter-capabilities.json`](adapter-capabilities.json) classification. A raw export or
prototype member cannot appear without an explicit category, and a `required` capability must
exist on both adapters. Raw capability presence is not public support: only the supported facade
and its contract manifest promote a method or operation.

The experimental long tail now has a lower-level seam in [`js/p2-internal.ts`](../js/p2-internal.ts).
That module owns raw-array type guards, active-backend promotion, flat-data access, array
construction, checked shape/axis/index helpers, and the shared experimental dtype-casting
predicate. It may depend on the loader and other core
utilities, including [`js/nested-array.ts`](../js/nested-array.ts) for checked nested-number
normalization, but it must not import a domain module. [`js/p2-core.ts`](../js/p2-core.ts) remains the
deep-import compatibility owner and consumes this seam until individual `p2-*` veneers become
real domain owners. Name backend-neutral promotion helpers `toActiveBackend` so forced Wasm is
never described as native. The shared `product` helper delegates to the checked shape-product
guard, so oversized experimental iteration shapes fail before an imprecise loop bound or staging
allocation can be created. `cStrides` applies the same dimension and safe-product checks before
flat-index arithmetic can lose precision, and checks metadata rank before allocating its stride
vector. Keep fallback-only helpers such as `transposeWithAxes` in this seam; do not re-export them
from a domain namespace merely because a domain operation uses them.

The first domain extraction is complete for set operations: [`js/p2-setops.ts`](../js/p2-setops.ts)
now owns membership and one-dimensional set routines. Keep `p2-core.ts` as the compatibility
re-export for existing deep imports, and add future implementation changes to the domain module so
the compatibility barrel does not become a second owner.

The indexing extraction is also complete for [`js/p2-indexing.ts`](../js/p2-indexing.ts). That
module owns axis transforms, broadcasting, copy/fill indexing, coordinate conversion, and
index-selection helpers; `p2-core.ts` re-exports them for deep-import compatibility and may consume
them from its remaining domains, but does not implement them. Keep implementation changes in the
domain module and preserve the native/Wasm focused indexing and entrypoint-isolation checks when
changing it.

The first construction/grid slice is complete for [`js/p2-array.ts`](../js/p2-array.ts). It owns
conversion/layout helpers, `atleast_*`, `logspace`/`geomspace`, `indices`/`ix_`/`ogrid`/`mgrid`,
and `vander`; `p2-core.ts` is only their compatibility re-export. Keep changes to these
implementations in `p2-array.ts`, preserve its no-`p2-core` dependency boundary, and run the
direct-domain plus barrel-identity checks in both native and forced-Wasm test processes. The
experimental `p2Array` namespace is assembled by `p2-array-compat.ts`, which preserves the
deferred helper names while the domain extraction proceeds incrementally.

The elementwise/logical/comparison/bitwise ufunc slice is complete for
[`js/p2-ufunc.ts`](../js/p2-ufunc.ts). Keep its private broadcast-map helpers in
`p2-ufunc-internal.ts`; do not move them into `p2-core.ts` or expose them through the experimental
namespace. `p2-core.ts` is only a compatibility re-export for the moved functions and the shared
`ComplexArray` type. Preserve the no-`p2-core` dependency boundary and run the direct ufunc,
barrel-identity, native, and forced-Wasm checks when changing this domain. The remaining sorting
and miscellaneous helpers stay deferred until their behavior is characterized as coherent
slices. Preserve NumPy's special-number rules for signed NaN sources in `copysign` and
`signbit`, and resolve signed-zero ties in all four extrema helpers consistently. The public `round`
helper intentionally keeps its JavaScript-compatible half-toward-positive-infinity behavior;
`rint` is the ties-to-even helper. The existing ndarx `spacing` contract intentionally returns a
positive distance for finite inputs. Keep `nextafter` and sign-bit inspection on their shared
module-local IEEE-754 buffer so elementwise calls do not allocate an `ArrayBuffer` per value. Keep
zero-valued `mod`/`remainder` results signed like their divisor, including exact multiples, and
keep `modf` fractional and integral zeroes signed like their input.

The statistics extraction is complete for [`js/p2-stats.ts`](../js/p2-stats.ts). Keep unique,
quantile/NaN-reduction, histogram, covariance/correlation, axis-reduction, counting, and sorting
(`sortComplex` plus flattened experimental `partition`/`argpartition`/`lexsort`) changes in that
owner; `p2-core.ts` is only their compatibility re-export. The
private `minMaxNumbers` helper belongs to `p2-stats-internal.ts` and must not leak through
`p2Stats`. Preserve the no-`p2-core` boundary, direct-domain/function-identity checks, and native
and forced-Wasm statistics suites when changing this domain. Validate quantiles before optional
native dispatch, preserve an empty quantile list as a leading zero-length result axis, propagate
ordinary quantile NaNs consistently, and keep histogramdd range and
staging-size validation ahead of temporary edge/count allocations. Preserve NumPy's special-number
identity rules in `unique` (signed zeros are one value) and reject descending explicit histogram
edges before constructing output arrays; reject non-finite histogram ranges before edge generation.
Keep `digitize`'s NaN placement at the outside of a monotonic bin sequence. For NaN reductions,
distinguish an omitted axis (full reduction) from an explicitly empty axis list (element-wise
identity reduction), and distinguish a
rank-zero scalar from an output that retains a zero-length axis. Avoid speculative first-quantile
work when a multi-quantile result is requested. Validate experimental `partition` and
`argpartition` `kth` values as safe integers before selecting their pivot, and keep them plus
`lexsort` and `sortComplex` on the same total-order special-number comparator as `unique`.

The FFT extraction is complete for [`js/p2-fft.ts`](../js/p2-fft.ts). Keep FFT, real/Hermitian,
frequency, shift, and N-dimensional changes in that owner; `p2-core.ts` is only the compatibility
re-export. Preserve its no-`p2-core` dependency boundary, keep optional native/JS fallback
selection local to the domain, and run the direct FFT, barrel-identity, native, forced-Wasm, and
Phase H/J parity checks when changing it. Keep FFT axis lists unique and validate every requested
`irfftn` length before staging output; do not silently discard resize dimensions. I/O and the
remaining miscellaneous helpers stay deferred. The one-dimensional `irfft` and N-dimensional `irfftn`
fallbacks must use the same truncate/pad rule when an explicit output length differs from the
supplied half-spectrum. Dispatch a resized `irfft` spectrum directly to that fallback; the native
kernel is reserved for an already matching half-spectrum rather than being used for control flow.

The linear-algebra extraction is complete for [`js/p2-linalg.ts`](../js/p2-linalg.ts). Keep LU/eigen,
contraction, matrix/tensor, norm, `einsum`, and diagonal changes in that owner; `p2-core.ts` is only
the deep-import compatibility re-export. Preserve the no-`p2-core` dependency boundary, keep
dtype-result and casting helpers local to the domain, and keep the deterministic eigenvalue fallback
in the private [`js/p2-linalg-internal.ts`](../js/p2-linalg-internal.ts) seam. Run direct-domain,
barrel-identity, native, forced-Wasm, and linalg/einsum parity checks when changing it. The
polynomial-root helper may consume that private fallback, but the linalg domain must not import the
compatibility barrel or expose the fallback as a public experimental export.

The I/O extraction is complete for [`js/p2-io.ts`](../js/p2-io.ts). Keep persistence, text,
regex, iterator/function/string construction, archive, and intentional `memmap` behavior in that
owner; `p2-core.ts` is only the deep-import compatibility re-export. Preserve the private ndarx
JSON/gzip format contract, checked staging/shape guards, and no-`p2-core` dependency boundary.
Archive writers use null-prototype payload records, and loaders define own enumerable result
properties, so filenames such as `__proto__` cannot be dropped or interpreted through
`Object.prototype` while the historical ordinary-record result shape is preserved. Retain that
behavior when changing the archive format. The single-array and archive readers also reject null,
primitive, and array envelopes before reading fields or iterating entries.
Validate each persisted entry's format, rank/dimensions, and one-GiB JavaScript staging bound before
decoding its values or constructing an active-backend array; do not rely on a backend-specific
allocation failure for malformed private-format files.
Run direct-domain, barrel-identity, native, forced-Wasm, and file-roundtrip checks when changing
it. This is an experimental analogue, not NumPy `.npy`/`.npz` interoperability; the remaining
miscellaneous helpers are still deferred.

The random-generation extraction is complete for [`js/p2-random.ts`](../js/p2-random.ts). Keep
seeded state, distribution fallbacks, optional native random kernels, and axis-aware sampling in
that owner; `p2-core.ts` is only the deep-import compatibility re-export. Preserve the
no-`p2-core` dependency boundary and run the direct random, barrel-identity, native, and
forced-Wasm checks when changing this domain. The module-level and per-instance APIs share
probability validation and weighted-selection helpers while retaining separate random-state
sources. Remaining miscellaneous helpers stay deferred.

The first miscellaneous extraction is complete for [`js/p2-misc.ts`](../js/p2-misc.ts). Keep
flat iteration, `nditer`/`ndindex`/`ndenumerate`/`nested_iters`, broadcast iterators and shape
validation, `i0`, buffer-size controls, and `show_runtime` in that owner; `p2-core.ts` is only
the deep-import compatibility re-export. The `p2Misc` namespace is assembled by
[`p2-misc-compat.ts`](../js/p2-misc-compat.ts), which re-exports the statistics-owned partition
helpers, the stacking-owner composition helpers, and deferred datetime, polynomial, window,
error-state, and testing helpers without making the owner depend
on the broad barrel. Keep the shared `i0Scalar` approximation in the private
`p2-misc-internal.ts` seam; do not expose it through `p2Misc`. Preserve the no-`p2-core` boundary,
direct-domain/function-identity checks, and native/forced-Wasm iteration and runtime coverage when
changing this slice.

The experimental composition owner is [`js/p2-stack.ts`](../js/p2-stack.ts). Keep `block`,
`dstack`, `columnStack`, `rowStack`, `vsplit`, `hsplit`, `dsplit`, and `unstack` there and leave
`p2-core.ts` as their deep-import compatibility re-export. The owner may use only the low-level
array/axis conversion seam, loader concatenate/stack/split primitives, and indexing's `squeeze`
fallback; it must not import `p2-core.ts` or `p2-misc-compat.ts`. Preserve the existing recursive
`block` depth-to-axis rule, scalar/1-D/2-D stack normalization, rank guards, numeric versus
explicit-index splitting, and `indexAxis`/`take` plus `squeeze` unstack fallback. The adapter must
re-export the owner directly, retain the exact 76-member `p2Misc` namespace, and neither introduce
`p2Stack` nor pull supported `concatenate`/`stack` into this experimental owner. Run direct-domain,
barrel-identity, generated ESM/CommonJS package, native, and forced-Wasm checks whenever this
surface changes. Keep numeric-section and explicit-index split dispatch in the private shared
helper so each public split path promotes the input exactly once.

The Lite optimization boundary now uses the exported `isNdArrayLite` guard in the array fast
paths, ufunc dispatch, loader `*Into` adapters, and Phase 2 helpers. The guard relies on
module-private `WeakSet` identity rather than the retained legacy marker, so arbitrary objects
cannot enter the Lite path merely by copying that property. Internal fast-factory initialization
uses an `unknown`-narrowed record instead of `any`, preserving the marker for compatibility while
removing dead pooled-output state. The loader's wrapped raw exports now use an explicit local
capability interface with optional accelerator members, rather than an `as any` destructure. This
interface intentionally targets the experimental `INdArray` contract instead of generated native
declarations, whose backend-specific `NdArray` classes are not identical. Remaining per-export
raw extraction casts and broader `p2-*` dynamic-boundary cleanup are separate tasks. Calls from
the public adapter pass through one `promoteBindingArg` boundary helper, so the raw unary and
binary contracts do not repeat unchecked promotion assertions. Every optional or diagnostic
operation projected through that interface is marked optional; an absent direct experimental
operation becomes one descriptive runtime error rather than an eventual attempt to invoke
`undefined`. Diagnostic-only capabilities retain `undefined` when absent so callers can
feature-detect them without converting the absence into a false capability. Optional exports that
need distinct fallback or ownership behavior continue to use their specialized per-export paths
until the remaining dynamic-boundary cleanup is complete.

Optional Arrow integration follows the same fail-closed rule: `js/interop.ts` reads opaque
callbacks through captured intrinsic `Reflect.apply`/`Function.prototype.bind` references, so a
third-party callback cannot replace the receiver-preserving bind operation with an own property.
Malformed getters remain unavailable capabilities rather than load-time failures.

The broad backend-facing array contract is explicitly experimental. [`js/ndarray.ts`](../js/ndarray.ts)
defines `ExperimentalNdArray` and its `RawNdArray` alias; `INdArray` remains only as a documented
experimental compatibility alias. [`js/experimental.ts`](../js/experimental.ts) exports all three
names, while the supported root continues to expose its separate `SupportedNdArray` facade.

The promoted optional accelerator wave keeps binary `addInto`, `subtractInto`, `multiplyInto`,
and `divideInto`, plus unary `negativeInto`, `absInto`, `sqrtInto`, `expInto`, and `logInto`,
available in both raw adapters. Their thin Wasm bindings delegate to the same core
`binary_ufunc_into` or `unary_ufunc_into` owner as native; [`js/loader.ts`](../js/loader.ts) still
retains capability checks and snapshot-safe fallbacks for older or partial artifacts. The
experimental API therefore gains no new semantic branch when an adapter is missing a writer.
The shared core uses guarded native SIMD for `exp`/`log` only inside the range implemented
correctly by `wide`, and scalar f64 math for edge values. Wasm selects `libm` scalar
implementations because wasm32 floating-point transcendental intrinsics can trap. The native
guard is evaluated per four-element chunk, so one edge value does not demote neighboring safe
chunks or require a redundant whole-slice pre-scan.

The allocating `(M,N) op (N,)` Float32/Float64 fast path in
`crates/core/src/ufunc.rs::try_binary_broadcast_row` now uses the existing
ordered input-read owner and writes directly into the pooled byte output with
the shared binary helpers. Shared backing is borrowed once; nonzero offsets
remain bounded logical spans. Do not restore full input snapshots or a second
typed-output-to-byte copy. The output length becomes initialized only after
every row is written. Regression tests check all five operations, alias/offset
and width-seven tail cases, IEEE values, no input mutation and zero snapshots
on both default and portable core builds. Other layouts/dtypes keep their
existing fallback; no pool-size or dispatch-threshold policy changed.

`unary_ufunc_into` likewise takes ordered read/write guards for distinct input and output
allocations; it snapshots only same-allocation views, where the allocation-wide lock and `out=`
alias semantics require an immutable input copy.

`reduce.rs::reduce` retains its first-axis C-order input copy. A prototype borrowed
aligned contiguous inputs and passed numerical checks, but the combined mean/std
copy reduction failed the unchanged long-lived native soak. It is not accepted.
Preserve normalization when revisiting this owner: dropping it for unaligned or
non-contiguous inputs can change floating-point association. Empty axis tuples
and reduction outputs remain independent of their source.

`stats.rs::with_contiguous_typed_slice` confines a typed slice to a callback while
holding the source guard and validating dtype, layout, logical offset and byte
span. Variance/std read that slice without an input-sized scratch vector. Their
two-pass arithmetic uses the grouping above with the existing ddof rules.
Strided Float64 axis statistics retain a read guard across both passes.
General strided Float64 global statistics can normalize through one owned buffer.
Median
explicitly copies into its sortable vector; never sort borrowed source storage.
The existing allocation-test executable checks this without timing: warmed,
uncontended scalar statistics make no heap requests on the tested aligned types,
and the eight-column variance/std cases make only small output/metadata-sized requests.
This is not a no-allocation promise for every shape, layout or concurrent call.
The follow-on in-place arithmetic wave now exposes `addInPlace`, `subtractInPlace`,
`multiplyInPlace`, `divideInPlace`, and their four scalar counterparts on both adapters. The Wasm
methods are thin delegations to the shared `binary_ufunc_inplace` and
`binary_ufunc_scalar_inplace` core owners, so broadcasting, dtype-change rejection, writeability,
and alias/snapshot behavior remain adapter-independent. The focused ufunc suite exercises every
method under native and forced-Wasm loading, including direct raw and facade `out=` coverage for
all five unary writers. The remaining optional raw methods stay deferred until a workload
justifies promoting them.
The JS-only `NdArrayLite` write shortcuts are deliberately narrower: they handle only same-shape,
contiguous arrays with disjoint backing storage, including distinct typed views over one buffer.
Shape mismatches and overlapping views fall through to the validated core path (or snapshot their
source first) so broadcast errors and mutation semantics stay consistent. Lite in-place array
operations use the same trailing-dimension broadcast check as the public contract and snapshot
overlapping source views before mutation. All Lite mutation paths also reject stride-zero
`broadcastTo()` destinations before modifying shared storage.

The 50 `parity-tested` compatibility records must cite
`tests/crossval/alpha-crossval.test.ts`. That runner imports only the supported
root and executes every selected fixture under native and forced-Wasm paths;
the validator rejects broad `experimental` cross-validation as root evidence.
The same manifest maps all 50 APIs exactly once into the bounded randomized
corpus. Run `npm run test:crossval:randomized` and
`npm run test:crossval:randomized:wasm` after changing a supported operation,
fixture generation, comparison policy, or family budget. Use
`node scripts/check-alpha-backend-parity.mjs --case <id>` for one fresh-process
reproduction; a family seed or tolerance is evidence policy and must not be
changed merely to hide a failure. `npm run typecheck:harness` also checks both
manifest-validator specifications against the validator's `.d.mts` contract.
The contract rejects reused family seeds, ranks above three, malformed expected
results, widened tolerances, unused direct-evidence groups, and randomized
group/operation combinations not present on the API's selected direct IDs.
Both alpha suites validate their manifest-resolved fixture selection during
module collection, before defining per-fixture execution tests; the direct
suite additionally rejects a manifest path outside the repository.

The default Rust feature set includes `parallel`. CI also compiles the scalar
core without default features and the optional pure-Rust `faer-backend`.
Full Float64 contiguous reductions in `crates/core/src/reduce.rs` require both
their operation-specific size threshold and more than one actual Rayon worker
before entering the parallel path. A one-worker pool stays in the existing
contiguous kernel (including runtime AVX2 dispatch for sum/mean); ineligible
small, dtype, or layout cases do not query or initialize the Rayon pool.
Keep worker-count changes separate from threshold or chunk-kernel tuning when
measuring a candidate. Core regression tests use explicit one-/two-worker local
pools and also run their semantic cases without default features; they cover
threshold boundaries, chunk-edge nonfinite values, extrema ties, signed zero,
and offset/noncontiguous views. This dispatch rule is not a performance claim:
retaining a candidate still requires matched package measurements and
[verified application results](implementation/08-application-acceptance.md).

The [active execution plan](../plan.md) owns the current product order; the
[performance protocol](competitive-improvement-plan.md#performance-answer-and-optimization-rules)
owns the bounded before/after packet. Reuse verified diagnostic
packages while their source/build contract is unchanged; clean retained-artifact identity
is a separate release requirement. Run exact selected families plus explicit preservation
cases during a candidate decision, and reserve complete benchmark inventories for the
documented milestones. A public sum probe must call `sum(array)`: the stable facade's
internal `sumAll` method is not a supported array-instance API.

For a localized source-only reduction profile, build and test
`crates/core/examples/sum_dispatch.rs` with
`cargo test --locked -p ndarx-core --example sum_dispatch` and its
`--no-default-features` variant. The release executable accepts repeatable
`--operation` and `--size` selectors, `--workers 1|2`, bounded `--rounds`, and
`--target-ms`; defaults cover only sum's 100K threshold neighbors. Fixtures are
sequential (at most 80 MB of Float64 payload), with exact ones/mixed-sign oracles
before and after timing. JSON retains calibration and raw round counts/times,
actual worker count, feature/debug-assertion profile, and execution context.
The parallel build executes inside an explicit local Rayon worker, not across
the JavaScript/FFI-to-global-pool seam. Keep each worker/build profile separate;
no-parallel builds support only one worker. Calibrated rounds cap both calls and
processed elements, so a requested target duration is not guaranteed to be
reached. This executable cannot establish package or protected acceptance.

Matrix multiplication reports the backend it actually calls: `openblas` when
that feature is built, otherwise `faer` when `faer-matmul` is built, and
`matrixmultiply` without either feature. The native addon enables only
`faer-matmul` by default; its decomposition backend remains `nalgebra`.
The optional `faer-backend` feature includes `faer-matmul` and additionally
selects faer for supported decompositions. Standalone `ndarx-core` and Wasm
retain their portable defaults. `--no-default-features --features parallel`
on the root package selects the former portable native matmul path for
comparison. OpenBLAS and faer own their internal threading; only the portable
path may use an outer Rayon row split. The legacy `mkl` selector preserves the existing
nalgebra fallback for solve and inverse. It never supplied an MKL kernel.
The unused `ndarray-linalg` and Intel binary downloader were removed.
`configured_decomposition_backend` now reports nalgebra for those builds
and for OpenBLAS GEMM builds. OpenBLAS links through `openblas-src` in
system mode with `cblas-sys`. Provision the system library before testing
that optional feature. It remains outside the release-package contract.

The native faer dependency graph includes `same-file@1.0.6`, whose upstream
`Unlicense/MIT` declaration is recorded as `Unlicense OR MIT` in the SBOM;
ndarx selects its bundled MIT license text for the notice inventory. Keep
the supply-chain test green when changing the native default or feature graph.

To run a specific JavaScript test file:

```bash
npm run test:ci -- tests/spec/creation.test.ts
```

Benchmark environment metadata describes the collector. Each collector calls
`rustc --version --verbose` once through PATH with a 5-second deadline and
64 KiB output limit. `benchmarks/environment.mjs` sets `RUSTUP_AUTO_INSTALL=0`
only in the probe environment. This keeps rustup from fetching a missing
toolchain in the coordinator and each isolated benchmark case. Install the
pinned toolchain separately when compiler metadata is needed. A missing
compiler or a confirmed ordinary failure records `unavailable`. Cancellation
or unconfirmed child cleanup stops the caller.
Compiler flag/feature strings are explicitly `collector-process-v1` scoped, with
raw unset/empty declarations retained separately. Cargo configuration and actual
artifact compiler options require artifact-bound build evidence. Existing comparison
owners reject mixed old/new scope through their compared string fields: preserve
historical reports and recapture both sides instead of relabeling them.

Benchmarks must be non-interactive in automation. Prefer the existing
`npm run bench` or focused benchmark scripts. When invoking Vitest directly,
always use `vitest bench --run ...`; plain `vitest bench ...` starts watch mode.

The localized Vitest wrapper always excludes benchmark-report source snapshots and
preserves raw failed observations with their file/name selectors and backend/thread
policy. Retrying an output path preserves the exact previous marker in an exclusive
attempt-history file before recovery changes it. Only validated, successfully wrapped reports trigger raw cleanup. The wrapper's
Node tests exercise child failures, malformed/empty reports and publication ordering;
installed-Vitest discovery tests cover the actual resolved file set. These checks do
not perform numerical timings. See [`benchmarking.md`](benchmarking.md) for invocation
and evidence-lifecycle details.

`benchmarks/reduction-parallel.bench.ts` calls `registerReductionBenchmarks`
in `benchmarks/register-reductions.ts` to register its twelve cases without
allocating data. Each selected case creates and checks only its own fixture in
Tinybench's untimed setup. A file-owned kind/size cache preserves sharing across warmup,
measurement and operations: the full inventory still uses the original five fixtures,
not a separate large allocation per phase or operation. Teardown checks the scalar result
and clears the task binding even on validation failure; shared fixtures remain owned by
the file until worker cleanup. This is not immediate RSS release. The 100M case still
needs 800 MB when selected. Lazy preparation differs from the old eagerly allocated
inventory, so old/new inventory timings need a new matched baseline.
`tests/spec/reduction-benchmark-lifecycle.test.ts` captures the actual registration and
executes the installed Tinybench lifecycle with allocation spies and a deterministic
clock; it tests selection, untimed allocation, exact oracles and failure cleanup without
allocating large arrays or asserting machine speed.

Legacy comparison libraries are not part of the root install. Before running cross-library benchmarks, install their separate lockfile with `npm run bench:install`. This isolated tree intentionally keeps unmaintained competitors such as numjs out of normal builds, tests, audits, and consumer packages. See [`benchmarking.md`](benchmarking.md) for its known audit risk and the current report-only performance policy.

After a release native/TypeScript build, verify and run the manifest-driven
comparison harness with:

```bash
npm run bench:install:python
npm run bench:comparisons:test
npm run bench:diagnostic:test
npm run bench:workflow:test
npm run bench:comparisons:quick
npm run bench:comparisons
npm run bench:parallel
```

For threshold investigations, generate a deterministic custom manifest and
measure it with a distinct report path:

```bash
npm run bench:diagnostic:slices -- --case matmul/float64/allocate/256
node --expose-gc benchmarks/comparison-report.mjs \
  --manifest benchmarks/reports/diagnostic-slices.json \
  --output benchmarks/reports/matmul-256-neighbors.json
```

The generator keeps all selected canonical base cases, adds sorted numeric
neighbors until the optional cap, and writes a provenance/layout sidecar. Its
positive/negative-stride entries now point to the separate runnable local layout
catalog, not extra comparison-manifest cases. The result is a custom report-only
manifest; it must not be copied into the canonical case file without review.
The initial multi-baseline checkout regression workflow is manual and requires the
dedicated `self-hosted, ndarx-benchmark` runner described in
[`benchmarking.md`](benchmarking.md). Use
`scripts/run-regression-gate.mjs` only through that workflow so its explicit
baseline list and MAD policy remain visible. It is not yet an accepted protected
gate: separate retained native/memory/per-flavor collectors and offline required-
backend composition now implement repeated-observation and coverage contracts.
R5.1-B in [`../plan.md`](../plan.md) still requires authorized baseline/host review,
controlled full-workload evidence, trusted collection and actual gate activation.

For local layout or allocation-lifetime diagnosis, use the bounded native runners
instead of widening the stable Vitest inventory in `benchmarks/linalg.bench.ts`:

```bash
npm run bench:layout -- --list --operation matmul
npm run bench:views -- --list
npm run bench:layout:test
npm run bench:layout:fixtures
npm run bench:layout:catalog
npm run bench:layout -- --case matmul-64x64-by-64x64-reverse2 --rounds 6 --iterations 2
npm run bench:views -- --case "zeros [1M]" --rounds 2 --iterations 4
```

`layout-cases.mjs` owns the 90 matched logical-value fixtures and support/alias
declarations. Keep genuine stride/transpose views, full backing/sentinel checks
and independent live output storage intact. The Node harness tests use synthetic
clocks; the compiled-native fixture suite checks the full catalog without timings
and skips forced Wasm. `layout_matmul.rs` mirrors the versioned catalog, and
`check-layout-catalog.mjs` checks the exact full JSON inventory via compile/list
only. Core example tests run with both feature configurations. The Node tests are
also in `bench:diagnostic:test`; compiled fixtures belong to the product test suite.

`layout-diagnostics.mjs` selects only requested fixtures/layers, shares per-case
call counts, balances layer order and retains raw rounds plus recomputed summaries.
Unsupported stable layouts/batches stay explicit; copy's experimental/raw alias
is one measured row. The creation/view runner retains all original labels/caps,
lazy setup and fixed-work raw batch accounting. Both use four awaited GC/event-loop
turns, latest-result retention and a 512 MiB observed RSS-growth guard. Payload caps
(layout 1..64 MiB, default 32; creation/views 32 MiB and at most 4096 calls/batch)
are not hard memory/peak guarantees. Keep correctness and cleanup outside timing.

`local-diagnostic-runtime.mjs` owns fixed-one-thread environment setup, fresh native
package loading, bounded source snapshots before/after load and before/after work,
and exclusive fresh-output publication/failure markers. It requires the selected
package's colocated binary. Its full installed `dist` inventory and explicit runner
files are conservative source diagnostics, not loaded-only execution coverage,
trusted archive identity or a complete module closure. Failed/replaced outputs are
not reusable or silently overwritten. Core stdout does not use that publisher or
source snapshot: its immediate-destruction timing and JS finalizer timing must not
be treated as equivalent lifetime contracts. See [`benchmarking.md`](benchmarking.md#local-layout-and-creationview-diagnostics)
for exact CLI bounds and core limitations. None of these new rows extend the
canonical comparison manifest or establish protected performance acceptance.

The historical canonical full report requires exactly NumPy 2.2.6, defaults all
numeric thread pools to one thread, requires exposed Node garbage collection,
and records its bounded-output lifecycle policy. Use `--threads inherited` only
for a second, separately named report; it preserves and fingerprints the
inherited thread environment. Never combine the two policies or infer one
global speed percentage from the per-case ratios. The supported and experimental
ndarx rows remain distinct evidence surfaces. Subsets and custom manifests must
use a distinct output path; the two `current-comparison` paths are reserved for
the complete historical manifest.

The eight-case `comparison-cases-current.json` scorecard is intentionally a
different custom-manifest policy: stable root only, fixed one thread, and NumPy
2.5.3. With A1.4's independent-install composition repair now passing, on a reserved quiet
host collect exactly three fresh **retained-package**
reports with that manifest, then evaluate their immutable completed outputs with
`npm run bench:alpha:floor -- --report <r1> --report <r2> --report <r3> --output <fresh-verdict.json>`.
The evaluator recomputes all statistics from raw rounds, requires every
per-report and aggregate stable row to reach 80% of NumPy, limits MAD to 5%, and
also rejects a 10% aggregate spread that a three-point MAD could conceal. It
accepts no dirty checkout, subset, skipped NumPy, incomplete retained-release
archive provenance, missing comparable condition fields, mixed artifact, mixed
host, mixed thread policy, or generic custom manifest. Its pass remains bounded
local scorecard evidence; it is not a protected baseline, controlled-host
attestation, release acceptance, or a global claim about ndarx speed.

The scorecard also treats `showRuntime()` as a semantic diagnostic contract,
not merely four present objects: a native observation has null Wasm/fallback
fields and the package named by its target, while a Wasm observation records a
specific flavor and fallback category with no native platform package. The
completed scorecard and local before/after comparators validate all inputs
before publishing their short verdicts, then create the requested fresh output
with same-directory exclusive publication. They never archive or replace a
pre-existing verdict; an existing unfinished-attempt marker is rejected too.

The current comparison lifecycle is v2: four awaited GC/event-loop turns before
each warmup, geometric calibration probe and timed batch permit native finalizers
to run outside timing. `comparison-lifecycle.mjs` owns that sequence and a sampled
512 MiB RSS-growth guard. Candidate and protected consumers reject historical v1
evidence; local comparisons cannot mix the two policies. After a lifecycle change,
capture a fresh baseline from the unchanged product binary before rebuilding the
candidate. Preserve failed attempts under their original names.
`bench:comparisons:test` covers lifecycle ordering and the shared schema-4
`memory-schema.mjs` contract as well as comparison/Python/atomic-output behavior.
The memory producer and candidate collector share exact workload, policy,
runtime mirrors, RSS arithmetic and unchanged alpha health limits.

## Compatibility matrix

The default matrix command updates the broad name-and-analogue inventory while preserving the committed historical benchmark snapshot. It does not import a backend or require legacy benchmark packages:

```bash
npm run compat:matrix
npm run compat:check
npm run compat:drift
```

Generated benchmark environment labels derive the ndarx version from the root lockfile; do not hard-code a release version in the generator.

When compatibility evidence changes, regenerate both reviewed NumPy fixture
families in the exact environment:

```bash
python -m pip install -r requirements-fixtures.txt
python tests/crossval/test_float32_references.py
npm run fixtures:generate
git diff -- tests/crossval/fixtures.json tests/crossval/randomized-alpha-fixtures.json tests/crossval/float32-kernel-reference.json tests/crossval/reduction-recipes.json tests/gold/fixtures
```

Review every byte change. Main CI repeats this with CPython 3.12.10 and the
hash-locked Linux NumPy wheel, then requires a clean diff.

The evidence-backed Tier-1 manifest is validated separately. To deliberately replace the historical benchmark tables, install the isolated competitors, build a release backend, and run the long `npm run compat:matrix:bench` command under the controlled procedure in [`benchmarking.md`](benchmarking.md). Main CI does not execute that long benchmark path or depend on ignored local artifacts.

## Dependency updates

Do not edit `Cargo.lock` or `package-lock.json` by hand. Make the smallest intentional manifest change, regenerate the relevant lockfile, then inspect its diff and rerun the audit and test commands above. `npm run package:check-platforms` also verifies that `package-lock.json` repeats the root's exact seven optional platform-package versions, not only the package manifests. The shared helpers in `scripts/package-contract.mjs` derive that map for lockfile, archive, registry and rehearsal checks, and structurally compare it where a manifest is inspected; do not duplicate it or make object-key order part of the contract.

For an npm advisory refresh without manifest changes, inspect
`npm audit fix --dry-run` before using `npm audit fix --package-lock-only --ignore-scripts`.
Confirm that only the expected semver-permitted lock entries changed, run
`npm run package:check-platforms` and rerun production and development audits.
That remediation command can still exit nonzero for a lower-severity advisory.
Retain its output and verify the actual severity gate. Avoid forcing major
upgrades. The [December repair](developer-preview.md#views-and-dependency-repair-2026-12-13)
passed both npm gates. Preserve the coverage-provider version match and check
both supported Node majors after toolchain changes.

For a targeted Rust transitive update prompted by an advisory, use a precise update where possible:

```bash
cargo update -p <crate> --precise <version>
cargo audit
cargo test --locked -p ndarx-core
```

Inspect the entire workspace lock, including build and development crates.
The December repair removed the unused MKL downloader and updated OpenSSL,
webpki-root-certs and rustix on the remaining system OpenBLAS and test paths.
Inspect cross-target edges using `cargo tree --locked --workspace --all-features --target all`.
The reviewed exceptions remain `paste` (RUSTSEC-2024-0436, nalgebra/faer)
and `proc-macro-error2` (RUSTSEC-2026-0173, formerly the optional MKL
build path). The latter is absent from the repaired lock. Revisit both IDs
on upgrades. CI and scheduled audits now enforce the same warning policy
as the local command and retain the RustSec reporting action.

The CI and scheduled RustSec jobs preinstall cargo-audit 0.22.2 with its own
lockfile. Without `cargo install --locked`, a newly resolved transitive can
require a newer rustc than the repository's pinned 1.95.0 before the audit
even starts. The action then reuses that installed command and retains its
check/issue reporting behavior.

```bash
cargo audit --deny warnings \
  --ignore RUSTSEC-2024-0436 \
  --ignore RUSTSEC-2026-0173
```

## Dependency and toolchain refresh cadence

Dependabot checks the root npm/Cargo locks, the isolated fuzz Cargo lock, the
isolated comparison-benchmark npm lock, and SHA-pinned GitHub Actions every
Monday using [`.github/dependabot.yml`](../.github/dependabot.yml), and
[`dependency-audit.yml`](../.github/workflows/dependency-audit.yml) refreshes
npm and RustSec evidence weekly even when no dependency PR is open. Treat
those PRs as ordinary code changes: review upstream notes and regenerated lock
diffs, then run the affected native, Wasm, package, safety, and documentation
gates before merging. Security alerts are not deferred to the weekly batch.

The maintainer owns a monthly manual review of pins that Dependabot cannot
fully own: `rust-toolchain.toml`, the safety workflow's Miri nightly and
`cargo-fuzz` version, npm used by release jobs, Verdaccio's image digest, Linux
runtime image digests, Python/NumPy fixture pins, and action runtime
deprecations. Before every release, repeat that review against the immutable
candidate. Once per quarter and at beta freeze, review the Node LTS/EOL schedule
and the measured application OS/libc deployment inventory; changing a runtime floor
requires matching retained-artifact evidence and synchronized product docs.

## CI coverage

The main workflow enforces:

- Rust formatting and warning-free Clippy on the pinned toolchain.
- Rust core tests using the committed lockfile, default/no-default diagnostic-example tests, and exact core/JavaScript layout catalog parity without numerical timings.
- Default, scalar-only, and optional faer feature compilation.
- Native JS tests on Linux, Windows, and macOS with both Node 22 and 24.
- Exact supported-root CommonJS/ESM/declaration snapshots, public type cases, and runtime-matrix validation on every native JS row.
- A fresh Node-targeted Wasm build followed by the complete public-facade suite, documented example, package-layout verification, and clean packed-consumer smoke under forced-Wasm selection.
- A from-scratch native and TypeScript build before compatibility generation.
- Benchmark schema, deterministic diagnostic-slice, local layout/creation runner, and controlled-gate launcher contract tests on the primary Node 24 Linux job.
- Byte-for-byte direct and randomized NumPy fixture reproducibility under exact NumPy 2.2.6, plus full generated JSON and Markdown inventory freshness (apart from inventory timestamps), Tier-1 evidence validation, and compatibility drift checks. The Tier-1 validator rejects non-exported API roots, duplicate selected fixture IDs, fixture-operation gaps, incomplete randomized API/family coverage, schema/seed/budget/order drift, oversized records, and Wasm evidence commands that do not actually force Wasm.
- Generated API-reference freshness, explicit current-document claim integrity, local documentation-link validation, and execution of the documented preprocessing example.
- Root production/development npm dependency and RustSec audits.

The release workflow reuses `safety.yml` with `fuzz_campaign: extended` during its
non-publishing rehearsal. That candidate-only mode runs each reviewed fuzz target for 900
seconds; pull requests and ordinary pushes retain the 30-second smoke, and the scheduled safety
workflow remains the recurring extended campaign. Record the release SHA and the extended job's
artifact/result together in [`alpha-release-checklist.md`](alpha-release-checklist.md).

Comparative performance is not currently a main-CI release gate. Weekly pinned,
one-shot native/Wasm observations are report-only. The release rehearsal now
also collects one candidate-bound alpha observation bundle from its retained
archives: full canonical comparisons at fixed and inherited thread policies,
four fixed native/Wasm pairs, and the native alpha memory contract. That bundle
validates each serialized report before moving to the next retained-package
workload, is source/archive/closure-validated before schema-2 candidate evidence
is sealed, and is revalidated at every promotion boundary. Alpha still does not require beta
timing floors.
`release:observe` accepts each of its six `--key value` options exactly once; even
same-value duplicates fail before archive access. The parser and all six options'
same/conflicting duplicate cases are covered by `tests/spec/candidate-observations.test.ts`.
The candidate-record `create` and `verify` commands apply the same singleton rule
to all their owned options. Keep exhaustive parser cases in-process, with a bounded
real-CLI routing check for each command, so input hardening does not add dozens of
child-process launches to every correctness run.
Use `npm run bench:local -- --operation <family> --canaries` during performance
development, `--mode full` for stronger local observations, and
`npm run bench:local:compare -- --before <report> --after <report>` for a strict
offline percentage/variability comparison. The source ownership map in
`benchmarks/local-comparison.mjs` is deliberately conservative; extend it when a
new kernel owner can be mapped accurately. Keep full-case canonical defaults and
balanced implementation order intact. The focused runner, Python discovery and
local comparison policy are covered by the benchmark Node test scripts.
Follow the [current performance plan](competitive-improvement-plan.md#performance-answer-and-optimization-rules)
for bounded decisions: inspect selection/budget without timing, use explicit families/cases
for the inner loop, evaluate each full-policy stage before spending the next stage, and
collect full scorecards at milestones. `--changed` can legitimately select the whole
inventory for shared owners; it does not promise a localized runtime. Quick mode is health
evidence only. The local comparator exits on ndarx rows, so inspect competitor warnings
separately before any reference ratio or attribution; a green exit is not a NumPy claim.
Documentation-only changes need documentation checks, not rebuilt numerical artifacts.
Selected cases load only their required competitor libraries. The real retained
producer fixture explicitly rejects unused ndarray/ndarray-ops imports, so the
normal correctness suite does not require the separate benchmark installation.
Changed-path selection retains both sides of renames. The local selector rejects inherited
object-property names as CLI flags and sanitizes all case-insensitive `GIT_*` variables only
for its Git subprocesses. This keeps `--changed` and `--since` anchored to the selected
repository without mutating the caller environment; repeatable selectors and literal
`--python-arg` values retain their existing behavior.

`protected-baseline-schema.mjs`
and its tests own the pure native-only, original-byte multi-observation contract;
they do not authenticate review or replace trusted collection/gate activation.
Keep its explicit scope and `acceptanceEstablished: false` until the owning trusted
boundary is implemented. `evaluate-protected-evidence.mjs` adds bounded original-byte
filesystem reads, exact inventory/containment checks and fresh atomic offline verdicts,
but does not authorize review, authenticate archives or run a protected collector.
Its real CLI/failure-path tests are included in `bench:diagnostic:test`.
`protected-evidence-common.mjs` owns only shared reference/build/digest/envelope
mechanics. `protected-memory-schema.mjs` adds a separate native-memory scope and
the same offline boundary dispatches explicitly by scope; do not fold optional
memory fields into the native-comparison contract or infer a combined pass.
The memory scope requires nine fresh-process declarations in three chronological
groups, stable group/across-group RSS, explicit absolute budgets and the fixed
110% aggregate ceiling. It preserves zero/negative growth as diagnostics and checks
every raw RSS value against its budget. `memory-schema.mjs` still owns the unchanged
alpha health protocol. `memory-provenance.mjs` captures the native descriptor before
warmup/GC; protected verification recomputes the stable closure from the emitted
loaded-JavaScript descriptors and rejects legacy reports missing identities.
Path checks preserve the producer's Windows absolute-path ordering and reject embedded
NULs; inherited thread declarations preserve strings exactly, including empty and `unset`.
Fixtures declare synthetic budgets/hosts, never production acceptance. The memory
collector source integration is implemented; controlled execution and approved budgets remain OPEN.
`protected-required-scopes.mjs` reevaluates original native comparison and memory inputs
and binds shared candidate identities/conditions. The offline CLI's explicit
`--required-native-scopes` mode requires four envelope paths; a single-scope pass never
implicitly satisfies the combined gate. Preserve separate closure identities and baseline
reviews while checking common native byte sizes and overlapping JavaScript descriptors.
`scripts/collect-protected-native-evidence.mjs` connects the existing retained runner
to native envelopes with three sequential full comparisons. `bench:protected:collect`
requires the exact clean candidate checkout that owns the loaded collector implementation,
retained candidate/archive/alpha-observation identities and an existing baseline envelope;
all inputs are revalidated before sealing. Keep the real cross-checkout CLI rejection test
so running another checkout's script cannot bypass the source identity requirement.
`run-bounded-command.mjs` supplies parent-observed process receipts, and the retained
runner returns them only after consumer cleanup. It captures the physical temporary
root's BigInt device/inode identity and rechecks it across awaited installation,
producer and inspection phases and immediately before removal. A replaced directory
or link is preserved with `consumerCleanupComplete: false`, without masking a primary
failure. Keep both install and producer output
bounded for collection, preserve the primary error when cleanup also fails, and reject
missing receipts at the collector boundary. Its dedicated Node tests are wired into
`bench:diagnostic:test`; their fixture execution is not performance-acceptance evidence.
`collect-protected-evidence.mjs` now owns the shared lifecycle; native, memory and Wasm
wrappers select fixed profiles in `protected-collection-profiles.mjs`. Memory selects nine
memory observations, preflights baseline RSS budgets/stability, and supports separately
reviewed fixed/inherited thread intent. Keep alpha's fixed-memory observation validator
unchanged: protected inherited runs use the shared memory schema and stronger identity owner.
`protected-measurement-lease.mjs` owns the cooperating-runner lock separately from
scope collection. Its opaque in-process lease/borrow capabilities cannot be recreated
from metadata; only one scope may borrow a lease, and a child cannot release its
parent's lease. Replaced owner/directory state and uncertain cleanup are preserved.
Standalone collectors acquire/release their own lease as before. Successful collection
also returns an identity-bound `retractSummary()` closure for parent-attempt rollback;
it never removes original reports, process receipts or candidate envelopes.

`run-protected-gate.mjs` owns the bounded sequential required-backend attempt and
`bench:protected:attempt`. It preflights the exact pinned baseline set/candidate before
collection, rereads original evidence for the shared required-backend evaluator, and
revalidates completed scopes, inputs and summary bytes before sealing. Exact scope
directories, a whole-attempt deadline/output budget and one shared lease prevent
independent per-scope passes from masquerading as a completed attempt. It rechecks
deadline/cancellation and lease ownership after every awaited candidate or checkout
verifier, so an expired attempt cannot begin a later expensive preflight. Its functional
tests use explicitly synthetic measurements with real filesystem/schema evaluation;
they perform no numerical benchmark. The source command cannot authenticate workflow
or reviewer declarations and must keep all acceptance/authority flags false.
The retained runner awaits its injected `afterProducer` hook before removing a consumer.
Native comparison and memory collection share its bounded installed native/JS/provenance
inspector, selecting comparison and stable closures respectively. It binds the native
descriptor and release root/platform references to the original archive snapshot; collection
then binds the exact child and original report to the returned cleanup receipt. Missing,
duplicate or failed hooks cannot qualify. `loadReleaseArchives` exposes
`platformNativeArtifacts` from selectively hashed members of the same verified archive
snapshot; metadata-only digest selection must not retain decompressed buffers across RSS sampling.
`evidence-file-identity.mjs` supplies exact BigInt device/inode/size/nanosecond comparisons
for bounded reads, collector ownership and offline publication. Do not convert these
identities to numbers. Collection profiles normalize owned environment-key casing on
Windows, reject conflicting aliases and effective `NODE_OPTIONS`, and remove forced-Wasm
overrides before launching any profile. Unrelated environment keys remain untouched.
`physical-temporary-directory.mjs` resolves only the trusted OS temporary parent before
creating retained consumers and the default shared measurement lock. This supports OS
temp aliases (for example macOS `/var`) without allowing symbolic links or junctions in
caller-supplied evidence/lock paths. Cleanup still owns only the newly created leaf.
The integration test additionally uses real archive/candidate/alpha validators and
offline npm installation into fresh consumers. Its full-profile measurement/native
payload is synthetic and labeled; a tiny actual comparison-producer report must instead
reach schema validation and fail the protected profile gate. Shared alpha fixtures bind
schema-4 native/JS/Wasm descriptors and all parent/worker mirrors to their actual packaged
fixture bytes; synthetic timings never authenticate observed execution. An additional test covers
teardown: inspect the lock entry with `lstat`, not `existsSync`, so dangling replacement
links or inspection failures preserve the fixture root and cleanup evidence. Full
canonical compiled-native candidate collection is still required.
The native collector is not workflow authentication or physical-host/review authority.
Keep `acceptanceEstablished: false`, preserve failed attempts and unconfirmed-cleanup
locks, and use the separate receipt/marker contract documented in
[`benchmarking.md`](benchmarking.md).

`benchmarks/wasm-schema.mjs` owns schema-4 raw worker/report validation. The producer,
alpha observation validator and protected per-flavor evaluator share this owner rather
than maintaining incompatible report shapes. Alpha's auto/default/fixed-one-thread
profile is immutable; explicit flavors have a separate retained validation profile.
Worker `package-root` provenance is subordinate to the retained parent's archive record,
not a claim that each worker independently authenticated archives. Reject old schema-3
reports; never rewrite preserved observations to supply missing identities or receipts.
`wasm-provenance.mjs` captures and verifies bounded native/JS/Wasm descriptors. Keep
per-worker physical checks before the next worker and preserve complete lazy-loaded JS
inventories. Explicit flavor isolation uses physical OS temporary parents and identity-bound
cleanup; its source and isolated byte inventories must agree before publication.
`protected-wasm-schema.mjs` owns three-report/four-pair native and selected-Wasm decisions,
with independent 90% throughput floors and 5% within/across-report MAD. Raw decimal
measurements determine threshold decisions; rounded summaries and slowdown ratios cannot
override them. Require the same Node engine/ABI across every report and both sides while
allowing candidate package/build identities to change. Single-scope dispatch covers one flavor only.
`scripts/protected-wasm-collection-profile.mjs` supplies the fixed reviewed-flavor policy to
the shared collector; the CLI wrapper is `collect-protected-wasm-evidence.mjs`. Resolve the
profile under the existing host lock, emit JSON only and inspect the still-installed source
before cleanup. Bind the complete selected copied inventory to `rootRuntimeArtifacts` and
`platformNativeArtifacts` from the same archive parse, including root loader/package/sidecar
bytes. Never reopen the disposed isolated copy or accept coherently changed source/report
hashes without archive binding. Preserve nested worker-to-parent receipt intervals.
`protected-required-backends.mjs` composes original scopes under a digest-bound, explicit
nonempty flavor policy; it does not widen `--required-native-scopes`. It requires absolute
comparison consumer identities and shared candidate build/runtime bytes while preserving
separate closures and baseline reviews. The offline boundary revalidates policy bytes too.
Its exported `validateRequiredBackendConditions` and `validateRequiredBackendObservations`
reuse the existing composition checks for baseline-only preflight; the native condition
projection lives in `validateRequiredNativeConditions`. Call these only on already
scope-verified inputs. Original-byte validation and exact scope/flavor inventory stay with
the caller, while final composition still separately enforces candidate build/artifact
equality and checks both roles for reused observations. Do not manufacture a candidate by
self-comparing a baseline just to validate prospective conditions.

`scripts/protected-gate-inputs.mjs` owns the read-only `bench:protected:preflight` CLI and
strict `ndarx-protected-baseline-set-v1` index. It requires an external index digest and
repository, an exact dedicated inventory, bounded original bytes and healthy scope inputs.
It checks the whole 256 MiB declared set budget before report reads. The shared offline
reader verifies a supplied expected envelope digest/size before parsing or reading any
references, closing replacement between header preflight and payload loading. Final byte
and inventory revalidation cannot substitute for that early pin. After awaited work, call
the returned `revalidate()` and use its fresh snapshot; returned objects are not authority
or immutable capabilities. Independent per-scope baseline builds/reviews remain valid.
`scripts/protected-gate-inputs.test.mjs` belongs to `bench:diagnostic:test` and exercises
the real read-only CLI, tampering, inventories, aggregate budget and condition/observation
failures. The index schema and trust limitations are in
[`benchmarks/baselines/README.md`](../benchmarks/baselines/README.md). Do not add a review
revision inside the index to attest the commit containing its own digest; trusted review
identity must be supplied outside that self-reference. The coordinator-level owned measurement
lease is implemented in `scripts/protected-measurement-lease.mjs`; authenticated workflow
inputs and controlled-host approval remain separate OPEN work.

Full-profile integration fixtures use virtual timing receipts and label them explicitly;
actual reporting-child launch/PID/exit and installation/cleanup are separate observations.
Approved baselines, authenticated workflows and controlled-host acceptance remain OPEN.

`scripts/bounded-evidence-file.mjs` owns shared descriptor-bounded reads for offline
protected evidence, candidate records, alpha reports/manifests and retained archives.
It rejects empty/oversized inputs, nonregular files, linked directory ancestors and
unfinished-attempt markers. Expected sizes are checked before opening/allocation;
one descriptor reads at most the initial size plus one sentinel byte, with exact
BigInt file identity/timestamp checks before and after reading. POSIX nonblocking
open also prevents a replacement FIFO from hanging before descriptor validation.
Keep its deterministic replacement/growth/truncation/marker and descriptor-cleanup tests in
`bench:diagnostic:test`; candidate/archive integration tests live in `tests/spec`.
Alpha reports retain the 32 MiB per-report and 128 MiB bundle limits, counted from
actual bytes; candidate/observation manifests are capped at 1 MiB. Candidate, alpha
and archive JSON is strict UTF-8, without replacing malformed bytes or accepting a BOM.
`release-archives.mjs` hashes and inspects the same bounded compressed buffer and
returns `manifestSha256` and `rootBuildIdentity` from the parsed, validated snapshots.
Candidate collection/verification and retained benchmark provenance must consume
those values, not reopen paths to label earlier validation with later bytes.
See [`releasing.md`](releasing.md) for archive/metadata caps. These checks protect
individual read snapshots, not filesystem authenticity or all later consumers:
npm installation still opens archive paths, installed-artifact provenance has its
own reads, and collection must revalidate inputs before sealing. Do not describe
this as an immutable filesystem or trusted workflow/host proof. Test fixtures must
canonicalize their freshly created temporary roots with `realpath` before use:
macOS temporary paths can have a symlinked `/var` ancestor. Explicit link-rejection
fixtures must still pass the linked path to the validator.

The dependency-free Rust `add_lifetime` example separately tests core lifetime
contracts. Its opt-in `--cold-sequence ... --batch N` branch observes one retained
burst per ordered stage, without an Add warmup before the first, and records separate
allocation and destruction windows. The default warmed contracts remain unchanged.
It preserves repeated input identities,
avoids throwaway pooled outputs and Add preflight, validates all results and inputs
outside timing (including after release), and fails on zero-duration windows.
Parsing stops after the 17th token before enforcing the 16-stage limit. Tests use
weak storage owners and call counts to prove live-burst ownership, complete release
and no hidden warmup, plus bad-value/alias/CLI/zero-duration failure cases.
The `pool_transitions` example observes untimed,
process-wide System allocation requests across ordered, repeated-size add stages,
using a counting allocator confined to that executable. It preserves the first
output transition without an add warmup and validates all held results before
counting release separately. Counters are not pool-hit, live-byte or RSS metrics;
input/holder/validation allocations sit outside the observation windows. CI tests
these examples with default and no-default features and lints the examples.
When comparing archived policy sources, keep both the source tree and Cargo target
directory separate for each build. A shared target directory reused the before-policy
counter executable for v2 because archived timestamps did not trigger recompilation;
this was caught before numerical execution. Both selected artifacts must come from
isolated builds, with original source/executable identities retained and invalid
cache-reuse artifacts explicitly excluded. Do not mutate source snapshots after sealing.
The separate `preallocated_layout` example varies six f64-aligned virtual-address
residue triplets while all 18 byte-owned arrays remain live per size. It records
setup capacity/offset/modulo-64/modulo-4096 and relative storage-lock order separately,
without exposing full addresses or adding a product API. Sole-owner checked byte
construction must preserve the captured data pointer; never reinterpret allocation
ownership to force alignment. Full input/output and sentinel-padding checks run before
and after samples. Sizes stay below the 250K parallel threshold; six-round Williams
cycles balance layout position and within-round directed pairs. Fixed Rayon count is
not CPU pinning, and virtual residues are not physical-page or hardware-cause evidence.
`--layout-set offsets` selects six additional triplets with independently shifted
inputs and output residues 16/24; the default `baseline` set is unchanged. Reports
identify the set and runtime AVX2 availability, not merely the architecture. Compare
only like-for-like sets built with the same diagnostic source. The public-core
`preallocated_add_placements` regressions cover independent mod32 residues, empty/short/
vector-tail sizes, special numbers, whole-storage guards, shared reads and overlapping
output views. Capture alias-case inputs before mutation; do not poison aliased sources.
Special-value, shared-read and aliased-output checks now repeat at lengths 9, 17 and
33, spanning multiple vector blocks and tails without weakening whole-storage guards.
The optional singleton `--prepare-size` reuses the same checked setup/three-warmup path,
then drops all 18 arrays before measured setup without timing or report formatting.
Test-only live/peak counts enforce that lifetime boundary. Reports distinguish the
prelude, higher virtual residues, data-pointer order and exact string-encoded pairwise
distances. Changing diagnostic metadata can itself change allocation history: rebuild
matched executables and keep old reports unchanged instead of comparing unlike probes.
The September 6 in-callee Add-only AVX2 output-peeling experiments were rejected:
shifted-output gains did not compensate for repeated fast-aligned-layout regressions.
The safe-wrapper-only follow-up is not accepted: shifted 1K gains repeat, but later
observations include a stable 100K loss and a large size-order-sensitive shifted case.
Pinning unchanged executables to the same logical CPU did not remove the size-order
split; do not infer that CPU migration or storage-lock order explains it. Candidate
addon/backend/memory acceptance checks remain outstanding.
Its source, executable and reports are preserved locally; the production kernel is
restored byte-for-byte for this diagnostic/test commit. Preserve both fixture sets
and short-array canaries; a low MAD or improvement in one alignment class is not acceptance.
The subsequent unconditional 16-element blocked Add loop is also rejected: 22 matched
fixed-CPU reports show isolated shifted gains but repeated aligned losses, including
one low-MAD 55.7% throughput loss. The shifted-output-only follow-up also failed its
fresh fixed-CPU screen: aligned 1K losses repeat at 24.78–30.37%, despite retaining the
original loop in source. Its executable/source/eight reports are preserved locally;
the original production kernel is restored. Favorable isolated shifted cases do not
justify proceeding to addon acceptance after this decisive failure.
The required workspace lint and focused example/allocation/placement lint are green.
Expanding Clippy to every test target remains separate cleanup work: existing unrelated
test `expect`/`panic`, unnecessary-mutability and identity-operation warnings are not
covered by that claim. Do not weaken the production lint policy to hide test-only debt.
No-default features disable Rayon, not runtime AVX2, so they are not proof that the
scalar fallback ran. Details and the next bounded experiment are under R5.1-B3 in
[`plan.md`](../plan.md).
`bench:add:layers`
compares matched native JS layers with balanced contract order, bounded result counts,
explicit GC policy and a soft RSS-growth guard. Its schema-2 contract uses canonical
`arange`/`zeros` fixtures and direct `experimental.addInto`, sharing input/output objects
with the raw adapter. Poison the entire supplied output before every preallocated
correctness call, outside timing: shared fixtures must not hide a no-op or partial writer.
Keep contiguity, full values, input immutability and non-aliasing covered.
`--allocation preallocate` skips allocating-add fixtures, calls, calibration and samples;
`--allocation allocate` skips preallocated work. The former rejects unused `--retention`.
Report fixture/validation metadata must follow the selection; omitted preallocated API
and validation fields are null, and absent stable fixtures are explicitly labelled.
`--package-root` loads a preserved native package without replacing checkout artifacts;
validate package/loader/native containment, fingerprint the root loader/manifest as well
as the native artifact and compiled closure, and record package identity separately from
the benchmark checkout. Help never loads the package or writes output. Historical
schema-1 `{out}`/separate-fixture observations are not equivalent measurements.
Its explicit `--sequence 100000,1000000,100000` mode retains stage order in one
process; fresh fixtures and default calibration mean post-transition timing, not cold
first-allocation latency. Preserve the zero-based `stageIndex` and do not merge
repeated-size rows. Legacy `--size` runs keep their existing report shape.
For fixed-cardinality comparisons, `--batch 1..256` requires allocating-only batch
retention, checks every stage against the payload budget and skips calibration;
`--target-ms` is rejected as unused. Correctness preflight/postchecks and balanced
timed rounds remain, so this is still post-transition timing. Its distinct
`native-add-layers-fixed-batch-v1` policy records the exact count and null target;
automatic mode keeps its prior metadata. Parser/call-count/schedule/GC/RSS tests in
`benchmarks/add-layers.test.mjs` own this opt-in seam. Sequence parsing is bounded
at the first overflow token, rather than allocating an arbitrary comma-separated list.
The optional `benchmark-diagnostics` Cargo feature compiles a native-only
`__ndarxBenchmarkDataPlacement` probe for the local `--placement` Add report.
It is absent from default product builds and from the supported facade. Build
and exercise this variant separately; do not ship its archive or interpret
feature-enabled timings as release performance. The probe reports relative
virtual data-address geometry after timing, not the `bufferPtr` storage ID.
Exact timed call counts do not expand the two-output-per-layer correctness preflight
into full-burst JS/N-API validation; Rust's full-burst checks are a separate contract.
`bench:local --package-root <directory>` measures an already-built package without
swapping checkout artifacts; manifest and changed-file selection still belong to
this checkout. Use `--dry-run` to inspect the absolute forwarded path without
loading it. Existing producer validation and diagnostic-only labeling still apply.
Pool changes must preserve the original 83,853,312-byte retained-capacity ceiling
per global pool/arena and eight baseline entries per bucket. Explicit buckets
retain at most 64 total entries; their above-eight surplus borrows only spare
capacity and shares a separate 32 MiB cap. Medium capacities use 16 KiB quanta
within the original coarse buckets.
Baseline admissions and strict protected-slot upgrades can reclaim surplus.
Mixed explicit takes must check capacity; swap-removing a protected entry promotes
the last surplus entry, whose actual capacity must leave the surplus charge.
Keep the exact-normalized LIFO fast path, otherwise use bounded best-fit.
If smaller quanta saturate surplus, a larger return may replace one or two
strictly smaller surplus buffers in its own bucket after protected upgrades are
unavailable. Plan victims and check both final budgets before mutation; never
evict another bucket, protected storage or equal/larger capacity in this fallback.
Pool access is optional even during thread teardown: `try_take_buffer` and
`return_buffer` must skip destroyed or currently borrowed thread-local caches. A take
can allocate fresh storage; a return can try the global cache after an unavailable
arena, then deallocate normally. Never panic in `NdArray::drop` merely because a cache
was destroyed before an array-owning TLS key. The pool regressions exercise real TLS
destructor ordering (with a caught failure to protect the test process), allocation from
a late destructor and borrowed-cache ownership; ordinary retention policy is unchanged.
Run the focused `pool::tests` under default/no-default features, both complete
backend suites after rebuilding, and matched transition/canary/memory observations.
`storage-invariants.md` owns capacity accounting and final-view/arena semantics;
bounded cache capacity is not a total-process memory limit or performance acceptance.
Review absolute sampled peak and post-GC RSS alongside the alpha growth limits:
surplus warmed before the baseline can make growth look smaller while idle RSS rises.
The current local candidate is correctness-checked, not performance-accepted; preserve
its canary warning and memory trade-off when selecting a retention policy.
Equal-shaped binary `out=` operations now borrow their shape/stride metadata;
only genuinely different shapes build an owned broadcast result. Do not duplicate
alias handling or bypass dtype, writeability, shape and integer pre-mutation checks
to optimize this path. `crates/core/tests/preallocated_allocations.rs` wraps System
only in its own test executable, with allocation-free thread-local recording. It
guards zero heap requests for warmed, uncontended, aligned same-shape f64 add below
the parallel threshold; this is not a universal no-allocation guarantee for views,
aliased output, broadcasting, integer results, thread-pool setup or lock contention.
The test also verifies the recorder sees real allocations/reallocations. Run it
with default and no-default features; CI includes both and lints the diagnostic.
Explicit `bench:wasm:report -- --wasm-flavor <name>` diagnostics isolate a byte-verified
copy, check flavor before timing and loaded closure afterward, and clean up before
publishing success. Default auto-selection alpha reports remain unchanged. See
[`benchmarking.md`](benchmarking.md) for invocation and memory/timing limitations.
`scripts/run-bounded-command.mjs` owns retained/local benchmark subprocess cleanup;
await it before removing temporary consumers, and preserve consumers when its
error reports `cleanupComplete: false`. The real timeout/cancellation tests run
under `bench:diagnostic:test`; Windows sandbox execution may need permission for
the helper to terminate its own process tree. On Linux the group leader's
close event can precede the exit of a killed descendant. After termination,
the runner checks the owned process group with signal 0. If the group is
still present, it reads process states and group IDs from procfs and waits
while a non-zombie member remains. This shares the existing ten-second
cleanup deadline. A timeout or unexpected inspection error leaves cleanup
unconfirmed. Preserve the temporary consumer in that case.

The [cleanup tests](../scripts/run-bounded-command.test.mjs) check signal 0
before reading Linux `/proc/<pid>/stat`. A process can be reaped before
open (`ENOENT`) or during the read (`ESRCH`). Treat either as stopped at
this probe and propagate unrelated errors. The regression tests use a live
PID and inject only the stat read so both orderings run on every platform.
Keep the real timeout, abort, SIGINT and SIGTERM child and grandchild checks.
Run them together with `node --test scripts/run-bounded-command.test.mjs`.

The shared report validator checks
raw-round statistics, complete counterbalancing and actual NumPy environment data.
Comparators reject non-finite derived percentages as well as malformed raw values.
Retained ndarx measurement versions come from the installed package, not the checkout.
Missing/invalid JavaScript identity sidecars still record the requested closure kind
for diagnostic reporting; they remain ineligible and cannot pass release validation.

The separate manual `.github/workflows/benchmark-gate.yml` has no hosted-runner
fallback. Its checkout/schema-2 evaluator now rejects malformed/unstable individual
measurements before timing and enforces a fixed loss threshold; retained-report
and independent candidate repetition work remains. Finish R5.1-B before accepting controlled baselines
or treating a successful exit as protection. The exact current limitations and
future acceptance policy are in [`benchmarking.md`](benchmarking.md).

An ignored local artifact is never evidence that CI or a consumer package can build. When diagnosing failures, reproduce from a clean checkout or remove ignored outputs first.

## Package checks

After changing package metadata, the native target set, the generated loader, or Wasm loading, run:

```bash
npm run package:sync-platforms
npm run package:check-platforms
npm run package:loader
npm run build:wasm
npm run build:ts
npm run package:verify
npm run test:package:wasm
```

`package:verify` inspects the `npm pack --dry-run` file list. It rejects root
native binaries, TypeScript sources, test and benchmark output, missing scalar
Wasm runtime files, and README-relative links whose targets are absent from the
archive. Repository-only documentation links should therefore be absolute
GitHub links. `test:package:wasm` creates a temporary tarball, installs it
without optional native packages into an empty temporary consumer, and verifies
that a native-loader failure falls through to the packaged Node.js Wasm
implementation. Both packed-consumer smokes compile public declarations with
strict checking and without `skipLibCheck`; because those declarations expose
`Buffer`, streams, and `NodeJS` types, `@types/node` is a shipped dependency
rather than a development-only assumption. Their experimental consumer also
checks the canonical `ExperimentalNdArray`/`RawNdArray` names and the broad
`NDArray` alias alongside the deprecated experimental `INdArray` spelling,
while proving the supported-root `INdArray` has no raw storage member.

The native and Wasm consumer smokes also resolve the
`ndarx/experimental` runtime and declaration subpath. That check establishes
the package export map only; it does not promote any experimental member into
the supported contract.

When a current-platform native binary is present, `test:package:native` packs both the root and matching platform package, installs both tarballs into an empty temporary consumer, and verifies that a numerical operation executes through the native tier and that the installed declaration graph resolves without checkout-local type packages.

```bash
npm run test:package:native
```

Temporary tarball smokes are useful during development, but release evidence uses one retained archive set. After assembling all seven native packages, run:

```bash
npm run package:verify:release
npm run release:pack -- release-packages
npm run test:package:wasm -- --release-directory release-packages
npm run test:package:native -- --release-directory release-packages
npm run registry:rehearse -- --release-directory release-packages
```

`release:pack` snapshots all eight package payloads before replacing staging, checks each real pack's inventory and archived file digests against those snapshots, rechecks the emitted closure and clean checkout, writes SHA-256 digests for the root plus seven platform `.tgz` files to `release-packages/manifest.json`, and leaves that ignored directory intact. Exact-archive smokes revalidate all digests, reopen the tarballs to verify their internal manifests and file inventories, require every platform archive's license/notices/SBOM bytes to match the root, and install directly from those retained paths; they never delete or repack them. Retained native and every selected Wasm-flavor smoke also compare the loaded binding build identity with the root archive sidecar. Every hosted native, Wasm, release-package, and candidate artifact includes its run ID and attempt in its name, so a rerun either consumes its own bytes or fails rather than silently selecting a prior attempt. The temporary-registry rehearsal requires Docker, publishes those retained bytes only under `next`, keeps mutation credentials separate from anonymous consumers, simulates every platform selector, and uses synthetic packages only for its baseline and forward-fix recovery states. Hosted rehearsal retains the same archive tree for 30 days in a `candidate-evidence-<run-id>-<run-attempt>` artifact with a `candidate-record.json` binding its source SHA, run/attempt, identities, JavaScript build sidecar, and prerequisites. Promotion checks the cited GitHub run's workflow, result, attempt, repository, and tag SHA before downloading and revalidating only that artifact. The publisher snapshots all eight validated tarballs into a private physical temporary directory before registry preflight, and re-hashes each private copy before the corresponding `npm publish`; it does not hand the mutable retained evidence path to npm after the registry-query gap. A retry skips an already-published archive only when npm's SHA-512 integrity exactly matches the retained bytes; it fails closed on any mismatch.

The hosted Linux native-build containers run as root over a runner-owned checkout. Their scripts explicitly trust only `/build`, verify the exact workflow SHA and require a clean worktree before compiling; without that Git ownership preflight, the addon can embed a null build identity even when the native build itself succeeds. Packed test jobs need not have the ignored, napi-generated root `index.d.ts`; the API-contract test checks that optional input only when present. Candidate observations install both isolated dependency profiles (`npm run bench:install` and `npm run bench:install:python`) before the report. A closed socket during the temporary registry's anonymous mutation probe gets one transport retry, but the rehearsal still requires an explicit 401/403 response and rechecks the tag state; a transport failure alone is never accepted as an auth rejection.

Ordinary direct `npm publish` is intentionally denied by `prepublishOnly` in the root and every generated platform manifest. This is an accidental-use guardrail—npm lifecycle scripts can be explicitly disabled—so actual authority remains restricted to the protected promotion workflow and its npm credentials. The supported `release:publish -- candidate-evidence/release-packages` orchestrator requires the explicit tag that the promotion workflow checked out; it never infers release authority from the workflow-dispatch ref, and it runs only after that workflow revalidates the named retained artifact.

Tagged recovery releases must also pass `npm run release:check-channel`. The shared policy accepts only `0.1.0-alpha.N` (starting at `alpha.1`) until the documented, version-specific stable gate is deliberately enabled.

See [`releasing.md`](releasing.md) for multi-platform artifact assembly, the prerelease-only policy, tag/version checks, non-publishing rehearsal, and authenticated promotion workflow.
