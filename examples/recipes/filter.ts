import assert from 'node:assert/strict';
import { array, filterFloat64Frame, interp, prepareInterp } from 'ndarx';

// Removing only DC means subtracting the frame mean. Use private buffers.
export function removeOffset(frame: Float64Array, out: Float64Array) {
  const n = frame.length;
  if (!n || n !== out.length || frame.buffer === out.buffer) {
    throw new RangeError('use a separate output of the same nonzero length');
  }
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) {
    lo = Math.min(lo, frame[i]);
    hi = Math.max(hi, frame[i]);
  }
  const peak = Math.max(Math.abs(lo), Math.abs(hi));
  if (!Number.isFinite(peak)) throw new RangeError('expected finite samples');
  if (lo === hi) return out.fill(0);

  // Subtract a nearby reference exactly when all readings are within
  // a factor of two on the same side of zero. Preserve fractional offsets.
  const base = lo >= hi / 2 || hi <= lo / 2 ? frame[0] : 0;
  // Power-of-two scaling protects the sum and tiny residuals.
  const scale = peak >= Number.MAX_VALUE / n ? 2 ** (-1 - Math.ceil(Math.log2(n)))
    : peak < 2 ** -500 ? 2 ** 512 : 1;
  let sum = 0, correction = 0;
  for (let i = 0; i < n; i++) {
    const v = (frame[i] - base) * scale;
    const next = sum + v;
    // Neumaier compensation retains small terms across cancellation.
    correction += Math.abs(sum) >= Math.abs(v) ? (sum - next) + v : (v - next) + sum;
    sum = next;
  }
  const mean = (sum + correction) / n;
  if (!Number.isFinite(((lo - base) * scale - mean) / scale) ||
      !Number.isFinite(((hi - base) * scale - mean) / scale)) {
    throw new RangeError('centered sample exceeds Float64 range');
  }
  for (let i = 0; i < n; i++) out[i] = ((frame[i] - base) * scale - mean) / scale;
  return out;
}

// For a tone, use a notch. At 1 kHz, eight samples give 125 Hz per bin.
// Reject 250 Hz (bin 2) while retaining the baseline and 125 Hz signal.
// true selects a one-sided gain with Math.floor(n / 2) + 1 bins.
// Bin k is k * sampleRate / n Hz. Only even n includes a Nyquist bin.
const gain = array([1, 1, 0, 1, 1], 'float64');
const out = new Float64Array(8);
for (const offset of [10, 20]) {
  const clean = Float64Array.from({ length: 8 }, (_, i) => offset + Math.sin(Math.PI * i / 4));
  const noisy = clean.map((x, i) => x + 3 * Math.cos(Math.PI * i / 2));
  const result = filterFloat64Frame(noisy, gain, true, out);
  assert.equal(result, out);
  result.forEach((x, i) => assert.ok(Math.abs(x - clean[i]) < 1e-12));
}
console.log('filter | rejected 250 Hz and retained 125 Hz');

// Resample an irregular accelerometer packet onto eight 1 ms ticks.
// Reject gaps longer than 2 ms rather than filling a sensor outage.
function alignPacket(times: Float64Array, readings: Float64Array) {
  if (times.length === 0 || times[0] > 0 || times[times.length - 1] < 7) {
    throw new RangeError('packet must cover the entire frame');
  }
  for (let i = 1; i < times.length; i++) {
    if (times[i] - times[i - 1] > 2) throw new RangeError('sensor outage');
  }
  return interp(Float64Array.of(0, 1, 2, 3, 4, 5, 6, 7), times, readings);
}

const aligned = alignPacket(Float64Array.of(0, 2, 3, 4, 6, 7), Float64Array.of(10, 12, 11, 10, 8, 9));
assert.deepEqual(aligned, Float64Array.of(10, 11, 12, 11, 10, 9, 8, 9));
assert.throws(() => alignPacket(Float64Array.of(0, 7), Float64Array.of(10, 9)), /outage/);
assert.equal(removeOffset(aligned, out), out);
out.forEach((v, i) => assert.ok(Math.abs(v - (aligned[i] - 10)) < 1e-12));
console.log('filter | resampled and removed offset', out);

// Two axes share the same irregular timestamps. Locate intervals once.
const align = prepareInterp(
  Float64Array.of(0, 1, 2, 3, 4, 5, 6, 7),
  Float64Array.of(0, 2, 3, 4, 6, 7),
);
const frame = new Float64Array(8);
const axes = [Float64Array.of(10, 12, 11, 10, 8, 9), Float64Array.of(20, 24, 22, 20, 16, 18)];
for (const [i, readings] of axes.entries()) {
  align(readings, frame);
  removeOffset(frame, out);
  // Consume the filtered samples before the next axis overwrites them.
  out.forEach((v, j) => assert.ok(Math.abs(v - (i + 1) * (aligned[j] - 10)) < 1e-12));
}
