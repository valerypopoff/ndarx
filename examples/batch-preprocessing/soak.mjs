import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { BatchClient } from './client.mjs';
import { generateRequest } from './contract.mjs';

const schedule = [[1024, 8, 4, 'summary'], [4096, 16, 8, 'full'],
  [16384, 4, 16, 'summary'], [100000, 8, 8, 'full'], [1000000, 8, 8, 'full']];
const limit = 1024 ** 3, growthLimit = 128 * 1024 ** 2;
const dtype = process.argv[2] ?? 'float64';
const extended = process.argv[3] === '--extended';
assert.ok(process.argv.length <= (extended ? 4 : 3) && ['float32', 'float64'].includes(dtype),
  'Usage: node soak.mjs [float64|float32 [--extended]]');
const windows = extended ? 3 : 1;
assert.equal(typeof global.gc, 'undefined', 'ordinary controls require no exposed GC');
const client = new BatchClient({ expectedTier: 'native' });
const report = { evidenceClass: 'ordinary local engineering; not release or independent adoption',
  node: process.version, dtype, transferBytes: 0, inputBytes: 0, forcedGc: false, schedule, samples: [],
  fullJobs: 0, summaryJobs: 0, fullValueChecks: 0, summaryValueChecks: 0,
  peakRss: process.memoryUsage().rss, heartbeatMaxMs: 0, jobs: [], passed: false };
let lastBeat = performance.now();
const monitor = setInterval(() => {
  const now = performance.now(); report.heartbeatMaxMs = Math.max(report.heartbeatMaxMs, now - lastBeat); lastBeat = now;
  report.peakRss = Math.max(report.peakRss, process.memoryUsage().rss);
  if (report.peakRss >= limit) void client.close();
}, 20);
const deadline = setTimeout(() => void client.close(), 300000);
const started = performance.now();

function expectedPatterns(features, outputs) {
  const q = [-3, -1, 1, 3];
  return Array.from({ length: 4 }, (_, row) => Array.from({ length: outputs }, (_, output) => {
    let value = 0;
    for (let column = 0; column < features; column++) value += q[(row + column) % 4] / Math.sqrt(5)
      * (((column + 1) * (output + 3)) % 7 - 3) / 8;
    return value;
  }));
}

function check(actual, expected) {
  const limit = dtype === 'float32' ? 1e-6 + 1e-5 * Math.abs(expected) : 1e-10 + 1e-10 * Math.abs(expected);
  // Formatting two numbers for each successful check dominates this controller.
  if (!(Number.isFinite(actual) && Math.abs(actual - expected) <= limit)) {
    assert.fail(`${actual} != ${expected}`);
  }
}

function verify(result, config, preparation) {
  const start = performance.now();
  const [rows, features, outputs, mode] = config;
  assert.equal(result.dtype, dtype);
  assert.equal(result.backend.tier, 'native');
  assert.equal(result.explicitGc, false);
  report.backend = result.backend;
  const bytes = dtype === 'float32' ? 4 : 8;
  assert.equal(result.transferBytes, (mode === 'full' ? rows : 4) * outputs * bytes);
  report.transferBytes += result.transferBytes;
  report.inputBytes += (rows + outputs) * features * bytes;
  const patterns = expectedPatterns(features, outputs);
  if (mode === 'full') {
    for (let row = 0; row < rows; row++) for (let k = 0; k < outputs; k++) check(result.values[row * outputs + k], patterns[row % 4][k]);
    report.fullJobs++; report.fullValueChecks += rows * outputs;
  } else {
    for (let k = 0; k < outputs; k++) {
      const values = patterns.map(row => row[k]), mean = values.reduce((a, b) => a + b, 0) / 4;
      check(result.mean[k], mean);
      check(result.std[k], Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / 4));
      check(result.min[k], Math.min(...values)); check(result.max[k], Math.max(...values));
    }
    report.summaryJobs++; report.summaryValueChecks += outputs * 4;
  }
  const verifyMs = performance.now() - start;
  report.jobs.push({ rows, features, outputs, mode, ...result.stages, ...preparation, verifyMs });
}

try {
  for (let block = 0; block < 5 * windows; block++) {
    const pending = [];
    let submitted = 0;
    const enqueue = () => {
      const config = schedule[submitted % 5]; submitted++;
      const start = performance.now();
      const request = generateRequest(...config, dtype);
      const generated = performance.now();
      const promise = client.submit(request);
      const preparation = { generateMs: generated - start, submitMs: performance.now() - generated };
      // Both slots have rejection handlers immediately, including safety aborts.
      pending.push({ config, preparation, outcome: promise.then(result => ({ result }), error => ({ error })) });
    };
    enqueue(); enqueue();
    while (pending.length) {
      const item = pending.shift();
      let outcome = await item.outcome;
      if (outcome.error) throw outcome.error;
      verify(outcome.result, item.config, item.preparation);
      outcome = null;
      item.outcome = null;
      if (submitted < 20) enqueue();
    }
    await turn(); // exactly one fixed post-drain turn; no forced GC or sleeps
    const rss = process.memoryUsage().rss;
    report.peakRss = Math.max(report.peakRss, rss);
    report.samples.push({ completedJobs: (block + 1) * 20, phase: 'afterDrainAndOneTurn', rss });
    assert.equal(client.status.generation, 1);
    assert.ok(report.peakRss < limit, 'sampled RSS must remain below 1 GiB');
  }
  assert.equal(report.fullJobs, 60 * windows); assert.equal(report.summaryJobs, 40 * windows);
  assert.equal(report.fullValueChecks, 176655360 * windows); assert.equal(report.summaryValueChecks, 1600 * windows);
  report.warmGrowth = report.samples[4].rss - report.samples[0].rss;
  if (extended) {
    // Keep the original 20-to-100 measurement and check the entire run as well.
    report.windowGrowth = Array.from({ length: windows }, (_, i) =>
      report.samples[5 * i + 4].rss - report.samples[5 * i].rss);
    report.totalGrowth = report.samples.at(-1).rss - report.samples[0].rss;
    assert.ok(report.windowGrowth.every(bytes => bytes < growthLimit), '100-job window grew by 128 MiB or more');
    assert.ok(report.totalGrowth < growthLimit, 'RSS300 - RSS20 must remain below 128 MiB');
  }
  assert.ok(report.warmGrowth < growthLimit, 'RSS100 - RSS20 must remain below 128 MiB');
  report.passed = true;
} catch (error) {
  report.error = String(error.stack ?? error); process.exitCode = 1;
} finally {
  clearInterval(monitor); clearTimeout(deadline);
  report.workerGeneration = client.status.generation;
  await client.close();
  report.terminationMs = client.status.terminationMs;
  report.elapsedMs = performance.now() - started;
  console.log(JSON.stringify(report));
}
