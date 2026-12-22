// The ordinary installed Wasm control shares the native three-turn schedule.
// --synchronous removes the turns. --rows fixes the size for all 100 calls.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';
import { parentPort } from 'node:worker_threads';
import { runBoundedWorker } from '../../examples/preview-consumer/run-worker.mjs';
import { analyticComposition, SOAK_ROWS, validateSoak, validateSynchronousSoak } from './native-memory-soak.mjs';

assert.equal(global.gc, undefined);
const synchronous = process.argv[3] === '--synchronous';
const fixedRows = process.argv[4] === '--rows=250000' ? 250_000
  : process.argv[4] === '--rows=1000000' ? 1_000_000 : undefined;
assert.equal(process.argv.length, synchronous ? (fixedRows ? 5 : 4) : 3,
  'supply the installed consumer directory [--synchronous [--rows=250000|--rows=1000000]]');
const phase = synchronous ? 'afterCompute' : 'afterYield';
const consumer = resolve(process.argv[2]);
if (parentPort) {
  const require = createRequire(resolve(consumer, 'package.json'));
  const np = require('ndarx');
  assert.equal(np.tier, 'wasm');
  const samples = [];
  for (const [index, scheduledRows] of SOAK_ROWS.entries()) {
    const rows = fixedRows ?? scheduledRows;
    const start = performance.now();
    const result = analyticComposition(np, rows);
    const elapsedMs = performance.now() - start;
    if (!synchronous) {
      await turn();
      await turn();
      await turn();
    }
    const sample = { phase, batch: index + 1, rows, ...result, elapsedMs, ...process.memoryUsage() };
    samples.push(sample);
    parentPort.postMessage({ type: 'memory-phase', sample });
    assert.ok(sample.rss < 1024 ** 3);
  }
  parentPort.postMessage({ type: 'result', report: {
    node: process.version, entry: require.resolve('ndarx'), flavor: np.wasmTierFlavor, samples,
  } });
} else {
  const argv = [consumer, ...process.argv.slice(3)];
  const report = await runBoundedWorker(new URL(import.meta.url), { argv });
  // The parent timer can miss a short peak between two consecutive imports.
  report.processPeakRss = process.resourceUsage().maxRSS * 1024;
  assert.ok(report.processPeakRss < report.mainThread.maximumAllowedRss, 'soak exceeded peak RSS limit');
  report.acceptance = synchronous ? validateSynchronousSoak(report.samples, fixedRows) : validateSoak(report.samples);
  console.log(JSON.stringify(report));
}
