// Compile the project recipe first. Measure retained JS buffers separately
// from latency and process RSS. Run in a fresh process with --expose-gc.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setImmediate as turn } from 'node:timers/promises';

const tier = process.argv[2];
assert(['native', 'wasm'].includes(tier) && global.gc, 'Use --expose-gc and specify native or wasm');
process.env.NDARX_FORCE_WASM = tier === 'wasm' ? '1' : '0';
const require = createRequire(new URL('../../package.json', import.meta.url));
assert.equal(require('ndarx').tier, tier);
const { makeProjector } = require('./target/recipes/project.js');
function frames(project, rows, count) {
  const input = new Float32Array(4 * rows);
  input[0] = 1;
  input[4] = -1;
  for (let i = 0; i < count; i++) assert.deepEqual(project(input), Float64Array.of(2 / rows, 8 / rows));
}
async function retained() {
  for (let i = 0; i < 3; i++) { await turn(); global.gc(); }
  return process.memoryUsage().arrayBuffers;
}

async function measure() {
  const project = makeProjector(4, Float64Array.of(1, 2, -1, 3, .5, -1, 2, 0));
  frames(project, 4096, 128);
  const baseline = await retained();
  const checkpoints = [];
  for (const count of [1, 1, 16]) {
    frames(project, 1048576, count);
    frames(project, 4096, 7);
    const active = await retained();
    frames(project, 4096, 1);
    const held = await retained();
    checkpoints.push({ count, active, held });
    assert(active >= baseline + 31 * 1024 ** 2, 'scratch discarded during a burst');
    assert(held <= baseline + 1024 ** 2, 'oversized scratch retained');
  }
  // Ensure the closure stays live through the second checkpoint.
  frames(project, 4096, 1);
  return { baseline, checkpoints };
}
const result = await measure();
console.log(JSON.stringify({ node: process.version, tier, ...result, released: await retained() }));
