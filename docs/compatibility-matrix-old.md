# NumPy Compatibility & Performance Matrix

> **Auto-generated** by `scripts/generate-compat-matrix.mjs` on 2026-02-17.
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

**Test coverage:** 1558 test definitions across 39 test files (runtime count is higher due to parameterized tests).

**NumPy reference baseline:** validated against the stable NumPy documentation topic index (v2.4 docs) during generation updates.

**Benchmark environment:** win32 x64, Node v18.20.8, Python bin python, ndarx 0.0.1 native release build, Vitest bench v2.1.9, mean of 5 samples per metric.
JS competitor packages: `ndarray@1.0.19`, `ndarray-ops@1.2.2`, `ndarray-gemm@1.0.0`, `numjs@0.16.1`, `@tensorflow/tfjs@4.22.0`, `ml-matrix@6.12.1`, `mathjs@14.9.1`, `fft.js@4.0.4`. NumPy 2.2.6 (Python 3.12.6).
All performance sections include ndarx, NumPy, and JS ndarray-ecosystem rows. `N/A` means no direct equivalent API exists, a required runtime dependency is unavailable, or benchmark execution failed (reason shown inline). Dtype/runtime parity caveat: ndarx/NumPy/Float64Array/ndarray-ops rows use float64-oriented paths where applicable, while TensorFlow.js CPU benchmarks use float32 kernels (tfjs core does not provide float64 kernels). Threading caveat: ndarx and NumPy may use multi-threaded kernels depending on backend/environment; thread counts are not pinned by this script.

**Benchmark head-to-head summary (ops/s, higher is better):** ndarx wins 156 comparable cells and loses 77 (ties: 1) across 234 comparable cross-library measurements.
Against competitors: NumPy: 32W/54L; TensorFlow.js: 39W/3L; mathjs: 37W/4L; numjs: 18W/4L; Float64Array loop: 11W/5L/1T; ml-matrix: 11W/0L; fft.js: 0W/6L; ndarray-ops: 5W/1L; ndarray-gemm: 3W/0L.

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
| **ndarx** | 178,919 | 213,234 | 117,577 | 76,654 |
| TensorFlow.js | 135,011 | 42,496 | 50,739 | N/A (no direct array-from-JS-data API) |
| mathjs | 256,912 | 23,104 | N/A (no direct linspace API in mathjs core) | 66,181 |
| ndarray + ndarray-ops | N/A (no unified creation API in ndarray-ops) | N/A (constructor-level, no parity harness yet) | N/A (no native linspace helper) | N/A (constructor-level, no parity harness yet) |
| numjs | 114,499 | 65,375 | N/A (no direct linspace API in numjs 0.16.1) | 474,041 |
| NumPy | 1,160,699 | 714,579 | 107,594 | 16,229 |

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
| **ndarx** | 688,319 | 517,555 | 519,198 | 171,277 | 19,837 | 18,009 |
| ndarray + ndarray-ops | N/A (view APIs differ; no parity harness yet) | N/A (reshape semantics differ; no parity harness yet) | N/A (slice helper mismatch; no parity harness yet) | N/A (copy helper mismatch; no parity harness yet) | N/A (flatten helper mismatch; no parity harness yet) | N/A (dtype cast helper mismatch; no parity harness yet) |
| numjs | 265,779 | 255,088 | 188,340 | 208,168 | 6,010 | N/A (no direct astype API in numjs 0.16.1) |
| NumPy | 4,719,359 | 3,115,367 | 3,926,713 | 1,767,717 | 161,628 | 166,473 |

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
| **ndarx** | 509,010 | 519,650 | 575,529 | 77,213 | 7,790 | 6,249 |
| ndarray + ndarray-ops | N/A (no NumPy-like string indexing API) | N/A (no NumPy-like string indexing API) | N/A (no NumPy-like string indexing API) | N/A (no boolean-mask helper in ndarray-ops) | N/A (no direct take helper in ndarray-ops core) | N/A (no paired fancy indexing helper in ndarray-ops core) |
| numjs | 319,935 | 270,855 | 376,309 | N/A (no direct boolean-mask indexing API in numjs 0.16.1) | N/A (no direct take API in numjs 0.16.1) | N/A (no paired fancy indexing API in numjs 0.16.1) |
| NumPy | 5,368,681 | 3,125,424 | 5,414,759 | 256,095 | 223,588 | 197,763 |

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
| **ndarx** (alloc output) | 50,414 | 2,962 | 514 |
| **ndarx** `add(..., { out })` (prealloc) | 120,314 | 8,692 | 890 |
| TensorFlow.js | 16,990 | 201 | 22 |
| mathjs (alloc output) | 23,471 | 169 | 14 |
| ndarray-ops (prealloc) | 192,581 | 2,966 | 312 |
| numjs (alloc output) | 99,885 | 1,320 | 143 |
| Float64Array loop (prealloc) | 69,914 | 5,109 | 470 |
| NumPy `np.add` (alloc) | 1,115,662 | 25,447 | 398 |
| NumPy `np.add` (prealloc out=) | 1,090,428 | 25,051 | 926 |

> ndarx supports both alloc and preallocated out= paths; TensorFlow.js and numjs rows allocate output each call. ndarray-ops and Float64Array use pre-allocated buffers.

**Elementwise multiply — float64, array × array (cross-library)**

| Library | 1K (ops/s) | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 55,033 | 3,056 | 525 |
| TensorFlow.js | 16,718 | 192 | 19 |
| mathjs | 19,272 | 139 | 13 |
| NumPy | 1,112,459 | 25,615 | 381 |

> All libraries allocate output each call.

**Elementwise exp — float64, unary (cross-library)**

| Library | 1K (ops/s) | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 18,738 | 383 | 66 |
| TensorFlow.js | 27,292 | 585 | 59 |
| mathjs | 42,443 | 509 | 46 |
| NumPy | 51,074 | 196 | 19 |

> Transcendental functions are compute-bound; allocation overhead is secondary.

**Elementwise sin — float64, unary (cross-library)**

| Library | 1K (ops/s) | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 17,687 | 370 | 174 |
| TensorFlow.js | 18,972 | 187 | 18 |
| mathjs | 27,402 | 224 | 24 |
| NumPy | 122,809 | 1,362 | 112 |

**Fused multiply-add (`a*b + c`) — float64**

| Library / Form | 1K (ops/s) | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|---:|
| **ndarx** `add(multiply(a,b),c)` | 25,907 | 611 | 54 |
| **ndarx** `fma(a,b,c)` | 24,991 | 903 | 66 |
| NumPy `a*b+c` | 509,677 | 1,200 | 176 |

> Compares chained expression vs fused ndarx fma kernel. NumPy row uses the equivalent expression `a*b+c`.

**Elementwise operations — ndarx only (float64)**

| Operation | 1K (ops/s) | 100K (ops/s) | 10M (ops/s) |
|---|---:|---:|---:|
| `add` (array + array) | 55,553 | 2,996 | 85 |
| `multiply` (array × array) | 54,860 | 2,633 | 83 |
| `sqrt` | 62,045 | 4,301 | 88 |
| `abs` | 43,826 | 4,036 | 88 |
| `power` (array ** scalar) | 28,108 | 472 | 16 |

**Broadcasting throughput — ndarx (common shape patterns)**

| Operation | Shapes | ops/s |
|---|---:|---:|
| `add` | (10K,) + (1,) scalar broadcast | 17,184 |
| `add` | (100,100) + (100,) row broadcast | 16,905 |
| `add` | (100,100) + (100,1) column broadcast | 16,637 |
| `multiply` | (10,1,100) × (1,10,1) 3-D broadcast | 5,348 |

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
| **ndarx** (parallel) | 16,657 | 8,082 | 316 |
| TensorFlow.js | 6,318 | 701 | 71 |
| mathjs | 844 | 77 | 6 |
| ndarray-ops | 9,239 | 778 | 79 |
| numjs | 9,825 | 946 | 93 |
| Float64Array loop | 5,688 | 594 | 67 |
| NumPy `np.sum` | 29,146 | 1,290 | 93 |

> ndarx uses parallel reduction (Rayon) for large arrays. NumPy/JS rows are measured as configured by their local runtime/backends; this script does not force thread pinning across libraries.

**Mean reduction — float64, all elements (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) | 10M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 20,149 | 4,860 | 284 |
| TensorFlow.js | 438 | 41 | 4 |
| mathjs | 651 | 62 | 5 |
| NumPy | 26,459 | 1,305 | 93 |

**Min reduction — float64, all elements (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) | 10M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 36,053 | 5,538 | 291 |
| TensorFlow.js | 5,637 | 554 | 57 |
| mathjs | 575 | 60 | 6 |
| NumPy | 50,412 | 3,345 | 235 |

**Max reduction — float64, all elements (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) | 10M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 37,598 | 5,689 | 291 |
| TensorFlow.js | 6,028 | 560 | 56 |
| mathjs | 434 | 44 | 4 |
| NumPy | 49,656 | 3,371 | 233 |

**Std reduction — float64, all elements (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) | 10M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 4,887 | 456 | 46 |
| TensorFlow.js | 75 | 7 | 1 |
| mathjs | 141 | 13 | 1 |
| NumPy | 7,950 | 199 | 19 |

**Variance reduction — float64, all elements (cross-library)**

| Library | 100K (ops/s) | 1M (ops/s) | 10M (ops/s) |
|---|---:|---:|---:|
| **ndarx** | 4,912 | 470 | 47 |
| TensorFlow.js | 73 | 7 | 1 |
| mathjs | 143 | 13 | 1 |
| NumPy | 7,976 | 198 | 19 |

**Reductions — ndarx only (float64)**

| Operation | 1K (ops/s) | 100K (ops/s) | 10M (ops/s) |
|---|---:|---:|---:|
| `sumAll` | 74,170 | 16,914 | 334 |
| `meanAll` | 74,347 | 17,941 | 322 |
| `minAll` | 63,501 | 35,663 | 331 |
| `maxAll` | 67,363 | 38,196 | 326 |
| `argminAll` | 31,639 | 15,193 | 324 |
| `argmaxAll` | 38,209 | 10,281 | 315 |

**Cumulative sum — float64 (cross-library)**

| Library | 1K (ops/s) | 100K (ops/s) | 1M (ops/s) |
|---|---:|---:|---:|
| **ndarx** `cumsum` | 51,419 | 159 | 15 |
| ndarray + ndarray-ops | N/A (no built-in cumulative sum helper) | N/A (no built-in cumulative sum helper) | N/A (no built-in cumulative sum helper) |
| numjs | N/A (no built-in cumulative sum helper in numjs 0.16.1) | N/A (no built-in cumulative sum helper in numjs 0.16.1) | N/A (no built-in cumulative sum helper in numjs 0.16.1) |
| Float64Array loop (prealloc) | 77,739 | 4,176 | 417 |
| NumPy `np.cumsum` | 232,855 | 4,322 | 266 |

> Cumsum is inherently sequential. At 1M: ndarx 15 ops/s (allocates output each call) vs Float64Array loop 417 ops/s (pre-allocated) vs NumPy 266 ops/s (allocates). ndarx pays FFI + Rust allocation overhead per call.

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
| **ndarx** | 38,088 | 101 | 8 |
| ndarray + ndarray-ops | N/A (no dedicated sort helper; would require custom data-layer benchmark) | N/A (no dedicated sort helper; would require custom data-layer benchmark) | N/A (no dedicated sort helper; would require custom data-layer benchmark) |
| numjs | N/A (no dedicated sort API in numjs 0.16.1) | N/A (no dedicated sort API in numjs 0.16.1) | N/A (no dedicated sort API in numjs 0.16.1) |
| Float64Array slice().sort() | 16,048 | 93 | 8 |
| NumPy `np.sort` | 148,726 | 997 | 68 |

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
| **ndarx** `concatenate` | 24,925 | 204 |
| ndarray + ndarray-ops | N/A (no dedicated concatenate helper in ndarray-ops) | N/A (no dedicated concatenate helper in ndarray-ops) |
| numjs | 50,039 | 364 |
| Float64Array manual (set+set) | 235,590 | 2,260 |
| NumPy `np.concatenate` | 639,892 | 2,166 |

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
| **ndarx** (alloc output) | 3,317 | 590 | 93 |
| TensorFlow.js | 1,261 | 23 | 3 |
| ml-matrix | 2,707 | 53 | 7 |
| mathjs | 371 | 12 | N/A (mathjs benchmark did not produce a value) |
| ndarray-gemm (prealloc) | 1,767 | 28 | 4 |
| numjs (alloc output) | 2,077 | 29 | 3 |
| Float64Array triple loop (prealloc) | 1,847 | 31 | 4 |
| NumPy `np.matmul` | 64,535 | 2,826 | 496 |

> ndarx uses matrixmultiply crate (cache-oblivious); NumPy uses OpenBLAS/MKL. TensorFlow.js uses its CPU backend. ml-matrix is pure JS. ndarray-gemm and Float64Array triple-loop use pre-allocated output.

**Decompositions — float64, square matrices (cross-library)**

| Library / Operation | 64×64 (ops/s) | 128×128 (ops/s) |
|---|---:|---:|
| **ndarx** `linalg.svd` | 2,277 | 298 |
| ml-matrix `SVD` | 227 | 32 |
| NumPy `np.linalg.svd` | 795 | 102 |
| **ndarx** `linalg.inv` | 6,563 | 1,415 |
| ml-matrix `inverse` | 1,067 | 175 |
| mathjs `inv` | 76 | 10 |
| NumPy `np.linalg.inv` | 13,465 | 407 |
| **ndarx** `linalg.solve` | 29,721 | 4,887 |
| ml-matrix `solve` | 3,093 | 600 |
| mathjs `lusolve` | 325 | 62 |
| NumPy `np.linalg.solve` | 28,864 | 8,497 |
| **ndarx** `linalg.det` | 26,671 | 5,665 |
| ml-matrix `determinant` | 3,445 | 662 |
| mathjs `det` | 132 | 18 |
| NumPy `np.linalg.det` | 32,864 | 9,062 |

> ml-matrix is the most popular pure-JS linear algebra library (~270K weekly npm downloads). TensorFlow.js does not expose direct SVD/inv/solve APIs at the JS level.

**Dot product and matmul — ndarx only**

| Operation | Size | ops/s |
|---|---:|---:|
| `dot` (1-D inner) | 100 | 52,674 |
| `dot` (1-D inner) | 1K | 34,112 |
| `dot` (1-D inner) | 10K | 6,667 |
| `dot` (matrix-vector) | 100×100 · 100 | 11,774 |
| `dot` (matrix-vector) | 500×500 · 500 | 258 |
| `matmul` | 100×100 | 3,161 |
| `matmul` | 500×500 | 78 |
| `matmul` | 1000×1000 | 21 |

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
| **ndarx** `random.rand` | 73,064 | 1,854 | 401 |
| **ndarx** `random.randn` | 38,339 | 566 | 67 |
| **ndarx** `random.randint` | 65,444 | 1,336 | 132 |
| TensorFlow.js `randomUniform` | 32,258 | 475 | 48 |
| TensorFlow.js `randomNormal` | 16,469 | 197 | 19 |
| NumPy `np.random.rand` | 135,588 | 1,555 | 127 |
| NumPy `np.random.randn` | 47,263 | 500 | 47 |
| NumPy `np.random.randint` | 69,068 | 1,386 | 127 |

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
| **ndarx** `fft` | 74,651 | 20,119 | 4,296 |
| **ndarx** `rfft` | 51,613 | 20,237 | 5,468 |
| fft.js `transform` | 345,992 | 80,992 | 19,679 |
| fft.js `realTransform` | 448,088 | 130,465 | 26,605 |
| NumPy `np.fft.fft` | 92,994 | 47,968 | 16,092 |
| NumPy `np.fft.rfft` | 106,228 | 65,380 | 23,619 |

> ndarx FFT uses fft.js as a JS-side fast path for power-of-2 sizes (≤8192), with Rust rustfft fallback for larger/non-power-of-2 sizes. fft.js is a popular pure-JS FFT implementation. NumPy uses pocketfft (C). ndarray-ops, numjs, and TensorFlow.js CPU backend do not expose direct FFT APIs for 1-D real input.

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
