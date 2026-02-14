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
  array as nativeArrayFromFlat,
  fromFloat64Array as nativeFromFloat64Array,
  eye as nativeEye,
  sort as nativeSort,
  argsort as nativeArgsort,
  searchsorted as nativeSearchsorted,
  concatenate as nativeConcatenate,
  stack as nativeStack,
  vstack as nativeVstack,
  hstack as nativeHstack,
  split as nativeSplit,
  splitEqual as nativeSplitEqual,
  linalgSolve,
  linalgInv,
  linalgDet,
  linalgNorm,
  linalgSvd,
  linalgQr,
  linalgCholesky,
  linalgLstsq,
  linalgMatrixRank,
  linalgPinv,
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
// array / arrayFromFlat
// ---------------------------------------------------------------------------

function isFlatNumberArray(data: unknown): data is number[] {
  if (!Array.isArray(data)) return false;
  for (let i = 0; i < data.length; i++) {
    // Reject sparse arrays and non-number values.
    if (!(i in data) || typeof data[i] !== 'number') return false;
  }
  return true;
}

/**
 * Low-level flat constructor with explicit shape.
 *
 * This mirrors the native binding directly:
 * `arrayFromFlat(data, shape, dtype?)`.
 */
export function arrayFromFlat(
  data: number[],
  shape: number[],
  dtype?: DTypeLike,
): NdArrayLike {
  if (!isFlatNumberArray(data)) {
    throw new Error('arrayFromFlat(): data must be a flat number[]');
  }
  // Hot path: convert number[] → Float64Array on JS side (single V8 optimized call)
  // then pass the TypedArray across FFI for bulk memcpy instead of per-element extraction
  if (!dtype || dtype === 'float64') {
    return nativeFromFloat64Array(new Float64Array(data), shape);
  }
  return nativeArrayFromFlat(data, shape, dtype);
}

/**
 * NumPy-style array constructor.
 *
 * Preferred forms:
 * - `array(nestedData, dtype?)`
 * - `array(scalar, dtype?)`
 *
 * Backward-compatible legacy form:
 * - `array(flatData, shape, dtype?)`
 */
export function array(data: unknown, dtype?: DTypeLike): NdArrayLike;
export function array(
  data: number[],
  shape: number[],
  dtype?: DTypeLike,
): NdArrayLike;
export function array(
  data: unknown,
  shapeOrDtype?: number[] | DTypeLike,
  dtype?: DTypeLike,
): NdArrayLike {
  if (Array.isArray(shapeOrDtype)) {
    return arrayFromFlat(data as number[], shapeOrDtype, dtype);
  }

  if (dtype !== undefined) {
    throw new Error(
      'array(): invalid signature. Use array(data, dtype?) or array(flatData, shape, dtype?)',
    );
  }

  const { flat, shape } = inferShapeAndFlatten(data);
  // Hot path: use TypedArray bridge for float64 (default dtype)
  if (!shapeOrDtype || shapeOrDtype === 'float64') {
    return nativeFromFloat64Array(new Float64Array(flat), shape);
  }
  return nativeArrayFromFlat(flat, shape, shapeOrDtype);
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
  if (typeof a.tolist === 'function') {
    return a.tolist();
  }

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
export function transpose(a: NdArrayLike, axes?: number[]): NdArrayLike {
  if (axes === undefined) return a.T;

  const shape = Array.from(a.shape as number[]);
  if (axes.length !== shape.length) {
    throw new Error(`transpose axes length ${axes.length} must match ndim ${shape.length}`);
  }

  const normalizeAxis = (axis: number, ndim: number): number => {
    const out = axis < 0 ? axis + ndim : axis;
    if (out < 0 || out >= ndim) {
      throw new Error(`axis ${axis} is out of bounds for array of dimension ${ndim}`);
    }
    return out;
  };

  const normalized = axes.map((ax) => normalizeAxis(ax, shape.length));
  if (new Set(normalized).size !== normalized.length) {
    throw new Error('transpose axes must be a permutation');
  }

  const outShape = normalized.map((ax) => shape[ax]);
  const product = (dims: number[]): number => dims.reduce((acc, d) => acc * d, 1);
  const cStrides = (dims: number[]): number[] => {
    if (dims.length === 0) return [];
    const strides = new Array<number>(dims.length);
    let stride = 1;
    for (let i = dims.length - 1; i >= 0; i--) {
      strides[i] = stride;
      stride *= dims[i];
    }
    return strides;
  };
  const outStrides = cStrides(outShape);
  const total = product(outShape);
  const outData = new Array<number>(total);
  for (let flat = 0; flat < total; flat++) {
    const outIdx = new Array<number>(outShape.length);
    let rem = flat;
    for (let i = 0; i < outShape.length; i++) {
      const stride = outStrides[i];
      outIdx[i] = stride === 0 ? 0 : Math.floor(rem / stride);
      rem = stride === 0 ? 0 : rem % stride;
    }
    const srcIdx = new Array<number>(shape.length);
    for (let i = 0; i < normalized.length; i++) {
      srcIdx[normalized[i]] = outIdx[i];
    }
    outData[flat] = a.item(srcIdx);
  }
  return nativeArrayFromFlat(outData, outShape, a.dtype);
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
  return array(data, dtype);
}

// ---------------------------------------------------------------------------
// Statistical free functions (P2-C)
// ---------------------------------------------------------------------------

/** Options for statistical operations with ddof. */
export interface StatsOptions extends ReduceOpts {
  ddof?: number;
}

/** Variance of array elements. */
export function variance(a: NdArrayLike): number;
export function variance(a: NdArrayLike, opts: StatsOptions): number | NdArrayLike;
export function variance(a: NdArrayLike, opts?: StatsOptions): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.varAxis(opts.axis, opts.ddof ?? 0, opts.keepdims ?? false);
  return a.varAll(opts?.ddof ?? 0);
}

/** Standard deviation of array elements. */
export function std(a: NdArrayLike): number;
export function std(a: NdArrayLike, opts: StatsOptions): number | NdArrayLike;
export function std(a: NdArrayLike, opts?: StatsOptions): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.stdAxis(opts.axis, opts.ddof ?? 0, opts.keepdims ?? false);
  return a.stdAll(opts?.ddof ?? 0);
}

/** Cumulative sum (flattened or along an axis). */
export function cumsum(a: NdArrayLike, opts?: { axis?: number }): NdArrayLike {
  return a.cumsum(opts?.axis ?? null);
}

/** Cumulative product (flattened or along an axis). */
export function cumprod(a: NdArrayLike, opts?: { axis?: number }): NdArrayLike {
  return a.cumprod(opts?.axis ?? null);
}

/** Median of all array elements. */
export function median(a: NdArrayLike): number {
  return a.medianAll();
}

// ---------------------------------------------------------------------------
// Sorting and searching free functions (P2-B)
// ---------------------------------------------------------------------------

/** Sort an array along an axis (or flattened). Returns a new sorted array. */
export function sort(a: NdArrayLike, opts?: { axis?: number | null }): NdArrayLike {
  return nativeSort(a, opts?.axis ?? null);
}

/** Return the indices that would sort an array. */
export function argsort(a: NdArrayLike, opts?: { axis?: number | null }): NdArrayLike {
  return nativeArgsort(a, opts?.axis ?? null);
}

/** Binary search in a sorted 1-D array. */
export function searchsorted(
  a: NdArrayLike,
  v: NdArrayLike,
  side?: 'left' | 'right',
  sorter?: number[] | null,
): NdArrayLike {
  if (sorter === undefined || sorter === null) {
    return nativeSearchsorted(a, v, side ?? 'left');
  }
  const sorted = a.take(sorter, 0);
  return nativeSearchsorted(sorted, v, side ?? 'left');
}

// ---------------------------------------------------------------------------
// Concatenation and stacking free functions (P2-E)
// ---------------------------------------------------------------------------

/** Concatenate arrays along an existing axis. */
export function concatenate(arrays: NdArrayLike[], opts?: { axis?: number }): NdArrayLike {
  return nativeConcatenate(arrays, opts?.axis ?? 0);
}

/** Stack arrays along a new axis. */
export function stack(arrays: NdArrayLike[], opts?: { axis?: number }): NdArrayLike {
  return nativeStack(arrays, opts?.axis ?? 0);
}

/** Vertical stack (row-wise). */
export function vstack(arrays: NdArrayLike[]): NdArrayLike {
  return nativeVstack(arrays);
}

/** Horizontal stack (column-wise). */
export function hstack(arrays: NdArrayLike[]): NdArrayLike {
  return nativeHstack(arrays);
}

/** Split an array into sub-arrays at given indices. */
export function split(a: NdArrayLike, indices: number[], opts?: { axis?: number }): NdArrayLike[] {
  return nativeSplit(a, indices, opts?.axis ?? 0);
}

/** Split an array into equal sections. */
export function splitEqual(a: NdArrayLike, sections: number, opts?: { axis?: number }): NdArrayLike[] {
  return nativeSplitEqual(a, sections, opts?.axis ?? 0);
}

// ---------------------------------------------------------------------------
// Creation free functions (P2-D)
// ---------------------------------------------------------------------------

/** Create a 2-D identity/diagonal matrix. */
export function eye(n: number, m?: number, k?: number, dtype?: DTypeLike): NdArrayLike {
  return nativeEye(n, m ?? null, k ?? 0, dtype);
}

// ---------------------------------------------------------------------------
// Linear algebra free functions (P2-A) — np.linalg namespace
// ---------------------------------------------------------------------------

export const linalg = {
  /** Solve a linear system Ax = b. */
  solve(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
    return linalgSolve(a, b);
  },
  /** Compute the matrix inverse. */
  inv(a: NdArrayLike): NdArrayLike {
    return linalgInv(a);
  },
  /** Compute the determinant. */
  det(a: NdArrayLike): number {
    return linalgDet(a);
  },
  /** Compute the matrix or vector norm. */
  norm(a: NdArrayLike, ord?: string): number {
    return linalgNorm(a, ord ?? null);
  },
  /** Singular Value Decomposition. Returns [u, s, vh]. */
  svd(a: NdArrayLike): [NdArrayLike, NdArrayLike, NdArrayLike] {
    return linalgSvd(a);
  },
  /** QR decomposition. Returns [q, r]. */
  qr(a: NdArrayLike): [NdArrayLike, NdArrayLike] {
    return linalgQr(a);
  },
  /** Cholesky decomposition. Returns lower-triangular L. */
  cholesky(a: NdArrayLike): NdArrayLike {
    return linalgCholesky(a);
  },
  /** Least-squares solution to Ax = b. */
  lstsq(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
    return linalgLstsq(a, b);
  },
  /** Compute the numerical rank of a matrix. */
  matrix_rank(a: NdArrayLike, tol?: number): number {
    return linalgMatrixRank(a, tol ?? null);
  },
  /** Moore-Penrose pseudoinverse. */
  pinv(a: NdArrayLike): NdArrayLike {
    return linalgPinv(a);
  },
};
