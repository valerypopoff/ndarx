// Accuracy only. Compare the same one-feature centered fit with and without
// subtracting a training reference. Predict labeled future observations too.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const peer = process.argv[2];
const base = 1_700_000_000, tick = 2 ** -22, split = 64;
let fit, energy;
if (peer === 'native' || peer === 'wasm') {
  process.env.NDARX_FORCE_WASM = peer === 'wasm' ? '1' : '0';
  const n = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
  assert.equal(n.tier, peer);
  const { trainAndScoreBatch, trainValidatedBatch, predictForecast } = await import('../../examples/array-apps/forecast.mjs');
  fit = (x, y, budget) => {
    const table = new Float64Array(4*x.length);
    for (let i = 0; i < x.length; i++) table.set([i, x[i], 1, y[i]], i*4);
    const options = { centering: 'relative', diagnostics: true, requireQuality: true, maxConditionNumber: 1e6, maxHoldoutMAE: budget };
    const { predictions, model, mae } = trainAndScoreBatch(table, 4, split, [0], options);
    const test = n.fromFloat64Array(x.slice(split), [x.length - split, 1]);
    assert.deepEqual(n.toTypedArray(predictForecast(model, test)), predictions);
    const validate = () => trainValidatedBatch(table, 4, split, [0], options);
    if (mae > budget) assert.throws(validate, /holdout error/);
    else assert.deepEqual(validate().predictions, predictions);
    return { predictions, rank: model.diagnostics.rank, condition: model.diagnostics.conditionNumber, accepted: mae <= budget };
  };
  energy = x => {
    const w = Float64Array.of(1);
    return { raw: n.projectionMeanSquareFloat64(x, 1, w)[0],
      relative: n.projectionMeanSquareFloat64(x, 1, w, { centering: 'relative' })[0],
      rmsSquared: n.rms(x) ** 2 };
  };
} else if (peer === 'ml-matrix') {
  const { Matrix, solve } = await import('ml-matrix');
  fit = (x, y) => {
    const a = Matrix.columnVector(x.slice(0, split)), b = Matrix.columnVector(y.slice(0, split));
    const center = a.mean(), target = b.mean();
    const slope = solve(a.sub(center), b.sub(target), true);
    return { predictions: Matrix.columnVector(x.slice(split)).sub(center).mmul(slope).add(target).to1DArray() };
  };
} else {
  assert.equal(peer, 'pyodide');
  const { loadBenchmarkNumpy } = await import('../pyodide-runtime.mjs');
  const { py } = await loadBenchmarkNumpy();
  const regression = py.runPython(`
import numpy as np
from pyodide.ffi import to_js
def fit(x, y, split):
    a, b = np.asarray(x.to_py()), np.asarray(y.to_py())
    center, target = a[:split].mean(), b[:split].mean()
    coef = np.linalg.lstsq((a[:split]-center)[:,None], b[:split]-target, rcond=None)[0]
    return to_js((a[split:]-center)*coef[0] + target)
fit`);
  const project = py.runPython(`
def project(x):
    a = np.asarray(x.to_py())
    with np.errstate(over="ignore"):
        return float(np.mean((a-a.mean())**2))
project`);
  fit = (x, y) => ({ predictions: regression(x, y, split) });
  energy = x => ({ raw: project(x) });
}

for (const offset of ['feature', 'target']) for (const order of ['forward', 'reverse']) {
  const ticks = Float64Array.from({ length: split + 2 }, (_, i) => i < split
    ? (i + Number(order === 'reverse')) % 2 : i - split + 2);
  const clock = ticks.map(v => base + tick*v);
  const x = offset === 'feature' ? clock : ticks;
  const y = offset === 'target' ? clock : ticks;
  const unit = offset === 'target' ? tick : 1;
  for (const shifted of [false, true]) {
    const x0 = shifted ? x[0] : 0, y0 = shifted ? y[0] : 0;
    const { predictions, ...diagnostics } = fit(x.map(v => v-x0), y.map(v => v-y0), .3*unit);
    assert.equal(predictions.length, 2);
    const forecast = Array.from(predictions, v => (v+y0-(offset === 'target' ? base : 0))/unit);
    const maeTicks = (Math.abs(forecast[0]-2) + Math.abs(forecast[1]-3))/2;
    if (shifted || peer === 'native' || peer === 'wasm') assert(maeTicks < 1e-12);
    console.log(JSON.stringify({ peer, offset, order, shifted, forecast, maeTicks, ...diagnostics }));
  }
}

if (energy) {
  // Exact zero center and mean square 2^1015. Each unscaled square overflows.
  const x = new Float64Array(4096);
  x[0] = 2 ** 513;
  x[1] = -x[0];
  const expected = 2 ** 1015;
  const scaled = energy(x.map(v => v/8)).raw * 64;
  assert.equal(scaled, expected);
  const results = { peer, expected, scaled, ...energy(x) };
  assert.equal(results.raw, Infinity);
  if (peer === 'native' || peer === 'wasm') assert.equal(results.relative, expected);
  console.log(JSON.stringify(results, (_, v) => typeof v === 'number' && !Number.isFinite(v) ? String(v) : v));
}
