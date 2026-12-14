// Separate diagnostic only. Never mix forced collection with acceptance trials.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setImmediate as turn } from 'node:timers/promises';
import { readNativeMemorySnapshot } from '../tests/support/native-memory-soak.mjs';

const require = createRequire(import.meta.url);
const np = require('../dist/index.js');
const raw = require('../index.js');
const mode = process.argv[2];
assert(['heap', 'import'].includes(mode));
assert.equal(np.tier, 'native');
assert.equal(typeof global.gc, 'function');
const shape = [900_000, 8];
const input = new Float64Array(shape[0] * shape[1]).fill(1);
const count = 6;
const sample = (phase, expected) => {
  const ledger = readNativeMemorySnapshot(raw);
  assert.equal(ledger.liveBackings, expected);
  assert.equal(ledger.liveBytes, expected * input.byteLength);
  console.log(JSON.stringify({ mode, phase, rss: process.memoryUsage.rss(), ledger }));
};
async function collect() {
  for (let i = 0; i < 6; i++) {
    global.gc();
    await turn();
  }
}
function allocate() {
  // Retain only the last logical copy. Both sources touch the same number of bytes.
  const owner = mode === 'heap' ? np.ones(shape) : np.fromFloat64Array(input, shape);
  return owner.copy().copy().copy();
}
await collect();
sample('baseline', 0);
for (let cycle = 1; cycle <= 2; cycle++) {
  const held = Array.from({ length: count }, allocate);
  sample('held-' + cycle, count);
  held.length = 0;
  await collect();
  sample('released-' + cycle, 0);
}
assert.equal(input.at(-1), 1);
