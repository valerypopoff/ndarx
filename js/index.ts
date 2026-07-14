/**
 * ndarx — NumPy-inspired N-dimensional arrays for Node.js
 *
 * Main entry point. Exposes a NumPy-inspired free-function and namespace API.
 *
 * ```js
 * import { zeros, array, sum, where_, zerosLike } from 'ndarx';
 *
 * const a = zeros([3, 4]);
 * const b = array([[1, 2, 3], [4, 5, 6]]);
 * const s = sum(a, { axis: 0 });
 * ```
 */

// Re-export types
export type { DTypeLike, DTypeInfo } from './dtypes.js';
export type { INdArray, ReduceOptions } from './ndarray.js';
export type { IndexKey, Slice, IndexSpecObject } from './indexing.js';
export type { UfuncOptions } from './ufunc.js';
export type { ReduceOpts } from './api.js';
export type {
  NDArray,
  DTypeLikeT as NumpyDTypeLike,
  AxisLike,
  ShapeLike,
  ArrayLike as NumpyArrayLike,
  FromBufferOptions as NumpyFromBufferOptions,
} from './typing.js';
export { add, subtract, multiply, divide, negative, abs, sqrt, exp, log, fma } from './ufunc.js';

// Re-export indexing helpers
export { newaxis, ellipsis, s, parseIndexString, toSpecObjects } from './indexing.js';

// Re-export dtype utilities
export { dtypes, isDType, isIntegerLike } from './dtypes.js';

// Re-export NumPy-style constants
export { pi, e, euler_gamma, inf, nan } from './constants.js';

// Re-export Phase 5 API: free function wrappers, _like helpers, nested array
export {
  // Reduction free functions (options-object pattern)
  sum, mean, min, max, prod, argmin, argmax,
  nansum, nanmean, nanmin, nanmax,
  // Statistical free functions (P2-C)
  variance, std, cumsum, cumprod, median,
  // Sorting & searching free functions (P2-B)
  sort, argsort, searchsorted,
  // Concatenation & stacking free functions (P2-E)
  concatenate, stack, vstack, hstack, split, splitEqual,
  // Creation free functions (P2-D)
  eye,
  // Creation helpers
  zerosLike, onesLike, emptyLike, fullLike,
  // Utility free functions
  reshape, transpose, flatten, tolist,
  // Primary array constructors
  array, arrayFromFlat,
  // Nested array creation
  arrayNested, inferShapeAndFlatten,
} from './api.js';
export type { StatsOptions } from './api.js';

// Re-export remaining P2 completeness APIs implemented at JS layer
export {
  // Linear algebra namespace (P2-A + missing eig/lu)
  linalg,
  outer, tensordot, kron, cross,
  vdot, inner, vecdot, matvec, vecmat, einsum_path,
  // P0 creation aliases/helpers
  asarray, asanyarray, asarray_chkfinite, ascontiguousarray, asfortranarray, requireArray as require,
  atleast_1d, atleast_2d, atleast_3d,
  logspace, geomspace, indices, ix_, ogrid, mgrid, vander,
  // Sorting/searching completeness (P2-B)
  unique, uniqueWithIndices,
  // Statistical completeness (P2-C)
  percentile, quantile, histogram, corrcoef, cov,
  nanmedian, nanstd, nanvar, nanpercentile, nanquantile,
  nanprod, nancumsum, nancumprod, histogram_bin_edges,
  // Creation completeness (P2-D)
  diagflat, tri, tile, repeat,
  // Array manipulation completeness
  ravel, squeeze, expandDims, swapaxes, moveaxis, broadcastTo, broadcastArrays,
  broadcast_shapes, broadcast, flatiter, iterable,
  ndindex, ndenumerate, nditer, nested_iters,
  flip, fliplr, flipud, rot90, roll, rollaxis, permute_dims, matrix_transpose, copyto,
  append, delete_ as delete, insert, resize, trim_zeros, pad,
  // Advanced indexing completeness
  takeAlongAxis, putAlongAxis, take,
  choose, place, put, putmask, fill_diagonal, mask_indices,
  nonzero, argwhere, flatnonzero, extract, compress,
  ravel_multi_index, unravel_index,
  diag_indices, diag_indices_from,
  tril_indices, tril_indices_from, triu_indices, triu_indices_from,
  // Ufunc/math completeness
  square, log2, log10, log1p, expm1,
  positive, reciprocal, exp2, logaddexp, logaddexp2,
  sin, cos, tan, arcsin, arccos, arctan, arctan2,
  sinh, cosh, tanh, arcsinh, arccosh, arctanh, asinh, acosh, atanh,
  isfinite, isnan, isinf, sign, signbit,
  copysign, frexp, ldexp, nextafter, spacing,
  gcd, lcm,
  mod, remainder, fmod, floor_divide, float_power, modf, divmod,
  floor, ceil, round, rint, fix, trunc,
  real, imag, conj, conjugate,
  sinc,
  i0,
  setbufsize, getbufsize, show_runtime,
  maximum, minimum, fmax, fmin, heaviside,
  // Logic + reduction completeness
  logicalAnd, logicalOr, logicalXor, logicalNot,
  isclose, allclose,
  any, all, countNonzero, ptp, nanargmin, nanargmax,
  // Set routines
  isin, in1d, intersect1d, union1d, setdiff1d, setxor1d,
  // Bitwise operations
  bitwiseAnd, bitwiseOr, bitwiseXor, bitwiseInvert, leftShift, rightShift,
  // Sorting gaps
  partition, argpartition, lexsort,
  // Miscellaneous helpers
  nanToNum, average, applyAlongAxis, vectorize, select,
  convolve, correlate, interp, block,
  // Concatenation completeness (P2-E)
  dstack, columnStack, rowStack, vsplit, hsplit, dsplit, unstack,
  // Einsum (P2-H)
  einsum,
  // Random module (P2-D)
  random,
  // FFT + I/O (Phase B)
  fft, ifft, fft2, rfft, irfft, ifft2,
  save, load,
  // Phase H: Dtype utilities
  finfo, iinfo, can_cast, promote_types, result_type, intp, uintp,
  // Phase H: Reduction axis/keepdims extensions
  anyWithAxis, allWithAxis, countNonzeroWithAxis, ptpWithAxis,
  nanargminWithAxis, nanargmaxWithAxis, averageWithAxis,
  // Phase H: Counting helpers
  bincount, digitize, histogram2d, histogramdd,
  // Phase I: Sorting
  sortComplex,
  // Phase I: Random — Generator/default_rng
  Generator, default_rng,
  // Phase I: FFT long tail
  fftn, ifftn, rfftn, irfftn, fftfreq, rfftfreq,
  fftshift, ifftshift, hfft, ihfft,
  // Phase I: I/O long tail
  savez, savez_compressed, loadz, NpzFile, npzfile, fromregex, savetxt, loadtxt, genfromtxt, memmap,
  // Phase J: Domain-specific modules
  char, datetime_as_string, busday_offset, busday_count, is_busday,
  polynomial,
  bartlett, hanning, hamming, blackman, kaiser,
  emath, seterr, geterr, errstate,
  packbits, unpackbits,
  testing, exceptions, array_api, to_dlpack, from_dlpack,
  // Phase J: Remaining partials
  unwrap, angle, real_if_close,
  meshgrid, fromfunction, fromiter, fromstring,
  apply_over_axes, frompyfunc, piecewise,
  info, source, lookfor,
} from './p2.js';
export type { ComplexArray, FInfoResult, IInfoResult } from './p2.js';

// Re-export Arena for memory management (P3-B)
export { Arena, currentArena } from './arena.js';

// Re-export chunked processing utilities (P3-C)
export { chunked, chunkedAsync } from './chunked.js';

// Re-export interop utilities (P3-D)
export {
  toTypedArray,
  fromTypedArray,
  fromFloat64ArrayView,
  fromInt32ArrayView,
  toBuffer,
  fromBuffer,
  frombuffer,
  fromStream,
  toStream,
  toArrowTable,
  fromArrowTable,
} from './interop.js';

// Binding loader — tries native .node addon first, falls back to Wasm.
// The loader handles platform detection and tier selection transparently.
export {
  // Binding tier info
  tier,
  wasmTierFlavor,
  linalgBackendConfig,
  // Array creation
  zeros, ones, empty, fromFloat64Array, fromInt32Array, arange, linspace, full,
  // NdArray class
  NdArray,
  // Native scalar reduction kernels (Phase 4)
  sumAllScalar, meanAllScalar, minAllScalar, maxAllScalar,
  // Array creation P2-D (raw bindings)
  diag, tril, triu,
  // Binary ufuncs
  addScalar, subtractScalar, multiplyScalar,
  divideScalar, power, powerScalar,
  // Binary ufuncs with `out` parameter (P0-A)
  addInto, subtractInto, multiplyInto, divideInto,
  // Comparison ufuncs
  equal, notEqual, less, lessEqual, greater, greaterEqual,
  // Linear algebra (basic)
  dot, matmul,
  // Conditional & clipping
  where_, clipArray, clip,
} from './loader.js';
