import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareForecast } from './prepare.mjs';

test('selects readings in model order and centers without held-out data', () => {
  const data = new Float64Array([
    100, 2, 1, 10, 0, 7,
    101, 4, 0, 14, 1, 8,
    102, 100, 1, 20, 1, 9,
    103, 200, 0, 30, 1, 10,
  ]);
  const result = prepareForecast(data, 6, 2, [1, 0]);
  data.fill(NaN);
  assert.deepEqual(result.center.tolist(), [12, 3]);
  assert.deepEqual(result.trainX.tolist(), [[-2, -1], [2, 1]]);
  assert.deepEqual(result.testX.tolist(), [[8, 97], [18, 197]]);
  assert.deepEqual(result.trainY.tolist(), [7, 8]);
  assert.deepEqual(result.testY.tolist(), [9, 10]);
  for (const array of Object.values(result)) assert.equal(array.isView, false);
});

test('rejects partial rows, invalid splits and selection outside the sensors', () => {
  const data = new Float64Array(24);
  for (const split of [0, 4, 1.5]) assert.throws(() => prepareForecast(data, 6, split, [0]));
  assert.throws(() => prepareForecast(data.subarray(1), 6, 2, [0]));
  for (const cols of [[], [2], [-3]]) assert.throws(() => prepareForecast(data, 6, 2, cols));
});

test('quality filtering preserves the time boundary, feature order and label alignment', () => {
  const data = new Float64Array([
    0, 2, 1, 99, 0, 10, 1, 70,
    1, 9, 0, 99, 1, 11, 1, 71,
    2, 4, 1, 99, 0, 14, 1, 72,
    3, 8, 1, 99, 1, 15, 0, 73,
    4, 9, 1, 99, 1, 16, 1, NaN,
    5, 100, 1, NaN, 0, 20, 1, 75,
    6, Infinity, 1, 99, 1, 22, 1, 76,
    7, 200, 1, 99, 0, 30, 1, 77,
  ]);
  const original = data.slice();
  const result = prepareForecast(data, 8, 4, [-1, 0, 0], { requireQuality: true });
  assert.deepEqual(data, original);
  data.fill(0);
  assert.deepEqual(result.center.tolist(), [12, 3, 3]);
  assert.deepEqual(result.trainX.tolist(), [[-2, -1, -1], [2, 1, 1]]);
  assert.deepEqual(result.trainY.tolist(), [70, 72]);
  assert.deepEqual(result.testX.tolist(), [[8, 97, 97], [18, 197, 197]]);
  assert.deepEqual(result.testY.tolist(), [75, 77]);
  for (const array of Object.values(result)) assert.equal(array.isView, false);
});

test('rejects an empty partition and recovers on the next valid request', () => {
  const data = new Float64Array(new SharedArrayBuffer(8 * 8));
  data.set([0, 10, 0, 1, 1, 20, 1, 2]);
  const run = () => prepareForecast(data, 4, 1, [0], { requireQuality: true });
  assert.throws(run, /training/);
  data[2] = 1;
  data[6] = 0;
  assert.throws(run, /test partition/);
  data[6] = 1;
  assert.deepEqual(run().testX.tolist(), [[10]]);
});
