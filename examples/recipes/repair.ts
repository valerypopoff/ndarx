import assert from 'node:assert/strict';
import { nanToNumWithCounts, rmsColumns, withFloat64Scope } from 'ndarx';

// Two accelerometer channels per frame. The device clips at +/-16 g.
const samples = Float32Array.of(3, NaN, 4, Infinity, 0, -Infinity, 0, 0);
const width = 2;
const out = new Float32Array(samples.length);
const limits = { nan: 0, posinf: 16, neginf: -16 };

const report = nanToNumWithCounts(samples, width, limits, out);
assert.equal(report.values, out);
assert.equal(report.nanCount, 1);
assert.equal(report.posinfCount, 1);
assert.equal(report.neginfCount, 1);
// Counts above are per sample. A row with both signs counts only once here.
assert.equal(report.infiniteRows, 2);

// Reduce before reusing out. The two RMS values have their own storage.
const levels = rmsColumns(report.values, width);
nanToNumWithCounts(new Float32Array(samples.length), width, limits, out);
assert.deepEqual(levels, Float32Array.of(2.5, Math.sqrt(128)));
const { nanCount, posinfCount, neginfCount, infiniteRows } = report;
console.log('repair | RMS in g', levels, { nanCount, posinfCount, neginfCount, infiniteRows });

// Use the original observations before replacing missing values. Each sensor
// gets its own median and 99th percentile, even when every row has a gap.
function calibrate(training: Float64Array, channels: number) {
  if (!Number.isSafeInteger(channels) || channels < 1 || !training.length || training.length % channels) {
    throw new RangeError('Expected complete calibration frames');
  }
  // Saturation is a fault here. The statistical API itself skips only NaN.
  if (training.includes(Infinity) || training.includes(-Infinity)) throw new RangeError('Saturated calibration reading');
  const levels = withFloat64Scope(s => {
    const table = s.from(training, [training.length / channels, channels]);
    return s.read(s.nanpercentileAlong(table, [50, 99], 0));
  });
  // One owned result, in level-major order. NaN flags an unavailable sensor.
  return { median: levels.subarray(0, channels), threshold: levels.subarray(channels) };
}

function countAlarms(batch: Float64Array, threshold: Float64Array) {
  const channels = threshold.length;
  if (!channels || batch.length % channels) throw new RangeError('Expected whole frames');
  const counts = new Float64Array(channels);
  for (let i = 0; i < batch.length; i++) {
    const j = i % channels;
    if (batch[i] > threshold[j]) counts[j]++;
  }
  return counts;
}

// Every row is incomplete. The last sensor was offline throughout training.
const training = Float64Array.of(0, NaN, NaN, NaN, 10, NaN, 100, 20, NaN, NaN, 30, NaN);
const original = training.slice();
assert.throws(() => calibrate(Float64Array.of(Infinity), 1), /Saturated/);
assert.throws(() => calibrate(training, 5), /complete/);
const { median, threshold } = calibrate(training, 3);
calibrate(Float64Array.of(1, 2, 3), 3);
assert.deepEqual(training, original);
assert.deepEqual(median, Float64Array.of(50, 20, NaN));
assert.deepEqual(threshold, Float64Array.of(99, 29.8, NaN));
const holdout = Float64Array.of(99, 30, 50, 100, NaN, 60, NaN, 31, 70);
const alarms = countAlarms(holdout, threshold);
assert.deepEqual(alarms, Float64Array.of(1, 2, 0));
console.log('repair | thresholds (NaN means unavailable)', threshold, 'alarms', alarms);
