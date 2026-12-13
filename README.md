# ndarx

> Dense CPU numerical arrays for Node.js, with familiar NumPy semantics and no Python runtime.

`ndarx` is an `0.1.0-alpha.1` source candidate numerical array library with TypeScript, Rust, napi-rs, and a Node-targeted WebAssembly fallback. Its narrow root API is mechanically separated from a broad experimental entry point and backed by native, Wasm, and NumPy fixtures, but this working tree is not yet a hosted immutable alpha candidate, a production-ready package, or a published NumPy replacement.

## Status

**Source-checkout development only. Do not use ndarx in production yet.**

The [numerical repair](https://github.com/valerypopoff/ndarx/blob/main/docs/developer-preview.md#numerical-repair-2026-12-12)
passed local checks for constant variance, represented column variation and
nested batch submissions. Reduction accuracy still depends on layout and
input scale. Both examples shift large offsets before normalization.
Release qualification remains open.

The implementation now includes a contract-locked root API, explicit numeric
error semantics, deterministic release archives, a temporary-registry install
rehearsal, and an evidence-backed Tier-1 manifest. After the complete local
verification passes and the change is fixed to an immutable candidate SHA, the
remaining release gates require exact-source and hosted evidence:

1. run the exact candidate through hosted CI, Miri, sanitizers, fuzzing, and
   the complete retained release-matrix rehearsal;
2. verify standalone numerical applications and two blind AI integration
   tasks against the retained archives using independent reference results;
3. configure and protect the one-time npm bootstrap authority and subsequent
   OIDC trusted publishers; and
4. promote the retained candidate and post-verify a real publication of
   <!-- ndarx-claim: planned-alpha-version -->`0.1.0-alpha.1`<!-- /ndarx-claim -->.

The generated compatibility matrix is a useful inventory of API analogues. It is not a statement that ndarx implements a percentage of NumPy with semantic parity. An API becomes supported only after its documented argument, dtype, layout, error, and backend behavior has direct evidence.

See [PRODUCT.md](https://github.com/valerypopoff/ndarx/blob/main/PRODUCT.md) for the `v0.1` product contract, [ROADMAP.md](https://github.com/valerypopoff/ndarx/blob/main/ROADMAP.md) for current execution status, and [plan.md](https://github.com/valerypopoff/ndarx/blob/main/plan.md) for the current implementation queue. The [competitive product plan](https://github.com/valerypopoff/ndarx/blob/main/docs/competitive-improvement-plan.md)
sets the next Windows-first improvements; the historical recovery audit is
preserved in [plan-history.md](https://github.com/valerypopoff/ndarx/blob/main/plan-history.md).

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
- **Core operations:** construction, shapes and views, indexing, bounded broadcasting, arithmetic, comparisons, reductions, common statistics, stacking, `dot`, and `matmul`. The alpha workflow includes copy-based JavaScript interchange and an owned Node.js worker recipe; see [the getting-started guide](https://github.com/valerypopoff/ndarx/blob/main/docs/getting-started.md).
- **Final `v0.1` dtype target:** `bool`, `int8`, `int16`, `int32`, `uint8`, `uint16`, `uint32`, `float32`, and `float64`. The first alpha is intentionally narrower and supports only the dtype roles backed by its manifest.
- **NumPy reference:** checked-in cross-validation fixtures generated with NumPy <!-- ndarx-claim: numpy-oracle-version -->2.2.6<!-- /ndarx-claim -->.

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
Backend selection must not change Tier-1 behavior; behavior beyond the exact
evidence recorded in the Tier-1 manifest remains unsupported alpha-candidate work.

## Environment support

| Environment | Current contract |
|---|---|
| Node.js <!-- ndarx-claim: node-target-majors -->22.x or 24.x<!-- /ndarx-claim --> | Only target runtime majors; package metadata marks Node 23, 25, and later majors unsupported (npm warns by default and rejects when `engine-strict` is enabled) |
| Windows, Linux, macOS native builds | Seven explicit targets and narrow OS/libc floors; prebuilt npm packages are not released yet |
| Node.js Wasm | Development fallback built from source with `wasm-pack` |
| Browsers and non-Node JS runtimes | Unsupported |

The platform package manifests under `npm/` describe the intended release matrix, not currently available prebuilt packages. See [docs/runtime-support.md](https://github.com/valerypopoff/ndarx/blob/main/docs/runtime-support.md) for the exact Node, OS, architecture, glibc, and musl boundaries.

## Development checkout

### Prerequisites

- Node.js 22.x or 24.x and npm
- Rust toolchain
- Python with NumPy 2.2.6 for reference fixtures; canonical comparison reports
  additionally use the pinned `threadpoolctl` dependency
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
Cross-library comparisons use a separate legacy dependency lockfile; see [docs/benchmarking.md](https://github.com/valerypopoff/ndarx/blob/main/docs/benchmarking.md) before installing or running them. The staged optimization work is tracked in [docs/performance-catch-up-plan.md](https://github.com/valerypopoff/ndarx/blob/main/docs/performance-catch-up-plan.md). No performance baseline is currently enforced in main CI.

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

Start with [docs/getting-started.md](https://github.com/valerypopoff/ndarx/blob/main/docs/getting-started.md) for a runnable source-checkout workflow and [docs/architecture.md](https://github.com/valerypopoff/ndarx/blob/main/docs/architecture.md) to find the owning implementation seam. Contributors should also read [CONTRIBUTING.md](https://github.com/valerypopoff/ndarx/blob/main/CONTRIBUTING.md), [docs/development.md](https://github.com/valerypopoff/ndarx/blob/main/docs/development.md), and [docs/compatibility.md](https://github.com/valerypopoff/ndarx/blob/main/docs/compatibility.md). [CLAUDE.md](https://github.com/valerypopoff/ndarx/blob/main/CLAUDE.md) provides concise agent orientation. The long-form manual in [docs/documentation.md](https://github.com/valerypopoff/ndarx/blob/main/docs/documentation.md) remains historical reference; when it conflicts with the focused canonical documents, `PRODUCT.md` and `ROADMAP.md` take precedence.

## License

ndarx is available under the [MIT License](LICENSE). Package verification checks that the license is present in distributable artifacts.
