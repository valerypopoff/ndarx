/** Memory-only scheduling experiment. No timing or release claims. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';
import { createWorkflowAdapters, readLocalWorkflowContext } from './workflow-adapters.mjs';
import { verifyWorkflowOutput } from './workflow-cases.mjs';
import { boundaries, checkBoundary, prepareProjection, projectionFixture } from './transfer-study.mjs';

const file = fileURLToPath(import.meta.url);
const calls = 108;
export const policies = Object.freeze(['burst', 'microtask', 'turn-36', 'turn-12', 'turn-1']);
const threads = Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map(key => [key, '1']));
const fingerprint = () => Object.fromEntries(['transfer-lifetime.mjs', 'transfer-study.mjs',
  'workflow-cases.mjs', 'workflow-adapters.mjs', 'environment.mjs', 'local-diagnostic-runtime.mjs',
  '../examples/preprocess-contract.mjs'].map(path =>
  [path, createHash('sha256').update(readFileSync(new URL(path, import.meta.url))).digest('hex')]));

export function lifetimeOrder() {
  const first = policies.flatMap((policy, i) => boundaries.map((_, j) =>
    ({ policy, boundary: boundaries[(i + j) % boundaries.length] })));
  return [...first, ...first.toReversed()];
}

// No implicit await between calls. A pending immediate distinguishes a genuine
// turn from a chain of microtasks. All policies end before the common drain.
export async function runSchedule(policy, invoke, sample, afterStep = null) {
  assert(policies.includes(policy), 'unknown scheduling policy');
  const interval = policy.startsWith('turn-') ? Number(policy.slice(5)) : null;
  let completed = false;
  const marker = setImmediate(() => { completed = true; });
  try {
    for (let i = 1; i <= calls; i++) {
      invoke();
      if (i % 12 === 0 && !afterStep) sample(i);
      // The separate throughput study charges the last scheduled wait too.
      if (i === calls && !afterStep) break;
      if (interval && i % interval === 0) await turn();
      else if (policy === 'microtask') await Promise.resolve();
      if (afterStep) {
        afterStep(i);
        if (i % 12 === 0) sample(i);
      }
    }
    assert.equal(completed, interval !== null, 'unexpected event-loop progress');
    return completed;
  } finally {
    clearImmediate(marker);
  }
}

function snapshot(call) {
  const { rss, heapUsed, external, arrayBuffers } = process.memoryUsage();
  return { call, rss, heapUsed, external, arrayBuffers, peakBytes: process.resourceUsage().maxRSS * 1024 };
}

async function native(root) {
  const [adapter] = await createWorkflowAdapters({ include: ['ndarx-stable'], packageRoot: root });
  assert.equal(adapter.provenance.runtime.tier, 'native');
  return adapter;
}

async function child({ root, task, expected, sources }) {
  assert.deepEqual(fingerprint(), sources);
  const adapter = await native(root);
  const fixture = projectionFixture(100_000);
  const ops = adapter.projectionOps;
  const runner = prepareProjection(ops, fixture, task.boundary);
  const reference = Buffer.from(fixture.inputs.samples.buffer);
  const complete = task.boundary === 'complete';
  function invoke() {
    const request = fixture.inputs.samples.slice();
    const result = runner.run(request);
    try {
      const values = complete ? result : ops.export(result);
      assert(values instanceof Float64Array && values.buffer !== request.buffer
        && values.byteLength === values.buffer.byteLength);
      assert.equal(verifyWorkflowOutput(fixture, values).sha256, expected);
      assert(Buffer.from(request.buffer).equals(reference), 'mutated request');
    } finally {
      if (!complete) ops.release(result);
    }
  }
  const samples = [snapshot(0)];
  let markerRan;
  try {
    markerRan = await runSchedule(task.policy, invoke, call => samples.push(snapshot(call)));
  } finally {
    runner.dispose();
  }
  for (let i = 0; i < 3; i++) await turn();
  const drained = snapshot('drained');
  assert.deepEqual(fingerprint(), sources);
  return { pid: process.pid, task, provenance: adapter.provenance, inputHash: fixture.inputHash,
    digest: expected, markerRan, samples, drained };
}

async function collect(root, directory) {
  assert(!process.env.NODE_OPTIONS && !process.env.NDARX_FORCE_WASM && !process.execArgv.length,
    'use plain Node without runtime overrides');
  mkdirSync(directory);
  const save = (name, value) => writeFileSync(join(directory, name), JSON.stringify(value, null, 2), { flag: 'wx' });
  try {
    Object.assign(process.env, threads);
    const context = await readLocalWorkflowContext({ localPackageRoot: root });
    const adapter = await native(root);
    const fixture = projectionFixture(100_000);
    const checks = boundaries.map(b => checkBoundary(adapter, fixture, b));
    assert.equal(new Set(checks.map(c => c.sha256)).size, 1);
    const expected = checks[0].sha256;
    const order = lifetimeOrder();
    const sources = fingerprint();
    save('plan.json', { purpose: 'untimed-lifetime', claimEligible: false, node: process.version,
      platform: process.platform, arch: process.arch, calls, threads, order, sources,
      provenance: adapter.provenance, inputHash: fixture.inputHash, oracleHash: fixture.expectedHash, checks });
    const results = [];
    for (const task of order) {
      const run = spawnSync(process.execPath, [file, '--child'], { encoding: 'utf8', windowsHide: true,
        input: JSON.stringify({ root, task, expected, sources }), timeout: 120_000 });
      assert.equal(run.status, 0, String(run.error || run.stderr || run.signal));
      const row = JSON.parse(run.stdout);
      assert.deepEqual(row.task, task);
      assert.equal(row.pid, run.pid);
      assert.deepEqual(row.provenance, adapter.provenance);
      assert.equal(row.inputHash, fixture.inputHash);
      assert.equal(row.digest, expected);
      appendFileSync(join(directory, 'processes.jsonl'), JSON.stringify(row) + '\n');
      results.push({ ...task, peakBytes: row.samples.at(-1).peakBytes, drainedBytes: row.drained.rss });
    }
    await readLocalWorkflowContext(context);
    assert.deepEqual(fingerprint(), sources);
    save('summary.json', { claimEligible: false, results });
  } catch (error) {
    save('failed.json', { error: error.stack });
    throw error;
  }
}

if (resolve(process.argv[1] ?? '') === file) {
  if (process.argv[2] === '--child') {
    console.log(JSON.stringify(await child(JSON.parse(readFileSync(0, 'utf8')))));
  } else {
    const [flag, root, output, directory, ...extra] = process.argv.slice(2);
    assert(flag === '--local-package-root' && root && output === '--output' && directory && !extra.length,
      'expected --local-package-root <installed ndarx> --output <fresh directory>');
    await collect(resolve(root), resolve(directory));
  }
}
