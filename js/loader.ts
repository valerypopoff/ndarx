/**
 * Binding loader with native-first, Wasm-fallback strategy.
 *
 * Tier 1: Try to load the native .node addon (fastest — BLAS, SIMD, threading)
 * Tier 2: Fall back to the WebAssembly build (portable — ~2-5x slower)
 *
 * This module is the single point of entry for all binding access.
 * It re-exports everything the native or wasm binding provides so that
 * downstream modules (js/index.ts, js/api.ts) can import from here
 * instead of directly from '../index.js'.
 */

import { join } from 'path';
import type { INdArray } from './ndarray.js';
import { __setNativeArenaHooks, currentArena, activeArenaDepth } from './arena.js';
import { __setNativePromoter, NdArrayLite, isNdArrayLite, promote } from './ndarray-lite.js';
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

// Resolve project root: works from both js/ (vitest source) and dist/ (compiled)
// __dirname is always available in Node.js CJS modules.
const _projectRoot = join(__dirname, '..');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let binding: any = null;
let bindingTier: 'native' | 'wasm' | null = null;
let bindingWasmFlavor: WasmTierFlavor | null = null;
let loadError: Error | null = null;
const forceWasm = parseForceWasm(process.env);

// --- Tier 1: Native addon ---
if (!forceWasm) {
  try {
    // The napi-rs auto-generated index.js handles platform detection
    // and loads the correct .node binary.
    binding = require(join(_projectRoot, 'index.js'));
    bindingTier = 'native';
  } catch (e) {
    loadError = e instanceof Error ? e : new Error(String(e));
  }
}

// --- Tier 2: Wasm fallback ---
if (!binding) {
  const wasmErrors: Error[] = [];
  for (const candidate of wasmLoadCandidates(_projectRoot)) {
    try {
      // wasm-pack output with --target nodejs produces CJS modules.
      // We probe relaxed-simd/simd/scalar artifacts in this order.
      binding = require(candidate.modulePath);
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
  // Both tiers failed — keep the original native error as primary.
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
    'To fix this:',
    '  1. Run `npm run build:rs:debug` to build the native addon, or',
    '  2. Run `npm run build:wasm` to build the Wasm fallback, or',
    '  3. Install a prebuilt binary: `npm install` (on a supported platform)',
  ].join('\n');
  throw new Error(msg);
}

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
  const result = (binding.array as (
    data: number[],
    shape: number[],
    dtype?: string | null,
  ) => INdArray)(out, Array.from(input.shape), unaryOutputDType(String(input.dtype)));
  if (activeArenaDepth === 0) return result;
  return trackArenaResultIn(result, currentArena());
};

const promoteNdArrayLiteArgs = (args: IArguments): unknown[] | IArguments => {
  let needsCopy = false;
  for (let i = 0; i < args.length; i++) {
    if (isNdArrayLite(args[i])) { needsCopy = true; break; }
  }
  if (!needsCopy) return args;
  const promoted = new Array<unknown>(args.length);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (Array.isArray(a)) {
      let hasLite = false;
      for (let j = 0; j < a.length; j++) {
        if (isNdArrayLite(a[j])) { hasLite = true; break; }
      }
      if (hasLite) {
        promoted[i] = a.map((x: unknown) => promote(x));
      } else {
        promoted[i] = a;
      }
    } else {
      promoted[i] = promote(a);
    }
  }
  return promoted;
};

const wrapBindingFunction = (name: string): void => {
  const fn = binding[name];
  if (typeof fn !== 'function') return;
  if ((fn as { __ndarxArenaWrapped?: boolean }).__ndarxArenaWrapped) return;

  const wrapped = function wrappedBinding(this: unknown): unknown {
    const args = promoteNdArrayLiteArgs(arguments);
    const result = (fn as (...inner: unknown[]) => unknown).apply(this, args as unknown as unknown[]);
    if (activeArenaDepth === 0) return result;
    return trackArenaResultIn(result, currentArena());
  };
  Object.defineProperty(wrapped, '__ndarxArenaWrapped', { value: true });
  binding[name] = wrapped;
};

const wrapPrototypeMethod = (name: string): void => {
  if (!NdArrayClass) return;
  const proto = NdArrayClass.prototype as Record<string, unknown>;
  const fn = proto[name];
  if (typeof fn !== 'function') return;
  if ((fn as { __ndarxArenaWrapped?: boolean }).__ndarxArenaWrapped) return;

  const wrapped = function wrappedMethod(this: unknown): unknown {
    preflightPrototypeVectorArguments(name, this, arguments);
    const args = promoteNdArrayLiteArgs(arguments);
    const result = (fn as (...inner: unknown[]) => unknown).apply(this, args as unknown as unknown[]);
    if (activeArenaDepth === 0) return result;
    return trackArenaResultIn(result, currentArena());
  };
  Object.defineProperty(wrapped, '__ndarxArenaWrapped', { value: true });
  proto[name] = wrapped;
};

const AXIS_VECTOR_METHODS = new Set([
  'sumAxis', 'meanAxis', 'minAxis', 'maxAxis', 'argminAxis', 'argmaxAxis', 'prodAxis',
  'nansumAxis', 'nanmeanAxis', 'nanminAxis', 'nanmaxAxis', 'varAxis', 'stdAxis',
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
    const result = origGet.call(this);
    if (activeArenaDepth === 0) return result;
    return trackArenaResultIn(result, currentArena());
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
const _rawAddBinding = binding.add;
const _rawSubtractBinding = binding.subtract;
const _rawMultiplyBinding = binding.multiply;
const _rawDivideBinding = binding.divide;
const _rawZerosBinding = binding.zeros;
const _rawFromFloat64Array = binding.fromFloat64Array;
const _rawAddInto = binding.addInto;
const _rawSubtractInto = binding.subtractInto;
const _rawMultiplyInto = binding.multiplyInto;
const _rawDivideInto = binding.divideInto;
const _rawNegative = binding.negative;
const _rawAbs = binding.abs;
const _rawSqrt = binding.sqrt;
const _rawExp = binding.exp;
const _rawLog = binding.log;
const _rawNegativeInto = binding.negativeInto;
const _rawAbsInto = binding.absInto;
const _rawSqrtInto = binding.sqrtInto;
const _rawExpInto = binding.expInto;
const _rawLogInto = binding.logInto;
const _rawKernelFma = binding.kernelFma;
const _rawKernelFftInto = binding.kernelFftInto;
const _rawKernelFftRealInto = binding.kernelFftRealInto;
const _rawKernelRfftInto = binding.kernelRfftInto;
const _rawBinaryUfuncDispatchCandidate = binding.binaryUfunc ?? binding.binaryUfuncDispatch ?? null;
const _rawBinaryUfuncDispatch = typeof _rawBinaryUfuncDispatchCandidate === 'function'
  ? _rawBinaryUfuncDispatchCandidate
  : null;
const _rawSumAllScalar = binding.sumAllScalar;
const _rawMeanAllScalar = binding.meanAllScalar;
const _rawMinAllScalar = binding.minAllScalar;
const _rawMaxAllScalar = binding.maxAllScalar;

const ARENA_RESULT_FUNCTIONS = [
  // Creation
  'zeros', 'ones', 'empty', 'fromFloat64Array', 'fromInt32Array', 'array', 'linspace', 'full',
  'eye', 'diag', 'tril', 'triu',
  // Ufuncs / comparisons
  'addScalar', 'subtractScalar', 'multiplyScalar',
  'divideScalar', 'power', 'powerScalar',
  'negative', 'abs', 'sqrt', 'exp', 'log',
  'equal', 'notEqual', 'less', 'lessEqual', 'greater', 'greaterEqual',
  // Linalg / where / clip
  'dot', 'matmul', 'where', 'clipArray',
  // Sort / concat
  'sort', 'argsort', 'searchsorted',
  'concatenate', 'stack', 'vstack', 'hstack', 'split', 'splitEqual',
  // Linalg namespace functions
  'linalgSolve', 'linalgInv', 'linalgSvd', 'linalgQr', 'linalgCholesky', 'linalgLstsq', 'linalgPinv', 'linalgEigvalsComplex',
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

for (const name of ARENA_RESULT_FUNCTIONS) {
  wrapBindingFunction(name);
}

const ARENA_RESULT_METHODS = [
  'reshape', 'copy', 'clip', 'astype',
  'transposeAxes', 'swapAxes', 'moveAxis', 'broadcastTo',
  'sliceAxis', 'indexAxis', 'getItem', 'getItemSpecs',
  'booleanMask', 'take', 'flatten',
  'sumAxis', 'meanAxis', 'minAxis', 'maxAxis', 'argminAxis', 'argmaxAxis', 'prodAxis',
  'nansumAxis', 'nanmeanAxis', 'nanminAxis', 'nanmaxAxis',
  'varAxis', 'stdAxis', 'cumsum', 'cumprod',
];
for (const name of ARENA_RESULT_METHODS) {
  wrapPrototypeMethod(name);
}
wrapPrototypeGetter('T');

// Methods that accept NdArray arguments but aren't arena-tracked — still need arg promotion.
const NDARRAY_ARG_METHODS = [
  'sharesMemory', 'mayShareMemory',
  'setSliceArray', 'setBooleanMaskScalar', 'setItem',
  'addInPlace', 'subtractInPlace', 'multiplyInPlace', 'divideInPlace',
];
for (const name of NDARRAY_ARG_METHODS) {
  wrapPrototypeMethod(name);
}
for (const name of ['item', 'setItemScalar']) {
  wrapPrototypeMethod(name);
}

// ---------------------------------------------------------------------------
// P1-C: JS-side metadata caching
//
// Shape, strides, dtype, ndim, size, and nbytes are immutable for a given
// NdArray instance (mutations change data values, not array metadata).
// Caching them on the JS side eliminates ~0.57 µs FFI cost per repeated
// access — critical for tight loops like `for (let i = 0; i < a.shape[0]; i++)`.
// ---------------------------------------------------------------------------

const _shapeCache = new WeakMap<object, readonly number[]>();
const _stridesCache = new WeakMap<object, readonly number[]>();
const _dtypeCache = new WeakMap<object, string>();
const _ndimCache = new WeakMap<object, number>();
const _sizeCache = new WeakMap<object, number>();
const _nbytesCache = new WeakMap<object, number>();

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

if (NdArrayProto) {
  type NdArrayMetadata = {
    shape: readonly number[];
    strides: readonly number[];
    dtype: string;
    ndim: number;
    size: number;
    nbytes: number;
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
    if (_shapeCache.has(obj) && _stridesCache.has(obj) && _dtypeCache.has(obj) && _ndimCache.has(obj) && _sizeCache.has(obj) && _nbytesCache.has(obj)) {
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

// ---------------------------------------------------------------------------
// P2-F / P2-G: convenience fancy indexing + unified assignment
//
// Adds:
//   - getItem(number[])                   -> fancy indexing on axis 0
//   - getItem([rows, cols]) for 2-D       -> paired "choose" indexing
//   - setItem(index, value)               -> scalar/array assignment wrapper
// ---------------------------------------------------------------------------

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

/** Which binding tier is active: 'native' or 'wasm'. */
export const tier: 'native' | 'wasm' = bindingTier!;
/** Which wasm flavor was loaded when tier==='wasm' (null on native tier). */
export const wasmTierFlavor: WasmTierFlavor | null = bindingWasmFlavor;

// ---------------------------------------------------------------------------
// Universal NdArrayLite → native promotion for raw binding exports.
// Every exported native function auto-promotes NdArrayLite args so callers
// never hit "Failed to recover NdArray type from napi value".
// ---------------------------------------------------------------------------
function _promoteArg(a: unknown): unknown {
  if (isNdArrayLite(a)) return promote(a);
  if (Array.isArray(a)) {
    let hasLite = false;
    for (let i = 0; i < a.length; i++) {
      if (isNdArrayLite(a[i])) { hasLite = true; break; }
    }
    const promoted = hasLite ? a.map((x: unknown) => promote(x)) : a;

    // wasm-bindgen converts `NdArray[]` parameters through owned class values,
    // which consumes the JavaScript wrappers in the supplied list. Pass copies
    // so concatenate/stack-style facade calls never invalidate caller inputs.
    if (bindingTier === 'wasm' && promoted.some(isNdArrayInstance)) {
      return promoted.map((x: unknown) =>
        isNdArrayInstance(x) ? (x as INdArray).copy() : x);
    }
    return promoted;
  }
  return a;
}

const _wrappedBinding: Record<string, unknown> = {};
for (const key of Object.keys(binding)) {
  const val = (binding as Record<string, unknown>)[key];
  if (typeof val === 'function' && key !== 'NdArray') {
    _wrappedBinding[key] = function (this: unknown, ...args: unknown[]) {
      for (let i = 0; i < args.length; i++) args[i] = _promoteArg(args[i]);
      return (val as Function).apply(this, args);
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
  empty(shape: number[], dtype?: string | null): INdArray;
  fromFloat64Array(data: Float64Array, shape: number[]): INdArray;
  fromInt32Array(data: Int32Array, shape: number[]): INdArray;
  array(data: number[], shape: number[], dtype?: string | null): INdArray;
  linspace(start: number, stop: number, num?: number | null, dtype?: string | null): INdArray;
};

const arrayFactoryBindings = _wrappedBinding as unknown as ArrayFactoryBindings;
export const empty = (shape: readonly number[], dtype?: string | null): INdArray =>
  arrayFactoryBindings.empty(validateShapeVector(shape, 'empty shape'), dtype ?? null);
export const fromFloat64Array = (data: Float64Array, shape: readonly number[]): INdArray => {
  const normalizedShape = validateShapeVector(shape, 'fromFloat64Array shape');
  const expected = checkedArrayByteSize(normalizedShape, 8, 'fromFloat64Array output');
  if (intrinsicTypedArrayName(data) !== 'Float64Array') {
    throw new TypeError('fromFloat64Array expects a Float64Array');
  }
  const dataLength = intrinsicTypedArrayLength(data);
  if (dataLength !== expected) {
    throw new Error(`fromFloat64Array: data length ${dataLength} does not match shape size ${expected}`);
  }
  let snapshot = data;
  if (isSharedArrayBuffer(intrinsicTypedArrayBuffer(data))) {
    snapshot = new Float64Array(dataLength);
    for (let i = 0; i < dataLength; i++) snapshot[i] = data[i];
  }
  return arrayFactoryBindings.fromFloat64Array(snapshot, normalizedShape);
};
export const fromInt32Array = (data: Int32Array, shape: readonly number[]): INdArray => {
  const normalizedShape = validateShapeVector(shape, 'fromInt32Array shape');
  const expected = checkedArrayByteSize(normalizedShape, 4, 'fromInt32Array output');
  if (intrinsicTypedArrayName(data) !== 'Int32Array') {
    throw new TypeError('fromInt32Array expects an Int32Array');
  }
  const dataLength = intrinsicTypedArrayLength(data);
  if (dataLength !== expected) {
    throw new Error(`fromInt32Array: data length ${dataLength} does not match shape size ${expected}`);
  }
  let snapshot = data;
  if (isSharedArrayBuffer(intrinsicTypedArrayBuffer(data))) {
    snapshot = new Int32Array(dataLength);
    for (let i = 0; i < dataLength; i++) snapshot[i] = data[i];
  }
  return arrayFactoryBindings.fromInt32Array(snapshot, normalizedShape);
};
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

export const {
  // Array creation
  zeros: zerosBinding,
  ones: onesBinding,
  arange: arangeBinding,
  full: fullBinding,
  // Array creation P2-D
  eye,
  diag,
  tril,
  triu,
  // Binary ufuncs
  add: addBinding,
  addScalar,
  subtract: subtractBinding,
  subtractScalar,
  multiply: multiplyBinding,
  multiplyScalar,
  divide: divideBinding,
  divideScalar,
  power,
  powerScalar,
  // Binary ufuncs with `out` parameter (P0-A)
  addInto: _addIntoBinding,
  subtractInto: _subtractIntoBinding,
  multiplyInto: _multiplyIntoBinding,
  divideInto: _divideIntoBinding,
  // Unary ufuncs
  negative,
  abs,
  sqrt,
  exp: expBinding,
  log: logBinding,
  // Unary ufuncs with `out` parameter (Phase 10.3)
  negativeInto,
  absInto,
  sqrtInto,
  expInto,
  logInto,
  // Comparison ufuncs
  equal,
  notEqual,
  less,
  lessEqual,
  greater,
  greaterEqual,
  // Linear algebra (basic)
  dot,
  matmul,
  linalgBackendConfig,
  // Sorting & searching (P2-B)
  sort,
  argsort,
  searchsorted,
  // Concatenation & stacking (P2-E)
  concatenate,
  stack,
  vstack,
  hstack,
  split,
  splitEqual,
  // Linear algebra (P2-A)
  linalgSolve,
  linalgInv,
  linalgDet,
  linalgNorm,
  linalgSvd,
  linalgQr,
  linalgCholesky,
  linalgLstsq,
  linalgMatrixRank,
  linalgPinv,
  linalgEigvalsComplex,
  // 5.1 native hot-path kernels (optional on wasm tier)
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
  clipArray,
  // Native scalar reduction kernels (Phase 4)
  sumAllScalar: sumAllScalarBinding,
  meanAllScalar: meanAllScalarBinding,
  minAllScalar: minAllScalarBinding,
  maxAllScalar: maxAllScalarBinding,
} = _wrappedBinding as any;

const trackIfArenaActive = <T>(value: T): T => {
  if (activeArenaDepth === 0) return value;
  return trackArenaResultIn(value, currentArena());
};

// JS fast-path *Into functions: avoid triple NdArrayLite→native promotion
function _tryBinaryIntoLite(
  a: unknown, b: unknown, out: unknown,
  fn: (x: number, y: number) => number,
): boolean {
  if (!isNdArrayLite(a) || !isNdArrayLite(b) || !isNdArrayLite(out)) return false;
  const al = a as NdArrayLite, bl = b as NdArrayLite, ol = out as NdArrayLite;
  if (!al.isCContiguous || !bl.isCContiguous || !ol.isCContiguous) return false;
  if (al.size !== bl.size || ol.size !== al.size) return false;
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
  op: (left: unknown, right: unknown) => INdArray,
): void {
  // Compute before writing so aliased inputs/out and broadcasted views retain
  // NumPy-style snapshot semantics on backends without native *Into kernels.
  const computed = op(promote(a), promote(b));
  if (!isNdArrayLite(out) && !isNdArrayInstance(out)) {
    throw new TypeError('out must be an NdArray');
  }
  (out as INdArray).setSliceArray('...', computed);
}

export const addInto = (a: unknown, b: unknown, out: unknown): void => {
  if (_tryBinaryIntoLite(a, b, out, (x, y) => x + y)) return;
  if (typeof _rawAddInto === 'function') {
    _rawAddInto(promote(a), promote(b), promote(out));
    return;
  }
  _runBinaryIntoFallback(a, b, out, addBinding);
};
export const subtractInto = (a: unknown, b: unknown, out: unknown): void => {
  if (_tryBinaryIntoLite(a, b, out, (x, y) => x - y)) return;
  if (typeof _rawSubtractInto === 'function') {
    _rawSubtractInto(promote(a), promote(b), promote(out));
    return;
  }
  _runBinaryIntoFallback(a, b, out, subtractBinding);
};
export const multiplyInto = (a: unknown, b: unknown, out: unknown): void => {
  if (_tryBinaryIntoLite(a, b, out, (x, y) => x * y)) return;
  if (typeof _rawMultiplyInto === 'function') {
    _rawMultiplyInto(promote(a), promote(b), promote(out));
    return;
  }
  _runBinaryIntoFallback(a, b, out, multiplyBinding);
};
export const divideInto = (a: unknown, b: unknown, out: unknown): void => {
  if (_tryBinaryIntoLite(a, b, out, (x, y) => x / y)) return;
  if (typeof _rawDivideInto === 'function') {
    _rawDivideInto(promote(a), promote(b), promote(out));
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
  trackIfArenaActive(addBinding(promote(a), promote(b)));

export const subtract = (a: unknown, b: unknown): INdArray =>
  trackIfArenaActive(subtractBinding(promote(a), promote(b)));

export const multiply = (a: unknown, b: unknown): INdArray =>
  trackIfArenaActive(multiplyBinding(promote(a), promote(b)));

export const divide = (a: unknown, b: unknown): INdArray =>
  trackIfArenaActive(divideBinding(promote(a), promote(b)));

export const sumAllScalar = (a: INdArray): number =>
  typeof sumAllScalarBinding === 'function' ? sumAllScalarBinding(promote(a)) : a.sumAll();

export const meanAllScalar = (a: INdArray): number =>
  typeof meanAllScalarBinding === 'function' ? meanAllScalarBinding(promote(a)) : a.meanAll();

export const minAllScalar = (a: INdArray): number =>
  typeof minAllScalarBinding === 'function' ? minAllScalarBinding(promote(a)) : a.minAll();

export const maxAllScalar = (a: INdArray): number =>
  typeof maxAllScalarBinding === 'function' ? maxAllScalarBinding(promote(a)) : a.maxAll();

// Internal raw exports for hot paths that handle arena tracking separately.
// These bypass the auto-promotion wrapper — callers must promote NdArrayLite themselves.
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
  if (bindingTier === 'wasm') return unaryFallbackCompute(a, 'exp');
  try {
    return expBinding(promote(a));
  } catch (error) {
    if (isWasmUnreachableTrap(error)) {
      return unaryFallbackCompute(a, 'exp');
    }
    throw error;
  }
};

export const log = (a: UnaryFallbackInput): INdArray => {
  if (bindingTier === 'wasm') return unaryFallbackCompute(a, 'log');
  try {
    return logBinding(promote(a));
  } catch (error) {
    if (isWasmUnreachableTrap(error)) {
      return unaryFallbackCompute(a, 'log');
    }
    throw error;
  }
};

/** Alias for clipArray to match NumPy's np.clip naming. */
export const clip = clipArray;

// Re-export `where` with its original name for internal use, and as `where_`
// for public API (since `where` is a JS reserved word).
export { whereBinding as where_ };
