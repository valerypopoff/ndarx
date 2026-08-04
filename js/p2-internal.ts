/**
 * Shared implementation seams for the experimental Phase 2 surface.
 *
 * Domain modules may depend on this file, loader bindings, and other low-level
 * utilities, but this module must not depend on a domain module. Keeping these
 * helpers here makes the eventual p2-core compatibility barrel a mechanical
 * re-export instead of another owner of array conversion semantics.
 */

import {
  INT32_MAX,
  checkedShapeProduct,
  validateMetadataVectorLength,
} from './allocation-guards.js';
import type { DTypeLike } from './dtypes.js';
import type { INdArray } from './ndarray.js';
import { NdArrayLite, isNdArrayLite, promote, promoteAll } from './ndarray-lite.js';
import { NdArray, array as activeArray } from './loader.js';
import { inferShapeAndFlatten } from './nested-array.js';

export type NdArrayLike = INdArray & {
  readonly shape: readonly number[];
  readonly ndim: number;
  readonly dtype: DTypeLike | string;
  item(indices: number[]): number;
  toF64Array(): number[] | Float64Array;
  toF64View?(): Float64Array | null;
  reshape(shape: number[]): NdArrayLike;
  transposeAxes?(axes: number[]): NdArrayLike;
  swapAxes?(axis1: number, axis2: number): NdArrayLike;
  moveAxis?(source: number | number[], destination: number | number[]): NdArrayLike;
  broadcastTo?(shape: number[]): NdArrayLike;
  indexAxis?(axis: number, index: number): NdArrayLike;
  sumAxis(axis: number | number[], keepdims?: boolean): NdArrayLike;
  setItemScalar(indices: number[], value: number): void;
};

export type MaybeNdArray = NdArrayLike | number[];

export type DLPackCapsuleLike = {
  __ndarx_dlpack__: true;
  version: 1;
  dtype: string;
  shape: number[];
  data: number[];
  device: [1, 0];
};

export type DenseF64Data = number[] | Float64Array;

export function isNdArrayLike(value: unknown): value is NdArrayLike {
  if (value instanceof (NdArray as unknown as new (...args: unknown[]) => object)) return true;
  if (isNdArrayLite(value)) return true;
  return false;
}

/** Promote an experimental array to whichever adapter is currently active. */
export function toActiveBackend(a: NdArrayLike): NdArrayLike {
  return promote(a);
}

/** Promote an experimental array collection to the currently active adapter. */
export function toActiveBackendAll(arrays: NdArrayLike[]): NdArrayLike[] {
  return promoteAll(arrays);
}

export function asNumberArray(v: number[] | Float64Array): number[] {
  return Array.isArray(v) ? v : Array.from(v);
}

export function asDenseF64Data(a: NdArrayLike): DenseF64Data {
  if (isNdArrayLite(a)) {
    return (a as NdArrayLite).toF64TypedArray();
  }
  if (typeof a.toF64View === 'function') {
    const view = a.toF64View();
    if (view instanceof Float64Array && view.length === a.size) return view;
  }
  return a.toF64Array();
}

export function flatData(a: NdArrayLike): number[] {
  return asNumberArray(a.toF64Array());
}

export function makeArray(
  data: readonly number[],
  shape: readonly number[],
  dtype?: DTypeLike | string,
): NdArrayLike {
  return activeArray(Array.from(data), Array.from(shape), dtype ?? null) as unknown as NdArrayLike;
}

/** Create an active-backend array from Float64Array data. */
export function makeF64Array(
  data: Float64Array | number[],
  shape: readonly number[],
): NdArrayLike {
  return activeArray(Array.from(data), Array.from(shape), 'float64') as unknown as NdArrayLike;
}

export function asNdArray(input: unknown, dtype?: DTypeLike | string): NdArrayLike {
  if (isNdArrayLike(input)) {
    const active = toActiveBackend(input as NdArrayLike);
    if (dtype === undefined || String(active.dtype) === String(dtype)) return active;
    return active.astype(String(dtype) as DTypeLike);
  }
  const { flat, shape } = inferShapeAndFlatten(input);
  return makeArray(flat, shape, dtype ?? 'float64');
}

export function product(shape: readonly number[]): number {
  return checkedShapeProduct(shape, 'shape product');
}

export function normalizeAxis(axis: number, ndim: number): number {
  if (!Number.isSafeInteger(axis)) {
    throw new Error(`axis must be a safe integer, got ${axis}`);
  }
  const n = axis < 0 ? axis + ndim : axis;
  if (n < 0 || n >= ndim) {
    throw new Error(`axis ${axis} is out of bounds for array of dimension ${ndim}`);
  }
  return n;
}

export function normalizeInsertAxis(axis: number, ndimPlusOne: number): number {
  if (!Number.isSafeInteger(axis)) {
    throw new Error(`axis must be a safe integer, got ${axis}`);
  }
  const n = axis < 0 ? axis + ndimPlusOne : axis;
  if (n < 0 || n > ndimPlusOne - 1) {
    throw new Error(`axis ${axis} is out of bounds for array insertion of dimension ${ndimPlusOne}`);
  }
  return n;
}

export function cStrides(shape: readonly number[]): number[] {
  const length = validateMetadataVectorLength(shape, 'shape strides');
  if (length === 0) return [];
  const strides = new Array<number>(length);
  let stride = 1;
  for (let i = length - 1; i >= 0; i--) {
    const dimension = shape[i];
    if (!Number.isSafeInteger(dimension) || dimension < 0 || dimension > INT32_MAX) {
      throw new Error(`shape strides: invalid shape dimension ${dimension} at axis ${i}`);
    }
    strides[i] = stride;
    if (dimension === 0) {
      stride = 0;
      continue;
    }
    if (stride > Math.floor(Number.MAX_SAFE_INTEGER / dimension)) {
      throw new Error(`shape strides: shape product overflow for shape [${shape.join(', ')}]`);
    }
    stride *= dimension;
  }
  return strides;
}

export function unflattenIndex(flat: number, shape: readonly number[]): number[] {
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

export function flatIndex(indices: readonly number[], shape: readonly number[]): number {
  const strides = cStrides(shape);
  let out = 0;
  for (let i = 0; i < shape.length; i++) out += indices[i] * strides[i];
  return out;
}
