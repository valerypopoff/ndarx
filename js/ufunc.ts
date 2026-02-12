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

function withOptionalOut(
  op: (a: NativeArray, b: NativeArray) => NativeArray,
  opInto: (a: NativeArray, b: NativeArray, out: NativeArray) => void,
  a: INdArray,
  b: INdArray,
  opts?: UfuncOptions,
): INdArray {
  if (opts?.out) {
    opInto(a as NativeArray, b as NativeArray, opts.out as NativeArray);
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
