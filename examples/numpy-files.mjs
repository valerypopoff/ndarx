// Optional adapter for trusted, little-endian NumPy files. The application
// supplies numpy-ts so importing ndarx never loads a second array runtime.
import { endianness } from 'node:os';
import * as np from 'ndarx';

export function numpyFiles({ parseNpyHeader, empty, serializeNpy }) {
  if (endianness() !== 'LE') throw new Error('This example requires a little-endian host');

  function read(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.buffer instanceof SharedArrayBuffer) {
      throw new TypeError('Expected a non-shared Uint8Array or Buffer');
    }
    // Limit header parsing and check the declared layout before importing data.
    const { header, dataOffset } = parseNpyHeader(bytes.subarray(0, 65536));
    const { descr, fortran_order: fortran, shape } = header;
    if (fortran || (descr !== '<f4' && descr !== '<f8')) {
      throw new TypeError('Expected a C-order little-endian Float32 or Float64 file');
    }
    const Type = descr === '<f4' ? Float32Array : Float64Array;
    const width = Type.BYTES_PER_ELEMENT;
    if (shape.length > 64 || shape.some(n => !Number.isSafeInteger(n) || n < 0 || n > 0x7fffffff)) {
      throw new RangeError('Invalid NumPy shape');
    }
    const count = shape.reduce((n, d) => n * d, 1);
    if (!Number.isSafeInteger(count) || count * width > 2 ** 30 || dataOffset < 10 ||
        bytes.byteLength !== dataOffset + count * width) {
      throw new RangeError('NumPy payload must match the shape and fit in 1 GiB');
    }
    // Node Buffers may start at an unaligned byte offset. Only those need staging.
    const start = bytes.byteOffset + dataOffset;
    const source = start % width === 0
      ? new Type(bytes.buffer, start, count)
      : new Type(new Uint8Array(bytes.subarray(dataOffset)).buffer);
    return Type === Float32Array
      ? np.fromFloat32Array(source, shape)
      : np.fromFloat64Array(source, shape);
  }

  function write(array) {
    if (!(array instanceof np.NdArray) || !['float32', 'float64'].includes(array.dtype)) {
      throw new TypeError('Expected a Float32 or Float64 ndarx array');
    }
    const target = empty([...array.shape], array.dtype);
    try {
      if (array.dtype === 'float64') np.copyToFloat64Array(array, target.data);
      else target.data.set(np.toTypedArray(array));
      return serializeNpy(target);
    } finally {
      target.dispose();
    }
  }

  return { read, write };
}
