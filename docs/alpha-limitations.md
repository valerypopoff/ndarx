# Alpha limitations

For the current candidate see [beta support](beta.md). This historical page is the concise boundary for the planned `0.1.0-alpha.N` line. Until an alpha is actually published, the repository remains a source-checkout candidate and `npm install ndarx@next` is not an active installation promise.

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

- Node.js <!-- ndarx-claim: node-target-majors -->22.x or 24.x or 26.x<!-- /ndarx-claim --> are the only alpha runtime majors. The `engines` range marks Node 23, Node 25 and 27+ majors unsupported; npm warns by default and rejects them only when `engine-strict` is enabled.
- Native napi-rs packages are primary. Node-targeted Wasm covers
  [bounded workloads](runtime-support.md#node-targeted-wasm). Repeated large
  jobs require native. Ordinary million-row telemetry stress exceeded 1 GiB
  under Wasm. Application limits do not cap arbitrary library calls.
- Browsers, Deno, Bun, edge workers, GPU runtimes, Windows arm64, and mobile platforms are unsupported.
- The candidate floors are glibc 2.36 (Debian 12), musl 1.2.6 (Alpine 3.24), macOS 15, and Windows 11 24H2/Windows Server 2025, as owned by [`runtime-support.md`](runtime-support.md). They become release claims only after the retained archive and application gates pass.

Use `showRuntime()` in a bug report. It reports the package version, backend, Wasm flavor, platform target, build identity, and a sanitized fallback category without exposing native loader paths.

## Memory and interop

Float32 now has owned `fromFloat32Array`/`toTypedArray` interchange and the
audited T/reshape/slice/broadcast/copy/flatten/ascontiguous/list roles. It also
includes same-dtype arithmetic, nine reductions, std/variance and dense rank-2
Float32 matmul with f32 results/accumulation. Float32 also supports
comparisons, `where` and `booleanMask`. Mixed array dtypes, Float32 index
reductions, joining and dot remain excluded. Native Float32 export and
eligible unique, aligned Wasm exports avoid an input-sized Rust temporary.
All exports are independent copies.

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
| `matmul` | Same-dtype Float32/Float64 dense C/F-contiguous rank-2 pairs including transpose/offset views. Float64 additionally supports C-contiguous vector pairs and equal-batch rank-3 pairs. Empty dimensions follow checked fixtures. | Mixed dtypes, Float32 vector/batch calls, unequal/singleton-broadcast batches, mixed 2-D/3-D calls, ranks above 3, mismatched `K`, non-dense rank-2 views and non-C Float64 vector/batch inputs. |
| Nonfinite values | `isinf`, `isposinf`, `isneginf` and `nanToNum` on Float32/Float64, including both scopes. Replacement values must remain finite in the input dtype. | No in-place updates, output buffers, integer inputs or per-element replacement arrays. Experimental `nanToNum` retains positional arguments. |
| Arithmetic | `add`, `subtract`, `multiply`, `divide`, and `power` accept a Float32/Float64 array plus one JavaScript number in either order, preserving the array dtype; a Float32 weak scalar rounds to f32 first. Same-dtype array pairs support symmetric trailing-axis broadcasting through rank 3 in C/F/strided layouts. Unary math preserves dtype, including `log2`, `log10`, `log1p`, `expm1`, `sin`, `cos`, `tan`, `floor`, `ceil`, `trunc` and nearest-even `round`. | Two JS scalars, mixed array dtypes, non-floating arrays, unequal-shape broadcasting above rank 3, and ufunc keywords such as `out`, `where`, and `casting`. |
| Comparisons | All six comparisons accept matching Float32 or Float64 arrays and JS numbers on either side. Strided views, equal shapes and trailing-axis broadcasting through rank 3 return Boolean arrays. | Two numbers or mixed array dtypes. |
| Masking | `where` preserves matching floating array dtypes. `booleanMask` copies Float32 or Float64 values, including selected matrix columns with row masks. | Noncontiguous masks for `booleanMask`, arbitrary advanced indexing and mixed-precision array choices. |
| Reductions/statistics | Float32/Float64 C/F, offset, reversed and zero-stride views. All-axis forms return numbers. Axis forms retain dtype. Float32 uses f32 accumulation and results. All nine axis reductions and variance/std support `keepdims`. Statistics accept ddof 0/1. Float32 and Float64 argmin/argmax return global C-order indices or Int32 positions along one axis. | Multi-axis index reductions, all-axis `keepdims`, other corrections and empty-domain mean/variance/std remain excluded. Global Float64 variance and std read views directly and may scan for a common offset. Axis reductions retain their owning-copy path. |
| Materialization | Float32/Float64 `copy()` and `flatten()` traverse supported views in C order, including offset, stepped, reversed, transposed, broadcast and empty views. `ascontiguousarray` keeps C input identity and otherwise copies. | No order or dtype options. Use an explicit copy before a C-only operation on a non-C view. |
| Reshape | C-contiguous Float32/Float64 input/output through rank 3, including one inferred dimension and checked empty shapes; shared-storage result. | Non-C input, multiple inferred dimensions, ambiguous zero inference, ranks above 3 and element-count mismatch. |
| Joining | `concatenate` accepts one or more rank-1 through rank-3 same-dtype Float32 or Float64 arrays and positive/negative axes; `stack` accepts same-shaped rank-0 through rank-2 same-dtype Float32 or Float64 arrays and an insertion axis; `vstack`/`hstack` accept one or more same-dtype Float32 or Float64 inputs with NumPy-like scalar/vector promotion. C, F, and strided views are supported. | Dtype promotion, `out`, concatenate's omitted-axis flattening shorthand, `stack` inputs above rank 2, and incompatible promoted dimensions. `hstack` rejects mixing scalar/vector inputs with rank-2/rank-3 inputs. |
| Conversion | `toTypedArray` makes independent C-traversal Float32/Float64/Int32 copies; `toBuffer` retains its separately recorded dtype/layout roles. `tolist` accepts C-contiguous Float32/Float64 arrays through rank 3. | Native/Wasm storage aliasing, raw pointers, Float32 Buffer interchange, and using a strided view where a C-contiguous conversion is required. |

For example, make a view explicit before a C-layout-only operation:

```js
const projected = matmul(observations, weights);
const serializableTranspose = projected.T.copy();
console.log(tolist(serializableTranspose));
```

The worker recipe in [`preprocess-worker.mjs`](../examples/preprocess-worker.mjs)
imports [`preprocess-contract.mjs`](../examples/preprocess-contract.mjs)
and [`condition-columns.mjs`](../examples/condition-columns.mjs). Copy all
three files into the same consumer directory. It copies a JavaScript `Float64Array`
into ndarx and rejects missing or nonfinite input. It rejects constant columns by comparing represented values
before dividing by their population scales. It requires a positive row count whose fixed eight-column shape has a
safe JavaScript length, standardizes the data, projects it, and copies small
results back. It also terminates the worker it owns if input cloning,
computation, cancellation, or worker startup fails.
Native Rust work is synchronous on the calling JavaScript thread; use the
recipe's owned worker when that blocking boundary matters. Rust parallelism does
not create an asynchronous JavaScript API.

## Numerical and compatibility limits

Global and fast-axis floating sums use bounded pairwise groups. Other axes
can accumulate sequentially. `mean`, `nanmean`, `variance` and `std` group
every axis pairwise and translate nearby finite readings before averaging.
They may differ from NumPy when the unshifted sum rounds or overflows.
For example, 100,000 rows of eight Float64 values of `1e16` now give zero
population standard deviation per column. NumPy 2.2.6 gives 26,848.

The public mean still rounds to the input precision. Subtracting that
rounded value yourself can lose a small signal. Mixed scales can overflow,
squared deviations can underflow or overflow and cancellation can hide small
terms in a sum. Check represented variation directly and condition inputs
before normalization. See [column statistics](implementation/07-numerical-correctness.md#column-statistics).

Both application examples reject constant channels, rescale and center
observations before normalization and require finite positive scales.
The [CSV error limit](development.md#preprocessing-at-extreme-scales)
can reject very large Float64 reports even when the correlations are usable. The CSV and batch
checks include adjacent represented values with an unrepresentable midpoint.
The batch client rejects nested submissions during request inspection.
Integrated release qualification remains open.

- Float32 accumulation can lose accuracy on large, high-offset or cancellation-
  sensitive inputs. Float32 rounds input before checking variation. Lost
  distinctions cannot be recovered. In Float32 the examples reduce translated values
  along a contiguous axis. Their [accuracy checks](testing.md#application-precision-controls)
  apply to the tested workloads. Use Float64 when the spread is near the
  Float32 rounding step. Repeated large jobs require native under the
  [preview policy](runtime-support.md#node-targeted-wasm).
- Floating-point results use documented tolerances; bit-for-bit equality across native, Wasm flavors, BLAS implementations, and parallel reductions is not promised.
- Complete NumPy coverage is not an alpha goal. Only the manifest-backed surface is supported.
- Complex arithmetic, FFT breadth, broad statistics, random generators, file formats, and domain-specific helpers remain experimental.
- Performance evidence is intended to catch catastrophic regressions. Alpha does not promise that ndarx is faster than NumPy or another JavaScript library.

## Release maturity

Alpha publication remains blocked until hosted CI and detector evidence, exact retained-archive installation, verified applications and blind integrations, npm authority configuration, and the release checklist are complete. A local green test run must not be described as satisfying those external gates.
