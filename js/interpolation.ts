import { Buffer } from 'node:buffer';
import type { INdArray } from './ndarray.js';
import {
  intrinsicTypedArrayBuffer, intrinsicTypedArrayLength, intrinsicTypedArrayName, isSharedArrayBuffer, MAX_ARRAY_BYTES,
} from './allocation-guards.js';
import {
  float64ReadView, float64Snapshot, fromFloat64Array, invokeStableBackendMethod, nativeCopyInto,
  readStableBackendProperty, wasmCopyInto,
} from './loader.js';

// Every finite binary64 is an integer multiple of 2^-1074. Work in
// these units only when the fast calculation risks losing the result.
function exactInterpolation(x: number, left: number, right: number, a: number, b: number) {
  const bits = new DataView(new ArrayBuffer(8));
  function units(value: number) {
    bits.setFloat64(0, Math.abs(value));
    const exponent = bits.getUint16(0) >> 4;
    const fraction = bits.getBigUint64(0) & ((1n << 52n) - 1n);
    const magnitude = exponent === 0 ? fraction
      : ((1n << 52n) + fraction) << BigInt(exponent - 1);
    return value < 0 ? -magnitude : magnitude;
  }
  const l = units(left), r = units(right), q = units(x);
  const numerator = (r - q) * units(a) + (q - l) * units(b);
  const magnitude = numerator < 0n ? -numerator : numerator;
  // Round once to 53 significant bits, or to the subnormal grid.
  const whole = magnitude / (r - l);
  const shift = BigInt(Math.max(0, whole.toString(2).length - 53));
  const divisor = (r - l) << shift;
  let mantissa = whole >> shift;
  const twiceRemainder = (magnitude - mantissa * divisor) * 2n;
  if (twiceRemainder > divisor || (twiceRemainder === divisor && (mantissa & 1n))) mantissa++;
  const value = Number(mantissa) * 2 ** (Number(shift) - 1074);
  return numerator < 0n ? -value : value;
}

function interpolateSegment(x: number, left: number, right: number, a: number, b: number) {
  if (x === left || a === b) return a;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return a + b;
  // Use the nearer endpoint so a small remaining distance isn't lost to 1 - t.
  const l = x - left, r = right - x;
  const start = l <= r ? a : b, end = l <= r ? b : a;
  const ratio = Math.min(l, r) / (right - left);
  const result = start + ratio * (end - start);
  if (!Number.isFinite(result) || ratio < 2 ** -1022 ||
      Math.abs(result) < Math.max(2 ** -970, Math.abs(start) * 2 ** -26)) {
    return exactInterpolation(x, left, right, a, b);
  }
  return result;
}

function locateInterval(positions: Float64Array | number[], q: number, lo: number) {
  // Ordered ticks usually stay in the same interval or advance one.
  if (q >= positions[lo + 1]) lo++;
  if (q >= positions[lo] && q < positions[lo + 1]) return lo;
  let hi = positions.length - 1;
  lo = 0;
  while (hi - lo > 1) {
    const mid = lo + ((hi - lo) >>> 1);
    if (positions[mid] <= q) lo = mid;
    else hi = mid;
  }
  return lo;
}

function checkPosition(positions: Float64Array | number[], position: number, i: number) {
  if (!Number.isFinite(position) || (i && position <= positions[i - 1])) {
    throw new RangeError('[NDARX_E_VALUE] xp must be finite and strictly increasing');
  }
}

export function interpolateValues(
  queries: Float64Array | number[], positions: Float64Array | number[], samples: Float64Array | number[],
  destination?: Float64Array,
) {
  const n = positions.length;
  if (!n || n !== samples.length) throw new RangeError('[NDARX_E_VALUE] xp and fp must have the same nonzero length');
  // Keep the packet loop indexed. In the native workspace path the
  // iterator gave lower process peaks on Node 22 during repeated imports.
  if (destination === queries && nativeCopyInto) {
    for (const [i, position] of positions.entries()) checkPosition(positions, position, i);
  } else {
    for (let i = 0; i < n; i++) checkPosition(positions, positions[i], i);
  }
  const out = destination ?? new Float64Array(queries.length);
  let lo = 0;
  for (let i = 0; i < queries.length; i++) {
    const xi = queries[i];
    if (xi <= positions[0]) out[i] = samples[0];
    else if (xi >= positions[n - 1]) out[i] = samples[n - 1];
    else if (Number.isNaN(xi)) out[i] = NaN;
    else {
      lo = locateInterval(positions, xi, lo);
      out[i] = interpolateSegment(xi, positions[lo], positions[lo + 1], samples[lo], samples[lo + 1]);
    }
  }
  return out;
}

function interpolationView(data: Float64Array) {
  return float64ReadView(data, [intrinsicTypedArrayLength(data)]);
}

const byteOffset = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Float64Array.prototype), 'byteOffset')!.get!;

// A prepared grid already validated both lengths against the allocation
// limit. Rewrap ordinary matching spans without building shape metadata.
// Empty, detached, shared and mismatched views use the general importer.
function channelView(data: Float64Array, length: number, source?: Float64Array) {
  const buffer = intrinsicTypedArrayBuffer(data);
  const shared = isSharedArrayBuffer(buffer);
  if (source && (shared || buffer === source.buffer)) {
    throw new TypeError('expected a separate non-shared Float64Array destination');
  }
  if (length && !shared && intrinsicTypedArrayLength(data) === length && intrinsicTypedArrayName(data) === 'Float64Array') {
    return new Float64Array(buffer, byteOffset.call(data), length);
  }
  return source ? float64ReadView(data, [length]) : interpolationView(data);
}

function outputView(dst: Float64Array, length: number, samples: Float64Array,
  queries: Float64Array, positions: Float64Array) {
  const buffer = intrinsicTypedArrayBuffer(dst);
  if (isSharedArrayBuffer(buffer) || buffer === intrinsicTypedArrayBuffer(samples)
      || buffer === intrinsicTypedArrayBuffer(queries) || buffer === intrinsicTypedArrayBuffer(positions)) {
    throw new TypeError('expected a separate non-shared Float64Array destination');
  }
  // Validate attachment, visible length and dtype before the first write.
  return float64ReadView(dst, [length]);
}

export function interpolatePacket(x: Float64Array, xp: Float64Array, fp: Float64Array, dst?: Float64Array) {
  const queries = interpolationView(x), positions = interpolationView(xp), samples = interpolationView(fp);
  const view = dst === undefined ? undefined : outputView(dst, queries.length, samples, queries, positions);
  const result = interpolateValues(queries, positions, samples, view);
  return dst ?? result;
}

type GridIndices = Int16Array | Int32Array;

function fillIndexed(queries: Float64Array, positions: Float64Array, indices: GridIndices,
    samples: Float64Array, out: Float64Array, begin: number) {
  for (let i = begin; i < out.length; i++) {
    const j = indices[i];
    if (j < 0) out[i] = samples[~j];
    else if (j === positions.length) out[i] = NaN;
    else out[i] = interpolateSegment(queries[i], positions[j], positions[j + 1], samples[j], samples[j + 1]);
  }
}

// Reuse the owned query slots. A signed fraction measures distance from
// the nearer endpoint. Only replace ticks we can reconstruct exactly.
function cacheFractions(queries: Float64Array, positions: Float64Array, indices: GridIndices,
    begin: number, end: number) {
  const n = positions.length;
  for (let i = begin; i < end; i++) {
    const j = indices[i];
    if (j < 0) { queries[i] = NaN; continue; }
    if (j === n) { indices[i] = ~n; queries[i] = 0; continue; }
    const q = queries[i], left = positions[j], right = positions[j + 1];
    const l = q - left, r = right - q, span = right - left;
    const t = (l <= r ? l : -r) / span;
    if (Math.abs(t) >= 2 ** -1022 && (t < 0 ? right : left) + t * span === q) {
      queries[i] = t;
    } else indices[i] = ~j;
  }
}

function retrySegment(j: number, t: number, positions: Float64Array, samples: Float64Array) {
  if (j < 0) {
    const k = ~j;
    if (k === positions.length) return NaN;
    return interpolateSegment(t, positions[k], positions[k + 1], samples[k], samples[k + 1]);
  }
  const left = positions[j], right = positions[j + 1];
  const q = (t < 0 ? right : left) + t * (right - left);
  return interpolateSegment(q, left, right, samples[j], samples[j + 1]);
}

function cachedValue(j: number, t: number, positions: Float64Array, samples: Float64Array) {
  // A negative index marks a copy (NaN slot), an unreplaced tick or a NaN query.
  if (j < 0) return Number.isNaN(t) ? samples[~j] : retrySegment(j, t, positions, samples);
  const a = samples[j], b = samples[j + 1], start = t < 0 ? b : a;
  const z = start + t * (b - a), m = Math.abs(z);
  // A conservative sum bounds both cancellation thresholds. The retry
  // rechecks the original criteria before doing any exact arithmetic.
  return m >= 2 ** -970 + Math.abs(start) * 2 ** -26 && m < Infinity
    ? z : retrySegment(j, t, positions, samples);
}

function fillCached(queries: Float64Array, positions: Float64Array, indices: GridIndices,
    samples: Float64Array, out: Float64Array, end: number) {
  let i = 0;
  for (; i + 3 < end; i += 4) {
    out[i] = cachedValue(indices[i], queries[i], positions, samples);
    out[i + 1] = cachedValue(indices[i + 1], queries[i + 1], positions, samples);
    out[i + 2] = cachedValue(indices[i + 2], queries[i + 2], positions, samples);
    out[i + 3] = cachedValue(indices[i + 3], queries[i + 3], positions, samples);
  }
  for (; i < end; i++) out[i] = cachedValue(indices[i], queries[i], positions, samples);
}

// Keep the two fill closures separate. Even a disabled periodic branch
// in the shared closure raised Node 22 peaks during repeated preparation.
const usePeriodicLoop = process.versions.node.startsWith('24.');

// Leave at most four interpolations per group for the optimizer to inline.
// Pure copies and irregular patterns use the general four-wide loop.
function hasMixedLanes(indices: GridIndices) {
  let copies = 0;
  for (let i = 0; i < 8; i++) if (indices[i] < 0) copies++;
  return copies >= 4 && copies < 8;
}

function checkLanes(queries: Float64Array, indices: GridIndices, begin: number, end: number) {
  for (let i = begin; i < end; i++) {
    const j = indices[i];
    // Negative indices must be direct copies, never retries or NaN ticks.
    if (j < 0 && !Number.isNaN(queries[i])) return false;
    if (i >= 8) {
      // Keep each lane moving forward. Copy indices are complemented.
      const prior = indices[i - 8];
      if ((j < 0) !== (prior < 0) || (j < 0 ? j > prior : j < prior)) return false;
    }
  }
  return true;
}

function fillPeriodic(queries: Float64Array, positions: Float64Array, indices: GridIndices,
    samples: Float64Array, out: Float64Array, end: number) {
  let i = 0;
  for (; i + 7 < end; i += 8) {
    const j0 = indices[i];
    out[i] = j0 < 0 ? samples[~j0] : cachedValue(j0, queries[i], positions, samples);
    const j1 = indices[i + 1];
    out[i + 1] = j1 < 0 ? samples[~j1] : cachedValue(j1, queries[i + 1], positions, samples);
    const j2 = indices[i + 2];
    out[i + 2] = j2 < 0 ? samples[~j2] : cachedValue(j2, queries[i + 2], positions, samples);
    const j3 = indices[i + 3];
    out[i + 3] = j3 < 0 ? samples[~j3] : cachedValue(j3, queries[i + 3], positions, samples);
    const j4 = indices[i + 4];
    out[i + 4] = j4 < 0 ? samples[~j4] : cachedValue(j4, queries[i + 4], positions, samples);
    const j5 = indices[i + 5];
    out[i + 5] = j5 < 0 ? samples[~j5] : cachedValue(j5, queries[i + 5], positions, samples);
    const j6 = indices[i + 6];
    out[i + 6] = j6 < 0 ? samples[~j6] : cachedValue(j6, queries[i + 6], positions, samples);
    const j7 = indices[i + 7];
    out[i + 7] = j7 < 0 ? samples[~j7] : cachedValue(j7, queries[i + 7], positions, samples);
  }
  for (; i < end; i++) out[i] = cachedValue(indices[i], queries[i], positions, samples);
}

function makeGridFill(queries: Float64Array, positions: Float64Array, indices: GridIndices) {
  let ready = 0, initialCalls = 8;
  return function fill(samples: Float64Array, out: Float64Array) {
    if (initialCalls) initialCalls--;
    else {
      if (ready < out.length) {
        const end = Math.min(ready + Math.ceil(out.length / 32), out.length);
        cacheFractions(queries, positions, indices, ready, end);
        ready = end;
      }
      fillCached(queries, positions, indices, samples, out, ready);
    }
    if (ready < out.length) fillIndexed(queries, positions, indices, samples, out, ready);
    return out;
  };
}

function makePeriodicFill(queries: Float64Array, positions: Float64Array, indices: GridIndices) {
  let ready = 0, initialCalls = 8;
  let periodic = true;
  return function fill(samples: Float64Array, out: Float64Array) {
    if (initialCalls) initialCalls--;
    else {
      if (ready < out.length) {
        const end = Math.min(ready + Math.ceil(out.length / 32), out.length);
        cacheFractions(queries, positions, indices, ready, end);
        if (periodic) periodic = checkLanes(queries, indices, ready, end);
        ready = end;
      }
      if (periodic && ready === out.length) fillPeriodic(queries, positions, indices, samples, out, ready);
      else fillCached(queries, positions, indices, samples, out, ready);
    }
    if (ready < out.length) fillIndexed(queries, positions, indices, samples, out, ready);
    return out;
  };
}

const copyClock = Float64Array.prototype.set;

// Own only the visible coordinate spans. Never key a cache by a mutable packet.
export function preparePacketGrid(x: Float64Array, xp: Float64Array) {
  const times = interpolationView(xp);
  const n = times.length;
  if (!n) throw new RangeError('[NDARX_E_VALUE] xp must be nonempty');
  for (let i = 0; i < n; i++) checkPosition(times, times[i], i);
  const count = intrinsicTypedArrayLength(x);
  const Index = n <= 32767 ? Int16Array : Int32Array;
  const bytes = times.byteLength + count * (8 + Index.BYTES_PER_ELEMENT);
  const sharedTimes = isSharedArrayBuffer(intrinsicTypedArrayBuffer(xp));
  let positions: Float64Array, queries: Float64Array, indices: GridIndices;
  if (bytes <= MAX_ARRAY_BYTES && !sharedTimes
      && !isSharedArrayBuffer(intrinsicTypedArrayBuffer(x))) {
    const ticks = interpolationView(x);
    // One unpooled allocation. Both copies and every index are initialized
    // before the grid is used. No view of this storage escapes to the caller.
    const storage = Buffer.allocUnsafeSlow(bytes).buffer;
    positions = new Float64Array(storage, 0, n);
    queries = new Float64Array(storage, times.byteLength, count);
    indices = new Index(storage, times.byteLength + ticks.byteLength, count);
    copyClock.call(positions, times);
    copyClock.call(queries, ticks);
  } else {
    // Shared times were already snapshotted by interpolationView. Preserve
    // the per-array cap when the combined grid would exceed it.
    positions = sharedTimes ? times : new Float64Array(times);
    queries = float64Snapshot(x, [count]);
    indices = new Index(count);
  }
  // Negative entries copy one sample (~index), n marks a NaN query.
  // The per-array byte limit keeps all Float64 sample indices in Int32.
  const first = positions[0], last = positions[n - 1];
  const density = (n - 1) / (last - first);
  let lo = 0, lower = first, upper = positions[1];
  for (let i = 0; i < queries.length; i++) {
    const q = queries[i];
    if (q >= lower && q < upper) {
      indices[i] = q === lower ? ~lo : lo;
      continue;
    }
    if (q === upper && q < last) {
      lower = upper;
      upper = positions[lo + 2];
      lo++;
      indices[i] = ~lo;
      continue;
    }
    if (q <= first) { indices[i] = ~0; continue; }
    if (q >= last) { indices[i] = ~(n - 1); continue; }
    if (Number.isNaN(q)) { indices[i] = n; continue; }
    // A nearly uniform clock can skip binary search even for shuffled
    // ticks. Treat the estimate only as a hint, including on overflow.
    const guess = ((q - first) * density) | 0;
    lo = guess >= 0 && guess < n - 1 && positions[guess] <= q && q < positions[guess + 1]
      ? guess : locateInterval(positions, q, lo);
    lower = positions[lo];
    upper = positions[lo + 1];
    indices[i] = q === lower ? ~lo : lo;
  }
  // Leave short-lived grids alone. For longer streams spread the extra
  // work over 32 channels so no single frame pays for the entire grid.
  const fill = usePeriodicLoop && queries.length >= 128 && hasMixedLanes(indices)
    ? makePeriodicFill(queries, positions, indices) : makeGridFill(queries, positions, indices);
  return (fp: Float64Array, dst?: Float64Array) => {
    const samples = channelView(fp, n);
    if (samples.length !== n) throw new RangeError('[NDARX_E_VALUE] fp length must match xp');
    if (dst === undefined) return fill(samples, new Float64Array(queries.length));
    fill(samples, channelView(dst, queries.length, samples));
    return dst;
  };
}

// Lease one bounded workspace. Reentrant calls cannot reuse an
// active lease. Only the backend's independent output copy escapes.
let workspace: Float64Array | undefined;
const maxCachedValues = 131072;

export function interpolateArrays(x: INdArray, xp: INdArray, fp: INdArray) {
  const shape = readStableBackendProperty(x, 'shape') as number[];
  if (readStableBackendProperty(xp, 'ndim') !== 1 || readStableBackendProperty(fp, 'ndim') !== 1) {
    throw new RangeError('[NDARX_E_VALUE] xp and fp must be vectors');
  }
  const size = readStableBackendProperty(x, 'size') as number;
  const n = readStableBackendProperty(xp, 'size') as number;
  if (!n || n !== readStableBackendProperty(fp, 'size')) {
    throw new RangeError('[NDARX_E_VALUE] xp and fp must have the same nonzero length');
  }
  if ((!nativeCopyInto && !wasmCopyInto) || size + 2 * n > maxCachedValues) {
    const read = (a: INdArray) => invokeStableBackendMethod(a, 'toF64TypedArray') as Float64Array;
    return fromFloat64Array(interpolateValues(read(x), read(xp), read(fp)), shape);
  }
  const length = size + 2 * n;
  const scratch = workspace && workspace.length >= length ? workspace : new Float64Array(length);
  workspace = undefined;
  try {
    const copy = (a: INdArray, offset: number, count: number) => {
      const view = scratch.subarray(offset, offset + count);
      if (!count) return view;
      if (nativeCopyInto) invokeStableBackendMethod(a, 'copyF64Into', [view.buffer, view.byteOffset]);
      else invokeStableBackendMethod(a, 'toF64TypedArrayInto', [view]);
      return view;
    };
    const queries = copy(x, 0, size);
    interpolateValues(queries, copy(xp, size, n), copy(fp, size + n, n), queries);
    return fromFloat64Array(queries, shape);
  } finally {
    workspace = scratch;
  }
}
