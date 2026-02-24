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
import { NdArrayLite, isNdArrayLite, promote, promoteAll } from './ndarray-lite.js';
import {
  LITE_CONCAT_MAX_ARRAYS,
  LITE_CONCAT_MAX_ELEMENTS,
  shouldCreateLite,
} from './dispatch-policy.js';
import { BoundedPoolCache } from './pool-cache.js';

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

// The native NdArray class is imported at runtime from the generated binding.
// We use `any` for the NdArray type here to avoid circular dependency issues
// with the generated index.js. The actual type safety is provided by the
// overloaded signatures below.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type NdArrayLike = any;

function getContiguousF64View(a: NdArrayLike): Float64Array | null {
  if (isNdArrayLite(a)) {
    const lite = a as unknown as NdArrayLite;
    if (lite.dtype === 'float64' && lite.isCContiguous) {
      return lite.toF64View();
    }
    return null;
  }
  if (a.dtype !== 'float64' || a.ndim !== 1 || typeof a.toF64View !== 'function') {
    return null;
  }
  const view = a.toF64View();
  if (!(view instanceof Float64Array) || view.length !== a.size) {
    return null;
  }
  return view;
}

function getContiguousF64Flat(a: NdArrayLike): Float64Array | null {
  if (isNdArrayLite(a)) {
    const lite = a as unknown as NdArrayLite;
    if (lite.dtype === 'float64' && lite.isCContiguous) {
      return lite.toF64View();
    }
    return null;
  }
  if (a.dtype !== 'float64' || typeof a.toF64View !== 'function') return null;
  const view = a.toF64View();
  if (!(view instanceof Float64Array) || view.length !== a.size) return null;
  return view;
}

type F64ViewMode = 'read-1d' | 'flat' | 'write';

function getF64View(a: NdArrayLike, mode: F64ViewMode): Float64Array | null {
  if (mode === 'read-1d') return getContiguousF64View(a);
  return getContiguousF64Flat(a);
}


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
  if (opts?.axis !== undefined) return (a as Record<string, Function>)[axisMethod](opts.axis, opts.keepdims ?? false);
  if (isNdArrayLite(a)) return liteAll(a as NdArrayLite);
  return nativeAll(promote(a));
}

function reduceB(
  a: NdArrayLike,
  opts: ReduceOpts | undefined,
  axisMethod: AxisReduceMethod,
  allMethod: ScalarReduceMethod,
): number | NdArrayLike {
  if (opts?.axis !== undefined) return (a as Record<string, Function>)[axisMethod](opts.axis, opts.keepdims ?? false);
  return (a as Record<string, Function>)[allMethod]();
}

// ---------------------------------------------------------------------------
// Reduction free functions
// ---------------------------------------------------------------------------

/** Sum of array elements. */
export function sum(a: NdArrayLike): number;
export function sum(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function sum(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceA(a, opts, 'sumAxis', (lite) => lite.sumAll(), nativeSumAllScalar);
}

/** Arithmetic mean. */
export function mean(a: NdArrayLike): number;
export function mean(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function mean(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceA(a, opts, 'meanAxis', (lite) => lite.meanAll(), nativeMeanAllScalar);
}

/** Minimum value. */
export function min(a: NdArrayLike): number;
export function min(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function min(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceA(a, opts, 'minAxis', (lite) => lite.minAll(), nativeMinAllScalar);
}

/** Maximum value. */
export function max(a: NdArrayLike): number;
export function max(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function max(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceA(a, opts, 'maxAxis', (lite) => lite.maxAll(), nativeMaxAllScalar);
}

/** Product of elements. */
export function prod(a: NdArrayLike): number;
export function prod(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function prod(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceB(a, opts, 'prodAxis', 'prodAll');
}

/** Index of minimum value. */
export function argmin(a: NdArrayLike): number;
export function argmin(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function argmin(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceB(a, opts, 'argminAxis', 'argminAll');
}

/** Index of maximum value. */
export function argmax(a: NdArrayLike): number;
export function argmax(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function argmax(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceB(a, opts, 'argmaxAxis', 'argmaxAll');
}

// -- NaN-aware reductions --

/** NaN-safe sum (treats NaN as 0). */
export function nansum(a: NdArrayLike): number;
export function nansum(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function nansum(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceB(a, opts, 'nansumAxis', 'nansumAll');
}

/** NaN-safe mean (skips NaN). */
export function nanmean(a: NdArrayLike): number;
export function nanmean(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function nanmean(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceB(a, opts, 'nanmeanAxis', 'nanmeanAll');
}

/** NaN-safe minimum. */
export function nanmin(a: NdArrayLike): number;
export function nanmin(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function nanmin(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceB(a, opts, 'nanminAxis', 'nanminAll');
}

/** NaN-safe maximum. */
export function nanmax(a: NdArrayLike): number;
export function nanmax(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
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

function isFlatNumberArray(data: unknown): data is number[] {
  if (!Array.isArray(data)) return false;
  for (let i = 0; i < data.length; i++) {
    // Reject sparse arrays and non-number values.
    if (!(i in data) || typeof data[i] !== 'number') return false;
  }
  return true;
}

function validatedNumberArrayToFloat64Array(data: number[]): Float64Array {
  // V8 fast path: `new Float64Array(array)` is JIT-optimized for dense number arrays.
  // Non-number elements become NaN, sparse holes become 0 — detect these after bulk copy.
  const out = new Float64Array(data);
  // Validate: reject sparse arrays and non-number values.
  // Check length match (handles non-array-like) and spot-check for NaN injection.
  if (out.length !== data.length) {
    throw new Error('arrayFromFlat(): data must be a flat number[]');
  }
  // A non-number value (string, undefined, null, object) in the source produces NaN
  // in the Float64Array. We only need to validate if there are NaN values AND the
  // source didn't already contain NaN (legitimate).
  for (let i = 0; i < out.length; i++) {
    if (out[i] !== out[i]) {
      // NaN detected — was it a real NaN in the source?
      if (typeof data[i] !== 'number' || !(i in data)) {
        throw new Error('arrayFromFlat(): data must be a flat number[]');
      }
    }
  }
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
  // Hot path: validate + convert number[] -> Float64Array in one pass.
  // For float64 within threshold, skip FFI entirely and return NdArrayLite.
  if (!dtype || dtype === 'float64') {
    const typed = validatedNumberArrayToFloat64Array(data);
    const shapeProduct = shape.reduce((a, b) => a * b, 1);
    if (typed.length !== shapeProduct) {
      throw new Error(`data length (${typed.length}) does not match shape product (${shapeProduct})`);
    }
    if (shouldCreateLite(typed.length, dtype)) {
      return NdArrayLite._fastCreate(typed, Array.from(shape)) as unknown as NdArrayLike;
    }
    return nativeFromFloat64Array(typed, shape);
  }

  if (!isFlatNumberArray(data)) {
    throw new Error('arrayFromFlat(): data must be a flat number[]');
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
  // Hot path: for float64 within threshold, skip FFI and return NdArrayLite directly.
  if (!shapeOrDtype || shapeOrDtype === 'float64') {
    const typed = new Float64Array(flat);
    if (shouldCreateLite(typed.length, shapeOrDtype as string | null | undefined)) {
      return NdArrayLite._fastCreate(typed, shape) as unknown as NdArrayLike;
    }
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
  return a.transposeAxes(axes);
}

/** Flatten array to 1-D (free function). Always returns a copy. */
export function flatten(a: NdArrayLike): NdArrayLike {
  return a.flatten();
}

/** Copy array (free function). Returns a contiguous copy. */
export function copy(a: NdArrayLike): NdArrayLike {
  // JS fast path: contiguous float64 → slice + NdArrayLite
  const view = getF64View(a, 'read-1d');
  if (view) {
    return NdArrayLite._fastCreate(view.slice(), Array.from(a.shape as number[])) as unknown as NdArrayLike;
  }
  return a.copy();
}

/** Type cast (free function). Returns NdArrayLite for float64→float64. */
export function astype(a: NdArrayLike, dtype: DTypeLike): NdArrayLike {
  if (dtype === 'float64' && a.dtype === 'float64') {
    return copy(a);
  }
  return a.astype(dtype);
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

  // Fast path: flat 1-D number array — skip recursive walk entirely
  // Only applies when ALL elements are numbers (not mixed with sub-arrays)
  if (typeof data[0] === 'number' && !Array.isArray(data[data.length - 1])) {
    // Spot-check last element; for fully trusted input this is enough.
    // The recursive path will catch mixed-type arrays properly.
    let allNumbers = true;
    for (let i = 0; i < data.length; i++) {
      if (typeof data[i] !== 'number') { allNumbers = false; break; }
    }
    if (allNumbers) return { flat: data as number[], shape: [data.length] };
  }

  const shape: number[] = [];
  let current: unknown = data;

  // Walk down the first element to infer shape
  while (Array.isArray(current)) {
    shape.push(current.length);
    current = current[0];
  }

  // Pre-allocate flat array from shape (avoids per-element push)
  let totalSize = 1;
  for (let i = 0; i < shape.length; i++) totalSize *= shape[i];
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
  if (data.length !== shape[depth]) {
    throw new Error(
      `array(): inconsistent array size at depth ${depth}: expected ${shape[depth]}, got ${data.length}`,
    );
  }
  for (let i = 0; i < data.length; i++) {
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

// Pooled output buffers for cumsum/cumprod (avoids per-call allocation)
const cumsumPoolCache = new BoundedPoolCache<number, { buf: Float64Array; lite: NdArrayLike }>(32);
const cumprodPoolCache = new BoundedPoolCache<number, { buf: Float64Array; lite: NdArrayLike }>(32);

function getPooledCumBuf(
  cache: BoundedPoolCache<number, { buf: Float64Array; lite: NdArrayLike }>,
  n: number,
): { buf: Float64Array; lite: NdArrayLike } {
  let entry = cache.get(n);
  if (entry) return entry;
  const buf = new Float64Array(n);
  const lite = NdArrayLite._fastCreate(buf, [n]) as unknown as NdArrayLike;
  entry = { buf, lite };
  cache.set(n, entry);
  return entry;
}

type CumOpts = { axis?: number; out?: NdArrayLike; pooled?: boolean };

function sameShape(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function shapeProduct(shape: readonly number[]): number {
  let n = 1;
  for (let i = 0; i < shape.length; i++) n *= shape[i];
  return n;
}

function cumulativeOp(
  a: NdArrayLike,
  opts: CumOpts | undefined,
  identity: number,
  accumulate: (acc: number, val: number) => number,
  poolCache: BoundedPoolCache<number, { buf: Float64Array; lite: NdArrayLike }>,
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

  if (axis === undefined || axis === null) {
    const view = getF64View(a, 'flat');
    if (view) {
      if (opts?.out) {
        const dst = getF64View(opts.out, 'write');
        if (dst && dst.length === view.length) {
          let acc = identity;
          for (let i = 0; i < view.length; i++) { acc = accumulate(acc, view[i]); dst[i] = acc; }
          return opts.out;
        }
      }
      if (opts?.pooled) {
        const { buf, lite } = getPooledCumBuf(poolCache, view.length);
        let acc = identity;
        for (let i = 0; i < view.length; i++) { acc = accumulate(acc, view[i]); buf[i] = acc; }
        return lite;
      }
      const out = new Float64Array(view.length);
      let acc = identity;
      for (let i = 0; i < view.length; i++) {
        acc = accumulate(acc, view[i]);
        out[i] = acc;
      }
      return NdArrayLite._fastCreate(out, [view.length]) as unknown as NdArrayLike;
    }
  }
  const computed = isNdArrayLite(a)
    ? (a as unknown as NdArrayLite)[nativeMethod](axis ?? null) as unknown as NdArrayLike
    : a[nativeMethod](axis ?? null);

  if (!opts?.out) return computed;
  opts.out.setSliceArray('...', computed);
  return opts.out;
}

/** Cumulative sum (flattened or along an axis). */
export function cumsum(a: NdArrayLike, opts?: CumOpts): NdArrayLike {
  return cumulativeOp(a, opts, 0, (acc, v) => acc + v, cumsumPoolCache, 'cumsum');
}

/** Cumulative product (flattened or along an axis). */
export function cumprod(a: NdArrayLike, opts?: CumOpts): NdArrayLike {
  return cumulativeOp(a, opts, 1, (acc, v) => acc * v, cumprodPoolCache, 'cumprod');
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
  if (
    LITE_CONCAT_MAX_ELEMENTS > 0
    && axis === 0
    && arrays.length > 0
    && arrays.length <= LITE_CONCAT_MAX_ARRAYS
  ) {
    const views = new Array<Float64Array>(arrays.length);
    const baseShape = Array.from(arrays[0].shape as number[]);
    // Scalars cannot be concatenated in NumPy-style semantics.
    if (baseShape.length === 0) {
      return nativeConcatenate(promoteAll(arrays), axis);
    }
    let total = 0;
    let axis0Sum = 0;
    for (let i = 0; i < arrays.length; i++) {
      const view = getContiguousF64View(arrays[i]);
      if (!view) {
        total = -1;
        break;
      }
      const shape = Array.from(arrays[i].shape as number[]);
      if (shape.length !== baseShape.length) {
        total = -1;
        break;
      }
      for (let d = 1; d < shape.length; d++) {
        if (shape[d] !== baseShape[d]) {
          total = -1;
          break;
        }
      }
      if (total < 0) break;
      if (shapeProduct(shape) !== view.length) {
        total = -1;
        break;
      }
      views[i] = view;
      total += view.length;
      axis0Sum += shape[0] ?? 0;
      if (total > LITE_CONCAT_MAX_ELEMENTS) {
        total = -1;
        break;
      }
    }
    if (total >= 0) {
      const out = new Float64Array(total);
      let offset = 0;
      for (let i = 0; i < views.length; i++) {
        out.set(views[i], offset);
        offset += views[i].length;
      }
      const outShape = baseShape.length > 0 ? [axis0Sum, ...baseShape.slice(1)] : [total];
      if (shapeProduct(outShape) !== total) {
        return nativeConcatenate(promoteAll(arrays), axis);
      }
      return NdArrayLite._fastCreate(out, outShape);
    }
  }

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
