import type {
  DTypeLike,
  SupportedConstructionDType,
  SupportedDType,
  SupportedFromBufferDType,
  SupportedRangeDType,
} from './dtypes.js';
import { types as nodeTypes } from 'node:util';
import type { INdArray as InternalNdArray } from './ndarray.js';
import type { SupportedList, SupportedNdArray } from './supported-array.js';
import {
  array as internalArray,
  concatenate as internalConcatenate,
  stack as internalStack,
} from './api.js';
import {
  abs as internalAbs,
  arange as internalArange,
  exp as internalExp,
  fromFloat64Array as internalFromFloat64Array,
  fromFloat32Array as internalFromFloat32Array,
  fromInt32Array as internalFromInt32Array,
  fromUint8Array as internalFromUint8Array,
  wasmByteProjection,
  wasmMatrixOutput,
  wasmDense,
  nativeVectorAdd,
  nativeAddInto,
  nativeCopyInto,
  wasmCopyInto,
  hasRowMask,
  full as internalFull,
  linspace as internalLinspace,
  log as internalLog,
  negative as internalNegative,
  ones as internalOnes,
  isTrustedNdArray,
  invokeStablePercentile,
  invokeStableFourier,
  filterRealFrame,
  invokeStableRealSpectrum,
  invokeStableInverseRealSpectrum,
  releasePrivateTemporary,
  invokeStableMatrixKernel,
  invokeStableQr,
  invokeStableSvd,
  invokeStableBinaryKernel,
  invokeStableScalarBinaryKernel,
  invokeStableBackendMethod,
  readStableBackendProperty,
  sqrt as internalSqrt,
  type StableBinaryKernel,
  type StableScalarBinaryKernel,
  type StableBackendMethod,
  type StableBackendProperty,
  tier as internalTier,
  wasmTierFlavor as internalWasmTierFlavor,
  zeros as internalZeros,
} from './loader.js';
import {
  frombuffer as internalFrombuffer,
} from './interop.js';
import { invokeSupported, NdarxError } from './errors.js';
import { SUPPORTED_ARRAY_RAW } from './supported-facade-internal.js';
import {
  INT32_MAX,
  MAX_ARRAY_RANK,
  MAX_JS_NUMBER_STAGING_ELEMENTS,
  checkedArrayByteSize,
  checkedShapeProduct,
  intrinsicTypedArrayBuffer,
  intrinsicTypedArrayLength,
  intrinsicTypedArrayName,
  isSharedArrayBuffer,
  validateShapeVector,
} from './allocation-guards.js';

export interface ScalarReduceOptions {
  axis?: never;
  keepdims?: never;
  ddof?: never;
}

export interface AxisReduceOptions {
  axis: number;
  keepdims?: boolean;
  ddof?: never;
}

type BasicReduceOptions = ScalarReduceOptions | AxisReduceOptions;

export type ReduceOptions = BasicReduceOptions;

type SupportedReductionOptions = ReduceOptions;

export interface ScalarStatsOptions {
  axis?: never;
  ddof?: 0 | 1;
  keepdims?: never;
}

export interface AxisStatsOptions {
  axis: number;
  ddof?: 0 | 1;
  keepdims?: boolean;
}

export type StatsOptions = ScalarStatsOptions | AxisStatsOptions;

export type SupportedTypedArray =
  | Float32Array
  | Float64Array
  | Int32Array;

export interface FromBufferOptions {
  dtype?: SupportedFromBufferDType;
  count?: number;
  offset?: number;
}

export type NdArrayConstructor = abstract new (...args: never[]) => SupportedNdArray;
export const tier: 'native' | 'wasm' = internalTier;
export const wasmTierFlavor: 'scalar' | 'simd' | 'relaxed-simd' | null =
  internalWasmTierFlavor;

const FLOAT64_ONLY = ['float64'] as const;
const FLOAT_DTYPES = ['float32', 'float64'] as const;
const BOOL_ONLY = ['bool'] as const;
const CONSTRUCTION_DTYPES = ['bool', 'int32', 'float32', 'float64'] as const;
const RANGE_DTYPES = ['int32', 'uint32', 'float64'] as const;
const FROMBUFFER_DTYPES = ['uint8', 'float64'] as const;
const TYPED_ARRAY_DTYPES = ['int32', 'float32', 'float64'] as const;
const CAST_DTYPES = ['bool', 'int32', 'uint32', 'float32', 'float64'] as const;
const RECORDED_CAST_TARGETS = new Map<string, string>([
  ['bool', 'int32'],
  ['int32', 'float64'],
  ['uint32', 'float32'],
  ['float64', 'int32'],
]);
const SUPPORTED_DTYPES = ['bool', 'int32', 'uint8', 'uint32', 'float32', 'float64'] as const;

const SUPPORTED_ARRAY_PROPERTIES = [
  'T',
  'dtype',
  'isCContiguous',
  'isFContiguous',
  'isView',
  'itemSize',
  'nbytes',
  'ndim',
  'shape',
  'size',
  'strides',
] as const;

const SUPPORTED_ARRAY_METHODS = [
  'astype',
  'booleanMask',
  'copy',
  'flatten',
  'getItem',
  'item',
  'mayShareMemory',
  'reshape',
  'sharesMemory',
  'take',
  'toF64Array',
  'tolist',
] as const;

type SupportedArrayProperty = typeof SUPPORTED_ARRAY_PROPERTIES[number];
type SupportedArrayMethod = typeof SUPPORTED_ARRAY_METHODS[number];

const supportedArrayPropertyNames = new Set<string>(SUPPORTED_ARRAY_PROPERTIES);
const supportedArrayMethodNames = new Set<string>(SUPPORTED_ARRAY_METHODS);
const supportedArrayMemberNames = [
  ...SUPPORTED_ARRAY_PROPERTIES,
  ...SUPPORTED_ARRAY_METHODS,
].sort();

const stableProxyByInternal = new WeakMap<object, SupportedNdArray>();
type StableArrayMetadata = Readonly<{
  shape: readonly number[];
  strides: readonly number[];
  dtype: string;
  ndim: number;
  size: number;
  nbytes: number;
  itemSize: number;
  isView: boolean;
  isCContiguous: boolean;
  isFContiguous: boolean;
}>;
type StableArrayState = {
  readonly array: InternalNdArray;
  metadata?: StableArrayMetadata;
  pending?: PendingMatrix;
  usedForAdd?: boolean;
  firstBatchExport?: boolean;
};
type DenseMatrix = {
  kind: 'dense';
  backing: { source: object } | { data: Float64Array };
  rows: number;
  width: number;
  center?: Float64Array;
  scale?: Float64Array;
  statistics?: Map<string, InternalNdArray>;
};
type ScalarVector = { kind: 'vector'; data: Float64Array; ops: string; scalars: number[] };
const scalarOps = { add: '+', subtract: '-', multiply: '*', divide: '/' } as const;
const evaluateVector = (p: ScalarVector): Float64Array =>
  wasmDense!.vector!.run(p.data, p.ops, new Float64Array(p.scalars));

type PendingMatrix =
  | { kind: 'add'; left: InternalNdArray; right: InternalNdArray }
  | ScalarVector
  | DenseMatrix
  | { kind: 'transpose'; root: StableArrayState }
  | { kind: 'transposeCopy'; source: DenseMatrix }
  | { kind: 'bytes'; bytes: Uint8Array; shape: number[] }
  | { kind: 'product'; bytes: Uint8Array; rows: number; weights: InternalNdArray; size: number; exported: boolean }
  | { kind: 'view'; root: StableArrayState; shape: number[] };
const stateByStableProxy = new WeakMap<object, StableArrayState>();
const noRow = new Float64Array(0);
// Before deriving an independent array, replace the private Wasm owner
// with one immutable snapshot. No exposed handle or view is consumed.
const shareDense = (matrix: DenseMatrix): DenseMatrix => {
  if ('source' in matrix.backing) matrix.backing = { data: wasmDense!.snapshot(matrix.backing.source) };
  return matrix;
};
const runDense = (
  matrix: DenseMatrix, operation: 'matrix' | 'transposeCopy' | 'gram' | 'mean' | 'std' | 'variance',
  ddof = 0, keepdims = false,
): InternalNdArray => 'source' in matrix.backing
  ? wasmDense!.read(matrix.backing.source, operation, ddof, keepdims)
  : wasmDense!.run(matrix.backing.data, matrix.width, matrix.center ?? noRow,
    matrix.scale ?? noRow, operation, ddof, keepdims);

// Only pending immutable owners can reuse reductions. Store independent
// small vectors and never propagate them to a derived row expression.
const denseStatistic = (
  matrix: DenseMatrix, name: 'mean' | 'std' | 'variance', ddof: number, keepdims: boolean,
): InternalNdArray => {
  if (matrix.width > 1024) return runDense(matrix, name, ddof, keepdims);
  const key = name + '/' + ddof + '/' + keepdims;
  const hit = matrix.statistics?.get(key);
  if (hit) return invokeInternalMethod<InternalNdArray>(hit, 'copy');
  const result = runDense(matrix, name, ddof, keepdims);
  matrix.statistics ??= new Map();
  matrix.statistics.set(key, invokeInternalMethod<InternalNdArray>(result, 'copy'));
  return result;
};

const readStableArrayMetadata = (array: InternalNdArray): StableArrayMetadata => {
  // Metadata belongs to the facade's existing ownership record. A separate
  // raw-array WeakMap adds an ephemeron table to every large-buffer lifetime;
  // under incremental GC, the composed workflow retained entire old batches.
  // Trusted experimental arrays without a facade simply read fresh metadata.
  const proxy = stableProxyByInternal.get(array as object);
  const state = proxy === undefined ? undefined : stateByStableProxy.get(proxy);
  const cached = state?.metadata;
  if (cached !== undefined) return cached;

  const raw = invokeStableBackendMethod(array, 'metadata') as StableArrayMetadata;
  const metadata = Object.freeze({
    shape: Object.freeze(Array.from(raw.shape)),
    strides: Object.freeze(Array.from(raw.strides)),
    dtype: raw.dtype,
    ndim: raw.ndim,
    size: raw.size,
    nbytes: raw.nbytes,
    itemSize: raw.itemSize,
    isView: raw.isView,
    isCContiguous: raw.isCContiguous,
    isFContiguous: raw.isFContiguous,
  });
  if (state !== undefined) state.metadata = metadata;
  return metadata;
};

const StableNdArrayFacade = function NdArray(): never {
  throw new NdarxError(
    'NDARX_E_TYPE',
    '[NDARX_E_TYPE] NdArray cannot be constructed directly; use a supported factory',
  );
};
Object.defineProperty(StableNdArrayFacade, Symbol.hasInstance, {
  configurable: false,
  value: (value: unknown): boolean => value !== null
    && typeof value === 'object'
    && stateByStableProxy.has(value),
});
export const NdArray = StableNdArrayFacade as unknown as NdArrayConstructor;

const formatDtypes = (dtypes: readonly string[]): string =>
  dtypes.length === 1
    ? dtypes[0]
    : dtypes.length === 2
      ? `${dtypes[0]} or ${dtypes[1]}`
      : `${dtypes.slice(0, -1).join(', ')}, or ${dtypes[dtypes.length - 1]}`;

const dtypeFailure = (
  operation: string,
  received: unknown,
  supported: readonly string[],
): never => {
  let rendered: string;
  try {
    rendered = typeof received === 'string' ? received : String(received);
  } catch {
    rendered = '<unprintable>';
  }
  throw new NdarxError(
    'NDARX_E_DTYPE',
    `[NDARX_E_DTYPE] ${operation} supports ${formatDtypes(supported)}; received ${rendered}`,
  );
};

const requireRequestedDtype = (
  operation: string,
  requested: unknown,
  supported: readonly string[],
  defaultDtype: string,
): void => {
  const dtype = requested === undefined ? defaultDtype : requested;
  if (typeof dtype !== 'string' || !supported.includes(dtype)) {
    dtypeFailure(operation, dtype, supported);
  }
};

function requireArrayDtype(
  operation: string,
  array: unknown,
  supported: readonly string[],
): asserts array is InternalNdArray {
  if (array === null || typeof array !== 'object') {
    throw new NdarxError(
      'NDARX_E_TYPE',
      `[NDARX_E_TYPE] ${operation} expects an ndarx array`,
    );
  }
  const state = stateByStableProxy.get(array);
  if (state?.pending?.kind === 'dense' || state?.pending?.kind === 'vector' || state?.pending?.kind === 'add') {
    if (!supported.includes('float64')) dtypeFailure(operation, 'float64', supported);
    return;
  }
  const internal = state?.array;
  if (internal === undefined && !isTrustedNdArray(array)) {
    throw new NdarxError(
      'NDARX_E_TYPE',
      `[NDARX_E_TYPE] ${operation} expects an ndarx array`,
    );
  }
  const dtype = readStableArrayMetadata((internal ?? array) as InternalNdArray).dtype;
  if (typeof dtype !== 'string' || !supported.includes(dtype)) {
    dtypeFailure(operation, dtype, supported);
  }
}

const requireSameFloatDtype = (operation: string, left: SupportedNdArray, right: SupportedNdArray): 'float32' | 'float64' => {
  requireArrayDtype(operation, left, FLOAT_DTYPES);
  requireArrayDtype(operation, right, FLOAT_DTYPES);
  const dtype = readStableArrayMetadata(toInternal(left)).dtype;
  if (dtype !== readStableArrayMetadata(toInternal(right)).dtype) {
    throw new NdarxError('NDARX_E_DTYPE', `[NDARX_E_DTYPE] ${operation} requires matching floating dtypes`);
  }
  return dtype as 'float32' | 'float64';
};

const getArrayShape = (array: InternalNdArray | SupportedNdArray): readonly number[] =>
  readStableArrayMetadata(toInternal(array)).shape;

const getArrayStrides = (array: InternalNdArray | SupportedNdArray): readonly number[] =>
  readStableArrayMetadata(toInternal(array)).strides;

const requireRankAtMost = (
  operation: string,
  array: InternalNdArray | SupportedNdArray,
  maximum: number,
): void => {
  const rank = getArrayShape(array).length;
  if (rank > maximum) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${operation} supports arrays with rank at most ${maximum}; received rank ${rank}`,
    );
  }
};

const requireRankExactly = (
  operation: string,
  array: InternalNdArray | SupportedNdArray,
  expected: number,
): void => {
  const rank = getArrayShape(array).length;
  if (rank !== expected) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${operation} supports rank-${expected} arrays; received rank ${rank}`,
    );
  }
};

const isContiguousBroadcastView = (
  shape: readonly number[],
  strides: readonly number[],
): boolean => {
  if (shape.length !== strides.length || !strides.some((stride) => stride === 0)) return false;
  let expectedStride = 1;
  for (let axis = shape.length - 1; axis >= 0; axis -= 1) {
    const dimension = shape[axis] ?? 0;
    const stride = strides[axis];
    if (stride === 0 || dimension <= 1) continue;
    if (stride !== expectedStride) return false;
    expectedStride *= dimension;
  }
  return true;
};

const requireCContiguous = (
  operation: string,
  array: InternalNdArray | SupportedNdArray,
  allowBroadcastView = false,
): void => {
  const contiguous = readStableArrayMetadata(toInternal(array)).isCContiguous;
  const broadcastView = allowBroadcastView
    && isContiguousBroadcastView(getArrayShape(array), getArrayStrides(array));
  if (!contiguous && !broadcastView) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${operation} supports C-contiguous${allowBroadcastView ? ' or zero-stride broadcast' : ''} input`,
    );
  }
};

const requireCOrFContiguous = (
  operation: string,
  array: InternalNdArray | SupportedNdArray,
): void => {
  const metadata = readStableArrayMetadata(toInternal(array));
  if (!metadata.isCContiguous && !metadata.isFContiguous) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${operation} supports contiguous arrays or transpose views`,
    );
  }
};

const shapesEqual = (left: readonly number[], right: readonly number[]): boolean =>
  left.length === right.length
  && left.every((dimension, index) => dimension === right[index]);

const requireSameShape = (
  operation: string,
  left: InternalNdArray | SupportedNdArray,
  right: InternalNdArray | SupportedNdArray,
): void => {
  if (!shapesEqual(getArrayShape(left), getArrayShape(right))) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${operation} supports equal-shape operands in the alpha contract`,
    );
  }
};

const requireRecordedBinaryShapes = (
  operation: string,
  left: InternalNdArray | SupportedNdArray,
  right: InternalNdArray | SupportedNdArray,
  outputItemSize = 8,
): void => {
  const leftShape = getArrayShape(left);
  const rightShape = getArrayShape(right);
  // Preserve the previously accepted equal-shape ranks through the global
  // bound; only newly promoted unequal-shape broadcasting is rank-0..3.
  if (shapesEqual(leftShape, rightShape)) return;
  const rank = Math.max(leftShape.length, rightShape.length);
  if (rank > 3) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${operation} operand shapes are outside the recorded alpha broadcasting cases`,
    );
  }
  const output = new Array<number>(rank);
  for (let axis = 0; axis < rank; axis++) {
    const leftDimension = leftShape[axis - (rank - leftShape.length)] ?? 1;
    const rightDimension = rightShape[axis - (rank - rightShape.length)] ?? 1;
    if (leftDimension !== rightDimension && leftDimension !== 1 && rightDimension !== 1) {
      throw new NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} operand shapes cannot broadcast`);
    }
    output[axis] = leftDimension === 1 ? rightDimension : leftDimension;
  }
  checkedArrayByteSize(output, outputItemSize, `${operation} broadcast output`);
};

function requireIntegerIndices(operation: string, indices: unknown): asserts indices is number[] {
  if (!Array.isArray(indices)) {
    throw new NdarxError(
      'NDARX_E_INDEX',
      `[NDARX_E_INDEX] ${operation} expects a list of safe-integer indices`,
    );
  }
}

const snapshotIntegerIndices = (operation: string, indices: unknown): number[] => {
  requireIntegerIndices(operation, indices);
  const length = indices.length;
  if (!Number.isSafeInteger(length) || length < 0
      || length > MAX_JS_NUMBER_STAGING_ELEMENTS) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${operation} index list exceeds the temporary staging limit`,
    );
  }
  const snapshot = new Array<number>(length);
  for (let index = 0; index < length; index += 1) {
    if (!Object.hasOwn(indices, index)) {
      throw new NdarxError(
        'NDARX_E_INDEX',
        `[NDARX_E_INDEX] ${operation} expects a dense list of safe-integer indices`,
      );
    }
    const value = indices[index];
    if (!Number.isSafeInteger(value)) {
      throw new NdarxError(
        'NDARX_E_INDEX',
        `[NDARX_E_INDEX] ${operation} expects a list of safe-integer indices`,
      );
    }
    snapshot[index] = value;
  }
  return snapshot;
};

function requireSafeIntegerAxis(operation: string, axis: unknown): asserts axis is number {
  if (!Number.isSafeInteger(axis)) {
    throw new NdarxError(
      'NDARX_E_AXIS',
      `[NDARX_E_AXIS] ${operation} expects one safe-integer axis`,
    );
  }
}

const snapshotOptions = (
  operation: string,
  options: unknown,
  supportedKeys: readonly string[],
): Record<string, unknown> | undefined => {
  if (options === undefined) return undefined;
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new NdarxError(
      'NDARX_E_TYPE',
      `[NDARX_E_TYPE] ${operation} options must be an object`,
    );
  }
  const ownKeys = Reflect.ownKeys(options);
  const unsupported = ownKeys.find((key) =>
    typeof key !== 'string' || !supportedKeys.includes(key));
  if (unsupported !== undefined) {
    const rendered = typeof unsupported === 'symbol'
      ? unsupported.toString()
      : unsupported;
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${operation} option ${rendered} is available only from ndarx/experimental`,
    );
  }
  const snapshot: Record<string, unknown> = {};
  const ownStringKeys = new Set(ownKeys.filter((key): key is string => typeof key === 'string'));
  for (const key of supportedKeys) {
    if (!ownStringKeys.has(key)) continue;
    const value = Reflect.get(options, key);
    if (value !== undefined) snapshot[key] = value;
  }
  return snapshot;
};

const requireCallArity = (
  operation: string,
  actual: number,
  minimum: number,
  maximum = minimum,
): void => {
  if (actual < minimum || actual > maximum) {
    const expected = minimum === maximum ? String(minimum) : `${minimum}-${maximum}`;
    throw new NdarxError(
      'NDARX_E_TYPE',
      `[NDARX_E_TYPE] ${operation} expects ${expected} positional argument${maximum === 1 ? '' : 's'}; received ${actual}`,
    );
  }
};

const toInternal = (array: object): InternalNdArray => {
  if (array !== null && typeof array === 'object') {
    const internal = stateByStableProxy.get(array as object)?.array;
    if (internal !== undefined) return internal;
  }
  return array as unknown as InternalNdArray;
};

const invokeInternalMethod = <T = unknown>(
  array: InternalNdArray,
  name: StableBackendMethod,
  args: readonly unknown[] = [],
): T => invokeStableBackendMethod(array, name, args) as T;

const buildSupportedList = (
  flat: readonly number[],
  shape: readonly number[],
  depth: number,
  offset: number,
): unknown => {
  const dimension = shape[depth];
  if (depth === shape.length - 1) return flat.slice(offset, offset + dimension);
  const innerSize = shape.slice(depth + 1).reduce((product, size) => product * size, 1);
  const nested = new Array<unknown>(dimension);
  for (let index = 0; index < dimension; index += 1) {
    nested[index] = buildSupportedList(flat, shape, depth + 1, offset + index * innerSize);
  }
  return nested;
};

const stableTolist = (array: InternalNdArray): SupportedList => {
  const shape = getArrayShape(array);
  const values = invokeInternalMethod<number[] | Float64Array>(array, 'toF64Array');
  const flat = Array.isArray(values) ? values : Array.from(values);
  if (shape.length === 0) return flat[0] ?? 0;
  return buildSupportedList(flat, shape, 0, 0) as SupportedList;
};

const SUPPORTED_METHOD_ARITY: Readonly<Record<SupportedArrayMethod, number>> = {
  astype: 1,
  booleanMask: 1,
  copy: 0,
  flatten: 0,
  getItem: 1,
  item: 1,
  mayShareMemory: 1,
  reshape: 1,
  sharesMemory: 1,
  take: 2,
  toF64Array: 0,
  tolist: 0,
};

const requireMethodArity = (name: SupportedArrayMethod, args: unknown[]): void => {
  if (name === 'booleanMask') return requireCallArity('NdArray.booleanMask', args.length, 1, 2);
  const expected = SUPPORTED_METHOD_ARITY[name];
  if (args.length !== expected) {
    throw new NdarxError(
      'NDARX_E_TYPE',
      `[NDARX_E_TYPE] NdArray.${name} expects ${expected} argument${expected === 1 ? '' : 's'}; received ${args.length}`,
    );
  }
};

const normalizeSupportedIndex = (index: unknown, rank: number): string => {
  if (typeof index === 'number') {
    if (!Number.isSafeInteger(index)) {
      throw new NdarxError(
        'NDARX_E_INDEX',
        '[NDARX_E_INDEX] NdArray.getItem numeric indices must be safe integers',
      );
    }
    return String(index);
  }
  if (typeof index !== 'string') {
    throw new NdarxError(
      'NDARX_E_TYPE',
      '[NDARX_E_TYPE] NdArray.getItem expects an integer or an index string',
    );
  }
  const tokens = index.split(',').map((token) => token.trim());
  const integer = /^-?\d+$/;
  const slice = /^(?:-?\d+)?:(?:-?\d+)?(?::(?:-?\d+)?)?$/;
  if (tokens.length === 0
      || tokens.some((token) => token.length === 0
        || (token !== '...' && !integer.test(token) && !slice.test(token)))
      || tokens.filter((token) => token === '...').length > 1) {
    throw new NdarxError(
      'NDARX_E_INDEX',
      `[NDARX_E_INDEX] NdArray.getItem index ${JSON.stringify(index)} is outside the alpha integer/slice/ellipsis grammar`,
    );
  }
  if (tokens.filter((token) => token !== '...').length > rank) {
    throw new NdarxError(
      'NDARX_E_INDEX',
      `[NDARX_E_INDEX] NdArray.getItem received too many indices for a rank-${rank} array`,
    );
  }
  if (tokens.some((token) => {
    const parts = token.split(':');
    return parts.length === 3 && parts[2] !== '' && Number(parts[2]) === 0;
  })) {
    throw new NdarxError(
      'NDARX_E_INDEX',
      '[NDARX_E_INDEX] NdArray.getItem slice step cannot be zero',
    );
  }
  return index;
};

const callSupportedArrayMethod = (
  array: InternalNdArray,
  name: SupportedArrayMethod,
  args: unknown[],
): unknown => invokeSupported(() => {
  requireMethodArity(name, args);

  switch (name) {
    case 'astype': {
      requireArrayDtype('NdArray.astype', array, CAST_DTYPES);
      requireCContiguous('NdArray.astype', array);
      if (args[0] === undefined) dtypeFailure('NdArray.astype', args[0], CAST_DTYPES);
      requireRequestedDtype('NdArray.astype', args[0], CAST_DTYPES, 'float64');
      const arrayDtype = readStableArrayMetadata(array).dtype;
      if (RECORDED_CAST_TARGETS.get(arrayDtype) !== args[0]) {
        throw new NdarxError(
          'NDARX_E_DTYPE',
          `[NDARX_E_DTYPE] NdArray.astype does not support ${arrayDtype} -> ${String(args[0])} in the alpha contract`,
        );
      }
      if (arrayDtype === 'float64' && args[0] === 'int32') {
        const values = invokeInternalMethod<number[] | Float64Array>(array, 'toF64Array');
        // toF64Array is already a detached traversal snapshot. Scan it in
        // place so the value-domain guard does not allocate a second full-size
        // JavaScript copy before allocating the cast result.
        for (const value of values) {
          if (!Number.isSafeInteger(value)
              || value < -2_147_483_648
              || value > 2_147_483_647) {
            throw new NdarxError(
              'NDARX_E_VALUE',
              '[NDARX_E_VALUE] NdArray.astype float64 -> int32 requires safe-integer in-range values',
            );
          }
        }
      }
      return toSupported(invokeInternalMethod<InternalNdArray>(array, 'astype', args));
    }
    case 'booleanMask': {
      requireArrayDtype('NdArray.booleanMask', array, FLOAT64_ONLY);
      requireArrayDtype('NdArray.booleanMask mask', args[0], BOOL_ONLY);
      const mask = toInternal(args[0]);
      requireCContiguous('NdArray.booleanMask mask', mask);
      requireRankAtMost('NdArray.booleanMask', array, 2);
      requireRankAtMost('NdArray.booleanMask mask', mask, 2);
      const shape = getArrayShape(array);
      const maskShape = getArrayShape(mask);
      if (hasRowMask && shape.length > 0 && maskShape.length === 1) {
        if (maskShape[0] !== shape[0]) {
          throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] NdArray.booleanMask expects one boolean per row');
        }
        const params: unknown[] = [mask];
        if (args.length === 2) {
          requireRankExactly('NdArray.booleanMask columns', array, 2);
          params.push(snapshotIntegerIndices('NdArray.booleanMask columns', args[1]));
        }
        return toSupported(invokeInternalMethod<InternalNdArray>(array, 'filterRows', params));
      }
      if (args.length === 2) {
        throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] NdArray.booleanMask columns require a row mask');
      }
      requireCContiguous('NdArray.booleanMask', array);
      requireSameShape('NdArray.booleanMask', array, mask);
      return toSupported(invokeInternalMethod<InternalNdArray>(array, 'booleanMask', [mask]));
    }
    case 'getItem':
      requireArrayDtype(`NdArray.${name}`, array, FLOAT_DTYPES);
      return toSupported(invokeInternalMethod<InternalNdArray>(array, 'getItem', [
        normalizeSupportedIndex(args[0], getArrayShape(array).length),
      ]));
    case 'reshape':
      requireArrayDtype('NdArray.reshape', array, FLOAT_DTYPES);
      requireCContiguous('NdArray.reshape', array);
      requireRankAtMost('NdArray.reshape input', array, 3);
      return toSupported(invokeInternalMethod<InternalNdArray>(array, 'reshape', [
        normalizeReshapeShape(args[0]),
      ]));
    case 'copy':
    case 'flatten':
      requireArrayDtype(`NdArray.${name}`, array, FLOAT_DTYPES);
      return toSupported(invokeInternalMethod<InternalNdArray>(array, name, args));
    case 'take':
      requireArrayDtype('NdArray.take', array, FLOAT64_ONLY);
      args[0] = snapshotIntegerIndices('NdArray.take', args[0]);
      requireSafeIntegerAxis('NdArray.take', args[1]);
      return toSupported(invokeInternalMethod<InternalNdArray>(array, 'take', args));
    case 'tolist':
      requireArrayDtype('NdArray.tolist', array, FLOAT_DTYPES);
      requireCContiguous('NdArray.tolist', array);
      requireRankAtMost('NdArray.tolist', array, 3);
      return stableTolist(array);
    case 'item':
      requireArrayDtype('NdArray.item', array, SUPPORTED_DTYPES);
      if (!Array.isArray(args[0])) {
        throw new NdarxError(
          'NDARX_E_TYPE',
          '[NDARX_E_TYPE] NdArray.item expects an explicit index array',
        );
      }
      const itemIndices = snapshotIntegerIndices('NdArray.item', args[0]);
      args[0] = itemIndices;
      if (itemIndices.length !== getArrayShape(array).length) {
        throw new NdarxError(
          'NDARX_E_INDEX',
          `[NDARX_E_INDEX] NdArray.item expects ${getArrayShape(array).length} safe-integer indices`,
        );
      }
      return invokeInternalMethod(array, 'item', args);
    case 'toF64Array':
      requireArrayDtype(`NdArray.${name}`, array, SUPPORTED_DTYPES);
      return invokeInternalMethod(array, 'toF64Array', args);
    case 'mayShareMemory':
    case 'sharesMemory': {
      requireArrayDtype(`NdArray.${name}`, array, SUPPORTED_DTYPES);
      requireArrayDtype(`NdArray.${name} other`, args[0], SUPPORTED_DTYPES);
      const [other, ...rest] = args;
      return invokeInternalMethod(array, name, [
        toInternal(other as unknown as SupportedNdArray),
        ...rest,
      ]);
    }
  }
});

const getSupportedArrayProperty = (
  array: InternalNdArray,
  name: SupportedArrayProperty,
): unknown => invokeSupported(() => {
  if (name === 'T') {
    requireArrayDtype('NdArray.T', array, FLOAT_DTYPES);
    requireCOrFContiguous('NdArray.T', array);
    requireRankAtMost('NdArray.T', array, 3);
    return toSupported(readStableBackendProperty(array, name) as InternalNdArray);
  }
  return readStableArrayMetadata(array)[name];
});

const getStableReceiver = (receiver: unknown, member: string): InternalNdArray => {
  if (receiver === null || typeof receiver !== 'object') {
    throw new NdarxError(
      'NDARX_E_TYPE',
      `[NDARX_E_TYPE] NdArray.${member} requires a supported ndarx array receiver`,
    );
  }
  const array = stateByStableProxy.get(receiver as object)?.array;
  if (array === undefined) {
    throw new NdarxError(
      'NDARX_E_TYPE',
      `[NDARX_E_TYPE] NdArray.${member} requires a supported ndarx array receiver`,
    );
  }
  return array;
};

// A dedicated, null-rooted facade prototype keeps the complete observable
// prototype chain aligned with the contracted member snapshot. The exported
// constructor token uses Symbol.hasInstance, so this does not expose or mutate
// the shared native/Wasm prototype used by the experimental entry point.
const supportedArrayPrototype = Object.create(null) as object;
for (const name of SUPPORTED_ARRAY_PROPERTIES) {
  Object.defineProperty(supportedArrayPrototype, name, {
    configurable: false,
    enumerable: false,
    get(this: unknown): unknown {
      if (wasmDense) {
        const state = stateByStableProxy.get(this as object);
        if (state?.pending?.kind === 'vector') {
          const { length } = state.pending.data;
          if (name === 'dtype') return 'float64';
          if (name === 'shape') return Object.freeze([length]);
          if (name === 'size') return length;
          if (name === 'ndim') return 1;
          if (name === 'itemSize') return 8;
          if (name === 'nbytes') return length * 8;
        }
        if (state?.pending?.kind === 'dense') {
          const { rows, width } = state.pending;
          if (name === 'dtype') return 'float64';
          if (name === 'shape') return Object.freeze([rows, width]);
          if (name === 'size') return rows * width;
          if (name === 'ndim') return 2;
          if (name === 'itemSize') return 8;
          if (name === 'nbytes') return rows * width * 8;
          if (name === 'T') return pendingMatrix({ kind: 'transpose', root: state });
        }
        if (name === 'dtype' && state?.pending?.kind === 'transposeCopy') return 'float64';
      }
      return getSupportedArrayProperty(getStableReceiver(this, name), name);
    },
  });
}
for (const name of SUPPORTED_ARRAY_METHODS) {
  Object.defineProperty(supportedArrayPrototype, name, {
    configurable: false,
    enumerable: false,
    writable: false,
    value: function supportedArrayMethod(this: unknown, ...args: unknown[]): unknown {
      if (wasmDense && name === 'copy' && args.length === 0) {
        const p = stateByStableProxy.get(this as object)?.pending;
        if (p?.kind === 'dense') return invokeSupported(() => pendingMatrix(shareDense(p)));
        if (p?.kind === 'transpose' && p.root.pending?.kind === 'dense') {
          const matrix = p.root.pending;
          return invokeSupported(() => pendingMatrix({ kind: 'transposeCopy', source: shareDense(matrix) }));
        }
      }
      if (name === 'reshape' && wasmByteProjection) {
        const state = stateByStableProxy.get(this as object);
        if (state?.pending?.kind === 'product') {
          return invokeSupported(() => {
            requireMethodArity(name, args);
            const shape = normalizeReshapeShape(args[0]);
            const product = state.pending;
            if (product?.kind === 'product' && !shape.includes(-1)
                && shape.reduce((n, dim) => n * dim, 1) === product.size) {
              return pendingMatrix({ kind: 'view', root: state, shape });
            }
            return callSupportedArrayMethod(state.array, name, [shape]);
          });
        }
      }
      return callSupportedArrayMethod(getStableReceiver(this, name), name, args);
    },
  });
}
Object.defineProperty(StableNdArrayFacade, 'prototype', {
  configurable: false,
  value: supportedArrayPrototype,
  writable: false,
});
Object.preventExtensions(supportedArrayPrototype);

const toSupported = <DType extends SupportedDType = SupportedDType>(
  array: InternalNdArray,
  metadata?: StableArrayMetadata,
): SupportedNdArray<DType> => {
  if (array === null || typeof array !== 'object') {
    throw new NdarxError(
      'NDARX_E_INTERNAL',
      '[NDARX_E_INTERNAL] selected backend returned a non-array result',
    );
  }

  if (stateByStableProxy.has(array as object)) {
    return array as unknown as SupportedNdArray<DType>;
  }

  if (!isTrustedNdArray(array)) {
    throw new NdarxError(
      'NDARX_E_INTERNAL',
      '[NDARX_E_INTERNAL] selected backend returned an untrusted array result',
    );
  }

  const existing = stableProxyByInternal.get(array as object);
  if (existing !== undefined) return existing as unknown as SupportedNdArray<DType>;

  const proxy = makeFacade({ array, metadata });
  stableProxyByInternal.set(array as object, proxy);
  return proxy as unknown as SupportedNdArray<DType>;
};

const makeFacade = (state: StableArrayState): SupportedNdArray => {
  const target = Object.create(null) as object;
  const handler: ProxyHandler<object> = {
    get(_target, property, receiver): unknown {
      if (property === SUPPORTED_ARRAY_RAW) return state.array;
      if (typeof property !== 'string') return undefined;
      if (supportedArrayPropertyNames.has(property) || supportedArrayMethodNames.has(property)) {
        return Reflect.get(supportedArrayPrototype, property, receiver);
      }
      return undefined;
    },
    has(_target, property): boolean {
      return typeof property === 'string'
        && (supportedArrayPropertyNames.has(property) || supportedArrayMethodNames.has(property));
    },
    getPrototypeOf(): object {
      return supportedArrayPrototype;
    },
    ownKeys(): ArrayLike<string | symbol> {
      return supportedArrayMemberNames;
    },
    getOwnPropertyDescriptor(_target, property): PropertyDescriptor | undefined {
      if (typeof property !== 'string') return undefined;
      if (!supportedArrayPropertyNames.has(property) && !supportedArrayMethodNames.has(property)) {
        return undefined;
      }
      const descriptor = Reflect.getOwnPropertyDescriptor(supportedArrayPrototype, property);
      return descriptor === undefined ? undefined : { ...descriptor, configurable: true };
    },
    set(): boolean {
      return false;
    },
    defineProperty(): boolean {
      return false;
    },
    deleteProperty(): boolean {
      return false;
    },
    setPrototypeOf(): boolean {
      return false;
    },
    preventExtensions(): boolean {
      return false;
    },
  };

  const proxy = new Proxy(target, handler) as unknown as SupportedNdArray;
  stateByStableProxy.set(proxy, state);
  return proxy;
};

// Only immutable inputs and bounded transformations may stay pending.
// Raw interop or an unsupported operation installs the normal backend
// owner once. Pending views always resolve through the same parent.
const pendingMatrix = (pending: PendingMatrix): SupportedNdArray<'float64'> => {
  let raw: InternalNdArray | undefined;
  const state: StableArrayState = {
    pending,
    get array() {
      if (raw) return raw;
      const p = this.pending!;
      if (p.kind === 'add') raw = invokeStableBinaryKernel('add', p.left, p.right);
      else if (p.kind === 'vector') {
        raw = internalFromFloat64Array(p.ops ? evaluateVector(p) : p.data, [p.data.length]);
      } else if (p.kind === 'dense') raw = runDense(p, 'matrix');
      else if (p.kind === 'transpose') raw = readStableBackendProperty(p.root.array, 'T') as InternalNdArray;
      else if (p.kind === 'transposeCopy') raw = runDense(p.source, 'transposeCopy');
      else if (p.kind === 'bytes') raw = internalFromUint8Array(p.bytes, p.shape, 'float64');
      else if (p.kind === 'product') raw = wasmByteProjection!.product(p.bytes, p.rows, p.weights);
      else raw = invokeInternalMethod<InternalNdArray>(p.root.array, 'reshape', [p.shape]);
      this.pending = undefined;
      stableProxyByInternal.set(raw, proxy);
      return raw;
    },
  };
  const proxy = makeFacade(state);
  return proxy as SupportedNdArray<'float64'>;
};

type InternalArrayFactory = (
  data: unknown,
  shapeOrDtype?: number[] | DTypeLike,
  dtype?: DTypeLike,
) => InternalNdArray;

const createInternalArray = internalArray as InternalArrayFactory;

type SupportedArrayInput =
  | number
  | readonly number[]
  | readonly (readonly number[])[];

const snapshotNumericArrayInput = (
  data: unknown,
  maximumRank: number,
  depth = 0,
): SupportedArrayInput => {
  if (typeof data === 'number') return data;
  if (!Array.isArray(data)) {
    throw new NdarxError(
      'NDARX_E_TYPE',
      '[NDARX_E_TYPE] array expects a numeric scalar or a rectangular numeric array',
    );
  }
  if (depth >= maximumRank) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] array supports nested input with rank at most ${maximumRank}`,
    );
  }
  const length = data.length;
  if (!Number.isSafeInteger(length) || length < 0
      || length > MAX_JS_NUMBER_STAGING_ELEMENTS) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      '[NDARX_E_VALUE] array input exceeds the temporary staging limit',
    );
  }
  const snapshot = new Array<SupportedArrayInput>(length);
  for (let index = 0; index < length; index += 1) {
    if (!Object.hasOwn(data, index)) {
      throw new NdarxError(
        'NDARX_E_TYPE',
        '[NDARX_E_TYPE] array expects a dense rectangular numeric array',
      );
    }
    snapshot[index] = snapshotNumericArrayInput(data[index], maximumRank, depth + 1);
  }
  return snapshot as SupportedArrayInput;
};

const normalizeShapeRankAtMost = (
  operation: string,
  shape: unknown,
  maximum: number,
): number[] => {
  const normalized = validateShapeVector(shape as readonly number[], `${operation} shape`);
  if (normalized.length > maximum) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${operation} supports shapes with rank at most ${maximum}; received rank ${normalized.length}`,
    );
  }
  return normalized;
};

const normalizeReshapeShape = (shape: unknown): number[] => {
  if (!Array.isArray(shape)) {
    throw new NdarxError(
      'NDARX_E_TYPE',
      '[NDARX_E_TYPE] NdArray.reshape expects a shape array',
    );
  }
  const length = shape.length;
  if (length > 3) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] NdArray.reshape output supports shapes with rank at most 3; received rank ${length}`,
    );
  }
  let inferredDimensions = 0;
  const normalized = new Array<number>(length);
  for (let axis = 0; axis < length; axis += 1) {
    if (!Object.hasOwn(shape, axis)) {
      throw new NdarxError(
        'NDARX_E_TYPE',
        `[NDARX_E_TYPE] NdArray.reshape expects a numeric dimension at axis ${axis}`,
      );
    }
    const dimension = shape[axis];
    if (typeof dimension !== 'number') {
      throw new NdarxError(
        'NDARX_E_TYPE',
        `[NDARX_E_TYPE] NdArray.reshape expects a numeric dimension at axis ${axis}`,
      );
    }
    if (!Number.isSafeInteger(dimension)
        || dimension < -1
        || dimension > INT32_MAX) {
      throw new NdarxError(
        'NDARX_E_VALUE',
        `[NDARX_E_VALUE] NdArray.reshape dimension ${String(dimension)} at axis ${axis} must be -1 or a non-negative safe integer no larger than ${INT32_MAX}`,
      );
    }
    if (dimension === -1 && ++inferredDimensions > 1) {
      throw new NdarxError(
        'NDARX_E_RESHAPE',
        '[NDARX_E_RESHAPE] NdArray.reshape permits at most one inferred dimension',
      );
    }
    normalized[axis] = dimension;
  }
  return normalized;
};

export function array(data: SupportedArrayInput, dtype?: 'float64'): SupportedNdArray<'float64'>;
export function array(
  data: readonly number[],
  shape: readonly number[],
  dtype?: 'float64',
): SupportedNdArray<'float64'>;
export function array(
  data: unknown,
  shapeOrDtype?: readonly number[] | 'float64',
  dtype?: 'float64',
): SupportedNdArray {
  return invokeSupported(() => {
    requireCallArity('array', arguments.length, 1, 3);
    if (arguments.length === 3 && !Array.isArray(shapeOrDtype)) {
      throw new NdarxError(
        'NDARX_E_TYPE',
        '[NDARX_E_TYPE] array three-argument form requires a shape array as its second argument',
      );
    }
    if (arguments.length === 2
        && !Array.isArray(shapeOrDtype)
        && typeof shapeOrDtype !== 'string') {
      throw new NdarxError(
        'NDARX_E_TYPE',
        '[NDARX_E_TYPE] array second argument must be a shape array or supported dtype string',
      );
    }
    const explicitShape = Array.isArray(shapeOrDtype)
      ? normalizeShapeRankAtMost('array', shapeOrDtype, 3)
      : undefined;
    const snapshot = snapshotNumericArrayInput(data, explicitShape === undefined ? 2 : 1);
    if (explicitShape !== undefined) {
      if (!Array.isArray(snapshot)) {
        throw new NdarxError(
          'NDARX_E_TYPE',
          '[NDARX_E_TYPE] array explicit-shape form requires a flat numeric array',
        );
      }
      const expectedSize = checkedShapeProduct(explicitShape, 'array shape');
      if (snapshot.length !== expectedSize) {
        throw new NdarxError(
          'NDARX_E_VALUE',
          `[NDARX_E_VALUE] array data length ${snapshot.length} does not match shape size ${expectedSize}`,
        );
      }
    }
    requireRequestedDtype(
      'array',
      Array.isArray(shapeOrDtype)
        ? dtype
        : dtype !== undefined
          ? dtype
          : shapeOrDtype,
      FLOAT64_ONLY,
      'float64',
    );
    const result = createInternalArray(
      snapshot,
      explicitShape ?? shapeOrDtype as 'float64' | undefined,
      dtype,
    );
    requireRankAtMost('array', result, explicitShape === undefined ? 2 : 3);
    return toSupported(result);
  });
}

export function arrayFromFlat(
  data: readonly number[],
  shape: readonly number[],
  dtype?: 'float64',
): SupportedNdArray<'float64'> {
  requireCallArity('arrayFromFlat', arguments.length, 2, 3);
  return array(data, shape, dtype);
}

export function zeros(shape: readonly number[]): SupportedNdArray<'float64'>;
export function zeros<DType extends SupportedConstructionDType>(
  shape: readonly number[],
  dtype: DType,
): SupportedNdArray<DType>;
export function zeros(
  shape: readonly number[],
  dtype?: SupportedConstructionDType,
): SupportedNdArray {
  return invokeSupported(() => {
    requireCallArity('zeros', arguments.length, 1, 2);
    const normalizedShape = normalizeShapeRankAtMost('zeros', shape, 3);
    requireRequestedDtype('zeros', dtype, CONSTRUCTION_DTYPES, 'float64');
    return toSupported(internalZeros(normalizedShape, dtype));
  });
}

export function ones(shape: readonly number[]): SupportedNdArray<'float64'>;
export function ones<DType extends SupportedConstructionDType>(
  shape: readonly number[],
  dtype: DType,
): SupportedNdArray<DType>;
export function ones(
  shape: readonly number[],
  dtype?: SupportedConstructionDType,
): SupportedNdArray {
  return invokeSupported(() => {
    requireCallArity('ones', arguments.length, 1, 2);
    const normalizedShape = normalizeShapeRankAtMost('ones', shape, 2);
    requireRequestedDtype('ones', dtype, CONSTRUCTION_DTYPES, 'float64');
    return toSupported(internalOnes(normalizedShape, dtype));
  });
}

export function full(
  shape: readonly number[],
  fillValue: number,
): SupportedNdArray<'float64'>;
export function full<DType extends SupportedConstructionDType>(
  shape: readonly number[],
  fillValue: number,
  dtype: DType,
): SupportedNdArray<DType>;
export function full(
  shape: readonly number[],
  fillValue: number,
  dtype?: SupportedConstructionDType,
): SupportedNdArray {
  return invokeSupported(() => {
    requireCallArity('full', arguments.length, 2, 3);
    const normalizedShape = normalizeShapeRankAtMost('full', shape, 2);
    requireRequestedDtype('full', dtype, CONSTRUCTION_DTYPES, 'float64');
    if (typeof fillValue !== 'number') {
      throw new NdarxError(
        'NDARX_E_TYPE',
        '[NDARX_E_TYPE] full expects a numeric fill value',
      );
    }
    const outputDtype = dtype ?? 'float64';
    if (!Number.isFinite(fillValue)) {
      throw new NdarxError(
        'NDARX_E_VALUE',
        '[NDARX_E_VALUE] full supports finite fill values in the alpha contract',
      );
    }
    if (outputDtype === 'bool' && fillValue !== 0 && fillValue !== 1) {
      throw new NdarxError(
        'NDARX_E_VALUE',
        '[NDARX_E_VALUE] full bool fill values must be 0 or 1 in the alpha contract',
      );
    }
    if (outputDtype === 'int32'
        && (!Number.isSafeInteger(fillValue)
          || fillValue < -2_147_483_648
          || fillValue > 2_147_483_647)) {
      throw new NdarxError(
        'NDARX_E_VALUE',
        '[NDARX_E_VALUE] full int32 fill values must be representable safe integers',
      );
    }
    if (outputDtype === 'float32' && !Number.isFinite(Math.fround(fillValue))) {
      throw new NdarxError(
        'NDARX_E_VALUE',
        '[NDARX_E_VALUE] full float32 fill values must remain finite after conversion',
      );
    }
    return toSupported(internalFull(normalizedShape, fillValue, dtype));
  });
}

export function arange(
  start: number,
  stop?: number | null,
  step?: number | null,
): SupportedNdArray<'float64'>;
export function arange<DType extends SupportedRangeDType>(
  start: number,
  stop: number | null | undefined,
  step: number | null | undefined,
  dtype: DType,
): SupportedNdArray<DType>;
export function arange(
  start: number,
  stop?: number | null,
  step?: number | null,
  dtype?: SupportedRangeDType,
): SupportedNdArray {
  return invokeSupported(() => {
    requireCallArity('arange', arguments.length, 1, 4);
    requireRequestedDtype('arange', dtype, RANGE_DTYPES, 'float64');
    for (const [label, value, optional] of [
      ['start', start, false],
      ['stop', stop, true],
      ['step', step, true],
    ] as const) {
      if (optional && (value === undefined || value === null)) continue;
      if (typeof value !== 'number') {
        throw new NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] arange ${label} must be a number`);
      }
      if (!Number.isFinite(value)) {
        throw new NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] arange ${label} must be finite`);
      }
    }
    if (step === 0) {
      throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] arange step must not be zero');
    }
    if (dtype === 'int32' || dtype === 'uint32') {
      const rangeStart = stop === undefined || stop === null ? 0 : start;
      const rangeStop = stop === undefined || stop === null ? start : stop;
      const rangeStep = step === undefined || step === null ? 1 : step;
      if (![rangeStart, rangeStop, rangeStep].every(Number.isSafeInteger)) {
        throw new NdarxError(
          'NDARX_E_VALUE',
          `[NDARX_E_VALUE] arange ${dtype} ranges require safe-integer start, stop, and step`,
        );
      }
      const minimum = dtype === 'uint32' ? 0 : -2_147_483_648;
      const maximum = dtype === 'uint32' ? 4_294_967_295 : 2_147_483_647;
      if (rangeStart < minimum || rangeStart > maximum
          || rangeStop < minimum || rangeStop > maximum) {
        throw new NdarxError(
          'NDARX_E_VALUE',
          `[NDARX_E_VALUE] arange ${dtype} start and stop must stay within ${minimum}..${maximum}`,
        );
      }
    }
    return toSupported(internalArange(start, stop, step, dtype));
  });
}

export function linspace(
  start: number,
  stop: number,
  num: number,
): SupportedNdArray<'float64'>;
export function linspace(
  start: number,
  stop: number,
  num: number,
): SupportedNdArray {
  return invokeSupported(() => {
    requireCallArity('linspace', arguments.length, 3);
    for (const [label, value] of [['start', start], ['stop', stop]] as const) {
      if (typeof value !== 'number') {
        throw new NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] linspace ${label} must be a number`);
      }
      if (!Number.isFinite(value)) {
        throw new NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] linspace ${label} must be finite`);
      }
    }
    if (typeof num !== 'number') {
      throw new NdarxError(
        'NDARX_E_TYPE',
        `[NDARX_E_TYPE] linspace sample count must be a number; received ${String(num)}`,
      );
    }
    if (!Number.isSafeInteger(num) || num < 0) {
      throw new NdarxError(
        'NDARX_E_VALUE',
        `[NDARX_E_VALUE] linspace expects a non-negative safe-integer sample count; received ${String(num)}`,
      );
    }
    return toSupported(internalLinspace(start, stop, num));
  });
}

// Fresh owned vectors have the same element strides on both backends.
// Only seed metadata after the adapter has validated and copied the input.
const unitStride = Object.freeze([1]);
function vectorMetadata(size: number): StableArrayMetadata {
  return Object.freeze({
    shape: Object.freeze([size]), strides: unitStride, dtype: 'float64',
    ndim: 1, size, nbytes: size * 8, itemSize: 8,
    isView: false, isCContiguous: true, isFContiguous: true,
  });
}

// Scoped Wasm imports are validated, eager C-order owners. Avoid building
// a second JS shape and stride vector through wasm-bindgen for every batch.
function ownedMatrixMetadata(rows: number, columns: number): StableArrayMetadata | undefined {
  if (!rows || !columns) return undefined;
  const size = rows * columns;
  return Object.freeze({
    shape: Object.freeze([rows, columns]), strides: Object.freeze([columns, 1]),
    dtype: 'float64', ndim: 2, size, nbytes: size * 8, itemSize: 8,
    isView: false, isCContiguous: true, isFContiguous: rows === 1 || columns === 1,
  });
}

export function fromFloat64Array(
  data: Float64Array,
  shape: readonly number[],
): SupportedNdArray<'float64'> {
  requireCallArity('fromFloat64Array', arguments.length, 2);
  return invokeSupported(() => {
    const dimensions = normalizeShapeRankAtMost('fromFloat64Array', shape, MAX_ARRAY_RANK);
    if (wasmDense?.vector && dimensions.length === 1 && dimensions[0] >= 65536) {
      const snapshot = wasmDense.vector.snapshot(data, dimensions);
      return pendingMatrix({ kind: 'vector', data: snapshot, ops: '', scalars: [] });
    }
    if (wasmDense && dimensions.length === 2 && dimensions[0] * dimensions[1] >= 131072) {
      const source = wasmDense.source(data, dimensions);
      return pendingMatrix({ kind: 'dense', backing: { source }, rows: dimensions[0], width: dimensions[1] });
    }
    const owned = internalFromFloat64Array(data, dimensions);
    return toSupported<'float64'>(owned, dimensions.length === 1 ? vectorMetadata(dimensions[0] || 0) : undefined);
  });
}

/** Widen unsigned bytes to independent C-order floats without rescaling. */
export function fromUint8Array(data: Uint8Array, shape: readonly number[], dtype?: 'float64'): SupportedNdArray<'float64'>;
export function fromUint8Array<T extends 'float32' | 'float64'>(
  data: Uint8Array, shape: readonly number[], dtype: T,
): SupportedNdArray<T>;
export function fromUint8Array(
  data: Uint8Array, shape: readonly number[], dtype: 'float32' | 'float64' = 'float64',
): SupportedNdArray {
  return invokeSupported(() => {
    requireCallArity('fromUint8Array', arguments.length, 2, 3);
    requireRequestedDtype('fromUint8Array', dtype, FLOAT_DTYPES, 'float64');
    const dimensions = normalizeShapeRankAtMost('fromUint8Array', shape, MAX_ARRAY_RANK);
    if (wasmByteProjection && dtype === 'float64' && dimensions.length === 2
        && dimensions[0] * dimensions[1] >= 131072) {
      return pendingMatrix({ kind: 'bytes', bytes: wasmByteProjection.snapshot(data, dimensions), shape: dimensions });
    }
    return toSupported(internalFromUint8Array(data, dimensions, dtype));
  });
}

export function fromInt32Array(
  data: Int32Array,
  shape: readonly number[],
): SupportedNdArray<'int32'> {
  requireCallArity('fromInt32Array', arguments.length, 2);
  return invokeSupported(() =>
    toSupported(internalFromInt32Array(
      data,
      normalizeShapeRankAtMost('fromInt32Array', shape, MAX_ARRAY_RANK),
    )) as SupportedNdArray<'int32'>);
}

export function fromFloat32Array(data: Float32Array, shape: readonly number[]): SupportedNdArray<'float32'> {
  requireCallArity('fromFloat32Array', arguments.length, 2);
  return invokeSupported(() => toSupported<'float32'>(internalFromFloat32Array(data,
    normalizeShapeRankAtMost('fromFloat32Array', shape, MAX_ARRAY_RANK))));
}

export function frombuffer(
  buffer: Buffer,
  options?: Omit<FromBufferOptions, 'dtype'> & { dtype?: 'float64' },
): SupportedNdArray<'float64'>;
export function frombuffer<DType extends SupportedFromBufferDType>(
  buffer: Buffer,
  options: FromBufferOptions & { dtype: DType },
): SupportedNdArray<DType>;
export function frombuffer(
  buffer: Buffer,
  options: FromBufferOptions,
): SupportedNdArray<SupportedFromBufferDType>;
export function frombuffer(
  buffer: Buffer,
  options?: FromBufferOptions,
): SupportedNdArray {
  return invokeSupported(() => {
    requireCallArity('frombuffer', arguments.length, 1, 2);
    if (!Buffer.isBuffer(buffer)) {
      throw new NdarxError(
        'NDARX_E_TYPE',
        '[NDARX_E_TYPE] frombuffer expects a Node.js Buffer',
      );
    }
    const normalizedOptions = snapshotOptions(
      'frombuffer',
      options,
      ['dtype', 'count', 'offset'],
    ) as FromBufferOptions | undefined;
    requireRequestedDtype('frombuffer', normalizedOptions?.dtype, FROMBUFFER_DTYPES, 'float64');
    const requestedDtype = normalizedOptions?.dtype ?? 'float64';
    if (normalizedOptions?.count !== undefined) {
      if (typeof normalizedOptions.count !== 'number') {
        throw new NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] frombuffer count must be a number');
      }
      if (!Number.isSafeInteger(normalizedOptions.count) || normalizedOptions.count < -1) {
        throw new NdarxError(
          'NDARX_E_VALUE',
          '[NDARX_E_VALUE] frombuffer count must be -1 or a non-negative safe integer',
        );
      }
    }
    if (normalizedOptions?.offset !== undefined) {
      if (typeof normalizedOptions.offset !== 'number') {
        throw new NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] frombuffer offset must be a number');
      }
      if (!Number.isSafeInteger(normalizedOptions.offset) || normalizedOptions.offset < 0) {
        throw new NdarxError(
          'NDARX_E_VALUE',
          '[NDARX_E_VALUE] frombuffer offset must be a non-negative safe integer',
        );
      }
    }
    const offset = normalizedOptions?.offset ?? 0;
    const count = normalizedOptions?.count ?? -1;
    const itemSize = requestedDtype === 'uint8' ? 1 : 8;
    const availableBytes = buffer.byteLength - offset;
    if (availableBytes < 0) {
      throw new NdarxError(
        'NDARX_E_VALUE',
        '[NDARX_E_VALUE] frombuffer offset exceeds the buffer length',
      );
    }
    if (count === -1 && availableBytes % itemSize !== 0) {
      throw new NdarxError(
        'NDARX_E_VALUE',
        `[NDARX_E_VALUE] frombuffer byte length after offset must be divisible by ${itemSize}`,
      );
    }
    if (count >= 0 && count > Math.floor(availableBytes / itemSize)) {
      throw new NdarxError(
        'NDARX_E_VALUE',
        '[NDARX_E_VALUE] frombuffer count exceeds the available buffer elements',
      );
    }
    return toSupported(internalFrombuffer(buffer, normalizedOptions));
  });
}

export function toTypedArray(array: SupportedNdArray<'int32'>): Int32Array;
export function toTypedArray(array: SupportedNdArray<'float64'>): Float64Array;
export function toTypedArray(array: SupportedNdArray<'float32'>): Float32Array;
export function toTypedArray(
  array: SupportedNdArray<'int32' | 'float32' | 'float64'>,
): SupportedTypedArray {
  return invokeSupported(() => {
    requireCallArity('toTypedArray', arguments.length, 1);
    requireArrayDtype('toTypedArray', array, TYPED_ARRAY_DTYPES);
    const state = stateByStableProxy.get(array);
    const pending = state?.pending;
    if (pending?.kind === 'add') return invokeInternalMethod<Float64Array>(pending.left, 'addToF64', [pending.right]);
    if (pending?.kind === 'vector') return pending.ops ? evaluateVector(pending) : wasmDense!.vector!.copy(pending.data);
    const internal = toInternal(array);
    const { dtype, size, nbytes } = readStableArrayMetadata(internal);
    // Repeated reads of a held result benefit from ordinary fixed buffers.
    if (wasmMatrixOutput && state?.firstBatchExport && nbytes >= 1024 * 1024) {
      const output = wasmMatrixOutput(size);
      invokeInternalMethod(internal, 'toF64TypedArrayInto', [output]);
      state.firstBatchExport = false;
      return output;
    }
    if (dtype === 'float32') return invokeInternalMethod<Float32Array>(internal, 'toF32TypedArray');
    if (dtype === 'int32') requireCContiguous('toTypedArray', internal);
    const values = invokeInternalMethod<Float64Array>(internal, 'toF64TypedArray');
    return dtype === 'int32' ? new Int32Array(values) : values;
  });
}

export function toUint8ClampedArray(array: SupportedNdArray<'float32' | 'float64'>): Uint8ClampedArray {
  return invokeSupported(() => {
    requireCallArity('toUint8ClampedArray', arguments.length, 1);
    if (wasmByteProjection) {
      const pending = stateByStableProxy.get(array)?.pending;
      const product = pending?.kind === 'view' ? pending.root.pending : pending;
      if (product?.kind === 'product' && !product.exported) {
        const bytes = wasmByteProjection.clamped(product.bytes, product.rows, product.weights);
        // On reuse, materialize once instead of repeating GEMM on every export.
        product.exported = true;
        return bytes;
      }
    }
    requireArrayDtype('toUint8ClampedArray', array, FLOAT_DTYPES);
    return invokeInternalMethod<Uint8ClampedArray>(toInternal(array), 'toUint8ClampedArray');
  });
}

export function toBuffer(array: SupportedNdArray<'float64'>): Buffer {
  return invokeSupported(() => {
    requireCallArity('toBuffer', arguments.length, 1);
    requireArrayDtype('toBuffer', array, FLOAT64_ONLY);
    const typed = toTypedArray(array);
    return Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
  });
}

export function ascontiguousarray<DType extends 'float32' | 'float64'>(
  array: SupportedNdArray<DType>,
): SupportedNdArray<DType> {
  return invokeSupported(() => {
    requireCallArity('ascontiguousarray', arguments.length, 1);
    requireArrayDtype('ascontiguousarray', array, FLOAT_DTYPES);
    const internal = toInternal(array);
    return readStableArrayMetadata(internal).isCContiguous
      ? toSupported<DType>(internal)
      : toSupported<DType>(invokeInternalMethod<InternalNdArray>(internal, 'copy'));
  });
}

export function take(
  array: SupportedNdArray<'float64'>,
  indices: number[],
  axis: number,
): SupportedNdArray<'float64'> {
  return invokeSupported(() => {
    requireCallArity('take', arguments.length, 3);
    requireArrayDtype('take', array, FLOAT64_ONLY);
    const normalizedIndices = snapshotIntegerIndices('take', indices);
    requireSafeIntegerAxis('take', axis);
    return toSupported<'float64'>(invokeInternalMethod<InternalNdArray>(
      toInternal(array),
      'take',
      [normalizedIndices, axis],
    ));
  });
}

export function broadcastTo<DType extends 'float32' | 'float64'>(
  array: SupportedNdArray<DType>,
  shape: number[],
): SupportedNdArray<DType> {
  return invokeSupported(() => {
    requireCallArity('broadcastTo', arguments.length, 2);
    requireArrayDtype('broadcastTo', array, FLOAT_DTYPES);
    requireCContiguous('broadcastTo', array);
    const normalizedShape = normalizeShapeRankAtMost('broadcastTo', shape, MAX_ARRAY_RANK);
    return toSupported<DType>(invokeInternalMethod<InternalNdArray>(
      toInternal(array),
      'broadcastTo',
      [normalizedShape],
    ));
  });
}

const binaryUfunc = (
  operation: StableScalarBinaryKernel,
  left: SupportedNdArray | number,
  right: SupportedNdArray | number,
): SupportedNdArray => invokeSupported(() => {
  if (typeof left === 'number' || typeof right === 'number') {
    if (typeof left === 'number' && typeof right === 'number') {
      throw new NdarxError(
        'NDARX_E_TYPE',
        `[NDARX_E_TYPE] ${operation} requires at least one floating array operand`,
      );
    }
    if (typeof left === 'number') {
      requireArrayDtype(operation, right, FLOAT_DTYPES);
      return toSupported(invokeStableScalarBinaryKernel(
        operation,
        left,
        toInternal(right),
        true,
      ));
    }
    requireArrayDtype(operation, left, FLOAT_DTYPES);
    const vector = wasmDense?.vector && stateByStableProxy.get(left)?.pending;
    if (vector?.kind === 'vector' && operation !== 'power' && typeof right === 'number') {
      // Each branch owns its operation list. Only the immutable bytes are
      // shared. Bound the work deferred to any single observation.
      const full = vector.ops.length === 8;
      return pendingMatrix({
        kind: 'vector', data: full ? evaluateVector(vector) : vector.data,
        ops: (full ? '' : vector.ops) + scalarOps[operation],
        scalars: full ? [right] : [...vector.scalars, right],
      });
    }
    return toSupported(invokeStableScalarBinaryKernel(
      operation,
      right as number,
      toInternal(left),
      false,
    ));
  }
  if (wasmDense && (operation === 'subtract' || operation === 'divide')) {
    const matrix = stateByStableProxy.get(left)?.pending;
    if (matrix?.kind === 'dense' && !matrix.scale && (operation === 'divide' || !matrix.center)
        && matrix.width <= 8192 && stateByStableProxy.has(right)) {
      const row = toInternal(right);
      const meta = readStableArrayMetadata(row);
      if (meta.dtype === 'float64' && meta.ndim === 1 && meta.size === matrix.width) {
        const values = invokeInternalMethod<Float64Array>(row, 'toF64TypedArray');
        const { backing, rows, width, center } = shareDense(matrix);
        return pendingMatrix(operation === 'subtract'
          ? { kind: 'dense', backing, rows, width, center: values }
          : { kind: 'dense', backing, rows, width, center, scale: values });
      }
    }
  }
  const dtype = requireSameFloatDtype(operation, left, right);
  requireRecordedBinaryShapes(operation, left, right);
  if (nativeVectorAdd && operation === 'add' && dtype === 'float64') {
    const a = stateByStableProxy.get(left);
    const b = stateByStableProxy.get(right);
    const x = a?.metadata, y = b?.metadata;
    if (a && b && x && y && x.ndim === 1 && y.ndim === 1 && x.size === y.size
        && x.nbytes > 1024 * 1024 && !x.isView && !y.isView) {
      // One-shot operands stay eager so retaining a result does not pin
      // two transient inputs. Reused owners can share immutable snapshots.
      if (a.usedForAdd && b.usedForAdd) {
        const lhs = invokeInternalMethod<InternalNdArray | null>(a.array, 'snapshotForAdd');
        if (lhs) {
          const rhs = a === b ? lhs : invokeInternalMethod<InternalNdArray | null>(b.array, 'snapshotForAdd');
          if (rhs) return pendingMatrix({ kind: 'add', left: lhs, right: rhs });
        }
      }
      a.usedForAdd = b.usedForAdd = true;
    }
  }
  const result = invokeStableBinaryKernel(operation, toInternal(left), toInternal(right));
  // Wasm multiplication and row centering produce fresh contiguous owners.
  // Only immutable metadata can be shared, never the operand or its storage.
  if (tier === 'wasm' && (operation === 'multiply' || operation === 'subtract') && dtype === 'float64') {
    const a = stateByStableProxy.get(left)?.metadata;
    const b = stateByStableProxy.get(right)?.metadata;
    if (a && b && !a.isView && a.isCContiguous && a.size > 0
        && ((a.ndim === 1 && a.strides[0] === 1)
          || (a.ndim === 2 && a.strides[0] === a.shape[1] && a.strides[1] === 1))
        && (shapesEqual(a.shape, b.shape)
          || (a.ndim === 2 && b.ndim === 1 && a.shape[1] === b.size))) {
      return toSupported(result, a);
    }
  }
  return toSupported(result);
});

type PublicBinaryUfunc = {
  (left: SupportedNdArray<'float32'>, right: SupportedNdArray<'float32'>): SupportedNdArray<'float32'>;
  (left: SupportedNdArray<'float32'>, right: number): SupportedNdArray<'float32'>;
  (left: number, right: SupportedNdArray<'float32'>): SupportedNdArray<'float32'>;
  (left: SupportedNdArray<'float64'>, right: SupportedNdArray<'float64'>): SupportedNdArray<'float64'>;
  (left: SupportedNdArray<'float64'>, right: number): SupportedNdArray<'float64'>;
  (left: number, right: SupportedNdArray<'float64'>): SupportedNdArray<'float64'>;
};

const makeBinaryUfunc = (
  operation: StableScalarBinaryKernel,
): PublicBinaryUfunc => ((...args: unknown[]) => {
  requireCallArity(operation, args.length, 2);
  const [left, right] = args as [SupportedNdArray | number, SupportedNdArray | number];
  return binaryUfunc(operation, left, right);
}) as PublicBinaryUfunc;

export const add = makeBinaryUfunc('add');

const bufferBytes = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!;
const setFloat64 = Float64Array.prototype.set;

/** Synchronous C-order export into an exact-length, unshared view. */
export function copyToFloat64Array(
  array: SupportedNdArray<'float64'>,
  output: Float64Array,
): Float64Array {
  return invokeSupported(() => {
    requireCallArity('copyToFloat64Array', arguments.length, 2);
    requireArrayDtype('copyToFloat64Array', array, FLOAT64_ONLY);
    const source = toInternal(array);
    const { size } = readStableArrayMetadata(source);
    if (!ArrayBuffer.isView(output) || intrinsicTypedArrayName(output) !== 'Float64Array'
        || intrinsicTypedArrayLength(output) !== size || isSharedArrayBuffer(intrinsicTypedArrayBuffer(output))) {
      throw new NdarxError('NDARX_E_VALUE',
        '[NDARX_E_VALUE] copyToFloat64Array expects an exact-length non-shared Float64Array');
    }
    if (!size) {
      // Detached and out-of-bounds views also report length zero.
      setFloat64.call(output, []);
      return output;
    }
    const buffer = intrinsicTypedArrayBuffer(output);
    const offset = typedOffset.call(output);
    if (nativeCopyInto) {
      invokeInternalMethod(source, 'copyF64Into', [buffer, offset]);
    } else if (wasmCopyInto) {
      // Pass a plain view so an overridden set or length cannot intercept the copy.
      invokeInternalMethod(source, 'toF64TypedArrayInto', [new Float64Array(buffer, offset, size)]);
    } else {
      setFloat64.call(output, toTypedArray(array));
    }
    return output;
  });
}

/** Overwrite a caller-owned full Float64 vector synchronously. */
export function addIntoFloat64Array(
  left: SupportedNdArray<'float64'>,
  right: SupportedNdArray<'float64'>,
  output: Float64Array,
): Float64Array {
  return invokeSupported(() => {
    requireCallArity('addIntoFloat64Array', arguments.length, 3);
    for (const input of [left, right]) {
      requireArrayDtype('addIntoFloat64Array', input, FLOAT64_ONLY);
      requireRankExactly('addIntoFloat64Array', input, 1);
      requireCContiguous('addIntoFloat64Array', input);
    }
    const n = getArrayShape(left)[0];
    if (n !== getArrayShape(right)[0] || !ArrayBuffer.isView(output)
        || intrinsicTypedArrayName(output) !== 'Float64Array' || intrinsicTypedArrayLength(output) !== n) {
      throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] addIntoFloat64Array expects equal-length Float64 vectors');
    }
    const buffer = intrinsicTypedArrayBuffer(output);
    if (isSharedArrayBuffer(buffer) || bufferBytes.call(buffer) !== n * 8) {
      throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] addIntoFloat64Array requires a full, non-shared output buffer');
    }
    if (n === 0) {
      // Even an empty destination must still be attached and in bounds.
      setFloat64.call(output, []);
    } else if (nativeAddInto) {
      invokeInternalMethod(toInternal(left), 'addIntoF64', [toInternal(right), buffer]);
    } else {
      withPrivateArrays(own => {
        copyToFloat64Array(own(add(left, right)), output);
      });
    }
    return output;
  });
}

export const subtract = makeBinaryUfunc('subtract');
export const multiply = makeBinaryUfunc('multiply');
export const divide = makeBinaryUfunc('divide');
export const power = makeBinaryUfunc('power');

const unaryUfunc = (
  name: string,
  operation: (array: InternalNdArray) => InternalNdArray,
  array: SupportedNdArray,
): SupportedNdArray => invokeSupported(() => {
  requireArrayDtype(name, array, FLOAT_DTYPES);
  return toSupported(operation(toInternal(array)));
});

type PublicUnaryUfunc = <DType extends 'float32' | 'float64'>(
  array: SupportedNdArray<DType>,
) => SupportedNdArray<DType>;

const makeUnaryUfunc = (
  name: string,
  operation: (array: InternalNdArray) => InternalNdArray,
): PublicUnaryUfunc => ((...args: unknown[]) => {
  requireCallArity(name, args.length, 1);
  return unaryUfunc(name, operation, args[0] as SupportedNdArray);
}) as PublicUnaryUfunc;

export const negative = makeUnaryUfunc('negative', internalNegative);
export const abs = makeUnaryUfunc('abs', internalAbs);
export const sqrt = makeUnaryUfunc('sqrt', internalSqrt);
export const exp = makeUnaryUfunc('exp', internalExp);
export const log = makeUnaryUfunc('log', internalLog);

const comparison = (
  name: string,
  operation: StableBinaryKernel,
  left: SupportedNdArray,
  right: SupportedNdArray,
): SupportedNdArray<'bool'> => invokeSupported(() => {
  requireArrayDtype(name, left, FLOAT64_ONLY);
  requireArrayDtype(name, right, FLOAT64_ONLY);
  const allowsRecordedBroadcastView = name === 'lessEqual' || name === 'greater';
  requireCContiguous(`${name} left operand`, left, allowsRecordedBroadcastView);
  requireCContiguous(`${name} right operand`, right, allowsRecordedBroadcastView);
  requireRecordedBinaryShapes(name, left, right, 1);
  return toSupported(invokeStableBinaryKernel(
    operation,
    toInternal(left),
    toInternal(right),
  )) as SupportedNdArray<'bool'>;
});

type PublicComparison = (
  left: SupportedNdArray<'float64'>,
  right: SupportedNdArray<'float64'>,
) => SupportedNdArray<'bool'>;

const makeComparison = (
  name: string,
  operation: StableBinaryKernel,
): PublicComparison => ((...args: unknown[]) => {
  requireCallArity(name, args.length, 2);
  const [left, right] = args as [
    SupportedNdArray<'float64'>,
    SupportedNdArray<'float64'>,
  ];
  return comparison(name, operation, left, right);
}) as PublicComparison;

export const equal = makeComparison('equal', 'equal');
export const notEqual = makeComparison('notEqual', 'notEqual');
export const less = makeComparison('less', 'less');
export const lessEqual = makeComparison('lessEqual', 'lessEqual');
export const greater = makeComparison('greater', 'greater');
export const greaterEqual = makeComparison('greaterEqual', 'greaterEqual');

const REDUCTION_BACKEND_METHODS = {
  sum: { all: 'sumAll', axis: 'sumAxis' },
  mean: { all: 'meanAll', axis: 'meanAxis' },
  min: { all: 'minAll', axis: 'minAxis' },
  max: { all: 'maxAll', axis: 'maxAxis' },
  prod: { all: 'prodAll', axis: 'prodAxis' },
  argmin: { all: 'argminAll', axis: 'argminAxis' },
  argmax: { all: 'argmaxAll', axis: 'argmaxAxis' },
  nansum: { all: 'nansumAll', axis: 'nansumAxis' },
  nanmean: { all: 'nanmeanAll', axis: 'nanmeanAxis' },
  nanmin: { all: 'nanminAll', axis: 'nanminAxis' },
  nanmax: { all: 'nanmaxAll', axis: 'nanmaxAxis' },
} as const satisfies Record<string, {
  readonly all: StableBackendMethod;
  readonly axis: StableBackendMethod;
}>;

type ReductionName = keyof typeof REDUCTION_BACKEND_METHODS;

const reduction = (
  name: ReductionName,
  array: SupportedNdArray,
  options?: SupportedReductionOptions,
): number | SupportedNdArray => invokeSupported(() => {
  requireArrayDtype(name, array, name === 'argmin' || name === 'argmax' ? FLOAT64_ONLY : FLOAT_DTYPES);
  const normalizedOptions = snapshotOptions(
    name,
    options,
    ['axis', 'keepdims', 'ddof'],
  ) as SupportedReductionOptions | undefined;
  if ((normalizedOptions as { ddof?: unknown } | undefined)?.ddof !== undefined) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${name} does not support ddof in the alpha contract`,
    );
  }
  if (normalizedOptions?.axis !== undefined
      && (!Number.isInteger(normalizedOptions.axis)
        || !Number.isSafeInteger(normalizedOptions.axis))) {
    throw new NdarxError(
      'NDARX_E_AXIS',
      `[NDARX_E_AXIS] ${name} supports one safe-integer axis`,
    );
  }
  const keepdims = normalizedOptions !== undefined
    ? (normalizedOptions as { keepdims?: unknown }).keepdims
    : undefined;
  if (keepdims !== undefined && typeof keepdims !== 'boolean') {
    throw new NdarxError(
      'NDARX_E_TYPE',
      `[NDARX_E_TYPE] ${name} keepdims must be boolean`,
    );
  }
  if (keepdims !== undefined
      && normalizedOptions?.axis === undefined) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${name} does not support this keepdims option in the alpha contract`,
    );
  }
  const matrix = wasmDense && stateByStableProxy.get(array)?.pending;
  if (matrix?.kind === 'dense' && name === 'mean'
      && (normalizedOptions?.axis === 0 || normalizedOptions?.axis === -2)) {
    return toSupported(denseStatistic(matrix, name, 0, keepdims ?? false));
  }
  const reductionShape = getArrayShape(array);
  const reductionAxis = normalizedOptions?.axis;
  const normalizedReductionAxis = reductionAxis === undefined
    ? undefined
    : reductionAxis < 0
      ? reductionAxis + reductionShape.length
      : reductionAxis;
  const reducesEmptyDomain = reductionAxis === undefined
    ? readStableArrayMetadata(toInternal(array)).size === 0
    : normalizedReductionAxis !== undefined
      && normalizedReductionAxis >= 0
      && normalizedReductionAxis < reductionShape.length
      && reductionShape[normalizedReductionAxis] === 0;
  if ((name === 'min' || name === 'max' || name === 'nanmin' || name === 'nanmax')
      && reducesEmptyDomain) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${name} cannot reduce an empty array`,
    );
  }
  const internal = toInternal(array);
  const methods = REDUCTION_BACKEND_METHODS[name];
  const result = normalizedOptions?.axis === undefined
    ? invokeInternalMethod<number>(internal, methods.all)
    : invokeInternalMethod<InternalNdArray>(internal, methods.axis, [
      normalizedOptions.axis,
      keepdims ?? false,
    ]);
  if (typeof result === 'number') return result;
  if (tier === 'wasm' && name === 'mean' && !keepdims && normalizedReductionAxis === 0
      && reductionShape.length === 2 && readStableArrayMetadata(internal).dtype === 'float64') {
    return toSupported(result, vectorMetadata(reductionShape[1]));
  }
  return toSupported(result);
});

type PublicReduction = {
  (array: SupportedNdArray<'float32' | 'float64'>): number;
  (array: SupportedNdArray<'float32' | 'float64'>, options: ScalarReduceOptions): number;
  <DType extends 'float32' | 'float64'>(array: SupportedNdArray<DType>, options: AxisReduceOptions): SupportedNdArray<DType>;
  <DType extends 'float32' | 'float64'>(array: SupportedNdArray<DType>, options: BasicReduceOptions): number | SupportedNdArray<DType>;
};

const makeReduction = (name: ReductionName): PublicReduction =>
  ((...args: unknown[]) => {
    requireCallArity(name, args.length, 1, 2);
    return reduction(
      name,
      args[0] as SupportedNdArray,
      args[1] as SupportedReductionOptions | undefined,
    );
  }) as PublicReduction;

type PublicScalarReduction = (array: SupportedNdArray<'float64'>) => number;

const makeScalarReduction = (
  name: ReductionName,
): PublicScalarReduction => ((...args: unknown[]) => invokeSupported(() => {
  requireCallArity(name, args.length, 1);
  const result = reduction(
    name,
    args[0] as SupportedNdArray,
    undefined,
  );
  if (typeof result !== 'number') {
    throw new NdarxError(
      'NDARX_E_INTERNAL',
      `[NDARX_E_INTERNAL] ${name} scalar reduction returned an array`,
    );
  }
  return result;
})) as PublicScalarReduction;

export const sum = makeReduction('sum');
export const mean = makeReduction('mean');

const typedOffset = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Float64Array.prototype), 'byteOffset')!.get!;
type PercentileResult = SupportedNdArray<'float64'>;
type PercentileInput = PercentileResult | Float64Array;
type Levels = number | readonly number[];

function orderStatistic(name: 'median' | 'percentile', a: PercentileInput, q: Levels, options?: ReduceOptions) {
  return invokeSupported(() => {
    const opts = snapshotOptions(name, options, ['axis', 'keepdims']);
    const vector = ArrayBuffer.isView(a);
    if (!vector) {
      requireArrayDtype(name, a, FLOAT64_ONLY);
      requireCContiguous(name, a);
    }
    const rank = vector ? 1 : getArrayShape(a).length;
    let axis = -1;
    if (opts?.axis !== undefined) {
      requireSafeIntegerAxis(name, opts.axis);
      axis = opts.axis < 0 ? opts.axis + rank : opts.axis;
      if (axis < 0 || axis >= rank) {
        throw new NdarxError('NDARX_E_AXIS', '[NDARX_E_AXIS] reduction axis out of bounds');
      }
    }
    if (opts?.keepdims !== undefined && (axis < 0 || typeof opts.keepdims !== 'boolean')) {
      throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] keepdims requires an axis and a boolean');
    }
    const list = Array.isArray(q);
    const source = list ? q : [q];
    const length = source.length;
    if (!Number.isSafeInteger(length) || length < 0 || length > MAX_JS_NUMBER_STAGING_ELEMENTS) {
      throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] percentile list exceeds the staging limit');
    }
    const levels = new Array<number>(length);
    for (let i = 0; i < length; i++) {
      const level = Object.hasOwn(source, i) ? source[i] : undefined;
      if (typeof level !== 'number') {
        throw new NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] expected a number or a dense array of percentile levels');
      }
      if (!(level >= 0 && level <= 100)) {
        throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] percentile levels must be in [0, 100]');
      }
      levels[i] = level;
    }
    let input: Float64Array | InternalNdArray;
    if (vector) {
      if (intrinsicTypedArrayName(a) !== 'Float64Array' || isSharedArrayBuffer(intrinsicTypedArrayBuffer(a))) {
        throw new NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] expected a non-shared Float64Array');
      }
      const size = intrinsicTypedArrayLength(a);
      checkedArrayByteSize([size], 8, name);
      if (!size) throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] cannot reduce an empty vector');
      input = new Float64Array(intrinsicTypedArrayBuffer(a), typedOffset.call(a), size);
    } else {
      input = toInternal(a);
    }
    const raw = invokeStablePercentile(input, levels, axis, opts?.keepdims === true, list);
    return !list && axis < 0 ? invokeInternalMethod<number>(raw, 'item', [[]]) : toSupported<'float64'>(raw);
  });
}

export function median(a: PercentileInput, options?: ScalarReduceOptions): number;
export function median(a: PercentileInput, options: AxisReduceOptions): PercentileResult;
export function median(a: PercentileInput, options?: ReduceOptions): number | PercentileResult;
export function median(a: PercentileInput, options?: ReduceOptions) {
  requireCallArity('median', arguments.length, 1, 2);
  return orderStatistic('median', a, 50, options);
}

export function percentile(a: PercentileInput, q: number, options?: ScalarReduceOptions): number;
export function percentile(a: PercentileInput, q: readonly number[], options?: ReduceOptions): PercentileResult;
export function percentile(a: PercentileInput, q: Levels, options: AxisReduceOptions): PercentileResult;
export function percentile(a: PercentileInput, q: Levels, options?: ReduceOptions): number | PercentileResult;
export function percentile(a: PercentileInput, q: Levels, options?: ReduceOptions) {
  requireCallArity('percentile', arguments.length, 2, 3);
  return orderStatistic('percentile', a, q, options);
}

export const min = makeReduction('min');
export const max = makeReduction('max');
export const prod = makeReduction('prod');
export const argmin = makeScalarReduction('argmin');
export const argmax = makeScalarReduction('argmax');
export const nansum = makeReduction('nansum');
export const nanmean = makeReduction('nanmean');
export const nanmin = makeReduction('nanmin');
export const nanmax = makeReduction('nanmax');

type PublicStatistic = {
  (array: SupportedNdArray<'float32' | 'float64'>): number;
  (array: SupportedNdArray<'float32' | 'float64'>, options: ScalarStatsOptions): number;
  <DType extends 'float32' | 'float64'>(array: SupportedNdArray<DType>, options: AxisStatsOptions): SupportedNdArray<DType>;
  <DType extends 'float32' | 'float64'>(array: SupportedNdArray<DType>, options: StatsOptions): number | SupportedNdArray<DType>;
};

const makeStatistic = (
  name: 'variance' | 'std',
  methods: { readonly all: StableBackendMethod; readonly axis: StableBackendMethod },
): PublicStatistic =>
  ((...args: unknown[]) => invokeSupported(() => {
    requireCallArity(name, args.length, 1, 2);
    const array = args[0] as SupportedNdArray;
    const options = args[1] as StatsOptions | undefined;
    requireArrayDtype(name, array, FLOAT_DTYPES);
    const normalizedOptions = snapshotOptions(
      name,
      options,
      ['axis', 'ddof', 'keepdims'],
    ) as StatsOptions | undefined;
    if (normalizedOptions?.axis !== undefined
        && (!Number.isInteger(normalizedOptions.axis)
          || !Number.isSafeInteger(normalizedOptions.axis))) {
      throw new NdarxError(
        'NDARX_E_AXIS',
        `[NDARX_E_AXIS] ${name} supports one safe-integer axis`,
      );
    }
    if (normalizedOptions?.ddof !== undefined) {
      if (typeof normalizedOptions.ddof !== 'number') {
        throw new NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] ${name} ddof must be a number`);
      }
      if (normalizedOptions.ddof !== 0 && normalizedOptions.ddof !== 1) {
        throw new NdarxError(
          'NDARX_E_VALUE',
          `[NDARX_E_VALUE] ${name} supports ddof=0 or ddof=1`,
        );
      }
    }
    const keepdims = (normalizedOptions as { keepdims?: unknown } | undefined)?.keepdims;
    if (keepdims !== undefined && typeof keepdims !== 'boolean') {
      throw new NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] ${name} keepdims must be boolean`);
    }
    if (keepdims !== undefined && normalizedOptions?.axis === undefined) {
      throw new NdarxError(
        'NDARX_E_VALUE',
        `[NDARX_E_VALUE] ${name} keepdims requires an axis`,
      );
    }
    const ddof = normalizedOptions?.ddof ?? 0;
    const matrix = wasmDense && stateByStableProxy.get(array)?.pending;
    if (matrix?.kind === 'dense' && (normalizedOptions?.axis === 0 || normalizedOptions?.axis === -2)) {
      return toSupported(denseStatistic(matrix, name, ddof, keepdims ?? false));
    }
    const internal = toInternal(array);
    const result = normalizedOptions?.axis === undefined
      ? invokeInternalMethod<number>(internal, methods.all, [ddof])
      : invokeInternalMethod<InternalNdArray>(internal, methods.axis, [
        normalizedOptions.axis,
        ddof,
        keepdims ?? false,
      ]);
    return typeof result === 'number'
      ? result
      : toSupported(result);
  })) as PublicStatistic;

export const variance = makeStatistic('variance', { all: 'varAll', axis: 'varAxis' });
export const std = makeStatistic('std', { all: 'stdAll', axis: 'stdAxis' });

type SupportedArrayList = readonly SupportedNdArray<'float64'>[];

const snapshotArrayList = (
  operation: string,
  arrays: unknown,
): SupportedArrayList => {
  if (!Array.isArray(arrays)) {
    throw new NdarxError(
      'NDARX_E_TYPE',
      `[NDARX_E_TYPE] ${operation} expects an array of Float64 arrays`,
    );
  }
  // Read a potentially proxied list length exactly once before checking it or
  // allocating the snapshot. Re-reading could turn a small accepted list into
  // an oversized allocation request after validation.
  const length = arrays.length;
  if (length === 0) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${operation} requires at least one array`,
    );
  }
  if (!Number.isSafeInteger(length) || length > MAX_JS_NUMBER_STAGING_ELEMENTS) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${operation} input list exceeds the temporary staging limit`,
    );
  }
  const snapshot = new Array<SupportedNdArray<'float64'>>(length);
  for (let index = 0; index < length; index += 1) {
    if (!Object.hasOwn(arrays, index)) {
      throw new NdarxError(
        'NDARX_E_TYPE',
        `[NDARX_E_TYPE] ${operation} expects a dense array of Float64 arrays`,
      );
    }
    snapshot[index] = arrays[index] as SupportedNdArray<'float64'>;
  }
  return snapshot;
};

const requireJoinInputs = (
  operation: string,
  arrays: SupportedArrayList,
  minimumRank: number,
  maximumRank: number,
): readonly (readonly number[])[] => arrays.map((array) => {
  requireArrayDtype(operation, array, FLOAT64_ONLY);
  const shape = getArrayShape(array);
  if (shape.length < minimumRank || shape.length > maximumRank) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${operation} supports Float64 inputs with rank ${minimumRank} through ${maximumRank}; received rank ${shape.length}`,
    );
  }
  return shape;
});

const requireJoinAxis = (
  operation: string,
  options: unknown,
  rank: number,
  insertionAxis: boolean,
): number => {
  const normalizedOptions = snapshotOptions(operation, options, ['axis']);
  const requestedAxis = normalizedOptions?.axis;
  const requested = requestedAxis === undefined ? 0 : requestedAxis;
  requireSafeIntegerAxis(operation, requested);
  const axisCount = rank + (insertionAxis ? 1 : 0);
  const axis = requested < 0 ? requested + axisCount : requested;
  if (axis < 0 || axis >= axisCount) {
    const allowed = `${-axisCount}..${axisCount - 1}`;
    throw new NdarxError(
      'NDARX_E_AXIS',
      `[NDARX_E_AXIS] ${operation} axis ${requested} is outside the supported range ${allowed}`,
    );
  }
  return axis;
};

const requireSameJoinShape = (
  operation: string,
  shapes: readonly (readonly number[])[],
): void => {
  const reference = shapes[0];
  for (let index = 1; index < shapes.length; index += 1) {
    const candidate = shapes[index];
    if (candidate.length !== reference.length
        || candidate.some((dimension, axis) => dimension !== reference[axis])) {
      throw new NdarxError(
        'NDARX_E_VALUE',
        `[NDARX_E_VALUE] ${operation} requires all input shapes to match; input ${index} has shape [${candidate.join(', ')}] and input 0 has shape [${reference.join(', ')}]`,
      );
    }
  }
};

const reshapeJoinInput = (
  array: SupportedNdArray<'float64'>,
  shape: readonly number[],
): InternalNdArray => invokeInternalMethod<InternalNdArray>(
  toInternal(array),
  'reshape',
  [shape],
);

export function concatenate(
  arrays: SupportedArrayList,
  options?: { axis?: number },
): SupportedNdArray<'float64'> {
  return invokeSupported(() => {
    requireCallArity('concatenate', arguments.length, 1, 2);
    const inputs = snapshotArrayList('concatenate', arrays);
    const shapes = requireJoinInputs('concatenate', inputs, 1, 3);
    const rank = shapes[0].length;
    if (shapes.some((shape) => shape.length !== rank)) {
      throw new NdarxError(
        'NDARX_E_VALUE',
        '[NDARX_E_VALUE] concatenate requires every input to have the same rank',
      );
    }
    const axis = requireJoinAxis('concatenate', options, rank, false);
    for (let index = 1; index < shapes.length; index += 1) {
      for (let dimension = 0; dimension < rank; dimension += 1) {
        if (dimension !== axis && shapes[index][dimension] !== shapes[0][dimension]) {
          throw new NdarxError(
            'NDARX_E_VALUE',
            `[NDARX_E_VALUE] concatenate input ${index} does not match input 0 outside axis ${axis}`,
          );
        }
      }
    }
    const result = toSupported<'float64'>(internalConcatenate(inputs.map(toInternal), { axis }));
    if (wasmMatrixOutput && rank === 2 && axis === 0 && inputs.length > 1) {
      stateByStableProxy.get(result)!.firstBatchExport = true;
    }
    return result;
  });
}

export function stack(
  arrays: SupportedArrayList,
  options?: { axis?: number },
): SupportedNdArray<'float64'> {
  return invokeSupported(() => {
    requireCallArity('stack', arguments.length, 1, 2);
    const inputs = snapshotArrayList('stack', arrays);
    const shapes = requireJoinInputs('stack', inputs, 0, 2);
    const axis = requireJoinAxis('stack', options, shapes[0].length, true);
    requireSameJoinShape('stack', shapes);
    return toSupported<'float64'>(internalStack(inputs.map(toInternal), { axis }));
  });
}

export function vstack(arrays: SupportedArrayList): SupportedNdArray<'float64'> {
  return invokeSupported(() => {
    requireCallArity('vstack', arguments.length, 1);
    const inputs = snapshotArrayList('vstack', arrays);
    const shapes = requireJoinInputs('vstack', inputs, 0, 3);
    const promoted = inputs.map((array, index) => {
      const shape = shapes[index];
      if (shape.length === 0) return reshapeJoinInput(array, [1, 1]);
      if (shape.length === 1) return reshapeJoinInput(array, [1, shape[0]]);
      return toInternal(array);
    });
    return toSupported<'float64'>(internalConcatenate(promoted, { axis: 0 }));
  });
}

export function hstack(arrays: SupportedArrayList): SupportedNdArray<'float64'> {
  return invokeSupported(() => {
    requireCallArity('hstack', arguments.length, 1);
    const inputs = snapshotArrayList('hstack', arrays);
    const shapes = requireJoinInputs('hstack', inputs, 0, 3);
    const useVectorAxis = shapes.every((shape) => shape.length <= 1);
    if (!useVectorAxis && shapes.some((shape) => shape.length < 2)) {
      throw new NdarxError(
        'NDARX_E_VALUE',
        '[NDARX_E_VALUE] hstack cannot mix scalar or vector inputs with rank-2 or rank-3 inputs',
      );
    }
    const promoted = inputs.map((array, index) => (
      shapes[index].length === 0 ? reshapeJoinInput(array, [1]) : toInternal(array)
    ));
    return toSupported<'float64'>(internalConcatenate(promoted, { axis: useVectorAxis ? 0 : 1 }));
  });
}

type PublicBinaryArrayOperation = (
  left: SupportedNdArray<'float64'>,
  right: SupportedNdArray<'float64'>,
) => SupportedNdArray<'float64'>;

const requireContractedAxesMatch = (
  operation: string,
  leftShape: readonly number[],
  rightShape: readonly number[],
): void => {
  if (leftShape.length === 0 || rightShape.length === 0) return;
  const leftDimension = leftShape[leftShape.length - 1];
  const rightDimension = rightShape.length === 1
    ? rightShape[0]
    : rightShape[rightShape.length - 2];
  if (leftDimension !== rightDimension) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${operation} contracted dimensions must match; received ${leftDimension} and ${rightDimension}`,
    );
  }
};

export const dot: PublicBinaryArrayOperation = ((...args: unknown[]) => {
  requireCallArity('dot', args.length, 2);
  const [a, b] = args as [SupportedNdArray, SupportedNdArray];
  return invokeSupported(() => {
    requireArrayDtype('dot', a, FLOAT64_ONLY);
    requireArrayDtype('dot', b, FLOAT64_ONLY);
    requireCContiguous('dot left operand', a);
    requireCContiguous('dot right operand', b);
    requireRankAtMost('dot left operand', a, 2);
    requireRankAtMost('dot right operand', b, 2);
    requireContractedAxesMatch('dot', getArrayShape(a), getArrayShape(b));
    return toSupported(invokeStableBinaryKernel(
      'dot',
      toInternal(a),
      toInternal(b),
    )) as SupportedNdArray<'float64'>;
  });
}) as PublicBinaryArrayOperation;

export interface FourierSpectrum {
  readonly real: SupportedNdArray<'float64'>;
  readonly imag: SupportedNdArray<'float64'>;
}

function fourier(name: 'fft' | 'ifft', input: SupportedNdArray<'float64'> | FourierSpectrum): FourierSpectrum {
  return invokeSupported(() => {
    const split = !stateByStableProxy.has(input);
    const parts = split ? snapshotOptions(name, input, ['real', 'imag']) : undefined;
    const real = split ? parts?.real : input;
    const imag = parts?.imag;
    function component(value: unknown) {
      requireArrayDtype(name, value, FLOAT64_ONLY);
      requireRankExactly(name, value, 1);
      requireCContiguous(name, value);
      return toInternal(value as SupportedNdArray<'float64'>);
    }
    const source = component(real);
    const [r, i] = invokeStableFourier(source, split ? component(imag) : undefined, name === 'ifft');
    // Never carry a slice's view flag or stride onto an owned result.
    const metadata = vectorMetadata(getArrayShape(source)[0]);
    return { real: toSupported<'float64'>(r, metadata), imag: toSupported<'float64'>(i, metadata) };
  });
}

/** Full unnormalized 1D DFT in frequency order, DC first. */
export function fft(input: SupportedNdArray<'float64'> | FourierSpectrum): FourierSpectrum {
  requireCallArity('fft', arguments.length, 1);
  return fourier('fft', input);
}

/**
 * Unnormalized real-input DFT. Returns bins 0 through floor(N/2)
 * without doubling the amplitudes of interior frequencies.
 */
export function rfft(input: SupportedNdArray<'float64'>): FourierSpectrum {
  requireCallArity('rfft', arguments.length, 1);
  return invokeSupported(() => {
    requireArrayDtype('rfft', input, FLOAT64_ONLY);
    requireRankExactly('rfft', input, 1);
    requireCContiguous('rfft', input);
    const [r, i] = invokeStableRealSpectrum(toInternal(input));
    const metadata = vectorMetadata(Math.floor(getArrayShape(input)[0] / 2) + 1);
    return { real: toSupported<'float64'>(r, metadata), imag: toSupported<'float64'>(i, metadata) };
  });
}

/** Reconstruct length real samples from exactly floor(length / 2) + 1 bins. */
export function irfft(input: FourierSpectrum, length: number): SupportedNdArray<'float64'> {
  requireCallArity('irfft', arguments.length, 2);
  return invokeSupported(() => {
    if (!Number.isSafeInteger(length) || length < 1) {
      throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] irfft requires a positive integer length');
    }
    const parts = snapshotOptions('irfft', input, ['real', 'imag']);
    function component(value: unknown) {
      requireArrayDtype('irfft', value, FLOAT64_ONLY);
      requireRankExactly('irfft', value, 1);
      requireCContiguous('irfft', value);
      if (getArrayShape(value)[0] !== Math.floor(length / 2) + 1) {
        throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] irfft bin count must match the requested length');
      }
      return toInternal(value as SupportedNdArray<'float64'>);
    }
    const out = invokeStableInverseRealSpectrum(component(parts?.real), component(parts?.imag), length);
    return toSupported<'float64'>(out, vectorMetadata(length));
  });
}

/**
 * Filter a real frame with a real gain vector. By default the result owns
 * fresh storage. Supply a separate exact-length destination for streaming.
 * It is overwritten only on success and returned by identity.
 */
export function filterFloat64Frame(
  samples: Float64Array, gain: SupportedNdArray<'float64'>, oneSided = true,
  destination?: Float64Array,
): Float64Array {
  requireCallArity('filterFloat64Frame', arguments.length, 2, 4);
  if (!ArrayBuffer.isView(samples) || intrinsicTypedArrayName(samples) !== 'Float64Array'
      || isSharedArrayBuffer(intrinsicTypedArrayBuffer(samples))) {
    throw new TypeError('expected a non-shared Float64Array');
  }
  const length = intrinsicTypedArrayLength(samples);
  if (destination !== undefined && (!nodeTypes.isFloat64Array(destination)
      || intrinsicTypedArrayLength(destination) !== length
      || isSharedArrayBuffer(intrinsicTypedArrayBuffer(destination))
      || intrinsicTypedArrayBuffer(destination) === intrinsicTypedArrayBuffer(samples))) {
    throw new TypeError('expected a separate exact-length non-shared Float64Array destination');
  }
  requireArrayDtype('filterFloat64Frame', gain, FLOAT64_ONLY);
  requireRankExactly('filterFloat64Frame', gain, 1);
  if (!length || typeof oneSided !== 'boolean'
      || getArrayShape(gain)[0] !== (oneSided ? Math.floor(length / 2) + 1 : length)) {
    throw new RangeError('invalid frequency response or scale');
  }
  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  if (!Number.isFinite(peak)) throw new RangeError('expected finite samples');
  const scale = peak > 0 && (peak < 2 ** -400 || peak > 2 ** 400)
    ? 2 ** Math.min(1023, Math.floor(Math.log2(peak))) : 1;
  // The bounded, ordinary-scale path works on a private output span.
  // Retain the composed path for extreme input scaling and strided gains.
  const filter = filterRealFrame;
  // Keep the existing Wasm owned-export path. Allocating one JS frame per
  // fused call raised peak RSS in sustained workers on both Node versions.
  if (oneSided && scale === 1 && length <= 65536 && filter && (tier === 'native' || destination)
      && readStableArrayMetadata(toInternal(gain)).isCContiguous) {
    const output = destination ?? new Float64Array(length);
    invokeSupported(() => filter(samples, length, toInternal(gain), output));
    return output;
  }
  return withPrivateArrays(own => {
    const frame = own(fromFloat64Array(samples, [length]));
    const input = scale === 1 ? frame : own(divide(frame, scale));
    const z = oneSided ? rfft(input) : fft(input);
    own(z.real);
    own(z.imag);
    const real = own(multiply(z.real, gain));
    const imag = own(multiply(z.imag, gain));
    let result;
    if (oneSided) result = own(irfft({ real, imag }, length));
    else {
      const full = ifft({ real, imag });
      own(full.imag);
      result = own(full.real);
    }
    const output = toTypedArray(result);
    if (scale !== 1) {
      for (let i = 0; i < length; i++) {
        output[i] *= scale;
        if (!Number.isFinite(output[i])) throw new RangeError('filter output overflow');
      }
    }
    if (destination) {
      setFloat64.call(destination, output);
      return destination;
    }
    return output;
  });
}

// Keep this internal. Only register freshly created arrays, never borrowed
// operands. The callback must export independent JS storage before returning.
type PrivateFloat64Array = SupportedNdArray<'float64'>;
function withPrivateArrays<T>(
  compute: (own: <A extends PrivateFloat64Array | SupportedNdArray<'bool'>>(array: A) => A) => T,
): T {
  const owned: (PrivateFloat64Array | SupportedNdArray<'bool'>)[] = [];
  try {
    return compute(array => {
      owned.push(array);
      return array;
    });
  } finally {
    if (tier === 'wasm') {
      for (let i = owned.length - 1; i >= 0; i--) {
        const state = stateByStableProxy.get(owned[i]);
        // Reading .array on a deferred result would allocate it just to free it.
        if (state && !state.pending) {
          const raw = state.array;
          releasePrivateTemporary(raw);
          // Neither side of this private facade can be used after free.
          stableProxyByInternal.delete(raw);
          stateByStableProxy.delete(owned[i]);
        }
      }
    }
    owned.length = 0;
  }
}

declare const scopedFloat64: unique symbol;
/** Opaque temporary. Only the creating scope accepts it. */
export type ScopedFloat64 = { readonly [scopedFloat64]: true };
declare const scopedMask: unique symbol;
export type ScopedMask = { readonly [scopedMask]: true };
type ScopedOperand = ScopedFloat64 | number;
export type ScopedSpectrum = { real: ScopedFloat64; imag: ScopedFloat64 };

/** Synchronous computation with deterministic cleanup of private Wasm arrays. */
export function withFloat64Scope<T>(
  compute: (scope: Float64Scope) => T & (T extends PromiseLike<unknown> | ScopedFloat64 | ScopedMask ? never : unknown),
): T {
  requireCallArity('withFloat64Scope', arguments.length, 1);
  if (typeof compute !== 'function' || nodeTypes.isAsyncFunction(compute)) {
    throw new TypeError('expected a synchronous computation');
  }
  return withPrivateArrays(own => {
    const values = new Map<ScopedFloat64, PrivateFloat64Array>();
    const masks = new Map<ScopedMask, SupportedNdArray<'bool'>>();
    let active = true;
    function check() {
      if (!active) throw new Error('Float64 scope is closed');
    }
    function resolve(handle: ScopedFloat64) {
      check();
      const value = values.get(handle);
      if (!value) throw new TypeError('expected a handle from this Float64 scope');
      return value;
    }
    function register(value: PrivateFloat64Array, borrowed = false) {
      const handle = {} as ScopedFloat64;
      values.set(handle, borrowed ? value : own(value));
      return handle;
    }
    function mask(value: SupportedNdArray<'bool'>) {
      const handle = {} as ScopedMask;
      masks.set(handle, own(value));
      return handle;
    }
    const compare = (op: PublicComparison) => (a: ScopedFloat64, b: ScopedFloat64) =>
      mask(op(resolve(a), resolve(b)));
    const binary = (op: typeof add) => (a: ScopedFloat64, b: ScopedOperand) =>
      register(typeof b === 'number' ? op(resolve(a), b) : op(resolve(a), resolve(b)));
    const scope: Float64Scope = {
      from(data, shape) {
        check();
        const dimensions = normalizeShapeRankAtMost('fromFloat64Array', shape, MAX_ARRAY_RANK);
        // Eager matrix kernels would otherwise retain a second deferred source.
        if (wasmDense && dimensions.length === 2) {
          const raw = internalFromFloat64Array(data, dimensions);
          return register(toSupported<'float64'>(raw, ownedMatrixMetadata(dimensions[0], dimensions[1])));
        }
        return register(fromFloat64Array(data, dimensions));
      },
      borrow(value) {
        check();
        requireArrayDtype('borrow', value, FLOAT64_ONLY);
        return register(value, true);
      },
      read: a => toTypedArray(resolve(a)),
      keep: a => resolve(a).copy(),
      slice: (a, index) => register(resolve(a).getItem(index)),
      reshape: (a, shape) => register(resolve(a).reshape(shape)),
      copy: a => register(resolve(a).copy()),
      take: (a, indices, axis) => register(resolve(a).take(indices, axis)),
      rowMask(flags) {
        check();
        const data = own(fromUint8Array(flags, [intrinsicTypedArrayLength(flags)]));
        return mask(equal(data, own(ones([1]))));
      },
      equal: compare(equal), notEqual: compare(notEqual),
      less: compare(less), lessEqual: compare(lessEqual),
      greater: compare(greater), greaterEqual: compare(greaterEqual),
      booleanMask(a, handle, columns) {
        const input = resolve(a);
        const selection = masks.get(handle);
        if (!selection) throw new TypeError('expected a mask from this Float64 scope');
        return register(columns === undefined ? input.booleanMask(selection) : input.booleanMask(selection, columns));
      },
      abs: a => register(abs(resolve(a))),
      dot: (a, b) => register(dot(resolve(a), resolve(b))),
      add: binary(add), subtract: binary(subtract), multiply: binary(multiply), divide: binary(divide),
      matmul: (a, b) => register(matmul(resolve(a), resolve(b))),
      mean: a => mean(resolve(a)),
      std: a => std(resolve(a)),
      meanAlong: (a, axis) => register(mean(resolve(a), { axis })),
      stdAlong: (a, axis, ddof = 0) => register(std(resolve(a), { axis, ddof })),
      cov: a => register(cov(resolve(a))),
      corrcoef: a => register(corrcoef(resolve(a))),
      cholesky: a => register(cholesky(resolve(a))),
      solve: (a, b) => register(solve(resolve(a), resolve(b))),
      lstsq: (a, b) => register(lstsq(resolve(a), resolve(b))),
      qr(a) {
        const [q, r] = qr(resolve(a));
        return [register(q), register(r)];
      },
      svd(a) {
        const [u, s, vh] = svd(resolve(a));
        return [register(u), register(s), register(vh)];
      },
      rfft(a) {
        const z = rfft(resolve(a));
        return { real: register(z.real), imag: register(z.imag) };
      },
      irfft: (z, n) => register(irfft({ real: resolve(z.real), imag: resolve(z.imag) }, n)),
    };
    try {
      const result = compute(scope);
      if (values.has(result as unknown as ScopedFloat64) || masks.has(result as unknown as ScopedMask)) {
        throw new TypeError('export scoped handles with read() or keep() before returning');
      }
      if (result && typeof (result as { then?: unknown }).then === 'function') {
        throw new TypeError('Float64 scope requires a synchronous result');
      }
      return result;
    } finally {
      active = false;
      values.clear();
      masks.clear();
    }
  });
}

export interface Float64Scope {
  from(data: Float64Array, shape: readonly number[]): ScopedFloat64;
  borrow(value: PrivateFloat64Array): ScopedFloat64;
  read(a: ScopedFloat64): Float64Array;
  keep(a: ScopedFloat64): PrivateFloat64Array;
  slice(a: ScopedFloat64, index: number | string): ScopedFloat64;
  reshape(a: ScopedFloat64, shape: number[]): ScopedFloat64;
  copy(a: ScopedFloat64): ScopedFloat64;
  take(a: ScopedFloat64, indices: number[], axis: number): ScopedFloat64;
  /** Select exactly those rows whose byte equals one. */
  rowMask(flags: Uint8Array): ScopedMask;
  equal(a: ScopedFloat64, b: ScopedFloat64): ScopedMask;
  notEqual(a: ScopedFloat64, b: ScopedFloat64): ScopedMask;
  less(a: ScopedFloat64, b: ScopedFloat64): ScopedMask;
  lessEqual(a: ScopedFloat64, b: ScopedFloat64): ScopedMask;
  greater(a: ScopedFloat64, b: ScopedFloat64): ScopedMask;
  greaterEqual(a: ScopedFloat64, b: ScopedFloat64): ScopedMask;
  booleanMask(a: ScopedFloat64, mask: ScopedMask, columns?: number[]): ScopedFloat64;
  abs(a: ScopedFloat64): ScopedFloat64;
  dot(a: ScopedFloat64, b: ScopedFloat64): ScopedFloat64;
  add(a: ScopedFloat64, b: ScopedOperand): ScopedFloat64;
  subtract(a: ScopedFloat64, b: ScopedOperand): ScopedFloat64;
  multiply(a: ScopedFloat64, b: ScopedOperand): ScopedFloat64;
  divide(a: ScopedFloat64, b: ScopedOperand): ScopedFloat64;
  matmul(a: ScopedFloat64, b: ScopedFloat64): ScopedFloat64;
  mean(a: ScopedFloat64): number;
  std(a: ScopedFloat64): number;
  meanAlong(a: ScopedFloat64, axis: number): ScopedFloat64;
  stdAlong(a: ScopedFloat64, axis: number, ddof?: 0 | 1): ScopedFloat64;
  cov(a: ScopedFloat64): ScopedFloat64;
  corrcoef(a: ScopedFloat64): ScopedFloat64;
  cholesky(a: ScopedFloat64): ScopedFloat64;
  solve(a: ScopedFloat64, b: ScopedFloat64): ScopedFloat64;
  lstsq(a: ScopedFloat64, b: ScopedFloat64): ScopedFloat64;
  qr(a: ScopedFloat64): [q: ScopedFloat64, r: ScopedFloat64];
  svd(a: ScopedFloat64): [u: ScopedFloat64, s: ScopedFloat64, vh: ScopedFloat64];
  rfft(a: ScopedFloat64): ScopedSpectrum;
  irfft(z: ScopedSpectrum, length: number): ScopedFloat64;
}

// These kernels always need a materialized matrix. Import directly so
// large batches never leave a second deferred Wasm source to finalizers.
function privateMatrix(data: Float64Array, columns: number): PrivateFloat64Array {
  if (!Number.isSafeInteger(columns) || columns < 1) throw new RangeError('expected positive columns');
  const rows = intrinsicTypedArrayLength(data) / columns;
  return toSupported<'float64'>(internalFromFloat64Array(data, [rows, columns]));
}

/** Export a lower factor from observations or an already computed covariance matrix. */
export function choleskyFloat64(data: Float64Array, columns: number, source: 'samples' | 'matrix'): Float64Array {
  return withPrivateArrays(own => {
    if (source !== 'samples' && source !== 'matrix') throw new RangeError('invalid factor source');
    const input = own(privateMatrix(data, columns));
    const matrix = source === 'samples' ? own(cov(input)) : input;
    return toTypedArray(own(cholesky(matrix)));
  });
}

/** Export column correlations and sample deviations from one import. */
export function correlationStatsFloat64(data: Float64Array, columns: number): [Float64Array, Float64Array] {
  return withPrivateArrays(own => {
    const input = own(privateMatrix(data, columns));
    return [toTypedArray(own(corrcoef(input))), toTypedArray(own(std(input, { axis: 0, ddof: 1 })))];
  });
}

/** Full inverse 1D DFT with 1/N normalization. */
export function ifft(input: SupportedNdArray<'float64'> | FourierSpectrum): FourierSpectrum {
  requireCallArity('ifft', arguments.length, 1);
  return fourier('ifft', input);
}

/** Reduced QR. A = Q @ R with orthonormal columns of Q and upper trapezoidal R. */
export function qr(a: SupportedNdArray<'float64'>): [
  q: SupportedNdArray<'float64'>, r: SupportedNdArray<'float64'>,
] {
  requireCallArity('qr', arguments.length, 1);
  return invokeSupported(() => {
    requireArrayDtype('qr', a, FLOAT64_ONLY);
    requireRankExactly('qr', a, 2);
    requireCContiguous('qr', a);
    const [q, r] = invokeStableQr(toInternal(a));
    return [toSupported<'float64'>(q), toSupported<'float64'>(r)];
  });
}

/** Reduced SVD. A = (U * s) @ Vh, with singular values in descending order. */
export function svd(a: SupportedNdArray<'float64'>): [
  u: SupportedNdArray<'float64'>, s: SupportedNdArray<'float64'>, vh: SupportedNdArray<'float64'>,
] {
  requireCallArity('svd', arguments.length, 1);
  return invokeSupported(() => {
    requireArrayDtype('svd', a, FLOAT64_ONLY);
    requireRankExactly('svd', a, 2);
    requireCContiguous('svd', a);
    const [u, s, vh] = invokeStableSvd(toInternal(a));
    return [toSupported<'float64'>(u), toSupported<'float64'>(s), toSupported<'float64'>(vh)];
  });
}

function matrixOperation(
  name: 'cov' | 'corrcoef' | 'cholesky',
  a: SupportedNdArray<'float64'>,
): SupportedNdArray<'float64'> {
  return invokeSupported(() => {
    requireArrayDtype(name, a, FLOAT64_ONLY);
    requireRankExactly(name, a, 2);
    requireCContiguous(name, a);
    const [rows, cols] = getArrayShape(a);
    if (name !== 'cholesky') {
      if (rows < 2 || cols === 0) {
        throw new NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${name} requires at least two observations and one feature`);
      }
      checkedArrayByteSize([cols, cols], 8, name + ' output');
    } else if (rows !== cols) {
      throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] cholesky requires a square matrix');
    }
    return toSupported<'float64'>(invokeStableMatrixKernel(name, toInternal(a)));
  });
}

/** Pearson correlation of feature columns. Constant features give NaN. */
export function corrcoef(a: SupportedNdArray<'float64'>): SupportedNdArray<'float64'> {
  requireCallArity('corrcoef', arguments.length, 1);
  return matrixOperation('corrcoef', a);
}

/** Sample covariance, with observations in rows and features in columns. */
export function cov(a: SupportedNdArray<'float64'>): SupportedNdArray<'float64'> {
  requireCallArity('cov', arguments.length, 1);
  return matrixOperation('cov', a);
}

/** Lower Cholesky factor of a symmetric positive-definite matrix. */
export function cholesky(a: SupportedNdArray<'float64'>): SupportedNdArray<'float64'> {
  requireCallArity('cholesky', arguments.length, 1);
  return matrixOperation('cholesky', a);
}

/** Solve A X = B for a square Float64 matrix and one or more right-hand sides. */
export function solve(
  a: SupportedNdArray<'float64'>,
  b: SupportedNdArray<'float64'>,
): SupportedNdArray<'float64'> {
  requireCallArity('solve', arguments.length, 2);
  return invokeSupported(() => {
    requireArrayDtype('solve matrix', a, FLOAT64_ONLY);
    requireArrayDtype('solve right-hand side', b, FLOAT64_ONLY);
    requireRankExactly('solve matrix', a, 2);
    const [rows, columns] = getArrayShape(a);
    const rhs = getArrayShape(b);
    if (rows !== columns || (rhs.length !== 1 && rhs.length !== 2) || rhs[0] !== rows) {
      throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] solve expects [n, n] and [n] or [n, k]');
    }
    requireCContiguous('solve matrix', a);
    requireCContiguous('solve right-hand side', b);
    return toSupported<'float64'>(invokeStableBinaryKernel('solve', toInternal(a), toInternal(b)));
  });
}

/** Minimum-norm Float64 least-squares coefficients. No intercept is added. */
export function lstsq(
  design: SupportedNdArray<'float64'>,
  targets: SupportedNdArray<'float64'>,
): SupportedNdArray<'float64'> {
  requireCallArity('lstsq', arguments.length, 2);
  return invokeSupported(() => {
    requireArrayDtype('lstsq design', design, FLOAT64_ONLY);
    requireArrayDtype('lstsq targets', targets, FLOAT64_ONLY);
    requireRankExactly('lstsq design', design, 2);
    const [rows, columns] = getArrayShape(design);
    const rhs = getArrayShape(targets);
    if ((rhs.length !== 1 && rhs.length !== 2) || rhs[0] !== rows) {
      throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] lstsq expects one target row per design row in a vector or matrix');
    }
    requireCContiguous('lstsq design', design);
    requireCContiguous('lstsq targets', targets);
    checkedArrayByteSize([columns, rhs[1] ?? 1], 8, 'lstsq coefficients');
    const fit = invokeStableBinaryKernel('lstsq', toInternal(design), toInternal(targets));
    return toSupported<'float64'>(fit, tier === 'wasm' && rhs.length === 1 ? vectorMetadata(columns) : undefined);
  });
}

const requireSupportedMatmulShapes = (
  leftShape: readonly number[],
  rightShape: readonly number[],
): void => {
  const rankAtMostTwo = leftShape.length >= 1
    && rightShape.length >= 1
    && leftShape.length <= 2
    && rightShape.length <= 2;
  if (rankAtMostTwo) return;

  const bothRankThree = leftShape.length === 3 && rightShape.length === 3;
  if (!bothRankThree) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      '[NDARX_E_VALUE] matmul supports 1-D/2-D pairs or two rank-3 [B,M,K] @ [B,K,N] operands',
    );
  }
  if (leftShape[0] !== rightShape[0]) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] matmul rank-3 operands require equal batch dimensions; received ${leftShape[0]} and ${rightShape[0]}`,
    );
  }
};

type PublicMatmulOperation = PublicBinaryArrayOperation & {
  (left: SupportedNdArray<'float32'>, right: SupportedNdArray<'float32'>): SupportedNdArray<'float32'>;
};

export const matmul: PublicMatmulOperation = ((...args: unknown[]) => {
  requireCallArity('matmul', args.length, 2);
  const [a, b] = args as [SupportedNdArray, SupportedNdArray];
  return invokeSupported(() => {
    const input = (wasmDense || wasmByteProjection) && stateByStableProxy.get(a)?.pending;
    if (input?.kind === 'transposeCopy' && input.source === stateByStableProxy.get(b)?.pending) {
      return toSupported(runDense(input.source, 'gram'));
    }
    if (input?.kind === 'bytes' && stateByStableProxy.has(b)) {
      const right = toInternal(b);
      const meta = readStableArrayMetadata(right);
      const [rows, columns] = input.shape;
      if (meta.dtype === 'float64' && meta.ndim === 2 && meta.isCContiguous
          && meta.shape[0] === columns && meta.size > 0 && meta.nbytes <= 65536) {
        const size = checkedArrayByteSize([rows, meta.shape[1]], 8, 'matmul output');
        // Snapshot before returning: later mutations of either operand
        // (including through experimental aliases) cannot change the product.
        const weights = invokeInternalMethod<InternalNdArray>(right, 'copy');
        return pendingMatrix({ kind: 'product', bytes: input.bytes, rows, weights, size, exported: false });
      }
    }
    const dtype = requireSameFloatDtype('matmul', a, b);
    const leftShape = getArrayShape(a);
    const rightShape = getArrayShape(b);
    if (dtype === 'float32' && (leftShape.length !== 2 || rightShape.length !== 2)) {
      throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] Float32 matmul supports rank-2 pairs only');
    }
    if (leftShape.length === 2 && rightShape.length === 2) {
      for (const [name, operand] of [['left', a], ['right', b]] as const) {
        const metadata = readStableArrayMetadata(toInternal(operand));
        if (!metadata.isCContiguous && !metadata.isFContiguous) {
          throw new NdarxError('NDARX_E_VALUE',
            `[NDARX_E_VALUE] matmul ${name} operand requires a C- or F-contiguous rank-2 array`);
        }
      }
    } else {
      requireCContiguous('matmul left operand', a);
      requireCContiguous('matmul right operand', b);
    }
    requireSupportedMatmulShapes(leftShape, rightShape);
    requireContractedAxesMatch('matmul', leftShape, rightShape);
    const product = invokeStableBinaryKernel('matmul', toInternal(a), toInternal(b));
    const metadata = tier === 'wasm' && dtype === 'float64' && leftShape.length === 2
      ? rightShape.length === 2
        ? ownedMatrixMetadata(leftShape[0], rightShape[1])
        : vectorMetadata(leftShape[0])
      : undefined;
    return toSupported<'float64'>(product, metadata);
  });
}) as PublicMatmulOperation;

export function tolist(array: SupportedNdArray<'float32' | 'float64'>): SupportedList {
  return invokeSupported(() => {
    requireCallArity('tolist', arguments.length, 1);
    requireArrayDtype('tolist', array, FLOAT_DTYPES);
    requireCContiguous('tolist', array);
    requireRankAtMost('tolist', array, 3);
    return stableTolist(toInternal(array));
  });
}
