/**
 * NdArray TypeScript wrapper.
 *
 * This module provides the high-level NdArray interface that wraps
 * the native Rust NdArray exposed via napi-rs. It caches metadata
 * (shape, strides, dtype) on the JS side to avoid FFI round-trips.
 */

import type { DTypeLike } from './dtypes.js';

// The native binding will be imported at runtime.
// During development, we use a type declaration.

/** Options for reduction operations. */
export interface ReduceOptions {
  axis?: number | number[];
  keepdims?: boolean;
  dtype?: DTypeLike;
}

/**
 * NdArray interface — the public contract for ndarx arrays.
 *
 * This matches NumPy's ndarray API as closely as JS allows.
 * See plan section 5.3 for TypeScript typing strategy.
 */
export interface INdArray {
  /** Shape of the array. Empty array for 0-d (scalar) arrays. */
  readonly shape: readonly number[];
  /** Element strides (not byte strides). */
  readonly strides: readonly number[];
  /** Dtype string identifier. */
  readonly dtype: DTypeLike;
  /** Number of dimensions. */
  readonly ndim: number;
  /** Total number of elements. */
  readonly size: number;
  /** Total bytes of array data. */
  readonly nbytes: number;
  /** Transpose view (reversed axes). */
  readonly T: INdArray;
  /** The base array if this is a view, or null if this owns its data. */
  readonly base: INdArray | null;

  /** Reshape the array. Returns a view if possible. */
  reshape(shape: number[]): INdArray;
  /** Create a deep copy. */
  copy(): INdArray;
  /** Convert to nested JS arrays. */
  tolist(): unknown;
  /** String representation. */
  toString(): string;

  // Reduction methods — overloaded for scalar vs array return.
  // Full reductions return number; axis reductions return INdArray.
  sum(): number;
  sum(opts: ReduceOptions): INdArray;
  mean(): number;
  mean(opts: ReduceOptions): INdArray;
  min(): number;
  min(opts: ReduceOptions): INdArray;
  max(): number;
  max(opts: ReduceOptions): INdArray;
}

// The actual NdArray class implementation will be provided once
// the native binding is built. This file defines the public interface.
