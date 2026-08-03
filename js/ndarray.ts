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

/** Options for a scalar reduction. */
export interface ScalarReduceOptions {
  axis?: never;
  keepdims?: boolean;
}

/** Options that select an axis reduction and therefore return an array. */
export interface AxisReduceOptions {
  axis: number | number[];
  keepdims?: boolean;
}

/** Discriminated public reduction options. */
export type ReduceOptions = ScalarReduceOptions | AxisReduceOptions;

/**
 * NdArray interface — the public contract for ndarx arrays.
 *
 * This is the backend-independent contract implemented by public array values.
 * Individual operations document their supported NumPy-inspired semantics.
 */
export interface INdArray {
  // -- Properties --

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
  /** Element size in bytes for the current dtype. */
  readonly itemSize: number;
  /** Transpose view (reversed axes). */
  readonly T: INdArray;
  /** Flat iterator over array elements in C-order. */
  readonly flat: IterableIterator<number>;
  /** Whether this array is a view of another array's data. */
  readonly isView: boolean;
  /** Whether the data is C-contiguous. */
  readonly isCContiguous: boolean;
  /** Whether the data is Fortran-contiguous. */
  readonly isFContiguous: boolean;

  // -- Core methods --

  /** Reshape the array. Returns a view if possible. */
  reshape(shape: number[]): INdArray;
  /** Transpose using an explicit axis permutation. Returns a view. */
  transposeAxes(axes: number[]): INdArray;
  /** Swap two axes. Returns a view. */
  swapAxes(axis1: number, axis2: number): INdArray;
  /** Move source axis/axes to destination position(s). Returns a view. */
  moveAxis(source: number | number[], destination: number | number[]): INdArray;
  /** Broadcast to a target shape as a read-only view. */
  broadcastTo(shape: number[]): INdArray;
  /** Create a deep copy. */
  copy(): INdArray;
  /** NumPy-style string representation. */
  toString(): string;
  /** Formatted shape string, e.g. "(3, 4)". */
  shapeStr(): string;

  // -- Element access --

  /** Read a single element by multi-dimensional index, returned as f64. */
  item(indices: number[]): number;
  /** Return all elements as a flat number array. */
  toF64Array(): number[] | Float64Array;
  /**
   * Optional live Float64Array view. The JS-lite tier may expose one for a
   * contiguous array; the native tier returns null rather than exposing
   * Rust-owned storage across the FFI boundary.
   */
  toF64View?(): Float64Array | null;
  /** Experimental file writer installed only by the experimental facade. */
  tofile(path: string, opts?: { sep?: string }): void;
  /** Convert array contents to nested JS arrays (NumPy-style). */
  tolist(): unknown;
  /** Flatten to 1-D copy. */
  flatten(): INdArray;

  // -- Type casting --

  /** Cast to a new dtype. Returns a new owned copy. */
  astype(dtype: DTypeLike): INdArray;

  // -- Slicing & indexing --

  /** Slice along a single axis, returning a view. */
  sliceAxis(axis: number, start?: number | null, stop?: number | null, step?: number | null): INdArray;
  /** Integer index along a single axis, reducing that dimension. */
  indexAxis(axis: number, index: number): INdArray;
  /** Multi-dimensional basic indexing from a string like "1:3, :, 0". */
  getItem(indexStr: string): INdArray;
  /** 1-D fancy indexing along axis 0. */
  getItem(indices: number[]): INdArray;
  /** 2-D paired fancy indexing (rows, cols). */
  getItem(indices: [number[], number[]]): INdArray;
  /** Multi-dimensional basic indexing from structured specs. */
  getItemSpecs(specs: Array<{ type: string; value?: number; start?: number; stop?: number; step?: number }>): INdArray;
  /** Boolean mask indexing — select elements where mask is True. */
  booleanMask(mask: INdArray): INdArray;
  /** Take elements along an axis using integer indices. */
  take(indices: number[], axis: number): INdArray;

  // -- Mutation --

  /** Set a single element by multi-dimensional index. */
  setItemScalar(indices: number[], value: number): void;
  /** Assign a scalar value to a slice region. */
  setSliceScalar(indexStr: string, value: number): void;
  /** Assign values from a source array to a slice region. */
  setSliceArray(indexStr: string, source: INdArray): void;
  /** Set elements selected by a boolean mask to a scalar value. */
  setBooleanMaskScalar(mask: INdArray, value: number): void;
  /**
   * Unified assignment helper for basic and fancy indexing.
   * Supports:
   * - `setItem('0:3', value)`
   * - `setItem([0, 2, 4], value)` for 1-D
   * - `setItem([[rows], [cols]], value)` for paired 2-D indexing
   */
  setItem(
    index: string | number[] | [number[], number[]],
    value: number | number[] | INdArray,
  ): void;

  // -- Clipping --

  /** Clamp every element to [aMin, aMax]. */
  clip(aMin?: number | null, aMax?: number | null): INdArray;

  // -- Memory --

  /** Experimental backend-specific storage token. */
  bufferPtr(): number;
  /** Check if two arrays share the same underlying buffer. */
  sharesMemory(other: INdArray): boolean;
  /** Conservative overlap probe (true means overlap is possible). */
  mayShareMemory(other: INdArray): boolean;
  /** Experimental private capsule; this is not a real DLPack protocol. */
  __dlpack__(): unknown;
  /** Experimental private device marker; this is not a real DLPack protocol. */
  __dlpack_device__(): [1, 0];

  // -- Reduction methods (low-level) --

  sumAll(): number;
  sumAxis(axis: number | number[], keepdims?: boolean): INdArray;
  meanAll(): number;
  meanAxis(axis: number | number[], keepdims?: boolean): INdArray;
  minAll(): number;
  minAxis(axis: number | number[], keepdims?: boolean): INdArray;
  maxAll(): number;
  maxAxis(axis: number | number[], keepdims?: boolean): INdArray;
  argminAll(): number;
  argminAxis(axis: number | number[], keepdims?: boolean): INdArray;
  argmaxAll(): number;
  argmaxAxis(axis: number | number[], keepdims?: boolean): INdArray;
  prodAll(): number;
  prodAxis(axis: number | number[], keepdims?: boolean): INdArray;

  // -- NaN-aware reductions (low-level) --

  nansumAll(): number;
  nansumAxis(axis: number | number[], keepdims?: boolean): INdArray;
  nanmeanAll(): number;
  nanmeanAxis(axis: number | number[], keepdims?: boolean): INdArray;
  nanminAll(): number;
  nanminAxis(axis: number | number[], keepdims?: boolean): INdArray;
  nanmaxAll(): number;
  nanmaxAxis(axis: number | number[], keepdims?: boolean): INdArray;

  // -- In-place arithmetic (P0-A) --

  /** In-place addition: `this += other`. */
  addInPlace(other: INdArray): void;
  /** In-place subtraction: `this -= other`. */
  subtractInPlace(other: INdArray): void;
  /** In-place multiplication: `this *= other`. */
  multiplyInPlace(other: INdArray): void;
  /** In-place division: `this /= other`. Only works for float dtypes. */
  divideInPlace(other: INdArray): void;
  /** In-place scalar addition: `this += scalar`. */
  addScalarInPlace(scalar: number): void;
  /** In-place scalar subtraction: `this -= scalar`. */
  subtractScalarInPlace(scalar: number): void;
  /** In-place scalar multiplication: `this *= scalar`. */
  multiplyScalarInPlace(scalar: number): void;
  /** In-place scalar division: `this /= scalar`. */
  divideScalarInPlace(scalar: number): void;

  // -- Statistical methods (P2-C) --

  /** Variance of all elements. ddof = degrees of freedom correction. */
  varAll(ddof?: number): number;
  /** Variance along an axis. */
  varAxis(axis: number, ddof?: number, keepdims?: boolean): INdArray;
  /** Standard deviation of all elements. */
  stdAll(ddof?: number): number;
  /** Standard deviation along an axis. */
  stdAxis(axis: number, ddof?: number, keepdims?: boolean): INdArray;
  /** Cumulative sum (flattened or along an axis). */
  cumsum(axis?: number | null): INdArray;
  /** @internal Best-effort direct cumulative sum writer for the experimental API. */
  cumsumInto?(out: INdArray, axis?: number | null): boolean;
  /** Cumulative product (flattened or along an axis). */
  cumprod(axis?: number | null): INdArray;
  /** @internal Best-effort direct cumulative product writer for the experimental API. */
  cumprodInto?(out: INdArray, axis?: number | null): boolean;
  /** Median of all elements. */
  medianAll(): number;
}
