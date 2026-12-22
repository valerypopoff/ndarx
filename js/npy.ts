import { Buffer } from 'node:buffer';
import { endianness } from 'node:os';
import { types } from 'node:util';
import { checkedArrayByteSize, intrinsicTypedArrayBuffer, intrinsicTypedArrayLength,
  isSharedArrayBuffer, MAX_ARRAY_RANK } from './allocation-guards.js';
import { invokeSupported, NdarxError } from './errors.js';
import type { SupportedNdArray } from './supported-array.js';
import { NdArray, fromFloat32Array, fromFloat64Array, fromInt32Array, toTypedArray } from './stable-api.js';

type NpyDtype = 'float32' | 'float64' | 'int32';
type NpyArray = { [D in NpyDtype]: SupportedNdArray<D> }[NpyDtype];
const magic = Buffer.from([0x93, 78, 85, 77, 80, 89]);
const descriptors = { float32: 'f4', float64: 'f8', int32: 'i4' };
const native = endianness() === 'LE' ? '<' : '>';
const offsetOf = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), 'byteOffset')!.get!;

function invalid(reason: string): never {
  throw new NdarxError('NDARX_E_VALUE', 'Invalid NPY: ' + reason);
}

// Only consume the three literal fields in a plain numeric NPY header.
// Never evaluate Python, unpickle objects or infer shape from payload size.
function parseHeader(text: string) {
  if (!/^[\x20-\x7e]+\n$/.test(text)) invalid('expected an ASCII header and final newline');
  const dict = text.trim();
  if (!dict.startsWith('{') || !dict.endsWith('}')) invalid('expected a dictionary');
  const fields = dict.slice(1, -1).trim();
  const field = /(['"])(descr|fortran_order|shape)\1 *: *(?:'([^']*)'|"([^"]*)"|(True|False)|\(([0-9, ]*)\)) *(?:, *|$)/y;
  const seen = new Set<string>();
  let descr = '', fortran = false, shape: number[] = [];
  while (field.lastIndex < fields.length) {
    const match = field.exec(fields);
    if (!match || seen.has(match[2])) invalid('unknown, invalid or repeated field');
    const [, , name, single, double, flag, dims] = match;
    seen.add(name);
    if (name === 'descr' && (single ?? double)) descr = single ?? double;
    else if (name === 'fortran_order' && flag) fortran = flag === 'True';
    else if (name === 'shape' && dims !== undefined) {
      const list = dims.trim();
      if (list && !list.includes(',')) invalid('expected shape tuple');
      const parts = list ? list.replace(/,$/, '').split(',') : [];
      if (parts.length > MAX_ARRAY_RANK) invalid('too many axes');
      shape = parts.map(part => {
        if (!/^(0|[1-9]\d*)$/.test(part.trim())) invalid('expected non-negative dimensions');
        return Number(part);
      });
    } else invalid('invalid field type');
  }
  if (seen.size !== 3) invalid('missing field');
  if (!/^[<>=](?:f[48]|i4)$/.test(descr)) {
    throw new NdarxError('NDARX_E_DTYPE', 'loadNpy supports only numeric float32, float64 and int32 arrays');
  }
  return { descr, shape, fortran };
}

// Reorder raw words so signed zero and floating payload bits survive the copy.
function reorder(bytes: Buffer, shape: number[], width: number) {
  const out = Buffer.allocUnsafe(bytes.length);
  const strides = [1];
  for (let i = 1; i < shape.length; i++) strides.push(strides[i-1] * shape[i-1]);
  for (let i = 0; i < bytes.length / width; i++) {
    let src = 0, index = i;
    for (let j = shape.length - 1; j >= 0; j--) {
      src += (index % shape[j]) * strides[j];
      index = Math.floor(index / shape[j]);
    }
    for (let k = 0; k < width; k++) out[i * width + k] = bytes[src * width + k];
  }
  return out;
}

/** Read a single numeric .npy from bytes. The result is independent of the input. */
export function loadNpy(input: Uint8Array): NpyArray {
  return invokeSupported(() => {
    if (arguments.length !== 1 || !types.isUint8Array(input) || isSharedArrayBuffer(intrinsicTypedArrayBuffer(input))) {
      throw new NdarxError('NDARX_E_TYPE', 'loadNpy expects one non-shared Buffer or Uint8Array');
    }
    const file = Buffer.from(intrinsicTypedArrayBuffer(input) as ArrayBuffer, offsetOf.call(input), intrinsicTypedArrayLength(input));
    if (file.length < 12 || !file.subarray(0, 6).equals(magic)) invalid('magic or length');
    if (![1, 2, 3].includes(file[6]) || file[7] !== 0) invalid('unsupported version');
    const start = file[6] === 1 ? 10 : 12;
    const length = start === 10 ? file.readUInt16LE(8) : file.readUInt32LE(8);
    if (!length || length > 10000 || start + length > file.length) invalid('header length');
    const { descr, shape, fortran } = parseHeader(file.toString('latin1', start, start + length));
    const width = descr.endsWith('8') ? 8 : 4;
    const count = checkedArrayByteSize(shape, width, 'loadNpy');
    if (file.length - start - length !== count * width) invalid('payload length does not match shape');
    const payload = file.subarray(start + length);
    const swap = descr[0] !== '=' && descr[0] !== native;
    let bytes = payload;
    if (fortran && shape.length > 1) bytes = reorder(payload, shape, width);
    else if (swap || payload.byteOffset % width) bytes = Buffer.from(payload);
    if (swap) width === 8 ? bytes.swap64() : bytes.swap32();
    const { buffer, byteOffset } = bytes;
    if (descr.endsWith('i4')) return fromInt32Array(new Int32Array(buffer, byteOffset, count), shape);
    if (width === 4) return fromFloat32Array(new Float32Array(buffer, byteOffset, count), shape);
    return fromFloat64Array(new Float64Array(buffer, byteOffset, count), shape);
  });
}

/** Encode one array in C order as a numeric NPY 1.0 file. No filesystem access. */
export function saveNpy(array: SupportedNdArray<NpyDtype>): Buffer {
  return invokeSupported(() => {
    if (arguments.length !== 1 || !(array instanceof NdArray)) {
      throw new NdarxError('NDARX_E_TYPE', 'saveNpy expects one supported ndarx array');
    }
    if (!Object.hasOwn(descriptors, array.dtype)) {
      throw new NdarxError('NDARX_E_DTYPE', 'saveNpy supports float32, float64 and int32');
    }
    const shape = array.shape;
    const tuple = shape.join(', ') + (shape.length === 1 ? ',' : '');
    const header = `{'descr': '${native}${descriptors[array.dtype]}', 'fortran_order': False, 'shape': (${tuple}), }`;
    const start = Math.ceil((10 + header.length + 1) / 64) * 64;
    const data = toTypedArray(array);
    const out = Buffer.allocUnsafe(start + data.byteLength);
    out.set(magic);
    out[6] = 1;
    out[7] = 0;
    out.writeUInt16LE(start - 10, 8);
    out.write(header, 10, 'ascii');
    out.fill(32, 10 + header.length, start - 1);
    out[start - 1] = 10;
    out.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), start);
    return out;
  });
}
