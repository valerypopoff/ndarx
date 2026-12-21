import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setImmediate as turn } from 'node:timers/promises';

const np = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
const mode = process.argv[2];
assert(mode === 'single' || mode === 'wide', 'choose single or wide');
const rows = 1024, cols = 8;
const batches = Array.from({ length: 4 }, (_, b) =>
  Float32Array.from({ length: rows * cols }, (_, i) => ((b * 31 + i) % 1000 - 50) / 900));
const expected = Float32Array.from(
  batches.flatMap(a => Array.from(a, x => Math.max(0, Math.min(1, x)))));

// The consumer always needs an owned Float32 result, including after widening.
function run() {
  const blocks = batches.map(data => {
    const a = np.fromFloat32Array(data, [rows, cols]);
    return mode === 'single' ? a : a.astype('float64');
  });
  const out = np.toTypedArray(np.clip(np.concatenate(blocks), 0, 1));
  return mode === 'single' ? out : new Float32Array(out);
}

const first = run(), times = [];
for (let i = -32; i < 384; i++) {
  if (!(i % 8)) await turn();
  const start = performance.now();
  const out = run();
  const elapsed = performance.now() - start;
  if (i >= 0) times.push(elapsed * 1000);
  assert.deepEqual(out, expected);
  assert.notEqual(out.buffer, first.buffer);
}
assert.deepEqual(first, expected);
times.sort((a, b) => a - b);
console.log(JSON.stringify({
  node: process.version, tier: np.tier, mode,
  median: times[191], p95: times[364], peak: process.resourceUsage().maxRSS / 1024,
}));
