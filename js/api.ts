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
import type {
  AxisReduceOptions,
  INdArray,
  ReduceOptions,
  ScalarReduceOptions,
} from './ndarray.js';
import { NdArrayLite, isNdArrayLite, promote, promoteAll } from './ndarray-lite.js';
import {
  MAX_ARRAY_RANK,
  checkedJsNumberStagingSize,
  checkedShapeProduct,
  validateShapeVector,
} from './allocation-guards.js';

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
  sumAllScalar as nativeSumAllScalar,
  meanAllScalar as nativeMeanAllScalar,
  minAllScalar as nativeMinAllScalar,
  maxAllScalar as nativeMaxAllScalar,
} from './loader.js';

type NdArrayLike = INdArray;


/** Options for reduction operations (matches NumPy kwargs). @alias ReduceOptions */
export type ReduceOpts = ReduceOptions;

type AxisReduceMethod =
  | 'sumAxis' | 'meanAxis' | 'minAxis' | 'maxAxis'
  | 'prodAxis' | 'argminAxis' | 'argmaxAxis'
  | 'nansumAxis' | 'nanmeanAxis' | 'nanminAxis' | 'nanmaxAxis';

type ScalarReduceMethod =
  | 'prodAll' | 'argminAll' | 'argmaxAll'
  | 'nansumAll' | 'nanmeanAll' | 'nanminAll' | 'nanmaxAll';

function reduceA(
  a: NdArrayLike,
  opts: ReduceOpts | undefined,
  axisMethod: AxisReduceMethod,
  liteAll: (lite: NdArrayLite) => number,
  nativeAll: (arr: NdArrayLike) => number,
): number | NdArrayLike {
  if (opts?.axis !== undefined) {
    return promote(a)[axisMethod](opts.axis, opts.keepdims ?? false);
  }
  if (isNdArrayLite(a)) return liteAll(a as NdArrayLite);
  return nativeAll(promote(a));
}

function reduceB(
  a: NdArrayLike,
  opts: ReduceOpts | undefined,
  axisMethod: AxisReduceMethod,
  allMethod: ScalarReduceMethod,
): number | NdArrayLike {
  if (opts?.axis !== undefined) {
    return promote(a)[axisMethod](opts.axis, opts.keepdims ?? false);
  }
  return promote(a)[allMethod]();
}

// ---------------------------------------------------------------------------
// Reduction free functions
// ---------------------------------------------------------------------------

/** Sum of array elements. */
export function sum(a: NdArrayLike): number;
export function sum(a: NdArrayLike, opts: ScalarReduceOptions): number;
export function sum(a: NdArrayLike, opts: AxisReduceOptions): NdArrayLike;
export function sum(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceA(a, opts, 'sumAxis', (lite) => lite.sumAll(), nativeSumAllScalar);
}

/** Arithmetic mean. */
export function mean(a: NdArrayLike): number;
export function mean(a: NdArrayLike, opts: ScalarReduceOptions): number;
export function mean(a: NdArrayLike, opts: AxisReduceOptions): NdArrayLike;
export function mean(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceA(a, opts, 'meanAxis', (lite) => lite.meanAll(), nativeMeanAllScalar);
}

/** Minimum value. */
export function min(a: NdArrayLike): number;
export function min(a: NdArrayLike, opts: ScalarReduceOptions): number;
export function min(a: NdArrayLike, opts: AxisReduceOptions): NdArrayLike;
export function min(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceA(a, opts, 'minAxis', (lite) => lite.minAll(), nativeMinAllScalar);
}

/** Maximum value. */
export function max(a: NdArrayLike): number;
export function max(a: NdArrayLike, opts: ScalarReduceOptions): number;
export function max(a: NdArrayLike, opts: AxisReduceOptions): NdArrayLike;
export function max(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceA(a, opts, 'maxAxis', (lite) => lite.maxAll(), nativeMaxAllScalar);
}

/** Product of elements. */
export function prod(a: NdArrayLike): number;
export function prod(a: NdArrayLike, opts: ScalarReduceOptions): number;
export function prod(a: NdArrayLike, opts: AxisReduceOptions): NdArrayLike;
export function prod(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceB(a, opts, 'prodAxis', 'prodAll');
}

/** Index of minimum value. */
export function argmin(a: NdArrayLike): number;
export function argmin(a: NdArrayLike, opts: ScalarReduceOptions): number;
export function argmin(a: NdArrayLike, opts: AxisReduceOptions): NdArrayLike;
export function argmin(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceB(a, opts, 'argminAxis', 'argminAll');
}

/** Index of maximum value. */
export function argmax(a: NdArrayLike): number;
export function argmax(a: NdArrayLike, opts: ScalarReduceOptions): number;
export function argmax(a: NdArrayLike, opts: AxisReduceOptions): NdArrayLike;
export function argmax(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceB(a, opts, 'argmaxAxis', 'argmaxAll');
}

// -- NaN-aware reductions --

/** NaN-safe sum (treats NaN as 0). */
export function nansum(a: NdArrayLike): number;
export function nansum(a: NdArrayLike, opts: ScalarReduceOptions): number;
export function nansum(a: NdArrayLike, opts: AxisReduceOptions): NdArrayLike;
export function nansum(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceB(a, opts, 'nansumAxis', 'nansumAll');
}

/** NaN-safe mean (skips NaN). */
export function nanmean(a: NdArrayLike): number;
export function nanmean(a: NdArrayLike, opts: ScalarReduceOptions): number;
export function nanmean(a: NdArrayLike, opts: AxisReduceOptions): NdArrayLike;
export function nanmean(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceB(a, opts, 'nanmeanAxis', 'nanmeanAll');
}

/** NaN-safe minimum. */
export function nanmin(a: NdArrayLike): number;
export function nanmin(a: NdArrayLike, opts: ScalarReduceOptions): number;
export function nanmin(a: NdArrayLike, opts: AxisReduceOptions): NdArrayLike;
export function nanmin(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceB(a, opts, 'nanminAxis', 'nanminAll');
}

/** NaN-safe maximum. */
export function nanmax(a: NdArrayLike): number;
export function nanmax(a: NdArrayLike, opts: ScalarReduceOptions): number;
export function nanmax(a: NdArrayLike, opts: AxisReduceOptions): NdArrayLike;
export function nanmax(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceB(a, opts, 'nanmaxAxis', 'nanmaxAll');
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

function copyValidatedNumberArray(data: number[], length: number): number[] {
  const out = new Array<number>(length);
  for (let i = 0; i < length; i++) {
    if (!(i in data)) {
      throw new Error('arrayFromFlat(): data must be a flat number[]');
    }
    const value = data[i];
    if (typeof value !== 'number') {
      throw new Error('arrayFromFlat(): data must be a flat number[]');
    }
    out[i] = value;
  }
  return out;
}

function validatedNumberArrayToFloat64Array(data: number[], length: number): Float64Array {
  const values = copyValidatedNumberArray(data, length);
  const out = new Float64Array(length);
  for (let i = 0; i < length; i++) out[i] = values[i];
  return out;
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
  if (!Array.isArray(data)) {
    throw new Error('arrayFromFlat(): data must be a flat number[]');
  }
  const dataLength = data.length;
  const normalizedShape = validateShapeVector(shape, 'arrayFromFlat shape');
  const shapeProduct = checkedShapeProduct(normalizedShape, 'arrayFromFlat shape');
  checkedJsNumberStagingSize([dataLength], 'arrayFromFlat data');
  if (dataLength !== shapeProduct) {
    throw new Error(`data length (${dataLength}) does not match shape product (${shapeProduct})`);
  }

  // Public factories always cross the active backend boundary so result identity is stable.
  if (!dtype || dtype === 'float64') {
    const typed = validatedNumberArrayToFloat64Array(data, dataLength);
    return nativeFromFloat64Array(typed, normalizedShape);
  }

  return nativeArrayFromFlat(
    copyValidatedNumberArray(data, dataLength),
    normalizedShape,
    dtype,
  );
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
  if (!shapeOrDtype || shapeOrDtype === 'float64') {
    const typed = validatedNumberArrayToFloat64Array(flat, flat.length);
    return nativeFromFloat64Array(typed, shape);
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

  const flat = Array.from(a.toF64Array());
  const shape = a.shape;

  if (shape.length === 0) {
    // 0-d scalar
    return flat.length > 0 ? flat[0] : 0;
  }

  return buildNested(flat, shape, 0, 0);
}

function buildNested(
  flat: number[],
  shape: readonly number[],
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
  return promote(a).reshape(shape);
}

/** Transpose array (free function). Returns a view. */
export function transpose(a: NdArrayLike, axes?: number[]): NdArrayLike {
  const active = promote(a);
  if (axes === undefined) return active.T;
  return active.transposeAxes(axes);
}

/** Flatten array to 1-D (free function). Always returns a copy. */
export function flatten(a: NdArrayLike): NdArrayLike {
  return promote(a).flatten();
}

/** Copy array (free function). Returns a contiguous copy. */
export function copy(a: NdArrayLike): NdArrayLike {
  // Promotion keeps deep-imported Lite inputs usable without leaking Lite results.
  return promote(a).copy();
}

/** Type cast (free function). Returns an array owned by the active backend. */
export function astype(a: NdArrayLike, dtype: DTypeLike): NdArrayLike {
  return promote(a).astype(dtype);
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
  const shape: number[] = [];
  let current: unknown = data;

  // Walk down the first element to infer shape
  while (Array.isArray(current)) {
    if (shape.length === MAX_ARRAY_RANK) {
      throw new Error(`array input rank exceeds the cross-backend limit of ${MAX_ARRAY_RANK}`);
    }
    const length = current.length;
    shape.push(length);
    if (length === 0) break;
    current = current[0];
  }

  // Validate metadata and allocation before recursively traversing the input.
  const totalSize = checkedJsNumberStagingSize(shape, 'array input');
  const flat = new Array<number>(totalSize);
  const ref = { idx: 0 };
  flattenRecursiveInto(data, shape, 0, flat, ref);
  return { flat, shape };
}

function flattenRecursiveInto(
  data: unknown,
  shape: number[],
  depth: number,
  out: number[],
  ref: { idx: number },
): void {
  if (depth === shape.length) {
    if (typeof data !== 'number') {
      throw new Error(
        `array(): expected number at depth ${depth}, got ${typeof data}`,
      );
    }
    out[ref.idx++] = data;
    return;
  }
  if (!Array.isArray(data)) {
    throw new Error(
      `array(): expected array at depth ${depth}, got ${typeof data}`,
    );
  }
  const actualLength = data.length;
  if (actualLength !== shape[depth]) {
    throw new Error(
      `array(): inconsistent array size at depth ${depth}: expected ${shape[depth]}, got ${actualLength}`,
    );
  }
  for (let i = 0; i < shape[depth]; i++) {
    flattenRecursiveInto(data[i], shape, depth + 1, out, ref);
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

/** Options for scalar statistical operations with ddof. */
export interface ScalarStatsOptions extends ScalarReduceOptions {
  ddof?: number;
}

/** Statistics options that select an axis and therefore return an array. */
export interface AxisStatsOptions extends Omit<AxisReduceOptions, 'axis'> {
  axis: number;
  ddof?: number;
}

/** Discriminated public statistics options. */
export type StatsOptions = ScalarStatsOptions | AxisStatsOptions;

/** Variance of array elements. */
export function variance(a: NdArrayLike): number;
export function variance(a: NdArrayLike, opts: ScalarStatsOptions): number;
export function variance(a: NdArrayLike, opts: AxisStatsOptions): NdArrayLike;
export function variance(a: NdArrayLike, opts?: StatsOptions): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.varAxis(opts.axis, opts.ddof ?? 0, opts.keepdims ?? false);
  return a.varAll(opts?.ddof ?? 0);
}

/** Standard deviation of array elements. */
export function std(a: NdArrayLike): number;
export function std(a: NdArrayLike, opts: ScalarStatsOptions): number;
export function std(a: NdArrayLike, opts: AxisStatsOptions): NdArrayLike;
export function std(a: NdArrayLike, opts?: StatsOptions): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.stdAxis(opts.axis, opts.ddof ?? 0, opts.keepdims ?? false);
  return a.stdAll(opts?.ddof ?? 0);
}

type CumOpts = { axis?: number | null; out?: NdArrayLike; pooled?: boolean };

function sameShape(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function cumulativeOp(
  a: NdArrayLike,
  opts: CumOpts | undefined,
  nativeMethod: 'cumsum' | 'cumprod',
): NdArrayLike {
  const axis = opts?.axis;
  if (opts?.out) {
    const expectedShape = axis === undefined || axis === null ? [a.size] : Array.from(a.shape);
    if (!sameShape(opts.out.shape, expectedShape)) {
      throw new Error(
        `${nativeMethod}: out shape mismatch, expected [${expectedShape.join(', ')}], got [${Array.from(opts.out.shape).join(', ')}]`,
      );
    }
  }

  // `pooled` remains a compatibility hint. While the Lite tier is quarantined,
  // cumulative operations use the active backend and prioritize stable public
  // identity over JS-owned pooled buffers.
  const backendArray = promote(a);

  if (opts?.out && !isNdArrayLite(opts.out)) {
    const backendOut = promote(opts.out);
    const directMethod = nativeMethod === 'cumsum'
      ? backendArray.cumsumInto
      : backendArray.cumprodInto;

    // Facade and Lite outputs must keep their own identity and storage. Only
    // use the direct writer when promotion leaves the output object unchanged.
    if (backendOut === opts.out && typeof directMethod === 'function') {
      const wroteDirectly = axis === undefined || axis === null
        ? directMethod.call(backendArray, backendOut)
        : directMethod.call(backendArray, backendOut, axis);
      if (wroteDirectly) return opts.out;
    }
  }

  const computed = axis === undefined || axis === null
    ? backendArray[nativeMethod]()
    : backendArray[nativeMethod](axis);

  if (!opts?.out) return computed;
  opts.out.setSliceArray('...', computed);
  return opts.out;
}

/** Cumulative sum (flattened or along an axis). */
export function cumsum(a: NdArrayLike, opts?: CumOpts): NdArrayLike {
  return cumulativeOp(a, opts, 'cumsum');
}

/** Cumulative product (flattened or along an axis). */
export function cumprod(a: NdArrayLike, opts?: CumOpts): NdArrayLike {
  return cumulativeOp(a, opts, 'cumprod');
}

/** Median of all array elements. */
export function median(a: NdArrayLike): number {
  return a.medianAll();
}

type AxisArg = number | null | { axis?: number | null } | undefined;

function resolveAxisArg(axisOrOpts: AxisArg): number | null {
  if (axisOrOpts === undefined || axisOrOpts === null) return null;
  if (typeof axisOrOpts === 'number') return axisOrOpts;
  return axisOrOpts.axis ?? null;
}

// ---------------------------------------------------------------------------
// Sorting and searching free functions (P2-B)
// ---------------------------------------------------------------------------

/** Sort an array along an axis (or flattened). Returns a new sorted array. */
export function sort(a: NdArrayLike, axisOrOpts?: AxisArg): NdArrayLike {
  const axis = resolveAxisArg(axisOrOpts);
  // Always delegate to Rust pdqsort — it outperforms JS TimSort at all sizes,
  // especially for shuffled data at small sizes (1K+).
  return nativeSort(promote(a), axis ?? null);
}

/** Return the indices that would sort an array. */
export function argsort(a: NdArrayLike, axisOrOpts?: AxisArg): NdArrayLike {
  return nativeArgsort(promote(a), resolveAxisArg(axisOrOpts));
}

/** Binary search in a sorted 1-D array. */
export function searchsorted(
  a: NdArrayLike,
  v: NdArrayLike,
  side?: 'left' | 'right',
  sorter?: number[] | null,
): NdArrayLike {
  if (sorter === undefined || sorter === null) {
    return nativeSearchsorted(promote(a), promote(v), side ?? 'left', null);
  }
  const sorted = a.take(sorter, 0);
  return nativeSearchsorted(promote(sorted), promote(v), side ?? 'left', null);
}

// ---------------------------------------------------------------------------
// Concatenation and stacking free functions (P2-E)
// ---------------------------------------------------------------------------

/** Concatenate arrays along an existing axis. */
export function concatenate(arrays: NdArrayLike[], opts?: { axis?: number }): NdArrayLike {
  const axis = opts?.axis ?? 0;
  return nativeConcatenate(promoteAll(arrays), axis);
}

/** Stack arrays along a new axis. */
export function stack(arrays: NdArrayLike[], opts?: { axis?: number }): NdArrayLike {
  return nativeStack(promoteAll(arrays), opts?.axis ?? 0);
}

/** Vertical stack (row-wise). */
export function vstack(arrays: NdArrayLike[]): NdArrayLike {
  return nativeVstack(promoteAll(arrays));
}

/** Horizontal stack (column-wise). */
export function hstack(arrays: NdArrayLike[]): NdArrayLike {
  return nativeHstack(promoteAll(arrays));
}

/** Split an array into sub-arrays at given indices. */
export function split(a: NdArrayLike, indices: number[], opts?: { axis?: number }): NdArrayLike[] {
  return nativeSplit(promote(a), indices, opts?.axis ?? 0);
}

/** Split an array into equal sections. */
export function splitEqual(a: NdArrayLike, sections: number, opts?: { axis?: number }): NdArrayLike[] {
  return nativeSplitEqual(promote(a), sections, opts?.axis ?? 0);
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
