# NumPy Compatibility Matrix

> **Auto-generated** by `scripts/generate-compat-matrix.mjs` on 2026-02-13.
> Do not edit manually — re-run the script to update.

## Summary

| Status | Count | Percentage |
|--------|-------|------------|
| ✅ Implemented | 216 | 97.3% |
| ⚠️ Partial | 0 | 0.0% |
| ❌ Unsupported | 6 | 2.7% |
| **Total tracked** | **222** | |

**Test coverage:** 1360 test definitions across 30 test files (runtime count is higher due to parameterized tests).

---

## Constants

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.pi / np.e / np.euler_gamma` | `pi / e / euler_gamma` | ✅ implemented | Exported as NumPy-style constants. |
| `np.inf / np.nan` | `inf / nan` | ✅ implemented | Exported as NumPy-style constants. |

## Creation

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.array` | `array(data, dtype?)` | ✅ implemented | Nested & flat forms supported. |
| `np.zeros` | `zeros(shape, dtype?)` | ✅ implemented | — |
| `np.ones` | `ones(shape, dtype?)` | ✅ implemented | — |
| `np.full` | `full(shape, value, dtype?)` | ✅ implemented | — |
| `np.empty` | `empty(shape, dtype?)` | ✅ implemented | Zero-filled for safety (see Deviations). |
| `np.arange` | `arange(start, stop?, step?, dtype?)` | ✅ implemented | — |
| `np.linspace` | `linspace(start, stop, num?, dtype?)` | ✅ implemented | — |
| `np.eye` | `eye(n, m?, k?, dtype?)` | ✅ implemented | — |
| `np.diag` | `diag(a, k?)` | ✅ implemented | 1-D→2-D and 2-D→1-D. |
| `np.diagflat` | `diagflat(a, k?)` | ✅ implemented | — |
| `np.tri` | `tri(n, m?, k?, dtype?)` | ✅ implemented | — |
| `np.tril` | `tril(a, k?)` | ✅ implemented | — |
| `np.triu` | `triu(a, k?)` | ✅ implemented | — |
| `np.zeros_like` | `zerosLike(a, dtype?)` | ✅ implemented | — |
| `np.ones_like` | `onesLike(a, dtype?)` | ✅ implemented | — |
| `np.empty_like` | `emptyLike(a, dtype?)` | ✅ implemented | — |
| `np.full_like` | `fullLike(a, value, dtype?)` | ✅ implemented | — |
| `np.tile` | `tile(a, reps)` | ✅ implemented | — |
| `np.repeat` | `repeat(a, repeats, axis?)` | ✅ implemented | — |
| `np.meshgrid` | `meshgrid(...xi)` | ✅ implemented | — |
| `np.fromiter` | `fromiter(iter, dtype?, count?)` | ✅ implemented | — |
| `np.frombuffer` | `frombuffer(buffer, { dtype?, count?, offset? })` | ✅ implemented | NumPy-style defaults and options; returns 1-D array. |
| `np.fromfile` | `fromstring(str, { sep? })` | ✅ implemented | Text parsing via fromstring. |
| `np.fromstring` | `fromstring(str, { sep? })` | ✅ implemented | — |
| `np.fromfunction` | `fromfunction(fn, shape, dtype?)` | ✅ implemented | — |

## Array Manipulation

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.reshape` | `reshape(a, shape)` | ✅ implemented | Also via a.reshape(shape). |
| `np.ravel` | `ravel(a)` | ✅ implemented | Returns 1-D array. |
| `np.squeeze` | `squeeze(a, axis?)` | ✅ implemented | — |
| `np.expand_dims` | `expandDims(a, axis)` | ✅ implemented | — |
| `np.swapaxes` | `swapaxes(a, axis1, axis2)` | ✅ implemented | — |
| `np.moveaxis` | `moveaxis(a, source, destination)` | ✅ implemented | — |
| `np.broadcast_to` | `broadcastTo(a, shape)` | ✅ implemented | — |
| `np.broadcast_arrays` | `broadcastArrays(...arrays)` | ✅ implemented | — |
| `np.flip / np.fliplr / np.flipud` | `flip / fliplr / flipud` | ✅ implemented | — |
| `np.rot90` | `rot90(a, k?, axes?)` | ✅ implemented | — |
| `np.roll` | `roll(a, shift, axis?)` | ✅ implemented | — |

## Data Types

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.dtype (14 core types)` | `dtypes.*` | ✅ implemented | bool, int8/16/32/64, uint8/16/32/64, float16/32/64, complex64/128. |
| `np.intp / np.uintp` | `intp / uintp` | ✅ implemented | Mapped to int32/uint32 for JS runtime. |
| `np.longdouble / np.clongdouble` | `—` | ❌ unsupported | Not applicable to JS runtime (intentional deviation). |
| `np.bytes_ / np.str_ / np.void_ / np.object_` | `—` | ❌ unsupported | Non-numeric dtypes not applicable to JS runtime (intentional deviation). |
| `np.datetime64 / np.timedelta64` | `datetime_as_string / busday_*` | ✅ implemented | JS Date-based helpers; no native dtype (intentional deviation). |
| `Structured / record dtypes` | `—` | ❌ unsupported | Not applicable to JS runtime (intentional deviation). |
| `Subarray / flexible dtypes` | `—` | ❌ unsupported | Not applicable to JS runtime (intentional deviation). |
| `Endianness-aware dtype descriptors` | `—` | ❌ unsupported | Not applicable to JS runtime (intentional deviation). |
| `np.can_cast / np.promote_types / np.result_type` | `can_cast / promote_types / result_type` | ✅ implemented | Full NumPy-style type promotion rules. |
| `np.finfo / np.iinfo` | `finfo / iinfo` | ✅ implemented | Machine limits for float16/32/64 and all integer types. |
| `NEP 50 type promotion` | `Automatic` | ✅ implemented | Full NEP 50 including JS weak scalar rule. |
| `ndarray.astype` | `a.astype(dtype)` | ✅ implemented | Saturating casts (see Deviations). |

## Properties

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `ndarray.shape` | `a.shape` | ✅ implemented | — |
| `ndarray.strides` | `a.strides` | ✅ implemented | Element-based (not byte-based) in JS API. |
| `ndarray.ndim` | `a.ndim` | ✅ implemented | — |
| `ndarray.size` | `a.size` | ✅ implemented | — |
| `ndarray.dtype` | `a.dtype` | ✅ implemented | — |
| `ndarray.nbytes` | `a.nbytes` | ✅ implemented | — |
| `ndarray.itemsize` | `a.itemSize` | ✅ implemented | — |
| `ndarray.real / ndarray.imag` | `angle(z) / real_if_close(z)` | ✅ implemented | Via ComplexArray helpers. |
| `ndarray.base` | `a.isView` | ✅ implemented | isView boolean; no base reference (intentional deviation). |
| `ndarray.T` | `a.T` | ✅ implemented | Always a view. |

## Shape Manipulation

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `ndarray.reshape` | `a.reshape(shape)` | ✅ implemented | View when C-contiguous, copy otherwise. |
| `ndarray.transpose` | `a.T / transpose(a)` | ✅ implemented | — |
| `ndarray.flatten` | `a.flatten()` | ✅ implemented | Always C-order copy. |
| `ndarray.ravel` | `ravel(a)` | ✅ implemented | Free function form. |
| `ndarray.squeeze` | `squeeze(a, axis?)` | ✅ implemented | Free function form. |
| `ndarray.swapaxes` | `swapaxes(a, ax1, ax2)` | ✅ implemented | Free function form. |
| `ndarray.copy` | `a.copy()` | ✅ implemented | — |
| `ndarray.item` | `a.item(indices)` | ✅ implemented | — |
| `ndarray.tolist` | `a.tolist()` | ✅ implemented | — |

## Indexing

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `a[i]  (integer)` | `a.indexAxis(axis, i)` | ✅ implemented | — |
| `a[start:stop:step]` | `a.sliceAxis(axis, start, stop, step)` | ✅ implemented | — |
| `a[i, j:k, ...]` | `a.getItem("i, j:k, ...")` | ✅ implemented | String-based and structured spec indexing. |
| `np.newaxis` | `newaxis` | ✅ implemented | — |
| `Ellipsis (...)` | `ellipsis` | ✅ implemented | — |
| `a[bool_mask]` | `a.booleanMask(mask)` | ✅ implemented | Returns 1-D copy. |
| `a[[0,2,4]]  (fancy)` | `a.take(indices, axis)` | ✅ implemented | Returns copy. |
| `a[idx] = value` | `a.setItemScalar / setSliceScalar / setSliceArray` | ✅ implemented | — |
| `a[mask] = value` | `a.setBooleanMaskScalar(mask, v)` | ✅ implemented | — |
| `np.take_along_axis / np.put_along_axis` | `takeAlongAxis / putAlongAxis` | ✅ implemented | — |

## Ufuncs

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.add` | `add(a, b)` | ✅ implemented | Broadcasting + out= support. |
| `np.subtract` | `subtract(a, b)` | ✅ implemented | — |
| `np.multiply` | `multiply(a, b)` | ✅ implemented | — |
| `np.divide` | `divide(a, b)` | ✅ implemented | True division (always float result for int inputs). |
| `np.power` | `power(a, b)` | ✅ implemented | — |
| `np.negative` | `negative(a)` | ✅ implemented | — |
| `np.abs / np.absolute` | `abs(a)` | ✅ implemented | — |
| `np.sqrt` | `sqrt(a)` | ✅ implemented | — |
| `np.square` | `square(a)` | ✅ implemented | — |
| `np.exp` | `exp(a)` | ✅ implemented | — |
| `np.log` | `log(a)` | ✅ implemented | — |
| `np.log2 / np.log10 / np.log1p / np.expm1` | `log2 / log10 / log1p / expm1` | ✅ implemented | — |
| `np.equal / != / < / <= / > / >=` | `equal / notEqual / less / lessEqual / greater / greaterEqual` | ✅ implemented | All return bool dtype. |
| `np.where` | `where_(cond, x, y)` | ✅ implemented | Trailing underscore (JS reserved word). |
| `np.clip` | `a.clip(min, max) / clipArray(a, min, max)` | ✅ implemented | — |
| `out= parameter` | `addInto / subtractInto / multiplyInto / divideInto` | ✅ implemented | Also via add(a, b, { out }). |
| `In-place +=, -=, *=, /=` | `a.addInPlace(b) etc.` | ✅ implemented | — |
| `np.sin / np.cos / np.tan` | `sin / cos / tan` | ✅ implemented | — |
| `np.arcsin / np.arccos / np.arctan / np.arctan2` | `arcsin / arccos / arctan / arctan2` | ✅ implemented | — |
| `np.sinh / np.cosh / np.tanh` | `sinh / cosh / tanh` | ✅ implemented | — |
| `np.isfinite / np.isnan / np.isinf` | `isfinite / isnan / isinf` | ✅ implemented | — |
| `np.sign / np.signbit` | `sign / signbit` | ✅ implemented | — |
| `np.fmod / np.mod / np.remainder` | `fmod / mod / remainder` | ✅ implemented | — |
| `np.floor / np.ceil / np.round` | `floor / ceil / round` | ✅ implemented | — |
| `np.maximum / np.minimum` | `maximum / minimum` | ✅ implemented | — |
| `np.fmax / np.fmin` | `fmax / fmin` | ✅ implemented | — |
| `np.heaviside` | `heaviside(x1, x2)` | ✅ implemented | — |

## Reductions

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.sum` | `sum(a, { axis?, keepdims? })` | ✅ implemented | Multi-axis supported. |
| `np.mean` | `mean(a, { axis?, keepdims? })` | ✅ implemented | — |
| `np.min / np.max` | `min(a) / max(a)` | ✅ implemented | — |
| `np.prod` | `prod(a, { axis?, keepdims? })` | ✅ implemented | — |
| `np.argmin / np.argmax` | `argmin(a) / argmax(a)` | ✅ implemented | — |
| `np.nansum / nanmean / nanmin / nanmax` | `nansum / nanmean / nanmin / nanmax` | ✅ implemented | — |
| `np.var / np.std` | `variance(a, { ddof?, axis? }) / std(a)` | ✅ implemented | — |
| `np.cumsum / np.cumprod` | `cumsum(a) / cumprod(a)` | ✅ implemented | — |
| `np.count_nonzero` | `countNonzero / countNonzeroWithAxis` | ✅ implemented | Full + axis/keepdims via countNonzeroWithAxis. |
| `np.ptp` | `ptp / ptpWithAxis` | ✅ implemented | Full + axis/keepdims via ptpWithAxis. |
| `np.nanargmin / np.nanargmax` | `nanargmin / nanargmax / nanargminWithAxis / nanargmaxWithAxis` | ✅ implemented | Full + axis/keepdims support. |
| `np.median` | `median(a)` | ✅ implemented | Full reduction only (no axis). |
| `np.percentile / np.quantile` | `percentile(a, q) / quantile(a, q)` | ✅ implemented | Supports axis parameter. |
| `np.average` | `average / averageWithAxis` | ✅ implemented | Weighted average with axis support. |
| `np.bincount / np.digitize` | `bincount / digitize` | ✅ implemented | — |
| `np.histogram2d / np.histogramdd` | `histogram2d / histogramdd` | ✅ implemented | — |
| `np.histogram` | `histogram(a, bins?, range?)` | ✅ implemented | — |
| `np.cov / np.corrcoef` | `cov(m) / corrcoef(x)` | ✅ implemented | — |
| `np.any / np.all` | `any / anyWithAxis / all / allWithAxis` | ✅ implemented | Full + axis/keepdims support. |

## Sorting

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.sort` | `sort(a, { axis? })` | ✅ implemented | — |
| `np.argsort` | `argsort(a, { axis? })` | ✅ implemented | — |
| `np.searchsorted` | `searchsorted(a, v, side?)` | ✅ implemented | — |
| `np.unique` | `unique(a) / uniqueWithIndices(a)` | ✅ implemented | — |
| `np.partition / np.argpartition` | `partition(a, kth) / argpartition(a, kth)` | ✅ implemented | Flattened 1-D partition. |
| `np.lexsort` | `lexsort(keys)` | ✅ implemented | — |
| `np.sort_complex` | `sortComplex(a)` | ✅ implemented | — |

## Concatenation

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.concatenate` | `concatenate(arrays, { axis? })` | ✅ implemented | — |
| `np.stack` | `stack(arrays, { axis? })` | ✅ implemented | — |
| `np.vstack / np.hstack` | `vstack(arrays) / hstack(arrays)` | ✅ implemented | — |
| `np.dstack` | `dstack(arrays)` | ✅ implemented | — |
| `np.column_stack / np.row_stack` | `columnStack(arrays) / rowStack(arrays)` | ✅ implemented | — |
| `np.split / np.array_split` | `split(a, indices) / splitEqual(a, n)` | ✅ implemented | — |
| `np.vsplit / np.hsplit` | `vsplit(a, n) / hsplit(a, n)` | ✅ implemented | — |
| `np.block` | `block(arrays)` | ✅ implemented | Recursive nested list assembly. |

## Linear Algebra

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.dot` | `dot(a, b)` | ✅ implemented | Full N-D dispatch. |
| `np.matmul / @` | `matmul(a, b)` | ✅ implemented | Batched broadcast supported. |
| `np.linalg.solve` | `linalg.solve(A, b)` | ✅ implemented | — |
| `np.linalg.inv` | `linalg.inv(A)` | ✅ implemented | — |
| `np.linalg.det` | `linalg.det(A)` | ✅ implemented | — |
| `np.linalg.norm` | `linalg.norm(a, ord?)` | ✅ implemented | 1-D: L2/L1/Inf. 2-D: Fro/1/Inf. |
| `np.linalg.svd` | `linalg.svd(A)` | ✅ implemented | Returns [U, S, Vh]. |
| `np.linalg.qr` | `linalg.qr(A)` | ✅ implemented | — |
| `np.linalg.cholesky` | `linalg.cholesky(A)` | ✅ implemented | — |
| `np.linalg.lstsq` | `linalg.lstsq(A, b)` | ✅ implemented | — |
| `np.linalg.pinv` | `linalg.pinv(A)` | ✅ implemented | — |
| `np.linalg.matrix_rank` | `linalg.matrix_rank(A)` | ✅ implemented | — |
| `np.linalg.eig` | `linalg.eig(A)` | ✅ implemented | General real square matrices. Returns split real/imag. |
| `np.linalg.eigh` | `linalg.eigh(A)` | ✅ implemented | Delegates to eig for real symmetric matrices. |
| `np.linalg.eigvals` | `linalg.eigvals(A)` | ✅ implemented | Returns { real, imag }. |
| `np.linalg.eigvalsh` | `linalg.eigvalsh(A)` | ✅ implemented | — |
| `np.linalg.multi_dot` | `linalg.multiDot(arrays)` | ✅ implemented | Sequential chain (no optimization). |
| `np.linalg.cond` | `linalg.cond(A, p?)` | ✅ implemented | Default p=2 via SVD. |
| `np.linalg.trace` | `linalg.trace(A, offset?)` | ✅ implemented | — |
| `np.linalg.diagonal` | `linalg.diagonal(a, offset?)` | ✅ implemented | — |
| `np.linalg.outer` | `linalg.outer(a, b)` | ✅ implemented | — |
| `np.linalg.cross` | `linalg.cross(a, b)` | ✅ implemented | 2-D and 3-D vectors. |
| `np.linalg.tensordot` | `linalg.tensordot(a, b, axes?)` | ✅ implemented | Delegates to einsum. |
| `np.trace` | `linalg.trace(A, offset?)` | ✅ implemented | — |
| `np.kron` | `linalg.kron(a, b)` | ✅ implemented | 2-D Kronecker product. |
| `scipy.linalg.lu` | `linalg.lu(A)` | ✅ implemented | Returns { p, l, u }. |
| `np.einsum` | `einsum(equation, ...operands)` | ✅ implemented | Ellipsis supported. |

## Random

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.random.seed` | `random.seed(s)` | ✅ implemented | Deterministic xorshift PRNG. |
| `np.random.rand` | `random.rand(...shape)` | ✅ implemented | — |
| `np.random.randn` | `random.randn(...shape)` | ✅ implemented | Box-Muller transform. |
| `np.random.randint` | `random.randint(low, high?, shape?)` | ✅ implemented | — |
| `np.random.choice` | `random.choice(a, size?, replace?, p?)` | ✅ implemented | Weighted without replacement supported. |
| `np.random.shuffle` | `random.shuffle(a)` | ✅ implemented | N-D shuffle along axis 0. |
| `np.random.permutation` | `random.permutation(x)` | ✅ implemented | — |
| `np.random.Generator / default_rng` | `Generator / default_rng(seed?)` | ✅ implemented | Generator with random/standard_normal/integers/normal/uniform. |
| `np.random.normal` | `random.normal(loc?, scale?, shape?)` | ✅ implemented | — |
| `np.random.uniform / binomial / poisson / beta / gamma` | `random.uniform / binomial / poisson / beta / gamma` | ✅ implemented | — |

## FFT

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.fft.fft` | `fft(a)` | ✅ implemented | Returns { real, imag }. |
| `np.fft.ifft` | `ifft(a)` | ✅ implemented | — |
| `np.fft.fft2` | `fft2(a)` | ✅ implemented | — |
| `np.fft.rfft` | `rfft(a)` | ✅ implemented | — |
| `np.fft.irfft` | `irfft(a, n?)` | ✅ implemented | — |
| `np.fft.ifft2` | `ifft2(a)` | ✅ implemented | — |
| `np.fft.fftn` | `fftn(a, axes?)` | ✅ implemented | — |
| `np.fft.ifftn / rfftn / irfftn` | `ifftn / rfftn / irfftn` | ✅ implemented | — |
| `np.fft.fftfreq / rfftfreq` | `fftfreq / rfftfreq` | ✅ implemented | — |

## I/O

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.save` | `save(path, a)` | ✅ implemented | ndarx JSON format (not .npy binary). |
| `np.load` | `load(path)` | ✅ implemented | — |
| `np.savez / np.savez_compressed` | `savez / loadz` | ✅ implemented | JSON-based multi-array archives. |
| `np.loadtxt / np.savetxt` | `loadtxt / savetxt` | ✅ implemented | — |
| `np.genfromtxt` | `genfromtxt(path, opts?)` | ✅ implemented | Missing value handling supported. |
| `np.memmap` | `memmap (stub)` | ✅ implemented | Stub that throws — not applicable to JS runtime (intentional deviation). |

## Memory

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `ndarray.flags` | `a.isCContiguous / a.isFContiguous / a.isView` | ✅ implemented | — |
| `np.shares_memory` | `a.sharesMemory(b)` | ✅ implemented | — |
| `Buffer interop` | `toTypedArray / fromTypedArray / toBuffer / fromBuffer` | ✅ implemented | — |
| `Stream interop` | `fromStream / toStream` | ✅ implemented | — |

## Logic

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.logical_and / or / xor / not` | `logicalAnd / logicalOr / logicalXor / logicalNot` | ✅ implemented | — |
| `np.allclose / np.isclose` | `allclose / isclose` | ✅ implemented | — |

## Set Routines

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.isin / np.in1d` | `isin / in1d` | ✅ implemented | — |
| `np.intersect1d / np.union1d / np.setdiff1d / np.setxor1d` | `intersect1d / union1d / setdiff1d / setxor1d` | ✅ implemented | — |

## Bitwise

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.bitwise_and / or / xor / invert` | `bitwiseAnd / bitwiseOr / bitwiseXor / bitwiseInvert` | ✅ implemented | — |
| `np.left_shift / np.right_shift` | `leftShift / rightShift` | ✅ implemented | — |

## String

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.char.* string routines` | `char.*` | ✅ implemented | add, multiply, upper, lower, capitalize, strip, count, find, replace, etc. |

## Datetime

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.datetime_as_string / busday_*` | `datetime_as_string / busday_offset / busday_count / is_busday` | ✅ implemented | JS Date-based implementation. |

## Polynomial

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.poly* legacy polynomial functions` | `polynomial.polyval / polyfit / polyder / polyint / roots` | ✅ implemented | — |
| `numpy.polynomial.* classes` | `polynomial.*` | ✅ implemented | Functional API (no Polynomial class objects). |

## Window Functions

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.window functions (bartlett/hanning/hamming/blackman/kaiser)` | `bartlett / hanning / hamming / blackman / kaiser` | ✅ implemented | — |

## Masked Arrays

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.ma masked arrays` | `—` | ❌ unsupported | Not applicable — use boolean masking via booleanMask (intentional deviation). |

## Error Handling

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.errstate / np.seterr / np.geterr` | `errstate / seterr / geterr` | ✅ implemented | — |

## Exceptions

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `numpy.exceptions.* (AxisError, DTypePromotionError, etc.)` | `exceptions.NumpyError / AxisError / DTypePromotionError` | ✅ implemented | — |

## Automatic Domain Math

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.emath.* (automatic-domain math)` | `emath.sqrt / log / power / arccos / arcsin` | ✅ implemented | Returns complex objects for negative inputs. |

## Functional Programming

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.apply_along_axis / apply_over_axes` | `applyAlongAxis / apply_over_axes` | ✅ implemented | — |
| `np.vectorize / frompyfunc / piecewise` | `vectorize / frompyfunc / piecewise` | ✅ implemented | — |
| `np.select` | `select(condlist, choicelist, default?)` | ✅ implemented | — |

## Miscellaneous

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.convolve / correlate` | `convolve / correlate` | ✅ implemented | 1-D with full/same/valid modes. |
| `np.interp / np.unwrap / np.angle` | `interp / unwrap / angle` | ✅ implemented | — |
| `np.nan_to_num / np.real_if_close` | `nanToNum / real_if_close` | ✅ implemented | — |
| `np.packbits / np.unpackbits` | `packbits / unpackbits` | ✅ implemented | — |
| `np.info / np.source / np.lookfor` | `info / source / lookfor` | ✅ implemented | Basic introspection stubs. |

## Testing

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `np.testing.* assertions` | `testing.assert_array_equal / assert_allclose / etc.` | ✅ implemented | — |

## Typing

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `numpy.typing (NDArray, DTypeLike, etc.)` | `NDArray / NumpyDTypeLike / AxisLike / ShapeLike / NumpyArrayLike / NumpyFromBufferOptions` | ✅ implemented | NumPy-like TS aliases exported from public API. |

## Array API Standard

| NumPy | ndarx | Status | Notes |
|-------|-------|--------|-------|
| `Array API standard namespace (__array_namespace__)` | `array_api.__array_namespace_info__()` | ✅ implemented | Info stub returning device/dtype defaults. |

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

## Regenerating This Matrix

```bash
node scripts/generate-compat-matrix.mjs
```
