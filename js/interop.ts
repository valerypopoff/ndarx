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
import type { INdArray } from './ndarray.js';
import {
  MAX_ARRAY_BYTES,
  MAX_JS_NUMBER_STAGING_ELEMENTS,
  checkedArrayByteSize,
  checkedJsNumberStagingSize,
  checkedShapeProduct,
  intrinsicTypedArrayLength,
  intrinsicTypedArrayName,
  validateShapeVector,
} from './allocation-guards.js';

type NdArrayLike = INdArray;

import {
  fromFloat32Array as nativeFromFloat32Array,
  fromFloat64Array as nativeFromFloat64Array,
  fromInt32Array as nativeFromInt32Array,
  array as nativeArray,
  invokeStableBackendMethod,
  isTrustedNdArray,
  readStableBackendProperty,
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

type DynamicImport = (specifier: string) => Promise<unknown>;
type UnknownCallable = (...args: unknown[]) => unknown;
const intrinsicApply = Reflect.apply;
const intrinsicBind = Function.prototype.bind;

/**
 * Read an optional callback from an opaque integration object without trusting
 * its declared shape. Binding preserves the receiver expected by Arrow table
 * methods; a hostile getter is treated as an unavailable optional capability.
 */
function optionalMethod(value: unknown, key: string): UnknownCallable | undefined {
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null) {
    return undefined;
  }
  try {
    const candidate = Reflect.get(value, key);
    return typeof candidate === 'function'
      ? intrinsicApply(intrinsicBind, candidate, [value]) as UnknownCallable
      : undefined;
  } catch {
    return undefined;
  }
}

function callOptionalMethod(value: unknown, key: string, ...args: unknown[]): unknown {
  return optionalMethod(value, key)?.(...args);
}

function parseStreamMode(mode: StreamReadOptions['mode'] | StreamWriteOptions['mode']): 'text' | 'binary' {
  const finalMode = mode ?? 'text';
  if (finalMode !== 'text' && finalMode !== 'binary') {
    throw new Error(`invalid stream mode: ${String(finalMode)} (expected 'text' or 'binary')`);
  }
  return finalMode;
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
  assertBinaryInteropDtype(dtype, 'frombuffer');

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
  switch (intrinsicTypedArrayName(data)) {
    case 'Float64Array': return 'float64';
    case 'Float32Array': return 'float32';
    case 'Int32Array': return 'int32';
    case 'Int16Array': return 'int16';
    case 'Int8Array': return 'int8';
    case 'Uint8Array':
    case 'Uint8ClampedArray': return 'uint8';
    case 'Uint16Array': return 'uint16';
    case 'Uint32Array': return 'uint32';
    default: throw new TypeError('fromTypedArray: unsupported TypedArray kind');
  }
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

const BINARY_INTEROP_DTYPES = new Set<DTypeLike>([
  'bool', 'int8', 'int16', 'int32', 'uint8', 'uint16', 'uint32', 'float32', 'float64',
]);

function assertBinaryInteropDtype(dtype: DTypeLike, context: string): void {
  if (!BINARY_INTEROP_DTYPES.has(dtype)) {
    throw new Error(`${context}: binary conversion for dtype '${dtype}' is not supported in this helper`);
  }
}

function parseTextNumbers(rawText: string, separator: string | RegExp): number[] {
  const numbers: number[] = [];
  let tokenIndex = 0;

  const appendToken = (rawToken: string): void => {
    const token = rawToken.trim();
    if (token.length === 0) return;

    const value = Number(token);
    if (Number.isNaN(value)) {
      throw new Error(`fromStream: invalid numeric token '${token}' at position ${tokenIndex}`);
    }
    if (numbers.length === MAX_JS_NUMBER_STAGING_ELEMENTS) {
      checkedJsNumberStagingSize([numbers.length + 1], 'fromStream text output');
    }
    numbers.push(value);
    tokenIndex++;
  };

  if (typeof separator === 'string') {
    let start = 0;
    let match = rawText.indexOf(separator, start);
    while (match !== -1) {
      appendToken(rawText.slice(start, match));
      start = match + separator.length;
      match = rawText.indexOf(separator, start);
    }
    appendToken(rawText.slice(start));
    return numbers;
  }

  const flags = separator.flags.includes('g') ? separator.flags : `${separator.flags}g`;
  const matcher = new RegExp(separator.source, flags);
  let start = 0;
  for (const match of rawText.matchAll(matcher)) {
    appendToken(rawText.slice(start, match.index));
    start = match.index + match[0].length;
  }
  appendToken(rawText.slice(start));

  return numbers;
}

function snapshotTextSeparator(separator: string | RegExp): string | RegExp {
  if (typeof separator === 'string') {
    if (separator.length === 0) {
      throw new Error('fromStream: separator must not be empty');
    }
    return separator;
  }
  const snapshot = new RegExp(separator.source, separator.flags);
  const emptyProbe = new RegExp(snapshot.source, snapshot.flags.replaceAll('g', ''));
  if (emptyProbe.test('')) {
    throw new Error('fromStream: separator must not match an empty string');
  }
  return snapshot;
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

function validateTypedViewBounds(
  buffer: ArrayBufferLike,
  byteOffset: number,
  elementCount: number,
  itemsize: number,
  context: string,
): void {
  if (!Number.isSafeInteger(byteOffset) || byteOffset < 0) {
    throw new Error(`${context}: byteOffset must be a non-negative safe integer`);
  }
  if (byteOffset % itemsize !== 0) {
    throw new Error(`${context}: byteOffset ${byteOffset} must be aligned to ${itemsize} bytes`);
  }
  const requiredBytes = elementCount * itemsize;
  if (byteOffset > buffer.byteLength || requiredBytes > buffer.byteLength - byteOffset) {
    throw new Error(
      `${context}: view requires ${requiredBytes} bytes at offset ${byteOffset}, `
      + `but the buffer contains ${buffer.byteLength} bytes`,
    );
  }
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
  // Only the native and Wasm exporters guarantee an independent typed
  // copy. A contiguous NdArrayLite can return its actual backing array.
  if (isTrustedNdArray(a)) {
    const dtype = readStableBackendProperty(a, 'dtype');
    if (dtype === 'float32') return invokeStableBackendMethod(a, 'toF32TypedArray') as Float32Array;
    if (dtype === 'float64') return invokeStableBackendMethod(a, 'toF64TypedArray') as Float64Array;
  }
  const flat = a.toF64Array();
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
  const normalizedShape = validateShapeVector(shape, 'fromTypedArray shape');
  const expected = checkedShapeProduct(normalizedShape, 'fromTypedArray shape');
  let inferred = dtype === undefined ? inferDtypeFromTypedArray(data) : undefined;
  const targetDtype = dtype ?? inferred!;
  checkedArrayByteSize(normalizedShape, itemsizeForDtype(targetDtype), 'fromTypedArray output');
  if (targetDtype !== 'float64' && targetDtype !== 'int32') {
    checkedJsNumberStagingSize(normalizedShape, 'fromTypedArray conversion');
  }

  inferred ??= inferDtypeFromTypedArray(data);
  const dataLength = intrinsicTypedArrayLength(data);
  if (dataLength !== expected) {
    throw new Error(
      `fromTypedArray: shape [${normalizedShape}] requires ${expected} elements, got ${dataLength}`,
    );
  }

  // Preserve the existing admission limits above, but avoid staging
  // already represented Float32 samples in a full JS number array.
  if (targetDtype === 'float32' && inferred === 'float32') {
    return nativeFromFloat32Array(data as Float32Array, normalizedShape);
  }
  if (targetDtype === 'float64' && inferred === 'float64') {
    return nativeFromFloat64Array(data as Float64Array, normalizedShape);
  }
  if (targetDtype === 'int32' && inferred === 'int32') {
    return nativeFromInt32Array(data as Int32Array, normalizedShape);
  }

  checkedJsNumberStagingSize(normalizedShape, 'fromTypedArray conversion');
  const converted = new Array<number>(dataLength);
  for (let i = 0; i < dataLength; i++) converted[i] = data[i];
  return nativeArray(converted, normalizedShape, targetDtype);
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
  const normalizedShape = validateShapeVector(shape, 'fromFloat64ArrayView shape');
  const count = checkedArrayByteSize(normalizedShape, 8, 'fromFloat64ArrayView output');
  validateTypedViewBounds(buffer, byteOffset, count, 8, 'fromFloat64ArrayView');
  const view = new Float64Array(buffer, byteOffset, count);
  return nativeFromFloat64Array(view, normalizedShape);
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
  const normalizedShape = validateShapeVector(shape, 'fromInt32ArrayView shape');
  const count = checkedArrayByteSize(normalizedShape, 4, 'fromInt32ArrayView output');
  validateTypedViewBounds(buffer, byteOffset, count, 4, 'fromInt32ArrayView');
  const view = new Int32Array(buffer, byteOffset, count);
  return nativeFromInt32Array(view, normalizedShape);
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
  assertBinaryInteropDtype(dtype, 'fromBuffer');
  const itemsize = itemsizeForDtype(dtype);
  if (buffer.byteLength % itemsize !== 0) {
    throw new Error(
      `fromBuffer: buffer length ${buffer.byteLength} is not divisible by itemsize ${itemsize} for dtype ${dtype}`,
    );
  }

  const count = buffer.byteLength / itemsize;
  const finalShape = validateShapeVector(shape ?? [count], 'fromBuffer shape');
  const expected = checkedArrayByteSize(finalShape, itemsize, 'fromBuffer output');
  if (expected !== count) {
    throw new Error(
      `fromBuffer: shape [${finalShape}] requires ${expected} elements, got ${count}`,
    );
  }
  if (dtype !== 'float64' && dtype !== 'int32') {
    checkedJsNumberStagingSize(finalShape, 'fromBuffer conversion');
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

async function collectStreamChunks(
  readable: Readable,
  maxBytes: number,
): Promise<{ chunks: Buffer[]; totalBytes: number }> {
  const blockSize = Math.min(64 * 1024, maxBytes);
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  let block: Buffer | undefined;
  let blockLength = 0;

  const append = (source: Buffer): void => {
    if (source.byteLength === 0) return;
    let sourceOffset = 0;
    while (sourceOffset < source.byteLength) {
      block ??= Buffer.allocUnsafe(blockSize);
      const copyLength = Math.min(
        source.byteLength - sourceOffset,
        block.byteLength - blockLength,
      );
      source.copy(block, blockLength, sourceOffset, sourceOffset + copyLength);
      sourceOffset += copyLength;
      blockLength += copyLength;
      if (blockLength === block.byteLength) {
        chunks.push(block);
        block = undefined;
        blockLength = 0;
      }
    }
  };

  for await (const chunk of readable) {
    let normalized: Buffer;
    if (Buffer.isBuffer(chunk)) {
      if (chunk.byteLength > maxBytes - totalBytes) {
        throw new Error(`fromStream: input exceeds the temporary limit of ${maxBytes} bytes`);
      }
      normalized = Buffer.from(chunk);
    } else if (typeof chunk === 'string') {
      const byteLength = Buffer.byteLength(chunk, 'utf-8');
      if (byteLength > maxBytes - totalBytes) {
        throw new Error(`fromStream: input exceeds the temporary limit of ${maxBytes} bytes`);
      }
      normalized = Buffer.from(chunk, 'utf-8');
    } else if (ArrayBuffer.isView(chunk)) {
      if (chunk.byteLength > maxBytes - totalBytes) {
        throw new Error(`fromStream: input exceeds the temporary limit of ${maxBytes} bytes`);
      }
      normalized = Buffer.from(
        new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength),
      );
    } else if (chunk instanceof ArrayBuffer) {
      if (chunk.byteLength > maxBytes - totalBytes) {
        throw new Error(`fromStream: input exceeds the temporary limit of ${maxBytes} bytes`);
      }
      normalized = Buffer.from(new Uint8Array(chunk));
    } else {
      throw new Error(`fromStream: unsupported chunk type: ${typeof chunk}`);
    }
    if (normalized.byteLength > maxBytes - totalBytes) {
      throw new Error(`fromStream: input exceeds the temporary limit of ${maxBytes} bytes`);
    }
    totalBytes += normalized.byteLength;
    append(normalized);
  }
  if (block && blockLength > 0) chunks.push(block.subarray(0, blockLength));
  return { chunks, totalBytes };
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
  if (mode === 'binary') assertBinaryInteropDtype(dtype, 'fromStream');
  const separator = mode === 'text'
    ? snapshotTextSeparator(opts.separator ?? /[\s,]+/)
    : undefined;
  const requestedShape = shape === undefined
    ? undefined
    : validateShapeVector(shape, 'fromStream shape');
  const outputItemsize = itemsizeForDtype(dtype);
  const directTypedPath = dtype === 'float64' || dtype === 'int32';
  let inputLimit = mode === 'text'
    ? MAX_JS_NUMBER_STAGING_ELEMENTS
    : directTypedPath
      ? MAX_ARRAY_BYTES
      : Math.min(MAX_ARRAY_BYTES, MAX_JS_NUMBER_STAGING_ELEMENTS * outputItemsize);
  if (requestedShape) {
    const expectedElements = checkedArrayByteSize(
      requestedShape,
      outputItemsize,
      'fromStream output',
    );
    if (mode === 'text' || !directTypedPath) {
      checkedJsNumberStagingSize(requestedShape, 'fromStream conversion');
    }
    if (mode === 'binary') inputLimit = expectedElements * outputItemsize;
  }
  const { chunks, totalBytes } = await collectStreamChunks(readable, inputLimit);
  const combined = Buffer.concat(chunks, totalBytes);

  if (mode === 'binary') {
    return fromBuffer(combined, dtype, requestedShape);
  }

  const numbers = parseTextNumbers(combined.toString('utf-8'), separator!);

  const finalShape = requestedShape
    ?? validateShapeVector([numbers.length], 'fromStream shape');

  const expected = checkedShapeProduct(finalShape, 'fromStream shape');
  if (expected !== numbers.length) {
    throw new Error(
      `fromStream: shape [${finalShape}] requires ${expected} elements, parsed ${numbers.length}`,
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

  const flat = Array.from(a.toF64Array());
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
  let arrow: unknown;
  try {
    const dynamicImport = new Function(
      'specifier',
      'return import(specifier)',
    ) as DynamicImport;
    arrow = await dynamicImport('apache-arrow');
  } catch {
    throw new Error(
      "toArrowTable requires optional dependency 'apache-arrow' (npm i apache-arrow)",
    );
  }

  const typed = toTypedArray(a);
  const tableFromArrays = optionalMethod(arrow, 'tableFromArrays');
  if (tableFromArrays === undefined) {
    throw new Error('apache-arrow does not expose tableFromArrays() in this environment');
  }
  return tableFromArrays({ [columnName]: typed });
}

/**
 * Create an NdArray from an Apache Arrow table column.
 *
 * Requires optional dependency `apache-arrow` for robust runtime objects.
 */
export async function fromArrowTable(
  table: unknown,
  opts: { columnName?: string; shape?: number[]; dtype?: DTypeLike } = {},
): Promise<NdArrayLike> {
  const { columnName: colName, shape: shapeOption, dtype: requestedDtype } = opts;
  const requestedShape = shapeOption === undefined
    ? undefined
    : validateShapeVector(shapeOption, 'fromArrowTable shape');
  if (requestedDtype !== undefined) {
    const itemsize = itemsizeForDtype(requestedDtype);
    if (requestedShape) {
      checkedArrayByteSize(requestedShape, itemsize, 'fromArrowTable output');
      if (requestedDtype !== 'float64' && requestedDtype !== 'int32') {
        checkedJsNumberStagingSize(requestedShape, 'fromArrowTable conversion');
      }
    }
  }
  const column = colName != null
    ? callOptionalMethod(table, 'getChild', colName)
      ?? callOptionalMethod(table, 'getColumn', colName)
    : callOptionalMethod(table, 'getChildAt', 0)
      ?? callOptionalMethod(table, 'getColumnAt', 0);

  if (!column) {
    throw new Error('fromArrowTable: could not resolve Arrow column');
  }

  const toArray = optionalMethod(column, 'toArray');
  const values = toArray !== undefined
    ? toArray()
    : Array.isArray(column)
      ? column
      : null;

  if (!values) {
    throw new Error('fromArrowTable: unsupported Arrow column representation');
  }

  if (ArrayBuffer.isView(values)) {
    const valuesLength = intrinsicTypedArrayLength(values);
    return fromTypedArray(
      values as SupportedTypedArray,
      requestedShape ?? [valuesLength],
      requestedDtype,
    );
  }

  if (Array.isArray(values)) {
    const valuesLength = values.length;
    const finalShape = validateShapeVector(
      requestedShape ?? [valuesLength],
      'fromArrowTable shape',
    );
    const expected = checkedShapeProduct(finalShape, 'fromArrowTable shape');
    if (valuesLength !== expected) {
      throw new Error(
        `fromArrowTable: shape [${finalShape}] requires ${expected} elements, `
        + `got ${valuesLength}`,
      );
    }
    checkedJsNumberStagingSize([valuesLength], 'fromArrowTable conversion');
    const converted = new Array<number>(valuesLength);
    for (let i = 0; i < valuesLength; i++) converted[i] = Number(values[i]);
    return nativeArray(converted, finalShape, requestedDtype ?? 'float64');
  }

  throw new Error('fromArrowTable: unable to convert Arrow values to NdArray');
}
