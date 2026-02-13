/**
 * Phase 2 API-completeness utilities implemented at the JS layer.
 *
 * These APIs are intentionally NumPy-like. They compose existing native
 * primitives and keep behavior deterministic across native and wasm tiers.
 */

import type { DTypeLike } from './dtypes.js';
import type { INdArray } from './ndarray.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { linalg as baseLinalg } from './api.js';
import {
  NdArray,
  array as nativeArray,
  diag as nativeDiag,
  concatenate as nativeConcatenate,
  vstack as nativeVstack,
  hstack as nativeHstack,
  split as nativeSplit,
  splitEqual as nativeSplitEqual,
  linalgEigvalsComplex,
  matmul as nativeMatmul,
} from './loader.js';

type NdArrayLike = INdArray & {
  readonly shape: readonly number[];
  readonly ndim: number;
  readonly dtype: DTypeLike | string;
  item(indices: number[]): number;
  toF64Array(): number[] | Float64Array;
  reshape(shape: number[]): NdArrayLike;
  sumAxis(axis: number | number[], keepdims?: boolean): NdArrayLike;
  setItemScalar(indices: number[], value: number): void;
};

type MaybeNdArray = NdArrayLike | number[];

function isNdArrayLike(value: unknown): value is NdArrayLike {
  return value instanceof (NdArray as unknown as new (...args: unknown[]) => object);
}

function asNumberArray(v: number[] | Float64Array): number[] {
  return Array.isArray(v) ? v : Array.from(v);
}

function flatData(a: NdArrayLike): number[] {
  return asNumberArray(a.toF64Array());
}

function product(shape: readonly number[]): number {
  if (shape.length === 0) return 1;
  return shape.reduce((acc, d) => acc * d, 1);
}

function normalizeAxis(axis: number, ndim: number): number {
  const n = axis < 0 ? axis + ndim : axis;
  if (n < 0 || n >= ndim) {
    throw new Error(`axis ${axis} is out of bounds for array of dimension ${ndim}`);
  }
  return n;
}

function normalizeInsertAxis(axis: number, ndimPlusOne: number): number {
  const n = axis < 0 ? axis + ndimPlusOne : axis;
  if (n < 0 || n > ndimPlusOne - 1) {
    throw new Error(`axis ${axis} is out of bounds for array insertion of dimension ${ndimPlusOne}`);
  }
  return n;
}

function cStrides(shape: readonly number[]): number[] {
  if (shape.length === 0) return [];
  const strides = new Array<number>(shape.length);
  let stride = 1;
  for (let i = shape.length - 1; i >= 0; i--) {
    strides[i] = stride;
    stride *= shape[i];
  }
  return strides;
}

function unflattenIndex(flat: number, shape: readonly number[]): number[] {
  if (shape.length === 0) return [];
  const out = new Array<number>(shape.length);
  let rem = flat;
  for (let i = shape.length - 1; i >= 0; i--) {
    const dim = shape[i];
    out[i] = dim === 0 ? 0 : rem % dim;
    rem = dim === 0 ? 0 : Math.floor(rem / dim);
  }
  return out;
}

function flatIndex(indices: readonly number[], shape: readonly number[]): number {
  const strides = cStrides(shape);
  let out = 0;
  for (let i = 0; i < shape.length; i++) out += indices[i] * strides[i];
  return out;
}

function makeArray(
  data: readonly number[],
  shape: readonly number[],
  dtype?: DTypeLike | string,
): NdArrayLike {
  return nativeArray(Array.from(data), Array.from(shape), dtype ?? null) as unknown as NdArrayLike;
}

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
  if (Object.is(v, -0)) return '-0';
  return `${v}`;
}

// ---------------------------------------------------------------------------
// Sort/search completeness: unique
// ---------------------------------------------------------------------------

export function unique(a: NdArrayLike): NdArrayLike {
  return uniqueWithIndices(a).values;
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
  if (q < 0 || q > 1 || Number.isNaN(q)) {
    throw new Error(`quantile q must be in [0, 1], got ${q}`);
  }
  if (values.length === 0) return Number.NaN;
  const sorted = Array.from(values).sort(totalCmp);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  const t = pos - lo;
  return sorted[lo] * (1 - t) + sorted[hi] * t;
}

function quantileAxis(a: NdArrayLike, qVals: readonly number[], axis: number): NdArrayLike {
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

export function histogram(
  a: NdArrayLike,
  bins: number | number[] = 10,
  range?: [number, number],
): { hist: NdArrayLike; edges: NdArrayLike } {
  const src = flatData(a).filter((v) => Number.isFinite(v));
  const dataMin = src.length > 0 ? Math.min(...src) : 0;
  const dataMax = src.length > 0 ? Math.max(...src) : 1;
  const [lo, hi] = range ?? [dataMin, dataMax];
  if (!(hi > lo)) throw new Error(`histogram range must satisfy max > min, got [${lo}, ${hi}]`);

  let edges: number[];
  if (typeof bins === 'number') {
    if (!Number.isInteger(bins) || bins <= 0) {
      throw new Error(`bins must be a positive integer, got ${bins}`);
    }
    edges = new Array<number>(bins + 1);
    const step = (hi - lo) / bins;
    for (let i = 0; i <= bins; i++) edges[i] = lo + i * step;
  } else {
    if (bins.length < 2) throw new Error('bins array must have at least two edges');
    edges = bins.slice();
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

// ---------------------------------------------------------------------------
// Creation completeness
// ---------------------------------------------------------------------------

export function diagflat(a: NdArrayLike, k = 0): NdArrayLike {
  const flat = flatData(a);
  const v = makeArray(flat, [flat.length], a.dtype);
  return nativeDiag(v as unknown as InstanceType<typeof NdArray>, k) as unknown as NdArrayLike;
}

export function tri(
  n: number,
  m?: number,
  k = 0,
  dtype: DTypeLike | string = 'float64',
): NdArrayLike {
  const rows = n;
  const cols = m ?? n;
  if (!Number.isInteger(rows) || rows < 0 || !Number.isInteger(cols) || cols < 0) {
    throw new Error('tri expects non-negative integer dimensions');
  }
  const data = new Array<number>(rows * cols);
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      data[i * cols + j] = j <= i + k ? 1 : 0;
    }
  }
  return makeArray(data, [rows, cols], dtype);
}

export function tile(a: NdArrayLike, reps: number | number[]): NdArrayLike {
  const repsRaw = typeof reps === 'number' ? [reps] : reps.slice();
  if (repsRaw.some((r) => !Number.isInteger(r) || r < 0)) {
    throw new Error('tile reps must be non-negative integers');
  }

  const inShape = Array.from(a.shape);
  const ndim = Math.max(inShape.length, repsRaw.length);
  const shapeAligned = new Array<number>(ndim - inShape.length).fill(1).concat(inShape);
  const repsAligned = new Array<number>(ndim - repsRaw.length).fill(1).concat(repsRaw);
  const outShape = shapeAligned.map((d, i) => d * repsAligned[i]);
  const outSize = product(outShape);

  const src = flatData(a);
  const data = new Array<number>(outSize);
  for (let flat = 0; flat < outSize; flat++) {
    const outIdx = unflattenIndex(flat, outShape);
    const inIdx = outIdx.map((v, i) => (shapeAligned[i] === 0 ? 0 : v % shapeAligned[i]));
    data[flat] = src[flatIndex(inIdx, shapeAligned)] ?? 0;
  }
  return makeArray(data, outShape, a.dtype);
}

export function repeat(
  a: NdArrayLike,
  repeats: number | number[],
  axis?: number,
): NdArrayLike {
  const shape = Array.from(a.shape);
  const src = flatData(a);
  const isScalarRepeat = typeof repeats === 'number';

  if (axis === undefined) {
    const flat = src;
    const repCounts = isScalarRepeat
      ? new Array<number>(flat.length).fill(repeats)
      : repeats.slice();
    if (repCounts.length !== flat.length) {
      throw new Error(`repeat count length ${repCounts.length} does not match array size ${flat.length}`);
    }
    if (repCounts.some((r) => !Number.isInteger(r) || r < 0)) {
      throw new Error('repeat counts must be non-negative integers');
    }
    const out: number[] = [];
    for (let i = 0; i < flat.length; i++) {
      for (let r = 0; r < repCounts[i]; r++) out.push(flat[i]);
    }
    return makeArray(out, [out.length], a.dtype);
  }

  const ax = normalizeAxis(axis, shape.length);
  const axisLen = shape[ax];
  const repCounts = isScalarRepeat
    ? new Array<number>(axisLen).fill(repeats)
    : repeats.slice();
  if (repCounts.length !== axisLen) {
    throw new Error(`repeat count length ${repCounts.length} does not match axis length ${axisLen}`);
  }
  if (repCounts.some((r) => !Number.isInteger(r) || r < 0)) {
    throw new Error('repeat counts must be non-negative integers');
  }

  const mapOutToSrc: number[] = [];
  for (let i = 0; i < axisLen; i++) {
    for (let r = 0; r < repCounts[i]; r++) mapOutToSrc.push(i);
  }

  const outShape = shape.slice();
  outShape[ax] = mapOutToSrc.length;
  const outSize = product(outShape);
  const out = new Array<number>(outSize);
  for (let flat = 0; flat < outSize; flat++) {
    const outIdx = unflattenIndex(flat, outShape);
    const srcIdx = outIdx.slice();
    srcIdx[ax] = mapOutToSrc[outIdx[ax]];
    out[flat] = src[flatIndex(srcIdx, shape)] ?? 0;
  }
  return makeArray(out, outShape, a.dtype);
}

// ---------------------------------------------------------------------------
// Array manipulation completeness
// ---------------------------------------------------------------------------

function computeBroadcastShape(shapeA: readonly number[], shapeB: readonly number[]): number[] {
  const ndim = Math.max(shapeA.length, shapeB.length);
  const out = new Array<number>(ndim);
  for (let i = 0; i < ndim; i++) {
    const a = i < ndim - shapeA.length ? 1 : shapeA[i - (ndim - shapeA.length)];
    const b = i < ndim - shapeB.length ? 1 : shapeB[i - (ndim - shapeB.length)];
    if (a === b) out[i] = a;
    else if (a === 1) out[i] = b;
    else if (b === 1) out[i] = a;
    else throw new Error(`shapes [${shapeA}] and [${shapeB}] cannot be broadcast together`);
  }
  return out;
}

function transposeWithAxes(a: NdArrayLike, axes: number[]): NdArrayLike {
  const shape = Array.from(a.shape);
  if (axes.length !== shape.length) {
    throw new Error(`transpose axes length ${axes.length} must match ndim ${shape.length}`);
  }
  const seen = new Set<number>();
  for (const axRaw of axes) {
    const ax = normalizeAxis(axRaw, shape.length);
    if (seen.has(ax)) throw new Error('transpose axes must be a permutation');
    seen.add(ax);
  }

  const outShape = axes.map((axRaw) => shape[normalizeAxis(axRaw, shape.length)]);
  const outSize = product(outShape);
  const src = flatData(a);
  const out = new Array<number>(outSize);

  for (let flat = 0; flat < outSize; flat++) {
    const outIdx = unflattenIndex(flat, outShape);
    const srcIdx = new Array<number>(shape.length);
    for (let i = 0; i < axes.length; i++) {
      const srcAxis = normalizeAxis(axes[i], shape.length);
      srcIdx[srcAxis] = outIdx[i];
    }
    out[flat] = src[flatIndex(srcIdx, shape)] ?? 0;
  }

  return makeArray(out, outShape, a.dtype);
}

export function ravel(a: NdArrayLike): NdArrayLike {
  return a.reshape([a.size]);
}

export function squeeze(a: NdArrayLike, axis?: number | number[]): NdArrayLike {
  const shape = Array.from(a.shape);
  const ndim = shape.length;

  if (axis === undefined) {
    return a.reshape(shape.filter((d) => d !== 1));
  }

  const axesRaw = Array.isArray(axis) ? axis.slice() : [axis];
  const axes = axesRaw.map((ax) => normalizeAxis(ax, ndim)).sort((x, y) => x - y);
  for (let i = 1; i < axes.length; i++) {
    if (axes[i] === axes[i - 1]) throw new Error('duplicate axis in squeeze');
  }
  for (const ax of axes) {
    if (shape[ax] !== 1) throw new Error(`cannot squeeze axis ${ax} with size ${shape[ax]}`);
  }

  const keep = shape.filter((_, idx) => !axes.includes(idx));
  return a.reshape(keep);
}

export function expandDims(a: NdArrayLike, axis: number | number[]): NdArrayLike {
  const srcShape = Array.from(a.shape);
  const axesRaw = Array.isArray(axis) ? axis.slice() : [axis];
  const outNdim = srcShape.length + axesRaw.length;
  const normalized = axesRaw.map((ax) => normalizeInsertAxis(ax, outNdim)).sort((x, y) => x - y);
  for (let i = 1; i < normalized.length; i++) {
    if (normalized[i] === normalized[i - 1]) throw new Error('duplicate axis in expandDims');
  }

  const outShape: number[] = [];
  let si = 0;
  for (let oi = 0; oi < outNdim; oi++) {
    if (normalized.includes(oi)) outShape.push(1);
    else outShape.push(srcShape[si++]);
  }
  return a.reshape(outShape);
}

export function swapaxes(a: NdArrayLike, axis1: number, axis2: number): NdArrayLike {
  const ndim = a.shape.length;
  const ax1 = normalizeAxis(axis1, ndim);
  const ax2 = normalizeAxis(axis2, ndim);
  const axes = Array.from({ length: ndim }, (_, i) => i);
  [axes[ax1], axes[ax2]] = [axes[ax2], axes[ax1]];
  return transposeWithAxes(a, axes);
}

export function moveaxis(
  a: NdArrayLike,
  source: number | number[],
  destination: number | number[],
): NdArrayLike {
  const ndim = a.shape.length;
  const src = (Array.isArray(source) ? source : [source]).map((x) => normalizeAxis(x, ndim));
  const dst = (Array.isArray(destination) ? destination : [destination]).map((x) => normalizeAxis(x, ndim));
  if (src.length !== dst.length) {
    throw new Error('source and destination must have the same number of axes');
  }

  const remaining = Array.from({ length: ndim }, (_, i) => i).filter((ax) => !src.includes(ax));
  const pairs = src.map((ax, i) => ({ ax, dst: dst[i] })).sort((a0, b0) => a0.dst - b0.dst);
  for (const pair of pairs) remaining.splice(pair.dst, 0, pair.ax);
  return transposeWithAxes(a, remaining);
}

export function broadcastTo(a: NdArrayLike, shape: number[]): NdArrayLike {
  const srcShape = Array.from(a.shape);
  const outShape = shape.slice();
  if (outShape.length < srcShape.length) {
    throw new Error(`cannot broadcast shape [${srcShape}] to [${outShape}]`);
  }
  const alignedSrc = new Array<number>(outShape.length - srcShape.length).fill(1).concat(srcShape);
  for (let i = 0; i < outShape.length; i++) {
    if (alignedSrc[i] !== outShape[i] && alignedSrc[i] !== 1) {
      throw new Error(`cannot broadcast shape [${srcShape}] to [${outShape}]`);
    }
  }

  const outSize = product(outShape);
  const src = flatData(a);
  const out = new Array<number>(outSize);
  for (let flat = 0; flat < outSize; flat++) {
    const outIdx = unflattenIndex(flat, outShape);
    const inIdx = outIdx.map((v, i) => (alignedSrc[i] === 1 ? 0 : v));
    out[flat] = src[flatIndex(inIdx, alignedSrc)] ?? 0;
  }
  return makeArray(out, outShape, a.dtype);
}

export function broadcastArrays(...arrays: NdArrayLike[]): NdArrayLike[] {
  if (arrays.length === 0) return [];
  let shape = Array.from(arrays[0].shape);
  for (let i = 1; i < arrays.length; i++) {
    shape = computeBroadcastShape(shape, arrays[i].shape);
  }
  return arrays.map((a) => broadcastTo(a, shape));
}

export function flip(a: NdArrayLike, axis?: number | number[]): NdArrayLike {
  const shape = Array.from(a.shape);
  const ndim = shape.length;
  const axes = axis === undefined
    ? Array.from({ length: ndim }, (_, i) => i)
    : (Array.isArray(axis) ? axis : [axis]).map((ax) => normalizeAxis(ax, ndim));

  const outSize = product(shape);
  const src = flatData(a);
  const out = new Array<number>(outSize);
  for (let flat = 0; flat < outSize; flat++) {
    const outIdx = unflattenIndex(flat, shape);
    const srcIdx = outIdx.slice();
    for (const ax of axes) srcIdx[ax] = shape[ax] - 1 - srcIdx[ax];
    out[flat] = src[flatIndex(srcIdx, shape)] ?? 0;
  }
  return makeArray(out, shape, a.dtype);
}

export function fliplr(a: NdArrayLike): NdArrayLike {
  if (a.ndim < 2) throw new Error('fliplr requires array of at least 2 dimensions');
  return flip(a, 1);
}

export function flipud(a: NdArrayLike): NdArrayLike {
  if (a.ndim < 1) throw new Error('flipud requires array of at least 1 dimension');
  return flip(a, 0);
}

export function rot90(a: NdArrayLike, k = 1, axes: [number, number] = [0, 1]): NdArrayLike {
  if (a.ndim < 2) throw new Error('rot90 requires array of at least 2 dimensions');
  const ndim = a.ndim;
  const ax0 = normalizeAxis(axes[0], ndim);
  const ax1 = normalizeAxis(axes[1], ndim);
  if (ax0 === ax1) throw new Error('rot90 axes must be different');

  const kk = ((k % 4) + 4) % 4;
  if (kk === 0) return a.copy();

  if (kk === 1) {
    return flip(swapaxes(a, ax0, ax1), ax0);
  }
  if (kk === 2) {
    return flip(flip(a, ax0), ax1);
  }
  return flip(swapaxes(a, ax0, ax1), ax1);
}

export function roll(a: NdArrayLike, shift: number | number[], axis?: number | number[]): NdArrayLike {
  const shape = Array.from(a.shape);
  const src = flatData(a);

  if (axis === undefined) {
    const size = src.length;
    if (size === 0) return makeArray([], [0], a.dtype);
    const s = Array.isArray(shift) ? shift.reduce((acc, v) => acc + v, 0) : shift;
    const mod = ((Math.trunc(s) % size) + size) % size;
    const out = new Array<number>(size);
    for (let i = 0; i < size; i++) {
      out[(i + mod) % size] = src[i];
    }
    return makeArray(out, shape, a.dtype);
  }

  const axes = Array.isArray(axis) ? axis.map((x) => normalizeAxis(x, a.ndim)) : [normalizeAxis(axis, a.ndim)];
  const shifts = Array.isArray(shift) ? shift.slice() : new Array<number>(axes.length).fill(shift);
  if (shifts.length !== axes.length) throw new Error('shift and axis must have the same size');

  const outSize = product(shape);
  const out = new Array<number>(outSize);
  for (let flat = 0; flat < outSize; flat++) {
    const outIdx = unflattenIndex(flat, shape);
    const srcIdx = outIdx.slice();
    for (let i = 0; i < axes.length; i++) {
      const ax = axes[i];
      const dim = shape[ax];
      if (dim === 0) continue;
      const s = ((Math.trunc(shifts[i]) % dim) + dim) % dim;
      srcIdx[ax] = (outIdx[ax] - s + dim) % dim;
    }
    out[flat] = src[flatIndex(srcIdx, shape)] ?? 0;
  }
  return makeArray(out, shape, a.dtype);
}

export function takeAlongAxis(a: NdArrayLike, indices: NdArrayLike, axis: number): NdArrayLike {
  const shape = Array.from(a.shape);
  const idxShape = Array.from(indices.shape);
  if (shape.length !== idxShape.length) {
    throw new Error('indices and array must have the same number of dimensions');
  }
  const ax = normalizeAxis(axis, shape.length);
  for (let d = 0; d < shape.length; d++) {
    if (d !== ax && shape[d] !== idxShape[d]) {
      throw new Error(`indices shape [${idxShape}] is incompatible with array shape [${shape}] for axis ${ax}`);
    }
  }

  const src = flatData(a);
  const idxData = flatData(indices);
  const outSize = product(idxShape);
  const out = new Array<number>(outSize);
  for (let flat = 0; flat < outSize; flat++) {
    const outIdx = unflattenIndex(flat, idxShape);
    let pick = Math.trunc(idxData[flat] ?? 0);
    const axisLen = shape[ax];
    if (pick < 0) pick += axisLen;
    if (pick < 0 || pick >= axisLen) {
      throw new Error(`index ${pick} is out of bounds for axis ${ax} with size ${axisLen}`);
    }
    const srcIdx = outIdx.slice();
    srcIdx[ax] = pick;
    out[flat] = src[flatIndex(srcIdx, shape)] ?? 0;
  }
  return makeArray(out, idxShape, a.dtype);
}

export function putAlongAxis(
  a: NdArrayLike,
  indices: NdArrayLike,
  values: NdArrayLike | number,
  axis: number,
): void {
  const shape = Array.from(a.shape);
  const idxShape = Array.from(indices.shape);
  if (shape.length !== idxShape.length) {
    throw new Error('indices and array must have the same number of dimensions');
  }
  const ax = normalizeAxis(axis, shape.length);
  for (let d = 0; d < shape.length; d++) {
    if (d !== ax && shape[d] !== idxShape[d]) {
      throw new Error(`indices shape [${idxShape}] is incompatible with array shape [${shape}] for axis ${ax}`);
    }
  }

  const idxData = flatData(indices);
  const valData = typeof values === 'number' ? null : flatData(values);
  if (valData && product(idxShape) !== valData.length) {
    throw new Error('values must have the same number of elements as indices');
  }

  const total = product(idxShape);
  for (let flat = 0; flat < total; flat++) {
    const idx = unflattenIndex(flat, idxShape);
    let pick = Math.trunc(idxData[flat] ?? 0);
    const axisLen = shape[ax];
    if (pick < 0) pick += axisLen;
    if (pick < 0 || pick >= axisLen) {
      throw new Error(`index ${pick} is out of bounds for axis ${ax} with size ${axisLen}`);
    }
    idx[ax] = pick;
    const v = valData ? (valData[flat] ?? 0) : (values as number);
    a.setItemScalar(idx, v);
  }
}

function unaryMap(a: NdArrayLike, fn: (x: number) => number, dtype: DTypeLike | string = a.dtype): NdArrayLike {
  const src = flatData(a);
  const out = src.map(fn);
  return makeArray(out, a.shape, dtype);
}

function binaryMap(
  a: NdArrayLike,
  b: NdArrayLike,
  fn: (x: number, y: number) => number,
  dtype: DTypeLike | string = a.dtype,
): NdArrayLike {
  const [ba, bb] = broadcastArrays(a, b);
  const aa = flatData(ba);
  const bbv = flatData(bb);
  const out = new Array<number>(aa.length);
  for (let i = 0; i < aa.length; i++) out[i] = fn(aa[i], bbv[i]);
  return makeArray(out, ba.shape, dtype);
}

export function square(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => x * x, a.dtype); }
export function log2(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.log2(x), 'float64'); }
export function log10(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.log10(x), 'float64'); }
export function log1p(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.log1p(x), 'float64'); }
export function expm1(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.expm1(x), 'float64'); }

export function sin(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.sin(x), 'float64'); }
export function cos(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.cos(x), 'float64'); }
export function tan(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.tan(x), 'float64'); }
export function arcsin(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.asin(x), 'float64'); }
export function arccos(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.acos(x), 'float64'); }
export function arctan(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.atan(x), 'float64'); }
export function arctan2(y: NdArrayLike, x: NdArrayLike): NdArrayLike { return binaryMap(y, x, (a0, b0) => Math.atan2(a0, b0), 'float64'); }
export function sinh(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.sinh(x), 'float64'); }
export function cosh(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.cosh(x), 'float64'); }
export function tanh(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.tanh(x), 'float64'); }

export function isfinite(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => (Number.isFinite(x) ? 1 : 0), 'bool'); }
export function isnan(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => (Number.isNaN(x) ? 1 : 0), 'bool'); }
export function isinf(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => (!Number.isFinite(x) && !Number.isNaN(x) ? 1 : 0), 'bool'); }
export function sign(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.sign(x), 'float64'); }
export function signbit(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => (Object.is(x, -0) || x < 0 ? 1 : 0), 'bool'); }

export function mod(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    if (y === 0) return Number.NaN;
    const r = x % y;
    if (r === 0) return 0;
    return (r > 0) === (y > 0) ? r : r + y;
  }, 'float64');
}
export function remainder(a: NdArrayLike, b: NdArrayLike): NdArrayLike { return mod(a, b); }
export function fmod(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (y === 0 ? Number.NaN : x % y), 'float64');
}

export function floor(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.floor(x), 'float64'); }
export function ceil(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.ceil(x), 'float64'); }
export function round(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => Math.round(x), 'float64'); }

export function maximum(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (Number.isNaN(x) || Number.isNaN(y) ? Number.NaN : (x >= y ? x : y)), 'float64');
}
export function minimum(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (Number.isNaN(x) || Number.isNaN(y) ? Number.NaN : (x <= y ? x : y)), 'float64');
}
export function fmax(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (Number.isNaN(x) ? y : Number.isNaN(y) ? x : (x >= y ? x : y)), 'float64');
}
export function fmin(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (Number.isNaN(x) ? y : Number.isNaN(y) ? x : (x <= y ? x : y)), 'float64');
}

export function heaviside(x1: NdArrayLike, x2: NdArrayLike): NdArrayLike {
  return binaryMap(x1, x2, (x, y) => (Number.isNaN(x) ? Number.NaN : (x < 0 ? 0 : (x > 0 ? 1 : y))), 'float64');
}

export function logicalAnd(a: NdArrayLike, b: NdArrayLike): NdArrayLike { return binaryMap(a, b, (x, y) => (x !== 0 && y !== 0 ? 1 : 0), 'bool'); }
export function logicalOr(a: NdArrayLike, b: NdArrayLike): NdArrayLike { return binaryMap(a, b, (x, y) => (x !== 0 || y !== 0 ? 1 : 0), 'bool'); }
export function logicalXor(a: NdArrayLike, b: NdArrayLike): NdArrayLike { return binaryMap(a, b, (x, y) => ((x !== 0) !== (y !== 0) ? 1 : 0), 'bool'); }
export function logicalNot(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => (x === 0 ? 1 : 0), 'bool'); }

export function isclose(a: NdArrayLike, b: NdArrayLike, rtol = 1e-5, atol = 1e-8, equalNan = false): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    if (Number.isNaN(x) || Number.isNaN(y)) return equalNan && Number.isNaN(x) && Number.isNaN(y) ? 1 : 0;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return x === y ? 1 : 0;
    return Math.abs(x - y) <= atol + rtol * Math.abs(y) ? 1 : 0;
  }, 'bool');
}

export function allclose(a: NdArrayLike, b: NdArrayLike, rtol = 1e-5, atol = 1e-8, equalNan = false): boolean {
  const close = flatData(isclose(a, b, rtol, atol, equalNan));
  return close.every((v) => v !== 0);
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

// ---------------------------------------------------------------------------
// Set routines
// ---------------------------------------------------------------------------

export function isin(element: NdArrayLike, testElements: NdArrayLike): NdArrayLike {
  const set = new Set(flatData(testElements));
  return unaryMap(element, (x) => (set.has(x) ? 1 : 0), 'bool');
}

export function in1d(ar1: NdArrayLike, ar2: NdArrayLike): NdArrayLike {
  return isin(ravel(ar1), ar2);
}

export function intersect1d(ar1: NdArrayLike, ar2: NdArrayLike): NdArrayLike {
  const s = new Set(flatData(ar2));
  const out = [...new Set(flatData(ar1).filter((x) => s.has(x)))].sort((a, b) => a - b);
  return makeArray(out, [out.length], ar1.dtype);
}

export function union1d(ar1: NdArrayLike, ar2: NdArrayLike): NdArrayLike {
  const out = [...new Set([...flatData(ar1), ...flatData(ar2)])].sort((a, b) => a - b);
  return makeArray(out, [out.length], ar1.dtype);
}

export function setdiff1d(ar1: NdArrayLike, ar2: NdArrayLike): NdArrayLike {
  const s = new Set(flatData(ar2));
  const out = [...new Set(flatData(ar1).filter((x) => !s.has(x)))].sort((a, b) => a - b);
  return makeArray(out, [out.length], ar1.dtype);
}

export function setxor1d(ar1: NdArrayLike, ar2: NdArrayLike): NdArrayLike {
  const a = flatData(ar1);
  const b = flatData(ar2);
  const sa = new Set(a);
  const sb = new Set(b);
  const out = [...new Set([...a.filter((x) => !sb.has(x)), ...b.filter((x) => !sa.has(x))])].sort((a0, b0) => a0 - b0);
  return makeArray(out, [out.length], ar1.dtype);
}

// ---------------------------------------------------------------------------
// Bitwise operations
// ---------------------------------------------------------------------------

export function bitwiseAnd(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (x | 0) & (y | 0), 'int32');
}
export function bitwiseOr(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (x | 0) | (y | 0), 'int32');
}
export function bitwiseXor(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (x | 0) ^ (y | 0), 'int32');
}
export function bitwiseInvert(a: NdArrayLike): NdArrayLike {
  return unaryMap(a, (x) => ~(x | 0), 'int32');
}
export function leftShift(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (x | 0) << (y | 0), 'int32');
}
export function rightShift(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (x | 0) >> (y | 0), 'int32');
}

// ---------------------------------------------------------------------------
// Sorting gaps: partition, argpartition, lexsort
// ---------------------------------------------------------------------------

export function partition(a: NdArrayLike, kth: number): NdArrayLike {
  const data = flatData(a).slice();
  const n = data.length;
  const k = kth < 0 ? kth + n : kth;
  if (k < 0 || k >= n) throw new Error(`kth(=${kth}) out of bounds`);
  // Simple approach: full sort then verify kth invariant (nth_element semantics)
  const sorted = data.slice().sort((x, y) => x - y);
  // Build partitioned output: elements < sorted[k] go left, == go middle, > go right
  const pivot = sorted[k];
  const left: number[] = [];
  const mid: number[] = [];
  const right: number[] = [];
  for (const v of data) {
    if (v < pivot) left.push(v);
    else if (v > pivot) right.push(v);
    else mid.push(v);
  }
  const out = [...left, ...mid, ...right];
  return makeArray(out, Array.from(a.shape.length === 1 ? [n] : a.shape), a.dtype);
}

export function argpartition(a: NdArrayLike, kth: number): NdArrayLike {
  const data = flatData(a);
  const n = data.length;
  const k = kth < 0 ? kth + n : kth;
  if (k < 0 || k >= n) throw new Error(`kth(=${kth}) out of bounds`);
  const indices = Array.from({ length: n }, (_, i) => i);
  const sorted = indices.slice().sort((i, j) => data[i] - data[j]);
  const pivot = data[sorted[k]];
  const left: number[] = [];
  const mid: number[] = [];
  const right: number[] = [];
  for (const idx of indices) {
    if (data[idx] < pivot) left.push(idx);
    else if (data[idx] > pivot) right.push(idx);
    else mid.push(idx);
  }
  const out = [...left, ...mid, ...right];
  return makeArray(out, [n], 'int32');
}

export function lexsort(keys: NdArrayLike[]): NdArrayLike {
  if (keys.length === 0) return makeArray([], [0], 'int32');
  const n = flatData(keys[0]).length;
  const keyData = keys.map(flatData);
  for (const kd of keyData) {
    if (kd.length !== n) throw new Error('all keys must have the same length');
  }
  const indices = Array.from({ length: n }, (_, i) => i);
  // NumPy lexsort: last key is primary
  indices.sort((a0, b0) => {
    for (let k = keyData.length - 1; k >= 0; k--) {
      const diff = keyData[k][a0] - keyData[k][b0];
      if (diff !== 0) return diff;
    }
    return 0;
  });
  return makeArray(indices, [n], 'int32');
}

// ---------------------------------------------------------------------------
// Miscellaneous helpers
// ---------------------------------------------------------------------------

export function nanToNum(a: NdArrayLike, nan = 0, posinf?: number, neginf?: number): NdArrayLike {
  const pinf = posinf ?? 1.7976931348623157e+308;
  const ninf = neginf ?? -1.7976931348623157e+308;
  return unaryMap(a, (x) => {
    if (Number.isNaN(x)) return nan;
    if (x === Number.POSITIVE_INFINITY) return pinf;
    if (x === Number.NEGATIVE_INFINITY) return ninf;
    return x;
  }, a.dtype);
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

export function applyAlongAxis(
  func: (slice: NdArrayLike) => NdArrayLike | number,
  axis: number,
  a: NdArrayLike,
): NdArrayLike {
  const shape = Array.from(a.shape);
  const ax = normalizeAxis(axis, shape.length);
  const axLen = shape[ax];
  const outerShape = [...shape.slice(0, ax), ...shape.slice(ax + 1)];
  const outerSize = product(outerShape);
  const results: number[][] = [];

  for (let outer = 0; outer < outerSize; outer++) {
    const outerIdx = unflattenIndex(outer, outerShape);
    const sliceData = new Array<number>(axLen);
    for (let k = 0; k < axLen; k++) {
      const fullIdx = [...outerIdx.slice(0, ax), k, ...outerIdx.slice(ax)];
      sliceData[k] = a.item(fullIdx);
    }
    const sliceArr = makeArray(sliceData, [axLen], a.dtype);
    const res = func(sliceArr);
    if (typeof res === 'number') {
      results.push([res]);
    } else {
      results.push(flatData(res));
    }
  }

  const innerLen = results[0]?.length ?? 0;
  if (innerLen === 1) {
    const out = results.map((r) => r[0]);
    return makeArray(out, outerShape.length > 0 ? outerShape : [out.length], 'float64');
  }
  const outShape = [...outerShape, innerLen];
  const out = results.flat();
  return makeArray(out, outShape, 'float64');
}

export function vectorize(fn: (...args: number[]) => number): (...args: NdArrayLike[]) => NdArrayLike {
  return (...args: NdArrayLike[]) => {
    if (args.length === 0) throw new Error('vectorize requires at least one argument');
    // Broadcast all inputs together
    let result = args[0];
    const broadcasted = [result];
    for (let i = 1; i < args.length; i++) {
      const [ba, bb] = broadcastArrays(result, args[i]);
      result = ba;
      broadcasted.length = 0;
      // Re-broadcast all with current shape
    }
    // Simple: broadcast all to same shape
    const targetShape = result.shape;
    const bArgs = args.map((a) => broadcastTo(a, Array.from(targetShape)));
    const flatArgs = bArgs.map(flatData);
    const size = product(Array.from(targetShape));
    const out = new Array<number>(size);
    for (let i = 0; i < size; i++) {
      out[i] = fn(...flatArgs.map((f) => f[i]));
    }
    return makeArray(out, Array.from(targetShape), 'float64');
  };
}

export function select(condlist: NdArrayLike[], choicelist: NdArrayLike[], defaultVal = 0): NdArrayLike {
  if (condlist.length !== choicelist.length) {
    throw new Error('condlist and choicelist must be the same length');
  }
  if (condlist.length === 0) throw new Error('select requires at least one condition');
  const shape = Array.from(condlist[0].shape);
  const size = product(shape);
  const out = new Array<number>(size).fill(defaultVal);
  const conds = condlist.map(flatData);
  const choices = choicelist.map(flatData);
  // Last condition has lowest priority (first match wins, like NumPy)
  for (let i = condlist.length - 1; i >= 0; i--) {
    for (let j = 0; j < size; j++) {
      if (conds[i][j] !== 0) out[j] = choices[i][j];
    }
  }
  return makeArray(out, shape, 'float64');
}

export function convolve(a: NdArrayLike, v: NdArrayLike, mode: 'full' | 'same' | 'valid' = 'full'): NdArrayLike {
  const aData = flatData(a);
  const vData = flatData(v);
  const n = aData.length;
  const m = vData.length;
  const fullLen = n + m - 1;
  const full = new Array<number>(fullLen).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      full[i + j] += aData[i] * vData[j];
    }
  }
  if (mode === 'full') return makeArray(full, [fullLen], 'float64');
  if (mode === 'valid') {
    const validLen = Math.max(n, m) - Math.min(n, m) + 1;
    const start = Math.min(n, m) - 1;
    return makeArray(full.slice(start, start + validLen), [validLen], 'float64');
  }
  // 'same': output length = max(n, m)
  const sameLen = Math.max(n, m);
  const start = Math.floor((fullLen - sameLen) / 2);
  return makeArray(full.slice(start, start + sameLen), [sameLen], 'float64');
}

export function correlate(a: NdArrayLike, v: NdArrayLike, mode: 'full' | 'same' | 'valid' = 'valid'): NdArrayLike {
  const vData = flatData(v);
  const reversed = makeArray(vData.slice().reverse(), Array.from(v.shape), v.dtype);
  return convolve(a, reversed, mode);
}

export function interp(x: NdArrayLike, xp: NdArrayLike, fp: NdArrayLike): NdArrayLike {
  const xData = flatData(x);
  const xpData = flatData(xp);
  const fpData = flatData(fp);
  if (xpData.length !== fpData.length) throw new Error('xp and fp must have the same length');
  const n = xpData.length;
  const out = xData.map((xi) => {
    if (xi <= xpData[0]) return fpData[0];
    if (xi >= xpData[n - 1]) return fpData[n - 1];
    // Binary search
    let lo = 0;
    let hi = n - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (xpData[mid] <= xi) lo = mid;
      else hi = mid;
    }
    const t = (xi - xpData[lo]) / (xpData[hi] - xpData[lo]);
    return fpData[lo] + t * (fpData[hi] - fpData[lo]);
  });
  return makeArray(out, Array.from(x.shape), 'float64');
}

export function block(arrays: unknown): NdArrayLike {
  // Recursive block assembly: handles nested lists of arrays
  function processBlock(input: unknown, depth: number): NdArrayLike {
    if (isNdArrayLike(input)) return input;
    if (!Array.isArray(input)) throw new Error('block input must be arrays or nested lists of arrays');
    if (input.length === 0) throw new Error('block requires non-empty arrays');
    const processed = input.map((item) => processBlock(item, depth + 1));
    // Concatenate along the axis = depth
    const axis = depth;
    return nativeConcatenate(
      processed as unknown as InstanceType<typeof NdArray>[],
      axis,
    ) as unknown as NdArrayLike;
  }
  return processBlock(arrays, 0);
}

// ---------------------------------------------------------------------------
// Concatenation completeness
// ---------------------------------------------------------------------------

function atLeast3d(a: NdArrayLike): NdArrayLike {
  if (a.ndim === 0) return a.reshape([1, 1, 1]);
  if (a.ndim === 1) return a.reshape([1, a.shape[0], 1]);
  if (a.ndim === 2) return a.reshape([a.shape[0], a.shape[1], 1]);
  return a;
}

export function dstack(arrays: NdArrayLike[]): NdArrayLike {
  if (arrays.length === 0) throw new Error('need at least one array to dstack');
  const prepared = arrays.map(atLeast3d);
  return nativeConcatenate(prepared as unknown as InstanceType<typeof NdArray>[], 2) as unknown as NdArrayLike;
}

export function columnStack(arrays: NdArrayLike[]): NdArrayLike {
  if (arrays.length === 0) throw new Error('need at least one array to columnStack');
  const prepared = arrays.map((a) => {
    if (a.ndim === 1) return a.reshape([a.shape[0], 1]);
    if (a.ndim === 2) return a;
    throw new Error(`columnStack expects 1-D or 2-D inputs, got ${a.ndim}-D`);
  });
  return nativeHstack(prepared as unknown as InstanceType<typeof NdArray>[]) as unknown as NdArrayLike;
}

export function rowStack(arrays: NdArrayLike[]): NdArrayLike {
  return nativeVstack(arrays as unknown as InstanceType<typeof NdArray>[]) as unknown as NdArrayLike;
}

export function vsplit(
  a: NdArrayLike,
  indicesOrSections: number | number[],
): NdArrayLike[] {
  if (a.ndim < 2) throw new Error('vsplit only works on arrays of 2 or more dimensions');
  if (typeof indicesOrSections === 'number') {
    return nativeSplitEqual(
      a as unknown as InstanceType<typeof NdArray>,
      indicesOrSections,
      0,
    ) as unknown as NdArrayLike[];
  }
  return nativeSplit(
    a as unknown as InstanceType<typeof NdArray>,
    indicesOrSections,
    0,
  ) as unknown as NdArrayLike[];
}

export function hsplit(
  a: NdArrayLike,
  indicesOrSections: number | number[],
): NdArrayLike[] {
  const axis = a.ndim === 1 ? 0 : 1;
  if (typeof indicesOrSections === 'number') {
    return nativeSplitEqual(
      a as unknown as InstanceType<typeof NdArray>,
      indicesOrSections,
      axis,
    ) as unknown as NdArrayLike[];
  }
  return nativeSplit(
    a as unknown as InstanceType<typeof NdArray>,
    indicesOrSections,
    axis,
  ) as unknown as NdArrayLike[];
}

// ---------------------------------------------------------------------------
// Linear algebra completeness: lu, eig
// ---------------------------------------------------------------------------

function squareMatrixData(a: NdArrayLike): { n: number; data: number[] } {
  if (a.ndim !== 2) throw new Error(`expected 2-D matrix, got ${a.ndim}-D`);
  const [n, m] = a.shape;
  if (n !== m) throw new Error(`expected square matrix, got shape (${n}, ${m})`);
  return { n, data: flatData(a) };
}

function estimateEigenvaluesFallback(
  mat: readonly number[],
  n: number,
): { valuesReal: number[]; valuesImag: number[] } {
  if (n === 0) {
    return { valuesReal: [], valuesImag: [] };
  }
  if (n === 1) {
    return { valuesReal: [mat[0] ?? 0], valuesImag: [0] };
  }

  const idx = (r: number, c: number): number => r * n + c;
  const tol = 1e-12;
  const blockTol = 1e-9;
  const maxIter = Math.max(4096, 2048 * n);

  const matmul = (left: readonly number[], right: readonly number[]): number[] => {
    const out = new Array<number>(n * n).fill(0);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < n; k++) {
        const lv = left[idx(i, k)];
        if (lv === 0) continue;
        for (let j = 0; j < n; j++) out[idx(i, j)] += lv * right[idx(k, j)];
      }
    }
    return out;
  };

  let ak = Array.from(mat);
  for (let iter = 0; iter < maxIter; iter++) {
    let converged = true;
    for (let i = 1; i < n; i++) {
      const sub = Math.abs(ak[idx(i, i - 1)]);
      const scale = Math.abs(ak[idx(i - 1, i - 1)]) + Math.abs(ak[idx(i, i)]) + 1;
      if (sub <= tol * scale) ak[idx(i, i - 1)] = 0;
      else converged = false;
    }
    if (converged) break;

    const a = ak[idx(n - 2, n - 2)];
    const b = ak[idx(n - 2, n - 1)];
    const c = ak[idx(n - 1, n - 2)];
    const d = ak[idx(n - 1, n - 1)];
    const tr = a + d;
    const det = a * d - b * c;
    const disc = tr * tr - 4 * det;
    let mu = d;
    if (disc >= 0) {
      const root = Math.sqrt(disc);
      const lam1 = (tr + root) / 2;
      const lam2 = (tr - root) / 2;
      mu = Math.abs(lam1 - d) < Math.abs(lam2 - d) ? lam1 : lam2;
    }

    const shifted = ak.slice();
    for (let i = 0; i < n; i++) shifted[idx(i, i)] -= mu;
    const [q, r] = baseLinalg.qr(makeArray(shifted, [n, n], 'float64'));
    ak = matmul(flatData(r), flatData(q));
    for (let i = 0; i < n; i++) ak[idx(i, i)] += mu;
  }

  const valuesReal: number[] = [];
  const valuesImag: number[] = [];
  for (let i = 0; i < n;) {
    const sub = i < n - 1 ? Math.abs(ak[idx(i + 1, i)]) : 0;
    const scale = Math.abs(ak[idx(i, i)]) + (i < n - 1 ? Math.abs(ak[idx(i + 1, i + 1)]) : 0) + 1;
    if (i < n - 1 && sub > blockTol * scale) {
      const a00 = ak[idx(i, i)];
      const a01 = ak[idx(i, i + 1)];
      const a10 = ak[idx(i + 1, i)];
      const a11 = ak[idx(i + 1, i + 1)];
      const tr = a00 + a11;
      const det = a00 * a11 - a01 * a10;
      const disc = tr * tr - 4 * det;
      if (disc >= 0) {
        const root = Math.sqrt(disc);
        valuesReal.push((tr + root) / 2, (tr - root) / 2);
        valuesImag.push(0, 0);
      } else {
        valuesReal.push(tr / 2, tr / 2);
        const im = Math.sqrt(-disc) / 2;
        valuesImag.push(im, -im);
      }
      i += 2;
    } else {
      valuesReal.push(ak[idx(i, i)]);
      valuesImag.push(0);
      i += 1;
    }
  }

  return { valuesReal, valuesImag };
}

export function lu(a: NdArrayLike): {
  p: NdArrayLike;
  l: NdArrayLike;
  u: NdArrayLike;
} {
  const { n, data } = squareMatrixData(a);
  const u = data.slice();
  const l = new Array<number>(n * n).fill(0);
  const p = new Array<number>(n * n).fill(0);
  for (let i = 0; i < n; i++) p[i * n + i] = 1;

  for (let k = 0; k < n; k++) {
    let pivot = k;
    let maxAbs = Math.abs(u[k * n + k]);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(u[i * n + k]);
      if (v > maxAbs) {
        maxAbs = v;
        pivot = i;
      }
    }
    if (pivot !== k) {
      for (let j = 0; j < n; j++) {
        [u[k * n + j], u[pivot * n + j]] = [u[pivot * n + j], u[k * n + j]];
        [p[k * n + j], p[pivot * n + j]] = [p[pivot * n + j], p[k * n + j]];
      }
      for (let j = 0; j < k; j++) {
        [l[k * n + j], l[pivot * n + j]] = [l[pivot * n + j], l[k * n + j]];
      }
    }

    const pivotVal = u[k * n + k];
    if (pivotVal !== 0) {
      for (let i = k + 1; i < n; i++) {
        const factor = u[i * n + k] / pivotVal;
        l[i * n + k] = factor;
        for (let j = k; j < n; j++) {
          u[i * n + j] -= factor * u[k * n + j];
        }
      }
    }
    l[k * n + k] = 1;
  }

  return {
    p: makeArray(p, [n, n], 'float64'),
    l: makeArray(l, [n, n], 'float64'),
    u: makeArray(u, [n, n], 'float64'),
  };
}

export function eig(a: NdArrayLike): {
  values: NdArrayLike;
  vectors: NdArrayLike;
  valuesReal: NdArrayLike;
  valuesImag: NdArrayLike;
  vectorsReal: NdArrayLike;
  vectorsImag: NdArrayLike;
} {
  const { n, data } = squareMatrixData(a);
  const mat = data.slice();
  const values = typeof linalgEigvalsComplex === 'function'
    ? (() => {
      const [valuesRealRaw, valuesImagRaw] = linalgEigvalsComplex(
        makeArray(mat, [n, n], 'float64'),
      ) as [NdArrayLike, NdArrayLike];
      const valuesReal = flatData(valuesRealRaw);
      const valuesImag = flatData(valuesImagRaw);
      if (valuesReal.length !== n || valuesImag.length !== n) {
        throw new Error('linalg.eig invariant violated: complex eigenvalue output length mismatch');
      }
      return { valuesReal, valuesImag };
    })()
    : estimateEigenvaluesFallback(mat, n);
  const { valuesReal, valuesImag } = values;

  const cAbs2 = (re: number, im: number): number => re * re + im * im;

  const solveEigenvector = (lambdaRe: number, lambdaIm: number): { re: number[]; im: number[] } => {
    const mr = new Array<number>(n * n);
    const mi = new Array<number>(n * n).fill(0);
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const idx = r * n + c;
        mr[idx] = mat[idx] - (r === c ? lambdaRe : 0);
      }
      mi[r * n + r] = -lambdaIm;
    }

    // Convert complex system Mv=0 into a real block system:
    // [Mr -Mi; Mi Mr] [Re(v); Im(v)] = 0
    const dim = 2 * n;
    const block = new Array<number>(dim * dim).fill(0);
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const idx = r * n + c;
        const b00 = r * dim + c;
        const b01 = r * dim + (c + n);
        const b10 = (r + n) * dim + c;
        const b11 = (r + n) * dim + (c + n);
        block[b00] = mr[idx];
        block[b01] = -mi[idx];
        block[b10] = mi[idx];
        block[b11] = mr[idx];
      }
    }

    const [, , vh] = baseLinalg.svd(makeArray(block, [dim, dim], 'float64'));
    const vhFlat = flatData(vh);
    const smallestRow = dim - 1;

    const vr = new Array<number>(n);
    const vi = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      vr[i] = vhFlat[smallestRow * dim + i];
      vi[i] = vhFlat[smallestRow * dim + (i + n)];
    }
    let norm = 0;
    for (let i = 0; i < n; i++) norm += cAbs2(vr[i], vi[i]);
    norm = Math.sqrt(norm);
    if (!(norm > 0)) {
      vr.fill(0);
      vi.fill(0);
      vr[0] = 1;
      norm = 1;
    }
    if (norm > 0) {
      for (let i = 0; i < n; i++) {
        vr[i] /= norm;
        vi[i] /= norm;
      }
    }

    // Fix eigenvector phase to make the dominant component real and >= 0.
    // This stabilizes `vectorsReal` aliases for real-eigenvalue cases.
    let pivot = 0;
    let pivotAbs2 = cAbs2(vr[0], vi[0]);
    for (let i = 1; i < n; i++) {
      const mag2 = cAbs2(vr[i], vi[i]);
      if (mag2 > pivotAbs2) {
        pivot = i;
        pivotAbs2 = mag2;
      }
    }
    if (pivotAbs2 > 0) {
      const pr = vr[pivot];
      const pi = vi[pivot];
      const invMag = 1 / Math.sqrt(pivotAbs2);
      for (let i = 0; i < n; i++) {
        const re = vr[i];
        const im = vi[i];
        vr[i] = (re * pr + im * pi) * invMag;
        vi[i] = (im * pr - re * pi) * invMag;
      }
    }
    return { re: vr, im: vi };
  };

  const vectorsReal = new Array<number>(n * n).fill(0);
  const vectorsImag = new Array<number>(n * n).fill(0);
  for (let j = 0; j < n; j++) {
    const vec = solveEigenvector(valuesReal[j], valuesImag[j]);
    for (let i = 0; i < n; i++) {
      vectorsReal[i * n + j] = vec.re[i];
      vectorsImag[i * n + j] = vec.im[i];
    }
  }

  const valuesRealArr = makeArray(valuesReal, [n], 'float64');
  const valuesImagArr = makeArray(valuesImag, [n], 'float64');
  const vectorsRealArr = makeArray(vectorsReal, [n, n], 'float64');
  const vectorsImagArr = makeArray(vectorsImag, [n, n], 'float64');
  return {
    values: valuesRealArr,
    vectors: vectorsRealArr,
    valuesReal: valuesRealArr,
    valuesImag: valuesImagArr,
    vectorsReal: vectorsRealArr,
    vectorsImag: vectorsImagArr,
  };
}

export function trace(a: NdArrayLike, offset = 0): number {
  if (a.ndim !== 2) throw new Error(`trace requires a 2-D array, got ${a.ndim}-D`);
  const [rows, cols] = a.shape;
  let sum = 0;
  for (let i = 0; i < rows && i + offset < cols; i++) {
    const col = i + offset;
    if (col >= 0 && col < cols) sum += a.item([i, col]);
  }
  return sum;
}

export function outer(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  const aFlat = flatData(ravel(a));
  const bFlat = flatData(ravel(b));
  const m = aFlat.length;
  const n = bFlat.length;
  const out = new Array<number>(m * n);
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      out[i * n + j] = aFlat[i] * bFlat[j];
    }
  }
  return makeArray(out, [m, n], 'float64');
}

export function cross(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  const aFlat = flatData(a);
  const bFlat = flatData(b);
  if (aFlat.length === 3 && bFlat.length === 3) {
    return makeArray([
      aFlat[1] * bFlat[2] - aFlat[2] * bFlat[1],
      aFlat[2] * bFlat[0] - aFlat[0] * bFlat[2],
      aFlat[0] * bFlat[1] - aFlat[1] * bFlat[0],
    ], [3], 'float64');
  }
  if (aFlat.length === 2 && bFlat.length === 2) {
    return makeArray([aFlat[0] * bFlat[1] - aFlat[1] * bFlat[0]], [], 'float64');
  }
  throw new Error('cross product requires 2-D or 3-D vectors');
}

export function kron(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  if (a.ndim !== 2 || b.ndim !== 2) throw new Error('kron requires 2-D arrays');
  const [am, an] = a.shape;
  const [bm, bn] = b.shape;
  const outRows = am * bm;
  const outCols = an * bn;
  const out = new Array<number>(outRows * outCols);
  for (let i = 0; i < am; i++) {
    for (let j = 0; j < an; j++) {
      const aVal = a.item([i, j]);
      for (let k = 0; k < bm; k++) {
        for (let l = 0; l < bn; l++) {
          out[(i * bm + k) * outCols + (j * bn + l)] = aVal * b.item([k, l]);
        }
      }
    }
  }
  return makeArray(out, [outRows, outCols], 'float64');
}

export function tensordot(a: NdArrayLike, b: NdArrayLike, axes: number | [number[], number[]] = 2): NdArrayLike {
  let axesA: number[];
  let axesB: number[];
  if (typeof axes === 'number') {
    axesA = Array.from({ length: axes }, (_, i) => a.ndim - axes + i);
    axesB = Array.from({ length: axes }, (_, i) => i);
  } else {
    axesA = axes[0];
    axesB = axes[1];
  }
  if (axesA.length !== axesB.length) throw new Error('tensordot axes must have matching lengths');

  // Build einsum-like contraction
  const allLabels = 'abcdefghijklmnopqrstuvwxyz';
  let labelIdx = 0;
  const aLabels = new Array<string>(a.ndim);
  const bLabels = new Array<string>(b.ndim);

  // Assign labels for contracted axes
  const contractLabels: string[] = [];
  for (let i = 0; i < axesA.length; i++) {
    const label = allLabels[labelIdx++];
    contractLabels.push(label);
    aLabels[normalizeAxis(axesA[i], a.ndim)] = label;
    bLabels[normalizeAxis(axesB[i], b.ndim)] = label;
  }

  // Assign labels for free axes
  const outLabelsA: string[] = [];
  for (let i = 0; i < a.ndim; i++) {
    if (!aLabels[i]) {
      aLabels[i] = allLabels[labelIdx++];
      outLabelsA.push(aLabels[i]);
    }
  }
  const outLabelsB: string[] = [];
  for (let i = 0; i < b.ndim; i++) {
    if (!bLabels[i]) {
      bLabels[i] = allLabels[labelIdx++];
      outLabelsB.push(bLabels[i]);
    }
  }

  const eq = `${aLabels.join('')},${bLabels.join('')}->${outLabelsA.join('')}${outLabelsB.join('')}`;
  return einsum(eq, a, b);
}

export function multiDot(arrays: NdArrayLike[]): NdArrayLike {
  if (arrays.length === 0) throw new Error('multiDot requires at least one array');
  if (arrays.length === 1) return arrays[0];
  let result = arrays[0];
  for (let i = 1; i < arrays.length; i++) {
    result = nativeMatmul(result, arrays[i]) as unknown as NdArrayLike;
  }
  return result;
}

export function cond(a: NdArrayLike, p?: number | 'fro'): number {
  if (a.ndim !== 2) throw new Error('cond requires a 2-D array');
  const [u, s, vh] = baseLinalg.svd(a);
  void u; void vh;
  const sData = flatData(s);
  if (sData.length === 0) return Number.POSITIVE_INFINITY;
  const sMax = Math.max(...sData);
  const sMin = Math.min(...sData);
  if (sMin === 0) return Number.POSITIVE_INFINITY;
  if (p === undefined || p === 2) return sMax / sMin;
  // For other norms, fall back to norm(A) * norm(inv(A))
  const normA = baseLinalg.norm(a, p === 'fro' ? 'fro' : String(p));
  const invA = baseLinalg.inv(a);
  const normInvA = baseLinalg.norm(invA, p === 'fro' ? 'fro' : String(p));
  return normA * normInvA;
}

export function eigh(a: NdArrayLike): { values: NdArrayLike; vectors: NdArrayLike } {
  // For real symmetric matrices, eig gives real eigenvalues/vectors
  const result = eig(a);
  return { values: result.valuesReal, vectors: result.vectorsReal };
}

export function eigvals(a: NdArrayLike): { real: NdArrayLike; imag: NdArrayLike } {
  const result = eig(a);
  return { real: result.valuesReal, imag: result.valuesImag };
}

export function eigvalsh(a: NdArrayLike): NdArrayLike {
  const result = eig(a);
  return result.valuesReal;
}

export const linalg = {
  ...baseLinalg,
  eig,
  lu,
  trace,
  outer,
  cross,
  kron,
  tensordot,
  multiDot,
  cond,
  eigh,
  eigvals,
  eigvalsh,
};

// ---------------------------------------------------------------------------
// Einsum (general explicit-index implementation)
// ---------------------------------------------------------------------------

function forEachIndex(shape: readonly number[], fn: (indices: number[]) => void): void {
  const total = product(shape);
  for (let i = 0; i < total; i++) fn(unflattenIndex(i, shape));
}

type ParsedEinsumTerm = {
  before: string[];
  after: string[];
  hasEllipsis: boolean;
};

function parseEinsumTerm(term: string): ParsedEinsumTerm {
  const before: string[] = [];
  const after: string[] = [];
  let hasEllipsis = false;
  let i = 0;

  while (i < term.length) {
    if (term.slice(i, i + 3) === '...') {
      if (hasEllipsis) {
        throw new Error(`invalid einsum term '${term}': multiple ellipsis are not allowed`);
      }
      hasEllipsis = true;
      i += 3;
      continue;
    }
    const label = term[i];
    if (!/[A-Za-z]/.test(label)) {
      throw new Error(`invalid einsum label '${label}' in term '${term}'`);
    }
    if (hasEllipsis) after.push(label);
    else before.push(label);
    i += 1;
  }

  return { before, after, hasEllipsis };
}

function applyLabelDimBroadcast(
  labelDim: Map<string, number>,
  label: string,
  dim: number,
): void {
  const prev = labelDim.get(label);
  if (prev === undefined) {
    labelDim.set(label, dim);
    return;
  }
  if (prev === dim) return;
  if (prev === 1) {
    labelDim.set(label, dim);
    return;
  }
  if (dim === 1) return;
  throw new Error(`dimension mismatch for label '${label}': ${prev} vs ${dim}`);
}

export function einsum(equation: string, ...operands: NdArrayLike[]): NdArrayLike {
  const parts = equation.split('->');
  if (parts.length > 2) throw new Error(`invalid einsum equation: ${equation}`);
  const inputTerms = parts[0].split(',').map((s) => s.trim()).filter((s) => s.length > 0);
  if (inputTerms.length !== operands.length) {
    throw new Error(`equation expects ${inputTerms.length} operands, got ${operands.length}`);
  }
  const parsedTerms = inputTerms.map(parseEinsumTerm);
  const ellipsisDimsPerOperand = parsedTerms.map((parsed, opi) => {
    const explicit = parsed.before.length + parsed.after.length;
    const ndim = operands[opi].shape.length;
    const dims = ndim - explicit;
    if (dims < 0) {
      throw new Error(
        `operand ${opi} has ndim=${ndim} but equation term '${inputTerms[opi]}' has ${explicit} explicit labels`,
      );
    }
    if (!parsed.hasEllipsis && dims !== 0) {
      throw new Error(
        `operand ${opi} has ndim=${ndim} but equation term '${inputTerms[opi]}' has ${explicit} labels`,
      );
    }
    return dims;
  });
  const ellipsisLen = ellipsisDimsPerOperand.reduce((mx, cur) => Math.max(mx, cur), 0);
  const ellipsisLabels = Array.from({ length: ellipsisLen }, (_, i) => `@ellipsis${i}`);

  const operandAxisLabels: string[][] = [];
  const labelDim = new Map<string, number>();
  const labelCount = new Map<string, number>();

  for (let opi = 0; opi < operands.length; opi++) {
    const parsed = parsedTerms[opi];
    const shape = Array.from(operands[opi].shape);
    const ellipsisDims = ellipsisDimsPerOperand[opi];
    const axisLabels = new Array<string>(shape.length);
    const localDims = new Map<string, number>();

    let axis = 0;
    for (const label of parsed.before) {
      axisLabels[axis] = label;
      axis += 1;
    }

    if (parsed.hasEllipsis) {
      const offset = ellipsisLen - ellipsisDims;
      for (let i = 0; i < ellipsisDims; i++) {
        axisLabels[axis] = ellipsisLabels[offset + i];
        axis += 1;
      }
    }

    for (const label of parsed.after) {
      axisLabels[axis] = label;
      axis += 1;
    }

    operandAxisLabels.push(axisLabels);

    for (let i = 0; i < axisLabels.length; i++) {
      const label = axisLabels[i];
      const dim = shape[i];
      const local = localDims.get(label);
      if (local !== undefined && local !== dim) {
        throw new Error(`repeated label '${label}' must have identical dimensions, got ${local} and ${dim}`);
      }
      localDims.set(label, dim);
      labelCount.set(label, (labelCount.get(label) ?? 0) + 1);
      applyLabelDimBroadcast(labelDim, label, dim);
    }
  }

  const outLabels = (() => {
    if (parts[1] === undefined) {
      return [
        ...ellipsisLabels,
        ...Array.from(labelCount.entries())
          .filter(([label, count]) => count === 1 && !label.startsWith('@ellipsis'))
          .map(([label]) => label)
          .sort(),
      ];
    }
    const parsedOut = parseEinsumTerm(parts[1].trim());
    const labels = [
      ...parsedOut.before,
      ...(parsedOut.hasEllipsis ? ellipsisLabels : []),
      ...parsedOut.after,
    ];
    const seen = new Set<string>();
    for (const label of labels) {
      if (seen.has(label)) throw new Error(`output term has duplicate label '${label}'`);
      if (!labelDim.has(label)) {
        throw new Error(`output label '${label}' does not appear in any input`);
      }
      seen.add(label);
    }
    return labels;
  })();

  const allLabels = Array.from(labelDim.keys());
  const contracted = allLabels.filter((l) => !outLabels.includes(l));
  const outShape = outLabels.map((l) => labelDim.get(l) ?? 1);
  const contractedShape = contracted.map((l) => labelDim.get(l) ?? 1);
  const outData = new Array<number>(product(outShape));

  forEachIndex(outShape, (outIdx) => {
    const env = new Map<string, number>();
    for (let i = 0; i < outLabels.length; i++) env.set(outLabels[i], outIdx[i]);

    let accum = 0;
    forEachIndex(contractedShape, (ctrIdx) => {
      for (let i = 0; i < contracted.length; i++) env.set(contracted[i], ctrIdx[i]);
      let term = 1;
      for (let opi = 0; opi < operands.length; opi++) {
        const shape = operands[opi].shape;
        const labels = operandAxisLabels[opi];
        const idx = labels.map((label, axis) => {
          const dim = shape[axis];
          const raw = env.get(label) ?? 0;
          return dim === 1 ? 0 : raw;
        });
        term *= operands[opi].item(idx);
      }
      accum += term;
    });

    outData[flatIndex(outIdx, outShape)] = accum;
  });

  return makeArray(outData, outShape, 'float64');
}

// ---------------------------------------------------------------------------
// Random module
// ---------------------------------------------------------------------------

let rngState = 0x1a2b3c4d >>> 0;
let spareGaussian: number | null = null;

function nextU32(): number {
  rngState ^= (rngState << 13) >>> 0;
  rngState ^= rngState >>> 17;
  rngState ^= (rngState << 5) >>> 0;
  return rngState >>> 0;
}

function nextUniform(): number {
  return nextU32() / 0x1_0000_0000;
}

function nextNormal(): number {
  if (spareGaussian !== null) {
    const out = spareGaussian;
    spareGaussian = null;
    return out;
  }
  const u1 = Math.max(nextUniform(), Number.MIN_VALUE);
  const u2 = nextUniform();
  const r = Math.sqrt(-2 * Math.log(u1));
  const theta = 2 * Math.PI * u2;
  spareGaussian = r * Math.sin(theta);
  return r * Math.cos(theta);
}

function parseShape(shape: number | number[] | undefined): number[] {
  if (shape === undefined) return [];
  const out = typeof shape === 'number' ? [shape] : shape.slice();
  for (const d of out) {
    if (!Number.isInteger(d) || d < 0) throw new Error(`invalid shape dimension: ${d}`);
  }
  return out;
}

function drawCategorical(prob: readonly number[]): number {
  const total = prob.reduce((a, b) => a + b, 0);
  if (!(total > 0)) throw new Error('probabilities must sum to a positive value');
  const t = nextUniform() * total;
  let acc = 0;
  for (let i = 0; i < prob.length; i++) {
    acc += prob[i];
    if (t <= acc) return i;
  }
  return prob.length - 1;
}

function validateProbabilities(prob: number[], populationLen: number): number[] {
  if (prob.length !== populationLen) {
    throw new Error(`probability vector length ${prob.length} does not match population ${populationLen}`);
  }
  for (let i = 0; i < prob.length; i++) {
    const p = prob[i];
    if (!Number.isFinite(p) || p < 0) {
      throw new Error(`probabilities must be finite and non-negative, got p[${i}]=${p}`);
    }
  }
  const total = prob.reduce((a, b) => a + b, 0);
  if (!(total > 0)) {
    throw new Error('probabilities must sum to a positive value');
  }
  return prob.slice();
}

// Marsaglia and Tsang's method for gamma variates
function gammaVariate(shape: number): number {
  if (shape < 1) {
    // Boost: gamma(shape) = gamma(shape+1) * U^(1/shape)
    const g = gammaVariate(shape + 1);
    return g * Math.pow(Math.max(nextUniform(), Number.MIN_VALUE), 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      x = nextNormal();
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = nextUniform();
    if (u < 1 - 0.0331 * (x * x) * (x * x)) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

function weightedSampleWithoutReplacement(prob: readonly number[], count: number): number[] {
  const positive = prob.reduce((acc, p) => acc + (p > 0 ? 1 : 0), 0);
  if (count > positive) {
    throw new Error('cannot take a larger sample than the number of non-zero probabilities when replace=false');
  }
  const keys = prob.map((w, idx) => {
    if (w <= 0) return { idx, key: Number.POSITIVE_INFINITY };
    const u = Math.max(nextUniform(), Number.MIN_VALUE);
    return { idx, key: -Math.log(u) / w };
  });
  keys.sort((a, b) => a.key - b.key);
  return keys.slice(0, count).map((x) => x.idx);
}

export const random = {
  seed(s: number): void {
    if (!Number.isFinite(s)) throw new Error(`seed must be finite, got ${s}`);
    rngState = (Math.trunc(s) >>> 0) || 1;
    spareGaussian = null;
  },

  rand(...shape: number[]): NdArrayLike {
    const shp = parseShape(shape.length === 0 ? [] : shape);
    const size = product(shp);
    const data = new Array<number>(size);
    for (let i = 0; i < size; i++) data[i] = nextUniform();
    return makeArray(data, shp, 'float64');
  },

  randn(...shape: number[]): NdArrayLike {
    const shp = parseShape(shape.length === 0 ? [] : shape);
    const size = product(shp);
    const data = new Array<number>(size);
    for (let i = 0; i < size; i++) data[i] = nextNormal();
    return makeArray(data, shp, 'float64');
  },

  randint(low: number, high?: number, shape?: number | number[]): NdArrayLike {
    let lo = Math.trunc(low);
    let hi = high === undefined ? lo : Math.trunc(high);
    if (high === undefined) lo = 0;
    if (!(hi > lo)) throw new Error(`randint requires high > low, got low=${lo}, high=${hi}`);
    const shp = parseShape(shape);
    const size = product(shp);
    const data = new Array<number>(size);
    const span = hi - lo;
    for (let i = 0; i < size; i++) data[i] = lo + Math.floor(nextUniform() * span);
    return makeArray(data, shp, 'int32');
  },

  choice(
    a: number | MaybeNdArray,
    size?: number | number[],
    replace = true,
    p?: number[],
  ): NdArrayLike {
    let population: number[];
    let dtype: DTypeLike | string = 'float64';

    if (typeof a === 'number') {
      if (!Number.isInteger(a) || a <= 0) throw new Error('choice(a): integer a must be > 0');
      population = new Array<number>(a);
      for (let i = 0; i < a; i++) population[i] = i;
      dtype = 'int32';
    } else if (isNdArrayLike(a)) {
      population = flatData(a);
      dtype = a.dtype;
    } else {
      population = a.slice();
    }

    const shp = parseShape(size);
    const n = product(shp.length === 0 ? [1] : shp);
    if (population.length === 0 && n > 0) {
      throw new Error('a cannot be empty unless no samples are taken');
    }
    if (!replace && n > population.length) {
      throw new Error('cannot take a larger sample than population when replace=false');
    }
    const prob = p ? validateProbabilities(p, population.length) : undefined;

    const out = new Array<number>(n);
    if (replace) {
      for (let i = 0; i < n; i++) {
        const idx = prob ? drawCategorical(prob) : Math.floor(nextUniform() * population.length);
        out[i] = population[idx];
      }
    } else {
      if (prob) {
        const picks = weightedSampleWithoutReplacement(prob, n);
        for (let i = 0; i < n; i++) out[i] = population[picks[i]];
      } else {
        const pool = population.slice();
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(nextUniform() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        for (let i = 0; i < n; i++) out[i] = pool[i];
      }
    }

    return makeArray(out, shp.length === 0 ? [] : shp, dtype);
  },

  permutation(x: number | NdArrayLike): NdArrayLike {
    let data: number[];
    if (typeof x === 'number') {
      data = Array.from({ length: x }, (_, i) => i);
    } else {
      data = flatData(x).slice();
    }
    // Fisher-Yates shuffle
    for (let i = data.length - 1; i > 0; i--) {
      const j = Math.floor(nextUniform() * (i + 1));
      [data[i], data[j]] = [data[j], data[i]];
    }
    return makeArray(data, [data.length], typeof x === 'number' ? 'int32' : 'float64');
  },

  normal(loc = 0, scale = 1, shape?: number | number[]): NdArrayLike {
    const shp = parseShape(shape);
    const size = product(shp.length === 0 ? [1] : shp);
    const data = new Array<number>(size);
    for (let i = 0; i < size; i++) data[i] = loc + scale * nextNormal();
    return makeArray(data, shp.length === 0 ? [] : shp, 'float64');
  },

  uniform(low = 0, high = 1, shape?: number | number[]): NdArrayLike {
    const shp = parseShape(shape);
    const size = product(shp.length === 0 ? [1] : shp);
    const data = new Array<number>(size);
    for (let i = 0; i < size; i++) data[i] = low + (high - low) * nextUniform();
    return makeArray(data, shp.length === 0 ? [] : shp, 'float64');
  },

  binomial(n: number, p: number, shape?: number | number[]): NdArrayLike {
    const shp = parseShape(shape);
    const size = product(shp.length === 0 ? [1] : shp);
    const data = new Array<number>(size);
    for (let s = 0; s < size; s++) {
      let successes = 0;
      for (let t = 0; t < n; t++) {
        if (nextUniform() < p) successes++;
      }
      data[s] = successes;
    }
    return makeArray(data, shp.length === 0 ? [] : shp, 'int32');
  },

  poisson(lam = 1, shape?: number | number[]): NdArrayLike {
    const shp = parseShape(shape);
    const size = product(shp.length === 0 ? [1] : shp);
    const data = new Array<number>(size);
    const L = Math.exp(-lam);
    for (let s = 0; s < size; s++) {
      let k = 0;
      let pVal = 1;
      do {
        k++;
        pVal *= nextUniform();
      } while (pVal > L);
      data[s] = k - 1;
    }
    return makeArray(data, shp.length === 0 ? [] : shp, 'int32');
  },

  beta(a: number, b: number, shape?: number | number[]): NdArrayLike {
    const shp = parseShape(shape);
    const size = product(shp.length === 0 ? [1] : shp);
    const data = new Array<number>(size);
    // Simple gamma-based approach
    for (let s = 0; s < size; s++) {
      const x = gammaVariate(a);
      const y = gammaVariate(b);
      data[s] = x / (x + y);
    }
    return makeArray(data, shp.length === 0 ? [] : shp, 'float64');
  },

  gamma(shapePar: number, scale = 1, shape?: number | number[]): NdArrayLike {
    const shp = parseShape(shape);
    const size = product(shp.length === 0 ? [1] : shp);
    const data = new Array<number>(size);
    for (let s = 0; s < size; s++) {
      data[s] = gammaVariate(shapePar) * scale;
    }
    return makeArray(data, shp.length === 0 ? [] : shp, 'float64');
  },

  shuffle(a: NdArrayLike): void {
    if (a.ndim === 0) throw new Error('random.shuffle requires an array with at least 1 dimension');
    const n = a.shape[0];
    if (a.ndim === 1) {
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(nextUniform() * (i + 1));
        if (i === j) continue;
        const vi = a.item([i]);
        const vj = a.item([j]);
        a.setItemScalar([i], vj);
        a.setItemScalar([j], vi);
      }
      return;
    }

    // NumPy semantics: shuffle along the first axis, preserving sub-array contents.
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(nextUniform() * (i + 1));
      if (i === j) continue;
      const vi = a.getItem(`${i}, ...`).copy();
      const vj = a.getItem(`${j}, ...`).copy();
      a.setSliceArray(`${i}, ...`, vj);
      a.setSliceArray(`${j}, ...`, vi);
    }
  },
};

// ---------------------------------------------------------------------------
// FFT (minimal API surface)
// ---------------------------------------------------------------------------

export type ComplexArray = {
  real: NdArrayLike;
  imag: NdArrayLike;
};

function isComplexArray(value: unknown): value is ComplexArray {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<ComplexArray>;
  return !!candidate.real && !!candidate.imag
    && isNdArrayLike(candidate.real)
    && isNdArrayLike(candidate.imag);
}

function dft1d(
  realIn: readonly number[],
  imagIn: readonly number[],
  inverse: boolean,
): { real: number[]; imag: number[] } {
  const n = realIn.length;
  const outR = new Array<number>(n).fill(0);
  const outI = new Array<number>(n).fill(0);
  const sign = inverse ? 1 : -1;
  const scale = inverse ? 1 / n : 1;

  for (let k = 0; k < n; k++) {
    let sumR = 0;
    let sumI = 0;
    for (let t = 0; t < n; t++) {
      const angle = sign * 2 * Math.PI * k * t / n;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      const xr = realIn[t];
      const xi = imagIn[t];
      sumR += xr * c - xi * s;
      sumI += xr * s + xi * c;
    }
    outR[k] = sumR * scale;
    outI[k] = sumI * scale;
  }
  return { real: outR, imag: outI };
}

function asComplexInput(a: NdArrayLike | ComplexArray): {
  shape: number[];
  real: number[];
  imag: number[];
} {
  if (isComplexArray(a)) {
    if (a.real.shape.length !== a.imag.shape.length) {
      throw new Error('complex input real/imag shape rank mismatch');
    }
    for (let i = 0; i < a.real.shape.length; i++) {
      if (a.real.shape[i] !== a.imag.shape[i]) {
        throw new Error('complex input real/imag shapes must match');
      }
    }
    return {
      shape: Array.from(a.real.shape),
      real: flatData(a.real),
      imag: flatData(a.imag),
    };
  }
  const shape = Array.from(a.shape);
  const real = flatData(a);
  return {
    shape,
    real,
    imag: new Array<number>(real.length).fill(0),
  };
}

function fftLastAxis(
  input: NdArrayLike | ComplexArray,
  inverse: boolean,
  outLen?: number,
): ComplexArray {
  const { shape, real, imag } = asComplexInput(input);
  if (shape.length === 0) {
    return {
      real: makeArray(real, [], 'float64'),
      // n=1 DFT is identity for both forward and inverse transforms.
      imag: makeArray(imag, [], 'float64'),
    };
  }

  const n = shape[shape.length - 1];
  if (n <= 0) throw new Error('fft length along the last axis must be > 0');
  const outer = product(shape.slice(0, -1));
  const outAxis = outLen ?? n;
  const outShape = shape.slice(0, -1).concat([outAxis]);
  const outR = new Array<number>(outer * outAxis);
  const outI = new Array<number>(outer * outAxis);

  for (let outerIdx = 0; outerIdx < outer; outerIdx++) {
    const offset = outerIdx * n;
    const rowR = real.slice(offset, offset + n);
    const rowI = imag.slice(offset, offset + n);
    const transformed = dft1d(rowR, rowI, inverse);
    for (let k = 0; k < outAxis; k++) {
      outR[outerIdx * outAxis + k] = transformed.real[k];
      outI[outerIdx * outAxis + k] = transformed.imag[k];
    }
  }

  return {
    real: makeArray(outR, outShape, 'float64'),
    imag: makeArray(outI, outShape, 'float64'),
  };
}

export function fft(a: NdArrayLike | ComplexArray): ComplexArray {
  return fftLastAxis(a, false);
}

export function ifft(a: NdArrayLike | ComplexArray): ComplexArray {
  return fftLastAxis(a, true);
}

export function rfft(a: NdArrayLike): ComplexArray {
  const shape = Array.from(a.shape);
  const n = shape.length === 0 ? 1 : shape[shape.length - 1];
  if (n <= 0) throw new Error('rfft length along the last axis must be > 0');
  return fftLastAxis(a, false, Math.floor(n / 2) + 1);
}

export function fft2(a: NdArrayLike | ComplexArray): ComplexArray {
  const { shape, real, imag } = asComplexInput(a);
  if (shape.length < 2) {
    throw new Error(`fft2 expects an array with at least 2 dimensions, got ${shape.length}-D`);
  }
  const rows = shape[shape.length - 2];
  const cols = shape[shape.length - 1];
  if (rows <= 0 || cols <= 0) {
    throw new Error('fft2 lengths along the last two axes must be > 0');
  }

  const batch = product(shape.slice(0, -2));
  const planeSize = rows * cols;
  const tmpR = new Array<number>(real.length);
  const tmpI = new Array<number>(imag.length);
  const outR = new Array<number>(real.length);
  const outI = new Array<number>(imag.length);

  for (let b = 0; b < batch; b++) {
    const base = b * planeSize;

    for (let r = 0; r < rows; r++) {
      const rowStart = base + r * cols;
      const rowR = real.slice(rowStart, rowStart + cols);
      const rowI = imag.slice(rowStart, rowStart + cols);
      const t = dft1d(rowR, rowI, false);
      for (let c = 0; c < cols; c++) {
        tmpR[rowStart + c] = t.real[c];
        tmpI[rowStart + c] = t.imag[c];
      }
    }

    for (let c = 0; c < cols; c++) {
      const colR = new Array<number>(rows);
      const colI = new Array<number>(rows);
      for (let r = 0; r < rows; r++) {
        const idx = base + r * cols + c;
        colR[r] = tmpR[idx];
        colI[r] = tmpI[idx];
      }
      const t = dft1d(colR, colI, false);
      for (let r = 0; r < rows; r++) {
        const idx = base + r * cols + c;
        outR[idx] = t.real[r];
        outI[idx] = t.imag[r];
      }
    }
  }

  return {
    real: makeArray(outR, shape, 'float64'),
    imag: makeArray(outI, shape, 'float64'),
  };
}

export function irfft(a: NdArrayLike | ComplexArray, n?: number): NdArrayLike {
  const { shape, real, imag } = asComplexInput(a);
  const inputLen = shape.length === 0 ? 1 : shape[shape.length - 1];
  const outLen = n ?? (inputLen - 1) * 2;
  const outer = shape.length <= 1 ? 1 : product(shape.slice(0, -1));
  const outShape = shape.length <= 1 ? [outLen] : [...shape.slice(0, -1), outLen];
  const outR = new Array<number>(outer * outLen);

  for (let outerIdx = 0; outerIdx < outer; outerIdx++) {
    const offset = outerIdx * inputLen;
    // Reconstruct full-length complex spectrum via Hermitian symmetry
    const fullR = new Array<number>(outLen);
    const fullI = new Array<number>(outLen);
    for (let k = 0; k < outLen; k++) {
      if (k < inputLen) {
        fullR[k] = real[offset + k];
        fullI[k] = imag[offset + k];
      } else {
        // Hermitian: X[k] = conj(X[N-k])
        const mirror = outLen - k;
        fullR[k] = real[offset + mirror];
        fullI[k] = -imag[offset + mirror];
      }
    }
    const inv = dft1d(fullR, fullI, true);
    for (let k = 0; k < outLen; k++) {
      outR[outerIdx * outLen + k] = inv.real[k];
    }
  }

  return makeArray(outR, outShape, 'float64');
}

export function ifft2(a: NdArrayLike | ComplexArray): ComplexArray {
  const { shape, real, imag } = asComplexInput(a);
  if (shape.length < 2) {
    throw new Error(`ifft2 expects an array with at least 2 dimensions, got ${shape.length}-D`);
  }
  const rows = shape[shape.length - 2];
  const cols = shape[shape.length - 1];
  if (rows <= 0 || cols <= 0) {
    throw new Error('ifft2 lengths along the last two axes must be > 0');
  }

  const batch = product(shape.slice(0, -2));
  const planeSize = rows * cols;
  const tmpR = new Array<number>(real.length);
  const tmpI = new Array<number>(imag.length);
  const outR = new Array<number>(real.length);
  const outI = new Array<number>(imag.length);

  for (let b = 0; b < batch; b++) {
    const base = b * planeSize;
    // Inverse FFT along rows
    for (let r = 0; r < rows; r++) {
      const rowStart = base + r * cols;
      const rowR = real.slice(rowStart, rowStart + cols);
      const rowI = imag.slice(rowStart, rowStart + cols);
      const t = dft1d(rowR, rowI, true);
      for (let c = 0; c < cols; c++) {
        tmpR[rowStart + c] = t.real[c];
        tmpI[rowStart + c] = t.imag[c];
      }
    }
    // Inverse FFT along columns
    for (let c = 0; c < cols; c++) {
      const colR = new Array<number>(rows);
      const colI = new Array<number>(rows);
      for (let r = 0; r < rows; r++) {
        const idx = base + r * cols + c;
        colR[r] = tmpR[idx];
        colI[r] = tmpI[idx];
      }
      const t = dft1d(colR, colI, true);
      for (let r = 0; r < rows; r++) {
        const idx = base + r * cols + c;
        outR[idx] = t.real[r];
        outI[idx] = t.imag[r];
      }
    }
  }

  return {
    real: makeArray(outR, shape, 'float64'),
    imag: makeArray(outI, shape, 'float64'),
  };
}

// ---------------------------------------------------------------------------
// I/O (save/load baseline)
// ---------------------------------------------------------------------------

type SavePayloadV1 = {
  format: 'ndarx.save.v1';
  shape: number[];
  dtype: string;
  data: Array<number | 'NaN' | 'Infinity' | '-Infinity'>;
};

function encodeNumberForSave(value: number): number | 'NaN' | 'Infinity' | '-Infinity' {
  if (Number.isNaN(value)) return 'NaN';
  if (value === Number.POSITIVE_INFINITY) return 'Infinity';
  if (value === Number.NEGATIVE_INFINITY) return '-Infinity';
  return value;
}

function decodeNumberFromLoad(value: unknown, index: number): number {
  if (typeof value === 'number') return value;
  if (value === 'NaN') return Number.NaN;
  if (value === 'Infinity') return Number.POSITIVE_INFINITY;
  if (value === '-Infinity') return Number.NEGATIVE_INFINITY;
  throw new Error(
    `load() file is malformed: data[${index}] must be a number or one of "NaN", "Infinity", "-Infinity"`,
  );
}

export function save(path: string, a: NdArrayLike): void {
  const payload: SavePayloadV1 = {
    format: 'ndarx.save.v1',
    shape: Array.from(a.shape),
    dtype: String(a.dtype),
    data: flatData(a).map(encodeNumberForSave),
  };
  writeFileSync(path, JSON.stringify(payload));
}

export function load(path: string): NdArrayLike {
  const raw = readFileSync(path, 'utf8');
  const parsed = JSON.parse(raw) as Partial<SavePayloadV1>;
  if (parsed.format !== 'ndarx.save.v1') {
    throw new Error('load() expected ndarx.save.v1 file');
  }
  if (!Array.isArray(parsed.shape) || !Array.isArray(parsed.data) || typeof parsed.dtype !== 'string') {
    throw new Error('load() file is malformed');
  }
  if (!parsed.shape.every((d) => Number.isInteger(d) && d >= 0)) {
    throw new Error('load() file is malformed: shape must be an array of non-negative integers');
  }
  const expectedSize = parsed.shape.length === 0 ? 1 : parsed.shape.reduce((a, b) => a * b, 1);
  if (parsed.data.length !== expectedSize) {
    throw new Error(
      `load() file is malformed: data length ${parsed.data.length} does not match shape [${parsed.shape}] (expected ${expectedSize} elements)`,
    );
  }
  const decodedData = parsed.data.map((value, i) => decodeNumberFromLoad(value, i));
  return makeArray(decodedData, parsed.shape, parsed.dtype);
}
