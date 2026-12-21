/** Fresh process per mode. Compare scoring plus empirical cutoff selection. */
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
const { fitDetector, calibrate } = await load('anomaly.mjs');
const { sensorWindow } = await load('calibration.mjs');
const old = mode === 'experimental' && require('ndarx/experimental');
const score = fitDetector(sensorWindow(8192, 101), 2);
const data = sensorWindow(32768, 202);

function previous() {
  const scores = score(data);
  const input = old.fromFloat64Array(scores, [scores.length]);
  const [baseline, threshold] = old.toTypedArray(old.percentile(input, [50, 99]));
  return { baseline, threshold };
}

// Independent numeric sort and interpolation, outside the timed section.
const sorted = score(data).sort();
function reference(q) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  return sorted[lo] + (pos - lo) * (sorted[lo + 1] - sorted[lo]);
}
const samples = [];
for (let i = 0; i < 35; i++) {
  const start = performance.now();
  const result = old ? previous() : calibrate(score, data);
  if (i >= 5) samples.push(performance.now() - start);
  assert(Math.abs(result.baseline - reference(0.5)) < 1e-12);
  assert(Math.abs(result.threshold - reference(0.99)) < 1e-12);
  await turn();
}
console.log(JSON.stringify({ mode, node: process.version, tier: np.tier, samples,
  peakKiB: process.resourceUsage().maxRSS }));
