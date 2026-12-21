// Local diagnostic for the installed persistent worker, independent of
// operation scorecards and peer comparisons. Keep every launch and round.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BENCHMARK_THREAD_ENV_KEYS, captureBenchmarkThreadEnvironment } from './environment.mjs';

const hash = (...values) => {
  const digest = createHash('sha256');
  for (const value of values) digest.update(value);
  return digest.digest('hex');
};
const warmups = 3, rounds = 6;
const order = ['before', 'after', 'after', 'before', 'before', 'after'];

function identify(consumer, statistics, csv) {
  const receipt = JSON.parse(readFileSync(join(consumer, '..', 'local-consumer.json')));
  assert.equal(resolve(consumer), receipt.consumer);
  const verify = ({ path, sha256 }) => {
    assert.equal(hash(readFileSync(path)), sha256, path);
    return sha256;
  };
  const files = {};
  for (const name of ['condition-columns.mjs', ...(csv ? ['analyze.mjs', 'memory-trace.mjs'] : []),
    ...['compute', 'client', 'contract', 'worker']
    .map(part => 'batch-preprocessing/' + part + '.mjs')]) {
    const { sha256 } = receipt.consumerFiles.find(file => file.name === name);
    files[name] = verify({ path: join(consumer, name), sha256 });
  }
  const compute = files['batch-preprocessing/compute.mjs'];
  delete files['batch-preprocessing/compute.mjs'];
  const native = verify(receipt.native), archives = receipt.archives.map(verify);
  if (!statistics) return { compute, common: { files, native, archives } };
  assert.equal(receipt.layout, 'normal-npm-install');
  const runtime = {};
  for (const [name, { sha256 }] of Object.entries(receipt.runtimeFiles)) {
    const path = resolve(consumer, name);
    if (path !== receipt.native.path) runtime[name] = verify({ path, sha256 });
  }
  assert.ok(runtime['node_modules/ndarx/dist/index.js']);
  return { native, archives, common: { files, compute, runtime } };
}

function installed(consumer) {
  const require = createRequire(resolve(consumer, 'batch-preprocessing/compute.mjs'));
  const np = require('ndarx');
  const receipt = JSON.parse(readFileSync(join(consumer, '..', 'local-consumer.json')));
  assert.equal(require.resolve('ndarx'), resolve(consumer, 'node_modules/ndarx/dist/index.js'));
  assert.equal(np.tier, 'native');
  assert.deepEqual(Object.keys(require.cache).filter(p => p.endsWith('.node')), [receipt.native.path]);
  return np;
}

// Measure resident column reductions separately from the conditioned service.
// Centered and offset cases have identical deviations, but only the latter
// requires a full translation check. A copy, when requested, precedes timing.
function columns(consumer, request, { kind, layout, calls }) {
  const np = installed(consumer);
  const { values, rows, dtype } = request;
  const single = dtype === 'float32';
  const base = kind === 'offset' ? (single ? 1e6 : 1e12) : 0;
  if (kind !== 'batch') {
    for (let i = 0; i < values.length; i++) values[i] = base + (values[i] - 10 * (i % 8));
  }
  const input = hash(values);
  const x = (single ? np.fromFloat32Array : np.fromFloat64Array)(values, [rows, 8]);
  const axis = layout === 'packed' ? 1 : 0;
  const lines = axis ? x.T.copy() : x;
  const samples = [];
  let output, accuracy;
  const operations = kind === 'control' ? [np.sum] : [np.mean, np.std];
  for (let i = 0; i < warmups + rounds * calls; i++) {
    const start = performance.now();
    const vectors = operations.map(op => np.toTypedArray(op(lines, { axis })));
    samples.push({ endToEndMs: performance.now() - start });
    const digest = hash(...vectors);
    output ??= digest;
    assert.equal(digest, output);
    if (accuracy) continue;
    for (const vector of vectors) {
      assert.equal(vector.constructor, values.constructor);
      assert.equal(vector.length, 8);
      assert.ok(vector.every(Number.isFinite));
    }
    if (kind === 'control') {
      assert.ok(vectors[0].every(x => x === 0));
      accuracy = { pass: true };
    } else {
      // These balanced means are exactly representable, even in Float32.
      const mean = [...vectors[0]], std = [...vectors[1]];
      const meanError = Math.max(...mean.map((x, j) => Math.abs(x - (kind === 'batch' ? 10 * j : base))));
      const stdError = Math.max(...std.map((x, j) => Math.abs(x - (j + 1) * Math.sqrt(5))));
      accuracy = { mean, std, meanError, stdError, pass: meanError === 0 && stdError <= (single ? 2e-6 : 1e-12) };
    }
  }
  assert.equal(hash(values), input);
  return { input, output, samples, accuracy };
}

// A direct, synchronous user of the public API. Import, normalize, project
// and export the four summaries. Give Node a cleanup turn between requests.
function directSummary(np, { values, weights, rows, outputs, dtype }) {
  const from = dtype === 'float32' ? np.fromFloat32Array : np.fromFloat64Array;
  const start = performance.now();
  const x = from(values, [rows, 8]), w = from(weights, [8, outputs]);
  const center = np.mean(x, { axis: 0 }), scale = np.std(x, { axis: 0 });
  const scores = np.matmul(np.divide(np.subtract(x, center), scale), w);
  const vectors = [np.mean, np.std, np.min, np.max].map(op => np.toTypedArray(op(scores, { axis: 0 })));
  return { vectors, stages: { endToEndMs: performance.now() - start } };
}

async function telemetry(consumer, { csv, dtype, rows }) {
  const { analyzeCsv } = await import(pathToFileURL(resolve(consumer, 'analyze.mjs')));
  const report = await analyzeCsv(csv, warmups + rounds, 'native', { dtype });
  assert.equal(report.rows, rows);
  assert.equal(report.runtime.packageEntry, pathToFileURL(resolve(consumer, 'node_modules/ndarx/dist/index.js')).href);
  installed(consumer);
  const { runs, statistics, correlationMatrix, ...details } = report;
  return {
    peakKiB: process.resourceUsage().maxRSS,
    input: hash(readFileSync(csv)), output: hash(JSON.stringify([statistics, correlationMatrix])),
    samples: runs,
    accuracy: { pass: true, maximumBudgetFraction: report.maximumBudgetFraction }, details,
  };
}

async function launch(consumer, spec) {
  const { dtype, rows, outputs, calls, kind } = spec;
  assert.equal(global.gc, undefined);
  if (kind === 'csv') return telemetry(consumer, spec);
  const app = file => pathToFileURL(resolve(consumer, 'batch-preprocessing', file));
  const { BatchClient } = await import(app('client.mjs'));
  const { generateRequest } = await import(app('contract.mjs'));
  const request = generateRequest(rows, 8, outputs, 'summary', dtype);
  if (spec.layout) return columns(consumer, request, spec);
  const input = hash(request.values, request.weights);
  // Four equally frequent rows give a closed-form reference at every size.
  assert.equal(rows % 4, 0);
  const expected = Array.from({ length: outputs }, (_, k) => {
    const scores = [0, 1, 2, 3].map(r => {
      let score = 0;
      for (let j = 0; j < 8; j++) score += [-3, -1, 1, 3][(r + j) % 4] / Math.sqrt(5) * request.weights[j * outputs + k];
      return score;
    });
    return [0, Math.sqrt(scores.reduce((s, x) => s + x * x, 0) / 4), Math.min(...scores), Math.max(...scores)];
  });
  const np = kind === 'direct' ? installed(consumer) : null;
  const client = np ? null : new BatchClient({ expectedTier: 'native' });
  const samples = [];
  const accuracy = { pass: true, maxError: 0 };
  let output;
  try {
    for (let i = 0; i < warmups + rounds * calls; i++) {
      if (np && i) await setImmediate();
      const result = np ? directSummary(np, request) : await client.submit(request);
      // endToEndMs ends after reply validation, before these independent checks.
      if (client) {
        assert.equal(client.status.generation, 1);
        assert.equal(result.explicitGc, false);
      }
      const vectors = result.vectors ?? [result.mean, result.std, result.min, result.max];
      for (const [j, vector] of vectors.entries()) {
        assert.equal(vector.constructor, request.values.constructor);
        assert.equal(vector.length, outputs);
        for (const [k, x] of vector.entries()) {
          const y = expected[k][j];
          const tolerance = dtype === 'float32' ? 1e-6 + 1e-5 * Math.abs(y) : 1e-10 * (1 + Math.abs(y));
          assert.ok(Number.isFinite(x));
          accuracy.maxError = Math.max(accuracy.maxError, Math.abs(x - y));
          if (Math.abs(x - y) > tolerance) accuracy.pass = false;
        }
      }
      if (client) assert.ok(accuracy.pass);
      const digest = hash(...vectors);
      output ??= digest;
      assert.equal(digest, output);
      samples.push(result.stages);
    }
    assert.equal(hash(request.values, request.weights), input);
    return { input, output, samples, accuracy };
  } finally {
    if (client) {
      await client.close();
      assert.equal(client.status.terminationError, undefined);
    }
  }
}

function cases(dtype, statistics, csv, suite) {
  if (suite === '--wide') {
    const bytes = dtype === 'float64' ? 8 : 4;
    const limit = 28 * 1024 ** 2 / (16 * bytes);
    return [[limit - 4, 16], [limit, 16], [500_000, 16], [250_000, 32], [750_000, 11]]
      .map(([rows, outputs]) => ({ dtype, rows, outputs, calls: 1 }));
  }
  if (suite === '--float64-imports') {
    if (dtype !== 'float64') return [];
    // Last four-row pattern below 32 MiB, first at it, then two output widths.
    const rowsAtSwitch = 32 * 1024 ** 2 / (8 * Float64Array.BYTES_PER_ELEMENT);
    return [[rowsAtSwitch - 4, 2], [rowsAtSwitch, 2], [1_000_000, 2], [1_000_000, 8]]
      .map(([rows, outputs]) => ({ dtype, rows, outputs, calls: 1 }));
  }
  if (suite === '--thresholds') {
    // Compare the old switch, the last four-row cycle that fits whole and
    // the first cycle beyond it. Retain a large blocked case at each width.
    const elements = 4 * 1024 ** 2 / (dtype === 'float64' ? 8 : 4);
    const boundary = width => 4 * Math.floor(elements / width / 4);
    return [8, 2].flatMap(outputs => {
      const old = boundary(16 + 2 * outputs), limit = boundary(16 + outputs);
      return [old + 4, limit, limit + 4, 1_000_000]
        .map(rows => ({ dtype, rows, outputs, calls: rows === 1_000_000 ? 1 : 6 }));
    });
  }
  if (csv) return [
    { dtype, kind: 'direct', rows: 1_000_000, outputs: 8, calls: 1 },
    { dtype, kind: 'csv', rows: 1_000_000, csv, calls: 1 },
  ];
  if (statistics) {
    const direct = (kind, layout = 'strided', rows = 100_000) =>
      ({ dtype, kind, layout, rows, outputs: 8, calls: rows === 100_000 ? 8 : 1 });
    return [direct('control'), ...['strided', 'packed'].flatMap(layout => [
      direct('centered', layout), direct('offset', layout), direct('batch', layout, 1_000_000),
    ]), { dtype, kind: 'worker', rows: 100_000, outputs: 2, calls: 4 },
    { dtype, kind: 'worker', rows: 1_000_000, outputs: 8, calls: 1 }];
  }
  const limit = 4 * 1024 ** 2 / (2 * (8 + 8) * (dtype === 'float64' ? 8 : 4));
  return [[limit, 8, 12], [limit + 4, 8, 12], [1_000_000, 8, 1], [1_000_000, 2, 1]]
    .map(([rows, outputs, calls]) => ({ dtype, rows, outputs, calls }));
}

async function run(before, after, destination, statistics, csv, suite) {
  assert.ok(before && after && destination,
    'Usage: node benchmarks/summary-worker-timing.mjs [--thresholds|--statistics|--float64-imports|--wide] <before-consumer> <after-consumer> <new-directory>');
  const consumers = { before, after };
  const a = identify(before, statistics, csv), b = identify(after, statistics, csv);
  assert.deepEqual(a.common, b.common);
  if (statistics) assert.notEqual(a.native, b.native);
  else assert.notEqual(a.compute, b.compute);
  const env = { ...process.env, NDARX_FORCE_WASM: '' };
  for (const key of BENCHMARK_THREAD_ENV_KEYS) env[key] = '1';
  const { summarizeWarmStability } = await import('./workflow-diagnostics.mjs');
  mkdirSync(destination);
  const save = (name, data) => writeFileSync(join(destination, name + '.json'),
    JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
  save('setup', { node: process.version, started: new Date(), statistics, thresholds: suite === '--thresholds',
    float64Imports: suite === '--float64-imports', wide: suite === '--wide', before: a, after: b, order, warmups, rounds,
    threads: captureBenchmarkThreadEnvironment(env) });
  for (const dtype of ['float64', 'float32']) {
    for (const spec of cases(dtype, statistics, csv, suite)) {
      const { rows, outputs, calls, kind, layout } = spec;
      const name = [dtype, kind, layout, rows, outputs].filter(Boolean).join('-');
      const groups = { before: [], after: [] };
      let reference;
      for (const [index, side] of order.entries()) {
        const args = [fileURLToPath(import.meta.url), '--child', consumers[side], JSON.stringify(spec)];
        const result = JSON.parse(execFileSync(process.execPath, args, { env, encoding: 'utf8', timeout: 120000 }));
        save(name + '-' + index, { spec, side, ...result });
        reference ??= result;
        assert.equal(result.input, reference.input);
        if (!statistics || kind === 'control') assert.equal(result.output, reference.output);
        if (groups[side].length) assert.equal(result.output, groups[side][0].output);
        if (side === 'after') assert.ok(result.accuracy.pass, JSON.stringify(result.accuracy));
        assert.equal(result.samples.length, warmups + rounds * calls);
        groups[side].push(result);
      }
      const comparison = {};
      for (const [side, runs] of Object.entries(groups)) {
        const processes = runs.map(({ pid }, processIndex) => ({ pid, processIndex }));
        const samples = runs.flatMap(({ samples, pid }, processIndex) =>
          Array.from({ length: rounds }, (_, i) => {
            const start = warmups + i * calls;
            const batch = samples.slice(start, start + calls);
            return { processIndex, processPid: pid, round: i + 1,
              millisecondsPerCall: batch.reduce((sum, s) => sum + (kind === 'csv' ? s.numericMs : s.endToEndMs), 0) / calls };
          }));
        comparison[side] = { ...summarizeWarmStability({ status: 'pass', processes, rounds: samples },
          { processes: processes.length, rounds }), accuracy: runs[0].accuracy,
          peakKiB: runs.map(r => r.peakKiB) };
      }
      save(name, { spec, comparison });
      console.log(name, ...Object.values(comparison).map(x =>
        [x.acrossProcesses.medianMs.toFixed(2), x.status, x.accuracy.pass ? 'correct' : 'incorrect'].join(' ')));
    }
  }
}

const [, , first, second, third, fourth, fifth] = process.argv;
if (first === '--child') {
  const result = await launch(second, JSON.parse(third));
  console.log(JSON.stringify({ pid: process.pid, peakKiB: process.resourceUsage().maxRSS, ...result }));
} else if (first === '--applications') {
  assert.ok(fifth, 'Usage: node benchmarks/summary-worker-timing.mjs --applications <before> <after> <new-directory> <1M.csv>');
  await run(second, third, fourth, true, resolve(fifth));
} else if (first === '--thresholds' || first === '--float64-imports' || first === '--wide') {
  await run(second, third, fourth, false, undefined, first);
} else if (first === '--statistics') await run(second, third, fourth, true);
else await run(first, second, third, false);
