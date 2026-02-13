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

export const linalg = {
  ...baseLinalg,
  eig,
  lu,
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
