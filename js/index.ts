/**
 * Supported ndarx alpha facade.
 *
 * This entry point is intentionally narrow. NumPy-like long-tail helpers,
 * private analogues, placeholder protocols, and compatibility experiments are
 * available only from `ndarx/experimental`.
 */

export type {
  SupportedConstructionDType,
  SupportedDType,
  SupportedDTypeInfo,
  SupportedFromBufferDType,
  SupportedRangeDType,
} from './dtypes.js';
export type {
  SupportedNdArray,
  SupportedNdArray as INdArray,
  SupportedNdArray as NDArray,
} from './supported-array.js';
export type {
  AxisReduceOptions,
  AxisStatsOptions,
  FromBufferOptions,
  NdArrayConstructor,
  ReduceOptions,
  ScalarReduceOptions,
  ScalarStatsOptions,
  StatsOptions,
  SupportedTypedArray,
} from './stable-api.js';
export type {
  NativeFallbackReason,
  RuntimeInfo,
} from './diagnostics.js';
export { filterFiniteFloat64 } from './filter-finite.js';
export { interleaveFloat64Into } from './interleave.js';
export { projectionMeanSquareFloat64 } from './projection.js';
export { createRng, type SeededRng } from './seeded-rng.js';
export type { NdarxErrorCode } from './errors.js';

export {
  isSupportedDType,
  supportedDtypes,
} from './dtypes.js';
export {
  NdarxError,
} from './errors.js';
export {
  showRuntime,
  show_runtime,
} from './diagnostics.js';
export {
  NdArray,
  addIntoFloat64Array,
  copyToFloat64Array,
  filterFloat64Frame,
  withFloat32Scope,
  type Float32Scope,
  type ScopedFloat32,
  withFloat64Scope,
  type Float64Scope,
  type ScopedFloat64,
  argsort, takeAlongAxis, type ArgsortOptions, type ScopedIndices,
  type ScopedMask,
  type ScopedSpectrum,
  abs,
  add,
  arange,
  array,
  arrayFromFlat,
  argmax,
  argmin,
  ascontiguousarray,
  broadcastTo,
  cholesky,
  clip,
  concatenate,
  corrcoef,
  fft,
  rfft,
  ifft,
  irfft,
  type FourierSpectrum,
  cov,
  divide,
  dot,
  equal,
  exp,
  fromFloat64Array,
  fromFloat32Array,
  fromInt32Array,
  fromUint8Array,
  frombuffer,
  full,
  greater,
  greaterEqual,
  any, all, countNonzero,
  diff, cumsum, type DiffOptions, type CumsumOptions,
  isclose, allclose, type CloseOptions,
  isfinite, isnan, logicalAnd, logicalOr, logicalNot, where,
  hstack,
  less,
  lessEqual,
  linspace,
  log,
  lstsq,
  type LeastSquaresResult,
  matmul,
  max,
  mean,
  median,
  min,
  multiply,
  nanmax,
  nanmean,
  nanmin,
  nansum,
  nanstd,
  nanvar,
  negative,
  norm,
  notEqual,
  ones,
  percentile,
  power,
  prod,
  qr,
  rms,
  solve,
  svd,
  sqrt,
  stack,
  std,
  subtract,
  sum,
  take,
  tier,
  toBuffer,
  toTypedArray,
  toUint8ClampedArray,
  tolist,
  variance,
  vstack,
  wasmTierFlavor,
  zeros,
} from './stable-api.js';

export { rmsColumns, nanstdColumns } from './raw-columns.js';
