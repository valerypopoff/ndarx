/** Local, exploratory timing only. No release evidence or performance claims. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, freemem, release } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';
import { createWorkflowAdapters } from './workflow-adapters.mjs';
import { verifyWorkflowOutput } from './workflow-cases.mjs';
import { summarizeWarmStability } from './workflow-diagnostics.mjs';
import { boundaries, preflight, prepareProjection, projectionFixture } from './transfer-study.mjs';

const file = fileURLToPath(import.meta.url);
const design = { rows: 100_000, blocks: 6, warmups: 12, rounds: 6, calls: 16 };
const threads = Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map(key => [key, '1']));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sources = () => Object.fromEntries(['transfer-timing.mjs', 'transfer-study.mjs', 'workflow-adapters.mjs',
  'workflow-diagnostics.mjs', 'workflow-cases.mjs', 'environment.mjs', 'local-diagnostic-runtime.mjs',
  '../examples/preprocess-contract.mjs', 'package-lock.json', '../docs/node-array-study.md']
  .map(name => [name, hash(readFileSync(new URL(name, import.meta.url)))]));

export function schedule(phase) {
  assert(['control', 'pilot'].includes(phase));
  // Williams design for six cells, balancing position and first-order carryover.
  return Array.from({ length: design.blocks }, (_, block) => [0, 1, 5, 2, 4, 3].map((offset, position) => {
    const cell = (block + offset) % 6;
    const arm = cell < 3 ? 'A' : 'B';
    return { phase, block, position, arm, boundary: boundaries[cell % 3],
      id: phase === 'pilot' && arm === 'B' ? 'numpy-ts' : 'ndarx-stable' };
  })).flat();
}

// One block contributes one paired log contrast, regardless of inner iteration count.
export function planBlocks(sd) {
  assert(Number.isFinite(sd) && sd >= 0);
  const required = (2.201 * sd / Math.log(1.05)) ** 2;
  return Math.max(12, Math.ceil(required / 6) * 6);
}

export function analyze(phase, records) {
  const order = schedule(phase);
  assert.equal(records.length, order.length);
  records.forEach(({ task }, index) => assert.deepEqual(task, order[index]));
  const cells = {};
  for (const arm of ['A', 'B']) for (const boundary of boundaries) {
    const group = records.filter(r => r.task.arm === arm && r.task.boundary === boundary);
    const processes = group.map(({ pid }, processIndex) => ({ pid, processIndex }));
    const rounds = group.flatMap(({ pid, samples }, processIndex) => {
      assert.equal(samples.length, design.rounds);
      return samples.map((calls, index) => {
        assert.equal(calls.length, design.calls);
        assert(calls.every(ns => Number.isSafeInteger(ns) && ns > 0));
        return { processIndex, processPid: pid, round: index + 1,
          millisecondsPerCall: calls.reduce((a, b) => a + b, 0) / calls.length / 1e6 };
      });
    });
    cells[arm + '/' + boundary] = summarizeWarmStability({ status: 'pass', processes, rounds },
      { processes: design.blocks, rounds: design.rounds });
  }
  const ratios = Array.from({ length: design.blocks }, (_, i) => {
    const row = {};
    for (const boundary of boundaries) {
      const latency = arm => cells[arm + '/' + boundary].perProcess[i].medianMs;
      row[boundary] = latency('B') / latency('A');
    }
    return { ...row, contrast: row.complete / row.resident };
  });
  const stable = Object.values(cells).every(cell => cell.status === 'stable');
  const matched = phase !== 'control' || ratios.every(row =>
    Object.values(row).every(value => Math.max(value, 1 / value) <= 1.10));
  const status = stable && matched ? 'stable' : 'inconclusive';
  let planning = null;
  if (phase === 'pilot' && status === 'stable') {
    const logs = ratios.map(r => Math.log(r.contrast));
    const average = logs.reduce((a, b) => a + b, 0) / logs.length;
    const sd = Math.sqrt(logs.reduce((s, x) => s + (x - average) ** 2, 0) / (logs.length - 1));
    planning = { logContrastSD: sd, independentBlocks: planBlocks(sd), doubleSD: planBlocks(2 * sd) };
  }
  return { phase, status, cells, ratios, matched, planning };
}

async function child({ task, root, source }) {
  assert.deepEqual(sources(), source);
  const [adapter] = await createWorkflowAdapters({ include: [task.id], packageRoot: root });
  const fixture = projectionFixture(design.rows);
  const ops = adapter.projectionOps;
  const runner = prepareProjection(ops, fixture, task.boundary);
  let digest;
  const requestBytes = Buffer.from(fixture.inputs.samples.buffer);
  const invoke = () => {
    const request = fixture.inputs.samples.slice();
    const start = process.hrtime.bigint();
    const output = runner.run(request);
    const elapsed = Number(process.hrtime.bigint() - start);
    const complete = task.boundary === 'complete';
    try {
      assert(Buffer.from(request.buffer).equals(requestBytes), 'request changed');
      if (!complete) {
        assert.deepEqual(output.shape, fixture.expected.shape);
        assert.equal(output.dtype, 'float64');
      }
      const values = complete ? output : ops.export(output);
      assert(values instanceof Float64Array && values.buffer instanceof ArrayBuffer
        && values.byteLength === values.buffer.byteLength && values.buffer !== request.buffer);
      const checked = verifyWorkflowOutput(fixture, values);
      digest ??= checked.sha256;
      assert.equal(checked.sha256, digest);
      return elapsed;
    } finally {
      if (!complete) ops.release(output);
    }
  };
  try {
    const warmups = Array.from({ length: design.warmups }, invoke);
    const samples = Array.from({ length: design.rounds }, () => Array.from({ length: design.calls }, invoke));
    assert.deepEqual(sources(), source);
    return { task, pid: process.pid, provenance: adapter.provenance, inputHash: fixture.inputHash,
      oracleHash: fixture.expectedHash, digest, warmups, samples, maxRSSKiB: process.resourceUsage().maxRSS };
  } finally {
    runner.dispose();
  }
}

function cpuTotals() {
  return cpus().reduce(({ idle, total }, { times }) => ({
    idle: idle + times.idle, total: total + times.user + times.nice + times.sys + times.idle,
  }), { idle: 0, total: 0 });
}

async function idleWindow() {
  const readings = [];
  let previous = cpuTotals();
  for (let i = 0; i < 3; i++) {
    await delay(5000);
    const current = cpuTotals();
    const busy = 100 * (1 - (current.idle - previous.idle) / (current.total - previous.total));
    assert(Number.isFinite(busy) && busy >= 0 && busy <= 100);
    readings.push(busy);
    previous = current;
  }
  return readings;
}

async function campaign(root, directory) {
  mkdirSync(directory);
  const path = name => join(directory, name);
  const save = (name, data) => writeFileSync(path(name), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
  const source = sources();
  const report = { started: new Date().toISOString(), claimEligible: false, design, source, threads,
    cpu: cpus()[0].model, logicalCPUs: cpus().length, os: release(), freeBytes: freemem(), phases: [] };
  try {
    assert(!process.env.NODE_OPTIONS && !process.env.NDARX_FORCE_WASM, 'unset NODE_OPTIONS and NDARX_FORCE_WASM');
    Object.assign(process.env, threads);
    const baseline = await preflight(root);
    save('preflight.json', baseline);
    const primary = baseline.cases.find(c => c.rows === design.rows);
    for (const phase of ['control', 'pilot']) {
      const idle = await idleWindow();
      const order = schedule(phase);
      save(phase + '-plan.json', { ...report, idle, order });
      console.error(phase, 'busy percentages', idle);
      if (!idle.every(value => value < 40)) {
        report.status = 'host-busy';
        break;
      }
      const records = [];
      for (const task of order) {
        const started = new Date().toISOString();
        const run = spawnSync(process.execPath, [file, '--child'], {
          input: JSON.stringify({ task, root, source }), encoding: 'utf8', timeout: 120_000, windowsHide: true,
        });
        assert.equal(run.status, 0, String(run.error || run.stderr || run.signal));
        const record = JSON.parse(run.stdout);
        assert.deepEqual(record.task, task);
        assert.equal(record.pid, run.pid);
        assert.deepEqual(record.provenance, baseline.peers.find(p => p.id === task.id));
        assert.equal(record.inputHash, primary.inputHash);
        assert.equal(record.oracleHash, primary.oracleHash);
        assert.equal(record.digest, primary.implementations.find(i => i.id === task.id)
          .checks.find(c => c.boundary === task.boundary).sha256);
        appendFileSync(path(phase + '.jsonl'), JSON.stringify({ ...record, started }) + '\n');
        records.push(record);
        if (records.length % 6 === 0) console.error(phase, records.length, '/', order.length);
      }
      assert.deepEqual(source, sources());
      const result = analyze(phase, records);
      report.phases.push(result);
      report.status = result.status;
      if (result.status !== 'stable') break;
    }
  } catch (error) {
    report.status = 'invalid';
    report.error = error.stack;
    throw error;
  } finally {
    save('report.json', { ...report, finished: new Date().toISOString() });
    console.error(report.status, directory);
  }
}

if (resolve(process.argv[1] ?? '') === file) {
  if (process.argv[2] === '--child') {
    console.log(JSON.stringify(await child(JSON.parse(readFileSync(0, 'utf8')))));
  } else {
    const [flag, root, output, directory, ...extra] = process.argv.slice(2);
    assert(flag === '--local-package-root' && root && output === '--output' && directory && !extra.length,
      'expected --local-package-root <installed ndarx> --output <fresh directory>');
    await campaign(resolve(root), resolve(directory));
  }
}
