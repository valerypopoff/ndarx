// Independent prediction batches. Run each build and destination mode in a fresh process.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const [root = '.', mode = 'fresh'] = process.argv.slice(2);
assert(['fresh', 'reuse'].includes(mode));
const np = createRequire(resolve(root, 'package.json'))('ndarx');
const n = 100000;
const inputs = [0, 1].map(phase => Float64Array.from({ length: n },
  (_, i) => (i % 1000 - 500 + phase) / 8));
const expected = inputs.map(x => x.map(v => ((v - 10 - 0.25) * 12.5 + 128.125) + 400));
const destination = mode === 'reuse' ? new Float64Array(n) : null;
const elapsed = [], exports = [];
let held;
for (let j = -32; j < 512; j++) {
  await turn();
  const index = j & 1;
  const start = performance.now();
  const x = np.fromFloat64Array(inputs[index], [n]);
  const centered = np.subtract(np.subtract(x, 10), 0.25);
  const y = np.add(np.add(np.multiply(centered, 12.5), 128.125), 400);
  const read = performance.now();
  const result = destination ? np.copyToFloat64Array(y, destination) : np.toTypedArray(y);
  const end = performance.now();
  if (j >= 0) {
    elapsed.push((end - start) * 1000);
    exports.push((end - read) * 1000);
  }
  if (destination) assert.equal(result, destination);
  else if (held) assert.notEqual(held.buffer, result.buffer);
  else held = result;
  assert.deepEqual(result, expected[index]);
}
if (held) assert.deepEqual(held, expected[0]);
elapsed.sort((a, b) => a - b);
exports.sort((a, b) => a - b);
console.log(JSON.stringify({node: process.version, tier: np.tier, task: mode, root,
  median: elapsed[255], p95: elapsed[486], read: exports[255], peak: process.resourceUsage().maxRSS / 1024}));
