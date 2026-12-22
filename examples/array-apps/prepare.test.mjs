import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareForecast, prepareWith } from './prepare.mjs';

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

test('reused storage preserves earlier results across changing layouts, failures and partial rows', () => {
  const options = { requireQuality: true };
  const table = new Float64Array(1 + 19 * 8).subarray(1);
  for (let i = 0; i < 19; i++) {
    table.set([i, 2 ** 45 + i, 1, -i, +(i % 3 !== 1), i / 4, 1, i * 7], 8 * i);
  }
  const original = table.slice();
  const held = prepareForecast(table, 8, 4, [0, -1, 0, 1], options);
  const snapshot = Object.values(held).map(a => a.tolist());
  for (const split of [3, 16, 9, 2]) {
    for (const features of [[0], [2, 1], [0, -1, 0, 1]]) {
      const result = prepareForecast(table, 8, split, features, options);
      const control = prepareWith(undefined, table, 8, split, features, options);
      for (const key of Object.keys(control)) assert.deepEqual(result[key].tolist(), control[key].tolist());
    }
  }
  assert.deepEqual(table, original);
  table.fill(NaN, 8 * 3);
  assert.throws(() => prepareForecast(table, 8, 3, [0], options), /test partition/);
  table.set(original);
  assert.deepEqual(prepareForecast(table, 8, 16, [0], options).testY.tolist(), [112, 119, 126]);
  table.fill(0);
  assert.deepEqual(Object.values(held).map(a => a.tolist()), snapshot);
});

test('oversized sparse partitions fall back without mixing targets or stale features', () => {
  const split = 262145;
  const table = new Float64Array((split + 1) * 4);
  table.set([0, 5, 1, 70]);
  table.set([1, 7, 1, 71, 2, 11, 1, 72], (split - 1) * 4);
  const result = prepareForecast(table, 4, split, [0], { requireQuality: true });
  assert.deepEqual(result.trainY.tolist(), [70, 71]);
  assert.deepEqual(result.testY.tolist(), [72]);
  assert.deepEqual(result.testX.tolist(), [[5]]);
  const relative = prepareForecast(table, 4, split, [0], { requireQuality: true, centering: 'relative' });
  assert.deepEqual(relative.reference.tolist(), [5]);
  assert.equal(relative.targetReference, 70);
  assert.deepEqual(relative.trainY.tolist(), [0, 1]);
  assert.deepEqual(relative.testY.tolist(), [72]);
  assert.deepEqual(relative.testX.tolist(), [[5]]);
});

test('shared snapshot and intrinsic view bounds survive caller metadata and feature accessors', () => {
  const table = new Float64Array(new SharedArrayBuffer(12 * 8));
  table.set([0, 2, 1, 4, 1, 4, 1, 8, 2, 9, 1, 18]);
  Object.defineProperties(table, { buffer: { value: new ArrayBuffer(0) }, length: { value: 1 } });
  const features = [0];
  Object.defineProperty(features, 0, { get() { table.fill(NaN); return 0; } });
  const result = prepareForecast(table, 4, 2, features, { requireQuality: true });
  assert.deepEqual(result.trainY.tolist(), [4, 8]);
  assert.deepEqual(result.testX.tolist(), [[6]]);
});
