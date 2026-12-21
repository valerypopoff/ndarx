/** Compare the public solve to crossing the experimental boundary. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate as turn } from 'node:timers/promises';

const mode = process.argv[2];
assert(['bridge', 'public'].includes(mode));
const root = resolve(process.argv[3] ?? '.');
const require = createRequire(resolve(root, 'package.json'));
const np = require('ndarx');
const { conductance, voltages } = await import(pathToFileURL(resolve(root, 'examples/array-apps/network.mjs')));
const experimental = mode === 'bridge' && require('ndarx/experimental');
const side = 14, n = side ** 2, loads = 8;
const edges = [], amps = new Float64Array(n * loads);
for (let i = 0; i < n; i++) {
  if (i % side) edges.push([i - 1, i, 2 + i % 5]);
  if (i >= side) edges.push([i - side, i, 1 + i % 3]);
  if (i < side) edges.push([i, -1, 4]);
  for (let j = 0; j < loads; j++) amps[i * loads + j] = ((i * 7 + j * 3) % 11 - 5) / 100;
}
const currents = np.fromFloat64Array(amps, [n, loads]);
function bridge() {
  const raw = x => experimental.fromFloat64Array(np.toTypedArray(x), [...x.shape]);
  const x = experimental.linalg.solve(raw(conductance(n, edges)), raw(currents));
  return np.fromFloat64Array(experimental.toTypedArray(x), [...x.shape]);
}

const samples = [];
let worst = 0;
for (let iter = 0; iter < 60; iter++) {
  const start = performance.now();
  const result = experimental ? bridge() : voltages(edges, currents);
  if (iter >= 10) samples.push(performance.now() - start);
  assert.deepEqual([...result.shape], [n, loads]);
  // Recompute branch currents from the resistor list independently of the matrix.
  const volts = np.toTypedArray(result), residual = amps.slice();
  for (const [a, b, ohms] of edges) {
    for (let j = 0; j < loads; j++) {
      const current = (volts[a * loads + j] - (b < 0 ? 0 : volts[b * loads + j])) / ohms;
      residual[a * loads + j] -= current;
      if (b >= 0) residual[b * loads + j] += current;
    }
  }
  for (const value of residual) worst = Math.max(worst, Math.abs(value));
  assert(worst < 1e-12);
  await turn();
}
console.log(JSON.stringify({ mode, tier: np.tier, node: process.version, samples, worst, peakKiB: process.resourceUsage().maxRSS }));
