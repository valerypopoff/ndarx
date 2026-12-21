import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { sensorSpread } from '../../examples/array-apps/sensor-spread.mjs';

const np = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
const [mode, precision, pattern = 'regular'] = process.argv.slice(2);
assert(['raw', 'direct', 'filter'].includes(mode) && ['32', '64'].includes(precision));
assert(['regular', 'sparse', 'mixed'].includes(pattern));
const Type = precision === '32' ? Float32Array : Float64Array;
const scope = precision === '32' ? np.withFloat32Scope : np.withFloat64Scope;
const width = 8, rows = 8192, rounds = Number(process.argv[5] ?? 256);
assert(Number.isSafeInteger(rounds) && rounds >= 2 && rounds % 2 === 0);
const retained = [];

// Keep observed readings in balanced pairs so population spread is exact.
const lengths = pattern === 'mixed' ? [8192, 2048, 8192, 4096] : [rows, rows];
const fixtures = lengths.map((rows, phase) => {
  const sparse = pattern === 'sparse' || (pattern === 'mixed' && phase >= 2);
  const expected = Type.from({ length: width }, (_, j) => j + 1 + phase);
  let state = 101 + phase;
  let missing = 0;
  const data = Type.from({ length: rows * width }, (_, i) => {
    const col = i % width, slot = (Math.floor(i / width) + col + phase) % 4;
    const row = Math.floor(i / width);
    if (sparse && row % 2 === 0 && col === 0) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    }
    const absent = sparse ? ((state >>> (4 * col)) & 15) === 0 : slot > 1;
    if (absent) {
      missing++;
      return NaN;
    }
    const upper = sparse ? row % 2 : slot;
    return 1000 + (upper ? 1 : -1) * expected[col];
  });
  return { data, expected, missing, copy: data.slice() };
});

function filtered(data) {
  const rows = data.length / width;
  return scope(s => {
    const a = s.from(data, [rows, width]);
    const std = new Type(width);
    let missing = 0;
    for (let j = 0; j < width; j++) {
      const col = s.slice(a, ':,' + j);
      const valid = s.equal(col, col);
      const n = s.countNonzero(valid);
      missing += rows - n;
      std[j] = n ? s.std(s.booleanMask(col, valid)) : NaN;
    }
    return { missing, std };
  });
}
function direct(data) {
  return scope(s => {
    const table = s.from(data, [data.length / width, width]);
    return { missing: s.countNonzero(s.isnan(table)), std: s.read(s.nanstdAlong(table, 0)) };
  });
}
const run = mode === 'raw' ? sensorSpread : mode === 'direct' ? direct : filtered;
const times = [];
let held;
for (let i = -32; i < rounds; i++) {
  if (global.gc && i >= 0 && i % 128 === 0) {
    for (let k = 0; k < 3; k++) { global.gc(); await turn(); }
    retained.push(process.memoryUsage().external);
  }
  if (i % 8 === 0) await turn();
  const { data, expected, missing } = fixtures[(i + 32) % fixtures.length];
  const start = performance.now();
  const result = run(data, width);
  if (i >= 0) times.push((performance.now() - start) * 1000);
  assert.equal(result.missing, missing);
  assert.deepEqual(result.std, expected);
  if (held) assert.notEqual(result.std.buffer, held.buffer);
  held ??= result.std;
}
assert.deepEqual(held, fixtures[0].expected);
for (const f of fixtures) assert.deepEqual(f.data, f.copy);
times.sort((a,b) => a-b);
console.log(JSON.stringify({ node: process.version, tier: np.tier, mode, precision, pattern,
  rounds, ...(global.gc ? { retained } : { median: times[rounds / 2 - 1], p95: times[Math.ceil(.95 * rounds) - 1] }),
  peak: process.resourceUsage().maxRSS / 1024 }));
