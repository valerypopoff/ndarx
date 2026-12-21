/** One process per generator. Keep model parameters and buffer reuse identical. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';
import { simulatePopulation } from '../../examples/array-apps/populations.mjs';

const np = createRequire(resolve('package.json'))('ndarx');
const mode = process.argv[2];
assert(['previous', 'public'].includes(mode));

// Same LCG and Box-Muller pair used in calibration.mjs. Assign a distinct
// starting state per split, using the new experiment's population layout.
function previous(seed, stream, out) {
  let state = (seed + stream) >>> 0;
  function uniform() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return (state + 0.5) / 4294967296;
  }
  for (let i = 0; i < out.length; i += 2) {
    const r = Math.sqrt(-2 * Math.log(uniform()));
    const theta = 2 * Math.PI * uniform();
    out[i] = r * Math.cos(theta);
    out[i + 1] = r * Math.sin(theta);
  }
}
const count = process.argv[3] === 'sustained' ? 512 : 64;
const checkpoints = [];
const seed = 20261218;
const draw = mode === 'public' ? (key, id, out) => np.createRng(key, id).fillNormal(out) : previous;
const workspace = new Float64Array(5 * 16384);
const samples = [], generation = [], totals = [0, 0, 0, 0];
let drawTime = 0;
function measured(key, id, out) {
  const start = performance.now();
  draw(key, id, out);
  drawTime += performance.now() - start;
}
for (let i = -12; i < count; i++) {
  drawTime = 0;
  const start = performance.now();
  const { alerts, threshold } = simulatePopulation(seed, i < 0 ? i + 1000 : i, workspace, measured);
  const elapsed = performance.now() - start;
  assert(Number.isFinite(threshold) && threshold > 0);
  if (i >= 0) {
    samples.push(elapsed);
    generation.push(drawTime);
    alerts.forEach((n, j) => totals[j] += n);
  }
  await turn();
  if ((i + 1) % 64 === 0 && i >= 0) {
    const { rss, heapUsed, arrayBuffers } = process.memoryUsage();
    checkpoints.push({ rss, heapUsed, arrayBuffers, peakKiB: process.resourceUsage().maxRSS });
  }
}
assert(totals[0] / count > 110 && totals[0] / count < 235);
assert(totals[1] < totals[2] && totals[2] < totals[3]);
console.log(JSON.stringify({ mode, node: process.version, tier: np.tier, generation, samples,
  totals, checkpoints, peakKiB: process.resourceUsage().maxRSS }));
