/** Fresh process per mode and checkout. Measure preparation through scoring. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate as turn } from 'node:timers/promises';

const mode = process.argv[2];
assert(['bridge', 'public', 'batch'].includes(mode));
const schedule = process.argv[4] ?? 'short';
assert(['short', 'sustained'].includes(schedule));
const warmup = schedule === 'short' ? 3 : 10;
const iterations = global.gc ? 300 : schedule === 'short' ? 12 : 50;
const root = resolve(process.argv[3] ?? '.');
const require = createRequire(resolve(root, 'package.json'));
const np = require('ndarx');
const load = file => import(pathToFileURL(resolve(root, 'examples/array-apps', file)));
const { prepareForecast } = await load('prepare.mjs');
const experimental = mode === 'bridge' && require('ndarx/experimental');
const trainAndScore = !experimental && (await load('forecast.mjs'))[
  mode === 'batch' ? 'trainAndScoreBatch' : 'trainAndScore'];
const rows = 100_000, split = 80_000, width = 10, columns = [0, 1, 2, 3];
const options = { requireQuality: true };
const data = new Float64Array(rows * width);
const design = process.argv[5] ?? 'independent';
assert(['independent', 'duplicate'].includes(design));
const weights = [2, -3, 0.5, 4];
// Duplicate the first sensor. Minimum norm splits their combined weight.
const expected = design === 'duplicate' ? [3, -3, 0.5, 3] : weights;
for (let i = 0; i < rows; i++) {
  let target = 17;
  data[i * width] = i;
  for (const j of columns) {
    const sensor = design === 'duplicate' && j === 3 ? 0 : j;
    const value = ((i >> sensor) & 1) ? 1 : -1;
    data[i * width + 1 + j * 2] = value;
    data[i * width + 2 + j * 2] = j === 1 && i % 5 === 4 ? 0 : 1;
    target += weights[j] * value;
  }
  data[i * width + width - 1] = target;
}

function bridge() {
  const { trainX, trainY, center, testX, testY } = prepareForecast(data, width, split, columns, options);
  const targetMean = np.mean(trainY);
  const raw = x => experimental.fromFloat64Array(np.toTypedArray(x), [...x.shape]);
  const fit = experimental.linalg.lstsq(raw(trainX), raw(np.subtract(trainY, targetMean)));
  const coefficients = np.fromFloat64Array(experimental.toTypedArray(fit), [...fit.shape]);
  const intercept = targetMean - np.dot(center, coefficients).item([]);
  const predictions = np.add(np.matmul(testX, coefficients), targetMean);
  const mae = np.mean(np.abs(np.subtract(predictions, testY)));
  return { model: { center, targetMean, coefficients, intercept }, predictions, mae };
}

const samples = [], memory = [];
for (let i = 0; i < warmup + iterations; i++) {
  const start = performance.now();
  const { model, predictions, mae } = experimental ? bridge() : trainAndScore(data, width, split, columns, options);
  const values = mode === 'batch' ? predictions : np.toTypedArray(predictions);
  if (i >= warmup) samples.push(performance.now() - start);
  assert(Math.abs(model.intercept - 17) < 1e-9 && mae < 1e-9);
  for (const j of columns) assert(Math.abs(model.coefficients.item([j]) - expected[j]) < 1e-9);

  assert.equal(values.length, 16_000);
  assert(values.every((value, r) => Math.abs(value - data[(split + r + Math.floor(r / 4)) * width + 9]) < 1e-9));
  await turn();
  if (global.gc && (i + 1 - warmup) % 50 === 0) {
    for (let j = 0; j < 3; j++) { global.gc(); await turn(); }
    memory.push(process.memoryUsage());
  }
}
if (global.gc && mode === 'batch' && np.tier === 'wasm') {
  const external = memory.slice(1).map(x => x.external);
  assert(Math.max(...external) - Math.min(...external) < 1024 * 1024);
}
console.log(JSON.stringify({ mode, schedule, design, tier: np.tier, node: process.version, memory, samples, peakKiB: process.resourceUsage().maxRSS }));
