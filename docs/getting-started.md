# Getting started from a source checkout

ndarx is currently a pre-alpha, source-checkout project. It is not published as a supported npm package and is not ready for production use. This guide exercises the narrow Tier-1 direction described in [`PRODUCT.md`](../PRODUCT.md): dense numerical arrays for Node.js using the primary native addon, with a Node-targeted Wasm fallback.

## Prerequisites

- Node.js <!-- ndarx-claim: node-target-majors -->22.x or 24.x<!-- /ndarx-claim --> and npm.
- rustup. The committed `rust-toolchain.toml` selects Rust <!-- ndarx-claim: rust-toolchain-version -->`1.95.0`<!-- /ndarx-claim -->, including the required formatter and linter components.
- A native build toolchain for your platform. napi-rs documents the platform prerequisites when a compiler or linker is missing.
- `wasm-pack` only if you want to build and exercise the Node.js Wasm fallback.

Python is not required for ordinary TypeScript/Rust development. It is used
when regenerating the checked-in NumPy <!-- ndarx-claim: numpy-oracle-version -->2.2.6<!-- /ndarx-claim --> reference fixtures and when
running the canonical NumPy comparison report. Fixture work uses
`requirements-fixtures.txt`; comparison work uses the separate pinned
`benchmarks/requirements-comparison.txt` (NumPy plus threadpoolctl). See
[`benchmarking.md`](benchmarking.md) before interpreting comparison output.

## Local Windows engineering preview

From a built checkout, retain exact archives and prepare an independent installed
consumer without publishing or paying for hosted jobs:

```powershell
npm run build:rs
npm run build:wasm
npm run build:ts
node examples/preview-consumer/prepare-local.mjs --pack --destination target/my-preview
```

Use a new destination. The helper defaults to cached offline installation,
checks CJS/ESM, strict TypeScript and all three application suites, and records hashes
in `local-consumer.json`. Its normal native layout uses a sibling platform
package. Root-only installation is a separate Wasm correctness consumer, not
large-job memory acceptance. Read [CSV analysis](../examples/preview-consumer/README.md),
[batch preprocessing](../examples/batch-preprocessing/README.md) and
[rolling financial statistics](../examples/financial-time-series/README.md) for complete
inputs, commands, output contracts and safety bounds. The supplied
`archives/examples` directory contains the matched examples. Keep its
structure when copying it to a separate project. All examples use the
supported root only. Before installation, compare the two archives and
every example file against a trusted copy of `archives/local-preview.json`.
Current packs have 18 example files. The retained 6f8c108 pack contains
the original 14 and omits the financial application.
From the archives directory run

```powershell
$manifest = Get-Content -Raw local-preview.json | ConvertFrom-Json
foreach ($file in $manifest.files.PSObject.Properties) {
  if ((Get-FileHash -LiteralPath $file.Name -Algorithm SHA256).Hash -ne $file.Value) {
    throw "Preview file mismatch $($file.Name)"
  }
}
```

A null `verifiedRevision` means an engineering pack without a verified source
revision. For a qualified pair, also compare the full expected SHA with
`verifiedRevision` and `showRuntime().package.buildIdentity`.

Both default to Float64. To try Float32 on the installed Windows pair

```powershell
Set-Location target/my-preview/consumer
node generate-csv.mjs telemetry.csv 250000
node run-worker.mjs telemetry.csv 3 native --dtype float32
```

For batch requests set `dtype: 'float32'` and pass two Float32Array inputs.
Results use the requested precision in both full and summary mode.
If the input spread disappears on conversion the examples reject the column.
Use Float64 for finer distinctions. Repeated large work requires native.
See [fallback bounds](runtime-support.md#node-targeted-wasm) and the
[observed tradeoffs](developer-preview.md#float32-application-workloads-2026-12-12).

These local tarballs carry the current source package version but are not a
published release or protected candidate. Keep them in a separate project,
verify `showRuntime().backend.tier === 'native'` for repeated large jobs, and do
not infer safety from a successful silent fallback. Upgrade by installing a new
verified archive pair; rollback by reinstalling the saved prior pair. Removing
both installed packages or deleting only that disposable consumer removes it.

## Alpha-candidate installation paths

No public alpha is available yet. Use the exact retained archives and verified `release-packages/manifest.json` digest from the protected rehearsal for a candidate evaluation.

For a native exercise, create an empty project and install the matching platform archive plus the root archive. `--omit=optional` omits optional installations. npm may still query registry metadata. The explicitly installed matching package remains available to the loader.

```bash
npm init -y
npm install --ignore-scripts --omit=optional \
  /path/to/ndarx-<platform>-<version>.tgz \
  /path/to/ndarx-<version>.tgz
```

For a Wasm exercise, install only the root archive with optional dependencies omitted:

```bash
npm init -y
npm install --ignore-scripts --omit=optional /path/to/ndarx-<version>.tgz
```

The manifest maps exact filenames to package names, targets, versions, and SHA-256 digests. Choose only a target listed in [`runtime-support.md`](runtime-support.md), verify the digest before installing, and run `showRuntime()` afterward. The optional field report form requests that diagnostic report and manifest digest.

When the maintainer provides an isolated temporary-registry URL containing the same retained bytes, exercise real optional-dependency selection by installing only the root name:

```bash
npm init -y
npm install --ignore-scripts --registry <temporary-registry-url> ndarx@<version>
```

The following public path is intentionally **inactive until the M6 post-publication matrix passes**:

```bash
# Do not use before the first alpha is announced and verified.
npm install ndarx@next
```

The checked-in `examples/preprocess.mjs`, `examples/preprocess-worker.mjs`,
`examples/interop.mjs`, and `examples/matrix.mjs` import the package name
directly. Copy them into the empty consumer and run all four with Node. Also
copy the worker recipe's adjacent, non-executable
`examples/preprocess-contract.mjs`; `preprocess-worker.mjs` imports it by a
relative path. The retained native and Wasm package smokes do exactly that. The
matrix example shows the alpha layout boundary explicitly by copying a
transposed view before converting it with `tolist`.

For a larger standalone application, see the
[telemetry consumer](../examples/preview-consumer/README.md). It exercises CSV
ingestion, column statistics, broadcasting and correlation in a worker, validates
results independently, and records memory with and without forced collection.
Its local archive exercise is separate from the hosted alpha-candidate gates.
The latest local native archives passed its fixed million-row workload on
Node 22/24 at 694.7–771.4 MiB sampled RSS, with no forced GC or positive warm growth.
A separate 100-batch native soak also passes; neither gives a universal process
memory guarantee. The corresponding Wasm attempts failed the 1 GiB stop and
have an explicit storage/lifetime design hold; passing numerical or forced-GC
tests does not establish safe ordinary memory behavior. Use the example's
explicit `native` expected-tier argument for heavy native experiments, and keep
jobs bounded. See the [current limits and next work](developer-preview.md#native-owner-lifetime-diagnosis);
this is not a production-server recipe.

## Build the native development runtime

```bash
git clone https://github.com/valerypopoff/ndarx.git
cd ndarx
npm ci
npm run build:debug
```

`build:debug` builds the napi-rs addon and then compiles the TypeScript facade into `dist/`. Both outputs are required: importing `dist/index.js` without a loadable native or Wasm binding fails with an actionable loader error.

Confirm which backend loaded:

```bash
node -e "const nx = require('./dist/index.js'); console.log(nx.tier, nx.wasmTierFlavor)"
```

A normal source build should print `native null`.

## Run a Tier-1 preprocessing workflow

The repository includes a small column-standardization example using array construction, axis reductions, broadcasting, elementwise arithmetic, and conversion back to ordinary JavaScript values:

```bash
node examples/preprocess.mjs
```

The same workflow, reduced to its core, is:

```javascript
const { array, mean, std, subtract, divide, tolist } = require('./dist/index.js');

const samples = array([
  [120, 10, 0.20],
  [135, 12, 0.25],
  [150, 15, 0.30],
  [165, 17, 0.35],
], 'float64');

const centers = mean(samples, { axis: 0 });
const scales = std(samples, { axis: 0 });
const standardized = divide(subtract(samples, centers), scales);

console.log(tolist(standardized));
```

These operations are inside the intended Tier-1 families, but pre-alpha still means that only the precise cases marked `parity-tested` in [`compatibility.md`](compatibility.md) carry an evidence-backed NumPy compatibility claim. An exported name by itself is not a support guarantee.

## Move the workflow to a Node.js worker

Native ndarx calls are synchronous JavaScript calls. If preprocessing should not
block the calling Node.js thread, copy `preprocess-worker.mjs` and its adjacent
`preprocess-contract.mjs` helper into the same directory, then run the worker recipe:

```bash
node examples/preprocess-worker.mjs
```

It builds a bounded 4,096 x 8 JavaScript-owned `Float64Array` with varied,
non-collinear columns, clones it into an owned worker, copies it into ndarx,
standardizes columns, applies a matrix projection, and returns small copied results.
It slices the first row with `projected.getItem('0,:')` before calling
`toTypedArray`. The two returned Float64 projection values require a 16-byte
export regardless of the number of input rows. The recipe rejects missing,
non-finite, and constant-column input explicitly; it does not transfer native
array handles or turn Rust parallelism into a public asynchronous ndarray API.
For the precise accepted matmul/broadcast/layout combinations, see
[`alpha-limitations.md`](alpha-limitations.md#shapes-layouts-and-the-primary-workflow).

## Exercise the Node.js Wasm fallback

The Wasm adapter is a Node.js fallback, not a browser bundle. Build it alongside the TypeScript facade:

```bash
npm run build:wasm
npm run build:ts
```

Then force the loader to skip the native addon.

PowerShell:

```powershell
$env:NDARX_FORCE_WASM = '1'
node examples/preprocess.mjs
Remove-Item Env:NDARX_FORCE_WASM
```

POSIX shells:

```bash
NDARX_FORCE_WASM=1 node examples/preprocess.mjs
```

The example reports `wasm` and the selected Wasm flavor. Browsers, Deno, Bun, edge workers, GPU runtimes, and other non-Node environments are outside the `v0.1` contract.

## Verify the checkout

Use the clean, pinned command set in [`development.md`](development.md). The shortest useful local pass after the build is:

```bash
cargo fmt --all -- --check
cargo clippy --locked --workspace -- -D warnings
cargo test --locked -p ndarx-core
npm run test:ci
```

Use [`testing.md`](testing.md) for safety and fuzz checks, [`compatibility.md`](compatibility.md) for claim evidence, and [`architecture.md`](architecture.md) when deciding which implementation owns a behavior.

## Current limitations

- Public factories and array-producing operations return an exact supported proxy recognized by the non-constructible `NdArray` instance token. The native/Wasm receiver and its broad prototype remain private; `NdArrayLite` is quarantined to internal/legacy deep imports.
- The alpha dtype inventory is role-based. Float32/Float64 support the recorded arithmetic, reductions and statistics; Float32 matmul is limited to same-dtype dense rank-2 pairs. Comparisons, joining and dot retain their Float64-only roles. Other Boolean/integer capabilities remain individually recorded; the broader `v0.1` dtype target is not a root-wide promise.
- One logical array or newly allocated result is temporarily limited to 1 GiB. Shape-derived public allocations and JavaScript-number staging reject overflow and larger requests before reserving storage, but one operation may hold several bounded arrays at once.
- The broad generated compatibility matrix is an inventory, not a percentage of NumPy implemented.
- Package publication and production use remain blocked by the gates in [`ROADMAP.md`](../ROADMAP.md).
