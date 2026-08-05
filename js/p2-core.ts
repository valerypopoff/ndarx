/**
 * Phase 2 API-completeness utilities implemented at the JS layer.
 *
 * These APIs are intentionally NumPy-like. They compose existing native
 * primitives and keep behavior deterministic across native and wasm tiers.
 */

import { promoteTypes } from './experimental-dtype-policy.js';
import type { DTypeLike } from './dtypes.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { linalg as baseLinalg } from './api.js';
import { unaryMap } from './p2-ufunc-internal.js';
import { minMaxNumbers } from './p2-stats-internal.js';
import type {
  DLPackCapsuleLike,
  MaybeNdArray,
  NdArrayLike,
} from './p2-internal.js';
import {
  asNdArray,
  canCast,
  cStrides,
  flatData,
  flatIndex,
  isNdArrayLike,
  makeArray,
  makeF64Array,
  normalizeAxis,
  normalizeInsertAxis,
  checkedIntegerSum,
  checkedNonnegativeIntegerSum,
  computeBroadcastShape,
  parseInteger,
  transposeWithAxes,
  product,
  toActiveBackend,
  toActiveBackendAll,
  unflattenIndex,
} from './p2-internal.js';
import {
  INT32_MAX,
  MAX_ARRAY_BYTES,
  MAX_JS_NUMBER_STAGING_ELEMENTS,
  checkedJsNumberStagingSize,
  checkedShapeProduct,
  validateShapeVector,
} from './allocation-guards.js';
import {
  NdArray,
  tier as bindingTier,
  wasmTierFlavor as bindingWasmTierFlavor,
  diag as nativeDiag,
  concatenate as nativeConcatenate,
  vstack as nativeVstack,
  hstack as nativeHstack,
  split as nativeSplit,
  splitEqual as nativeSplitEqual,
  linalgEigvalsComplex,
  matmul as nativeMatmul,
  kernelRavelMultiIndex as nativeKernelRavelMultiIndex,
  kernelUnravelIndex as nativeKernelUnravelIndex,
  kernelVdot as nativeKernelVdot,
  kernelVecdot as nativeKernelVecdot,
  kernelRandomRand as nativeKernelRandomRand,
  kernelRandomRandn as nativeKernelRandomRandn,
  kernelRandomRandint as nativeKernelRandomRandint,
  kernelRandomExponential as nativeKernelRandomExponential,
  kernelRandomStandardT as nativeKernelRandomStandardT,
  kernelRandomMultivariateNormal as nativeKernelRandomMultivariateNormal,
} from './loader.js';
import {
  moveaxis,
  ravel,
  squeeze,
  broadcastTo,
  broadcastArrays,
  copyto,
  take,
} from './p2-indexing.js';
import type { ComplexArray } from './p2-ufunc.js';

export type { DLPackCapsuleLike, NdArrayLike } from './p2-internal.js';
export type { ComplexArray } from './p2-ufunc.js';
export {
  transpose,
  permute_dims,
  rollaxis,
  matrix_transpose,
  ravel,
  squeeze,
  expandDims,
  swapaxes,
  moveaxis,
  broadcastTo,
  broadcastArrays,
  copyto,
  flip,
  fliplr,
  flipud,
  rot90,
  roll,
  takeAlongAxis,
  putAlongAxis,
  take,
  nonzero,
  argwhere,
  flatnonzero,
  extract,
  compress,
  ravel_multi_index,
  unravel_index,
  diag_indices,
  diag_indices_from,
  tril_indices,
  tril_indices_from,
  triu_indices,
  triu_indices_from,
} from './p2-indexing.js';

export {
  asarray,
  asanyarray,
  asarray_chkfinite,
  ascontiguousarray,
  asfortranarray,
  requireArray,
  atleast_1d,
  atleast_2d,
  atleast_3d,
  logspace,
  geomspace,
  indices,
  ix_,
  ogrid,
  mgrid,
  vander,
} from './p2-array.js';

function binaryTofileBuffer(a: NdArrayLike): Buffer {
  const data = flatData(a);
  const dtype = String(a.dtype);
  switch (dtype) {
    case 'float64': {
      const view = new Float64Array(data);
      return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
    }
    case 'float32': {
      const view = new Float32Array(data);
      return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
    }
    case 'int32': {
      const view = new Int32Array(data.map((v) => Math.trunc(v)));
      return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
    }
    case 'int16': {
      const view = new Int16Array(data.map((v) => Math.trunc(v)));
      return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
    }
    case 'int8': {
      const view = new Int8Array(data.map((v) => Math.trunc(v)));
      return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
    }
    case 'uint32': {
      const view = new Uint32Array(data.map((v) => Math.trunc(v)));
      return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
    }
    case 'uint16': {
      const view = new Uint16Array(data.map((v) => Math.trunc(v)));
      return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
    }
    case 'uint8': {
      const view = new Uint8Array(data.map((v) => Math.trunc(v)));
      return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
    }
    case 'bool': {
      const view = new Uint8Array(data.map((v) => (v !== 0 ? 1 : 0)));
      return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
    }
    default:
      throw new Error(
        `tofile(binary) does not support dtype '${dtype}'. Use text mode via { sep: ' ' } for this dtype.`,
      );
  }
}

function installNdArrayInteropMethods(): void {
  const proto = (NdArray as unknown as { prototype?: Record<string, unknown> }).prototype;
  if (!proto) return;

  if (typeof proto.tofile !== 'function') {
    Object.defineProperty(proto, 'tofile', {
      enumerable: false,
      configurable: true,
      writable: true,
      value: function tofile(
        this: NdArrayLike,
        path: string,
        opts: { sep?: string } = {},
      ): void {
        const sep = opts.sep ?? '';
        if (sep.length > 0) {
          writeFileSync(path, flatData(this).join(sep));
          return;
        }
        writeFileSync(path, binaryTofileBuffer(this));
      },
    });
  }

  if (typeof proto.__dlpack__ !== 'function') {
    Object.defineProperty(proto, '__dlpack__', {
      enumerable: false,
      configurable: true,
      writable: true,
      value: function __dlpack__(this: NdArrayLike): DLPackCapsuleLike {
        return to_dlpack(this);
      },
    });
  }

  if (typeof proto.__dlpack_device__ !== 'function') {
    Object.defineProperty(proto, '__dlpack_device__', {
      enumerable: false,
      configurable: true,
      writable: true,
      value: function __dlpack_device__(): [1, 0] {
        return [1, 0];
      },
    });
  }
}

installNdArrayInteropMethods();

export class FlatIter implements IterableIterator<number> {
  private readonly data: number[];

  private cursor = 0;

  readonly base: NdArrayLike;

  readonly size: number;

  constructor(base: NdArrayLike) {
    this.base = base;
    this.data = flatData(base);
    this.size = this.data.length;
  }

  get index(): number {
    return this.cursor;
  }

  get coords(): number[] {
    if (this.size === 0) return [];
    const at = Math.min(this.cursor, this.size - 1);
    return unflattenIndex(at, Array.from(this.base.shape));
  }

  toArray(): number[] {
    return this.data.slice();
  }

  reset(): void {
    this.cursor = 0;
  }

  [Symbol.iterator](): IterableIterator<number> {
    return this;
  }

  next(): IteratorResult<number> {
    if (this.cursor >= this.size) {
      return { done: true, value: undefined as never };
    }
    const value = this.data[this.cursor];
    this.cursor += 1;
    return { done: false, value };
  }
}

function installNdArrayFlatProperty(): void {
  const proto = (NdArray as unknown as { prototype?: Record<string, unknown> }).prototype;
  if (!proto) return;
  const existing = Object.getOwnPropertyDescriptor(proto, 'flat');
  if (existing?.get || typeof existing?.value === 'function') return;
  Object.defineProperty(proto, 'flat', {
    enumerable: false,
    configurable: true,
    get(this: NdArrayLike): FlatIter {
      return new FlatIter(this);
    },
  });
}

installNdArrayFlatProperty();

export function flatiter(a: NdArrayLike): FlatIter {
  return new FlatIter(a);
}

export function iterable(x: unknown): boolean {
  if (x === null || x === undefined) return false;
  return typeof (x as { [Symbol.iterator]?: unknown })[Symbol.iterator] === 'function';
}

type IterOrder = 'C' | 'F';

type NditerInput = NdArrayLike | readonly NdArrayLike[];

export type NditerOptions = {
  order?: IterOrder;
  readonly?: boolean;
};

export type NditerValue = number | number[];

function normalizeNditerOrder(order: string | undefined): IterOrder {
  const normalized = order ?? 'C';
  if (normalized !== 'C' && normalized !== 'F') {
    throw new Error(`nditer order must be 'C' or 'F', got '${normalized}'`);
  }
  return normalized;
}

function normalizeNditerOperands(arrays: NditerInput): NdArrayLike[] {
  const out = Array.isArray(arrays) ? Array.from(arrays) : [arrays];
  if (out.length === 0) throw new Error('nditer requires at least one operand');
  return out;
}

function unflattenIndexByOrder(flat: number, shape: readonly number[], order: IterOrder): number[] {
  if (order === 'C') return unflattenIndex(flat, shape);
  if (shape.length === 0) return [];
  const out = new Array<number>(shape.length);
  let rem = flat;
  for (let i = 0; i < shape.length; i++) {
    const dim = shape[i];
    out[i] = dim === 0 ? 0 : rem % dim;
    rem = dim === 0 ? 0 : Math.floor(rem / dim);
  }
  return out;
}

export function* ndindex(shape: readonly number[]): IterableIterator<number[]> {
  const dims = validateShapeVector(shape, 'shape');
  const total = product(dims);
  for (let flat = 0; flat < total; flat++) {
    yield unflattenIndex(flat, dims);
  }
}

export function* ndenumerate(a: NdArrayLike): IterableIterator<[number[], number]> {
  const shape = Array.from(a.shape);
  const data = flatData(a);
  for (let flat = 0; flat < data.length; flat++) {
    yield [unflattenIndex(flat, shape), data[flat]];
  }
}

export class Nditer implements IterableIterator<NditerValue> {
  readonly shape: number[];

  readonly size: number;

  readonly ndim: number;

  readonly numiter: number;

  readonly order: IterOrder;

  readonly readonly: true = true;

  private readonly buffers: number[][];

  private cursor = 0;

  private currentValue: NditerValue | undefined;

  constructor(arrays: NditerInput, opts: NditerOptions = {}) {
    if (opts.readonly === false) {
      throw new Error('nditer currently supports read-only iteration only');
    }
    const operands = normalizeNditerOperands(arrays);
    this.order = normalizeNditerOrder(opts.order);
    this.shape = broadcast_shapes(...operands.map((a) => Array.from(a.shape)));
    this.size = product(this.shape);
    this.ndim = this.shape.length;
    this.numiter = operands.length;
    const broadcasted = broadcastArrays(...operands);
    this.buffers = broadcasted.map((a) => flatData(a));
  }

  get index(): number {
    return this.cursor;
  }

  get value(): NditerValue | undefined {
    return this.currentValue;
  }

  reset(): void {
    this.cursor = 0;
    this.currentValue = undefined;
  }

  [Symbol.iterator](): IterableIterator<NditerValue> {
    return this;
  }

  private valueAt(flat: number): NditerValue {
    const cFlat = this.order === 'C'
      ? flat
      : flatIndex(unflattenIndexByOrder(flat, this.shape, 'F'), this.shape);
    const tuple = this.buffers.map((buf) => buf[cFlat]);
    return this.numiter === 1 ? tuple[0] : tuple;
  }

  next(): IteratorResult<NditerValue> {
    if (this.cursor >= this.size) {
      return { done: true, value: undefined as never };
    }
    const value = this.valueAt(this.cursor);
    this.currentValue = value;
    this.cursor += 1;
    return { done: false, value };
  }

  iternext(): boolean {
    return !this.next().done;
  }
}

export function nditer(arrays: NditerInput, opts: NditerOptions = {}): Nditer {
  return new Nditer(arrays, opts);
}

export type NestedItersResult = {
  readonly shape: number[];
  readonly order: IterOrder;
  readonly readonly: true;
  readonly outer: Nditer;
  readonly iters: Nditer[];
};

export function nested_iters(arrays: NditerInput, opts: NditerOptions = {}): NestedItersResult {
  const operands = normalizeNditerOperands(arrays);
  const outer = new Nditer(operands, opts);
  const iters = operands.map((operand) => new Nditer([operand], opts));
  return {
    shape: outer.shape.slice(),
    order: outer.order,
    readonly: true,
    outer,
    iters,
  };
}

export function broadcast_shapes(...shapes: Array<readonly number[]>): number[] {
  if (shapes.length === 0) return [];
  let out = validateShapeVector(shapes[0], 'shape');
  for (let i = 1; i < shapes.length; i++) {
    out = computeBroadcastShape(out, validateShapeVector(shapes[i], 'shape'));
  }
  return out;
}

export class Broadcast implements IterableIterator<number[]> {
  readonly shape: number[];

  readonly size: number;

  readonly ndim: number;

  readonly nd: number;

  readonly numiter: number;

  private readonly arrays: NdArrayLike[];

  private readonly buffers: number[][];

  private cursor = 0;

  constructor(...arrays: NdArrayLike[]) {
    if (arrays.length === 0) throw new Error('broadcast requires at least one array');
    this.shape = broadcast_shapes(...arrays.map((a) => Array.from(a.shape)));
    this.size = product(this.shape);
    this.ndim = this.shape.length;
    this.nd = this.ndim;
    this.numiter = arrays.length;
    this.arrays = broadcastArrays(...arrays);
    this.buffers = this.arrays.map((a) => flatData(a));
  }

  get index(): number {
    return this.cursor;
  }

  reset(): void {
    this.cursor = 0;
  }

  [Symbol.iterator](): IterableIterator<number[]> {
    return this;
  }

  next(): IteratorResult<number[]> {
    if (this.cursor >= this.size) {
      return { done: true, value: undefined as never };
    }
    const tuple = this.buffers.map((buf) => buf[this.cursor]);
    this.cursor += 1;
    return { done: false, value: tuple };
  }
}

export function broadcast(...arrays: NdArrayLike[]): Broadcast {
  return new Broadcast(...arrays);
}



const DEFAULT_UFUNC_BUFSIZE = 8192;
let ufuncBufferSize = DEFAULT_UFUNC_BUFSIZE;

function i0Scalar(x: number): number {
  if (Number.isNaN(x)) return Number.NaN;
  if (!Number.isFinite(x)) return Number.POSITIVE_INFINITY;
  const ax = Math.abs(x);
  let sum = 1;
  let term = 1;
  const x2Over4 = (ax * ax) / 4;
  for (let k = 1; k <= 25; k++) {
    term *= x2Over4 / (k * k);
    sum += term;
  }
  return sum;
}

export function i0(a: NdArrayLike): NdArrayLike {
  return unaryMap(a, (x) => i0Scalar(x), 'float64');
}

export function setbufsize(size: number): number {
  if (!Number.isFinite(size) || !Number.isInteger(size) || size <= 0) {
    throw new Error(`setbufsize: size must be a positive finite integer, got ${size}`);
  }
  const old = ufuncBufferSize;
  ufuncBufferSize = size;
  return old;
}

export function getbufsize(): number {
  return ufuncBufferSize;
}

export function show_runtime(): {
  backend: {
    tier: 'native' | 'wasm';
    wasmFlavor: 'scalar' | 'simd' | 'relaxed-simd' | null;
    binding: string;
  };
  runtime: {
    engine: 'node';
    node: string;
    platform: NodeJS.Platform;
    arch: string;
    v8?: string;
    napi?: string;
    modules?: string;
  };
} {
  const tier = bindingTier;
  const wasmFlavor = bindingWasmTierFlavor;
  return {
    backend: {
      tier,
      wasmFlavor,
      binding: tier === 'native'
        ? 'napi-rs-native'
        : `wasm-${wasmFlavor ?? 'scalar'}`,
    },
    runtime: {
      engine: 'node',
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      v8: process.versions.v8,
      napi: process.versions.napi,
      modules: process.versions.modules,
    },
  };
}

// ---------------------------------------------------------------------------
// Sort/search completeness: unique
// ---------------------------------------------------------------------------

// Statistics domain
// ---------------------------------------------------------------------------

export {
  unique,
  uniqueWithIndices,
  quantile,
  percentile,
  nanquantile,
  nanpercentile,
  nanmedian,
  nanvar,
  nanstd,
  nanprod,
  nancumsum,
  nancumprod,
  histogram,
  histogram_bin_edges,
  cov,
  corrcoef,
  nanargmin,
  nanargmax,
  average,
  countNonzero,
  ptp,
  any,
  all,
  anyWithAxis,
  allWithAxis,
  countNonzeroWithAxis,
  ptpWithAxis,
  nanargminWithAxis,
  nanargmaxWithAxis,
  averageWithAxis,
  bincount,
  digitize,
  histogram2d,
  histogramdd,
  sortComplex,
} from './p2-stats.js';

// ---------------------------------------------------------------------------
// Creation completeness
// ---------------------------------------------------------------------------

export function diagflat(a: NdArrayLike, k = 0): NdArrayLike {
  const flat = flatData(a);
  const v = makeArray(flat, [flat.length], a.dtype);
  return nativeDiag(toActiveBackend(v) as unknown as InstanceType<typeof NdArray>, k) as unknown as NdArrayLike;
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
  const outSize = checkedJsNumberStagingSize([rows, cols], 'tri output');
  const data = new Array<number>(outSize);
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
  const outSize = checkedJsNumberStagingSize(outShape, 'tile output');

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
    if (repCounts.some((r) => !Number.isSafeInteger(r) || r < 0)) {
      throw new Error('repeat counts must be non-negative integers');
    }
    const outLength = checkedNonnegativeIntegerSum(repCounts, 'repeat output');
    const out = new Array<number>(outLength);
    let outputIndex = 0;
    for (let i = 0; i < flat.length; i++) {
      for (let r = 0; r < repCounts[i]; r++) out[outputIndex++] = flat[i];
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
  if (repCounts.some((r) => !Number.isSafeInteger(r) || r < 0)) {
    throw new Error('repeat counts must be non-negative integers');
  }

  const repeatedAxisLength = checkedNonnegativeIntegerSum(repCounts, 'repeat axis map');
  const mapOutToSrc = new Array<number>(repeatedAxisLength);
  let mappedIndex = 0;
  for (let i = 0; i < axisLen; i++) {
    for (let r = 0; r < repCounts[i]; r++) mapOutToSrc[mappedIndex++] = i;
  }

  const outShape = shape.slice();
  outShape[ax] = mapOutToSrc.length;
  const outSize = checkedJsNumberStagingSize(outShape, 'repeat output');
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
// Phase 1: array/indexing convenience layer
// ---------------------------------------------------------------------------

type PadPair = [number, number];

function normalizePadWidth(
  padWidth: number | [number, number] | number[] | Array<number | [number, number]>,
  ndim: number,
): PadPair[] {
  const ensureInt = (v: number, label: string): number => {
    if (!Number.isSafeInteger(v) || v < 0 || v > INT32_MAX) {
      throw new Error(`${label} must be a cross-backend non-negative safe integer`);
    }
    return v;
  };

  if (typeof padWidth === 'number') {
    const v = ensureInt(padWidth, 'pad_width');
    return Array.from({ length: ndim }, () => [v, v]);
  }

  if (Array.isArray(padWidth) && padWidth.length === 2 && !Array.isArray(padWidth[0])) {
    const before = ensureInt(Number(padWidth[0]), 'pad_width[0]');
    const after = ensureInt(Number(padWidth[1]), 'pad_width[1]');
    return Array.from({ length: ndim }, () => [before, after]);
  }

  if (!Array.isArray(padWidth) || padWidth.length !== ndim) {
    throw new Error(`pad_width must provide ${ndim} entries for ${ndim}-D input`);
  }

  return padWidth.map((entry, axis) => {
    if (typeof entry === 'number') {
      const v = ensureInt(entry, `pad_width[${axis}]`);
      return [v, v];
    }
    if (Array.isArray(entry) && entry.length === 2) {
      const before = ensureInt(Number(entry[0]), `pad_width[${axis}][0]`);
      const after = ensureInt(Number(entry[1]), `pad_width[${axis}][1]`);
      return [before, after];
    }
    throw new Error(`invalid pad_width entry at axis ${axis}`);
  });
}

function normalizeConstantValues(
  constantValues: number | [number, number] | number[] | Array<number | [number, number]> | undefined,
  ndim: number,
): Array<[number, number]> {
  if (constantValues === undefined) {
    return Array.from({ length: ndim }, () => [0, 0]);
  }
  const pairs = normalizePadWidth(
    constantValues as number | [number, number] | number[] | Array<number | [number, number]>,
    ndim,
  );
  return pairs.map(([a0, b0]) => [a0, b0]);
}

function normalizeFlatIndices(
  indices: readonly number[],
  len: number,
  mode: 'raise' | 'wrap' | 'clip',
): number[] {
  return indices.map((raw) => {
    let idx = Math.trunc(raw);
    if (mode === 'wrap') {
      if (len === 0) throw new Error('cannot wrap indices for an empty array');
      idx = ((idx % len) + len) % len;
      return idx;
    }
    if (mode === 'clip') {
      if (len === 0) return 0;
      return Math.max(0, Math.min(len - 1, idx));
    }
    if (idx < 0) idx += len;
    if (idx < 0 || idx >= len) throw new Error(`index ${raw} is out of bounds for size ${len}`);
    return idx;
  });
}

function normalizeDeleteObj(
  obj: number | number[] | NdArrayLike | { start?: number; stop?: number; step?: number },
  axisLen: number,
): number[] {
  if (typeof obj === 'number') {
    return normalizeFlatIndices([obj], axisLen, 'raise');
  }
  if (Array.isArray(obj)) {
    return normalizeFlatIndices(obj.map((v) => Math.trunc(v)), axisLen, 'raise');
  }
  if (isNdArrayLike(obj)) {
    return normalizeFlatIndices(flatData(ravel(obj)).map((v) => Math.trunc(v)), axisLen, 'raise');
  }

  const startRaw = obj.start ?? 0;
  const stopRaw = obj.stop ?? axisLen;
  const stepRaw = obj.step ?? 1;
  if (!Number.isInteger(startRaw) || !Number.isInteger(stopRaw) || !Number.isInteger(stepRaw) || stepRaw === 0) {
    throw new Error('slice obj requires integer start/stop/step and non-zero step');
  }
  let start = startRaw;
  let stop = stopRaw;
  const step = stepRaw;
  if (start < 0) start += axisLen;
  if (stop < 0) stop += axisLen;
  if (step > 0) {
    start = Math.max(0, Math.min(axisLen, start));
    stop = Math.max(0, Math.min(axisLen, stop));
  } else {
    start = Math.max(-1, Math.min(axisLen - 1, start));
    stop = Math.max(-1, Math.min(axisLen - 1, stop));
  }
  const out: number[] = [];
  if (step > 0) {
    for (let i = start; i < stop; i += step) out.push(i);
  } else {
    for (let i = start; i > stop; i += step) out.push(i);
  }
  return out;
}

function castArrayToDtype(a: NdArrayLike, dtype: string): NdArrayLike {
  if (String(a.dtype) === dtype) return a;
  return (a as { astype: (dt: string) => NdArrayLike }).astype(dtype);
}

function inferInsertPositions(
  obj: number | number[] | NdArrayLike,
  axisLen: number,
): number[] {
  const raw = typeof obj === 'number'
    ? [obj]
    : Array.isArray(obj)
      ? obj.slice()
      : flatData(ravel(obj));
  return raw.map((v) => {
    let idx = Math.trunc(v);
    if (idx < 0) idx += axisLen;
    if (idx < 0) idx = 0;
    if (idx > axisLen) idx = axisLen;
    return idx;
  });
}

export function append(a: NdArrayLike, values: unknown, axis?: number): NdArrayLike {
  const valuesArr = asNdArray(values);
  const dtype = result_type(a, valuesArr);
  const aa = castArrayToDtype(a, dtype);
  const vv = castArrayToDtype(valuesArr, dtype);
  // Some binding tiers may consume input arrays for concatenate-like calls.
  // Operate on copies so append() never invalidates caller-owned arrays.
  const aaCopy = aa.copy();
  const vvCopy = vv.copy();
  if (axis === undefined) {
    return nativeConcatenate(
      toActiveBackendAll([ravel(aaCopy), ravel(vvCopy)]) as unknown as InstanceType<typeof NdArray>[],
      0,
    ) as unknown as NdArrayLike;
  }
  const ax = normalizeAxis(axis, aaCopy.ndim);
  return nativeConcatenate(
      toActiveBackendAll([aaCopy, vvCopy]) as unknown as InstanceType<typeof NdArray>[],
    ax,
  ) as unknown as NdArrayLike;
}

export function delete_(
  a: NdArrayLike,
  obj: number | number[] | NdArrayLike | { start?: number; stop?: number; step?: number },
  axis?: number,
): NdArrayLike {
  const src = axis === undefined ? ravel(a) : a;
  const ax = axis === undefined ? 0 : normalizeAxis(axis, src.ndim);
  const axisLen = src.shape[ax];
  const drops = new Set(normalizeDeleteObj(obj, axisLen));
  const keep: number[] = [];
  for (let i = 0; i < axisLen; i++) if (!drops.has(i)) keep.push(i);
  return src.take(keep, ax);
}

export { delete_ as delete };

export function insert(
  a: NdArrayLike,
  obj: number | number[] | NdArrayLike,
  values: unknown,
  axis?: number,
): NdArrayLike {
  const src = axis === undefined ? ravel(a) : a;
  const ax = axis === undefined ? 0 : normalizeAxis(axis, src.ndim);
  const axisLen = src.shape[ax];
  const objIsScalar = typeof obj === 'number';
  let positions = inferInsertPositions(obj, axisLen);
  const valsInput = asNdArray(values);

  if (objIsScalar && valsInput.ndim === src.ndim) {
    const axisVals = valsInput.shape[ax] ?? 0;
    if (axisVals > 1) {
      positions = new Array<number>(axisVals).fill(positions[0] ?? 0);
    }
  }

  const insertCount = positions.length;
  if (insertCount === 0) return src.copy();

  const dtype = result_type(src, valsInput);
  const srcCast = castArrayToDtype(src, dtype);
  const srcShape = Array.from(srcCast.shape);
  const nonAxisShape = srcShape.slice(0, ax).concat(srcShape.slice(ax + 1));

  let vals: NdArrayLike;
  if (valsInput.ndim === 0) {
    const shape = srcShape.slice();
    shape[ax] = insertCount;
    const valuesSize = checkedJsNumberStagingSize(shape, 'insert scalar values');
    vals = makeArray(new Array<number>(valuesSize).fill(valsInput.item([])), shape, dtype);
  } else if (valsInput.ndim === srcCast.ndim - 1 && insertCount === 1) {
    const same = nonAxisShape.length === valsInput.shape.length
      && nonAxisShape.every((d, i) => d === valsInput.shape[i]);
    if (!same) {
      throw new Error(`values shape [${valsInput.shape}] is incompatible for insert into shape [${srcShape}]`);
    }
    const shape = srcShape.slice();
    shape[ax] = 1;
    vals = castArrayToDtype(valsInput.reshape(shape), dtype);
  } else {
    if (valsInput.ndim !== srcCast.ndim) {
      throw new Error(`values ndim ${valsInput.ndim} must be ${srcCast.ndim} for this insertion`);
    }
    const sameExceptAxis = nonAxisShape.every((d, i) => d === valsInput.shape[i < ax ? i : i + 1]);
    if (!sameExceptAxis) {
      throw new Error(`values shape [${valsInput.shape}] must match input shape [${srcShape}] except on axis ${ax}`);
    }
    const axisVals = valsInput.shape[ax];
    if (!(axisVals === insertCount || axisVals === 1)) {
      throw new Error(`values axis length ${axisVals} must be 1 or number of insertions (${insertCount})`);
    }
    vals = axisVals === insertCount
      ? castArrayToDtype(valsInput, dtype)
      : castArrayToDtype(repeat(valsInput, insertCount, ax), dtype);
  }

  const buckets: number[][] = Array.from({ length: axisLen + 1 }, () => []);
  for (let i = 0; i < positions.length; i++) buckets[positions[i]].push(i);

  const parts: NdArrayLike[] = [];
  for (let boundary = 0; boundary <= axisLen; boundary++) {
    const ord = buckets[boundary];
    if (ord.length > 0) {
      parts.push(vals.take(ord, ax));
    }
    if (boundary < axisLen) {
      parts.push(srcCast.take([boundary], ax));
    }
  }

  return nativeConcatenate(toActiveBackendAll(parts) as unknown as InstanceType<typeof NdArray>[], ax) as unknown as NdArrayLike;
}

export function resize(a: NdArrayLike, newShape: number[]): NdArrayLike {
  const shape = validateShapeVector(newShape, 'newShape');
  const outSize = checkedJsNumberStagingSize(shape, 'resize output');
  const src = flatData(ravel(a));
  if (outSize === 0) return makeArray([], shape, a.dtype);
  if (src.length === 0) return makeArray(new Array<number>(outSize).fill(0), shape, a.dtype);
  const out = new Array<number>(outSize);
  for (let i = 0; i < outSize; i++) out[i] = src[i % src.length];
  return makeArray(out, shape, a.dtype);
}

export function trim_zeros(
  filt: NdArrayLike | number[],
  trim: 'f' | 'b' | 'fb' | 'bf' = 'fb',
): NdArrayLike {
  if (!['f', 'b', 'fb', 'bf'].includes(trim)) throw new Error("trim must be one of 'f', 'b', 'fb', 'bf'");
  const srcArr = Array.isArray(filt) ? makeArray(filt, [filt.length], 'float64') : ravel(filt);
  const src = flatData(srcArr);
  let start = 0;
  let end = src.length;
  if (trim.includes('f')) {
    while (start < end && src[start] === 0) start += 1;
  }
  if (trim.includes('b')) {
    while (end > start && src[end - 1] === 0) end -= 1;
  }
  return makeArray(src.slice(start, end), [Math.max(0, end - start)], srcArr.dtype);
}

export function pad(
  a: NdArrayLike,
  padWidth: number | [number, number] | number[] | Array<number | [number, number]>,
  mode: 'constant' | 'edge' | 'reflect' = 'constant',
  kwargs: { constant_values?: number | [number, number] | number[] | Array<number | [number, number]> } = {},
): NdArrayLike {
  if (!['constant', 'edge', 'reflect'].includes(mode)) {
    throw new Error(`unsupported pad mode '${mode}'`);
  }
  const srcShape = Array.from(a.shape);
  const pads = normalizePadWidth(padWidth, srcShape.length);
  const outShape = validateShapeVector(
    srcShape.map((d, i) => d + pads[i][0] + pads[i][1]),
    'pad output shape',
  );
  const outSize = checkedJsNumberStagingSize(outShape, 'pad output');
  const out = new Array<number>(outSize);
  const src = flatData(a);
  const constVals = normalizeConstantValues(kwargs.constant_values, srcShape.length);

  for (let flat = 0; flat < outSize; flat++) {
    const outIdx = unflattenIndex(flat, outShape);
    const srcIdx = new Array<number>(srcShape.length);
    let inBounds = true;
    for (let d = 0; d < srcShape.length; d++) {
      const raw = outIdx[d] - pads[d][0];
      const dim = srcShape[d];
      if (raw >= 0 && raw < dim) {
        srcIdx[d] = raw;
        continue;
      }
      if (mode === 'constant') {
        inBounds = false;
        break;
      }
      if (dim === 0) throw new Error(`${mode} mode cannot pad an empty axis (${d})`);
      if (mode === 'edge') {
        srcIdx[d] = Math.max(0, Math.min(dim - 1, raw));
      } else {
        if (dim === 1) {
          srcIdx[d] = 0;
        } else {
          let r = raw;
          while (r < 0 || r >= dim) {
            if (r < 0) r = -r;
            else r = 2 * dim - 2 - r;
          }
          srcIdx[d] = r;
        }
      }
    }

    if (!inBounds) {
      let c = 0;
      for (let d = 0; d < srcShape.length; d++) {
        const raw = outIdx[d] - pads[d][0];
        if (raw < 0) c = constVals[d][0];
        else if (raw >= srcShape[d]) c = constVals[d][1];
      }
      out[flat] = c;
    } else {
      out[flat] = src[flatIndex(srcIdx, srcShape)] ?? 0;
    }
  }
  return makeArray(out, outShape, a.dtype);
}

export function choose(
  a: NdArrayLike,
  choices: unknown[],
  mode: 'raise' | 'wrap' | 'clip' = 'raise',
): NdArrayLike {
  if (choices.length === 0) throw new Error('choose requires at least one choice array');
  let outShape = Array.from(a.shape);
  const choiceArrays = choices.map((c) => asNdArray(c));
  for (const c of choiceArrays) outShape = computeBroadcastShape(outShape, c.shape);

  const idxArr = broadcastTo(a, outShape);
  const idx = flatData(idxArr).map((v) => Math.trunc(v));
  const dtype = choiceArrays.map((c) => String(c.dtype)).reduce((acc, dt) => promote_types(acc, dt));
  const prepared = choiceArrays.map((c) => flatData(broadcastTo(castArrayToDtype(c, dtype), outShape)));
  const out = new Array<number>(idx.length);
  for (let i = 0; i < idx.length; i++) {
    let pick = idx[i];
    if (mode === 'wrap') pick = ((pick % prepared.length) + prepared.length) % prepared.length;
    else if (mode === 'clip') pick = Math.max(0, Math.min(prepared.length - 1, pick));
    else if (pick < 0 || pick >= prepared.length) {
      throw new Error(`invalid entry in choice array (${pick})`);
    }
    out[i] = prepared[pick][i] ?? 0;
  }
  return makeArray(out, outShape, dtype);
}

export function place(arr: NdArrayLike, mask: NdArrayLike, vals: unknown): void {
  const maskFlat = flatData(ravel(mask));
  const size = arr.size;
  if (maskFlat.length !== size) throw new Error(`mask size ${maskFlat.length} must match arr size ${size}`);
  const values = flatData(ravel(asNdArray(vals)));
  if (values.length === 0) throw new Error('vals must not be empty');
  let vi = 0;
  const shape = Array.from(arr.shape);
  for (let flat = 0; flat < size; flat++) {
    if (maskFlat[flat] === 0) continue;
    const idx = unflattenIndex(flat, shape);
    arr.setItemScalar(idx, values[vi % values.length]);
    vi += 1;
  }
}

export function put(
  arr: NdArrayLike,
  ind: number[] | NdArrayLike,
  v: unknown,
  mode: 'raise' | 'wrap' | 'clip' = 'raise',
): void {
  const rawIdx = Array.isArray(ind) ? ind.map((x) => Math.trunc(x)) : flatData(ravel(ind)).map((x) => Math.trunc(x));
  const idx = normalizeFlatIndices(rawIdx, arr.size, mode);
  const vals = flatData(ravel(asNdArray(v)));
  if (vals.length === 0) throw new Error('v must not be empty');
  const shape = Array.from(arr.shape);
  for (let i = 0; i < idx.length; i++) {
    arr.setItemScalar(unflattenIndex(idx[i], shape), vals[i % vals.length]);
  }
}

export function putmask(arr: NdArrayLike, mask: NdArrayLike, values: unknown): void {
  if (mask.size !== arr.size) throw new Error('mask and arr must have the same number of elements');
  const m = flatData(ravel(mask));
  const vals = flatData(ravel(asNdArray(values)));
  if (vals.length === 0) throw new Error('values must not be empty');
  const shape = Array.from(arr.shape);
  for (let i = 0; i < m.length; i++) {
    if (m[i] === 0) continue;
    arr.setItemScalar(unflattenIndex(i, shape), vals[i % vals.length]);
  }
}

export function fill_diagonal(arr: NdArrayLike, val: unknown, wrap = false): void {
  if (arr.ndim < 2) throw new Error('array must be at least 2-D');
  const shape = Array.from(arr.shape);
  let diagLen = 0;
  let indices: number[][] = [];

  if (arr.ndim === 2) {
    const [rows, cols] = shape;
    diagLen = wrap ? rows : Math.min(rows, cols);
    indices = Array.from({ length: diagLen }, (_, i) => [i, i % cols]);
  } else {
    const n = shape[0];
    if (!shape.every((d) => d === n)) {
      throw new Error('all dimensions of input must be of equal length');
    }
    diagLen = n;
    indices = Array.from({ length: diagLen }, (_, i) => new Array<number>(arr.ndim).fill(i));
  }

  const vals = flatData(ravel(asNdArray(val)));
  if (vals.length === 0) throw new Error('val must not be empty');
  for (let i = 0; i < diagLen; i++) arr.setItemScalar(indices[i], vals[i % vals.length]);
}

export function mask_indices(
  n: number,
  maskFunc: (arg0: unknown, k?: number) => NdArrayLike,
  k = 0,
): NdArrayLike[] {
  if (!Number.isInteger(n) || n < 0) throw new Error(`n must be a non-negative integer, got ${n}`);
  const probeSize = checkedJsNumberStagingSize([n, n], 'mask_indices probe');
  const probe = makeArray(new Array<number>(probeSize).fill(1), [n, n], 'bool');
  const mask = maskFunc(probe, k);
  if (!isNdArrayLike(mask) || mask.ndim !== 2 || mask.shape[0] !== n || mask.shape[1] !== n) {
    throw new Error(`mask_func must return an ndarray of shape [${n}, ${n}]`);
  }
  const rows: number[] = [];
  const cols: number[] = [];
  const data = flatData(mask);
  for (let i = 0; i < data.length; i++) {
    if (data[i] === 0) continue;
    const idx = unflattenIndex(i, [n, n]);
    rows.push(idx[0]);
    cols.push(idx[1]);
  }
  return [makeArray(rows, [rows.length], 'int32'), makeArray(cols, [cols.length], 'int32')];
}

// Ufunc domain
// ---------------------------------------------------------------------------

export {
  square,
  log2,
  log10,
  log1p,
  expm1,
  positive,
  reciprocal,
  exp2,
  arcsinh,
  arccosh,
  arctanh,
  asinh,
  acosh,
  atanh,
  trunc,
  fix,
  rint,
  sinc,
  copysign,
  logaddexp,
  logaddexp2,
  frexp,
  ldexp,
  nextafter,
  spacing,
  gcd,
  lcm,
  floor_divide,
  float_power,
  modf,
  divmod,
  sin,
  cos,
  tan,
  arcsin,
  arccos,
  arctan,
  arctan2,
  sinh,
  cosh,
  tanh,
  isfinite,
  isnan,
  isinf,
  sign,
  signbit,
  mod,
  remainder,
  fmod,
  floor,
  ceil,
  round,
  maximum,
  minimum,
  fmax,
  fmin,
  heaviside,
  real,
  imag,
  conj,
  conjugate,
  logicalAnd,
  logicalOr,
  logicalXor,
  logicalNot,
  isclose,
  allclose,
  bitwiseAnd,
  bitwiseOr,
  bitwiseXor,
  bitwiseInvert,
  leftShift,
  rightShift,
} from './p2-ufunc.js';

// Set routines
// ---------------------------------------------------------------------------

export {
  isin,
  in1d,
  intersect1d,
  union1d,
  setdiff1d,
  setxor1d,
} from './p2-setops.js';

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
  return makeArray(out, [n], a.dtype);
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
    for (let i = 1; i < args.length; i++) {
      [result] = broadcastArrays(result, args[i]);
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
  const size = checkedJsNumberStagingSize(shape, 'select output');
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
      toActiveBackendAll(processed) as unknown as InstanceType<typeof NdArray>[],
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
  return nativeConcatenate(toActiveBackendAll(prepared) as unknown as InstanceType<typeof NdArray>[], 2) as unknown as NdArrayLike;
}

export function columnStack(arrays: NdArrayLike[]): NdArrayLike {
  if (arrays.length === 0) throw new Error('need at least one array to columnStack');
  const prepared = arrays.map((a) => {
    if (a.ndim === 1) return a.reshape([a.shape[0], 1]);
    if (a.ndim === 2) return a;
    throw new Error(`columnStack expects 1-D or 2-D inputs, got ${a.ndim}-D`);
  });
  return nativeHstack(toActiveBackendAll(prepared) as unknown as InstanceType<typeof NdArray>[]) as unknown as NdArrayLike;
}

export function rowStack(arrays: NdArrayLike[]): NdArrayLike {
  return nativeVstack(toActiveBackendAll(arrays) as unknown as InstanceType<typeof NdArray>[]) as unknown as NdArrayLike;
}

export function vsplit(
  a: NdArrayLike,
  indicesOrSections: number | number[],
): NdArrayLike[] {
  if (a.ndim < 2) throw new Error('vsplit only works on arrays of 2 or more dimensions');
  if (typeof indicesOrSections === 'number') {
    return nativeSplitEqual(
      toActiveBackend(a) as unknown as InstanceType<typeof NdArray>,
      indicesOrSections,
      0,
    ) as unknown as NdArrayLike[];
  }
  return nativeSplit(
    toActiveBackend(a) as unknown as InstanceType<typeof NdArray>,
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
      toActiveBackend(a) as unknown as InstanceType<typeof NdArray>,
      indicesOrSections,
      axis,
    ) as unknown as NdArrayLike[];
  }
  return nativeSplit(
    toActiveBackend(a) as unknown as InstanceType<typeof NdArray>,
    indicesOrSections,
    axis,
  ) as unknown as NdArrayLike[];
}

export function dsplit(
  a: NdArrayLike,
  indicesOrSections: number | number[],
): NdArrayLike[] {
  if (a.ndim < 3) throw new Error('dsplit only works on arrays of 3 or more dimensions');
  if (typeof indicesOrSections === 'number') {
    return nativeSplitEqual(
      toActiveBackend(a) as unknown as InstanceType<typeof NdArray>,
      indicesOrSections,
      2,
    ) as unknown as NdArrayLike[];
  }
  return nativeSplit(
    toActiveBackend(a) as unknown as InstanceType<typeof NdArray>,
    indicesOrSections,
    2,
  ) as unknown as NdArrayLike[];
}

export function unstack(a: NdArrayLike, axis = 0): NdArrayLike[] {
  const ax = normalizeAxis(axis, a.ndim);
  const out: NdArrayLike[] = [];
  for (let i = 0; i < a.shape[ax]; i++) {
    if (typeof a.indexAxis === 'function') {
      out.push(a.indexAxis(ax, i));
      continue;
    }
    const picked = a.take([i], ax);
    out.push(squeeze(picked, ax));
  }
  return out;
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
  const dtype = result_type(a, b);
  const aFlat = flatData(ravel(castArrayToDtype(a, dtype)));
  const bFlat = flatData(ravel(castArrayToDtype(b, dtype)));
  const m = aFlat.length;
  const n = bFlat.length;
  const out = new Array<number>(m * n);
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      out[i * n + j] = aFlat[i] * bFlat[j];
    }
  }
  return makeArray(out, [m, n], dtype);
}

export function cross(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  const dtype = result_type(a, b);
  const aa = castArrayToDtype(a, dtype);
  const bb = castArrayToDtype(b, dtype);
  const aFlat = flatData(aa);
  const bFlat = flatData(bb);
  if (aFlat.length === 3 && bFlat.length === 3) {
    return makeArray([
      aFlat[1] * bFlat[2] - aFlat[2] * bFlat[1],
      aFlat[2] * bFlat[0] - aFlat[0] * bFlat[2],
      aFlat[0] * bFlat[1] - aFlat[1] * bFlat[0],
    ], [3], dtype);
  }
  if (aFlat.length === 2 && bFlat.length === 2) {
    return makeArray([aFlat[0] * bFlat[1] - aFlat[1] * bFlat[0]], [], dtype);
  }
  throw new Error('cross product requires 2-D or 3-D vectors');
}

export function kron(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  if (a.ndim !== 2 || b.ndim !== 2) throw new Error('kron requires 2-D arrays');
  const dtype = result_type(a, b);
  const aa = castArrayToDtype(a, dtype);
  const bb = castArrayToDtype(b, dtype);
  const [am, an] = aa.shape;
  const [bm, bn] = bb.shape;
  const outRows = am * bm;
  const outCols = an * bn;
  const out = new Array<number>(outRows * outCols);
  for (let i = 0; i < am; i++) {
    for (let j = 0; j < an; j++) {
      const aVal = aa.item([i, j]);
      for (let k = 0; k < bm; k++) {
        for (let l = 0; l < bn; l++) {
          out[(i * bm + k) * outCols + (j * bn + l)] = aVal * bb.item([k, l]);
        }
      }
    }
  }
  return makeArray(out, [outRows, outCols], dtype);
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
    result = nativeMatmul(toActiveBackend(result), toActiveBackend(arrays[i])) as unknown as NdArrayLike;
  }
  return result;
}

export function cond(a: NdArrayLike, p?: number | 'fro'): number {
  if (a.ndim !== 2) throw new Error('cond requires a 2-D array');
  const [u, s, vh] = baseLinalg.svd(a);
  void u; void vh;
  const sData = flatData(s);
  if (sData.length === 0) return Number.POSITIVE_INFINITY;
  const [sMin, sMax] = minMaxNumbers(sData, 0, 0);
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

export function vdot(a: NdArrayLike, b: NdArrayLike): number {
  if (typeof nativeKernelVdot === 'function') {
    return nativeKernelVdot(toActiveBackend(a), toActiveBackend(b)) as number;
  }
  const av = flatData(ravel(a));
  const bv = flatData(ravel(b));
  if (av.length !== bv.length) {
    throw new Error(`vdot requires vectors of the same length, got ${av.length} and ${bv.length}`);
  }
  let acc = 0;
  for (let i = 0; i < av.length; i++) acc += av[i] * bv[i];
  return acc;
}

export function inner(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  if (a.ndim === 0 || b.ndim === 0) return makeArray([a.item([]) * b.item([])], [], 'float64');
  if (a.shape[a.ndim - 1] !== b.shape[b.ndim - 1]) {
    throw new Error('inner: last dimensions must match');
  }
  return tensordot(a, b, [[a.ndim - 1], [b.ndim - 1]]);
}

export function vecdot(
  a: NdArrayLike,
  b: NdArrayLike,
  axis = -1,
): number | NdArrayLike {
  if (typeof nativeKernelVecdot === 'function') {
    const out = nativeKernelVecdot(toActiveBackend(a), toActiveBackend(b), axis) as NdArrayLike;
    return out.ndim === 0 ? out.item([]) : out;
  }
  const axA = normalizeAxis(axis, a.ndim);
  const axB = normalizeAxis(axis, b.ndim);
  if (a.shape[axA] !== b.shape[axB]) {
    throw new Error(`vecdot: axis dimensions must match, got ${a.shape[axA]} and ${b.shape[axB]}`);
  }
  const ma = moveaxis(a, axA, -1);
  const mb = moveaxis(b, axB, -1);
  const sa = Array.from(ma.shape);
  const sb = Array.from(mb.shape);
  const tail = sa[sa.length - 1];
  const pa = sa.slice(0, -1);
  const pb = sb.slice(0, -1);
  if (pa.length !== pb.length || pa.some((d, i) => d !== pb[i])) {
    throw new Error('vecdot currently requires broadcast-equal non-contracted dimensions');
  }
  const outer = product(pa);
  const av = flatData(ma);
  const bv = flatData(mb);
  const out = new Array<number>(outer);
  for (let o = 0; o < outer; o++) {
    let acc = 0;
    const base = o * tail;
    for (let i = 0; i < tail; i++) acc += av[base + i] * bv[base + i];
    out[o] = acc;
  }
  if (pa.length === 0) return out[0];
  return makeArray(out, pa, 'float64');
}

export function matvec(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return nativeMatmul(toActiveBackend(a), toActiveBackend(b)) as unknown as NdArrayLike;
}

export function vecmat(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return nativeMatmul(toActiveBackend(a), toActiveBackend(b)) as unknown as NdArrayLike;
}

export function einsum_path(
  equation: string,
  ...operands: NdArrayLike[]
): [string[], string] {
  const path = ['einsum_path', ...operands.map((_, i) => String(i))];
  const summary = `einsum_path(${equation}): greedy path over ${operands.length} operands`;
  return [path, summary];
}

export function slogdet(a: NdArrayLike): { sign: number; logabsdet: number } {
  const detVal = baseLinalg.det(a);
  if (Number.isNaN(detVal)) return { sign: Number.NaN, logabsdet: Number.NaN };
  if (detVal === 0) return { sign: 0, logabsdet: Number.NEGATIVE_INFINITY };
  return { sign: detVal > 0 ? 1 : -1, logabsdet: Math.log(Math.abs(detVal)) };
}

export function matrix_power(a: NdArrayLike, n: number): NdArrayLike {
  if (!Number.isInteger(n)) throw new Error(`matrix_power exponent must be integer, got ${n}`);
  if (a.ndim !== 2 || a.shape[0] !== a.shape[1]) {
    throw new Error('matrix_power requires a square 2-D array');
  }
  const size = a.shape[0];
  if (n === 0) {
    const out = new Array<number>(size * size).fill(0);
    for (let i = 0; i < size; i++) out[i * size + i] = 1;
    return makeArray(out, [size, size], 'float64');
  }
  if (n < 0) return matrix_power(baseLinalg.inv(a), -n);

  let base = a;
  let exp = n;
  let result = matrix_power(a, 0);
  while (exp > 0) {
    if ((exp & 1) === 1) result = nativeMatmul(toActiveBackend(result), toActiveBackend(base)) as unknown as NdArrayLike;
    exp >>= 1;
    if (exp > 0) base = nativeMatmul(toActiveBackend(base), toActiveBackend(base)) as unknown as NdArrayLike;
  }
  return result;
}

export function tensorinv(a: NdArrayLike, ind = 2): NdArrayLike {
  if (!Number.isInteger(ind)) throw new Error(`tensorinv: ind must be an integer, got ${ind}`);
  const rank = a.ndim;
  const split = ind < 0 ? ind + rank : ind;
  if (split <= 0 || split >= rank) throw new Error(`tensorinv: ind must be in (0, ndim), got ${ind}`);
  const left = Array.from(a.shape.slice(0, split));
  const right = Array.from(a.shape.slice(split));
  const leftSize = product(left);
  const rightSize = product(right);
  if (leftSize !== rightSize) {
    throw new Error(`tensorinv: product of first axes (${leftSize}) must equal product of remaining axes (${rightSize})`);
  }
  const inv = baseLinalg.inv(a.reshape([leftSize, rightSize]));
  return inv.reshape([...right, ...left]);
}

export function tensorsolve(
  a: NdArrayLike,
  b: NdArrayLike,
  axes?: number[],
): NdArrayLike {
  const base = axes && axes.length > 0 ? transposeWithAxes(a, axes) : a;
  if (base.ndim < 2) throw new Error('tensorsolve requires an array with ndim >= 2');
  const bShape = Array.from(b.shape);
  const bSize = product(bShape);
  let split = 0;
  let leftSize = 1;
  for (let i = 0; i <= base.ndim; i++) {
    if (leftSize === bSize) {
      split = i;
      break;
    }
    if (i < base.ndim) leftSize *= base.shape[i];
  }
  if (leftSize !== bSize || split <= 0 || split >= base.ndim) {
    throw new Error('tensorsolve could not infer a valid split matching b shape');
  }
  const rightShape = Array.from(base.shape.slice(split));
  const rightSize = product(rightShape);
  if (leftSize !== rightSize) {
    throw new Error('tensorsolve requires square reshaped system');
  }
  const a2 = base.reshape([leftSize, rightSize]);
  const b2 = b.reshape([leftSize]);
  const x = baseLinalg.solve(a2, b2);
  return x.reshape(rightShape);
}

export function matrix_norm(
  x: NdArrayLike,
  ord: number | string = 'fro',
): number {
  return baseLinalg.norm(x, String(ord));
}

export function vector_norm(
  x: NdArrayLike,
  ord: number | string = 2,
): number {
  return baseLinalg.norm(ravel(x), String(ord));
}

export function svdvals(a: NdArrayLike): NdArrayLike {
  const [, s] = baseLinalg.svd(a);
  return s;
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
  slogdet,
  matrix_power,
  tensorinv,
  tensorsolve,
  matrix_norm,
  vector_norm,
  svdvals,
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

function applyNativeRandomState(stateArr: NdArrayLike): void {
  const state = flatData(stateArr);
  const nextSeed = Math.trunc(state[0]) >>> 0;
  rngState = nextSeed || 1;
  const spare = state[1];
  spareGaussian = Number.isNaN(spare) ? null : spare;
}

function parseShape(shape: number | number[] | undefined): number[] {
  if (shape === undefined) return [];
  const out = typeof shape === 'number' ? [shape] : shape.slice();
  return validateShapeVector(out, 'shape');
}

const INT32_MIN = -0x8000_0000;

function validateIntegerSamplingRange(
  low: number,
  highExclusive: number,
  dtype: DTypeLike | string,
): void {
  const ranges: Partial<Record<DTypeLike, readonly [number, number]>> = {
    bool: [0, 1],
    int8: [-0x80, 0x7f],
    int16: [-0x8000, 0x7fff],
    int32: [INT32_MIN, INT32_MAX],
    int64: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
    uint8: [0, 0xff],
    uint16: [0, 0xffff],
    uint32: [0, 0xffff_ffff],
    uint64: [0, Number.MAX_SAFE_INTEGER],
  };
  const range = ranges[dtype as DTypeLike];
  if (range === undefined) return;
  const [minimum, maximum] = range;
  if (low < minimum || highExclusive > maximum + 1) {
    throw new Error(
      `integer sampling range [${low}, ${highExclusive}) is outside ${dtype}'s `
      + `representable range [${minimum}, ${maximum}]`,
    );
  }
}

function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) throw new Error(`${name} must be finite, got ${value}`);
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
    rngState = (parseInteger(s, 'seed') >>> 0) || 1;
    spareGaussian = null;
  },

  rand(...shape: number[]): NdArrayLike {
    const shp = parseShape(shape.length === 0 ? [] : shape);
    const size = checkedJsNumberStagingSize(shp, 'random.rand output');
    // Keep seeded JS generation for small arrays, then cross the active backend
    // boundary so random factories have the same public identity as all others.
    if (size <= 8192) {
      const out = new Float64Array(size);
      for (let i = 0; i < size; i++) out[i] = nextUniform();
      return makeF64Array(out, shp.length === 0 ? [] : shp);
    }
    if (typeof nativeKernelRandomRand === 'function') {
      const [data, state] = nativeKernelRandomRand(size, rngState, spareGaussian) as NdArrayLike[];
      applyNativeRandomState(state);
      return data.reshape(shp.length === 0 ? [] : shp);
    }
    const data = new Array<number>(size);
    for (let i = 0; i < size; i++) data[i] = nextUniform();
    return makeArray(data, shp, 'float64');
  },

  randn(...shape: number[]): NdArrayLike {
    const shp = parseShape(shape.length === 0 ? [] : shape);
    const size = checkedJsNumberStagingSize(shp, 'random.randn output');
    if (typeof nativeKernelRandomRandn === 'function') {
      const [data, state] = nativeKernelRandomRandn(size, rngState, spareGaussian) as NdArrayLike[];
      applyNativeRandomState(state);
      return data.reshape(shp.length === 0 ? [] : shp);
    }
    const data = new Array<number>(size);
    for (let i = 0; i < size; i++) data[i] = nextNormal();
    return makeArray(data, shp, 'float64');
  },

  randint(low: number, high?: number, shape?: number | number[]): NdArrayLike {
    let lo = parseInteger(low, 'low');
    let hi = high === undefined ? lo : parseInteger(high, 'high');
    if (high === undefined) lo = 0;
    if (!(hi > lo)) throw new Error(`randint requires high > low, got low=${lo}, high=${hi}`);
    validateIntegerSamplingRange(lo, hi, 'int32');
    const shp = parseShape(shape);
    const size = checkedJsNumberStagingSize(shp, 'random.randint output');
    if (typeof nativeKernelRandomRandint === 'function') {
      const [data, state] = nativeKernelRandomRandint(lo, hi, size, rngState, spareGaussian) as NdArrayLike[];
      applyNativeRandomState(state);
      return data.reshape(shp.length === 0 ? [] : shp);
    }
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
      if (!Number.isSafeInteger(a) || a <= 0) throw new Error('choice(a): integer a must be > 0');
      checkedJsNumberStagingSize([a], 'random.choice population');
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
    const n = checkedJsNumberStagingSize(
      shp.length === 0 ? [1] : shp,
      'random.choice output',
    );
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
    if (typeof x === 'number') {
      const n = parseInteger(x, 'x');
      if (n < 0) throw new Error(`x must be non-negative, got ${x}`);
      checkedJsNumberStagingSize([n], 'random.permutation output');
      const data = Array.from({ length: n }, (_, i) => i);
      // Fisher-Yates shuffle
      for (let i = data.length - 1; i > 0; i--) {
        const j = Math.floor(nextUniform() * (i + 1));
        [data[i], data[j]] = [data[j], data[i]];
      }
      return makeArray(data, [data.length], 'int32');
    }

    if (x.ndim === 0) {
      throw new Error('permutation requires an integer or an array with at least 1 dimension');
    }
    const n = x.shape[0];
    checkedJsNumberStagingSize([n], 'random.permutation scratch');
    const perm = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(nextUniform() * (i + 1));
      [perm[i], perm[j]] = [perm[j], perm[i]];
    }

    if (x.ndim === 1) {
      const out = new Array<number>(n);
      for (let i = 0; i < n; i++) out[i] = x.item([perm[i]]);
      return makeArray(out, [n], x.dtype);
    }

    const out = x.copy();
    for (let i = 0; i < n; i++) {
      const src = x.getItem(`${perm[i]}, ...`).copy();
      out.setSliceArray(`${i}, ...`, src);
    }
    return out;
  },

  normal(loc = 0, scale = 1, shape?: number | number[]): NdArrayLike {
    assertFinite(loc, 'loc');
    assertFinite(scale, 'scale');
    if (scale < 0) throw new Error(`scale must be non-negative, got ${scale}`);
    const shp = parseShape(shape);
    const size = checkedJsNumberStagingSize(
      shp.length === 0 ? [1] : shp,
      'random.normal output',
    );
    const data = new Array<number>(size);
    for (let i = 0; i < size; i++) data[i] = loc + scale * nextNormal();
    return makeArray(data, shp.length === 0 ? [] : shp, 'float64');
  },

  uniform(low = 0, high = 1, shape?: number | number[]): NdArrayLike {
    assertFinite(low, 'low');
    assertFinite(high, 'high');
    const shp = parseShape(shape);
    const size = checkedJsNumberStagingSize(
      shp.length === 0 ? [1] : shp,
      'random.uniform output',
    );
    const data = new Array<number>(size);
    for (let i = 0; i < size; i++) data[i] = low + (high - low) * nextUniform();
    return makeArray(data, shp.length === 0 ? [] : shp, 'float64');
  },

  binomial(n: number, p: number, shape?: number | number[]): NdArrayLike {
    const nInt = parseInteger(n, 'n');
    if (nInt < 0) throw new Error(`n must be non-negative, got ${n}`);
    assertFinite(p, 'p');
    if (p < 0 || p > 1) throw new Error(`p must be in [0, 1], got ${p}`);
    const shp = parseShape(shape);
    const size = checkedJsNumberStagingSize(
      shp.length === 0 ? [1] : shp,
      'random.binomial output',
    );
    const data = new Array<number>(size);
    for (let s = 0; s < size; s++) {
      let successes = 0;
      for (let t = 0; t < nInt; t++) {
        if (nextUniform() < p) successes++;
      }
      data[s] = successes;
    }
    return makeArray(data, shp.length === 0 ? [] : shp, 'int32');
  },

  poisson(lam = 1, shape?: number | number[]): NdArrayLike {
    assertFinite(lam, 'lam');
    if (lam < 0) throw new Error(`lam must be non-negative, got ${lam}`);
    const shp = parseShape(shape);
    const size = checkedJsNumberStagingSize(
      shp.length === 0 ? [1] : shp,
      'random.poisson output',
    );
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
    assertFinite(a, 'a');
    assertFinite(b, 'b');
    if (!(a > 0)) throw new Error(`a must be positive, got ${a}`);
    if (!(b > 0)) throw new Error(`b must be positive, got ${b}`);
    const shp = parseShape(shape);
    const size = checkedJsNumberStagingSize(
      shp.length === 0 ? [1] : shp,
      'random.beta output',
    );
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
    assertFinite(shapePar, 'shape');
    assertFinite(scale, 'scale');
    if (!(shapePar > 0)) throw new Error(`shape must be positive, got ${shapePar}`);
    if (scale < 0) throw new Error(`scale must be non-negative, got ${scale}`);
    const shp = parseShape(shape);
    const size = checkedJsNumberStagingSize(
      shp.length === 0 ? [1] : shp,
      'random.gamma output',
    );
    const data = new Array<number>(size);
    for (let s = 0; s < size; s++) {
      data[s] = gammaVariate(shapePar) * scale;
    }
    return makeArray(data, shp.length === 0 ? [] : shp, 'float64');
  },

  exponential(scale = 1, shape?: number | number[]): NdArrayLike {
    assertFinite(scale, 'scale');
    if (!(scale > 0)) throw new Error(`scale must be positive, got ${scale}`);
    const shp = parseShape(shape);
    const size = checkedJsNumberStagingSize(
      shp.length === 0 ? [1] : shp,
      'random.exponential output',
    );
    if (typeof nativeKernelRandomExponential === 'function') {
      const [data, state] = nativeKernelRandomExponential(
        scale,
        size,
        rngState,
        spareGaussian,
      ) as NdArrayLike[];
      applyNativeRandomState(state);
      return data.reshape(shp.length === 0 ? [] : shp);
    }
    const data = new Array<number>(size);
    for (let i = 0; i < size; i++) {
      const u = Math.max(nextUniform(), Number.MIN_VALUE);
      data[i] = -Math.log(u) * scale;
    }
    return makeArray(data, shp.length === 0 ? [] : shp, 'float64');
  },

  standard_t(df: number, shape?: number | number[]): NdArrayLike {
    assertFinite(df, 'df');
    if (!(df > 0)) throw new Error(`df must be positive, got ${df}`);
    const shp = parseShape(shape);
    const size = checkedJsNumberStagingSize(
      shp.length === 0 ? [1] : shp,
      'random.standard_t output',
    );
    if (typeof nativeKernelRandomStandardT === 'function') {
      const [data, state] = nativeKernelRandomStandardT(
        df,
        size,
        rngState,
        spareGaussian,
      ) as NdArrayLike[];
      applyNativeRandomState(state);
      return data.reshape(shp.length === 0 ? [] : shp);
    }
    const data = new Array<number>(size);
    for (let i = 0; i < size; i++) {
      const z = nextNormal();
      const chi2 = 2 * gammaVariate(df / 2);
      data[i] = z / Math.sqrt(chi2 / df);
    }
    return makeArray(data, shp.length === 0 ? [] : shp, 'float64');
  },

  multivariate_normal(
    mean: NdArrayLike | number[],
    cov: NdArrayLike | number[][],
    size?: number | number[],
  ): NdArrayLike {
    const meanArr = Array.isArray(mean) ? makeArray(mean, [mean.length], 'float64') : mean;
    const covArr = isNdArrayLike(cov) ? cov : asNdArray(cov, 'float64');
    if (meanArr.ndim !== 1) throw new Error('multivariate_normal: mean must be 1-D');
    if (covArr.ndim !== 2) throw new Error('multivariate_normal: cov must be 2-D');
    const d = meanArr.shape[0];
    if (covArr.shape[0] !== d || covArr.shape[1] !== d) {
      throw new Error(`multivariate_normal: cov shape must be [${d}, ${d}]`);
    }
    const shp = parseShape(size);
    const samples = checkedShapeProduct(
      shp.length === 0 ? [1] : shp,
      'random.multivariate_normal sample shape',
    );
    const outShape = shp.length === 0 ? [d] : [...shp, d];
    checkedJsNumberStagingSize(outShape, 'random.multivariate_normal output');

    if (typeof nativeKernelRandomMultivariateNormal === 'function') {
      const [nativeOut, state] = nativeKernelRandomMultivariateNormal(
        toActiveBackend(meanArr),
        toActiveBackend(covArr),
        samples,
        rngState,
        spareGaussian,
      ) as NdArrayLike[];
      applyNativeRandomState(state);
      return nativeOut.reshape(outShape);
    }

    const out = new Array<number>(samples * d);

    const L = baseLinalg.cholesky(covArr);
    const lData = flatData(L);
    const mu = flatData(meanArr);
    for (let s = 0; s < samples; s++) {
      const z = new Array<number>(d);
      for (let i = 0; i < d; i++) z[i] = nextNormal();
      for (let i = 0; i < d; i++) {
        let acc = 0;
        for (let j = 0; j <= i; j++) acc += lData[i * d + j] * z[j];
        out[s * d + i] = mu[i] + acc;
      }
    }
    return makeArray(out, outShape, 'float64');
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

// FFT compatibility exports
export {
  fft,
  ifft,
  rfft,
  irfft,
  fftfreq,
  rfftfreq,
  fftshift,
  ifftshift,
  fft2,
  ifft2,
  fftn,
  ifftn,
  rfftn,
  irfftn,
  hfft,
  ihfft,
} from './p2-fft.js';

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

// ---------------------------------------------------------------------------
// Phase H: Dtype utilities — finfo, iinfo, can_cast, promote_types, result_type
// ---------------------------------------------------------------------------

export interface FInfoResult {
  dtype: string;
  bits: number;
  eps: number;
  max: number;
  min: number;
  smallest_normal: number;
  smallest_subnormal: number;
  machep: number;
  maxexp: number;
  minexp: number;
  negep: number;
  nexp: number;
  nmant: number;
  precision: number;
  resolution: number;
  tiny: number;
}

export interface IInfoResult {
  dtype: string;
  bits: number;
  min: number;
  max: number;
}

const FINFO_DATA: Record<string, FInfoResult> = {
  float16: {
    dtype: 'float16', bits: 16, eps: 9.765625e-4, max: 65504, min: -65504,
    smallest_normal: 6.103515625e-5, smallest_subnormal: 5.960464477539063e-8,
    machep: -10, maxexp: 16, minexp: -14, negep: -11, nexp: 5, nmant: 10,
    precision: 3, resolution: 1e-3, tiny: 6.103515625e-5,
  },
  float32: {
    dtype: 'float32', bits: 32, eps: 1.1920928955078125e-7, max: 3.4028235e+38, min: -3.4028235e+38,
    smallest_normal: 1.1754944e-38, smallest_subnormal: 1.4012985e-45,
    machep: -23, maxexp: 128, minexp: -126, negep: -24, nexp: 8, nmant: 23,
    precision: 6, resolution: 1e-6, tiny: 1.1754944e-38,
  },
  float64: {
    dtype: 'float64', bits: 64, eps: 2.220446049250313e-16, max: 1.7976931348623157e+308, min: -1.7976931348623157e+308,
    smallest_normal: 2.2250738585072014e-308, smallest_subnormal: 5e-324,
    machep: -52, maxexp: 1024, minexp: -1022, negep: -53, nexp: 11, nmant: 52,
    precision: 15, resolution: 1e-15, tiny: 2.2250738585072014e-308,
  },
};

const IINFO_DATA: Record<string, IInfoResult> = {
  int8:   { dtype: 'int8',   bits: 8,  min: -128,                   max: 127 },
  int16:  { dtype: 'int16',  bits: 16, min: -32768,                 max: 32767 },
  int32:  { dtype: 'int32',  bits: 32, min: -2147483648,            max: 2147483647 },
  int64:  { dtype: 'int64',  bits: 64, min: -9223372036854775808,   max: 9223372036854775807 },
  uint8:  { dtype: 'uint8',  bits: 8,  min: 0,                     max: 255 },
  uint16: { dtype: 'uint16', bits: 16, min: 0,                     max: 65535 },
  uint32: { dtype: 'uint32', bits: 32, min: 0,                     max: 4294967295 },
  uint64: { dtype: 'uint64', bits: 64, min: 0,                     max: 18446744073709551615 },
  bool:   { dtype: 'bool',   bits: 1,  min: 0,                     max: 1 },
};

export function finfo(dtype: string): FInfoResult {
  const info = FINFO_DATA[dtype];
  if (!info) throw new Error(`finfo not available for dtype '${dtype}'`);
  return { ...info };
}

export function iinfo(dtype: string): IInfoResult {
  const info = IINFO_DATA[dtype];
  if (!info) throw new Error(`iinfo not available for dtype '${dtype}'`);
  return { ...info };
}

export function promote_types(type1: string, type2: string): string {
  return promoteTypes(type1, type2);
}

export function result_type(...args: (string | NdArrayLike)[]): string {
  if (args.length === 0) throw new Error('result_type requires at least one argument');
  const dtypes = args.map((a) => (typeof a === 'string' ? a : String(a.dtype)));
  let result = dtypes[0];
  for (let i = 1; i < dtypes.length; i++) {
    result = promote_types(result, dtypes[i]);
  }
  return result;
}

export function can_cast(from: string, to: string, casting: 'no' | 'equiv' | 'safe' | 'same_kind' | 'unsafe' = 'safe'): boolean {
  return canCast(from, to, casting);
}

// Pointer-sized integer aliases
export const intp = 'int32' as const;
export const uintp = 'uint32' as const;

// ---------------------------------------------------------------------------
// Phase H: Reduction axis/keepdims extensions
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Phase H: Counting helpers — bincount, digitize, histogram2d, histogramdd
// ---------------------------------------------------------------------------





// ---------------------------------------------------------------------------
// Phase I: Sorting — sort_complex
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Phase I: Linalg — diagonal
// ---------------------------------------------------------------------------

export function linalgDiagonal(a: NdArrayLike, offset = 0): NdArrayLike {
  if (a.ndim !== 2) throw new Error(`linalg.diagonal requires a 2-D array, got ${a.ndim}-D`);
  const [rows, cols] = a.shape;
  const out: number[] = [];
  for (let i = 0; i < rows; i++) {
    const j = i + offset;
    if (j >= 0 && j < cols) out.push(a.item([i, j]));
  }
  return makeArray(out, [out.length], a.dtype);
}

// ---------------------------------------------------------------------------
// Phase I: Random — Generator / default_rng adapter
// ---------------------------------------------------------------------------

export class Generator {
  private _state: number;
  private _spare: number | null = null;

  constructor(seed?: number) {
    const parsedSeed = seed === undefined ? undefined : parseInteger(seed, 'seed');
    this._state = parsedSeed !== undefined ? ((parsedSeed >>> 0) || 1) : (0x1a2b3c4d >>> 0);
  }

  private _nextU32(): number {
    this._state ^= (this._state << 13) >>> 0;
    this._state ^= this._state >>> 17;
    this._state ^= (this._state << 5) >>> 0;
    return this._state >>> 0;
  }

  private _nextUniform(): number {
    return this._nextU32() / 0x1_0000_0000;
  }

  private _nextNormal(): number {
    if (this._spare !== null) {
      const out = this._spare;
      this._spare = null;
      return out;
    }
    const u1 = Math.max(this._nextUniform(), Number.MIN_VALUE);
    const u2 = this._nextUniform();
    const r = Math.sqrt(-2 * Math.log(u1));
    const theta = 2 * Math.PI * u2;
    this._spare = r * Math.sin(theta);
    return r * Math.cos(theta);
  }

  random(shape?: number | number[]): NdArrayLike {
    const shp = parseShape(shape);
    const size = checkedJsNumberStagingSize(shp.length === 0 ? [1] : shp, 'Generator.random output');
    const data = new Array<number>(size);
    for (let i = 0; i < size; i++) data[i] = this._nextUniform();
    return makeArray(data, shp.length === 0 ? [] : shp, 'float64');
  }

  standard_normal(shape?: number | number[]): NdArrayLike {
    const shp = parseShape(shape);
    const size = checkedJsNumberStagingSize(shp.length === 0 ? [1] : shp, 'Generator.standard_normal output');
    const data = new Array<number>(size);
    for (let i = 0; i < size; i++) data[i] = this._nextNormal();
    return makeArray(data, shp.length === 0 ? [] : shp, 'float64');
  }

  integers(
    low: number,
    high?: number,
    size?: number | number[],
    opts: { dtype?: DTypeLike | string; endpoint?: boolean } = {},
  ): NdArrayLike {
    let lo = parseInteger(low, 'low');
    let hi = high === undefined ? lo : parseInteger(high, 'high');
    if (high === undefined) lo = 0;
    if (opts.endpoint) hi = parseInteger(hi + 1, 'inclusive high bound');
    if (!(hi > lo)) throw new Error(`integers requires high > low, got low=${lo}, high=${hi}`);
    const dtype = opts.dtype ?? 'int32';
    validateIntegerSamplingRange(lo, hi, dtype);
    const shp = parseShape(size);
    const total = checkedJsNumberStagingSize(shp.length === 0 ? [1] : shp, 'Generator.integers output');
    const data = new Array<number>(total);
    const span = hi - lo;
    for (let i = 0; i < total; i++) data[i] = lo + Math.floor(this._nextUniform() * span);
    return makeArray(data, shp.length === 0 ? [] : shp, dtype);
  }

  choice(
    a: number | MaybeNdArray,
    size?: number | number[],
    replace = true,
    p?: number[],
    axis = 0,
    shuffle = true,
  ): NdArrayLike {
    let population: number[];
    let dtype: DTypeLike | string = 'float64';
    if (typeof a === 'number') {
      if (!Number.isSafeInteger(a) || a <= 0) throw new Error('choice(a): integer a must be > 0');
      checkedJsNumberStagingSize([a], 'Generator.choice population');
      population = Array.from({ length: a }, (_, i) => i);
      dtype = 'int32';
    } else if (isNdArrayLike(a)) {
      if (a.ndim === 0) throw new Error('choice requires non-scalar input when passing an array');
      const ax = normalizeAxis(axis, a.ndim);
      if (ax !== 0) {
        const moved = moveaxis(a, ax, 0);
        const sampled = this.choice(moved, size, replace, p, 0, shuffle);
        return moveaxis(sampled, 0, ax);
      }
      if (a.ndim === 1) {
        population = flatData(a);
        dtype = a.dtype;
      } else {
        const rowCount = a.shape[0];
        const sampleCount = product(Array.from(a.shape.slice(1)));
        const src = flatData(a);
        const rows: number[][] = [];
        for (let r = 0; r < rowCount; r++) {
          rows.push(src.slice(r * sampleCount, (r + 1) * sampleCount));
        }
        const picks = this.choice(rowCount, size, replace, p, 0, shuffle);
        const pickIdx = flatData(ravel(picks)).map((v) => Math.trunc(v));
        const outRows = pickIdx.map((idx) => rows[idx]);
        const outShape = (size === undefined ? [] : parseShape(size)).concat(Array.from(a.shape.slice(1)));
        const out = outRows.flat();
        return makeArray(out, outShape, a.dtype);
      }
    } else {
      population = a.slice();
    }

    const shp = parseShape(size);
    const n = checkedJsNumberStagingSize(shp.length === 0 ? [1] : shp, 'Generator.choice output');
    if (population.length === 0 && n > 0) {
      throw new Error('a cannot be empty unless no samples are taken');
    }
    if (!replace && n > population.length) {
      throw new Error('cannot take a larger sample than population when replace=false');
    }
    const prob = p ? validateProbabilities(p, population.length) : undefined;
    const drawCategoricalLocal = (weights: readonly number[]): number => {
      const total = weights.reduce((acc, w) => acc + w, 0);
      const t = this._nextUniform() * total;
      let acc = 0;
      for (let i = 0; i < weights.length; i++) {
        acc += weights[i];
        if (t <= acc) return i;
      }
      return weights.length - 1;
    };
    const weightedWithoutReplacementLocal = (weights: readonly number[], count: number): number[] => {
      const positive = weights.reduce((acc, w) => acc + (w > 0 ? 1 : 0), 0);
      if (count > positive) {
        throw new Error('cannot take a larger sample than the number of non-zero probabilities when replace=false');
      }
      const keys = weights.map((w, idx) => {
        if (w <= 0) return { idx, key: Number.POSITIVE_INFINITY };
        const u = Math.max(this._nextUniform(), Number.MIN_VALUE);
        return { idx, key: -Math.log(u) / w };
      });
      keys.sort((a0, b0) => a0.key - b0.key);
      return keys.slice(0, count).map((x) => x.idx);
    };
    const out = new Array<number>(n);

    if (replace) {
      for (let i = 0; i < n; i++) {
        const idx = prob ? drawCategoricalLocal(prob) : Math.floor(this._nextUniform() * population.length);
        out[i] = population[idx];
      }
    } else if (prob) {
      const picks = weightedWithoutReplacementLocal(prob, n);
      for (let i = 0; i < n; i++) out[i] = population[picks[i]];
      if (shuffle) {
        for (let i = out.length - 1; i > 0; i--) {
          const j = Math.floor(this._nextUniform() * (i + 1));
          [out[i], out[j]] = [out[j], out[i]];
        }
      }
    } else {
      const pool = population.slice();
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(this._nextUniform() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      for (let i = 0; i < n; i++) out[i] = pool[i];
      if (!shuffle) out.sort((x, y) => x - y);
    }

    return makeArray(out, shp.length === 0 ? [] : shp, dtype);
  }

  normal(loc = 0, scale = 1, size?: number | number[]): NdArrayLike {
    assertFinite(loc, 'loc');
    assertFinite(scale, 'scale');
    if (scale < 0) throw new Error(`scale must be non-negative, got ${scale}`);
    const shp = parseShape(size);
    const total = checkedJsNumberStagingSize(shp.length === 0 ? [1] : shp, 'Generator.normal output');
    const data = new Array<number>(total);
    for (let i = 0; i < total; i++) data[i] = loc + scale * this._nextNormal();
    return makeArray(data, shp.length === 0 ? [] : shp, 'float64');
  }

  uniform(low = 0, high = 1, size?: number | number[]): NdArrayLike {
    assertFinite(low, 'low');
    assertFinite(high, 'high');
    const shp = parseShape(size);
    const total = checkedJsNumberStagingSize(shp.length === 0 ? [1] : shp, 'Generator.uniform output');
    const data = new Array<number>(total);
    for (let i = 0; i < total; i++) data[i] = low + (high - low) * this._nextUniform();
    return makeArray(data, shp.length === 0 ? [] : shp, 'float64');
  }

  bytes(length: number): Uint8Array {
    const n = parseInteger(length, 'length');
    if (n < 0) throw new Error(`length must be non-negative, got ${length}`);
    if (n > MAX_ARRAY_BYTES) {
      throw new Error(`Generator.bytes output exceeds ndarx's temporary per-array limit of ${MAX_ARRAY_BYTES} bytes`);
    }
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) out[i] = this._nextU32() & 0xff;
    return out;
  }

  spawn(n: number): Generator[] {
    const count = parseInteger(n, 'n');
    if (count < 0) throw new Error(`n must be non-negative, got ${n}`);
    checkedJsNumberStagingSize([count], 'Generator.spawn output');
    const out: Generator[] = [];
    for (let i = 0; i < count; i++) {
      out.push(new Generator(this._nextU32()));
    }
    return out;
  }

  permuted(x: NdArrayLike, axis = 0): NdArrayLike {
    if (x.ndim === 0) throw new Error('permuted requires an array with at least 1 dimension');
    const ax = normalizeAxis(axis, x.ndim);
    const src = ax === 0 ? x : moveaxis(x, ax, 0);
    const rows = src.shape[0];
    const rowSize = product(Array.from(src.shape.slice(1)));
    const data = flatData(src);
    const order = Array.from({ length: rows }, (_, i) => i);
    for (let i = rows - 1; i > 0; i--) {
      const j = Math.floor(this._nextUniform() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const out = new Array<number>(data.length);
    for (let r = 0; r < rows; r++) {
      const srcRow = order[r];
      for (let c = 0; c < rowSize; c++) {
        out[r * rowSize + c] = data[srcRow * rowSize + c];
      }
    }
    const permuted = makeArray(out, Array.from(src.shape), src.dtype);
    return ax === 0 ? permuted : moveaxis(permuted, 0, ax);
  }
}

export function default_rng(seed?: number): Generator {
  return new Generator(seed);
}

// ---------------------------------------------------------------------------
// Phase I: I/O long tail — savez, loadtxt/savetxt, genfromtxt
// ---------------------------------------------------------------------------

export function savez(path: string, arrays: Record<string, NdArrayLike>): void {
  const payload: Record<string, SavePayloadV1> = {};
  for (const [key, a] of Object.entries(arrays)) {
    payload[key] = {
      format: 'ndarx.save.v1',
      shape: Array.from(a.shape),
      dtype: String(a.dtype),
      data: flatData(a).map(encodeNumberForSave),
    };
  }
  writeFileSync(path, JSON.stringify({ format: 'ndarx.savez.v1', arrays: payload }));
}

export function savez_compressed(path: string, arrays: Record<string, NdArrayLike>): void {
  const payload: Record<string, SavePayloadV1> = {};
  for (const [key, a] of Object.entries(arrays)) {
    payload[key] = {
      format: 'ndarx.save.v1',
      shape: Array.from(a.shape),
      dtype: String(a.dtype),
      data: flatData(a).map(encodeNumberForSave),
    };
  }
  const raw = JSON.stringify({ format: 'ndarx.savez.v1', arrays: payload });
  writeFileSync(path, gzipSync(raw));
}

function parseSavezFile(path: string): { format?: string; arrays?: Record<string, Partial<SavePayloadV1>> } {
  const buf = readFileSync(path);
  let parsed: { format?: string; arrays?: Record<string, Partial<SavePayloadV1>> };
  try {
    parsed = JSON.parse(buf.toString('utf8')) as { format?: string; arrays?: Record<string, Partial<SavePayloadV1>> };
  } catch {
    parsed = JSON.parse(gunzipSync(buf).toString('utf8')) as { format?: string; arrays?: Record<string, Partial<SavePayloadV1>> };
  }
  if (parsed.format !== 'ndarx.savez.v1' || !parsed.arrays) {
    throw new Error('loadz() expected ndarx.savez.v1 file');
  }
  return parsed;
}

function validateSaveEntry(key: string, entry: Partial<SavePayloadV1>): void {
  if (!Array.isArray(entry.shape) || !Array.isArray(entry.data) || typeof entry.dtype !== 'string') {
    throw new Error(`loadz() file is malformed for key '${key}'`);
  }
  if (!entry.shape.every((d) => Number.isInteger(d) && d >= 0)) {
    throw new Error(`loadz() file is malformed for key '${key}': shape must be an array of non-negative integers`);
  }
  const expectedSize = entry.shape.length === 0 ? 1 : entry.shape.reduce((a, b) => a * b, 1);
  if (entry.data.length !== expectedSize) {
    throw new Error(
      `loadz() file is malformed for key '${key}': data length ${entry.data.length} does not match shape [${entry.shape}] (expected ${expectedSize} elements)`,
    );
  }
}

export class NpzFile {
  private readonly entries: Record<string, Partial<SavePayloadV1>>;
  private readonly cache = new Map<string, NdArrayLike>();

  constructor(path: string) {
    const parsed = parseSavezFile(path);
    this.entries = parsed.arrays ?? {};
  }

  get files(): string[] {
    return Object.keys(this.entries);
  }

  keys(): string[] {
    return this.files;
  }

  has(name: string): boolean {
    return name in this.entries;
  }

  get(name: string): NdArrayLike {
    if (!this.has(name)) {
      throw new Error(`NpzFile key '${name}' does not exist`);
    }
    const cached = this.cache.get(name);
    if (cached) return cached;
    const entry = this.entries[name];
    validateSaveEntry(name, entry);
    const arr = makeArray(
      (entry.data ?? []).map((v, i) => decodeNumberFromLoad(v, i)),
      entry.shape ?? [],
      entry.dtype,
    );
    this.cache.set(name, arr);
    return arr;
  }

  close(): void {
    this.cache.clear();
  }
}

export function npzfile(path: string): NpzFile {
  return new NpzFile(path);
}

export function loadz(path: string): Record<string, NdArrayLike> {
  const parsed = parseSavezFile(path);
  const result: Record<string, NdArrayLike> = {};
  for (const [key, entry] of Object.entries(parsed.arrays ?? {})) {
    validateSaveEntry(key, entry);
    result[key] = makeArray(
      (entry.data ?? []).map((v, i) => decodeNumberFromLoad(v, i)),
      entry.shape ?? [],
      entry.dtype,
    );
  }
  return result;
}

export function fromregex(
  path: string,
  regexp: RegExp | string,
  dtype: DTypeLike | string = 'float64',
): NdArrayLike {
  const source = typeof regexp === 'string' ? regexp : regexp.source;
  const flags = typeof regexp === 'string' ? 'g' : regexp.flags.includes('g') ? regexp.flags : `${regexp.flags}g`;
  const rx = new RegExp(source, flags);
  const text = readFileSync(path, 'utf8');

  const rows: number[] = [];
  let width = 0;
  for (const match of text.matchAll(rx)) {
    const fields = match.length > 1 ? match.slice(1) : [match[0]];
    if (width === 0) width = fields.length;
    if (fields.length !== width) {
      throw new Error(`fromregex: inconsistent capture group count, expected ${width} and got ${fields.length}`);
    }
    for (let i = 0; i < fields.length; i++) {
      const n = Number(fields[i]);
      if (Number.isNaN(n)) {
        throw new Error(`fromregex: capture '${fields[i]}' is not numeric`);
      }
      rows.push(n);
    }
  }

  if (width === 0) return makeArray([], [0, 1], dtype);
  return makeArray(rows, [rows.length / width, width], dtype);
}

export function savetxt(path: string, a: NdArrayLike, opts: { delimiter?: string; header?: string; footer?: string; fmt?: string } = {}): void {
  const delimiter = opts.delimiter ?? ' ';
  const data = flatData(a);
  const shape = Array.from(a.shape);
  const lines: string[] = [];
  if (opts.header) lines.push(opts.header);
  if (shape.length <= 1) {
    lines.push(data.join(delimiter));
  } else if (shape.length === 2) {
    const cols = shape[1];
    for (let r = 0; r < shape[0]; r++) {
      lines.push(data.slice(r * cols, (r + 1) * cols).join(delimiter));
    }
  } else {
    throw new Error('savetxt: only 1-D and 2-D arrays are supported');
  }
  if (opts.footer) lines.push(opts.footer);
  writeFileSync(path, lines.join('\n') + '\n');
}

export function loadtxt(path: string, opts: { delimiter?: string; skiprows?: number; comments?: string } = {}): NdArrayLike {
  const delimiter = opts.delimiter ?? /\s+/;
  const skiprows = opts.skiprows ?? 0;
  const comments = opts.comments ?? '#';
  const raw = readFileSync(path, 'utf8');
  const allLines = raw.split('\n');
  const dataLines: number[][] = [];
  let skipped = 0;
  for (const line of allLines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.startsWith(comments)) continue;
    if (skipped < skiprows) { skipped++; continue; }
    const rawParts = trimmed.split(delimiter);
    const tokens = typeof delimiter === 'string' ? rawParts : rawParts.filter((s) => s.length > 0);
    const parts = tokens.map((token) => {
      const s = token.trim();
      return s.length === 0 ? Number.NaN : Number(s);
    });
    if (parts.some(Number.isNaN)) throw new Error(`loadtxt: non-numeric data in line '${trimmed}'`);
    dataLines.push(parts);
  }
  if (dataLines.length === 0) return makeArray([], [0], 'float64');
  const cols = dataLines[0].length;
  for (let i = 1; i < dataLines.length; i++) {
    if (dataLines[i].length !== cols) throw new Error(`loadtxt: inconsistent column count at row ${i}`);
  }
  const flat = dataLines.flat();
  if (cols === 1) return makeArray(flat, [dataLines.length], 'float64');
  return makeArray(flat, [dataLines.length, cols], 'float64');
}

export function genfromtxt(path: string, opts: {
  delimiter?: string;
  skip_header?: number;
  comments?: string;
  filling_values?: number;
  missing_values?: string[];
} = {}): NdArrayLike {
  const delimiter = opts.delimiter ?? /\s+/;
  const skipHeader = opts.skip_header ?? 0;
  const comments = opts.comments ?? '#';
  const fillVal = opts.filling_values ?? Number.NaN;
  const missingSet = new Set(opts.missing_values ?? ['', 'nan', 'NaN', 'NA', 'N/A']);
  const raw = readFileSync(path, 'utf8');
  const allLines = raw.split('\n');
  const dataLines: number[][] = [];
  let skipped = 0;
  for (const line of allLines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.startsWith(comments)) continue;
    if (skipped < skipHeader) { skipped++; continue; }
    const rawParts = trimmed.split(delimiter);
    const tokens = typeof delimiter === 'string' ? rawParts : rawParts.filter((s) => s.length > 0);
    const parts = tokens.map((token) => {
      const s = token.trim();
      if (missingSet.has(s)) return fillVal;
      const n = Number(s);
      return Number.isNaN(n) ? fillVal : n;
    });
    dataLines.push(parts);
  }
  if (dataLines.length === 0) return makeArray([], [0], 'float64');
  const cols = dataLines.reduce((max, row) => Math.max(max, row.length), 0);
  const flat: number[] = [];
  for (const row of dataLines) {
    for (let c = 0; c < cols; c++) flat.push(row[c] ?? fillVal);
  }
  if (cols === 1) return makeArray(flat, [dataLines.length], 'float64');
  return makeArray(flat, [dataLines.length, cols], 'float64');
}

// memmap is inherently OS-level and not practical in JS, but we provide a stub
export function memmap(_path: string, _opts?: { dtype?: string; shape?: number[]; mode?: string }): never {
  throw new Error('memmap is not supported in ndarx (no native memory-mapped file support in Node.js). Use load() or fromStream() instead.');
}

// ---------------------------------------------------------------------------
// Phase J: Domain-specific modules
// ---------------------------------------------------------------------------

// -- np.char.* string routines (minimal coverage) --
export const char = {
  add(a: string[], b: string[]): string[] {
    if (a.length !== b.length) throw new Error('char.add: arrays must have the same length');
    return a.map((s, i) => s + b[i]);
  },
  multiply(a: string[], times: number): string[] {
    return a.map((s) => s.repeat(times));
  },
  upper(a: string[]): string[] { return a.map((s) => s.toUpperCase()); },
  lower(a: string[]): string[] { return a.map((s) => s.toLowerCase()); },
  capitalize(a: string[]): string[] { return a.map((s) => s.charAt(0).toUpperCase() + s.slice(1)); },
  strip(a: string[]): string[] { return a.map((s) => s.trim()); },
  count(a: string[], sub: string): number[] { return a.map((s) => s.split(sub).length - 1); },
  startswith(a: string[], prefix: string): boolean[] { return a.map((s) => s.startsWith(prefix)); },
  endswith(a: string[], suffix: string): boolean[] { return a.map((s) => s.endsWith(suffix)); },
  find(a: string[], sub: string): number[] { return a.map((s) => s.indexOf(sub)); },
  replace(a: string[], old: string, newStr: string): string[] { return a.map((s) => s.split(old).join(newStr)); },
  isalpha(a: string[]): boolean[] { return a.map((s) => /^[a-zA-Z]+$/.test(s)); },
  isdigit(a: string[]): boolean[] { return a.map((s) => /^\d+$/.test(s)); },
  equal(a: string[], b: string[]): boolean[] {
    if (a.length !== b.length) throw new Error('char.equal: arrays must have the same length');
    return a.map((s, i) => s === b[i]);
  },
};

// -- Datetime stubs (JS has no native datetime64 dtype) --
export function datetime_as_string(dt: string | Date): string {
  if (dt instanceof Date) return dt.toISOString();
  return String(dt);
}

function parseIsoDateOnly(input: string, fnName: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
  if (!m) {
    throw new Error(`${fnName}: expected YYYY-MM-DD date string, got '${input}'`);
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    throw new Error(`${fnName}: invalid calendar date '${input}'`);
  }
  return d;
}

function isBusinessDayUtc(date: Date): boolean {
  const day = date.getUTCDay();
  return day !== 0 && day !== 6;
}

function formatIsoDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function busday_offset(dates: string, offsets: number): string {
  const d = parseIsoDateOnly(dates, 'busday_offset');
  let remaining = Math.abs(offsets);
  const dir = offsets >= 0 ? 1 : -1;
  while (remaining > 0) {
    d.setUTCDate(d.getUTCDate() + dir);
    if (isBusinessDayUtc(d)) remaining--;
  }
  return formatIsoDateOnly(d);
}
export function busday_count(begindates: string, enddates: string): number {
  const start = parseIsoDateOnly(begindates, 'busday_count');
  const end = parseIsoDateOnly(enddates, 'busday_count');
  let count = 0;
  const d = new Date(start);
  const dir = end >= start ? 1 : -1;
  while ((dir > 0 ? d < end : d > end)) {
    if (isBusinessDayUtc(d)) count += dir;
    d.setUTCDate(d.getUTCDate() + dir);
  }
  return count;
}
export function is_busday(dates: string): boolean {
  const d = parseIsoDateOnly(dates, 'is_busday');
  return isBusinessDayUtc(d);
}

// -- Polynomial functions --
export const polynomial = {
  polyval(p: number[], x: NdArrayLike): NdArrayLike {
    return unaryMap(x, (xi) => {
      let result = 0;
      for (let i = 0; i < p.length; i++) result = result * xi + p[i];
      return result;
    });
  },
  polyfit(x: NdArrayLike, y: NdArrayLike, deg: number): number[] {
    if (!Number.isInteger(deg) || deg < 0) {
      throw new Error(`polyfit: deg must be a non-negative integer, got ${deg}`);
    }
    const xData = flatData(x);
    const yData = flatData(y);
    const n = xData.length;
    if (n !== yData.length) throw new Error('polyfit: x and y must have the same length');
    if (n === 0) throw new Error('polyfit: expected non-empty x and y');
    // Build Vandermonde matrix and solve via normal equations
    const cols = deg + 1;
    const A = new Array<number>(n * cols);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < cols; j++) {
        A[i * cols + j] = Math.pow(xData[i], cols - 1 - j);
      }
    }
    // ATA * c = ATy
    const ATA = new Array<number>(cols * cols).fill(0);
    const ATy = new Array<number>(cols).fill(0);
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < cols; j++) {
        for (let k = 0; k < n; k++) ATA[i * cols + j] += A[k * cols + i] * A[k * cols + j];
      }
      for (let k = 0; k < n; k++) ATy[i] += A[k * cols + i] * yData[k];
    }
    // Gaussian elimination
    const aug = new Array<number>(cols * (cols + 1));
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < cols; j++) aug[i * (cols + 1) + j] = ATA[i * cols + j];
      aug[i * (cols + 1) + cols] = ATy[i];
    }
    for (let k = 0; k < cols; k++) {
      let maxRow = k;
      for (let i = k + 1; i < cols; i++) {
        if (Math.abs(aug[i * (cols + 1) + k]) > Math.abs(aug[maxRow * (cols + 1) + k])) maxRow = i;
      }
      for (let j = 0; j <= cols; j++) {
        [aug[k * (cols + 1) + j], aug[maxRow * (cols + 1) + j]] = [aug[maxRow * (cols + 1) + j], aug[k * (cols + 1) + j]];
      }
      const pivot = aug[k * (cols + 1) + k];
      if (Math.abs(pivot) < 1e-15) continue;
      for (let i = k + 1; i < cols; i++) {
        const factor = aug[i * (cols + 1) + k] / pivot;
        for (let j = k; j <= cols; j++) aug[i * (cols + 1) + j] -= factor * aug[k * (cols + 1) + j];
      }
    }
    const result = new Array<number>(cols).fill(0);
    for (let i = cols - 1; i >= 0; i--) {
      let s = aug[i * (cols + 1) + cols];
      for (let j = i + 1; j < cols; j++) s -= aug[i * (cols + 1) + j] * result[j];
      const d = aug[i * (cols + 1) + i];
      result[i] = Math.abs(d) < 1e-15 ? 0 : s / d;
    }
    return result;
  },
  polyder(p: number[], m = 1): number[] {
    if (!Number.isInteger(m) || m < 0) {
      throw new Error(`polyder: m must be a non-negative integer, got ${m}`);
    }
    let c = p.slice();
    for (let iter = 0; iter < m; iter++) {
      if (c.length <= 1) return [0];
      const deg = c.length - 1;
      const d = new Array<number>(deg);
      for (let i = 0; i < deg; i++) d[i] = c[i] * (deg - i);
      c = d;
    }
    return c;
  },
  polyint(p: number[], m = 1, k = 0): number[] {
    if (!Number.isInteger(m) || m < 0) {
      throw new Error(`polyint: m must be a non-negative integer, got ${m}`);
    }
    if (!Number.isFinite(k)) {
      throw new Error(`polyint: k must be finite, got ${k}`);
    }
    let c = p.slice();
    for (let iter = 0; iter < m; iter++) {
      const deg = c.length;
      const out = new Array<number>(deg + 1);
      for (let i = 0; i < deg; i++) out[i] = c[i] / (deg - i);
      out[deg] = k;
      c = out;
    }
    return c;
  },
  roots(p: number[]): number[] {
    if (p.length === 0) return [];
    if (p.some((v) => !Number.isFinite(v))) {
      throw new Error('roots: coefficients must be finite numbers');
    }
    let first = 0;
    while (first < p.length && p[first] === 0) first++;
    if (first >= p.length) return [];
    const coeffs = p.slice(first);
    // Find roots of polynomial using companion matrix eigenvalues (simple version)
    const n = coeffs.length - 1;
    if (n <= 0) return [];
    if (n === 1) return [-coeffs[1] / coeffs[0]];
    if (n === 2) {
      const disc = coeffs[1] * coeffs[1] - 4 * coeffs[0] * coeffs[2];
      if (disc >= 0) {
        const sq = Math.sqrt(disc);
        return [(-coeffs[1] + sq) / (2 * coeffs[0]), (-coeffs[1] - sq) / (2 * coeffs[0])];
      }
      return []; // complex roots not returned
    }
    // Companion matrix approach
    const mat = new Array<number>(n * n).fill(0);
    for (let i = 0; i < n; i++) mat[i] = -coeffs[i + 1] / coeffs[0];
    for (let i = 1; i < n; i++) mat[i * n + i - 1] = 1;
    const result = estimateEigenvaluesFallback(mat, n);
    // Return only real eigenvalues
    const roots: number[] = [];
    for (let i = 0; i < n; i++) {
      if (Math.abs(result.valuesImag[i]) < 1e-10) roots.push(result.valuesReal[i]);
    }
    return roots.sort((a0, b0) => b0 - a0);
  },
};

function validateWindowLength(name: string, M: number): number {
  if (!Number.isFinite(M) || !Number.isInteger(M)) {
    throw new Error(`${name}: M must be a finite integer, got ${M}`);
  }
  return M;
}

// -- Window functions --
export function bartlett(M: number): NdArrayLike {
  M = validateWindowLength('bartlett', M);
  if (M <= 0) return makeArray([], [0], 'float64');
  if (M === 1) return makeArray([1], [1], 'float64');
  const data = new Array<number>(M);
  for (let i = 0; i < M; i++) data[i] = 1 - Math.abs(2 * i / (M - 1) - 1);
  return makeArray(data, [M], 'float64');
}

export function hanning(M: number): NdArrayLike {
  M = validateWindowLength('hanning', M);
  if (M <= 0) return makeArray([], [0], 'float64');
  if (M === 1) return makeArray([1], [1], 'float64');
  const data = new Array<number>(M);
  for (let i = 0; i < M; i++) data[i] = 0.5 * (1 - Math.cos(2 * Math.PI * i / (M - 1)));
  return makeArray(data, [M], 'float64');
}

export function hamming(M: number): NdArrayLike {
  M = validateWindowLength('hamming', M);
  if (M <= 0) return makeArray([], [0], 'float64');
  if (M === 1) return makeArray([1], [1], 'float64');
  const data = new Array<number>(M);
  for (let i = 0; i < M; i++) data[i] = 0.54 - 0.46 * Math.cos(2 * Math.PI * i / (M - 1));
  return makeArray(data, [M], 'float64');
}

export function blackman(M: number): NdArrayLike {
  M = validateWindowLength('blackman', M);
  if (M <= 0) return makeArray([], [0], 'float64');
  if (M === 1) return makeArray([1], [1], 'float64');
  const data = new Array<number>(M);
  for (let i = 0; i < M; i++) {
    data[i] = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (M - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (M - 1));
  }
  return makeArray(data, [M], 'float64');
}

export function kaiser(M: number, beta: number): NdArrayLike {
  M = validateWindowLength('kaiser', M);
  if (!Number.isFinite(beta)) {
    throw new Error(`kaiser: beta must be finite, got ${beta}`);
  }
  if (M <= 0) return makeArray([], [0], 'float64');
  if (M === 1) return makeArray([1], [1], 'float64');
  const alpha = (M - 1) / 2;
  const denom = i0Scalar(beta);
  const data = new Array<number>(M);
  for (let i = 0; i < M; i++) {
    const arg = beta * Math.sqrt(1 - Math.pow((i - alpha) / alpha, 2));
    data[i] = i0Scalar(arg) / denom;
  }
  return makeArray(data, [M], 'float64');
}

// -- np.emath.* (automatic domain math) --
type ComplexScalar = { re: number; im: number };

function isIntegerLikeNumber(x: number): boolean {
  return Number.isFinite(x) && Math.trunc(x) === x;
}

export const emath = {
  sqrt(x: number): number | ComplexScalar {
    if (x >= 0) return Math.sqrt(x);
    return { re: 0, im: Math.sqrt(-x) };
  },
  log(x: number): number | ComplexScalar {
    if (x > 0) return Math.log(x);
    if (x === 0) return -Infinity;
    return { re: Math.log(Math.abs(x)), im: Math.PI };
  },
  power(x: number, p: number): number | ComplexScalar {
    if (x >= 0 || isIntegerLikeNumber(p)) return Math.pow(x, p);
    const mag = Math.pow(-x, p);
    const theta = Math.PI * p;
    return { re: mag * Math.cos(theta), im: mag * Math.sin(theta) };
  },
  arccos(x: number): number | ComplexScalar {
    if (x >= -1 && x <= 1) return Math.acos(x);
    if (x > 1) return { re: 0, im: -Math.acosh(x) };
    return { re: Math.PI, im: Math.acosh(-x) };
  },
  arcsin(x: number): number | ComplexScalar {
    if (x >= -1 && x <= 1) return Math.asin(x);
    if (x > 1) return { re: Math.PI / 2, im: -Math.acosh(x) };
    return { re: -Math.PI / 2, im: Math.acosh(-x) };
  },
};

// -- np.errstate / seterr / geterr --
type ErrKey = 'divide' | 'over' | 'under' | 'invalid';
type ErrMode = 'ignore' | 'warn' | 'raise' | 'call' | 'print' | 'log';
const ERR_KEYS = ['divide', 'over', 'under', 'invalid'] as const;
const ERR_MODES = ['ignore', 'warn', 'raise', 'call', 'print', 'log'] as const;

let _errSettings: Record<ErrKey, ErrMode> = { divide: 'warn', over: 'warn', under: 'ignore', invalid: 'warn' };

export function seterr(opts: Partial<Record<ErrKey, ErrMode>>): Record<ErrKey, ErrMode> {
  const old = { ..._errSettings };
  for (const [k, v] of Object.entries(opts)) {
    if (!ERR_KEYS.includes(k as ErrKey)) {
      throw new Error(`seterr: unknown key '${k}'`);
    }
    if (v !== undefined && !ERR_MODES.includes(v as ErrMode)) {
      throw new Error(`seterr: invalid mode '${v}' for key '${k}'`);
    }
    if (v !== undefined) _errSettings[k as ErrKey] = v as ErrMode;
  }
  return old;
}

export function geterr(): Record<ErrKey, ErrMode> {
  return { ..._errSettings };
}

export class errstate {
  private _old: Record<ErrKey, ErrMode> | null;
  constructor(private _opts: Partial<Record<ErrKey, ErrMode>>) {
    this._old = null;
  }
  enter(): void {
    this._old = seterr(this._opts);
  }
  exit(): void {
    if (this._old !== null) {
      _errSettings = this._old;
      this._old = null;
    }
  }
}

// -- packbits / unpackbits --
export function packbits(a: NdArrayLike): NdArrayLike {
  const data = flatData(a);
  const n = Math.ceil(data.length / 8);
  const out = new Array<number>(n).fill(0);
  for (let i = 0; i < data.length; i++) {
    if (data[i] !== 0) out[Math.floor(i / 8)] |= (1 << (7 - (i % 8)));
  }
  return makeArray(out, [n], 'uint8');
}

export function unpackbits(a: NdArrayLike): NdArrayLike {
  const data = flatData(a);
  const out = new Array<number>(data.length * 8);
  for (let i = 0; i < data.length; i++) {
    if (!Number.isFinite(data[i])) {
      throw new Error(`unpackbits: expected finite byte values, got ${data[i]} at index ${i}`);
    }
    const byte = Math.trunc(data[i]) & 0xff;
    for (let b = 0; b < 8; b++) {
      out[i * 8 + b] = (byte >> (7 - b)) & 1;
    }
  }
  return makeArray(out, [out.length], 'uint8');
}

// -- np.testing.* assertions --
export const testing = {
  assert_array_equal(actual: NdArrayLike, desired: NdArrayLike): void {
    const a = flatData(actual);
    const d = flatData(desired);
    if (a.length !== d.length) throw new Error(`Arrays have different sizes: ${a.length} vs ${d.length}`);
    const sa = Array.from(actual.shape);
    const sd = Array.from(desired.shape);
    if (sa.length !== sd.length || sa.some((v, i) => v !== sd[i])) {
      throw new Error(`Shapes differ: [${sa}] vs [${sd}]`);
    }
    for (let i = 0; i < a.length; i++) {
      if (Number.isNaN(a[i]) && Number.isNaN(d[i])) continue;
      if (a[i] !== d[i]) throw new Error(`Arrays not equal at index ${i}: ${a[i]} !== ${d[i]}`);
    }
  },
  assert_array_almost_equal(actual: NdArrayLike, desired: NdArrayLike, decimal = 6): void {
    const a = flatData(actual);
    const d = flatData(desired);
    if (a.length !== d.length) throw new Error(`Arrays have different sizes: ${a.length} vs ${d.length}`);
    const sa = Array.from(actual.shape);
    const sd = Array.from(desired.shape);
    if (sa.length !== sd.length || sa.some((v, i) => v !== sd[i])) {
      throw new Error(`Shapes differ: [${sa}] vs [${sd}]`);
    }
    const tol = Math.pow(10, -decimal);
    for (let i = 0; i < a.length; i++) {
      if (Number.isNaN(a[i]) && Number.isNaN(d[i])) continue;
      if (Math.abs(a[i] - d[i]) > tol) {
        throw new Error(`Arrays not almost equal at index ${i}: ${a[i]} vs ${d[i]} (tol=${tol})`);
      }
    }
  },
  assert_allclose(actual: NdArrayLike, desired: NdArrayLike, rtol = 1e-7, atol = 0): void {
    const a = flatData(actual);
    const d = flatData(desired);
    if (a.length !== d.length) throw new Error(`Arrays have different sizes: ${a.length} vs ${d.length}`);
    for (let i = 0; i < a.length; i++) {
      if (Number.isNaN(a[i]) && Number.isNaN(d[i])) continue;
      const diff = Math.abs(a[i] - d[i]);
      if (diff > atol + rtol * Math.abs(d[i])) {
        throw new Error(`Not close at index ${i}: ${a[i]} vs ${d[i]} (rtol=${rtol}, atol=${atol})`);
      }
    }
  },
  assert_equal(actual: unknown, desired: unknown): void {
    if (actual !== desired) throw new Error(`Values not equal: ${String(actual)} !== ${String(desired)}`);
  },
};

// -- NumPy exceptions hierarchy --
export class NumpyError extends Error { constructor(msg: string) { super(msg); this.name = 'NumpyError'; } }
export class AxisError extends NumpyError { constructor(axis: number, ndim: number) { super(`axis ${axis} is out of bounds for array of dimension ${ndim}`); this.name = 'AxisError'; } }
export class DTypePromotionError extends NumpyError { constructor(msg: string) { super(msg); this.name = 'DTypePromotionError'; } }

export const exceptions = {
  NumpyError,
  AxisError,
  DTypePromotionError,
};

function isDlpackCapsuleLike(value: unknown): value is DLPackCapsuleLike {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<DLPackCapsuleLike>;
  return v.__ndarx_dlpack__ === true
    && v.version === 1
    && typeof v.dtype === 'string'
    && Array.isArray(v.shape)
    && Array.isArray(v.data);
}

export function to_dlpack(a: NdArrayLike): DLPackCapsuleLike {
  return {
    __ndarx_dlpack__: true,
    version: 1,
    dtype: String(a.dtype),
    shape: Array.from(a.shape),
    data: flatData(a),
    device: [1, 0],
  };
}

export function from_dlpack(source: unknown): NdArrayLike {
  if (isDlpackCapsuleLike(source)) {
    return makeArray(source.data, source.shape, source.dtype);
  }

  if (source && typeof source === 'object') {
    const maybeProtocol = source as { __dlpack__?: () => unknown };
    if (typeof maybeProtocol.__dlpack__ === 'function') {
      return from_dlpack(maybeProtocol.__dlpack__());
    }
  }

  throw new Error('from_dlpack expected a DLPack-like capsule or object with __dlpack__()');
}

// -- Array API standard namespace (stub) --
export const array_api = {
  __array_namespace_info__(): { default_device: string; default_dtypes: Record<string, string>; devices: string[] } {
    return {
      default_device: 'cpu',
      default_dtypes: { 'real floating': 'float64', 'complex floating': 'complex128', integral: 'int32', indexing: 'int32' },
      devices: ['cpu'],
    };
  },
  from_dlpack(source: unknown): NdArrayLike {
    return from_dlpack(source);
  },
};

// -- Remaining partials --

// np.unwrap
export function unwrap(p: NdArrayLike, discont = Math.PI): NdArrayLike {
  const data = flatData(p).slice();
  for (let i = 1; i < data.length; i++) {
    let d = data[i] - data[i - 1];
    if (d > discont) d -= 2 * Math.PI * Math.ceil((d - discont) / (2 * Math.PI));
    else if (d < -discont) d += 2 * Math.PI * Math.ceil((-d - discont) / (2 * Math.PI));
    data[i] = data[i - 1] + d;
  }
  return makeArray(data, Array.from(p.shape), 'float64');
}

// np.angle
export function angle(z: ComplexArray): NdArrayLike {
  const r = flatData(z.real);
  const im = flatData(z.imag);
  const out = new Array<number>(r.length);
  for (let i = 0; i < r.length; i++) out[i] = Math.atan2(im[i], r[i]);
  return makeArray(out, Array.from(z.real.shape), 'float64');
}

// np.real_if_close
export function real_if_close(a: ComplexArray, tol = 100): NdArrayLike | ComplexArray {
  const im = flatData(a.imag);
  const threshold = tol * 2.220446049250313e-16; // eps * tol
  const allReal = im.every((v) => Math.abs(v) < threshold);
  if (allReal) return a.real;
  return a;
}

// np.meshgrid
export function meshgrid(...xi: NdArrayLike[]): NdArrayLike[] {
  if (xi.length === 0) return [];
  const vectorLengths = xi.map((a, index) => checkedShapeProduct(
    validateShapeVector(a.shape, `meshgrid input ${index} shape`),
    `meshgrid input ${index}`,
  ));

  // NumPy default: indexing='xy' (Cartesian indexing).
  // For >=2 inputs, swap the first two output axes.
  const outShape = vectorLengths;
  if (outShape.length >= 2) {
    [outShape[0], outShape[1]] = [outShape[1], outShape[0]];
  }

  validateShapeVector(outShape, 'meshgrid output shape');
  const outSize = checkedJsNumberStagingSize(outShape, 'meshgrid output');
  if (outSize === 0) {
    return xi.map(() => makeArray([], outShape, 'float64'));
  }
  const vectors = xi.map((a) => flatData(a));
  const results: NdArrayLike[] = [];

  for (let dim = 0; dim < xi.length; dim++) {
    const data = new Array<number>(outSize);
    for (let flat = 0; flat < outSize; flat++) {
      const idx = unflattenIndex(flat, outShape);
      let srcAxis = dim;
      if (xi.length >= 2) {
        if (dim === 0) srcAxis = 1;
        else if (dim === 1) srcAxis = 0;
      }
      data[flat] = vectors[dim][idx[srcAxis]];
    }
    results.push(makeArray(data, outShape, 'float64'));
  }
  return results;
}

// np.fromfunction
export function fromfunction(fn: (...indices: number[]) => number, shape: number[], dtype?: string): NdArrayLike {
  const outShape = validateShapeVector(shape, 'fromfunction shape');
  const size = checkedJsNumberStagingSize(outShape, 'fromfunction output');
  const data = new Array<number>(size);
  for (let flat = 0; flat < size; flat++) {
    const idx = unflattenIndex(flat, outShape);
    data[flat] = fn(...idx);
  }
  return makeArray(data, outShape, dtype ?? 'float64');
}

// np.fromiter
export function fromiter(iter: Iterable<number>, dtype?: string, count = -1): NdArrayLike {
  if (!Number.isSafeInteger(count) || count < -1) {
    throw new Error(`fromiter count must be -1 or a non-negative integer, got ${count}`);
  }
  if (count >= 0) checkedJsNumberStagingSize([count], 'fromiter output');
  if (count === 0) return makeArray([], [0], dtype ?? 'float64');

  const data: number[] = [];
  let n = 0;
  for (const v of iter) {
    if (count >= 0 && n >= count) break;
    if (typeof v !== 'number') {
      throw new Error(`fromiter expected numeric values, got ${typeof v}`);
    }
    if (count < 0 && data.length === MAX_JS_NUMBER_STAGING_ELEMENTS) {
      checkedJsNumberStagingSize([data.length + 1], 'fromiter output');
    }
    data.push(v);
    n++;
  }
  return makeArray(data, [data.length], dtype ?? 'float64');
}

// np.fromstring
export function fromstring(str: string, opts: { dtype?: string; sep?: string } = {}): NdArrayLike {
  const sep = opts.sep ?? /\s+/;
  const parts = str.trim().split(sep).filter((s) => s.length > 0).map(Number);
  return makeArray(parts, [parts.length], opts.dtype ?? 'float64');
}

// np.apply_over_axes
export function apply_over_axes(
  func: (a: NdArrayLike, axis: number) => NdArrayLike,
  a: NdArrayLike,
  axes: number[],
): NdArrayLike {
  let result = a;
  for (const axisRaw of axes) {
    const axis = normalizeAxis(axisRaw, result.ndim);
    const next = func(result, axis);
    if (next.ndim === result.ndim) {
      result = next;
      continue;
    }
    if (next.ndim === result.ndim - 1) {
      const expandedShape = Array.from(next.shape);
      expandedShape.splice(axis, 0, 1);
      result = next.reshape(expandedShape);
      continue;
    }
    throw new Error(`apply_over_axes: function must preserve ndim or reduce by one axis, got ${next.ndim} from ${result.ndim}`);
  }
  return result;
}

// np.frompyfunc replacement (wraps JS function)
export function frompyfunc(fn: (...args: number[]) => number, nin: number, _nout: number): (...args: NdArrayLike[]) => NdArrayLike {
  if (!Number.isInteger(nin) || nin < 0) {
    throw new Error(`frompyfunc: nin must be a non-negative integer, got ${nin}`);
  }
  if (!Number.isInteger(_nout) || _nout < 0) {
    throw new Error(`frompyfunc: nout must be a non-negative integer, got ${_nout}`);
  }
  if (_nout !== 1) {
    throw new Error(`frompyfunc: only nout=1 is supported, got ${_nout}`);
  }
  const vf = vectorize(fn);
  return (...args: NdArrayLike[]) => {
    if (args.length !== nin) {
      throw new Error(`frompyfunc: expected ${nin} arguments, got ${args.length}`);
    }
    return vf(...args);
  };
}

// np.piecewise
export function piecewise(x: NdArrayLike, condlist: NdArrayLike[], funclist: ((v: number) => number)[], default_val = 0): NdArrayLike {
  const src = flatData(x);
  if (condlist.length === 0) throw new Error('piecewise: condlist must be non-empty');
  if (funclist.length !== condlist.length) {
    throw new Error(`piecewise: condlist and funclist must have the same length (${condlist.length} !== ${funclist.length})`);
  }
  const out = new Array<number>(src.length).fill(default_val);
  const conds = condlist.map((cond, idx) => {
    const data = flatData(cond);
    if (data.length !== src.length) {
      throw new Error(`piecewise: condition at index ${idx} has size ${data.length}, expected ${src.length}`);
    }
    return data;
  });
  for (let i = conds.length - 1; i >= 0; i--) {
    const fn = funclist[i];
    for (let j = 0; j < src.length; j++) {
      if (conds[i][j] !== 0) out[j] = fn(src[j]);
    }
  }
  return makeArray(out, Array.from(x.shape), 'float64');
}

// -- info / source / lookfor stubs --
export function info(obj?: unknown): string {
  if (obj === undefined) return 'ndarx — NumPy-compatible N-dimensional array library for Node.js';
  return `Object: ${typeof obj}`;
}

export function source(obj?: unknown): string {
  if (typeof obj === 'function') return obj.toString();
  return 'source() is not available for this object';
}

export function lookfor(what: string): string {
  return `Search for '${what}': use the ndarx documentation or API reference.`;
}

// Update linalg namespace with diagonal
(linalg as Record<string, unknown>).diagonal = linalgDiagonal;
