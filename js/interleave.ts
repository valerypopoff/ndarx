import { types } from 'node:util';
import { intrinsicTypedArrayBuffer, intrinsicTypedArrayLength } from './allocation-guards.js';

const byteOffset = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Float64Array.prototype), 'byteOffset')!.get!;
const resizable = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'resizable')?.get;

function storage(view: Float64Array): ArrayBufferLike {
  if (!types.isFloat64Array(view)) throw new TypeError('expected a Float64Array');
  const buffer = intrinsicTypedArrayBuffer(view);
  if (types.isSharedArrayBuffer(buffer)) throw new TypeError('expected non-shared storage');
  return buffer;
}

function overlaps(a: number, length: number, dest: number, size: number): boolean {
  return a < dest + size * 8 && dest < a + length * 8;
}

// The dashboard joins three process counters with two allocation counters.
// Copy raw bits, including signaling NaNs, without JS floating-point conversion.
function joinThreeTwo(a: BigUint64Array, b: BigUint64Array, out: BigUint64Array, rows: number): void {
  for (let i = 0; i < rows; i++) {
    out[i * 5] = a[i * 3];
    out[i * 5 + 1] = a[i * 3 + 1];
    out[i * 5 + 2] = a[i * 3 + 2];
    out[i * 5 + 3] = b[i * 2];
    out[i * 5 + 4] = b[i * 2 + 1];
  }
}

// Both blocks have at least one column. Copy that column unconditionally
// so narrow rows need fewer loop checks. Keep each 64-bit move intact.
function joinRows(a: BigUint64Array, b: BigUint64Array, out: BigUint64Array, rows: number): void {
  const aw = a.length / rows, bw = b.length / rows;
  for (let i = 0, j = 0, k = 0; i < a.length;) {
    const endA = i + aw, endB = j + bw;
    out[k++] = a[i++];
    while (i < endA) out[k++] = a[i++];
    out[k++] = b[j++];
    while (j < endB) out[k++] = b[j++];
  }
}

// Indexed access to resizable views in the fixed loops also slows later
// fixed calls. Use bulk copies across that boundary. One lazy workspace
// holds two input blocks and their result, independent of frame size.
const blockElements = 1024;
let workspace: ArrayBuffer | undefined;
const copy = BigUint64Array.prototype.set;

function joinResizable(a: BigUint64Array, b: BigUint64Array, out: BigUint64Array, rows: number): void {
  const aw = a.length / rows, bw = b.length / rows, width = aw + bw;
  // At a KiB per row, two direct copies beat staging the row.
  if (rows === 1 || width >= 128) {
    for (let i = 0; i < rows; i++) {
      copy.call(out, new BigUint64Array(a.buffer, a.byteOffset + i * aw * 8, aw), i * width);
      copy.call(out, new BigUint64Array(b.buffer, b.byteOffset + i * bw * 8, bw), i * width + aw);
    }
    return;
  }

  const scratch = workspace ??= new ArrayBuffer(2 * blockElements * 8);
  const step = Math.floor(blockElements / width);
  // Reuse the views for all full blocks. Only a short tail needs new ones.
  for (let row = 0; row < rows;) {
    const count = Math.min(step, rows - row);
    const left = new BigUint64Array(scratch, 0, count * aw);
    const right = new BigUint64Array(scratch, left.byteLength, count * bw);
    const result = new BigUint64Array(scratch, blockElements * 8, count * width);
    do {
      copy.call(left, new BigUint64Array(a.buffer, a.byteOffset + row * aw * 8, left.length));
      copy.call(right, new BigUint64Array(b.buffer, b.byteOffset + row * bw * 8, right.length));
      if (aw === 3 && bw === 2) joinThreeTwo(left, right, result, count);
      else joinRows(left, right, result, count);
      copy.call(out, result, row * width);
      row += count;
    } while (row + count <= rows);
  }
}

// Very small transfers cost less as two word moves per element.
function joinShort(a: Uint32Array, b: Uint32Array, out: Uint32Array, rows: number): void {
  const aw = a.length / rows, bw = b.length / rows;
  for (let i = 0, j = 0, k = 0; i < a.length;) {
    const endA = i + aw, endB = j + bw;
    while (i < endA) {
      out[k++] = a[i++];
      out[k++] = a[i++];
    }
    while (j < endB) {
      out[k++] = b[j++];
      out[k++] = b[j++];
    }
  }
}

/** Join two nonempty row-major column blocks into an exact, disjoint destination. */
export function interleaveFloat64Into(
  left: Float64Array,
  right: Float64Array,
  rows: number,
  output: Float64Array,
): Float64Array {
  if (arguments.length !== 4 || !Number.isSafeInteger(rows) || rows < 1) {
    throw new RangeError('expected two blocks, a positive row count and a destination');
  }
  const x = storage(left), y = storage(right), dest = storage(output);
  const m = intrinsicTypedArrayLength(left), n = intrinsicTypedArrayLength(right);
  const size = intrinsicTypedArrayLength(output);
  const startX = byteOffset.call(left), startY = byteOffset.call(right), startOut = byteOffset.call(output);
  if (!m || !n || m % rows || n % rows || size !== m + n
      || (x === dest && overlaps(startX, m, startOut, size))
      || (y === dest && overlaps(startY, n, startOut, size))) {
    throw new RangeError('expected complete rows and an exact, non-overlapping destination');
  }

  const variable = resizable?.call(x) || resizable?.call(y) || resizable?.call(dest);
  if (variable && size < 64) {
    joinShort(new Uint32Array(x, startX, m * 2), new Uint32Array(y, startY, n * 2),
      new Uint32Array(dest, startOut, size * 2), rows);
    return output;
  }
  const a = new BigUint64Array(x, startX, m), b = new BigUint64Array(y, startY, n);
  const out = new BigUint64Array(dest, startOut, size);
  if (variable) {
    joinResizable(a, b, out, rows);
  } else if (m === rows * 3 && n === rows * 2) joinThreeTwo(a, b, out, rows);
  else if (rows === 1) {
    out.set(a);
    out.set(b, m);
  } else joinRows(a, b, out, rows);
  return output;
}
