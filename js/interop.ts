/**
 * Node.js ecosystem interop utilities (P3-D).
 *
 * Includes:
 * - TypedArray conversion helpers
 * - Buffer helpers
 * - Stream import/export in text or binary mode
 * - Optional Arrow table adapters (dynamic import)
 */

import type { Readable, Writable } from 'stream';
import type { DTypeLike } from './dtypes.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type NdArrayLike = any;

import {
  fromFloat64Array as nativeFromFloat64Array,
  fromInt32Array as nativeFromInt32Array,
  array as nativeArray,
} from './loader.js';

export type SupportedTypedArray =
  | Float64Array
  | Float32Array
  | Int32Array
  | Int16Array
  | Int8Array
  | Uint8Array
  | Uint16Array
  | Uint32Array;

export interface StreamReadOptions {
  mode?: 'text' | 'binary';
  separator?: string | RegExp;
}

export interface StreamWriteOptions {
  mode?: 'text' | 'binary';
  separator?: string;
  chunkElements?: number;
  trailingNewline?: boolean;
}

export interface FromBufferOptions {
  dtype?: DTypeLike;
  count?: number;
  offset?: number;
}

function parseStreamMode(mode: StreamReadOptions['mode'] | StreamWriteOptions['mode']): 'text' | 'binary' {
  const finalMode = mode ?? 'text';
  if (finalMode !== 'text' && finalMode !== 'binary') {
    throw new Error(`invalid stream mode: ${String(finalMode)} (expected 'text' or 'binary')`);
  }
  return finalMode;
}

function shapeSize(shape: number[]): number {
  if (shape.length === 0) return 1;
  return shape.reduce((acc, dim) => acc * dim, 1);
}

function validateShape(shape: number[]): void {
  for (let i = 0; i < shape.length; i++) {
    const dim = shape[i];
    if (!Number.isInteger(dim) || dim < 0) {
      throw new Error(`invalid shape dimension at index ${i}: ${dim}`);
    }
  }
}

/**
 * NumPy-style binary constructor.
 *
 * Mirrors `np.frombuffer(buffer, dtype=float, count=-1, offset=0)` as closely
 * as practical in JS. Returns a 1-D array.
 */
export function frombuffer(
  buffer: Buffer | ArrayBufferLike | ArrayBufferView,
  opts: FromBufferOptions = {},
): NdArrayLike {
  const dtype = opts.dtype ?? 'float64';
  const count = opts.count ?? -1;
  const offset = opts.offset ?? 0;

  if (!Number.isInteger(offset) || offset < 0) {
    throw new Error(`frombuffer: offset must be a non-negative integer, got ${offset}`);
  }
  if (!Number.isInteger(count) || count < -1) {
    throw new Error(`frombuffer: count must be -1 or a non-negative integer, got ${count}`);
  }

  const raw = toNodeBuffer(buffer);
  if (offset > raw.byteLength) {
    throw new Error(
      `frombuffer: offset ${offset} exceeds buffer length ${raw.byteLength}`,
    );
  }

  const itemsize = itemsizeForDtype(dtype);
  const sliced = raw.subarray(offset);
  const available = Math.floor(sliced.byteLength / itemsize);

  if (count === -1 && sliced.byteLength % itemsize !== 0) {
    throw new Error(
      `frombuffer: buffer length ${sliced.byteLength} after offset must be divisible by itemsize ${itemsize} for dtype ${dtype}`,
    );
  }

  const finalCount = count === -1 ? available : count;
  if (finalCount > available) {
    throw new Error(
      `frombuffer: requested count ${finalCount} exceeds available elements ${available} for dtype ${dtype}`,
    );
  }

  const used = sliced.subarray(0, finalCount * itemsize);
  return fromBuffer(used, dtype, [finalCount]);
}

function inferDtypeFromTypedArray(data: SupportedTypedArray): DTypeLike {
  if (data instanceof Float64Array) return 'float64';
  if (data instanceof Float32Array) return 'float32';
  if (data instanceof Int32Array) return 'int32';
  if (data instanceof Int16Array) return 'int16';
  if (data instanceof Int8Array) return 'int8';
  if (data instanceof Uint8Array) return 'uint8';
  if (data instanceof Uint16Array) return 'uint16';
  if (data instanceof Uint32Array) return 'uint32';
  return 'float64';
}

function itemsizeForDtype(dtype: DTypeLike): number {
  switch (dtype) {
    case 'bool':
    case 'int8':
    case 'uint8':
      return 1;
    case 'int16':
    case 'uint16':
    case 'float16':
      return 2;
    case 'int32':
    case 'uint32':
    case 'float32':
      return 4;
    case 'int64':
    case 'uint64':
    case 'float64':
      return 8;
    case 'complex64':
      return 8;
    case 'complex128':
      return 16;
    default:
      throw new Error(`unsupported dtype: ${String(dtype)}`);
  }
}

function parseTextNumbers(rawText: string, separator: string | RegExp): number[] {
  const parts = rawText.split(separator);
  const numbers: number[] = [];

  for (let i = 0; i < parts.length; i++) {
    const token = parts[i].trim();
    if (token.length === 0) continue;

    const value = Number(token);
    if (Number.isNaN(value)) {
      throw new Error(`fromStream: invalid numeric token '${token}' at position ${i}`);
    }
    numbers.push(value);
  }

  return numbers;
}

function validateChunkElements(chunkElements: number): void {
  if (!Number.isInteger(chunkElements) || chunkElements <= 0) {
    throw new Error(
      `toStream: chunkElements must be a positive integer, got ${chunkElements}`,
    );
  }
}

function withAlignedBuffer(buffer: Buffer, itemsize: number): Buffer {
  if (itemsize === 1 || buffer.byteOffset % itemsize === 0) {
    return buffer;
  }
  // TypedArray constructors require aligned byte offsets; copy misaligned slices.
  return Buffer.from(buffer);
}

function toNodeBuffer(input: Buffer | ArrayBufferLike | ArrayBufferView): Buffer {
  if (Buffer.isBuffer(input)) return input;
  if (ArrayBuffer.isView(input)) {
    return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  }
  return Buffer.from(input);
}

/**
 * Convert an NdArray to a JS TypedArray matching the current dtype when possible.
 *
 * Data is currently copied from native memory into JS memory.
 */
export function toTypedArray(a: NdArrayLike): SupportedTypedArray {
  const flat: number[] = a.toF64Array();
  const dtype: string = a.dtype;

  switch (dtype) {
    case 'float64':
      return new Float64Array(flat);
    case 'float32':
      return new Float32Array(flat);
    case 'int32':
      return new Int32Array(flat);
    case 'int16':
      return new Int16Array(flat);
    case 'int8':
      return new Int8Array(flat);
    case 'uint8':
    case 'bool':
      return new Uint8Array(flat);
    case 'uint16':
      return new Uint16Array(flat);
    case 'uint32':
      return new Uint32Array(flat);
    default:
      return new Float64Array(flat);
  }
}

/**
 * Create an NdArray from a TypedArray with explicit shape validation.
 */
export function fromTypedArray(
  data: SupportedTypedArray,
  shape: number[],
  dtype?: DTypeLike,
): NdArrayLike {
  validateShape(shape);

  const expected = shapeSize(shape);
  if (data.length !== expected) {
    throw new Error(
      `fromTypedArray: shape [${shape}] requires ${expected} elements, got ${data.length}`,
    );
  }

  const inferred = inferDtypeFromTypedArray(data);
  const targetDtype = dtype ?? inferred;

  // Fast paths for common exact matches.
  if (targetDtype === 'float64' && data instanceof Float64Array) {
    return nativeFromFloat64Array(data, shape);
  }
  if (targetDtype === 'int32' && data instanceof Int32Array) {
    return nativeFromInt32Array(data, shape);
  }

  return nativeArray(Array.from(data), shape, targetDtype);
}

/**
 * Create an NdArray from an ArrayBuffer/SharedArrayBuffer Float64 view.
 *
 * Note: this is not a zero-copy native view yet; ndarx still copies into native memory.
 */
export function fromFloat64ArrayView(
  buffer: ArrayBufferLike,
  shape: number[],
  byteOffset = 0,
): NdArrayLike {
  validateShape(shape);
  const count = shapeSize(shape);
  const view = new Float64Array(buffer, byteOffset, count);
  return nativeFromFloat64Array(view, shape);
}

/**
 * Create an NdArray from an ArrayBuffer/SharedArrayBuffer Int32 view.
 *
 * Note: this is not a zero-copy native view yet; ndarx still copies into native memory.
 */
export function fromInt32ArrayView(
  buffer: ArrayBufferLike,
  shape: number[],
  byteOffset = 0,
): NdArrayLike {
  validateShape(shape);
  const count = shapeSize(shape);
  const view = new Int32Array(buffer, byteOffset, count);
  return nativeFromInt32Array(view, shape);
}

/** Convert an NdArray to a Node.js Buffer. */
export function toBuffer(a: NdArrayLike): Buffer {
  const typed = toTypedArray(a);
  return Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
}

/**
 * Create an NdArray from a Node.js Buffer of raw numeric values.
 *
 * Supports primitive numeric dtypes. Complex dtypes are not supported here.
 */
export function fromBuffer(
  buffer: Buffer,
  dtype: DTypeLike,
  shape?: number[],
): NdArrayLike {
  const itemsize = itemsizeForDtype(dtype);
  if (buffer.byteLength % itemsize !== 0) {
    throw new Error(
      `fromBuffer: buffer length ${buffer.byteLength} is not divisible by itemsize ${itemsize} for dtype ${dtype}`,
    );
  }

  const count = buffer.byteLength / itemsize;
  const finalShape = shape ?? [count];
  validateShape(finalShape);
  if (shapeSize(finalShape) !== count) {
    throw new Error(
      `fromBuffer: shape [${finalShape}] requires ${shapeSize(finalShape)} elements, got ${count}`,
    );
  }

  const aligned = withAlignedBuffer(buffer, itemsize);
  const offset = aligned.byteOffset;
  const underlying = aligned.buffer;

  switch (dtype) {
    case 'float64':
      return fromTypedArray(new Float64Array(underlying, offset, count), finalShape, dtype);
    case 'float32':
      return fromTypedArray(new Float32Array(underlying, offset, count), finalShape, dtype);
    case 'int32':
      return fromTypedArray(new Int32Array(underlying, offset, count), finalShape, dtype);
    case 'int16':
      return fromTypedArray(new Int16Array(underlying, offset, count), finalShape, dtype);
    case 'int8':
      return fromTypedArray(new Int8Array(underlying, offset, count), finalShape, dtype);
    case 'uint8':
    case 'bool':
      return fromTypedArray(new Uint8Array(underlying, offset, count), finalShape, dtype);
    case 'uint16':
      return fromTypedArray(new Uint16Array(underlying, offset, count), finalShape, dtype);
    case 'uint32':
      return fromTypedArray(new Uint32Array(underlying, offset, count), finalShape, dtype);
    default:
      throw new Error(
        `fromBuffer: binary conversion for dtype '${dtype}' is not supported in this helper`,
      );
  }
}

async function collectStreamChunks(readable: Readable): Promise<Buffer[]> {
  const chunks: Buffer[] = [];
  for await (const chunk of readable) {
    if (Buffer.isBuffer(chunk)) {
      chunks.push(chunk);
    } else if (typeof chunk === 'string') {
      chunks.push(Buffer.from(chunk, 'utf-8'));
    } else if (ArrayBuffer.isView(chunk)) {
      chunks.push(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
    } else if (chunk instanceof ArrayBuffer) {
      chunks.push(Buffer.from(chunk));
    } else {
      throw new Error(`fromStream: unsupported chunk type: ${typeof chunk}`);
    }
  }
  return chunks;
}

/**
 * Create an NdArray from a readable stream.
 *
 * - `mode: 'text'`: parse whitespace/comma separated numbers
 * - `mode: 'binary'`: parse raw bytes for the target dtype
 */
export async function fromStream(
  readable: Readable,
  dtype: DTypeLike = 'float64',
  shape?: number[],
  opts: StreamReadOptions = {},
): Promise<NdArrayLike> {
  const mode = parseStreamMode(opts.mode);
  const chunks = await collectStreamChunks(readable);
  const combined = Buffer.concat(chunks);

  if (mode === 'binary') {
    return fromBuffer(combined, dtype, shape);
  }

  const separator = opts.separator ?? /[\s,]+/;
  const numbers = parseTextNumbers(combined.toString('utf-8'), separator);

  const finalShape = shape ?? [numbers.length];
  validateShape(finalShape);

  if (shapeSize(finalShape) !== numbers.length) {
    throw new Error(
      `fromStream: shape [${finalShape}] requires ${shapeSize(finalShape)} elements, parsed ${numbers.length}`,
    );
  }

  return nativeArray(numbers, finalShape, dtype);
}

function writeChunk(writable: Writable, chunk: Buffer | string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      writable.off('error', onError);
      reject(err);
    };
    writable.once('error', onError);

    const canContinue = writable.write(chunk, () => {
      writable.off('error', onError);
      resolve();
    });

    if (!canContinue) {
      writable.once('drain', () => {
        writable.off('error', onError);
        resolve();
      });
    }
  });
}

/**
 * Write an NdArray to a writable stream.
 *
 * - `mode: 'binary'`: writes raw bytes
 * - `mode: 'text'`: writes separated numeric text
 */
export async function toStream(
  a: NdArrayLike,
  writable: Writable,
  opts: StreamWriteOptions = {},
): Promise<void> {
  const mode = parseStreamMode(opts.mode);

  if (mode === 'binary') {
    await writeChunk(writable, toBuffer(a));
    await new Promise<void>((resolve, reject) => {
      writable.once('error', reject);
      writable.end(() => resolve());
    });
    return;
  }

  const sep = opts.separator ?? ' ';
  const trailingNewline = opts.trailingNewline ?? true;
  const chunkElements = opts.chunkElements ?? 1024;
  validateChunkElements(chunkElements);

  const flat: number[] = a.toF64Array();
  for (let i = 0; i < flat.length; i += chunkElements) {
    const end = Math.min(i + chunkElements, flat.length);
    let line = flat.slice(i, end).join(sep);
    if (!trailingNewline && i > 0) {
      line = sep + line;
    } else if (trailingNewline) {
      line += '\n';
    }
    await writeChunk(writable, line);
  }

  await new Promise<void>((resolve, reject) => {
    writable.once('error', reject);
    writable.end(() => resolve());
  });
}

/**
 * Convert NdArray data to an Apache Arrow table.
 *
 * Requires optional dependency `apache-arrow`.
 */
export async function toArrowTable(
  a: NdArrayLike,
  columnName = 'values',
): Promise<unknown> {
  let arrow: any;
  try {
    const dynamicImport = new Function(
      'specifier',
      'return import(specifier)',
    ) as (specifier: string) => Promise<any>;
    arrow = await dynamicImport('apache-arrow');
  } catch {
    throw new Error(
      "toArrowTable requires optional dependency 'apache-arrow' (npm i apache-arrow)",
    );
  }

  const typed = toTypedArray(a);
  if (typeof arrow.tableFromArrays !== 'function') {
    throw new Error('apache-arrow does not expose tableFromArrays() in this environment');
  }
  return arrow.tableFromArrays({ [columnName]: typed });
}

/**
 * Create an NdArray from an Apache Arrow table column.
 *
 * Requires optional dependency `apache-arrow` for robust runtime objects.
 */
export async function fromArrowTable(
  table: any,
  opts: { columnName?: string; shape?: number[]; dtype?: DTypeLike } = {},
): Promise<NdArrayLike> {
  const colName = opts.columnName;
  const column =
    colName != null
      ? table?.getChild?.(colName) ?? table?.getColumn?.(colName)
      : table?.getChildAt?.(0) ?? table?.getColumnAt?.(0);

  if (!column) {
    throw new Error('fromArrowTable: could not resolve Arrow column');
  }

  const values =
    typeof column.toArray === 'function'
      ? column.toArray()
      : Array.isArray(column)
        ? column
        : null;

  if (!values) {
    throw new Error('fromArrowTable: unsupported Arrow column representation');
  }

  if (
    values instanceof Float64Array ||
    values instanceof Float32Array ||
    values instanceof Int32Array ||
    values instanceof Int16Array ||
    values instanceof Int8Array ||
    values instanceof Uint8Array ||
    values instanceof Uint16Array ||
    values instanceof Uint32Array
  ) {
    return fromTypedArray(values, opts.shape ?? [values.length], opts.dtype);
  }

  if (Array.isArray(values)) {
    return nativeArray(values.map(Number), opts.shape ?? [values.length], opts.dtype ?? 'float64');
  }

  throw new Error('fromArrowTable: unable to convert Arrow values to NdArray');
}
