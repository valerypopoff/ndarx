/** Run each implementation in a fresh process with identical training and scoring. */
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
const { fitDetector, makeScorer } = await import(pathToFileURL(resolve(root, 'examples/array-apps/anomaly.mjs')));
const old = mode === 'experimental' && require('ndarx/experimental');
const rows = 32768, width = 8, batchSize = 1024;
const train = new Float64Array(rows * width);
const batch = new Float64Array(batchSize * width);
const expected = new Float64Array(batchSize);
// Balanced independent signs mixed through a known lower triangular transform.
for (let r = 0; r < rows; r++) {
  for (let j = 0; j < width; j++) {
    const value = (r >> j) & 1 ? 1 : -1;
    const prev = j === 0 ? 0 : ((r >> (j - 1)) & 1 ? 1 : -1);
    train[r * width + j] = 20 + j + value + prev * 0.5;
  }
}
batch.set(train.subarray(0, batch.length));
for (let r = 0; r < batchSize; r++) {
  const fault = r % 31 === 0;
  if (fault) batch[r * width + width - 1] = 20 + width - 1 + 6 + (((r >> 6) & 1) ? 0.5 : -0.5);
  expected[r] = (width + (fault ? 35 : 0)) * (rows - 1) / rows;
}

function fitPrevious() {
  const data = old.fromFloat64Array(train, [rows, width]);
  const factor = old.linalg.cholesky(old.cov(data, undefined, false));
  return makeScorer(train, width, old.toTypedArray(factor));
}

const samples = [], fits = [], scoring = [];
let lastScore;
let worst = 0;
for (let i = 0; i < 24; i++) {
  const start = performance.now();
  const score = old ? fitPrevious() : fitDetector(train, width);
  const fit = performance.now() - start;
  lastScore = score;
  let elapsed = 0;
  for (let j = 0; j < 8; j++) {
    const t = performance.now();
    const scores = score(batch);
    elapsed += performance.now() - t;
    assert.equal(scores.length, expected.length);
    for (let r = 0; r < scores.length; r++) worst = Math.max(worst, Math.abs(scores[r] - expected[r]));
    assert(worst < 1e-10);
  }
  if (i >= 4) {
    fits.push(fit);
    scoring.push(elapsed);
    samples.push(fit + elapsed);
  }
  await turn();
}
// Isolate repeated inference with the last fitted model and no refitting.
const inference = [];
for (let i = 0; i < 320; i++) {
  const start = performance.now();
  const scores = lastScore(batch);
  if (i >= 64) inference.push(performance.now() - start);
  for (let r = 0; r < scores.length; r++) worst = Math.max(worst, Math.abs(scores[r] - expected[r]));
  assert(worst < 1e-10);
}
console.log(JSON.stringify({ mode, inference, node: process.version, tier: np.tier, fits, scoring, samples, worst,
  peakKiB: process.resourceUsage().maxRSS }));
