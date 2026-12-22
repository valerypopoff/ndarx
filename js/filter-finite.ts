import { Buffer } from 'node:buffer';
import { types } from 'node:util';
import { intrinsicTypedArrayBuffer, intrinsicTypedArrayLength, MAX_ARRAY_BYTES } from './allocation-guards.js';

const values = Float64Array.prototype.values;
const finite = Number.isFinite;
const set = Float64Array.prototype.set;
const tileSize = 96;
const byteOffset = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Float64Array.prototype), 'byteOffset')!.get!;

function compactInto(input: Float64Array, n: number, out: Float64Array): Float64Array {
  if (!types.isFloat64Array(out)) throw new TypeError('expected a Float64Array destination');
  const buffer = intrinsicTypedArrayBuffer(out);
  if (types.isSharedArrayBuffer(buffer) || buffer === intrinsicTypedArrayBuffer(input)) {
    throw new TypeError('destination must have separate non-shared storage');
  }
  const capacity = intrinsicTypedArrayLength(out);
  if (!capacity) values.call(out); // Reject invalid views even for an empty packet.
  if (capacity < n) throw new RangeError('destination must hold the entire input');
  const offset = byteOffset.call(out);
  let kept = 0;
  let i = 0;
  for (; i + 3 < n; i += 4) {
    const a = input[i], b = input[i + 1], c = input[i + 2], d = input[i + 3];
    if (finite(a)) out[kept++] = a;
    if (finite(b)) out[kept++] = b;
    if (finite(c)) out[kept++] = c;
    if (finite(d)) out[kept++] = d;
  }
  for (; i < n; i++) {
    const value = input[i];
    if (finite(value)) out[kept++] = value;
  }
  // Bypass user-defined subarray/species and preserve the unused suffix.
  return new Float64Array(buffer, offset, kept);
}

/** Return an owned, transferable vector, or a borrowed prefix of a separate
 * destination with room for every input. Reuse overwrites earlier prefixes. */
export function filterFiniteFloat64(input: Float64Array, destination?: Float64Array): Float64Array;
export function filterFiniteFloat64(input: Float64Array): Float64Array {
  if (arguments.length > 2 || !types.isFloat64Array(input)
      || types.isSharedArrayBuffer(intrinsicTypedArrayBuffer(input))) {
    throw new TypeError('expected a non-shared Float64Array and optional destination');
  }
  const n = intrinsicTypedArrayLength(input);
  if (!n) values.call(input); // Detached and out-of-bounds views also report zero length.
  if (n > MAX_ARRAY_BYTES / 8) throw new RangeError('input exceeds array size limit');
  if (arguments.length === 2 && arguments[1] !== undefined) return compactInto(input, n, arguments[1]);
  if (!n) return new Float64Array(0);

  // No callbacks or concurrent writes between sizing and copying.
  let kept = 0, i = 0;
  for (; i + 3 < n; i += 4) {
    kept += +finite(input[i]) + +finite(input[i + 1])
      + +finite(input[i + 2]) + +finite(input[i + 3]);
  }
  for (; i < n; i++) kept += +finite(input[i]);
  if (kept === n) return new Float64Array(input);
  if (!kept) return new Float64Array(0);

  // Unpooled storage is transferable. Every byte is written before return.
  const out = new Float64Array(Buffer.allocUnsafeSlow(kept * 8).buffer);
  const tile = new Float64Array(tileSize);

  // Short bulk copies kept process peaks lower than a direct scatter on
  // repeated packets. Only the accepted prefix of each tile reaches out.
  let pos = 0;
  for (let start = 0; start < n; start += tileSize) {
    const end = Math.min(start + tileSize, n);
    let count = 0;
    for (let k = start; k < end; k++) {
      const value = input[k];
      tile[count] = value;
      count += +finite(value);
    }
    if (count) set.call(out, new Float64Array(tile.buffer, 0, count), pos);
    pos += count;
  }
  if (pos !== kept || out.length !== kept) throw new Error('incomplete finite selection');
  return out;
}
