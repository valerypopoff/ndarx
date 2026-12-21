/**
 * Experimental statistics, reduction, histogram, and sorting helpers.
 *
 * This module owns the statistics domain. p2-core keeps compatibility
 * re-exports so historical deep imports retain their identity.
 */

import type { NdArrayLike } from './p2-internal.js';
import {
  flatData,
  flatIndex,
  makeArray,
  normalizeAxis,
  parseInteger,
  product,
  toActiveBackend,
  unflattenIndex,
} from './p2-internal.js';
import { checkedJsNumberStagingSize } from './allocation-guards.js';
import {
  kernelHistogramFromEdges as nativeKernelHistogramFromEdges,
  kernelQuantileAll as nativeKernelQuantileAll,
  kernelQuantileAxis as nativeKernelQuantileAxis,
} from './loader.js';
import { copyto, moveaxis } from './p2-indexing.js';
import { minMaxNumbers } from './p2-stats-internal.js';

function totalCmp(a: number, b: number): number {
  const aNan = Number.isNaN(a);
  const bNan = Number.isNaN(b);
  if (aNan && bNan) return 0;
  if (aNan) return 1;
  if (bNan) return -1;
  if (Object.is(a, -0) && Object.is(b, 0)) return -1;
  if (Object.is(a, 0) && Object.is(b, -0)) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function numKey(v: number): string {
  if (Number.isNaN(v)) return 'NaN';
  if (v === 0) return '0';
  return String(v);
}

function validateFiniteRange(range: readonly number[] | undefined, context: string): void {
  if (!range || range.length !== 2 || !Number.isFinite(range[0]) || !Number.isFinite(range[1])) {
    throw new Error(`${context} must contain exactly two finite bounds`);
  }
}

// Unique, quantile, NaN-reduction, histogram, covariance, and correlation helpers.

type UniqueOptions = {
  axis?: number;
  return_index?: boolean;
  return_inverse?: boolean;
  return_counts?: boolean;
};

function uniqueAxis(
  a: NdArrayLike,
  axis: number,
): { values: NdArrayLike; indices: NdArrayLike; inverse: NdArrayLike; counts: NdArrayLike } {
  const ax = normalizeAxis(axis, a.ndim);
  const moved = moveaxis(a, ax, 0);
  const sliceCount = moved.shape[0];
  const tailShape = Array.from(moved.shape.slice(1));
  const sliceSize = product(tailShape);
  const src = flatData(moved);

  const first = new Map<string, { index: number; count: number; value: number[] }>();
  const rank = new Map<string, number>();
  const order: string[] = [];
  const inverse = new Array<number>(sliceCount);
  for (let i = 0; i < sliceCount; i++) {
    const row = src.slice(i * sliceSize, (i + 1) * sliceSize);
    const key = JSON.stringify(row.map((v) => (Number.isNaN(v) ? 'NaN' : v)));
    const cur = first.get(key);
    if (!cur) {
      first.set(key, { index: i, count: 1, value: row });
      const nextRank = order.length;
      order.push(key);
      rank.set(key, nextRank);
      inverse[i] = nextRank;
    } else {
      cur.count += 1;
      inverse[i] = rank.get(key)!;
    }
  }

  const valuesFlat: number[] = [];
  const indices: number[] = [];
  const counts: number[] = [];
  for (const key of order) {
    const cur = first.get(key)!;
    valuesFlat.push(...cur.value);
    indices.push(cur.index);
    counts.push(cur.count);
  }
  const valuesMoved = makeArray(valuesFlat, [order.length, ...tailShape], a.dtype);
  return {
    values: moveaxis(valuesMoved, 0, ax),
    indices: makeArray(indices, [indices.length], 'int32'),
    inverse: makeArray(inverse, [inverse.length], 'int32'),
    counts: makeArray(counts, [counts.length], 'int32'),
  };
}

export function unique(a: NdArrayLike, opts: UniqueOptions = {}): NdArrayLike | {
  values: NdArrayLike;
  indices?: NdArrayLike;
  inverse?: NdArrayLike;
  counts?: NdArrayLike;
} {
  const full = opts.axis === undefined
    ? uniqueWithIndices(a)
    : uniqueAxis(a, opts.axis);
  const anyFlags = opts.return_index || opts.return_inverse || opts.return_counts;
  if (!anyFlags) return full.values;
  return {
    values: full.values,
    ...(opts.return_index ? { indices: full.indices } : {}),
    ...(opts.return_inverse ? { inverse: full.inverse } : {}),
    ...(opts.return_counts ? { counts: full.counts } : {}),
  };
}

export function uniqueWithIndices(a: NdArrayLike): {
  values: NdArrayLike;
  indices: NdArrayLike;
  inverse: NdArrayLike;
  counts: NdArrayLike;
} {
  const src = flatData(a);
  const first = new Map<string, { value: number; first: number; count: number }>();
  for (let i = 0; i < src.length; i++) {
    const v = src[i];
    const k = numKey(v);
    const cur = first.get(k);
    if (!cur) first.set(k, { value: v, first: i, count: 1 });
    else cur.count += 1;
  }

  const entries = Array.from(first.values()).sort((x, y) => totalCmp(x.value, y.value));
  const rank = new Map<string, number>();
  entries.forEach((e, i) => rank.set(numKey(e.value), i));

  const values = entries.map((e) => e.value);
  const indices = entries.map((e) => e.first);
  const counts = entries.map((e) => e.count);
  const inverse = src.map((v) => rank.get(numKey(v)) ?? 0);

  return {
    values: makeArray(values, [values.length], a.dtype),
    indices: makeArray(indices, [indices.length], 'int32'),
    inverse: makeArray(inverse, [inverse.length], 'int32'),
    counts: makeArray(counts, [counts.length], 'int32'),
  };
}

// ---------------------------------------------------------------------------
// Statistics completeness
// ---------------------------------------------------------------------------

function quantile1d(values: readonly number[], q: number): number {
  validateQuantile(q);
  if (values.length === 0) return Number.NaN;
  if (values.some((value) => Number.isNaN(value))) return Number.NaN;
  const sorted = Array.from(values).sort(totalCmp);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  const t = pos - lo;
  return sorted[lo] * (1 - t) + sorted[hi] * t;
}

function validateQuantiles(qVals: readonly number[]): void {
  for (const q of qVals) validateQuantile(q);
}

function validateQuantile(q: number): void {
  if (!Number.isFinite(q) || q < 0 || q > 1) {
    throw new Error(`quantile q must be in [0, 1], got ${q}`);
  }
}

function quantileAxis(a: NdArrayLike, qVals: readonly number[], axis: number): NdArrayLike {
  const hasNaN = flatData(a).some((value) => Number.isNaN(value));
  if (!hasNaN && typeof nativeKernelQuantileAxis === 'function') {
    const nativeOut = nativeKernelQuantileAxis(toActiveBackend(a), Array.from(qVals), axis, false) as NdArrayLike;
    if (qVals.length === 1) {
      const ax = normalizeAxis(axis, a.ndim);
      const shape = Array.from(a.shape);
      const outShape = shape.slice(0, ax).concat(shape.slice(ax + 1));
      return nativeOut.reshape(outShape);
    }
    return nativeOut;
  }

  const shape = Array.from(a.shape);
  const ndim = shape.length;
  const ax = normalizeAxis(axis, ndim);
  const axisLen = shape[ax];

  const outerShape = shape.slice(0, ax).concat(shape.slice(ax + 1));
  const outerSize = product(outerShape);
  const qCount = qVals.length;
  const outShape = qCount === 1 ? outerShape : [qCount, ...outerShape];
  const outData = new Array<number>(product(outShape));

  const src = flatData(a);
  for (let outerFlat = 0; outerFlat < outerSize; outerFlat++) {
    const outerIdx = unflattenIndex(outerFlat, outerShape);
    const vals = new Array<number>(axisLen);
    for (let k = 0; k < axisLen; k++) {
      const full = new Array<number>(ndim);
      let oi = 0;
      for (let d = 0; d < ndim; d++) {
        if (d === ax) full[d] = k;
        else full[d] = outerIdx[oi++];
      }
      vals[k] = src[flatIndex(full, shape)];
    }
    for (let qi = 0; qi < qCount; qi++) {
      const val = quantile1d(vals, qVals[qi]);
      if (qCount === 1) outData[outerFlat] = val;
      else outData[qi * outerSize + outerFlat] = val;
    }
  }

  return makeArray(outData, outShape, 'float64');
}

export function quantile(
  a: NdArrayLike,
  q: number | number[],
  axis?: number,
): number | NdArrayLike {
  const qVals = Array.isArray(q) ? q.slice() : [q];
  validateQuantiles(qVals);
  const hasNaN = flatData(a).some((value) => Number.isNaN(value));
  if (!hasNaN && typeof nativeKernelQuantileAll === 'function' && axis === undefined) {
    const nativeOut = nativeKernelQuantileAll(toActiveBackend(a), qVals, false) as NdArrayLike;
    if (Array.isArray(q)) return nativeOut;
    return nativeOut.item([0]);
  }
  if (axis === undefined) {
    const src = flatData(a);
    const out = qVals.map((qq) => quantile1d(src, qq));
    if (Array.isArray(q)) return makeArray(out, [out.length], 'float64');
    return out[0];
  }
  return quantileAxis(a, qVals, axis);
}

export function percentile(
  a: NdArrayLike,
  q: number | number[],
  axis?: number,
): number | NdArrayLike {
  if (Array.isArray(q)) return quantile(a, q.map((v) => v / 100), axis);
  return quantile(a, q / 100, axis);
}

function nanFiltered(values: readonly number[]): number[] {
  return values.filter((v) => !Number.isNaN(v));
}

function nanQuantile1d(values: readonly number[], q: number): number {
  return quantile1d(nanFiltered(values), q);
}

function normalizeAxes(axis: number | number[] | undefined, ndim: number): number[] {
  if (axis === undefined) return [];
  const list = Array.isArray(axis) ? axis : [axis];
  const normalized = list.map((ax) => normalizeAxis(ax, ndim));
  const unique = new Set(normalized);
  if (unique.size !== normalized.length) throw new Error('axis entries must be unique');
  return normalized.sort((a0, b0) => a0 - b0);
}

function reduceNaNAlongAxes(
  a: NdArrayLike,
  axes: number[],
  keepdims: boolean,
  reducer: (slice: number[]) => number,
): NdArrayLike {
  const shape = Array.from(a.shape);
  const reduceSet = new Set(axes);
  const keptAxes = Array.from({ length: shape.length }, (_, i) => i).filter((i) => !reduceSet.has(i));
  const keptShape = keptAxes.map((i) => shape[i]);
  const outShape = keepdims
    ? shape.map((d, i) => (reduceSet.has(i) ? 1 : d))
    : keptShape;

  const outData = new Array<number>(product(outShape));
  const src = flatData(a);
  const reduceShape = axes.map((i) => shape[i]);
  // `product([])` is one for a scalar, while any explicit zero-length axis
  // stays zero. Do not manufacture a phantom element for either case.
  const reduceSize = product(reduceShape);
  const keptSize = product(keptShape);

  for (let keptFlat = 0; keptFlat < keptSize; keptFlat++) {
    const keptIdx = keptShape.length > 0 ? unflattenIndex(keptFlat, keptShape) : [];
    const slice = new Array<number>(reduceSize);
    for (let rFlat = 0; rFlat < reduceSize; rFlat++) {
      const rIdx = reduceShape.length > 0 ? unflattenIndex(rFlat, reduceShape) : [];
      const full = new Array<number>(shape.length);
      let kPtr = 0;
      let rPtr = 0;
      for (let d = 0; d < shape.length; d++) {
        full[d] = reduceSet.has(d) ? rIdx[rPtr++] : keptIdx[kPtr++];
      }
      slice[rFlat] = src[flatIndex(full, shape)];
    }
    outData[keptFlat] = reducer(slice);
  }

  return makeArray(outData, outShape, 'float64');
}

function nanVar1d(values: readonly number[], ddof: number): number {
  const filtered = nanFiltered(values);
  const n = filtered.length;
  if (n === 0) return Number.NaN;
  const denom = n - ddof;
  if (!(denom > 0)) return Number.NaN;
  const mean = filtered.reduce((acc, v) => acc + v, 0) / n;
  let acc = 0;
  for (const v of filtered) {
    const d = v - mean;
    acc += d * d;
  }
  return acc / denom;
}

function nanVarSingleton(value: number, ddof: number): number {
  if (Number.isNaN(value)) return Number.NaN;
  if (!(1 - ddof > 0) || !Number.isFinite(value)) return Number.NaN;
  return 0;
}

export function nanquantile(
  a: NdArrayLike,
  q: number | number[],
  axis?: number,
): number | NdArrayLike {
  const qVals = Array.isArray(q) ? q.slice() : [q];
  validateQuantiles(qVals);
  // An empty q is valid and must retain a leading zero-length quantile axis.
  // Handle it before optional native dispatch so native and Wasm/JS agree.
  if (qVals.length === 0) {
    if (axis === undefined) return makeArray([], [0], 'float64');
    const ax = normalizeAxis(axis, a.ndim);
    const shape = Array.from(a.shape);
    return makeArray([], [0, ...shape.slice(0, ax), ...shape.slice(ax + 1)], 'float64');
  }
  if (typeof nativeKernelQuantileAll === 'function' && axis === undefined) {
    const nativeOut = nativeKernelQuantileAll(toActiveBackend(a), qVals, true) as NdArrayLike;
    if (Array.isArray(q)) return nativeOut;
    return nativeOut.item([0]);
  }
  if (typeof nativeKernelQuantileAxis === 'function' && axis !== undefined) {
    const nativeOut = nativeKernelQuantileAxis(toActiveBackend(a), qVals, axis, true) as NdArrayLike;
    if (qVals.length === 1) {
      const ax = normalizeAxis(axis, a.ndim);
      const shape = Array.from(a.shape);
      const outShape = shape.slice(0, ax).concat(shape.slice(ax + 1));
      return nativeOut.reshape(outShape);
    }
    return nativeOut;
  }
  if (axis === undefined) {
    const src = flatData(a);
    const out = qVals.map((qq) => nanQuantile1d(src, qq));
    if (Array.isArray(q)) return makeArray(out, [out.length], 'float64');
    return out[0];
  }

  const qCount = qVals.length;
  if (qCount === 1) {
    return reduceNaNAlongAxes(a, [normalizeAxis(axis, a.ndim)], false, (slice) => (
      nanQuantile1d(slice, qVals[0])
    ));
  }

  const shape = Array.from(a.shape);
  const ax = normalizeAxis(axis, shape.length);
  const outShape = shape.slice(0, ax).concat(shape.slice(ax + 1));
  const outerSize = product(outShape);
  const out = new Array<number>(qCount * outerSize);
  const src = flatData(a);
  for (let outer = 0; outer < outerSize; outer++) {
    const outerIdx = outShape.length > 0 ? unflattenIndex(outer, outShape) : [];
    const vals = new Array<number>(shape[ax]);
    for (let i = 0; i < shape[ax]; i++) {
      const full = new Array<number>(shape.length);
      let o = 0;
      for (let d = 0; d < shape.length; d++) {
        full[d] = d === ax ? i : outerIdx[o++];
      }
      vals[i] = src[flatIndex(full, shape)];
    }
    for (let qi = 0; qi < qCount; qi++) {
      out[qi * outerSize + outer] = nanQuantile1d(vals, qVals[qi]);
    }
  }
  return makeArray(out, [qCount, ...outShape], 'float64');
}

export function nanpercentile(
  a: NdArrayLike,
  q: number | number[],
  axis?: number,
): number | NdArrayLike {
  if (Array.isArray(q)) return nanquantile(a, q.map((v) => v / 100), axis);
  return nanquantile(a, q / 100, axis);
}

export function nanmedian(a: NdArrayLike, axis?: number): number | NdArrayLike {
  return nanquantile(a, 0.5, axis);
}

export function nanvar(
  a: NdArrayLike,
  opts: { axis?: number | number[]; ddof?: number; keepdims?: boolean; out?: NdArrayLike } = {},
): number | NdArrayLike {
  const ddof = opts.ddof ?? 0;
  if (!Number.isFinite(ddof)) throw new Error(`ddof must be finite, got ${ddof}`);
  const axes = normalizeAxes(opts.axis, a.ndim);
  if (opts.axis === undefined) return nanVar1d(flatData(a), ddof);
  if (axes.length === 0) {
    const result = makeArray(flatData(a).map((value) => nanVarSingleton(value, ddof)), Array.from(a.shape), 'float64');
    if (!opts.out) return result;
    copyto(opts.out, result, { casting: 'unsafe' });
    return opts.out;
  }
  const reduced = reduceNaNAlongAxes(a, axes, opts.keepdims ?? false, (slice) => nanVar1d(slice, ddof));
  if (!opts.out) return reduced;
  copyto(opts.out, reduced, { casting: 'unsafe' });
  return opts.out;
}

export function nanstd(
  a: NdArrayLike,
  opts: { axis?: number | number[]; ddof?: number; keepdims?: boolean; out?: NdArrayLike } = {},
): number | NdArrayLike {
  const v = nanvar(a, opts);
  if (typeof v === 'number') return Math.sqrt(v);
  const data = flatData(v).map((x) => Math.sqrt(x));
  const result = makeArray(data, Array.from(v.shape), 'float64');
  if (!opts.out) return result;
  copyto(opts.out, result, { casting: 'unsafe' });
  return opts.out;
}

export function nanprod(
  a: NdArrayLike,
  opts: { axis?: number | number[]; keepdims?: boolean; out?: NdArrayLike } = {},
): number | NdArrayLike {
  const axes = normalizeAxes(opts.axis, a.ndim);
  const reducer = (slice: number[]): number => {
    let acc = 1;
    for (const v of slice) acc *= Number.isNaN(v) ? 1 : v;
    return acc;
  };
  if (opts.axis === undefined) {
    if (opts.out) {
      throw new Error('nanprod(..., { out }) requires an axis reduction (array result)');
    }
    return reducer(flatData(a));
  }
  if (axes.length === 0) {
    const result = makeArray(
      flatData(a).map((value) => Number.isNaN(value) ? 1 : value),
      Array.from(a.shape),
      'float64',
    );
    if (!opts.out) return result;
    copyto(opts.out, result, { casting: 'unsafe' });
    return opts.out;
  }
  const reduced = reduceNaNAlongAxes(a, axes, opts.keepdims ?? false, reducer);
  if (!opts.out) return reduced;
  copyto(opts.out, reduced, { casting: 'unsafe' });
  return opts.out;
}

function nanCumCore(a: NdArrayLike, axis: number | null, op: 'sum' | 'prod'): NdArrayLike {
  const shape = Array.from(a.shape);
  const src = flatData(a);
  if (axis === null || axis === undefined) {
    const out = new Array<number>(src.length);
    let acc = op === 'sum' ? 0 : 1;
    for (let i = 0; i < src.length; i++) {
      const v = src[i];
      if (op === 'sum') acc += Number.isNaN(v) ? 0 : v;
      else acc *= Number.isNaN(v) ? 1 : v;
      out[i] = acc;
    }
    return makeArray(out, shape, 'float64');
  }

  const ax = normalizeAxis(axis, shape.length);
  const axisLen = shape[ax];
  const out = new Array<number>(src.length);
  const outerShape = [...shape.slice(0, ax), ...shape.slice(ax + 1)];
  const outerSize = product(outerShape);
  for (let outer = 0; outer < outerSize; outer++) {
    const outerIdx = outerShape.length > 0 ? unflattenIndex(outer, outerShape) : [];
    let acc = op === 'sum' ? 0 : 1;
    for (let k = 0; k < axisLen; k++) {
      const full = [...outerIdx.slice(0, ax), k, ...outerIdx.slice(ax)];
      const fi = flatIndex(full, shape);
      const v = src[fi];
      if (op === 'sum') acc += Number.isNaN(v) ? 0 : v;
      else acc *= Number.isNaN(v) ? 1 : v;
      out[fi] = acc;
    }
  }
  return makeArray(out, shape, 'float64');
}

export function nancumsum(a: NdArrayLike, opts: { axis?: number; out?: NdArrayLike } = {}): NdArrayLike {
  const result = nanCumCore(a, opts.axis ?? null, 'sum');
  if (!opts.out) return result;
  copyto(opts.out, result, { casting: 'unsafe' });
  return opts.out;
}

export function nancumprod(a: NdArrayLike, opts: { axis?: number; out?: NdArrayLike } = {}): NdArrayLike {
  const result = nanCumCore(a, opts.axis ?? null, 'prod');
  if (!opts.out) return result;
  copyto(opts.out, result, { casting: 'unsafe' });
  return opts.out;
}

export function histogram(
  a: NdArrayLike,
  bins: number | number[] = 10,
  range?: [number, number],
): { hist: NdArrayLike; edges: NdArrayLike } {
  if (range !== undefined) validateFiniteRange(range, 'histogram range');
  let numericEdgeCount: number | undefined;
  if (typeof bins === 'number') {
    if (!Number.isSafeInteger(bins) || bins <= 0) {
      throw new Error(`bins must be a positive safe integer, got ${bins}`);
    }
    numericEdgeCount = checkedJsNumberStagingSize([bins + 1], 'histogram edges');
  } else {
    if (bins.length < 2) throw new Error('bins array must have at least two edges');
    checkedJsNumberStagingSize([bins.length], 'histogram edges');
    for (let i = 0; i < bins.length; i++) {
      if (!Number.isFinite(bins[i])) {
        throw new Error(`bins must contain finite edges, got bins[${i}]=${bins[i]}`);
      }
      if (i > 0 && bins[i] <= bins[i - 1]) {
        throw new Error('bins must increase monotonically');
      }
    }
  }

  const src = flatData(a).filter((v) => Number.isFinite(v));

  let edges: number[];
  if (typeof bins === 'number') {
    const [dataMin, dataMax] = minMaxNumbers(src, 0, 1);
    const [lo, hi] = range ?? [dataMin, dataMax];
    if (!(hi > lo)) throw new Error(`histogram range must satisfy max > min, got [${lo}, ${hi}]`);

    edges = new Array<number>(numericEdgeCount!);
    const step = (hi - lo) / bins;
    for (let i = 0; i <= bins; i++) edges[i] = lo + i * step;
  } else {
    edges = bins.slice();
  }

  if (typeof nativeKernelHistogramFromEdges === 'function') {
    return {
      hist: nativeKernelHistogramFromEdges(toActiveBackend(a), edges.slice()) as NdArrayLike,
      edges: makeArray(edges, [edges.length], 'float64'),
    };
  }

  const counts = new Array<number>(edges.length - 1).fill(0);
  for (const v of src) {
    if (v < edges[0] || v > edges[edges.length - 1]) continue;
    if (v === edges[edges.length - 1]) {
      counts[counts.length - 1] += 1;
      continue;
    }
    let loIdx = 0;
    let hiIdx = edges.length - 1;
    while (loIdx + 1 < hiIdx) {
      const mid = (loIdx + hiIdx) >> 1;
      if (v >= edges[mid]) loIdx = mid;
      else hiIdx = mid;
    }
    counts[loIdx] += 1;
  }

  return {
    hist: makeArray(counts, [counts.length], 'int32'),
    edges: makeArray(edges, [edges.length], 'float64'),
  };
}

function stdUnbiased(values: number[]): number {
  if (values.length <= 1) return 0;
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  let varAcc = 0;
  for (const v of values) {
    const d = v - mean;
    varAcc += d * d;
  }
  return Math.sqrt(varAcc / (values.length - 1));
}

export function histogram_bin_edges(
  a: NdArrayLike,
  bins: number | number[] | 'auto' | 'fd' | 'sturges' | 'sqrt' | 'rice' | 'scott' = 10,
  range?: [number, number],
): NdArrayLike {
  if (range !== undefined) validateFiniteRange(range, 'histogram_bin_edges range');
  const data = flatData(a).filter((v) => Number.isFinite(v));
  const [dataMin, dataMax] = minMaxNumbers(data, 0, 1);
  const [lo, hi] = range ?? [dataMin, dataMax];
  if (!(hi >= lo)) throw new Error(`histogram_bin_edges range must satisfy max >= min, got [${lo}, ${hi}]`);

  if (Array.isArray(bins)) {
    if (bins.length < 2) throw new Error('bins array must have at least two edges');
    for (let i = 1; i < bins.length; i++) {
      if (bins[i] < bins[i - 1]) throw new Error('bins must increase monotonically');
    }
    return makeArray(bins.slice(), [bins.length], 'float64');
  }

  const n = data.length;
  let nbins: number;
  if (typeof bins === 'number') {
    if (!Number.isInteger(bins) || bins <= 0) throw new Error(`bins must be a positive integer, got ${bins}`);
    nbins = bins;
  } else {
    if (n <= 1 || hi === lo) nbins = 1;
    else if (bins === 'sturges') nbins = Math.ceil(Math.log2(n)) + 1;
    else if (bins === 'sqrt') nbins = Math.ceil(Math.sqrt(n));
    else if (bins === 'rice') nbins = Math.ceil(2 * Math.cbrt(n));
    else if (bins === 'scott') {
      const w = 3.5 * stdUnbiased(data) / Math.cbrt(n);
      nbins = w > 0 ? Math.ceil((hi - lo) / w) : 1;
    } else if (bins === 'fd' || bins === 'auto') {
      const q = quantile1d(data, 0.75) - quantile1d(data, 0.25);
      const w = q > 0 ? (2 * q) / Math.cbrt(n) : 0;
      const fdBins = w > 0 ? Math.ceil((hi - lo) / w) : 1;
      if (bins === 'fd') nbins = fdBins;
      else {
        const sturges = Math.ceil(Math.log2(n)) + 1;
        nbins = Math.max(fdBins, sturges);
      }
    } else {
      throw new Error(`unsupported bins strategy '${bins}'`);
    }
  }
  nbins = Math.max(1, nbins);
  const edgeCount = checkedJsNumberStagingSize([nbins + 1], 'histogram_bin_edges output');
  const edges = new Array<number>(edgeCount);
  const step = nbins > 0 ? (hi - lo) / nbins : 0;
  for (let i = 0; i <= nbins; i++) edges[i] = lo + i * step;
  if (edges.length > 0) edges[edges.length - 1] = hi;
  return makeArray(edges, [edges.length], 'float64');
}

function toVariables(m: NdArrayLike, rowvar: boolean): number[][] {
  if (m.ndim === 1) return [flatData(m)];
  if (m.ndim !== 2) throw new Error(`expected 1-D or 2-D array, got ${m.ndim}-D`);
  const [rows, cols] = m.shape;
  const src = flatData(m);
  const out: number[][] = [];
  if (rowvar) {
    for (let r = 0; r < rows; r++) {
      const row = new Array<number>(cols);
      for (let c = 0; c < cols; c++) row[c] = src[r * cols + c];
      out.push(row);
    }
  } else {
    for (let c = 0; c < cols; c++) {
      const col = new Array<number>(rows);
      for (let r = 0; r < rows; r++) col[r] = src[r * cols + c];
      out.push(col);
    }
  }
  return out;
}

export function cov(
  m: NdArrayLike,
  y?: NdArrayLike,
  rowvar = true,
  ddof = 1,
): NdArrayLike {
  const vars = toVariables(m, rowvar);
  if (y) vars.push(...toVariables(y, rowvar));
  if (vars.length === 0) return makeArray([], [0, 0], 'float64');
  const nObs = vars[0].length;
  for (const v of vars) {
    if (v.length !== nObs) throw new Error('all variables must have the same number of observations');
  }
  const denom = nObs - ddof;
  const means = vars.map((v) => v.reduce((acc, x) => acc + x, 0) / nObs);
  const out = new Array<number>(vars.length * vars.length);

  for (let i = 0; i < vars.length; i++) {
    for (let j = 0; j < vars.length; j++) {
      let s = 0;
      for (let k = 0; k < nObs; k++) s += (vars[i][k] - means[i]) * (vars[j][k] - means[j]);
      out[i * vars.length + j] = denom > 0 ? s / denom : Number.NaN;
    }
  }
  return makeArray(out, [vars.length, vars.length], 'float64');
}

export function corrcoef(
  x: NdArrayLike,
  y?: NdArrayLike,
): NdArrayLike {
  const c = cov(x, y, true, 1);
  const n = c.shape[0];
  const src = flatData(c);
  const out = new Array<number>(src.length);
  const std = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const v = src[i * n + i];
    std[i] = v > 0 ? Math.sqrt(v) : Number.NaN;
  }
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const d = std[i] * std[j];
      out[i * n + j] = d === 0 || Number.isNaN(d) ? Number.NaN : src[i * n + j] / d;
    }
  }
  return makeArray(out, [n, n], 'float64');
}

export function any(a: NdArrayLike): boolean {
  const src = flatData(a);
  return src.some((v) => v !== 0);
}

export function all(a: NdArrayLike): boolean {
  const src = flatData(a);
  return src.every((v) => v !== 0);
}

export function countNonzero(a: NdArrayLike): number {
  return flatData(a).reduce((acc, v) => acc + (v !== 0 ? 1 : 0), 0);
}

export function ptp(a: NdArrayLike): number {
  const src = flatData(a);
  if (src.length === 0) return Number.NaN;
  if (src.some((value) => Number.isNaN(value))) return Number.NaN;
  let lo = src[0];
  let hi = src[0];
  for (let i = 1; i < src.length; i++) {
    if (src[i] < lo) lo = src[i];
    if (src[i] > hi) hi = src[i];
  }
  return hi - lo;
}

export function nanargmin(a: NdArrayLike): number {
  const src = flatData(a);
  let best = -1;
  for (let i = 0; i < src.length; i++) {
    if (Number.isNaN(src[i])) continue;
    if (best < 0 || src[i] < src[best]) best = i;
  }
  if (best < 0) throw new Error('All-NaN slice encountered');
  return best;
}

export function nanargmax(a: NdArrayLike): number {
  const src = flatData(a);
  let best = -1;
  for (let i = 0; i < src.length; i++) {
    if (Number.isNaN(src[i])) continue;
    if (best < 0 || src[i] > src[best]) best = i;
  }
  if (best < 0) throw new Error('All-NaN slice encountered');
  return best;
}

export function average(a: NdArrayLike, weights?: NdArrayLike): number {
  const data = flatData(a);
  if (!weights) return data.reduce((s, v) => s + v, 0) / data.length;
  const w = flatData(weights);
  if (w.length !== data.length) throw new Error('weights length must match array length');
  let sumW = 0;
  let sumWV = 0;
  for (let i = 0; i < data.length; i++) {
    sumW += w[i];
    sumWV += data[i] * w[i];
  }
  if (sumW === 0) throw new Error('sum of weights is zero');
  return sumWV / sumW;
}

// Axis reductions, counting helpers, multidimensional histograms, and sort_complex.

function reduceAlongAxis(
  a: NdArrayLike,
  axis: number,
  keepdims: boolean,
  reduceFn: (values: number[]) => number,
  outDtype: string = 'float64',
): NdArrayLike {
  const shape = Array.from(a.shape);
  const ax = normalizeAxis(axis, shape.length);
  const axisLen = shape[ax];
  const outerShape = [...shape.slice(0, ax), ...shape.slice(ax + 1)];
  const outerSize = product(outerShape);
  const src = flatData(a);
  const outData = new Array<number>(outerSize);

  for (let outer = 0; outer < outerSize; outer++) {
    const outerIdx = unflattenIndex(outer, outerShape);
    const vals = new Array<number>(axisLen);
    for (let k = 0; k < axisLen; k++) {
      const full = [...outerIdx.slice(0, ax), k, ...outerIdx.slice(ax)];
      vals[k] = src[flatIndex(full, shape)];
    }
    outData[outer] = reduceFn(vals);
  }

  if (keepdims) {
    const kdShape = [...shape.slice(0, ax), 1, ...shape.slice(ax + 1)];
    return makeArray(outData, kdShape, outDtype);
  }
  return makeArray(outData, outerShape, outDtype);
}

export function anyWithAxis(a: NdArrayLike, opts?: { axis?: number; keepdims?: boolean }): boolean | NdArrayLike {
  if (opts?.axis === undefined) return any(a);
  return reduceAlongAxis(a, opts.axis, opts.keepdims ?? false, (vals) => vals.some((v) => v !== 0) ? 1 : 0, 'bool');
}

export function allWithAxis(a: NdArrayLike, opts?: { axis?: number; keepdims?: boolean }): boolean | NdArrayLike {
  if (opts?.axis === undefined) return all(a);
  return reduceAlongAxis(a, opts.axis, opts.keepdims ?? false, (vals) => vals.every((v) => v !== 0) ? 1 : 0, 'bool');
}

export function countNonzeroWithAxis(a: NdArrayLike, opts?: { axis?: number; keepdims?: boolean }): number | NdArrayLike {
  if (opts?.axis === undefined) return countNonzero(a);
  return reduceAlongAxis(a, opts.axis, opts.keepdims ?? false, (vals) => vals.reduce((acc, v) => acc + (v !== 0 ? 1 : 0), 0), 'int32');
}

export function ptpWithAxis(a: NdArrayLike, opts?: { axis?: number; keepdims?: boolean }): number | NdArrayLike {
  if (opts?.axis === undefined) return ptp(a);
  return reduceAlongAxis(a, opts.axis, opts.keepdims ?? false, (vals) => {
    if (vals.length === 0) return Number.NaN;
    if (vals.some((value) => Number.isNaN(value))) return Number.NaN;
    let lo = vals[0], hi = vals[0];
    for (let i = 1; i < vals.length; i++) {
      if (vals[i] < lo) lo = vals[i];
      if (vals[i] > hi) hi = vals[i];
    }
    return hi - lo;
  });
}

export function nanargminWithAxis(a: NdArrayLike, opts?: { axis?: number; keepdims?: boolean }): number | NdArrayLike {
  if (opts?.axis === undefined) return nanargmin(a);
  return reduceAlongAxis(a, opts.axis, opts.keepdims ?? false, (vals) => {
    let best = -1;
    for (let i = 0; i < vals.length; i++) {
      if (Number.isNaN(vals[i])) continue;
      if (best < 0 || vals[i] < vals[best]) best = i;
    }
    if (best < 0) throw new Error('All-NaN slice encountered');
    return best;
  }, 'int32');
}

export function nanargmaxWithAxis(a: NdArrayLike, opts?: { axis?: number; keepdims?: boolean }): number | NdArrayLike {
  if (opts?.axis === undefined) return nanargmax(a);
  return reduceAlongAxis(a, opts.axis, opts.keepdims ?? false, (vals) => {
    let best = -1;
    for (let i = 0; i < vals.length; i++) {
      if (Number.isNaN(vals[i])) continue;
      if (best < 0 || vals[i] > vals[best]) best = i;
    }
    if (best < 0) throw new Error('All-NaN slice encountered');
    return best;
  }, 'int32');
}

export function averageWithAxis(
  a: NdArrayLike,
  weights?: NdArrayLike,
  axis?: number,
): number | NdArrayLike {
  if (axis === undefined) return average(a, weights);
  if (!weights) {
    return reduceAlongAxis(a, axis, false, (vals) => vals.reduce((s, v) => s + v, 0) / vals.length);
  }
  const wData = flatData(weights);
  const shape = Array.from(a.shape);
  const ax = normalizeAxis(axis, shape.length);
  const axisLen = shape[ax];
  if (wData.length !== axisLen) throw new Error('weights length must match axis length');
  return reduceAlongAxis(a, axis, false, (vals) => {
    let sumW = 0, sumWV = 0;
    for (let i = 0; i < vals.length; i++) { sumW += wData[i]; sumWV += vals[i] * wData[i]; }
    if (sumW === 0) throw new Error('sum of weights is zero');
    return sumWV / sumW;
  });
}

// ---------------------------------------------------------------------------
// Phase H: Counting helpers вЂ” bincount, digitize, histogram2d, histogramdd
// ---------------------------------------------------------------------------

export function bincount(x: NdArrayLike, weights?: NdArrayLike, minlength = 0): NdArrayLike {
  const data = flatData(x);
  const w = weights ? flatData(weights) : undefined;
  if (w && w.length !== data.length) throw new Error('weights must have the same length as x');
  for (let i = 0; i < data.length; i++) {
    if (!Number.isInteger(data[i]) || data[i] < 0) {
      throw new Error(`bincount: x must contain non-negative integers, got ${data[i]} at index ${i}`);
    }
  }
  const [, maxVal] = minMaxNumbers(data, -1, -1);
  const n = Math.max(maxVal + 1, minlength);
  const countSize = checkedJsNumberStagingSize([n], 'bincount output');
  const counts = new Array<number>(countSize).fill(0);
  for (let i = 0; i < data.length; i++) {
    counts[data[i]] += w ? w[i] : 1;
  }
  return makeArray(counts, [n], w ? 'float64' : 'int32');
}

export function digitize(x: NdArrayLike, bins: NdArrayLike, right = false): NdArrayLike {
  const xData = flatData(x);
  const binsData = flatData(bins);
  let increasing = true;
  let decreasing = true;
  for (let i = 1; i < binsData.length; i++) {
    if (binsData[i] < binsData[i - 1]) increasing = false;
    if (binsData[i] > binsData[i - 1]) decreasing = false;
  }
  if (!increasing && !decreasing) {
    throw new Error('digitize: bins must be monotonically increasing or decreasing');
  }
  const out = new Array<number>(xData.length);

  for (let i = 0; i < xData.length; i++) {
    const v = xData[i];
    if (Number.isNaN(v)) {
      out[i] = increasing ? binsData.length : 0;
      continue;
    }
    let lo = 0;
    let hi = binsData.length;
    if (increasing) {
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (right ? binsData[mid] < v : binsData[mid] <= v) lo = mid + 1;
        else hi = mid;
      }
    } else {
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (right ? binsData[mid] >= v : binsData[mid] > v) lo = mid + 1;
        else hi = mid;
      }
    }
    out[i] = lo;
  }
  return makeArray(out, Array.from(x.shape), 'int32');
}

export function histogram2d(
  x: NdArrayLike,
  y: NdArrayLike,
  bins: number | [number, number] = 10,
  range?: [[number, number], [number, number]],
): { hist: NdArrayLike; xedges: NdArrayLike; yedges: NdArrayLike } {
  const xRaw = flatData(x);
  const yRaw = flatData(y);
  if (xRaw.length !== yRaw.length) throw new Error('x and y must have the same length');
  const xData: number[] = [];
  const yData: number[] = [];
  for (let i = 0; i < xRaw.length; i++) {
    const xv = xRaw[i];
    const yv = yRaw[i];
    if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
    xData.push(xv);
    yData.push(yv);
  }

  const [binsX, binsY] = Array.isArray(bins) ? bins : [bins, bins];
  if (!Number.isSafeInteger(binsX) || binsX <= 0 || !Number.isSafeInteger(binsY) || binsY <= 0) {
    throw new Error('histogram2d bins must be positive safe integers');
  }
  const [observedXMin, observedXMax] = minMaxNumbers(xData, 0, 1);
  const [observedYMin, observedYMax] = minMaxNumbers(yData, 0, 1);
  const xMin = range?.[0]?.[0] ?? observedXMin;
  const xMax = range?.[0]?.[1] ?? observedXMax;
  const yMin = range?.[1]?.[0] ?? observedYMin;
  const yMax = range?.[1]?.[1] ?? observedYMax;

  if (range !== undefined) {
    if (range.length !== 2) throw new Error('histogram2d range must contain one pair per dimension');
    validateFiniteRange(range[0], 'histogram2d x range');
    validateFiniteRange(range[1], 'histogram2d y range');
  }

  if (!(xMax > xMin)) throw new Error('histogram2d: x range must satisfy max > min');
  if (!(yMax > yMin)) throw new Error('histogram2d: y range must satisfy max > min');

  const xEdgeCount = checkedJsNumberStagingSize([binsX + 1], 'histogram2d x edges');
  const yEdgeCount = checkedJsNumberStagingSize([binsY + 1], 'histogram2d y edges');
  const xEdges = new Array<number>(xEdgeCount);
  const yEdges = new Array<number>(yEdgeCount);
  const xStep = (xMax - xMin) / binsX;
  const yStep = (yMax - yMin) / binsY;
  for (let i = 0; i <= binsX; i++) xEdges[i] = xMin + i * xStep;
  for (let i = 0; i <= binsY; i++) yEdges[i] = yMin + i * yStep;

  const countsSize = checkedJsNumberStagingSize([binsX, binsY], 'histogram2d output');
  const counts = new Array<number>(countsSize).fill(0);
  for (let i = 0; i < xData.length; i++) {
    const xi = xData[i], yi = yData[i];
    if (xi < xEdges[0] || xi > xEdges[binsX] || yi < yEdges[0] || yi > yEdges[binsY]) continue;
    let bx = Math.floor((xi - xMin) / xStep);
    let by = Math.floor((yi - yMin) / yStep);
    if (bx >= binsX) bx = binsX - 1;
    if (by >= binsY) by = binsY - 1;
    if (bx < 0) bx = 0;
    if (by < 0) by = 0;
    counts[bx * binsY + by] += 1;
  }

  return {
    hist: makeArray(counts, [binsX, binsY], 'int32'),
    xedges: makeArray(xEdges, [binsX + 1], 'float64'),
    yedges: makeArray(yEdges, [binsY + 1], 'float64'),
  };
}

export function histogramdd(
  sample: NdArrayLike,
  bins: number | number[] = 10,
  range?: [number, number][],
): { hist: NdArrayLike; edges: NdArrayLike[] } {
  if (sample.ndim !== 2) throw new Error('histogramdd: sample must be 2-D (N, D)');
  const [N, D] = sample.shape;
  const src = flatData(sample);

  const binsArr = Array.isArray(bins) ? bins.slice() : new Array<number>(D).fill(bins);
  if (binsArr.length !== D) throw new Error('histogramdd: bins length must match number of dimensions');
  for (let d = 0; d < D; d++) {
    if (!Number.isSafeInteger(binsArr[d]) || binsArr[d] <= 0) {
      throw new Error(`histogramdd: bins[${d}] must be a positive safe integer`);
    }
    checkedJsNumberStagingSize([binsArr[d] + 1], `histogramdd dim ${d} edges`);
  }
  const histShape = binsArr.slice();
  const histSize = checkedJsNumberStagingSize(histShape, 'histogramdd output');

  if (range !== undefined) {
    if (range.length !== D) {
      throw new Error(`histogramdd: range must have one [min, max] pair per dimension (got ${range.length} for ${D})`);
    }
    for (let d = 0; d < D; d++) {
      const bounds = range[d];
      if (!bounds || bounds.length !== 2) {
        throw new Error(`histogramdd: range[${d}] must contain exactly [min, max]`);
      }
      const [min, max] = bounds;
      if (!Number.isFinite(min) || !Number.isFinite(max) || !(max > min)) {
        throw new Error(`histogramdd: range for dim ${d} must contain finite bounds with max > min`);
      }
    }
  }

  const mins = new Array<number>(D);
  const maxs = new Array<number>(D);
  for (let d = 0; d < D; d++) {
    if (range !== undefined) {
      mins[d] = range[d][0];
      maxs[d] = range[d][1];
    } else {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < N; i++) {
        const v = src[i * D + d];
        if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
      }
      mins[d] = lo === Infinity ? 0 : lo;
      maxs[d] = hi === -Infinity ? 1 : hi;
    }
    if (!(maxs[d] > mins[d])) throw new Error(`histogramdd: range for dim ${d} must satisfy max > min`);
  }

  const edgesArr: NdArrayLike[] = [];
  const steps = new Array<number>(D);
  for (let d = 0; d < D; d++) {
    const nb = binsArr[d];
    steps[d] = (maxs[d] - mins[d]) / nb;
    const edges = new Array<number>(nb + 1);
    for (let i = 0; i <= nb; i++) edges[i] = mins[d] + i * steps[d];
    edgesArr.push(makeArray(edges, [nb + 1], 'float64'));
  }

  const counts = new Array<number>(histSize).fill(0);

  for (let i = 0; i < N; i++) {
    const binIdx = new Array<number>(D);
    let valid = true;
    for (let d = 0; d < D; d++) {
      const v = src[i * D + d];
      if (!Number.isFinite(v) || v < mins[d] || v > maxs[d]) { valid = false; break; }
      let b = Math.floor((v - mins[d]) / steps[d]);
      if (b >= binsArr[d]) b = binsArr[d] - 1;
      if (b < 0) b = 0;
      binIdx[d] = b;
    }
    if (valid) counts[flatIndex(binIdx, histShape)] += 1;
  }

  return {
    hist: makeArray(counts, histShape, 'int32'),
    edges: edgesArr,
  };
}

// ---------------------------------------------------------------------------
// Experimental sorting helpers
// ---------------------------------------------------------------------------

function partitionPivot(data: readonly number[], kth: number): number {
  const requested = parseInteger(kth, 'kth');
  const index = requested < 0 ? requested + data.length : requested;
  if (index < 0 || index >= data.length) throw new Error(`kth(=${kth}) out of bounds`);
  return data.slice().sort(totalCmp)[index];
}

/**
 * Experimental flattened-data partition. Preserve this long-standing
 * one-dimensional result contract while the broader NumPy axis API remains
 * outside the supported root.
 */
export function partition(a: NdArrayLike, kth: number): NdArrayLike {
  const data = flatData(a);
  const pivot = partitionPivot(data, kth);
  const left: number[] = [];
  const mid: number[] = [];
  const right: number[] = [];
  for (const value of data) {
    const comparison = totalCmp(value, pivot);
    if (comparison < 0) left.push(value);
    else if (comparison > 0) right.push(value);
    else mid.push(value);
  }
  return makeArray([...left, ...mid, ...right], [data.length], a.dtype);
}

/** Experimental flattened-data counterpart that returns source indices. */
export function argpartition(a: NdArrayLike, kth: number): NdArrayLike {
  const data = flatData(a);
  const pivot = partitionPivot(data, kth);
  const indices = Array.from({ length: data.length }, (_, i) => i);
  const before: number[] = [];
  const equal: number[] = [];
  const after: number[] = [];
  for (const index of indices) {
    const comparison = totalCmp(data[index], pivot);
    if (comparison < 0) before.push(index);
    else if (comparison > 0) after.push(index);
    else equal.push(index);
  }
  return makeArray([...before, ...equal, ...after], [data.length], 'int32');
}

/** Experimental lexicographic indirect sort with the last key as primary. */
export function lexsort(keys: NdArrayLike[]): NdArrayLike {
  if (keys.length === 0) return makeArray([], [0], 'int32');
  const n = flatData(keys[0]).length;
  const keyData = keys.map(flatData);
  for (const key of keyData) {
    if (key.length !== n) throw new Error('all keys must have the same length');
  }
  const indices = Array.from({ length: n }, (_, i) => i);
  // NumPy lexsort: last key is primary.
  indices.sort((left, right) => {
    for (let keyIndex = keyData.length - 1; keyIndex >= 0; keyIndex--) {
      const comparison = totalCmp(keyData[keyIndex][left], keyData[keyIndex][right]);
      if (comparison !== 0) return comparison;
    }
    return 0;
  });
  return makeArray(indices, [n], 'int32');
}

export function sortComplex(a: NdArrayLike): NdArrayLike {
  const data = flatData(a);
  const sorted = data.slice().sort(totalCmp);
  return makeArray(sorted, [sorted.length], a.dtype);
}
