// Local comparison of two native batch consumers. Run latency separately
// from the sustained memory schedule and keep every fresh process report.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads';
import { BENCHMARK_THREAD_ENV_KEYS } from '../../benchmarks/environment.mjs';

function hash(...arrays) {
  const digest = createHash('sha256');
  for (const array of arrays) digest.update(array);
  return digest.digest('hex');
}

// The generator repeats four equally frequent rows. Use their exact
// standardized pattern, independent of the worker's column reductions.
function reference({ outputs, weights }) {
  return Array.from({ length: outputs }, (_, j) => {
    const scores = [0, 1, 2, 3].map(row => {
      let sum = 0;
      for (let k = 0; k < 8; k++) {
        sum += [-3, -1, 1, 3][(row + k) % 4] / Math.sqrt(5) * weights[k * outputs + j];
      }
      return sum;
    });
    return [0, Math.sqrt(scores.reduce((sum, x) => sum + x * x, 0) / 4), Math.min(...scores), Math.max(...scores)];
  });
}

const warmupPairs = 3, measuredPairs = 12;
const sustainedPairs = 50, sustainedWarmup = 10, crossoverPairs = 150;
const retentionPairs = 600;
const runChild = promisify(execFile);
async function launch(consumer, { first, mode, narrowRows, concurrent, singleBuild, diagnose, crossover, retention }) {
  assert.equal(global.gc, undefined);
  const app = file => pathToFileURL(resolve(consumer, 'batch-preprocessing', file));
  const { BatchClient } = await import(app('client.mjs'));
  const { generateRequest } = await import(app('contract.mjs'));
  const narrow = generateRequest(narrowRows, 8, 2, 'summary', 'float64');
  const wide = generateRequest(250_000, 8, 32, 'summary', 'float64');
  // Distinguish narrow scores from the first two wide columns.
  for (let i = 0; i < narrow.weights.length; i++) narrow.weights[i] *= -1;
  const requests = { narrow, wide };
  const inputs = () => [narrow, wide].map(x => hash(x.values, x.weights));
  const original = inputs(), digests = {};
  const expected = { narrow: reference(narrow), wide: reference(wide) };
  const memory = mode === 'memory';
  const memoryPairs = retention ? retentionPairs : crossover ? crossoverPairs : sustainedPairs;
  const pairs = memory ? memoryPairs : warmupPairs + measuredPairs;
  const trace = diagnose && new MessageChannel();
  const workerFactory = diagnose ? generation => new Worker(new URL('./trace-mixed-worker.mjs', import.meta.url), {
    workerData: { generation, expectedTier: 'native', consumer, jobs: 2 * pairs, port: trace.port2, retention },
    transferList: [trace.port2], execArgv: [],
  }) : undefined;
  const client = new BatchClient({ expectedTier: 'native', workerFactory });
  const order = first === 'wide' ? ['wide', 'narrow'] : ['narrow', 'wide'];
  const samples = [];
  let maxError = 0;
  async function submit(shape, failure) {
    const request = requests[shape];
    const valid = client.submit(request);
    if (failure) assert.equal(client.status.pending, 1);
    const [, result] = await Promise.all([failure, valid]);
    assert.equal(client.status.generation, 1);
    assert.equal(client.status.pendingBytes, 0);
    assert.equal(result.explicitGc, false);
    const { projectionColumns, maxScoreImportBytes, endToEndMs } = result.stages;
    assert.equal(projectionColumns, shape === 'wide' ? 8 : 2);
    assert.equal(maxScoreImportBytes, shape === 'wide' ? 0 : request.rows * 2 * 8);
    assert.ok(Number.isFinite(endToEndMs) && endToEndMs > 0);
    const vectors = [result.mean, result.std, result.min, result.max];
    for (const [i, vector] of vectors.entries()) {
      for (const [j, value] of vector.entries()) {
        const target = expected[shape][j][i];
        const error = Math.abs(value - target);
        assert.ok(error <= 1e-10 * (1 + Math.abs(target)), `${shape} at ${i},${j}: ${value} != ${target}`);
        maxError = Math.max(maxError, error);
      }
    }
    const digest = hash(...vectors);
    digests[shape] ??= digest;
    assert.equal(digest, digests[shape]);
    return result.stages;
  }

  try {
    for (let pair = 1; pair <= pairs; pair++) {
      for (const shape of order) {
        // Wall time aligns jobs across processes. Keep the client's
        // monotonic end-to-end timer for every latency statistic.
        const startedAtMs = concurrent || singleBuild ? Date.now() : undefined;
        const { endToEndMs, conditionMs, importMs, columnPackMs, exportMs, inspectMs, snapshotMs,
          dispatchWaitMs, handoffMs, workerMs, workerInspectMs, replyMs, responseCheckMs,
          featureReductionMs, normalizeMs, matmulMs, scoreReductionMs,
          featureMeanMs, featureStdMs, scoreMeanMs, scoreStdMs, scoreMinMs, scoreMaxMs } = await submit(shape);
        if (memory) {
          const finishedAtMs = concurrent || singleBuild ? Date.now() : undefined;
          await turn();
          samples.push({ pair, shape, startedAtMs, finishedAtMs, endToEndMs,
            stages: concurrent || singleBuild ? { conditionMs, importMs, columnPackMs, exportMs, inspectMs,
              snapshotMs, dispatchWaitMs, handoffMs, workerMs, workerInspectMs, replyMs, responseCheckMs,
              featureReductionMs, normalizeMs, matmulMs, scoreReductionMs,
              featureMeanMs, featureStdMs, scoreMeanMs, scoreStdMs, scoreMinMs, scoreMaxMs } : undefined,
            rss: process.memoryUsage.rss(), peak: process.resourceUsage().maxRSS * 1024 });
        } else {
          samples.push({ pair, shape, endToEndMs });
        }
      }
    }
    // Keep rejection and recovery outside the measured interval.
    const report = { first, mode, narrowRows, original, digests, samples };
    if (memory) {
      const peak = samples.at(-1).peak;
      const growth = samples.at(-1).rss - samples[2 * sustainedWarmup - 1].rss;
      report.memory = { peak, growth, pass: peak < 1024 ** 3 && growth < 128 * 1024 ** 2 };
      const constant = generateRequest(4, 2, 1, 'summary');
      constant.values.fill(1);
      await submit('wide', assert.rejects(client.submit(constant), /nonzero finite population scale/));
      const bad = generateRequest(wide.rows, 8, wide.outputs, 'summary');
      bad.values.fill(0);
      bad.values.fill(1, bad.values.length - 8);
      bad.weights.fill(0);
      bad.weights[wide.outputs - 1] = 1e308;
      const before = hash(bad.values, bad.weights);
      await submit('narrow', assert.rejects(client.submit(bad), /projection must have finite/));
      assert.equal(hash(bad.values, bad.weights), before);
      await submit('wide');
      report.rejections = 2;
      if (diagnose) {
        report.trace = receiveMessageOnPort(trace.port1)?.message;
        assert.equal(report.trace?.intervals.length, samples.length, 'missing worker observations');
      }
    }
    assert.deepEqual(inputs(), original);
    return { ...report, generation: client.status.generation, maxError };
  } finally {
    if (trace) {
      trace.port1.close();
      trace.port2.close();
    }
    await client.close();
    assert.equal(client.status.terminationError, undefined);
  }
}

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

function medianFields(rows) {
  return Object.fromEntries(Object.keys(rows[0]).filter(key => typeof rows[0][key] === 'number')
    .map(key => [key, median(rows.map(row => row[key]))]));
}

function handoffSummary(narrow, wide, pairs) {
  const rows = pairs.map((endToEndMs, i) => {
    const sum = key => narrow[i].stages[key] + wide[i].stages[key];
    const validationMs = sum('inspectMs') + sum('workerInspectMs');
    const snapshotMs = sum('snapshotMs');
    const workerAfterCheckMs = sum('workerMs') - sum('workerInspectMs');
    const handoffMs = sum('handoffMs'), replyMs = sum('replyMs');
    const accounted = validationMs + snapshotMs + handoffMs + workerAfterCheckMs + replyMs
      + sum('dispatchWaitMs') + sum('responseCheckMs');
    assert.ok(workerAfterCheckMs >= 0 && accounted <= endToEndMs + 1e-6);
    const stages = { featureReductionMs: sum('featureReductionMs'), normalizeMs: sum('normalizeMs'),
      matmulMs: sum('matmulMs'), scoreReductionMs: sum('scoreReductionMs') };
    const measured = Object.values(stages);
    if (measured.some(Number.isFinite)) {
      assert.ok(measured.every(ms => Number.isFinite(ms) && ms >= 0));
      assert.ok(measured.reduce((a, b) => a + b) <= workerAfterCheckMs + 1e-6);
    }
    if (narrow[i].stages.featureMeanMs !== undefined) {
      for (const key of ['featureMeanMs', 'featureStdMs', 'scoreMeanMs', 'scoreStdMs', 'scoreMinMs', 'scoreMaxMs']) {
        stages[key] = sum(key);
        assert.ok(Number.isFinite(stages[key]) && stages[key] >= 0);
      }
      assert.ok(Math.abs(stages.featureMeanMs + stages.featureStdMs - stages.featureReductionMs) < 1e-6);
      assert.ok(Math.abs(stages.scoreMeanMs + stages.scoreStdMs + stages.scoreMinMs + stages.scoreMaxMs - stages.scoreReductionMs) < 1e-6);
    }
    // Keep the shape split when selecting by pair latency. A slow narrow
    // job can otherwise hide which part of preparation changed.
    return { endToEndMs, validationMs, snapshotMs, handoffMs, workerAfterCheckMs, replyMs,
      narrowConditionMs: narrow[i].stages.conditionMs, wideConditionMs: wide[i].stages.conditionMs,
      ...(Number.isFinite(stages.normalizeMs) ? stages : {}) };
  }).sort((a, b) => b.endToEndMs - a.endToEndMs);
  return { typical: medianFields(rows), slowestThree: medianFields(rows.slice(0, 3)) };
}

function summarize({ samples, memory }, expectedPairs = sustainedPairs) {
  const data = samples.filter(s => s.pair > (memory ? sustainedWarmup : warmupPairs));
  const byShape = shape => data.filter(s => s.shape === shape);
  const narrow = byShape('narrow'), wide = byShape('wide');
  const pairs = narrow.map((s, i) => {
    assert.equal(s.pair, wide[i].pair);
    return s.endToEndMs + wide[i].endToEndMs;
  });
  const pairMs = median(pairs);
  if (memory) {
    assert.equal(pairs.length, expectedPairs - sustainedWarmup);
    const p95Ms = pairs.toSorted((a, b) => a - b)[Math.ceil(0.95 * pairs.length) - 1];
    const handoff = narrow[0].stages?.handoffMs === undefined ? undefined : handoffSummary(narrow, wide, pairs);
    return { pairMs, p95Ms, spreadMs: p95Ms - pairMs, maxPairMs: Math.max(...pairs), handoff,
      peak: memory.peak, afterNarrow: narrow.at(-1).rss, afterWide: wide.at(-1).rss,
      final: data.at(-1).rss, growth: memory.growth };
  }
  return { narrowMs: median(narrow.map(s => s.endToEndMs)), wideMs: median(wide.map(s => s.endToEndMs)),
    pairMs };
}

// Resolve each installed addon in a separate process, outside measurement.
// Loading both in the benchmark process would change its startup peak.
function bindingHash(consumer, flag) {
  const require = createRequire(resolve(consumer, 'batch-preprocessing/compute.mjs'));
  assert.equal(require('ndarx').tier, 'native');
  const bindings = Object.keys(require.cache).filter(path => path.endsWith('.node'));
  assert.equal(bindings.length, 1);
  if (flag) {
    const instrumented = typeof require(bindings[0]).__ndarxNativeMemorySnapshot === 'function';
    assert.equal(instrumented, flag === '--diagnose', 'expected diagnostic addon only for --diagnose');
  }
  return hash(readFileSync(bindings[0]));
}

async function compare(before, after, mode, destination, control, ...extra) {
  const compareContract = control === '--concurrent-contract';
  const crossover = control === '--concurrent-crossover';
  const combined = control === '--concurrent-combined' || crossover;
  const concurrent = control === '--concurrent' || compareContract || control === '--concurrent-bindings' || combined;
  const compareBindings = control === '--bindings' || control === '--concurrent-bindings';
  assert.ok(before && after && ['memory', 'timing'].includes(mode) && destination &&
    ([undefined, '--fixed-rows', '--bindings'].includes(control) || (concurrent && mode === 'memory')) && !extra.length,
    'Usage: node tests/support/alternating-summaries.mjs <before> <after> memory|timing <new-directory> [--fixed-rows|--bindings|--concurrent|--concurrent-contract|--concurrent-bindings|--concurrent-combined|--concurrent-crossover]');
  const consumers = { before, after };
  const narrowRows = control === '--fixed-rows' ? 250_000 : 1_000_000;
  const threads = Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map(key => [key, '1']));
  const env = { ...process.env, ...threads, NDARX_FORCE_WASM: '' };
  const source = (dir, file) => hash(readFileSync(join(dir, file)));
  for (const file of ['condition-columns.mjs', 'batch-preprocessing/client.mjs', 'batch-preprocessing/worker.mjs']) {
    assert.equal(source(before, file), source(after, file), file);
  }
  const hashes = name => Object.fromEntries(Object.entries(consumers).map(([side, dir]) =>
    [side, source(dir, 'batch-preprocessing/' + name + '.mjs')]));
  const compute = hashes('compute'), contract = hashes('contract');
  if (compareContract) assert.notEqual(contract.before, contract.after);
  else assert.equal(contract.before, contract.after);
  let bindings;
  if (compareBindings || concurrent) {
    bindings = Object.fromEntries(Object.entries(consumers).map(([side, dir]) => [side,
      execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--binding-hash', dir],
        { env, encoding: 'utf8', timeout: 30_000 }).trim()]));
  }
  if (compareBindings || compareContract) assert.equal(compute.before, compute.after);
  else assert.notEqual(compute.before, compute.after);
  if (compareBindings || combined) assert.notEqual(bindings.before, bindings.after);
  else if (concurrent) assert.equal(bindings.before, bindings.after);
  mkdirSync(destination);
  const save = (name, data) => writeFileSync(join(destination, name + '.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
  const totalPairs = crossover ? crossoverPairs : sustainedPairs;
  save('setup', { node: process.version, platform: process.platform, arch: process.arch, mode, narrowRows,
    consumers, compute, contract, bindings, threads, concurrent,
    warmupPairs: mode === 'memory' ? sustainedWarmup : warmupPairs,
    measuredPairs: mode === 'memory' ? totalPairs - sustainedWarmup : measuredPairs });
  let referenceRun;
  const groups = { before: [], after: [] };
  // Cross starting shape with implementation order. Warmup and measurement
  // end on the same shape, but the last shape varies across runs.
  const runs = [['narrow', 'before'], ['wide', 'after'], ['wide', 'before'], ['narrow', 'after']];
  // The first two rounds always launch "before" in slots 1 and 4.
  // Swap the builds in both rounds so every build × shape gets every slot.
  if (crossover) runs.push(['narrow', 'after'], ['wide', 'before'], ['wide', 'after'], ['narrow', 'before']);
  const jobs = runs.flatMap(([first, lead], i) =>
    [lead, lead === 'before' ? 'after' : 'before'].map(side => ({ i, first, side })));
  // Each concurrent round crosses both starting shapes with both workers.
  // Keep a separate process high-water mark for every worker.
  const batch = concurrent ? 4 : 1;
  for (let start = 0; start < jobs.length; start += batch) {
    await Promise.all(jobs.slice(start, start + batch).map(async ({ i, first, side }, slot) => {
      const args = [fileURLToPath(import.meta.url), '--child', consumers[side], JSON.stringify({ first, mode, narrowRows, concurrent, crossover })];
      const { stdout } = await runChild(process.execPath, args, { env, encoding: 'utf8', timeout: 180_000 });
      const report = JSON.parse(stdout);
      if (crossover) {
        assert.equal(report.first, first);
        report.launchSlot = slot + 1;
      }
      save(`${i}-${side}`, report);
      referenceRun ??= report;
      assert.deepEqual(report.original, referenceRun.original);
      assert.deepEqual(report.digests, referenceRun.digests);
      const stats = summarize(report, totalPairs);
      groups[side].push({ first, slot, stats });
      console.log(i, first, side, JSON.stringify(stats));
      // Preserve every run, including a failed memory gate.
      if (report.memory && !report.memory.pass) process.exitCode = 1;
    }));
  }
  const summary = {};
  for (const [side, entries] of Object.entries(groups)) {
    const runs = entries.map(entry => entry.stats);
    summary[side] = medianFields(runs);
    if (crossover) {
      summary[side].byFirst = {};
      for (const first of ['narrow', 'wide']) {
        const matching = entries.filter(entry => entry.first === first);
        assert.deepEqual(matching.map(entry => entry.slot).sort(), [0, 1, 2, 3]);
        summary[side].byFirst[first] = medianFields(matching.map(entry => entry.stats));
      }
    }
    if (runs[0].handoff) {
      summary[side].handoff = Object.fromEntries(['typical', 'slowestThree'].map(group =>
        [group, medianFields(runs.map(run => run.handoff[group]))]));
    }
  }
  save('summary', summary);
  console.log(JSON.stringify(summary));
}

// Normally bracket contention with isolated runs. The retention check
// follows a single wide-first worker through a longer sequence instead.
async function singleBuild(flag, consumer, destination, option, ...extra) {
  const retention = option === '--retention';
  assert.ok(consumer && destination && (option === undefined || retention) && !extra.length,
    'Usage: node tests/support/alternating-summaries.mjs --diagnose|--load-control <consumer> <new-directory> [--retention]');
  const diagnose = flag === '--diagnose';
  if (diagnose) {
    assert.equal(process.platform, 'linux', 'requires Linux thread scheduling counters');
    assert.equal(typeof process.threadCpuUsage, 'function', 'requires Node with threadCpuUsage');
  }
  const threads = Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map(key => [key, '1']));
  const env = { ...process.env, ...threads, NDARX_FORCE_WASM: '' };
  const addon = execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--binding-hash', consumer, flag],
    { env, encoding: 'utf8', timeout: 30_000 }).trim();
  const compute = hash(readFileSync(join(consumer, 'batch-preprocessing/compute.mjs')));
  const contract = hash(readFileSync(join(consumer, 'batch-preprocessing/contract.mjs')));
  mkdirSync(destination);
  const save = (name, data) => writeFileSync(join(destination, name + '.json'), JSON.stringify(data) + '\n', { flag: 'wx' });
  const pairs = retention ? retentionPairs : sustainedPairs;
  save('setup', { diagnostic: diagnose, node: process.version, platform: process.platform, arch: process.arch,
    consumer, compute, contract, addon, threads,
    warmupPairs: sustainedWarmup, measuredPairs: pairs - sustainedWarmup });
  const reports = [];
  const schedule = retention ? [['wide']] : [['narrow'], ['wide', 'narrow', 'narrow', 'wide'], ['wide']];
  for (const shapes of schedule) {
    const concurrent = shapes.length > 1;
    const batch = await Promise.all(shapes.map(async (first, i) => {
      const options = { first, mode: 'memory', narrowRows: 1_000_000, concurrent, singleBuild: true, diagnose, retention };
      const args = [fileURLToPath(import.meta.url), '--child', consumer, JSON.stringify(options)];
      const { stdout } = await runChild(process.execPath, args, { env, encoding: 'utf8',
        timeout: retention ? 600_000 : 180_000, maxBuffer: 8 * 1024 ** 2 });
      const report = { ...JSON.parse(stdout), concurrent };
      save(String(reports.length + i), report);
      assert.equal(report.first, first);
      assert.equal(report.samples.length, pairs * 2);
      if (!report.memory.pass) process.exitCode = 1;
      return report;
    }));
    reports.push(...batch);
    for (const report of batch) {
      assert.deepEqual(report.original, reports[0].original);
      assert.deepEqual(report.digests, reports[0].digests);
    }
  }
  const { summarizeDiagnostics, retentionWindows } = await import('./mixed-diagnostics.mjs');
  const summary = reports.map(report => {
    const stats = diagnose ? summarizeDiagnostics(report, sustainedWarmup)
      : { first: report.first, concurrent: report.concurrent, ...summarize(report, pairs) };
    if (retention) stats.windows = retentionWindows(report, 100);
    return stats;
  });
  save('summary', summary);
  console.log(JSON.stringify(summary));
}

const args = process.argv.slice(2);
if (args[0] === '--child') console.log(JSON.stringify(await launch(args[1], JSON.parse(args[2]))));
else if (['--diagnose', '--load-control'].includes(args[0])) await singleBuild(...args);
else if (args[0] === '--binding-hash') console.log(bindingHash(args[1], args[2]));
else await compare(...args);
