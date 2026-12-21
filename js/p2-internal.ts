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
  checkedJsNumberStagingSize,
  validateMetadataVectorLength,
  validateShapeVector,
} from './allocation-guards.js';
import { promoteTypes } from './experimental-dtype-policy.js';
import type { DTypeLike } from './dtypes.js';
import type { INdArray } from './ndarray.js';
import { isNdArrayLite, promote, promoteAll } from './ndarray-lite.js';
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
    return a.toF64TypedArray();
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

export function computeBroadcastShape(shapeA: readonly number[], shapeB: readonly number[]): number[] {
  validateShapeVector(shapeA, 'shape');
  validateShapeVector(shapeB, 'shape');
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

export function transposeWithAxes(a: NdArrayLike, axes: number[]): NdArrayLike {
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
  const normalized = axes.map((axRaw) => normalizeAxis(axRaw, shape.length));
  if (typeof a.transposeAxes === 'function') {
    return a.transposeAxes(normalized);
  }

  const outShape = normalized.map((ax) => shape[ax]);
  const outSize = checkedJsNumberStagingSize(outShape, 'transpose output');
  const src = flatData(a);
  const out = new Array<number>(outSize);
  for (let flat = 0; flat < outSize; flat++) {
    const outIdx = unflattenIndex(flat, outShape);
    const srcIdx = new Array<number>(shape.length);
    for (let i = 0; i < normalized.length; i++) srcIdx[normalized[i]] = outIdx[i];
    out[flat] = src[flatIndex(srcIdx, shape)] ?? 0;
  }
  return makeArray(out, outShape, a.dtype);
}

export function parseInteger(value: number, name: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${name} must be a safe integer, got ${value}`);
  }
  return value;
}

export function checkedNonnegativeIntegerSum(values: readonly number[], context: string): number {
  let total = 0;
  for (const value of values) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(`${context}: counts must be non-negative safe integers`);
    }
    if (total > Number.MAX_SAFE_INTEGER - value) {
      throw new Error(`${context}: count sum exceeds Number.MAX_SAFE_INTEGER`);
    }
    total += value;
  }
  checkedJsNumberStagingSize([total], context);
  return total;
}

export function checkedIntegerSum(values: readonly number[], context: string): number {
  let total = 0;
  for (let i = 0; i < values.length; i++) {
    const value = parseInteger(values[i], `${context}[${i}]`);
    const next = total + value;
    if (!Number.isSafeInteger(next)) {
      throw new Error(`${context} sum exceeds the safe-integer range`);
    }
    total = next;
  }
  return total;
}

const DTYPE_RANK: Record<string, number> = {
  bool: 0,
  int8: 1, uint8: 2,
  int16: 3, uint16: 4,
  int32: 5, uint32: 6,
  int64: 7, uint64: 8,
  float16: 9, float32: 10, float64: 11,
  complex64: 12, complex128: 13,
};

const DTYPE_KIND: Record<string, string> = {
  bool: 'b',
  int8: 'i', int16: 'i', int32: 'i', int64: 'i',
  uint8: 'u', uint16: 'u', uint32: 'u', uint64: 'u',
  float16: 'f', float32: 'f', float64: 'f',
  complex64: 'c', complex128: 'c',
};

function dtypeKindOrd(kind: string): number {
  switch (kind) {
    case 'b': return 0;
    case 'u': return 1;
    case 'i': return 2;
    case 'f': return 3;
    case 'c': return 4;
    default: return -1;
  }
}

export function canCast(
  from: string,
  to: string,
  casting: 'no' | 'equiv' | 'safe' | 'same_kind' | 'unsafe' = 'safe',
): boolean {
  if (!(from in DTYPE_RANK) || !(to in DTYPE_RANK)) return false;
  if (casting === 'unsafe') return true;
  if (casting === 'no' || casting === 'equiv') return from === to;
  if (casting === 'same_kind') {
    if (from === to) return true;
    const kf = dtypeKindOrd(DTYPE_KIND[from]);
    const kt = dtypeKindOrd(DTYPE_KIND[to]);
    return kt >= kf && DTYPE_RANK[to] >= DTYPE_RANK[from];
  }
  if (from === to) return true;
  return promoteTypes(from, to) === to;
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
