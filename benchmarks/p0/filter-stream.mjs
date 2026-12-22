// Sustained owned results, including alternating odd and even frame sizes.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const [root = '.', shape = 'mixed', count = '4096'] = process.argv.slice(2);
const rounds = Number(count);
assert(Number.isInteger(rounds) && rounds >= 16);
process.env.NDARX_FORCE_WASM = '1';
const np = createRequire(resolve(root, 'package.json'))('ndarx');
assert.equal(np.tier, 'wasm');
const sizes = shape === 'mixed' ? [512, 4095, 4096, 8192, 2048, 16384] : [Number(shape)];
const frames = sizes.map(n => {
  assert(Number.isSafeInteger(n) && n >= 128);
  const clean = Float64Array.from({ length: n }, (_, i) => 1 + Math.cos(2 * Math.PI * 17 * i / n));
  const input = clean.map((v, i) => v + 2 * Math.sin(2 * Math.PI * 50 * i / n));
  const bins = Math.floor(n / 2) + 1;
  const gain = np.fromFloat64Array(new Float64Array(bins).fill(1).fill(0, 49, 52), [bins]);
  return { input, gain, clean, saved: input.slice() };
});
const times = new Float64Array(rounds);
let error = 0, maxBuffers = 0;
const retained = [];
for (let i = -64; i < rounds; i++) {
  if (!(i & 7)) await turn();
  const f = frames[(i + 64) % frames.length];
  const start = performance.now();
  const result = np.filterFloat64Frame(f.input, f.gain);
  if (i >= 0) times[i] = (performance.now() - start) * 1000;
  assert.equal(result.length, f.input.length);
  assert.notEqual(result.buffer, f.input.buffer);
  if (!f.held) f.held = result;
  else assert.notEqual(f.held.buffer, result.buffer);
  for (let j = 0; j < result.length; j++) error = Math.max(error, Math.abs(result[j] - f.clean[j]));
  if ((i & 63) === 63) maxBuffers = Math.max(maxBuffers, process.memoryUsage().arrayBuffers);
  if (global.gc && (i === -1 || (i & 1023) === 1023)) {
    for (let r = 0; r < 3; r++) { global.gc(); await turn(); }
    const { arrayBuffers, external } = process.memoryUsage();
    retained.push({ arrayBuffers, external });
  }
}
for (const { input, saved, held, clean } of frames) {
  assert.deepEqual(input, saved);
  for (let j = 0; j < held.length; j++) error = Math.max(error, Math.abs(held[j] - clean[j]));
}
assert(error < 1e-12);
times.sort();
console.log(JSON.stringify({ node: process.version, shape, rounds, error, ...(global.gc ? { retained } : {
  median: times[Math.ceil(rounds / 2) - 1], p95: times[Math.ceil(rounds * .95) - 1],
  peak: process.resourceUsage().maxRSS / 1024, buffers: maxBuffers / 1048576,
}) }));
