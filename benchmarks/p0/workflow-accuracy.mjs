// Accuracy probes only. Compare known coefficients separately from in-sample fit.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const peer = process.argv[2];
let solve, notch, diagnostics;
if (peer === 'wasm' || peer === 'native') {
  process.env.NDARX_FORCE_WASM = peer === 'wasm' ? '1' : '0';
  const n = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
  assert.equal(n.tier, peer);
  solve = (x, y) => {
    const a = n.fromFloat64Array(x, [y.length, 3]), b = n.fromFloat64Array(y, [y.length]);
    const fit = n.lstsq(a, b, { diagnostics: true });
    const values = n.toTypedArray(fit.coefficients);
    assert.deepEqual(values, n.toTypedArray(n.lstsq(a, b)));
    assert.equal(fit.rank, 3);
    assert(fit.fullColumnRank);
    diagnostics = { rank: fit.rank, conditionNumber: fit.conditionNumber };
    return values;
  };
  const { vibrationNotch } = await import('../../examples/array-apps/signal.mjs');
  notch = x => vibrationNotch(x.length, x.length, 49, 51).run(x);
} else if (peer === 'ml-matrix') {
  const m = await import('ml-matrix');
  solve = (x, y) => m.solve(m.Matrix.from1DArray(y.length, 3, x), m.Matrix.columnVector(y), true).to1DArray();
} else if (peer === 'pyodide') {
  const { loadBenchmarkNumpy } = await import('../pyodide-runtime.mjs');
  const { py } = await loadBenchmarkNumpy();
  solve = py.runPython(`
import numpy as np
from pyodide.ffi import to_js
def solve(x,y):
    return to_js(np.linalg.lstsq(np.asarray(x.to_py()).reshape(-1,3),np.asarray(y.to_py()),rcond=None)[0])
solve`);
  notch = py.runPython(`
def notch(x):
    a = np.asarray(x.to_py())
    z = np.fft.rfft(a)
    z[49:52] = 0
    return to_js(np.fft.irfft(z,n=a.size))
notch`);
} else throw Error('unsupported peer');

function maxError(actual, expected) {
  assert.equal(actual.length, expected.length);
  let error = 0;
  for (let i = 0; i < expected.length; i++) error = Math.max(error, Math.abs(actual[i] - expected[i]));
  assert(Number.isFinite(error));
  return error;
}
for (const bits of [4, 16, 28, 36]) for (const variant of ['noisy', 'exact', 'grouped']) {
  // Repeated balanced signs make the noise exactly orthogonal to the design.
  const step = 2 ** -bits;
  const x = new Float64Array(4096 * 3), y = new Float64Array(4096);
  const clean = new Float64Array(y.length);
  for (let i = 0; i < y.length; i++) {
    const pattern = variant === 'grouped' ? i >> 9 : i;
    const a = pattern & 1 ? 1 : -1, b = pattern & 2 ? 1 : -1;
    x.set([1, a, a + b * step], i * 3);
    clean[i] = 1 + a - b * step;
    y[i] = clean[i] + (variant === 'exact' ? 0 : (pattern & 4 ? 1 : -1) / 32);
  }
  const c = solve(x, y);
  const fitted = y.map((_, i) => c[0] + c[1] * x[i*3+1] + c[2] * x[i*3+2]);
  const coefficient = maxError(c, [1, 2, -1]), fitError = maxError(fitted, clean);
  // The two predictors move independently at deployment. Evaluate all
  // four corners against the known clean model, outside the training strip.
  const shifted = maxError([
    c[0] + c[1] + c[2], c[0] + c[1] - c[2],
    c[0] - c[1] + c[2], c[0] - c[1] - c[2],
  ], [2, 4, -2, 0]);
  if (bits === 4) assert(coefficient < 1e-9 && fitError < 1e-9 && shifted < 1e-9);
  // The two nearly collinear columns have a 2 x 2 Gram block with
  // trace 2 + step² and determinant step² after division by row count.
  const condition = (2 + step ** 2 + Math.sqrt(4 + step ** 4)) / (2 * step);
  if (diagnostics) assert(Math.abs(diagnostics.conditionNumber / condition - 1) < 1e-3);
  console.log(JSON.stringify({ peer, bits, variant, coefficient, shifted, fitted: fitError, ...diagnostics }));
}
if (notch) for (const n of [3000, 4095]) {
  const clean = Float64Array.from({ length: n }, (_, i) => .25 + Math.sin(2 * Math.PI * i * 120 / n));
  const x = clean.map((v, i) => v + 2 * Math.sin(2 * Math.PI * i * 50 / n));
  const error = maxError(notch(x), clean);
  console.log(JSON.stringify({ peer, n, error }));
  assert(error < 1e-9);
}
