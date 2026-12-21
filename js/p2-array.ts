/**
 * Experimental construction and grid helpers.
 *
 * This module owns the construction-oriented slice of the experimental API;
 * p2-core re-exports it as a compatibility barrel for existing deep imports.
 */

import type { DTypeLike } from './dtypes.js';
import { checkedJsNumberStagingSize, checkedShapeProduct } from './allocation-guards.js';
import type { NdArrayLike } from './p2-internal.js';
import {
  asNdArray,
  flatData,
  makeArray,
  transposeWithAxes,
  unflattenIndex,
} from './p2-internal.js';
import { ravel } from './p2-indexing.js';

function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) throw new Error(`${name} must be finite, got ${value}`);
}

export function asarray(a: unknown, dtype?: DTypeLike | string): NdArrayLike {
  return asNdArray(a, dtype);
}

export function asanyarray(a: unknown, dtype?: DTypeLike | string): NdArrayLike {
  return asNdArray(a, dtype);
}

export function asarray_chkfinite(a: unknown, dtype?: DTypeLike | string): NdArrayLike {
  const arr = asNdArray(a, dtype);
  const data = flatData(arr);
  for (let i = 0; i < data.length; i++) {
    if (!Number.isFinite(data[i])) {
      throw new Error('array must not contain infs or NaNs');
    }
  }
  return arr;
}

export function ascontiguousarray(a: unknown, dtype?: DTypeLike | string): NdArrayLike {
  const arr = asNdArray(a, dtype);
  return arr.isCContiguous ? arr : arr.copy();
}

export function asfortranarray(a: unknown, dtype?: DTypeLike | string): NdArrayLike {
  const arr = asNdArray(a, dtype);
  if (arr.ndim <= 1) return arr;
  if (arr.isFContiguous) return arr;
  const axes = Array.from({ length: arr.ndim }, (_, i) => arr.ndim - 1 - i);
  return transposeWithAxes(transposeWithAxes(arr, axes).copy(), axes);
}

export function requireArray(
  a: unknown,
  opts: { dtype?: DTypeLike | string; requirements?: Array<'C' | 'F'> } = {},
): NdArrayLike {
  const req = new Set(opts.requirements ?? []);
  if (req.has('F')) return asfortranarray(a, opts.dtype);
  return ascontiguousarray(a, opts.dtype);
}

function atleastNd(inputs: unknown[], ndim: number): NdArrayLike[] {
  return inputs.map((value) => {
    const arr = asNdArray(value);
    if (arr.ndim >= ndim) return arr;
    if (ndim === 1) return arr.reshape([1]);
    if (ndim === 2) {
      if (arr.ndim === 0) return arr.reshape([1, 1]);
      if (arr.ndim === 1) return arr.reshape([1, arr.shape[0]]);
      return arr;
    }
    // ndim === 3
    if (arr.ndim === 0) return arr.reshape([1, 1, 1]);
    if (arr.ndim === 1) return arr.reshape([1, arr.shape[0], 1]);
    if (arr.ndim === 2) return arr.reshape([arr.shape[0], arr.shape[1], 1]);
    return arr;
  });
}

export function atleast_1d(...arys: unknown[]): NdArrayLike | NdArrayLike[] {
  const out = atleastNd(arys, 1);
  return out.length === 1 ? out[0] : out;
}

export function atleast_2d(...arys: unknown[]): NdArrayLike | NdArrayLike[] {
  const out = atleastNd(arys, 2);
  return out.length === 1 ? out[0] : out;
}

export function atleast_3d(...arys: unknown[]): NdArrayLike | NdArrayLike[] {
  const out = atleastNd(arys, 3);
  return out.length === 1 ? out[0] : out;
}

export function logspace(
  start: number,
  stop: number,
  num = 50,
  endpoint = true,
  base = 10,
  dtype: DTypeLike | string = 'float64',
): NdArrayLike {
  assertFinite(start, 'start');
  assertFinite(stop, 'stop');
  assertFinite(base, 'base');
  if (!Number.isInteger(num) || num < 0) throw new Error(`num must be a non-negative integer, got ${num}`);
  checkedJsNumberStagingSize([num], 'logspace output');
  const n = endpoint ? num : Math.max(0, num + 1);
  const out = new Array<number>(num);
  if (num === 0) return makeArray([], [0], dtype);
  if (num === 1) return makeArray([Math.pow(base, start)], [1], dtype);
  for (let i = 0; i < num; i++) {
    const t = i / (n - 1);
    const e = start + (stop - start) * t;
    out[i] = Math.pow(base, e);
  }
  return makeArray(out, [num], dtype);
}

export function geomspace(
  start: number,
  stop: number,
  num = 50,
  endpoint = true,
  dtype: DTypeLike | string = 'float64',
): NdArrayLike {
  assertFinite(start, 'start');
  assertFinite(stop, 'stop');
  if (start === 0 || stop === 0) throw new Error('geomspace start and stop must be non-zero');
  if ((start < 0) !== (stop < 0)) {
    throw new Error('geomspace requires start and stop to have the same sign');
  }
  const sign = start < 0 ? -1 : 1;
  const out = logspace(Math.log10(Math.abs(start)), Math.log10(Math.abs(stop)), num, endpoint, 10, dtype);
  if (sign > 0) return out;
  return makeArray(flatData(out).map((v) => -v), Array.from(out.shape), dtype);
}

export function indices(
  dimensions: number[],
  dtype: DTypeLike | string = 'int32',
  sparse = false,
): NdArrayLike[] | NdArrayLike {
  for (let i = 0; i < dimensions.length; i++) {
    const d = dimensions[i];
    if (!Number.isInteger(d) || d < 0) throw new Error(`dimensions[${i}] must be a non-negative integer`);
  }
  if (sparse) {
    return dimensions.map((d, axis) => {
      checkedJsNumberStagingSize([d], `indices sparse axis ${axis}`);
      const vals = Array.from({ length: d }, (_, i) => i);
      const shape = new Array<number>(dimensions.length).fill(1);
      shape[axis] = d;
      return makeArray(vals, [d], dtype).reshape(shape);
    });
  }
  const outShape = [dimensions.length, ...dimensions];
  const gridSize = checkedJsNumberStagingSize(outShape, 'indices output');
  const grid = new Array<number>(gridSize).fill(0);
  const total = checkedShapeProduct(dimensions, 'indices dimensions');
  for (let flat = 0; flat < total; flat++) {
    const idx = unflattenIndex(flat, dimensions);
    for (let axis = 0; axis < dimensions.length; axis++) {
      const outFlat = axis * total + flat;
      grid[outFlat] = idx[axis];
    }
  }
  return makeArray(grid, outShape, dtype);
}

export function ix_(...args: Array<NdArrayLike | number[]>): NdArrayLike[] {
  if (args.length === 0) return [];
  return args.map((arg, axis) => {
    const arr = Array.isArray(arg) ? makeArray(arg, [arg.length], 'int32') : arg;
    if (arr.ndim !== 1) throw new Error(`ix_ inputs must be 1-D, got ${arr.ndim}-D at argument ${axis}`);
    const shape = new Array<number>(args.length).fill(1);
    shape[axis] = arr.shape[0];
    return arr.reshape(shape);
  });
}

type GridSlice = string | [number, number, number?];

function parseGridSlice(spec: GridSlice): [number, number, number] {
  if (Array.isArray(spec)) {
    const [start, stop, step = 1] = spec;
    if (!Number.isFinite(start) || !Number.isFinite(stop) || !Number.isFinite(step) || step === 0) {
      throw new Error('grid slice tuple expects finite (start, stop, step!=0)');
    }
    return [start, stop, step];
  }
  const parts = spec.split(':').map((s) => s.trim());
  if (parts.length < 2 || parts.length > 3) throw new Error(`invalid slice spec '${spec}'`);
  const start = Number(parts[0]);
  const stop = Number(parts[1]);
  const step = parts.length === 3 && parts[2].length > 0 ? Number(parts[2]) : 1;
  if (!Number.isFinite(start) || !Number.isFinite(stop) || !Number.isFinite(step) || step === 0) {
    throw new Error(`invalid numeric slice spec '${spec}'`);
  }
  return [start, stop, step];
}

function buildGridVector(start: number, stop: number, step: number): number[] {
  const rawLength = (stop - start) / step;
  const length = rawLength > 0 ? Math.ceil(rawLength) : 0;
  const size = checkedJsNumberStagingSize([length], 'grid vector output');
  const out = new Array<number>(size);
  for (let i = 0; i < size; i++) out[i] = start + i * step;
  return out;
}

export function ogrid(...specs: GridSlice[]): NdArrayLike[] {
  const vectors = specs.map((s) => {
    const [start, stop, step] = parseGridSlice(s);
    return buildGridVector(start, stop, step);
  });
  return ix_(...vectors);
}

export function mgrid(...specs: GridSlice[]): NdArrayLike[] {
  const vectors = specs.map((s) => {
    const [start, stop, step] = parseGridSlice(s);
    const values = buildGridVector(start, stop, step);
    return makeArray(values, [values.length], 'float64');
  });
  return meshgridIJ(...vectors);
}

function meshgridIJ(...xi: NdArrayLike[]): NdArrayLike[] {
  if (xi.length === 0) return [];
  const vectors = xi.map((a) => flatData(a));
  const outShape = vectors.map((v) => v.length);
  const outSize = checkedJsNumberStagingSize(outShape, 'mgrid output');
  const results: NdArrayLike[] = [];
  for (let dim = 0; dim < xi.length; dim++) {
    const data = new Array<number>(outSize);
    for (let flat = 0; flat < outSize; flat++) {
      const idx = unflattenIndex(flat, outShape);
      data[flat] = vectors[dim][idx[dim]];
    }
    results.push(makeArray(data, outShape, 'float64'));
  }
  return results;
}

export function vander(
  x: NdArrayLike,
  N?: number,
  increasing = false,
): NdArrayLike {
  const vals = flatData(ravel(x));
  const cols = N ?? vals.length;
  if (!Number.isInteger(cols) || cols < 0) throw new Error(`N must be a non-negative integer, got ${cols}`);
  const outSize = checkedJsNumberStagingSize([vals.length, cols], 'vander output');
  const out = new Array<number>(outSize);
  for (let r = 0; r < vals.length; r++) {
    for (let c = 0; c < cols; c++) {
      const p = increasing ? c : (cols - 1 - c);
      out[r * cols + c] = Math.pow(vals[r], p);
    }
  }
  return makeArray(out, [vals.length, cols], x.dtype);
}
