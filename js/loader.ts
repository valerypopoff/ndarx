/**
 * Binding loader with native-first, Wasm-fallback strategy.
 *
 * Tier 1: Try to load the native .node addon (fastest вЂ” BLAS, SIMD, threading)
 * Tier 2: Fall back to the WebAssembly build (portable вЂ” ~2-5x slower)
 *
 * This module is the single point of entry for all binding access.
 * It re-exports everything the native or wasm binding provides so that
 * downstream modules (js/index.ts, js/api.ts) can import from here
 * instead of directly from '../index.js'.
 */

import { join } from 'path';
import { availableParallelism } from 'node:os';
import { generatedBuildIdentity } from './build-identity.js';
import { largeSnapshotBytes, withDenseHeadroom, withSnapshotCleanup } from './dense-snapshot.js';
import type { INdArray } from './ndarray.js';
import type { NativeFallbackReason } from './diagnostics.js';
import { normalizeNdarxError } from './errors.js';
import { __setNativeArenaHooks, currentArena, activeArenaDepth } from './arena.js';
import {
  __setNativePromoter,
  NdArrayLite,
  isNdArrayLite,
  liteStorageOverlaps,
  promote,
} from './ndarray-lite.js';
import {
  MAX_ARRAY_RANK,
  MAX_JS_NUMBER_STAGING_ELEMENTS,
  checkedArrayByteSize,
  checkedJsNumberStagingSize,
  checkedShapeProduct,
  intrinsicTypedArrayBuffer,
  intrinsicTypedArrayLength,
  intrinsicTypedArrayName,
  isSharedArrayBuffer,
  snapshotNumberVector,
  validateShapeVector,
} from './allocation-guards.js';
import {
  parseForceWasm,
  wasmLoadCandidates,
  type WasmTierFlavor,
} from './loader-strategy.js';

type RawBinding = Record<string, unknown> & {
  __ndarxBuildIdentity?: unknown;
  NdArray?: new (...args: unknown[]) => object;
  arenaEnter?: () => void;
  arenaExit?: () => void;
  array?: (data: number[], shape: number[], dtype?: string | null) => INdArray;
};

// Resolve project root: works from both js/ (vitest source) and dist/ (compiled)
// __dirname is always available in Node.js CJS modules.
const _projectRoot = join(__dirname, '..');

let binding: RawBinding | null = null;
let bindingTier: 'native' | 'wasm' | null = null;
let bindingWasmFlavor: WasmTierFlavor | null = null;
let loadError: Error | null = null;
let nativeLoadError: Error | null = null;
const forceWasm = parseForceWasm(process.env);

// --- Tier 1: Native addon ---
if (!forceWasm) {
  try {
    // The napi-rs auto-generated index.js handles platform detection
    // and loads the correct .node binary.
    binding = require(join(_projectRoot, 'index.js')) as RawBinding;
    bindingTier = 'native';
  } catch (e) {
    loadError = e instanceof Error ? e : new Error(String(e));
    nativeLoadError = loadError;
  }
}

// --- Tier 2: Wasm fallback ---
if (!binding) {
  const wasmErrors: Error[] = [];
  for (const candidate of wasmLoadCandidates(_projectRoot)) {
    try {
      // wasm-pack output with --target nodejs produces CJS modules.
      // We probe relaxed-simd/simd/scalar artifacts in this order.
      binding = require(candidate.modulePath) as RawBinding;
      bindingTier = 'wasm';
      bindingWasmFlavor = candidate.flavor;
      loadError = null;
      break;
    } catch (wasmError) {
      wasmErrors.push(
        wasmError instanceof Error ? wasmError : new Error(String(wasmError)),
      );
    }
  }
  // Both tiers failed вЂ” keep the original native error as primary.
  if (!binding && !loadError && wasmErrors.length > 0) {
    loadError = wasmErrors[0];
  }
}

if (!binding) {
  const failureSummary = forceWasm
    ? 'The WebAssembly binding could not be loaded (native loading was skipped).'
    : 'Neither the native addon nor the WebAssembly fallback could be loaded.';
  const primaryErrorLabel = forceWasm ? 'Wasm error:' : 'Native error:';
  const msg = [
    'Failed to load ndarx binding.',
    '',
    failureSummary,
    ...(forceWasm
      ? ['', 'NDARX_FORCE_WASM is enabled; native loading was skipped.']
      : []),
    '',
    primaryErrorLabel,
    loadError?.message ?? 'unknown',
    '',
    ...(forceWasm ? [
      'Remove NDARX_FORCE_WASM to allow native loading, or install a root archive built with Wasm.',
    ] : [
      'In a standalone app, install the matching native platform archive alongside ndarx,',
      'or use a root archive built with Wasm. A native checkout build alone does not bundle the addon.',
    ]),
    'Run build commands in the ndarx source checkout only.',
    forceWasm ? 'Run `npm run build:wasm` before packing again.'
      : 'Run `npm run build:debug`, then `npm run create:app -- ../my-app` for a new local app.',
  ].join('\n');
  throw new Error(msg);
}

type RawBinaryBinding = (a: INdArray, b: INdArray) => INdArray;
type RawScalarLeftBinding = (scalar: number, b: INdArray) => INdArray;
type RawBinaryIntoBinding = (a: INdArray, b: INdArray, out: INdArray) => void;
type RawUnaryBinding = (a: INdArray) => INdArray;
type RawUnaryIntoBinding = (a: INdArray, out: INdArray) => void;
type RawScalarReductionBinding = (a: INdArray) => number;

__setNativeArenaHooks(
  typeof binding.arenaEnter === 'function' ? binding.arenaEnter.bind(binding) : null,
  typeof binding.arenaExit === 'function' ? binding.arenaExit.bind(binding) : null,
);

// ---------------------------------------------------------------------------
// P3-B: Arena-aware auto-tracking
//
// When an Arena scope is active, register newly-created NdArray instances so
// the user can release intermediate references via `arena.free()`.
// ---------------------------------------------------------------------------

const NdArrayClass = binding.NdArray as
  | (new (...args: unknown[]) => object)
  | undefined;

const isNdArrayInstance = (value: unknown): value is object => {
  if (!NdArrayClass || value === null || value === undefined) return false;
  return value instanceof NdArrayClass;
};

// `instanceof` alone is not a brand check: a Proxy can spoof a backend
// prototype. Record only arrays returned by trusted binding calls/methods and
// use this unforgeable identity at the supported-facade boundary.
const trustedNdArrays = new WeakSet<object>();

const trustNdArrayResults = <T>(value: T): T => {
  if (isNdArrayInstance(value)) {
    trustedNdArrays.add(value);
  } else if (Array.isArray(value)) {
    for (const item of value) {
      if (isNdArrayInstance(item)) trustedNdArrays.add(item);
    }
  }
  return value;
};

export const isTrustedNdArray = (value: unknown): value is object =>
  value !== null && typeof value === 'object' && trustedNdArrays.has(value);

const STABLE_BACKEND_PROPERTIES = [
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

const STABLE_BACKEND_METHODS = [
  'argmaxAll',
  'argmaxAxis',
  'argminAll',
  'argminAxis',
  'astype',
  'booleanMask',
  'broadcastTo',
  'clip',
  'copy',
  'filterRows',
  'flatten',
  'getItem',
  'item',
  'maxAll',
  'maxAxis',
  'mayShareMemory',
  'meanAll',
  'meanAxis',
  'metadata',
  'minAll',
  'minAxis',
  'nanmaxAll',
  'nanmaxAxis',
  'nanmeanAll',
  'nanmeanAxis',
  'nanminAll',
  'nanminAxis',
  'nansumAll',
  'nansumAxis',
  'prodAll',
  'prodAxis',
  'reshape',
  'sharesMemory',
  'sensorEnergy',
  'sensorMeans',
  'sensorScores',
  'stableArgsort', 'gatherIndices', 'toI32TypedArray', 'readRowsF64',
  'diff', 'cumsum',
  'normAll',
  'normAxis',
  'rmsAll',
  'rmsAxis',
  'nanSpreadAll',
  'nanSpreadAxis',
  'stdAll',
  'stdAxis',
  'sumAll',
  'sumAxis',
  'take',
  'transposeAxes',
  'toF32TypedArray',
  'toF64Array',
  'toF64TypedArray',
  'toF64TypedArrayInto',
  'finiteColumnPair',
  'refillF64',
  'snapshotForAdd',
  'addIntoF64',
  'copyF64Into',
  'addToF64',
  'toUint8ClampedArray',
  'varAll',
  'varAxis',
] as const;

export type StableBackendProperty = typeof STABLE_BACKEND_PROPERTIES[number];
export type StableBackendMethod = typeof STABLE_BACKEND_METHODS[number];

const findPrototypeDescriptor = (
  name: string,
): PropertyDescriptor | undefined => {
  let prototype = NdArrayClass?.prototype as object | null | undefined;
  while (prototype !== null
      && prototype !== undefined
      && prototype !== Object.prototype) {
    const descriptor = Reflect.getOwnPropertyDescriptor(prototype, name);
    if (descriptor !== undefined) return descriptor;
    prototype = Reflect.getPrototypeOf(prototype);
  }
  return undefined;
};

// Capture the backend's original accessors and methods before the experimental
// entry point can install or callers can mutate compatibility descriptors.
// The WeakSet receiver check is the unforgeable part of this boundary;
// `instanceof` is deliberately insufficient here.
const stableBackendGetters = new Map<StableBackendProperty, (this: object) => unknown>();
for (const name of STABLE_BACKEND_PROPERTIES) {
  const getter = findPrototypeDescriptor(name)?.get;
  if (typeof getter === 'function') stableBackendGetters.set(name, getter);
}

const stableBackendMethods = new Map<StableBackendMethod, (this: object, ...args: unknown[]) => unknown>();
for (const name of STABLE_BACKEND_METHODS) {
  const method = findPrototypeDescriptor(name)?.value;
  if (typeof method === 'function') {
    stableBackendMethods.set(name, method as (this: object, ...args: unknown[]) => unknown);
  }
}

const intrinsicApply = Reflect.apply;

/** @internal Older native builds keep the eager binary kernel. */
export const nativeVectorAdd = bindingTier === 'native'
  && stableBackendMethods.has('snapshotForAdd') && stableBackendMethods.has('addToF64');
export const nativeReadRows = bindingTier === 'native' && stableBackendMethods.has('readRowsF64');
export const nativeCopyInto = bindingTier === 'native' && stableBackendMethods.has('copyF64Into');
export const wasmCopyInto = bindingTier === 'wasm' && stableBackendMethods.has('toF64TypedArrayInto');
export const wasmFinitePair = bindingTier === 'wasm' && stableBackendMethods.has('finiteColumnPair');
export const nativeAddInto = bindingTier === 'native' && stableBackendMethods.has('addIntoF64');
export const nativeStandardizedGram = bindingTier === 'native' && typeof binding.standardizedGramF32 === 'function'
  ? binding.standardizedGramF32 as (data: Float32Array, means: Float32Array, scales: Float32Array) => Float32Array
  : undefined;
// Older addons and Wasm use the JS projection tree.
export const nativeProjectionSums = bindingTier === 'native' && typeof binding.projectionSquareSums === 'function'
  ? binding.projectionSquareSums as (data: Float64Array, means: Float64Array, weights: Float64Array) => number[]
  : undefined;
export const nativeProjectionSums64 = bindingTier === 'native' && typeof binding.projectionSquareSums64 === 'function'
  ? binding.projectionSquareSums64 as typeof nativeProjectionSums
  : undefined;
export const hasRowMask = stableBackendMethods.has('filterRows');

const requireTrustedBackendReceiver = (receiver: unknown): object => {
  if (!isTrustedNdArray(receiver)) {
    throw new TypeError('expected a trusted backend NdArray receiver');
  }
  return receiver;
};

/** @internal Read a captured backend property from an unforgeably branded receiver. */
export const readStableBackendProperty = (
  receiver: unknown,
  name: StableBackendProperty,
): unknown => {
  const target = requireTrustedBackendReceiver(receiver);
  const getter = stableBackendGetters.get(name);
  if (getter === undefined) throw new Error(`backend NdArray property ${name} is unavailable`);
  return trustNdArrayResults(intrinsicApply(getter, target, []));
};

/** @internal Invoke a captured backend method and brand only that verified result. */
export const invokeStableBackendMethod = (
  receiver: unknown,
  name: StableBackendMethod,
  args: readonly unknown[] = [],
): unknown => {
  const target = requireTrustedBackendReceiver(receiver);
  const method = stableBackendMethods.get(name);
  if (method === undefined) throw new Error(`backend NdArray method ${name} is unavailable`);
  return trustNdArrayResults(intrinsicApply(method, target, args));
};

const trackArenaResultIn = <T>(value: T, arena: ReturnType<typeof currentArena>): T => {
  if (!arena) return value;
  if (isNdArrayInstance(value)) {
    arena.track(value);
    return value;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const item = value[i];
      if (isNdArrayInstance(item)) arena.track(item);
    }
  }
  return value;
};

const isNumberArray = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((v) => typeof v === 'number' && Number.isFinite(v));

const normalizeFancyIndex = (index: number, size: number): number => {
  if (!Number.isInteger(index)) {
    throw new Error(`fancy index must be an integer, got ${index}`);
  }
  const idx = index < 0 ? index + size : index;
  if (idx < 0 || idx >= size) {
    throw new Error(`index ${index} is out of bounds for axis with size ${size}`);
  }
  return idx;
};

const asNumberArray = (v: number[] | Float64Array): number[] =>
  Array.isArray(v) ? v : Array.from(v);

type UnaryFallbackInput = {
  readonly dtype: string;
  readonly shape: readonly number[];
  toF64Array(): number[] | Float64Array;
};

const FLOAT_OUTPUT_DTYPES = new Set(['float16', 'float32', 'float64']);

const unaryOutputDType = (dtype: string): string =>
  FLOAT_OUTPUT_DTYPES.has(dtype) ? dtype : 'float64';

const isWasmUnreachableTrap = (error: unknown): boolean =>
  bindingTier === 'wasm'
  && error instanceof Error
  && /unreachable/i.test(error.message);

const unaryFallbackCompute = (
  input: UnaryFallbackInput,
  op: 'exp' | 'log',
): INdArray => {
  const src = asNumberArray(input.toF64Array());
  const out = src.map((x) => (op === 'exp' ? Math.exp(x) : Math.log(x)));
  const result = trustNdArrayResults((binding.array as (
    data: number[],
    shape: number[],
    dtype?: string | null,
  ) => INdArray)(out, Array.from(input.shape), unaryOutputDType(String(input.dtype))));
  if (activeArenaDepth === 0) return result;
  return trackArenaResultIn(result, currentArena());
};

const promoteNdArrayLiteArgs = (args: IArguments): unknown[] | IArguments => {
  let promoted: unknown[] | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    let next: unknown = a;
    if (Array.isArray(a)) {
      let nextArray: unknown[] | undefined;
      for (let j = 0; j < a.length; j++) {
        const item = promote(a[j]);
        if (item !== a[j]) {
          nextArray ??= a.slice();
          nextArray[j] = item;
        }
      }
      if (nextArray !== undefined) next = nextArray;
    } else {
      next = promote(a);
    }
    if (next !== a) {
      promoted ??= Array.from(args) as unknown[];
      promoted[i] = next;
    }
  }
  return promoted ?? args;
};

const wrapPrototypeMethod = (name: string, promoteLiteArguments = true): void => {
  if (!NdArrayClass) return;
  const proto = NdArrayClass.prototype as Record<string, unknown>;
  const fn = proto[name];
  if (typeof fn !== 'function') return;
  if ((fn as { __ndarxArenaWrapped?: boolean }).__ndarxArenaWrapped) return;

  const wrapped = function wrappedMethod(this: unknown): unknown {
    try {
      preflightPrototypeVectorArguments(name, this, arguments);
      const args = promoteLiteArguments ? promoteNdArrayLiteArgs(arguments) : arguments;
      const result = trustNdArrayResults(
        (fn as (...inner: unknown[]) => unknown).apply(this, args as unknown as unknown[]),
      );
      if (activeArenaDepth === 0) return result;
      return trackArenaResultIn(result, currentArena());
    } catch (error) {
      throw normalizeNdarxError(error);
    }
  };
  Object.defineProperty(wrapped, '__ndarxArenaWrapped', { value: true });
  proto[name] = wrapped;
};

const AXIS_VECTOR_METHODS = new Set([
  'sumAxis', 'meanAxis', 'minAxis', 'maxAxis', 'argminAxis', 'argmaxAxis', 'prodAxis',
  'nansumAxis', 'nanmeanAxis', 'nanminAxis', 'nanmaxAxis', 'varAxis', 'stdAxis', 'nanSpreadAxis', 'normAxis', 'rmsAxis',
]);

const preflightPrototypeVectorArguments = (
  name: string,
  receiver: unknown,
  args: IArguments,
): void => {
  const ndim = Number((receiver as { ndim?: unknown } | null)?.ndim);
  const rankLimit = Number.isSafeInteger(ndim) && ndim >= 0
    ? Math.min(ndim, MAX_ARRAY_RANK)
    : MAX_ARRAY_RANK;

  if (AXIS_VECTOR_METHODS.has(name) && Array.isArray(args[0])) {
    args[0] = snapshotNumberVector(args[0], `${name} axis`, rankLimit);
  } else if (name === 'moveAxis') {
    if (Array.isArray(args[0])) {
      args[0] = snapshotNumberVector(args[0], 'moveAxis source', rankLimit);
    }
    if (Array.isArray(args[1])) {
      args[1] = snapshotNumberVector(args[1], 'moveAxis destination', rankLimit);
    }
  } else if (name === 'reshape' || name === 'broadcastTo') {
    if (Array.isArray(args[0])) {
      args[0] = snapshotNumberVector(args[0], `${name} shape`);
    }
  } else if (name === 'transposeAxes' || name === 'item' || name === 'setItemScalar') {
    if (Array.isArray(args[0])) {
      args[0] = snapshotNumberVector(args[0], `${name} metadata`, rankLimit);
    }
  } else if (name === 'take' && Array.isArray(args[0])) {
    args[0] = snapshotNumberVector(
      args[0],
      'take indices',
      MAX_JS_NUMBER_STAGING_ELEMENTS,
    );
  }
};

const wrapPrototypeGetter = (name: string): void => {
  if (!NdArrayClass) return;
  const proto = NdArrayClass.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, name);
  if (!desc?.get) return;
  if ((desc.get as { __ndarxArenaWrapped?: boolean }).__ndarxArenaWrapped) return;

  const origGet = desc.get;
  const wrappedGet = function (this: unknown) {
    try {
      const result = trustNdArrayResults(origGet.call(this));
      if (activeArenaDepth === 0) return result;
      return trackArenaResultIn(result, currentArena());
    } catch (error) {
      throw normalizeNdarxError(error);
    }
  };
  Object.defineProperty(wrappedGet, '__ndarxArenaWrapped', { value: true });
  Object.defineProperty(proto, name, {
    get: wrappedGet,
    set: desc.set,
    enumerable: desc.enumerable,
    configurable: true,
  });
};

// ---------------------------------------------------------------------------
// Extract raw (unwrapped) bindings BEFORE arena wrapping mutates binding[name].
// These are used by ufunc.ts and other hot paths that handle promotion
// themselves (e.g. ensureNativeUfunc before calling these).
// ---------------------------------------------------------------------------
const _rawAddBinding = binding.add as RawBinaryBinding | undefined;
const _rawSubtractBinding = binding.subtract as RawBinaryBinding | undefined;
const _rawMultiplyBinding = binding.multiply as RawBinaryBinding | undefined;
const _rawDivideBinding = binding.divide as RawBinaryBinding | undefined;
const _rawZerosBinding = binding.zeros as
  (shape: number[], dtype?: string | null) => INdArray;
const rawFull = binding.full as (shape: number[], value: number, dtype: string) => INdArray;
const _rawFromFloat64Array = binding.fromFloat64Array as
  (data: Float64Array, shape: number[]) => INdArray;
const _rawAddInto = binding.addInto as RawBinaryIntoBinding | undefined;
const _rawSubtractInto = binding.subtractInto as RawBinaryIntoBinding | undefined;
const _rawMultiplyInto = binding.multiplyInto as RawBinaryIntoBinding | undefined;
const _rawDivideInto = binding.divideInto as RawBinaryIntoBinding | undefined;
const _rawNegative = binding.negative as RawUnaryBinding | undefined;
const _rawAbs = binding.abs as RawUnaryBinding | undefined;
const _rawSqrt = binding.sqrt as RawUnaryBinding | undefined;
const _rawExp = binding.exp as RawUnaryBinding | undefined;
const _rawLog = binding.log as RawUnaryBinding | undefined;
const _rawNegativeInto = binding.negativeInto as RawUnaryIntoBinding | undefined;
const _rawAbsInto = binding.absInto as RawUnaryIntoBinding | undefined;
const _rawSqrtInto = binding.sqrtInto as RawUnaryIntoBinding | undefined;
const _rawExpInto = binding.expInto as RawUnaryIntoBinding | undefined;
const _rawLogInto = binding.logInto as RawUnaryIntoBinding | undefined;
const _rawKernelFma = binding.kernelFma as
  | ((a: INdArray, b: INdArray, c: INdArray) => INdArray)
  | undefined;
const rawPercentileVector = binding.percentileVectorWithPolicy as (
  a: Float64Array, levels: number[], keep: boolean, list: boolean, omitNaN: boolean,
) => INdArray;
const rawPercentile = binding.linearPercentileWithPolicy as (
  a: INdArray, levels: number[], axis: number, keep: boolean, list: boolean, omitNaN: boolean,
) => INdArray;
const rawQuantileVector = binding.quantileVectorWithPolicy as typeof rawPercentileVector;
const rawQuantile = binding.linearQuantileWithPolicy as typeof rawPercentile;
const rawStableQr = binding.linalgQr as RawQrBinding;
const rawLstsqDiagnostics = binding.linalgLstsqDiagnostics as Function;
const rawStableSvd = binding.linalgSvd as RawSvdBinding;
// Only for non-escaping results owned by a synchronous operation.
const wasmFree = bindingTier === 'wasm' ? findPrototypeDescriptor('free')?.value : undefined;
export function releasePrivateTemporary(value: unknown): void {
  if (wasmFree) intrinsicApply(wasmFree, requireTrustedBackendReceiver(value), []);
}

// Windows Node 22 regressed on short contended runs. Keep the numeric
// fallback on that runtime and on platforms outside the measured matrix.
const denseXYZRuntime = process.arch === 'x64' && (
  (process.platform === 'win32' && process.versions.node.startsWith('24.')) ||
  (process.platform === 'linux' && /^(22|24)\./.test(process.versions.node))
);
export const selectDenseXYZ = bindingTier === 'wasm' && denseXYZRuntime
  && typeof binding.selectDenseXYZ === 'function'
  ? binding.selectDenseXYZ as (input: Float32Array, aligned: Float32Array, selected: Float32Array,
      zMin: number, zMax: number, qMin: number, qMax: number) => number
  : undefined;

const rawFrameFilter = binding.filterRealFrame as Function | undefined;
const rawInverseRealSpectrum = binding.inverseRealSpectrum as Function;
const rawRealSpectrum = binding.realSpectrum as Function;
const rawFourierTransform = binding.fourierTransform as Function;
const _rawStableMatrixKernels = {
  corrcoef: binding.linalgCorrcoef as RawUnaryBinding,
  cov: binding.linalgCov as RawUnaryBinding,
  cholesky: binding.linalgCholesky as RawUnaryBinding,
} as const;
const rawMask = { isfinite: binding.isfinite as RawUnaryBinding, logicalNot: binding.logicalNot as RawUnaryBinding };
const rawWhere = binding.where as (condition: INdArray, x: INdArray, y: INdArray) => INdArray;
const _rawStableBinaryKernels = {
  logicalAnd: binding.logicalAnd as RawBinaryBinding,
  logicalOr: binding.logicalOr as RawBinaryBinding,
  add: binding.add as RawBinaryBinding,
  subtract: binding.subtract as RawBinaryBinding,
  multiply: binding.multiply as RawBinaryBinding,
  divide: binding.divide as RawBinaryBinding,
  power: binding.power as RawBinaryBinding,
  equal: binding.equal as RawBinaryBinding,
  notEqual: binding.notEqual as RawBinaryBinding,
  less: binding.less as RawBinaryBinding,
  lessEqual: binding.lessEqual as RawBinaryBinding,
  greater: binding.greater as RawBinaryBinding,
  greaterEqual: binding.greaterEqual as RawBinaryBinding,
  dot: binding.dot as RawBinaryBinding,
  solve: binding.linalgSolve as RawBinaryBinding,
  lstsq: binding.linalgLstsq as RawBinaryBinding,
  matmul: binding.matmul as RawBinaryBinding,
} as const;
export type StableBinaryKernel = keyof typeof _rawStableBinaryKernels;
const _rawStableScalarRightKernels = {
  add: binding.addScalar as RawScalarBinaryBinding,
  subtract: binding.subtractScalar as RawScalarBinaryBinding,
  multiply: binding.multiplyScalar as RawScalarBinaryBinding,
  divide: binding.divideScalar as RawScalarBinaryBinding,
  power: binding.powerScalar as RawScalarBinaryBinding,
} as const;
const _rawStableScalarLeftKernels = {
  add: binding.addScalarLeft as RawScalarLeftBinding,
  subtract: binding.subtractScalarLeft as RawScalarLeftBinding,
  multiply: binding.multiplyScalarLeft as RawScalarLeftBinding,
  divide: binding.divideScalarLeft as RawScalarLeftBinding,
  power: binding.powerScalarLeft as RawScalarLeftBinding,
} as const;
export type StableScalarBinaryKernel = keyof typeof _rawStableScalarRightKernels;
const _rawKernelFftInto = binding.kernelFftInto as
  | ((real: INdArray, imag: INdArray, outReal: INdArray, outImag: INdArray) => void)
  | undefined;
const _rawKernelFftRealInto = binding.kernelFftRealInto as
  | ((real: INdArray, outReal: INdArray, outImag: INdArray) => void)
  | undefined;
const _rawKernelRfftInto = binding.kernelRfftInto as
  | ((real: INdArray, outReal: INdArray, outImag: INdArray) => void)
  | undefined;
const _rawBinaryUfuncDispatchCandidate = (
  binding.binaryUfunc ?? binding.binaryUfuncDispatch ?? null
) as ((op: number, a: INdArray, b: INdArray) => INdArray) | null;
const _rawBinaryUfuncDispatch = typeof _rawBinaryUfuncDispatchCandidate === 'function'
  ? _rawBinaryUfuncDispatchCandidate
  : null;
const _rawSumAllScalar = binding.sumAllScalar as RawScalarReductionBinding | undefined;
const _rawMeanAllScalar = binding.meanAllScalar as RawScalarReductionBinding | undefined;
const _rawMinAllScalar = binding.minAllScalar as RawScalarReductionBinding | undefined;
const _rawMaxAllScalar = binding.maxAllScalar as RawScalarReductionBinding | undefined;

const ARENA_RESULT_FUNCTIONS = [
  // Creation
  'zeros', 'ones', 'empty', 'fromFloat32Array', 'fromFloat64Array', 'fromInt32Array', 'fromUint8Array', 'array', 'linspace', 'full',
  'eye', 'diag', 'tril', 'triu',
  // Ufuncs / comparisons
  'addScalar', 'subtractScalar', 'multiplyScalar', 'divideScalar', 'power', 'powerScalar',
  'negative', 'abs', 'sqrt', 'exp', 'log',
  'equal', 'notEqual', 'less', 'lessEqual', 'greater', 'greaterEqual',
  // Linalg / where / clip
  'dot', 'matmul', 'matmulUint8', 'denseFloat64', 'denseRead', 'where', 'clipArray',
  // Sort / concat
  'sort', 'argsort', 'searchsorted',
  'concatenate', 'stack', 'vstack', 'hstack', 'split', 'splitEqual',
  // Linalg namespace functions
  'percentileVectorWithPolicy', 'linearPercentileWithPolicy', 'quantileVectorWithPolicy', 'linearQuantileWithPolicy', 'fourierTransform', 'realSpectrum', 'inverseRealSpectrum', 'linalgCorrcoef', 'linalgCov', 'linalgSolve', 'linalgInv', 'linalgSvd', 'linalgQr', 'linalgCholesky', 'linalgLstsq', 'linalgPinv', 'linalgEigvalsComplex',
  // 5.1 native hot-path kernels
  'kernelQuantileAll', 'kernelQuantileAxis', 'kernelHistogramFromEdges',
  'kernelRavelMultiIndex', 'kernelUnravelIndex', 'kernelVecdot',
  'kernelFma',
  'kernelRandomRand', 'kernelRandomRandn', 'kernelRandomRandint',
  'kernelRandomExponential', 'kernelRandomStandardT', 'kernelRandomMultivariateNormal',
  // FFT kernels
  'kernelFft', 'kernelFftRealInto', 'kernelIfft', 'kernelRfft', 'kernelIrfft',
  // Trig / transcendental / rounding kernels
  'kernelSin', 'kernelCos', 'kernelTan',
  'kernelAsin', 'kernelAcos', 'kernelAtan',
  'kernelSinh', 'kernelCosh', 'kernelTanh',
  'kernelAsinh', 'kernelAcosh', 'kernelAtanh',
  'kernelExp2', 'kernelLog2', 'kernelLog10', 'kernelLog1p', 'kernelExpm1',
  'kernelFloor', 'kernelCeil', 'kernelRound', 'kernelTrunc',
  'kernelSign', 'kernelSquare', 'kernelReciprocal', 'kernelCbrt',
];

const ARENA_RESULT_METHODS = [
  'reshape', 'copy', 'clip', 'astype',
  'transposeAxes', 'swapAxes', 'moveAxis', 'broadcastTo',
  'sliceAxis', 'indexAxis', 'getItem', 'getItemSpecs',
  'booleanMask', 'take', 'flatten',
  'sumAxis', 'meanAxis', 'minAxis', 'maxAxis', 'argminAxis', 'argmaxAxis', 'prodAxis',
  'nansumAxis', 'nanmeanAxis', 'nanminAxis', 'nanmaxAxis',
  'varAxis', 'stdAxis', 'nanSpreadAxis', 'normAxis', 'rmsAxis', 'stableArgsort', 'gatherIndices', 'diff', 'cumsum', 'cumprod',
];

// Methods that accept NdArray arguments but aren't arena-tracked вЂ” still need arg promotion.
const NDARRAY_ARG_METHODS = [
  'sharesMemory', 'mayShareMemory',
  'setSliceArray', 'setBooleanMaskScalar', 'setItem',
  'addInPlace', 'subtractInPlace', 'multiplyInPlace', 'divideInPlace',
];

// These internal writers accept a destination array, but promoting a Lite
// destination would write into a detached native copy rather than the caller's
// buffer. Wrap only for consistent error normalization.
const DIRECT_OUTPUT_METHODS = ['cumsumInto', 'cumprodInto'];

// ---------------------------------------------------------------------------
// P1-C: JS-side metadata caching
//
// Shape, strides, dtype, ndim, size, and nbytes are immutable for a given
// NdArray instance (mutations change data values, not array metadata).
// Caching them on the JS side eliminates ~0.57 Вµs FFI cost per repeated
// access вЂ” critical for tight loops like `for (let i = 0; i < a.shape[0]; i++)`.
// ---------------------------------------------------------------------------

const _shapeCache = new WeakMap<object, readonly number[]>();
const _stridesCache = new WeakMap<object, readonly number[]>();
const _dtypeCache = new WeakMap<object, string>();
const _ndimCache = new WeakMap<object, number>();
const _sizeCache = new WeakMap<object, number>();
const _nbytesCache = new WeakMap<object, number>();
const _itemSizeCache = new WeakMap<object, number>();
const _isViewCache = new WeakMap<object, boolean>();
const _isCContiguousCache = new WeakMap<object, boolean>();
const _isFContiguousCache = new WeakMap<object, boolean>();

const buildNestedList = (
  flat: number[],
  shape: readonly number[],
  depth: number,
  offset: number,
): unknown => {
  const dimSize = shape[depth];

  if (depth === shape.length - 1) {
    return flat.slice(offset, offset + dimSize);
  }

  const innerSize = shape.slice(depth + 1).reduce((a, b) => a * b, 1);
  const out: unknown[] = [];
  for (let i = 0; i < dimSize; i++) {
    out.push(buildNestedList(flat, shape, depth + 1, offset + i * innerSize));
  }
  return out;
};

const tolistFromNdArrayLike = (
  a: { tolistFlat(): number[]; shape: readonly number[] },
): unknown => {
  const shape = a.shape;
  let prefix = 1;
  let nestedSlots = 0;
  for (const dimension of shape) {
    if (prefix === 0) break;
    if (dimension > Math.floor(MAX_JS_NUMBER_STAGING_ELEMENTS / prefix)) {
      throw new Error('tolist: nested output exceeds ndarx\'s temporary per-array limit');
    }
    prefix *= dimension;
    if (nestedSlots > MAX_JS_NUMBER_STAGING_ELEMENTS - prefix) {
      throw new Error('tolist: nested output exceeds ndarx\'s temporary per-array limit');
    }
    nestedSlots += prefix;
  }
  const flat = a.tolistFlat();
  if (shape.length === 0) return flat.length > 0 ? flat[0] : 0;
  return buildNestedList(flat, shape, 0, 0);
};

const NdArrayProto = binding.NdArray?.prototype;

const installMetadataPrototypeExtensions = (): void => {
  if (NdArrayProto) {
  type NdArrayMetadata = {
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
  };

  const getMetadata = (obj: object): NdArrayMetadata | undefined => {
    const maybe = obj as { metadata?: () => NdArrayMetadata };
    if (typeof maybe.metadata !== 'function') return undefined;
    try {
      return maybe.metadata();
    } catch {
      return undefined;
    }
  };

  const primeMetadataCache = (obj: object): boolean => {
    if (_shapeCache.has(obj)
      && _stridesCache.has(obj)
      && _dtypeCache.has(obj)
      && _ndimCache.has(obj)
      && _sizeCache.has(obj)
      && _nbytesCache.has(obj)
      && _itemSizeCache.has(obj)
      && _isViewCache.has(obj)
      && _isCContiguousCache.has(obj)
      && _isFContiguousCache.has(obj)) {
      return true;
    }
    const metadata = getMetadata(obj);
    if (!metadata) return false;
    _shapeCache.set(obj, freezeNumberArray(metadata.shape));
    _stridesCache.set(obj, freezeNumberArray(metadata.strides));
    _dtypeCache.set(obj, metadata.dtype);
    _ndimCache.set(obj, metadata.ndim);
    _sizeCache.set(obj, metadata.size);
    _nbytesCache.set(obj, metadata.nbytes);
    _itemSizeCache.set(obj, metadata.itemSize);
    _isViewCache.set(obj, metadata.isView);
    _isCContiguousCache.set(obj, metadata.isCContiguous);
    _isFContiguousCache.set(obj, metadata.isFContiguous);
    return true;
  };

  const freezeNumberArray = <T extends readonly number[]>(value: T): T =>
    Object.freeze(Array.from(value)) as T;

  const patchGetter = <T>(
    name: string,
    cache: WeakMap<object, T>,
    transform?: (value: T) => T,
  ) => {
    const desc = Object.getOwnPropertyDescriptor(NdArrayProto, name);
    if (desc?.get) {
      const origGet = desc.get;
      Object.defineProperty(NdArrayProto, name, {
        get() {
          let v = cache.get(this) as T | undefined;
          if (v === undefined) {
            if (!primeMetadataCache(this)) {
              v = origGet.call(this) as T;
              if (transform) v = transform(v);
              cache.set(this, v);
            } else {
              v = cache.get(this) as T | undefined;
            }
          }
          return v;
        },
        configurable: true,
        enumerable: desc.enumerable,
      });
    }
  };

  patchGetter<readonly number[]>('shape', _shapeCache, freezeNumberArray);
  patchGetter<readonly number[]>('strides', _stridesCache, freezeNumberArray);
  patchGetter<string>('dtype', _dtypeCache);
  patchGetter<number>('ndim', _ndimCache);
  patchGetter<number>('size', _sizeCache);
  patchGetter<number>('nbytes', _nbytesCache);
  patchGetter<number>('itemSize', _itemSizeCache);
  patchGetter<boolean>('isView', _isViewCache);
  patchGetter<boolean>('isCContiguous', _isCContiguousCache);
  patchGetter<boolean>('isFContiguous', _isFContiguousCache);

  if (typeof (NdArrayProto as { tolist?: unknown }).tolist !== 'function') {
    Object.defineProperty(NdArrayProto, 'tolist', {
      enumerable: false,
      configurable: true,
      writable: true,
      value: function tolist(this: { tolistFlat(): number[]; shape: readonly number[] }) {
        return tolistFromNdArrayLike(this);
      },
    });
    }
  }
};

// ---------------------------------------------------------------------------
// P2-F / P2-G: convenience fancy indexing + unified assignment
//
// Adds:
//   - getItem(number[])                   -> fancy indexing on axis 0
//   - getItem([rows, cols]) for 2-D       -> paired "choose" indexing
//   - setItem(index, value)               -> scalar/array assignment wrapper
// ---------------------------------------------------------------------------

const installIndexingPrototypeExtensions = (): void => {
  if (NdArrayProto) {
  const proto = NdArrayProto as Record<string, unknown>;
  const origGetItem = proto.getItem as ((index: unknown) => unknown) | undefined;

  if (typeof origGetItem === 'function') {
    proto.getItem = function patchedGetItem(this: Record<string, unknown>, index: unknown) {
      // Existing behavior: string-based indexing handled by native binding.
      if (typeof index === 'string') {
        return origGetItem.call(this, index);
      }

      // 1-D fancy indexing along axis 0: a.getItem([0, 2, 4])
      if (isNumberArray(index)) {
        const result = (this.take as (indices: number[], axis: number) => unknown).call(
          this,
          index,
          0,
        );
        if (activeArenaDepth === 0) return result;
        return trackArenaResultIn(result, currentArena());
      }

      // 2-D paired fancy indexing: m.getItem([[0,1], [2,0]])
      if (
        Array.isArray(index)
        && index.length === 2
        && isNumberArray(index[0])
        && isNumberArray(index[1])
      ) {
        const rows = index[0];
        const cols = index[1];
        if (rows.length !== cols.length) {
          throw new Error(
            `paired fancy indices must have the same length, got ${rows.length} and ${cols.length}`,
          );
        }
        const shape = this.shape as number[];
        if (shape.length !== 2) {
          throw new Error(`paired fancy indexing requires a 2-D array, got ${shape.length}-D`);
        }

        if (typeof this.getItemPaired2d === 'function') {
          const result = (this.getItemPaired2d as (rows: number[], cols: number[]) => unknown)
            .call(this, rows, cols);
          if (activeArenaDepth === 0) return result;
          return trackArenaResultIn(result, currentArena());
        }

        const gathered = new Array<number>(rows.length);
        for (let i = 0; i < rows.length; i++) {
          const r = normalizeFancyIndex(rows[i], shape[0]);
          const c = normalizeFancyIndex(cols[i], shape[1]);
          gathered[i] = (this.item as (indices: number[]) => number).call(this, [r, c]);
        }

        const arr = (binding.array as (
          data: number[],
          shape: number[],
          dtype?: string | null,
        ) => unknown)(gathered, [gathered.length], this.dtype as string);
        if (activeArenaDepth === 0) return arr;
        return trackArenaResultIn(arr, currentArena());
      }

      throw new Error('unsupported getItem index type');
    };
  }

  if (typeof proto.setItem !== 'function') {
    Object.defineProperty(proto, 'setItem', {
      enumerable: false,
      configurable: true,
      writable: true,
      value: function setItem(
        this: Record<string, unknown>,
        index: unknown,
        value: unknown,
      ): void {
        // String/basic indexing assignment wrappers.
        if (typeof index === 'string') {
          if (typeof value === 'number') {
            (this.setSliceScalar as (indexStr: string, scalar: number) => void).call(this, index, value);
            return;
          }
          if (isNdArrayInstance(value)) {
            (this.setSliceArray as (indexStr: string, src: unknown) => void).call(this, index, value);
            return;
          }
          if (isNumberArray(value)) {
            const src = (binding.array as (
              data: number[],
              shape: number[],
              dtype?: string | null,
            ) => unknown)(value, [value.length], this.dtype as string);
            (this.setSliceArray as (indexStr: string, src: unknown) => void).call(this, index, src);
            return;
          }
          throw new Error('setItem(string, value): value must be number, NdArray, or number[]');
        }

        // 1-D fancy assignment: a.setItem([0,2,4], values)
        if (isNumberArray(index)) {
          const shape = this.shape as number[];
          if (shape.length !== 1) {
            throw new Error(`setItem(number[]) currently supports only 1-D arrays, got ${shape.length}-D`);
          }
          const dst = index.map((v) => normalizeFancyIndex(v, shape[0]));
          const vals: number[] = [];
          if (typeof value === 'number') {
            for (let i = 0; i < dst.length; i++) vals.push(value);
          } else if (isNumberArray(value)) {
            if (value.length !== 1 && value.length !== dst.length) {
              throw new Error(`value length ${value.length} does not match target length ${dst.length}`);
            }
            for (let i = 0; i < dst.length; i++) vals.push(value.length === 1 ? value[0] : value[i]);
          } else if (isNdArrayInstance(value)) {
            const src = asNumberArray((value as { toF64Array(): number[] | Float64Array }).toF64Array());
            if (src.length !== 1 && src.length !== dst.length) {
              throw new Error(`value size ${src.length} does not match target length ${dst.length}`);
            }
            for (let i = 0; i < dst.length; i++) vals.push(src.length === 1 ? src[0] : src[i]);
          } else {
            throw new Error('setItem(number[], value): value must be number, NdArray, or number[]');
          }

          for (let i = 0; i < dst.length; i++) {
            (this.setItemScalar as (indices: number[], scalar: number) => void).call(this, [dst[i]], vals[i]);
          }
          return;
        }

        // 2-D paired fancy assignment: m.setItem([[rows], [cols]], values)
        if (
          Array.isArray(index)
          && index.length === 2
          && isNumberArray(index[0])
          && isNumberArray(index[1])
        ) {
          const rows = index[0];
          const cols = index[1];
          if (rows.length !== cols.length) {
            throw new Error(
              `paired fancy indices must have the same length, got ${rows.length} and ${cols.length}`,
            );
          }
          const shape = this.shape as number[];
          if (shape.length !== 2) {
            throw new Error(`paired fancy assignment requires a 2-D array, got ${shape.length}-D`);
          }

          const vals: number[] = [];
          if (typeof value === 'number') {
            for (let i = 0; i < rows.length; i++) vals.push(value);
          } else if (isNumberArray(value)) {
            if (value.length !== 1 && value.length !== rows.length) {
              throw new Error(`value length ${value.length} does not match target length ${rows.length}`);
            }
            for (let i = 0; i < rows.length; i++) vals.push(value.length === 1 ? value[0] : value[i]);
          } else if (isNdArrayInstance(value)) {
            const src = asNumberArray((value as { toF64Array(): number[] | Float64Array }).toF64Array());
            if (src.length !== 1 && src.length !== rows.length) {
              throw new Error(`value size ${src.length} does not match target length ${rows.length}`);
            }
            for (let i = 0; i < rows.length; i++) vals.push(src.length === 1 ? src[0] : src[i]);
          } else {
            throw new Error('setItem([[rows],[cols]], value): value must be number, NdArray, or number[]');
          }

          if (typeof this.setItemPaired2d === 'function') {
            (this.setItemPaired2d as (rows: number[], cols: number[], values: number[]) => void)
              .call(this, rows, cols, vals);
            return;
          }
          for (let i = 0; i < rows.length; i++) {
            const r = normalizeFancyIndex(rows[i], shape[0]);
            const c = normalizeFancyIndex(cols[i], shape[1]);
            (this.setItemScalar as (indices: number[], scalar: number) => void).call(this, [r, c], vals[i]);
          }
          return;
        }

        throw new Error('unsupported setItem index type');
      },
    });
    }
  }
};

let experimentalPrototypeExtensionsInstalled = false;

/** Install broad prototype conveniences only for `ndarx/experimental`. */
export const installExperimentalPrototypeExtensions = (): void => {
  if (experimentalPrototypeExtensionsInstalled) return;
  experimentalPrototypeExtensionsInstalled = true;

  for (const name of ARENA_RESULT_METHODS) wrapPrototypeMethod(name);
  wrapPrototypeGetter('T');
  for (const name of NDARRAY_ARG_METHODS) wrapPrototypeMethod(name);
  for (const name of DIRECT_OUTPUT_METHODS) wrapPrototypeMethod(name, false);
  for (const name of ['item', 'setItemScalar']) wrapPrototypeMethod(name);

  installMetadataPrototypeExtensions();
  installIndexingPrototypeExtensions();

  // Re-run the idempotent wrapper over conveniences installed above.
  for (const name of [
    'reshape', 'copy', 'astype', 'getItem', 'booleanMask', 'take', 'flatten',
    'broadcastTo', 'sharesMemory', 'mayShareMemory', 'tolist',
  ]) {
    wrapPrototypeMethod(name);
  }
};

/** Which binding tier is active: 'native' or 'wasm'. */
export const tier: 'native' | 'wasm' = bindingTier!;
/** Which wasm flavor was loaded when tier==='wasm' (null on native tier). */
export const wasmTierFlavor: WasmTierFlavor | null = bindingWasmFlavor;

export interface LoaderRuntimeMetadata {
  readonly packageVersion: string;
  readonly backend: 'native' | 'wasm';
  readonly wasmFlavor: WasmTierFlavor | null;
  readonly platformTarget: string;
  readonly platformPackage: string | null;
  readonly buildIdentity: string | null;
  readonly nativeFallbackReason: NativeFallbackReason | null;
}

export interface LoaderArtifactProvenance {
  readonly bindingBuildIdentity: string | null;
  readonly javascriptBuildIdentity: string | null;
  readonly bindingMatchesJavaScript: boolean;
}

const detectPlatformTarget = (): string => {
  if (process.platform === 'darwin') return `darwin-${process.arch}`;
  if (process.platform === 'win32') return `win32-${process.arch}-msvc`;
  if (process.platform === 'linux') {
    let hasGlibc = false;
    try {
      const report = process.report?.getReport() as {
        header?: { glibcVersionRuntime?: unknown };
      } | undefined;
      hasGlibc = Boolean(report?.header?.glibcVersionRuntime);
    } catch {
      // If Node cannot produce a report, use the conservative musl label. The
      // selected backend remains authoritative and this value is diagnostic.
    }
    return `linux-${process.arch}-${hasGlibc ? 'gnu' : 'musl'}`;
  }
  return `${process.platform}-${process.arch}`;
};

const fallbackReason = (): NativeFallbackReason | null => {
  if (bindingTier !== 'wasm') return null;
  if (forceWasm) return 'forced-wasm';
  const message = nativeLoadError?.message.toLowerCase() ?? '';
  if (/cannot find module|expected ndarx-|no native ndarx package/.test(message)) {
    return 'native-package-missing';
  }
  if (/invalid win32|wrong elf|exec format|module version|not a valid/.test(message)) {
    return 'native-binary-incompatible';
  }
  return 'native-load-failed';
};

const platformTarget = detectPlatformTarget();
const supportedPlatformTarget = /^(darwin-(arm64|x64)|linux-(arm64|x64)-(gnu|musl)|win32-x64-msvc)$/.test(
  platformTarget,
);
const packageMetadata = require(join(_projectRoot, 'package.json')) as {
  version?: unknown;
};
const fullGitSha = (value: unknown): string | null => (
  typeof value === 'string' && /^[a-f0-9]{40}$/i.test(value)
    ? value.toLowerCase()
    : null
);
const readBindingBuildIdentity = (): string | null => {
  const candidate = binding.__ndarxBuildIdentity;
  try {
    return fullGitSha(
      typeof candidate === 'function'
        ? candidate.call(binding)
        : candidate,
    );
  } catch {
    return null;
  }
};
const bindingBuildIdentity = readBindingBuildIdentity();
const javascriptBuildIdentity = fullGitSha(generatedBuildIdentity.sourceRevision);

/** Internal artifact metadata for benchmark/report tooling; not a root API export. */
export const loaderArtifactProvenance: LoaderArtifactProvenance = Object.freeze({
  bindingBuildIdentity,
  javascriptBuildIdentity,
  bindingMatchesJavaScript: bindingBuildIdentity !== null
    && bindingBuildIdentity === javascriptBuildIdentity,
});

/** Sanitized, immutable metadata for public runtime diagnostics. */
export const loaderRuntimeMetadata: LoaderRuntimeMetadata = Object.freeze({
  packageVersion: typeof packageMetadata.version === 'string' ? packageMetadata.version : 'unknown',
  backend: bindingTier!,
  wasmFlavor: bindingWasmFlavor,
  platformTarget,
  platformPackage: bindingTier === 'native' && supportedPlatformTarget
    ? `ndarx-${platformTarget}`
    : null,
  buildIdentity: bindingBuildIdentity,
  nativeFallbackReason: fallbackReason(),
});

// ---------------------------------------------------------------------------
// Universal NdArrayLite в†’ native promotion for raw binding exports.
// Every exported native function auto-promotes NdArrayLite args so callers
// never hit "Failed to recover NdArray type from napi value".
// ---------------------------------------------------------------------------
const joinInput = bindingTier === 'wasm' ? findPrototypeDescriptor('joinInput')?.value : undefined;
function _promoteArg(a: unknown, join?: string): unknown {
  if (isNdArrayLite(a)) return promote(a);
  if (Array.isArray(a)) {
    let hasLite = false;
    for (let i = 0; i < a.length; i++) {
      if (isNdArrayLite(a[i])) { hasLite = true; break; }
    }
    const promoted = hasLite ? a.map((x: unknown) => promote(x)) : a;

    // wasm-bindgen converts `NdArray[]` parameters through owned class values,
    // which consumes the supplied wrappers. For synchronous read-only joins
    // give it fresh handles, retaining copy semantics on older adapters.
    if (bindingTier === 'wasm' && promoted.some(isNdArrayInstance)) {
      return promoted.map((x: unknown) => {
        if (isTrustedNdArray(x)) {
          if (join && typeof joinInput === 'function') return intrinsicApply(joinInput, x, [join !== 'stack']);
          return invokeStableBackendMethod(x, 'copy');
        }
        return isNdArrayInstance(x) ? (x as INdArray).copy() : x;
      });
    }
    return promoted;
  }
  return a;
}

const _wrappedBinding: Record<string, unknown> = {};
const ARENA_RESULT_FUNCTION_SET = new Set(ARENA_RESULT_FUNCTIONS);
for (const key of Object.keys(binding)) {
  const val = (binding as Record<string, unknown>)[key];
  if (typeof val === 'function' && key !== 'NdArray') {
    const joining = key === 'concatenate' || key === 'stack' || key === 'vstack' || key === 'hstack';
    _wrappedBinding[key] = function (this: unknown, ...args: unknown[]) {
      try {
        for (let i = 0; i < args.length; i++) args[i] = _promoteArg(args[i], joining && i === 0 ? key : undefined);
        const result = trustNdArrayResults(intrinsicApply(val as Function, this, args));
        if (!ARENA_RESULT_FUNCTION_SET.has(key) || activeArenaDepth === 0) return result;
        return trackArenaResultIn(result, currentArena());
      } catch (error) {
        throw normalizeNdarxError(error);
      }
    };
  } else {
    _wrappedBinding[key] = val;
  }
}

// Re-export everything from the loaded binding (with auto-promotion wrappers).
// The concrete constructor is backend-specific, but every public array value
// implements the facade contract. The constructor is intentionally abstract:
// arrays are created through the validated factory functions below.
export type NdArrayConstructor = abstract new (...args: never[]) => INdArray;
export const NdArray = binding.NdArray as NdArrayConstructor;

type ArrayFactoryBindings = {
  empty?: (shape: number[], dtype?: string | null) => INdArray;
  fromFloat64Array(data: Float64Array, shape: number[]): INdArray;
  fromFloat32Array(data: Float32Array, shape: number[]): INdArray;
  fromInt32Array(data: Int32Array, shape: number[]): INdArray;
  fromUint8Array(data: Uint8Array, shape: number[], single: boolean): INdArray;
  array(data: number[], shape: number[], dtype?: string | null): INdArray;
  linspace(start: number, stop: number, num?: number | null, dtype?: string | null): INdArray;
};

const arrayFactoryBindings = _wrappedBinding as unknown as ArrayFactoryBindings;
const requireOptionalBinding = <T>(name: string, binding: T | undefined): T => {
  if (typeof binding === 'function') return binding as T;
  return ((..._args: unknown[]) => {
    throw new Error(`raw capability ${name} is unavailable on the active ${bindingTier} adapter`);
  }) as unknown as T;
};
const emptyBinding = requireOptionalBinding('empty', arrayFactoryBindings.empty);
export const empty = (shape: readonly number[], dtype?: string | null): INdArray =>
  emptyBinding(validateShapeVector(shape, 'empty shape'), dtype ?? null);
type TypedInput = Float32Array | Float64Array | Int32Array | Uint8Array
  | Int8Array | Int16Array | Uint16Array | Uint32Array | Uint8ClampedArray;
const validateTypedArrayAttachment = Uint8Array.prototype.values;
const typedArrayByteOffset = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(Uint8Array.prototype), 'byteOffset',
)?.get;

function typedArrayFactory<T extends TypedInput, R = INdArray>(
  Storage: {
    readonly name: string;
    readonly BYTES_PER_ELEMENT: number;
    new (buffer: ArrayBufferLike, offset: number, length: number): T;
    new (source: T): T;
  },
  importArray: (data: T, shape: number[]) => R,
  outputItemSize = Storage.BYTES_PER_ELEMENT,
  ownSnapshot: boolean | ((view: T) => T) = false,
) {
  const name = `from${Storage.name}`;
  return (data: T, shape: readonly number[]): R => {
    const normalizedShape = validateShapeVector(shape, `${name} shape`);
    const expected = checkedArrayByteSize(normalizedShape, outputItemSize, `${name} output`);
    if (intrinsicTypedArrayName(data) !== Storage.name) {
      throw new TypeError(`${name} expects a ${Storage.name}`);
    }
    // This also rejects detached and out-of-bounds views with apparent length 0.
    intrinsicApply(validateTypedArrayAttachment, data, []);
    const length = intrinsicTypedArrayLength(data);
    if (length !== expected) {
      throw new RangeError(`[NDARX_E_VALUE] ${name}: data length ${length} does not match shape size ${expected}`);
    }
    // wasm-bindgen reads .length. Give both adapters a fixed view with no
    // caller properties. A deferred import must own even ordinary bytes.
    if (!typedArrayByteOffset) throw new TypeError('TypedArray byteOffset getter is unavailable');
    const buffer = intrinsicTypedArrayBuffer(data);
    const view = new Storage(buffer, intrinsicApply(typedArrayByteOffset, data, []), length);
    if (typeof ownSnapshot === 'function') return importArray(ownSnapshot(view), normalizedShape);
    return importArray(ownSnapshot || isSharedArrayBuffer(buffer) ? new Storage(view) : view, normalizedShape);
  };
}

// All these integers are exactly representable in binary64. Validate the
// widened byte budget and take only the logical span before converting.
export const integerImports = {
  Int8Array: typedArrayFactory<Int8Array>(Int8Array, widen, 8),
  Int16Array: typedArrayFactory<Int16Array>(Int16Array, widen, 8),
  Uint16Array: typedArrayFactory<Uint16Array>(Uint16Array, widen, 8),
  Uint32Array: typedArrayFactory<Uint32Array>(Uint32Array, widen, 8),
  Uint8ClampedArray: typedArrayFactory<Uint8ClampedArray>(Uint8ClampedArray, widen, 8),
};

function widen(data: TypedInput, shape: number[]): INdArray {
  return arrayFactoryBindings.fromFloat64Array(new Float64Array(data), shape);
}

export const nativeColumns = bindingTier === 'native'
  && typeof binding.scoreMeans === 'function'
  && typeof binding.centeredProduct === 'function' && typeof binding.snapshotMeans === 'function'
  ? Object.freeze({
      energy: typeof binding.centeredEnergy === 'function' && process.arch === 'arm64'
        ? binding.centeredEnergy as (data: INdArray, center: Float64Array, weights: Float64Array) => Float64Array
        : undefined,
      product: binding.centeredProduct as (data: INdArray, center: Float64Array, weights: Float64Array) => Float64Array,
      scoreMeans: binding.scoreMeans as (data: Float64Array, width: number, square: boolean) => Float64Array,
      means: binding.snapshotMeans as (data: INdArray, square: boolean) => Float64Array,
    })
  : undefined;

// Older adapters keep their existing product and reduction paths.
export const sensorFusion = stableBackendMethods.has('sensorEnergy')
  && (nativeColumns !== undefined || (bindingTier === 'wasm'
    && stableBackendMethods.has('sensorMeans') && stableBackendMethods.has('sensorScores')));

export const fromFloat64Array = typedArrayFactory<Float64Array>(Float64Array, arrayFactoryBindings.fromFloat64Array);
// Use the same shape, attachment, offset and shared-input checks as a new
// import. Never recycle an experimental arena's tracked wrapper.
export const canReuseScopedMatrix = () => bindingTier === 'native'
  && stableBackendMethods.has('refillF64') && activeArenaDepth === 0;
export function refillScopedMatrix(raw: INdArray, data: Float64Array, shape: number[]): INdArray {
  return typedArrayFactory<Float64Array>(Float64Array, (view, dimensions) =>
    invokeStableBackendMethod(raw, 'refillF64', [view]) ? raw : arrayFactoryBindings.fromFloat64Array(view, dimensions)
  )(data, shape);
}

// Synchronous read only. Snapshot shared storage once across both passes.
export const float64ReadView = typedArrayFactory<Float64Array, Float64Array>(Float64Array, view => view);
export const float64Snapshot = typedArrayFactory<Float64Array, Float64Array>(Float64Array, view => view, 8, true);
export const float32ReadView = typedArrayFactory<Float32Array, Float32Array>(Float32Array, view => view);
export const fromFloat32Array = typedArrayFactory<Float32Array>(Float32Array, arrayFactoryBindings.fromFloat32Array);
export const fromInt32Array = typedArrayFactory<Int32Array>(Int32Array, arrayFactoryBindings.fromInt32Array);
// Some repeated Wasm exports leave many fixed ArrayBuffer pages resident
// after GC. A bounded resizable backing uses V8's page allocator. Always
// expose a fixed-length view and never share the destination with an input.
function boundedVector(length: number): Float64Array {
  const bytes = length * Float64Array.BYTES_PER_ELEMENT;
  // The project targets ES2022 declarations, before this Node 22 overload.
  const Backing = ArrayBuffer as new (size: number, options: { maxByteLength: number }) => ArrayBuffer;
  const backing = new Backing(bytes, { maxByteLength: bytes });
  return new Float64Array(backing, 0, length);
}
// Limit the different backing-store contract to the measured runtime.
// Older modules continue to allocate inside toF64TypedArray.
export const wasmMatrixOutput = bindingTier === 'wasm' && process.platform === 'win32'
  && process.arch === 'x64' && process.versions.node.startsWith('22.')
  && stableBackendMethods.has('toF64TypedArrayInto') ? boundedVector : undefined;

const vectorInto = bindingTier === 'wasm'
  && typeof _wrappedBinding.scalarVectorInto === 'function'
  ? _wrappedBinding.scalarVectorInto as (data: Float64Array, ops: string, scalars: Float64Array, out: Float64Array) => void
  : undefined;
const copyVector = (data: Float64Array): Float64Array => {
  if (!vectorInto || process.platform !== 'darwin') return new Float64Array(data);
  const copy = boundedVector(data.length);
  copy.set(data);
  return copy;
};
// On Linux x64 Node 24 V8 can defer sweeping several large host snapshots
// across batches. Keep allocation policy private to this Wasm adapter.
const manageDenseSnapshots = process.platform === 'linux' && process.arch === 'x64'
  && process.versions.node.startsWith('24.');
const singleCpu = bindingTier === 'wasm' && manageDenseSnapshots && availableParallelism() === 1;
const denseSource = _wrappedBinding.denseSource as (data: Float64Array, shape: number[]) => object;
const denseHeadroom = _wrappedBinding.denseHeadroom as ((reserve: boolean) => void) | undefined;
const denseSnapshot = _wrappedBinding.denseSnapshot as (source: object) => Float64Array;
const denseSnapshotInto = _wrappedBinding.denseSnapshotInto as
  | ((source: object, output: Float64Array) => void)
  | undefined;
export const wasmDense = bindingTier === 'wasm'
  && ['denseFloat64', 'denseSource', 'denseSnapshot', 'denseRead'].every(name => typeof _wrappedBinding[name] === 'function')
  ? Object.freeze({
      vector: typeof _wrappedBinding.scalarVector === 'function' ? Object.freeze({
        privateBuffer: boundedVector,
        snapshot: typedArrayFactory<Float64Array, Float64Array>(Float64Array, data => data, 8, copyVector),
        copy: copyVector,
        into: vectorInto,
        run: vectorInto && process.platform === 'darwin' ? (data: Float64Array, ops: string, scalars: Float64Array) => {
          const out = boundedVector(data.length);
          vectorInto(data, ops, scalars, out);
          return out;
        } : _wrappedBinding.scalarVector as (data: Float64Array, ops: string, scalars: Float64Array) => Float64Array,
      }) : undefined,
      source: typedArrayFactory<Float64Array, object>(Float64Array,
        manageDenseSnapshots ? withDenseHeadroom(denseSource, denseHeadroom, singleCpu) : denseSource),
      snapshot: manageDenseSnapshots
        ? withSnapshotCleanup(denseSnapshot, largeSnapshotBytes, 192 * 1024 ** 2,
          denseSnapshotInto, singleCpu)
        : denseSnapshot,
      snapshotRow(row: object, rows: number, width: number): Float64Array {
        // Page-backed row copies reduced peak RSS between consecutive dense
        // transforms. Caller-visible exports keep their usual backing.
        if (manageDenseSnapshots && wasmCopyInto && rows * width * 8 >= largeSnapshotBytes) {
          const values = boundedVector(width);
          invokeStableBackendMethod(row, 'toF64TypedArrayInto', [values]);
          return values;
        }
        return invokeStableBackendMethod(row, 'toF64TypedArray') as Float64Array;
      },
      read: _wrappedBinding.denseRead as (source: object, op: string, ddof: number, keepdims: boolean) => INdArray,
      run: _wrappedBinding.denseFloat64 as (
        data: Float64Array, width: number, center: Float64Array, scale: Float64Array,
        operation: string, ddof: number, keepdims: boolean,
      ) => INdArray,
    })
  : undefined;
export const wasmByteProjection = bindingTier === 'wasm'
  && typeof _wrappedBinding.matmulUint8 === 'function'
  && typeof _wrappedBinding.matmulUint8Clamped === 'function'
  ? Object.freeze({
      snapshot: typedArrayFactory<Uint8Array, Uint8Array>(Uint8Array, data => data, 8, true),
      product: _wrappedBinding.matmulUint8 as (bytes: Uint8Array, rows: number, weights: INdArray) => INdArray,
      clamped: _wrappedBinding.matmulUint8Clamped as (bytes: Uint8Array, rows: number, weights: INdArray) => Uint8ClampedArray,
    })
  : undefined;
const bytesToDouble = typedArrayFactory<Uint8Array>(Uint8Array,
  (data, shape) => arrayFactoryBindings.fromUint8Array(data, shape, false), 8);
const bytesToSingle = typedArrayFactory<Uint8Array>(Uint8Array,
  (data, shape) => arrayFactoryBindings.fromUint8Array(data, shape, true), 4);
export function fromUint8Array(data: Uint8Array, shape: readonly number[], dtype: 'float32' | 'float64'): INdArray {
  return (dtype === 'float32' ? bytesToSingle : bytesToDouble)(data, shape);
}
// Route Lite promotion through the validated factory, including SAB snapshots.
__setNativePromoter((data, shape) => fromFloat64Array(data, shape));
export const array = (
  data: number[],
  shape: readonly number[],
  dtype?: string | null,
): INdArray => {
  checkedJsNumberStagingSize([data.length], 'array input');
  const normalizedShape = validateShapeVector(shape, 'array shape');
  const expected = checkedShapeProduct(normalizedShape, 'array shape');
  if (data.length !== expected) {
    throw new Error(`array: data length ${data.length} does not match shape size ${expected}`);
  }
  return arrayFactoryBindings.array(data, normalizedShape, dtype ?? null);
};
export const linspace = arrayFactoryBindings.linspace;

type RawScalarBinaryBinding = (a: INdArray, scalar: number) => INdArray;
type RawSvdBinding = (a: INdArray) => [INdArray, INdArray, INdArray];
type RawQrBinding = (a: INdArray) => [INdArray, INdArray];
type RawArrayListBinding = (arrays: INdArray[], axis?: number | null) => INdArray;
type RawArrayListResultBinding = (arrays: INdArray[]) => INdArray;
type RawSplitBinding = (a: INdArray, indices: number[], axis?: number | null) => INdArray[];
type RawSplitEqualBinding = (a: INdArray, sections: number, axis?: number | null) => INdArray[];
type RawLinalgConfig = { matmul: string; decomposition: string };
type RawQuantileBinding = (
  a: INdArray,
  q: number[],
  ignoreNan?: boolean | null,
) => INdArray;
type RawQuantileAxisBinding = (
  a: INdArray,
  q: number[],
  axis: number,
  ignoreNan?: boolean | null,
) => INdArray;
type RawRavelMultiIndexBinding = (
  coords: number[][],
  dims: number[],
  mode?: string | null,
  order?: string | null,
) => INdArray;
type RawUnravelIndexBinding = (
  indices: number[],
  dims: number[],
  order?: string | null,
) => INdArray[];
type RawRandomArrayBinding = {
  (size: number, seed: number, spareGaussian?: number | null): INdArray[];
  (scaleOrDf: number, size: number, seed: number, spareGaussian?: number | null): INdArray[];
};
type RawRandomIntArrayBinding = (
  low: number,
  high: number,
  size: number,
  seed: number,
  spareGaussian?: number | null,
) => INdArray[];
type RawRandomMultivariateNormalBinding = (
  mean: INdArray,
  cov: INdArray,
  samples: number,
  seed: number,
  spareGaussian?: number | null,
) => INdArray[];
type RawFftBinding = (real: INdArray, imag: INdArray) => INdArray[];
type RawFftIntoBinding = (
  real: INdArray,
  imag: INdArray,
  outReal: INdArray,
  outImag: INdArray,
) => void;
type RawFftRealIntoBinding = (real: INdArray, outReal: INdArray, outImag: INdArray) => void;
type RawIrfftBinding = (real: INdArray, imag: INdArray, n: number) => INdArray;

/**
 * Local contract for the wrapped raw adapter surface.
 *
 * This is intentionally separate from generated native/Wasm declarations: those
 * declarations expose backend-specific `NdArray` classes, while loader consumers
 * operate on the experimental `INdArray` contract and optional capability probes.
 */
interface WrappedBindingCapabilities {
  // Array creation
  zeros: (shape: number[], dtype?: string | null) => INdArray;
  ones: (shape: number[], dtype?: string | null) => INdArray;
  arange: (startOrStop: number, stop?: number | null, step?: number | null, dtype?: string | null) => INdArray;
  full: (shape: number[], fillValue: number, dtype?: string | null) => INdArray;
  eye?: (n: number, m?: number | null, k?: number | null, dtype?: string | null) => INdArray;
  diag?: (a: INdArray, k?: number | null) => INdArray;
  tril?: (a: INdArray, k?: number | null) => INdArray;
  triu?: (a: INdArray, k?: number | null) => INdArray;

  // Elementwise operations
  add: RawBinaryBinding;
  addScalar?: RawScalarBinaryBinding;
  subtract: RawBinaryBinding;
  subtractScalar?: RawScalarBinaryBinding;
  multiply: RawBinaryBinding;
  multiplyScalar?: RawScalarBinaryBinding;
  divide: RawBinaryBinding;
  divideScalar?: RawScalarBinaryBinding;
  powerScalar?: RawScalarBinaryBinding;
  negative: RawUnaryBinding;
  abs: RawUnaryBinding;
  sqrt: RawUnaryBinding;
  exp?: RawUnaryBinding;
  log?: RawUnaryBinding;
  negativeInto?: RawUnaryIntoBinding;
  absInto?: RawUnaryIntoBinding;
  sqrtInto?: RawUnaryIntoBinding;
  expInto?: RawUnaryIntoBinding;
  logInto?: RawUnaryIntoBinding;

  // Backend capability groups
  linalgBackendConfig?: () => RawLinalgConfig;
  sort?: (a: INdArray, axis?: number | null) => INdArray;
  argsort?: (a: INdArray, axis?: number | null) => INdArray;
  searchsorted?: (a: INdArray, v: INdArray, side?: string | null) => INdArray;
  concatenate: RawArrayListBinding;
  stack: RawArrayListBinding;
  vstack: RawArrayListResultBinding;
  hstack: RawArrayListResultBinding;
  split?: RawSplitBinding;
  splitEqual?: RawSplitEqualBinding;
  linalgSolve?: RawBinaryBinding;
  linalgInv?: RawUnaryBinding;
  linalgDet?: (a: INdArray) => number;
  linalgNorm?: (a: INdArray, ord?: string | null) => number;
  linalgSvd?: RawSvdBinding;
  linalgQr?: RawQrBinding;
  linalgCholesky?: RawUnaryBinding;
  linalgLstsq?: RawBinaryBinding;
  linalgMatrixRank?: (a: INdArray, tol?: number | null) => number;
  linalgPinv?: RawUnaryBinding;
  linalgEigvalsComplex?: (a: INdArray) => INdArray[];

  // Optional native/Wasm hot-path capabilities
  kernelQuantileAll?: RawQuantileBinding;
  kernelQuantileAxis?: RawQuantileAxisBinding;
  kernelHistogramFromEdges?: (a: INdArray, edges: number[]) => INdArray;
  kernelRavelMultiIndex?: RawRavelMultiIndexBinding;
  kernelUnravelIndex?: RawUnravelIndexBinding;
  kernelVdot?: (a: INdArray, b: INdArray) => number;
  kernelVecdot?: (a: INdArray, b: INdArray, axis: number) => INdArray;
  kernelFma?: (a: INdArray, b: INdArray, c: INdArray) => INdArray;
  kernelRandomRand?: RawRandomArrayBinding;
  kernelRandomRandn?: RawRandomArrayBinding;
  kernelRandomRandint?: RawRandomIntArrayBinding;
  kernelRandomExponential?: RawRandomArrayBinding;
  kernelRandomStandardT?: RawRandomArrayBinding;
  kernelRandomMultivariateNormal?: RawRandomMultivariateNormalBinding;
  kernelFft?: RawFftBinding;
  kernelFftInto?: RawFftIntoBinding;
  kernelFftRealInto?: RawFftRealIntoBinding;
  kernelIfft?: RawFftBinding;
  kernelIfftInto?: RawFftIntoBinding;
  kernelRfft?: (real: INdArray) => INdArray[];
  kernelRfftInto?: RawFftRealIntoBinding;
  kernelIrfft?: RawIrfftBinding;
  kernelSin: RawUnaryBinding;
  kernelCos: RawUnaryBinding;
  kernelTan: RawUnaryBinding;
  kernelAsin?: RawUnaryBinding;
  kernelAcos?: RawUnaryBinding;
  kernelAtan?: RawUnaryBinding;
  kernelSinh?: RawUnaryBinding;
  kernelCosh?: RawUnaryBinding;
  kernelTanh?: RawUnaryBinding;
  kernelAsinh?: RawUnaryBinding;
  kernelAcosh?: RawUnaryBinding;
  kernelAtanh?: RawUnaryBinding;
  kernelExp2?: RawUnaryBinding;
  kernelLog2: RawUnaryBinding;
  kernelLog10: RawUnaryBinding;
  kernelLog1p: RawUnaryBinding;
  kernelExpm1: RawUnaryBinding;
  kernelFloor: RawUnaryBinding;
  kernelCeil: RawUnaryBinding;
  kernelRound: RawUnaryBinding;
  kernelTrunc: RawUnaryBinding;
  kernelSign?: RawUnaryBinding;
  kernelSquare?: RawUnaryBinding;
  kernelReciprocal?: RawUnaryBinding;
  kernelCbrt?: RawUnaryBinding;
  where?: (condition: INdArray, x: INdArray, y: INdArray) => INdArray;
  clipArray?: (a: INdArray, aMin?: number | null, aMax?: number | null) => INdArray;
  sumAllScalar?: RawScalarReductionBinding;
  meanAllScalar?: RawScalarReductionBinding;
  minAllScalar?: RawScalarReductionBinding;
  maxAllScalar?: RawScalarReductionBinding;
}

const wrappedBindingCapabilities = _wrappedBinding as unknown as WrappedBindingCapabilities;

// The wrapped binding surface only accepts backend arrays. Keep this one
// assertion at the promotion boundary instead of repeating it at every call
// site; callers are promoted before the native/Wasm boundary, which remains
// responsible for rejecting values that are not array-compatible.
const promoteBindingArg = (value: unknown): INdArray => promote(value) as INdArray;

export const {
  // Array creation
  zeros: zerosBinding,
  ones: onesBinding,
  arange: arangeBinding,
  full: fullBinding,
  // Array creation P2-D
  eye: eyeBinding,
  diag: diagBinding,
  tril: trilBinding,
  triu: triuBinding,
  // Binary ufuncs
  add: addBinding,
  addScalar: addScalarBinding,
  subtract: subtractBinding,
  subtractScalar: subtractScalarBinding,
  multiply: multiplyBinding,
  multiplyScalar: multiplyScalarBinding,
  divide: divideBinding,
  divideScalar: divideScalarBinding,
  powerScalar: powerScalarBinding,
  // Unary ufuncs
  negative,
  abs,
  sqrt,
  exp: expBinding,
  log: logBinding,
  // Unary ufuncs with `out` parameter (Phase 10.3)
  negativeInto: negativeIntoBinding,
  absInto: absIntoBinding,
  sqrtInto: sqrtIntoBinding,
  expInto,
  logInto,
  // Comparison ufuncs
  // Linear algebra (basic)
  linalgBackendConfig,
  // Sorting & searching (P2-B)
  sort: sortBinding,
  argsort: argsortBinding,
  searchsorted: searchsortedBinding,
  // Concatenation & stacking (P2-E)
  concatenate,
  stack,
  vstack,
  hstack,
  split: splitBinding,
  splitEqual: splitEqualBinding,
  // Linear algebra (P2-A)
  linalgSolve: linalgSolveBinding,
  linalgInv: linalgInvBinding,
  linalgDet: linalgDetBinding,
  linalgNorm: linalgNormBinding,
  linalgSvd: linalgSvdBinding,
  linalgQr: linalgQrBinding,
  linalgCholesky: linalgCholeskyBinding,
  linalgLstsq: linalgLstsqBinding,
  linalgMatrixRank: linalgMatrixRankBinding,
  linalgPinv: linalgPinvBinding,
  linalgEigvalsComplex: linalgEigvalsComplexBinding,
  // Shared kernels and optional backend accelerators
  kernelQuantileAll,
  kernelQuantileAxis,
  kernelHistogramFromEdges,
  kernelRavelMultiIndex,
  kernelUnravelIndex,
  kernelVdot,
  kernelVecdot,
  kernelFma,
  kernelRandomRand,
  kernelRandomRandn,
  kernelRandomRandint,
  kernelRandomExponential,
  kernelRandomStandardT,
  kernelRandomMultivariateNormal,
  // FFT kernels
  kernelFft,
  kernelFftInto,
  kernelFftRealInto,
  kernelIfft,
  kernelIfftInto,
  kernelRfft,
  kernelRfftInto,
  kernelIrfft,
  // Trig / transcendental / rounding kernels
  kernelSin, kernelCos, kernelTan,
  kernelAsin, kernelAcos, kernelAtan,
  kernelSinh, kernelCosh, kernelTanh,
  kernelAsinh, kernelAcosh, kernelAtanh,
  kernelExp2, kernelLog2, kernelLog10, kernelLog1p, kernelExpm1,
  kernelFloor, kernelCeil, kernelRound, kernelTrunc,
  kernelSign, kernelSquare, kernelReciprocal, kernelCbrt,
  // Conditional & clipping
  where: whereBinding,
  clipArray: clipArrayBinding,
  // Native scalar reduction kernels (Phase 4)
  sumAllScalar: sumAllScalarBinding,
  meanAllScalar: meanAllScalarBinding,
  minAllScalar: minAllScalarBinding,
  maxAllScalar: maxAllScalarBinding,
} = wrappedBindingCapabilities;

// These raw operations are intentionally optional across native and Wasm
// adapters. Preserve the experimental export shape while making a missing
// capability deterministic and actionable instead of a late TypeError.
export const eye = requireOptionalBinding('eye', eyeBinding);
export const diag = requireOptionalBinding('diag', diagBinding);
export const tril = requireOptionalBinding('tril', trilBinding);
export const triu = requireOptionalBinding('triu', triuBinding);
export const addScalar = requireOptionalBinding('addScalar', addScalarBinding);
export const subtractScalar = requireOptionalBinding('subtractScalar', subtractScalarBinding);
export const multiplyScalar = requireOptionalBinding('multiplyScalar', multiplyScalarBinding);
export const divideScalar = requireOptionalBinding('divideScalar', divideScalarBinding);
export const powerScalar = requireOptionalBinding('powerScalar', powerScalarBinding);
export const negativeInto = requireOptionalBinding('negativeInto', negativeIntoBinding);
export const absInto = requireOptionalBinding('absInto', absIntoBinding);
export const sqrtInto = requireOptionalBinding('sqrtInto', sqrtIntoBinding);
export const sort = requireOptionalBinding('sort', sortBinding);
export const argsort = requireOptionalBinding('argsort', argsortBinding);
export const searchsorted = requireOptionalBinding('searchsorted', searchsortedBinding);
export const split = requireOptionalBinding('split', splitBinding);
export const splitEqual = requireOptionalBinding('splitEqual', splitEqualBinding);
export const linalgSolve = requireOptionalBinding('linalgSolve', linalgSolveBinding);
export const linalgInv = requireOptionalBinding('linalgInv', linalgInvBinding);
export const linalgDet = requireOptionalBinding('linalgDet', linalgDetBinding);
export const linalgNorm = requireOptionalBinding('linalgNorm', linalgNormBinding);
export const linalgSvd = requireOptionalBinding('linalgSvd', linalgSvdBinding);
export const linalgQr = requireOptionalBinding('linalgQr', linalgQrBinding);
export const linalgCholesky = requireOptionalBinding('linalgCholesky', linalgCholeskyBinding);
export const linalgLstsq = requireOptionalBinding('linalgLstsq', linalgLstsqBinding);
export const linalgMatrixRank = requireOptionalBinding('linalgMatrixRank', linalgMatrixRankBinding);
export const linalgPinv = requireOptionalBinding('linalgPinv', linalgPinvBinding);
export const linalgEigvalsComplex = requireOptionalBinding(
  'linalgEigvalsComplex',
  linalgEigvalsComplexBinding,
);
export const where_ = requireOptionalBinding('where', whereBinding);
export const clipArray = requireOptionalBinding('clipArray', clipArrayBinding);

interface SupportedKernelBindings {
  power(a: INdArray, b: INdArray): INdArray;
  equal(a: INdArray, b: INdArray): INdArray;
  notEqual(a: INdArray, b: INdArray): INdArray;
  less(a: INdArray, b: INdArray): INdArray;
  lessEqual(a: INdArray, b: INdArray): INdArray;
  greater(a: INdArray, b: INdArray): INdArray;
  greaterEqual(a: INdArray, b: INdArray): INdArray;
  dot(a: INdArray, b: INdArray): INdArray;
  matmul(a: INdArray, b: INdArray): INdArray;
}

const supportedKernelBindings = _wrappedBinding as unknown as SupportedKernelBindings;

/** Tier-1 kernels with an explicit backend-independent binding contract. */
export const power = supportedKernelBindings.power;
export const equal = supportedKernelBindings.equal;
export const notEqual = supportedKernelBindings.notEqual;
export const less = supportedKernelBindings.less;
export const lessEqual = supportedKernelBindings.lessEqual;
export const greater = supportedKernelBindings.greater;
export const greaterEqual = supportedKernelBindings.greaterEqual;
export const dot = supportedKernelBindings.dot;
export const matmul = supportedKernelBindings.matmul;

const trackIfArenaActive = <T>(value: T): T => {
  if (activeArenaDepth === 0) return value;
  return trackArenaResultIn(value, currentArena());
};

/** @internal The facade supplies validated levels and a normalized axis. */
export const invokeStablePercentile = (
  input: unknown, levels: number[], axis: number, keep: boolean, list: boolean, omitNaN: boolean, fraction = false,
): INdArray => {
  const result = ArrayBuffer.isView(input)
    ? intrinsicApply(fraction ? rawQuantileVector : rawPercentileVector, binding, [input, levels, keep, list, omitNaN]) as INdArray
    : intrinsicApply(fraction ? rawQuantile : rawPercentile, binding, [requireTrustedBackendReceiver(input), levels, axis, keep, list, omitNaN]) as INdArray;
  return trackIfArenaActive(trustNdArrayResults(result));
};

export function invokeLstsqDiagnostics(design: unknown, targets: unknown, report: Float64Array): INdArray {
  const args = [requireTrustedBackendReceiver(design), requireTrustedBackendReceiver(targets), report];
  const fit = intrinsicApply(rawLstsqDiagnostics, binding, args) as INdArray;
  return trackIfArenaActive(trustNdArrayResults(fit));
}

/** @internal Capture both reduced factors before experimental adapter wrapping. */
export const invokeStableQr = (input: unknown): [INdArray, INdArray] => {
  const array = requireTrustedBackendReceiver(input) as INdArray;
  return trackIfArenaActive(trustNdArrayResults(intrinsicApply(rawStableQr, binding, [array])));
};

/** @internal Capture all three factors before experimental adapter wrapping. */
export const invokeStableSvd = (input: unknown): [INdArray, INdArray, INdArray] => {
  const array = requireTrustedBackendReceiver(input) as INdArray;
  const factors = intrinsicApply(rawStableSvd, binding, [array]);
  return trackIfArenaActive(trustNdArrayResults(factors));
};

// Older bindings keep the composed path. Give wasm-bindgen a clean span
// so caller properties cannot override its length or byte offset.
export const filterRealFrame = typeof rawFrameFilter === 'function' && typedArrayByteOffset
  ? (samples: Float64Array, length: number, gain: unknown, output: Float64Array): void => {
      const view = new Float64Array(intrinsicTypedArrayBuffer(samples),
        intrinsicApply(typedArrayByteOffset, samples, []), length);
      const response = requireTrustedBackendReceiver(gain);
      const buffer = intrinsicTypedArrayBuffer(output);
      const offset = intrinsicApply(typedArrayByteOffset, output, []);
      if (bindingTier === 'wasm') {
        intrinsicApply(rawFrameFilter, binding, [view, response, new Float64Array(buffer, offset, length)]);
      } else {
        intrinsicApply(rawFrameFilter, binding, [view, response, buffer, offset]);
      }
    }
  : undefined;

export const invokeStableInverseRealSpectrum = (real: unknown, imag: unknown, n: number): INdArray => {
  const result = intrinsicApply(rawInverseRealSpectrum, binding,
    [requireTrustedBackendReceiver(real), requireTrustedBackendReceiver(imag), n]) as INdArray;
  return trackIfArenaActive(trustNdArrayResults(result));
};

export const invokeStableRealSpectrum = (real: unknown): INdArray[] => {
  const result = intrinsicApply(rawRealSpectrum, binding, [requireTrustedBackendReceiver(real)]) as INdArray[];
  return trackIfArenaActive(trustNdArrayResults(result));
};

/** @internal Both bindings borrow the real input twice for real-only calls. */
export const invokeStableFourier = (real: unknown, imag: unknown, inverse: boolean): INdArray[] => {
  const re = requireTrustedBackendReceiver(real);
  const im = imag === undefined ? re : requireTrustedBackendReceiver(imag);
  const result = intrinsicApply(rawFourierTransform, binding, [re, im, imag !== undefined, inverse]) as INdArray[];
  return trackIfArenaActive(trustNdArrayResults(result));
};

/** @internal Invoke a captured unary matrix operation after validation. */
export const invokeStableMatrixKernel = (
  name: keyof typeof _rawStableMatrixKernels,
  input: unknown,
): INdArray => {
  const array = requireTrustedBackendReceiver(input) as INdArray;
  const result = intrinsicApply(_rawStableMatrixKernels[name], binding, [array]) as INdArray;
  return trackIfArenaActive(trustNdArrayResults(result));
};

/** @internal Invoke a captured binary kernel after the stable facade validates its operands. */
export const invokeStableBinaryKernel = (
  name: StableBinaryKernel,
  left: unknown,
  right: unknown,
): INdArray => {
  const trustedLeft = requireTrustedBackendReceiver(left) as INdArray;
  const trustedRight = requireTrustedBackendReceiver(right) as INdArray;
  const result = trustNdArrayResults(
    intrinsicApply(
      _rawStableBinaryKernels[name],
      binding,
      [trustedLeft, trustedRight],
    ) as INdArray,
  );
  return trackIfArenaActive(result);
};

const rawInfinityMask = binding.infinityMask as (a: INdArray, sign: number) => INdArray;
const rawNanToNum = binding.nanToNum as (a: INdArray, nan: number, pos: number, neg: number) => INdArray;

export function invokeInfinityMask(a: INdArray, sign: -1 | 0 | 1): INdArray {
  return trackIfArenaActive(trustNdArrayResults(intrinsicApply(rawInfinityMask, binding,
    [requireTrustedBackendReceiver(a), sign]) as INdArray));
}

export function invokeNanToNum(a: INdArray, nan: number, pos: number, neg: number): INdArray {
  return trackIfArenaActive(trustNdArrayResults(intrinsicApply(rawNanToNum, binding,
    [requireTrustedBackendReceiver(a), nan, pos, neg]) as INdArray));
}

export function invokeMask(name: keyof typeof rawMask, a: INdArray): INdArray {
  return trackIfArenaActive(trustNdArrayResults(intrinsicApply(rawMask[name], binding,
    [requireTrustedBackendReceiver(a)]) as INdArray));
}

export const channelSpread32 = binding.channelSpread32 as (data: Float32Array, width: number) => Float64Array;
export const channelSpread64 = binding.channelSpread64 as (data: Float64Array, width: number) => Float64Array;
const rawIsclose = binding.isclose as (a: INdArray, b: INdArray, r: number, t: number, nan: boolean) => INdArray;
const rawAllclose = binding.allclose as (a: INdArray, b: INdArray, r: number, t: number, nan: boolean) => boolean;

export function invokeClose(name: 'isclose' | 'allclose', x: INdArray | number, y: INdArray | number,
  dtype: string, rtol: number, atol: number, equalNan: boolean): INdArray | boolean {
  const value = typeof x === 'number' ? x : y;
  const scalar = typeof value === 'number'
    ? trustNdArrayResults(intrinsicApply(rawFull, binding, [[], value, dtype])) : undefined;
  try {
    const a = typeof x === 'number' ? scalar! : requireTrustedBackendReceiver(x);
    const b = typeof y === 'number' ? scalar! : requireTrustedBackendReceiver(y);
    if (name === 'allclose') return intrinsicApply(rawAllclose, binding, [a, b, rtol, atol, equalNan]) as boolean;
    return trackIfArenaActive(trustNdArrayResults(intrinsicApply(rawIsclose, binding, [a, b, rtol, atol, equalNan]) as INdArray));
  } finally {
    if (scalar) releasePrivateTemporary(scalar);
  }
}

export function invokeWhere(condition: INdArray, x: INdArray | number, y: INdArray | number, dtype: 'float32' | 'float64'): INdArray {
  const operand = (value: INdArray | number) => typeof value === 'number'
    ? trustNdArrayResults(intrinsicApply(rawFull, binding, [[], value, dtype]))
    : requireTrustedBackendReceiver(value) as INdArray;
  const mask = requireTrustedBackendReceiver(condition);
  const left = operand(x);
  try {
    const right = operand(y);
    try {
      return trackIfArenaActive(trustNdArrayResults(intrinsicApply(rawWhere, binding, [mask, left, right]) as INdArray));
    } finally {
      if (typeof y === 'number') releasePrivateTemporary(right);
    }
  } finally {
    if (typeof x === 'number') releasePrivateTemporary(left);
  }
}

/** The comparison kernel broadcasts a rank-zero value without copying the column.
 * Keep this private scalar out of any surrounding arena and release it immediately. */
export function compareWithScalar(
  name: StableBinaryKernel, array: INdArray, value: number, scalarOnLeft: boolean, dtype: string,
): INdArray {
  const scalar = trustNdArrayResults(intrinsicApply(rawFull, binding, [[], value, dtype]));
  try {
    return scalarOnLeft
      ? invokeStableBinaryKernel(name, scalar, array)
      : invokeStableBinaryKernel(name, array, scalar);
  } finally {
    releasePrivateTemporary(scalar);
  }
}

/** @internal Invoke a captured scalar binary kernel after the stable facade validates its operands. */
export const invokeStableScalarBinaryKernel = (
  name: StableScalarBinaryKernel,
  scalar: number,
  array: unknown,
  scalarOnLeft: boolean,
): INdArray => {
  const trustedArray = requireTrustedBackendReceiver(array) as INdArray;
  const kernel = scalarOnLeft
    ? _rawStableScalarLeftKernels[name]
    : _rawStableScalarRightKernels[name];
  if (typeof kernel !== 'function') {
    throw new Error(`The active ndarx backend does not provide the ${name} scalar kernel`);
  }
  const result = trustNdArrayResults(
    intrinsicApply(
      kernel,
      binding,
      scalarOnLeft ? [scalar, trustedArray] : [trustedArray, scalar],
    ) as INdArray,
  );
  return trackIfArenaActive(result);
};

// JS fast-path *Into functions: avoid triple NdArrayLiteв†’native promotion
function _sameLiteShape(left: NdArrayLite, right: NdArrayLite): boolean {
  return left.shape.length === right.shape.length
    && left.shape.every((dimension, index) => dimension === right.shape[index]);
}

function _tryBinaryIntoLite(
  a: unknown, b: unknown, out: unknown,
  fn: (x: number, y: number) => number,
): boolean {
  if (!isNdArrayLite(a) || !isNdArrayLite(b) || !isNdArrayLite(out)) return false;
  const al = a, bl = b, ol = out;
  if (!al.isCContiguous || !bl.isCContiguous || !ol.isCContiguous) return false;
  if (!_sameLiteShape(al, bl) || !_sameLiteShape(al, ol)) return false;
  // A direct loop is only safe when output storage cannot overlap either input.
  // Aliased or overlapping views must go through the core snapshot-safe path.
  if (liteStorageOverlaps(al, ol) || liteStorageOverlaps(bl, ol)) return false;
  const ad = al.data, bd = bl.data, od = ol.data;
  const aOff = al.offset, bOff = bl.offset, oOff = ol.offset;
  const n = al.size;
  for (let i = 0; i < n; i++) od[oOff + i] = fn(ad[aOff + i], bd[bOff + i]);
  return true;
}

function _runBinaryIntoFallback(
  a: unknown,
  b: unknown,
  out: unknown,
  op: RawBinaryBinding,
): void {
  // Compute before writing so aliased inputs/out and broadcasted views retain
  // NumPy-style snapshot semantics on backends without native *Into kernels.
  const computed = op(promoteBindingArg(a), promoteBindingArg(b));
  if (!isNdArrayLite(out) && !isNdArrayInstance(out)) {
    throw new TypeError('out must be an NdArray');
  }
  (out as INdArray).setSliceArray('...', computed);
}

export const addInto = (a: unknown, b: unknown, out: unknown): void => {
  if (_tryBinaryIntoLite(a, b, out, (x, y) => x + y)) return;
  if (isNdArrayLite(out)) {
    _runBinaryIntoFallback(a, b, out, addBinding);
    return;
  }
  if (typeof _rawAddInto === 'function') {
    _rawAddInto(promoteBindingArg(a), promoteBindingArg(b), promoteBindingArg(out));
    return;
  }
  _runBinaryIntoFallback(a, b, out, addBinding);
};
export const subtractInto = (a: unknown, b: unknown, out: unknown): void => {
  if (_tryBinaryIntoLite(a, b, out, (x, y) => x - y)) return;
  if (isNdArrayLite(out)) {
    _runBinaryIntoFallback(a, b, out, subtractBinding);
    return;
  }
  if (typeof _rawSubtractInto === 'function') {
    _rawSubtractInto(promoteBindingArg(a), promoteBindingArg(b), promoteBindingArg(out));
    return;
  }
  _runBinaryIntoFallback(a, b, out, subtractBinding);
};
export const multiplyInto = (a: unknown, b: unknown, out: unknown): void => {
  if (_tryBinaryIntoLite(a, b, out, (x, y) => x * y)) return;
  if (isNdArrayLite(out)) {
    _runBinaryIntoFallback(a, b, out, multiplyBinding);
    return;
  }
  if (typeof _rawMultiplyInto === 'function') {
    _rawMultiplyInto(promoteBindingArg(a), promoteBindingArg(b), promoteBindingArg(out));
    return;
  }
  _runBinaryIntoFallback(a, b, out, multiplyBinding);
};
export const divideInto = (a: unknown, b: unknown, out: unknown): void => {
  if (_tryBinaryIntoLite(a, b, out, (x, y) => x / y)) return;
  if (isNdArrayLite(out)) {
    _runBinaryIntoFallback(a, b, out, divideBinding);
    return;
  }
  if (typeof _rawDivideInto === 'function') {
    _rawDivideInto(promoteBindingArg(a), promoteBindingArg(b), promoteBindingArg(out));
    return;
  }
  _runBinaryIntoFallback(a, b, out, divideBinding);
};

export const arange = (
  start: number,
  stop?: number | null,
  step?: number | null,
  dtype?: string | null,
): INdArray => arangeBinding(start, stop ?? null, step ?? null, dtype ?? null);

export const zeros = (shape: readonly number[], dtype?: string | null): INdArray =>
  zerosBinding(validateShapeVector(shape, 'zeros shape'), dtype ?? null);

export const ones = (shape: readonly number[], dtype?: string | null): INdArray =>
  onesBinding(validateShapeVector(shape, 'ones shape'), dtype ?? null);

export const full = (
  shape: readonly number[],
  fillValue: number,
  dtype?: string | null,
): INdArray => fullBinding(validateShapeVector(shape, 'full shape'), fillValue, dtype ?? null);

export const add = (a: unknown, b: unknown): INdArray =>
  trackIfArenaActive(addBinding(promoteBindingArg(a), promoteBindingArg(b)));

export const subtract = (a: unknown, b: unknown): INdArray =>
  trackIfArenaActive(subtractBinding(promoteBindingArg(a), promoteBindingArg(b)));

export const multiply = (a: unknown, b: unknown): INdArray =>
  trackIfArenaActive(multiplyBinding(promoteBindingArg(a), promoteBindingArg(b)));

export const divide = (a: unknown, b: unknown): INdArray =>
  trackIfArenaActive(divideBinding(promoteBindingArg(a), promoteBindingArg(b)));

export const sumAllScalar = (a: INdArray): number =>
  typeof sumAllScalarBinding === 'function' ? sumAllScalarBinding(promoteBindingArg(a)) : a.sumAll();

export const meanAllScalar = (a: INdArray): number =>
  typeof meanAllScalarBinding === 'function' ? meanAllScalarBinding(promoteBindingArg(a)) : a.meanAll();

export const minAllScalar = (a: INdArray): number =>
  typeof minAllScalarBinding === 'function' ? minAllScalarBinding(promoteBindingArg(a)) : a.minAll();

export const maxAllScalar = (a: INdArray): number =>
  typeof maxAllScalarBinding === 'function' ? maxAllScalarBinding(promoteBindingArg(a)) : a.maxAll();

// Internal raw exports for hot paths that handle arena tracking separately.
// These bypass the auto-promotion wrapper вЂ” callers must promote NdArrayLite themselves.
export const __rawAdd = _rawAddBinding;
export const __rawSubtract = _rawSubtractBinding;
export const __rawMultiply = _rawMultiplyBinding;
export const __rawDivide = _rawDivideBinding;
export const __rawZeros = _rawZerosBinding;
export const __rawFromFloat64Array = _rawFromFloat64Array;
export const __rawAddInto = _rawAddInto;
export const __rawSubtractInto = _rawSubtractInto;
export const __rawMultiplyInto = _rawMultiplyInto;
export const __rawDivideInto = _rawDivideInto;
export const __rawNegative = _rawNegative;
export const __rawAbs = _rawAbs;
export const __rawSqrt = _rawSqrt;
export const __rawExp = _rawExp;
export const __rawLog = _rawLog;
export const __rawNegativeInto = _rawNegativeInto;
export const __rawAbsInto = _rawAbsInto;
export const __rawSqrtInto = _rawSqrtInto;
export const __rawExpInto = _rawExpInto;
export const __rawLogInto = _rawLogInto;
export const __rawKernelFma = _rawKernelFma;
export const __rawKernelFftInto = _rawKernelFftInto;
export const __rawKernelFftRealInto = _rawKernelFftRealInto;
export const __rawKernelRfftInto = _rawKernelRfftInto;
export const __rawBinaryUfuncDispatch = _rawBinaryUfuncDispatch;
export const __rawSumAllScalar = _rawSumAllScalar;
export const __rawMeanAllScalar = _rawMeanAllScalar;
export const __rawMinAllScalar = _rawMinAllScalar;
export const __rawMaxAllScalar = _rawMaxAllScalar;

export const exp = (a: UnaryFallbackInput): INdArray => {
  if (typeof expBinding !== 'function') {
    return unaryFallbackCompute(a, 'exp');
  }
  try {
    return expBinding(promoteBindingArg(a));
  } catch (error) {
    if (isWasmUnreachableTrap(error)) {
      return unaryFallbackCompute(a, 'exp');
    }
    throw error;
  }
};

export const log = (a: UnaryFallbackInput): INdArray => {
  if (typeof logBinding !== 'function') {
    return unaryFallbackCompute(a, 'log');
  }
  try {
    return logBinding(promoteBindingArg(a));
  } catch (error) {
    if (isWasmUnreachableTrap(error)) {
      return unaryFallbackCompute(a, 'log');
    }
    throw error;
  }
};

/** Alias for clipArray to match NumPy's np.clip naming. */
export const clip = clipArray;
