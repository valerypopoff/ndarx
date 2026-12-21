import assert from 'node:assert/strict';
import test from 'node:test';
import * as np from 'ndarx';
import { telemetryFrame } from './telemetry-frame.mjs';

test('dashboard advances one complete batch at a time in chronological order', () => {
  const panel = telemetryFrame(2, 2, 3);
  const history = [np.zeros([2, 2]), np.zeros([2, 2]), np.zeros([2, 2])];
  const frame = panel.reset(history);
  for (let i = 0; i < 32; i++) {
    const batch = np.array([[i, 100 + i], [-0, 200 + i]]);
    history.shift();
    history.push(batch);
    assert.equal(panel.append(batch), frame);
    assert.deepEqual(frame, np.toTypedArray(np.concatenate(history)));
  }
  assert.equal(panel.reset(history.reverse()), frame);
  assert.deepEqual(frame, np.toTypedArray(np.concatenate(history)));
});

test('rejects incomplete or misaligned telemetry before shifting and recovers', () => {
  const panel = telemetryFrame(1, 2, 2);
  const a = np.array([[1, 2]]), b = np.array([[3, 4]]);
  const frame = panel.reset([a, b]);
  assert.throws(() => panel.reset([a]), /incomplete/);
  assert.throws(() => panel.append(np.ones([2, 1])), /unexpected/);
  assert.throws(() => panel.reset([b, np.ones([1, 2], 'float32')]), /unexpected/);
  assert.deepEqual([...frame], [1, 2, 3, 4]);
  assert.deepEqual([...panel.append(a)], [3, 4, 1, 2]);
});

test('two live streams preserve columns and reuse the same chronological frame', () => {
  const panel = telemetryFrame(2, 3, 2, 2);
  const pair = n => [Float64Array.of(n, n + 1, n + 3, n + 4), Float64Array.of(n + 2, n + 5)];
  const frame = panel.reset([pair(0), pair(6)]);
  const expected = n => Float64Array.from({ length: 12 }, (_, i) => n + i);
  assert.deepEqual(frame, expected(0));
  const malformed = [frame.subarray(0, 4), Float64Array.of(4, 5)];
  assert.throws(() => panel.append(malformed), /stream/);
  assert.throws(() => panel.reset([pair(12), pair(18).reverse()]), /stream/);
  assert.deepEqual(frame, expected(0));
  for (let start = 6; start <= 120; start += 6) {
    const streams = pair(start + 6);
    assert.equal(panel.append(streams), frame);
    streams[0].fill(NaN);
    assert.deepEqual(frame, expected(start));
  }
  assert.equal(panel.reset([pair(90), pair(96)]), frame);
  assert.deepEqual(frame, expected(90));
});

test('dashboard preserves all five memory counters across a full refresh and a slide', () => {
  const panel = telemetryFrame(2, 5, 2, 3);
  const pair = n => [
    Float64Array.of(n, n + 1, n + 2, n + 5, n + 6, n + 7),
    Float64Array.of(n + 3, n + 4, n + 8, n + 9),
  ];
  const frame = panel.reset([pair(0), pair(10)]);
  assert.deepEqual(frame, Float64Array.from({ length: 20 }, (_, i) => i));
  assert.equal(panel.append(pair(20)), frame);
  assert.deepEqual(frame, Float64Array.from({ length: 20 }, (_, i) => i + 10));
});

test('dashboard recovers after a stream resize and continues with fixed batches', () => {
  const rows = 409, panel = telemetryFrame(rows, 5, 2, 3);
  const bytes = rows * 3 * 8;
  const buffer = new ArrayBuffer(bytes, { maxByteLength: bytes });
  const left = new Float64Array(buffer).fill(1);
  const right = new Float64Array(rows * 2).fill(2);
  const fixed = [left.slice(), right];
  const frame = panel.reset([fixed, [left, right]]);
  const expected = Float64Array.from({ length: rows * 10 }, (_, i) => i % 5 < 3 ? 1 : 2);
  buffer.resize(bytes - 8);
  assert.throws(() => panel.append([left, right]), /stream/);
  assert.deepEqual(frame, expected);
  buffer.resize(bytes);
  left.fill(3);
  assert.equal(panel.append([left, right]), frame);
  left.fill(NaN);
  assert.equal(panel.append(fixed), frame);
  for (let i = 0; i < rows * 5; i++) if (i % 5 < 3) expected[i] = 3;
  assert.deepEqual(frame, expected);
});

test('moving counters between feeds leaves the same chronological frame', () => {
  const rows = 37, width = 5;
  const data = Float64Array.from({ length: rows * width * 3 }, (_, i) => i + 0.25);
  for (let split = 1; split < width; split++) {
    const panel = telemetryFrame(rows, width, 2, split);
    const batches = [0, 1, 2].map(batch => {
      const matrix = np.fromFloat64Array(data.subarray(batch * rows * width, (batch + 1) * rows * width),
        [rows, width]);
      return [np.toTypedArray(matrix.getItem(':,:' + split)), np.toTypedArray(matrix.getItem(':,' + split + ':'))];
    });
    assert.deepEqual(panel.reset(batches.slice(0, 2)), data.subarray(0, 2 * rows * width));
    assert.deepEqual(panel.append(batches[2]), data.subarray(rows * width));
  }
});
