# ndarx

> Dense CPU numerical arrays for Node.js, with familiar NumPy semantics and no Python runtime.

`ndarx` is a pre-alpha numerical array library built with TypeScript, Rust, napi-rs, and a Node-targeted WebAssembly fallback. The repository contains a broad experimental API and substantial native, Wasm, and NumPy-backed tests, but it is not yet a production-ready or published NumPy replacement.

## Status

**Source-checkout development only. Do not use ndarx in production yet.**

The recovery work has established a sound byte-storage model, reproducible
tooling, deterministic package assembly, and an evidence-backed Tier-1
manifest. The remaining pre-alpha priorities are:

1. complete native/Wasm adapter parity for Tier-1 operations;
2. broaden overflow, aliasing, and differential conformance evidence;
3. simplify the experimental long-tail JavaScript surface and its types;
4. prove release artifacts in tagged CI on every target; and
5. establish comparable performance baselines and canary-user evidence.

The generated compatibility matrix is a useful inventory of API analogues. It is not a statement that ndarx implements a percentage of NumPy with semantic parity. An API becomes supported only after its documented argument, dtype, layout, error, and backend behavior has direct evidence.

See [PRODUCT.md](PRODUCT.md) for the `v0.1` product contract, [ROADMAP.md](ROADMAP.md) for current execution status, and [plan.md](plan.md) for the recovery audit and detailed rationale.

## Intended `v0.1` scope

The first dependable release is intentionally narrower than the API currently exported by the prototype.

- **Primary user:** Node.js backend developers doing numerical or data preprocessing.
- **Core operations:** construction, shapes and views, indexing, broadcasting, arithmetic, comparisons, reductions, common statistics, stacking, `dot`, and `matmul`.
- **Tier-1 dtypes:** `bool`, `int8`, `int16`, `int32`, `uint8`, `uint16`, `uint32`, `float32`, and `float64`.
- **NumPy reference:** checked-in cross-validation fixtures generated with NumPy 2.2.6.

Complex arithmetic, exact `int64`/`uint64` JavaScript scalar round-tripping, structured/object/string/datetime dtypes, masked arrays, memory mapping, genuine DLPack, the Python Array API namespace, and browser support are not part of the initial support contract. Some similarly named prototype exports exist today; treat them as experimental unless the compatibility documentation links them to direct parity evidence.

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
Backend selection still must not change Tier-1 behavior; adapter parity beyond
the evidence recorded in the Tier-1 manifest remains pre-alpha work.

## Environment support

| Environment | Current contract |
|---|---|
| Node.js 22+ | Target runtime; current Node 22 and 24 LTS releases are the declared CI matrix |
| Windows, Linux, macOS native builds | Source builds are development targets; prebuilt npm packages are not released yet |
| Node.js Wasm | Development fallback built from source with `wasm-pack` |
| Browsers and non-Node JS runtimes | Unsupported |

The platform package manifests under `npm/` describe the intended release matrix, not currently available prebuilt packages.

## Development checkout

### Prerequisites

- Node.js 22 or newer and npm
- Rust toolchain
- Python with NumPy 2.2.6 only when regenerating reference fixtures
- `wasm-pack` only when building the Node.js Wasm fallback

### Build and test

```bash
npm ci

# Fast local native build plus TypeScript
npm run build:debug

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
```

Run benchmarks in one-shot mode through the existing scripts:

```bash
npm run bench
npm run bench:elementwise
```

Use `npm run bench:watch` only when watch mode is explicitly wanted.
Cross-library comparisons use a separate legacy dependency lockfile; see [docs/benchmarking.md](docs/benchmarking.md) before installing or running them. No performance baseline is currently enforced in main CI.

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

Start with [docs/getting-started.md](docs/getting-started.md) for a runnable source-checkout workflow and [docs/architecture.md](docs/architecture.md) to find the owning implementation seam. Contributors should also read [CONTRIBUTING.md](CONTRIBUTING.md), [docs/development.md](docs/development.md), and [docs/compatibility.md](docs/compatibility.md). [CLAUDE.md](CLAUDE.md) provides concise agent orientation. The long-form manual in [docs/documentation.md](docs/documentation.md) remains historical reference; when it conflicts with the focused canonical documents, `PRODUCT.md` and `ROADMAP.md` take precedence.

## License

ndarx is available under the [MIT License](LICENSE). Package verification checks that the license is present in distributable artifacts.
