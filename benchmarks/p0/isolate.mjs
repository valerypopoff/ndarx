/** Mechanism probes only. Reusing a result or skipping readback changes the contract. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { setImmediate as turn } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { createWorkflowFixture, selectWorkflowCases, verifyWorkflowOutput } from '../workflow-cases.mjs';
import { monitor } from './monitor.mjs';
import { resources } from './resources.mjs';

const modes = ['sum', 'sum-loaded', 'reuse', 'allocate', 'native', 'readback', 'export'];
async function probe(mode) {
  assert(modes.includes(mode));
  assert.equal(availableParallelism(), 1, 'pin this probe to one logical CPU');
  const require = createRequire(import.meta.url);
  const lib = require('../..');
  assert.equal(lib.tier, 'native');
  const binary = Object.keys(require.cache).filter(f => f.endsWith('.node'));
  assert.equal(binary.length, 1);
  const sha = x => createHash('sha256').update(x).digest('hex');
  const sum = mode.startsWith('sum');
  const fixture = createWorkflowFixture(selectWorkflowCases({ caseIds: [sum ? 'sum-1m' : 'add-1m'] })[0]);
  const { left, right, source } = fixture.inputs;
  const fingerprint = () => Object.values(fixture.inputs).map(sha);
  const original = fingerprint();
  const load = x => lib.fromFloat64Array(x, [x.length]);
  const a = load(source ?? left), b = sum ? null : load(right);
  const product = sum ? null : lib.add(a, b);
  const buffer = sum ? null : new Float64Array(left.length);
  function jsAdd(out) {
    for (let i = 0; i < left.length; i++) out[i] = left[i] + right[i];
    return out;
  }
  const run = sum ? () => Float64Array.of(lib.sum(a)) : ({
    reuse: () => jsAdd(buffer),
    allocate: () => jsAdd(new Float64Array(left.length)),
    native: () => lib.add(a, b),
    readback: () => lib.toTypedArray(lib.add(a, b)),
    export: () => lib.toTypedArray(product),
  })[mode];
  const loadWorker = mode === 'sum-loaded' ? new Worker(`
    const { parentPort } = require('node:worker_threads');
    const deadline = performance.now() + 45000;
    parentPort.postMessage('ready');
    while (performance.now() < deadline) { /* deliberately compete for the pinned CPU */ }
  `, { eval: true }) : null;
  try {
    if (loadWorker) await new Promise((resolve, reject) => loadWorker.once('message', resolve).once('error', reject));
    const slots = [];
    for (let i = 0; i < 7; i++) {
      let result, elapsed, count = 0;
      const finish = monitor();
      const thread = process.threadCpuUsage();
      const begin = performance.now();
      do {
        result = run();
        count++;
        await turn();
        elapsed = performance.now() - begin;
      } while (elapsed < 400);
      const { user, system } = process.threadCpuUsage(thread);
      const profile = await finish(begin, elapsed);
      verifyWorkflowOutput(fixture, mode === 'native' ? lib.toTypedArray(result) : result, mode);
      assert.deepEqual(fingerprint(), original);
      slots.push({ elapsed, count, threadMs: (user + system) / 1000, profile });
    }
    return { mode, binary: sha(readFileSync(binary[0])), warmup: slots.shift(), slots };
  } finally {
    await loadWorker?.terminate();
  }
}

if (process.argv[2] === '--child') {
  process.stdout.write(JSON.stringify(await probe(process.argv[3])));
} else {
  assert(process.argv[2], 'supply a fresh JSON output path');
  assert.equal(availableParallelism(), 1, 'pin this probe to one logical CPU');
  const runs = [];
  for (const mode of [...modes, ...modes.toReversed()]) {
    const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--child', mode],
      { encoding: 'utf8', timeout: 45000, env: { ...process.env, RAYON_NUM_THREADS: '1' } });
    assert.equal(child.status, 0, child.stderr || String(child.error));
    const result = JSON.parse(child.stdout);
    assert.equal(result.binary, runs[0]?.binary ?? result.binary);
    runs.push(result);
    const { slots } = result;
    const sum = key => slots.reduce((n, s) => n + s[key], 0);
    const { gcCount, gcShare } = resources(slots);
    console.log(mode, 'wall ms/call, main CPU ms/call, GC count, GC %',
      (sum('elapsed') / sum('count')).toFixed(4), (sum('threadMs') / sum('count')).toFixed(4),
      gcCount, (gcShare * 100).toFixed(2));
  }
  writeFileSync(process.argv[2], JSON.stringify({ node: process.version, runs }, null, 2), { flag: 'wx' });
}
