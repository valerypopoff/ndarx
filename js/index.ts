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
  abs,
  add,
  arange,
  array,
  arrayFromFlat,
  argmax,
  argmin,
  ascontiguousarray,
  broadcastTo,
  concatenate,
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
  hstack,
  less,
  lessEqual,
  linspace,
  log,
  matmul,
  max,
  mean,
  min,
  multiply,
  nanmax,
  nanmean,
  nanmin,
  nansum,
  negative,
  notEqual,
  ones,
  power,
  prod,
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
