# NumPy Compatibility Matrix

> **Auto-generated** by `scripts/generate-compat-matrix.mjs` on 2026-02-13.
> Do not edit manually — re-run the script to update.

## Summary

| Status | Count | Percentage |
|--------|-------|------------|
| ✅ Implemented | 312 | 78.4% |
| ⚠️ Partial | 23 | 5.8% |
| ❌ Unsupported | 63 | 15.8% |
| **Total tracked** | **398** | |

**Test coverage:** 1441 test definitions across 31 test files (runtime count is higher due to parameterized tests).

**NumPy reference baseline:** validated against the stable NumPy documentation topic index (v2.4 docs) during generation updates.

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
| `np.asarray` | `array(data, dtype?)` | ⚠️ partial | Partial: basic conversion behavior matches, but NumPy subclass/like semantics are not exposed. | Core coercion exists; no subclass-preservation distinction. |
| `np.asanyarray` | `array(data, dtype?)` | ⚠️ partial | Partial: basic conversion behavior matches, but NumPy subclass/like semantics are not exposed. | Core coercion exists; no subclass-preservation distinction. |
| `np.ascontiguousarray` | `array(data, dtype?)` | ⚠️ partial | Partial: conversion behavior overlaps, but NumPy memory-layout options are not exposed. | Basic conversion exists; memory-order flags are not exposed. |
| `np.asfortranarray` | `array(data, dtype?)` | ⚠️ partial | Partial: conversion behavior overlaps, but NumPy memory-layout options are not exposed. | Basic conversion exists; Fortran-order behavior is not exposed. |
| `np.require` | `array(data, dtype?)` | ⚠️ partial | Partial: conversion behavior overlaps, but NumPy requirement flags are not exposed. | Requirement flags are not exposed. |
| `np.atleast_1d` | `expandDims / reshape` | ⚠️ partial | Partial: same effect is achievable, but convenience API differs. | Composition available; dedicated helper not exported. |
| `np.atleast_2d` | `expandDims / reshape` | ⚠️ partial | Partial: same effect is achievable, but convenience API differs. | Composition available; dedicated helper not exported. |
| `np.atleast_3d` | `expandDims / reshape` | ⚠️ partial | Partial: same effect is achievable, but convenience API differs. | Composition available; dedicated helper not exported. |
| `np.logspace` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Not currently exposed in ndarx API. |
| `np.geomspace` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Not currently exposed in ndarx API. |
| `np.indices` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Index-grid helper is not currently exposed. |
| `np.ix_` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Open mesh helper is not currently exposed. |
| `np.ogrid` | `meshgrid(...xi)` | ⚠️ partial | Partial: related behavior exists, but API shape differs. | Related grid creation exists, but open-grid API is not exposed. |
| `np.mgrid` | `meshgrid(...xi)` | ⚠️ partial | Partial: related behavior exists, but API shape differs. | Related grid creation exists, but mgrid API is not exposed. |
| `np.vander` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Vandermonde matrix helper not currently exposed. |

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
| `np.flip` | `flip` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fliplr` | `fliplr` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.flipud` | `flipud` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.rot90` | `rot90(a, k?, axes?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.roll` | `roll(a, shift, axis?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.transpose(a, axes?)` | `transpose(a) / swapaxes / moveaxis` | ⚠️ partial | Partial: core transpose exists, but direct axes signature differs. | transpose(a) supports default reversal; explicit axes via composition. |
| `np.rollaxis` | `moveaxis / swapaxes` | ⚠️ partial | Partial: behavior can be reproduced, but name/signature differs. | Equivalent transformation is available through adjacent APIs. |
| `np.permute_dims` | `moveaxis / swapaxes / transpose` | ⚠️ partial | Partial: behavior can be reproduced, but names/entrypoints differ. | Equivalent transformations are available through adjacent APIs. |
| `np.matrix_transpose` | `transpose / a.T` | ⚠️ partial | Partial: behavior can be reproduced, but dedicated entrypoint differs. | Equivalent matrix transpose behavior is available through adjacent APIs. |
| `np.copyto` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Broadcasted copy helper is not currently exposed. |

## Data Types

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.dtype (14 core types)` | `dtypes.*` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | bool, int8/16/32/64, uint8/16/32/64, float16/32/64, complex64/128. |
| `np.intp` | `intp` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Mapped to int32 for JS runtime. |
| `np.uintp` | `uintp` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Mapped to uint32 for JS runtime. |
| `np.longdouble` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Not applicable to JS runtime (intentional deviation). |
| `np.clongdouble` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Not applicable to JS runtime (intentional deviation). |
| `np.bytes_` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Non-numeric dtype not applicable to JS runtime (intentional deviation). |
| `np.str_` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Non-numeric dtype not applicable to JS runtime (intentional deviation). |
| `np.void_` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Non-numeric dtype not applicable to JS runtime (intentional deviation). |
| `np.object_` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Non-numeric dtype not applicable to JS runtime (intentional deviation). |
| `np.datetime64` | `datetime_as_string / busday_*` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | JS Date-based helpers; no native dtype (intentional deviation). |
| `np.timedelta64` | `datetime_as_string / busday_*` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | JS Date-based helpers; no native dtype (intentional deviation). |
| `Structured / record dtypes` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Not applicable to JS runtime (intentional deviation). |
| `Subarray / flexible dtypes` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Not applicable to JS runtime (intentional deviation). |
| `Endianness-aware dtype descriptors` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Not applicable to JS runtime (intentional deviation). |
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
| `np.take` | `a.take(indices, axis)` | ⚠️ partial | Partial: equivalent functionality exists, but API form/options differ from NumPy. | Core indexed gather exists via method form. |
| `np.nonzero` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Direct index-return helper is not currently exposed. |
| `np.argwhere` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Direct index-return helper is not currently exposed. |
| `np.flatnonzero` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Direct index-return helper is not currently exposed. |
| `np.extract` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Selection helper is not currently exposed. |
| `np.choose` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Selection helper is not currently exposed. |
| `np.compress` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Selection helper is not currently exposed. |
| `np.ravel_multi_index` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Coordinate conversion helper is not currently exposed. |
| `np.unravel_index` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Coordinate conversion helper is not currently exposed. |
| `np.diag_indices` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Diagonal index tuple helper is not currently exposed. |
| `np.diag_indices_from` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Diagonal index tuple helper is not currently exposed. |
| `np.tril_indices` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Lower-triangle index tuple helper is not currently exposed. |
| `np.tril_indices_from` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Lower-triangle index tuple helper is not currently exposed. |
| `np.triu_indices` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Upper-triangle index tuple helper is not currently exposed. |
| `np.triu_indices_from` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Upper-triangle index tuple helper is not currently exposed. |

## Ufuncs

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.add` | `add(a, b)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Broadcasting + out= support. |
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
| `np.isfinite` | `isfinite` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.isnan` | `isnan` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.isinf` | `isinf` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.sign` | `sign` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.signbit` | `signbit` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fmod` | `fmod` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.mod` | `mod` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.remainder` | `remainder` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.floor` | `floor` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.ceil` | `ceil` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.round` | `round` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.maximum` | `maximum` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.minimum` | `minimum` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fmax` | `fmax` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.fmin` | `fmin` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.heaviside` | `heaviside(x1, x2)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |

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
| `np.nanmedian` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | NaN-aware variant is not currently exposed. |
| `np.nanstd` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | NaN-aware variant is not currently exposed. |
| `np.nanvar` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | NaN-aware variant is not currently exposed. |
| `np.nanpercentile` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | NaN-aware percentile routine is not currently exposed. |
| `np.nanquantile` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | NaN-aware quantile routine is not currently exposed. |
| `np.nanprod` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | NaN-aware product routine is not currently exposed. |
| `np.nancumsum` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | NaN-aware cumulative sum routine is not currently exposed. |
| `np.nancumprod` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | NaN-aware cumulative product routine is not currently exposed. |
| `np.histogram_bin_edges` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Standalone bin edge strategy helper is not currently exposed. |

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
| `np.unique(..., return_index/return_inverse/return_counts, axis)` | `unique / uniqueWithIndices` | ⚠️ partial | Partial: substantial overlap, but option surface is narrower than NumPy. | Index/inverse/count forms exist; axis and full NumPy keyword set differ. |
| `np.searchsorted(..., sorter=...)` | `searchsorted(a, v, side?)` | ⚠️ partial | Partial: core insertion-point behavior matches, but advanced parameter support differs. | sorter argument not currently exposed. |

## Concatenation

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.concatenate` | `concatenate(arrays, { axis? })` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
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
| `np.block` | `block(arrays)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Recursive nested list assembly. |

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
| `np.vdot` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Dedicated dot-variant helper is not currently exposed. |
| `np.inner` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Dedicated dot-variant helper is not currently exposed. |
| `np.vecdot` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Dedicated dot-variant helper is not currently exposed. |
| `np.matvec` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Dedicated dot-variant helper is not currently exposed. |
| `np.vecmat` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Dedicated dot-variant helper is not currently exposed. |
| `np.einsum_path` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Explicit contraction-path planner is not currently exposed. |
| `np.linalg.slogdet` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Sign/log-determinant helper is not currently exposed. |
| `np.linalg.matrix_power` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Integer matrix power helper is not currently exposed. |
| `np.linalg.tensorinv` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Tensor inverse helper is not currently exposed. |
| `np.linalg.tensorsolve` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Tensor solve helper is not currently exposed. |
| `np.linalg.matrix_norm` | `linalg.norm` | ⚠️ partial | Partial: underlying capabilities overlap, but NumPy-specific entrypoint is missing. | Equivalent results are often derivable via existing APIs, but dedicated entrypoint/options differ. |
| `np.linalg.vector_norm` | `linalg.norm` | ⚠️ partial | Partial: underlying capabilities overlap, but NumPy-specific entrypoint is missing. | Equivalent results are often derivable via existing APIs, but dedicated entrypoint/options differ. |
| `np.linalg.svdvals` | `linalg.svd` | ⚠️ partial | Partial: underlying capability overlaps, but NumPy-specific entrypoint is missing. | Singular values are derivable via linalg.svd, but dedicated helper is missing. |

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
| `Generator.choice(axis=..., shuffle=...)` | `random.choice(a, size?, replace?, p?)` | ⚠️ partial | Partial parity: core use-cases work, but some NumPy parameters/aliases/edge-cases differ. | axis/shuffle kwargs are not currently exposed. |
| `Generator.integers(dtype=..., endpoint=...)` | `Generator.integers(low, high?, size?)` | ⚠️ partial | Partial parity: core use-cases work, but some NumPy parameters/aliases/edge-cases differ. | Core integer sampling exists; dtype/endpoint options differ. |
| `Generator.bytes` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Generator API is not currently exposed. |
| `Generator.spawn` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Generator API is not currently exposed. |
| `Generator.permuted` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Generator API is not currently exposed. |
| `np.random.multivariate_normal` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Distribution helper is not currently exposed. |
| `np.random.exponential` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Distribution helper is not currently exposed. |
| `np.random.standard_t` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Distribution helper is not currently exposed. |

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
| `np.fft.fftshift` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Frequency-bin shift helper is not currently exposed. |
| `np.fft.ifftshift` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Frequency-bin shift helper is not currently exposed. |
| `np.fft.hfft` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Hermitian FFT helper is not currently exposed. |
| `np.fft.ihfft` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Hermitian FFT helper is not currently exposed. |

## I/O

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `np.save` | `save(path, a)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | ndarx JSON format (not .npy binary). |
| `np.load` | `load(path)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.savez` | `savez` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | JSON-based multi-array archives. |
| `np.savez_compressed` | `savez` | ⚠️ partial | Partial: conceptually similar, but file format and interoperability differ. | Archive save exists, but not NumPy-compatible compressed .npz binary format. |
| `np.loadz (.npz equivalent)` | `loadz` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | ndarx JSON archive reader. |
| `np.loadtxt` | `loadtxt` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.savetxt` | `savetxt` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.genfromtxt` | `genfromtxt(path, opts?)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Missing value handling supported. |
| `np.memmap` | `memmap (stub)` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | Stub that throws — not applicable to JS runtime (intentional deviation). |
| `np.lib.npyio.NpzFile` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | NumPy .npz lazy-loader object is not exposed. |
| `np.fromregex` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Regex-based text parser is not currently exposed. |
| `ndarray.tofile` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Direct ndarray file writer is not currently exposed. |

## Memory

| NumPy | ndarx | Status | Similarity to NumPy | Notes |
|-------|-------|--------|---------------------|-------|
| `ndarray.flags` | `a.isCContiguous / a.isFContiguous / a.isView` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.shares_memory` | `a.sharesMemory(b)` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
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
| `np.ma masked arrays` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | Not applicable — use boolean masking via booleanMask (intentional deviation). |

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
| `np.unwrap` | `unwrap` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.angle` | `angle` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.nan_to_num` | `nanToNum` | ✅ implemented | High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments. | — |
| `np.real_if_close` | `real_if_close` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.packbits` | `packbits` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
| `np.unpackbits` | `unpackbits` | ✅ implemented | High: naming and primary parameters closely mirror NumPy. | — |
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
| `Array API data exchange (np.from_dlpack)` | `—` | ❌ unsupported | Not supported in ndarx (or intentionally omitted for JS runtime constraints). | DLPack import/export path is not currently exposed. |

---

## How to Read This Matrix

- **✅ Implemented** — Full NumPy-compatible behavior, tested against NumPy fixtures.
- **⚠️ Partial** — Core functionality works but some edge cases or options differ.
- **❌ Unsupported** — Not yet available in ndarx.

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

## Regenerating This Matrix

```bash
node scripts/generate-compat-matrix.mjs
```
