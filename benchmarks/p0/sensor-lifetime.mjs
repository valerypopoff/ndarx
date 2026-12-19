// Run each version in a fresh process. The optional baseline is a saved anomaly.mjs.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { setImmediate as turn } from 'node:timers/promises';
import { sensorBank, sensorWindow } from '../../examples/array-apps/calibration.mjs';

const [mode = 'mixed', file] = process.argv.slice(2);
const app = await import(file && file !== '-' ? pathToFileURL(file) : '../../examples/array-apps/anomaly.mjs');
assert(['direct', 'screened', 'mixed'].includes(mode));
const rows = Number(process.argv[4] || 4096);
const train = sensorWindow(rows, 101), bank = sensorBank(rows, 101);
const test = sensorWindow(256, 202), readings = sensorBank(256, 202);
const expected = app.fitDetector(train, 2)(test);
const sustained = process.argv[5] === 'sustained';
const samples = [], memory = [];
let error = 0;
for (let i = sustained ? -256 : -32; i < (global.gc ? 4096 : sustained ? 2048 : 256); i++) {
  if (i % 8 === 0) await turn();
  const screened = mode === 'screened' || (mode === 'mixed' && i % 2 === 0);
  const start = performance.now();
  const scores = screened ? app.fitScreenedDetector(bank, 5).score(readings) : app.fitDetector(train, 2)(test);
  if (!global.gc && i >= 0) samples.push((performance.now() - start) * 1000);
  for (let j = 0; j < scores.length; j++) error = Math.max(error, Math.abs(scores[j] - expected[j]));
  if (global.gc && (i === 0 || i % 512 === 511)) {
    for (let j = 0; j < 3; j++) { global.gc(); await turn(); }
    memory.push(process.memoryUsage());
  }
}
assert(error < 1e-9);
if (global.gc && (!file || file === '-') && process.env.NDARX_FORCE_WASM === '1') {
  const external = memory.slice(1).map(m => m.external);
  assert(Math.max(...external) - Math.min(...external) < 1024 * 1024);
}
const sorted = samples.slice().sort((a, b) => a - b);
console.log(JSON.stringify({ node: process.version, mode, rows, baseline: !!file && file !== '-', error,
  peakMiB: process.resourceUsage().maxRSS / 1024, medianUs: sorted[samples.length / 2], p95Us: sorted[Math.ceil(samples.length * 0.95) - 1], samples, memory }));
