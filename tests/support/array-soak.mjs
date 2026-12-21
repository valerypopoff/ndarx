import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parentPort } from 'node:worker_threads';
import { runBoundedWorker } from '../../examples/preview-consumer/run-worker.mjs';

const [directory, tier, workloadName, option] = process.argv.slice(2);
assert.ok(process.argv.length === 5 || (process.argv.length === 6 && option === '--long'));
assert.ok(directory && ['native', 'wasm'].includes(tier) && ['signal', 'spectrum', 'regression'].includes(workloadName),
  'usage: node tests/support/array-soak.mjs <installed consumer> native|wasm signal|spectrum|regression');
const task = workloadName === 'spectrum' ? 'signal' : workloadName;
assert.equal(global.gc, undefined);
const root = resolve(directory);
const count = option === '--long' ? 5000 : 1000;
const warmup = 100;
const MiB = 1024 ** 2;

function signalCase({ vibrationMonitor }) {
  const n = 4096;
  const bins = workloadName === 'spectrum' ? n / 2 - 1 : 64;
  const primary = i => (i % 64) * (bins === 64 ? 1 : 32) + 1;
  const secondary = i => primary(i + 32);
  // Integer periods give a closed-form spectrum across the entire bank.
  const frames = Array.from({ length: 64 }, (_, j) => Float64Array.from({ length: n }, (_, i) => {
    const angle = 2 * Math.PI * i / n;
    return 9.81 + 1.5 * Math.cos(primary(j) * angle) + 0.25 * Math.sin(secondary(j) * angle);
  }));
  const flat = new Float64Array(n).fill(9.81);
  let maxError = 0;
  return {
    setup: () => vibrationMonitor(n, n, 1, bins),
    bytes: [0, n * 8, bins * 16],
    reject: plan => assert.throws(() => plan.run(flat), /no AC signal/),
    args: i => [frames[i % 64]],
    check({ bin, hz, amplitudes }, i) {
      assert.equal(bin, primary(i));
      assert.equal(hz, bin);
      assert.equal(amplitudes.length, bins);
      for (let j = 0; j < bins; j++) {
        const expected = j + 1 === primary(i) ? 1.5 : j + 1 === secondary(i) ? 0.25 : 0;
        const error = Math.abs(amplitudes[j] - expected);
        assert.ok(error <= 1e-10 + 1e-10 * expected);
        maxError = Math.max(maxError, error);
      }
      return maxError;
    },
  };
}

function regressionCase({ fitPowerModel }) {
  const n = 100_000;
  const train = Float64Array.from({ length: n }, (_, i) => (i % 1000 - 500) / 8);
  const power = train.map(x => 400 + 12.5 * x);
  const x = new Float64Array(n), y = new Float64Array(n);
  return {
    setup: () => fitPowerModel(train, power),
    bytes: [n * 16, n * 8, n * 8],
    reject(plan) {
      x[n - 1] = Number.MAX_VALUE;
      assert.throws(() => plan.run(x, y), /finite Float64/);
    },
    args(i) {
      for (let j = 0; j < n; j++) {
        x[j] = ((j + i) % 1024 - 512) / 16;
        y[j] = 400 + 12.5 * x[j] + ((j + i) % 2 ? 2 : -2);
      }
      return [x, y];
    },
    check({ predictions, residuals, slope, intercept, rmse }, i) {
      assert.equal(slope, 12.5);
      assert.equal(intercept, 400);
      assert.equal(rmse, 2);
      assert.equal(predictions.length, n);
      assert.equal(residuals.length, n);
      for (let j = 0; j < n; j++) {
        const expected = 400 + 12.5 * (((j + i) % 1024 - 512) / 16);
        if (predictions[j] !== expected || residuals[j] !== ((j + i) % 2 ? 2 : -2)) {
          assert.fail('incorrect prediction or residual at request ' + i + ', row ' + j);
        }
      }
      return 0;
    },
  };
}

if (parentPort) {
  const require = createRequire(resolve(root, 'array-apps', task + '.mjs'));
  const entry = require.resolve('ndarx');
  assert.equal(entry, resolve(root, 'node_modules/ndarx/dist/index.js'));
  const np = require('ndarx');
  assert.equal(np.tier, tier);
  for (const file of ['arrays', task]) {
    const relative = 'array-apps/' + file + '.mjs';
    assert.ok(readFileSync(resolve(root, relative)).equals(
      readFileSync(new URL('../../examples/' + relative, import.meta.url))), 'stale client ' + file);
  }
  const client = await import(pathToFileURL(resolve(root, 'array-apps', task + '.mjs')));
  const workload = task === 'signal' ? signalCase(client) : regressionCase(client);
  const start = performance.now();
  const plan = workload.setup();
  const setupMs = performance.now() - start;
  assert.equal(plan.setup.importBytes, workload.bytes[0]);
  const samples = [];
  let recoveries = 0, maxError = 0;
  for (let i = 0; i < count; i++) {
    const recovery = i % 100 === 50;
    if (recovery) workload.reject(plan);
    const args = workload.args(i);
    const before = performance.now();
    const result = plan.run(...args);
    const ms = performance.now() - before;
    assert.equal(result.copies.importBytes, workload.bytes[1]);
    assert.equal(result.copies.exportBytes, workload.bytes[2]);
    maxError = workload.check(result, i);
    if (recovery) recoveries++;
    await turn();
    const rss = process.memoryUsage.rss();
    samples.push({ ms, rss, recovery });
    if ((i + 1) % (count / 100) === 0) parentPort.postMessage({ type: 'memory-phase',
      sample: { phase: task, completed: i + 1, ...process.memoryUsage() } });
    assert.ok(rss < 1024 * MiB);
  }
  parentPort.postMessage({ type: 'result', report: { task: workloadName, tier, entry, node: process.version,
    flavor: np.wasmTierFlavor, setupMs, bytes: workload.bytes, samples, recoveries, maxError } });
} else {
  try {
    const report = await runBoundedWorker(new URL(import.meta.url), { argv: process.argv.slice(2), timeoutMs: 60000 });
    const { samples } = report;
    assert.equal(samples.length, count);
    assert.equal(report.recoveries, count / 100);
    const times = samples.slice(warmup).map(s => s.ms).sort((a, b) => a - b);
    const peak = process.resourceUsage().maxRSS * 1024;
    const growth = samples.at(-1).rss - samples[warmup - 1].rss;
    const totalGrowth = samples.at(-1).rss - samples[0].rss;
    report.summary = { peak, growth, totalGrowth, medianMs: times[Math.ceil(times.length / 2) - 1],
      p95Ms: times[Math.ceil(times.length * 0.95) - 1] };
    console.log(JSON.stringify(report));
    assert.ok(peak < 1024 * MiB && growth < 128 * MiB && totalGrowth < 128 * MiB, 'RSS limit exceeded');
  } catch (error) {
    if (error.memoryTrace) console.error(JSON.stringify(error.memoryTrace));
    throw error;
  }
}
