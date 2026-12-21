import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setImmediate as turn } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const mode = process.argv[2] ?? 'after';
assert(['before', 'after'].includes(mode));
const np = mode === 'before' ? require('../../target/math-before/dist/experimental.js') : require('../../dist/index.js');
const input = Float32Array.from({ length: 32768 }, (_, i) => (i % 4096) * 0.125);
const expected = Float32Array.from(input, x => Math.fround(Math.log1p(x)));

// Log-compress a sensor frame, then reconstruct it for an independent consumer.
function run() {
  const a = np.fromFloat32Array(input, [4096, 8]);
  const compressed = np.log1p(a);
  const restored = np.toTypedArray(np.expm1(compressed));
  return restored instanceof Float32Array ? restored : new Float32Array(restored);
}
const first = run(), times = [];
for (let i = -32; i < 384; i++) {
  if (!(i % 8)) await turn();
  const start = performance.now();
  const out = run();
  if (i >= 0) times.push((performance.now() - start) * 1000);
  assert.notEqual(out.buffer, first.buffer);
  assert.deepEqual(out, first);
}
for (let i = 0; i < input.length; i++) {
  assert(Math.abs(first[i] - input[i]) <= input[i] * 3e-7);
  if (mode === 'after') assert.equal(first[i], Math.fround(Math.expm1(expected[i])));
}
times.sort((a, b) => a - b);
console.log(JSON.stringify({
  node: process.version, tier: np.tier, mode,
  median: times[191], p95: times[364], peak: process.resourceUsage().maxRSS / 1024,
}));
