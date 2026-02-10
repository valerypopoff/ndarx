/**
 * Ufunc (universal function) wrappers.
 *
 * These will wrap the native Rust ufunc dispatch engine (Phase 4).
 * For now, this module defines the function signatures that will
 * be exposed in the np.* namespace.
 */

import type { INdArray, ReduceOptions } from './ndarray.js';
import type { DTypeLike } from './dtypes.js';

/** Options for ufunc operations. */
export interface UfuncOptions {
  /** Pre-allocated output array (not yet implemented — reserved for future use). */
  out?: INdArray;
  /** Override result dtype (not yet implemented — reserved for future use). */
  dtype?: DTypeLike;
}

// -- Binary ufuncs (to be implemented in Phase 4) --

// export function add(a: INdArray, b: INdArray | number, opts?: UfuncOptions): INdArray;
// export function subtract(a: INdArray, b: INdArray | number, opts?: UfuncOptions): INdArray;
// export function multiply(a: INdArray, b: INdArray | number, opts?: UfuncOptions): INdArray;
// export function divide(a: INdArray, b: INdArray | number, opts?: UfuncOptions): INdArray;
// export function power(a: INdArray, b: INdArray | number, opts?: UfuncOptions): INdArray;

// -- Unary ufuncs --

// export function negative(a: INdArray, opts?: UfuncOptions): INdArray;
// export function abs(a: INdArray, opts?: UfuncOptions): INdArray;
// export function sqrt(a: INdArray, opts?: UfuncOptions): INdArray;
// export function exp(a: INdArray, opts?: UfuncOptions): INdArray;
// export function log(a: INdArray, opts?: UfuncOptions): INdArray;

// -- Comparison ops --

// export function equal(a: INdArray, b: INdArray | number): INdArray;
// export function greater(a: INdArray, b: INdArray | number): INdArray;
// export function less(a: INdArray, b: INdArray | number): INdArray;
