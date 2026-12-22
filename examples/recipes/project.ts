import assert from 'node:assert/strict';
import { projectionMeanSquareFloat64 } from 'ndarx';

// Three rows of paired readings. Each weight column defines one output.
const readings = Float64Array.of(1, 2, 3, 4, 5, 6);
const weights = Float64Array.of(
  1,  1,
  1, -1,
);

// Center each input column, project and reduce without storing all scores.
const energy = projectionMeanSquareFloat64(readings, 2, weights);
// The centered sums are -4, 0, 4. The centered differences are all zero.
assert.ok(Math.abs(energy[0] - 32 / 3) < 1e-12);
assert.equal(energy[1], 0);
console.log('project | mean square of sum and difference', energy);

// Capture one coefficient matrix per stream. Widen before taking means.
// Reuse large scratch through short bursts. Shrink after eight consecutive
// packets using at most a quarter of it. Each result owns its storage.
export function makeProjector(features: number, weights: Float64Array) {
  if (!Number.isSafeInteger(features) || features < 1 ||
      !(weights instanceof Float64Array) || !weights.length || weights.length % features) {
    throw new RangeError('Expected one complete weight row per feature');
  }
  const coefficients = new Float64Array(weights);
  let work = new Float64Array(0);
  let smallPackets = 0;
  return (frame: Float32Array) => {
    if (!(frame instanceof Float32Array) || !frame.length || frame.length % features) {
      throw new RangeError('Expected complete Float32 rows');
    }
    if (work.byteLength > 1024 * 1024 && frame.length <= work.length / 4) {
      smallPackets++;
    } else {
      smallPackets = 0;
    }
    if (frame.length > work.length || smallPackets === 8) {
      work = new Float64Array(frame.length);
      smallPackets = 0;
    }
    work.set(frame);
    const data = frame.length === work.length ? work : work.subarray(0, frame.length);
    return projectionMeanSquareFloat64(data, features, coefficients);
  };
}

const coefficients = Float64Array.of(1, 2, -1, 3, .5, -1, 2, 0);
const project = makeProjector(4, coefficients);
coefficients.fill(0); // The processor already owns its weights.
const frame = Float32Array.from({ length: 4096 * 4 }, (_, i) =>
  i % 4 ? 0 : 2 ** 24 + (i % 8 ? 2 : 0));
const saved = frame.slice();
const first = project(frame);
assert.deepEqual(frame, saved);
assert.throws(() => project(frame.subarray(1)), RangeError);
const second = project(new Float32Array(8));
assert.deepEqual(second, Float64Array.of(0, 0));
assert.notEqual(first.buffer, second.buffer);
assert.deepEqual(first, Float64Array.of(1, 4));
assert.deepEqual(project(frame), first);
assert.deepEqual(makeProjector(2, Float64Array.of(1, -1))(Float32Array.of(1, 2, 5, 2)),
  Float64Array.of(4));
console.log('project | Float32 input, Float64 energies', first);

// Float64 clocks can also lose half a tick when forming the absolute mean.
// Store time relative to a nearby reference when ingesting a new packet.
// For existing absolute timestamps request two-part centering directly.
const start = 1_700_000_000, tick = 2 ** -22;
const timestamps = Float64Array.of(start, start + tick);
const unit = Float64Array.of(1);
const relative = timestamps.map(t => t - start);
const precise = projectionMeanSquareFloat64(timestamps, 1, unit, { centering: 'relative' });
assert.deepEqual(precise, projectionMeanSquareFloat64(relative, 1, unit));
assert.equal(precise[0], (tick / 2) ** 2);
console.log('project | clock energy', precise[0]);

// Individual squares overflow even though the average fits in Float64.
const spike = new Float64Array(4096);
spike[0] = 2 ** 513;
spike[1] = -spike[0];
const recovered = projectionMeanSquareFloat64(spike, 1, unit, { centering: 'relative' });
assert.equal(recovered[0], 2 ** 1015);
console.log('project | sparse spike energy', recovered[0]);
