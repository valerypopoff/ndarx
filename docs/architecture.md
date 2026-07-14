# Architecture and ownership

This document explains the current checkout, including the seams that own behavior. It describes a pre-alpha implementation, not a finished public architecture. [`PRODUCT.md`](../PRODUCT.md) owns product scope; [`ROADMAP.md`](../ROADMAP.md) records which consolidation work remains.

## System shape

The package entry point is a TypeScript facade over several implementations:

```text
consumer
   |
   v
js/index.ts -- public exports
   |
   +-- js/api.ts, js/ufunc.ts, js/loader.ts -- normalization and dispatch
           |
           +-- native binding ------> src/lib.rs ------+
           +-- Node Wasm binding ---> crates/wasm/ ----+--> crates/core/
           +-- experimental names --> js/p2*.ts and domain modules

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

`js/index.ts` is the public export inventory, not an implementation path by itself. `js/api.ts`, `js/ufunc.ts`, and `js/loader.ts` normalize calls and select among the paths above.

## Request flow

### Loading a backend

1. `js/loader.ts` asks the generated root `index.js` loader for the current platform's native addon.
2. The generated loader maps the runtime platform to one exact optional platform package or a same-directory development binary.
3. If native loading fails, `js/loader.ts` probes the built Node Wasm artifacts in the order defined by `js/loader-strategy.ts`.
4. `NDARX_FORCE_WASM=1` skips native loading and is used for forced-Wasm tests.
5. The public `tier` and `wasmTierFlavor` diagnostics report the selected binding.

The owning release target list is `scripts/package-contract.mjs`. Loader generation, optional dependencies, platform manifests, artifact assembly, and publication must derive from that contract rather than growing separate target lists.

### Creating and operating on an array

1. `js/api.ts` validates nested JavaScript input, infers a shape, and normalizes a requested dtype.
2. `js/dispatch-policy.ts` currently disables every Lite result threshold. Scalar, empty, small, threshold-boundary, and dtype-specific factories all construct the active backend class.
3. `js/ufunc.ts` owns public elementwise options such as `out` handling and promotes deep-imported Lite operands when a backend kernel is needed. JavaScript fallback computations also materialize their results through the active backend.
4. Native calls cross `src/lib.rs`; forced-Wasm calls cross `crates/wasm/src/lib.rs`. Both delegate supported kernels to `crates/core/`.
5. Some names exported through `js/p2.ts` stay in JavaScript or use a mixture of JavaScript orchestration and lower-level kernels.

The native and Wasm adapters both expose `transposeAxes`, `swapAxes`, `moveAxis`, and `broadcastTo` as thin core delegations. The core therefore owns their shared-storage behavior and the read-only flag on broadcast views; adapters only validate JavaScript arguments and translate errors.

The correctness-first Phase 5 posture is that dispatch thresholds cannot change the class, metadata mutability, storage exposure, or bounds behavior a caller observes. The exported `NdArray` value is the constructor for the selected backend, and every supported public result is an instance of it. Native and Wasm still have separate constructors and incomplete method parity, so the backend-independent facade is not yet fully consolidated.

Vitest resolves exact public-suite imports of `../../index.js` to `js/index.ts` in both native and forced-Wasm modes. This prevents source tests from bypassing the facade through the generated development loader. `js/loader.ts` still uses that generated loader internally as the raw native adapter boundary. Tests that intentionally inspect a raw adapter must opt into that boundary explicitly rather than using the public-suite import path.

## Ownership map

Start an investigation at the row that matches the behavior. The listed seam is where a change should normally begin, although adapters and evidence often need corresponding updates.

| Concern | Owning seam | Required companions |
|---|---|---|
| Product scope, supported runtime, Tier-1 definition | `PRODUCT.md` | `ROADMAP.md`, README, compatibility manifest |
| Public export name and TypeScript surface | `js/index.ts`, `js/ndarray.ts`, `js/typing.ts` | facade tests and generated declarations |
| Constructor and reduction signatures | `js/api.ts` | core/adapter behavior and spec tests |
| Elementwise dispatch, promotion, and `out` | `js/ufunc.ts` | `js/dtypes.ts`, Rust dtype rules, native/Wasm differential tests |
| Small-array quarantine and future selection thresholds | `js/dispatch-policy.ts` | `js/ndarray-lite.ts`, public identity/mutability/bounds tests, native/Wasm facade tests |
| Native backend loading and fallback order | `js/loader.ts`, `js/loader-strategy.ts` | generated root loader and packed-consumer tests |
| Native JavaScript conversion and exposed methods | `src/lib.rs` | Rust core contract and native API tests |
| Wasm conversion and exposed methods | `crates/wasm/src/lib.rs` | Rust core contract and forced-Wasm tests |
| Array metadata, views, indexing, and shared storage | `crates/core/src/ndarray.rs` | [`storage-invariants.md`](storage-invariants.md) and focused safety tests |
| Dtype representation and scalar encoding | `crates/core/src/dtype.rs`, `crates/core/src/codec.rs` | `js/dtypes.ts`, promotion tests, compatibility evidence |
| Broadcasting | `crates/core/src/broadcast.rs` | ufunc/indexing callers and native/Wasm tests |
| Kernels and reductions | matching module under `crates/core/src/` | both adapters, facade dispatch, direct evidence |
| Experimental long-tail behavior | matching `js/p2*.ts` or domain module | explicit experimental status; do not silently promote it to Tier-1 |
| Compatibility status | `docs/tier1-compatibility.json` | validator, direct tests/fixtures, [`compatibility.md`](compatibility.md) |
| Package platforms and artifacts | `scripts/package-contract.mjs` | platform manifests, loader, release workflow, [`releasing.md`](releasing.md) |
| Build and CI commands | `rust-toolchain.toml`, lockfiles, package scripts | [`development.md`](development.md) and workflows |

## Core array and storage model

The Rust core represents dtype-erased dense arrays as byte storage plus dtype, shape, stride, offset, and layout metadata. Reshape, transpose, slicing, and broadcasting can create views rather than copies. Multiple arrays may therefore refer to the same storage with different metadata.

The authoritative safety rules are in [`storage-invariants.md`](storage-invariants.md). In particular, JavaScript typed-array inputs cross an ownership boundary by copying, views share managed Rust storage, and no long-lived raw JavaScript view of native storage is part of the supported contract. Changes to pooling, mutation, view lifetimes, or raw exposure must update that document and its focused tests.

Shape products, byte sizes, offsets, and stride calculations are security and correctness boundaries, not ordinary convenience arithmetic. New constructors and view operations must use the core's checked validation path and add hostile-shape coverage.

## Semantic ownership and parity

The target architecture is simple: the Rust core defines each Tier-1 operation once, adapters translate values and errors, and TypeScript supplies a backend-independent facade. The current architecture has exceptions:

- `NdArrayLite` remains a directly testable internal implementation but is quarantined from public results; public conversions and view helpers promote deep-imported Lite inputs at the facade boundary;
- `js/p2*.ts` contains broad JavaScript implementations and analogues;
- native and Wasm adapters expose different-sized surfaces; and
- the facade temporarily supplies correctness fallbacks for missing Wasm `*Into` kernels and Wasm `exp`/`log`, and copies Wasm list operands before owned-array conversion so concatenate/stack calls do not consume caller objects.

Do not resolve those differences by documenting them as permanent public behavior. Phase 5 still needs the remaining adapter method parity, especially the in-place arithmetic methods, before the full `INdArray` surface is genuinely backend-independent. Until then, compatibility evidence must name the backends and cases actually tested.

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
- [`documentation.md`](documentation.md) is a large historical manual. It remains useful for discovery but does not outrank the focused canonical documents.
- [`changes.md`](../changes.md) is historical work-log material. [`CHANGELOG.md`](../CHANGELOG.md) records user-facing release history from the recovery milestone onward.
