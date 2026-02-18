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
import { NdArrayLite, isNdArrayLite } from './ndarray-lite.js';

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

const JS_CONCAT_THRESHOLD_ELEMENTS = 65536;
const JS_CONCAT_MAX_ARRAYS = 4;

function ensureNativeApi(a: NdArrayLike): NdArrayLike {
  if (isNdArrayLite(a)) return (a as unknown as NdArrayLite).toNative() as unknown as NdArrayLike;
  return a;
}

function ensureNativeAllApi(arrays: NdArrayLike[]): NdArrayLike[] {
  let needsCopy = false;
  for (let i = 0; i < arrays.length; i++) {
    if (isNdArrayLite(arrays[i])) { needsCopy = true; break; }
  }
  if (!needsCopy) return arrays;
  return arrays.map(ensureNativeApi);
}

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

function getWritableF64View(a: NdArrayLike): Float64Array | null {
  if (isNdArrayLite(a)) {
    const lite = a as unknown as NdArrayLite;
    if (lite.dtype === 'float64' && lite.isCContiguous) {
      if (lite.offset === 0 && lite.data.length === lite.size) return lite.data;
      return lite.data.subarray(lite.offset, lite.offset + lite.size);
    }
    return null;
  }
  if (a.dtype !== 'float64' || typeof a.toF64View !== 'function') return null;
  const view = a.toF64View();
  if (!(view instanceof Float64Array) || view.length !== a.size) return null;
  return view;
}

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
  if (isNdArrayLite(a)) return a.sumAll();
  return nativeSumAllScalar(ensureNativeApi(a));
}

/** Arithmetic mean. */
export function mean(a: NdArrayLike): number;
export function mean(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function mean(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.meanAxis(opts.axis, opts.keepdims ?? false);
  if (isNdArrayLite(a)) return a.meanAll();
  return nativeMeanAllScalar(ensureNativeApi(a));
}

/** Minimum value. */
export function min(a: NdArrayLike): number;
export function min(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function min(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.minAxis(opts.axis, opts.keepdims ?? false);
  if (isNdArrayLite(a)) return a.minAll();
  return nativeMinAllScalar(ensureNativeApi(a));
}

/** Maximum value. */
export function max(a: NdArrayLike): number;
export function max(a: NdArrayLike, opts: ReduceOpts): NdArrayLike;
export function max(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  if (opts?.axis !== undefined) return a.maxAxis(opts.axis, opts.keepdims ?? false);
  if (isNdArrayLite(a)) return a.maxAll();
  return nativeMaxAllScalar(ensureNativeApi(a));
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
const JS_CREATION_THRESHOLD_ELEMENTS = 65536;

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
    if (typed.length <= JS_CREATION_THRESHOLD_ELEMENTS) {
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
    if (typed.length <= JS_CREATION_THRESHOLD_ELEMENTS) {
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
  const view = getContiguousF64View(a);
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
const cumsumPoolCache = new Map<number, { buf: Float64Array; lite: NdArrayLike }>();
const cumprodPoolCache = new Map<number, { buf: Float64Array; lite: NdArrayLike }>();

function getPooledCumBuf(
  cache: Map<number, { buf: Float64Array; lite: NdArrayLike }>,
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

/** Cumulative sum (flattened or along an axis). */
export function cumsum(a: NdArrayLike, opts?: { axis?: number; out?: NdArrayLike; pooled?: boolean }): NdArrayLike {
  const axis = opts?.axis;
  // JS fast path: flat cumsum on contiguous float64 (avoids FFI overhead)
  if (axis === undefined || axis === null) {
    const view = getContiguousF64Flat(a);
    if (view) {
      // out= parameter: write directly into caller's buffer (zero allocation)
      if (opts?.out) {
        const dst = getWritableF64View(opts.out);
        if (dst && dst.length >= view.length) {
          let acc = 0;
          for (let i = 0; i < view.length; i++) { acc += view[i]; dst[i] = acc; }
          return opts.out;
        }
      }
      // pooled mode: reuse cached buffer per size (zero allocation for repeated calls)
      if (opts?.pooled) {
        const { buf, lite } = getPooledCumBuf(cumsumPoolCache, view.length);
        let acc = 0;
        for (let i = 0; i < view.length; i++) { acc += view[i]; buf[i] = acc; }
        return lite;
      }
      const out = new Float64Array(view.length);
      let acc = 0;
      for (let i = 0; i < view.length; i++) {
        acc += view[i];
        out[i] = acc;
      }
      return NdArrayLite._fastCreate(out, [view.length]) as unknown as NdArrayLike;
    }
  }
  // JS fast path: axis cumsum on NdArrayLite
  if (isNdArrayLite(a)) return (a as unknown as NdArrayLite).cumsum(axis ?? null) as unknown as NdArrayLike;
  return a.cumsum(axis ?? null);
}

/** Cumulative product (flattened or along an axis). */
export function cumprod(a: NdArrayLike, opts?: { axis?: number; out?: NdArrayLike; pooled?: boolean }): NdArrayLike {
  const axis = opts?.axis;
  // JS fast path: flat cumprod on contiguous float64
  if (axis === undefined || axis === null) {
    const view = getContiguousF64Flat(a);
    if (view) {
      // out= parameter: write directly into caller's buffer (zero allocation)
      if (opts?.out) {
        const dst = getWritableF64View(opts.out);
        if (dst && dst.length >= view.length) {
          let acc = 1;
          for (let i = 0; i < view.length; i++) { acc *= view[i]; dst[i] = acc; }
          return opts.out;
        }
      }
      // pooled mode: reuse cached buffer per size (zero allocation for repeated calls)
      if (opts?.pooled) {
        const { buf, lite } = getPooledCumBuf(cumprodPoolCache, view.length);
        let acc = 1;
        for (let i = 0; i < view.length; i++) { acc *= view[i]; buf[i] = acc; }
        return lite;
      }
      const out = new Float64Array(view.length);
      let acc = 1;
      for (let i = 0; i < view.length; i++) {
        acc *= view[i];
        out[i] = acc;
      }
      return NdArrayLite._fastCreate(out, [view.length]) as unknown as NdArrayLike;
    }
  }
  if (isNdArrayLite(a)) return (a as unknown as NdArrayLite).cumprod(axis ?? null) as unknown as NdArrayLike;
  return a.cumprod(axis ?? null);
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
  const axis = opts?.axis ?? null;
  // Always delegate to Rust pdqsort — it outperforms JS TimSort at all sizes,
  // especially for shuffled data at small sizes (1K+).
  return nativeSort(ensureNativeApi(a), axis ?? null);
}

/** Return the indices that would sort an array. */
export function argsort(a: NdArrayLike, opts?: { axis?: number | null }): NdArrayLike {
  return nativeArgsort(ensureNativeApi(a), opts?.axis ?? null);
}

/** Binary search in a sorted 1-D array. */
export function searchsorted(
  a: NdArrayLike,
  v: NdArrayLike,
  side?: 'left' | 'right',
  sorter?: number[] | null,
): NdArrayLike {
  if (sorter === undefined || sorter === null) {
    return nativeSearchsorted(ensureNativeApi(a), ensureNativeApi(v), side ?? 'left');
  }
  const sorted = a.take(sorter, 0);
  return nativeSearchsorted(ensureNativeApi(sorted), ensureNativeApi(v), side ?? 'left');
}

// ---------------------------------------------------------------------------
// Concatenation and stacking free functions (P2-E)
// ---------------------------------------------------------------------------

/** Concatenate arrays along an existing axis. */
export function concatenate(arrays: NdArrayLike[], opts?: { axis?: number }): NdArrayLike {
  const axis = opts?.axis ?? 0;
  if (
    JS_CONCAT_THRESHOLD_ELEMENTS > 0
    && axis === 0
    && arrays.length > 0
    && arrays.length <= JS_CONCAT_MAX_ARRAYS
  ) {
    const views = new Array<Float64Array>(arrays.length);
    let total = 0;
    for (let i = 0; i < arrays.length; i++) {
      const view = getContiguousF64View(arrays[i]);
      if (!view) {
        total = -1;
        break;
      }
      views[i] = view;
      total += view.length;
      if (total > JS_CONCAT_THRESHOLD_ELEMENTS) {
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
      // Compute output shape: sum axis-0 dimensions, keep others
      const baseShape = Array.from(arrays[0].shape as number[]);
      let axis0Sum = 0;
      for (let i = 0; i < arrays.length; i++) axis0Sum += (arrays[i].shape as number[])[0] ?? 0;
      const outShape = baseShape.length > 0 ? [axis0Sum, ...baseShape.slice(1)] : [total];
      return NdArrayLite._fastCreate(out, outShape);
    }
  }

  return nativeConcatenate(ensureNativeAllApi(arrays), axis);
}

/** Stack arrays along a new axis. */
export function stack(arrays: NdArrayLike[], opts?: { axis?: number }): NdArrayLike {
  return nativeStack(ensureNativeAllApi(arrays), opts?.axis ?? 0);
}

/** Vertical stack (row-wise). */
export function vstack(arrays: NdArrayLike[]): NdArrayLike {
  return nativeVstack(ensureNativeAllApi(arrays));
}

/** Horizontal stack (column-wise). */
export function hstack(arrays: NdArrayLike[]): NdArrayLike {
  return nativeHstack(ensureNativeAllApi(arrays));
}

/** Split an array into sub-arrays at given indices. */
export function split(a: NdArrayLike, indices: number[], opts?: { axis?: number }): NdArrayLike[] {
  return nativeSplit(ensureNativeApi(a), indices, opts?.axis ?? 0);
}

/** Split an array into equal sections. */
export function splitEqual(a: NdArrayLike, sections: number, opts?: { axis?: number }): NdArrayLike[] {
  return nativeSplitEqual(ensureNativeApi(a), sections, opts?.axis ?? 0);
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
