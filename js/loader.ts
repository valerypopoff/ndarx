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
import { currentArena } from './arena.js';

// Resolve project root: works from both js/ (vitest source) and dist/ (compiled)
// __dirname is always available in Node.js CJS modules.
const _projectRoot = join(__dirname, '..');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let binding: any = null;
let bindingTier: 'native' | 'wasm' | null = null;
let loadError: Error | null = null;

// --- Tier 1: Native addon ---
try {
  // The napi-rs auto-generated index.js handles platform detection
  // and loads the correct .node binary.
  binding = require(join(_projectRoot, 'index.js'));
  bindingTier = 'native';
} catch (e) {
  loadError = e instanceof Error ? e : new Error(String(e));
}

// --- Tier 2: Wasm fallback ---
if (!binding) {
  try {
    // wasm-pack output with --target nodejs produces a CJS module
    binding = require(join(_projectRoot, 'wasm-dist', 'ndarx_wasm.js'));
    bindingTier = 'wasm';
    loadError = null;
  } catch (wasmError) {
    // Both tiers failed — keep the original native error as primary
    if (!loadError) {
      loadError =
        wasmError instanceof Error ? wasmError : new Error(String(wasmError));
    }
  }
}

if (!binding) {
  const msg = [
    'Failed to load ndarx binding.',
    '',
    'Neither the native addon nor the WebAssembly fallback could be loaded.',
    '',
    'Native error:',
    loadError?.message ?? 'unknown',
    '',
    'To fix this:',
    '  1. Run `npm run build:rs:debug` to build the native addon, or',
    '  2. Run `npm run build:wasm` to build the Wasm fallback, or',
    '  3. Install a prebuilt binary: `npm install` (on a supported platform)',
  ].join('\n');
  throw new Error(msg);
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

const trackArenaResult = <T>(value: T): T => {
  const arena = currentArena();
  if (!arena) return value;

  if (isNdArrayInstance(value)) {
    arena.track(value);
    return value;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      if (isNdArrayInstance(item)) arena.track(item);
    }
  }
  return value;
};

const wrapBindingFunction = (name: string): void => {
  const fn = binding[name];
  if (typeof fn !== 'function') return;
  if ((fn as { __ndarxArenaWrapped?: boolean }).__ndarxArenaWrapped) return;

  const wrapped = (...args: unknown[]) => trackArenaResult(fn(...args));
  Object.defineProperty(wrapped, '__ndarxArenaWrapped', { value: true });
  binding[name] = wrapped;
};

const wrapPrototypeMethod = (name: string): void => {
  if (!NdArrayClass) return;
  const proto = NdArrayClass.prototype as Record<string, unknown>;
  const fn = proto[name];
  if (typeof fn !== 'function') return;
  if ((fn as { __ndarxArenaWrapped?: boolean }).__ndarxArenaWrapped) return;

  const wrapped = function (this: unknown, ...args: unknown[]) {
    return trackArenaResult((fn as (...inner: unknown[]) => unknown).apply(this, args));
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
    return trackArenaResult(origGet.call(this));
  };
  Object.defineProperty(wrappedGet, '__ndarxArenaWrapped', { value: true });
  Object.defineProperty(proto, name, {
    get: wrappedGet,
    set: desc.set,
    enumerable: desc.enumerable,
    configurable: true,
  });
};

const ARENA_RESULT_FUNCTIONS = [
  // Creation
  'zeros', 'ones', 'empty', 'fromFloat64Array', 'fromInt32Array', 'array', 'arange', 'linspace', 'full',
  'eye', 'diag', 'tril', 'triu',
  // Ufuncs / comparisons
  'add', 'addScalar', 'subtract', 'subtractScalar', 'multiply', 'multiplyScalar',
  'divide', 'divideScalar', 'power', 'powerScalar',
  'negative', 'abs', 'sqrt', 'exp', 'log',
  'equal', 'notEqual', 'less', 'lessEqual', 'greater', 'greaterEqual',
  // Linalg / where / clip
  'dot', 'matmul', 'where', 'clipArray',
  // Sort / concat
  'sort', 'argsort', 'searchsorted',
  'concatenate', 'stack', 'vstack', 'hstack', 'split', 'splitEqual',
  // Linalg namespace functions
  'linalgSolve', 'linalgInv', 'linalgSvd', 'linalgQr', 'linalgCholesky', 'linalgLstsq', 'linalgPinv',
];

for (const name of ARENA_RESULT_FUNCTIONS) {
  wrapBindingFunction(name);
}

const ARENA_RESULT_METHODS = [
  'reshape', 'copy', 'clip', 'astype',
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

const NdArrayProto = binding.NdArray?.prototype;

if (NdArrayProto) {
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
            v = origGet.call(this) as T;
            if (transform) v = transform(v);
            cache.set(this, v);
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
}

/** Which binding tier is active: 'native' or 'wasm'. */
export const tier: 'native' | 'wasm' = bindingTier!;

// Re-export everything from the loaded binding.
// The native (napi-rs) and wasm (wasm-bindgen) bindings expose the same API.
export const {
  // NdArray class
  NdArray,
  // Array creation
  zeros,
  ones,
  empty,
  fromFloat64Array,
  fromInt32Array,
  array,
  arange,
  linspace,
  full,
  // Array creation P2-D
  eye,
  diag,
  tril,
  triu,
  // Binary ufuncs
  add,
  addScalar,
  subtract,
  subtractScalar,
  multiply,
  multiplyScalar,
  divide,
  divideScalar,
  power,
  powerScalar,
  // Binary ufuncs with `out` parameter (P0-A)
  addInto,
  subtractInto,
  multiplyInto,
  divideInto,
  // Unary ufuncs
  negative,
  abs,
  sqrt,
  exp,
  log,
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
  // Conditional & clipping
  where: whereBinding,
  clipArray,
} = binding;

/** Alias for clipArray to match NumPy's np.clip naming. */
export const clip = clipArray;

// Re-export `where` with its original name for internal use, and as `where_`
// for public API (since `where` is a JS reserved word).
export { whereBinding as where_ };
