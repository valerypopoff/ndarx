// Resident design -> standalone coefficients, optionally with the same fit's diagnostics.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const [mode, root = '.'] = process.argv.slice(2);
assert(['plain', 'diagnostics'].includes(mode));
const np = createRequire(import.meta.url)(resolve(root, 'dist'));
const rows = 4096, rounds = Number(process.argv[4] ?? 512);
assert(Number.isSafeInteger(rounds) && rounds > 0);
const x = new Float64Array(rows * 4), y = new Float64Array(rows);
for (let i = 0; i < rows; i++) {
  const a = i & 1 ? 1 : -1, b = i & 2 ? 1 : -1, c = i & 4 ? 1 : -1;
  x.set([1, a, b, c], i * 4);
  y[i] = 1 + 2 * a - 3 * b + 4 * c;
}
const design = np.fromFloat64Array(x, [rows, 4]), targets = np.fromFloat64Array(y, [rows]);
const times = [];
let held;
for (let i = -32; i < rounds; i++) {
  if (i % 8 === 0) await turn();
  const start = performance.now();
  const result = mode === 'plain' ? np.lstsq(design, targets) : np.lstsq(design, targets, { diagnostics: true });
  if (i >= 0) times.push((performance.now() - start) * 1000);
  const coefficients = np.toTypedArray(result.coefficients ?? result);
  if (mode === 'diagnostics') {
    assert.equal(result.rank, 4);
    assert(Math.abs(result.conditionNumber - 1) < 1e-10);
    for (const s of result.singularValues) assert(Math.abs(s - 64) < 1e-10);
  }
  if (!held) held = coefficients;
  assert.deepEqual(coefficients, held);
}
[1, 2, -3, 4].forEach((v, i) => assert(Math.abs(held[i] - v) < 1e-10));
times.sort((a, b) => a - b);
console.log(JSON.stringify({ node: process.version, tier: np.tier, mode, root, rounds, coefficients: [...held],
  median: times[Math.ceil(rounds / 2) - 1], p95: times[Math.ceil(rounds * .95) - 1],
  peakMiB: process.resourceUsage().maxRSS / 1024 }));
