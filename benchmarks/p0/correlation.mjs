/** Compare training-time screening and repeated inference on the same inputs. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate as turn } from 'node:timers/promises';

const mode = process.argv[2];
assert(['experimental', 'public'].includes(mode));
const root = resolve(process.argv[3] ?? '.');
const require = createRequire(resolve(root, 'package.json'));
const np = require('ndarx');
const load = file => import(pathToFileURL(resolve(root, 'examples/array-apps', file)));
const { fitDetector, fitScreenedDetector, selectSensors } = await load('anomaly.mjs');
const { sensorBank, sensorWindow } = await load('calibration.mjs');
const old = mode === 'experimental' && require('ndarx/experimental');
const rows = 32768, width = 5;
const training = sensorBank(rows, 101);
const batches = [sensorBank(4096, 202), sensorBank(4096, 303, true)];
const reference = fitDetector(sensorWindow(rows, 101), 2);
const expected = [reference(sensorWindow(4096, 202)), reference(sensorWindow(4096, 303, true))];

function project(data, kept) {
  const result = new Float64Array(data.length / width * kept.length);
  for (let i = 0; i < data.length / width; i++) {
    for (let j = 0; j < kept.length; j++) result[i * kept.length + j] = data[i * width + kept[j]];
  }
  return result;
}

function previous() {
  const raw = old.fromFloat64Array(training, [rows, width]);
  const corr = old.toTypedArray(old.corrcoef(raw.T));
  const { kept, dropped } = selectSensors(corr, width);
  const model = fitDetector(project(training, kept), kept.length);
  return { kept, dropped, score: batch => model(project(batch, kept)) };
}

const samples = [], fits = [], scoring = [];
let worst = 0;
for (let i = 0; i < 25; i++) {
  const start = performance.now();
  const { kept, dropped, score } = old ? previous() : fitScreenedDetector(training, width);
  const fit = performance.now() - start;
  assert.deepEqual(kept, [0, 3]);
  assert.deepEqual(dropped.map(d => d.sensor), [1, 2, 4]);
  let elapsed = 0;
  for (let j = 0; j < 8; j++) {
    const t = performance.now();
    const scores = score(batches[j % 2]);
    elapsed += performance.now() - t;
    const target = expected[j % 2];
    assert.equal(scores.length, target.length);
    for (let k = 0; k < target.length; k++) worst = Math.max(worst, Math.abs(scores[k] - target[k]));
    assert(worst < 1e-9);
  }
  if (i >= 5) {
    fits.push(fit);
    scoring.push(elapsed);
    samples.push(fit + elapsed);
  }
  await turn();
}
console.log(JSON.stringify({ mode, node: process.version, tier: np.tier, samples, fits, scoring, worst,
  peakKiB: process.resourceUsage().maxRSS }));
