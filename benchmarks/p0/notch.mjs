// Compare both pipelines in fresh processes. --expose-gc selects retention only.
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { vibrationNotch } from '../../examples/array-apps/signal.mjs';

const { tier } = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
const [method, size = '4096', batches = '1024'] = process.argv.slice(2);
const n = Number(size);
const app = vibrationNotch(n, n, 49, 51, method);
const destination = process.argv[5] === 'reuse' ? new Float64Array(n) : undefined;
const frames = Array.from({ length: 8 }, (_, phase) => {
  const clean = Float64Array.from({ length: n }, (_, t) =>
    9.81 + 0.25 * Math.sin(2 * Math.PI * 17 * t / n + phase) + 0.5 * Math.cos(2 * Math.PI * 87 * t / n));
  const noisy = clean.map((x, t) => x + 2 * Math.sin(2 * Math.PI * 50 * t / n + phase / 8));
  return { clean, noisy };
});
const rounds = global.gc ? Number(batches) : 64;
assert(Number.isSafeInteger(rounds) && rounds > 0);
const samples = [], memory = [];
let error = 0;
for (let batch = -8; batch < rounds; batch++) {
  await turn();
  for (const { noisy, clean } of frames) {
    const start = performance.now();
    const y = app.run(noisy, destination);
    if (!global.gc && batch >= 0) samples.push((performance.now() - start) * 1000);
    if (destination) assert.equal(y, destination);
    for (let i = 0; i < n; i++) error = Math.max(error, Math.abs(y[i] - clean[i]));
  }
  if (global.gc && (batch === 0 || batch % 128 === 127 || batch === rounds - 1)) {
    // Let binding finalizers run before measuring retained memory.
    for (let round = 0; round < 3; round++) {
      global.gc();
      await turn();
    }
    memory.push(process.memoryUsage());
  }
}
assert(error < 1e-12);
// The fixed 4096-sample workload needs no growing Wasm working set.
// Ignore startup and tolerate small changes in Node's external accounting.
if (tier === 'wasm' && n === 4096 && memory.length >= 9) {
  const external = memory.slice(1).map(m => m.external);
  assert(Math.max(...external) - Math.min(...external) < 1024 * 1024,
    'Wasm external memory grew by at least 1 MiB after warmup');
}
const sorted = samples.slice().sort((a, b) => a - b);
console.log(JSON.stringify({ node: process.version, tier, method, reuse: !!destination, n, error, setupBytes: app.setupBytes,
  peakMiB: process.resourceUsage().maxRSS / 1024, medianUs: sorted[256], p95Us: sorted[486], samples, memory }));
