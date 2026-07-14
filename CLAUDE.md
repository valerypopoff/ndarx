# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**ndarx** is a pre-alpha dense numerical array library for Node.js with familiar NumPy semantics. It is not currently a production-ready or complete NumPy replacement. Read these files before changing product behavior:

- `PRODUCT.md` — `v0.1` users, supported scope, non-goals, and alpha gates.
- `ROADMAP.md` — current alpha-to-beta execution plan, dependencies, and release gates.
- `plan.md` — recovery audit and detailed rationale.
- `docs/getting-started.md` — runnable pre-alpha source-checkout workflow.
- `docs/architecture.md` — current semantic paths and owning implementation seams.
- `docs/development.md` — pinned toolchain, clean build, and CI-equivalent verification commands.
- `docs/testing.md` — safety, sanitizer, Miri, and fuzz verification.
- `docs/compatibility.md` — evidence-backed compatibility policy and Tier-1 manifest.
- `docs/releasing.md` — deterministic package assembly and explicit release procedure.
- `docs/validation-dependency-map.md` — compatibility evidence and generated-inventory ownership.
- `docs/documentation.md` — long-form implementation manual and historical detail.

Contributor policy is in `CONTRIBUTING.md`; private vulnerability reporting is in `SECURITY.md`; user-visible recovery changes are recorded in `CHANGELOG.md`.

When these documents conflict, `PRODUCT.md` and `ROADMAP.md` describe the current direction.

The runtime has more than three semantic paths:

1. **`crates/core/`** — Rust ndarray engine shared by native and Wasm adapters.
2. **`src/lib.rs`** — napi-rs native binding layer.
3. **`crates/wasm/`** — Node-targeted wasm-bindgen adapter.
4. **`js/ndarray-lite.ts`** — quarantined JavaScript/Float64Array implementation retained for internal experiments and legacy deep imports; the public facade must not return it.
5. **`js/p2-core.ts` and related TypeScript** — long-tail implementations, fallbacks, I/O, and experimental compatibility surfaces.

The public TypeScript layer dispatches between these paths, but public
array-producing calls materialize active-backend arrays rather than exposing a
size threshold. Do not assume that Rust owns every experimental operation.
Backend selection must not change Tier-1 public semantics or concrete array
identity; closing remaining native/Wasm adapter gaps is active roadmap work.

The root `index.js` / `index.d.ts` are **auto-generated** by napi-rs for platform detection — do not edit them by hand.

## Build Commands

```bash
# Native addon (Rust → .node binary)
npm run build:rs          # release build (slow compile, fast runtime)
npm run build:rs:debug    # debug build (fast compile)

# TypeScript → JavaScript (js/ → dist/)
npm run build:ts

# Both at once
npm run build

# WebAssembly (optional, only when working on Wasm tier)
npm run build:wasm        # outputs to wasm-dist/
npm run build:all         # native + wasm + TS
```

## Test Commands

```bash
# JS/TS tests (vitest)
npm test                  # watch mode
npm run test:ci           # CI mode (single run, all suites)

# Individual test files / patterns
npx vitest run tests/spec/reductions.test.ts
npx vitest run -t "sumAll"  # filter by test name

# Specific suites
npm run test:gold         # NumPy gold comparison (tests/gold/)
npm run test:crossval     # cross-validation suite (tests/crossval/)

# Rust unit tests
npm run test:rust         # cargo test -p ndarx-core
cargo test -p ndarx-core -- reduction  # filter by name

# Generate gold/crossval fixtures (requires Python + NumPy 2.2.6)
npm run test:gold:generate
python tests/crossval/generate_crossval.py
```

## Lint / Format

```bash
npm run lint              # cargo clippy --workspace -- -D warnings
npm run lint:fmt          # cargo fmt --all -- --check
cargo fmt --all           # auto-format Rust
```

## Benchmarks

```bash
npm run bench             # one-shot first-party benchmark inventory
npm run bench:install     # install isolated legacy comparison dependencies
npm run bench:comparisons # one-shot third-party comparison suite
node --expose-gc benchmarks/memory-check.mjs   # memory scenario checks
```

Always run Vitest benchmarks in one-shot mode. Prefer `npm run bench` or the existing per-suite scripts. For an ad hoc command use `npx vitest bench --run <path>`; do not run plain `vitest bench` unless watch mode was explicitly requested.

> **Important:** Do NOT compile `.bench.ts` files to `.bench.js` in `benchmarks/`. Vitest imports the `.ts` files directly; pre-compiled CJS artifacts cause `Vitest cannot be imported in a CommonJS module` errors.

## Architecture Details

### Rust layer (`crates/core/src/`)

Key modules:
- `ndarray.rs` — dtype-erased `NdArray`: shape, checked byte strides, offset, flags, and `Arc<SharedBuffer>` storage guarded by `Mutex<Vec<u8>>`
- `ufunc.rs` — elementwise binary/unary ops (dispatched by dtype at the napi layer)
- `reduce.rs` — reductions: `sumAll`, `sumAxis`, `meanAll`, etc. (rayon parallel by default)
- `blas.rs` — `dot` / `matmul` via `matrixmultiply` crate
- `broadcast.rs` — NumPy broadcasting rules
- `dtype.rs` — `DType` enum covering Bool, Int8–64, Uint8–64, Float16/32/64, Complex64/128
- `indexing.rs` — index parsing (including fancy indexing, boolean masks, slices)

The `DType` enum contains more labels than the `v0.1` support contract. Tier-1 is currently limited to `bool`, 8/16/32-bit signed and unsigned integers, `float32`, and `float64`. Treat `float16`, `int64`, `uint64`, and complex behavior as experimental until their scalar, promotion, arithmetic, and round-trip contracts have direct evidence. In particular, the JavaScript `number` path cannot exactly represent every 64-bit integer and the current complex codec is not a complete complex arithmetic model.

### napi-rs binding (`src/lib.rs`)

Wraps `CoreNdArray` and exports `NdArray` to JS. The TypeScript loader freezes
and caches immutable metadata snapshots (`shape`, `strides`, dtype, rank, size,
and byte size) so callers cannot mutate adapter metadata and repeated reads do
not repeatedly cross the FFI boundary.

### TypeScript layer (`js/`)

- `loader.ts` — tries to `require` the native `.node` binary and can fall back to a **Node.js-targeted** Wasm build
- `api.ts` — free functions with NumPy-like signatures (`sum(a, { axis: 0, keepdims: true })`)
- `ndarray-lite.ts` — quarantined internal small-float64 implementation; never add a public size-dependent return path
- `p2-core.ts` — broad experimental JavaScript compatibility implementation; an export here is not automatically supported
- `ndarray.ts` — instance method wrappers on top of the napi-rs NdArray class
- `dtypes.ts` — `DType` string literals, `isDType()`, `isIntegerLike()`, dtype promotion tables

Supported-contract test and benchmark code should import the facade from
`js/index.js` (Vitest resolves the TypeScript source). Suites or benchmarks that
exercise long-tail exports, raw prototype methods, or broadcasting outside the
recorded alpha cells must import `js/experimental.js` explicitly; do not widen
the root to preserve an old benchmark. `vitest.config.ts` also aliases legacy
exact `../../index.js` test imports to that facade in both native and forced-Wasm
modes. Import the raw root loader only in loader/package contract tests. The
standalone `memory-check.mjs` must use `pathToFileURL` when it intentionally
loads a filesystem entry point on Windows.

### Test infrastructure

| Suite | Location | Framework |
|-------|----------|-----------|
| JS spec | `tests/spec/*.test.ts` | vitest |
| Gold (NumPy fixture) | `tests/gold/gold.test.ts` | vitest |
| Cross-validation | `tests/crossval/crossval.test.ts` | vitest |
| Rust unit | `crates/core/src/*.rs` | cargo test |

Gold fixtures are binary `.npy` files read by `tests/harness/npy-reader.ts`. Tolerance: `rtol=1e-7`, `atol=1e-14` for floats; exact match for integers/booleans.

## Workspace Layout

```
crates/core/   Pure Rust engine (ndarx-core crate)
crates/wasm/   Node.js WebAssembly fallback bindings (wasm-bindgen)
src/           napi-rs Node.js binding (ndarx-node crate, compiles to .node)
js/            TypeScript API layer
dist/          Compiled TS output (gitignored, generated by build:ts)
tests/
  spec/        JS spec tests
  gold/        NumPy gold fixtures + generator
  crossval/    Cross-validation fixtures + generator
  harness/     npy-reader utility
benchmarks/    vitest bench files + memory-check.mjs
npm/           Per-platform npm package stubs (for distribution)
wasm-dist/     wasm-pack output (gitignored)
index.js       Auto-generated napi-rs platform loader (do not edit)
index.d.ts     Auto-generated type declarations (do not edit)
```

## Key Constraints

- **Node.js 22.x and 24.x** are the only current target runtime majors. Root and platform manifests enforce `>=22 <23 || >=24 <25`, deliberately excluding Node 23 and later untested majors; do not widen that range without matching CI, retained-package, and runtime-floor evidence. Browser and non-Node JavaScript runtimes are outside the `v0.1` contract.
- A logical array or newly allocated result is temporarily capped at **1 GiB**. Use the checked helpers in `crates/core/src/shape.rs`; never reintroduce unchecked shape products, strides, byte sizes, or offsets.
- The checked-in cross-validation oracle is pinned to **NumPy 2.2.6**. Do not regenerate fixtures under a different version without an explicit compatibility decision and matching documentation update.
- The generated compatibility matrix is an API inventory, not a parity percentage. Only behavior with direct mapped evidence may be called NumPy-compatible.
- Update the owning developer documentation whenever code changes runtime behavior, public support, storage invariants, build steps, or validation evidence.
- **`cargo clippy` is set to deny warnings** (`-D warnings`). All lint errors are build errors.
- **`#[deny(clippy::unwrap_used)]`** is active — never use `.unwrap()` in Rust source; use `?` or explicit error handling.
- The `parallel` feature (rayon) is enabled by default in `ndarx-core`. Disable with `--no-default-features` if testing single-threaded behavior.
- After adding new exports in `src/lib.rs`, run `build:rs` and `build:ts` — `index.js`/`index.d.ts` regenerate automatically.
- `sumAxis`, `meanAxis`, etc. are **methods** on `NdArray` instances, not standalone exports. Free function wrappers live in `js/api.ts`.
