/** Fresh process per mode. Include import, selection, centering and labels. */
import assert from 'node:assert/strict';
import * as np from '../../dist/index.js';
import { prepareForecast, prepareWith } from '../../examples/array-apps/prepare.mjs';

const mode = process.argv[2];
assert(['packed', 'direct', 'nested', 'indices', 'mask', 'reuse'].includes(mode));
const quality = mode === 'indices' || mode === 'mask' || mode === 'reuse';
const rows = 100_000, width = 26, split = 80_000;
const features = [9, 0, 6, 3];
const data = new Float64Array(rows * width);
for (let i = 0; i < rows; i++) {
  data[i * width] = i;
  for (let j = 0; j < 12; j++) data[i * width + 1 + j * 2] = i * (j + 1) + 5;
  if (quality) {
    for (const j of features) data[i * width + 2 + j * 2] = 1;
    if (i % 5 === 4) data[i * width + 2 + (i % 4 === 1 ? 6 : 3) * 2] = 0;
  }
  data[i * width + width - 1] = -i;
}

// Existing workaround: build the row list once per partition and take twice.
function indexed() {
  const table = np.fromFloat64Array(data, [rows, width]);
  const sensors = table.getItem(':,1:-1:2');
  function partition(start, end) {
    const indices = [];
    for (let i = start; i < end; i++) {
      const base = i * width;
      if (!Number.isFinite(data[base + width - 1])) continue;
      let valid = true;
      for (const col of features) {
        const offset = base + 1 + 2 * col;
        if (data[offset + 1] !== 1 || !Number.isFinite(data[offset])) { valid = false; break; }
      }
      if (valid) indices.push(i - start);
    }
    const span = `${start}:${end}`;
    return [sensors.getItem(span).take(features, 1).take(indices, 0),
      table.getItem(`${span},-1`).take(indices, 0)];
  }
  const [train, trainY] = partition(0, split);
  const [test, testY] = partition(split, rows);
  const center = np.mean(train, { axis: 0 });
  return { center, trainX: np.subtract(train, center), testX: np.subtract(test, center), trainY, testY };
}

function original() {
  const table = np.fromFloat64Array(data, [rows, width]);
  const packed = mode === 'packed';
  const source = packed ? table.getItem(':,1:-1:2').copy() : table;
  const cols = packed ? features : features.map(i => 1 + 2 * i);
  const train = source.getItem(`:${split}`).take(cols, 1);
  const test = source.getItem(`${split}:`).take(cols, 1);
  const center = np.mean(train, { axis: 0 });
  return {
    center, trainX: np.subtract(train, center), testX: np.subtract(test, center),
    trainY: table.getItem(`:${split},-1`).copy(), testY: table.getItem(`${split}:,-1`).copy(),
  };
}

const samples = [];
const meanRow = (split - (quality ? 2 : 1)) / 2;
const sourceRow = i => quality ? i + Math.floor(i / 4) : i;
for (let i = 0; i < 15; i++) {
  const start = performance.now();
  const result = mode === 'indices' ? indexed()
    : mode === 'mask' ? prepareWith(undefined, data, width, split, features, { requireQuality: true })
    : mode === 'reuse' ? prepareForecast(data, width, split, features, { requireQuality: true })
    : mode === 'nested' ? prepareForecast(data, width, split, features) : original();
  if (i >= 3) samples.push(performance.now() - start);
  assert.equal(result.testX.item([0, 0]), (split - meanRow) * 10);
  assert.equal(result.trainY.item([quality ? split * 4 / 5 - 1 : split - 1]), (quality ? 2 : 1) - split);
  if (i === 14) {
    for (const [x, y, offset] of [[result.trainX, result.trainY, 0], [result.testX, result.testY, split]]) {
      const length = (offset ? rows - split : split) * (quality ? 0.8 : 1);
      assert.deepEqual(y.shape, [length]);
      assert.deepEqual(x.shape, [length, features.length]);
      assert(np.toTypedArray(y).every((v, r) => v === -(sourceRow(r) + offset)));
      assert(np.toTypedArray(x).every((v, k) => v ===
        (sourceRow(Math.floor(k / features.length)) + offset - meanRow) * (features[k % features.length] + 1)));
    }
  }
  await new Promise(resolve => setImmediate(resolve));
}
console.log(JSON.stringify({ mode, tier: np.tier, node: process.version, samples, peakKiB: process.resourceUsage().maxRSS }));
