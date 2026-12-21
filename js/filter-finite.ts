import { Buffer } from 'node:buffer';
import { types } from 'node:util';
import { intrinsicTypedArrayBuffer, intrinsicTypedArrayLength, MAX_ARRAY_BYTES } from './allocation-guards.js';

const values = Float64Array.prototype.values;
const finite = Number.isFinite;
const set = Float64Array.prototype.set;
const tileSize = 96;

/** Compact finite readings into an independently owned, exact-length vector. */
export function filterFiniteFloat64(input: Float64Array): Float64Array {
  if (arguments.length !== 1 || !types.isFloat64Array(input)
      || types.isSharedArrayBuffer(intrinsicTypedArrayBuffer(input))) {
    throw new TypeError('expected one non-shared Float64Array');
  }
  const n = intrinsicTypedArrayLength(input);
  if (!n) {
    // Detached and out-of-bounds views also report zero length.
    values.call(input);
    return new Float64Array(0);
  }
  if (n > MAX_ARRAY_BYTES / 8) throw new RangeError('input exceeds array size limit');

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
