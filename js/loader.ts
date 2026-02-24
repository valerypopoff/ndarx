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
import { __setNativeArenaHooks, currentArena, activeArenaDepth } from './arena.js';
import { __setNativePromoter, NdArrayLite, isNdArrayLite, promote } from './ndarray-lite.js';
import { shouldCreateLite } from './dispatch-policy.js';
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

// Wire up NdArrayLite → native promotion so NdArrayLite.toNative() works.
if (typeof binding.fromFloat64Array === 'function') {
  __setNativePromoter(binding.fromFloat64Array.bind(binding));
}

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
): any => {
  const src = asNumberArray(input.toF64Array());
  const out = src.map((x) => (op === 'exp' ? Math.exp(x) : Math.log(x)));
  const result = (binding.array as (
    data: number[],
    shape: number[],
    dtype?: string | null,
  ) => any)(out, Array.from(input.shape), unaryOutputDType(String(input.dtype)));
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
    const args = promoteNdArrayLiteArgs(arguments);
    const result = (fn as (...inner: unknown[]) => unknown).apply(this, args as unknown as unknown[]);
    if (activeArenaDepth === 0) return result;
    return trackArenaResultIn(result, currentArena());
  };
  Object.defineProperty(wrapped, '__ndarxArenaWrapped', { value: true });
  proto[name] = wrapped;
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
  const flat = a.tolistFlat();
  const shape = a.shape;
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
    if (hasLite) return a.map((x: unknown) => promote(x));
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
// The native (napi-rs) and wasm (wasm-bindgen) bindings expose the same API.
export const {
  // NdArray class (from raw binding, not wrapped)
  NdArray,
} = binding as any;
export const {
  // Array creation
  zeros: zerosBinding,
  ones: onesBinding,
  empty,
  fromFloat64Array,
  fromInt32Array,
  array,
  arange: arangeBinding,
  linspace,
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

export const addInto = (a: unknown, b: unknown, out: unknown): void => {
  if (_tryBinaryIntoLite(a, b, out, (x, y) => x + y)) return;
  if (typeof _rawAddInto === 'function') {
    _rawAddInto(promote(a), promote(b), promote(out));
  }
};
export const subtractInto = (a: unknown, b: unknown, out: unknown): void => {
  if (_tryBinaryIntoLite(a, b, out, (x, y) => x - y)) return;
  if (typeof _rawSubtractInto === 'function') {
    _rawSubtractInto(promote(a), promote(b), promote(out));
  }
};
export const multiplyInto = (a: unknown, b: unknown, out: unknown): void => {
  if (_tryBinaryIntoLite(a, b, out, (x, y) => x * y)) return;
  if (typeof _rawMultiplyInto === 'function') {
    _rawMultiplyInto(promote(a), promote(b), promote(out));
  }
};
export const divideInto = (a: unknown, b: unknown, out: unknown): void => {
  if (_tryBinaryIntoLite(a, b, out, (x, y) => x / y)) return;
  if (typeof _rawDivideInto === 'function') {
    _rawDivideInto(promote(a), promote(b), promote(out));
  }
};

export const arange = (
  start: number,
  stop?: number | null,
  step?: number | null,
  dtype?: string | null,
): any => {
  const dt = dtype ?? null;
  const actualStart = stop == null ? 0 : start;
  const actualStop = stop == null ? start : stop;
  const actualStep = step ?? 1;

  if (dt === null || dt === 'float64') {
    const count = arangeElementCount(actualStart, actualStop, actualStep);
    if (count !== null && shouldCreateLite(count, dt)) {
      const out = new Float64Array(count);
      let v = actualStart;
      for (let i = 0; i < count; i++) {
        out[i] = v;
        v += actualStep;
      }
      return NdArrayLite._fastCreate(out, [count]);
    }
  }

  return arangeBinding(start, stop ?? null, step ?? null, dt);
};

const shapeElementCount = (shape: readonly number[]): number | null => {
  let total = 1;
  for (let i = 0; i < shape.length; i++) {
    const dim = Number(shape[i]);
    if (!Number.isInteger(dim) || dim < 0) return null;
    total *= dim;
    if (!Number.isSafeInteger(total)) return null;
  }
  return total;
};

const getLiteCreationElementCount = (
  shape: readonly number[],
  dtype?: string | null,
): number | null => {
  const total = shapeElementCount(shape);
  if (total === null) return null;
  return shouldCreateLite(total, dtype) ? total : null;
};

const arangeElementCount = (
  start: number,
  stop: number,
  step: number,
): number | null => {
  if (!Number.isFinite(start) || !Number.isFinite(stop) || !Number.isFinite(step) || step === 0) {
    return null;
  }
  if ((step > 0 && start >= stop) || (step < 0 && start <= stop)) return 0;
  const raw = (stop - start) / step;
  if (!Number.isFinite(raw) || raw < 0) return null;
  const n = Math.ceil(raw - 1e-12);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
};

export const zeros = (shape: readonly number[], dtype?: string | null): any => {
  const n = getLiteCreationElementCount(shape, dtype);
  if (n !== null) {
    return NdArrayLite._fastCreate(new Float64Array(n), Array.from(shape));
  }
  return zerosBinding(Array.from(shape), dtype ?? null);
};

export const ones = (shape: readonly number[], dtype?: string | null): any => {
  const n = getLiteCreationElementCount(shape, dtype);
  if (n !== null) {
    const out = new Float64Array(n);
    out.fill(1);
    return NdArrayLite._fastCreate(out, Array.from(shape));
  }
  return onesBinding(Array.from(shape), dtype ?? null);
};

export const full = (
  shape: readonly number[],
  fillValue: number,
  dtype?: string | null,
): any => {
  const n = getLiteCreationElementCount(shape, dtype);
  if (n !== null) {
    const out = new Float64Array(n);
    out.fill(fillValue);
    return NdArrayLite._fastCreate(out, Array.from(shape));
  }
  return fullBinding(Array.from(shape), fillValue, dtype ?? null);
};

export const add = (a: unknown, b: unknown): any =>
  trackIfArenaActive(addBinding(promote(a), promote(b)));

export const subtract = (a: unknown, b: unknown): any =>
  trackIfArenaActive(subtractBinding(promote(a), promote(b)));

export const multiply = (a: unknown, b: unknown): any =>
  trackIfArenaActive(multiplyBinding(promote(a), promote(b)));

export const divide = (a: unknown, b: unknown): any =>
  trackIfArenaActive(divideBinding(promote(a), promote(b)));

export const sumAllScalar = (a: any): number =>
  typeof sumAllScalarBinding === 'function' ? sumAllScalarBinding(promote(a)) : a.sumAll();

export const meanAllScalar = (a: any): number =>
  typeof meanAllScalarBinding === 'function' ? meanAllScalarBinding(promote(a)) : a.meanAll();

export const minAllScalar = (a: any): number =>
  typeof minAllScalarBinding === 'function' ? minAllScalarBinding(promote(a)) : a.minAll();

export const maxAllScalar = (a: any): number =>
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

export const exp = (a: UnaryFallbackInput): any => {
  try {
    return expBinding(promote(a));
  } catch (error) {
    if (isWasmUnreachableTrap(error)) {
      return unaryFallbackCompute(a, 'exp');
    }
    throw error;
  }
};

export const log = (a: UnaryFallbackInput): any => {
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
