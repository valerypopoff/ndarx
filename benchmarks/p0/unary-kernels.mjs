// Run with --expose-gc to keep finalization outside the timed calls.
// This isolates each operation on a pre-imported frame. See unary-float32.mjs
// for end-to-end timings and peak memory in fresh processes.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setImmediate as turn } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const before = require('../../target/math-before/dist/experimental.js');
const after = require('../../dist/index.js');
assert(global.gc, 'run with --expose-gc');
assert.equal(before.tier, after.tier);
const names = ['log2', 'log10', 'log1p', 'expm1', 'sin', 'cos', 'tan', 'floor', 'ceil', 'trunc', 'round'];
for (const bits of [32, 64]) {
  const T = bits === 32 ? Float32Array : Float64Array;
  const data = T.from({ length: 32768 }, (_, i) => (i % 2000 + 0.1) / 1000);
  const inputs = [before, after].map(np => np[`fromFloat${bits}Array`](data, [data.length]));
  for (const name of names) {
    const times = [[], []];
    for (const j of [0, 1, 1, 0, 1, 0, 0, 1]) {
      const fn = [before, after][j][name];
      const input = inputs[j];
      for (let i = -2; i < 10; i++) {
        const start = performance.now();
        const result = fn(input);
        if (i >= 0) times[j].push((performance.now() - start) * 1000);
        assert.equal(result.size, data.length);
        if (j) assert.equal(result.dtype, input.dtype);
      }
      global.gc();
      await turn();
    }
    const [oldUs, newUs] = times.map(t => t.sort((a, b) => a - b)[19]);
    console.log(process.version, after.tier, bits, name, oldUs.toFixed(1), newUs.toFixed(1));
  }
}
