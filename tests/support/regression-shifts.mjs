// Measure the short prefixes separately from fitting and scoring a model.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const [directory, mode] = process.argv.slice(2);
assert.ok(directory && ['1', '2', 'mixed'].includes(mode),
  'usage: node tests/support/regression-shifts.mjs <installed consumer> 1|2|mixed');
assert.equal(global.gc, undefined);
const np = createRequire(resolve(directory, 'package.json'))('ndarx');
assert.equal(np.tier, 'native');
const n = 100_000;
const input = Float64Array.from({ length: n }, (_, i) => i / 32 - 10);
const durations = [];
const warmup = 100;
const batches = mode === 'mixed' ? 1800 : 600;
for (let batch = 0; batch < batches; batch++) {
  const twice = mode === 'mixed' ? batch % 2 === 1 : mode === '2';
  const start = performance.now();
  const shifted = np.subtract(np.fromFloat64Array(input, [n]), 5.25);
  const result = np.toTypedArray(twice ? np.subtract(shifted, 12) : shifted);
  const elapsed = performance.now() - start;
  if (batch >= warmup) durations.push(elapsed);
  assert.equal(result.length, n);
  assert.notEqual(result.buffer, input.buffer);
  // Rotate the probe across batches. Check every element on both paths
  // in the mixed workload without including validation in the timer.
  if (mode === 'mixed') {
    for (let i = 0; i < n; i++) {
      const expected = i / 32 - 10 - 5.25 - (twice ? 12 : 0);
      if (result[i] !== expected) assert.fail(`incorrect shift at batch ${batch}, row ${i}`);
    }
  } else {
    const i = batch * 7919 % n;
    assert.equal(result[i], i / 32 - 10 - 5.25 - (twice ? 12 : 0));
  }
  await turn();
}
durations.sort((a, b) => a - b);
const quantile = q => durations[Math.ceil(q * durations.length) - 1];
console.log(JSON.stringify({ node: process.version, mode, batches, warmup,
  medianMs: quantile(0.5), p95Ms: quantile(0.95), peakMiB: process.resourceUsage().maxRSS / 1024 }));
