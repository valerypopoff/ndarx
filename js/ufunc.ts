/**
 * Ufunc (universal function) wrappers.
 *
 * Wraps native binary ufuncs and exposes NumPy-like `out=` behavior
 * via an options object.
 */

import type { INdArray } from './ndarray.js';
import type { DTypeLike } from './dtypes.js';
import {
  add as nativeAdd,
  subtract as nativeSubtract,
  multiply as nativeMultiply,
  divide as nativeDivide,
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

function assignComputedIntoOut(out: NativeArray, computed: NativeArray): void {
  const setter = (out as { setSliceArray?: unknown }).setSliceArray;
  if (typeof setter !== 'function') {
    throw new Error('opts.out must be an NdArray-compatible object');
  }
  // Use full-slice assignment so this works even when a tier lacks native *Into exports.
  (setter as (indexStr: string, source: NativeArray) => void).call(out, '...', computed);
}

function withOptionalOut(
  op: (a: NativeArray, b: NativeArray) => NativeArray,
  opInto: ((a: NativeArray, b: NativeArray, out: NativeArray) => void) | undefined,
  a: INdArray,
  b: INdArray,
  opts?: UfuncOptions,
): INdArray {
  if (opts?.out) {
    if (typeof opInto === 'function') {
      opInto(a as NativeArray, b as NativeArray, opts.out as NativeArray);
      return opts.out;
    }
    const computed = op(a as NativeArray, b as NativeArray);
    assignComputedIntoOut(opts.out as NativeArray, computed);
    return opts.out;
  }
  return op(a as NativeArray, b as NativeArray);
}

/** Elementwise addition. Supports `opts.out` for in-place output. */
export function add(a: INdArray, b: INdArray, opts?: UfuncOptions): INdArray {
  return withOptionalOut(nativeAdd, nativeAddInto, a, b, opts);
}

/** Elementwise subtraction. Supports `opts.out` for in-place output. */
export function subtract(a: INdArray, b: INdArray, opts?: UfuncOptions): INdArray {
  return withOptionalOut(nativeSubtract, nativeSubtractInto, a, b, opts);
}

/** Elementwise multiplication. Supports `opts.out` for in-place output. */
export function multiply(a: INdArray, b: INdArray, opts?: UfuncOptions): INdArray {
  return withOptionalOut(nativeMultiply, nativeMultiplyInto, a, b, opts);
}

/** Elementwise division. Supports `opts.out` for in-place output. */
export function divide(a: INdArray, b: INdArray, opts?: UfuncOptions): INdArray {
  return withOptionalOut(nativeDivide, nativeDivideInto, a, b, opts);
}
