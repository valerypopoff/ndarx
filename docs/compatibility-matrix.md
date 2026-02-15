# NumPy Compatibility & Performance Matrix

> **Auto-generated** by `scripts/generate-compat-matrix.mjs` on 2026-02-15.
> Do not edit manually — re-run the script to update.
> Recommended command: `node scripts/generate-compat-matrix.mjs --quiet --python-bin python`

## Summary

| Status | Count | Percentage |
|--------|-------|------------|
| ✅ Implemented | 453 | 97.0% |
| ⚠️ Partial | 0 | 0.0% |
| ❌ Unsupported (not intentionally omitted) | 0 | 0.0% |
| 🚫 Intentionally omitted (JS runtime constraints) | 14 | 3.0% |
| **Total tracked** | **467** | |

**Test coverage:** 1549 test definitions across 39 test files (runtime count is higher due to parameterized tests).

**NumPy reference baseline:** validated against the stable NumPy documentation topic index (v2.4 docs) during generation updates.

**Benchmark environment:** win32 x64, Node v18.20.8, Python bin python, ndarx 0.0.1 native release build, Vitest bench v2.1.9, mean of 5 samples per metric.
JS competitor packages: `ndarray@1.0.19`, `ndarray-ops@1.2.2`, `ndarray-gemm@1.0.0`, `numjs@0.16.1`, `@tensorflow/tfjs@4.22.0`, `ml-matrix@6.12.1`, `mathjs@14.9.1`, `fft.js@4.0.4`. NumPy 2.2.6 (Python 3.12.6).
All performance sections include ndarx, NumPy, and JS ndarray-ecosystem rows. `N/A` means no direct equivalent API exists, a required runtime dependency is unavailable, or benchmark execution failed (reason shown inline). Dtype/runtime parity caveat: ndarx/NumPy/Float64Array/ndarray-ops rows use float64-oriented paths where applicable, while TensorFlow.js CPU benchmarks use float32 kernels (tfjs core does not provide float64 kernels). Threading caveat: ndarx and NumPy may use multi-threaded kernels depending on backend/environment; thread counts are not pinned by this script.

---

## Constants

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.pi` | `pi` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Exported as NumPy-style constants. |
| `np.e` | `e` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Exported as NumPy-style constants. |
| `np.euler_gamma` | `euler_gamma` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Exported as NumPy-style constants. |
| `np.inf` | `inf` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Exported as NumPy-style constants. |
| `np.nan` | `nan` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Exported as NumPy-style constants. |

## Creation

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.array` | `array(data, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Nested & flat forms supported. |
| `np.zeros` | `zeros(shape, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.ones` | `ones(shape, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.full` | `full(shape, value, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.empty` | `empty(shape, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Zero-filled for safety (see Deviations). |
| `np.arange` | `arange(start, stop?, step?, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linspace` | `linspace(start, stop, num?, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.eye` | `eye(n, m?, k?, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.diag` | `diag(a, k?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | 1-D→2-D and 2-D→1-D. |
| `np.diagflat` | `diagflat(a, k?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.tri` | `tri(n, m?, k?, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.tril` | `tril(a, k?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.triu` | `triu(a, k?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.zeros_like` | `zerosLike(a, dtype?)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.ones_like` | `onesLike(a, dtype?)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.empty_like` | `emptyLike(a, dtype?)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.full_like` | `fullLike(a, value, dtype?)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.tile` | `tile(a, reps)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.repeat` | `repeat(a, repeats, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.meshgrid` | `meshgrid(...xi)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fromiter` | `fromiter(iter, dtype?, count?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.frombuffer` | `frombuffer(buffer, { dtype?, count?, offset? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | NumPy-style defaults and options; returns 1-D array. |
| `np.fromfile` | `fromstring(str, { sep? })` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Text parsing via fromstring. |
| `np.fromstring` | `fromstring(str, { sep? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fromfunction` | `fromfunction(fn, shape, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.identity` | `eye(n)` | ✅ implemented | High: same behavior, different API name. | Equivalent semantics via eye(n). |
| `np.bmat` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Matrix-construction helper is intentionally not provided with matrix-class semantics in ndarx (intentional deviation). |
| `np.asarray` | `asarray(a, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.asanyarray` | `asanyarray(a, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.asarray_chkfinite` | `asarray_chkfinite(a, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | NumPy-compatible constructor that rejects NaN and infinite values. |
| `np.asmatrix` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Matrix class semantics are intentionally not provided (intentional deviation). |
| `np.ascontiguousarray` | `ascontiguousarray(a, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.asfortranarray` | `asfortranarray(a, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.require` | `require(a, { dtype?, requirements? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.atleast_1d` | `atleast_1d(...a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.atleast_2d` | `atleast_2d(...a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.atleast_3d` | `atleast_3d(...a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.logspace` | `logspace(start, stop, num?, endpoint?, base?, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.geomspace` | `geomspace(start, stop, num?, endpoint?, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.indices` | `indices(dimensions, dtype?, sparse?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.ix_` | `ix_(...args)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.ogrid` | `ogrid(...sliceSpecs)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Slice specs use tuple or "start:stop:step" strings. |
| `np.mgrid` | `mgrid(...sliceSpecs)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Slice specs use tuple or "start:stop:step" strings. |
| `np.vander` | `vander(x, N?, increasing?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |

### Creation — Performance

*Array creation throughput with explicit cross-library coverage.*

**Array creation — float64, 1K elements**

| Library | `zeros` | `arange` | `linspace` | `array` from JS data |
|---|---:|---:|---:|---:|
| **ndarx** | 138,398 | 107,196 | 105,356 | 55,026 |
| TensorFlow.js | 114,543 | 41,338 | 43,655 | N/A (no direct array-from-JS-data API) |
| mathjs | 259,276 | 21,037 | N/A (no direct linspace API in mathjs core) | 57,936 |
| ndarray + ndarray-ops | N/A (no unified creation API in ndarray-ops) | N/A (constructor-level, no parity harness yet) | N/A (no native linspace helper) | N/A (constructor-level, no parity harness yet) |
| numjs | 99,914 | 71,379 | N/A (no direct linspace API in numjs 0.16.1) | 382,202 |
| NumPy | 1,489,218 | 836,038 | 101,416 | 23,401 |

> Cross-library rows are generated at matrix build time from local benchmark runs. TensorFlow.js uses CPU backend.

## Array Manipulation

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.reshape` | `reshape(a, shape)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Also via a.reshape(shape). |
| `np.ravel` | `ravel(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns 1-D array. |
| `np.squeeze` | `squeeze(a, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.expand_dims` | `expandDims(a, axis)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.swapaxes` | `swapaxes(a, axis1, axis2)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.moveaxis` | `moveaxis(a, source, destination)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.broadcast_to` | `broadcastTo(a, shape)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.broadcast_arrays` | `broadcastArrays(...arrays)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.broadcast` | `broadcast(...arrays)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Lightweight broadcast iterator object exposing shape and JS iteration over tuples. |
| `np.broadcast_shapes` | `broadcast_shapes(...shapes)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Pure shape-only broadcast resolution helper following NumPy rules. |
| `np.flip` | `flip` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fliplr` | `fliplr` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.flipud` | `flipud` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.rot90` | `rot90(a, k?, axes?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.roll` | `roll(a, shift, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.transpose(a, axes?)` | `transpose(a, axes?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.rollaxis` | `rollaxis(a, axis, start?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.permute_dims` | `permute_dims(a, axes?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.matrix_transpose` | `matrix_transpose(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.copy` | `a.copy()` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Equivalent copy semantics via ndarray method. |
| `np.copyto` | `copyto(dst, src, { casting?, where? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Broadcasted in-place copy with optional casting rule and where-mask. |
| `np.delete` | `delete(a, obj, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.insert` | `insert(a, obj, values, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.append` | `append(a, values, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.resize` | `resize(a, newShape)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Resize follows NumPy-style repeat semantics. |
| `np.trim_zeros` | `trim_zeros(filt, trim?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.pad` | `pad(a, pad_width, mode?, kwargs?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Supports constant, edge, and reflect modes. |

### Array Manipulation — Performance

*View/copy throughput with explicit cross-library comparability status.*

**Views and copies — comparability matrix**

| Library | `transpose` view (100x100) | `reshape` (10K -> 100x100) | `sliceAxis [::2]` (100K) | `copy()` (1K) | `flatten()` transposed (100x100) | `astype` int32 (10K) |
|---|---:|---:|---:|---:|---:|---:|
| **ndarx** | 553,272 | 457,327 | 513,089 | 305,547 | 17,682 | 16,028 |
| ndarray + ndarray-ops | N/A (view APIs differ; no parity harness yet) | N/A (reshape semantics differ; no parity harness yet) | N/A (slice helper mismatch; no parity harness yet) | N/A (copy helper mismatch; no parity harness yet) | N/A (flatten helper mismatch; no parity harness yet) | N/A (dtype cast helper mismatch; no parity harness yet) |
| numjs | 256,921 | 324,387 | 217,417 | 247,531 | 5,644 | N/A (no direct astype API in numjs 0.16.1) |
| NumPy | 5,896,889 | 3,580,934 | 4,481,285 | 1,281,980 | 113,456 | 127,267 |

> This section auto-populates cross-library values from local benchmark probes; unsupported APIs remain explicit N/A with reasons.

## Data Types

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.dtype (14 core types)` | `dtypes.*` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | bool, int8/16/32/64, uint8/16/32/64, float16/32/64, complex64/128. |
| `np.intp` | `intp` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Mapped to int32 for JS runtime. |
| `np.uintp` | `uintp` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Mapped to uint32 for JS runtime. |
| `np.longdouble` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Not applicable to JS runtime (intentional deviation). |
| `np.clongdouble` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Not applicable to JS runtime (intentional deviation). |
| `np.bytes_` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Non-numeric dtype not applicable to JS runtime (intentional deviation). |
| `np.str_` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Non-numeric dtype not applicable to JS runtime (intentional deviation). |
| `np.void_` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Non-numeric dtype not applicable to JS runtime (intentional deviation). |
| `np.object_` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Non-numeric dtype not applicable to JS runtime (intentional deviation). |
| `np.datetime64` | `datetime_as_string / busday_*` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | JS Date-based helpers; no native dtype (intentional deviation). |
| `np.timedelta64` | `datetime_as_string / busday_*` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | JS Date-based helpers; no native dtype (intentional deviation). |
| `Structured / record dtypes` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Not applicable to JS runtime (intentional deviation). |
| `Subarray / flexible dtypes` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Not applicable to JS runtime (intentional deviation). |
| `Endianness-aware dtype descriptors` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Not applicable to JS runtime (intentional deviation). |
| `np.can_cast` | `can_cast` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | NumPy-style cast checks. |
| `np.promote_types` | `promote_types` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | NumPy-style type promotion rules. |
| `np.result_type` | `result_type` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | NumPy-style result type inference. |
| `np.finfo` | `finfo` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Machine limits for float16/32/64. |
| `np.iinfo` | `iinfo` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Machine limits for all integer types. |
| `NEP 50 type promotion` | `Automatic` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Full NEP 50 including JS weak scalar rule. |
| `ndarray.astype` | `a.astype(dtype)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Saturating casts (see Deviations). |

## Properties

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.shape` | `a.shape` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Shape helper is available as ndarray property. |
| `np.ndim` | `a.ndim` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Dimension-count helper is available as ndarray property. |
| `np.size` | `a.size` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Element-count helper is available as ndarray property. |
| `ndarray.shape` | `a.shape` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.strides` | `a.strides` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Element-based (not byte-based) in JS API. |
| `ndarray.ndim` | `a.ndim` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.size` | `a.size` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.dtype` | `a.dtype` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.nbytes` | `a.nbytes` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.itemsize` | `a.itemSize` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.real` | `real_if_close(z)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Via ComplexArray helper. |
| `ndarray.imag` | `angle(z)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Via ComplexArray helper. |
| `ndarray.base` | `a.isView` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | isView boolean; no base reference (intentional deviation). |
| `ndarray.T` | `a.T` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Always a view. |

## Shape Manipulation

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `ndarray.reshape` | `a.reshape(shape)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | View when C-contiguous, copy otherwise. |
| `ndarray.transpose` | `a.T / transpose(a)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `ndarray.flatten` | `a.flatten()` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Always C-order copy. |
| `ndarray.ravel` | `ravel(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Free function form. |
| `ndarray.squeeze` | `squeeze(a, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Free function form. |
| `ndarray.swapaxes` | `swapaxes(a, ax1, ax2)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Free function form. |
| `ndarray.copy` | `a.copy()` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.item` | `a.item(indices)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.tolist` | `a.tolist()` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `ndarray.flat` | `a.flat` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Read-only flat iterator property with JS iteration semantics. |
| `ndarray.sort` | `sort(a, { axis? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Equivalent behavior is available via sort(...) free function. |

## Indexing

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `a[i]  (integer)` | `a.indexAxis(axis, i)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `a[start:stop:step]` | `a.sliceAxis(axis, start, stop, step)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `a[i, j:k, ...]` | `a.getItem("i, j:k, ...")` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | String-based and structured spec indexing. |
| `np.newaxis` | `newaxis` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `Ellipsis (...)` | `ellipsis` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `a[bool_mask]` | `a.booleanMask(mask)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Returns 1-D copy. |
| `a[[0,2,4]]  (fancy)` | `a.take(indices, axis)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Returns copy. |
| `a[idx] = value` | `a.setItemScalar / setSliceScalar / setSliceArray` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `a[mask] = value` | `a.setBooleanMaskScalar(mask, v)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.take_along_axis` | `takeAlongAxis` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.put_along_axis` | `putAlongAxis` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.take` | `take(a, indices, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.nonzero` | `nonzero(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.argwhere` | `argwhere(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.flatnonzero` | `flatnonzero(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.extract` | `extract(condition, a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.choose` | `choose(a, choices, mode?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.compress` | `compress(condition, a, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.ravel_multi_index` | `ravel_multi_index(multi_index, dims, mode?, order?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.unravel_index` | `unravel_index(indices, dims, order?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.diag_indices` | `diag_indices(n, ndim?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.diag_indices_from` | `diag_indices_from(arr)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.mask_indices` | `mask_indices(n, mask_func, k?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.tril_indices` | `tril_indices(n, k?, m?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.tril_indices_from` | `tril_indices_from(arr, k?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.triu_indices` | `triu_indices(n, k?, m?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.triu_indices_from` | `triu_indices_from(arr, k?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.place` | `place(arr, mask, vals)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.put` | `put(arr, ind, v, mode?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.putmask` | `putmask(arr, mask, values)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fill_diagonal` | `fill_diagonal(a, val, wrap?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |

### Indexing — Performance

*Indexing/selection throughput with explicit cross-library comparability status.*

**Indexing operations — comparability matrix**

| Library | `getItem("::2")` 1-D slice (100K) | `getItem("10:50,20:80")` 2-D slice (100x100) | `getItem("...,0")` 2-D ellipsis (100x100) | `booleanMask` 50% true (1K) | `take` 1K indices (100K source) | `getItem([[rows],[cols]])` paired fancy (1K picks) |
|---|---:|---:|---:|---:|---:|---:|
| **ndarx** | 353,655 | 292,968 | 234,901 | 83,836 | 3,020 | 4,897 |
| ndarray + ndarray-ops | N/A (no NumPy-like string indexing API) | N/A (no NumPy-like string indexing API) | N/A (no NumPy-like string indexing API) | N/A (no boolean-mask helper in ndarray-ops) | N/A (no direct take helper in ndarray-ops core) | N/A (no paired fancy indexing helper in ndarray-ops core) |
| numjs | 287,390 | 271,716 | 273,848 | N/A (no direct boolean-mask indexing API in numjs 0.16.1) | N/A (no direct take API in numjs 0.16.1) | N/A (no paired fancy indexing API in numjs 0.16.1) |
| NumPy | 4,511,110 | 2,449,788 | 5,164,831 | 227,650 | 194,784 | 154,540 |

> Indexing APIs differ substantially across JS ndarray libraries; N/A is used instead of synthetic mappings to avoid misleading comparisons.

## Iteration

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.nditer` | `nditer(arrays, { order?, readonly? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Read-only iterator contract with 'C'/'F' order and JS iterator protocol. |
| `np.ndenumerate` | `ndenumerate(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Yields [indexTuple, value] pairs in C-order. |
| `np.ndindex` | `ndindex(shape)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Generates index tuples for the provided shape in C-order. |
| `np.nested_iters` | `nested_iters(arrays, opts?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Compatibility shim exposing outer iterator plus per-operand iterators. |
| `np.flatiter` | `flatiter(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Read-only flat iterator helper over array elements in C-order. |
| `np.iterable` | `iterable(x)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns whether input implements the JS iteration protocol. |

## Ufuncs

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.add` | `add(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Broadcasting + out= support. |
| `np.positive` | `positive(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.reciprocal` | `reciprocal(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.subtract` | `subtract(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.multiply` | `multiply(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.divide` | `divide(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | True division (always float result for int inputs). |
| `np.power` | `power(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.negative` | `negative(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.abs` | `abs(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.absolute` | `abs(a)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Alias mapped to abs. |
| `np.sqrt` | `sqrt(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.square` | `square(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.exp` | `exp(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.log` | `log(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.log2` | `log2` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.log10` | `log10` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.log1p` | `log1p` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.expm1` | `expm1` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.exp2` | `exp2(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.logaddexp` | `logaddexp(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Numerically stable log-sum-exp form. |
| `np.logaddexp2` | `logaddexp2(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Numerically stable base-2 log-sum-exp form. |
| `np.equal` | `equal` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns bool dtype. |
| `np.not_equal` | `notEqual` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Returns bool dtype. |
| `np.less` | `less` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns bool dtype. |
| `np.less_equal` | `lessEqual` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Returns bool dtype. |
| `np.greater` | `greater` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns bool dtype. |
| `np.greater_equal` | `greaterEqual` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Returns bool dtype. |
| `np.where` | `where_(cond, x, y)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Trailing underscore (JS reserved word). |
| `np.clip` | `a.clip(min, max) / clipArray(a, min, max)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `out= parameter` | `addInto / subtractInto / multiplyInto / divideInto` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Also via add(a, b, { out }). |
| `In-place +=, -=, *=, /=` | `a.addInPlace(b) etc.` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.sin` | `sin` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.cos` | `cos` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.tan` | `tan` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.arcsin` | `arcsin` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.arccos` | `arccos` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.arctan` | `arctan` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.arctan2` | `arctan2` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.sinh` | `sinh` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.cosh` | `cosh` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.tanh` | `tanh` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.arcsinh / np.asinh` | `arcsinh(a) / asinh(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.arccosh / np.acosh` | `arccosh(a) / acosh(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.arctanh / np.atanh` | `arctanh(a) / atanh(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.isfinite` | `isfinite` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.isnan` | `isnan` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.isinf` | `isinf` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.sign` | `sign` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.signbit` | `signbit` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.copysign` | `copysign(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.frexp` | `frexp(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns [mantissa, exponent] arrays. |
| `np.ldexp` | `ldexp(a, exp)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.nextafter` | `nextafter(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.spacing` | `spacing(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.gcd` | `gcd(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.lcm` | `lcm(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fmod` | `fmod` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.mod` | `mod` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.remainder` | `remainder` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.floor_divide` | `floor_divide(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.float_power` | `float_power(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.modf` | `modf(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns [fractional, integral] arrays. |
| `np.divmod` | `divmod(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns [quotient, remainder] arrays. |
| `np.floor` | `floor` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.ceil` | `ceil` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.round` | `round` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.around` | `round` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Alias semantics are provided via round. |
| `np.rint` | `rint(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Rounds to nearest even for half-way cases. |
| `np.fix` | `fix(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.trunc` | `trunc(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.maximum` | `maximum` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.minimum` | `minimum` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fmax` | `fmax` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fmin` | `fmin` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.heaviside` | `heaviside(x1, x2)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.real` | `real(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.imag` | `imag(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.conj / np.conjugate` | `conj(a) / conjugate(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |

### Ufuncs — Performance

*Elementwise operations with cross-library comparison.*

**Elementwise add — float64, array + array**

| Library | 1K (ops/s) | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|---:|
| **ndarx** (alloc output) | 119,920 | 1,542 | 311 |
| **ndarx** `add(..., { out })` (prealloc) | 1,121,973 | 23,312 | 674 |
| TensorFlow.js | 14,579 | 199 | 21 |
| mathjs (alloc output) | 21,466 | 143 | 12 |
| ndarray-ops (prealloc) | 183,178 | 2,884 | 236 |
| numjs (alloc output) | 73,850 | 1,168 | 125 |
| Float64Array loop (prealloc) | 53,741 | 4,314 | 440 |
| NumPy `np.add` (alloc) | 1,058,674 | 19,727 | 305 |
| NumPy `np.add` (prealloc out=) | 1,218,814 | 21,687 | 665 |

> ndarx supports both alloc and preallocated out= paths; TensorFlow.js and numjs rows allocate output each call. ndarray-ops and Float64Array use pre-allocated buffers.

**Elementwise multiply — float64, array × array (cross-library)**

| Library | 1K (ops/s) | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 132,960 | 2,034 | 398 |
| TensorFlow.js | 15,223 | 172 | 16 |
| mathjs | 16,037 | 114 | 11 |
| NumPy | 1,016,774 | 20,340 | 218 |

> All libraries allocate output each call.

**Elementwise exp — float64, unary (cross-library)**

| Library | 1K (ops/s) | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 34,121 | 160 | 17 |
| TensorFlow.js | 24,106 | 496 | 49 |
| mathjs | 37,539 | 448 | 41 |
| NumPy | 38,212 | 154 | 17 |

> Transcendental functions are compute-bound; allocation overhead is secondary.

**Elementwise sin — float64, unary (cross-library)**

| Library | 1K (ops/s) | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 64,916 | 806 | 77 |
| TensorFlow.js | 17,499 | 169 | 17 |
| mathjs | 26,793 | 204 | 20 |
| NumPy | 117,863 | 1,336 | 103 |

**Fused multiply-add (`a*b + c`) — float64**

| Library / Form | 1K (ops/s) | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|---:|
| **ndarx** `add(multiply(a,b),c)` | 21,587 | 223 | 18 |
| **ndarx** `fma(a,b,c)` | 18,301 | 394 | 32 |
| NumPy `a*b+c` | 526,446 | 1,130 | 157 |

> Compares chained expression vs fused ndarx fma kernel. NumPy row uses the equivalent expression `a*b+c`.

**Elementwise operations — ndarx only (float64)**

| Operation | 1K (ops/s) | 100K (ops/s) | 10M (ops/s) |
|---|---:|---:|---:|
| `add` (array + array) | 140,060 | 1,952 | 73 |
| `multiply` (array × array) | 136,122 | 1,937 | 77 |
| `sqrt` | 125,316 | 1,865 | 87 |
| `abs` | 126,049 | 1,964 | 79 |
| `power` (array ** scalar) | 20,160 | 231 | 11 |

**Broadcasting throughput — ndarx (common shape patterns)**

| Operation | Shapes | ops/s |
|---|---:|---:|
| `add` | (10K,) + (1,) scalar broadcast | 15,666 |
| `add` | (100,100) + (100,) row broadcast | 16,307 |
| `add` | (100,100) + (100,1) column broadcast | 15,079 |
| `multiply` | (10,1,100) × (1,10,1) 3-D broadcast | 3,142 |

## Reductions

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.sum` | `sum(a, { axis?, keepdims? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Multi-axis supported. |
| `np.mean` | `mean(a, { axis?, keepdims? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.min` | `min(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.max` | `max(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.prod` | `prod(a, { axis?, keepdims? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.argmin` | `argmin(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.argmax` | `argmax(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.nansum` | `nansum` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.nanmean` | `nanmean` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.nanmin` | `nanmin` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.nanmax` | `nanmax` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.var` | `variance(a, { ddof?, axis? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.std` | `std(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.cumsum` | `cumsum(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.cumprod` | `cumprod(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.count_nonzero` | `countNonzero / countNonzeroWithAxis` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Full + axis/keepdims via countNonzeroWithAxis. |
| `np.ptp` | `ptp / ptpWithAxis` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Full + axis/keepdims via ptpWithAxis. |
| `np.nanargmin` | `nanargmin / nanargminWithAxis` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Full + axis/keepdims support. |
| `np.nanargmax` | `nanargmaxWithAxis` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Axis/keepdims support. |
| `np.median` | `median(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Full reduction only (no axis). |
| `np.percentile` | `percentile(a, q)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Supports axis parameter. |
| `np.quantile` | `quantile(a, q)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Supports axis parameter. |
| `np.average` | `average / averageWithAxis` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Weighted average with axis support. |
| `np.bincount` | `bincount` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.digitize` | `digitize` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.histogram2d` | `histogram2d` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.histogramdd` | `histogramdd` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.histogram` | `histogram(a, bins?, range?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.cov` | `cov(m)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.corrcoef` | `corrcoef(x)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.any` | `any / anyWithAxis` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Full + axis/keepdims support. |
| `np.all` | `all / allWithAxis` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Full + axis/keepdims support. |
| `np.nanmedian` | `nanmedian(a, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | NaN-aware median with axis support. |
| `np.nanstd` | `nanstd(a, { axis?, ddof?, keepdims?, out? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | NaN-aware std with ddof/axis support. |
| `np.nanvar` | `nanvar(a, { axis?, ddof?, keepdims?, out? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | NaN-aware variance with ddof/axis support. |
| `np.nanpercentile` | `nanpercentile(a, q, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | NaN-aware percentile with axis support. |
| `np.nanquantile` | `nanquantile(a, q, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | NaN-aware quantile with axis support. |
| `np.nanprod` | `nanprod(a, { axis?, keepdims?, out? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Treats NaN as multiplicative identity. |
| `np.nancumsum` | `nancumsum(a, { axis?, out? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Treats NaN as additive identity. |
| `np.nancumprod` | `nancumprod(a, { axis?, out? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Treats NaN as multiplicative identity. |
| `np.histogram_bin_edges` | `histogram_bin_edges(a, bins?, range?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Supports integer, explicit edge array, and common string strategies. |

### Reductions — Performance

*Reduction operations with cross-library comparison.*

**Sum reduction — float64, all elements**

| Library | 100K (ops/s) | 1M (ops/s) | 10M (ops/s) |
|---|---:|---:|---:|
| **ndarx** (parallel) | 19,671 | 3,231 | 229 |
| TensorFlow.js | 6,133 | 627 | 65 |
| mathjs | 692 | 71 | 5 |
| ndarray-ops | 8,540 | 874 | 88 |
| numjs | 8,177 | 828 | 79 |
| Float64Array loop | 6,454 | 522 | 55 |
| NumPy `np.sum` | 25,019 | 937 | 76 |

> ndarx uses parallel reduction (Rayon) for large arrays. NumPy/JS rows are measured as configured by their local runtime/backends; this script does not force thread pinning across libraries.

**Mean reduction — float64, all elements (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) | 10M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 18,129 | 2,361 | 201 |
| TensorFlow.js | 381 | 36 | 3 |
| mathjs | 562 | 56 | 4 |
| NumPy | 26,188 | 1,001 | 87 |

**Min reduction — float64, all elements (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) | 10M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 8,957 | 2,464 | 206 |
| TensorFlow.js | 4,260 | 401 | 42 |
| mathjs | 499 | 51 | 5 |
| NumPy | 47,303 | 2,862 | 212 |

**Max reduction — float64, all elements (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) | 10M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 11,343 | 2,857 | 224 |
| TensorFlow.js | 4,568 | 472 | 45 |
| mathjs | 381 | 36 | 4 |
| NumPy | 48,490 | 2,775 | 194 |

**Std reduction — float64, all elements (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) | 10M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 4,657 | 447 | 43 |
| TensorFlow.js | 61 | 6 | 1 |
| mathjs | 117 | 11 | 1 |
| NumPy | 6,643 | 139 | 15 |

**Variance reduction — float64, all elements (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) | 10M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 4,516 | 430 | 44 |
| TensorFlow.js | 59 | 6 | 1 |
| mathjs | 124 | 11 | 1 |
| NumPy | 7,474 | 161 | 13 |

**Reductions — ndarx only (float64)**

| Operation | 1K (ops/s) | 100K (ops/s) | 10M (ops/s) |
|---|---:|---:|---:|
| `sumAll` | 1,215,614 | 18,399 | 233 |
| `meanAll` | 1,868,355 | 18,703 | 236 |
| `minAll` | 741,790 | 10,645 | 182 |
| `maxAll` | 834,858 | 11,023 | 200 |
| `argminAll` | 737,637 | 11,444 | 248 |
| `argmaxAll` | 725,675 | 10,400 | 287 |

**Cumulative sum — float64 (cross-library)**

| Library | 1K (ops/s) | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|---:|
| **ndarx** `cumsum` | 121,662 | 1,927 | 402 |
| ndarray + ndarray-ops | N/A (no built-in cumulative sum helper) | N/A (no built-in cumulative sum helper) | N/A (no built-in cumulative sum helper) |
| numjs | N/A (no built-in cumulative sum helper in numjs 0.16.1) | N/A (no built-in cumulative sum helper in numjs 0.16.1) | N/A (no built-in cumulative sum helper in numjs 0.16.1) |
| Float64Array loop (prealloc) | 66,600 | 3,779 | 387 |
| NumPy `np.cumsum` | 210,443 | 3,742 | 225 |

> Cumsum is inherently sequential. At 1M: ndarx 402 ops/s (allocates output each call) vs Float64Array loop 387 ops/s (pre-allocated) vs NumPy 225 ops/s (allocates). ndarx pays FFI + Rust allocation overhead per call.

## Sorting

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.sort` | `sort(a, { axis? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.argsort` | `argsort(a, { axis? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.searchsorted` | `searchsorted(a, v, side?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.unique` | `unique(a) / uniqueWithIndices(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.partition` | `partition(a, kth)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Flattened 1-D partition. |
| `np.argpartition` | `argpartition(a, kth)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Flattened 1-D partition. |
| `np.lexsort` | `lexsort(keys)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.sort_complex` | `sortComplex(a)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.unique(..., return_index/return_inverse/return_counts, axis)` | `unique(a, { axis?, return_*? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.searchsorted(..., sorter=...)` | `searchsorted(a, v, side?, sorter?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |

### Sorting — Performance

*Sort throughput with cross-library comparison.*

**Sort — float64 (returns sorted copy)**

| Library | 1K (ops/s) | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 52,673 | 214 | 15 |
| ndarray + ndarray-ops | N/A (no dedicated sort helper; would require custom data-layer benchmark) | N/A (no dedicated sort helper; would require custom data-layer benchmark) | N/A (no dedicated sort helper; would require custom data-layer benchmark) |
| numjs | N/A (no dedicated sort API in numjs 0.16.1) | N/A (no dedicated sort API in numjs 0.16.1) | N/A (no dedicated sort API in numjs 0.16.1) |
| Float64Array slice().sort() | 15,122 | 89 | 7 |
| NumPy `np.sort` | 132,586 | 866 | 59 |

> All competitors sort a shuffled copy of the same size. ndarx uses Rust pdqsort, Float64Array uses V8 TimSort, NumPy uses C introsort.

## Concatenation

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.concatenate` | `concatenate(arrays, { axis? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.concat` | `concatenate(arrays, { axis? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Equivalent behavior via concatenate helper. |
| `np.stack` | `stack(arrays, { axis? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.vstack` | `vstack(arrays)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.hstack` | `hstack(arrays)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.dstack` | `dstack(arrays)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.column_stack` | `columnStack(arrays)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.row_stack` | `rowStack(arrays)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.split` | `split(a, indices)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.array_split` | `splitEqual(a, n)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.vsplit` | `vsplit(a, n)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.hsplit` | `hsplit(a, n)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.dsplit` | `dsplit(a, indicesOrSections)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.unstack` | `unstack(a, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.block` | `block(arrays)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Recursive nested list assembly. |

### Concatenation — Performance

*Array join and split throughput with cross-library comparison.*

**Concatenate two arrays — float64**

| Library | 2×1K (ops/s) | 2×100K (ops/s) |
|---|---:|---:|
| **ndarx** `concatenate` | 57,815 | 2,294 |
| ndarray + ndarray-ops | N/A (no dedicated concatenate helper in ndarray-ops) | N/A (no dedicated concatenate helper in ndarray-ops) |
| numjs | 39,509 | 310 |
| Float64Array manual (set+set) | 325,029 | 2,020 |
| NumPy `np.concatenate` | 582,496 | 1,816 |

> Concatenation is allocation-dominated. Float64Array set() is a raw memory copy with no FFI overhead. At 2×100K, ndarx overhead from Rust allocation + FFI round-trip is visible.

## Linear Algebra

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.dot` | `dot(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Full N-D dispatch. |
| `np.matmul` | `matmul(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Batched broadcast supported. |
| `@ operator` | `matmul(a, b)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Batched broadcast supported. |
| `np.linalg.solve` | `linalg.solve(A, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.inv` | `linalg.inv(A)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.det` | `linalg.det(A)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.norm` | `linalg.norm(a, ord?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | 1-D: L2/L1/Inf. 2-D: Fro/1/Inf. |
| `np.linalg.svd` | `linalg.svd(A)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns [U, S, Vh]. |
| `np.linalg.qr` | `linalg.qr(A)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.cholesky` | `linalg.cholesky(A)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.lstsq` | `linalg.lstsq(A, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.pinv` | `linalg.pinv(A)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.matrix_rank` | `linalg.matrix_rank(A)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.eig` | `linalg.eig(A)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | General real square matrices. Returns split real/imag. |
| `np.linalg.eigh` | `linalg.eigh(A)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Delegates to eig for real symmetric matrices. |
| `np.linalg.eigvals` | `linalg.eigvals(A)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns { real, imag }. |
| `np.linalg.eigvalsh` | `linalg.eigvalsh(A)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.multi_dot` | `linalg.multiDot(arrays)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Sequential chain (no optimization). |
| `np.linalg.cond` | `linalg.cond(A, p?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Default p=2 via SVD. |
| `np.linalg.trace` | `linalg.trace(A, offset?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.diagonal` | `linalg.diagonal(a, offset?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.einsum` | `einsum(equation, ...operands)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Einstein summation with ellipsis support. |
| `np.vdot` | `vdot(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Flattened vector dot product. |
| `np.inner` | `inner(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Contracts over last dimensions. |
| `np.outer` | `outer(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Also available via linalg.outer(a, b). |
| `np.tensordot` | `tensordot(a, b, axes?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Also available via linalg.tensordot(a, b, axes?). |
| `np.kron` | `kron(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Also available via linalg.kron(a, b). |
| `np.cross` | `cross(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Also available via linalg.cross(a, b). |
| `np.vecdot` | `vecdot(a, b, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Vector dot over selected axis. |
| `np.matvec` | `matvec(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Matrix-vector helper over matmul kernel. |
| `np.vecmat` | `vecmat(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Vector-matrix helper over matmul kernel. |
| `np.einsum_path` | `einsum_path(equation, ...operands)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Greedy contraction-path summary helper. |
| `np.linalg.slogdet` | `linalg.slogdet(A)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.matrix_power` | `linalg.matrix_power(A, n)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.tensorinv` | `linalg.tensorinv(a, ind?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.tensorsolve` | `linalg.tensorsolve(a, b, axes?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.matrix_norm` | `linalg.matrix_norm(x, ord?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.vector_norm` | `linalg.vector_norm(x, ord?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.linalg.svdvals` | `linalg.svdvals(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |

### Linear Algebra — Performance

*Matrix multiply, dot product, and decompositions with cross-library comparison.*

**Matmul — float64, square matrices**

| Library | 64×64 (ops/s) | 256×256 (ops/s) | 512×512 (ops/s) |
|---|---:|---:|---:|
| **ndarx** (alloc output) | 9,958 | 1,131 | 160 |
| TensorFlow.js | 1,032 | 20 | 2 |
| ml-matrix | 2,544 | 42 | 6 |
| mathjs | 319 | 10 | N/A (mathjs benchmark did not produce a value) |
| ndarray-gemm (prealloc) | 1,467 | 25 | 3 |
| numjs (alloc output) | 1,886 | 28 | 3 |
| Float64Array triple loop (prealloc) | 1,530 | 27 | 3 |
| NumPy `np.matmul` | 61,099 | 2,200 | 359 |

> ndarx uses matrixmultiply crate (cache-oblivious); NumPy uses OpenBLAS/MKL. TensorFlow.js uses its CPU backend. ml-matrix is pure JS. ndarray-gemm and Float64Array triple-loop use pre-allocated output.

**Decompositions — float64, square matrices (cross-library)**

| Library / Operation | 64×64 (ops/s) | 128×128 (ops/s) |
|---|---:|---:|
| **ndarx** `linalg.svd` | 2,530 | 299 |
| ml-matrix `SVD` | 205 | 28 |
| NumPy `np.linalg.svd` | 733 | 91 |
| **ndarx** `linalg.inv` | 7,928 | 1,352 |
| ml-matrix `inverse` | 980 | 157 |
| mathjs `inv` | 68 | 8 |
| NumPy `np.linalg.inv` | 11,024 | 176 |
| **ndarx** `linalg.solve` | 31,672 | 6,453 |
| ml-matrix `solve` | 2,797 | 547 |
| mathjs `lusolve` | 235 | 46 |
| NumPy `np.linalg.solve` | 18,903 | 5,632 |
| **ndarx** `linalg.det` | 34,115 | 6,344 |
| ml-matrix `determinant` | 3,058 | 561 |
| mathjs `det` | 104 | 15 |
| NumPy `np.linalg.det` | 26,718 | 6,744 |

> ml-matrix is the most popular pure-JS linear algebra library (~270K weekly npm downloads). TensorFlow.js does not expose direct SVD/inv/solve APIs at the JS level.

**Dot product and matmul — ndarx only**

| Operation | Size | ops/s |
|---|---:|---:|
| `dot` (1-D inner) | 100 | 263,472 |
| `dot` (1-D inner) | 1K | 66,923 |
| `dot` (1-D inner) | 10K | 7,286 |
| `dot` (matrix-vector) | 100×100 · 100 | 12,681 |
| `dot` (matrix-vector) | 500×500 · 500 | 437 |
| `matmul` | 100×100 | 6,856 |
| `matmul` | 500×500 | 173 |
| `matmul` | 1000×1000 | 38 |

## Random

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.random.seed` | `random.seed(s)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Deterministic xorshift PRNG. |
| `np.random.rand` | `random.rand(...shape)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.randn` | `random.randn(...shape)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Box-Muller transform. |
| `np.random.randint` | `random.randint(low, high?, shape?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.choice` | `random.choice(a, size?, replace?, p?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Weighted without replacement supported. |
| `np.random.shuffle` | `random.shuffle(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | N-D shuffle along axis 0. |
| `np.random.permutation` | `random.permutation(x)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.Generator` | `Generator` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Generator with random/standard_normal/integers/normal/uniform. |
| `np.random.default_rng` | `default_rng(seed?)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Generator constructor helper. |
| `np.random.normal` | `random.normal(loc?, scale?, shape?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.uniform` | `random.uniform` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.binomial` | `random.binomial` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.poisson` | `random.poisson` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.beta` | `random.beta` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.gamma` | `random.gamma` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `Generator.choice(axis=..., shuffle=...)` | `Generator.choice(a, size?, replace?, p?, axis?, shuffle?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `Generator.integers(dtype=..., endpoint=...)` | `Generator.integers(low, high?, size?, { dtype?, endpoint? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `Generator.bytes` | `Generator.bytes(length)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns Uint8Array bytes. |
| `Generator.spawn` | `Generator.spawn(n)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Spawns independent child generators. |
| `Generator.permuted` | `Generator.permuted(x, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns permuted copy along selected axis. |
| `np.random.multivariate_normal` | `random.multivariate_normal(mean, cov, size?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Cholesky-based Gaussian sampling. |
| `np.random.exponential` | `random.exponential(scale?, size?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.random.standard_t` | `random.standard_t(df, size?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |

### Random — Performance

*Random number generation throughput with cross-library comparison.*

**Random generation — float64**

| Library / Distribution | 1K (ops/s) | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|---:|
| **ndarx** `random.rand` | 61,503 | 1,500 | 185 |
| **ndarx** `random.randn` | 28,206 | 471 | 52 |
| **ndarx** `random.randint` | 57,640 | 1,141 | 110 |
| TensorFlow.js `randomUniform` | 25,413 | 424 | 40 |
| TensorFlow.js `randomNormal` | 14,603 | 174 | 17 |
| NumPy `np.random.rand` | 108,768 | 1,303 | 86 |
| NumPy `np.random.randn` | 41,102 | 441 | 40 |
| NumPy `np.random.randint` | 60,543 | 1,206 | 115 |

> ndarx uses xorshift PRNG; NumPy uses PCG64. TensorFlow.js uses its own PRNG. ndarray-ops/numjs have no built-in random generation APIs.

## FFT

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.fft.fft` | `fft(a)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Returns { real, imag }. |
| `np.fft.ifft` | `ifft(a)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.fft.fft2` | `fft2(a)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.fft.rfft` | `rfft(a)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.fft.irfft` | `irfft(a, n?)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.fft.ifft2` | `ifft2(a)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.fft.fftn` | `fftn(a, axes?)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.fft.ifftn` | `ifftn` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.fft.rfftn` | `rfftn` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.fft.irfftn` | `irfftn` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.fft.fftfreq` | `fftfreq` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.fft.rfftfreq` | `rfftfreq` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.fft.fftshift` | `fftshift(a, axes?)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.fft.ifftshift` | `ifftshift(a, axes?)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.fft.hfft` | `hfft(a, n?)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Hermitian helper over irfft path. |
| `np.fft.ihfft` | `ihfft(a, n?)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Hermitian helper over rfft path. |

### FFT — Performance

*FFT throughput with cross-library comparison.*

**FFT — float64, 1-D (cross-library)**

| Library / Transform | 256-pt (ops/s) | 1024-pt (ops/s) | 4096-pt (ops/s) |
|---|---:|---:|---:|
| **ndarx** `fft` | 3,987 | 1,140 | 255 |
| **ndarx** `rfft` | 6,647 | 1,674 | 407 |
| fft.js `transform` | 289,275 | 82,222 | 19,353 |
| fft.js `realTransform` | 476,247 | 117,739 | 26,796 |
| NumPy `np.fft.fft` | 81,324 | 41,239 | 15,040 |
| NumPy `np.fft.rfft` | 88,648 | 61,120 | 16,682 |

> ndarx FFT is a pure-Rust Cooley-Tukey implementation. fft.js is a popular pure-JS FFT implementation. NumPy uses pocketfft (C). ndarray-ops, numjs, and TensorFlow.js CPU backend do not expose direct FFT APIs for 1-D real input.

## I/O

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.save` | `save(path, a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | ndarx JSON format (not .npy binary). |
| `np.load` | `load(path)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.savez` | `savez` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | JSON-based multi-array archives. |
| `np.savez_compressed` | `savez_compressed` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Compressed JSON archive via gzip; not NumPy .npz binary format. |
| `np.loadz (.npz equivalent)` | `loadz` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | ndarx JSON archive reader. |
| `np.loadtxt` | `loadtxt` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.savetxt` | `savetxt` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.genfromtxt` | `genfromtxt(path, opts?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Missing value handling supported. |
| `np.memmap` | `memmap (stub)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Stub that throws — not applicable to JS runtime (intentional deviation). |
| `np.lib.npyio.NpzFile` | `NpzFile / npzfile(path)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Lazy ndarx archive object; arrays materialize on first access by key. |
| `np.fromregex` | `fromregex(path, regexp, dtype?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Regex capture groups parsed into numeric arrays (structured dtypes are not supported). |
| `ndarray.tofile` | `a.tofile(path, { sep? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Binary writer for core numeric dtypes and text mode via separator option. |

## Memory

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `ndarray.flags` | `a.isCContiguous / a.isFContiguous / a.isView` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.shares_memory` | `a.sharesMemory(b)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.may_share_memory` | `a.mayShareMemory(b)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `Buffer interop` | `toTypedArray / fromTypedArray / toBuffer / fromBuffer` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `Stream interop` | `fromStream / toStream` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |

## Logic

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.logical_and` | `logicalAnd` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.logical_or` | `logicalOr` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.logical_xor` | `logicalXor` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.logical_not` | `logicalNot` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.allclose` | `allclose` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.isclose` | `isclose` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |

## Set Routines

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.isin` | `isin` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.in1d` | `in1d` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.intersect1d` | `intersect1d` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.union1d` | `union1d` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.setdiff1d` | `setdiff1d` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.setxor1d` | `setxor1d` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |

## Bitwise

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.bitwise_and` | `bitwiseAnd` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.bitwise_or` | `bitwiseOr` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.bitwise_xor` | `bitwiseXor` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.bitwise_invert` | `bitwiseInvert` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.left_shift` | `leftShift` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.right_shift` | `rightShift` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |

## String

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.char.* string routines` | `char.*` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | add, multiply, upper, lower, capitalize, strip, count, find, replace, etc. |

## Datetime

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.datetime_as_string` | `datetime_as_string` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | JS Date-based implementation. |
| `np.busday_offset` | `busday_offset` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | JS Date-based implementation. |
| `np.busday_count` | `busday_count` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | JS Date-based implementation. |
| `np.is_busday` | `is_busday` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | JS Date-based implementation. |

## Polynomial

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.poly* legacy polynomial functions` | `polynomial.polyval / polyfit / polyder / polyint / roots` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `numpy.polynomial.* classes` | `polynomial.*` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | Functional API (no Polynomial class objects). |

## Window Functions

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.bartlett` | `bartlett` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.hanning` | `hanning` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.hamming` | `hamming` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.blackman` | `blackman` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.kaiser` | `kaiser` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |

## Masked Arrays

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.ma masked arrays` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Not applicable — use boolean masking via booleanMask (intentional deviation). |

## Error Handling

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.errstate` | `errstate` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.seterr` | `seterr` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.geterr` | `geterr` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |

## Exceptions

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `numpy.exceptions.* (AxisError, DTypePromotionError, etc.)` | `exceptions.NumpyError / AxisError / DTypePromotionError` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |

## Automatic Domain Math

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.emath.sqrt` | `emath.sqrt` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns complex objects for negative inputs. |
| `np.emath.log` | `emath.log` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns complex objects for negative inputs. |
| `np.emath.power` | `emath.power` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns complex objects for negative inputs. |
| `np.emath.arccos` | `emath.arccos` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns complex objects for negative inputs. |
| `np.emath.arcsin` | `emath.arcsin` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns complex objects for negative inputs. |

## Functional Programming

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.apply_along_axis` | `applyAlongAxis` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.apply_over_axes` | `apply_over_axes` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.vectorize` | `vectorize` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.frompyfunc` | `frompyfunc` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.piecewise` | `piecewise` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.select` | `select(condlist, choicelist, default?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |

## Miscellaneous

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.convolve` | `convolve` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | 1-D with full/same/valid modes. |
| `np.correlate` | `correlate` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | 1-D with full/same/valid modes. |
| `np.interp` | `interp` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.i0` | `i0(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Modified Bessel i0 helper for array inputs. |
| `np.sinc` | `sinc(a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.unwrap` | `unwrap` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.angle` | `angle` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.nan_to_num` | `nanToNum` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.real_if_close` | `real_if_close` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.packbits` | `packbits` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.unpackbits` | `unpackbits` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.setbufsize` | `setbufsize(size)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Advisory JS-level ufunc buffer-size tuning helper. |
| `np.getbufsize` | `getbufsize()` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Returns current advisory JS-level ufunc buffer size. |
| `np.get_include` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | NumPy C-header location helper is not applicable in ndarx JS runtime (intentional deviation). |
| `np.show_config` | `—` | 🚫 intentionally omitted | Intentionally omitted in ndarx for JS runtime constraints. | Build-time config introspection helper is not applicable in ndarx JS runtime (intentional deviation). |
| `np.show_runtime` | `show_runtime()` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Reports backend tier/flavor and Node runtime/build info. |
| `np.info` | `info` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Basic introspection stub. |
| `np.source` | `source` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Basic introspection stub. |
| `np.lookfor` | `lookfor` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Basic introspection stub. |

## Testing

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.testing.* assertions` | `testing.assert_array_equal / assert_allclose / etc.` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |

## Typing

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `numpy.typing (NDArray, DTypeLike, etc.)` | `NDArray / NumpyDTypeLike / AxisLike / ShapeLike / NumpyArrayLike / NumpyFromBufferOptions` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | NumPy-like TS aliases exported from public API. |

## Array API Standard

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `Array API standard namespace (__array_namespace__)` | `array_api.__array_namespace_info__()` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Info stub returning device/dtype defaults. |
| `Array API data exchange (np.from_dlpack)` | `from_dlpack / to_dlpack / array_api.from_dlpack` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | DLPack-like capsule protocol for JS runtime interop (CPU-only). |

---

## How to Read This Matrix

- **✅ Implemented** — Full NumPy-compatible behavior, tested against NumPy fixtures.
- **⚠️ Partial** — Core functionality works but some edge cases or options differ.
- **❌ Unsupported** — Not yet available in ndarx.
- **🚫 Intentionally omitted** — Deliberately excluded due to JS runtime constraints or ndarx design decisions.

## Intentional Deviations from NumPy

These are deliberate design choices, not bugs:

1. **Saturating integer casts** — ndarx uses saturating semantics instead of C-style wrapping for float→int casts.
2. **`empty()` is zero-filled** — For safety, unlike NumPy's truly uninitialized memory.
3. **`where_` trailing underscore** — `where` is a JS reserved word.
4. **Element-based strides** — JS API exposes strides in elements, not bytes.
5. **`save/load` uses JSON format** — Not NumPy's binary `.npy` format.
6. **FFT returns split complex** — `{ real, imag }` instead of complex arrays (JS has no native complex type).
7. **`dot` integer overflow** — Wrapping (same as NumPy) but deterministic across platforms.

## Manual Notes (Preserved Across Regeneration)

<!-- MANUAL_NOTES_START -->
Add durable, hand-written notes here. Content between MANUAL_NOTES_START/END is preserved by the generator.
<!-- MANUAL_NOTES_END -->

## Benchmark Infrastructure

For details on running benchmarks locally, the regression guard, Wasm slowdown reporting, and performance improvement history, see [`docs/benchmarking-guide.md`](benchmarking-guide.md).

## Regenerating This Matrix

```bash
node scripts/generate-compat-matrix.mjs
# Fast mode (caps benchmarks at 100K and uses 1 sample per metric)
node scripts/generate-compat-matrix.mjs --fst
```
