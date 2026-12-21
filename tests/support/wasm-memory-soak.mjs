// Ordinary installed Wasm control. Share the native schedule, arithmetic
// oracle, three event-loop turns, parent RSS guard and acceptance bounds.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';
import { parentPort } from 'node:worker_threads';
import { runBoundedWorker } from '../../examples/preview-consumer/run-worker.mjs';
import { analyticComposition, SOAK_ROWS, validateSoak } from './native-memory-soak.mjs';

assert.equal(global.gc, undefined);
assert.equal(process.argv.length, 3, 'supply the installed consumer directory');
const consumer = resolve(process.argv[2]);
if (parentPort) {
  const require = createRequire(resolve(consumer, 'package.json'));
  const np = require('ndarx');
  assert.equal(np.tier, 'wasm');
  const samples = [];
  for (const [index, rows] of SOAK_ROWS.entries()) {
    const start = performance.now();
    const result = analyticComposition(np, rows);
    const elapsedMs = performance.now() - start;
    await turn();
    await turn();
    await turn();
    const sample = { phase: 'afterYield', batch: index + 1, rows, ...result, elapsedMs, ...process.memoryUsage() };
    samples.push(sample);
    parentPort.postMessage({ type: 'memory-phase', sample });
    assert.ok(sample.rss < 1024 ** 3);
  }
  parentPort.postMessage({ type: 'result', report: {
    node: process.version, entry: require.resolve('ndarx'), flavor: np.wasmTierFlavor, samples,
  } });
} else {
  const report = await runBoundedWorker(new URL(import.meta.url), { argv: [consumer] });
  report.acceptance = validateSoak(report.samples);
  console.log(JSON.stringify(report));
}
