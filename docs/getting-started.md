# Getting started from a source checkout

ndarx is currently a pre-alpha, source-checkout project. It is not published as a supported npm package and is not ready for production use. This guide exercises the narrow Tier-1 direction described in [`PRODUCT.md`](../PRODUCT.md): dense numerical arrays for Node.js using the primary native addon, with a Node-targeted Wasm fallback.

## Prerequisites

- Node.js 22 or newer and npm.
- rustup. The committed `rust-toolchain.toml` selects Rust 1.95.0, including the required formatter and linter components.
- A native build toolchain for your platform. napi-rs documents the platform prerequisites when a compiler or linker is missing.
- `wasm-pack` only if you want to build and exercise the Node.js Wasm fallback.

Python is not required for ordinary development. It is used only when regenerating the checked-in NumPy 2.2.6 reference fixtures.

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

- Public factories and array-producing operations return the selected native or Wasm `NdArray` class regardless of size. `NdArrayLite` is quarantined to internal/legacy deep imports; native/Wasm behavior outside the evidence-backed Tier-1 cases is still being aligned.
- Tier-1 dtypes are `bool`, signed and unsigned 8/16/32-bit integers, `float32`, and `float64`. Other dtype labels are experimental or unsupported.
- One logical array or newly allocated result is temporarily limited to 1 GiB. Shape-derived public allocations and JavaScript-number staging reject overflow and larger requests before reserving storage, but one operation may hold several bounded arrays at once.
- The broad generated compatibility matrix is an inventory, not a percentage of NumPy implemented.
- Package publication and production use remain blocked by the gates in [`ROADMAP.md`](../ROADMAP.md).
