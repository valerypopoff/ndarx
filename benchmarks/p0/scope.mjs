import { createRequire } from 'node:module';
import { setImmediate as turn } from 'node:timers/promises';
import assert from 'node:assert/strict';

const require = createRequire(new URL('../../package.json', import.meta.url));
const np = require('ndarx');
const { withFloat64Scope } = require('ndarx');
const mode = process.argv[2];
assert(['ordinary', 'scoped'].includes(mode));
const weights = np.array([[1, 2], [-1, 3], [0.5, -1], [2, 0]]);
const frames = [1024, 4096].map(rows => ({
  shape: [rows, 4],
  data: Float64Array.from({ length: rows * 4 }, (_, i) => (i % 57) / 8),
}));
function ordinary({ data, shape }) {
  const x = np.fromFloat64Array(data, shape);
  const centered = np.subtract(x, np.mean(x, { axis: 0 }));
  const scores = np.matmul(centered, weights);
  return np.toTypedArray(np.mean(np.multiply(scores, scores), { axis: 0 }));
}
function scoped({ data, shape }) {
  return withFloat64Scope(s => {
    const x = s.from(data, shape);
    const centered = s.subtract(x, s.meanAlong(x, 0));
    const scores = s.matmul(centered, s.borrow(weights));
    return s.read(s.meanAlong(s.multiply(scores, scores), 0));
  });
}
const expected = frames.map(ordinary);
const run = mode === 'ordinary' ? ordinary : scoped;
const rounds = global.gc ? Number(process.argv[3] ?? 4096) : 1024;
assert(Number.isSafeInteger(rounds) && rounds >= 1024 && rounds % 512 === 0);
const samples = [], memory = [];
for (let i = -128; i < rounds; i++) {
  if (i % 8 === 0) await turn();
  const start = performance.now();
  const result = run(frames[i & 1]);
  if (i >= 0 && !global.gc) samples.push((performance.now() - start) * 1000);
  assert.deepEqual(result, expected[i & 1]);
  if (global.gc && (i === 0 || i % 512 === 511)) {
    for (let j = 0; j < 3; j++) { global.gc(); await turn(); }
    memory.push(process.memoryUsage());
  }
}
if (global.gc && mode === 'scoped' && np.tier === 'wasm') {
  const external = memory.slice(1).map(m => m.external);
  assert(Math.max(...external) - Math.min(...external) < 1024 * 1024);
}
const sorted = samples.slice().sort((a,b) => a - b);
console.log(JSON.stringify({ node: process.version, tier: np.tier, mode, samples, memory,
  medianUs: sorted[512], p95Us: sorted[972], peakMiB: process.resourceUsage().maxRSS / 1024 }));
