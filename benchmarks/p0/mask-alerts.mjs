// Compare alert counting at different starting points. Scoring and
// calibration are outside timing. Each process measures one path.
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { calibrate, countAlerts, fitDetector } from '../../examples/array-apps/anomaly.mjs';
import { sensorWindow } from '../../examples/array-apps/calibration.mjs';

const np = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
const [mode, size = '65536', count = '256'] = process.argv.slice(2);
const rows = Number(size), rounds = Number(count);
assert(Number.isSafeInteger(rows) && rows > 0 && Number.isSafeInteger(rounds) && rounds >= 2);
const score = fitDetector(sensorWindow(8192, 101), 2);
const { threshold } = calibrate(score, sensorWindow(32768, 202));
const cases = [false, true].map((fault, i) => {
  const batch = sensorWindow(rows, 303 + i, fault);
  const values = score(batch);
  const expected = score.countAbove(batch, threshold);
  const scores = np.fromFloat64Array(values, [rows]);
  const mask = np.greater(scores, threshold);
  assert.equal(np.any(mask), expected > 0);
  assert.equal(np.all(mask), expected === rows);
  assert.equal(np.countNonzero(mask), expected);
  return { values, mask, scores, expected };
});
const paths = {
  mask: ({ mask }) => np.countNonzero(mask),
  gather: ({ scores, mask }) => scores.booleanMask(mask).size,
  scores: ({ scores }) => countAlerts(scores, threshold),
  import: ({ values }) => np.withFloat64Scope(s =>
    s.countNonzero(s.greater(s.from(values, [rows]), threshold))),
  reduce: ({ values }) => values.reduce((n, x) => n + Number(x > threshold), 0),
  loop: ({ values }) => countAlerts(values, threshold),
};
assert(Object.hasOwn(paths, mode));
const run = paths[mode], times = [];
for (let i = -32; i < rounds; i++) {
  if (i % 8 === 0) await turn();
  const input = cases[i & 1];
  const start = performance.now();
  const actual = run(input);
  if (i >= 0) times.push((performance.now() - start) * 1000);
  assert.equal(actual, input.expected);
}
times.sort((a, b) => a - b);
console.log(JSON.stringify({ node: process.version, tier: np.tier, mode, rows, rounds,
  counts: cases.map(c => c.expected), median: times[Math.ceil(rounds / 2) - 1],
  p95: times[Math.ceil(.95 * rounds) - 1], peak: process.resourceUsage().maxRSS / 1024 }));
