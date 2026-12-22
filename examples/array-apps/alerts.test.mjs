import test from 'node:test';
import assert from 'node:assert/strict';
import { rankAlerts } from './alerts.mjs';

test('rank alerts without separating readings, IDs or timestamps from their scores', () => {
  const rows = [[NaN, 4, 1000, -1], [7, 2, 1001, 42], [3, 4, 1002, 31],
    [7, 5, 1003, 41], [NaN, 6, 1004, 0], [9, 2, 1005, 39]];
  const data = Float64Array.from(rows.flat());
  const ranked = rankAlerts(data);
  assert.deepEqual(data, Float64Array.from(rows.flat()));
  data.fill(0);
  assert.deepEqual(ranked, Float64Array.from([5, 1, 3, 2, 0, 4].flatMap(i => rows[i])));
  assert.deepEqual(rankAlerts(new Float64Array()), new Float64Array());
  assert.throws(() => rankAlerts(Float64Array.of(1, 2, 3)), TypeError);
});

test('shortlists match a stable sort across the cutoff and own exactly the selected rows', () => {
  const scores = [NaN, 7, -Infinity, -0, Infinity, 7, 0, 7, 0.25, NaN, 7];
  for (const n of [0, 1, 6, 32, 33, 129, 1024]) {
    const rows = Array.from({ length: n }, (_, i) => [scores[i % scores.length], i, 1e12 + i, -i]);
    const expected = rows.slice().sort(([a], [b]) =>
      Number.isNaN(a) - Number.isNaN(b) || b - a);
    const data = new Float64Array(n * 4 + 2).subarray(1, -1);
    data.set(rows.flat());
    for (const k of [0, 1, 2, 7, 31, 32, 33, n, n + 1, Number.MAX_SAFE_INTEGER]) {
      const result = rankAlerts(data, k);
      assert.deepEqual(result, Float64Array.from(expected.slice(0, k).flat()));
      assert.equal(result.buffer.byteLength, Math.min(n, k) * 32);
      assert.notEqual(result.buffer, data.buffer);
      result.fill(123);
    }
    assert.deepEqual(data, Float64Array.from(rows.flat()));
  }
});

test('equal and missing scores keep the earliest rows even on shared input', () => {
  const data = new Float64Array(new SharedArrayBuffer(100 * 32));
  for (const score of [NaN, -Infinity, Infinity, 0]) {
    for (let i = 0; i < 100; i++) data.set([score, i, i + 10, i + 20], 4 * i);
    const expected = data.slice(0, 128);
    const result = rankAlerts(data, 32);
    data.fill(42);
    assert.deepEqual(result, expected);
  }
});

test('reject invalid limits even for empty queues and validate rows before early returns', () => {
  for (const limit of [-1, 0.5, NaN, Infinity, 2 ** 53, null, '1', true, 1n]) {
    assert.throws(() => rankAlerts(new Float64Array(), limit), RangeError);
  }
  assert.throws(() => rankAlerts(new Float32Array(8), 0), TypeError);
  assert.throws(() => rankAlerts(new Float64Array(3), 0), TypeError);
});
