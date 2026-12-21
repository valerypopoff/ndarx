// Resident matrix, independent results. Compare builds in fresh processes.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const [mode, root = '.', size = '8192', density = '75', count = '192'] = process.argv.slice(2);
const jobs = Number(count);
assert(Number.isSafeInteger(jobs) && jobs > 0);
assert(['mask', 'rows', 'clean', 'sum'].includes(mode));
const np = createRequire(import.meta.url)(resolve(root, 'dist'));
const rows = Number(size), percent = Number(density), width = 8;
assert(Number.isSafeInteger(rows) && rows > 0 && percent >= 0 && percent <= 100);
const raw = Float64Array.from({ length: rows * width }, (_, i) =>
  ((mode === 'rows' ? Math.floor(i / width) : i) * 37 % 100) < percent
    ? (i % 19 ? i / (mode === 'sum' ? 8 : 7) : -0) : (i % 2 ? NaN : Infinity));
const source = np.fromFloat64Array(raw, [rows, width]);
const valid = raw.filter(Number.isFinite);
const expected = mode === 'sum' ? valid.reduce((a, b) => a + b, 0) : valid;
const mask = mode === 'clean' ? undefined : np.isfinite(mode === 'rows' ? source.getItem(':,0') : source);
const run = mode === 'clean' ? () => np.withFloat64Scope(s => {
  const a = s.borrow(source);
  return s.read(s.booleanMask(a, s.isfinite(a)));
}) : mode === 'sum' ? () => np.sum(source.booleanMask(mask)) : () => source.booleanMask(mask);
const read = result => mode === 'mask' || mode === 'rows' ? np.toTypedArray(result) : result;
const held = run();
assert.deepEqual(read(held), expected);
const times = [];
for (let i = -16; i < jobs; i++) {
  await turn();
  const start = performance.now();
  const result = run();
  if (i >= 0) times.push((performance.now() - start) * 1000);
  if (mode !== 'sum') assert.notEqual(result, held);
  assert.deepEqual(read(result), expected);
}
assert.deepEqual(read(held), expected);
assert.deepEqual(np.toTypedArray(source), raw);
times.sort((a, b) => a - b);
console.log(JSON.stringify({ node: process.version, tier: np.tier, mode, root, rows, percent,
  jobs, median: times[Math.ceil(jobs / 2) - 1], p95: times[Math.ceil(jobs * .95) - 1],
  peakMiB: process.resourceUsage().maxRSS / 1024 }));
