/**
 * Experimental compatibility surface.
 *
 * APIs in this module can change or disappear without the supported alpha
 * deprecation process. Importing this entry point intentionally installs the
 * broad prototype compatibility layer, including private non-DLPack analogues.
 */

import { installExperimentalPrototypeExtensions } from './loader.js';

installExperimentalPrototypeExtensions();

export * from './index.js';
export { withFloat32Scope, type Float32Scope, type ScopedFloat32, withFloat64Scope, type Float64Scope, type ScopedFloat64, type ScopedMask } from './stable-api.js';
export { projectionMeanSquareFloat64 } from './projection.js';
export { filterFiniteFloat64 } from './filter-finite.js';
export { interleaveFloat64Into } from './interleave.js';
export { choleskyFloat64, correlationStatsFloat64, filterFloat64Frame, addIntoFloat64Array, copyToFloat64Array } from './stable-api.js';

// Explicit broad re-exports resolve names that also exist on the supported
// facade. Experimental consumers intentionally receive the wider signatures.
export {
  array,
  arrayFromFlat,
  argmax,
  argmin,
  argsort,
  concatenate,
  cumsum,
  hstack,
  max,
  mean,
  median,
  min,
  nanmax,
  nanmean,
  nanmin,
  nansum,
  prod,
  stack,
  std,
  sum,
  tolist,
  variance,
  vstack,
} from './api.js';
export {
  abs,
  add,
  divide,
  exp,
  log,
  multiply,
  negative,
  sqrt,
  subtract,
} from './ufunc.js';
export {
  log2,
  log10,
  log1p,
  expm1,
  sin,
  cos,
  tan,
  floor,
  ceil,
  trunc,
  round,
  isinf, nanToNum,
  ascontiguousarray,
  broadcastTo,
  corrcoef,
  cov,
  fft,
  ifft,
  irfft,
  rfft,
  percentile,
  requireArray as require,
  show_runtime,
  take,
} from './p2.js';
export {
  frombuffer,
  toBuffer,
  toTypedArray,
} from './interop.js';

export * from './api.js';
export * from './ufunc.js';
export * from './p2.js';
export { transpose } from './api.js';
export { takeAlongAxis, linalg, any, all, countNonzero, isclose, allclose, isnan, nanstd, nanvar, isfinite, logicalAnd, logicalOr, logicalNot } from './p2.js';
export * from './arena.js';
export * from './chunked.js';
export * from './interop.js';
export * from './indexing.js';
export * from './constants.js';

export type {
  ExperimentalNdArray,
  RawNdArray,
  INdArray,
  ReduceOptions,
} from './ndarray.js';
export type { NDArray } from './typing.js';
export type {
  AxisStatsOptions,
  ScalarStatsOptions,
  StatsOptions,
} from './api.js';
export type { UfuncOptions } from './ufunc.js';
export type {
  FromBufferOptions,
  SupportedTypedArray,
} from './interop.js';

export type {
  DTypeInfo,
  DTypeLike,
  ExperimentalDType,
} from './dtypes.js';
export {
  dtypes,
  isDType,
  isIntegerLike,
} from './dtypes.js';

export type {
  AxisLike,
  ShapeLike,
  ArrayLike as NumpyArrayLike,
  DTypeLikeT as NumpyDTypeLike,
  FromBufferOptions as NumpyFromBufferOptions,
} from './typing.js';

export {
  NdArray,
  addInto,
  addScalar,
  arange,
  clip,
  clipArray,
  diag,
  divideInto,
  divideScalar,
  dot,
  empty,
  equal,
  eye,
  fromFloat64Array,
  fromInt32Array,
  full,
  greater,
  greaterEqual,
  less,
  lessEqual,
  linspace,
  linalgBackendConfig,
  matmul,
  maxAllScalar,
  meanAllScalar,
  minAllScalar,
  multiplyInto,
  multiplyScalar,
  notEqual,
  ones,
  power,
  powerScalar,
  split,
  splitEqual,
  subtractInto,
  subtractScalar,
  sumAllScalar,
  tril,
  triu,
  tier,
  wasmTierFlavor,
  where_,
  zeros,
} from './loader.js';
