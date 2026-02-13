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
  addInto as nativeAddInto,
  subtractInto as nativeSubtractInto,
  multiplyInto as nativeMultiplyInto,
  divideInto as nativeDivideInto,
} from './loader.js';

/** Options for ufunc operations. */
export interface UfuncOptions {
  /** Pre-allocated output array (NumPy-style `out=` semantics). */
  out?: INdArray;
  /** Override result dtype (reserved for future API-level wrappers). */
  dtype?: DTypeLike;
}

type NativeArray = INdArray & object;
type MaybeArena = ReturnType<typeof currentArena>;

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
