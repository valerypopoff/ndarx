# Alpha limitations

This page is the concise boundary for the planned `0.1.0-alpha.N` line. Until an alpha is actually published, the repository remains a source-checkout candidate and `npm install ndarx@next` is not an active installation promise.

## Supported entry point

`ndarx` exposes only the machine-checked API in [`api-reference.md`](api-reference.md). `ndarx/experimental` contains the broad prototype and can change or disappear without the supported deprecation process.

An implementation existing under the experimental entry point does not establish NumPy parity. The exact supported arguments, dtypes, layouts, errors, and backends are recorded in [`tier1-compatibility.json`](tier1-compatibility.json).

## Dtypes

Alpha dtype support is role- and operation-specific:

- `float64` owns the complete preprocessing, joining, reduction, and matrix workflow;
- `bool` is supported for construction, masks, predicates, and comparison results where recorded;
- `int32`, `uint8`, `uint32`, and `float32` have only the explicitly recorded construction, conversion, or numeric roles; and
- `int8`, `int16`, `int64`, `uint16`, `uint64`, `float16`, `complex64`, and `complex128` remain experimental.

The Rust core and `ndarx/experimental` integer arithmetic paths use fixed-width modular semantics, classify only safe JavaScript integers as weak integer scalars, and reject integer-valued reduction scalars that cannot be represented exactly as JavaScript numbers. Typed ndarray reductions preserve their declared integer storage; explicitly floating results and mean/nanmean use normal `float64` conversion after checked exact accumulation. Those rules prevent silent wrong results in the implementation, but they are not a stable-root arithmetic or reduction promise: the alpha root rejects integer dtype roles that its operation record does not explicitly support. BigInt-backed 64-bit scalar and round-trip semantics are deferred.

## Runtime and platform

- Node.js <!-- ndarx-claim: node-target-majors -->22.x or 24.x<!-- /ndarx-claim --> are the only alpha runtime majors. The `engines` range marks Node 23, Node 25, and later majors unsupported; npm warns by default and rejects them only when `engine-strict` is enabled.
- Native napi-rs packages are primary; Node-targeted Wasm is the fallback.
- Browsers, Deno, Bun, edge workers, GPU runtimes, Windows arm64, and mobile platforms are unsupported.
- The candidate floors are glibc 2.36 (Debian 12), musl 1.2.6 (Alpine 3.24), macOS 15, and Windows 11 24H2/Windows Server 2025, as owned by [`runtime-support.md`](runtime-support.md). They become release claims only after the retained archive and canary gates pass.

Use `showRuntime()` in a bug report. It reports the package version, backend, Wasm flavor, platform target, build identity, and a sanitized fallback category without exposing native loader paths.

## Memory and interop

- TypedArray and Buffer interchange is copy-based. It does not expose or alias Rust or Wasm storage.
- The temporary per-array limit is 1 GiB. A multi-array operation can require several inputs, snapshots, output buffers, and dependency workspaces; the per-array limit is not a process-memory guarantee.
- Views can share storage. Broadcast views are read-only. Use `sharesMemory()` when aliasing affects correctness.
- Raw storage addresses, memory mapping, genuine DLPack, the Python Array API protocol, Arrow, and `.npy`/`.npz` are not supported alpha interchange contracts.

## Shapes, layouts, and the primary workflow

The stable root favors explicit, small contracts over NumPy's full shape and
layout surface. The table describes accepted alpha inputs; it is not a list of
future automatic conversions.

| Operation | Accepted alpha contract | Rejected or requires an explicit copy |
| --- | --- | --- |
| `matmul` | Float64 C-contiguous 1-D/2-D pairs, or two rank-3 `[B,M,K] @ [B,K,N]` arrays with equal `B`; empty batch and empty-contraction dimensions follow the checked fixture cases. | Unequal/singleton-broadcast batches, mixed 2-D/3-D calls, ranks above 3, mismatched `K`, non-Float64 inputs, and strided views. |
| Arithmetic | `add`, `subtract`, `multiply`, `divide`, and `power` accept a Float64 array plus one JavaScript number in either order, and accept equal-shape/recorded-broadcast Float64 arrays in C, F, or other strided layouts. The five documented unary operations also accept those Float64 layouts. | Two JavaScript scalars, non-Float64 arrays, general NumPy broadcasting, and ufunc keywords such as `out`, `where`, and `casting`. A zero-stride broadcast view is only accepted where the individual operation's manifest record says so. |
| Joining | `concatenate` accepts one or more rank-1 through rank-3 Float64 arrays and positive/negative axes; `stack` accepts same-shaped rank-0 through rank-2 Float64 arrays and an insertion axis; `vstack`/`hstack` accept one or more Float64 inputs with NumPy-like scalar/vector promotion. C, F, and strided views are supported. | Dtype promotion, `out`, concatenate's omitted-axis flattening shorthand, `stack` inputs above rank 2, and incompatible promoted dimensions. `hstack` rejects mixing scalar/vector inputs with rank-2/rank-3 inputs. |
| Conversion | `toTypedArray` and `toBuffer` make JavaScript-owned copies; `tolist` accepts C-contiguous Float64 arrays through rank 3. | Native/Wasm storage aliasing, raw pointers, and using a strided view where a C-contiguous conversion is required. |

For example, make a view explicit before a C-layout-only operation:

```js
const projected = matmul(observations, weights);
const serializableTranspose = projected.T.copy();
console.log(tolist(serializableTranspose));
```

The worker recipe in [`preprocess-worker.mjs`](../examples/preprocess-worker.mjs)
imports its adjacent, side-effect-free
[`preprocess-contract.mjs`](../examples/preprocess-contract.mjs), so copy both
files into the same consumer directory. It copies a JavaScript `Float64Array`
into ndarx, rejects missing/non-finite input and constant columns at the recipe
boundary, requires a positive row count whose fixed eight-column shape has a
safe JavaScript length, standardizes the data, projects it, and copies small
results back. It also terminates the worker it owns if input cloning,
computation, cancellation, or worker startup fails.
Native Rust work is synchronous on the calling JavaScript thread; use the
recipe's owned worker when that blocking boundary matters. Rust parallelism does
not create an asynchronous JavaScript API.

## Numerical and compatibility limits

- Floating-point results use documented tolerances; bit-for-bit equality across native, Wasm flavors, BLAS implementations, and parallel reductions is not promised.
- Complete NumPy coverage is not an alpha goal. Only the manifest-backed surface is supported.
- Complex arithmetic, FFT breadth, broad statistics, random generators, file formats, and domain-specific helpers remain experimental.
- Performance evidence is intended to catch catastrophic regressions. Alpha does not promise that ndarx is faster than NumPy or another JavaScript library.

## Release maturity

Alpha publication remains blocked until hosted CI and detector evidence, exact retained-archive installation, two independent canary reports, npm authority configuration, and the release checklist are complete. A local green test run must not be described as satisfying those external gates.
