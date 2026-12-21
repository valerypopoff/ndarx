// Alternate sizes to check that a retained output survives changes in batch size.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';
import { composed, manual } from './clean-sensors-control.mjs';
import { cleanSensors } from '../../examples/array-apps/clean-sensors.mjs';

const [mode, root = '.'] = process.argv.slice(2);
assert(['manual', 'direct', 'application', 'composed'].includes(mode));
const np = createRequire(import.meta.url)(resolve(root, 'dist'));
const inputs = [256, 1024, 2048, 4096, 8191, 8192].map(n => {
  const raw = new Float64Array(n * 3);
  const x = [], y = [];
  for (let i = 0; i < n; i++) {
    const t = i % 2 ? -i : -0;
    raw.set([i % 7 ? i : NaN, i % 5 ? t : Infinity, i % 11 ? i : NaN], 3 * i);
    if (i % 11 && (i % 7 || i % 5)) {
      x.push(i % 7 ? i : t);
      y.push(i);
    }
  }
  return { table: np.fromFloat64Array(raw, [n, 3]),
    expected: { temperatures: Float64Array.from(x), targets: Float64Array.from(y) } };
});
const run = mode === 'manual' ? manual : mode === 'composed' ? composed : mode === 'application' ? cleanSensors :
  (np, table) => np.withFloat64Scope(s => {
    const [temperatures, targets] = s.readFiniteColumns(s.borrow(table), [[0, 1], 2]);
    return { temperatures, targets };
  });
const first = run(np, inputs[0].table);
const times = [], warmup = 12, jobs = 768;
for (let i = 0; i < warmup + jobs; i++) {
  await turn();
  const { table, expected } = inputs[i % inputs.length];
  const start = performance.now();
  const result = run(np, table);
  if (i >= warmup) times.push((performance.now() - start) * 1000);
  assert.deepEqual(result, expected);
  assert.notEqual(first.temperatures.buffer, result.temperatures.buffer);
}
assert.deepEqual(first, inputs[0].expected);
times.sort((a, b) => a - b);
console.log(JSON.stringify({ node: process.version, tier: np.tier, rows: 'mixed', mode,
  jobs: times.length, median: times[Math.ceil(times.length / 2) - 1],
  p95: times[Math.ceil(times.length * .95) - 1], peakMiB: process.resourceUsage().maxRSS / 1024 }));
