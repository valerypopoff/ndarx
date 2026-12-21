/**
 * Ufunc (universal function) wrappers.
 *
 * Wraps native binary ufuncs and exposes NumPy-like `out=` behavior
 * via an options object.
 */

import type { INdArray } from './ndarray.js';
import type { DTypeLike } from './dtypes.js';
import { currentArena, activeArenaDepth } from './arena.js';
import {
  isNdArrayLite,
  liteStorageOverlaps,
  promote,
} from './ndarray-lite.js';
import {
  LITE_BINARY_UFUNC_MAX_ELEMENTS,
  LITE_UNARY_CHEAP_MAX_ELEMENTS,
  LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS,
} from './dispatch-policy.js';
import { BoundedPoolCache } from './pool-cache.js';
import {
  add as loaderAdd,
  subtract as loaderSubtract,
  multiply as loaderMultiply,
  divide as loaderDivide,
  exp as loaderExp,
  log as loaderLog,
  tier as bindingTier,
  __rawAdd as nativeAdd,
  __rawSubtract as nativeSubtract,
  __rawMultiply as nativeMultiply,
  __rawDivide as nativeDivide,
  __rawNegative as nativeNegative,
  __rawAbs as nativeAbs,
  __rawSqrt as nativeSqrt,
  __rawExp as nativeExp,
  __rawLog as nativeLog,
  __rawZeros as nativeZeros,
  __rawFromFloat64Array as nativeFromFloat64Array,
  __rawBinaryUfuncDispatch as nativeBinaryUfuncDispatch,
  __rawKernelFma as nativeKernelFma,
  __rawAddInto as nativeAddInto,
  __rawSubtractInto as nativeSubtractInto,
  __rawMultiplyInto as nativeMultiplyInto,
  __rawDivideInto as nativeDivideInto,
  __rawNegativeInto as nativeNegativeInto,
  __rawAbsInto as nativeAbsInto,
  __rawSqrtInto as nativeSqrtInto,
  __rawExpInto as nativeExpInto,
  __rawLogInto as nativeLogInto,
} from './loader.js';

/** Options for ufunc operations. */
export interface UfuncOptions {
  /** Pre-allocated output array (NumPy-style `out=` semantics). */
  out?: INdArray;
  /** Reuse internal output buffers for no-GC hot loops (result object is reused). */
  pooled?: boolean;
  /** Override result dtype (reserved for future API-level wrappers). */
  dtype?: DTypeLike;
}

type NativeArray = INdArray & object;
type MaybeArena = ReturnType<typeof currentArena>;
type BinaryOpName = 'add' | 'subtract' | 'multiply' | 'divide';
type UnaryOpName = 'negative' | 'abs' | 'sqrt' | 'exp' | 'log';

// Op codes matching BinaryOp enum in src/lib.rs binaryUfunc exports.
const BINARY_OP_ADD = 0 as const;
const BINARY_OP_SUBTRACT = 1 as const;
const BINARY_OP_MULTIPLY = 2 as const;
const BINARY_OP_DIVIDE = 3 as const;
type BinaryOpCode =
  | typeof BINARY_OP_ADD
  | typeof BINARY_OP_SUBTRACT
  | typeof BINARY_OP_MULTIPLY
  | typeof BINARY_OP_DIVIDE;
type BinaryNative = (a: NativeArray, b: NativeArray) => NativeArray;
type BinaryIntoNative = (a: NativeArray, b: NativeArray, out: NativeArray) => void;
type UnaryNative = (a: NativeArray) => NativeArray;
type UnaryIntoNative = (a: NativeArray, out: NativeArray) => void;
type BinaryFallbackNative = (a: INdArray, b: INdArray) => INdArray;

const pooledOutputs = new BoundedPoolCache<string, NativeArray>(32);
// Generic native-array JS loop fallback is only worthwhile for very small arrays.
const GENERIC_BINARY_JS_MAX_ELEMENTS = 4_096;
let rootIndexOps: Record<string, unknown> | null = null;

function trackArenaResult(result: NativeArray): NativeArray {
  if (activeArenaDepth !== 0) {
    const arena: MaybeArena = currentArena();
    if (arena) arena.track(result);
  }
  return result;
}

function getContiguousF64View(a: INdArray): Float64Array | null {
  if (a.dtype !== 'float64' || typeof a.toF64View !== 'function') {
    return null;
  }
  const view = a.toF64View();
  if (!(view instanceof Float64Array) || view.length !== a.size) {
    return null;
  }
  return view;
}

const backendFromFloat64Array = nativeFromFloat64Array as (
  data: Float64Array,
  shape: number[],
) => NativeArray;

function backendArrayFromF64(view: Float64Array, shape: readonly number[]): NativeArray {
  return backendFromFloat64Array(view, Array.from(shape));
}

function sameShape(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function canUseFusedFmaNoOpts(a: INdArray, b: INdArray, c: INdArray): boolean {
  return a.dtype === 'float64'
    && b.dtype === 'float64'
    && c.dtype === 'float64'
    && sameShape(a.shape, b.shape)
    && sameShape(a.shape, c.shape);
}

function broadcast3Shapes(
  aShape: readonly number[],
  bShape: readonly number[],
  cShape: readonly number[],
): number[] | null {
  const maxNdim = Math.max(aShape.length, bShape.length, cShape.length);
  const out = new Array<number>(maxNdim);
  for (let i = 0; i < maxNdim; i++) {
    const ai = aShape[aShape.length - 1 - i] ?? 1;
    const bi = bShape[bShape.length - 1 - i] ?? 1;
    const ci = cShape[cShape.length - 1 - i] ?? 1;
    const dim = Math.max(ai, bi, ci);
    if ((ai !== 1 && ai !== dim) || (bi !== 1 && bi !== dim) || (ci !== 1 && ci !== dim)) {
      return null;
    }
    out[maxNdim - 1 - i] = dim;
  }
  return out;
}

function fmaPooledKeyFromComputed(out: INdArray): string | null {
  const dtype = out.dtype;
  const shape = toShapeArray(out.shape);
  if (!shape || typeof dtype !== 'string') return null;
  return `fma|${dtype}|${shape.join('x')}`;
}

function outMayShareMemory(out: INdArray, input: INdArray): boolean {
  const probe = (out as { mayShareMemory?: unknown }).mayShareMemory;
  if (typeof probe !== 'function') return true;
  try {
    return Boolean((probe as (other: INdArray) => boolean).call(out, input));
  } catch {
    return true;
  }
}

function fmaMayOverlapInputs(out: INdArray, a: INdArray, b: INdArray, c: INdArray): boolean {
  return outMayShareMemory(out, a) || outMayShareMemory(out, b) || outMayShareMemory(out, c);
}

function ensureNativeArray(a: INdArray): NativeArray {
  const promoted = promote(a);
  if (promoted !== a) return promoted as NativeArray;
  const maybeToNative = (a as { toNative?: unknown }).toNative;
  if (typeof maybeToNative === 'function') {
    try {
      return (maybeToNative as () => unknown).call(a) as NativeArray;
    } catch {
      // Let the eventual backend call report an incompatible receiver.
    }
  }
  return a as NativeArray;
}

function isClassMismatchError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message ?? '';
  return /expected instance of NdArray/i.test(msg)
    || /Failed to recover `NdArray` type from napi value/i.test(msg);
}

function getRootIndexOps(): Record<string, unknown> | null {
  if (rootIndexOps) return rootIndexOps;
  try {
    // Reuse package-root module instance for cross-loader compatibility.
    // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
    rootIndexOps = require('../index.js') as Record<string, unknown>;
    return rootIndexOps;
  } catch {
    return null;
  }
}

function makeContiguousStrides(shape: readonly number[]): number[] {
  const ndim = shape.length;
  const strides = new Array<number>(ndim);
  let acc = 1;
  for (let i = ndim - 1; i >= 0; i--) {
    strides[i] = acc;
    acc *= shape[i];
  }
  return strides;
}

function scalarWriteOut(out: INdArray, values: readonly number[]): void {
  if (out.size !== values.length) {
    throw new Error(`assignment size mismatch: out has ${out.size}, got ${values.length}`);
  }
  const setItemScalar = (out as { setItemScalar?: unknown }).setItemScalar;
  if (typeof setItemScalar !== 'function') {
    throw new Error('opts.out must expose setItemScalar for fallback assignment');
  }
  const shape = Array.from(out.shape);
  if (shape.length === 0) {
    (setItemScalar as (indices: number[], value: number) => void).call(out, [], values[0] ?? NaN);
    return;
  }
  const strides = makeContiguousStrides(shape);
  const idx = new Array<number>(shape.length);
  for (let flat = 0; flat < values.length; flat++) {
    let rem = flat;
    for (let d = 0; d < shape.length; d++) {
      const s = strides[d];
      idx[d] = Math.floor(rem / s);
      rem -= idx[d] * s;
    }
    (setItemScalar as (indices: number[], value: number) => void).call(out, idx, values[flat]);
  }
}

// Brand-check fast path for binary ops on two NdArrayLite (avoids getContiguousF64View overhead)
function tryFastBinaryLite(
  a: INdArray, b: INdArray,
  fn: (ad: Float64Array, bd: Float64Array, out: Float64Array, n: number) => void,
): NativeArray | null {
  if (!isNdArrayLite(a) || !isNdArrayLite(b)) return null;
  const al = a, bl = b;
  if (!sameShape(al.shape, bl.shape) || !al.isCContiguous || !bl.isCContiguous) return null;
  const n = al.size;
  const ad = al.toF64View();
  const bd = bl.toF64View();
  if (!ad || !bd) return null;
  const out = new Float64Array(n);
  fn(ad, bd, out, n);
  return backendArrayFromF64(out, al.shape);
}

function tryJSBinaryLoopGeneric(
  a: INdArray,
  b: INdArray,
  fn: (ad: Float64Array, bd: Float64Array, out: Float64Array, n: number) => void,
): NativeArray | null {
  if (!sameShape(a.shape, b.shape)) return null;
  const av = getContiguousF64View(a);
  const bv = getContiguousF64View(b);
  if (!av || !bv || av.length !== bv.length) return null;
  const n = av.length;
  const out = new Float64Array(n);
  fn(av, bv, out, n);
  return backendArrayFromF64(out, a.shape);
}

function tryJSBinaryFallback(
  a: INdArray,
  b: INdArray,
  jsFastFn: (x: number, y: number) => number,
): NativeArray | null {
  const fast = tryFastBinaryLite(a, b, (ad, bd, out, n) => {
    for (let i = 0; i < n; i++) out[i] = jsFastFn(ad[i], bd[i]);
  });
  if (fast) return fast;
  const generic = tryJSBinaryLoopGeneric(a, b, (ad, bd, out, n) => {
    for (let i = 0; i < n; i++) out[i] = jsFastFn(ad[i], bd[i]);
  });
  return generic;
}

function toShapeArray(shape: unknown): number[] | null {
  if (Array.isArray(shape)) return shape.map((x) => Number(x));
  if (shape && typeof shape === 'object') {
    const len = Number((shape as { length?: unknown }).length);
    if (Number.isInteger(len) && len >= 0) {
      const out = new Array<number>(len);
      for (let i = 0; i < len; i++) {
        const v = Number((shape as Record<number, unknown>)[i]);
        if (!Number.isFinite(v)) return null;
        out[i] = v;
      }
      return out;
    }
  }
  return null;
}

function pooledKey(op: BinaryOpName, a: NativeArray, b: NativeArray): string | null {
  const dtypeA = (a as { dtype?: unknown }).dtype;
  const dtypeB = (b as { dtype?: unknown }).dtype;
  const shapeA = toShapeArray((a as { shape?: unknown }).shape);
  const shapeB = toShapeArray((b as { shape?: unknown }).shape);
  if (!shapeA || !shapeB || shapeA.length !== shapeB.length) {
    return null;
  }
  for (let i = 0; i < shapeA.length; i++) {
    if (shapeA[i] !== shapeB[i]) return null;
  }
  if (typeof dtypeA !== 'string' || dtypeA !== dtypeB) {
    return null;
  }
  if (op === 'divide' && (dtypeA.includes('int') || dtypeA === 'bool')) {
    return null;
  }
  return `${op}|${dtypeA}|${shapeA.join('x')}`;
}

function unaryPooledKey(op: UnaryOpName, a: NativeArray): string | null {
  const inputDType = (a as { dtype?: unknown }).dtype;
  const shape = toShapeArray((a as { shape?: unknown }).shape);
  if (!shape || typeof inputDType !== 'string') {
    return null;
  }
  const outDType = unaryPooledOutputDType(op, inputDType);
  if (!outDType) return null;
  return `u:${op}|in:${inputDType}|out:${outDType}|${shape.join('x')}`;
}

function unaryPooledOutputDType(op: UnaryOpName, inputDType: string): string | null {
  switch (op) {
    case 'negative':
      return inputDType === 'bool' ? 'int8' : inputDType;
    case 'abs':
      return inputDType;
    case 'sqrt':
    case 'exp':
    case 'log':
      if (inputDType.startsWith('float') || inputDType.startsWith('complex')) {
        return inputDType;
      }
      return 'float64';
    default:
      return null;
  }
}

function getOrCreatePooledOut(op: BinaryOpName, a: NativeArray, b: NativeArray): NativeArray | null {
  const key = pooledKey(op, a, b);
  if (!key) return null;
  const cached = pooledOutputs.get(key);
  if (cached) return cached;

  const shape = (a as { shape: number[] }).shape;
  const dtype = (a as { dtype: string }).dtype;
  const out = nativeZeros(shape, dtype) as NativeArray;
  pooledOutputs.set(key, out);
  return out;
}

function getOrCreateUnaryPooledOut(op: UnaryOpName, a: NativeArray): NativeArray | null {
  const key = unaryPooledKey(op, a);
  if (!key) return null;
  const cached = pooledOutputs.get(key);
  if (cached) return cached;

  const inputDType = (a as { dtype?: unknown }).dtype;
  if (typeof inputDType !== 'string') return null;
  const outDType = unaryPooledOutputDType(op, inputDType);
  if (!outDType) return null;
  const shape = (a as { shape: number[] }).shape;
  const out = nativeZeros(shape, outDType) as NativeArray;
  pooledOutputs.set(key, out);
  return out;
}

/** Try to compute a binary op into an NdArrayLite `out` using a JS loop. Returns true on success. */
function tryBinaryIntoLite(
  a: INdArray, b: INdArray, out: INdArray,
  fn: (x: number, y: number) => number,
): boolean {
  if (!isNdArrayLite(out)) return false;
  if (!sameShape(a.shape, b.shape) || !sameShape(a.shape, out.shape)) return false;
  const av = getContiguousF64View(a);
  const bv = getContiguousF64View(b);
  const lite = out;
  if (!av || !bv || av.length !== bv.length || !lite.isCContiguous || lite.size !== av.length) return false;
  if ((isNdArrayLite(a) && liteStorageOverlaps(a, lite))
    || (isNdArrayLite(b) && liteStorageOverlaps(b, lite))) return false;
  const dst = lite.data;
  const off = lite.offset;
  for (let i = 0; i < av.length; i++) dst[off + i] = fn(av[i], bv[i]);
  return true;
}

function assignComputedIntoOut(out: NativeArray, computed: NativeArray): void {
  const setter = (out as { setSliceArray?: unknown }).setSliceArray;
  if (typeof setter !== 'function') {
    throw new Error('opts.out must be an NdArray-compatible object');
  }
  // Use full-slice assignment so this works even when a tier lacks native *Into exports.
  try {
    (setter as (indexStr: string, source: NativeArray) => void).call(out, '...', computed);
  } catch (error) {
    if (!isClassMismatchError(error)) throw error;
    scalarWriteOut(out, Array.from(computed.toF64Array()));
  }
}

function makeBinaryUfunc(
  opName: BinaryOpName,
  opCode: BinaryOpCode,
  op: BinaryNative,
  opFallback: BinaryFallbackNative,
  opInto: BinaryIntoNative | undefined,
  jsFastFn: (x: number, y: number) => number,
  jsFastThreshold = LITE_BINARY_UFUNC_MAX_ELEMENTS,
): (a: INdArray, b: INdArray, opts?: UfuncOptions) => INdArray {
  return function binaryUfunc(a: INdArray, b: INdArray, opts?: UfuncOptions): INdArray {
    if (opts?.pooled && !opts.out) {
      const pooled = getOrCreatePooledOut(opName, a as NativeArray, b as NativeArray);
      if (pooled) {
        const na = ensureNativeArray(a);
        const nb = ensureNativeArray(b);
        if (typeof opInto === 'function') opInto(na, nb, pooled);
        else {
          try {
            assignComputedIntoOut(pooled, op(na, nb));
          } catch {
            const jsRecovered = tryJSBinaryFallback(a, b, jsFastFn);
            if (jsRecovered) assignComputedIntoOut(pooled, ensureNativeArray(jsRecovered));
            else assignComputedIntoOut(pooled, opFallback(na, nb) as NativeArray);
          }
        }
        return trackArenaResult(pooled);
      }
    }

    if (!opts?.out) {
      // JS fast path: NdArrayLite brand check - data is in JS heap, avoids FFI.
      if (jsFastThreshold > 0 && a.size <= jsFastThreshold) {
        const fast = tryFastBinaryLite(a, b, (ad, bd, out, n) => {
          for (let i = 0; i < n; i++) out[i] = jsFastFn(ad[i], bd[i]);
        });
        if (fast) return trackArenaResult(fast);
        if (a.size <= GENERIC_BINARY_JS_MAX_ELEMENTS) {
          const generic = tryJSBinaryLoopGeneric(a, b, (ad, bd, out, n) => {
            for (let i = 0; i < n; i++) out[i] = jsFastFn(ad[i], bd[i]);
          });
          if (generic) return trackArenaResult(generic);
        }
      }
      // Native path: Rust parallel for medium/large arrays.
      const na = ensureNativeArray(a);
      const nb = ensureNativeArray(b);
      // Use unified dispatch when available (avoids per-op napi function lookup overhead).
      if (nativeBinaryUfuncDispatch) {
        try {
          return trackArenaResult(
            nativeBinaryUfuncDispatch(opCode, na, nb) as NativeArray,
          );
        } catch (error) {
          if (isClassMismatchError(error)) {
            const root = getRootIndexOps();
            const fn = root?.[opName];
            if (typeof fn === 'function') return trackArenaResult((fn as BinaryFallbackNative)(a, b) as NativeArray);
          }
          const jsRecovered = tryJSBinaryFallback(a, b, jsFastFn);
          if (jsRecovered) return trackArenaResult(jsRecovered);
          return trackArenaResult(opFallback(na, nb) as NativeArray);
        }
      }
      try {
        return trackArenaResult(op(na, nb) as NativeArray);
      } catch (error) {
        if (isClassMismatchError(error)) {
          const root = getRootIndexOps();
          const fn = root?.[opName];
          if (typeof fn === 'function') return trackArenaResult((fn as BinaryFallbackNative)(a, b) as NativeArray);
        }
        const jsRecovered = tryJSBinaryFallback(a, b, jsFastFn);
        if (jsRecovered) return trackArenaResult(jsRecovered);
        return trackArenaResult(opFallback(na, nb) as NativeArray);
      }
    }

    if (tryBinaryIntoLite(a, b, opts.out, jsFastFn)) return opts.out;
    if (isNdArrayLite(opts.out)) {
      // `toNative()` is an ownership boundary: it returns a detached native
      // copy, so an into-kernel cannot provide write-through semantics for a
      // Lite output. Compute first (which also preserves input/output alias
      // safety), then let the Lite setter copy the result back explicitly.
      assignComputedIntoOut(
        opts.out as unknown as NativeArray,
        binaryUfunc(a, b) as NativeArray,
      );
      return opts.out;
    }
    const nOut = ensureNativeArray(opts.out);
    if (typeof opInto === 'function') {
      opInto(ensureNativeArray(a), ensureNativeArray(b), nOut);
    } else {
      try {
        assignComputedIntoOut(nOut, op(ensureNativeArray(a), ensureNativeArray(b)));
      } catch (error) {
        if (isClassMismatchError(error)) {
          const root = getRootIndexOps();
          const fn = root?.[opName];
          if (typeof fn === 'function') {
            assignComputedIntoOut(nOut, (fn as BinaryFallbackNative)(a, b) as NativeArray);
            return opts.out;
          }
        }
        const jsRecovered = tryJSBinaryFallback(a, b, jsFastFn);
        if (jsRecovered) assignComputedIntoOut(nOut, ensureNativeArray(jsRecovered));
        else assignComputedIntoOut(
          nOut,
          opFallback(ensureNativeArray(a), ensureNativeArray(b)) as NativeArray,
        );
      }
    }
    return opts.out;
  };
}

/** Elementwise addition. Supports `opts.out` for in-place output. */
export const add = makeBinaryUfunc(
  'add',
  BINARY_OP_ADD,
  nativeAdd as BinaryNative,
  loaderAdd as BinaryFallbackNative,
  nativeAddInto as BinaryIntoNative | undefined,
  (x, y) => x + y,
);

/** Elementwise subtraction. Supports `opts.out` for in-place output. */
export const subtract = makeBinaryUfunc(
  'subtract',
  BINARY_OP_SUBTRACT,
  nativeSubtract as BinaryNative,
  loaderSubtract as BinaryFallbackNative,
  nativeSubtractInto as BinaryIntoNative | undefined,
  (x, y) => x - y,
);

/** Elementwise multiplication. Supports `opts.out` for in-place output. */
export const multiply = makeBinaryUfunc(
  'multiply',
  BINARY_OP_MULTIPLY,
  nativeMultiply as BinaryNative,
  loaderMultiply as BinaryFallbackNative,
  nativeMultiplyInto as BinaryIntoNative | undefined,
  (x, y) => x * y,
  // 1K-lite multiply regressed heavily; native path is consistently faster.
  0,
);

/** Elementwise division. Supports `opts.out` for in-place output. */
export const divide = makeBinaryUfunc(
  'divide',
  BINARY_OP_DIVIDE,
  nativeDivide as BinaryNative,
  loaderDivide as BinaryFallbackNative,
  nativeDivideInto as BinaryIntoNative | undefined,
  (x, y) => x / y,
);

/** Fused multiply-add: `a * b + c` computed in one native pass when eligible. */
export function fma(a: INdArray, b: INdArray, c: INdArray, opts?: UfuncOptions): INdArray {
  if (opts?.pooled && !opts.out) {
    const probe = add(multiply(a, b), c);
    const key = fmaPooledKeyFromComputed(probe);
    if (!key) return trackArenaResult(probe as NativeArray);
    const cached = pooledOutputs.get(key);
    if (!cached) {
      pooledOutputs.set(key, probe as NativeArray);
      return trackArenaResult(probe as NativeArray);
    }
    // Keep pooled identity stable while preserving dtype/broadcast semantics.
    try {
      assignComputedIntoOut(cached, add(multiply(a, b), c) as NativeArray);
    } catch (error) {
      if (!isClassMismatchError(error)) throw error;
      const root = getRootIndexOps();
      const mul = root?.multiply;
      const addFn = root?.add;
      if (typeof mul === 'function' && typeof addFn === 'function') {
        assignComputedIntoOut(cached, (addFn as BinaryFallbackNative)((mul as BinaryFallbackNative)(a, b), c) as NativeArray);
      } else {
        throw error;
      }
    }
    return trackArenaResult(cached);
  }

  if (opts?.out) {
    const outShape = broadcast3Shapes(a.shape, b.shape, c.shape);
    if (!outShape) {
      throw new Error(
        `operands could not be broadcast together with shapes [${a.shape}] [${b.shape}] [${c.shape}]`,
      );
    }
    if (!sameShape(opts.out.shape, outShape)) {
      throw new Error(
        `fma out shape mismatch: expected [${outShape}], got [${opts.out.shape}]`,
      );
    }
    if (fmaMayOverlapInputs(opts.out, a, b, c)) {
      try {
        assignComputedIntoOut(opts.out as NativeArray, add(multiply(a, b), c) as NativeArray);
      } catch (error) {
        if (!isClassMismatchError(error)) throw error;
        const root = getRootIndexOps();
        const mul = root?.multiply;
        const addFn = root?.add;
        if (typeof mul === 'function' && typeof addFn === 'function') {
          assignComputedIntoOut(
            opts.out as NativeArray,
            (addFn as BinaryFallbackNative)((mul as BinaryFallbackNative)(a, b), c) as NativeArray,
          );
        } else {
          throw error;
        }
      }
      return opts.out;
    }
    try {
      const tmp = multiply(a, b);
      add(tmp, c, { out: opts.out });
    } catch (error) {
      if (!isClassMismatchError(error)) throw error;
      const root = getRootIndexOps();
      const mul = root?.multiply;
      const addFn = root?.add;
      if (typeof mul === 'function' && typeof addFn === 'function') {
        assignComputedIntoOut(
          opts.out as NativeArray,
          (addFn as BinaryFallbackNative)((mul as BinaryFallbackNative)(a, b), c) as NativeArray,
        );
      } else {
        throw error;
      }
    }
    return opts.out;
  }

  // JS fast path: all three inputs are NdArrayLite, contiguous, same size
  if (a.size <= LITE_UNARY_CHEAP_MAX_ELEMENTS
    && isNdArrayLite(a)
    && isNdArrayLite(b)
    && isNdArrayLite(c)) {
    const al = a, bl = b, cl = c;
    if (al.isCContiguous && bl.isCContiguous && cl.isCContiguous
      && sameShape(al.shape, bl.shape) && sameShape(al.shape, cl.shape)) {
      const av = al.toF64View();
      const bv = bl.toF64View();
      const cv = cl.toF64View();
      if (av && bv && cv) {
        const n = al.size;
        const out = new Float64Array(n);
        for (let i = 0; i < n; i++) out[i] = av[i] * bv[i] + cv[i];
        return trackArenaResult(backendArrayFromF64(out, al.shape));
      }
    }
  }
  // Native fused path is only semantics-safe for equal-shape float64 no-opts inputs.
  if (typeof nativeKernelFma === 'function' && canUseFusedFmaNoOpts(a, b, c)) {
    try {
      return trackArenaResult(
        nativeKernelFma(
          ensureNativeArray(a),
          ensureNativeArray(b),
          ensureNativeArray(c),
        ) as NativeArray,
      );
    } catch (error) {
      if (!isClassMismatchError(error)) throw error;
    }
  }
  // Fallback keeps NumPy-style broadcast + dtype behavior parity.
  try {
    return add(multiply(a, b), c);
  } catch (error) {
    if (!isClassMismatchError(error)) throw error;
    const root = getRootIndexOps();
    const mul = root?.multiply;
    const addFn = root?.add;
    if (typeof mul === 'function' && typeof addFn === 'function') {
      return (addFn as BinaryFallbackNative)((mul as BinaryFallbackNative)(a, b), c);
    }
    throw error;
  }
}

function unaryWithOptions(
  opName: UnaryOpName,
  op: UnaryNative,
  opInto: UnaryIntoNative | undefined,
  a: INdArray,
  opts?: UfuncOptions,
  jsFastFn?: (x: number) => number,
  jsFastThreshold = LITE_UNARY_CHEAP_MAX_ELEMENTS,
): INdArray {
  if (opts?.pooled && !opts.out) {
    const pooled = getOrCreateUnaryPooledOut(opName, a as NativeArray);
    if (pooled) {
        const na = ensureNativeArray(a);
        try {
          if (typeof opInto === 'function') opInto(na, pooled);
          else assignComputedIntoOut(pooled, op(na));
        } catch (error) {
          if (!isClassMismatchError(error)) throw error;
          const root = getRootIndexOps();
          const fn = root?.[opName];
          if (typeof fn !== 'function') throw error;
          assignComputedIntoOut(pooled, (fn as UnaryNative)(a as unknown as NativeArray));
        }
        return trackArenaResult(pooled);
    }
  }

  if (!opts?.out) {
    // JS fast path: only for NdArrayLite inputs where data is already in JS heap.
    // Native arrays should always go to Rust (parallel processing for medium/large).
    if (jsFastFn && a.size <= jsFastThreshold && isNdArrayLite(a)) {
      const al = a;
      if (al.isCContiguous) {
        const av = al.toF64View();
        if (av) {
          const out = new Float64Array(av.length);
          for (let i = 0; i < av.length; i++) out[i] = jsFastFn(av[i]);
          return trackArenaResult(backendArrayFromF64(out, a.shape));
        }
      }
    }
    try {
      return trackArenaResult(op(ensureNativeArray(a)) as NativeArray);
    } catch (error) {
      if (!isClassMismatchError(error)) throw error;
      const root = getRootIndexOps();
      const fn = root?.[opName];
      if (typeof fn === 'function') return trackArenaResult((fn as UnaryNative)(a as unknown as NativeArray));
      throw error;
    }
  }

  // Fast path: opts.out is NdArrayLite with contiguous float64 data — use JS loop.
  // Only when input is also NdArrayLite (avoids stealing native data to JS heap).
  if (jsFastFn && isNdArrayLite(opts.out) && isNdArrayLite(a)) {
    const al = a;
    const lite = opts.out;
    if (al.isCContiguous && lite.isCContiguous && lite.size === al.size
      && !liteStorageOverlaps(al, lite)) {
      const av = al.toF64View();
      if (av) {
        const dst = lite.data;
        const off = lite.offset;
        for (let i = 0; i < av.length; i++) dst[off + i] = jsFastFn(av[i]);
        return opts.out;
      }
    }
  }

  if (isNdArrayLite(opts.out)) {
    // Native conversion produces a detached copy. Preserve `out` semantics by
    // computing independently and copying the completed values back to Lite.
    assignComputedIntoOut(
      opts.out as unknown as NativeArray,
      unaryWithOptions(opName, op, opInto, a, undefined, jsFastFn, jsFastThreshold) as NativeArray,
    );
    return opts.out;
  }

  const nOut = opts.out as NativeArray;
  try {
    if (typeof opInto === 'function') {
      opInto(ensureNativeArray(a), ensureNativeArray(nOut));
    } else {
      assignComputedIntoOut(nOut, op(ensureNativeArray(a)));
    }
  } catch (error) {
    if (!isClassMismatchError(error)) throw error;
    const root = getRootIndexOps();
    const fn = root?.[opName];
    if (typeof fn !== 'function') throw error;
    assignComputedIntoOut(nOut, (fn as UnaryNative)(a as unknown as NativeArray));
  }
  return opts.out;
}

/** Elementwise negation. Supports `opts.out` for in-place output. */
export function negative(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(
    'negative',
    nativeNegative as UnaryNative,
    nativeNegativeInto as UnaryIntoNative | undefined,
    a,
    opts,
    (x) => -x,
  );
}

/** Elementwise absolute value. Supports `opts.out` for in-place output. */
export function abs(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(
    'abs',
    nativeAbs as UnaryNative,
    nativeAbsInto as UnaryIntoNative | undefined,
    a,
    opts,
    (x) => Math.abs(x),
  );
}

/** Elementwise square root. Supports `opts.out` for in-place output. */
export function sqrt(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(
    'sqrt',
    nativeSqrt as UnaryNative,
    nativeSqrtInto as UnaryIntoNative | undefined,
    a,
    opts,
    (x) => Math.sqrt(x),
    LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS,
  );
}

/** Elementwise exponential. Supports `opts.out` for in-place output. */
export function exp(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(
    'exp',
    (bindingTier === 'wasm' ? loaderExp : nativeExp) as UnaryNative,
    nativeExpInto as UnaryIntoNative | undefined,
    a,
    opts,
    (x) => Math.exp(x),
    LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS,
  );
}

/** Elementwise natural logarithm. Supports `opts.out` for in-place output. */
export function log(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(
    'log',
    (bindingTier === 'wasm' ? loaderLog : nativeLog) as UnaryNative,
    nativeLogInto as UnaryIntoNative | undefined,
    a,
    opts,
    (x) => Math.log(x),
    LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS,
  );
}
