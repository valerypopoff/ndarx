# Broad NumPy API Inventory & Performance Matrix

> **Auto-generated** by `scripts/generate-compat-matrix.mjs` on 2026-12-24.
> Do not edit manually — re-run the script to update.
> Recommended status/docs command: `node scripts/generate-compat-matrix.mjs --inventory-only --quiet`
>
> This is a broad name-and-analogue inventory, not the Tier-1 compatibility contract. See
> [`docs/compatibility.md`](compatibility.md) and
> [`docs/tier1-compatibility.json`](tier1-compatibility.json) for evidence-backed claims.

## Summary

| Status | Count | Percentage |
|--------|-------|------------|
| ✅ Analogue exists | 439 | 93.8% |
| ⚠️ Supported subset or intentional analogue | 6 | 1.3% |
| ❌ Unsupported (not intentionally omitted) | 3 | 0.6% |
| 🚫 Intentionally omitted / out of scope | 20 | 4.3% |
| **Total tracked** | **468** | |

**Repository test inventory:** 2405 static test definitions across 131 test files (runtime count is higher due to parameterized tests). This global count is not per-API compatibility evidence.

**NumPy reference baseline:** evidence-backed Tier-1 records use the checked-in NumPy 2.2.6 fixtures. Entries in this broad inventory may have no NumPy fixture evidence.

**Benchmark snapshot:** preserved from the previously committed matrix; inventory-only generation did not execute benchmarks. Recorded environment: win32 x64, Node v18.20.8, Python bin python, ndarx 0.0.1 native release build, Vitest bench v2.1.9, profile=local, trimmed-mean across up to 5 Latin-square rounds (5 timed samples per metric per round; micro/1K-style metrics use per-sample median across 5 timed sub-runs), local profile downshifts heavy metrics (>=1,000,000 elements cap reps<=2, max samples=2, adaptive resampling off for heavy metrics), per-harness subprocess isolation for all harnesses (--max-old-space-size=4096), stable mode (threads pinned: OMP/MKL/OPENBLAS/NUMEXPR/RAYON=1, GC cadence off in isolated mode, min timed window 50ms, adaptive per-metric resampling to RSD <= 6.0% up to 9 samples within 400ms extra budget), adaptive stop on (min rounds 3, p90 RSD <= 6.0%, streak 2).
All performance sections include ndarx, NumPy, and JS ndarray-ecosystem rows. `N/A` means no direct equivalent API exists, a required runtime dependency is unavailable, or benchmark execution failed (reason shown inline). The compatibility-matrix benchmark harness imports `dist/experimental.js`; its ndarx rows are experimental-surface observations, not measurements of the supported root facade. Dtype/runtime parity caveat: ndarx/NumPy/Float64Array/ndarray-ops rows use float64-oriented paths where applicable, while TensorFlow.js CPU benchmarks use float32 kernels (tfjs core does not provide float64 kernels). Threading caveat: ndarx and NumPy may use multi-threaded kernels depending on backend/environment; thread counts are not pinned by this script.

**Operation-aligned benchmark tally (ops/s, higher is better):** ndarx wins 0 explicitly matched cells and loses 0 across 0 measurements. This is an unweighted inventory tally, not an overall performance score; tables without explicit operation/dtype/input/allocation alignment are excluded.
No explicitly operation-aligned cross-library cells were available in this snapshot.

---

## Constants

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.pi` | `pi` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Exported as NumPy-style constants. |
| `np.e` | `e` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Exported as NumPy-style constants. |
| `np.euler_gamma` | `euler_gamma` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Exported as NumPy-style constants. |
| `np.inf` | `inf` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Exported as NumPy-style constants. |
| `np.nan` | `nan` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Exported as NumPy-style constants. |

## Creation

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.array` | `array(data, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Nested & flat forms supported. |
| `np.zeros` | `zeros(shape, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.ones` | `ones(shape, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.full` | `full(shape, value, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.empty` | `empty(shape, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Zero-filled for safety (see Deviations). |
| `np.arange` | `arange(start, stop?, step?, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linspace` | `linspace(start, stop, num?, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.eye` | `eye(n, m?, k?, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.diag` | `diag(a, k?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | 1-D→2-D and 2-D→1-D. |
| `np.diagflat` | `diagflat(a, k?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.tri` | `tri(n, m?, k?, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.tril` | `tril(a, k?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.triu` | `triu(a, k?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.zeros_like` | `zerosLike(a, dtype?)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.ones_like` | `onesLike(a, dtype?)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.empty_like` | `emptyLike(a, dtype?)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.full_like` | `fullLike(a, value, dtype?)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.tile` | `tile(a, reps)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.repeat` | `repeat(a, repeats, axis?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.meshgrid` | `meshgrid(...xi)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fromiter` | `fromiter(iter, dtype?, count?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.frombuffer` | `frombuffer(buffer, { dtype?, count?, offset? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | NumPy-style defaults and options; returns 1-D array. |
| `np.fromfile` | `—` | ❌ unsupported | Not supported in ndarx. | No file-reading implementation. fromstring parses an in-memory string and is not a substitute for np.fromfile. |
| `np.fromstring` | `fromstring(str, { sep? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fromfunction` | `fromfunction(fn, shape, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.identity` | `eye(n)` | ✅ analogue exists | High: same behavior, different API name. | Equivalent semantics via eye(n). |
| `np.bmat` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Matrix-construction helper is intentionally not provided with matrix-class semantics in ndarx (intentional deviation). |
| `np.asarray` | `asarray(a, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.asanyarray` | `asanyarray(a, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.asarray_chkfinite` | `asarray_chkfinite(a, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Related constructor that rejects NaN and infinite values; this inventory row is not parity evidence. |
| `np.asmatrix` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Matrix class semantics are intentionally not provided (intentional deviation). |
| `np.ascontiguousarray` | `ascontiguousarray(a, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.asfortranarray` | `asfortranarray(a, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.require` | `require(a, { dtype?, requirements? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.atleast_1d` | `atleast_1d(...a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.atleast_2d` | `atleast_2d(...a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.atleast_3d` | `atleast_3d(...a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.logspace` | `logspace(start, stop, num?, endpoint?, base?, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.geomspace` | `geomspace(start, stop, num?, endpoint?, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.indices` | `indices(dimensions, dtype?, sparse?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.ix_` | `ix_(...args)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.ogrid` | `ogrid(...sliceSpecs)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Slice specs use tuple or "start:stop:step" strings. |
| `np.mgrid` | `mgrid(...sliceSpecs)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Slice specs use tuple or "start:stop:step" strings. |
| `np.vander` | `vander(x, N?, increasing?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |

## Array Manipulation

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.reshape` | `reshape(a, shape)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Also via a.reshape(shape). |
| `np.ravel` | `ravel(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns 1-D array. |
| `np.squeeze` | `squeeze(a, axis?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.expand_dims` | `expandDims(a, axis)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.swapaxes` | `swapaxes(a, axis1, axis2)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.moveaxis` | `moveaxis(a, source, destination)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.broadcast_to` | `broadcastTo(a, shape)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.broadcast_arrays` | `broadcastArrays(...arrays)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.broadcast` | `broadcast(...arrays)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Lightweight broadcast iterator object exposing shape and JS iteration over tuples. |
| `np.broadcast_shapes` | `broadcast_shapes(...shapes)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Pure shape-only broadcast resolution helper following NumPy rules. |
| `np.flip` | `flip` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fliplr` | `fliplr` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.flipud` | `flipud` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.rot90` | `rot90(a, k?, axes?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.roll` | `roll(a, shift, axis?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.transpose(a, axes?)` | `transpose(a, axes?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.rollaxis` | `rollaxis(a, axis, start?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.permute_dims` | `permute_dims(a, axes?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.matrix_transpose` | `matrix_transpose(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.copy` | `a.copy()` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Equivalent copy semantics via ndarray method. |
| `np.copyto` | `copyto(dst, src, { casting?, where? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Broadcasted in-place copy with optional casting rule and where-mask. |
| `np.delete` | `delete(a, obj, axis?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.insert` | `insert(a, obj, values, axis?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.append` | `append(a, values, axis?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.resize` | `resize(a, newShape)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Resize follows NumPy-style repeat semantics. |
| `np.trim_zeros` | `trim_zeros(filt, trim?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.pad` | `pad(a, pad_width, mode?, kwargs?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Supports constant, edge, and reflect modes. |

### Array Manipulation — Performance

*View/copy throughput with explicit cross-library comparability status.*

**Views and copies — comparability matrix**

| Library | `transpose` view (100x100) | `reshape` (10K -> 100x100) | `sliceAxis [::2]` (100K) | `flatten()` transposed (100x100) | `astype` int32 (10K) |
|---|---:|---:|---:|---:|---:|
| **ndarx** | 4,649,313 | 3,659,077 | 647,710 | 15,644 | 33,001 |
| ndarray + ndarray-ops | N/A (view APIs differ; no parity harness yet) | N/A (reshape semantics differ; no parity harness yet) | N/A (slice helper mismatch; no parity harness yet) | N/A (flatten helper mismatch; no parity harness yet) | N/A (dtype cast helper mismatch; no parity harness yet) |
| numjs | 346,408 | 340,897 | 322,396 | 6,823 | N/A (no direct astype API in numjs 0.16.1) |
| NumPy | 6,323,811 | 3,754,236 | 4,926,362 | 156,078 | 159,686 |

> This section auto-populates cross-library values from local benchmark probes; unsupported APIs remain explicit N/A with reasons.

## Data Types

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.dtype (14 core types)` | `dtypes.*` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | bool, int8/16/32/64, uint8/16/32/64, float16/32/64, complex64/128. |
| `np.intp` | `intp` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Mapped to int32 for JS runtime. |
| `np.uintp` | `uintp` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Mapped to uint32 for JS runtime. |
| `np.longdouble` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Not applicable to JS runtime (intentional deviation). |
| `np.clongdouble` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Not applicable to JS runtime (intentional deviation). |
| `np.bytes_` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Non-numeric dtype not applicable to JS runtime (intentional deviation). |
| `np.str_` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Non-numeric dtype not applicable to JS runtime (intentional deviation). |
| `np.void_` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Non-numeric dtype not applicable to JS runtime (intentional deviation). |
| `np.object_` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Non-numeric dtype not applicable to JS runtime (intentional deviation). |
| `np.datetime64` | `—` | ❌ unsupported | Not supported in ndarx. | No datetime dtype. JS Date-based formatting and business-day helpers are separate intentional analogues. |
| `np.timedelta64` | `—` | ❌ unsupported | Not supported in ndarx. | No timedelta dtype. JS Date-based formatting and business-day helpers are separate intentional analogues. |
| `Structured / record dtypes` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Not applicable to JS runtime (intentional deviation). |
| `Subarray / flexible dtypes` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Not applicable to JS runtime (intentional deviation). |
| `Endianness-aware dtype descriptors` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Not applicable to JS runtime (intentional deviation). |
| `np.can_cast` | `can_cast` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | NumPy-style cast checks. |
| `np.promote_types` | `promote_types` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | NumPy-style type promotion rules. |
| `np.result_type` | `result_type` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | NumPy-style result type inference. |
| `np.finfo` | `finfo` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Machine limits for float16/32/64. |
| `np.iinfo` | `iinfo` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Machine limits for all integer types. |
| `NEP 50 type promotion` | `Automatic` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Full NEP 50 including JS weak scalar rule. |
| `ndarray.astype` | `a.astype(dtype)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Saturating casts (see Deviations). |

## Properties

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.shape` | `a.shape` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Shape helper is available as ndarray property. |
| `np.ndim` | `a.ndim` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Dimension-count helper is available as ndarray property. |
| `np.size` | `a.size` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Element-count helper is available as ndarray property. |
| `ndarray.shape` | `a.shape` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.strides` | `a.strides` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Element-based (not byte-based) in JS API. |
| `ndarray.ndim` | `a.ndim` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.size` | `a.size` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.dtype` | `a.dtype` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.nbytes` | `a.nbytes` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.itemsize` | `a.itemSize` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.real` | `real_if_close(z)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Via ComplexArray helper. |
| `ndarray.imag` | `angle(z)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Via ComplexArray helper. |
| `ndarray.base` | `a.isView` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | isView boolean; no base reference (intentional deviation). |
| `ndarray.T` | `a.T` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Always a view. |

## Shape Manipulation

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `ndarray.reshape` | `a.reshape(shape)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | View when C-contiguous, copy otherwise. |
| `ndarray.transpose` | `a.T / transpose(a)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `ndarray.flatten` | `a.flatten()` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Always C-order copy. |
| `ndarray.ravel` | `ravel(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Free function form. |
| `ndarray.squeeze` | `squeeze(a, axis?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Free function form. |
| `ndarray.swapaxes` | `swapaxes(a, ax1, ax2)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Free function form. |
| `ndarray.copy` | `a.copy()` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.item` | `a.item(indices)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.tolist` | `a.tolist()` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.flat` | `a.flat` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Read-only flat iterator property with JS iteration semantics. |
| `ndarray.sort` | `sort(a, { axis? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Equivalent behavior is available via sort(...) free function. |

## Indexing

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `a[i]  (integer)` | `a.indexAxis(axis, i)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `a[start:stop:step]` | `a.sliceAxis(axis, start, stop, step)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `a[i, j:k, ...]` | `a.getItem("i, j:k, ...")` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | String-based and structured spec indexing. |
| `np.newaxis` | `newaxis` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `Ellipsis (...)` | `ellipsis` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `a[bool_mask]` | `a.booleanMask(mask)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Returns 1-D copy. |
| `a[[0,2,4]]  (fancy)` | `a.take(indices, axis)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Returns copy. |
| `a[idx] = value` | `a.setItemScalar / setSliceScalar / setSliceArray` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `a[mask] = value` | `a.setBooleanMaskScalar(mask, v)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.take_along_axis` | `takeAlongAxis` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.put_along_axis` | `putAlongAxis` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.take` | `take(a, indices, axis?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.nonzero` | `nonzero(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.argwhere` | `argwhere(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.flatnonzero` | `flatnonzero(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.extract` | `extract(condition, a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.choose` | `choose(a, choices, mode?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.compress` | `compress(condition, a, axis?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.ravel_multi_index` | `ravel_multi_index(multi_index, dims, mode?, order?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.unravel_index` | `unravel_index(indices, dims, order?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.diag_indices` | `diag_indices(n, ndim?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.diag_indices_from` | `diag_indices_from(arr)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.mask_indices` | `mask_indices(n, mask_func, k?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.tril_indices` | `tril_indices(n, k?, m?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.tril_indices_from` | `tril_indices_from(arr, k?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.triu_indices` | `triu_indices(n, k?, m?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.triu_indices_from` | `triu_indices_from(arr, k?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.place` | `place(arr, mask, vals)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.put` | `put(arr, ind, v, mode?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.putmask` | `putmask(arr, mask, values)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fill_diagonal` | `fill_diagonal(a, val, wrap?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |

### Indexing — Performance

*Indexing/selection throughput with explicit cross-library comparability status.*

**Indexing operations — comparability matrix**

| Library | `getItem("::2")` 1-D slice (100K) | `getItem("10:50,20:80")` 2-D slice (100x100) | `getItem("...,0")` 2-D ellipsis (100x100) |
|---|---:|---:|---:|
| **ndarx** | 642,317 | 5,204,364 | 5,766,472 |
| ndarray + ndarray-ops | N/A (no NumPy-like string indexing API) | N/A (no NumPy-like string indexing API) | N/A (no NumPy-like string indexing API) |
| numjs | 327,901 | 312,115 | N/A (no NumPy-like ellipsis indexing API in numjs 0.16.1) |
| NumPy | 5,125,374 | 3,229,661 | 5,534,813 |

> Indexing APIs differ substantially across JS ndarray libraries; N/A is used instead of synthetic mappings to avoid misleading comparisons.

## Iteration

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.nditer` | `nditer(arrays, { order?, readonly? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Read-only iterator contract with 'C'/'F' order and JS iterator protocol. |
| `np.ndenumerate` | `ndenumerate(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Yields [indexTuple, value] pairs in C-order. |
| `np.ndindex` | `ndindex(shape)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Generates index tuples for the provided shape in C-order. |
| `np.nested_iters` | `nested_iters(arrays, opts?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Compatibility shim exposing outer iterator plus per-operand iterators. |
| `np.flatiter` | `flatiter(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Read-only flat iterator helper over array elements in C-order. |
| `np.iterable` | `iterable(x)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns whether input implements the JS iteration protocol. |

## Ufuncs

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.add` | `add(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Broadcasting + out= support. |
| `np.positive` | `positive(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.reciprocal` | `reciprocal(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.subtract` | `subtract(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.multiply` | `multiply(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.divide` | `divide(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | True division (always float result for int inputs). |
| `np.power` | `power(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.negative` | `negative(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.abs` | `abs(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.absolute` | `abs(a)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Alias mapped to abs. |
| `np.sqrt` | `sqrt(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.square` | `square(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.exp` | `exp(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.log` | `log(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.log2` | `log2` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.log10` | `log10` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.log1p` | `log1p` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.expm1` | `expm1` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.exp2` | `exp2(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.logaddexp` | `logaddexp(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Numerically stable log-sum-exp form. |
| `np.logaddexp2` | `logaddexp2(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Numerically stable base-2 log-sum-exp form. |
| `np.equal` | `equal` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns bool dtype. |
| `np.not_equal` | `notEqual` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Returns bool dtype. |
| `np.less` | `less` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns bool dtype. |
| `np.less_equal` | `lessEqual` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Returns bool dtype. |
| `np.greater` | `greater` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns bool dtype. |
| `np.greater_equal` | `greaterEqual` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Returns bool dtype. |
| `np.where` | `where_(cond, x, y)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Historical ndarx naming; where is not a JavaScript reserved word. |
| `np.clip` | `a.clip(min, max) / clipArray(a, min, max)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `out= parameter` | `addInto / subtractInto / multiplyInto / divideInto` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Also via add(a, b, { out }). |
| `In-place +=, -=, *=, /=` | `a.addInPlace(b) etc.` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.sin` | `sin` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.cos` | `cos` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.tan` | `tan` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.arcsin` | `arcsin` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.arccos` | `arccos` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.arctan` | `arctan` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.arctan2` | `arctan2` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.sinh` | `sinh` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.cosh` | `cosh` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.tanh` | `tanh` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.arcsinh / np.asinh` | `arcsinh(a) / asinh(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.arccosh / np.acosh` | `arccosh(a) / acosh(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.arctanh / np.atanh` | `arctanh(a) / atanh(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.isfinite` | `isfinite` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.isnan` | `isnan` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.isinf` | `isinf` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.sign` | `sign` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.signbit` | `signbit` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.copysign` | `copysign(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.frexp` | `frexp(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns [mantissa, exponent] arrays. |
| `np.ldexp` | `ldexp(a, exp)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.nextafter` | `nextafter(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.spacing` | `spacing(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.gcd` | `gcd(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.lcm` | `lcm(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fmod` | `fmod` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.mod` | `mod` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.remainder` | `remainder` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.floor_divide` | `floor_divide(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.float_power` | `float_power(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.modf` | `modf(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns [fractional, integral] arrays. |
| `np.divmod` | `divmod(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns [quotient, remainder] arrays. |
| `np.floor` | `floor` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.ceil` | `ceil` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.round` | `round` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.around` | `round` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Alias semantics are provided via round. |
| `np.rint` | `rint(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Rounds to nearest even for half-way cases. |
| `np.fix` | `fix(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.trunc` | `trunc(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.maximum` | `maximum` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.minimum` | `minimum` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fmax` | `fmax` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fmin` | `fmin` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.heaviside` | `heaviside(x1, x2)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.real` | `real(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.imag` | `imag(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.conj / np.conjugate` | `conj(a) / conjugate(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |

### Ufuncs — Performance

*Elementwise operations with cross-library comparison.*

**Elementwise add — float64, array + array**

| Library | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|
| **ndarx** (alloc output) | 5,199 | 469 |
| **ndarx** `add(..., { out })` (prealloc) | 24,835 | 719 |
| TensorFlow.js | 868 | 103 |
| mathjs (alloc output) | 140 | 14 |
| ndarray-ops (prealloc) | 3,686 | 328 |
| numjs (alloc output) | 1,562 | 160 |
| Float64Array loop (prealloc) | 3,932 | 381 |
| NumPy `np.add` (alloc) | 24,687 | 396 |
| NumPy `np.add` (prealloc out=) | 25,171 | 782 |

> ndarx supports both alloc and preallocated out= paths; TensorFlow.js and numjs rows allocate output each call. ndarray-ops and Float64Array use pre-allocated buffers.

**Elementwise multiply — float64, array × array (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|
| **ndarx** | 5,166 | 464 |
| TensorFlow.js | 393 | 43 |
| mathjs | 152 | 14 |
| NumPy | 22,935 | 388 |

> All libraries allocate output each call.

**Elementwise exp — float64, unary (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|
| **ndarx** | 3,421 | 338 |
| TensorFlow.js | 1,316 | 155 |
| mathjs | 512 | 53 |
| NumPy | 192 | 19 |

> Transcendental functions are compute-bound; allocation overhead is secondary.

**Elementwise sin — float64, unary (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|
| **ndarx** | 2,152 | 215 |
| TensorFlow.js | 301 | 32 |
| mathjs | 242 | 25 |
| NumPy | 1,324 | 113 |

**Fused multiply-add (`a*b + c`) — float64**

| Library / Form | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|
| **ndarx** `add(multiply(a,b),c)` | 2,404 | 237 |
| **ndarx** `fma(a,b,c)` | 4,987 | 432 |
| NumPy `a*b+c` | 1,791 | 198 |

> Compares chained expression vs fused ndarx fma kernel. NumPy row uses the equivalent expression `a*b+c`.

**Elementwise operations — ndarx only (float64)**

| Operation | 100K (ops/s) | 1M* (ops/s) |
|---|---:|---:|
| `add` (array + array) | 5,199 | 561 |
| `multiply` (array × array) | 5,166 | 559 |
| `sqrt` | 4,978 | 497 |
| `abs` | 5,350 | 511 |
| `power` (array ** scalar) | 334 | 34 |

**Broadcasting throughput — ndarx (common shape patterns)**

| Operation | Shapes | ops/s |
|---|---:|---:|
| `add` | (10K,) + (1,) scalar broadcast | 23,035 |
| `add` | (100,100) + (100,) row broadcast | 22,100 |
| `add` | (100,100) + (100,1) column broadcast | 21,570 |
| `multiply` | (10,1,100) × (1,10,1) 3-D broadcast | 6,463 |

## Reductions

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.sum` | `sum(a, { axis?, keepdims? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Multi-axis supported. |
| `np.mean` | `mean(a, { axis?, keepdims? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.min` | `min(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.max` | `max(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.prod` | `prod(a, { axis?, keepdims? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.argmin` | `argmin(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.argmax` | `argmax(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.nansum` | `nansum` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.nanmean` | `nanmean` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.nanmin` | `nanmin` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.nanmax` | `nanmax` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.var` | `variance(a, { ddof?, axis? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.std` | `std(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.diff` | `diff(a, { n?, axis? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Successive floating differences without prepend or append. |
| `np.cumsum` | `cumsum(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.cumprod` | `cumprod(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.count_nonzero` | `countNonzero / countNonzeroWithAxis` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Full + axis/keepdims via countNonzeroWithAxis. |
| `np.ptp` | `ptp / ptpWithAxis` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Full + axis/keepdims via ptpWithAxis. |
| `np.nanargmin` | `nanargmin / nanargminWithAxis` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Full + axis/keepdims support. |
| `np.nanargmax` | `nanargmaxWithAxis` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Axis/keepdims support. |
| `np.median` | `median(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Full reduction only (no axis). |
| `np.percentile` | `percentile(a, q)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Supports axis parameter. |
| `np.quantile` | `quantile(a, q)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Supports axis parameter. |
| `np.average` | `average / averageWithAxis` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Weighted average with axis support. |
| `np.bincount` | `bincount` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.digitize` | `digitize` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.histogram2d` | `histogram2d` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.histogramdd` | `histogramdd` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.histogram` | `histogram(a, bins?, range?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.cov` | `cov(m)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.corrcoef` | `corrcoef(x)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.any` | `any / anyWithAxis` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Full + axis/keepdims support. |
| `np.all` | `all / allWithAxis` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Full + axis/keepdims support. |
| `np.nanmedian` | `nanmedian(a, axis?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | NaN-aware median with axis support. |
| `np.nanstd` | `nanstd(a, { axis?, ddof?, keepdims?, out? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | NaN-aware std with ddof/axis support. |
| `np.nanvar` | `nanvar(a, { axis?, ddof?, keepdims?, out? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | NaN-aware variance with ddof/axis support. |
| `np.nanpercentile` | `nanpercentile(a, q, axis?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | NaN-aware percentile with axis support. |
| `np.nanquantile` | `nanquantile(a, q, axis?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | NaN-aware quantile with axis support. |
| `np.nanprod` | `nanprod(a, { axis?, keepdims?, out? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Treats NaN as multiplicative identity. |
| `np.nancumsum` | `nancumsum(a, { axis?, out? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Treats NaN as additive identity. |
| `np.nancumprod` | `nancumprod(a, { axis?, out? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Treats NaN as multiplicative identity. |
| `np.histogram_bin_edges` | `histogram_bin_edges(a, bins?, range?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Supports integer, explicit edge array, and common string strategies. |

### Reductions — Performance

*Reduction operations with cross-library comparison.*

**Sum reduction — float64, all elements**

| Library | 100K (ops/s) | 1M (ops/s) | 1M* (ops/s) |
|---|---:|---:|---:|
| **ndarx** (parallel) | 25,386 | 2,260 | 2,168 |
| TensorFlow.js | 7,976 | 859 | 859 |
| mathjs | 721 | 66 | 66 |
| ndarray-ops | 9,589 | 929 | 931 |
| numjs | 9,780 | 938 | 932 |
| Float64Array loop | 6,011 | 584 | 583 |
| NumPy `np.sum` | 28,384 | 1,377 | 1,398 |

> ndarx uses parallel reduction (Rayon) for large arrays. NumPy/JS rows are measured as configured by their local runtime/backends; this script does not force thread pinning across libraries.

**Mean reduction — float64, all elements (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) | 1M* (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 25,160 | 2,250 | 2,241 |
| TensorFlow.js | 865 | 104 | 105 |
| mathjs | 766 | 71 | 72 |
| NumPy | 26,452 | 1,273 | 1,247 |

**Min reduction — float64, all elements (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) | 1M* (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 38,289 | 2,361 | 2,697 |
| TensorFlow.js | 5,412 | 560 | 560 |
| mathjs | 585 | 59 | 56 |
| NumPy | 48,719 | 3,335 | 3,304 |

**Max reduction — float64, all elements (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) | 1M* (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 38,475 | 2,449 | 2,610 |
| TensorFlow.js | 5,405 | 555 | 557 |
| mathjs | 447 | 45 | 45 |
| NumPy | 47,851 | 3,130 | 3,211 |

**Std reduction — float64, all elements (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) | 1M* (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 4,914 | 472 | 476 |
| TensorFlow.js | 90 | 9 | 8 |
| mathjs | 159 | 15 | 15 |
| NumPy | 7,535 | 212 | 209 |

**Variance reduction — float64, all elements (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) | 1M* (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 4,893 | 469 | 472 |
| TensorFlow.js | 87 | 9 | 9 |
| mathjs | 167 | 14 | 15 |
| NumPy | 7,723 | 202 | 206 |

**Reductions — ndarx only (float64)**

| Operation | 100K (ops/s) | 1M* (ops/s) |
|---|---:|---:|
| `sumAll` | 25,386 | 2,168 |
| `meanAll` | 25,580 | 2,243 |
| `minAll` | 38,406 | 2,377 |
| `maxAll` | 38,618 | 2,425 |
| `argminAll` | 14,482 | 903 |
| `argmaxAll` | 11,611 | 861 |

**Cumulative sum — float64 (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|
| **ndarx** `cumsum` | 1,619 | 307 |
| ndarray + ndarray-ops | N/A (no built-in cumulative sum helper) | N/A (no built-in cumulative sum helper) |
| numjs | N/A (no built-in cumulative sum helper in numjs 0.16.1) | N/A (no built-in cumulative sum helper in numjs 0.16.1) |
| Float64Array loop (prealloc) | 4,329 | 407 |
| NumPy `np.cumsum` | 4,313 | 282 |

> Cumsum is inherently sequential. At 1M: ndarx 307 ops/s (allocates output each call) vs Float64Array loop 407 ops/s (pre-allocated) vs NumPy 282 ops/s (allocates). ndarx pays FFI + Rust allocation overhead per call.

## Sorting

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.sort` | `sort(a, { axis? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.argsort` | `argsort(a, { axis? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.searchsorted` | `searchsorted(a, v, side?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.unique` | `unique(a) / uniqueWithIndices(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.partition` | `partition(a, kth)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Flattened 1-D partition. |
| `np.argpartition` | `argpartition(a, kth)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Flattened 1-D partition. |
| `np.lexsort` | `lexsort(keys)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.sort_complex` | `sortComplex(a)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.unique(..., return_index/return_inverse/return_counts, axis)` | `unique(a, { axis?, return_*? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.searchsorted(..., sorter=...)` | `searchsorted(a, v, side?, sorter?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |

### Sorting — Performance

*Sort throughput with cross-library comparison.*

**Sort — float64 (returns sorted copy)**

| Library | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|
| **ndarx** | 336 | 31 |
| ndarray + ndarray-ops | N/A (no dedicated sort helper; would require custom data-layer benchmark) | N/A (no dedicated sort helper; would require custom data-layer benchmark) |
| numjs | N/A (no dedicated sort API in numjs 0.16.1) | N/A (no dedicated sort API in numjs 0.16.1) |
| Float64Array slice().sort() | 93 | 8 |
| NumPy `np.sort` | 961 | 65 |

> Historical harnesses independently randomize same-sized inputs, so these rows are excluded from the operation-aligned tally. Use the canonical comparison report for matched sort inputs. ndarx uses Rust pdqsort, Float64Array uses V8 TimSort, NumPy uses C introsort.

## Concatenation

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.concatenate` | `concatenate(arrays, { axis? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.concat` | `concatenate(arrays, { axis? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Equivalent behavior via concatenate helper. |
| `np.stack` | `stack(arrays, { axis? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.vstack` | `vstack(arrays)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.hstack` | `hstack(arrays)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.dstack` | `dstack(arrays)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.column_stack` | `columnStack(arrays)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.row_stack` | `rowStack(arrays)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.split` | `split(a, indices)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.array_split` | `splitEqual(a, n)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.vsplit` | `vsplit(a, n)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.hsplit` | `hsplit(a, n)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.dsplit` | `dsplit(a, indicesOrSections)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.unstack` | `unstack(a, axis?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.block` | `block(arrays)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Recursive nested list assembly. |

### Concatenation — Performance

*Array join and split throughput with cross-library comparison.*

**Concatenate two arrays — float64**

| Library | 2×100K (ops/s) |
|---|---:|
| **ndarx** `concatenate` | 2,787 |
| ndarray + ndarray-ops | N/A (no dedicated concatenate helper in ndarray-ops) |
| numjs | 363 |
| Float64Array manual (set+set) | 2,436 |
| NumPy `np.concatenate` | 2,374 |

> Concatenation is allocation-dominated. Float64Array set() is a raw memory copy with no FFI overhead. At 2×100K, ndarx overhead from Rust allocation + FFI round-trip is visible.

## Linear Algebra

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.dot` | `dot(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Full N-D dispatch. |
| `np.matmul` | `matmul(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Batched broadcast supported. |
| `@ operator` | `matmul(a, b)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Batched broadcast supported. |
| `np.linalg.solve` | `linalg.solve(A, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.inv` | `linalg.inv(A)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.det` | `linalg.det(A)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.norm` | `linalg.norm(a, ord?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | 1-D: L2/L1/Inf. 2-D: Fro/1/Inf. |
| `np.linalg.svd` | `linalg.svd(A)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns [U, S, Vh]. |
| `np.linalg.qr` | `linalg.qr(A)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.cholesky` | `linalg.cholesky(A)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.lstsq` | `linalg.lstsq(A, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.pinv` | `linalg.pinv(A)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.matrix_rank` | `linalg.matrix_rank(A)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.eig` | `linalg.eig(A)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | General real square matrices. Returns split real/imag. |
| `np.linalg.eigh` | `linalg.eigh(A)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Delegates to eig for real symmetric matrices. |
| `np.linalg.eigvals` | `linalg.eigvals(A)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns { real, imag }. |
| `np.linalg.eigvalsh` | `linalg.eigvalsh(A)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.multi_dot` | `linalg.multiDot(arrays)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Sequential chain (no optimization). |
| `np.linalg.cond` | `linalg.cond(A, p?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Default p=2 via SVD. |
| `np.linalg.trace` | `linalg.trace(A, offset?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.diagonal` | `linalg.diagonal(a, offset?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.einsum` | `einsum(equation, ...operands)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Einstein summation with ellipsis support. |
| `np.vdot` | `vdot(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Flattened vector dot product. |
| `np.inner` | `inner(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Contracts over last dimensions. |
| `np.outer` | `outer(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Also available via linalg.outer(a, b). |
| `np.tensordot` | `tensordot(a, b, axes?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Also available via linalg.tensordot(a, b, axes?). |
| `np.kron` | `kron(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Also available via linalg.kron(a, b). |
| `np.cross` | `cross(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Also available via linalg.cross(a, b). |
| `np.vecdot` | `vecdot(a, b, axis?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Vector dot over selected axis. |
| `np.matvec` | `matvec(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Matrix-vector helper over matmul kernel. |
| `np.vecmat` | `vecmat(a, b)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Vector-matrix helper over matmul kernel. |
| `np.einsum_path` | `einsum_path(equation, ...operands)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Greedy contraction-path summary helper. |
| `np.linalg.slogdet` | `linalg.slogdet(A)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.matrix_power` | `linalg.matrix_power(A, n)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.tensorinv` | `linalg.tensorinv(a, ind?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.tensorsolve` | `linalg.tensorsolve(a, b, axes?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.matrix_norm` | `linalg.matrix_norm(x, ord?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.vector_norm` | `norm(x, options?)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Supported root covers Euclidean length over one axis or all values. Experimental linalg.vector_norm also accepts ord. |
| `np.linalg.svdvals` | `linalg.svdvals(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |

### Linear Algebra — Performance

*Matrix multiply, dot product, and decompositions with cross-library comparison.*

**Matmul — float64, square matrices**

| Library | 64×64 (ops/s) | 256×256 (ops/s) | 512×512 (ops/s) |
|---|---:|---:|---:|
| **ndarx** (alloc output) | 29,782 | 970 | 137 |
| TensorFlow.js | 1,267 | 21 | 3 |
| ml-matrix | 2,882 | 53 | 7 |
| mathjs | 582 | 13 | 1 |
| ndarray-gemm (prealloc) | 1,844 | 28 | 4 |
| numjs (alloc output) | 2,160 | 34 | 4 |
| Float64Array triple loop (prealloc) | 1,928 | 30 | 4 |
| NumPy `np.matmul` | 60,799 | 1,458 | 173 |

> ndarx uses matrixmultiply crate (cache-oblivious); NumPy uses OpenBLAS/MKL. TensorFlow.js uses its CPU backend. ml-matrix is pure JS. ndarray-gemm and Float64Array triple-loop use pre-allocated output.

**Decompositions — float64, square matrices (cross-library)**

| Library / Operation | 64×64 (ops/s) | 128×128 (ops/s) |
|---|---:|---:|
| **ndarx** `linalg.svd` | 3,114 | 315 |
| ml-matrix `SVD` | 250 | 31 |
| NumPy `np.linalg.svd` | 2,816 | 494 |
| **ndarx** `linalg.inv` | 8,629 | 1,507 |
| ml-matrix `inverse` | 1,107 | 171 |
| mathjs `inv` | 79 | 10 |
| NumPy `np.linalg.inv` | 13,282 | 2,872 |
| **ndarx** `linalg.solve` | 40,256 | 6,502 |
| ml-matrix `solve` | 2,777 | 578 |
| mathjs `lusolve` | 365 | 63 |
| NumPy `np.linalg.solve` | 28,572 | 8,290 |
| **ndarx** `linalg.det` | 44,199 | 6,639 |
| ml-matrix `determinant` | 3,246 | 621 |
| mathjs `det` | 148 | 19 |
| NumPy `np.linalg.det` | 32,601 | 8,753 |

> ml-matrix is the most popular pure-JS linear algebra library (~270K weekly npm downloads). TensorFlow.js does not expose direct SVD/inv/solve APIs at the JS level.

**Dot product and matmul — ndarx only**

| Operation | Size | ops/s |
|---|---:|---:|
| `dot` (1-D inner) | 100 | 295,035 |
| `dot` (1-D inner) | 10K | 9,012 |
| `dot` (matrix-vector) | 100×100 · 100 | 15,359 |
| `dot` (matrix-vector) | 500×500 · 500 | 526 |
| `matmul` | 100×100 | 9,177 |
| `matmul` | 500×500 | 153 |
| `matmul` | 1000×1000 (full profile only) | N/A (ndarx benchmark did not produce a value) |

## Random

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.random.seed` | `random.seed(s)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Deterministic xorshift PRNG. |
| `np.random.rand` | `random.rand(...shape)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.randn` | `random.randn(...shape)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Box-Muller transform. |
| `np.random.randint` | `random.randint(low, high?, shape?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.choice` | `random.choice(a, size?, replace?, p?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Weighted without replacement supported. |
| `np.random.shuffle` | `random.shuffle(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | N-D shuffle along axis 0. |
| `np.random.permutation` | `random.permutation(x)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.Generator` | `Generator` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Generator with random/standard_normal/integers/normal/uniform. |
| `np.random.default_rng` | `default_rng(seed?)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Generator constructor helper. |
| `np.random.normal` | `random.normal(loc?, scale?, shape?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.uniform` | `random.uniform` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.binomial` | `random.binomial` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.poisson` | `random.poisson` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.beta` | `random.beta` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.gamma` | `random.gamma` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `Generator.choice(axis=..., shuffle=...)` | `Generator.choice(a, size?, replace?, p?, axis?, shuffle?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `Generator.integers(dtype=..., endpoint=...)` | `Generator.integers(low, high?, size?, { dtype?, endpoint? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `Generator.bytes` | `Generator.bytes(length)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns Uint8Array bytes. |
| `Generator.spawn` | `Generator.spawn(n)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Spawns independent child generators. |
| `Generator.permuted` | `Generator.permuted(x, axis?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns permuted copy along selected axis. |
| `np.random.multivariate_normal` | `random.multivariate_normal(mean, cov, size?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Cholesky-based Gaussian sampling. |
| `np.random.exponential` | `random.exponential(scale?, size?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.standard_t` | `random.standard_t(df, size?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |

### Random — Performance

*Random number generation throughput with cross-library comparison.*

**Random generation — float64**

| Library / Distribution | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|
| **ndarx** `rand()` | 1,690 | 390 |
| **ndarx** `randn()` | 546 | 65 |
| **ndarx** `randint(0, 100)` | 1,300 | 133 |
| TensorFlow.js `randomUniform()` | 990 | 120 |
| TensorFlow.js `randomNormal()` | 249 | 24 |
| NumPy `rng.random()` | 3,250 | 233 |
| NumPy `rng.standard_normal()` | 1,191 | 103 |
| NumPy `rng.integers(0, 100)` | 3,757 | 261 |

> ndarx uses xorshift PRNG; NumPy uses PCG64. TensorFlow.js uses its own PRNG. ndarray-ops/numjs have no built-in random generation APIs.

## FFT

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.fft.fft` | `fft(a)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Returns { real, imag }. |
| `np.fft.ifft` | `ifft(a)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.fft.fft2` | `fft2(a)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.fft.rfft` | `rfft(a)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.fft.irfft` | `irfft(a, n?)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.fft.ifft2` | `ifft2(a)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.fft.fftn` | `fftn(a, axes?)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.fft.ifftn` | `ifftn` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.fft.rfftn` | `rfftn` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.fft.irfftn` | `irfftn` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.fft.fftfreq` | `fftfreq` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.fft.rfftfreq` | `rfftfreq` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.fft.fftshift` | `fftshift(a, axes?)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.fft.ifftshift` | `ifftshift(a, axes?)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.fft.hfft` | `hfft(a, n?)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Hermitian helper over irfft path. |
| `np.fft.ihfft` | `ihfft(a, n?)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Hermitian helper over rfft path. |

### FFT — Performance

*FFT throughput with cross-library comparison.*

**FFT — float64, 1-D (cross-library)**

| Library / Transform | 256-pt (ops/s) | 1024-pt (ops/s) | 4096-pt (ops/s) |
|---|---:|---:|---:|
| **ndarx** `fft` | 82,414 | 55,685 | 15,382 |
| **ndarx** `rfft` | 177,208 | 90,459 | 27,968 |
| fft.js `transform` | 317,029 | 65,626 | 13,650 |
| fft.js `realTransform` | 471,509 | 99,391 | 20,824 |
| NumPy `np.fft.fft` | 93,283 | 47,674 | 15,794 |
| NumPy `np.fft.rfft` | 109,295 | 64,919 | 22,508 |

> ndarx FFT uses fft.js as a JS-side fast path for power-of-2 sizes (≤8192), with Rust rustfft fallback for larger/non-power-of-2 sizes. fft.js is a popular pure-JS FFT implementation. NumPy uses pocketfft (C). ndarray-ops, numjs, and TensorFlow.js CPU backend do not expose direct FFT APIs for 1-D real input.

## I/O

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.save` | `save(path, a)` | ⚠️ subset / analogue | Intentional analogue only: writes a private ndarx JSON document, not a NumPy .npy file. | Private ndarx JSON format; not interoperable with NumPy .npy. |
| `np.load` | `load(path)` | ⚠️ subset / analogue | Intentional analogue only: reads the private ndarx JSON document, not NumPy .npy files. | Private ndarx JSON format; not interoperable with NumPy .npy. |
| `np.savez` | `savez` | ⚠️ subset / analogue | Intentional analogue only: writes a private JSON archive, not a NumPy .npz archive. | Private ndarx JSON archive; not interoperable with NumPy .npz. |
| `np.savez_compressed` | `savez_compressed` | ⚠️ subset / analogue | Intentional analogue only: gzip-compresses a private JSON archive, not a NumPy .npz archive. | Gzipped private ndarx JSON archive; not interoperable with NumPy .npz. |
| `np.load(... .npz)` | `loadz` | ⚠️ subset / analogue | Intentional analogue only: reads a private ndarx JSON archive, not a NumPy .npz archive. | Private ndarx JSON archive reader; not interoperable with NumPy .npz. |
| `np.loadtxt` | `loadtxt` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.savetxt` | `savetxt` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.genfromtxt` | `genfromtxt(path, opts?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Missing value handling supported. |
| `np.memmap` | `memmap (throwing stub)` | 🚫 intentionally omitted | Unsupported: the export is a throwing stub, not memory-mapped array support. | Exported diagnostic stub always throws. Memory mapping is outside the v0.1 product contract. |
| `np.lib.npyio.NpzFile` | `NpzFile / npzfile(path)` | ⚠️ subset / analogue | Intentional analogue only: wraps a private ndarx JSON archive, not a NumPy .npz archive. | Lazy private ndarx archive object; not interoperable with NumPy .npz. |
| `np.fromregex` | `fromregex(path, regexp, dtype?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Regex capture groups parsed into numeric arrays (structured dtypes are not supported). |
| `ndarray.tofile` | `a.tofile(path, { sep? })` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Binary writer for core numeric dtypes and text mode via separator option. |

## Memory

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `ndarray.flags` | `a.isCContiguous / a.isFContiguous / a.isView` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.shares_memory` | `a.sharesMemory(b)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.may_share_memory` | `a.mayShareMemory(b)` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `Buffer interop` | `toTypedArray / fromTypedArray / toBuffer / fromBuffer` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `Stream interop` | `fromStream / toStream` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |

## Logic

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.logical_and` | `logicalAnd` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.logical_or` | `logicalOr` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.logical_xor` | `logicalXor` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.logical_not` | `logicalNot` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.allclose` | `allclose` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.isclose` | `isclose` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |

## Set Routines

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.isin` | `isin` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.in1d` | `in1d` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.intersect1d` | `intersect1d` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.union1d` | `union1d` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.setdiff1d` | `setdiff1d` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.setxor1d` | `setxor1d` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |

## Bitwise

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.bitwise_and` | `bitwiseAnd` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.bitwise_or` | `bitwiseOr` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.bitwise_xor` | `bitwiseXor` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.bitwise_invert` | `bitwiseInvert` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.left_shift` | `leftShift` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.right_shift` | `rightShift` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |

## String

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.char.* string routines` | `char.*` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | add, multiply, upper, lower, capitalize, strip, count, find, replace, etc. |

## Datetime

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.datetime_as_string` | `datetime_as_string` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | JS Date-based implementation. |
| `np.busday_offset` | `busday_offset` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | JS Date-based implementation. |
| `np.busday_count` | `busday_count` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | JS Date-based implementation. |
| `np.is_busday` | `is_busday` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | JS Date-based implementation. |

## Polynomial

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.poly* legacy polynomial functions` | `polynomial.polyval / polyfit / polyder / polyint / roots` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `numpy.polynomial.* classes` | `polynomial.*` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | Functional API (no Polynomial class objects). |

## Window Functions

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.bartlett` | `bartlett` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.hanning` | `hanning` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.hamming` | `hamming` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.blackman` | `blackman` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.kaiser` | `kaiser` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |

## Masked Arrays

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.ma masked arrays` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Not applicable — use boolean masking via booleanMask (intentional deviation). |

## Error Handling

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.errstate` | `errstate` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.seterr` | `seterr` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.geterr` | `geterr` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |

## Exceptions

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `numpy.exceptions.* (AxisError, DTypePromotionError, etc.)` | `exceptions.NumpyError / AxisError / DTypePromotionError` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |

## Automatic Domain Math

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.emath.sqrt` | `emath.sqrt` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns complex objects for negative inputs. |
| `np.emath.log` | `emath.log` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns complex objects for negative inputs. |
| `np.emath.power` | `emath.power` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns complex objects for negative inputs. |
| `np.emath.arccos` | `emath.arccos` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns complex objects for negative inputs. |
| `np.emath.arcsin` | `emath.arcsin` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns complex objects for negative inputs. |

## Functional Programming

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.apply_along_axis` | `applyAlongAxis` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.apply_over_axes` | `apply_over_axes` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.vectorize` | `vectorize` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.frompyfunc` | `frompyfunc` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.piecewise` | `piecewise` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.select` | `select(condlist, choicelist, default?)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |

## Miscellaneous

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.convolve` | `convolve` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | 1-D with full/same/valid modes. |
| `np.correlate` | `correlate` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | 1-D with full/same/valid modes. |
| `np.interp` | `interp` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.i0` | `i0(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Modified Bessel i0 helper for array inputs. |
| `np.sinc` | `sinc(a)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.unwrap` | `unwrap` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.angle` | `angle` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.nan_to_num` | `nanToNum` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |
| `np.real_if_close` | `real_if_close` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.packbits` | `packbits` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.unpackbits` | `unpackbits` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | — |
| `np.setbufsize` | `setbufsize(size)` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Advisory JS-level ufunc buffer-size tuning helper. |
| `np.getbufsize` | `getbufsize()` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Returns current advisory JS-level ufunc buffer size. |
| `np.get_include` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | NumPy C-header location helper is not applicable in ndarx JS runtime (intentional deviation). |
| `np.show_config` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Build-time config introspection helper is not applicable in ndarx JS runtime (intentional deviation). |
| `np.show_runtime` | `show_runtime()` | ✅ analogue exists | High: naming and primary parameters closely mirror NumPy. | Reports backend tier/flavor and Node runtime/build info. |
| `np.info` | `info (stub)` | 🚫 intentionally omitted | Unsupported: placeholder only, without NumPy introspection behavior. | Placeholder string helper, not NumPy introspection. Introspection helpers are outside the v0.1 contract. |
| `np.source` | `source (stub)` | 🚫 intentionally omitted | Unsupported: placeholder only, without NumPy introspection behavior. | Placeholder source-string helper, not NumPy introspection. Introspection helpers are outside the v0.1 contract. |
| `np.lookfor` | `lookfor (stub)` | 🚫 intentionally omitted | Unsupported: placeholder only, without NumPy documentation-search behavior. | Placeholder string helper, not NumPy documentation search. Introspection helpers are outside the v0.1 contract. |

## Testing

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.testing.* assertions` | `testing.assert_array_equal / assert_allclose / etc.` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | — |

## Typing

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `numpy.typing (NDArray, DTypeLike, etc.)` | `NDArray / NumpyDTypeLike / AxisLike / ShapeLike / NumpyArrayLike / NumpyFromBufferOptions` | ✅ analogue exists | A related ndarx export exists; behavioral equivalence is not established by this inventory. | NumPy-like TS aliases exported from public API. |

## Array API Standard

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `Array API standard namespace (__array_namespace__)` | `array_api.__array_namespace_info__() (stub)` | 🚫 intentionally omitted | Unsupported: metadata placeholder only; no Array API conformance claim. | Metadata placeholder only; ndarx has not run the Array API conformance suite and does not claim Array API conformance. |
| `Array API data exchange (np.from_dlpack)` | `from_dlpack / to_dlpack (JS copy helpers)` | 🚫 intentionally omitted | Unsupported: private copied JS object, not the DLPack protocol. | Copies shape/dtype/data through a private JavaScript object. This is not DLPack and makes no DLPack interoperability claim. |

---

## How to Read This Matrix

- **✅ Analogue exists (broad-inventory status)** — A related ndarx export exists. This status alone makes no NumPy-parity claim.
- **⚠️ Subset / analogue (broad-inventory status)** — Some related behavior exists, but the API, format, arguments, or edge cases differ.
- **❌ Unsupported** — Not yet available in ndarx.
- **🚫 Intentionally omitted** — Outside the current product contract; a diagnostic or throwing stub may still be exported.

Only a `parity-tested` record in `docs/tier1-compatibility.json` may be described as NumPy-compatible, and only for that record's explicit scope.

## Intentional Deviations from NumPy

These are deliberate design choices, not bugs:

1. **Saturating integer casts** — ndarx uses saturating semantics instead of C-style wrapping for float→int casts.
2. **`empty()` is zero-filled** — For safety, unlike NumPy's truly uninitialized memory.
3. **`where_` trailing underscore** — Historical API naming retained for compatibility with existing ndarx callers; `where` is not a JavaScript reserved word.
4. **Element-based strides** — JS API exposes strides in elements, not bytes.
5. **Private persistence formats** — `save/load` use ndarx JSON and `savez*` use private JSON/gzip archives; none are NumPy `.npy`/`.npz` interchange.
6. **FFT returns split complex** — `{ real, imag }` instead of complex arrays (JS has no native complex type).
7. **`dot` integer overflow** — Wrapping (same as NumPy) but deterministic across platforms.

## Manual Notes (Preserved Across Regeneration)

<!-- MANUAL_NOTES_START -->
Connection and dependency documentation for parity + matrix generation lives in:
`docs/validation-dependency-map.md`
<!-- MANUAL_NOTES_END -->

## Benchmark Infrastructure

For the current benchmark contract, regression-baseline policy, and report-only workflow, see [`docs/benchmarking.md`](benchmarking.md).

## Regenerating This Matrix

```bash
node scripts/generate-compat-matrix.mjs
# Inventory/status-only update (preserves the committed benchmark snapshot)
node scripts/generate-compat-matrix.mjs --inventory-only
# Fast mode (caps benchmarks at 100K and uses 1 sample per metric)
node scripts/generate-compat-matrix.mjs --fst
```
