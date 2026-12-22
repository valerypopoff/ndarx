// Accuracy diagnostic, separate from timings. Only the first sensor varies.
// Every pair is symmetric about its mathematical mean. The tiny case
// deliberately has energies below the smallest representable Float64.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const peer = process.argv[2];
const weights = Float64Array.of(1, 2, -1, 3, .5, -1, 2, 0);
const rows = 4096;
let measure;
if (peer === 'native' || peer === 'wasm') {
  process.env.NDARX_FORCE_WASM = peer === 'wasm' ? '1' : '0';
  const n = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
  assert.equal(n.tier, peer);
  // A clock in seconds with one Float64 spacing between readings.
  // Compare subtracting a reference before projection with raw timestamps.
  const base = 1_700_000_000, tick = 2 ** -22;
  for (const [width, outputs] of [[1, 1], [4, 2], [16, 32], [32, 16], [64, 8]]) {
    const w = new Float64Array(width * outputs);
    w.fill(1, 0, outputs);
    for (const order of ['alternating', 'grouped']) {
      const x = new Float64Array(rows * width);
      for (let i = 0; i < rows; i++) {
        x[i * width] = base + tick * (order === 'alternating' ? i % 2 : Number(i >= rows / 2));
      }
      const expected = (tick / 2) ** 2;
      const raw = n.projectionMeanSquareFloat64(x, width, w);
      const precise = n.projectionMeanSquareFloat64(x, width, w, { centering: 'relative' });
      assert(precise.every(v => v === expected));
      for (let i = 0; i < rows; i++) x[i * width] -= base;
      const relative = n.projectionMeanSquareFloat64(x, width, w);
      assert(relative.every(v => v === expected));
      assert(raw.every(v => v === raw[0]));
      console.log(JSON.stringify({ peer, name: 'clock', width, outputs, order,
        rawRatio: raw[0] / expected, relativeRatio: relative[0] / expected, preciseRatio: precise[0] / expected }));
    }
  }
  measure = (frame, column) => {
    const a = n.fromFloat64Array(column, [rows]);
    return [n.std(a), n.nanstd(a), ...n.projectionMeanSquareFloat64(frame, 4, weights)];
  };
} else {
  assert.equal(peer, 'pyodide');
  const { loadBenchmarkNumpy } = await import('../pyodide-runtime.mjs');
  const { py } = await loadBenchmarkNumpy();
  const run = py.runPython(`
import numpy as np
from pyodide.ffi import to_js
def check(frame, weights):
    a = np.asarray(frame.to_py()).reshape(-1,4)
    w = np.asarray(weights.to_py()).reshape(4,2)
    with np.errstate(over="ignore", invalid="ignore"):
        z = (a - a.mean(axis=0)) @ w
        return to_js(np.array([a[:,0].std(), np.nanstd(a[:,0]), *(z*z).mean(axis=0)]))
check`);
  measure = frame => Array.from(run(frame, weights));
}

const cases = [
  ['ordinary', -1, 1],
  ['adjacent', 2 ** 40, 2 ** 40 + 2 ** -12],
  ['large', -(2 ** 508), 2 ** 508],
  ['tiny', -(2 ** -540), 2 ** -540],
];
for (const [name, lo, hi] of cases) {
  const half = (hi - lo) / 2;
  const expected = [half, half, half * half, (2 * half) ** 2];
  const column = Float64Array.from({ length: rows }, (_, i) => i % 2 ? hi : lo);
  const frame = new Float64Array(rows * 4);
  for (let i = 0; i < rows; i++) frame[4 * i] = column[i];
  const actual = measure(frame, column);
  // Validate the oracle by mapping the two endpoints to -1 and +1.
  const normalized = column.map(v => (v - lo) / half - 1);
  for (let i = 0; i < rows; i++) frame[4 * i] = normalized[i];
  assert.deepEqual(measure(frame, normalized), [1, 1, 1, 4]);
  const ratios = actual.map((v, i) => expected[i] === 0 ? (v === 0 ? 'rounded zero' : v) : v / expected[i]);
  console.log(JSON.stringify({ peer, name, ratios }, (_, v) =>
    typeof v === 'number' && !Number.isFinite(v) ? String(v) : v));
}
