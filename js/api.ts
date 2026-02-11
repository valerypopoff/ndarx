/**
 * NumPy-like free function API for ndarx.
 *
 * Provides unified free functions that dispatch to the native NdArray methods
 * with options-object pattern matching NumPy's keyword arguments.
 *
 * Usage:
 *   import { sum, mean, zerosLike, where_, clip, arrayNested } from 'ndarx';
 *
 *   sum(a);                          // full reduction → number
 *   sum(a, { axis: 0 });             // axis reduction → NdArray
 *   sum(a, { axis: 0, keepdims: true });
 *
 *   zerosLike(a);                    // same shape/dtype as a
 *   where_(greater(a, 3), a, zerosLike(a));
 *   clip(a, 0, 255);
 */

import type { DTypeLike } from './dtypes.js';
import type { ReduceOptions } from './ndarray.js';

// Import creation functions from the binding loader (native or Wasm).
// This import targets js/loader.ts, NOT js/index.ts, so there is no
// circular dependency.
import {
  zeros as nativeZeros,
  ones as nativeOnes,
  empty as nativeEmpty,
  full as nativeFull,
  array as nativeArray,
} from './loader.js';

// The native NdArray class is imported at runtime from the generated binding.
// We use `any` for the NdArray type here to avoid circular dependency issues
// with the generated index.js. The actual type safety is provided by the
// overloaded signatures below.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type NdArrayLike = any;

/** Options for reduction operations (matches NumPy kwargs). @alias ReduceOptions */
export type ReduceOpts = ReduceOptions;

// ---------------------------------------------------------------------------
// Reduction free functions
// ---------------------------------------------------------------------------

/** Sum of array elements. */
export function sum(a: NdArrayLike): number;
export function sum(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function sum(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.sumAxis(opts.axis, opts.keepdims ?? false);
  return a.sumAll();
}

/** Arithmetic mean. */
export function mean(a: NdArrayLike): number;
export function mean(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function mean(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.meanAxis(opts.axis, opts.keepdims ?? false);
  return a.meanAll();
}

/** Minimum value. */
export function min(a: NdArrayLike): number;
export function min(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function min(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.minAxis(opts.axis, opts.keepdims ?? false);
  return a.minAll();
}

/** Maximum value. */
export function max(a: NdArrayLike): number;
export function max(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function max(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.maxAxis(opts.axis, opts.keepdims ?? false);
  return a.maxAll();
}

/** Product of elements. */
export function prod(a: NdArrayLike): number;
export function prod(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function prod(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.prodAxis(opts.axis, opts.keepdims ?? false);
  return a.prodAll();
}

/** Index of minimum value. */
export function argmin(a: NdArrayLike): number;
export function argmin(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function argmin(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.argminAxis(opts.axis, opts.keepdims ?? false);
  return a.argminAll();
}

/** Index of maximum value. */
export function argmax(a: NdArrayLike): number;
export function argmax(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function argmax(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.argmaxAxis(opts.axis, opts.keepdims ?? false);
  return a.argmaxAll();
}

// -- NaN-aware reductions --

/** NaN-safe sum (treats NaN as 0). */
export function nansum(a: NdArrayLike): number;
export function nansum(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function nansum(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.nansumAxis(opts.axis, opts.keepdims ?? false);
  return a.nansumAll();
}

/** NaN-safe mean (skips NaN). */
export function nanmean(a: NdArrayLike): number;
export function nanmean(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function nanmean(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.nanmeanAxis(opts.axis, opts.keepdims ?? false);
  return a.nanmeanAll();
}

/** NaN-safe minimum. */
export function nanmin(a: NdArrayLike): number;
export function nanmin(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function nanmin(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.nanminAxis(opts.axis, opts.keepdims ?? false);
  return a.nanminAll();
}

/** NaN-safe maximum. */
export function nanmax(a: NdArrayLike): number;
export function nanmax(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function nanmax(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.nanmaxAxis(opts.axis, opts.keepdims ?? false);
  return a.nanmaxAll();
}

// ---------------------------------------------------------------------------
// Creation helpers: *_like functions
// ---------------------------------------------------------------------------

/** Create a zeros array with the same shape and dtype as the given array. */
export function zerosLike(a: NdArrayLike, dtype?: DTypeLike): NdArrayLike {
  return nativeZeros(a.shape, dtype ?? a.dtype);
}

/** Create a ones array with the same shape and dtype as the given array. */
export function onesLike(a: NdArrayLike, dtype?: DTypeLike): NdArrayLike {
  return nativeOnes(a.shape, dtype ?? a.dtype);
}

/** Create an empty (zero-filled) array with the same shape and dtype. */
export function emptyLike(a: NdArrayLike, dtype?: DTypeLike): NdArrayLike {
  return nativeEmpty(a.shape, dtype ?? a.dtype);
}

/** Create a filled array with the same shape and dtype. */
export function fullLike(
  a: NdArrayLike,
  fillValue: number,
  dtype?: DTypeLike,
): NdArrayLike {
  return nativeFull(a.shape, fillValue, dtype ?? a.dtype);
}

// ---------------------------------------------------------------------------
// tolist — build nested JS arrays from flat data + shape
// ---------------------------------------------------------------------------

/**
 * Convert an NdArray to nested JS arrays (like NumPy's ndarray.tolist()).
 *
 * - 0-d → number
 * - 1-d → number[]
 * - 2-d → number[][]
 * - N-d → recursively nested
 */
export function tolist(a: NdArrayLike): unknown {
  const flat: number[] = a.tolistFlat();
  const shape: number[] = a.shape;

  if (shape.length === 0) {
    // 0-d scalar
    return flat.length > 0 ? flat[0] : 0;
  }

  return buildNested(flat, shape, 0, 0);
}

function buildNested(
  flat: number[],
  shape: number[],
  depth: number,
  offset: number,
): unknown {
  const dimSize = shape[depth];

  if (depth === shape.length - 1) {
    // Innermost dimension — return a plain number[]
    return flat.slice(offset, offset + dimSize);
  }

  // Outer dimension — recurse
  const innerSize = shape.slice(depth + 1).reduce((a, b) => a * b, 1);
  const result: unknown[] = [];
  for (let i = 0; i < dimSize; i++) {
    result.push(buildNested(flat, shape, depth + 1, offset + i * innerSize));
  }
  return result;
}

// ---------------------------------------------------------------------------
// Reshape / transpose / flatten free functions
// ---------------------------------------------------------------------------

/** Reshape array (free function). Returns a view if possible. */
export function reshape(a: NdArrayLike, shape: number[]): NdArrayLike {
  return a.reshape(shape);
}

/** Transpose array (free function). Returns a view. */
export function transpose(a: NdArrayLike): NdArrayLike {
  return a.T;
}

/** Flatten array to 1-D (free function). Always returns a copy. */
export function flatten(a: NdArrayLike): NdArrayLike {
  return a.flatten();
}

// ---------------------------------------------------------------------------
// Nested array creation helper
// ---------------------------------------------------------------------------

/**
 * Infer shape from a nested JS array and flatten to a 1-D number[].
 *
 * Supports:
 * - `[1, 2, 3]` → shape [3]
 * - `[[1, 2], [3, 4]]` → shape [2, 2]
 * - `[[[1], [2]], [[3], [4]]]` → shape [2, 2, 1]
 */
export function inferShapeAndFlatten(data: unknown): {
  flat: number[];
  shape: number[];
} {
  if (typeof data === 'number') {
    return { flat: [data], shape: [] };
  }
  if (!Array.isArray(data)) {
    throw new Error('array(): data must be a number or nested array of numbers');
  }
  if (data.length === 0) {
    return { flat: [], shape: [0] };
  }

  const shape: number[] = [];
  let current: unknown = data;

  // Walk down the first element to infer shape
  while (Array.isArray(current)) {
    shape.push(current.length);
    current = current[0];
  }

  // Flatten
  const flat: number[] = [];
  flattenRecursive(data, shape, 0, flat);
  return { flat, shape };
}

function flattenRecursive(
  data: unknown,
  shape: number[],
  depth: number,
  out: number[],
): void {
  if (depth === shape.length) {
    if (typeof data !== 'number') {
      throw new Error(
        `array(): expected number at depth ${depth}, got ${typeof data}`,
      );
    }
    out.push(data);
    return;
  }
  if (!Array.isArray(data)) {
    throw new Error(
      `array(): expected array at depth ${depth}, got ${typeof data}`,
    );
  }
  if (data.length !== shape[depth]) {
    throw new Error(
      `array(): inconsistent array size at depth ${depth}: expected ${shape[depth]}, got ${data.length}`,
    );
  }
  for (let i = 0; i < data.length; i++) {
    flattenRecursive(data[i], shape, depth + 1, out);
  }
}

/**
 * Create an NdArray from a nested JS array.
 *
 * ```ts
 * arrayNested([[1, 2, 3], [4, 5, 6]]);           // shape [2, 3], float64
 * arrayNested([[1, 2], [3, 4]], 'int32');         // shape [2, 2], int32
 * ```
 */
export function arrayNested(data: unknown, dtype?: DTypeLike): NdArrayLike {
  const { flat, shape } = inferShapeAndFlatten(data);
  return nativeArray(flat, shape, dtype);
}
