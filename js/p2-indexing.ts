/**
 * Experimental indexing and axis-manipulation helpers.
 *
 * This module owns the indexing domain; p2-core re-exports it as a compatibility
 * barrel for existing deep imports.
 */

import { promote } from './ndarray-lite.js';
import type { NdArrayLike } from './p2-internal.js';
import {
  asNdArray,
  canCast,
  checkedIntegerSum,
  checkedNonnegativeIntegerSum,
  cStrides,
  computeBroadcastShape,
  flatData,
  flatIndex,
  makeArray,
  normalizeAxis,
  normalizeInsertAxis,
  parseInteger,
  product,
  unflattenIndex,
  transposeWithAxes,
} from './p2-internal.js';
import {
  checkedJsNumberStagingSize,
  checkedShapeProduct,
  validateShapeVector,
} from './allocation-guards.js';
import {
  kernelRavelMultiIndex as nativeKernelRavelMultiIndex,
  kernelUnravelIndex as nativeKernelUnravelIndex,
} from './loader.js';

function normalizeIndexMode(mode: 'raise' | 'wrap' | 'clip' | undefined): 'raise' | 'wrap' | 'clip' {
  const normalized = mode ?? 'raise';
  if (normalized !== 'raise' && normalized !== 'wrap' && normalized !== 'clip') {
    throw new Error(`mode must be 'raise', 'wrap', or 'clip', got '${String(normalized)}'`);
  }
  return normalized;
}

function normalizeIndexOrder(order: 'C' | 'F'): 'C' | 'F' {
  if (order !== 'C' && order !== 'F') {
    throw new Error(`order must be 'C' or 'F', got '${String(order)}'`);
  }
  return order;
}

export function transpose(a: NdArrayLike, axes?: number[]): NdArrayLike {
  const active = promote(a);
  if (axes === undefined) {
    return transposeWithAxes(active, Array.from({ length: active.ndim }, (_, i) => active.ndim - 1 - i));
  }
  return transposeWithAxes(active, axes);
}

export function permute_dims(a: NdArrayLike, axes?: number[]): NdArrayLike {
  return transpose(a, axes);
}

export function rollaxis(a: NdArrayLike, axis: number, start = 0): NdArrayLike {
  const ndim = a.ndim;
  const ax = normalizeAxis(axis, ndim);
  let dst = start;
  if (dst < 0) dst += ndim;
  if (dst < 0 || dst > ndim) throw new Error(`start ${start} is out of bounds for array of dimension ${ndim}`);
  if (dst > ax) dst -= 1;
  return moveaxis(a, ax, dst);
}

export function matrix_transpose(a: NdArrayLike): NdArrayLike {
  if (a.ndim < 2) throw new Error(`matrix_transpose requires array with ndim >= 2, got ${a.ndim}`);
  return swapaxes(a, a.ndim - 1, a.ndim - 2);
}

export function ravel(a: NdArrayLike): NdArrayLike {
  const active = promote(a);
  return active.reshape([active.size]);
}

export function squeeze(a: NdArrayLike, axis?: number | number[]): NdArrayLike {
  const active = promote(a);
  const shape = Array.from(active.shape);
  const ndim = shape.length;

  if (axis === undefined) {
    return active.reshape(shape.filter((d) => d !== 1));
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
  return active.reshape(keep);
}

export function expandDims(a: NdArrayLike, axis: number | number[]): NdArrayLike {
  const active = promote(a);
  const srcShape = Array.from(active.shape);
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
  return active.reshape(outShape);
}

export function swapaxes(a: NdArrayLike, axis1: number, axis2: number): NdArrayLike {
  const active = promote(a);
  const ndim = active.shape.length;
  const ax1 = normalizeAxis(axis1, ndim);
  const ax2 = normalizeAxis(axis2, ndim);
  if (typeof active.swapAxes === 'function') {
    return active.swapAxes(ax1, ax2);
  }
  const axes = Array.from({ length: ndim }, (_, i) => i);
  [axes[ax1], axes[ax2]] = [axes[ax2], axes[ax1]];
  return transposeWithAxes(active, axes);
}

export function moveaxis(
  a: NdArrayLike,
  source: number | number[],
  destination: number | number[],
): NdArrayLike {
  const active = promote(a);
  const ndim = active.shape.length;
  const src = (Array.isArray(source) ? source : [source]).map((x) => normalizeAxis(x, ndim));
  const dst = (Array.isArray(destination) ? destination : [destination]).map((x) => normalizeAxis(x, ndim));
  if (src.length !== dst.length) {
    throw new Error('source and destination must have the same number of axes');
  }
  if (new Set(src).size !== src.length) {
    throw new Error('source axes must be unique');
  }
  if (new Set(dst).size !== dst.length) {
    throw new Error('destination axes must be unique');
  }
  if (typeof active.moveAxis === 'function') {
    return active.moveAxis(src, dst);
  }
  const remaining = Array.from({ length: ndim }, (_, i) => i).filter((ax) => !src.includes(ax));
  const pairs = src.map((ax, i) => ({ ax, dst: dst[i] })).sort((a0, b0) => a0.dst - b0.dst);
  for (const pair of pairs) remaining.splice(pair.dst, 0, pair.ax);
  return transposeWithAxes(active, remaining);
}

export function broadcastTo(a: NdArrayLike, shape: number[]): NdArrayLike {
  const active = promote(a);
  const srcShape = Array.from(active.shape);
  const outShape = shape.slice();
  validateShapeVector(outShape, 'broadcastTo shape');
  if (outShape.length < srcShape.length) {
    throw new Error(`cannot broadcast shape [${srcShape}] to [${outShape}]`);
  }
  const alignedSrc = new Array<number>(outShape.length - srcShape.length).fill(1).concat(srcShape);
  for (let i = 0; i < outShape.length; i++) {
    if (alignedSrc[i] !== outShape[i] && alignedSrc[i] !== 1) {
      throw new Error(`cannot broadcast shape [${srcShape}] to [${outShape}]`);
    }
  }
  if (typeof active.broadcastTo === 'function') {
    return active.broadcastTo(outShape);
  }

  const outSize = product(outShape);
  const src = flatData(active);
  const out = new Array<number>(outSize);
  for (let flat = 0; flat < outSize; flat++) {
    const outIdx = unflattenIndex(flat, outShape);
    const inIdx = outIdx.map((v, i) => (alignedSrc[i] === 1 ? 0 : v));
    out[flat] = src[flatIndex(inIdx, alignedSrc)] ?? 0;
  }
  return makeArray(out, outShape, active.dtype);
}

export function broadcastArrays(...arrays: NdArrayLike[]): NdArrayLike[] {
  if (arrays.length === 0) return [];
  let shape = Array.from(arrays[0].shape);
  for (let i = 1; i < arrays.length; i++) {
    shape = computeBroadcastShape(shape, arrays[i].shape);
  }
  return arrays.map((a) => broadcastTo(a, shape));
}

export function copyto(
  dst: NdArrayLike,
  src: unknown,
  opts: { casting?: 'no' | 'equiv' | 'safe' | 'same_kind' | 'unsafe'; where?: unknown } = {},
): void {
  const srcArr = asNdArray(src);
  const whereOpt = opts.where;
  const whereArr = whereOpt === undefined
    ? makeArray([1], [], 'bool')
    : asNdArray(whereOpt, 'bool');

  const outShape = computeBroadcastShape(
    computeBroadcastShape(Array.from(dst.shape), Array.from(srcArr.shape)),
    Array.from(whereArr.shape),
  );
  const dstShape = Array.from(dst.shape);
  const dstMatches = outShape.length === dstShape.length && outShape.every((v, i) => v === dstShape[i]);
  if (!dstMatches) {
    throw new Error(`copyto destination shape [${dstShape}] is not broadcast-compatible with source/where shape [${outShape}]`);
  }

  const casting = opts.casting ?? 'same_kind';
  if (!canCast(String(srcArr.dtype), String(dst.dtype), casting)) {
    throw new Error(`Cannot cast from ${String(srcArr.dtype)} to ${String(dst.dtype)} according to casting rule '${casting}'`);
  }

  const bSrc = broadcastTo(srcArr, dstShape);
  const bWhere = broadcastTo(whereArr, dstShape);
  const srcData = flatData(bSrc);
  const whereData = flatData(bWhere);
  const size = product(dstShape);
  for (let flat = 0; flat < size; flat++) {
    if (whereData[flat] !== 0) {
      dst.setItemScalar(unflattenIndex(flat, dstShape), srcData[flat]);
    }
  }
}

export function flip(a: NdArrayLike, axis?: number | number[]): NdArrayLike {
  const shape = Array.from(a.shape);
  const ndim = shape.length;
  const axes = axis === undefined
    ? Array.from({ length: ndim }, (_, i) => i)
    : (Array.isArray(axis) ? axis : [axis]).map((ax) => normalizeAxis(ax, ndim));
  if (new Set(axes).size !== axes.length) {
    throw new Error('flip axis entries must be unique');
  }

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
  const active = promote(a);
  if (active.ndim < 2) throw new Error('rot90 requires array of at least 2 dimensions');
  const ndim = active.ndim;
  const ax0 = normalizeAxis(axes[0], ndim);
  const ax1 = normalizeAxis(axes[1], ndim);
  if (ax0 === ax1) throw new Error('rot90 axes must be different');

  const kk = ((parseInteger(k, 'k') % 4) + 4) % 4;
  if (kk === 0) return active.copy();

  if (kk === 1) {
    return flip(swapaxes(active, ax0, ax1), ax0);
  }
  if (kk === 2) {
    return flip(flip(active, ax0), ax1);
  }
  return flip(swapaxes(active, ax0, ax1), ax1);
}

export function roll(a: NdArrayLike, shift: number | number[], axis?: number | number[]): NdArrayLike {
  const shape = Array.from(a.shape);
  const src = flatData(a);

  if (axis === undefined) {
    const size = src.length;
    if (size === 0) return makeArray([], [0], a.dtype);
    const shiftValues = Array.isArray(shift) ? shift : [shift];
    const s = checkedIntegerSum(shiftValues, 'shift');
    const mod = ((s % size) + size) % size;
    const out = new Array<number>(size);
    for (let i = 0; i < size; i++) {
      out[(i + mod) % size] = src[i];
    }
    return makeArray(out, shape, a.dtype);
  }

  const axes = Array.isArray(axis) ? axis.map((x) => normalizeAxis(x, a.ndim)) : [normalizeAxis(axis, a.ndim)];
  const shifts = Array.isArray(shift) ? shift.slice() : new Array<number>(axes.length).fill(shift);
  if (shifts.length !== axes.length) throw new Error('shift and axis must have the same size');
  for (let i = 0; i < shifts.length; i++) parseInteger(shifts[i], `shift[${i}]`);

  const outSize = product(shape);
  const out = new Array<number>(outSize);
  for (let flat = 0; flat < outSize; flat++) {
    const outIdx = unflattenIndex(flat, shape);
    const srcIdx = outIdx.slice();
    for (let i = 0; i < axes.length; i++) {
      const ax = axes[i];
      const dim = shape[ax];
      if (dim === 0) continue;
      const s = ((shifts[i] % dim) + dim) % dim;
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

export function take(
  a: NdArrayLike,
  indices: number[] | NdArrayLike,
  axis = 0,
): NdArrayLike {
  const idx = Array.isArray(indices) ? indices : flatData(indices).map((v) => Math.trunc(v));
  return a.take(idx, axis);
}

export function nonzero(a: NdArrayLike): NdArrayLike[] {
  const shape = Array.from(a.shape);
  const src = flatData(a);
  const coords = shape.map(() => [] as number[]);
  for (let flat = 0; flat < src.length; flat++) {
    if (src[flat] === 0) continue;
    const idx = unflattenIndex(flat, shape);
    for (let d = 0; d < shape.length; d++) coords[d].push(idx[d]);
  }
  return coords.map((c) => makeArray(c, [c.length], 'int32'));
}

export function argwhere(a: NdArrayLike): NdArrayLike {
  const nz = nonzero(a);
  if (nz.length === 0) return makeArray([], [0, 0], 'int32');
  const rows = nz[0].shape[0];
  const cols = nz.length;
  const out = new Array<number>(rows * cols);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) out[r * cols + c] = nz[c].item([r]);
  }
  return makeArray(out, [rows, cols], 'int32');
}

export function flatnonzero(a: NdArrayLike): NdArrayLike {
  const src = flatData(a);
  const out: number[] = [];
  for (let i = 0; i < src.length; i++) if (src[i] !== 0) out.push(i);
  return makeArray(out, [out.length], 'int32');
}

export function extract(condition: NdArrayLike, a: NdArrayLike): NdArrayLike {
  const cond = flatData(ravel(condition));
  const src = flatData(ravel(a));
  if (cond.length !== src.length) {
    throw new Error(`condition size ${cond.length} does not match input size ${src.length}`);
  }
  const out: number[] = [];
  for (let i = 0; i < cond.length; i++) if (cond[i] !== 0) out.push(src[i]);
  return makeArray(out, [out.length], a.dtype);
}

export function compress(
  condition: NdArrayLike | number[] | boolean[],
  a: NdArrayLike,
  axis?: number,
): NdArrayLike {
  const cond = Array.isArray(condition)
    ? condition.map((v) => (typeof v === 'boolean' ? (v ? 1 : 0) : Number(v)))
    : flatData(condition);
  if (axis === undefined) {
    return extract(makeArray(cond, [cond.length], 'bool'), ravel(a));
  }
  const ax = normalizeAxis(axis, a.ndim);
  const dim = a.shape[ax];
  if (cond.length > dim) throw new Error(`condition length ${cond.length} exceeds axis length ${dim}`);
  const picks: number[] = [];
  for (let i = 0; i < cond.length; i++) if (cond[i] !== 0) picks.push(i);
  return a.take(picks, ax);
}

function normalizeRavelIndex(v: number, dim: number, mode: 'raise' | 'wrap' | 'clip'): number {
  if (mode === 'wrap') return ((v % dim) + dim) % dim;
  if (mode === 'clip') return Math.max(0, Math.min(dim - 1, v));
  if (v < 0 || v >= dim) throw new Error(`invalid entry in coordinates array (${v})`);
  return v;
}

export function ravel_multi_index(
  multi_index: Array<NdArrayLike | number[]>,
  dims: number[],
  mode: 'raise' | 'wrap' | 'clip' = 'raise',
  order: 'C' | 'F' = 'C',
): NdArrayLike {
  const normalizedDims = validateShapeVector(dims, 'dims');
  if (normalizedDims.some((dimension) => dimension === 0)) {
    throw new Error('dims entries must be positive for ravel_multi_index');
  }
  checkedShapeProduct(normalizedDims, 'ravel_multi_index dimensions');
  const normalizedMode = normalizeIndexMode(mode);
  const normalizedOrder = normalizeIndexOrder(order);
  const coords = multi_index.map((idx) => (Array.isArray(idx) ? idx.slice() : flatData(idx)));
  for (let d = 0; d < coords.length; d++) {
    for (let i = 0; i < coords[d].length; i++) parseInteger(coords[d][i], `coordinates[${d}][${i}]`);
  }
  if (multi_index.length !== normalizedDims.length) {
    throw new Error('parameter multi_index must provide one index array per dimension');
  }
  const n = coords[0]?.length ?? 0;
  for (let i = 0; i < coords.length; i++) {
    if (coords[i].length !== n) throw new Error('all coordinate arrays must have the same length');
  }
  if (typeof nativeKernelRavelMultiIndex === 'function') {
    return nativeKernelRavelMultiIndex(coords, normalizedDims, normalizedMode, normalizedOrder) as NdArrayLike;
  }
  const strides = normalizedOrder === 'C'
    ? cStrides(normalizedDims)
    : normalizedDims.map((_, i) => (i === 0 ? 1 : checkedShapeProduct(normalizedDims.slice(0, i), 'ravel_multi_index F strides')));
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let flat = 0;
    for (let d = 0; d < normalizedDims.length; d++) {
      const dim = normalizedDims[d];
      const coord = normalizeRavelIndex(coords[d][i], dim, normalizedMode);
      flat += coord * strides[d];
    }
    out[i] = flat;
  }
  return makeArray(out, [out.length], 'int32');
}

export function unravel_index(
  indices: NdArrayLike | number[] | number,
  dims: number[],
  order: 'C' | 'F' = 'C',
): NdArrayLike[] {
  const normalizedDims = validateShapeVector(dims, 'dims');
  const normalizedOrder = normalizeIndexOrder(order);
  const idxs = typeof indices === 'number'
    ? [indices]
    : Array.isArray(indices) ? indices.slice() : flatData(indices);
  for (let i = 0; i < idxs.length; i++) parseInteger(idxs[i], `indices[${i}]`);
  if (typeof nativeKernelUnravelIndex === 'function') {
    return nativeKernelUnravelIndex(idxs, normalizedDims, normalizedOrder) as NdArrayLike[];
  }
  const total = checkedShapeProduct(normalizedDims, 'unravel_index dimensions');
  checkedJsNumberStagingSize([normalizedDims.length, idxs.length], 'unravel_index output');
  const coords = normalizedDims.map(() => new Array<number>(idxs.length).fill(0));
  for (let i = 0; i < idxs.length; i++) {
    let v = idxs[i];
    if (v < 0 || v >= total) throw new Error(`index ${v} is out of bounds for array with size ${total}`);
    if (normalizedOrder === 'C') {
      for (let d = normalizedDims.length - 1; d >= 0; d--) {
        coords[d][i] = v % normalizedDims[d];
        v = Math.floor(v / normalizedDims[d]);
      }
    } else {
      for (let d = 0; d < normalizedDims.length; d++) {
        coords[d][i] = v % normalizedDims[d];
        v = Math.floor(v / normalizedDims[d]);
      }
    }
  }
  return coords.map((c) => makeArray(c, [c.length], 'int32'));
}

export function diag_indices(n: number, ndim = 2): NdArrayLike[] {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`n must be a non-negative integer, got ${n}`);
  if (!Number.isSafeInteger(ndim) || ndim < 1) throw new Error(`ndim must be a positive integer, got ${ndim}`);
  const resultElements = checkedShapeProduct([n, ndim], 'diag_indices result arrays');
  checkedNonnegativeIntegerSum(
    [n, ndim, resultElements],
    'diag_indices aggregate output',
  );
  const idx = Array.from({ length: n }, (_, i) => i);
  return Array.from({ length: ndim }, () => makeArray(idx, [n], 'int32'));
}

export function diag_indices_from(arr: NdArrayLike): NdArrayLike[] {
  if (arr.ndim < 2) throw new Error('diag_indices_from requires array with ndim >= 2');
  const first = arr.shape[0];
  for (let i = 1; i < arr.ndim; i++) {
    if (arr.shape[i] !== first) throw new Error('All dimensions of input must be of equal length');
  }
  return diag_indices(first, arr.ndim);
}

function triangleIndices(
  n: number,
  m: number,
  k: number,
  upper: boolean,
): NdArrayLike[] {
  if (!Number.isSafeInteger(n) || n < 0 || !Number.isSafeInteger(m) || m < 0) {
    throw new Error('triangle index dimensions must be non-negative safe integers');
  }
  parseInteger(k, 'k');
  checkedJsNumberStagingSize([n, m], 'triangle indices traversal');
  const rows: number[] = [];
  const cols: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const keep = upper ? (j - i >= k) : (j - i <= k);
      if (keep) {
        rows.push(i);
        cols.push(j);
      }
    }
  }
  return [makeArray(rows, [rows.length], 'int32'), makeArray(cols, [cols.length], 'int32')];
}

export function tril_indices(n: number, k = 0, m?: number): NdArrayLike[] {
  const cols = m ?? n;
  return triangleIndices(n, cols, k, false);
}

export function tril_indices_from(arr: NdArrayLike, k = 0): NdArrayLike[] {
  if (arr.ndim !== 2) throw new Error('tril_indices_from requires a 2-D array');
  return tril_indices(arr.shape[0], k, arr.shape[1]);
}

export function triu_indices(n: number, k = 0, m?: number): NdArrayLike[] {
  const cols = m ?? n;
  return triangleIndices(n, cols, k, true);
}

export function triu_indices_from(arr: NdArrayLike, k = 0): NdArrayLike[] {
  if (arr.ndim !== 2) throw new Error('triu_indices_from requires a 2-D array');
  return triu_indices(arr.shape[0], k, arr.shape[1]);
}
