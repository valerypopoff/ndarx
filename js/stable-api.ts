import type {
  DTypeLike,
  SupportedConstructionDType,
  SupportedDType,
  SupportedFromBufferDType,
  SupportedRangeDType,
} from './dtypes.js';
import { Buffer } from 'node:buffer';
import { activeArenaDepth } from './arena.js';
import { interpolateArrays, interpolatePacket, preparePacketGrid } from './interpolation.js';
import { inspect, types as nodeTypes } from 'node:util';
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
  kernelLog2, kernelLog10, kernelLog1p, kernelExpm1, kernelSin, kernelCos, kernelTan, kernelFloor, kernelCeil, kernelTrunc, kernelRound,
  fromFloat64Array as internalFromFloat64Array,
  float32ReadView,
  float64ReadView,
  fromFloat32Array as internalFromFloat32Array,
  integerImports,
  fromInt32Array as internalFromInt32Array,
  fromUint8Array as internalFromUint8Array,
  wasmByteProjection,
  wasmMatrixOutput,
  wasmDense,
  nativeColumns,
  sensorFusion,
  canReuseScopedMatrix,
  refillScopedMatrix,
  nativeVectorAdd,
  nativeAddInto,
  nativeStandardizedGram,
  nativeReadRows, nativeCopyInto,
  wasmCopyInto,
  hasRowMask,
  wasmFinitePair,
  full as internalFull,
  linspace as internalLinspace,
  log as internalLog,
  negative as internalNegative,
  ones as internalOnes,
  isTrustedNdArray,
  invokeStablePercentile,
  invokeStableFourier,
  filterRealFrame,
  selectDenseXYZ,
  invokeStableRealSpectrum,
  invokeStableInverseRealSpectrum,
  multiplyInto,
  releasePrivateTemporary,
  invokeStableMatrixKernel,
  invokeStableQr,
  invokeLstsqDiagnostics,
  invokeStableSvd,
  compareWithScalar, invokeWhere, invokeMask, invokeClose, invokeInfinityMask, invokeNanToNum,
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
  MAX_ARRAY_BYTES,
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

type GroupedAxes = { axis: readonly number[]; keepdims?: boolean; ddof?: never };
export type ReduceOptions = BasicReduceOptions | GroupedAxes;

export interface ScalarStatsOptions {
  axis?: never;
  ddof?: 0 | 1;
  keepdims?: never;
}

export interface AxisStatsOptions {
  axis: number | readonly number[];
  ddof?: 0 | 1;
  keepdims?: boolean;
}

export type StatsOptions = ScalarStatsOptions | AxisStatsOptions;

export type SupportedTypedArray =
  | Uint8Array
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
const FROMBUFFER_DTYPES = ['uint8', 'float32', 'float64'] as const;
const TYPED_ARRAY_DTYPES = ['int32', 'float32', 'float64'] as const;
const EXPORT_DTYPES = [...TYPED_ARRAY_DTYPES, 'bool'] as const;
const CAST_DTYPES = ['bool', 'int32', 'uint32', 'float32', 'float64'] as const;
const RECORDED_CAST_TARGETS = new Map<string, string>([
  ['bool', 'int32'],
  ['int32', 'float64'],
  ['uint32', 'float32'],
  ['float32', 'float64'],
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
  'toJSON',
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
  privateVector?: boolean;
  vectorOwner?: { raw: InternalNdArray; shared: boolean };
  metadata?: StableArrayMetadata;
  pending?: PendingMatrix;
  usedForAdd?: boolean;
  firstBatchExport?: boolean;
  shortExported?: boolean;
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
type ScalarVector = { kind: 'vector'; data: Float64Array; ops: string; scalars: number[]; filtered?: boolean };
type NativeAffine = { kind: 'affine'; data: { raw: InternalNdArray; length: number }; ops: string; scalars: number[] };
const scalarOps = { add: '+', subtract: '-', multiply: '*', divide: '/' } as const;
// A deferred vector already has a private JS snapshot. Evaluate the
// centered affine chain directly into its final storage, with the same
// rounding at both shifts on either side of the multiplication.
function writeAffine(p: ScalarVector, out: Float64Array): Float64Array {
  const [origin, center, slope, offset, base] = p.scalars;
  const data = p.data;
  for (let i = 0; i < data.length; i++) {
    out[i] = (((data[i] - origin) - center) * slope + offset) + base;
  }
  return out;
}

// Linux Node 22 and 26 can retain several batches of native scalar temporaries.
// Only defer prefixes of the measured chain on fresh owned Float64 vectors.
const nativeAffine = tier === 'native' && process.platform === 'linux' && process.arch === 'x64'
  && (process.versions.node.startsWith('22.') || process.versions.node.startsWith('26.'));

function writeAffinePrefix(p: ScalarVector, out: Float64Array, length = p.data.length): Float64Array {
  if (p.ops === '--*++') return writeAffine(p, out);
  // Select the observed prefix once, including a standalone subtraction.
  const { data, scalars, ops } = p;
  const [origin, center, slope, offset] = scalars;
  if (ops.length === 1) {
    for (let i = 0; i < length; i++) out[i] = data[i] - origin;
  } else if (ops.length === 2) {
    for (let i = 0; i < length; i++) out[i] = data[i] - origin - center;
  } else if (ops.length === 3) {
    for (let i = 0; i < data.length; i++) out[i] = (data[i] - origin - center) * slope;
  } else {
    for (let i = 0; i < data.length; i++) out[i] = (data[i] - origin - center) * slope + offset;
  }
  return out;
}

// Capture the intrinsic before exporting any arrays. Node 26 supports
// transfer, but the ES2022 type declarations predate it.
const transferScratch = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'transfer')?.value;

// The destination is independent of the private native input. Apply the
// operations in place only after the complete copy succeeds.
function readNativeAffine(p: NativeAffine, destination?: Float64Array): Float64Array {
  if (destination) invokeInternalMethod(p.data.raw, 'copyF64Into', [destination.buffer, destination.byteOffset]);
  const data = destination ?? invokeInternalMethod<Float64Array>(p.data.raw, 'toF64TypedArray');
  return writeAffinePrefix({ kind: 'vector', data, ops: p.ops, scalars: p.scalars }, data);
}

function evaluateVector(p: ScalarVector): Float64Array {
  if (nativeAffine) return writeAffinePrefix(p, new Float64Array(p.data.length));
  if (p.ops === '--*++' && process.platform === 'win32') {
    // Fully overwritten, unpooled, and independently transferable.
    return writeAffine(p, new Float64Array(Buffer.allocUnsafeSlow(p.data.byteLength).buffer));
  }
  return wasmDense!.vector!.run(p.data, p.ops, new Float64Array(p.scalars));
}

type PendingMatrix =
  | { kind: 'columns'; data: InternalNdArray; shared?: boolean; width: number; center?: Float64Array; squared?: boolean }
  | { kind: 'projection'; data: InternalNdArray; center: Float64Array; weights: Float64Array; squared?: boolean }
  | { kind: 'scores'; data: Float64Array; width: number; squared?: boolean }
  | { kind: 'means'; data: Float64Array }
  | { kind: 'add'; left: InternalNdArray; right: InternalNdArray }
  | ScalarVector
  | NativeAffine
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
  if ('source' in matrix.backing) {
    matrix.backing = { data: wasmDense!.snapshot(matrix.backing.source, matrix.rows * matrix.width) };
  }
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
  if (state?.privateVector) {
    if (!supported.includes('float64')) dtypeFailure(operation, 'float64', supported);
    return;
  }
  if (state?.pending?.kind === 'projection' || state?.pending?.kind === 'scores' || state?.pending?.kind === 'columns' || state?.pending?.kind === 'means'
      || state?.pending?.kind === 'dense' || state?.pending?.kind === 'vector'
      || state?.pending?.kind === 'affine' || state?.pending?.kind === 'add') {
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
    throw new NdarxError('NDARX_E_DTYPE', `[NDARX_E_DTYPE] ${operation} requires matching floating dtypes. Received ${dtype} and ${readStableArrayMetadata(toInternal(right)).dtype}. Widen the Float32 operand with .astype('float64').`);
  }
  return dtype as 'float32' | 'float64';
};

const getArrayShape = (array: InternalNdArray | SupportedNdArray): readonly number[] =>
  readStableArrayMetadata(toInternal(array)).shape;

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

const requireCContiguous = (
  operation: string,
  array: InternalNdArray | SupportedNdArray,
): void => {
  if (!readStableArrayMetadata(toInternal(array)).isCContiguous) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${operation} supports C-contiguous input. Use ascontiguousarray(x) for a strided floating view.`,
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
      `[NDARX_E_VALUE] ${operation} requires contiguous arrays or transpose views. Use .copy() on the strided input [${metadata.shape}].`,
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
      `[NDARX_E_VALUE] ${operation} requires equal shapes. Received [${getArrayShape(left)}] and [${getArrayShape(right)}].`,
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
      `[NDARX_E_VALUE] ${operation} cannot broadcast [${leftShape}] and [${rightShape}] above rank 3. Use equal shapes.`,
    );
  }
  const output = new Array<number>(rank);
  for (let axis = 0; axis < rank; axis++) {
    const leftDimension = leftShape[axis - (rank - leftShape.length)] ?? 1;
    const rightDimension = rightShape[axis - (rank - rightShape.length)] ?? 1;
    if (leftDimension !== rightDimension && leftDimension !== 1 && rightDimension !== 1) {
      throw new NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} operand shapes cannot broadcast: [${leftShape}] and [${rightShape}]. Match trailing dimensions or use size 1 (axis ${axis}).`);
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

const snapshotIntegerIndices = (
  operation: string, indices: unknown, knownLength?: number, first?: unknown,
): number[] => {
  requireIntegerIndices(operation, indices);
  const length = knownLength ?? indices.length;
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
    const value = index === 0 && knownLength !== undefined ? first : indices[index];
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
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
    const state = stateByStableProxy.get(array);
    if (state?.privateVector) registerVector(state, array as SupportedNdArray);
    const internal = state?.array;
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
  flat: readonly (number | boolean)[],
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

function flatValues(array: InternalNdArray, bool: boolean): (number | boolean)[] {
  const values = invokeInternalMethod<number[] | Float64Array>(array, 'toF64Array');
  if (bool) return Array.from(values, Boolean);
  return Array.isArray(values) ? values : Array.from(values);
}

const stableTolist = (array: InternalNdArray): SupportedList<number | boolean> => {
  requireArrayDtype('tolist', array, SUPPORTED_DTYPES);
  requireRankAtMost('tolist', array, 3);
  const { shape, dtype } = readStableArrayMetadata(array);
  // A zero-size trailing axis can still require billions of empty JS lists.
  let slots = 0, prefix = 1;
  for (let i = 0; i < shape.length; i++) {
    prefix *= shape[i];
    // Budget references and the nested lists themselves, even when empty.
    slots += prefix * (i + 1 < shape.length ? 6 : 1);
    if (slots > MAX_JS_NUMBER_STAGING_ELEMENTS) throw new NdarxError('NDARX_E_VALUE', 'tolist nested output exceeds the JS staging limit');
  }
  // Coordinate tables can be large. Build the final rows from one compact
  // Int32 snapshot instead of widening and staging a second flat JS list.
  if (dtype === 'int32' && shape.length === 2 && readStableArrayMetadata(array).isCContiguous) {
    const [height, width] = shape;
    const values = invokeInternalMethod<Int32Array>(array, 'toI32TypedArray');
    // Keep the common [row, column] case packed. Large holey outer
    // arrays caused intermittent peak growth across repeated exports.
    if (width === 2) {
      const pairs: number[][] = [];
      for (let i = 0; i < values.length; i += 2) pairs.push([values[i], values[i + 1]]);
      return pairs;
    }
    const rows = new Array<number[]>(height);
    for (let i = 0, k = 0; i < height; ++i) {
      const row = new Array<number>(width);
      for (let j = 0; j < width; ++j) row[j] = values[k++];
      rows[i] = row;
    }
    return rows;
  }
  const flat = flatValues(array, dtype === 'bool');
  if (!shape.length) return flat[0];
  return shape.length === 1 ? flat : buildSupportedList(flat, shape, 0, 0) as SupportedList<number | boolean>;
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
  toJSON: 0,
  tolist: 0,
};

const requireMethodArity = (name: SupportedArrayMethod, args: unknown[]): void => {
  if (name === 'item' && args.length === 0) return;
  if (name === 'booleanMask') return requireCallArity('NdArray.booleanMask', args.length, 1, 2);
  const expected = SUPPORTED_METHOD_ARITY[name];
  if (args.length !== expected) {
    throw new NdarxError(
      'NDARX_E_TYPE',
      `[NDARX_E_TYPE] NdArray.${name} expects ${expected} argument${expected === 1 ? '' : 's'}; received ${args.length}`,
    );
  }
};

// Keep the list and paired forms distinct from basic slicing. Never pass
// user-controlled arrays or accessors directly into either backend.
function selectIndices(array: InternalNdArray, indices: unknown[]): SupportedNdArray {
  const op = 'NdArray.getItem';
  const { shape, dtype, isCContiguous, itemSize } = readStableArrayMetadata(array);
  const length = indices.length;
  if (!shape.length || !Number.isSafeInteger(length) || length < 0 || length > MAX_JS_NUMBER_STAGING_ELEMENTS) {
    throw new NdarxError('NDARX_E_INDEX', 'getItem needs a bounded index list and a nonscalar input');
  }
  const first = length && Object.hasOwn(indices, 0) ? indices[0] : undefined;
  if (!Array.isArray(first)) {
    checkedArrayByteSize([length, ...shape.slice(1)], itemSize, op);
    const rows = snapshotIntegerIndices(op, indices, length, first);
    return toSupported(invokeInternalMethod<InternalNdArray>(array, 'take', [rows, 0]));
  }
  if (shape.length !== 2 || length !== 2 || !Object.hasOwn(indices, 1)) {
    throw new NdarxError('NDARX_E_INDEX', 'Paired selection needs a matrix and [rows, columns]');
  }
  const rows = snapshotIntegerIndices(op, first);
  const cols = snapshotIntegerIndices(op, indices[1]);
  if (rows.length !== cols.length && rows.length !== 1 && cols.length !== 1) {
    throw new NdarxError('NDARX_E_INDEX', 'Paired indices must have equal lengths or one singleton');
  }
  const n = rows.length === 1 ? cols.length : rows.length;
  checkedArrayByteSize([n], itemSize, op);
  const position = (i: number, size: number) => {
    if (i < -size || i >= size) throw new NdarxError('NDARX_E_INDEX', `Index ${i} outside dimension of length ${size}`);
    return i < 0 ? size + i : i;
  };
  if (isCContiguous) {
    // Reuse an index snapshot. Reshape shares storage even for offset views.
    const linear = rows.length === n ? rows : cols;
    for (let i = 0; i < n; ++i) {
      linear[i] = position(rows[rows.length === 1 ? 0 : i], shape[0]) * shape[1]
        + position(cols[cols.length === 1 ? 0 : i], shape[1]);
    }
    const flat = invokeInternalMethod<InternalNdArray>(array, 'reshape', [[shape[0] * shape[1]]]);
    try {
      return toSupported(invokeInternalMethod<InternalNdArray>(flat, 'take', [linear, 0]));
    } finally {
      releasePrivateTemporary(flat);
    }
  }
  // Avoid flattening the whole source to read a few pixels from a view.
  const out = dtype === 'int32' ? new Int32Array(n)
    : dtype === 'float32' ? new Float32Array(n) : new Float64Array(n);
  const point = [0, 0];
  for (let i = 0; i < n; ++i) {
    point[0] = position(rows[rows.length === 1 ? 0 : i], shape[0]);
    point[1] = position(cols[cols.length === 1 ? 0 : i], shape[1]);
    out[i] = invokeInternalMethod<number>(array, 'item', [point]);
  }
  if (out instanceof Int32Array) return fromInt32Array(out, [n]);
  return out instanceof Float32Array ? fromFloat32Array(out, [n]) : fromFloat64Array(out, [n]);
}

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
      '[NDARX_E_TYPE] NdArray.getItem expects an integer, a slice string, an index list or paired coordinate lists',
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
      `[NDARX_E_INDEX] NdArray.getItem index ${JSON.stringify(index)} must use integers, slices or an ellipsis. Try ':,1'.`,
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
  scoped = false,
): unknown => invokeSupported(() => {
  requireMethodArity(name, args);

  switch (name) {
    case 'astype': {
      requireArrayDtype('NdArray.astype', array, CAST_DTYPES);
      requireCContiguous('NdArray.astype', array);
      if (args[0] === undefined) dtypeFailure('NdArray.astype', args[0], CAST_DTYPES);
      requireRequestedDtype('NdArray.astype', args[0], CAST_DTYPES, 'float64');
      const arrayDtype = readStableArrayMetadata(array).dtype;
      const narrowing = arrayDtype === 'float64' && args[0] === 'float32';
      if (!narrowing && RECORDED_CAST_TARGETS.get(arrayDtype) !== args[0]) {
        throw new NdarxError(
          'NDARX_E_DTYPE',
          `[NDARX_E_DTYPE] NdArray.astype does not support ${arrayDtype} -> ${String(args[0])}. Accepted target: ${arrayDtype === 'float64' ? 'int32 or float32' : RECORDED_CAST_TARGETS.get(arrayDtype)}.`,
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
      requireArrayDtype('NdArray.booleanMask', array, TYPED_ARRAY_DTYPES);
      requireArrayDtype('NdArray.booleanMask mask', args[0], BOOL_ONLY);
      const mask = toInternal(args[0]);
      requireCContiguous('NdArray.booleanMask mask', mask);
      requireRankAtMost('NdArray.booleanMask', array, 2);
      requireRankAtMost('NdArray.booleanMask mask', mask, 2);
      const shape = getArrayShape(array);
      const maskShape = getArrayShape(mask);
      if (hasRowMask && shape.length > 0 && maskShape.length === 1) {
        if (maskShape[0] !== shape[0]) {
          throw new NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] NdArray.booleanMask expects one boolean per row. Received [${maskShape}] for [${shape}].`);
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
      const result = invokeInternalMethod<InternalNdArray>(array, 'booleanMask', [mask]);
      // Large standalone results can outlive many batches before Wasm finalizers
      // run. Keep their owned vector in JS until a backend operation needs it.
      // Scopes already release temporaries deterministically.
      if (!scoped && wasmDense?.vector && wasmCopyInto && readStableArrayMetadata(array).dtype === 'float64') {
        const metadata = readStableArrayMetadata(result);
        if (metadata.nbytes < 256 * 1024) return toSupported(result, metadata);
        try {
          // Reuse the runtime's bounded output policy for medium vectors.
          const allocate = metadata.nbytes >= 512 * 1024 ? wasmDense.vector.privateBuffer : wasmMatrixOutput;
          const data = allocate ? allocate(metadata.size) : invokeInternalMethod<Float64Array>(result, 'toF64TypedArray');
          if (allocate) invokeInternalMethod(result, 'toF64TypedArrayInto', [data]);
          return pendingMatrix({ kind: 'vector', data, ops: '', scalars: [], filtered: true });
        } finally {
          releasePrivateTemporary(result);
        }
      }
      return toSupported(result);
    }
    case 'getItem': {
      requireArrayDtype('NdArray.getItem', array, TYPED_ARRAY_DTYPES);
      if (Array.isArray(args[0])) return selectIndices(array, args[0]);
      const { dtype, shape } = readStableArrayMetadata(array);
      const view = invokeInternalMethod<InternalNdArray>(array, 'getItem', [
        normalizeSupportedIndex(args[0], shape.length),
      ]);
      // Gather and Int32 export require contiguous indices. A top-k prefix
      // or offset range is already contiguous and keeps the shared storage.
      if (dtype !== 'int32' || readStableArrayMetadata(view).isCContiguous) return toSupported(view);
      try {
        return toSupported(invokeInternalMethod<InternalNdArray>(view, 'copy'));
      } finally {
        releasePrivateTemporary(view);
      }
    }
    case 'reshape': {
      requireArrayDtype('NdArray.reshape', array, FLOAT_DTYPES);
      requireCContiguous('NdArray.reshape', array);
      requireRankAtMost('NdArray.reshape input', array, 3);
      const shape = normalizeReshapeShape(args[0]);
      const { shape: source, size } = readStableArrayMetadata(array);
      const product = shape.reduce((n, axis) => axis === -1 ? n : n * axis, 1);
      if (shape.includes(-1) ? product === 0 || size % product !== 0 : size !== product) {
        throw new NdarxError('NDARX_E_RESHAPE',
          `cannot reshape [${source}] of size ${size} into [${shape}]. Keep the same element count or use one -1 with nonzero known dimensions.`);
      }
      return toSupported(invokeInternalMethod<InternalNdArray>(array, 'reshape', [shape]));
    }
    case 'copy':
    case 'flatten':
      requireArrayDtype(`NdArray.${name}`, array, FLOAT_DTYPES);
      return toSupported(invokeInternalMethod<InternalNdArray>(array, name, args));
    case 'take':
      if (!Array.isArray(args[0])) return gatherIndices(array, args[0] as IndexArray, args[1] as number, false);
      requireArrayDtype('NdArray.take', array, TYPED_ARRAY_DTYPES);
      args[0] = snapshotIntegerIndices('NdArray.take', args[0]);
      requireSafeIntegerAxis('NdArray.take', args[1]);
      return toSupported(invokeInternalMethod<InternalNdArray>(array, 'take', args));
    case 'tolist':
      return stableTolist(array);
    case 'item':
      requireArrayDtype('NdArray.item', array, SUPPORTED_DTYPES);
      if (args.length === 0) {
        const { shape, size } = readStableArrayMetadata(array);
        if (size !== 1) throw new NdarxError('NDARX_E_INDEX',
          `item() requires exactly one element. Received shape [${shape}]. Pass an index for each axis.`);
        return invokeInternalMethod(array, 'item', [shape.map(() => 0)]);
      }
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

// Preview and JSON admission must never evaluate a pending whole-frame
// operation just to determine its dimensions.
function displayShape(state: StableArrayState): readonly number[] {
  if (state.metadata) return state.metadata.shape;
  const p = state.pending;
  if (!p) return readStableArrayMetadata(state.array).shape;
  switch (p.kind) {
    case 'affine': case 'vector': case 'means': return [p.data.length];
    case 'columns': return getArrayShape(p.data);
    case 'projection': return [getArrayShape(p.data)[0], p.weights.length / p.center.length];
    case 'scores': return [p.data.length / p.width, p.width];
    case 'add': return getArrayShape(p.left);
    case 'dense': return [p.rows, p.width];
    case 'transpose': return [...displayShape(p.root)].reverse();
    case 'transposeCopy': return [p.source.width, p.source.rows];
    case 'view': case 'bytes': return p.shape;
    case 'product': return [p.rows, getArrayShape(p.weights)[1]];
  }
}

function serializeArray(state: StableArrayState, implicit: boolean, nullable = false) {
  const shape = displayShape(state);
  const size = checkedShapeProduct(shape, 'toJSON');
  if (size > 1048576 || (implicit && size > 4096)) {
    throw new NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] JSON export of [${shape}] is too large. Use ${size <= 1048576 ? 'explicit .toJSON() or ' : ''}a binary export or smaller slices.`);
  }
  const { dtype } = readStableArrayMetadata(state.array);
  const data: (number | boolean | null)[] = flatValues(state.array, dtype === 'bool');
  for (let i = 0; i < data.length; i++) {
    if (typeof data[i] === 'number' && !Number.isFinite(data[i])) {
      if (nullable) data[i] = null;
      else throw new NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] Nonfinite value at flat index ${i}. Use .toJSON({ nonFinite: 'null' }), clean with nanToNum or use binary export.`);
    }
  }
  return { dtype, shape: [...shape], data };
}

// Node resolves custom inspection through the proxy target. Keep the hook
// off the public prototype and share it across instances.
const inspectionPrototype = Object.freeze({
  [inspect.custom](this: object, depth: number, options: { maxArrayLength?: number | null }) {
    const state = stateByStableProxy.get(this);
    if (!state) return 'NdArray';
    const shape = displayShape(state);
    const p = state.pending;
    const dtype = p ? 'float64' : readStableArrayMetadata(state.array).dtype;
    const label = `NdArray<${dtype}> shape=[${shape.join(', ')}]`;
    if (depth < 0) return label;
    const size = checkedShapeProduct(shape, 'inspect');
    const count = Math.min(size, 8, options.maxArrayLength ?? 8);
    const preview: (number | boolean)[] = [];
    // Raw snapshots can be sampled directly. Never expand a deferred
    // product, expression or matrix for logging.
    for (let i = 0; i < count; i++) {
      let value: number;
      if (p?.kind === 'means' || (p?.kind === 'vector' && !p.ops)) value = p.data[i];
      else if (p?.kind === 'bytes') value = p.bytes[i];
      else if (p?.kind === 'scores' && !p.squared) value = p.data[i];
      else {
        const raw = !p ? state.array : p.kind === 'columns' && !p.center && !p.squared ? p.data : undefined;
        if (!raw) return label + ' (deferred)';
        let index = i;
        const indices = new Array<number>(shape.length);
        for (let j = shape.length - 1; j >= 0; j--) {
          indices[j] = index % shape[j];
          index = Math.floor(index / shape[j]);
        }
        value = invokeInternalMethod<number>(raw, 'item', [indices]);
      }
      preview.push(dtype === 'bool' ? Boolean(value) : value);
    }
    const values = preview.map(v => Object.is(v, -0) ? '-0' : String(v));
    if (size > preview.length) values.push(`… ${size - preview.length} more`);
    return label + ' [' + values.join(', ') + ']';
  },
});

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
      if (wasmDense || nativeAffine) {
        const state = stateByStableProxy.get(this as object);
        if (state?.pending?.kind === 'vector' || state?.pending?.kind === 'affine') {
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
      if (name === 'toJSON') {
        const state = stateByStableProxy.get(this as object);
        if (!state) throw new NdarxError('NDARX_E_TYPE', 'toJSON expects an ndarx array receiver');
        if (args.length === 1 && typeof args[0] !== 'string') {
          const options = snapshotOptions('toJSON', args[0] as {nonFinite?: string}, ['nonFinite']);
          if (options?.nonFinite !== 'null') throw new NdarxError('NDARX_E_VALUE', "Use .toJSON({ nonFinite: 'null' }) or .toJSON() for strict export.");
          return invokeSupported(() => serializeArray(state, false, true));
        }
        if (args.length !== 1) requireMethodArity(name, args);
        return invokeSupported(() => serializeArray(state, args.length === 1));
      }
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
  const target = Object.create(inspectionPrototype) as object;
  const handler: ProxyHandler<object> = {
    get(_target, property, receiver): unknown {
      if (state.privateVector) registerVector(state, proxy);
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
const pendingMatrix = (pending: PendingMatrix, metadata?: StableArrayMetadata): SupportedNdArray<'float64'> => {
  let raw: InternalNdArray | undefined;
  const state: StableArrayState = {
    pending, metadata,
    get array() {
      if (raw) return raw;
      const p = this.pending!;
      if (p.kind === 'add') raw = invokeStableBinaryKernel('add', p.left, p.right);
      else if (p.kind === 'means') raw = internalFromFloat64Array(p.data, [p.data.length]);
      else if (p.kind === 'projection') {
        // An observed intermediate still has its own ordinary storage.
        const values = nativeColumns
          ? nativeColumns.product(p.data, p.center, p.weights)
          : invokeInternalMethod<Float64Array>(p.data, 'sensorScores', [p.center, p.weights]);
        if (p.squared) for (let i = 0; i < values.length; i++) values[i] *= values[i];
        const width = p.weights.length / p.center.length;
        raw = internalFromFloat64Array(values, [values.length / width, width]);
      } else if (p.kind === 'scores') {
        const scores = internalFromFloat64Array(p.data, [p.data.length / p.width, p.width]);
        raw = p.squared ? invokeStableBinaryKernel('multiply', scores, scores) : scores;
      } else if (p.kind === 'columns') {
        // A retained expression must survive even a mutable experimental
        // view of its input. Never expose a shared private owner directly.
        if (p.center) {
          const center = internalFromFloat64Array(p.center, [p.width]);
          try {
            raw = invokeStableBinaryKernel('subtract', p.data, center);
          } finally {
            if (tier === 'wasm') releasePrivateTemporary(center);
          }
        } else if (p.squared) raw = invokeStableBinaryKernel('multiply', p.data, p.data);
        else raw = p.shared ? invokeInternalMethod<InternalNdArray>(p.data, 'copy') : p.data;
      } else if (p.kind === 'affine') {
        // Native consumers can use the ordinary subtraction kernels
        // without an intermediate trip through a JS buffer.
        if (p.ops.length <= 2) {
          let value = p.data.raw;
          for (const scalar of p.scalars) value = invokeStableScalarBinaryKernel('subtract', scalar, value, false);
          raw = value;
        } else {
          raw = internalFromFloat64Array(readNativeAffine(p), [p.data.length]);
        }
      } else if (p.kind === 'vector') {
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

/** Snapshot a typed view, preserving precision and respecting its offset. Bytes widen to Float64. */
/** Copy a numeric input. Typed views preserve float precision. JS numbers default to Float64.
 * @example array([[1, 2], [3, 4]], 'float32')
 */
export function array(data: Float32Array, shape?: readonly number[]): SupportedNdArray<'float32'>;
export function array(
  data: Float64Array | Uint8Array | Int8Array | Int16Array | Uint16Array | Uint32Array | Uint8ClampedArray,
  shape?: readonly number[],
): SupportedNdArray<'float64'>;
export function array(data: Int32Array, shape?: readonly number[]): SupportedNdArray<'int32'>;
export function array(data: SupportedArrayInput, dtype: 'float32'): SupportedNdArray<'float32'>;
export function array(data: readonly number[], shape: readonly number[], dtype: 'float32'): SupportedNdArray<'float32'>;
export function array(data: SupportedArrayInput, dtype?: 'float64'): SupportedNdArray<'float64'>;
export function array(
  data: readonly number[],
  shape: readonly number[],
  dtype?: 'float64',
): SupportedNdArray<'float64'>;
export function array(data: readonly number[], shape: readonly number[], dtype?: FloatDType): SupportedNdArray<FloatDType>;
export function array(
  data: unknown,
  shapeOrDtype?: readonly number[] | 'float64' | 'float32',
  dtype?: 'float64' | 'float32',
): SupportedNdArray {
  return invokeSupported(() => {
    requireCallArity('array', arguments.length, 1, 3);
    if (ArrayBuffer.isView(data)) {
      if (arguments.length > 2 || (shapeOrDtype !== undefined && !Array.isArray(shapeOrDtype))) {
        throw new NdarxError('NDARX_E_TYPE', 'array(typedView, shape?) preserves floating precision. Pass a shape array, then cast explicitly.');
      }
      const shape = shapeOrDtype ?? [intrinsicTypedArrayLength(data)];
      if (nodeTypes.isFloat32Array(data)) return fromFloat32Array(data, shape);
      if (nodeTypes.isFloat64Array(data)) return fromFloat64Array(data, shape);
      if (nodeTypes.isInt32Array(data)) return fromInt32Array(data, shape);
      if (nodeTypes.isUint8Array(data)) return fromUint8Array(data, shape);
      if (nodeTypes.isInt16Array(data)) return toSupported(integerImports.Int16Array(data, shape));
      if (nodeTypes.isUint16Array(data)) return toSupported(integerImports.Uint16Array(data, shape));
      if (nodeTypes.isInt8Array(data)) return toSupported(integerImports.Int8Array(data, shape));
      if (nodeTypes.isUint32Array(data)) return toSupported(integerImports.Uint32Array(data, shape));
      if (nodeTypes.isUint8ClampedArray(data)) return toSupported(integerImports.Uint8ClampedArray(data, shape));
      throw new NdarxError('NDARX_E_DTYPE', 'array expects Float32, Float64 or an integer typed array up to 32 bits');
    }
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
      FLOAT_DTYPES,
      'float64',
    );
    if (shapeOrDtype === 'float32' || dtype === 'float32') {
      return importSinglePrecision(snapshot, explicitShape);
    }
    const result = createInternalArray(
      snapshot,
      explicitShape ?? shapeOrDtype as 'float64' | 'float32' | undefined,
      dtype,
    );
    requireRankAtMost('array', result, explicitShape === undefined ? 2 : 3);
    return toSupported(result);
  });
}

// Consume the validated snapshot directly. Avoid a flattened JS number list
// and a Float64 backend allocation before conversion.
function importSinglePrecision(data: SupportedArrayInput, shape?: number[]) {
  if (typeof data === 'number') return fromFloat32Array(Float32Array.of(data), []);
  const first = data.length ? data[0] : undefined;
  const columns = Array.isArray(first) ? first.length : undefined;
  const dimensions = shape ?? (columns === undefined ? [data.length] : [data.length, columns]);
  const values = new Float32Array(checkedArrayByteSize(dimensions, 4, 'array'));
  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    if (columns === undefined && typeof row === 'number') values[i] = row;
    else if (columns !== undefined && typeof row !== 'number' && row.length === columns) {
      values.set(row, i * columns);
    } else throw new NdarxError('NDARX_E_VALUE', `array expects rectangular data. Check row ${i}.`);
  }
  return fromFloat32Array(values, dimensions);
}

export function arrayFromFlat(data: readonly number[], shape: readonly number[], dtype: 'float32'): SupportedNdArray<'float32'>;
export function arrayFromFlat(data: readonly number[], shape: readonly number[], dtype?: 'float64'): SupportedNdArray<'float64'>;
export function arrayFromFlat(data: readonly number[], shape: readonly number[], dtype?: FloatDType) {
  requireCallArity('arrayFromFlat', arguments.length, 2, 3);
  return array(data, shape, dtype);
}

export function zeros(shape: number | readonly number[]): SupportedNdArray<'float64'>;
export function zeros<DType extends SupportedConstructionDType>(
  shape: number | readonly number[],
  dtype: DType,
): SupportedNdArray<DType>;
export function zeros(
  shape: number | readonly number[],
  dtype?: SupportedConstructionDType,
): SupportedNdArray {
  return invokeSupported(() => {
    requireCallArity('zeros', arguments.length, 1, 2);
    const normalizedShape = normalizeShapeRankAtMost('zeros', typeof shape === 'number' ? [shape] : shape, 3);
    requireRequestedDtype('zeros', dtype, CONSTRUCTION_DTYPES, 'float64');
    return toSupported(internalZeros(normalizedShape, dtype));
  });
}

export function ones(shape: number | readonly number[]): SupportedNdArray<'float64'>;
export function ones<DType extends SupportedConstructionDType>(
  shape: number | readonly number[],
  dtype: DType,
): SupportedNdArray<DType>;
export function ones(
  shape: number | readonly number[],
  dtype?: SupportedConstructionDType,
): SupportedNdArray {
  return invokeSupported(() => {
    requireCallArity('ones', arguments.length, 1, 2);
    const normalizedShape = normalizeShapeRankAtMost('ones', typeof shape === 'number' ? [shape] : shape, 3);
    requireRequestedDtype('ones', dtype, CONSTRUCTION_DTYPES, 'float64');
    return toSupported(internalOnes(normalizedShape, dtype));
  });
}

export function full(
  shape: number | readonly number[],
  fillValue: number,
): SupportedNdArray<'float64'>;
export function full<DType extends SupportedConstructionDType>(
  shape: number | readonly number[],
  fillValue: number,
  dtype: DType,
): SupportedNdArray<DType>;
export function full(
  shape: number | readonly number[],
  fillValue: number,
  dtype?: SupportedConstructionDType,
): SupportedNdArray {
  return invokeSupported(() => {
    requireCallArity('full', arguments.length, 2, 3);
    const normalizedShape = normalizeShapeRankAtMost('full', typeof shape === 'number' ? [shape] : shape, 3);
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
        '[NDARX_E_VALUE] full supports finite fill values',
      );
    }
    if (outputDtype === 'bool' && fillValue !== 0 && fillValue !== 1) {
      throw new NdarxError(
        'NDARX_E_VALUE',
        '[NDARX_E_VALUE] full bool fill values must be 0 or 1',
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

/** Rectangular identity matrix. The default is square and Float64. */
export function eye(rows: number, columns?: number, k?: number): SupportedNdArray<'float64'>;
export function eye<D extends 'float32' | 'float64'>(rows: number, columns: number | undefined, k: number | undefined, dtype: D): SupportedNdArray<D>;
export function eye(rows: number, columns = rows, k = 0, dtype: 'float32' | 'float64' = 'float64'): SupportedNdArray {
  return invokeSupported(() => {
    requireCallArity('eye', arguments.length, 1, 4);
    if (!Number.isSafeInteger(k)) throw new NdarxError('NDARX_E_VALUE', 'eye expects a safe integer diagonal offset');
    requireRequestedDtype('eye', dtype, FLOAT_DTYPES, 'float64');
    const shape = [rows, columns];
    const size = checkedArrayByteSize(shape, dtype === 'float32' ? 4 : 8, 'eye');
    const data = dtype === 'float32' ? new Float32Array(size) : new Float64Array(size);
    for (let i = Math.max(0, -k); i < Math.min(rows, columns - k); i++) data[i * (columns + 1) + k] = 1;
    return data instanceof Float32Array ? fromFloat32Array(data, shape) : fromFloat64Array(data, shape);
  });
}

function like<D extends SupportedConstructionDType>(name: string, source: SupportedNdArray<D>, value: number): SupportedNdArray<D> {
  return invokeSupported(() => {
    const state = stateByStableProxy.get(source);
    if (!state) throw new NdarxError('NDARX_E_TYPE', name + ' expects an ndarx array');
    const dtype = state.pending ? 'float64' : readStableArrayMetadata(state.array).dtype;
    if (!CONSTRUCTION_DTYPES.includes(dtype as D)) dtypeFailure(name, dtype, CONSTRUCTION_DTYPES);
    return full(displayShape(state), value, dtype as D);
  });
}

export function zerosLike<D extends SupportedConstructionDType>(source: SupportedNdArray<D>): SupportedNdArray<D> {
  requireCallArity('zerosLike', arguments.length, 1);
  return like('zerosLike', source, 0);
}
export function onesLike<D extends SupportedConstructionDType>(source: SupportedNdArray<D>): SupportedNdArray<D> {
  requireCallArity('onesLike', arguments.length, 1);
  return like('onesLike', source, 1);
}
export function fullLike<D extends SupportedConstructionDType>(source: SupportedNdArray<D>, value: number): SupportedNdArray<D> {
  requireCallArity('fullLike', arguments.length, 2);
  return like('fullLike', source, value);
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

// A fresh vector has no other facade. Avoid a second WeakMap entry while
// the only consumers are interpolation and readback. Register identity
// before general operations or experimental interop see the owner.
function freshVector(raw: InternalNdArray, length: number): SupportedNdArray<'float64'> {
  if (!isTrustedNdArray(raw)) {
    throw new NdarxError('NDARX_E_INTERNAL', '[NDARX_E_INTERNAL] expected a trusted vector owner');
  }
  if (nativeAffine && nativeCopyInto && process.versions.node.startsWith('26.')
      && length >= 65536 && activeArenaDepth === 0) {
    // Only a fresh, unexposed owner may be captured. Once a branch has
    // captured it, detach the original facade before any backend operation
    // can expose its storage (including a borrowed prototype method).
    const state: StableArrayState = {
      privateVector: true, metadata: vectorMetadata(length), vectorOwner: { raw, shared: false },
      get array() {
        if (this.vectorOwner?.shared) raw = invokeInternalMethod<InternalNdArray>(raw, 'copy');
        this.vectorOwner = undefined;
        return raw;
      },
    };
    return makeFacade(state) as SupportedNdArray<'float64'>;
  }
  return makeFacade({ array: raw, privateVector: true, metadata: vectorMetadata(length) }) as SupportedNdArray<'float64'>;
}

function registerVector(state: StableArrayState, proxy: SupportedNdArray) {
  stableProxyByInternal.set(state.array, proxy);
  state.privateVector = false;
}

// Seed metadata only for known nonempty C-order Float64 owners.
function ownedMatrixMetadata(rows: number, columns: number): StableArrayMetadata | undefined {
  if (!rows || !columns) return undefined;
  const size = rows * columns;
  return Object.freeze({
    shape: Object.freeze([rows, columns]), strides: Object.freeze([columns, 1]),
    dtype: 'float64', ndim: 2, size, nbytes: size * 8, itemSize: 8,
    isView: false, isCContiguous: true, isFContiguous: rows === 1 || columns === 1,
  });
}

const sensorShape = (shape: readonly number[]) => sensorFusion && shape.length === 2
  && shape[1] === 4 && shape[0] >= 256 && shape[0] <= 16384;

function wrapFloat64Import(owned: InternalNdArray, dimensions: number[]) {
  if (dimensions.length === 1) return freshVector(owned, dimensions[0] || 0);
  if (tier === 'wasm' && sensorShape(dimensions)) {
    // Preserve known import metadata if an unrelated operation (e.g.
    // least squares) needs the eager owner instead of a projection.
    return pendingMatrix({ kind: 'columns', width: 4, data: owned }, ownedMatrixMetadata(dimensions[0], 4));
  }
  if (nativeColumns && dimensions.length === 2 && dimensions[0] >= 256
      && dimensions[1] > 0 && dimensions[1] <= 16 && dimensions[0] * dimensions[1] <= 65536) {
    return pendingMatrix({ kind: 'columns', width: dimensions[1], data: owned });
  }
  return toSupported<'float64'>(owned,
    dimensions.length === 2 ? ownedMatrixMetadata(dimensions[0], dimensions[1]) : undefined);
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
    return wrapFloat64Import(internalFromFloat64Array(data, dimensions), dimensions);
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
    const itemSize = requestedDtype === 'uint8' ? 1 : requestedDtype === 'float32' ? 4 : 8;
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

/** Independent C-order snapshot. Masks use one byte per value, 0 or 1.
 * @example const keep = toTypedArray(isfinite(readings))
 */
export function toTypedArray(array: SupportedNdArray<'bool'>): Uint8Array;
export function toTypedArray(array: SupportedNdArray<'int32'>): Int32Array;
export function toTypedArray(array: SupportedNdArray<'float64'>): Float64Array;
export function toTypedArray(array: SupportedNdArray<'float32'>): Float32Array;
export function toTypedArray(array: SupportedNdArray<'float32' | 'float64'>): Float32Array | Float64Array;
export function toTypedArray(array: SupportedNdArray<'float32' | 'float64' | 'int32'>): Float32Array | Float64Array | Int32Array;
export function toTypedArray(array: IndexInput): SupportedTypedArray;
export function toTypedArray(
  array: SupportedNdArray<'bool' | 'int32' | 'float32' | 'float64'>,
): SupportedTypedArray {
  return invokeSupported(() => {
    requireCallArity('toTypedArray', arguments.length, 1);
    requireArrayDtype('toTypedArray', array, EXPORT_DTYPES);
    const state = stateByStableProxy.get(array);
    if (state?.privateVector) return invokeInternalMethod<Float64Array>(state.vectorOwner?.raw ?? state.array, 'toF64TypedArray');
    const pending = state?.pending;
    if (pending?.kind === 'means') return new Float64Array(pending.data);
    if (pending?.kind === 'add') return invokeInternalMethod<Float64Array>(pending.left, 'addToF64', [pending.right]);
    if (state && pending?.kind === 'affine') {
      if (pending.ops.length <= 2) {
        // Read a short prefix once without creating native intermediates.
        // Bound scratch to 1 MiB and materialize on repeated reads.
        if (state.shortExported || pending.data.length > 131072 || typeof transferScratch !== 'function') {
          return invokeInternalMethod<Float64Array>(toInternal(array), 'toF64TypedArray');
        }
        // Both unpooled buffers are fully overwritten using the trusted
        // vector size. Neither aliases caller storage or a retained branch.
        const { raw, length } = pending.data;
        const scratch = Buffer.allocUnsafeSlow(length * 8).buffer;
        invokeInternalMethod(raw, 'copyF64Into', [scratch, 0]);
        const data = new Float64Array(scratch);
        const out = new Float64Array(Buffer.allocUnsafeSlow(length * 8).buffer);
        writeAffinePrefix({ kind: 'vector', data, ops: pending.ops, scalars: pending.scalars }, out, length);
        // Only the private copy can be detached. Early release reduced
        // paired-shift peaks but raised them for a single shift.
        if (pending.ops.length === 2) Reflect.apply(transferScratch, scratch, [0]);
        state.shortExported = true;
        return out;
      }
      return readNativeAffine(pending);
    }
    if (pending?.kind === 'vector') return pending.ops ? evaluateVector(pending) : wasmDense!.vector!.copy(pending.data);
    const internal = toInternal(array);
    const { dtype, size, nbytes } = readStableArrayMetadata(internal);
    // Repeated reads of a held result benefit from ordinary fixed buffers.
    if (dtype === 'float64' && wasmMatrixOutput && state?.firstBatchExport && nbytes >= 1024 * 1024) {
      const output = wasmMatrixOutput(size);
      invokeInternalMethod(internal, 'toF64TypedArrayInto', [output]);
      state.firstBatchExport = false;
      return output;
    }
    if (dtype === 'bool') {
      const bytes = invokeInternalMethod<Uint8ClampedArray>(internal, 'toUint8ClampedArray');
      return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length);
    }
    if (dtype === 'float32') return invokeInternalMethod<Float32Array>(internal, 'toF32TypedArray');
    if (dtype === 'int32') {
      requireCContiguous('toTypedArray', internal);
      return invokeInternalMethod<Int32Array>(internal, 'toI32TypedArray');
    }
    return invokeInternalMethod<Float64Array>(internal, 'toF64TypedArray');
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

export function toBuffer(array: SupportedNdArray<'float32' | 'float64'>): Buffer {
  return invokeSupported(() => {
    requireCallArity('toBuffer', arguments.length, 1);
    requireArrayDtype('toBuffer', array, FLOAT_DTYPES);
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

export interface ArgsortOptions { axis?: number | null; descending?: boolean }
type ScopedArgsortOptions = (ArgsortOptions & { column?: never }) | { column: number; axis?: never; descending?: boolean };
type RankDType = 'float32' | 'float64' | 'int32';
type IndexArray = SupportedNdArray<'int32'>;

/** Stable ordering along the last axis by default. Null flattens in C order. */
export function argsort(a: SupportedNdArray<RankDType>, options?: ArgsortOptions): IndexArray {
  return invokeSupported(() => {
    requireCallArity('argsort', arguments.length, 1, 2);
    const { axis = -1, descending = false } = snapshotOptions('argsort', options, ['axis', 'descending']) ?? {};
    requireArrayDtype('argsort', a, TYPED_ARRAY_DTYPES);
    if (typeof descending !== 'boolean') throw new NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] descending must be boolean');
    const rank = getArrayShape(a).length;
    if (axis !== null) {
      requireSafeIntegerAxis('argsort', axis);
      if (axis < -Math.max(rank, 1) || axis >= Math.max(rank, 1)) {
        throw new NdarxError('NDARX_E_AXIS', '[NDARX_E_AXIS] argsort axis out of bounds');
      }
    }
    return toSupported<'int32'>(invokeInternalMethod<InternalNdArray>(toInternal(a), 'stableArgsort',
      [rank ? axis : null, descending]));
  });
}

function gatherIndices(array: InternalNdArray, indices: IndexArray, axis: number, along: boolean) {
  const name = along ? 'takeAlongAxis' : 'take';
  requireSafeIntegerAxis(name, axis);
  requireArrayDtype(name, array, TYPED_ARRAY_DTYPES);
  requireArrayDtype(name, indices, ['int32']);
  const shape = [...getArrayShape(array)], dims = getArrayShape(indices);
  const ax = axis < 0 ? axis + shape.length : axis;
  if (ax < 0 || ax >= shape.length) throw new NdarxError('NDARX_E_AXIS', '[NDARX_E_AXIS] gather axis out of bounds');
  if (along ? dims.length !== shape.length || dims.some((d, i) => i !== ax && d !== shape[i]) : dims.length !== 1) {
    throw new NdarxError('NDARX_E_VALUE', along
      ? '[NDARX_E_VALUE] takeAlongAxis requires matching non-selected dimensions'
      : '[NDARX_E_VALUE] take expects a vector of indices');
  }
  shape[ax] = dims[along ? ax : 0];
  checkedArrayByteSize(shape, readStableArrayMetadata(array).dtype === 'float64' ? 8 : 4, name);
  return toSupported<RankDType>(invokeInternalMethod<InternalNdArray>(array, 'gatherIndices', [toInternal(indices), ax, along]));
}

/** Select a separate set of positions for each lane along the given axis. */
export function takeAlongAxis<D extends RankDType>(a: SupportedNdArray<D>, indices: IndexArray, axis: number): SupportedNdArray<D> {
  return invokeSupported(() => {
    requireCallArity('takeAlongAxis', arguments.length, 3);
    requireArrayDtype('takeAlongAxis', a, TYPED_ARRAY_DTYPES);
    return gatherIndices(toInternal(a), indices, axis, true) as SupportedNdArray<D>;
  });
}

export function take<D extends RankDType>(array: SupportedNdArray<D>, indices: IndexArray, axis: number): SupportedNdArray<D>;
export function take<D extends RankDType>(array: SupportedNdArray<D>, indices: readonly number[], axis: number): SupportedNdArray<D>;
export function take(array: SupportedNdArray, indices: readonly number[] | IndexArray, axis: number): SupportedNdArray {
  return invokeSupported(() => {
    requireCallArity('take', arguments.length, 3);
    if (!Array.isArray(indices)) {
      requireArrayDtype('take', array, TYPED_ARRAY_DTYPES);
      return gatherIndices(toInternal(array), indices as IndexArray, axis, false);
    }
    requireArrayDtype('take', array, TYPED_ARRAY_DTYPES);
    const normalizedIndices = snapshotIntegerIndices('take', indices);
    requireSafeIntegerAxis('take', axis);
    return toSupported<RankDType>(invokeInternalMethod<InternalNdArray>(
      toInternal(array),
      'take',
      [normalizedIndices, axis],
    ));
  });
}

type FloatDType = 'float32' | 'float64';

function shapeAxes(op: string, value: number | readonly number[], rank: number, insert = false) {
  const input = typeof value === 'number' ? [value] : value;
  if (!Array.isArray(input)) throw new NdarxError('NDARX_E_AXIS', `${op} expects an axis or axis list`);
  const count = input.length;
  const bound = insert ? rank + count : rank;
  if (!Number.isSafeInteger(count) || count < 0 || count > bound || bound > MAX_ARRAY_RANK) {
    throw new NdarxError('NDARX_E_AXIS', `${op} received too many axes for rank ${rank}`);
  }
  const axes: number[] = [];
  for (let i = 0; i < count; i++) {
    const x = Object.hasOwn(input, i) ? input[i] : undefined;
    requireSafeIntegerAxis(op, x);
    const axis = x < 0 ? bound + x : x;
    if (axis < 0 || axis >= bound || axes.includes(axis)) {
      throw new NdarxError('NDARX_E_AXIS', `${op} needs distinct axes in [-${bound}, ${bound - 1}]. Received ${x}.`);
    }
    axes.push(axis);
  }
  return axes;
}

/** Share storage and permute axes. Omit axes to reverse them.
 * @example transpose(frames, [0, 2, 1])
 */
export function transpose<D extends FloatDType>(a: SupportedNdArray<D>, axes?: readonly number[]): SupportedNdArray<D> {
  return invokeSupported(() => {
    requireCallArity('transpose', arguments.length, 1, 2);
    requireArrayDtype('transpose', a, FLOAT_DTYPES);
    const rank = getArrayShape(a).length;
    if (axes !== undefined && !Array.isArray(axes)) throw new NdarxError('NDARX_E_AXIS', 'transpose expects an axis list');
    const order = axes === undefined ? Array.from({ length: rank }, (_, i) => rank - 1 - i) : shapeAxes('transpose', axes, rank);
    if (order.length !== rank) throw new NdarxError('NDARX_E_AXIS', `transpose needs all ${rank} axes exactly once`);
    return toSupported<D>(invokeInternalMethod<InternalNdArray>(toInternal(a), 'transposeAxes', [order]));
  });
}

/** Swap two axes without copying data. @example swapaxes(frames, -1, -2) */
export function swapaxes<D extends FloatDType>(a: SupportedNdArray<D>, first: number, second: number): SupportedNdArray<D> {
  return invokeSupported(() => {
    requireCallArity('swapaxes', arguments.length, 3);
    requireArrayDtype('swapaxes', a, FLOAT_DTYPES);
    const order = getArrayShape(a).map((_, i) => i);
    requireSafeIntegerAxis('swapaxes', first);
    requireSafeIntegerAxis('swapaxes', second);
    const [i] = shapeAxes('swapaxes', first, order.length);
    const [j] = shapeAxes('swapaxes', second, order.length);
    [order[i], order[j]] = [j, i];
    return toSupported<D>(invokeInternalMethod<InternalNdArray>(toInternal(a), 'transposeAxes', [order]));
  });
}

// Basic indexing retains strides and offsets even on a reversed or broadcast view.
function singletonView<D extends FloatDType>(a: SupportedNdArray<D>, spec: string[]) {
  return toSupported<D>(invokeInternalMethod<InternalNdArray>(toInternal(a), 'getItem', [spec.join(',') || '...']));
}

/** Remove only singleton axes. @example squeeze(batch, 0) */
export function squeeze<D extends FloatDType>(a: SupportedNdArray<D>, axis?: number | readonly number[]): SupportedNdArray<D> {
  return invokeSupported(() => {
    requireCallArity('squeeze', arguments.length, 1, 2);
    requireArrayDtype('squeeze', a, FLOAT_DTYPES);
    const shape = getArrayShape(a);
    const axes = axis === undefined ? undefined : shapeAxes('squeeze', axis, shape.length);
    return singletonView(a, shape.map((size, i) => {
      if (axes ? !axes.includes(i) : size !== 1) return ':';
      if (size !== 1) throw new NdarxError('NDARX_E_VALUE', `squeeze needs size 1 at axis ${i}. Received [${shape}].`);
      return '0';
    }));
  });
}

/** Insert singleton dimensions at the specified output positions.
 * @example expandDims(weights, 1) // column vector
 */
export function expandDims<D extends FloatDType>(a: SupportedNdArray<D>, axis: number | readonly number[]): SupportedNdArray<D> {
  return invokeSupported(() => {
    requireCallArity('expandDims', arguments.length, 2);
    requireArrayDtype('expandDims', a, FLOAT_DTYPES);
    const rank = getArrayShape(a).length;
    const axes = shapeAxes('expandDims', axis, rank, true);
    return singletonView(a, Array.from({length: rank + axes.length}, (_, i) => axes.includes(i) ? 'newaxis' : ':'));
  });
}

/** Stable independent result. NaNs come last in both directions.
 * @example sort(scores, { descending: true, axis: -1 })
 */
export function sort<D extends RankDType>(a: SupportedNdArray<D>, options?: ArgsortOptions): SupportedNdArray<D> {
  return invokeSupported(() => {
    requireCallArity('sort', arguments.length, 1, 2);
    const opts = snapshotOptions('sort', options, ['axis', 'descending']) as ArgsortOptions | undefined;
    const order = argsort(a, opts);
    const source = toInternal(a);
    let flat: InternalNdArray | undefined;
    try {
      if (opts?.axis === null || !getArrayShape(a).length) {
        flat = invokeInternalMethod<InternalNdArray>(source, 'reshape', [[readStableArrayMetadata(source).size]]);
        return gatherIndices(flat, order, 0, false) as SupportedNdArray<D>;
      }
      return gatherIndices(source, order, opts?.axis ?? -1, true) as SupportedNdArray<D>;
    } finally {
      if (tier === 'wasm') {
        if (flat) releasePrivateTemporary(flat);
        releasePrivateTemporary(toInternal(order));
      }
    }
  });
}

type IndexInput = SupportedNdArray<RankDType | 'bool'>;
interface IndexVector extends IndexArray { tolist(): number[] }
interface CoordinateTable extends IndexArray { tolist(): number[][] }
function coordinates(a: IndexInput, mode: 'nonzero' | 'flatnonzero' | 'argwhere') {
  requireArrayDtype(mode, a, EXPORT_DTYPES);
  const shape = getArrayShape(a);
  const rank = shape.length;
  if (!rank && mode === 'nonzero') throw new NdarxError('NDARX_E_VALUE', 'Use flatnonzero for a scalar input.');
  const values = toTypedArray(a);
  let count = 0;
  for (let i = 0; i < values.length; i++) if (values[i] !== 0) count++;
  const width = mode === 'flatnonzero' ? 1 : rank;
  checkedArrayByteSize([count, width], 4, mode);
  const data = new Int32Array(count * width);
  let row = 0;
  for (let i = 0; i < values.length; i++) {
    if (values[i] === 0) continue;
    if (mode === 'flatnonzero') data[row] = i;
    else {
      let rest = i;
      for (let d = rank - 1; d >= 0; d--) {
        data[mode === 'argwhere' ? row * rank + d : d * count + row] = rest % shape[d];
        rest = Math.floor(rest / shape[d]);
      }
    }
    row++;
  }
  if (mode === 'nonzero') return shape.map((_, d) => fromInt32Array(data.subarray(d * count, (d + 1) * count), [count]));
  return fromInt32Array(data, mode === 'flatnonzero' ? [count] : [count, rank]);
}

/** Return Int32 positions in logical C order. @example take(ids, flatnonzero(keep), 0) */
export function flatnonzero(a: IndexInput): IndexVector {
  requireCallArity('flatnonzero', arguments.length, 1);
  return invokeSupported(() => coordinates(a, 'flatnonzero') as IndexVector);
}

/** Return one Int32 vector per axis. @example const [rows, cols] = nonzero(mask) */
export function nonzero(a: IndexInput): IndexVector[] {
  requireCallArity('nonzero', arguments.length, 1);
  return invokeSupported(() => coordinates(a, 'nonzero') as IndexVector[]);
}

/** Return one coordinate row per match. @example argwhere(isnan(table)).tolist() */
export function argwhere(a: IndexInput): CoordinateTable {
  requireCallArity('argwhere', arguments.length, 1);
  return invokeSupported(() => coordinates(a, 'argwhere') as CoordinateTable);
}

export function broadcastTo<DType extends 'float32' | 'float64'>(
  array: SupportedNdArray<DType>,
  shape: readonly number[],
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
    if (nativeAffine && typeof right === 'number' && operation !== 'power') {
      const state = stateByStableProxy.get(left);
      const p = state?.pending;
      if ((p?.kind === 'vector' || p?.kind === 'affine') && '--*++'[p.ops.length] === scalarOps[operation]) {
        return pendingMatrix({ ...p, ops: p.ops + scalarOps[operation],
          scalars: [...p.scalars, right] });
      }
      if (operation === 'subtract' && state?.privateVector && state.metadata && state.metadata.size >= 65536) {
        if (state.vectorOwner) {
          state.vectorOwner.shared = true;
          const data = { raw: state.vectorOwner.raw, length: state.metadata.size };
          return pendingMatrix({ kind: 'affine', data, ops: '-', scalars: [right] });
        }
        // Freeze the values now so later writes through the input or a
        // materialized intermediate cannot affect another branch.
        const data = invokeInternalMethod<Float64Array>(state.array, 'toF64TypedArray');
        return pendingMatrix({ kind: 'vector', data, ops: '-', scalars: [right] });
      }
    }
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
  if ((nativeColumns || sensorFusion) && (operation === 'subtract' || (operation === 'multiply' && left === right))) {
    const p = stateByStableProxy.get(left)?.pending;
    if ((p?.kind === 'projection' || p?.kind === 'scores') && !p.squared && operation === 'multiply') {
      return pendingMatrix({ ...p, squared: true });
    }
    if (p?.kind === 'columns' && !p.center && !p.squared) {
      if (operation === 'multiply') {
        p.shared = true;
        return pendingMatrix({ ...p, squared: true });
      }
      const means = stateByStableProxy.get(right)?.pending;
      if (means?.kind === 'means' && means.data.length === p.width) {
        p.shared = true;
        return pendingMatrix({ ...p, center: means.data });
      }
    }
  }
  if (wasmDense && (operation === 'subtract' || operation === 'divide')) {
    const matrix = stateByStableProxy.get(left)?.pending;
    if (matrix?.kind === 'dense' && !matrix.scale && (operation === 'divide' || !matrix.center)
        && matrix.width <= 8192 && stateByStableProxy.has(right)) {
      const row = toInternal(right);
      const meta = readStableArrayMetadata(row);
      if (meta.dtype === 'float64' && meta.ndim === 1 && meta.size === matrix.width) {
        const values = wasmDense.snapshotRow(row, matrix.rows, matrix.width);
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
  // Multiplication and row centering produce fresh contiguous owners.
  // Only immutable metadata can be shared, never the operand or its storage.
  if ((operation === 'multiply' || operation === 'subtract') && dtype === 'float64') {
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
    const pending = stateByStableProxy.get(array)?.pending;
    const vector = pending?.kind === 'vector' || pending?.kind === 'affine' ? pending : undefined;
    const size = vector ? vector.data.length : readStableArrayMetadata(toInternal(array)).size;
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
    if (vector) {
      const view = new Float64Array(buffer, offset, size);
      if (vector.kind === 'affine') {
        readNativeAffine(vector, view);
        return output;
      }
      if (nativeAffine) {
        writeAffinePrefix(vector, view);
        return output;
      }
      const into = wasmDense!.vector!.into;
      if (!vector.ops) setFloat64.call(view, vector.data);
      else if (vector.ops === '--*++') writeAffine(vector, view);
      else if (into) into(vector.data, vector.ops, new Float64Array(vector.scalars), view);
      else setFloat64.call(view, evaluateVector(vector));
      return output;
    }
    const source = toInternal(array);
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
export const log2 = makeUnaryUfunc('log2', kernelLog2);
export const log10 = makeUnaryUfunc('log10', kernelLog10);
export const log1p = makeUnaryUfunc('log1p', kernelLog1p);
export const expm1 = makeUnaryUfunc('expm1', kernelExpm1);
export const sin = makeUnaryUfunc('sin', kernelSin);
export const cos = makeUnaryUfunc('cos', kernelCos);
export const tan = makeUnaryUfunc('tan', kernelTan);
export const floor = makeUnaryUfunc('floor', kernelFloor);
export const ceil = makeUnaryUfunc('ceil', kernelCeil);
export const trunc = makeUnaryUfunc('trunc', kernelTrunc);
export const round = makeUnaryUfunc('round', kernelRound);

/** Return an independent result of the input dtype. Pass null for an open end. */
export function clip<D extends 'float32' | 'float64'>(
  array: SupportedNdArray<D>, min: number | null, max: number | null,
): SupportedNdArray<D> {
  return invokeSupported(() => {
    requireCallArity('clip', arguments.length, 3);
    requireArrayDtype('clip', array, FLOAT_DTYPES);
    if ((min !== null && typeof min !== 'number') || (max !== null && typeof max !== 'number')) {
      throw new NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] clip bounds must be numbers or null');
    }
    if ((min === null && max === null) || Number.isNaN(min) || Number.isNaN(max)) {
      throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] clip needs at least one bound and rejects NaN bounds');
    }
    const input = toInternal(array);
    if (readStableArrayMetadata(input).dtype === 'float32') {
      if (min !== null) min = Math.fround(min);
      if (max !== null) max = Math.fround(max);
    }
    const result = invokeInternalMethod<InternalNdArray>(input, 'clip', [min, max]);
    // Clip always owns a fresh C-order result. Reuse immutable metadata only
    // for an input that already has the canonical output layout.
    const meta = stateByStableProxy.get(array)?.metadata;
    const canonical = meta && !meta.isView && meta.size > 0 && meta.isCContiguous
      && ((meta.ndim === 1 && meta.strides[0] === 1)
        || (meta.ndim === 2 && meta.strides[0] === meta.shape[1] && meta.strides[1] === 1));
    return toSupported<D>(result, canonical ? meta : undefined);
  });
}

type ComparisonArgs<A> = [left: A, right: A | number] | [left: number, right: A];
type FloatingComparisonArgs = ComparisonArgs<SupportedNdArray<'float32'>> | ComparisonArgs<SupportedNdArray<'float64'>>;
type PublicComparison = (...args: FloatingComparisonArgs) => SupportedNdArray<'bool'>;

const makeComparison = (name: StableBinaryKernel): PublicComparison => (...args) => invokeSupported(() => {
  requireCallArity(name, args.length, 2);
  const [left, right] = args;
  if (typeof left === 'number' || typeof right === 'number') {
    const array = typeof left === 'number' ? right : left;
    requireArrayDtype(name, array, FLOAT_DTYPES);
    const raw = toInternal(array);
    const value = typeof left === 'number' ? left : right as number;
    return toSupported<'bool'>(compareWithScalar(name, raw, value, typeof left === 'number',
      readStableArrayMetadata(raw).dtype));
  }
  requireSameFloatDtype(name, left, right);
  requireRecordedBinaryShapes(name, left, right, 1);
  return toSupported<'bool'>(invokeStableBinaryKernel(name, toInternal(left), toInternal(right)));
});

type BoolMask = SupportedNdArray<'bool'>;
type Choice<D extends 'float32' | 'float64'> = SupportedNdArray<D> | number;

export interface CloseOptions { rtol?: number; atol?: number; equalNan?: boolean }
type CloseArgs = [...FloatingComparisonArgs, options?: CloseOptions];

function compareClose(name: 'isclose' | 'allclose', args: CloseArgs): BoolMask | boolean {
  return invokeSupported(() => {
    requireCallArity(name, args.length, 2, 3);
    const [a, b, options] = args;
    const opts = snapshotOptions(name, options, ['rtol', 'atol', 'equalNan']);
    const { rtol = 1e-5, atol = 1e-8, equalNan = false } = opts ?? {};
    if (typeof rtol !== 'number' || typeof atol !== 'number' || typeof equalNan !== 'boolean') {
      throw new NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] expected numeric rtol and atol and boolean equalNan');
    }
    if (!Number.isFinite(rtol) || !Number.isFinite(atol) || rtol < 0 || atol < 0) {
      throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] tolerances must be finite and nonnegative');
    }
    let dtype: string;
    if (typeof a !== 'number' && typeof b !== 'number') {
      dtype = requireSameFloatDtype(name, a, b);
      requireRecordedBinaryShapes(name, a, b, 1);
    } else {
      const array = typeof a === 'number' ? b : a;
      requireArrayDtype(name, array, FLOAT_DTYPES);
      dtype = readStableArrayMetadata(toInternal(array)).dtype;
    }
    const result = invokeClose(name, typeof a === 'number' ? a : toInternal(a),
      typeof b === 'number' ? b : toInternal(b), dtype, rtol, atol, equalNan);
    return typeof result === 'boolean' ? result : toSupported<'bool'>(result);
  });
}

/** Elementwise comparisons relative to the second operand. */
export function isclose(...args: CloseArgs): BoolMask {
  return compareClose('isclose', args) as BoolMask;
}

/** Short-circuit at the first mismatch without creating a mask. */
export function allclose(...args: CloseArgs): boolean {
  return compareClose('allclose', args) as boolean;
}

export function isnan(a: SupportedNdArray<'float32' | 'float64'>): BoolMask {
  return invokeSupported(() => {
    requireCallArity('isnan', arguments.length, 1);
    requireArrayDtype('isnan', a, FLOAT_DTYPES);
    // IEEE NaNs alone compare unequal to themselves.
    const raw = toInternal(a);
    return toSupported<'bool'>(invokeStableBinaryKernel('notEqual', raw, raw));
  });
}

function infinityTest(name: string, sign: -1 | 0 | 1) {
  return function (a: SupportedNdArray<'float32' | 'float64'>): BoolMask {
    return invokeSupported(() => {
      requireCallArity(name, arguments.length, 1);
      requireArrayDtype(name, a, FLOAT_DTYPES);
      return toSupported<'bool'>(invokeInfinityMask(toInternal(a), sign));
    });
  };
}

export const isinf = infinityTest('isinf', 0);
export const isposinf = infinityTest('isposinf', 1);
export const isneginf = infinityTest('isneginf', -1);

export interface NanToNumOptions { nan?: number; posinf?: number; neginf?: number }

function finiteReplacements(single: boolean, options?: NanToNumOptions) {
  const limit = single ? 3.4028234663852886e38 : Number.MAX_VALUE;
  const { nan = 0, posinf = limit, neginf = -limit } =
    snapshotOptions('nanToNum', options, ['nan', 'posinf', 'neginf']) ?? {};
  if (typeof nan !== 'number' || typeof posinf !== 'number' || typeof neginf !== 'number') {
    throw new NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] nanToNum replacements must be numbers');
  }
  const finite = (v: number) => Number.isFinite(single ? Math.fround(v) : v);
  if (!finite(nan) || !finite(posinf) || !finite(neginf)) {
    throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] nanToNum replacements must be finite in the input dtype');
  }
  return { nan, posinf, neginf };
}

/** Repair complete rows and count faults in the original interleaved samples. */
export function nanToNumWithCounts<T extends Float32Array | Float64Array>(
  data: T, width: number, options?: NanToNumOptions,
  out?: T extends Float32Array ? Float32Array : Float64Array,
) {
  requireCallArity('nanToNumWithCounts', arguments.length, 2, 4);
  if (!Number.isSafeInteger(width) || width < 1) throw new RangeError('expected a positive column count');
  const single = intrinsicTypedArrayName(data) === 'Float32Array';
  // Option getters can detach or resize the input. Finish them before validating the view.
  const { nan, posinf, neginf } = finiteReplacements(single, options);
  const length = intrinsicTypedArrayLength(data);
  if (length % width) throw new RangeError('expected complete sample rows');
  const shape = [length / width, width];
  const x = single ? float32ReadView(data as Float32Array, shape)
    : float64ReadView(data as Float64Array, shape);
  let values: Float32Array | Float64Array;
  if (out === undefined) {
    values = single ? new Float32Array(length) : new Float64Array(length);
  } else {
    const buffer = intrinsicTypedArrayBuffer(out);
    if (isSharedArrayBuffer(buffer) || buffer === intrinsicTypedArrayBuffer(data)) {
      throw new TypeError('expected separate, non-shared output storage');
    }
    // The read-view helpers validate type, length, offset and attachment.
    // For a non-shared destination the resulting view aliases the supplied storage.
    values = single ? float32ReadView(out as Float32Array, shape) : float64ReadView(out as Float64Array, shape);
  }
  let nanCount = 0, posinfCount = 0, neginfCount = 0, infiniteRows = 0;
  let nextRow = 0;
  for (let i = 0; i < length; i++) {
    const v = x[i];
    if (Number.isFinite(v)) {
      values[i] = v;
    } else if (Number.isNaN(v)) {
      nanCount++;
      values[i] = nan;
    } else {
      // Only compute a row boundary at the first infinity in an affected row.
      if (i >= nextRow) {
        infiniteRows++;
        nextRow = i - (i % width) + width;
      }
      if (v > 0) {
        posinfCount++;
        values[i] = posinf;
      } else {
        neginfCount++;
        values[i] = neginf;
      }
    }
  }
  return {
    values: (out ?? values) as T extends Float32Array ? Float32Array : Float64Array,
    nanCount, posinfCount, neginfCount, infiniteRows,
  };
}

export function nanToNum<D extends 'float32' | 'float64'>(
  a: SupportedNdArray<D>, options?: NanToNumOptions,
): SupportedNdArray<D> {
  return invokeSupported(() => {
    requireCallArity('nanToNum', arguments.length, 1, 2);
    requireArrayDtype('nanToNum', a, FLOAT_DTYPES);
    const input = toInternal(a);
    const single = readStableArrayMetadata(input).dtype === 'float32';
    const { nan, posinf, neginf } = finiteReplacements(single, options);
    return toSupported<D>(invokeNanToNum(input, nan, posinf, neginf));
  });
}

export function isfinite(a: SupportedNdArray<'float32' | 'float64'>): BoolMask {
  return invokeSupported(() => {
    requireCallArity('isfinite', arguments.length, 1);
    requireArrayDtype('isfinite', a, FLOAT_DTYPES);
    return toSupported<'bool'>(invokeMask('isfinite', toInternal(a)));
  });
}

// For nonempty boolean arrays, maximum and minimum are existential
// and universal quantification. Resolve empty identities before min/max.
function reduceMask(name: 'any' | 'all' | 'countNonzero', mask: BoolMask, arity: number) {
  return invokeSupported(() => {
    requireCallArity(name, arity, 1);
    requireArrayDtype(name, mask, BOOL_ONLY);
    const a = toInternal(mask);
    if (name === 'countNonzero') return invokeInternalMethod<number>(a, 'sumAll');
    if (readStableArrayMetadata(a).size === 0) return Number(name === 'all');
    return invokeInternalMethod<number>(a, name === 'any' ? 'maxAll' : 'minAll');
  });
}

type MaskReduction<M, S, R> = {
  (mask: M): S;
  (mask: M, options: AxisReduceOptions): R;
};

function reduceMaskAxis(name: 'any' | 'all' | 'countNonzero', mask: BoolMask, options: unknown) {
  return invokeSupported(() => {
    requireArrayDtype(name, mask, BOOL_ONLY);
    const opts = snapshotOptions(name, options, ['axis', 'keepdims']);
    const requested = opts?.axis;
    requireSafeIntegerAxis(name, requested);
    const keep = opts?.keepdims;
    if (keep !== undefined && typeof keep !== 'boolean') {
      throw new NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] ${name} keepdims must be boolean`);
    }
    const a = toInternal(mask);
    const shape = [...readStableArrayMetadata(a).shape];
    const axis = requested < 0 ? requested + shape.length : requested;
    if (axis < 0 || axis >= shape.length) {
      throw new NdarxError('NDARX_E_AXIS', `[NDARX_E_AXIS] ${name} axis out of bounds`);
    }
    const [length] = shape.splice(axis, 1, ...(keep ? [1] : []));
    const count = name === 'countNonzero';
    checkedArrayByteSize(shape, count ? 4 : 1, name);
    if (!length || shape.includes(0)) {
      return toSupported<'bool' | 'int32'>(internalFull(shape, Number(name === 'all'), count ? 'int32' : 'bool'));
    }
    if (!count) {
      return toSupported<'bool'>(invokeInternalMethod<InternalNdArray>(a, name === 'any' ? 'maxAxis' : 'minAxis', [axis, keep ?? false]));
    }
    // A nonempty mask fits the public 1 GiB limit, so every count fits Int32.
    const sums = invokeInternalMethod<InternalNdArray>(a, 'sumAxis', [axis, keep ?? false]);
    try {
      return toSupported<'int32'>(invokeInternalMethod<InternalNdArray>(sums, 'astype', ['int32']));
    } finally {
      if (tier === 'wasm') releasePrivateTemporary(sums);
    }
  });
}

export function any(mask: BoolMask): boolean;
export function any(mask: BoolMask, options: AxisReduceOptions): BoolMask;
export function any(mask: BoolMask, options?: AxisReduceOptions) {
  if (arguments.length === 2) return reduceMaskAxis('any', mask, options);
  return reduceMask('any', mask, arguments.length) !== 0;
}

export function all(mask: BoolMask): boolean;
export function all(mask: BoolMask, options: AxisReduceOptions): BoolMask;
export function all(mask: BoolMask, options?: AxisReduceOptions) {
  if (arguments.length === 2) return reduceMaskAxis('all', mask, options);
  return reduceMask('all', mask, arguments.length) !== 0;
}

export function countNonzero(mask: BoolMask): number;
export function countNonzero(mask: BoolMask, options: AxisReduceOptions): IndexArray;
export function countNonzero(mask: BoolMask, options?: AxisReduceOptions) {
  if (arguments.length === 2) return reduceMaskAxis('countNonzero', mask, options);
  return reduceMask('countNonzero', mask, arguments.length);
}

export function logicalNot(a: BoolMask): BoolMask {
  return invokeSupported(() => {
    requireCallArity('logicalNot', arguments.length, 1);
    requireArrayDtype('logicalNot', a, BOOL_ONLY);
    return toSupported<'bool'>(invokeMask('logicalNot', toInternal(a)));
  });
}

const logical = (name: 'logicalAnd' | 'logicalOr') => (...args: [BoolMask, BoolMask]): BoolMask =>
  invokeSupported(() => {
    requireCallArity(name, args.length, 2);
    const [a, b] = args;
    requireArrayDtype(name, a, BOOL_ONLY);
    requireArrayDtype(name, b, BOOL_ONLY);
    requireRecordedBinaryShapes(name, a, b, 1);
    return toSupported<'bool'>(invokeStableBinaryKernel(name, toInternal(a), toInternal(b)));
  });

export const logicalAnd = logical('logicalAnd');
export const logicalOr = logical('logicalOr');

export function where(condition: BoolMask, x: Choice<'float64'>, y: Choice<'float64'>): SupportedNdArray<'float64'>;
export function where(condition: BoolMask, x: SupportedNdArray<'float32'>, y: Choice<'float32'>): SupportedNdArray<'float32'>;
export function where(condition: BoolMask, x: number, y: SupportedNdArray<'float32'>): SupportedNdArray<'float32'>;
export function where(condition: BoolMask, x: Choice<'float32' | 'float64'>, y: Choice<'float32' | 'float64'>) {
  return invokeSupported(() => {
    requireCallArity('where', arguments.length, 3);
    requireArrayDtype('where', condition, BOOL_ONLY);
    const shape = [...getArrayShape(condition)];
    let dtype: 'float32' | 'float64' | undefined;
    const operand = (value: typeof x) => {
      if (typeof value === 'number') return value;
      requireArrayDtype('where', value, FLOAT_DTYPES);
      const current = readStableArrayMetadata(toInternal(value)).dtype === 'float32' ? 'float32' : 'float64';
      if (dtype && current !== dtype) {
        throw new NdarxError('NDARX_E_DTYPE', '[NDARX_E_DTYPE] where requires matching floating dtypes. Widen the Float32 operand with .astype("float64").');
      }
      dtype = current;
      const dims = getArrayShape(value);
      while (shape.length < dims.length) shape.unshift(1);
      for (let i = 0; i < dims.length; i++) {
        const j = shape.length - dims.length + i;
        if (shape[j] === 1) shape[j] = dims[i];
        else if (dims[i] !== 1 && dims[i] !== shape[j]) {
          throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] where shapes cannot broadcast');
        }
      }
      return toInternal(value);
    };
    const left = operand(x), right = operand(y);
    checkedArrayByteSize(shape, dtype === 'float32' ? 4 : 8, 'where broadcast output');
    return toSupported<'float32' | 'float64'>(invokeWhere(toInternal(condition), left, right, dtype ?? 'float64'));
  });
}

export const equal = makeComparison('equal');
export const notEqual = makeComparison('notEqual');
export const less = makeComparison('less');
export const lessEqual = makeComparison('lessEqual');
export const greater = makeComparison('greater');
export const greaterEqual = makeComparison('greaterEqual');

const REDUCTION_BACKEND_METHODS = {
  norm: { all: 'normAll', axis: 'normAxis' },
  rms: { all: 'rmsAll', axis: 'rmsAxis' },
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

// Collapse selected axes into a single domain. Reducing one axis at a
// time would average unequally sized NaN groups and lose within-group
// variance. Adjacent axes on C-order input need only a reshape view.
function groupedReduction(
  name: ReductionName | 'std' | 'variance' | 'nanstd' | 'nanvar',
  source: InternalNdArray,
  axes: readonly number[],
  keepdims: boolean,
  method: StableBackendMethod,
  ddof?: number,
): SupportedNdArray {
  const { shape, itemSize } = readStableArrayMetadata(source);
  const count = axes.length;
  if (!Number.isSafeInteger(count) || count < 1 || count > shape.length) {
    throw new NdarxError('NDARX_E_AXIS', `${name} requires 1 to ${shape.length} distinct axes for shape [${shape}]`);
  }
  const selected = new Set<number>();
  for (let i = 0; i < count; ++i) {
    const value = Object.hasOwn(axes, i) ? axes[i] : undefined;
    requireSafeIntegerAxis(name, value);
    const axis = value < 0 ? value + shape.length : value;
    if (axis < 0 || axis >= shape.length || selected.has(axis)) {
      throw new NdarxError('NDARX_E_AXIS', `${name} needs distinct in-range axes. Received ${value} for shape [${shape}].`);
    }
    selected.add(axis);
  }
  const ordered = [...selected].sort((x, y) => x - y);
  const first = ordered[0];
  const length = checkedShapeProduct(ordered.map(i => shape[i]), name);
  if (!length && ['min', 'max', 'nanmin', 'nanmax'].includes(name)) {
    throw new NdarxError('NDARX_E_VALUE', `${name} cannot reduce an empty array`);
  }
  const remaining = shape.map((_, i) => i).filter(i => !selected.has(i));
  const collapsed = remaining.map(i => shape[i]);
  checkedArrayByteSize(collapsed, itemSize, name);
  collapsed.splice(first, 0, length);
  checkedArrayByteSize(collapsed, itemSize, name);
  const temporary: InternalNdArray[] = [];
  try {
    let input = source;
    if (count > 1) {
      if (ordered[count - 1] - first + 1 !== count) {
        remaining.splice(first, 0, ...ordered);
        input = invokeInternalMethod<InternalNdArray>(source, 'transposeAxes', [remaining]);
        temporary.push(input);
      }
      // The private reshape kernel packs non-contiguous views in logical order.
      input = invokeInternalMethod<InternalNdArray>(input, 'reshape', [collapsed]);
      temporary.push(input);
    }
    const args = ddof === undefined ? [first, false] : [first, ddof, false];
    if (name === 'nanstd' || name === 'nanvar') args.push(name === 'nanstd');
    const reduced = invokeInternalMethod<InternalNdArray>(input, method, args);
    if (!keepdims) return toSupported(reduced);
    temporary.push(reduced);
    const output = shape.map((n, i) => selected.has(i) ? 1 : n);
    return toSupported(invokeInternalMethod<InternalNdArray>(reduced, 'reshape', [output]));
  } finally {
    if (tier === 'wasm') for (const raw of temporary) releasePrivateTemporary(raw);
  }
}

const reduction = (
  name: ReductionName,
  array: SupportedNdArray,
  options?: ReduceOptions,
): number | SupportedNdArray => invokeSupported(() => {
  requireArrayDtype(name, array, FLOAT_DTYPES);
  const normalizedOptions = snapshotOptions(
    name,
    options,
    ['axis', 'keepdims', 'ddof'],
  ) as ReduceOptions | undefined;
  if ((normalizedOptions as { ddof?: unknown } | undefined)?.ddof !== undefined) {
    throw new NdarxError(
      'NDARX_E_VALUE',
      `[NDARX_E_VALUE] ${name} does not support ddof`,
    );
  }
  const axis = normalizedOptions?.axis;
  if (axis !== undefined && !Array.isArray(axis) && !Number.isSafeInteger(axis)) {
    throw new NdarxError(
      'NDARX_E_AXIS',
      `[NDARX_E_AXIS] ${name} expects a safe-integer axis or a nonempty list of distinct axes`,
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
      `[NDARX_E_VALUE] ${name} does not support this keepdims option`,
    );
  }
  if (axis !== undefined && typeof axis !== 'number') {
    return groupedReduction(name, toInternal(array), axis, keepdims ?? false, REDUCTION_BACKEND_METHODS[name].axis);
  }
  const matrix = stateByStableProxy.get(array)?.pending;
  if (matrix?.kind === 'projection' && matrix.squared && name === 'mean' && !keepdims
      && (normalizedOptions?.axis === 0 || normalizedOptions?.axis === -2)) {
    const data = matrix.center.length === 4 && matrix.weights.length === 8
      ? invokeInternalMethod<Float64Array>(matrix.data, 'sensorEnergy', [matrix.center, matrix.weights])
      : nativeColumns!.energy!(matrix.data, matrix.center, matrix.weights);
    return pendingMatrix({ kind: 'means', data });
  }
  if ((matrix?.kind === 'scores' || (matrix?.kind === 'columns' && !matrix.center)) && name === 'mean' && !keepdims
      && (normalizedOptions?.axis === 0 || normalizedOptions?.axis === -2)) {
    const data = matrix.kind === 'scores'
      ? nativeColumns!.scoreMeans(matrix.data, matrix.width, !!matrix.squared)
      : nativeColumns ? nativeColumns.means(matrix.data, !!matrix.squared)
        : invokeInternalMethod<Float64Array>(matrix.data, 'sensorMeans', [!!matrix.squared]);
    return pendingMatrix({ kind: 'means', data });
  }
  if (matrix?.kind === 'dense' && name === 'mean'
      && (normalizedOptions?.axis === 0 || normalizedOptions?.axis === -2)) {
    return toSupported(denseStatistic(matrix, name, 0, keepdims ?? false));
  }
  // A scalar reduction consumes a nonempty filtered vector without retaining
  // a second full-sized allocation until the next Wasm finalizer pass.
  if (matrix?.kind === 'vector' && matrix.filtered && !matrix.ops && normalizedOptions?.axis === undefined) {
    const raw = internalFromFloat64Array(matrix.data, [matrix.data.length]);
    try {
      return invokeInternalMethod<number>(raw, REDUCTION_BACKEND_METHODS[name].all);
    } finally {
      releasePrivateTemporary(raw);
    }
  }
  const reductionShape = getArrayShape(array);
  const reductionAxis = axis;
  const normalizedReductionAxis = reductionAxis === undefined
    ? undefined
    : reductionAxis < 0
      ? reductionAxis + reductionShape.length
      : reductionAxis;
  if (normalizedReductionAxis !== undefined
      && (normalizedReductionAxis < 0 || normalizedReductionAxis >= reductionShape.length)) {
    const hint = reductionShape.length ? `Choose an axis from -${reductionShape.length} to ${reductionShape.length - 1}.` : 'Omit axis for scalar input.';
    throw new NdarxError('NDARX_E_AXIS', `${name} axis ${reductionAxis} is out of bounds for shape [${reductionShape}]. ${hint}`);
  }
  const reducesEmptyDomain = reductionAxis === undefined
    ? readStableArrayMetadata(toInternal(array)).size === 0
    : normalizedReductionAxis !== undefined
      && normalizedReductionAxis >= 0
      && normalizedReductionAxis < reductionShape.length
      && reductionShape[normalizedReductionAxis] === 0;
  if ((name === 'min' || name === 'max' || name === 'nanmin' || name === 'nanmax' || name === 'argmin' || name === 'argmax')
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
  if (name === 'argmin' || name === 'argmax') {
    // A nonempty floating array fits the public byte limit, so every
    // position fits the Int32 index arrays consumed by takeAlongAxis.
    try {
      return toSupported<'int32'>(invokeInternalMethod<InternalNdArray>(result, 'astype', ['int32']));
    } finally {
      if (tier === 'wasm') releasePrivateTemporary(result);
    }
  }
  if (name === 'mean' && !keepdims && normalizedReductionAxis === 0
      && reductionShape.length === 2 && readStableArrayMetadata(internal).dtype === 'float64') {
    return toSupported(result, vectorMetadata(reductionShape[1]));
  }
  return toSupported(result);
});

type PublicReduction = {
  (array: SupportedNdArray<'float32' | 'float64'>): number;
  (array: SupportedNdArray<'float32' | 'float64'>, options: ScalarReduceOptions): number;
  <DType extends 'float32' | 'float64'>(array: SupportedNdArray<DType>, options: AxisReduceOptions | GroupedAxes): SupportedNdArray<DType>;
  <DType extends 'float32' | 'float64'>(array: SupportedNdArray<DType>, options: ReduceOptions): number | SupportedNdArray<DType>;
};

const makeReduction = (name: ReductionName): PublicReduction =>
  ((...args: unknown[]) => {
    requireCallArity(name, args.length, 1, 2);
    return reduction(
      name,
      args[0] as SupportedNdArray,
      args[1] as ReduceOptions | undefined,
    );
  }) as PublicReduction;

type IndexReduction<A, I> = {
  (array: A): number;
  (array: A, options: AxisReduceOptions): I;
};

function makeIndexReduction(name: 'argmin' | 'argmax'): IndexReduction<SupportedNdArray<'float32' | 'float64'>, IndexArray> {
  return function (array: SupportedNdArray, options?: AxisReduceOptions) {
    requireCallArity(name, arguments.length, 1, 2);
    const opts = snapshotOptions(name, options, ['axis', 'keepdims']);
    if (arguments.length === 2) requireSafeIntegerAxis(name, opts?.axis);
    return reduction(name, array, opts as AxisReduceOptions | undefined);
  } as IndexReduction<SupportedNdArray<'float32' | 'float64'>, IndexArray>;
}

type RawVector = Float32Array | Float64Array;
type Magnitude = PublicReduction & ((data: RawVector) => number);

// Pairwise blocks bound rounding drift on long recordings. Keep the
// common path division-free and never materialize a vector of squares.
function squareSum(x: RawVector, start: number, end: number, scale: number): number {
  if (end - start > 128) {
    const middle = start + ((end - start) >>> 1);
    return squareSum(x, start, middle, scale) + squareSum(x, middle, end, scale);
  }
  let a = 0, b = 0, c = 0, d = 0;
  let i = start;
  if (scale === 1) {
    for (; i + 3 < end; i += 4) {
      const p = x[i], q = x[i + 1], r = x[i + 2], s = x[i + 3];
      a += p * p;
      b += q * q;
      c += r * r;
      d += s * s;
    }
  }
  for (; i < end; i++) {
    const v = x[i] / scale;
    a += v * v;
  }
  return (a + b) + (c + d);
}

function rawMagnitude(x: RawVector, meanSquare: boolean): number {
  const n = x.length;
  if (!n) return meanSquare ? NaN : 0;
  const divisor = meanSquare ? n : 1;
  const sum = squareSum(x, 0, n, 1);
  if (Number.isNaN(sum) || (Number.isFinite(sum) && sum >= n * 2 ** -1022)) {
    return Math.sqrt(sum / divisor);
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(x[i]));
  if (!peak || !Number.isFinite(peak)) return peak;
  return peak * Math.sqrt(squareSum(x, 0, n, peak) / divisor);
}

function makeMagnitude(name: 'norm' | 'rms'): Magnitude {
  return (function (data: RawVector | SupportedNdArray, options?: ReduceOptions) {
    if (ArrayBuffer.isView(data)) {
      requireCallArity(name, arguments.length, 1);
      const single = intrinsicTypedArrayName(data) === 'Float32Array';
      const shape = [intrinsicTypedArrayLength(data)];
      const view = single ? float32ReadView(data as Float32Array, shape)
        : float64ReadView(data as Float64Array, shape);
      const result = rawMagnitude(view, name === 'rms');
      return single ? Math.fround(result) : result;
    }
    requireCallArity(name, arguments.length, 1, 2);
    return reduction(name, data as SupportedNdArray, options);
  }) as Magnitude;
}

/** Euclidean length. Keep the reduced axis for row-wise division.
 * @example norm(x, { axis: 1, keepdims: true })
 */
export const norm = makeMagnitude('norm');
/** Root mean square with scaled recovery at extreme magnitudes. */
export const rms = makeMagnitude('rms');

export interface DiffOptions { axis?: number; n?: number }
export interface CumsumOptions { axis?: number | null }

/** Adjacent differences along the last axis by default. Order zero returns a itself. */
export function diff<D extends 'float32' | 'float64'>(a: SupportedNdArray<D>, options?: DiffOptions): SupportedNdArray<D> {
  return invokeSupported(() => {
    requireCallArity('diff', arguments.length, 1, 2);
    const { n = 1, axis = -1 } = snapshotOptions('diff', options, ['n', 'axis']) ?? {};
    requireArrayDtype('diff', a, FLOAT_DTYPES);
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) {
      throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] diff order must be a nonnegative safe integer');
    }
    requireSafeIntegerAxis('diff', axis);
    if (n === 0) return a;
    const shape = getArrayShape(a);
    const ax = axis < 0 ? axis + shape.length : axis;
    if (ax < 0 || ax >= shape.length) {
      throw new NdarxError('NDARX_E_AXIS', '[NDARX_E_AXIS] diff needs a valid axis on a nonscalar array');
    }
    // An exhausted axis is empty regardless of how far the order exceeds
    // its length. Bound the order before crossing the Wasm usize boundary.
    const order = Math.min(n, Math.max(1, shape[ax]));
    return toSupported<D>(invokeInternalMethod<InternalNdArray>(toInternal(a), 'diff', [ax, order]));
  });
}

/** Sequential prefix sums in the input dtype. Omit axis to flatten in C order. */
export function cumsum<D extends 'float32' | 'float64'>(a: SupportedNdArray<D>, options?: CumsumOptions): SupportedNdArray<D> {
  return invokeSupported(() => {
    requireCallArity('cumsum', arguments.length, 1, 2);
    const axis = snapshotOptions('cumsum', options, ['axis'])?.axis;
    requireArrayDtype('cumsum', a, FLOAT_DTYPES);
    if (axis !== undefined && axis !== null) {
      requireSafeIntegerAxis('cumsum', axis);
      const rank = getArrayShape(a).length;
      if (axis < -Math.max(rank, 1) || axis >= Math.max(rank, 1)) {
        throw new NdarxError('NDARX_E_AXIS', '[NDARX_E_AXIS] cumsum axis out of bounds');
      }
      if (rank) return toSupported<D>(invokeInternalMethod<InternalNdArray>(toInternal(a), 'cumsum', [axis]));
    }
    return toSupported<D>(invokeInternalMethod<InternalNdArray>(toInternal(a), 'cumsum'));
  });
}

/** Sum over one or several dimensions. Use keepdims when normalizing.
 * @example sum(frames, { axis: [0, 1] })
 */
export const sum = makeReduction('sum');
/** Omit axis for a number. Keep reduced dimensions to broadcast back over rows.
 * @example subtract(x, mean(x, { axis: 1, keepdims: true }))
 */
export const mean = makeReduction('mean');

const typedOffset = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Float64Array.prototype), 'byteOffset')!.get!;
/** Linear interpolation on a strictly increasing finite grid, with constant endpoints. */
export function interp(x: Float64Array, xp: Float64Array, fp: Float64Array, destination?: Float64Array): Float64Array;
export function interp(
  x: SupportedNdArray<'float64'>, xp: SupportedNdArray<'float64'>, fp: SupportedNdArray<'float64'>,
): SupportedNdArray<'float64'>;
export function interp(
  x: SupportedNdArray<'float64'> | Float64Array,
  xp: SupportedNdArray<'float64'> | Float64Array,
  fp: SupportedNdArray<'float64'> | Float64Array,
  destination?: Float64Array,
) {
  requireCallArity('interp', arguments.length, 3, 4);
  const packet = ArrayBuffer.isView(x) && ArrayBuffer.isView(xp) && ArrayBuffer.isView(fp);
  if (!packet) requireCallArity('interp', arguments.length, 3);
  return invokeSupported(() => {
    if (packet) {
      return interpolatePacket(x, xp, fp, destination);
    }
    requireArrayDtype('interp', x, FLOAT64_ONLY);
    requireArrayDtype('interp', xp, FLOAT64_ONLY);
    requireArrayDtype('interp', fp, FLOAT64_ONLY);
    const read = (v: object) => stateByStableProxy.get(v)?.array ?? toInternal(v);
    const shape = stateByStableProxy.get(x)?.metadata?.shape ?? getArrayShape(x);
    const raw = interpolateArrays(read(x), read(xp), read(fp));
    return shape.length === 1 ? freshVector(raw, shape[0]) : toSupported<'float64'>(raw);
  });
}

/** Snapshot both clocks. Each channel owns its result unless a destination is supplied. */
export function prepareInterp(x: Float64Array, xp: Float64Array): (fp: Float64Array, destination?: Float64Array) => Float64Array {
  requireCallArity('prepareInterp', arguments.length, 2);
  const evaluate = invokeSupported(() => preparePacketGrid(x, xp));
  return function resample(fp: Float64Array, destination?: Float64Array) {
    requireCallArity('resample', arguments.length, 1, 2);
    return invokeSupported(() => evaluate(fp, destination));
  };
}

type PercentileResult = SupportedNdArray<'float64'>;
type PercentileInput = PercentileResult | Float64Array;
type Levels = number | readonly number[];

const medianLevels = [50];
function snapshotLevels(q: Levels, fraction = false): number[] {
  const source = Array.isArray(q) ? q : [q];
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
    if (!(level >= 0 && level <= (fraction ? 1 : 100))) {
      throw new NdarxError('NDARX_E_VALUE', fraction
        ? '[NDARX_E_VALUE] quantile levels must be in [0, 1]. For percentages use percentile.'
        : '[NDARX_E_VALUE] percentile levels must be in [0, 100]');
    }
    levels[i] = level;
  }
  return levels;
}

function orderStatistic(name: 'median' | 'percentile' | 'nanmedian' | 'nanpercentile' | 'quantile' | 'nanquantile', a: PercentileInput, q: Levels, options?: BasicReduceOptions) {
  return invokeSupported(() => {
    const opts = snapshotOptions(name, options, ['axis', 'keepdims']);
    const vector = ArrayBuffer.isView(a);
    if (!vector) {
      requireArrayDtype(name, a, FLOAT64_ONLY);
      requireCContiguous(name, a);
    }
    const shape = vector ? undefined : getArrayShape(a);
    const rank = shape?.length ?? 1;
    let axis = -1;
    if (opts?.axis !== undefined) {
      const requested = opts?.axis;
      requireSafeIntegerAxis(name, requested);
      axis = requested < 0 ? requested + rank : requested;
      if (axis < 0 || axis >= rank) {
        throw new NdarxError('NDARX_E_AXIS', '[NDARX_E_AXIS] reduction axis out of bounds');
      }
    }
    if (opts?.keepdims !== undefined && (axis < 0 || typeof opts.keepdims !== 'boolean')) {
      throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] keepdims requires an axis and a boolean');
    }
    const list = Array.isArray(q);
    const fraction = name === 'quantile' || name === 'nanquantile';
    const levels = q === 50 && !fraction ? medianLevels : snapshotLevels(q, fraction);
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
    const raw = invokeStablePercentile(input, levels, axis, opts?.keepdims === true, list,
      name === 'nanmedian' || name === 'nanpercentile' || name === 'nanquantile', fraction);
    if (!list && axis < 0) {
      try {
        return invokeInternalMethod<number>(raw, 'item', [[]]);
      } finally {
        if (tier === 'wasm') releasePrivateTemporary(raw);
      }
    }
    // The surviving dimension and optional leading level dimension
    // fully describe these fresh owners. Skip the Wasm metadata call.
    if (tier === 'wasm' && !opts?.keepdims && shape?.length === 2 && axis >= 0) {
      const size = shape[1 - axis];
      if (size > 0) return toSupported<'float64'>(raw,
        list ? ownedMatrixMetadata(levels.length, size) : vectorMetadata(size));
    }
    return toSupported<'float64'>(raw);
  });
}

export function median(a: PercentileInput, options?: ScalarReduceOptions): number;
export function median(a: PercentileInput, options: AxisReduceOptions): PercentileResult;
export function median(a: PercentileInput, options?: BasicReduceOptions): number | PercentileResult;
export function median(a: PercentileInput, options?: BasicReduceOptions) {
  requireCallArity('median', arguments.length, 1, 2);
  return orderStatistic('median', a, 50, options);
}

export function percentile(a: PercentileInput, q: number, options?: ScalarReduceOptions): number;
export function percentile(a: PercentileInput, q: readonly number[], options?: BasicReduceOptions): PercentileResult;
export function percentile(a: PercentileInput, q: Levels, options: AxisReduceOptions): PercentileResult;
export function percentile(a: PercentileInput, q: Levels, options?: BasicReduceOptions): number | PercentileResult;
export function percentile(a: PercentileInput, q: Levels, options?: BasicReduceOptions) {
  requireCallArity('percentile', arguments.length, 2, 3);
  return orderStatistic('percentile', a, q, options);
}

export function nanmedian(a: PercentileInput, options?: ScalarReduceOptions): number;
export function nanmedian(a: PercentileInput, options: AxisReduceOptions): PercentileResult;
export function nanmedian(a: PercentileInput, options?: BasicReduceOptions): number | PercentileResult;
export function nanmedian(a: PercentileInput, options?: BasicReduceOptions) {
  requireCallArity('nanmedian', arguments.length, 1, 2);
  return orderStatistic('nanmedian', a, 50, options);
}

export function nanpercentile(a: PercentileInput, q: number, options?: ScalarReduceOptions): number;
export function nanpercentile(a: PercentileInput, q: readonly number[], options?: BasicReduceOptions): PercentileResult;
export function nanpercentile(a: PercentileInput, q: Levels, options: AxisReduceOptions): PercentileResult;
export function nanpercentile(a: PercentileInput, q: Levels, options?: BasicReduceOptions): number | PercentileResult;
export function nanpercentile(a: PercentileInput, q: Levels, options?: BasicReduceOptions) {
  requireCallArity('nanpercentile', arguments.length, 2, 3);
  return orderStatistic('nanpercentile', a, q, options);
}

/** Linear quantiles using fractions in [0, 1].
 * @example quantile(samples, [0.5, 0.99], { axis: 0 })
 */
export function quantile(a: PercentileInput, q: number, options?: ScalarReduceOptions): number;
export function quantile(a: PercentileInput, q: readonly number[], options?: BasicReduceOptions): PercentileResult;
export function quantile(a: PercentileInput, q: Levels, options: AxisReduceOptions): PercentileResult;
export function quantile(a: PercentileInput, q: Levels, options?: BasicReduceOptions): number | PercentileResult;
export function quantile(a: PercentileInput, q: Levels, options?: BasicReduceOptions) {
  requireCallArity('quantile', arguments.length, 2, 3);
  return orderStatistic('quantile', a, q, options);
}

/** Linear quantiles using fractions in [0, 1], ignoring NaNs.
 * @example nanquantile(samples, [0.5, 0.99], { axis: 0 })
 */
export function nanquantile(a: PercentileInput, q: number, options?: ScalarReduceOptions): number;
export function nanquantile(a: PercentileInput, q: readonly number[], options?: BasicReduceOptions): PercentileResult;
export function nanquantile(a: PercentileInput, q: Levels, options: AxisReduceOptions): PercentileResult;
export function nanquantile(a: PercentileInput, q: Levels, options?: BasicReduceOptions): number | PercentileResult;
export function nanquantile(a: PercentileInput, q: Levels, options?: BasicReduceOptions) {
  requireCallArity('nanquantile', arguments.length, 2, 3);
  return orderStatistic('nanquantile', a, q, options);
}

export const min = makeReduction('min');
export const max = makeReduction('max');
export const prod = makeReduction('prod');
export const argmin = makeIndexReduction('argmin');
export const argmax = makeIndexReduction('argmax');
export const nansum = makeReduction('nansum');
/** Ignore missing values. An all-missing slice gives NaN.
 * @example nanmean(table, { axis: 0 }).toJSON({ nonFinite: 'null' })
 */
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
  name: 'variance' | 'std' | 'nanvar' | 'nanstd',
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
    if (normalizedOptions?.axis !== undefined && !Array.isArray(normalizedOptions.axis)
        && !Number.isSafeInteger(normalizedOptions.axis)) {
      throw new NdarxError(
        'NDARX_E_AXIS',
        `[NDARX_E_AXIS] ${name} expects a safe-integer axis or a nonempty list of distinct axes`,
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
    if (Array.isArray(normalizedOptions?.axis)) {
      return groupedReduction(name, toInternal(array), normalizedOptions.axis, keepdims ?? false, methods.axis, ddof);
    }
    if (name === 'nanvar' || name === 'nanstd') {
      const internal = toInternal(array);
      const root = name === 'nanstd';
      return normalizedOptions?.axis === undefined
        ? invokeInternalMethod<number>(internal, methods.all, [ddof, root])
        : toSupported(invokeInternalMethod<InternalNdArray>(internal, methods.axis,
          [normalizedOptions.axis, ddof, keepdims ?? false, root]));
    }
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

const nanSpreadMethods = { all: 'nanSpreadAll', axis: 'nanSpreadAxis' } as const;
export const nanvar = makeStatistic('nanvar', nanSpreadMethods);
export const nanstd = makeStatistic('nanstd', nanSpreadMethods);
export const variance = makeStatistic('variance', { all: 'varAll', axis: 'varAxis' });
/** Population deviation by default. Pass ddof: 1 for sample spread.
 * @example std(train, { axis: 0, keepdims: true })
 */
export const std = makeStatistic('std', { all: 'stdAll', axis: 'stdAxis' });

type JoinDtype = 'float32' | 'float64';
type SupportedArrayList<D extends JoinDtype = JoinDtype> = readonly SupportedNdArray<D>[];

const snapshotArrayList = (
  operation: string,
  arrays: unknown,
): SupportedArrayList => {
  if (!Array.isArray(arrays)) {
    throw new NdarxError(
      'NDARX_E_TYPE',
      `[NDARX_E_TYPE] ${operation} expects an array of floating-point arrays`,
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
  const snapshot = new Array<SupportedNdArray<JoinDtype>>(length);
  for (let index = 0; index < length; index += 1) {
    if (!Object.hasOwn(arrays, index)) {
      throw new NdarxError(
        'NDARX_E_TYPE',
        `[NDARX_E_TYPE] ${operation} expects a dense array of floating-point arrays`,
      );
    }
    snapshot[index] = arrays[index] as SupportedNdArray<JoinDtype>;
  }
  return snapshot;
};

const requireJoinInputs = (
  operation: string,
  arrays: SupportedArrayList,
  minimumRank: number,
  maximumRank: number,
): readonly (readonly number[])[] => {
  let firstDtype: string;
  return arrays.map((array, index) => {
    requireArrayDtype(operation, array, FLOAT_DTYPES);
    const { shape, dtype } = readStableArrayMetadata(toInternal(array));
    if (index === 0) firstDtype = dtype;
    else if (dtype !== firstDtype) {
      throw new NdarxError('NDARX_E_DTYPE', `[NDARX_E_DTYPE] ${operation} requires matching floating dtypes`);
    }
    if (shape.length < minimumRank || shape.length > maximumRank) {
      throw new NdarxError(
        'NDARX_E_VALUE',
        `[NDARX_E_VALUE] ${operation} supports floating-point inputs with rank ${minimumRank} through ${maximumRank}; received rank ${shape.length}`,
      );
    }
    return shape;
  });
};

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
  array: SupportedNdArray<JoinDtype>,
  shape: readonly number[],
): InternalNdArray => invokeInternalMethod<InternalNdArray>(
  toInternal(array),
  'reshape',
  [shape],
);

export function concatenate(arrays: SupportedArrayList<'float64'>, options?: { axis?: number }): SupportedNdArray<'float64'>;
export function concatenate(arrays: SupportedArrayList<'float32'>, options?: { axis?: number }): SupportedNdArray<'float32'>;
export function concatenate(
  arrays: SupportedArrayList,
  options?: { axis?: number },
): SupportedNdArray<JoinDtype> {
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
    const result = toSupported<JoinDtype>(internalConcatenate(inputs.map(toInternal), { axis }));
    if (wasmMatrixOutput && rank === 2 && axis === 0 && inputs.length > 1) {
      stateByStableProxy.get(result)!.firstBatchExport = true;
    }
    return result;
  });
}

export function stack(arrays: SupportedArrayList<'float64'>, options?: { axis?: number }): SupportedNdArray<'float64'>;
export function stack(arrays: SupportedArrayList<'float32'>, options?: { axis?: number }): SupportedNdArray<'float32'>;
export function stack(
  arrays: SupportedArrayList,
  options?: { axis?: number },
): SupportedNdArray<JoinDtype> {
  return invokeSupported(() => {
    requireCallArity('stack', arguments.length, 1, 2);
    const inputs = snapshotArrayList('stack', arrays);
    const shapes = requireJoinInputs('stack', inputs, 0, 2);
    const axis = requireJoinAxis('stack', options, shapes[0].length, true);
    requireSameJoinShape('stack', shapes);
    return toSupported<JoinDtype>(internalStack(inputs.map(toInternal), { axis }));
  });
}

export function vstack(arrays: SupportedArrayList<'float64'>): SupportedNdArray<'float64'>;
export function vstack(arrays: SupportedArrayList<'float32'>): SupportedNdArray<'float32'>;
export function vstack(arrays: SupportedArrayList): SupportedNdArray<JoinDtype> {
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
    return toSupported<JoinDtype>(internalConcatenate(promoted, { axis: 0 }));
  });
}

export function hstack(arrays: SupportedArrayList<'float64'>): SupportedNdArray<'float64'>;
export function hstack(arrays: SupportedArrayList<'float32'>): SupportedNdArray<'float32'>;
export function hstack(arrays: SupportedArrayList): SupportedNdArray<JoinDtype> {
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
    return toSupported<JoinDtype>(internalConcatenate(promoted, { axis: useVectorAxis ? 0 : 1 }));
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
      `[NDARX_E_VALUE] ${operation} contracted dimensions must match; received ${leftDimension} and ${rightDimension} in [${leftShape}] and [${rightShape}]. Match the inner dimensions.`,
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
      return toInternal(value);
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
      return toInternal(value);
    }
    const out = invokeStableInverseRealSpectrum(component(parts?.real), component(parts?.imag), length);
    return toSupported<'float64'>(out, vectorMetadata(length));
  });
}

// Scan bounded views of the original span without copying its samples.
// On fresh Wasm outputs a single flat scan left far more ArrayBuffer
// storage awaiting GC in sustained streams. See the fresh FFT benchmarks.
function framePeak(samples: Float64Array, length: number, blocked: boolean) {
  let peak = 0;
  if (!blocked) {
    for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(samples[i]));
    return peak;
  }
  const buffer = intrinsicTypedArrayBuffer(samples), offset = typedOffset.call(samples);
  for (let start = 0; start < length; start += 32) {
    const block = new Float64Array(buffer, offset + start * 8, Math.min(32, length - start));
    for (let i = 0; i < block.length; i++) peak = Math.max(peak, Math.abs(block[i]));
  }
  return peak;
}

/**
 * Filter a real frame with a real gain vector. By default the result owns
 * fresh storage. Supply a separate exact-length destination for streaming.
 * It is overwritten only on success and returned by identity.
 * With oneSided=true, supply Math.floor(samples.length / 2) + 1 gains
 * starting at DC. Only even lengths include the Nyquist bin.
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
  const filter = filterRealFrame;
  const fused = oneSided && length <= 65536 && filter && readStableArrayMetadata(toInternal(gain)).isCContiguous;
  const peak = framePeak(samples, length, !!fused && tier === 'wasm' && destination === undefined);
  if (!Number.isFinite(peak)) throw new RangeError('expected finite samples');
  const scale = peak > 0 && (peak < 2 ** -400 || peak > 2 ** 400)
    ? 2 ** Math.min(1023, Math.floor(Math.log2(peak))) : 1;
  // The bounded, ordinary-scale path works on a private output span.
  // Retain the composed path for extreme input scaling and strided gains.
  if (fused && scale === 1 && filter) {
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
    let result;
    if (oneSided && tier === 'wasm') {
      // Both bins are private, contiguous owners with the validated gain
      // length. Reuse them until the inverse finishes, then release both.
      const real = toInternal(z.real), imag = toInternal(z.imag), response = toInternal(gain);
      result = own(invokeSupported(() => {
        multiplyInto(real, response, real);
        multiplyInto(imag, response, imag);
        return toSupported<'float64'>(invokeStableInverseRealSpectrum(real, imag, length), vectorMetadata(length));
      }));
    } else {
      const real = own(multiply(z.real, gain));
      const imag = own(multiply(z.imag, gain));
      if (oneSided) result = own(irfft({ real, imag }, length));
      else {
        const full = ifft({ real, imag });
        own(full.imag);
        result = own(full.real);
      }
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
type OwnTemporary = <A extends ScopeValue | BoolMask | IndexArray>(array: A) => A;
function withPrivateArrays<T>(
  compute: (own: OwnTemporary) => T,
): T {
  const owned: (ScopeValue | BoolMask | IndexArray)[] = [];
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

function finiteDestinations(destinations: readonly Float64Array[], count: number, rows: number) {
  const invalid = () => new NdarxError('NDARX_E_VALUE',
    '[NDARX_E_VALUE] expected separate non-shared Float64 buffers with room for every input row');
  if (!Array.isArray(destinations) || destinations.length !== count) throw invalid();
  // Finish all user-controlled property reads before checking attachment and capacity.
  const outputs: Float64Array[] = [];
  for (let j = 0; j < count; j++) outputs.push(destinations[j]);
  const seen = new Set<ArrayBufferLike>();
  for (let j = 0; j < count; j++) {
    const a = outputs[j];
    if (!ArrayBuffer.isView(a) || intrinsicTypedArrayName(a) !== 'Float64Array'
        || intrinsicTypedArrayLength(a) < rows) throw invalid();
    const buffer = intrinsicTypedArrayBuffer(a);
    if (isSharedArrayBuffer(buffer) || seen.has(buffer)) throw invalid();
    seen.add(buffer);
    if (!rows) setFloat64.call(a, []);
    outputs[j] = new Float64Array(buffer, typedOffset.call(a), rows);
  }
  return outputs;
}

// One private transfer block per runtime. A wide row may exceed the cache
// limit, but its buffer is never retained. No caller receives a scratch view.
const finiteBlockElements = 128 * 1024;
let finiteBlock: Float64Array | undefined;
// Fresh Wasm exports can fill a second bounded block in one pass, then
// copy just the valid prefixes into independent, exact-size buffers.
const finitePackingElements = 256 * 1024;
// Smaller batches still pay more in tail latency than they save in transfer work.
const finitePackingMinRows = 8 * 1024;
const smallPackingLimit = 32 * 1024;
const finiteTileRows = 128;
let finitePacking: Float64Array | undefined;

// Above the packing budget, keep selection inside Wasm and export only
// accepted rows. Private views and masks must be gone before the next call.
function readLargeFinitePair(table: PrivateFloat64Array, groups: number[][]) {
  return withPrivateArrays(own => {
    const select = ([primary, fallback]: number[]) => {
      const x = own(table.getItem(`:,${primary}`));
      if (fallback === undefined) return x;
      const y = own(table.getItem(`:,${fallback}`));
      return own(where(own(isfinite(x)), x, y));
    };
    const x = select(groups[0]), y = select(groups[1]);
    const keep = own(logicalAnd(own(isfinite(x)), own(isfinite(y))));
    const read = (column: PrivateFloat64Array) => toTypedArray(own(
      callSupportedArrayMethod(toInternal(column), 'booleanMask', [keep], true) as PrivateFloat64Array));
    return [read(x), read(y)];
  });
}

function readFiniteColumns(
  table: PrivateFloat64Array, columns: readonly (number | readonly number[])[],
  destinations?: readonly Float64Array[],
): Float64Array[] {
  const op = 'readFiniteColumns';
  requireRankExactly(op, table, 2);
  const [rows, width] = getArrayShape(table);
  const count = Array.isArray(columns) ? columns.length : 0;
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_JS_NUMBER_STAGING_ELEMENTS) {
    throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] expected a nonempty column list');
  }
  const groups: number[][] = [];
  for (let j = 0; j < count; j++) {
    const entry = columns[j];
    const indices = snapshotIntegerIndices(op, typeof entry === 'number' ? [entry] : entry);
    if (!indices.length) throw new NdarxError('NDARX_E_INDEX', '[NDARX_E_INDEX] empty fallback list');
    for (let i = 0; i < indices.length; i++) {
      if (indices[i] < 0) indices[i] += width;
      if (indices[i] < 0 || indices[i] >= width) {
        throw new NdarxError('NDARX_E_INDEX', '[NDARX_E_INDEX] column out of range');
      }
    }
    groups.push(indices);
  }
  const outputs = destinations === undefined ? undefined : finiteDestinations(destinations, count, rows);
  const packingSize = count * rows;
  const largePair = !outputs && tier === 'wasm' && count === 2 && packingSize > finitePackingElements
    && groups[0].length + groups[1].length === 3;
  // Keep the bounded packing path for medium batches. Above its budget
  // prefer tiled readback for a pair with one fallback, then scoped masks
  // when the table is shared, strided, or the backend declines the pair.
  if (wasmFinitePair && !outputs && count === 2 && (rows <= finitePackingMinRows || largePair)
      && groups[0].length <= 2 && groups[1].length <= 2) {
    const [x, fallbackX = x] = groups[0];
    const [y, fallbackY = y] = groups[1];
    const pair = invokeInternalMethod<Float64Array[] | undefined>(
      toInternal(table), 'finiteColumnPair', [x, fallbackX, y, fallbackY]);
    if (pair) return pair;
  }
  if (largePair) {
    return readLargeFinitePair(table, groups);
  }
  const pack = tier === 'wasm' && !outputs && rows >= finitePackingMinRows
    && packingSize <= finitePackingElements;
  const blockRows = Math.min(rows, Math.max(1, Math.floor(finiteBlockElements / width)));
  const size = blockRows * width;
  const block = finiteBlock && finiteBlock.length >= size ? finiteBlock : new Float64Array(size);
  finiteBlock = undefined;
  try {
    // Keep a single block resident between the count and write passes.
    if (blockRows === rows) copyToFloat64Array(table, block.subarray(0, size));
    const scan = (out?: Float64Array[]) => {
      let written = 0;
      for (let start = 0; start < rows; start += blockRows) {
        if (out && written === out[0].length) break;
        const end = Math.min(start + blockRows, rows);
        const length = (end - start) * width;
        if (blockRows !== rows) {
          withPrivateArrays(own => copyToFloat64Array(
            own(table.getItem(`${start}:${end},:`)), block.subarray(0, length)));
        }
        if (pack && out) {
          // Limit the views to this tile. A rejected row never advances
          // the destination, even across a transfer-block boundary.
          for (let row = 0; row < end - start; row += finiteTileRows) {
            const n = Math.min(finiteTileRows, end - start - row);
            const source = block.subarray(row * width, (row + n) * width);
            const target = out.map(column => column.subarray(written, written + n));
            written += scanFiniteColumns(source, source.length, width, groups, target, 0);
          }
        } else {
          written += scanFiniteColumns(block, length, width, groups, out, written);
        }
      }
      return written;
    };
    if (outputs) {
      const written = scan(outputs);
      return outputs.map(column => column.subarray(0, written));
    }
    if (pack) {
      const storage = finitePacking && finitePacking.length >= packingSize
        ? finitePacking : new Float64Array(packingSize);
      finitePacking = undefined;
      try {
        const columns = groups.map((_, i) => storage.subarray(i * rows, (i + 1) * rows));
        const kept = scan(columns);
        checkedArrayByteSize([count, kept], 8, op);
        // For short batches, copying the exact byte range avoids the tail
        // cost of TypedArray.slice. Each column starts at a different offset
        // in the shared workspace, which must never escape this scope.
        if (rows < smallPackingLimit) {
          const bytes = kept * Float64Array.BYTES_PER_ELEMENT;
          return columns.map(({ buffer, byteOffset }) =>
            new Float64Array(buffer.slice(byteOffset, byteOffset + bytes)));
        }
        return columns.map(column => column.slice(0, kept));
      } finally {
        finitePacking = storage;
      }
    }
    const kept = scan();
    checkedArrayByteSize([count, kept], 8, op);
    const result = groups.map(() => new Float64Array(kept));
    if (kept) scan(result);
    return result;
  } finally {
    if (block.length <= finiteBlockElements) finiteBlock = block;
  }
}

function scanFiniteColumns(
  data: Float64Array, length: number, width: number, groups: number[][],
  out: Float64Array[] | undefined, offset: number,
): number {
  let next = offset;
  // Two output columns with at most one fallback each are common in
  // regression and plotting. Keep both candidates in registers.
  if (groups.length === 2 && groups[0].length <= 2 && groups[1].length <= 2) {
    const [x, backupX = x] = groups[0];
    const [y, backupY = y] = groups[1];
    if (out && y === backupY) {
      const xs = out[0], ys = out[1];
      for (let row = 0; row < length; row += width) {
        const primary = data[row + x];
        const a = Number.isFinite(primary) ? primary : data[row + backupX];
        const b = data[row + y];
        if (Number.isFinite(a) && Number.isFinite(b)) {
          xs[next] = a;
          ys[next++] = b;
        }
      }
      return next - offset;
    }
    for (let row = 0; row < length; row += width) {
      let a = data[row + x], b = data[row + y];
      if (!Number.isFinite(a)) a = data[row + backupX];
      if (!Number.isFinite(b)) b = data[row + backupY];
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      if (out) {
        out[0][next] = a;
        out[1][next] = b;
      }
      next++;
    }
  } else {
    const selected = new Float64Array(groups.length);
    rows: for (let row = 0; row < length; row += width) {
      for (let j = 0; j < groups.length; j++) {
        const group = groups[j];
        let k = 0, value = data[row + group[0]];
        while (!Number.isFinite(value)) {
          if (++k === group.length) continue rows;
          value = data[row + group[k]];
        }
        selected[j] = value;
      }
      if (out) {
        for (let j = 0; j < groups.length; j++) out[j][next] = selected[j];
      }
      next++;
      if (out && next === out[0].length) break;
    }
  }
  return next - offset;
}

declare const scopedFloat64: unique symbol;
/** Opaque temporary. Only the creating scope accepts it. */
export type ScopedFloat64 = { readonly [scopedFloat64]: true };
declare const scopedMask: unique symbol;
export type ScopedMask = { readonly [scopedMask]: true };
type ScopedOperand = ScopedFloat64 | number;
export type ScopedSpectrum = { real: ScopedFloat64; imag: ScopedFloat64 };

declare const scopedFloat32: unique symbol;
/** Opaque Float32 temporary, valid only in the creating callback. */
export type ScopedFloat32 = { readonly [scopedFloat32]: true };
type PrivateFloat32Array = SupportedNdArray<'float32'>;
type ScopeValue = PrivateFloat32Array | PrivateFloat64Array;
type ScopeHandle = ScopedFloat32 | ScopedFloat64;
type ScopeComparison<H> = (...args: ComparisonArgs<H>) => ScopedMask;

// Each map accepts only identities minted by this invocation. Deactivate
// the scope before cleanup, even if the caller retained the scope object.
function scopeHandles<H extends ScopeHandle, A extends ScopeValue>(
  label: string, own: OwnTemporary,
) {
  let values: Map<H, A> | undefined;
  // A fresh Wasm matrix can go straight from import to reduction to read.
  // Transfer it to the normal ownership list once if any other operation
  // needs a public facade. Never stage borrowed or deferred owners.
  // Only nonempty matrices enter here, so zero width denotes a vector.
  let rawValues: Map<H, { raw: InternalNdArray; rows: number; width: number }> | undefined;
  function stage(raw: InternalNdArray, rows: number, width = 0) {
    const handle = {} as H;
    (rawValues ??= new Map()).set(handle, { raw, rows, width });
    return handle;
  }
  function staged(handle: H) {
    check();
    return rawValues?.get(handle);
  }
  let masks: Map<ScopedMask, BoolMask> | undefined;
  let orders: Map<ScopedIndices, IndexArray> | undefined;
  function resolveOrder(handle: ScopedIndices) {
    check();
    const indices = orders?.get(handle);
    if (!indices) throw new TypeError('expected indices from this ' + label + ' scope');
    return indices;
  }
  let active = true;
  function check() {
    if (!active) throw new Error(label + ' scope is closed');
  }
  function resolve(handle: H): A {
    check();
    const entry = rawValues?.get(handle);
    if (entry) {
      const { raw, rows, width } = entry;
      const metadata = width ? ownedMatrixMetadata(rows, width) : vectorMetadata(rows);
      const value = own(toSupported(raw, metadata) as A);
      rawValues!.delete(handle);
      (values ??= new Map()).set(handle, value);
      return value;
    }
    const value = values?.get(handle);
    if (!value) throw new TypeError('expected a handle from this ' + label + ' scope');
    return value;
  }
  function register(value: A, borrowed = false): H {
    const handle = {} as H;
    (values ??= new Map()).set(handle, borrowed ? value : own(value));
    return handle;
  }
  function mask(value: BoolMask): ScopedMask {
    const handle = {} as ScopedMask;
    (masks ??= new Map()).set(handle, own(value));
    return handle;
  }
  function resolveMask(handle: ScopedMask) {
    check();
    const value = masks?.get(handle);
    if (!value) throw new TypeError('expected a mask from this ' + label + ' scope');
    return value;
  }
  const compare = (op: PublicComparison): ScopeComparison<H> => (...args) => {
    requireCallArity('scope comparison', args.length, 2);
    const [a, b] = args;
    if (typeof a === 'number' && typeof b === 'number') {
      throw new TypeError('expected a handle from this ' + label + ' scope');
    }
    // Both handles resolve from the same single-precision or double-precision map.
    const left = typeof a === 'number' ? a : resolve(a);
    const right = typeof b === 'number' ? b : resolve(b);
    return mask(op(...[left, right] as FloatingComparisonArgs));
  };
  function run<S, T>(scope: S, compute: (scope: S) => T): T {
    try {
      const result = compute(scope);
      const handle = result as unknown as H;
      if (rawValues?.has(handle) || values?.has(handle) ||
          masks?.has(result as unknown as ScopedMask) || orders?.has(result as unknown as ScopedIndices)) {
        throw new TypeError('export scoped handles with read() or keep() before returning');
      }
      if (result && typeof (result as { then?: unknown }).then === 'function') {
        throw new TypeError(label + ' scope requires a synchronous result');
      }
      return result;
    } finally {
      active = false;
      // A closed scope never reuses its registries. Drop the references
      // instead of rebuilding empty maps, even if a method escapes.
      const pending = rawValues;
      rawValues = undefined;
      values = undefined;
      masks = undefined;
      orders = undefined;
      if (pending) {
        for (const entry of pending.values()) releasePrivateTemporary(entry.raw);
      }
    }
  }
  function closeArgs(args: [...ComparisonArgs<H>, options?: CloseOptions]): CloseArgs {
    requireCallArity('scope close comparison', args.length, 2, 3);
    const [a, b, opts] = args;
    return [typeof a === 'number' ? a : resolve(a), typeof b === 'number' ? b : resolve(b), opts] as CloseArgs;
  }
  function registerIndices(value: IndexArray) {
    const handle = {} as ScopedIndices;
    (orders ??= new Map()).set(handle, own(value));
    return handle;
  }
  function scopedIndex(op: typeof argmax): IndexReduction<H, ScopedIndices> {
    return function (a: H, options?: AxisReduceOptions) {
      requireCallArity('scope index reduction', arguments.length, 1, 2);
      const x = resolve(a);
      return arguments.length === 1 ? op(x) : registerIndices(op(x, options!));
    } as IndexReduction<H, ScopedIndices>;
  }
  const createReductions = () => ({
    argmin: scopedIndex(argmin),
    argmax: scopedIndex(argmax),
    transpose(a: H) {
      requireCallArity('scope transpose', arguments.length, 1);
      return register(resolve(a).T as A);
    },
    clip(a: H, min: number | null, max: number | null) {
      requireCallArity('clip', arguments.length, 3);
      return register(clip(resolve(a), min, max) as A);
    },
    argsort(a: H, options?: ScopedArgsortOptions) {
      requireCallArity('scope argsort', arguments.length, 1, 2);
      const source = resolve(a);
      if (!options || !Object.hasOwn(options, 'column')) {
        return registerIndices(argsort(source, options as ArgsortOptions));
      }
      const { column, descending = false } = snapshotOptions('argsort', options, ['column', 'descending'])!;
      requireRankExactly('argsort', source, 2);
      const width = getArrayShape(source)[1];
      if (typeof column !== 'number' || !Number.isSafeInteger(column) || column < -width || column >= width) {
        throw new NdarxError('NDARX_E_INDEX', '[NDARX_E_INDEX] argsort column out of range');
      }
      if (typeof descending !== 'boolean') {
        throw new NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] descending must be boolean');
      }
      const key = column < 0 ? width + column : column;
      // A native view would pin the reusable table. Wasm can sort the strided
      // view directly and release it when the scope closes.
      const packed = tier === 'native';
      const scores = own((packed ? take(source, [key], 1) : source.getItem(`:,${key}`)) as A);
      return registerIndices(argsort(scores, { axis: packed ? null : 0, descending }));
    },
    readIndices(order: ScopedIndices) { return toTypedArray(resolveOrder(order)); },
    take(a: H, indices: readonly number[] | ScopedIndices, axis: number) {
      requireCallArity('scope take', arguments.length, 3);
      const source = resolve(a);
      if (Array.isArray(indices)) return register(take(source, indices, axis) as A);
      return register(take(source, resolveOrder(indices as ScopedIndices), axis) as A);
    },
    takeAlongAxis(a: H, indices: ScopedIndices, axis: number) {
      requireCallArity('scope takeAlongAxis', arguments.length, 3);
      return register(takeAlongAxis(resolve(a), resolveOrder(indices), axis) as A);
    },
    diff(a: H, options?: DiffOptions) {
      requireCallArity('scope diff', arguments.length, 1, 2);
      const input = resolve(a);
      const result = diff(input, options);
      return result === input ? a : register(result as A);
    },
    cumsum(a: H, options?: CumsumOptions) {
      requireCallArity('scope cumsum', arguments.length, 1, 2);
      return register(cumsum(resolve(a), options) as A);
    },
    isclose(...args: [...ComparisonArgs<H>, options?: CloseOptions]) { return mask(isclose(...closeArgs(args))); },
    allclose(...args: [...ComparisonArgs<H>, options?: CloseOptions]) { return allclose(...closeArgs(args)); },
    any: function (m: ScopedMask, options?: AxisReduceOptions) {
      const value = resolveMask(m);
      if (arguments.length === 2) return mask(any(value, options!));
      return reduceMask('any', value, arguments.length) !== 0;
    } as MaskReduction<ScopedMask, boolean, ScopedMask>,
    all: function (m: ScopedMask, options?: AxisReduceOptions) {
      const value = resolveMask(m);
      if (arguments.length === 2) return mask(all(value, options!));
      return reduceMask('all', value, arguments.length) !== 0;
    } as MaskReduction<ScopedMask, boolean, ScopedMask>,
    countNonzero: function (m: ScopedMask, options?: AxisReduceOptions) {
      const value = resolveMask(m);
      if (arguments.length === 2) return registerIndices(countNonzero(value, options!));
      return reduceMask('countNonzero', value, arguments.length);
    } as MaskReduction<ScopedMask, number, ScopedIndices>,
  });
  return { check, stage, staged, resolve, register, resolveOrder, resolveMask, mask, compare, run, maskReductions: createReductions() };
}

declare const scopedIndices: unique symbol;
export type ScopedIndices = { readonly [scopedIndices]: true };

interface ScopedOperations<H> {
  /** Reverse the axes as a scoped view, like NdArray.T. Use copy() for packed storage. */
  transpose(a: H): H;
  take(a: H, indices: readonly number[] | ScopedIndices, axis: number): H;
  clip(a: H, min: number | null, max: number | null): H;
  argmin: IndexReduction<H, ScopedIndices>;
  argmax: IndexReduction<H, ScopedIndices>;
  /** A column key returns one stable row permutation for the entire matrix. */
  argsort(a: H, options?: ScopedArgsortOptions): ScopedIndices;
  readIndices(order: ScopedIndices): Int32Array;
  takeAlongAxis(a: H, indices: ScopedIndices, axis: number): H;
  diff(a: H, options?: DiffOptions): H;
  cumsum(a: H, options?: CumsumOptions): H;
  /** Select exactly those rows whose byte equals one. */
  rowMask(flags: Uint8Array): ScopedMask;
  isclose(...args: [...ComparisonArgs<H>, options?: CloseOptions]): ScopedMask;
  allclose(...args: [...ComparisonArgs<H>, options?: CloseOptions]): boolean;
  equal: ScopeComparison<H>;
  notEqual: ScopeComparison<H>;
  less: ScopeComparison<H>;
  lessEqual: ScopeComparison<H>;
  greater: ScopeComparison<H>;
  greaterEqual: ScopeComparison<H>;
  isnan(a: H): ScopedMask;
  nanvar(a: H, ddof?: 0 | 1): number;
  norm(a: H): number;
  rms(a: H): number;
  normAlong(a: H, axis: number): H;
  rmsAlong(a: H, axis: number): H;
  nanstd(a: H, ddof?: 0 | 1): number;
  nanvarAlong(a: H, axis: number, ddof?: 0 | 1): H;
  nanstdAlong(a: H, axis: number, ddof?: 0 | 1): H;
  isfinite(a: H): ScopedMask;
  isinf(a: H): ScopedMask;
  isposinf(a: H): ScopedMask;
  isneginf(a: H): ScopedMask;
  nanToNum(a: H, options?: NanToNumOptions): H;
  any: MaskReduction<ScopedMask, boolean, ScopedMask>;
  all: MaskReduction<ScopedMask, boolean, ScopedMask>;
  countNonzero: MaskReduction<ScopedMask, number, ScopedIndices>;
  logicalNot(a: ScopedMask): ScopedMask;
  logicalAnd(a: ScopedMask, b: ScopedMask): ScopedMask;
  logicalOr(a: ScopedMask, b: ScopedMask): ScopedMask;
  booleanMask(a: H, mask: ScopedMask, columns?: readonly number[]): H;
  abs(a: H): H;
  add(a: H, b: H | number): H;
  subtract(a: H, b: H | number): H;
  multiply(a: H, b: H | number): H;
  divide(a: H, b: H | number): H;
  matmul(a: H, b: H): H;
  mean(a: H): number;
  std(a: H): number;
  meanAlong(a: H, axis: number): H;
  stdAlong(a: H, axis: number, ddof?: 0 | 1): H;
}

type Float32Ranges = readonly (readonly [number, number] | null)[];
type RowBuffers = { aligned: Float32Array; selected: Float32Array };
const maxFiniteFloat32 = 3.4028234663852886e38;

const selectionLength = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Float32Array.prototype), 'length')!.get!;
const selectionBuffer = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Float32Array.prototype), 'buffer')!.get!;
const sharedSelectionBuffer = nodeTypes.isSharedArrayBuffer;

// Selection already knows its two dimensions. For a nonempty rectangle,
// the byte limit bounds both dimensions as well as their product. A
// detached or out-of-bounds view cannot have the required positive length.
// Keep the importer for empty views, shared snapshots and diagnostics.
function selectionView(data: Float32Array, rows: number, width: number) {
  const count = rows * width;
  if (rows > 0 && Number.isInteger(rows) && count <= MAX_ARRAY_BYTES / 4 &&
      nodeTypes.isFloat32Array(data) && selectionLength.call(data) === count) {
    const buffer = selectionBuffer.call(data);
    if (!sharedSelectionBuffer(buffer)) return new Float32Array(buffer, typedOffset.call(data), count);
  }
  return float32ReadView(data, [rows, width]);
}

/** Filter finite interleaved rows by inclusive Float32 ranges. Reuse both
 * output buffers together or omit them for independently owned results. */
export function selectFloat32Rows(data: Float32Array, ranges: Float32Ranges,
    columns: readonly number[], alignedColumn: number, destination?: RowBuffers): RowBuffers {
  requireCallArity('selectFloat32Rows', arguments.length, 4, 5);
  if (!Array.isArray(ranges) || !Array.isArray(columns)) throw new TypeError('expected ranges and columns');
  const width = ranges.length, n = columns.length;
  if (!width || !n || !Number.isInteger(alignedColumn) || alignedColumn < 0 || alignedColumn >= width) {
    throw new RangeError('invalid selection dimensions or aligned column');
  }
  const low: number[] = [], high: number[] = [], indices: number[] = [];
  const max = maxFiniteFloat32;
  for (let i = 0; i < width; i++) {
    const range = ranges[i];
    if (range === null) {
      low.push(-max);
      high.push(max);
      continue;
    }
    if (!Array.isArray(range) || range.length !== 2) throw new TypeError('expected [min, max] or null');
    const a = range[0], b = range[1];
    if (!Number.isFinite(a) || !Number.isFinite(b) || a > b ||
        !Number.isFinite(Math.fround(a)) || !Number.isFinite(Math.fround(b))) {
      throw new RangeError('expected ordered finite Float32 bounds');
    }
    low.push(Math.fround(a));
    high.push(Math.fround(b));
  }
  for (let i = 0; i < n; i++) {
    const j = columns[i];
    if (!Number.isInteger(j) || j < 0 || j >= width) throw new RangeError('invalid selection column');
    indices.push(j);
  }
  // Read all caller options before validating the view. Neither pass calls user code.
  const plane = destination?.aligned, packed = destination?.selected;
  const rows = selectionLength.call(data) / width;
  const input = selectionView(data, rows, width);
  if (destination !== undefined) {
    if (!plane || !packed) throw new TypeError('expected aligned and selected buffers');
    const a = selectionBuffer.call(plane), b = selectionBuffer.call(packed);
    if (a === b || a === input.buffer || b === input.buffer
        || sharedSelectionBuffer(a) || sharedSelectionBuffer(b)) {
      throw new TypeError('expected separate non-shared output buffers');
    }
    const aligned = selectionView(plane, rows, 1);
    const selected = selectionView(packed, rows, n);
    const length = packRows(input, aligned, selected, low, high, indices, alignedColumn);
    return { aligned: plane, selected: new Float32Array(b, typedOffset.call(selected), length) };
  }
  return freshRows(input, rows, low, high, indices, alignedColumn);
}

// Keep the two-pass allocation path out of the hot reusable selector.
function freshRows(input: Float32Array, rows: number, low: number[], high: number[],
    indices: number[], alignedColumn: number): RowBuffers {
  const width = low.length, n = indices.length, max = maxFiniteFloat32;
  // A finite value (including either zero) can never collide with NaN.
  const aligned = new Float32Array(rows);
  let count = 0;
  if (width === 4 && low[0] === -max && high[0] === max && low[1] === -max && high[1] === max
      && (low[alignedColumn] > 0 || high[alignedColumn] < 0) && n === 3) {
    return selectTriples(input, aligned, low, high, indices, alignedColumn);
  }
  outer: for (let i = 0, k = 0; i < rows; i++, k += width) {
    for (let j = 0; j < width; j++) {
      const v = input[k + j];
      if (!(v >= low[j] && v <= high[j])) {
        aligned[i] = NaN;
        continue outer;
      }
    }
    aligned[i] = input[k + alignedColumn];
    count++;
  }
  checkedArrayByteSize([count, n], 4, 'selected Float32 rows');
  const selected = new Float32Array(count * n);
  let out = 0;
  for (let i = 0, k = 0; i < rows; i++, k += width) {
    if (Number.isNaN(aligned[i])) aligned[i] = 0;
    else for (let j = 0; j < n; j++) selected[out++] = input[k + indices[j]];
  }
  return { aligned, selected };
}

// Keep isolated dense frames in an alternating stream on the numeric loop.
// A weak key avoids retaining caller storage. No samples or bounds are cached.
const previousDense = new WeakMap<ArrayBufferLike, boolean>();

// Frequent changes in acceptance make the per-pixel branches expensive.
// Only positive Z and confidence ranges have the unsigned bit ordering
// used below. Signed zero and negative bounds stay on the numeric path.
function tryAdaptiveXYZ(input: Float32Array, aligned: Float32Array, selected: Float32Array,
    low: number[], high: number[]) {
  const zMin = low[2], zMax = high[2], qMin = low[3], qMax = high[3];
  let changes = 0, previous = false, first = -1, accepted = 0;
  for (let k = 0; k < 64 * 4; k += 4) {
    const z = input[k + 2], q = input[k + 3];
    const valid = q >= qMin && q <= qMax && z >= zMin && z <= zMax &&
      Number.isFinite(input[k]) && Number.isFinite(input[k + 1]);
    if (valid && first < 0) first = k;
    accepted += +valid;
    if (valid !== previous) changes++;
    previous = valid;
  }
  if (selectDenseXYZ && aligned.length >= 4096) {
    const dense = changes < 16 && accepted >= 56;
    const key = aligned.buffer;
    const previous = previousDense.get(key);
    if (previous !== dense) previousDense.set(key, dense);
    if (dense && previous) return selectDenseXYZ(input, aligned, selected, zMin, zMax, qMin, qMax);
  }
  if (changes < 16 || first < 0) return -1;
  return irregularXYZ(input, aligned, selected, zMin, zMax, qMin, qMax, first);
}

function irregularXYZ(input: Float32Array, aligned: Float32Array, selected: Float32Array,
    zMin: number, zMax: number, qMin: number, qMax: number, first: number) {
  const words = new Int32Array(input.buffer, input.byteOffset, input.length);
  const plane = new Int32Array(aligned.buffer, aligned.byteOffset, aligned.length);
  const packed = new Int32Array(selected.buffer, selected.byteOffset, selected.length);
  const bounds = new Int32Array(new Float32Array([zMin, zMax, qMin, qMax]).buffer);
  const a = bounds[0], b = bounds[1], c = bounds[2], d = bounds[3];
  let out = 0;
  for (let i = 0, k = 0; i < plane.length; i++, k += 4) {
    const x = words[k], y = words[k + 1], z = words[k + 2], q = words[k + 3];
    // Both differences have clear sign bits exactly inside each positive
    // interval (width < 2^31). Strip XY signs before checking finiteness.
    const invalid = (z - a) | (b - z) | (q - c) | (d - q) |
      (0x7f7fffff - (x & 0x7fffffff)) | (0x7f7fffff - (y & 0x7fffffff));
    const keep = ~(invalid >> 31);
    plane[i] = z & keep;
    // Slot zero is known to belong to the result. Use it for discarded
    // writes, then restore the first triple without touching unused capacity.
    const j = out & keep;
    packed[j] = x;
    packed[j + 1] = y;
    packed[j + 2] = z;
    out += 3 & keep;
  }
  packed[0] = words[first];
  packed[1] = words[first + 1];
  packed[2] = words[first + 2];
  return out;
}

// Eight independent tests give V8 separate branches for adjacent pixels.
// Write the plane once, including rejected pixels. Leave unused XYZ capacity alone.
function streamXYZ(input: Float32Array, aligned: Float32Array, selected: Float32Array,
    low: number[], high: number[]) {
  const zMin = low[2], zMax = high[2], qMin = low[3], qMax = high[3];
  const rows = aligned.length;
  let i = 0, k = 0, out = 0;
  for (; i + 7 < rows; i += 8, k += 32) {
    const q0 = input[k + 3], z0 = input[k + 2];
    if (q0 >= qMin && q0 <= qMax && z0 >= zMin && z0 <= zMax &&
        Number.isFinite(input[k]) && Number.isFinite(input[k + 1])) {
      aligned[i] = z0;
      selected[out++] = input[k];
      selected[out++] = input[k + 1];
      selected[out++] = z0;
    } else aligned[i] = 0;
    const q1 = input[k + 7], z1 = input[k + 6];
    if (q1 >= qMin && q1 <= qMax && z1 >= zMin && z1 <= zMax &&
        Number.isFinite(input[k + 4]) && Number.isFinite(input[k + 5])) {
      aligned[i + 1] = z1;
      selected[out++] = input[k + 4];
      selected[out++] = input[k + 5];
      selected[out++] = z1;
    } else aligned[i + 1] = 0;
    const q2 = input[k + 11], z2 = input[k + 10];
    if (q2 >= qMin && q2 <= qMax && z2 >= zMin && z2 <= zMax &&
        Number.isFinite(input[k + 8]) && Number.isFinite(input[k + 9])) {
      aligned[i + 2] = z2;
      selected[out++] = input[k + 8];
      selected[out++] = input[k + 9];
      selected[out++] = z2;
    } else aligned[i + 2] = 0;
    const q3 = input[k + 15], z3 = input[k + 14];
    if (q3 >= qMin && q3 <= qMax && z3 >= zMin && z3 <= zMax &&
        Number.isFinite(input[k + 12]) && Number.isFinite(input[k + 13])) {
      aligned[i + 3] = z3;
      selected[out++] = input[k + 12];
      selected[out++] = input[k + 13];
      selected[out++] = z3;
    } else aligned[i + 3] = 0;
    const q4 = input[k + 19], z4 = input[k + 18];
    if (q4 >= qMin && q4 <= qMax && z4 >= zMin && z4 <= zMax &&
        Number.isFinite(input[k + 16]) && Number.isFinite(input[k + 17])) {
      aligned[i + 4] = z4;
      selected[out++] = input[k + 16];
      selected[out++] = input[k + 17];
      selected[out++] = z4;
    } else aligned[i + 4] = 0;
    const q5 = input[k + 23], z5 = input[k + 22];
    if (q5 >= qMin && q5 <= qMax && z5 >= zMin && z5 <= zMax &&
        Number.isFinite(input[k + 20]) && Number.isFinite(input[k + 21])) {
      aligned[i + 5] = z5;
      selected[out++] = input[k + 20];
      selected[out++] = input[k + 21];
      selected[out++] = z5;
    } else aligned[i + 5] = 0;
    const q6 = input[k + 27], z6 = input[k + 26];
    if (q6 >= qMin && q6 <= qMax && z6 >= zMin && z6 <= zMax &&
        Number.isFinite(input[k + 24]) && Number.isFinite(input[k + 25])) {
      aligned[i + 6] = z6;
      selected[out++] = input[k + 24];
      selected[out++] = input[k + 25];
      selected[out++] = z6;
    } else aligned[i + 6] = 0;
    const q7 = input[k + 31], z7 = input[k + 30];
    if (q7 >= qMin && q7 <= qMax && z7 >= zMin && z7 <= zMax &&
        Number.isFinite(input[k + 28]) && Number.isFinite(input[k + 29])) {
      aligned[i + 7] = z7;
      selected[out++] = input[k + 28];
      selected[out++] = input[k + 29];
      selected[out++] = z7;
    } else aligned[i + 7] = 0;
  }
  for (; i < rows; i++, k += 4) {
    const z = input[k + 2], q = input[k + 3];
    if (q >= qMin && q <= qMax && z >= zMin && z <= zMax &&
        Number.isFinite(input[k]) && Number.isFinite(input[k + 1])) {
      aligned[i] = z;
      selected[out++] = input[k];
      selected[out++] = input[k + 1];
      selected[out++] = z;
    } else aligned[i] = 0;
  }
  return out;
}

// With worst-case output capacity available, write each accepted row immediately.
function packRows(input: Float32Array, aligned: Float32Array, selected: Float32Array,
    low: number[], high: number[], indices: number[], alignedColumn: number) {
  let out = 0;
  const width = low.length;
  if (width === 4 && alignedColumn === 2 && indices.length === 3 &&
      indices[0] === 0 && indices[1] === 1 && indices[2] === 2 &&
      low[0] === -maxFiniteFloat32 && low[1] === -maxFiniteFloat32 &&
      high[0] === maxFiniteFloat32 && high[1] === maxFiniteFloat32) {
    if (aligned.length >= 1024 && low[2] > 0 && low[3] > 0) {
      const used = tryAdaptiveXYZ(input, aligned, selected, low, high);
      if (used >= 0) return used;
    }
    return streamXYZ(input, aligned, selected, low, high);
  }
  outer: for (let i = 0, k = 0; i < aligned.length; i++, k += width) {
    for (let j = 0; j < width; j++) {
      const v = input[k + j];
      if (!(v >= low[j] && v <= high[j])) {
        aligned[i] = 0;
        continue outer;
      }
    }
    aligned[i] = input[k + alignedColumn];
    for (let j = 0; j < indices.length; j++) selected[out++] = input[k + indices[j]];
  }
  return out;
}

// Private row numbers only. No input or output buffer is retained between frames.
let xyzRows: Uint16Array | undefined;

function selectXYZ(input: Float32Array, aligned: Float32Array, low: number[], high: number[]) {
  const rows = aligned.length;
  if (!xyzRows || xyzRows.length < rows) xyzRows = new Uint16Array(rows);
  const accepted = xyzRows;
  const zMin = low[2], zMax = high[2], qMin = low[3], qMax = high[3];
  let count = 0;
  for (let i = 0, k = 0; i < rows; i++, k += 4) {
    const z = input[k + 2], q = input[k + 3];
    if (z >= zMin && z <= zMax && q >= qMin && q <= qMax &&
        Number.isFinite(input[k]) && Number.isFinite(input[k + 1])) {
      aligned[i] = z;
      accepted[count++] = i;
    }
  }
  const selected = new Float32Array(count * 3);
  // Match the old 64-pixel view cadence across different acceptance rates.
  // Larger views increase peak RSS under sustained output allocation on V8.
  const block = Math.max(1, Math.round(64 * count / rows));
  const buffer = accepted.buffer;
  let out = 0;
  for (let start = 0; start < count; start += block) {
    const ids = new Uint16Array(buffer, start * 2, Math.min(block, count - start));
    for (let i = 0; i < ids.length; i++) {
      const k = ids[i] * 4;
      selected[out++] = input[k];
      selected[out++] = input[k + 1];
      selected[out++] = input[k + 2];
    }
  }
  return { aligned, selected };
}

function selectTriples(input: Float32Array, aligned: Float32Array, low: number[], high: number[],
    indices: number[], alignedColumn: number) {
  const rows = aligned.length;
  if (rows > 0 && rows <= 65536 && alignedColumn === 2 &&
      indices[0] === 0 && indices[1] === 1 && indices[2] === 2) {
    return selectXYZ(input, aligned, low, high);
  }
  let count = 0;
  // Two finite channels plus two bounded channels. A nonzero aligned
  // channel makes the zero-initialized output itself the selection mask.
  const c = low[2], d = low[3], g = high[2], h = high[3];
  for (let i = 0, k = 0; i < rows; i++, k += 4) {
    const z = input[k + 2], w = input[k + 3];
    if (z >= c && z <= g && w >= d && w <= h &&
        Number.isFinite(input[k]) && Number.isFinite(input[k + 1])) {
      aligned[i] = input[k + alignedColumn];
      count++;
    }
  }
  const selected = new Float32Array(count * 3);
  const a = indices[0], b = indices[1], j = indices[2];
  let out = 0;
  // Small flag views keep sustained fresh-output RSS down on Node 24.
  // Stop at the last occupied block on sparse frames.
  for (let start = 0; start < rows && out < selected.length; start += 64) {
    const flags = new Float32Array(aligned.buffer, start * 4, Math.min(64, rows - start));
    for (let i = 0, k = start * 4; i < flags.length; i++, k += 4) {
      if (flags[i] === 0) continue;
      selected[out++] = input[k + a];
      selected[out++] = input[k + b];
      selected[out++] = input[k + j];
    }
  }
  return { aligned, selected };
}

type Float32Operand = ScopedFloat32 | number;
function standardizedGram(data: Float32Array, means: Float32Array, scales: Float32Array): Float32Array {
  const width = intrinsicTypedArrayLength(means);
  const rows = intrinsicTypedArrayLength(data) / width;
  if (width < 1 || width > 64 || !Number.isInteger(rows) || rows < 1 || intrinsicTypedArrayLength(scales) !== width) {
    throw new RangeError('expected nonempty rows and matching means and scales for 1 to 64 columns');
  }
  const x = selectionView(data, rows, width);
  const center = selectionView(means, 1, width);
  const divisor = selectionView(scales, 1, width);
  if (nativeStandardizedGram) return nativeStandardizedGram(x, center, divisor);

  // Finish each block in its own scope so Wasm can release its temporaries.
  let total: Float32Array | undefined;
  for (let start = 0; start < rows; start += 16_384) {
    const count = Math.min(rows - start, 16_384);
    const product = withFloat32Scope(s => {
      const block = s.from(x.subarray(start * width, (start + count) * width), [count, width]);
      const z = s.divide(s.subtract(block, s.from(center, [width])), s.from(divisor, [width]));
      return s.read(s.matmul(s.transpose(z), z));
    });
    if (!total) total = product;
    else for (let i = 0; i < total.length; i++) total[i] += product[i];
  }
  return total!;
}

export interface Float32Scope extends ScopedOperations<ScopedFloat32> {
  /** Owned row-major Z.T @ Z for nonempty row-major input with 1–64 columns.
   * Z = (data - means) / scales. Divide by the row count for population correlation. */
  standardizedGram(data: Float32Array, means: Float32Array, scales: Float32Array): Float32Array;
  /** Keep finite rows within inclusive bounds. Null requires only finiteness.
   * Optional separate Float32 buffers hold one aligned value per row and all
   * rows times columns.length packed values. Consume the returned prefix before reuse. */
  selectRows(data: Float32Array, ranges: Float32Ranges, columns: readonly number[], alignedColumn: number,
    destination?: RowBuffers): RowBuffers;
  from(data: Float32Array, shape: readonly number[]): ScopedFloat32;
  borrow(value: PrivateFloat32Array): ScopedFloat32;
  read(a: ScopedFloat32): Float32Array;
  keep(a: ScopedFloat32): PrivateFloat32Array;
  slice(a: ScopedFloat32, index: number | string): ScopedFloat32;
  reshape(a: ScopedFloat32, shape: number[]): ScopedFloat32;
  copy(a: ScopedFloat32): ScopedFloat32;
  where(condition: ScopedMask, ...choices: ComparisonArgs<ScopedFloat32>): ScopedFloat32;
}

export function withFloat32Scope<T>(
  compute: (scope: Float32Scope) => T & (T extends PromiseLike<unknown> | ScopeHandle | ScopedMask | ScopedIndices ? never : unknown),
): T {
  requireCallArity('withFloat32Scope', arguments.length, 1);
  if (typeof compute !== 'function' || nodeTypes.isAsyncFunction(compute)) {
    throw new TypeError('expected a synchronous computation');
  }
  return withPrivateArrays(own => {
    const { check, resolve, register, mask, resolveMask, compare, run, maskReductions } =
      scopeHandles<ScopedFloat32, PrivateFloat32Array>('Float32', own);
    const binary = (op: typeof add) => (a: ScopedFloat32, b: Float32Operand) =>
      register(typeof b === 'number' ? op(resolve(a), b) : op(resolve(a), resolve(b)));
    const scope: Float32Scope = {
      standardizedGram(data, means, scales) {
        check();
        requireCallArity('standardizedGram', arguments.length, 3);
        return standardizedGram(data, means, scales);
      },
      selectRows(data, ranges, columns, alignedColumn, destination) {
        check();
        requireCallArity('selectRows', arguments.length, 4, 5);
        return selectFloat32Rows(data, ranges, columns, alignedColumn, destination);
      },
      from(data, shape) {
        check();
        return register(fromFloat32Array(data, shape));
      },
      borrow(value) {
        check();
        requireArrayDtype('borrow', value, ['float32']);
        return register(value, true);
      },
      read: a => toTypedArray(resolve(a)),
      keep: a => resolve(a).copy(),
      slice: (a, index) => register(resolve(a).getItem(index)),
      reshape: (a, shape) => register(resolve(a).reshape(shape)),
      copy: a => register(resolve(a).copy()),
      rowMask(flags) {
        check();
        return mask(equal(own(fromUint8Array(flags, [intrinsicTypedArrayLength(flags)], 'float32')), 1));
      },
      equal: compare(equal), notEqual: compare(notEqual),
      less: compare(less), lessEqual: compare(lessEqual),
      greater: compare(greater), greaterEqual: compare(greaterEqual),
      isnan: a => mask(isnan(resolve(a))),
      nanvar: (a, ddof = 0) => nanvar(resolve(a), { ddof }),
      norm: a => norm(resolve(a)),
      rms: a => rms(resolve(a)),
      normAlong: (a, axis) => register(norm(resolve(a), { axis })),
      rmsAlong: (a, axis) => register(rms(resolve(a), { axis })),
      nanstd: (a, ddof = 0) => nanstd(resolve(a), { ddof }),
      nanvarAlong: (a, axis, ddof = 0) => register(nanvar(resolve(a), { axis, ddof })),
      nanstdAlong: (a, axis, ddof = 0) => register(nanstd(resolve(a), { axis, ddof })),
      isfinite: a => mask(isfinite(resolve(a))),
      isinf: a => mask(isinf(resolve(a))),
      isposinf: a => mask(isposinf(resolve(a))),
      isneginf: a => mask(isneginf(resolve(a))),
      nanToNum: (a, options) => register(nanToNum(resolve(a), options)),
      ...maskReductions,
      logicalNot: a => mask(logicalNot(resolveMask(a))),
      logicalAnd: (a, b) => mask(logicalAnd(resolveMask(a), resolveMask(b))),
      logicalOr: (a, b) => mask(logicalOr(resolveMask(a), resolveMask(b))),
      where(condition, ...choices) {
        requireCallArity('scope where', arguments.length, 3);
        const m = resolveMask(condition);
        const [x, y] = choices;
        if (typeof x === 'number') {
          if (typeof y === 'number') throw new TypeError('Float32 where needs at least one array');
          return register(where(m, x, resolve(y)));
        }
        return register(where(m, resolve(x), typeof y === 'number' ? y : resolve(y)));
      },
      booleanMask(a, handle, columns) {
        const input = resolve(a), selection = resolveMask(handle);
        return register(columns === undefined ? input.booleanMask(selection) : input.booleanMask(selection, columns));
      },
      abs: a => register(abs(resolve(a))),
      add: binary(add), subtract: binary(subtract), multiply: binary(multiply), divide: binary(divide),
      matmul: (a, b) => register(matmul(resolve(a), resolve(b))),
      mean: a => mean(resolve(a)),
      std: a => std(resolve(a)),
      meanAlong: (a, axis) => register(mean(resolve(a), { axis })),
      stdAlong: (a, axis, ddof = 0) => register(std(resolve(a), { axis, ddof })),
    };
    return run(scope, compute);
  });
}

// Reuse only private imports from completed scopes. Keep a few shapes
// for alternating batches without pinning native storage between jobs.
const MatrixRef = WeakRef;
const readMatrixRef = Function.prototype.call.bind(WeakRef.prototype.deref) as
  (ref: WeakRef<InternalNdArray>) => InternalNdArray | undefined;
type ScopedMatrixSlot = { rows: number; width: number; ref: WeakRef<InternalNdArray> };
const scopedMatrices: (ScopedMatrixSlot | undefined)[] = [undefined, undefined, undefined, undefined];
let nextMatrix = 0;

function takeScopedMatrix(rows: number, width: number) {
  for (let i = 0; i < scopedMatrices.length; i++) {
    const slot = scopedMatrices[i];
    if (slot?.rows === rows && slot.width === width) {
      scopedMatrices[i] = undefined; // unavailable to nested scopes until exit
      return readMatrixRef(slot.ref);
    }
  }
  return undefined;
}

function returnScopedMatrix(slot: ScopedMatrixSlot) {
  const raw = readMatrixRef(slot.ref);
  if (!raw) return;
  stableProxyByInternal.delete(raw);
  for (let i = 0; i < scopedMatrices.length; i++) {
    const entry = scopedMatrices[i];
    if (!entry || (entry.rows === slot.rows && entry.width === slot.width)) {
      scopedMatrices[i] = slot;
      return;
    }
  }
  scopedMatrices[nextMatrix] = slot;
  nextMatrix = (nextMatrix + 1) % scopedMatrices.length;
}

/** Synchronous computation with deterministic cleanup of private Wasm arrays. */
export function withFloat64Scope<T>(
  compute: (scope: Float64Scope) => T & (T extends PromiseLike<unknown> | ScopedFloat64 | ScopedMask | ScopedIndices ? never : unknown),
): T {
  requireCallArity('withFloat64Scope', arguments.length, 1);
  if (typeof compute !== 'function' || nodeTypes.isAsyncFunction(compute)) {
    throw new TypeError('expected a synchronous computation');
  }
  return withPrivateArrays(own => {
    const { check, resolve, register, mask, resolveMask, compare, run, maskReductions, resolveOrder, stage, staged } =
      scopeHandles<ScopedFloat64, PrivateFloat64Array>('Float64', own);
    function scopedFit(a: ScopedFloat64, b: ScopedFloat64): ScopedFloat64;
    function scopedFit(a: ScopedFloat64, b: ScopedFloat64, options: { diagnostics: true }): LeastSquaresResult<ScopedFloat64>;
    function scopedFit(a: ScopedFloat64, b: ScopedFloat64, options?: { diagnostics: true }) {
      if (options === undefined) return register(lstsq(resolve(a), resolve(b)));
      const fit = lstsq(resolve(a), resolve(b), options);
      return { ...fit, coefficients: register(fit.coefficients) };
    }
    const choice = (v: ScopedOperand) => typeof v === 'number' ? v : resolve(v);
    const binary = (op: typeof add) => (a: ScopedFloat64, b: ScopedOperand) =>
      register(typeof b === 'number' ? op(resolve(a), b) : op(resolve(a), resolve(b)));
    function spectrum(z: FourierSpectrum): ScopedSpectrum {
      return { real: register(z.real), imag: register(z.imag) };
    }
    let candidate: ScopedMatrixSlot | undefined;
    let sources: { state: StableArrayState; raw: InternalNdArray }[] | undefined;
    const scope: Float64Scope = {
      from(data, shape) {
        check();
        const dimensions = normalizeShapeRankAtMost('fromFloat64Array', shape, MAX_ARRAY_RANK);
        // Eager matrix kernels would otherwise retain a second deferred source.
        if (wasmDense && dimensions.length === 2) {
          const raw = internalFromFloat64Array(data, dimensions);
          if (sensorShape(dimensions)) {
            const input = wrapFloat64Import(raw, dimensions);
            (sources ??= []).push({ state: stateByStableProxy.get(input)!, raw });
            return register(input);
          }
          if (dimensions[0] && dimensions[1]) return stage(raw, dimensions[0], dimensions[1]);
          return register(toSupported<'float64'>(raw, ownedMatrixMetadata(dimensions[0], dimensions[1])));
        }
        if (dimensions.length === 2 && !candidate && canReuseScopedMatrix()) {
          const [rows, width] = dimensions;
          const size = rows * width;
          // Bound eligibility to 64 KiBвЂ“2 MiB, one import per scope.
          if (size >= 8192 && size <= 262144) {
            const cached = takeScopedMatrix(rows, width);
            const raw = invokeSupported(() => cached
              ? refillScopedMatrix(cached, data, dimensions)
              : internalFromFloat64Array(data, dimensions));
            candidate = { rows, width, ref: new MatrixRef(raw) };
            return register(wrapFloat64Import(raw, dimensions));
          }
        }
        return register(fromFloat64Array(data, dimensions));
      },
      borrow(value) {
        check();
        requireArrayDtype('borrow', value, FLOAT64_ONLY);
        return register(value, true);
      },
      read(a) {
        const entry = staged(a);
        if (!entry) return toTypedArray(resolve(a));
        return invokeSupported(() => invokeInternalMethod<Float64Array>(entry.raw, 'toF64TypedArray'));
      },
      readRows(a, indices) {
        requireCallArity('readRows', arguments.length, 2);
        const source = resolve(a), order = resolveOrder(indices);
        return invokeSupported(() => {
          const shape = getArrayShape(source);
          if (shape.length !== 2 || order.ndim !== 1) {
            throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] readRows requires a matrix and index vector');
          }
          checkedArrayByteSize([order.size, shape[1]], 8, 'readRows');
          if (nativeReadRows) return invokeInternalMethod<Float64Array>(toInternal(source), 'readRowsF64', [toInternal(order)]);
          return toTypedArray(own(take(source, order, 0)));
        });
      },
      readFiniteColumns(a, columns, destinations) {
        requireCallArity('readFiniteColumns', arguments.length, 2, 3);
        return invokeSupported(() => readFiniteColumns(resolve(a), columns, destinations));
      },
      keep: a => resolve(a).copy(),
      slice: (a, index) => register(resolve(a).getItem(index)),
      transpose: maskReductions.transpose,
      reshape: (a, shape) => register(resolve(a).reshape(shape)),
      copy: a => register(resolve(a).copy()),
      rowMask(flags) {
        check();
        const data = own(fromUint8Array(flags, [intrinsicTypedArrayLength(flags)]));
        return mask(equal(data, 1));
      },
      equal: compare(equal), notEqual: compare(notEqual),
      less: compare(less), lessEqual: compare(lessEqual),
      greater: compare(greater), greaterEqual: compare(greaterEqual),
      isnan: a => mask(isnan(resolve(a))),
      nanvar: (a, ddof = 0) => nanvar(resolve(a), { ddof }),
      norm: a => norm(resolve(a)),
      rms: a => rms(resolve(a)),
      normAlong: (a, axis) => register(norm(resolve(a), { axis })),
      rmsAlong: (a, axis) => register(rms(resolve(a), { axis })),
      nanstd: (a, ddof = 0) => nanstd(resolve(a), { ddof }),
      nanvarAlong: (a, axis, ddof = 0) => register(nanvar(resolve(a), { axis, ddof })),
      nanmedianAlong(a, axis) {
        const entry = staged(a);
        requireSafeIntegerAxis('nanmedian', axis);
        if (!entry?.width || axis < -2 || axis > 1) return register(nanmedian(resolve(a), { axis }));
        const dim = axis < 0 ? axis + 2 : axis;
        return invokeSupported(() => {
          const result = invokeStablePercentile(entry.raw, medianLevels, dim, false, false, true);
          return stage(result, dim === 0 ? entry.width : entry.rows);
        });
      },
      nanpercentileAlong: (a, q, axis) => register(nanpercentile(resolve(a), q, { axis })),
      nanstdAlong: (a, axis, ddof = 0) => register(nanstd(resolve(a), { axis, ddof })),
      isfinite: a => mask(isfinite(resolve(a))),
      isinf: a => mask(isinf(resolve(a))),
      isposinf: a => mask(isposinf(resolve(a))),
      isneginf: a => mask(isneginf(resolve(a))),
      nanToNum: (a, options) => register(nanToNum(resolve(a), options)),
      // Keep the full scope shape static. Spreading here makes V8 add
      // every following method dynamically on every short-lived scope.
      argmin: maskReductions.argmin, argmax: maskReductions.argmax,
      clip: maskReductions.clip, argsort: maskReductions.argsort,
      readIndices: maskReductions.readIndices, take: maskReductions.take,
      takeAlongAxis: maskReductions.takeAlongAxis,
      diff: maskReductions.diff, cumsum: maskReductions.cumsum,
      isclose: maskReductions.isclose, allclose: maskReductions.allclose,
      any: maskReductions.any, all: maskReductions.all,
      countNonzero: maskReductions.countNonzero,
      logicalNot: a => mask(logicalNot(resolveMask(a))),
      logicalAnd: (a, b) => mask(logicalAnd(resolveMask(a), resolveMask(b))),
      logicalOr: (a, b) => mask(logicalOr(resolveMask(a), resolveMask(b))),
      where: (m, x, y) => register(where(resolveMask(m), choice(x), choice(y))),
      booleanMask(a, handle, columns) {
        const input = resolve(a);
        const selection = resolveMask(handle);
        const args = columns === undefined ? [selection] : [selection, columns];
        return register(callSupportedArrayMethod(toInternal(input), 'booleanMask', args, true) as PrivateFloat64Array);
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
      lstsq: scopedFit,
      qr(a) {
        const [q, r] = qr(resolve(a));
        return [register(q), register(r)];
      },
      svd(a) {
        const [u, s, vh] = svd(resolve(a));
        return [register(u), register(s), register(vh)];
      },
      fft: a => spectrum(fft(resolve(a))),
      rfft: a => spectrum(rfft(resolve(a))),
      irfft: (z, n) => register(irfft({ real: resolve(z.real), imag: resolve(z.imag) }, n)),
    };
    try {
      return run(scope, compute);
    } finally {
      // withPrivateArrays releases materialized owners. A pending source
      // or its copy-on-write replacement also owns the original snapshot.
      if (sources) for (const { state, raw } of sources) {
        if (state.pending || state.array !== raw) releasePrivateTemporary(raw);
      }
      if (candidate) returnScopedMatrix(candidate);
    }
  });
}

export interface Float64Scope extends ScopedOperations<ScopedFloat64> {
  nanmedianAlong(a: ScopedFloat64, axis: number): ScopedFloat64;
  nanpercentileAlong(a: ScopedFloat64, q: Levels, axis: number): ScopedFloat64;
  from(data: Float64Array, shape: readonly number[]): ScopedFloat64;
  borrow(value: PrivateFloat64Array): ScopedFloat64;
  read(a: ScopedFloat64): Float64Array;
  /** Gather whole matrix rows in index-vector order into an owned flat Float64Array. */
  readRows(a: ScopedFloat64, indices: ScopedIndices): Float64Array;
  /**
   * One output per selector. [[0, 1], 2] prefers column 0, falls back to 1,
   * and requires column 2. Skip a row if any selector has no finite value.
   * Supply one separate non-shared buffer per output with room for all rows.
   * Returned prefixes alias those buffers. Omit destinations for owned results.
   */
  readFiniteColumns(a: ScopedFloat64, columns: readonly (number | readonly number[])[],
    destinations?: readonly Float64Array[]): Float64Array[];
  keep(a: ScopedFloat64): PrivateFloat64Array;
  /** NumPy-style indexing. For example, slice(table, '0:4,:') selects the first four rows. */
  slice(a: ScopedFloat64, index: number | string): ScopedFloat64;
  reshape(a: ScopedFloat64, shape: number[]): ScopedFloat64;
  copy(a: ScopedFloat64): ScopedFloat64;
  where(condition: ScopedMask, x: ScopedOperand, y: ScopedOperand): ScopedFloat64;
  dot(a: ScopedFloat64, b: ScopedFloat64): ScopedFloat64;
  cov(a: ScopedFloat64): ScopedFloat64;
  corrcoef(a: ScopedFloat64): ScopedFloat64;
  cholesky(a: ScopedFloat64): ScopedFloat64;
  solve(a: ScopedFloat64, b: ScopedFloat64): ScopedFloat64;
  lstsq(a: ScopedFloat64, b: ScopedFloat64): ScopedFloat64;
  lstsq(a: ScopedFloat64, b: ScopedFloat64, options: { diagnostics: true }): LeastSquaresResult<ScopedFloat64>;
  qr(a: ScopedFloat64): [q: ScopedFloat64, r: ScopedFloat64];
  svd(a: ScopedFloat64): [u: ScopedFloat64, s: ScopedFloat64, vh: ScopedFloat64];
  /** All N frequency bins of a real input vector. Both components expire with the scope. */
  fft(a: ScopedFloat64): ScopedSpectrum;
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

/** Pearson correlation of feature columns. Matches rowvar=False in NumPy.
 * @example corrcoef(observations).item([0, 1])
 */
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

/** Diagnostics from the same factorization as the minimum-norm fit. */
export interface LeastSquaresResult<T = SupportedNdArray<'float64'>> {
  readonly coefficients: T;
  readonly rank: number;
  readonly fullColumnRank: boolean;
  /** Independent descending spectrum in the design's original units. */
  readonly singularValues: Float64Array;
  /** Singular values strictly above this threshold contribute to rank. */
  readonly cutoff: number;
  /** Largest / smallest singular value, or Infinity for empty or numerically deficient spectra. */
  readonly conditionNumber: number;
}

/** Minimum-norm Float64 least-squares coefficients. No intercept is added. */
export function lstsq(
  design: SupportedNdArray<'float64'>,
  targets: SupportedNdArray<'float64'>,
): SupportedNdArray<'float64'>;
export function lstsq(
  design: SupportedNdArray<'float64'>,
  targets: SupportedNdArray<'float64'>,
  options: { diagnostics: true },
): LeastSquaresResult;
export function lstsq(
  design: SupportedNdArray<'float64'>,
  targets: SupportedNdArray<'float64'>,
  options?: { diagnostics: true },
): SupportedNdArray<'float64'> | LeastSquaresResult {
  requireCallArity('lstsq', arguments.length, 2, 3);
  return invokeSupported(() => {
    if (options !== undefined && snapshotOptions('lstsq', options, ['diagnostics'])?.diagnostics !== true) {
      throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] lstsq expects { diagnostics: true }');
    }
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
    if (options !== undefined) {
      const report = new Float64Array(3 + Math.min(rows, columns));
      const fit = invokeLstsqDiagnostics(toInternal(design), toInternal(targets), report);
      return {
        coefficients: toSupported<'float64'>(fit, tier === 'wasm' && rhs.length === 1 ? vectorMetadata(columns) : undefined),
        rank: report[0], fullColumnRank: report[0] === columns,
        cutoff: report[1], conditionNumber: report[2], singularValues: report.slice(3),
      };
    }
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

/** Multiply matching floating dtypes. Two vectors produce a rank-zero array.
 * @example matmul(array([1, 2]), array([3, 4])).item() // 11
 */
export const matmul: PublicMatmulOperation = ((...args: unknown[]) => {
  requireCallArity('matmul', args.length, 2);
  const [a, b] = args as [SupportedNdArray, SupportedNdArray];
  return invokeSupported(() => {
    const input = stateByStableProxy.get(a)?.pending;
    // Very narrow contractions can switch accumulation kernels with
    // the row count. Preserve the ordinary whole-product rounding.
    if (input?.kind === 'columns' && input.center && input.width >= 3 && stateByStableProxy.has(b)) {
      const weights = toInternal(b);
      const meta = readStableArrayMetadata(weights);
      if (meta.dtype === 'float64' && meta.ndim === 2 && meta.isCContiguous
          && meta.shape[0] === input.width && meta.shape[1] > 0 && meta.shape[1] <= 16
          && (nativeColumns || meta.shape[1] === 2)) {
        const values = invokeInternalMethod<Float64Array>(weights, 'toF64TypedArray');
        if (sensorFusion && ((input.width === 4 && meta.shape[1] === 2) || nativeColumns?.energy)) {
          return pendingMatrix({ kind: 'projection', data: input.data, center: input.center, weights: values });
        }
        const data = nativeColumns!.product(input.data, input.center, values);
        return pendingMatrix({ kind: 'scores', data, width: meta.shape[1] });
      }
    }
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
      if (![1, 2].includes(leftShape.length) || ![1, 2].includes(rightShape.length)) {
        throw new NdarxError('NDARX_E_VALUE', `Float32 matmul expects vectors or matrices. Received [${leftShape}] and [${rightShape}].`);
      }
      requireContractedAxesMatch('matmul', leftShape, rightShape);
      return float32VectorProduct(toInternal(a), toInternal(b), leftShape, rightShape);
    }
    if (leftShape.length === 2 && rightShape.length === 2) {
      for (const [name, operand] of [['left', a], ['right', b]] as const) {
        const metadata = readStableArrayMetadata(toInternal(operand));
        if (!metadata.isCContiguous && !metadata.isFContiguous) {
          throw new NdarxError('NDARX_E_VALUE',
            `[NDARX_E_VALUE] matmul ${name} operand [${metadata.shape}] requires a C- or F-contiguous rank-2 array. Use .copy() on the strided view.`);
        }
      }
    } else {
      requireCContiguous('matmul left operand', a);
      requireCContiguous('matmul right operand', b);
    }
    requireSupportedMatmulShapes(leftShape, rightShape);
    requireContractedAxesMatch('matmul', leftShape, rightShape);
    const product = invokeStableBinaryKernel('matmul', toInternal(a), toInternal(b));
    const metadata = dtype === 'float64' && leftShape.length === 2
      ? rightShape.length === 2
        ? ownedMatrixMetadata(leftShape[0], rightShape[1])
        : vectorMetadata(leftShape[0])
      : undefined;
    return toSupported<'float64'>(product, metadata);
  });
}) as PublicMatmulOperation;

// Insert singleton dimensions as views and use exactly the same Float32
// accumulation as the matrix kernel. Only the reshaped result escapes.
function float32VectorProduct(a: InternalNdArray, b: InternalNdArray, left: readonly number[], right: readonly number[]) {
  requireCOrFContiguous('matmul left operand', a);
  requireCOrFContiguous('matmul right operand', b);
  let row: InternalNdArray | undefined, column: InternalNdArray | undefined, product: InternalNdArray | undefined;
  try {
    if (left.length === 1) row = invokeInternalMethod(a, 'reshape', [[1, left[0]]]);
    if (right.length === 1) column = invokeInternalMethod(b, 'reshape', [[right[0], 1]]);
    product = invokeStableBinaryKernel('matmul', row ?? a, column ?? b);
    const shape = row && column ? [] : row ? [right[1]] : [left[0]];
    return toSupported<'float32'>(invokeInternalMethod(product, 'reshape', [shape]));
  } finally {
    if (tier === 'wasm') {
      if (product) releasePrivateTemporary(product);
      if (column) releasePrivateTemporary(column);
      if (row) releasePrivateTemporary(row);
    }
  }
}

export function tolist(array: CoordinateTable): number[][];
export function tolist(array: IndexVector): number[];
export function tolist<D extends SupportedDType>(array: SupportedNdArray<D>): SupportedList<D extends 'bool' ? boolean : number>;
export function tolist<D extends SupportedDType>(array: SupportedNdArray<D>): SupportedList<D extends 'bool' ? boolean : number> {
  return invokeSupported(() => {
    requireCallArity('tolist', arguments.length, 1);
    return stableTolist(toInternal(array)) as SupportedList<D extends 'bool' ? boolean : number>;
  });
}
