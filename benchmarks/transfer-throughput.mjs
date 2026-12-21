/** Exploratory scheduling pilot. One fresh process per policy and block. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, freemem, release } from 'node:os';
import { join, resolve } from 'node:path';
import { setImmediate as turn, setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';
import { createWorkflowAdapters, readLocalWorkflowContext } from './workflow-adapters.mjs';
import { verifyWorkflowOutput } from './workflow-cases.mjs';
import { summarizeWarmStability } from './workflow-diagnostics.mjs';
import { policies, runSchedule } from './transfer-lifetime.mjs';
import { checkBoundary, prepareProjection, projectionFixture } from './transfer-study.mjs';

const file = fileURLToPath(import.meta.url);
const threads = Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map(key => [key, '1']));
const design = { rows: 100_000, boundary: 'complete', warmups: 12, rounds: 3, requests: 36 };
const sources = () => Object.fromEntries(['transfer-throughput.mjs', 'transfer-lifetime.mjs',
  'transfer-study.mjs', 'workflow-cases.mjs', 'workflow-adapters.mjs', 'environment.mjs',
  'workflow-diagnostics.mjs', 'local-diagnostic-runtime.mjs', '../examples/preprocess-contract.mjs',
  '../docs/transfer-throughput.md'].map(name =>
  [name, createHash('sha256').update(readFileSync(new URL(name, import.meta.url))).digest('hex')]));

export function order(phase) {
  assert(['preflight', 'control', 'pilot'].includes(phase));
  if (phase === 'preflight') return policies.map((policy, position) => ({ phase, block: 0, position, policy }));
  // Williams squares. Odd treatment counts need their mirror as well.
  const control = phase === 'control';
  const sequence = control ? [0, 1, 3, 2] : [0, 1, 4, 2, 3];
  return Array.from({ length: control ? 4 : 10 }, (_, block) => {
    const offsets = block < sequence.length ? sequence : sequence.toReversed();
    return offsets.map((offset, position) => {
      const i = (block + offset) % sequence.length;
      const policy = control ? ['burst', 'turn-12'][i % 2] : policies[i];
      return { phase, block, position, policy, arm: control && i >= 2 ? 'B' : 'A' };
    });
  }).flat();
}

export function qualified(window) {
  return window.length === 3 && window.every(({ busy, elapsed, coverage }) =>
    Number.isFinite(busy) && busy >= 0 && busy < 15 && elapsed >= 4950 && elapsed < 5500
    && Math.abs(coverage - 1) < 0.05);
}

const cpuTotals = () => cpus().reduce(([total, busy], { times: t }) =>
  [total + t.user + t.nice + t.sys + t.idle, busy + t.user + t.nice + t.sys], [0, 0]);

async function quiet(path, limit) {
  let [total, busy] = cpuTotals();
  let last = performance.now();
  const window = [];
  for (let i = 0; i < limit; i++) {
    await sleep(5000);
    const [t, b] = cpuTotals();
    const now = performance.now(), elapsed = now - last;
    const record = { at: new Date(), elapsed, busy: 100 * (b - busy) / (t - total),
      coverage: (t - total) / cpus().length / elapsed };
    appendFileSync(path, JSON.stringify(record) + '\n');
    window.push(record);
    if (window.length > 3) window.shift();
    if (qualified(window)) return true;
    [total, busy, last] = [t, b, now];
  }
  return false;
}

const median = values => {
  const sorted = values.toSorted((a, b) => a - b);
  return (sorted[Math.floor((values.length - 1) / 2)] + sorted[Math.floor(values.length / 2)]) / 2;
};

export function analyze(phase, rows) {
  assert(phase !== 'preflight');
  assert.deepEqual(rows.map(r => r.task), order(phase));
  const groups = new Map();
  for (const row of rows) {
    const key = row.task.policy + '/' + row.task.arm;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const cells = {};
  for (const [key, group] of groups) {
    const processes = group.map(({ pid }, processIndex) => ({ pid, processIndex }));
    const rounds = group.flatMap(({ pid, durationsNs, wallNs, peakBytes }, processIndex) => {
      assert.equal(durationsNs.length, design.rounds * design.requests);
      assert(durationsNs.every(n => Number.isSafeInteger(n) && n > 0));
      assert(Number.isSafeInteger(wallNs) && wallNs >= durationsNs.reduce((a, b) => a + b, 0));
      assert(Number.isSafeInteger(peakBytes) && peakBytes > 0);
      return Array.from({ length: design.rounds }, (_, i) => {
        const batch = durationsNs.slice(i * design.requests, (i + 1) * design.requests);
        return { processIndex, processPid: pid, round: i + 1,
          millisecondsPerCall: batch.reduce((a, b) => a + b, 0) / design.requests / 1e6 };
      });
    });
    const stability = summarizeWarmStability({ status: 'pass', processes, rounds },
      { processes: group.length, rounds: design.rounds });
    cells[key] = { ...stability, peakBytes: group.map(r => r.peakBytes),
      checkedWallNs: group.map(r => r.wallNs) };
  }
  const paired = [];
  const time = (cell, block) => cells[cell].perProcess[block].medianMs;
  if (phase === 'control') {
    for (let block = 0; block < 4; block++) {
      const burst = time('burst/B', block) / time('burst/A', block);
      const yielded = time('turn-12/B', block) / time('turn-12/A', block);
      paired.push({ burst, yielded, contrast: yielded / burst });
    }
  }
  const stable = Object.values(cells).every(c => c.status === 'stable')
    && paired.every(pair => Object.values(pair).every(r => Math.max(r, 1 / r) <= 1.10));
  const comparisons = [];
  if (stable && phase === 'pilot') {
    for (const policy of policies) {
      const key = policy + '/A';
      const pairs = cells[key].perProcess.map(({ medianMs }, i) => ({
        requestsPerSecond: 1000 / medianMs,
        throughputVsBurst: time('burst/A', i) / medianMs,
        peakVsBurst: cells[key].peakBytes[i] / cells['burst/A'].peakBytes[i],
      }));
      comparisons.push({ policy, pairs, medianThroughputRatio: median(pairs.map(p => p.throughputVsBurst)),
        medianPeakRatio: median(pairs.map(p => p.peakVsBurst)) });
    }
  }
  return { phase, status: stable ? 'stable' : 'inconclusive', cells, paired, comparisons };
}

async function native(root) {
  const [adapter] = await createWorkflowAdapters({ include: ['ndarx-stable'], packageRoot: root });
  assert.equal(adapter.provenance.runtime.tier, 'native');
  return adapter;
}

async function child({ task, plan }) {
  assert.deepEqual(sources(), plan.sources);
  const adapter = await native(plan.provenance.root);
  assert.deepEqual(adapter.provenance, plan.provenance);
  const fixture = projectionFixture(design.rows);
  assert.equal(fixture.inputHash, plan.inputHash);
  assert.equal(fixture.expectedHash, plan.oracleHash);
  const runner = prepareProjection(adapter.projectionOps, fixture, design.boundary);
  const original = Buffer.from(fixture.inputs.samples.buffer);
  const timed = task.phase !== 'preflight';
  const durationsNs = [], memory = [];
  let request, result, start, count = 0;
  const begin = () => {
    request = fixture.inputs.samples.slice();
    if (timed) start = process.hrtime.bigint();
    result = runner.run(request);
  };
  const finish = () => {
    if (timed) durationsNs.push(Number(process.hrtime.bigint() - start));
    assert(result instanceof Float64Array && result.buffer instanceof ArrayBuffer
      && result.byteLength === result.buffer.byteLength && result.buffer !== request.buffer);
    assert(Buffer.from(request.buffer).equals(original), 'request mutated');
    assert.equal(verifyWorkflowOutput(fixture, result).sha256, plan.digest);
    count++;
    request = result = null;
  };
  const sample = call => memory.push({ call, rssBytes: process.memoryUsage.rss(),
    peakBytes: process.resourceUsage().maxRSS * 1024 });
  try {
    for (let i = 0; i < design.warmups; i++) { begin(); finish(); }
    durationsNs.length = 0;
    for (let i = 0; i < 3; i++) await turn();
    sample(0);
    const wallStart = timed ? process.hrtime.bigint() : null;
    const markerRan = await runSchedule(task.policy, begin, sample, finish);
    const wallNs = timed ? Number(process.hrtime.bigint() - wallStart) : null;
    const peakBytes = memory.at(-1).peakBytes;
    assert.equal(count, design.warmups + design.rounds * design.requests);
    assert.deepEqual(sources(), plan.sources);
    return { task, pid: process.pid, markerRan, count, memory, peakBytes, wallNs, durationsNs };
  } finally {
    runner.dispose();
  }
}

async function collect(root, directory, mode) {
  assert(!process.env.NODE_OPTIONS && !process.env.NDARX_FORCE_WASM && !process.execArgv.length);
  mkdirSync(directory);
  const save = (name, value) => writeFileSync(join(directory, name), JSON.stringify(value, null, 2), { flag: 'wx' });
  const report = { claimEligible: false, phases: [], started: new Date() };
  try {
    Object.assign(process.env, threads);
    const context = await readLocalWorkflowContext({ localPackageRoot: root });
    const adapter = await native(root);
    const fixture = projectionFixture(design.rows);
    const { sha256: digest } = checkBoundary(adapter, fixture, design.boundary);
    const phases = mode === 'preflight' ? ['preflight'] : ['control', 'pilot'];
    const plan = { mode, design, sources: sources(), threads, node: process.version, platform: process.platform,
      arch: process.arch, os: release(), cpu: cpus()[0].model, logicalCPUs: cpus().length, freeBytes: freemem(),
      provenance: adapter.provenance, digest, inputHash: fixture.inputHash, oracleHash: fixture.expectedHash,
      order: phases.flatMap(order) };
    save('plan.json', plan);
    for (const phase of phases) {
      if (phase !== 'preflight' && !await quiet(join(directory, phase + '-load.jsonl'), 36)) {
        report.status = 'host-busy';
        break;
      }
      const rows = [];
      for (const task of order(phase)) {
        const started = new Date();
        const [total, busy] = cpuTotals();
        const run = spawnSync(process.execPath, [file, '--child'], { encoding: 'utf8', windowsHide: true,
          timeout: 120_000, input: JSON.stringify({ task, plan }) });
        const [t, b] = cpuTotals();
        const hostBusyPercent = 100 * (b - busy) / (t - total);
        assert(Number.isFinite(hostBusyPercent));
        assert.equal(run.status, 0, String(run.error || run.stderr || run.signal));
        const row = JSON.parse(run.stdout);
        assert.equal(row.pid, run.pid);
        assert.deepEqual(row.task, task);
        assert.equal(row.markerRan, task.policy.startsWith('turn-'));
        assert.equal(row.count, 120);
        assert.equal(row.durationsNs.length, phase === 'preflight' ? 0 : 108);
        appendFileSync(join(directory, phase + '.jsonl'), JSON.stringify({ started, hostBusyPercent, ...row }) + '\n');
        rows.push(row);
      }
      await readLocalWorkflowContext(context);
      assert.deepEqual(sources(), plan.sources);
      const result = phase === 'preflight' ? { phase, status: 'checked' } : analyze(phase, rows);
      report.phases.push(result);
      report.status = result.status;
      if (result.status !== 'stable') break;
    }
  } catch (error) {
    report.status = 'invalid';
    report.error = error.stack;
    throw error;
  } finally {
    save('report.json', { ...report, finished: new Date() });
    console.error(report.status, directory);
  }
}

if (resolve(process.argv[1] ?? '') === file) {
  if (process.argv[2] === '--child') {
    console.log(JSON.stringify(await child(JSON.parse(readFileSync(0, 'utf8')))));
  } else {
    const [mode, flag, root, output, directory, ...extra] = process.argv.slice(2);
    assert(['preflight', 'campaign'].includes(mode) && flag === '--local-package-root'
      && root && output === '--output' && directory && !extra.length,
    'expected preflight|campaign --local-package-root <installed ndarx> --output <fresh directory>');
    await collect(resolve(root), resolve(directory), mode);
  }
}
