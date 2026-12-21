import assert from 'node:assert/strict';
import test from 'node:test';
import { compressTelemetry, restoreTelemetry } from './telemetry.mjs';

test('rank-one telemetry retains common movement and absolute baselines', () => {
  const data = Float64Array.from({ length: 300 }, (_, i) => 1e9 + (i % 3 + 1) * (i / 3 | 0));
  const original = data.slice();
  const archive = compressTelemetry(data, 3);
  assert.equal(archive.rank, 1);
  assert.ok(archive.scores.length + archive.axes.length + archive.mean.length < data.length);
  data.fill(0);
  restoreTelemetry(archive).fill(42);
  assert.deepEqual(restoreTelemetry(archive), original);
});

test('retains independent factors to meet the requested variance and recovers after errors', () => {
  const x = Float64Array.of(13, 9, 7, 9, 10, 10, 10, 8);
  const low = compressTelemetry(x, 2, 0.89);
  assert.equal(low.rank, 1);
  assert.ok(Math.abs(low.explained - 0.9) < 1e-14);
  assert.throws(() => compressTelemetry(x, 2, 1.1));
  assert.throws(() => compressTelemetry(x, 3));
  assert.throws(() => compressTelemetry(Float64Array.of(0, NaN), 1));
  const full = compressTelemetry(x, 2);
  assert.equal(full.rank, 2);
  const result = restoreTelemetry(full);
  assert.ok(result.every((value, i) => Math.abs(value - x[i]) < 1e-12));
  const flat = compressTelemetry(new Float64Array(40).fill(4096), 4);
  assert.equal(flat.rank, 0);
  assert.throws(() => restoreTelemetry({ ...flat, rank: 1 }), /archive/);
  assert.deepEqual(restoreTelemetry(flat), new Float64Array(40).fill(4096));
});
