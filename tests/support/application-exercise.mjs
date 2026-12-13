// A fresh process per bounded row. Import clients only from its installed cwd.
// The parent grades the returned values. No reference or holdout is installed.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate as turn } from 'node:timers/promises';
import { profile } from './application-cases.mjs';

const [, , task, dtype, tier, input] = process.argv;
const data = JSON.parse(readFileSync(input, 'utf8'));
const local = name => pathToFileURL(resolve(name));
const started = performance.now();
const iterations = [];
let peakRss = 0;
function sample() {
  const rss = process.memoryUsage.rss();
  peakRss = Math.max(peakRss, rss);
  return rss;
}
async function repeat(job) {
  for (let i = 0; i < profile.repeats; i++) {
    const start = performance.now();
    const result = await job();
    if (task === 'T') {
      for (const r of Object.values(result)) peakRss = Math.max(peakRss, r.mainThread.maximumSampledRss);
    }
    if (task === 'F') {
      for (const r of Object.values(result)) peakRss = Math.max(peakRss, r.runs[0].rss);
    }
    await turn();
    iterations.push({ result, elapsedMs: performance.now() - start, rss: sample() });
  }
}

async function telemetry() {
  const { runBoundedWorker } = await import(local('run-worker.mjs'));
  for (const [name, csv] of Object.entries(data)) writeFileSync(dtype + '-' + name + '.csv', csv, { flag: 'wx' });
  const analyze = name => runBoundedWorker(local('analyze.mjs'), {
    argv: [dtype + '-' + name + '.csv', '1', tier, '--dtype', dtype], timeoutMs: profile.deadlineMs,
  });
  await assert.rejects(analyze('constant'), /nonzero variation/);
  await assert.rejects(analyze('malformed'), /row 0 width/);
  await repeat(async () => ({ small: await analyze('small'), series: await analyze('series') }));
  return ['constant', 'malformed', 'recovered'];
}

async function batch() {
  const { BatchClient } = await import(local('batch-preprocessing/client.mjs'));
  const { generateRequest } = await import(local('batch-preprocessing/contract.mjs'));
  const client = new BatchClient({ expectedTier: tier });
  const Type = dtype === 'float32' ? Float32Array : Float64Array;
  const small = { ...data.small, dtype, mode: 'full',
    values: Type.from(data.small.values), weights: Type.from(data.small.weights) };
  const { rows, features, outputs } = data.series;
  const series = generateRequest(rows, features, outputs, 'full', dtype);
  try {
    const controller = new AbortController();
    const active = client.submit(small);
    const cancelled = assert.rejects(client.submit(series, { signal: controller.signal }), { name: 'AbortError' });
    const pressure = assert.rejects(client.submit(series), /queue is full/);
    controller.abort();
    await Promise.all([active, cancelled, pressure]);
    await assert.rejects(client.submit({ ...small, values: new Type(small.values.length) }), /nonzero finite/);
    await repeat(async () => {
      const results = [];
      for (const req of [small, series]) {
        for (const mode of ['full', 'summary']) {
          const reply = await client.submit({ ...req, mode });
          for (const name of mode === 'full' ? ['values'] : ['mean', 'std', 'min', 'max']) {
            assert.ok(reply[name] instanceof Type);
            reply[name] = Array.from(reply[name]);
          }
          results.push(reply);
        }
      }
      return results;
    });
    assert.equal(client.status.generation, 1);
  } finally {
    await client.close();
  }
  return ['queue-full', 'queued-abort', 'invalid-job', 'recovered'];
}

async function financial() {
  const { analyzePrices } = await import(local('financial-time-series/rolling.mjs'));
  for (const [name, value] of Object.entries(data)) {
    writeFileSync('F-' + name + '.csv', value.csv ?? value, { flag: 'wx' });
  }
  const analyze = (name, window) => analyzePrices('F-' + name + '.csv', window, { expectedTier: tier });
  await assert.rejects(analyze('gap', 2), /missing calendar date/);
  await assert.rejects(analyze('zero', 2), /finite and positive/);
  await repeat(async () => {
    const answers = {};
    for (const name of ['small', 'series', 'near']) answers[name] = await analyze(name, data[name].window);
    return answers;
  });
  return ['missing-date', 'zero-price', 'recovered'];
}

sample();
const timer = setInterval(sample, 20);
try {
  const controls = await ({ T: telemetry, B: batch, F: financial })[task]();
  sample();
  console.log(JSON.stringify({ task, dtype, tier, node: process.version, explicitGc: typeof global.gc === 'function',
    iterations, controls, peakRss, elapsedMs: performance.now() - started }));
} finally {
  clearInterval(timer);
}
