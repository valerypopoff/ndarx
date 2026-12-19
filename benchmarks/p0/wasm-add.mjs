// Compare the former export-and-copy path with direct Wasm destination reuse.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setImmediate as turn } from 'node:timers/promises';

const np = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
assert.equal(np.tier, 'wasm');
const mode = process.argv[2];
assert(['prior', 'root'].includes(mode));
const n = 32768;
const x = Float64Array.from({ length: n }, (_, i) => i * 0.25);
const y = x.map(v => 0.5 - v);
const a = np.fromFloat64Array(x, [n]);
const b = np.fromFloat64Array(y, [n]);
const dst = new Float64Array(n);
const run = mode === 'prior'
  ? () => dst.set(np.toTypedArray(np.add(a, b)))
  : () => np.addIntoFloat64Array(a, b, dst);
const times = [];
for (let i = -64; i < 1024; i++) {
  if (i % 8 === 0) await turn();
  const t = performance.now();
  run();
  if (i >= 0) times.push((performance.now() - t) * 1000);
  assert.equal(dst[(i + 64) % n], 0.5);
}
assert(dst.every(v => v === 0.5));
assert.deepEqual(np.toTypedArray(a), x);
assert.deepEqual(np.toTypedArray(b), y);
times.sort((a, b) => a - b);
console.log(JSON.stringify({ node: process.version, mode, medianUs: times[511],
  p95Us: times[972], peakMiB: process.resourceUsage().maxRSS / 1024 }));
