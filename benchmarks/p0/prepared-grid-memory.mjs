// Separate retained-grid storage from process peak RSS and timing.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

assert(global.gc, 'Run with --expose-gc');
const require = createRequire(new URL('../../package.json', import.meta.url));
const { prepareInterp, interp, tier } = require(process.argv[2] ? resolve(process.argv[2]) : 'ndarx');
const q = Float64Array.from({ length: 8192 }, (_, i) => i * 4051 % 8192);
const out = new Float64Array(q.length);

async function bytes() {
  for (let i = 0; i < 3; i++) {
    await turn();
    global.gc();
  }
  return process.memoryUsage().arrayBuffers;
}

for (const n of [4097, 32768]) {
  const times = Float64Array.from({ length: n }, (_, i) => 2 * i - Number(i % 4 === 1));
  const channel = times.map(t => Math.sin(t));
  const expected = interp(q, times, channel);
  const grids = [];
  function exercise() {
    for (const align of grids) {
      for (let i = 0; i < 64; i++) align(channel, out);
      assert.deepEqual(out, expected);
    }
  }
  const before = await bytes();
  for (let i = 0; i < 32; i++) grids.push(prepareInterp(q, times));
  const prepared = await bytes();
  exercise();
  const warmed = await bytes();
  exercise();
  const repeated = await bytes();
  const perGrid = (n < 32768 ? 10 : 12) * q.length + times.byteLength;
  assert.equal(warmed, prepared);
  assert.equal(repeated, warmed);
  grids.length = 0;
  const released = await bytes();
  assert.equal(repeated - released, 32 * perGrid);
  console.log(JSON.stringify({ node: process.version, tier, n, perGrid, before, prepared, warmed, repeated, released }));
}
