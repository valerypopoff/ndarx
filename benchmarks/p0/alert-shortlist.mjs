// A dispatch dashboard needs 32 complete rows, with stable ties and missing
// scores last. Compare full ordering, prefix export and a bounded JS shortlist.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setImmediate as turn } from 'node:timers/promises';

const [peer, kind] = process.argv.slice(2);
assert(['integer', 'fractional', 'rising', 'falling', 'increasing-integer'].includes(kind));
const n = Number(process.argv[5] ?? 8192), k = Number(process.argv[4] ?? 32);
const rounds = Number(process.argv[6] ?? 256);
assert([n, k, rounds].every(x => Number.isSafeInteger(x) && x > 0) && k <= n);
function gather(rows, indices, count) {
  const out = new Float64Array(count * 4);
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < 4; j++) out[4*i+j] = rows[4*indices[i]+j];
  }
  return out;
}

function reference(rows) {
  const order = Array.from({ length: rows.length / 4 }, (_, i) => i);
  order.sort((i, j) => {
    const a = rows[i*4], b = rows[j*4];
    return Number.isNaN(a) - Number.isNaN(b) || b - a;
  });
  return gather(rows, order, Math.min(k, order.length));
}

// Fixed small k. Insert only rows that improve the queue. Equal scores
// stay behind earlier rows, including at the cutoff.
function shortlist(rows) {
  const best = new Int32Array(k);
  let size = 0;
  for (let i = 0; i < rows.length / 4; i++) {
    const score = rows[4*i];
    let j = size;
    if (!Number.isNaN(score)) {
      while (j > 0) {
        const prior = best[j-1];
        if (rows[4*prior] >= score) break;
        if (j < k) best[j] = prior;
        j--;
      }
    }
    if (j < k) best[j] = i;
    if (size < k) size++;
  }
  return gather(rows, best, size);
}

async function prepare() {
  if (peer === 'js-shortlist') return shortlist;
  if (peer === 'js-sort') return reference;
  if (peer === 'pyodide' || peer === 'pyodide-partition') {
    const { loadBenchmarkNumpy } = await import('../pyodide-runtime.mjs');
    const { py } = await loadBenchmarkNumpy();
    const run = py.runPython(`
import numpy as np
from pyodide.ffi import to_js
def dispatch(rows, limit, partial):
    table = np.asarray(rows.to_py()).reshape(-1, 4)
    scores = -table[:,0]
    if partial and len(scores) > limit:
        cut = np.partition(scores, limit-1)[limit-1]
        better = np.flatnonzero(~np.isnan(scores) if np.isnan(cut) else scores < cut)
        tied = np.flatnonzero(np.isnan(scores) if np.isnan(cut) else scores == cut)
        order = np.concatenate((better[np.argsort(scores[better], kind='stable')], tied[:limit-len(better)]))
    else:
        order = np.argsort(scores, kind='stable')[:limit]
    return to_js(table[order].ravel())
dispatch`);
    return rows => run(rows, k, peer === 'pyodide-partition');
  }
  const [tier, strategy] = peer.split('-');
  assert(['native', 'wasm'].includes(tier));
  process.env.NDARX_FORCE_WASM = tier === 'wasm' ? '1' : '0';
  const np = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
  assert.equal(np.tier, tier);
  if (strategy === 'full' || strategy === 'auto') {
    const { rankAlerts } = await import('../../examples/array-apps/alerts.mjs');
    if (strategy === 'auto') return rows => rankAlerts(rows, k);
    return rows => rankAlerts(rows).slice(0, k*4);
  }
  assert.equal(strategy, 'prefix');
  const first = np.fromInt32Array(Int32Array.from({ length: k }, (_, i) => i), [k]);
  return rows => {
    const table = np.fromFloat64Array(rows, [rows.length / 4, 4]);
    const order = np.argsort(table.getItem(':,0'), { descending: true });
    const indices = rows.length / 4 > k ? np.take(order, first, 0) : order;
    return np.toTypedArray(np.take(table, indices, 0));
  };
}

function fixture(seed) {
  const rows = new Float64Array(n*4);
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    // New maxima force shifts through the entire shortlist. Falling scores
    // are the other extreme. Keep gaps so missing-value ordering still matters.
    const severity = kind === 'increasing-integer' ? i : kind === 'rising' ? i / 64 : kind === 'falling' ? (n - i) / 64
      : kind === 'fractional' ? seed / 2 ** 25 : seed >>> 25;
    rows.set([i % 97 ? severity : NaN, i % 501, 1700000000000 + i, seed / 2 ** 26], i*4);
  }
  return { rows, before: rows.slice(), expected: reference(rows) };
}

const run = await prepare();
for (const count of [7, 65]) {
  const data = Float64Array.from({ length: count * 4 }, (_, i) =>
    i % 4 ? i : [NaN, Infinity, -Infinity, NaN, -0, NaN, 0, NaN, NaN][i/4 % 9]);
  assert.deepEqual(run(data), reference(data));
}
const inputs = [fixture(9), fixture(42)], samples = [];
const held = run(inputs[0].rows);
for (let i = -32; i < rounds; i++) {
  if (i % 8 === 0) await turn();
  const { rows, expected } = inputs[i & 1];
  const start = performance.now();
  const result = run(rows);
  if (i >= 0) samples.push((performance.now()-start)*1000);
  assert.deepEqual(result, expected);
  assert.notEqual(held.buffer, result.buffer);
  assert.equal(result.buffer.byteLength, expected.byteLength);
}
assert.deepEqual(held, inputs[0].expected);
for (const { rows, before } of inputs) assert.deepEqual(rows, before);
samples.sort((a,b) => a-b);
console.log(JSON.stringify({ node: process.version, peer, kind, n, k, rounds, medianUs: samples[Math.ceil(rounds / 2) - 1],
  p95Us: samples[Math.ceil(rounds * .95) - 1], peakMiB: process.resourceUsage().maxRSS/1024 }));
