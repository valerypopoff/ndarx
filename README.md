# ndarx

> Dense CPU numerical arrays for Node.js, with familiar NumPy semantics and no Python runtime.

Use ndarx to clean sensor readings, rank rows, fit models and filter
signals in TypeScript. One API works with the native Rust addon and
the Node.js Wasm fallback.

## Status

**Source-checkout development only. Do not use ndarx in production yet.**
Alpha builds will stay off npm. The supported API lives in `ndarx`.
The separate `ndarx/experimental` entry point can change without notice.

## Try it from this checkout

**Explore before installing.** With Node.js and npm, search by task or
API name from the repository root. Each match shows the source file,
the APIs it uses and the command to run after setup.

```sh
npm run recipes -- --find missing values
npm run recipes -- --find np.linalg.lstsq
```

**Run your first example.**
With Node.js 22, 24 or 26, npm, rustup and a [native build toolchain](https://github.com/valerypopoff/ndarx/blob/main/docs/getting-started.md#prerequisites),
run these commands in the repository root.

```sh
npm ci
npm run build:debug
npm run recipes -- rank
```

The [ranking recipe](https://github.com/valerypopoff/ndarx/blob/main/examples/recipes/rank.ts) sorts four alerts by severity.
Look for sensor IDs **103, 101, 104, 102**. Equal scores keep arrival order
and the missing score comes last. Every recipe checks its own answer.

## Start a standalone TypeScript app

After the build above, choose a **new** sibling directory and a recipe.
The first command creates, installs and runs a private project.

```sh
npm run create:app -- ../my-app rank
cd ../my-app
npm start
```

Edit `main.ts` and rerun `npm start`. The app uses its own compiler,
lockfile and local package archives in `vendor/`. Keep those archives
when moving it to another folder on the same platform. A native build
needs both the library and its platform package. Packing only the root
after `build:debug` leaves the app without a runtime.
See [Wasm and reinstall instructions](https://github.com/valerypopoff/ndarx/blob/main/docs/getting-started.md#run-outside-the-checkout).

## Choose a TypeScript recipe

Use `npm run recipes -- --list` to browse. After building, run
`npm run recipes` for all seven or replace `rank` in the command above.
Each file imports the supported package and runs on either backend.

| I need to | Recipe | What saves work |
| --- | --- | --- |
| Repair a sensor stream and count faults | [`repair`](https://github.com/valerypopoff/ndarx/blob/main/examples/recipes/repair.ts) | `nanToNumWithCounts` writes into reusable storage. `rmsColumns` reads that buffer directly. |
| Drop incomplete rows without shifting labels | [`align`](https://github.com/valerypopoff/ndarx/blob/main/examples/recipes/align.ts) | Reuse one row mask and select the model columns while filtering Float32 data. |
| Substitute backup readings and keep targets and IDs aligned | [`clean`](https://github.com/valerypopoff/ndarx/blob/main/examples/recipes/clean.ts) | `readFiniteColumns` reads a resident table into one reusable buffer per output column. |
| Rank alerts without separating IDs and scores | [`rank`](https://github.com/valerypopoff/ndarx/blob/main/examples/recipes/rank.ts) | Scoped `argsort` chooses the key layout. `readRows` exports the ordered rows. |
| Summarize projected sensor energy | [`project`](https://github.com/valerypopoff/ndarx/blob/main/examples/recipes/project.ts) | `projectionMeanSquareFloat64` avoids storing a full score matrix. |
| Filter successive real signal frames | [`filter`](https://github.com/valerypopoff/ndarx/blob/main/examples/recipes/filter.ts) | Reuse the frequency response and output of `filterFloat64Frame`. |
| Fit a line with an intercept and predict batches | [`fit`](https://github.com/valerypopoff/ndarx/blob/main/examples/recipes/fit.ts) | Check rank and conditioning, then read two coefficients once for raw predictions. |

See [how to choose storage](https://github.com/valerypopoff/ndarx/blob/main/docs/getting-started.md#choose-an-execution-path),
[NumPy equivalents](https://github.com/valerypopoff/ndarx/blob/main/docs/getting-started.md#port-a-numpy-workflow) and
the [API reference](https://github.com/valerypopoff/ndarx/blob/main/docs/api-reference.md). For a larger application,
run `node examples/array-apps/run.mjs signal 1` to find a 60 Hz vibration.
Use `npm run build` for performance measurements.

## Development status

The [numerical repair](https://github.com/valerypopoff/ndarx/blob/main/docs/developer-preview.md#numerical-repair-2026-12-12)
passed local checks for constant variance, represented column variation and
nested batch submissions. Reduction accuracy still depends on layout and
input scale. Both examples shift large offsets before normalization.
The [column statistics correction](https://github.com/valerypopoff/ndarx/blob/main/docs/implementation/07-numerical-correctness.md#column-statistics)
also protects direct `mean`, `nanmean`, `variance` and `std` calls from
common-offset rounding errors. Some answers intentionally differ from
NumPy. Release qualification remains open.

The implementation now includes a contract-locked root API, explicit numeric
error semantics, deterministic release archives, a temporary-registry install
rehearsal, and an evidence-backed Tier-1 manifest. The internal alpha
version is <!-- ndarx-claim: planned-alpha-version -->`0.1.0-alpha.1`<!-- /ndarx-claim -->.
The first public version has yet to be chosen.

The generated compatibility matrix is a useful inventory of API analogues. It is not a statement that ndarx implements a percentage of NumPy with semantic parity. An API becomes supported only after its documented argument, dtype, layout, error, and backend behavior has direct evidence.

[PRODUCT.md](https://github.com/valerypopoff/ndarx/blob/main/PRODUCT.md) defines support.
[The development queue](https://github.com/valerypopoff/ndarx/blob/main/plan.md#execution-queue)
lists current priorities and [the roadmap](https://github.com/valerypopoff/ndarx/blob/main/ROADMAP.md)
describes release criteria.

For local use without publishing, build native, scalar Wasm and TypeScript in that order and run
`node examples/preview-consumer/prepare-local.mjs --pack --destination target/my-preview`.
This retains a Windows package pair and prepares a separate installed consumer
with both [CSV analysis](https://github.com/valerypopoff/ndarx/blob/main/examples/preview-consumer/README.md) and
[persistent batch preprocessing](https://github.com/valerypopoff/ndarx/blob/main/examples/batch-preprocessing/README.md).
It is a local engineering handoff, not a validated public alpha. The supported
Float64 API now includes symmetric rank-0–3 broadcasting, dense transpose-aware
matmul, view reductions, sample statistics and rank-3 reshape. Large repeated
Wasm jobs remain on a memory-design hold; no current NumPy speed claim is made.
Float32 has owned typed import/export, audited views, same-dtype arithmetic,
reductions/statistics and dense rank-2 matmul. Both examples default to
Float64. Use `--dtype float32` for CSV or `dtype: 'float32'` with
Float32Array inputs for batch. The workers require native for repeated
large jobs and [limit Wasm fallback](https://github.com/valerypopoff/ndarx/blob/main/docs/runtime-support.md#node-targeted-wasm).
In the [local application runs](https://github.com/valerypopoff/ndarx/blob/main/docs/developer-preview.md#float32-application-workloads-2026-12-12)
Float32 halved batch transfer bytes and lowered sampled peak RSS.
The batch schedule took longer on both Node versions.

## Intended `v0.1` scope

The first dependable release is intentionally narrower than the API currently exported by the prototype.

- **Primary user:** Node.js backend developers doing numerical or data preprocessing.
- **Temporary arrays:** The supported [scoped Float64 API](https://github.com/valerypopoff/ndarx/blob/main/docs/development.md#scoped-float64-computation) releases private Wasm arrays at the end of a synchronous batch.
- **Core operations:** construction, shapes and views, indexing, bounded broadcasting, arithmetic, comparisons, reductions, common statistics including `median` and `percentile`, reproducible draws with `createRng`, stacking, one-dimensional `fft`, `ifft`, `rfft` and `irfft`, `dot`, `matmul`, Float64 square systems with `solve`, least squares with `lstsq`, reduced QR and singular value decompositions with `qr` and `svd`, sample covariance with `cov`, Pearson correlation with `corrcoef`, and lower Cholesky factors with `cholesky`. The alpha workflow includes copy-based JavaScript interchange and an owned Node.js worker recipe. See [the getting-started guide](https://github.com/valerypopoff/ndarx/blob/main/docs/getting-started.md).
- **Final `v0.1` dtype target:** `bool`, `int8`, `int16`, `int32`, `uint8`, `uint16`, `uint32`, `float32`, and `float64`. The first alpha is intentionally narrower and supports only the dtype roles backed by its manifest.
- **NumPy reference:** checked-in cross-validation fixtures generated with NumPy <!-- ndarx-claim: numpy-oracle-version -->2.2.6<!-- /ndarx-claim -->.

Complex arithmetic, exact `int64`/`uint64` JavaScript scalar round-tripping, structured/object/string/datetime dtypes, masked arrays, memory mapping, genuine DLPack, the Python Array API namespace, and browser support are not part of the initial support contract. Some similarly named prototype exports exist today; treat them as experimental unless the compatibility documentation links them to direct parity evidence.

## Repeated Float64 workloads

Use the main entry point for reusable output buffers and scoped calculations.
This example centers two sensors, projects each row onto their difference
and returns the mean squared score.

```js
import { projectionMeanSquareFloat64 } from 'ndarx';

const samples = Float64Array.of(1, 2, 3, 6, 5, 4);
const weights = Float64Array.of(1, -1);
const energy = projectionMeanSquareFloat64(samples, 2, weights);
```

See [Float64 workflows](https://github.com/valerypopoff/ndarx/blob/main/docs/development.md#float64-workflows)
for filtering, caller-owned output and temporary array lifetimes.

## Runtime model

ndarx has one public TypeScript facade over two supported execution backends:

```text
TypeScript public API
  |-- napi-rs native addon ----+
  `-- Node.js Wasm adapter ----+--> Rust core

Experimental JS orchestration may compute intermediate values, but public
array-producing calls materialize the result in the active backend.
```

The native addon is the primary target. The Wasm build uses `wasm-pack --target nodejs` and is a **Node.js fallback**, not a browser distribution. Browser, Deno, Bun, edge-worker, and GPU runtimes are unsupported for `v0.1`.

The current loader can report its selected backend:

```typescript
import { tier, wasmTierFlavor } from 'ndarx';

console.log(tier);           // 'native' or 'wasm'
console.log(wasmTierFlavor); // null, 'scalar', 'simd', or 'relaxed-simd'
```

`NdArrayLite` remains in the source tree for internal experiments and deep
legacy imports, but the public facade no longer returns it based on array size.
Backend selection must not change Tier-1 behavior; behavior beyond the exact
evidence recorded in the Tier-1 manifest remains unsupported alpha-candidate work.

## Environment support

| Environment | Current contract |
|---|---|
| Node.js <!-- ndarx-claim: node-target-majors -->22.x or 24.x or 26.x<!-- /ndarx-claim --> | Only target runtime majors; package metadata marks Node 23, 25 and 27+ unsupported (npm warns by default and rejects when `engine-strict` is enabled) |
| Windows, Linux, macOS native builds | Seven explicit targets and narrow OS/libc floors; prebuilt npm packages are not released yet |
| Node.js Wasm | Development fallback built from source with `wasm-pack` |
| Browsers and non-Node JS runtimes | Unsupported |

The platform package manifests under `npm/` describe the intended release matrix, not currently available prebuilt packages. See [docs/runtime-support.md](https://github.com/valerypopoff/ndarx/blob/main/docs/runtime-support.md) for the exact Node, OS, architecture, glibc, and musl boundaries.

## Development checkout

Follow the [first run](#try-it-from-this-checkout) before running tests.
The optional Wasm build uses `wasm-pack`. For fixture and benchmark
dependencies see [development setup](https://github.com/valerypopoff/ndarx/blob/main/docs/development.md#clean-setup).

```bash
# Native JS/TS suite and Rust core suite
npm run test:ci
npm run test:rust

# Optional Node.js Wasm build and forced-Wasm suite
npm run build:wasm
npm run test:ci:wasm:all
```

Additional checks:

```bash
npm run lint
npm run lint:fmt
npm run compat:drift
npm run api:check
npm run typecheck:public
npm run runtime:check
```

Run benchmarks in one-shot mode through the existing scripts:

```bash
npm run bench
npm run bench:elementwise
```

Use `npm run bench:watch` only when watch mode is explicitly wanted.
Cross-library comparisons use a separate legacy dependency lockfile; see [docs/benchmarking.md](https://github.com/valerypopoff/ndarx/blob/main/docs/benchmarking.md) before installing or running them. Historical measurements and optimization decisions are recorded in [docs/performance-catch-up-plan.md](https://github.com/valerypopoff/ndarx/blob/main/docs/performance-catch-up-plan.md). No performance baseline is currently enforced in main CI.

One logical array or newly allocated result is temporarily limited to 1 GiB.
Shape-derived public allocations and JavaScript-number staging reject overflow
and larger requests before reserving storage; operations may hold several
bounded arrays at once, and practical memory limits can be lower on constrained hosts.

## Repository layout

```text
crates/core/   Rust storage, indexing, kernels, reductions, linalg, and FFT
crates/wasm/   Node-targeted wasm-bindgen adapter
src/           napi-rs native adapter
js/            TypeScript facade, dispatch, JS implementation, and fallbacks
tests/         Spec, gold-fixture, cross-validation, and contract tests
benchmarks/    One-shot Vitest benches and standalone measurement tools
npm/           Intended per-platform package manifests
docs/          Developer manual, validation map, and generated reports
```

Start with [Getting started](https://github.com/valerypopoff/ndarx/blob/main/docs/getting-started.md)
for a runnable example. For contributions see
[CONTRIBUTING.md](https://github.com/valerypopoff/ndarx/blob/main/CONTRIBUTING.md),
[Development and CI](https://github.com/valerypopoff/ndarx/blob/main/docs/development.md)
and the [developer documentation index](https://github.com/valerypopoff/ndarx/blob/main/docs/documentation.md).

## License

ndarx is available under the [MIT License](LICENSE). Package verification checks that the license is present in distributable artifacts.
