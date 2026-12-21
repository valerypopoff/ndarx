// Run in a fresh process per task and build. Optional tracing wraps only
// the local CommonJS exports before the example imports its ESM bindings.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate as turn } from 'node:timers/promises';

const [task, build = '.', mode = 'plain'] = process.argv.slice(2);
assert(['fft', 'regression', 'sensors'].includes(task));
assert(['trace', 'plain', 'copy'].includes(mode));
const root = resolve(build);
const np = createRequire(resolve(root, 'package.json'))('ndarx');
const load = file => import(pathToFileURL(resolve(root, 'examples/array-apps', file)));
const operations = ['fromFloat64Array', 'fft', 'subtract', 'multiply', 'add', 'corrcoef', 'std', 'cholesky', 'toTypedArray'];
const publicScope = task === 'sensors' && np.tier === 'wasm' && np.withFloat64Scope;
if (publicScope) operations.push('withFloat64Scope');
const scoped = !publicScope && task === 'sensors' && np.tier === 'wasm'
  ? createRequire(resolve(root, 'package.json'))('ndarx/experimental') : null;
if (scoped?.correlationStatsFloat64) operations.push('correlationStatsFloat64', 'choleskyFloat64');
let costs;
if (mode !== 'plain') {
  for (const name of operations) {
    const owner = np[name] ? np : scoped;
    const fn = owner[name];
    Object.defineProperty(owner, name, { value(...args) {
      if (!costs) return fn(...args);
      const start = performance.now();
      const value = fn(...args);
      costs[name] += performance.now() - start;
      return value;
    } });
  }
}

async function scenario() {
  // Control for the large Wasm vector path, which defers scalar work
  // until readback. Same input, validation and independent export.
  if (mode === 'copy') {
    assert.equal(task, 'regression');
    const x = Float64Array.from({ length: 100000 }, (_, i) => (i % 1000 - 500) / 8);
    return [160, () => np.toTypedArray(np.fromFloat64Array(x, [x.length])), output => {
      assert.notEqual(output.buffer, x.buffer);
      assert.equal(output[99999], x[99999]);
    }];
  }
  if (task === 'fft') {
    const { vibrationMonitor } = await load('signal.mjs');
    const n = 4096;
    const monitor = vibrationMonitor(n, 4 * n, 1, 2047);
    const frames = Array.from({ length: 8 }, (_, j) => Float64Array.from({ length: n }, (_, t) =>
      9.81 + 1.5 * Math.cos(2 * Math.PI * 797 * t / n + j / 8) + 0.25 * Math.sin(2 * Math.PI * 15 * t / n)));
    return [512, j => monitor.run(frames[j % 8]), ({ hz, amplitudes }) => {
      assert.equal(hz, 3188);
      assert(Math.abs(amplitudes[796] - 1.5) < 1e-12 && Math.abs(amplitudes[14] - 0.25) < 1e-12);
    }];
  }
  if (task === 'regression') {
    const { fitPowerModel } = await load('regression.mjs');
    const x = Float64Array.from({ length: 100000 }, (_, i) => (i % 1000 - 500) / 8);
    const y = x.map(v => 400 + 12.5 * v);
    const model = fitPowerModel(x, y);
    const test = y.map((v, i) => v + (i % 2 ? 2 : -2));
    return [160, () => model.run(x, test), ({ predictions, rmse }) => {
      assert.equal(rmse, 2);
      assert.equal(predictions[99999], y[99999]);
    }];
  }
  const { sensorBank, sensorWindow } = await load('calibration.mjs');
  const { fitScreenedDetector, fitDetector } = await load('anomaly.mjs');
  const training = sensorBank(32768, 101);
  const batch = sensorBank(4096, 202);
  const expected = fitDetector(sensorWindow(32768, 101), 2)(sensorWindow(4096, 202));
  return [48, () => fitScreenedDetector(training, 5).score(batch), scores => {
    for (let i = 0; i < scores.length; i++) assert(Math.abs(scores[i] - expected[i]) < 1e-9);
  }];
}

const [count, run, check] = await scenario();
const samples = [];
const base = process.memoryUsage.rss();
for (let j = 0; j < count + 16; j++) {
  if (mode !== 'plain') costs = Object.fromEntries(operations.map(k => [k, 0]));
  const start = performance.now();
  const result = run(j);
  const elapsed = performance.now() - start;
  check(result);
  if (j >= 16) {
    if (costs) costs.other = elapsed - Object.values(costs).reduce((a, b) => a + b, 0);
    samples.push({ elapsed, ...costs });
  }
  await turn();
}
const summary = {};
for (const name of Object.keys(samples[0])) {
  const values = samples.map(s => s[name]).sort((a, b) => a - b);
  if (values.at(-1)) summary[name] = Math.round(values[count / 2] * 1000);
  if (name === 'elapsed') summary.p95 = Math.round(values[Math.ceil(count * 0.95) - 1] * 1000);
}
if (mode !== 'plain') assert(publicScope ? summary.withFloat64Scope : scoped?.correlationStatsFloat64
  ? summary.correlationStatsFloat64 && summary.choleskyFloat64
  : summary.fromFloat64Array && summary.toTypedArray);
console.log(JSON.stringify({ task, build, mode, node: process.version, tier: np.tier, flavor: np.wasmTierFlavor, count, ...summary,
  peakMiB: Math.round(process.resourceUsage().maxRSS / 1024),
  growthMiB: Math.round((process.memoryUsage.rss() - base) / 1048576) }));
