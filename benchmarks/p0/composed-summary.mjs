import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const [root = '.', mode = 'chain'] = process.argv.slice(2);
const np = createRequire(import.meta.url)(resolve(root, 'dist'));
assert(['chain', 'scoped', 'profile', 'fused', 'verify'].includes(mode));
if (mode === 'verify') {
  const candidate = createRequire(import.meta.url)(resolve('dist'));
  assert.notEqual(np, candidate, 'Pass a separate baseline build root for verification');
  assert.equal(np.tier, candidate.tier);
  await verifyShapes(np, candidate);
} else {
  await measure();
}

async function measure() {
  const rows = 4096;
  const weights = Float64Array.of(1, 2, -1, 3, .5, -1, 2, 0);
  const w = np.fromFloat64Array(weights, [4, 2]);
  const inputs = [0, 1].map(k => Float64Array.from({length: rows * 4}, (_, i) => Math.sin(i * .03 + k) + i % 11));
  const expected = inputs.map(x => np.projectionMeanSquareFloat64(x, 4, weights));
  const profile = mode === 'profile', parts = Array.from({length: 7}, () => []);
  function run(x, record) {
    if (mode === 'fused') return np.projectionMeanSquareFloat64(x, 4, weights);
    if (mode === 'scoped') return np.withFloat64Scope(s => {
      const a = s.from(x, [rows, 4]);
      const z = s.matmul(s.subtract(a, s.meanAlong(a, 0)), s.borrow(w));
      return s.read(s.meanAlong(s.multiply(z, z), 0));
    });
    const t = profile ? [performance.now()] : null;
    const a = np.fromFloat64Array(x, [rows, 4]);
    t?.push(performance.now());
    const center = np.mean(a, { axis: 0 });
    t?.push(performance.now());
    const centered = np.subtract(a, center);
    t?.push(performance.now());
    const z = np.matmul(centered, w);
    t?.push(performance.now());
    const square = np.multiply(z, z);
    t?.push(performance.now());
    const mean = np.mean(square, { axis: 0 });
    t?.push(performance.now());
    const output = np.toTypedArray(mean);
    if (t && record) {
      t.push(performance.now());
      parts.forEach((p, i) => p.push((t[i+1] - t[i]) * 1000));
    }
    return output;
  }
  const times = [];
  let error = 0, held, snapshot;
  for (let i = -32; i < 512; i++) {
    if (i % 8 === 0) await turn();
    const start = performance.now();
    const output = run(inputs[i & 1], i >= 0);
    if (i >= 0) times.push((performance.now() - start) * 1000);
    if (held) assert.notEqual(output.buffer, held.buffer);
    else { held = output; snapshot = output.slice(); }
    for (let j = 0; j < 2; j++) error = Math.max(error, Math.abs(output[j] - expected[i & 1][j]));
  }
  assert(error < 1e-9);
  assert.deepEqual(held, snapshot);
  const median = a => a.sort((x,y) => x-y)[255];
  console.log(JSON.stringify({node:process.version,tier:np.tier,mode,root,error,median:median(times),p95:times[486],
    peak:process.resourceUsage().maxRSS/1024, parts:profile ? parts.map(median) : undefined}));
}

// Compare the public chain across two independent builds, including signed zero.
async function verifyShapes(reference, candidate) {
  const rows = [256, 257, 511, 512, 513, 1025, 2048, 4095, 4096, 4097,
    8191, 8192, 8193, 16384, 32767, 32768];
  const bytes = view => Buffer.from(view.buffer, view.byteOffset, view.byteLength);
  let checked = 0;
  for (let k = 1; k <= 16; k++) {
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 16]) {
      const weights = Float64Array.from({ length: k * n }, (_, i) => Math.sin(i * 2.1));
      for (const m of rows) {
        if (m * k > 65536) continue;
        const data = Float64Array.from({ length: m * k }, (_, i) =>
          Math.cos(i * 3.17) * [1e-143, 1, 1e134][i % 3]);
        function evaluate(api) {
          const x = api.fromFloat64Array(data, [m, k]);
          const w = api.fromFloat64Array(weights, [k, n]);
          const center = api.mean(x, { axis: 0 });
          const z = api.matmul(api.subtract(x, center), w);
          const summary = api.mean(api.multiply(z, z), { axis: 0 });
          return [summary, center, z].map(a => bytes(api.toTypedArray(a)));
        }
        const before = evaluate(reference), after = evaluate(candidate);
        for (const [i, value] of before.entries()) {
          assert(value.equals(after[i]), `Mismatch at ${m}×${k}×${n}, result ${i}`);
        }
        if (++checked % 8 === 0) await turn();
      }
    }
  }
  console.log(JSON.stringify({ node: process.version, tier: candidate.tier, checked }));
}
