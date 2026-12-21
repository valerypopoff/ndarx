// Compare latency under similar host load. Never attribute process RSS
// to either worker here. Use worker-normalization-recovery.mjs for memory.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BENCHMARK_THREAD_ENV_KEYS } from '../../benchmarks/environment.mjs';

const jobs = 100, warmup = 20;
const [before, after, first, ...extra] = process.argv.slice(2);
assert.ok(before && after && !extra.length && [undefined, 'before', 'after'].includes(first),
  'Usage: node tests/support/paired-summary-latency.mjs <before> <after>');

function digest(...arrays) {
  const hash = createHash('sha256');
  for (const array of arrays) hash.update(array);
  return hash.digest('hex');
}

function summarize(endToEndMs) {
  assert.equal(endToEndMs.length, jobs);
  assert.ok(endToEndMs.every(ms => Number.isFinite(ms) && ms > 0));
  const sorted = endToEndMs.slice(warmup).toSorted((a, b) => a - b);
  const mid = sorted.length / 2;
  const medianMs = (sorted[mid - 1] + sorted[mid]) / 2;
  const p95Ms = sorted[Math.ceil(sorted.length * 0.95) - 1];
  return { endToEndMs, medianMs, p95Ms, spreadMs: p95Ms - medianMs };
}

async function run() {
  assert.equal(global.gc, undefined);
  const load = (dir, name) => import(pathToFileURL(resolve(dir, 'batch-preprocessing', name + '.mjs')));
  const { generateRequest } = await load(before, 'contract');
  const request = generateRequest(250_000, 8, 32, 'summary', 'float64');
  const input = digest(request.values, request.weights);
  const clients = {}, times = { before: [], after: [] };
  const order = first === 'before' ? ['before', 'after'] : ['after', 'before'];
  let output;
  try {
    for (const key of order) {
      const { BatchClient } = await load(key === 'before' ? before : after, 'client');
      clients[key] = new BatchClient({ expectedTier: 'native' });
    }
    for (let i = 0; i < jobs; i++) {
      for (const key of order) {
        const result = await clients[key].submit(request);
        assert.equal(clients[key].status.generation, 1);
        assert.equal(result.explicitGc, false);
        assert.equal(result.stages.projectionColumns, 8);
        const hash = digest(result.mean, result.std, result.min, result.max);
        output ??= hash;
        assert.equal(hash, output);
        times[key].push(result.stages.endToEndMs);
      }
      order.reverse();
    }
    assert.equal(digest(request.values, request.weights), input);
    return { first, input, output, before: summarize(times.before), after: summarize(times.after) };
  } finally {
    await Promise.all(Object.values(clients).map(client => client.close()));
    for (const client of Object.values(clients)) assert.equal(client.status.terminationError, undefined);
  }
}

if (first) {
  console.log(JSON.stringify(await run()));
} else {
  const threads = Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map(key => [key, '1']));
  const env = { ...process.env, ...threads, NDARX_FORCE_WASM: '' };
  const runs = ['before', 'after'].map(key => JSON.parse(execFileSync(process.execPath,
    [fileURLToPath(import.meta.url), before, after, key], { env, encoding: 'utf8', timeout: 180_000 })));
  assert.equal(runs[0].input, runs[1].input);
  assert.equal(runs[0].output, runs[1].output);
  console.log(JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch,
    before, after, jobs, warmup, threads, runs }));
}
