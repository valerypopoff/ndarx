// Run each mode in a fresh process. Include import, ranking and owned output.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';

function reference(rows) {
  const order = Array.from({ length: rows.length / 4 }, (_, i) => i);
  order.sort((i, j) => {
    const a = rows[i * 4], b = rows[j * 4];
    return Number(Number.isNaN(a)) - Number(Number.isNaN(b)) || b - a;
  });
  const out = new Float64Array(rows.length);
  for (let i = 0; i < order.length; i++) {
    const j = order[i] * 4;
    for (let k = 0; k < 4; k++) out[4 * i + k] = rows[j + k];
  }
  return out;
}

function fixture(seed) {
  const rows = new Float64Array(8192 * 4);
  for (let i = 0; i < rows.length / 4; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const severity = fractional ? seed / 2 ** 25 : seed >>> 25;
    rows[4*i] = i % 97 ? severity : NaN;
    rows[4*i+1] = i % 501;
    rows[4*i+2] = 1700000000000 + i;
    rows[4*i+3] = seed / 2 ** 26;
  }
  return { rows, original: rows.slice(), expected: reference(rows) };
}

function manual(rows) {
  if (!(rows instanceof Float64Array) || rows.length % 4) {
    throw new TypeError('expected Float64 rows with four fields per alert');
  }
  if (!rows.length) return new Float64Array();
  return withFloat64Scope(s => {
    const table = s.from(rows, [rows.length / 4, 4]);
    // Packing just the native key column lets the next batch reuse its
    // private table. Wasm releases views at scope exit and can skip the copy.
    const scores = tier === 'native' ? s.take(table, [0], 1) : s.slice(table, ':,0');
    const order = s.argsort(scores, { axis: tier === 'native' ? null : 0, descending: true });
    return s.readRows(table, order);
  });
}

const mode = process.argv[2];
const fractional = process.argv[3] === 'fractional';
const { tier, withFloat64Scope } = createRequire(import.meta.url)(
  resolve(process.argv[4] ?? '.', 'dist'));
function alternative(rows) {
  return withFloat64Scope(s => {
    const table = s.from(rows, [rows.length / 4, 4]);
    const order = tier === 'native'
      ? s.argsort(s.slice(table, ':,0'), { descending: true })
      : s.argsort(s.take(table, [0], 1), { axis: null, descending: true });
    return s.readRows(table, order);
  });
}
assert(['js', 'ndarx', 'manual', 'alternative'].includes(mode));
const run = mode === 'js' ? reference : mode === 'alternative' ? alternative : mode === 'manual' ? manual
  : (await import('../../examples/array-apps/alerts.mjs')).rankAlerts;
const batches = [fixture(9), fixture(42)];
let held;
const times = [], external = [];
for (let i = -32; i < 256; i++) {
  if (i % 8 === 0) await turn();
  if (global.gc && i >= 0 && i % 32 === 0) {
    global.gc(); await turn(); global.gc();
    external.push(process.memoryUsage().external);
  }
  const { rows, expected } = batches[i & 1];
  const start = performance.now();
  const result = run(rows);
  if (!global.gc && i >= 0) times.push((performance.now() - start) * 1000);
  assert(Buffer.from(result.buffer).equals(Buffer.from(expected.buffer)));
  if (!held) held = result;
  else assert.notEqual(held.buffer, result.buffer);
}
assert.deepEqual(held, batches[0].expected);
for (const b of batches) assert.deepEqual(b.rows, b.original);
times.sort((a,b) => a-b);
console.log(JSON.stringify({ mode, fractional, node: process.version, tier, medianUs: times[127], p95Us: times[243],
  peakMiB: process.resourceUsage().maxRSS / 1024, external }));
