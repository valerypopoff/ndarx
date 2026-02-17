/**
 * Ufunc (universal function) wrappers.
 *
 * Wraps native binary ufuncs and exposes NumPy-like `out=` behavior
 * via an options object.
 */

import type { INdArray } from './ndarray.js';
import type { DTypeLike } from './dtypes.js';
import { currentArena, activeArenaDepth } from './arena.js';
import { NdArrayLite, isNdArrayLite } from './ndarray-lite.js';
import {
  __rawAdd as nativeAdd,
  __rawSubtract as nativeSubtract,
  __rawMultiply as nativeMultiply,
  __rawDivide as nativeDivide,
  __rawNegative as nativeNegative,
  __rawAbs as nativeAbs,
  __rawSqrt as nativeSqrt,
  __rawExp as nativeExp,
  __rawLog as nativeLog,
  __rawKernelFma as nativeKernelFma,
  __rawZeros as nativeZeros,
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
type UnaryNative = (a: NativeArray) => NativeArray;
type UnaryIntoNative = (a: NativeArray, out: NativeArray) => void;

const JS_UFUNC_THRESHOLD_CHEAP = 65536;
const JS_UFUNC_THRESHOLD_TRANSCENDENTAL = 65536;

const pooledOutputs = new Map<string, NativeArray>();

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

function buildLiteFromF64(view: Float64Array, shape: readonly number[]): NativeArray {
  return new NdArrayLite(view, shape) as unknown as NativeArray;
}

function ensureNativeUfunc(a: INdArray): NativeArray {
  if (isNdArrayLite(a)) return (a as unknown as NdArrayLite).toNative() as unknown as NativeArray;
  return a as NativeArray;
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
  const dtype = (a as { dtype?: unknown }).dtype;
  const shape = toShapeArray((a as { shape?: unknown }).shape);
  if (!shape || typeof dtype !== 'string') {
    return null;
  }
  return `u:${op}|${dtype}|${shape.join('x')}`;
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

  const shape = (a as { shape: number[] }).shape;
  const dtype = (a as { dtype: string }).dtype;
  const out = nativeZeros(shape, dtype) as NativeArray;
  pooledOutputs.set(key, out);
  return out;
}

/** Try to compute a binary op into an NdArrayLite `out` using a JS loop. Returns true on success. */
function tryBinaryIntoLite(
  a: INdArray, b: INdArray, out: INdArray,
  fn: (x: number, y: number) => number,
): boolean {
  if (!isNdArrayLite(out)) return false;
  const av = getContiguousF64View(a);
  const bv = getContiguousF64View(b);
  const lite = out as unknown as NdArrayLite;
  if (!av || !bv || av.length !== bv.length || !lite.isCContiguous || lite.size !== av.length) return false;
  const dst = lite.data;
  const off = lite.offset;
  for (let i = 0; i < av.length; i++) dst[off + i] = fn(av[i], bv[i]);
  return true;
}

/** Ensure an out parameter is native NdArray (promote NdArrayLite if needed). */
function ensureNativeOut(out: INdArray): NativeArray {
  if (isNdArrayLite(out)) return (out as unknown as NdArrayLite).toNative() as unknown as NativeArray;
  return out as NativeArray;
}

function assignComputedIntoOut(out: NativeArray, computed: NativeArray): void {
  const setter = (out as { setSliceArray?: unknown }).setSliceArray;
  if (typeof setter !== 'function') {
    throw new Error('opts.out must be an NdArray-compatible object');
  }
  // Use full-slice assignment so this works even when a tier lacks native *Into exports.
  (setter as (indexStr: string, source: NativeArray) => void).call(out, '...', computed);
}

/** Elementwise addition. Supports `opts.out` for in-place output. */
export function add(a: INdArray, b: INdArray, opts?: UfuncOptions): INdArray {
  if (opts?.pooled && !opts.out) {
    const pooled = getOrCreatePooledOut('add', a as NativeArray, b as NativeArray);
    if (pooled) {
      const na = ensureNativeUfunc(a), nb = ensureNativeUfunc(b);
      if (typeof nativeAddInto === 'function') nativeAddInto(na, nb, pooled);
      else assignComputedIntoOut(pooled, nativeAdd(na, nb));
      return trackArenaResult(pooled);
    }
  }
  if (!opts?.out) {
    if (a.size <= JS_UFUNC_THRESHOLD_CHEAP) {
      const av = getContiguousF64View(a);
      const bv = getContiguousF64View(b);
      if (av && bv && av.length === bv.length) {
        const out = new Float64Array(av.length);
        for (let i = 0; i < av.length; i++) out[i] = av[i] + bv[i];
        return trackArenaResult(buildLiteFromF64(out, a.shape));
      }
    }
    return trackArenaResult(nativeAdd(ensureNativeUfunc(a), ensureNativeUfunc(b)) as NativeArray);
  }
  if (tryBinaryIntoLite(a, b, opts.out, (x, y) => x + y)) return opts.out;
  const nOut = ensureNativeOut(opts.out);
  if (typeof nativeAddInto === 'function') {
    nativeAddInto(ensureNativeUfunc(a), ensureNativeUfunc(b), nOut);
  } else {
    assignComputedIntoOut(nOut, nativeAdd(ensureNativeUfunc(a), ensureNativeUfunc(b)));
  }
  return opts.out;
}

/** Elementwise subtraction. Supports `opts.out` for in-place output. */
export function subtract(a: INdArray, b: INdArray, opts?: UfuncOptions): INdArray {
  if (opts?.pooled && !opts.out) {
    const pooled = getOrCreatePooledOut('subtract', a as NativeArray, b as NativeArray);
    if (pooled) {
      const na = ensureNativeUfunc(a), nb = ensureNativeUfunc(b);
      if (typeof nativeSubtractInto === 'function') nativeSubtractInto(na, nb, pooled);
      else assignComputedIntoOut(pooled, nativeSubtract(na, nb));
      return trackArenaResult(pooled);
    }
  }
  if (!opts?.out) {
    if (a.size <= JS_UFUNC_THRESHOLD_CHEAP) {
      const av = getContiguousF64View(a);
      const bv = getContiguousF64View(b);
      if (av && bv && av.length === bv.length) {
        const out = new Float64Array(av.length);
        for (let i = 0; i < av.length; i++) out[i] = av[i] - bv[i];
        return trackArenaResult(buildLiteFromF64(out, a.shape));
      }
    }
    return trackArenaResult(nativeSubtract(ensureNativeUfunc(a), ensureNativeUfunc(b)) as NativeArray);
  }
  if (tryBinaryIntoLite(a, b, opts.out, (x, y) => x - y)) return opts.out;
  const nOut = ensureNativeOut(opts.out);
  if (typeof nativeSubtractInto === 'function') {
    nativeSubtractInto(ensureNativeUfunc(a), ensureNativeUfunc(b), nOut);
  } else {
    assignComputedIntoOut(nOut, nativeSubtract(ensureNativeUfunc(a), ensureNativeUfunc(b)));
  }
  return opts.out;
}

/** Elementwise multiplication. Supports `opts.out` for in-place output. */
export function multiply(a: INdArray, b: INdArray, opts?: UfuncOptions): INdArray {
  if (opts?.pooled && !opts.out) {
    const pooled = getOrCreatePooledOut('multiply', a as NativeArray, b as NativeArray);
    if (pooled) {
      const na = ensureNativeUfunc(a), nb = ensureNativeUfunc(b);
      if (typeof nativeMultiplyInto === 'function') nativeMultiplyInto(na, nb, pooled);
      else assignComputedIntoOut(pooled, nativeMultiply(na, nb));
      return trackArenaResult(pooled);
    }
  }
  if (!opts?.out) {
    if (a.size <= JS_UFUNC_THRESHOLD_CHEAP) {
      const av = getContiguousF64View(a);
      const bv = getContiguousF64View(b);
      if (av && bv && av.length === bv.length) {
        const out = new Float64Array(av.length);
        for (let i = 0; i < av.length; i++) out[i] = av[i] * bv[i];
        return trackArenaResult(buildLiteFromF64(out, a.shape));
      }
    }
    return trackArenaResult(nativeMultiply(ensureNativeUfunc(a), ensureNativeUfunc(b)) as NativeArray);
  }
  if (tryBinaryIntoLite(a, b, opts.out, (x, y) => x * y)) return opts.out;
  const nOut = ensureNativeOut(opts.out);
  if (typeof nativeMultiplyInto === 'function') {
    nativeMultiplyInto(ensureNativeUfunc(a), ensureNativeUfunc(b), nOut);
  } else {
    assignComputedIntoOut(nOut, nativeMultiply(ensureNativeUfunc(a), ensureNativeUfunc(b)));
  }
  return opts.out;
}

/** Elementwise division. Supports `opts.out` for in-place output. */
export function divide(a: INdArray, b: INdArray, opts?: UfuncOptions): INdArray {
  if (opts?.pooled && !opts.out) {
    const pooled = getOrCreatePooledOut('divide', a as NativeArray, b as NativeArray);
    if (pooled) {
      const na = ensureNativeUfunc(a), nb = ensureNativeUfunc(b);
      if (typeof nativeDivideInto === 'function') nativeDivideInto(na, nb, pooled);
      else assignComputedIntoOut(pooled, nativeDivide(na, nb));
      return trackArenaResult(pooled);
    }
  }
  if (!opts?.out) {
    if (a.size <= JS_UFUNC_THRESHOLD_CHEAP) {
      const av = getContiguousF64View(a);
      const bv = getContiguousF64View(b);
      if (av && bv && av.length === bv.length) {
        const out = new Float64Array(av.length);
        for (let i = 0; i < av.length; i++) out[i] = av[i] / bv[i];
        return trackArenaResult(buildLiteFromF64(out, a.shape));
      }
    }
    return trackArenaResult(nativeDivide(ensureNativeUfunc(a), ensureNativeUfunc(b)) as NativeArray);
  }
  if (tryBinaryIntoLite(a, b, opts.out, (x, y) => x / y)) return opts.out;
  const nOut = ensureNativeOut(opts.out);
  if (typeof nativeDivideInto === 'function') {
    nativeDivideInto(ensureNativeUfunc(a), ensureNativeUfunc(b), nOut);
  } else {
    assignComputedIntoOut(nOut, nativeDivide(ensureNativeUfunc(a), ensureNativeUfunc(b)));
  }
  return opts.out;
}

/** Fused multiply-add: `a * b + c` computed in one native pass when available. */
export function fma(a: INdArray, b: INdArray, c: INdArray): INdArray {
  if (typeof nativeKernelFma === 'function') {
    const out = nativeKernelFma(ensureNativeUfunc(a), ensureNativeUfunc(b), ensureNativeUfunc(c)) as NativeArray;
    if (activeArenaDepth !== 0) {
      const arena: MaybeArena = currentArena();
      if (arena) arena.track(out);
    }
    return out;
  }
  return add(multiply(a, b), c);
}

function unaryWithOptions(
  opName: UnaryOpName,
  op: UnaryNative,
  opInto: UnaryIntoNative | undefined,
  a: INdArray,
  opts?: UfuncOptions,
  jsFastFn?: (x: number) => number,
  jsFastThreshold = JS_UFUNC_THRESHOLD_CHEAP,
): INdArray {
  if (opts?.pooled && !opts.out) {
    const pooled = getOrCreateUnaryPooledOut(opName, a as NativeArray);
    if (pooled) {
      const na = ensureNativeUfunc(a);
      if (typeof opInto === 'function') opInto(na, pooled);
      else assignComputedIntoOut(pooled, op(na));
      return trackArenaResult(pooled);
    }
  }

  if (!opts?.out) {
    if (jsFastFn && a.size <= jsFastThreshold) {
      const av = getContiguousF64View(a);
      if (av) {
        const out = new Float64Array(av.length);
        for (let i = 0; i < av.length; i++) out[i] = jsFastFn(av[i]);
        return trackArenaResult(buildLiteFromF64(out, a.shape));
      }
    }
    return trackArenaResult(op(ensureNativeUfunc(a)) as NativeArray);
  }

  if (typeof opInto === 'function') {
    opInto(ensureNativeUfunc(a), opts.out as NativeArray);
    return opts.out;
  }

  const computed = op(ensureNativeUfunc(a));
  assignComputedIntoOut(opts.out as NativeArray, computed);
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
    JS_UFUNC_THRESHOLD_TRANSCENDENTAL,
  );
}

/** Elementwise exponential. Supports `opts.out` for in-place output. */
export function exp(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(
    'exp',
    nativeExp as UnaryNative,
    nativeExpInto as UnaryIntoNative | undefined,
    a,
    opts,
    (x) => Math.exp(x),
    JS_UFUNC_THRESHOLD_TRANSCENDENTAL,
  );
}

/** Elementwise natural logarithm. Supports `opts.out` for in-place output. */
export function log(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(
    'log',
    nativeLog as UnaryNative,
    nativeLogInto as UnaryIntoNative | undefined,
    a,
    opts,
    (x) => Math.log(x),
    JS_UFUNC_THRESHOLD_TRANSCENDENTAL,
  );
}
