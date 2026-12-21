/**
 * Characterized miscellaneous iteration, broadcasting, and runtime helpers.
 *
 * This module is deliberately independent from the broad `p2-core` barrel.
 * The compatibility adapter (`p2-misc-compat.ts`) supplies the remaining
 * miscellaneous exports that have not yet been split into domain owners.
 */

import type { NdArrayLike } from './p2-internal.js';
import {
  computeBroadcastShape,
  flatData,
  flatIndex,
  makeArray,
  product,
  unflattenIndex,
} from './p2-internal.js';
import { validateShapeVector } from './allocation-guards.js';
import { NdArray, tier as bindingTier, wasmTierFlavor as bindingWasmTierFlavor } from './loader.js';
import { broadcastArrays } from './p2-indexing.js';
import { i0Scalar } from './p2-misc-internal.js';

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

  // Retain the existing runtime field for experimental compatibility. Although
  // TypeScript marks it private, JavaScript consumers can observe it.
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

export function i0(a: NdArrayLike): NdArrayLike {
  return makeArray(flatData(a).map(i0Scalar), a.shape, 'float64');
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
