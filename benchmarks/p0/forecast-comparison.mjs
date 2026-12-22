// A full batch, from flagged sensor rows to portable model and predictions.
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { createRequire } from 'node:module';

const peer = process.argv[2];
const split = 3072, rows = 4096, width = 8;
const cols = [5, 1, 3];
function fixture(phase) {
  const input = new Float64Array(rows * width), predictions = [];
  for (let i = 0; i < rows; i++) {
    const a = Math.sin(i * .1 + phase), b = Math.cos(i * .03), c = i % 13;
    const target = 7 + 2*c - a + .5*b;
    const valid = i % 11 !== phase, finite = i % 17 !== phase;
    input.set([i, a, +valid, finite ? b : NaN, 1, c, 1,
      target + (i >= split ? .25 : 0)], i * width);
    if (i >= split && valid && finite) predictions.push(target);
  }
  return { input, expected: Float64Array.of(2, -1, .5, 7, .25, ...predictions) };
}

// Compare two preparations with identical downstream solver and output.
// The packed control specializes the column order to this fixture.
function pack(s, input) {
  function partition(start, end) {
    const x = new Float64Array((end - start) * 3), y = new Float64Array(end - start);
    let n = 0;
    for (let i = start; i < end; i++) {
      const j = i * width;
      if (!Number.isFinite(input[j+7]) || !cols.every(k =>
        input[j+k+1] === 1 && Number.isFinite(input[j+k]))) continue;
      for (let k = 0; k < 3; k++) x[3*n+k] = input[j+cols[k]];
      y[n++] = input[j+7];
    }
    return [s.from(x.subarray(0, n*3), [n,3]), s.from(y.subarray(0,n), [n])];
  }
  const [train, trainY] = partition(0, split), [test, testY] = partition(split, rows);
  const center = s.meanAlong(train, 0);
  return { trainX: s.subtract(train, center), testX: s.subtract(test, center), trainY, testY, center };
}

function score(s, { trainX, trainY, testX, testY, center }) {
  const mean = s.mean(trainY);
  const coef = s.lstsq(trainX, s.subtract(trainY, mean));
  const intercept = mean - s.read(s.dot(center, coef))[0];
  const pred = s.add(s.matmul(testX, coef), mean);
  const mae = s.mean(s.abs(s.subtract(pred, testY)));
  const predictions = s.read(pred);
  const out = new Float64Array(5 + predictions.length);
  out.set(s.read(coef));
  out[3] = intercept;
  out[4] = mae;
  out.set(predictions, 5);
  return out;
}

async function prepare() {
  const [backend, mode] = peer.split('-');
  if (backend === 'native' || backend === 'wasm') {
    process.env.NDARX_FORCE_WASM = backend === 'wasm' ? '1' : '0';
    const np = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
    assert.equal(np.tier, backend);
    if (mode && !['diagnostics', 'guard', 'validated', 'checked', 'relative'].includes(mode)) {
      assert(['scoped', 'packed', 'reuse'].includes(mode));
      const { prepareWith, withPreparedForecast } = await import('../../examples/array-apps/prepare.mjs');
      if (mode === 'reuse') {
        return input => withPreparedForecast(input, width, split, [2,0,1], { requireQuality: true }, score);
      }
      const prep = mode === 'packed' ? pack : (s, x) => prepareWith(s, x, width, split, [2,0,1], { requireQuality: true });
      return input => np.withFloat64Scope(s => score(s, prep(s, input)));
    }
    const { trainAndScoreBatch, trainValidatedBatch } = await import('../../examples/array-apps/forecast.mjs');
    const train = mode === 'validated' ? trainValidatedBatch : trainAndScoreBatch;
    const diagnostics = mode === 'diagnostics';
    const options = mode === 'validated' || mode === 'checked'
      ? { requireQuality: true, maxConditionNumber: 1e6, maxHoldoutMAE: .3 }
      : diagnostics ? { requireQuality: true, diagnostics: true }
      : mode === 'guard' ? { requireQuality: true, maxConditionNumber: 2 } : { requireQuality: true };
    if (mode === 'relative') options.centering = 'relative';
    return input => {
      const { model, mae, predictions } = train(input, width, split, [2,0,1],
        options);
      if (mode === 'guard' && (model.conditionWarning?.code !== 'ILL_CONDITIONED' || 'diagnostics' in model)) {
        throw new Error('expected only a conditioning warning');
      }
      if (diagnostics && !(model.diagnostics.fullColumnRank && model.diagnostics.rank === 3 &&
          model.diagnostics.singularValues.length === 3 && Number.isFinite(model.diagnostics.conditionNumber))) {
        throw new Error('unexpected forecast diagnostics');
      }
      const out = new Float64Array(5 + predictions.length);
      out.set(np.toTypedArray(model.coefficients));
      out[3] = model.intercept;
      out[4] = mae;
      out.set(predictions, 5);
      return out;
    };
  }
  if (peer === 'ml-matrix') {
    const { Matrix, solve } = await import('ml-matrix');
    return input => {
      const train = [], test = [], y = [], actual = [];
      for (let i = 0; i < rows; i++) {
        const j = i * width;
        if (!Number.isFinite(input[j+7]) ||
            !cols.every(k => input[j+k+1] === 1 && Number.isFinite(input[j+k]))) continue;
        (i < split ? train : test).push(cols.map(k => input[j+k]));
        (i < split ? y : actual).push(input[j+7]);
      }
      const a = new Matrix(train), center = a.mean('column');
      const target = Matrix.columnVector(y), mean = target.mean();
      const coef = solve(a.subRowVector(center), target.sub(mean), true);
      const pred = new Matrix(test).subRowVector(center).mmul(coef).add(mean);
      const out = new Float64Array(5 + actual.length);
      out.set(coef.to1DArray());
      out[3] = mean - Matrix.rowVector(center).mmul(coef).get(0, 0);
      out.set(pred.to1DArray(), 5);
      out[4] = pred.sub(Matrix.columnVector(actual)).abs().mean();
      return out;
    };
  }
  assert.equal(peer, 'pyodide');
  const { loadBenchmarkNumpy } = await import('../pyodide-runtime.mjs');
  const { py } = await loadBenchmarkNumpy();
  const run = py.runPython(`
import numpy as np
from pyodide.ffi import to_js
def batch(data, split):
    table = np.asarray(data.to_py()).reshape(-1, 8)
    def select(t):
        valid = (t[:,2:7:2] == 1).all(1) & np.isfinite(t[:,1::2]).all(1)
        kept = t[valid]
        return kept[:,[5,1,3]], kept[:,7]
    x, y = select(table[:split])
    test, actual = select(table[split:])
    center, mean = x.mean(0), y.mean()
    coef = np.linalg.lstsq(x-center, y-mean, rcond=None)[0]
    pred = (test-center) @ coef + mean
    return to_js(np.concatenate((coef, [mean-center@coef, np.abs(pred-actual).mean()], pred)))
batch`);
  return input => run(input, split);
}

const run = await prepare(), cases = [fixture(0), fixture(1)], times = [];
let held, copy, error = 0;
// Keep forced collection out of latency measurements. Sample after the
// current result and any dropped model handles can become unreachable.
const memory = [];
const rounds = global.gc ? 1024 : Number(process.env.NDARX_APP_ROUNDS ?? 512);
assert(Number.isSafeInteger(rounds) && rounds >= 2 && rounds % 2 === 0);
for (let i = -32; i < rounds; i++) {
  if (global.gc && i >= 0 && i % 128 === 0) {
    for (let j = 0; j < 3; j++) { global.gc(); await turn(); }
    memory.push(process.memoryUsage());
  }
  if (i % 8 === 0) await turn();
  const { input, expected } = cases[i & 1];
  const start = performance.now();
  const result = run(input);
  if (!global.gc && i >= 0) times.push(performance.now() - start);
  assert(result instanceof Float64Array && result.length === expected.length);
  if (!held) { held = result; copy = result.slice(); }
  else assert.notEqual(result.buffer, held.buffer);
  for (let j = 0; j < result.length; j++) error = Math.max(error, Math.abs(result[j] - expected[j]));
}
assert.deepEqual(held, copy);
assert.deepEqual(cases, [fixture(0), fixture(1)]);
assert(error < 1e-9);
times.sort((a,b) => a-b);
console.log(JSON.stringify({ peer, task: 'forecast', node: process.version, rows, rounds, memory: global.gc ? memory : undefined,
  median: times[rounds / 2 - 1], p95: times[Math.ceil(rounds * .95) - 1], peak: process.resourceUsage().maxRSS / 1024, errors: [error], pass: true }));
