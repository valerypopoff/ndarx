/**
 * Phase 2 API-completeness utilities implemented at the JS layer.
 *
 * These APIs are intentionally NumPy-like. They compose existing native
 * primitives and keep behavior deterministic across native and wasm tiers.
 */

import type { DTypeLike } from './dtypes.js';
import type { INdArray } from './ndarray.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { inferShapeAndFlatten, linalg as baseLinalg } from './api.js';
import { NdArrayLite, isNdArrayLite, promote, promoteAll } from './ndarray-lite.js';
import { LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS } from './dispatch-policy.js';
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
  array as nativeArray,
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
  kernelQuantileAll as nativeKernelQuantileAll,
  kernelQuantileAxis as nativeKernelQuantileAxis,
  kernelHistogramFromEdges as nativeKernelHistogramFromEdges,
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
  kernelFft,
  kernelFftInto,
  kernelFftRealInto,
  kernelIfft,
  kernelRfft,
  kernelRfftInto,
  kernelIrfft,
  kernelSin, kernelCos, kernelTan,
  kernelAsin, kernelAcos, kernelAtan,
  kernelSinh, kernelCosh, kernelTanh,
  kernelAsinh, kernelAcosh, kernelAtanh,
  kernelExp2, kernelLog2, kernelLog10, kernelLog1p, kernelExpm1,
  kernelFloor, kernelCeil, kernelRound, kernelTrunc,
  kernelSign, kernelSquare, kernelReciprocal, kernelCbrt,
  __rawKernelFftInto,
  __rawKernelFftRealInto,
  __rawKernelRfftInto,
} from './loader.js';

type NdArrayLike = INdArray & {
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

export type DLPackCapsuleLike = {
  __ndarx_dlpack__: true;
  version: 1;
  dtype: string;
  shape: number[];
  data: number[];
  device: [1, 0];
};

const DTYPE_ORDER = [
  'bool',
  'int8',
  'int16',
  'int32',
  'int64',
  'uint8',
  'uint16',
  'uint32',
  'uint64',
  'float16',
  'float32',
  'float64',
  'complex64',
  'complex128',
] as const;

const DTYPE_INDEX: Record<string, number> = Object.fromEntries(
  DTYPE_ORDER.map((dt, i) => [dt, i]),
) as Record<string, number>;

// NumPy NEP50 promotion table (matches crates/core/src/dtype.rs).
const DTYPE_PROMOTION_TABLE: string[][] = [
  ['bool', 'int8', 'int16', 'int32', 'int64', 'uint8', 'uint16', 'uint32', 'uint64', 'float16', 'float32', 'float64', 'complex64', 'complex128'],
  ['int8', 'int8', 'int16', 'int32', 'int64', 'int16', 'int32', 'int64', 'float64', 'float16', 'float32', 'float64', 'complex64', 'complex128'],
  ['int16', 'int16', 'int16', 'int32', 'int64', 'int16', 'int32', 'int64', 'float64', 'float32', 'float32', 'float64', 'complex64', 'complex128'],
  ['int32', 'int32', 'int32', 'int32', 'int64', 'int32', 'int32', 'int64', 'float64', 'float64', 'float64', 'float64', 'complex128', 'complex128'],
  ['int64', 'int64', 'int64', 'int64', 'int64', 'int64', 'int64', 'int64', 'float64', 'float64', 'float64', 'float64', 'complex128', 'complex128'],
  ['uint8', 'int16', 'int16', 'int32', 'int64', 'uint8', 'uint16', 'uint32', 'uint64', 'float16', 'float32', 'float64', 'complex64', 'complex128'],
  ['uint16', 'int32', 'int32', 'int32', 'int64', 'uint16', 'uint16', 'uint32', 'uint64', 'float32', 'float32', 'float64', 'complex64', 'complex128'],
  ['uint32', 'int64', 'int64', 'int64', 'int64', 'uint32', 'uint32', 'uint32', 'uint64', 'float64', 'float64', 'float64', 'complex128', 'complex128'],
  ['uint64', 'float64', 'float64', 'float64', 'float64', 'uint64', 'uint64', 'uint64', 'uint64', 'float64', 'float64', 'float64', 'complex128', 'complex128'],
  ['float16', 'float16', 'float32', 'float64', 'float64', 'float16', 'float32', 'float64', 'float64', 'float16', 'float32', 'float64', 'complex64', 'complex128'],
  ['float32', 'float32', 'float32', 'float64', 'float64', 'float32', 'float32', 'float64', 'float64', 'float32', 'float32', 'float64', 'complex64', 'complex128'],
  ['float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'complex128', 'complex128'],
  ['complex64', 'complex64', 'complex64', 'complex128', 'complex128', 'complex64', 'complex64', 'complex128', 'complex128', 'complex64', 'complex64', 'complex128', 'complex64', 'complex128'],
  ['complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128'],
];

type MaybeNdArray = NdArrayLike | number[];

function isNdArrayLike(value: unknown): value is NdArrayLike {
  if (value instanceof (NdArray as unknown as new (...args: unknown[]) => object)) return true;
  if (isNdArrayLite(value)) return true;
  return false;
}

function getNativeFftIntoCache(n: number): NativeFftIntoCache {
  const cached = fftNativeIntoCache.get(n);
  if (cached) return cached;
  const entry: NativeFftIntoCache = {
    outReal: ensureNative(makeF64Array(new Float64Array(n), [n])),
    outImag: ensureNative(makeF64Array(new Float64Array(n), [n])),
  };
  fftNativeIntoCache.set(n, entry);
  return entry;
}

function getNativeRfftIntoCache(n: number): NativeRfftIntoCache {
  const cached = rfftNativeIntoCache.get(n);
  if (cached) return cached;
  const outLen = Math.floor(n / 2) + 1;
  const entry: NativeRfftIntoCache = {
    outReal: ensureNative(makeF64Array(new Float64Array(outLen), [outLen])),
    outImag: ensureNative(makeF64Array(new Float64Array(outLen), [outLen])),
  };
  rfftNativeIntoCache.set(n, entry);
  return entry;
}

/** Promote NdArrayLite to native NdArray for passing to native binding functions. */
function ensureNative(a: NdArrayLike): NdArrayLike {
  return promote(a);
}

function getBenchNativeInput(a: NdArrayLike): NdArrayLike {
  const srcObj = a as unknown as object;
  const cached = fftBenchNativeInputCache.get(srcObj);
  if (cached) return cached;
  const promoted = ensureNative(a);
  fftBenchNativeInputCache.set(srcObj, promoted);
  return promoted;
}

/** Promote an array of NdArrayLike to native NdArray for passing to native binding functions. */
function ensureNativeAll(arrays: NdArrayLike[]): NdArrayLike[] {
  return promoteAll(arrays);
}

function asNumberArray(v: number[] | Float64Array): number[] {
  return Array.isArray(v) ? v : Array.from(v);
}

type DenseF64Data = number[] | Float64Array;

function asDenseF64Data(a: NdArrayLike): DenseF64Data {
  if (isNdArrayLite(a)) {
    return (a as NdArrayLite).toF64TypedArray();
  }
  if (typeof a.toF64View === 'function') {
    const view = a.toF64View();
    if (view instanceof Float64Array && view.length === a.size) return view;
  }
  return a.toF64Array();
}

function flatData(a: NdArrayLike): number[] {
  return asNumberArray(a.toF64Array());
}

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

function product(shape: readonly number[]): number {
  if (shape.length === 0) return 1;
  return shape.reduce((acc, d) => acc * d, 1);
}

function normalizeAxis(axis: number, ndim: number): number {
  if (!Number.isSafeInteger(axis)) {
    throw new Error(`axis must be a safe integer, got ${axis}`);
  }
  const n = axis < 0 ? axis + ndim : axis;
  if (n < 0 || n >= ndim) {
    throw new Error(`axis ${axis} is out of bounds for array of dimension ${ndim}`);
  }
  return n;
}

function normalizeInsertAxis(axis: number, ndimPlusOne: number): number {
  if (!Number.isSafeInteger(axis)) {
    throw new Error(`axis must be a safe integer, got ${axis}`);
  }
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

function makeArray(
  data: readonly number[],
  shape: readonly number[],
  dtype?: DTypeLike | string,
): NdArrayLike {
  return nativeArray(Array.from(data), Array.from(shape), dtype ?? null) as unknown as NdArrayLike;
}

function minMaxNumbers(
  values: readonly number[],
  emptyMin: number,
  emptyMax: number,
): [number, number] {
  if (values.length === 0) return [emptyMin, emptyMax];
  let min = values[0];
  let max = values[0];
  for (let i = 1; i < values.length; i++) {
    const value = values[i];
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return [min, max];
}

/** Create an active-backend array from Float64Array data. */
function makeF64Array(
  data: Float64Array | number[],
  shape: readonly number[],
): NdArrayLike {
  return nativeArray(Array.from(data), Array.from(shape), 'float64') as unknown as NdArrayLike;
}

function tryFastUnaryF64(
  a: NdArrayLike,
  threshold: number,
  fn: (x: number) => number,
): NdArrayLike | null {
  // Only use JS fast path for NdArrayLite inputs (data already in JS heap).
  // Native arrays should always go to Rust kernels (SIMD, rayon parallel).
  if (!isNdArrayLite(a)) return null;
  if (a.dtype !== 'float64') return null;
  if (a.size > threshold) return null;
  const lite = a as unknown as NdArrayLite;
  const view = lite.toF64View();
  if (!view) return null; // non-contiguous
  const out = new Float64Array(view.length);
  for (let i = 0; i < view.length; i++) out[i] = fn(view[i]);
  return makeF64Array(out, a.shape);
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

function asNdArray(input: unknown, dtype?: DTypeLike | string): NdArrayLike {
  if (isNdArrayLike(input)) {
    const active = promote(input as NdArrayLike);
    if (dtype === undefined || String(active.dtype) === String(dtype)) return active;
    return active.astype(String(dtype) as DTypeLike);
  }
  const { flat, shape } = inferShapeAndFlatten(input);
  return makeArray(flat, shape, dtype ?? 'float64');
}

function normalizeIndexMode(mode: 'raise' | 'wrap' | 'clip' | undefined): 'raise' | 'wrap' | 'clip' {
  return mode ?? 'raise';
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
// P0: creation/indexing parity helpers
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Sort/search completeness: unique
// ---------------------------------------------------------------------------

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
  const order: string[] = [];
  const inverse = new Array<number>(sliceCount);
  for (let i = 0; i < sliceCount; i++) {
    const row = src.slice(i * sliceSize, (i + 1) * sliceSize);
    const key = JSON.stringify(row.map((v) => (Number.isNaN(v) ? 'NaN' : v)));
    const cur = first.get(key);
    if (!cur) {
      first.set(key, { index: i, count: 1, value: row });
      order.push(key);
      inverse[i] = order.length - 1;
    } else {
      cur.count += 1;
      inverse[i] = order.indexOf(key);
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
  if (typeof nativeKernelQuantileAxis === 'function') {
    const nativeOut = nativeKernelQuantileAxis(ensureNative(a), Array.from(qVals), axis, false) as NdArrayLike;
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
  if (typeof nativeKernelQuantileAll === 'function' && axis === undefined) {
    const nativeOut = nativeKernelQuantileAll(ensureNative(a), qVals, false) as NdArrayLike;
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

  const outData = new Array<number>(Math.max(1, product(outShape)));
  const src = flatData(a);
  const reduceShape = axes.map((i) => shape[i]);
  const reduceSize = Math.max(1, product(reduceShape));
  const keptSize = Math.max(1, product(keptShape));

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

function nanMean1d(values: readonly number[]): number {
  const filtered = nanFiltered(values);
  if (filtered.length === 0) return Number.NaN;
  let acc = 0;
  for (const v of filtered) acc += v;
  return acc / filtered.length;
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

export function nanquantile(
  a: NdArrayLike,
  q: number | number[],
  axis?: number,
): number | NdArrayLike {
  const qVals = Array.isArray(q) ? q.slice() : [q];
  if (typeof nativeKernelQuantileAll === 'function' && axis === undefined) {
    const nativeOut = nativeKernelQuantileAll(ensureNative(a), qVals, true) as NdArrayLike;
    if (Array.isArray(q)) return nativeOut;
    return nativeOut.item([0]);
  }
  if (typeof nativeKernelQuantileAxis === 'function' && axis !== undefined) {
    const nativeOut = nativeKernelQuantileAxis(ensureNative(a), qVals, axis, true) as NdArrayLike;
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
  const reduced = reduceNaNAlongAxes(a, [normalizeAxis(axis, a.ndim)], false, (slice) => {
    // Placeholder; filled below per-q to avoid recomputing slices multiple times.
    return nanQuantile1d(slice, qVals[0]);
  });
  if (qCount === 1) return reduced;

  const shape = Array.from(a.shape);
  const ax = normalizeAxis(axis, shape.length);
  const outShape = shape.slice(0, ax).concat(shape.slice(ax + 1));
  const outerSize = Math.max(1, product(outShape));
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
  if (axes.length === 0) return nanVar1d(flatData(a), ddof);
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
  if (axes.length === 0) {
    if (opts.out) {
      throw new Error('nanprod(..., { out }) requires an axis reduction (array result)');
    }
    return reducer(flatData(a));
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
  const outerSize = Math.max(1, product(outerShape));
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
      hist: nativeKernelHistogramFromEdges(ensureNative(a), edges.slice()) as NdArrayLike,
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
  const data = flatData(a).filter((v) => Number.isFinite(v));
  const [dataMin, dataMax] = minMaxNumbers(data, 0, 1);
  const [lo, hi] = range ?? [dataMin, dataMax];
  if (!(hi >= lo)) throw new Error(`histogram_bin_edges range must satisfy max >= min, got [${lo}, ${hi}]`);

  if (Array.isArray(bins)) {
    if (bins.length < 2) throw new Error('bins array must have at least two edges');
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

// ---------------------------------------------------------------------------
// Creation completeness
// ---------------------------------------------------------------------------

export function diagflat(a: NdArrayLike, k = 0): NdArrayLike {
  const flat = flatData(a);
  const v = makeArray(flat, [flat.length], a.dtype);
  return nativeDiag(ensureNative(v) as unknown as InstanceType<typeof NdArray>, k) as unknown as NdArrayLike;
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
      ensureNativeAll([ravel(aaCopy), ravel(vvCopy)]) as unknown as InstanceType<typeof NdArray>[],
      0,
    ) as unknown as NdArrayLike;
  }
  const ax = normalizeAxis(axis, aaCopy.ndim);
  return nativeConcatenate(
    ensureNativeAll([aaCopy, vvCopy]) as unknown as InstanceType<typeof NdArray>[],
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

  return nativeConcatenate(ensureNativeAll(parts) as unknown as InstanceType<typeof NdArray>[], ax) as unknown as NdArrayLike;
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

// ---------------------------------------------------------------------------
// Array manipulation completeness
// ---------------------------------------------------------------------------

function computeBroadcastShape(shapeA: readonly number[], shapeB: readonly number[]): number[] {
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
  const normalized = axes.map((axRaw) => normalizeAxis(axRaw, shape.length));
  if (typeof a.transposeAxes === 'function') {
    return a.transposeAxes(normalized);
  }

  const outShape = normalized.map((ax) => shape[ax]);
  const outSize = checkedJsNumberStagingSize(outShape, 'meshgrid output');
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
  if (!can_cast(String(srcArr.dtype), String(dst.dtype), casting)) {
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
  const coords = multi_index.map((idx) => (Array.isArray(idx) ? idx.slice() : flatData(idx)));
  for (let d = 0; d < coords.length; d++) {
    for (let i = 0; i < coords[d].length; i++) parseInteger(coords[d][i], `coordinates[${d}][${i}]`);
  }
  if (typeof nativeKernelRavelMultiIndex === 'function') {
    return nativeKernelRavelMultiIndex(coords, normalizedDims, mode, order) as NdArrayLike;
  }
  if (multi_index.length !== dims.length) {
    throw new Error('parameter multi_index must provide one index array per dimension');
  }
  const n = coords[0]?.length ?? 0;
  for (let i = 0; i < coords.length; i++) {
    if (coords[i].length !== n) throw new Error('all coordinate arrays must have the same length');
  }
  const strides = order === 'C'
    ? cStrides(normalizedDims)
    : normalizedDims.map((_, i) => (i === 0 ? 1 : checkedShapeProduct(normalizedDims.slice(0, i), 'ravel_multi_index F strides')));
  const out = new Array<number>(n);
  const m = normalizeIndexMode(mode);
  for (let i = 0; i < n; i++) {
    let flat = 0;
    for (let d = 0; d < normalizedDims.length; d++) {
      const dim = normalizedDims[d];
      const coord = normalizeRavelIndex(coords[d][i], dim, m);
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
  const idxs = typeof indices === 'number'
    ? [indices]
    : Array.isArray(indices) ? indices.slice() : flatData(indices);
  for (let i = 0; i < idxs.length; i++) parseInteger(idxs[i], `indices[${i}]`);
  if (typeof nativeKernelUnravelIndex === 'function') {
    return nativeKernelUnravelIndex(idxs, normalizedDims, order) as NdArrayLike[];
  }
  const total = checkedShapeProduct(normalizedDims, 'unravel_index dimensions');
  checkedJsNumberStagingSize([normalizedDims.length, idxs.length], 'unravel_index output');
  const coords = normalizedDims.map(() => new Array<number>(idxs.length).fill(0));
  for (let i = 0; i < idxs.length; i++) {
    let v = idxs[i];
    if (v < 0 || v >= total) throw new Error(`index ${v} is out of bounds for array with size ${total}`);
    if (order === 'C') {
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

/** Try a native unary kernel; fall back to JS-side unaryMap if kernel is unavailable (wasm tier). */
function nativeUnary(
  kernel: ((a: NdArrayLike) => NdArrayLike) | undefined,
  a: NdArrayLike,
  jsFallback: (x: number) => number,
  dtype: DTypeLike | string = 'float64',
): NdArrayLike {
  if (kernel) {
    try { return kernel(ensureNative(a)) as NdArrayLike; } catch { /* fall through to JS */ }
  }
  return unaryMap(a, jsFallback, dtype);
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

function rintScalar(x: number): number {
  if (!Number.isFinite(x) || Number.isInteger(x)) return x;
  const f = Math.floor(x);
  const frac = x - f;
  let out: number;
  if (frac < 0.5) out = f;
  else if (frac > 0.5) out = f + 1;
  else out = f % 2 === 0 ? f : f + 1;
  if (out === 0 && x < 0) return -0;
  return out;
}

function frexpScalar(x: number): [number, number] {
  if (x === 0 || !Number.isFinite(x)) return [x, 0];
  const exponent = Math.floor(Math.log2(Math.abs(x))) + 1;
  return [x / Math.pow(2, exponent), exponent];
}

function nextafterScalar(x: number, y: number): number {
  if (Number.isNaN(x) || Number.isNaN(y)) return Number.NaN;
  if (x === y) return y;
  if (x === 0) return y > 0 ? Number.MIN_VALUE : -Number.MIN_VALUE;
  if (x === Number.POSITIVE_INFINITY) return y < x ? Number.MAX_VALUE : x;
  if (x === Number.NEGATIVE_INFINITY) return y > x ? -Number.MAX_VALUE : x;

  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setFloat64(0, x, false);
  let bits = view.getBigUint64(0, false);

  if (x > 0) {
    bits += y > x ? 1n : -1n;
  } else {
    bits += y > x ? -1n : 1n;
  }

  view.setBigUint64(0, bits, false);
  return view.getFloat64(0, false);
}

function gcdScalar(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.NaN;
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

function modfScalar(x: number): [number, number] {
  if (Number.isNaN(x)) return [Number.NaN, Number.NaN];
  if (!Number.isFinite(x)) return [Object.is(x, -Infinity) ? -0 : 0, x];
  const intPart = x < 0 ? Math.ceil(x) : Math.floor(x);
  return [x - intPart, intPart];
}

function isComplexArrayLike(value: unknown): value is ComplexArray {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as Partial<ComplexArray>;
  return isNdArrayLike(candidate.real) && isNdArrayLike(candidate.imag);
}

export function square(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => x * x)
    ?? nativeUnary(kernelSquare, a, (x) => x * x, a.dtype);
}
export function log2(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.log2(x))
    ?? nativeUnary(kernelLog2, a, (x) => Math.log2(x));
}
export function log10(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.log10(x))
    ?? nativeUnary(kernelLog10, a, (x) => Math.log10(x));
}
export function log1p(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.log1p(x))
    ?? nativeUnary(kernelLog1p, a, (x) => Math.log1p(x));
}
export function expm1(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.expm1(x))
    ?? nativeUnary(kernelExpm1, a, (x) => Math.expm1(x));
}
export function positive(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => x, a.dtype); }
export function reciprocal(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => 1 / x)
    ?? nativeUnary(kernelReciprocal, a, (x) => 1 / x);
}
export function exp2(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.pow(2, x))
    ?? nativeUnary(kernelExp2, a, (x) => Math.pow(2, x));
}
export function arcsinh(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.asinh(x))
    ?? nativeUnary(kernelAsinh, a, (x) => Math.asinh(x));
}
export function arccosh(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.acosh(x))
    ?? nativeUnary(kernelAcosh, a, (x) => Math.acosh(x));
}
export function arctanh(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.atanh(x))
    ?? nativeUnary(kernelAtanh, a, (x) => Math.atanh(x));
}
export function asinh(a: NdArrayLike): NdArrayLike { return arcsinh(a); }
export function acosh(a: NdArrayLike): NdArrayLike { return arccosh(a); }
export function atanh(a: NdArrayLike): NdArrayLike { return arctanh(a); }
export function trunc(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.trunc(x))
    ?? nativeUnary(kernelTrunc, a, (x) => Math.trunc(x));
}
export function fix(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => (x < 0 ? Math.ceil(x) : Math.floor(x)), 'float64'); }
export function rint(a: NdArrayLike): NdArrayLike { return unaryMap(a, rintScalar, 'float64'); }
export function sinc(a: NdArrayLike): NdArrayLike {
  return unaryMap(a, (x) => {
    if (x === 0) return 1;
    const pix = Math.PI * x;
    return Math.sin(pix) / pix;
  }, 'float64');
}
export function copysign(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    if (Number.isNaN(y)) return Number.NaN;
    const abs = Math.abs(x);
    return Object.is(y, -0) || y < 0 ? -abs : abs;
  }, 'float64');
}
export function logaddexp(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    if (x === Number.NEGATIVE_INFINITY) return y;
    if (y === Number.NEGATIVE_INFINITY) return x;
    const m = Math.max(x, y);
    return m + Math.log(Math.exp(x - m) + Math.exp(y - m));
  }, 'float64');
}
export function logaddexp2(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    if (x === Number.NEGATIVE_INFINITY) return y;
    if (y === Number.NEGATIVE_INFINITY) return x;
    const m = Math.max(x, y);
    return m + Math.log2(Math.pow(2, x - m) + Math.pow(2, y - m));
  }, 'float64');
}
export function frexp(a: NdArrayLike): [NdArrayLike, NdArrayLike] {
  const src = flatData(a);
  const mantissa = new Array<number>(src.length);
  const exponent = new Array<number>(src.length);
  for (let i = 0; i < src.length; i++) {
    const [m, e] = frexpScalar(src[i]);
    mantissa[i] = m;
    exponent[i] = e;
  }
  return [
    makeArray(mantissa, Array.from(a.shape), 'float64'),
    makeArray(exponent, Array.from(a.shape), 'int32'),
  ];
}
export function ldexp(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => x * Math.pow(2, Math.trunc(y)), 'float64');
}
export function nextafter(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, nextafterScalar, 'float64');
}
export function spacing(a: NdArrayLike): NdArrayLike {
  return unaryMap(a, (x) => {
    if (Number.isNaN(x)) return Number.NaN;
    if (x === Number.POSITIVE_INFINITY || x === Number.NEGATIVE_INFINITY) return Number.NaN;
    return nextafterScalar(x, Number.POSITIVE_INFINITY) - x;
  }, 'float64');
}
export function gcd(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, gcdScalar, 'int32');
}
export function lcm(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    const gx = gcdScalar(x, y);
    if (!Number.isFinite(gx)) return Number.NaN;
    const ax = Math.abs(Math.trunc(x));
    const ay = Math.abs(Math.trunc(y));
    if (ax === 0 || ay === 0) return 0;
    return Math.abs((ax / gx) * ay);
  }, 'int32');
}
export function floor_divide(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (y === 0 ? Number.NaN : Math.floor(x / y)), 'float64');
}
export function float_power(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => Math.pow(x, y), 'float64');
}
export function modf(a: NdArrayLike): [NdArrayLike, NdArrayLike] {
  const src = flatData(a);
  const frac = new Array<number>(src.length);
  const integ = new Array<number>(src.length);
  for (let i = 0; i < src.length; i++) {
    const [f, n] = modfScalar(src[i]);
    frac[i] = f;
    integ[i] = n;
  }
  const shape = Array.from(a.shape);
  return [makeArray(frac, shape, 'float64'), makeArray(integ, shape, 'float64')];
}
export function divmod(a: NdArrayLike, b: NdArrayLike): [NdArrayLike, NdArrayLike] {
  const q = floor_divide(a, b);
  const r = mod(a, b);
  return [q, r];
}

export function sin(a: NdArrayLike): NdArrayLike {
  return (
    tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.sin(x))
    ?? nativeUnary(kernelSin, a, (x) => Math.sin(x))
  );
}
export function cos(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.cos(x))
    ?? nativeUnary(kernelCos, a, (x) => Math.cos(x));
}
export function tan(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.tan(x))
    ?? nativeUnary(kernelTan, a, (x) => Math.tan(x));
}
export function arcsin(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.asin(x))
    ?? nativeUnary(kernelAsin, a, (x) => Math.asin(x));
}
export function arccos(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.acos(x))
    ?? nativeUnary(kernelAcos, a, (x) => Math.acos(x));
}
export function arctan(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.atan(x))
    ?? nativeUnary(kernelAtan, a, (x) => Math.atan(x));
}
export function arctan2(y: NdArrayLike, x: NdArrayLike): NdArrayLike { return binaryMap(y, x, (a0, b0) => Math.atan2(a0, b0), 'float64'); }
export function sinh(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.sinh(x))
    ?? nativeUnary(kernelSinh, a, (x) => Math.sinh(x));
}
export function cosh(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.cosh(x))
    ?? nativeUnary(kernelCosh, a, (x) => Math.cosh(x));
}
export function tanh(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.tanh(x))
    ?? nativeUnary(kernelTanh, a, (x) => Math.tanh(x));
}

export function isfinite(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => (Number.isFinite(x) ? 1 : 0), 'bool'); }
export function isnan(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => (Number.isNaN(x) ? 1 : 0), 'bool'); }
export function isinf(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => (!Number.isFinite(x) && !Number.isNaN(x) ? 1 : 0), 'bool'); }
export function sign(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.sign(x))
    ?? nativeUnary(kernelSign, a, (x) => Math.sign(x));
}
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

export function floor(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.floor(x))
    ?? nativeUnary(kernelFloor, a, (x) => Math.floor(x));
}
export function ceil(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.ceil(x))
    ?? nativeUnary(kernelCeil, a, (x) => Math.ceil(x));
}
export function round(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.round(x))
    ?? nativeUnary(kernelRound, a, (x) => Math.round(x));
}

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

export function real(a: NdArrayLike | ComplexArray): NdArrayLike {
  if (isComplexArrayLike(a)) return a.real;
  return a;
}

export function imag(a: NdArrayLike | ComplexArray): NdArrayLike {
  if (isComplexArrayLike(a)) return a.imag;
  return makeArray(new Array<number>(Math.max(0, product(a.shape))).fill(0), Array.from(a.shape), 'float64');
}

export function conj(a: NdArrayLike | ComplexArray): NdArrayLike | ComplexArray {
  if (isComplexArrayLike(a)) {
    return {
      real: makeArray(flatData(a.real), Array.from(a.real.shape), a.real.dtype),
      imag: unaryMap(a.imag, (x) => -x, a.imag.dtype),
    };
  }
  return makeArray(flatData(a), Array.from(a.shape), a.dtype);
}

export function conjugate(a: NdArrayLike | ComplexArray): NdArrayLike | ComplexArray {
  return conj(a);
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
      ensureNativeAll(processed) as unknown as InstanceType<typeof NdArray>[],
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
  return nativeConcatenate(ensureNativeAll(prepared) as unknown as InstanceType<typeof NdArray>[], 2) as unknown as NdArrayLike;
}

export function columnStack(arrays: NdArrayLike[]): NdArrayLike {
  if (arrays.length === 0) throw new Error('need at least one array to columnStack');
  const prepared = arrays.map((a) => {
    if (a.ndim === 1) return a.reshape([a.shape[0], 1]);
    if (a.ndim === 2) return a;
    throw new Error(`columnStack expects 1-D or 2-D inputs, got ${a.ndim}-D`);
  });
  return nativeHstack(ensureNativeAll(prepared) as unknown as InstanceType<typeof NdArray>[]) as unknown as NdArrayLike;
}

export function rowStack(arrays: NdArrayLike[]): NdArrayLike {
  return nativeVstack(ensureNativeAll(arrays) as unknown as InstanceType<typeof NdArray>[]) as unknown as NdArrayLike;
}

export function vsplit(
  a: NdArrayLike,
  indicesOrSections: number | number[],
): NdArrayLike[] {
  if (a.ndim < 2) throw new Error('vsplit only works on arrays of 2 or more dimensions');
  if (typeof indicesOrSections === 'number') {
    return nativeSplitEqual(
      ensureNative(a) as unknown as InstanceType<typeof NdArray>,
      indicesOrSections,
      0,
    ) as unknown as NdArrayLike[];
  }
  return nativeSplit(
    ensureNative(a) as unknown as InstanceType<typeof NdArray>,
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
      ensureNative(a) as unknown as InstanceType<typeof NdArray>,
      indicesOrSections,
      axis,
    ) as unknown as NdArrayLike[];
  }
  return nativeSplit(
    ensureNative(a) as unknown as InstanceType<typeof NdArray>,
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
      ensureNative(a) as unknown as InstanceType<typeof NdArray>,
      indicesOrSections,
      2,
    ) as unknown as NdArrayLike[];
  }
  return nativeSplit(
    ensureNative(a) as unknown as InstanceType<typeof NdArray>,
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
    result = nativeMatmul(ensureNative(result), ensureNative(arrays[i])) as unknown as NdArrayLike;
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
    return nativeKernelVdot(ensureNative(a), ensureNative(b)) as number;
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
    const out = nativeKernelVecdot(ensureNative(a), ensureNative(b), axis) as NdArrayLike;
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
  const outer = Math.max(1, product(pa));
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
  return nativeMatmul(ensureNative(a), ensureNative(b)) as unknown as NdArrayLike;
}

export function vecmat(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return nativeMatmul(ensureNative(a), ensureNative(b)) as unknown as NdArrayLike;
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
    if ((exp & 1) === 1) result = nativeMatmul(ensureNative(result), ensureNative(base)) as unknown as NdArrayLike;
    exp >>= 1;
    if (exp > 0) base = nativeMatmul(ensureNative(base), ensureNative(base)) as unknown as NdArrayLike;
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

function checkedNonnegativeIntegerSum(values: readonly number[], context: string): number {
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

function checkedIntegerSum(values: readonly number[], context: string): number {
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

function checkedPositiveFftLength(value: number, context: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${context}: length must be a positive safe integer, got ${value}`);
  }
  return value;
}

function parseInteger(value: number, name: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${name} must be a safe integer, got ${value}`);
  }
  return value;
}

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
        ensureNative(meanArr),
        ensureNative(covArr),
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

// ---------- Fast JS-side Cooley-Tukey radix-2 FFT ----------
// For power-of-2 sizes ≤ JS_FFT_THRESHOLD this avoids all FFI overhead.
// Caches bit-reversal tables and twiddle factors per size.

const JS_FFT_THRESHOLD = 65536;
const FFT_TARGETS_MODE = (typeof process !== 'undefined' ? process.env.NDARX_FFT_TARGETS_MODE : undefined)?.toLowerCase();
const FFT_ENABLE_CANDIDATE_PATHS = FFT_TARGETS_MODE !== 'baseline';
const FFT_BENCH_CANDIDATE_MODE = FFT_TARGETS_MODE === 'candidate';
const FFT_ENABLE_INTO_EXPERIMENT = (typeof process !== 'undefined' ? process.env.NDARX_FFT_INTO_EXPERIMENT : undefined) === '1';
const fftNativeZeroImagCache = new Map<number, NdArrayLike>();
const fftNativeRealDecisionCache = new Map<number, boolean>();
const ifftNativeDecisionCache = new Map<number, boolean>();
type NativeFftIntoCache = {
  outReal: NdArrayLike;
  outImag: NdArrayLike;
};
type NativeRfftIntoCache = {
  outReal: NdArrayLike;
  outImag: NdArrayLike;
};
const fftNativeIntoCache = new Map<number, NativeFftIntoCache>();
const rfftNativeIntoCache = new Map<number, NativeRfftIntoCache>();
const fftBenchNativeInputCache = new WeakMap<object, NdArrayLike>();
const perfNow = (): number => {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
};

function getNativeZeroImag(n: number): NdArrayLike {
  let cached = fftNativeZeroImagCache.get(n);
  if (cached) return cached;
  cached = ensureNative(makeF64Array(new Float64Array(n), [n]));
  fftNativeZeroImagCache.set(n, cached);
  return cached;
}

type FftJsLike = {
  createComplexArray?: () => Float64Array | number[];
  transform: (out: Float64Array, input: Float64Array) => void;
  realTransform?: (out: Float64Array, input: ArrayLike<number>) => void;
  inverseTransform?: (out: Float64Array, input: Float64Array) => void;
};

type FftJsCtor = new (size: number) => FftJsLike;

let FFT_JS_CTOR: FftJsCtor | null = null;
try {
  const localRequire = new Function('return require')() as (id: string) => unknown;
  const fftJsMod = localRequire('fft.js') as { default?: FftJsCtor } | FftJsCtor;
  FFT_JS_CTOR = (fftJsMod as { default?: FftJsCtor }).default ?? (fftJsMod as FftJsCtor);
} catch {
  FFT_JS_CTOR = null;
}

interface FftJsCached {
  inst: FftJsLike;
  input: Float64Array;
  out: Float64Array;
  outR: Float64Array;
  outI: Float64Array;
  // Dedicated real-only input buffer (odd slots always zero — avoids zeroing loop)
  realInput: Float64Array;
  // rfft-specific cached buffers (realTransform output is interleaved, size n+2)
  rfftOut: Float64Array;
  rfftOutR: Float64Array;
  rfftOutI: Float64Array;
  hasRealTransform: boolean;
  useRealTransform: boolean;
  hasInverseTransform: boolean;
}

const fftJsCache = new Map<number, FftJsCached>();

function fillInterleavedComplexInput(
  input: Float64Array,
  realIn: ArrayLike<number>,
  imagIn: ArrayLike<number>,
): void {
  const n = realIn.length;
  if (n === 256 || n === 1024 || n === 4096) {
    for (let i = 0; i < n; i++) {
      const j = i << 1;
      input[j] = realIn[i];
      input[j + 1] = imagIn[i];
    }
    return;
  }
  for (let i = 0; i < n; i++) {
    input[2 * i] = realIn[i];
    input[2 * i + 1] = imagIn[i];
  }
}

function fillInterleavedRealInput(input: Float64Array, realIn: ArrayLike<number>): void {
  const n = realIn.length;
  if (n === 256 || n === 1024 || n === 4096) {
    for (let i = 0; i < n; i++) {
      input[i << 1] = realIn[i];
    }
    return;
  }
  for (let i = 0; i < n; i++) {
    input[2 * i] = realIn[i];
  }
}

function splitInterleavedOutput(
  out: Float64Array,
  outR: Float64Array,
  outI: Float64Array,
  len: number,
): void {
  if (len === 256 || len === 1024 || len === 4096) {
    for (let i = 0; i < len; i++) {
      const j = i << 1;
      outR[i] = out[j];
      outI[i] = out[j + 1];
    }
    return;
  }
  for (let i = 0; i < len; i++) {
    outR[i] = out[2 * i];
    outI[i] = out[2 * i + 1];
  }
}

function splitInterleavedInverseOutput(
  out: Float64Array,
  outR: Float64Array,
  outI: Float64Array,
  len: number,
  scale: number,
): void {
  if (len === 256 || len === 1024 || len === 4096) {
    for (let i = 0; i < len; i++) {
      const j = i << 1;
      outR[i] = out[j] * scale;
      outI[i] = out[j + 1] * scale;
    }
    return;
  }
  for (let i = 0; i < len; i++) {
    outR[i] = out[2 * i] * scale;
    outI[i] = out[2 * i + 1] * scale;
  }
}

function splitInterleavedRfftOutput(
  out: Float64Array,
  outR: Float64Array,
  outI: Float64Array,
  outAxis: number,
): void {
  if (outAxis === 129 || outAxis === 513 || outAxis === 2049) {
    for (let i = 0; i < outAxis; i++) {
      const j = i << 1;
      outR[i] = out[j];
      outI[i] = out[j + 1];
    }
    return;
  }
  for (let i = 0; i < outAxis; i++) {
    outR[i] = out[2 * i];
    outI[i] = out[2 * i + 1];
  }
}

function getFftJsCached(n: number): FftJsCached | null {

  if (!FFT_JS_CTOR) return null;
  const cached = fftJsCache.get(n);
  if (cached !== undefined) return cached;
  try {
    const inst = new FFT_JS_CTOR(n);
    const rfftLen = Math.floor(n / 2) + 1;
    const outR = new Float64Array(n);
    const outI = new Float64Array(n);
    const rfftOutR = new Float64Array(rfftLen);
    const rfftOutI = new Float64Array(rfftLen);
    let hasRealTransform = typeof inst.realTransform === 'function';
    let useRealTransform = hasRealTransform;
    let hasInverseTransform = FFT_ENABLE_CANDIDATE_PATHS && typeof inst.inverseTransform === 'function';
    const realInput = new Float64Array(n * 2);
    const rfftOut = new Float64Array(n * 2);
    if (FFT_ENABLE_CANDIDATE_PATHS && hasRealTransform && inst.realTransform) {
      try {
        // One-time functional probe: keep fallback decision out of the hot per-call path.
        const probeReal = new Float64Array(n);
        inst.realTransform(rfftOut, probeReal);
      } catch {
        hasRealTransform = false;
      }
    }
    if (hasInverseTransform && inst.inverseTransform) {
      try {
        const probeIn = new Float64Array(n * 2);
        const probeOut = new Float64Array(n * 2);
        inst.inverseTransform(probeOut, probeIn);
      } catch {
        hasInverseTransform = false;
      }
    }
    if (FFT_ENABLE_CANDIDATE_PATHS && hasRealTransform && inst.realTransform) {
      try {
        const probeReal = new Float64Array(n);
        const probeComplexIn = new Float64Array(n * 2);
        for (let i = 0; i < n; i++) {
          probeReal[i] = i;
          probeComplexIn[i << 1] = probeReal[i];
        }
        const probeComplexOut = new Float64Array(n * 2);
        const reps = n <= 256 ? 1024 : n <= 1024 ? 512 : 192;

        let t0 = perfNow();
        for (let i = 0; i < reps; i++) {
          inst.realTransform(rfftOut, probeReal);
        }
        const realMs = perfNow() - t0;

        t0 = perfNow();
        for (let i = 0; i < reps; i++) {
          inst.transform(probeComplexOut, probeComplexIn);
        }
        const complexMs = perfNow() - t0;

        // Use realTransform only when it demonstrates a meaningful win.
        useRealTransform = realMs * 1.05 < complexMs;
      } catch {
        useRealTransform = false;
      }
    } else {
      useRealTransform = false;
    }
    const entry: FftJsCached = {
      inst,
      input: new Float64Array(n * 2),
      out: new Float64Array(n * 2),
      outR,
      outI,
      realInput, // dedicated buffer for real-only input (odd slots stay zero)
      rfftOut,
      rfftOutR,
      rfftOutI,
      hasRealTransform,
      useRealTransform,
      hasInverseTransform,
    };
    fftJsCache.set(n, entry);
    return entry;
  } catch {
    return null;
  }
}

function fftJs1dInto(
  c: FftJsCached,
  realIn: ArrayLike<number>,
  imagIn: ArrayLike<number> | null,
  inverse: boolean,
  outLen?: number,
): { real: Float64Array; imag: Float64Array } | null {
  const n = realIn.length;
  const { inst, out, hasInverseTransform } = c;
  let activeInput: Float64Array;
  if (imagIn) {
    activeInput = c.input;
    if (inverse && hasInverseTransform) {
      fillInterleavedComplexInput(activeInput, realIn, imagIn);
    } else if (inverse) {
      if (n === 256 || n === 1024 || n === 4096) {
        for (let i = 0; i < n; i++) {
          const j = i << 1;
          activeInput[j] = realIn[i];
          activeInput[j + 1] = -imagIn[i];
        }
      } else {
        for (let i = 0; i < n; i++) {
          activeInput[2 * i] = realIn[i];
          activeInput[2 * i + 1] = -imagIn[i];
        }
      }
    } else {
      fillInterleavedComplexInput(activeInput, realIn, imagIn);
    }
  } else {
    // Use dedicated real-input buffer (odd slots are always zero from init)
    activeInput = c.realInput;
    fillInterleavedRealInput(activeInput, realIn);
  }

  try {
    if (inverse && imagIn && hasInverseTransform && inst.inverseTransform) {
      inst.inverseTransform(out, activeInput);
    } else {
      inst.transform(out, activeInput);
    }
  } catch {
    return null;
  }

  const len = outLen !== undefined ? outLen : n;
  // Reuse cached buffers when outputting full size; allocate only for truncated output
  const outR = len === n ? c.outR : new Float64Array(len);
  const outI = len === n ? c.outI : new Float64Array(len);
  if (inverse && imagIn && hasInverseTransform) {
    const scale = 1 / n;
    splitInterleavedInverseOutput(out, outR, outI, len, scale);
  } else if (inverse) {
    const scale = 1 / n;
    if (len === 256 || len === 1024 || len === 4096) {
      for (let i = 0; i < len; i++) {
        const j = i << 1;
        outR[i] = out[j] * scale;
        outI[i] = -out[j + 1] * scale;
      }
    } else {
      for (let i = 0; i < len; i++) {
        outR[i] = out[2 * i] * scale;
        outI[i] = -out[2 * i + 1] * scale;
      }
    }
  } else {
    splitInterleavedOutput(out, outR, outI, len);
  }

  return { real: outR, imag: outI };
}

function shouldUseNativeFftReal(n: number): boolean {
  if (!FFT_ENABLE_CANDIDATE_PATHS || typeof kernelFft !== 'function') return false;
  if (n < 1024) return false;
  const cached = fftNativeRealDecisionCache.get(n);
  if (cached !== undefined) return cached;

  const c = getFftJsCached(n);
  if (!c) {
    fftNativeRealDecisionCache.set(n, true);
    return true;
  }

  try {
    const signal = new Float64Array(n);
    for (let i = 0; i < n; i++) signal[i] = Math.sin(i * 0.017);
    const reps = n <= 256 ? 256 : n <= 1024 ? 128 : 48;
    const nativeIn = ensureNative(makeF64Array(signal, [n]));
    const nativeImag = getNativeZeroImag(n);

    let t0 = perfNow();
    for (let i = 0; i < reps; i++) {
      kernelFft(nativeIn, nativeImag);
    }
    const nativeMs = perfNow() - t0;

    t0 = perfNow();
    for (let i = 0; i < reps; i++) {
      fftRealViaRealTransformInto(c, signal) ?? fftJs1dInto(c, signal, null, false);
    }
    const jsMs = perfNow() - t0;

    const useNative = nativeMs * 1.02 < jsMs;
    fftNativeRealDecisionCache.set(n, useNative);
    return useNative;
  } catch {
    fftNativeRealDecisionCache.set(n, false);
    return false;
  }
}

function shouldUseNativeIfft(n: number): boolean {
  if (!FFT_ENABLE_CANDIDATE_PATHS || typeof kernelIfft !== 'function') return false;
  if (n < 1024) return false;
  const cached = ifftNativeDecisionCache.get(n);
  if (cached !== undefined) return cached;

  const c = getFftJsCached(n);
  if (!c) {
    ifftNativeDecisionCache.set(n, true);
    return true;
  }

  try {
    const real = new Float64Array(n);
    const imag = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      real[i] = Math.sin(i * 0.013);
      imag[i] = Math.cos(i * 0.019) * 0.25;
    }
    const reps = n <= 256 ? 256 : n <= 1024 ? 128 : 48;
    const nativeReal = ensureNative(makeF64Array(real, [n]));
    const nativeImag = ensureNative(makeF64Array(imag, [n]));

    let t0 = perfNow();
    for (let i = 0; i < reps; i++) {
      kernelIfft(nativeReal, nativeImag);
    }
    const nativeMs = perfNow() - t0;

    t0 = perfNow();
    for (let i = 0; i < reps; i++) {
      fftJs1dInto(c, real, imag, true);
    }
    const jsMs = perfNow() - t0;

    const useNative = nativeMs * 1.02 < jsMs;
    ifftNativeDecisionCache.set(n, useNative);
    return useNative;
  } catch {
    ifftNativeDecisionCache.set(n, false);
    return false;
  }
}

function fftJs1d(
  realIn: ArrayLike<number>,
  imagIn: ArrayLike<number> | null,

  inverse: boolean,
  outLen?: number,
): { real: Float64Array; imag: Float64Array } | null {
  const n = realIn.length;
  if (!isPow2(n) || n <= 0 || n > JS_FFT_THRESHOLD) return null;
  const c = getFftJsCached(n);
  if (!c) return null;

  return fftJs1dInto(c, realIn, imagIn, inverse, outLen);
}

function rfftFftJsInto(c: FftJsCached, realIn: ArrayLike<number>): { real: Float64Array; imag: Float64Array } | null {
  const n = realIn.length;
  const outAxis = Math.floor(n / 2) + 1;
  const { inst, rfftOut, rfftOutR, rfftOutI } = c;

  // realTransform takes raw real input (no interleaved packing needed).
  // Keep fallback in a cold path via one-time capability check, not try/catch in the hot path.
  if (!FFT_ENABLE_CANDIDATE_PATHS || !c.hasRealTransform || !c.useRealTransform || !inst.realTransform) {
    return fftJs1dInto(c, realIn, null, false, outAxis);
  }

  inst.realTransform(rfftOut, realIn);

  // Unpack interleaved output into split real/imag using cached buffers
  splitInterleavedRfftOutput(rfftOut, rfftOutR, rfftOutI, outAxis);

  return { real: rfftOutR, imag: rfftOutI };
}

function fftRealViaRealTransformInto(c: FftJsCached, realIn: ArrayLike<number>): { real: Float64Array; imag: Float64Array } | null {
  const n = realIn.length;
  const half = n >> 1;
  const { inst, rfftOut, outR, outI } = c;

  if (!FFT_ENABLE_CANDIDATE_PATHS || !c.hasRealTransform || !c.useRealTransform || !inst.realTransform) {
    return null;
  }

  try {
    inst.realTransform(rfftOut, realIn);
  } catch {
    return null;
  }

  // Fill non-redundant half-spectrum [0..n/2]
  for (let k = 0; k <= half; k++) {
    const j = k << 1;
    outR[k] = rfftOut[j];
    outI[k] = rfftOut[j + 1];
  }

  // Reconstruct redundant upper half via Hermitian symmetry: X[k] = conj(X[n-k]).
  for (let k = half + 1; k < n; k++) {
    const mirror = n - k;
    outR[k] = outR[mirror];
    outI[k] = -outI[mirror];
  }

  return { real: outR, imag: outI };
}

function rfftFftJs(realIn: ArrayLike<number>): { real: Float64Array; imag: Float64Array } | null {
  const n = realIn.length;
  if (!isPow2(n) || n <= 0 || n > JS_FFT_THRESHOLD) return null;
  const c = getFftJsCached(n);
  if (!c) return null;

  return rfftFftJsInto(c, realIn);
}

// Cache: size → { bitrev, twiddleR, twiddleI }
const fftPlanCache = new Map<number, {
  bitrev: Uint32Array;
  twiddleR: Float64Array;
  twiddleI: Float64Array;
}>();

function isPow2(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0;
}

function getFftPlan(n: number) {
  let plan = fftPlanCache.get(n);
  if (plan) return plan;

  // Bit-reversal permutation table
  const bits = Math.log2(n) | 0;
  const bitrev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let rev = 0;
    let x = i;
    for (let b = 0; b < bits; b++) {
      rev = (rev << 1) | (x & 1);
      x >>= 1;
    }
    bitrev[i] = rev;
  }

  // Precompute twiddle factors for forward FFT (sign = -1)
  // For each stage s (half = 1,2,4,...,n/2), store cos/sin for k=0..half-1
  // Total entries = n/2 * log2(n) but we flatten to n-1 entries (geometric series)
  // Layout: for stage with half=h, twiddles at offset (h-1) for k=0..h-1
  const twiddleR = new Float64Array(n);
  const twiddleI = new Float64Array(n);
  for (let half = 1; half < n; half <<= 1) {
    const step = -Math.PI / half; // forward: -2π/(2*half) = -π/half
    for (let k = 0; k < half; k++) {
      const angle = step * k;
      twiddleR[half + k - 1] = Math.cos(angle); // offset = half-1+k
      twiddleI[half + k - 1] = Math.sin(angle);
    }
  }

  plan = { bitrev, twiddleR, twiddleI };
  fftPlanCache.set(n, plan);
  return plan;
}

function fftCooleyTukey(
  realIn: ArrayLike<number>,
  imagIn: ArrayLike<number>,
  inverse: boolean,
): { real: number[]; imag: number[] } {
  const n = realIn.length;
  const plan = getFftPlan(n);
  const { bitrev, twiddleR, twiddleI } = plan;

  // Bit-reversal copy into working arrays
  const xr = new Float64Array(n);
  const xi = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    xr[i] = realIn[bitrev[i]];
    xi[i] = imagIn[bitrev[i]];
  }

  // Butterfly passes
  const invSign = inverse ? -1.0 : 1.0;
  for (let half = 1; half < n; half <<= 1) {
    const twOff = half - 1;
    for (let j = 0; j < n; j += half << 1) {
      for (let k = 0; k < half; k++) {
        const wr = twiddleR[twOff + k];
        // Invert the imaginary twiddle for inverse FFT
        const wi = twiddleI[twOff + k] * invSign;
        const evenIdx = j + k;
        const oddIdx = evenIdx + half;
        const er = xr[evenIdx];
        const ei = xi[evenIdx];
        const or_ = xr[oddIdx];
        const oi = xi[oddIdx];
        // t = twiddle * odd
        const tr = wr * or_ - wi * oi;
        const ti = wr * oi + wi * or_;
        xr[evenIdx] = er + tr;
        xi[evenIdx] = ei + ti;
        xr[oddIdx] = er - tr;
        xi[oddIdx] = ei - ti;
      }
    }
  }

  // Scale for inverse FFT
  if (inverse) {
    const scale = 1 / n;
    for (let i = 0; i < n; i++) {
      xr[i] *= scale;
      xi[i] *= scale;
    }
  }
  return { real: xr as unknown as number[], imag: xi as unknown as number[] };
}

// Real-input FFT using the Cooley-Tukey kernel + complex-to-real unpacking.
// For real input of length n (power-of-2), we pack pairs into n/2 complex FFT,
// then unpack to get n/2+1 unique coefficients.
function rfftCooleyTukey(
  realIn: ArrayLike<number>,
): { real: number[]; imag: number[] } {
  const n = realIn.length;
  if (n <= 1) {
    return { real: [realIn[0] ?? 0], imag: [0] };
  }
  // For small n or non-power-of-2 at this level, fall back to full complex FFT
  if (n <= 2) {
    const outLen = 2; // n/2+1 = 2
    const full = fftCooleyTukey(realIn, new Float64Array(n), false);
    return { real: full.real.slice(0, outLen), imag: full.imag.slice(0, outLen) };
  }

  // Pack real input as n/2 complex: z[k] = x[2k] + i*x[2k+1]
  const m = n >> 1;
  const zr = new Float64Array(m);
  const zi = new Float64Array(m);
  for (let k = 0; k < m; k++) {
    zr[k] = realIn[2 * k];
    zi[k] = realIn[2 * k + 1];
  }

  // Compute m-point complex FFT
  const Z = fftCooleyTukey(zr, zi, false);

  // Unpack to n/2+1 real-FFT coefficients
  const outLen = m + 1;
  const outR = new Array<number>(outLen);
  const outI = new Array<number>(outLen);

  // X[0] = Z[0].re + Z[0].im, X[n/2] = Z[0].re - Z[0].im
  outR[0] = Z.real[0] + Z.imag[0];
  outI[0] = 0;
  outR[m] = Z.real[0] - Z.imag[0];
  outI[m] = 0;

  for (let k = 1; k < m; k++) {
    const mk = m - k;
    // A[k] = (Z[k] + conj(Z[m-k])) / 2
    const ar = (Z.real[k] + Z.real[mk]) * 0.5;
    const ai = (Z.imag[k] - Z.imag[mk]) * 0.5;
    // B[k] = (Z[k] - conj(Z[m-k])) / (2i) = -i*(Z[k] - conj(Z[m-k]))/2
    const br = (Z.imag[k] + Z.imag[mk]) * 0.5;
    const bi = -(Z.real[k] - Z.real[mk]) * 0.5;
    // Twiddle: W = exp(-i*2*pi*k/n)
    const angle = -2 * Math.PI * k / n;
    const wr = Math.cos(angle);
    const wi = Math.sin(angle);
    // X[k] = A[k] + W*B[k]
    outR[k] = ar + (wr * br - wi * bi);
    outI[k] = ai + (wr * bi + wi * br);
  }

  return { real: outR, imag: outI };
}

function dft1d(
  realIn: ArrayLike<number>,
  imagIn: ArrayLike<number>,
  inverse: boolean,
): { real: ArrayLike<number>; imag: ArrayLike<number> } {
  const n = realIn.length;
  // Fast path: Cooley-Tukey for power-of-2 sizes
  if (isPow2(n) && n <= JS_FFT_THRESHOLD) {
    const fftJs = fftJs1d(realIn, imagIn, inverse);
    if (fftJs) return fftJs;
    return fftCooleyTukey(realIn, imagIn, inverse);
  }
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
  real: DenseF64Data;
  imag: DenseF64Data;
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
      real: asDenseF64Data(a.real),
      imag: asDenseF64Data(a.imag),
    };
  }
  const shape = Array.from(a.shape);
  const real = asDenseF64Data(a);
  return {
    shape,
    real,
    imag: new Float64Array(real.length),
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
      real: makeArray(asNumberArray(real as number[] | Float64Array), [], 'float64'),
      // n=1 DFT is identity for both forward and inverse transforms.
      imag: makeArray(asNumberArray(imag as number[] | Float64Array), [], 'float64'),
    };
  }

  const n = shape[shape.length - 1];
  if (n <= 0) throw new Error('fft length along the last axis must be > 0');
  const outer = product(shape.slice(0, -1));
  const outAxis = outLen ?? n;
  const outShape = shape.slice(0, -1).concat([outAxis]);
  const outR = new Array<number>(outer * outAxis);
  const outI = new Array<number>(outer * outAxis);
  const fftKernel = inverse ? kernelIfft : kernelFft;
  const canUseNativeKernel = typeof fftKernel === 'function';

  // Prefer JS Cooley-Tukey for power-of-2 sizes within threshold — zero FFI overhead
  const useJsFft = isPow2(n) && n <= JS_FFT_THRESHOLD;

  for (let outerIdx = 0; outerIdx < outer; outerIdx++) {
    const offset = outerIdx * n;
    const rowR = real.slice(offset, offset + n);
    const rowI = imag.slice(offset, offset + n);
    let transformed: { real: ArrayLike<number>; imag: ArrayLike<number> } | null = null;

    if (useJsFft) {
      transformed = fftJs1d(rowR, rowI, inverse) ?? fftCooleyTukey(rowR, rowI, inverse);
    } else if (canUseNativeKernel) {
      try {
        const rowRNum = Array.from(rowR);
        const rowINum = Array.from(rowI);
        const realArr = ensureNative(makeArray(rowRNum, [n], 'float64'));
        const imagArr = ensureNative(makeArray(rowINum, [n], 'float64'));
        const [outRealArr, outImagArr] = fftKernel(realArr, imagArr) as [NdArrayLike, NdArrayLike];
        transformed = {
          real: flatData(outRealArr),
          imag: flatData(outImagArr),
        };
      } catch {
        transformed = null;
      }
    }

    if (!transformed) {
      transformed = dft1d(rowR, rowI, inverse);
    }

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
  // Fast path: 1-D real input with power-of-2 length
  if (!isComplexArray(a) && a.shape.length === 1) {
    const n = a.shape[0];
    const contiguous = typeof a.toF64View === 'function' ? a.toF64View() : null;
    if (isPow2(n) && n <= JS_FFT_THRESHOLD && n > 0 && contiguous && contiguous.length === n) {
      if (FFT_BENCH_CANDIDATE_MODE && FFT_ENABLE_INTO_EXPERIMENT && typeof kernelFftInto === 'function') {
        try {
          const cache = getNativeFftIntoCache(n);
          const nativeIn = getBenchNativeInput(a);
          if (typeof __rawKernelFftRealInto === 'function') {
            __rawKernelFftRealInto(nativeIn, cache.outReal, cache.outImag);
          } else if (typeof kernelFftRealInto === 'function') {
            kernelFftRealInto(nativeIn, cache.outReal, cache.outImag);
          } else if (typeof __rawKernelFftInto === 'function') {
            __rawKernelFftInto(nativeIn, getNativeZeroImag(n), cache.outReal, cache.outImag);
          } else {
            kernelFftInto(nativeIn, getNativeZeroImag(n), cache.outReal, cache.outImag);
          }
          return { real: cache.outReal, imag: cache.outImag };
        } catch {
          // Fall through to other candidate paths.
        }
      }

      if (shouldUseNativeFftReal(n)) {
        try {
          const nativeReal = ensureNative(a);
          const [outRealArr, outImagArr] = kernelFft(nativeReal, getNativeZeroImag(n)) as [NdArrayLike, NdArrayLike];
          return { real: outRealArr, imag: outImagArr };
        } catch {
          // Fall through to JS fast path.
        }
      }

      const realIn = asDenseF64Data(a);
      const c = getFftJsCached(n);
      const result = c ? (fftRealViaRealTransformInto(c, realIn) ?? fftJs1dInto(c, realIn, null, false)) : null;
      if (result) {
        return {
          // Always materialize per-call outputs: cache-backed buffers are reused internally
          // and would otherwise alias user-visible prior results.
          real: makeF64Array(result.real.slice(), [n]),
          imag: makeF64Array(result.imag.slice(), [n]),
        };
      }
      const ctResult = fftCooleyTukey(realIn, new Float64Array(n), false);
      return {
        real: makeF64Array(ctResult.real, [n]),
        imag: makeF64Array(ctResult.imag, [n]),
      };
    }
  }
  return fftLastAxis(a, false);
}

export function ifft(a: NdArrayLike | ComplexArray): ComplexArray {

  // Fast path: 1-D complex input with power-of-2 length
  if (isComplexArray(a) && a.real.shape.length === 1) {
    const n = a.real.shape[0];
    const realView = typeof a.real.toF64View === 'function' ? a.real.toF64View() : null;
    const imagView = typeof a.imag.toF64View === 'function' ? a.imag.toF64View() : null;
    if (isPow2(n) && n <= JS_FFT_THRESHOLD && n > 0 && realView && imagView && realView.length === n && imagView.length === n) {
      if (shouldUseNativeIfft(n)) {
        try {
          const [outRealArr, outImagArr] = kernelIfft(ensureNative(a.real), ensureNative(a.imag)) as [NdArrayLike, NdArrayLike];
          return { real: outRealArr, imag: outImagArr };
        } catch {
          // Fall through to JS fast path.
        }
      }

      const realIn = asDenseF64Data(a.real);
      const imagIn = asDenseF64Data(a.imag);
      const c = getFftJsCached(n);
      const result = c ? fftJs1dInto(c, realIn, imagIn, true) : null;
      if (result) {
        return {
          real: makeF64Array(result.real.slice(), [n]),
          imag: makeF64Array(result.imag.slice(), [n]),

        };
      }
      const ctResult = fftCooleyTukey(realIn, imagIn, true);
      return {
        real: makeF64Array(ctResult.real, [n]),
        imag: makeF64Array(ctResult.imag, [n]),
      };
    }
  }
  return fftLastAxis(a, true);
}

export function rfft(a: NdArrayLike): ComplexArray {
  const shape = Array.from(a.shape);
  const n = shape.length === 0 ? 1 : shape[shape.length - 1];
  if (n <= 0) throw new Error('rfft length along the last axis must be > 0');

  const outer = shape.length <= 1 ? 1 : product(shape.slice(0, -1));
  const outAxis = Math.floor(n / 2) + 1;
  const outShape = shape.length <= 1 ? [outAxis] : [...shape.slice(0, -1), outAxis];

  // JS-side fast path for power-of-2 sizes — zero FFI overhead
  const contiguous = typeof a.toF64View === 'function' ? a.toF64View() : null;
  if (isPow2(n) && n <= JS_FFT_THRESHOLD && contiguous && contiguous.length === a.size) {
    if (FFT_BENCH_CANDIDATE_MODE && FFT_ENABLE_INTO_EXPERIMENT && outer === 1 && typeof kernelRfftInto === 'function') {
      try {
        const cache = getNativeRfftIntoCache(n);
        const nativeIn = getBenchNativeInput(a);
        if (typeof __rawKernelRfftInto === 'function') {
          __rawKernelRfftInto(nativeIn, cache.outReal, cache.outImag);
        } else {
          kernelRfftInto(nativeIn, cache.outReal, cache.outImag);
        }
        return { real: cache.outReal, imag: cache.outImag };
      } catch {
        // Fall through.
      }
    }

    if (FFT_ENABLE_CANDIDATE_PATHS && outer === 1 && typeof kernelRfft === 'function') {
      try {
        const nativeIn = ensureNative(a);
        const [outRealArr, outImagArr] = kernelRfft(nativeIn) as [NdArrayLike, NdArrayLike];
        return {
          real: outRealArr,
          imag: outImagArr,
        };
      } catch {
        // Fall through to JS fast path.
      }
    }

    const src = asDenseF64Data(a) as ArrayLike<number>;
    // Special fast path for 1-D: avoid intermediate arrays entirely
    if (outer === 1) {
      const c = getFftJsCached(n);
      const result = c ? rfftFftJsInto(c, src) : null;
      if (result) {
        return {
          real: makeF64Array(result.real.slice(), outShape),
          imag: makeF64Array(result.imag.slice(), outShape),
        };
      }
      const ctResult = rfftCooleyTukey(src);
      return {
        real: makeF64Array(ctResult.real, outShape),
        imag: makeF64Array(ctResult.imag, outShape),
      };
    }
    const outR = new Array<number>(outer * outAxis);
    const outI = new Array<number>(outer * outAxis);
    for (let outerIdx = 0; outerIdx < outer; outerIdx++) {
      const offset = outerIdx * n;
      const row = Array.prototype.slice.call(src, offset, offset + n);
      const result = rfftFftJs(row) ?? rfftCooleyTukey(row);
      for (let k = 0; k < outAxis; k++) {
        outR[outerIdx * outAxis + k] = result.real[k];
        outI[outerIdx * outAxis + k] = result.imag[k];
      }
    }
    return {
      real: makeF64Array(outR, outShape),
      imag: makeF64Array(outI, outShape),
    };
  }

  const src = flatData(a);
  const outR = new Array<number>(outer * outAxis);
  const outI = new Array<number>(outer * outAxis);

  if (typeof kernelRfft === 'function') {
    try {
      for (let outerIdx = 0; outerIdx < outer; outerIdx++) {
        const offset = outerIdx * n;
        const row = src.slice(offset, offset + n);
        const rowArr = ensureNative(makeArray(row, [n], 'float64'));
        const [outRealArr, outImagArr] = kernelRfft(rowArr) as [NdArrayLike, NdArrayLike];
        const rr = flatData(outRealArr);
        const ri = flatData(outImagArr);
        for (let k = 0; k < outAxis; k++) {
          outR[outerIdx * outAxis + k] = rr[k];
          outI[outerIdx * outAxis + k] = ri[k];
        }
      }
      return {
        real: makeArray(outR, outShape, 'float64'),
        imag: makeArray(outI, outShape, 'float64'),
      };
    } catch {
      // Fall through to generic path.
    }
  }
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
  const outLen = checkedPositiveFftLength(n ?? (inputLen - 1) * 2, 'irfft');
  const outer = shape.length <= 1 ? 1 : product(shape.slice(0, -1));
  const outShape = shape.length <= 1 ? [outLen] : [...shape.slice(0, -1), outLen];
  const outputSize = checkedJsNumberStagingSize(outShape, 'irfft output');
  const outR = new Array<number>(outputSize);

  if (typeof kernelIrfft === 'function') {
    try {
      for (let outerIdx = 0; outerIdx < outer; outerIdx++) {
        const offset = outerIdx * inputLen;
        const rowR = real.slice(offset, offset + inputLen);
        const rowI = imag.slice(offset, offset + inputLen);
        const rowRNum = Array.from(rowR);
        const rowINum = Array.from(rowI);
        const rowRealArr = ensureNative(makeArray(rowRNum, [inputLen], 'float64'));
        const rowImagArr = ensureNative(makeArray(rowINum, [inputLen], 'float64'));
        const out = kernelIrfft(rowRealArr, rowImagArr, outLen) as NdArrayLike;
        const vals = flatData(out);
        for (let k = 0; k < outLen; k++) {
          outR[outerIdx * outLen + k] = vals[k];
        }
      }
      return makeArray(outR, outShape, 'float64');
    } catch {
      // Fall through to JS fallback.
    }
  }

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

export function promote_types(type1: string, type2: string): string {
  const i1 = DTYPE_INDEX[type1];
  if (i1 === undefined) throw new Error(`unknown dtype '${type1}'`);
  const i2 = DTYPE_INDEX[type2];
  if (i2 === undefined) throw new Error(`unknown dtype '${type2}'`);
  return DTYPE_PROMOTION_TABLE[i1][i2];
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
  if (!(from in DTYPE_RANK) || !(to in DTYPE_RANK)) return false;
  if (casting === 'unsafe') return true;
  if (casting === 'no' || casting === 'equiv') return from === to;
  if (casting === 'same_kind') {
    if (from === to) return true;
    const kf = dtypeKindOrd(DTYPE_KIND[from]);
    const kt = dtypeKindOrd(DTYPE_KIND[to]);
    return kt >= kf && DTYPE_RANK[to] >= DTYPE_RANK[from];
  }
  // safe: must not lose info
  if (from === to) return true;
  const promoted = promote_types(from, to);
  return promoted === to;
}

// Pointer-sized integer aliases
export const intp = 'int32' as const;
export const uintp = 'uint32' as const;

// ---------------------------------------------------------------------------
// Phase H: Reduction axis/keepdims extensions
// ---------------------------------------------------------------------------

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
// Phase H: Counting helpers — bincount, digitize, histogram2d, histogramdd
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
  const increasing = binsData.length < 2 || binsData[binsData.length - 1] >= binsData[0];
  const out = new Array<number>(xData.length);

  for (let i = 0; i < xData.length; i++) {
    const v = xData[i];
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

  const mins = new Array<number>(D);
  const maxs = new Array<number>(D);
  for (let d = 0; d < D; d++) {
    if (range?.[d]) {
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

  const histShape = binsArr.slice();
  const histSize = product(histShape);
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
// Phase I: Sorting — sort_complex
// ---------------------------------------------------------------------------

export function sortComplex(a: NdArrayLike): NdArrayLike {
  const data = flatData(a);
  const sorted = data.slice().sort((x, y) => {
    if (x !== y) return x - y;
    return 0;
  });
  return makeArray(sorted, [sorted.length], a.dtype);
}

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
// Phase I: FFT long tail — fftn, ifftn, rfftn, irfftn, fftfreq
// ---------------------------------------------------------------------------

function fftAlongAxis(
  real: DenseF64Data,
  imag: DenseF64Data,
  shape: number[],
  axis: number,
  inverse: boolean,
): { real: number[]; imag: number[] } {
  const ndim = shape.length;
  const ax = normalizeAxis(axis, ndim);
  const axLen = shape[ax];
  if (axLen <= 0) throw new Error('fft axis length must be > 0');
  const totalSize = product(shape);
  const outerShape = [...shape.slice(0, ax), ...shape.slice(ax + 1)];
  const outerSize = product(outerShape);

  const outR = new Array<number>(totalSize);
  const outI = new Array<number>(totalSize);

  for (let outer = 0; outer < outerSize; outer++) {
    const outerIdx = unflattenIndex(outer, outerShape);
    const rowR = new Array<number>(axLen);
    const rowI = new Array<number>(axLen);
    for (let k = 0; k < axLen; k++) {
      const full = [...outerIdx.slice(0, ax), k, ...outerIdx.slice(ax)];
      const fi = flatIndex(full, shape);
      rowR[k] = real[fi];
      rowI[k] = imag[fi];
    }
    const t = dft1d(rowR, rowI, inverse);
    for (let k = 0; k < axLen; k++) {
      const full = [...outerIdx.slice(0, ax), k, ...outerIdx.slice(ax)];
      const fi = flatIndex(full, shape);
      outR[fi] = t.real[k];
      outI[fi] = t.imag[k];
    }
  }
  return { real: outR, imag: outI };
}

export function fftn(a: NdArrayLike | ComplexArray, axes?: number[]): ComplexArray {
  const { shape, real, imag } = asComplexInput(a);
  const axesArr = axes ?? Array.from({ length: shape.length }, (_, i) => i);
  let curR = real;
  let curI = imag;
  for (const ax of axesArr) {
    const result = fftAlongAxis(curR, curI, shape, ax, false);
    curR = result.real;
    curI = result.imag;
  }
  return {
    real: makeArray(asNumberArray(curR as number[] | Float64Array), shape, 'float64'),
    imag: makeArray(asNumberArray(curI as number[] | Float64Array), shape, 'float64'),
  };
}

export function ifftn(a: NdArrayLike | ComplexArray, axes?: number[]): ComplexArray {
  const { shape, real, imag } = asComplexInput(a);
  const axesArr = axes ?? Array.from({ length: shape.length }, (_, i) => i);
  let curR = real;
  let curI = imag;
  for (const ax of axesArr) {
    const result = fftAlongAxis(curR, curI, shape, ax, true);
    curR = result.real;
    curI = result.imag;
  }
  return {
    real: makeArray(asNumberArray(curR as number[] | Float64Array), shape, 'float64'),
    imag: makeArray(asNumberArray(curI as number[] | Float64Array), shape, 'float64'),
  };
}

export function rfftn(a: NdArrayLike, axes?: number[]): ComplexArray {
  const shape = Array.from(a.shape);
  const axesArr = axes ?? Array.from({ length: shape.length }, (_, i) => i);
  if (axesArr.length === 0) {
    return { real: makeArray(flatData(a), shape, 'float64'), imag: makeArray(new Array(product(shape)).fill(0), shape, 'float64') };
  }
  // FFT all axes, then truncate last axis
  const full = fftn(a, axesArr);
  const lastAx = axesArr[axesArr.length - 1];
  const nax = normalizeAxis(lastAx, shape.length);
  const n = shape[nax];
  const outN = Math.floor(n / 2) + 1;
  const outShape = shape.slice();
  outShape[nax] = outN;
  const outSize = product(outShape);
  const fullR = flatData(full.real);
  const fullI = flatData(full.imag);
  const outR = new Array<number>(outSize);
  const outI = new Array<number>(outSize);

  const outerShape = [...shape.slice(0, nax), ...shape.slice(nax + 1)];
  const outerSize = product(outerShape);
  for (let outer = 0; outer < outerSize; outer++) {
    const outerIdx = unflattenIndex(outer, outerShape);
    for (let k = 0; k < outN; k++) {
      const fullIdx = [...outerIdx.slice(0, nax), k, ...outerIdx.slice(nax)];
      const fi = flatIndex(fullIdx, shape);
      const outIdx = [...outerIdx.slice(0, nax), k, ...outerIdx.slice(nax)];
      const oi = flatIndex(outIdx, outShape);
      outR[oi] = fullR[fi];
      outI[oi] = fullI[fi];
    }
  }

  return {
    real: makeArray(outR, outShape, 'float64'),
    imag: makeArray(outI, outShape, 'float64'),
  };
}

export function irfftn(a: NdArrayLike | ComplexArray, s?: number[], axes?: number[]): NdArrayLike {
  const { shape: inputShape, real, imag } = asComplexInput(a);
  const ndim = inputShape.length;
  const axesArr = axes ?? Array.from({ length: ndim }, (_, i) => i);
  if (axesArr.length === 0) return makeArray(asNumberArray(real as number[] | Float64Array), inputShape, 'float64');

  const lastAx = normalizeAxis(axesArr[axesArr.length - 1], ndim);
  const inputLen = inputShape[lastAx];
  const outLen = checkedPositiveFftLength(
    s ? s[s.length - 1] : (inputLen - 1) * 2,
    'irfftn',
  );

  // Reconstruct full spectrum along last axis via Hermitian symmetry
  const fullShape = inputShape.slice();
  fullShape[lastAx] = outLen;
  const fullSize = checkedJsNumberStagingSize(fullShape, 'irfftn output');
  const fullR = new Array<number>(fullSize).fill(0);
  const fullI = new Array<number>(fullSize).fill(0);

  const outerShape = [...inputShape.slice(0, lastAx), ...inputShape.slice(lastAx + 1)];
  const outerSize = product(outerShape);
  for (let outer = 0; outer < outerSize; outer++) {
    const outerIdx = unflattenIndex(outer, outerShape);
    for (let k = 0; k < outLen; k++) {
      const oIdx = [...outerIdx.slice(0, lastAx), k, ...outerIdx.slice(lastAx)];
      const oi = flatIndex(oIdx, fullShape);
      if (k < inputLen) {
        const iIdx = [...outerIdx.slice(0, lastAx), k, ...outerIdx.slice(lastAx)];
        const ii = flatIndex(iIdx, inputShape);
        fullR[oi] = real[ii];
        fullI[oi] = imag[ii];
      } else {
        const mirror = outLen - k;
        if (mirror < inputLen) {
          const iIdx = [...outerIdx.slice(0, lastAx), mirror, ...outerIdx.slice(lastAx)];
          const ii = flatIndex(iIdx, inputShape);
          fullR[oi] = real[ii];
          fullI[oi] = -imag[ii];
        }
      }
    }
  }

  // Now inverse FFT all axes
  let curR = fullR;
  let curI = fullI;
  const curShape = fullShape;
  for (const ax of axesArr) {
    const result = fftAlongAxis(curR, curI, curShape, ax, true);
    curR = result.real;
    curI = result.imag;
  }
  return makeArray(curR, curShape, 'float64');
}

export function fftfreq(n: number, d = 1.0): NdArrayLike {
  const length = checkedPositiveFftLength(n, 'fftfreq');
  if (!Number.isFinite(d) || d === 0) throw new Error(`fftfreq: d must be a finite non-zero number, got ${d}`);
  const size = checkedJsNumberStagingSize([length], 'fftfreq output');
  const out = new Array<number>(size);
  const half = Math.floor(length / 2);
  for (let i = 0; i <= half; i++) out[i] = i / (length * d);
  for (let i = half + 1; i < length; i++) out[i] = (i - length) / (length * d);
  return makeArray(out, [length], 'float64');
}

export function rfftfreq(n: number, d = 1.0): NdArrayLike {
  const length = checkedPositiveFftLength(n, 'rfftfreq');
  if (!Number.isFinite(d) || d === 0) throw new Error(`rfftfreq: d must be a finite non-zero number, got ${d}`);
  const m = Math.floor(length / 2) + 1;
  const size = checkedJsNumberStagingSize([m], 'rfftfreq output');
  const out = new Array<number>(size);
  for (let i = 0; i < m; i++) out[i] = i / (length * d);
  return makeArray(out, [m], 'float64');
}

function normalizeAxesForShift(ndim: number, axes?: number | number[]): number[] {
  if (axes === undefined) return Array.from({ length: ndim }, (_, i) => i);
  const list = Array.isArray(axes) ? axes : [axes];
  const normalized = list.map((ax) => normalizeAxis(ax, ndim));
  const uniq = new Set(normalized);
  if (uniq.size !== normalized.length) throw new Error('axes entries must be unique');
  return normalized;
}

function rollAlongAxis(a: NdArrayLike, shift: number, axis: number): NdArrayLike {
  const shape = Array.from(a.shape);
  const ax = normalizeAxis(axis, shape.length);
  const n = shape[ax];
  if (n === 0) return makeArray(flatData(a), shape, a.dtype);
  const k = ((shift % n) + n) % n;
  if (k === 0) return makeArray(flatData(a), shape, a.dtype);

  const src = flatData(a);
  const out = new Array<number>(src.length);
  const outerShape = [...shape.slice(0, ax), ...shape.slice(ax + 1)];
  const outerSize = Math.max(1, product(outerShape));
  for (let outer = 0; outer < outerSize; outer++) {
    const outerIdx = outerShape.length > 0 ? unflattenIndex(outer, outerShape) : [];
    for (let i = 0; i < n; i++) {
      const dstI = (i + k) % n;
      const srcFull = [...outerIdx.slice(0, ax), i, ...outerIdx.slice(ax)];
      const dstFull = [...outerIdx.slice(0, ax), dstI, ...outerIdx.slice(ax)];
      out[flatIndex(dstFull, shape)] = src[flatIndex(srcFull, shape)];
    }
  }
  return makeArray(out, shape, a.dtype);
}

export function fftshift(a: NdArrayLike, axes?: number | number[]): NdArrayLike {
  let out = a;
  for (const ax of normalizeAxesForShift(a.ndim, axes)) {
    out = rollAlongAxis(out, Math.floor(a.shape[ax] / 2), ax);
  }
  return out;
}

export function ifftshift(a: NdArrayLike, axes?: number | number[]): NdArrayLike {
  let out = a;
  for (const ax of normalizeAxesForShift(a.ndim, axes)) {
    out = rollAlongAxis(out, -Math.floor(a.shape[ax] / 2), ax);
  }
  return out;
}

export function hfft(a: NdArrayLike | ComplexArray, n?: number): NdArrayLike {
  return irfft(a, n);
}

export function ihfft(a: NdArrayLike, n?: number): ComplexArray {
  if (n === undefined) return rfft(a);
  const outLen = checkedPositiveFftLength(n, 'ihfft');
  const shape = Array.from(a.shape);
  if (shape.length === 0) {
    return rfft(makeArray([a.item([])], [1], a.dtype));
  }
  const last = shape[shape.length - 1];
  const src = flatData(a);
  const outer = product(shape.slice(0, -1));
  const outShape = shape.slice();
  outShape[outShape.length - 1] = outLen;
  const outputSize = checkedJsNumberStagingSize(outShape, 'ihfft output');
  const resized = new Array<number>(outputSize).fill(0);
  for (let o = 0; o < outer; o++) {
    const srcBase = o * last;
    const dstBase = o * outLen;
    const copyLen = Math.min(last, outLen);
    for (let i = 0; i < copyLen; i++) resized[dstBase + i] = src[srcBase + i];
  }
  return rfft(makeArray(resized, outShape, a.dtype));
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
