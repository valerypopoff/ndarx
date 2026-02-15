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
  __rawAdd as nativeAdd,
  __rawSubtract as nativeSubtract,
  __rawMultiply as nativeMultiply,
  __rawDivide as nativeDivide,
  negative as nativeNegative,
  abs as nativeAbs,
  sqrt as nativeSqrt,
  exp as nativeExp,
  log as nativeLog,
  kernelFma as nativeKernelFma,
  zeros as nativeZeros,
  addInto as nativeAddInto,
  subtractInto as nativeSubtractInto,
  multiplyInto as nativeMultiplyInto,
  divideInto as nativeDivideInto,
  negativeInto as nativeNegativeInto,
  absInto as nativeAbsInto,
  sqrtInto as nativeSqrtInto,
  expInto as nativeExpInto,
  logInto as nativeLogInto,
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
type UnaryNative = (a: NativeArray) => NativeArray;
type UnaryIntoNative = (a: NativeArray, out: NativeArray) => void;

const pooledOutputs = new Map<string, NativeArray>();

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
      if (typeof nativeAddInto === 'function') nativeAddInto(a as NativeArray, b as NativeArray, pooled);
      else assignComputedIntoOut(pooled, nativeAdd(a as NativeArray, b as NativeArray));
      return pooled;
    }
  }
  if (!opts?.out) {
    const result = nativeAdd(a as NativeArray, b as NativeArray) as NativeArray;
    if (activeArenaDepth !== 0) {
      const arena: MaybeArena = currentArena();
      if (arena) arena.track(result);
    }
    return result;
  }
  if (typeof nativeAddInto === 'function') {
    nativeAddInto(a as NativeArray, b as NativeArray, opts.out as NativeArray);
    return opts.out;
  }
  const computed = nativeAdd(a as NativeArray, b as NativeArray);
  assignComputedIntoOut(opts.out as NativeArray, computed);
  return opts.out;
}

/** Elementwise subtraction. Supports `opts.out` for in-place output. */
export function subtract(a: INdArray, b: INdArray, opts?: UfuncOptions): INdArray {
  if (opts?.pooled && !opts.out) {
    const pooled = getOrCreatePooledOut('subtract', a as NativeArray, b as NativeArray);
    if (pooled) {
      if (typeof nativeSubtractInto === 'function') nativeSubtractInto(a as NativeArray, b as NativeArray, pooled);
      else assignComputedIntoOut(pooled, nativeSubtract(a as NativeArray, b as NativeArray));
      return pooled;
    }
  }
  if (!opts?.out) {
    const result = nativeSubtract(a as NativeArray, b as NativeArray) as NativeArray;
    if (activeArenaDepth !== 0) {
      const arena: MaybeArena = currentArena();
      if (arena) arena.track(result);
    }
    return result;
  }
  if (typeof nativeSubtractInto === 'function') {
    nativeSubtractInto(a as NativeArray, b as NativeArray, opts.out as NativeArray);
    return opts.out;
  }
  const computed = nativeSubtract(a as NativeArray, b as NativeArray);
  assignComputedIntoOut(opts.out as NativeArray, computed);
  return opts.out;
}

/** Elementwise multiplication. Supports `opts.out` for in-place output. */
export function multiply(a: INdArray, b: INdArray, opts?: UfuncOptions): INdArray {
  if (opts?.pooled && !opts.out) {
    const pooled = getOrCreatePooledOut('multiply', a as NativeArray, b as NativeArray);
    if (pooled) {
      if (typeof nativeMultiplyInto === 'function') nativeMultiplyInto(a as NativeArray, b as NativeArray, pooled);
      else assignComputedIntoOut(pooled, nativeMultiply(a as NativeArray, b as NativeArray));
      return pooled;
    }
  }
  if (!opts?.out) {
    const result = nativeMultiply(a as NativeArray, b as NativeArray) as NativeArray;
    if (activeArenaDepth !== 0) {
      const arena: MaybeArena = currentArena();
      if (arena) arena.track(result);
    }
    return result;
  }
  if (typeof nativeMultiplyInto === 'function') {
    nativeMultiplyInto(a as NativeArray, b as NativeArray, opts.out as NativeArray);
    return opts.out;
  }
  const computed = nativeMultiply(a as NativeArray, b as NativeArray);
  assignComputedIntoOut(opts.out as NativeArray, computed);
  return opts.out;
}

/** Elementwise division. Supports `opts.out` for in-place output. */
export function divide(a: INdArray, b: INdArray, opts?: UfuncOptions): INdArray {
  if (opts?.pooled && !opts.out) {
    const pooled = getOrCreatePooledOut('divide', a as NativeArray, b as NativeArray);
    if (pooled) {
      if (typeof nativeDivideInto === 'function') nativeDivideInto(a as NativeArray, b as NativeArray, pooled);
      else assignComputedIntoOut(pooled, nativeDivide(a as NativeArray, b as NativeArray));
      return pooled;
    }
  }
  if (!opts?.out) {
    const result = nativeDivide(a as NativeArray, b as NativeArray) as NativeArray;
    if (activeArenaDepth !== 0) {
      const arena: MaybeArena = currentArena();
      if (arena) arena.track(result);
    }
    return result;
  }
  if (typeof nativeDivideInto === 'function') {
    nativeDivideInto(a as NativeArray, b as NativeArray, opts.out as NativeArray);
    return opts.out;
  }
  const computed = nativeDivide(a as NativeArray, b as NativeArray);
  assignComputedIntoOut(opts.out as NativeArray, computed);
  return opts.out;
}

/** Fused multiply-add: `a * b + c` computed in one native pass when available. */
export function fma(a: INdArray, b: INdArray, c: INdArray): INdArray {
  if (typeof nativeKernelFma === 'function') {
    const out = nativeKernelFma(a as NativeArray, b as NativeArray, c as NativeArray) as NativeArray;
    if (activeArenaDepth !== 0) {
      const arena: MaybeArena = currentArena();
      if (arena) arena.track(out);
    }
    return out;
  }
  return add(multiply(a, b), c);
}

function unaryWithOptions(
  op: UnaryNative,
  opInto: UnaryIntoNative | undefined,
  a: INdArray,
  opts?: UfuncOptions,
): INdArray {
  if (!opts?.out) {
    const result = op(a as NativeArray) as NativeArray;
    if (activeArenaDepth !== 0) {
      const arena: MaybeArena = currentArena();
      if (arena) arena.track(result);
    }
    return result;
  }

  if (typeof opInto === 'function') {
    opInto(a as NativeArray, opts.out as NativeArray);
    return opts.out;
  }

  const computed = op(a as NativeArray);
  assignComputedIntoOut(opts.out as NativeArray, computed);
  return opts.out;
}

/** Elementwise negation. Supports `opts.out` for in-place output. */
export function negative(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(nativeNegative as UnaryNative, nativeNegativeInto as UnaryIntoNative | undefined, a, opts);
}

/** Elementwise absolute value. Supports `opts.out` for in-place output. */
export function abs(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(nativeAbs as UnaryNative, nativeAbsInto as UnaryIntoNative | undefined, a, opts);
}

/** Elementwise square root. Supports `opts.out` for in-place output. */
export function sqrt(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(nativeSqrt as UnaryNative, nativeSqrtInto as UnaryIntoNative | undefined, a, opts);
}

/** Elementwise exponential. Supports `opts.out` for in-place output. */
export function exp(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(nativeExp as UnaryNative, nativeExpInto as UnaryIntoNative | undefined, a, opts);
}

/** Elementwise natural logarithm. Supports `opts.out` for in-place output. */
export function log(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(nativeLog as UnaryNative, nativeLogInto as UnaryIntoNative | undefined, a, opts);
}
