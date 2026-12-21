import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, release } from 'node:os';
import { fileURLToPath } from 'node:url';

const native = 'ndarx-stable';
const general = ['typedarray', 'numpy-ts', 'pyodide-numpy'];
const schedule = {
  'sum-1m': [...general, 'stdlib'],
  'matmul-256': [...general, 'ml-matrix', 'ndarray'],
  'conditioned-preprocess-inline-100k': general,
  'add-1m': general,
};
const indexedCheck = { 'sum-1m': ['typedarray-indexed'] };

export function inventory(suite = 'standard') {
  if (suite === 'addition') return { 'add-1m': ['typedarray'] };
  if (suite === 'controls') return Object.fromEntries(Object.keys(schedule).map(id => [id, []]));
  assert(['standard', 'indexed'].includes(suite));
  return suite === 'indexed' ? indexedCheck : schedule;
}

export function summarize(blocks, latency) {
  assert.equal(blocks.length, 16);
  const ratios = blocks.map((slots, i) => {
    assert.equal(slots.map(s => s.side).join(''), i % 2 ? '1001' : '0110');
    const times = [0, 0];
    for (const { side, count, elapsed, samples } of slots) {
      assert([0, 1].includes(side) && Number.isSafeInteger(count) && count > 0 && Number.isFinite(elapsed) && elapsed >= 60);
      let ms = elapsed / count;
      if (latency) {
        assert(samples.length === count && count >= 7 && samples.every(x => x > 0 && Number.isFinite(x)));
        const sorted = samples.toSorted((a, b) => a - b);
        ms = (sorted[Math.floor((count - 1) / 2)] + sorted[Math.floor(count / 2)]) / 2;
      }
      times[side] += Math.log(ms) / 2;
    }
    return Math.exp(times[1] - times[0]);
  }).sort((a, b) => a - b);
  return { low: ratios[latency ? 3 : 2], median: (ratios[7] + ratios[8]) / 2, high: ratios[latency ? 12 : 13] };
}

export function verdict(trials, control, latency) {
  assert.equal(trials.length, 2);
  const summaries = trials.map(t => summarize(t.blocks, latency));
  const low = Math.min(...summaries.map(s => s.low));
  const high = Math.max(...summaries.map(s => s.high));
  if (control) return low >= 0.9 && high <= 1.1 ? 'pass' : 'blocked';
  return low > 1.1 ? 'ndarx faster' : high < 0.9 ? 'peer faster' : 'inconclusive';
}

function receive(child) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => fail('timeout'), 60000);
    function cleanup() {
      clearTimeout(timer);
      child.off('exit', fail).off('error', fail).off('message', done);
    }
    function fail(reason) { cleanup(); reject(new Error('benchmark child failed: ' + reason)); }
    function done(message) { cleanup(); resolve(message); }
    child.once('exit', fail).once('error', fail).once('message', done);
  });
}

async function trial(id, peer, reverse, latency, sustained, policy) {
  const children = [], metadata = [], blocks = [], warmup = [];
  async function slot(side, ms) {
    const result = receive(children[side]);
    children[side].send({ ms, latency, sustained });
    return { side, ...await result };
  }
  try {
    for (const side of reverse ? [1, 0] : [0, 1]) {
      const child = fork(new URL('./child.mjs', import.meta.url), [id, side ? peer : native, policy],
        { env: { ...process.env, RAYON_NUM_THREADS: '1', OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' } });
      children[side] = child;
      metadata[side] = await receive(child);
    }
    for (const key of ['input', 'expected']) assert.equal(metadata[0][key], metadata[1][key]);
    if (peer === native) assert.equal(metadata[0].binary, metadata[1].binary);
    for (const side of [0, 1, 1, 0]) warmup.push(await slot(side, sustained ? 300 : 150));
    for (let i = 0; i < 16; i++) {
      const block = [];
      for (const side of i % 2 ? [1, 0, 0, 1] : [0, 1, 1, 0]) block.push(await slot(side, sustained ? 300 : 60));
      blocks.push(block);
    }
    return { metadata, warmup, blocks, summary: summarize(blocks, latency) };
  } finally {
    for (const child of children) if (child?.connected) child.disconnect();
  }
}

async function main() {
  const dir = process.argv[2];
  const metric = process.argv[3];
  const suite = process.argv[4] ?? 'standard';
  const cases = inventory(suite);
  assert(['latency', 'throughput', 'sustained'].includes(metric));
  const sustained = metric === 'sustained';
  const policy = process.argv[5] ?? 'default';
  assert(policy === 'default' || (policy === 'pinned' && sustained && process.platform === 'win32'));
  const latency = metric === 'latency';
  assert(dir, 'supply a new output directory');
  mkdirSync(dir);
  const files = ['run.mjs', 'child.mjs', 'monitor.mjs', 'package-lock.json', '../workflow-adapters.mjs',
    '../workflow-cases.mjs', '../pyodide-runtime.mjs', '../pyodide-workflow.py', '../../examples/condition-columns.mjs',
    '../../examples/preprocess-contract.mjs', 'package.json', '../../dist/index.js'];
  const hashes = () => files.map(f => createHash('sha256').update(readFileSync(new URL(f, import.meta.url))).digest('hex'));
  const host = { node: process.version, os: process.platform, release: release(), cpu: cpus()[0].model,
    date: new Date(), suite, policy, files, hashes: hashes() };
  let binary;
  for (const [id, peers] of Object.entries(cases)) {
    for (const peer of [native, ...peers]) {
      const trials = [];
      for (const reverse of [false, true]) {
        const result = await trial(id, peer, reverse, latency, sustained, policy);
        binary ??= result.metadata[0].binary;
        assert.equal(result.metadata[0].binary, binary);
        assert.deepEqual(hashes(), host.hashes);
        trials.push(result);
        console.log(id, peer, JSON.stringify(result.summary));
      }
      const status = verdict(trials, peer === native, latency);
      writeFileSync(dir + '/' + id + '-' + peer + '.json', JSON.stringify({ host, metric, id, peer, trials, status }, null, 2));
      console.log(status);
      if (status === 'blocked') break;
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
