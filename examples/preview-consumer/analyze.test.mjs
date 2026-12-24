import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { analyzeCsv, columns, readTelemetry, referenceStatistics, roundingFraction } from './analyze.mjs';
import { createMemoryTrace } from './memory-trace.mjs';
import { runBoundedWorker } from './run-worker.mjs';

const header = ['sample_id', ...columns].join(',');
const observations = [
  '0,1,2,3,4,5,6,7,8',
  '1,2,3,4,5,6,7,8,9',
];
let packageInstalled = false;
try { import.meta.resolve('ndarx'); packageInstalled = true; } catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
}

function fixture(t, contents) {
  const directory = mkdtempSync(join(tmpdir(), 'ndarx-telemetry-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'input.csv');
  writeFileSync(path, contents);
  return path;
}

test('parses LF and CRLF numeric CSV without retaining strings', (t) => {
  for (const newline of ['\n', '\r\n']) {
    const result = readTelemetry(fixture(t, [header, ...observations, ''].join(newline)));
    assert.equal(result.rows, 2);
    assert.deepEqual(result.values, new Float64Array([1, 2, 3, 4, 5, 6, 7, 8, 2, 3, 4, 5, 6, 7, 8, 9]));
  }
});

for (const [name, contents, message] of [
  ['wrong header', ['wrong', ...observations].join('\n'), /header/],
  ['too few observations', [header, observations[0]].join('\n'), /observations/],
  ['missing column', [header, observations[0], '1,2,3,4,5,6,7,8'].join('\n'), /width/],
  ['extra column', [header, observations[0], observations[1] + ',9,10'].join('\n'), /width/],
  ['empty internal row', [header, observations[0], '', observations[1]].join('\r\n'), /width/],
  ['trailing NUL', [header, ...observations].join('\n') + '\0', /not finite/],
  ['too many rows before parsing fields', header + '\n'.repeat(1_000_001) + 'bad', /observations/],
  ['duplicate sample id', [header, observations[0], observations[0]].join('\n'), /sample_id/],
  ['blank number', [header, observations[0], '1,2,3,4,,6,7,8,9'].join('\n'), /empty/],
  ['nonfinite number', [header, observations[0], '1,2,3,4,Infinity,6,7,8,9'].join('\n'), /not finite/],
]) {
  test(`rejects ${name}`, (t) => {
    assert.throws(() => readTelemetry(fixture(t, contents)), message);
  });
}

test('independent oracle matches analytic means, population scales and correlations', () => {
  const values = Float64Array.from([-1, 0, 1].flatMap((x) =>
    columns.map((_, j) => 10 * j + x * (j + 1) * (j % 2 === 0 ? 1 : -1))));
  const result = referenceStatistics(values, 3);
  for (let j = 0; j < columns.length; j += 1) {
    assert.equal(result.means[j], 10 * j);
    assert.ok(Math.abs(result.deviations[j] - (j + 1) * Math.sqrt(2 / 3)) < 1e-12);
    for (let k = 0; k < columns.length; k += 1) {
      assert.ok(Math.abs(result.correlation[j * columns.length + k] - ((j + k) % 2 === 0 ? 1 : -1)) < 1e-12);
    }
  }
});

test('the independent oracle resolves the represented seven-value spread', () => {
  const rows = 100_000;
  const samples = Float64Array.from({ length: rows * 8 }, (_, i) => 1e12 + Math.floor(i / 8) % 7);
  const result = referenceStatistics(samples, rows);
  // 14285 full cycles and the five values 0..4. Use exact integer counts
  // in small coordinates independently of the reduction implementation.
  const mean = (14285 * 21 + 10) / rows;
  const variance = (14285 * 91 + 30) / rows - mean ** 2;
  for (const scale of result.deviations) assert.ok(Math.abs(scale ** 2 - variance) < 1e-12);
  for (const value of result.correlation) assert.ok(Math.abs(value - 1) < 1e-12);
});

test('constant channels fail explicitly instead of returning misleading correlations', () => {
  assert.throws(() => referenceStatistics(new Float64Array(16), 2), /nonzero variation/);
});

test('Float32 parsing measures input rounding and rejects overflow and collapsed columns', async (t) => {
  const path = fixture(t, [header, ...observations].join('\n'));
  assert.ok(readTelemetry(path).values instanceof Float64Array);
  assert.ok(readTelemetry(path, 'float32').values instanceof Float32Array);
  await assert.rejects(analyzeCsv(path, 1, undefined, { dtype: 'float16' }), /dtype/);
  await assert.rejects(analyzeCsv(path, 1, undefined, { diagnosticWasm: true }), /explicit wasm/);
  const large = fixture(t, [header, '0,1e40,2,3,4,5,6,7,8', observations[1]].join('\n'));
  assert.throws(() => readTelemetry(large, 'float32'), /overflows float32/);
  assert.equal(readTelemetry(large).values[0], 1e40);
  const rounded = fixture(t, [header, '0,100000000,2,3,4,5,6,7,8', '1,100000001,3,4,5,6,7,8,9'].join('\n'));
  const data = readTelemetry(rounded, 'float32');
  assert.equal(data.maxInputRounding, 1);
  assert.throws(() => referenceStatistics(data.values, 2), /temp_c must have finite, nonzero variation/);
});

test('analyzer rejects invalid arguments before loading ndarx', async () => {
  await assert.rejects(analyzeCsv('unused.csv', 0), /Usage/);
  await assert.rejects(analyzeCsv('unused.csv', 3, 'surprise'), /expected backend/);
  await assert.rejects(analyzeCsv('unused.csv', 3, 'native', { memoryTrace: 'yes' }), /boolean/);
  await assert.rejects(analyzeCsv('unused.csv', 3, 'native', { onMemorySample: 1 }), /function/);
});

test('generator produces consumable input and refuses to overwrite it', (t) => {
  const path = fixture(t, '');
  rmSync(path);
  const generator = fileURLToPath(new URL('./generate-csv.mjs', import.meta.url));
  const first = spawnSync(process.execPath, [generator, path, '2'], { encoding: 'utf8', timeout: 10_000 });
  assert.equal(first.status, 0, first.stderr);
  assert.equal(readTelemetry(path).rows, 2);
  const original = readFileSync(path, 'utf8');
  const second = spawnSync(process.execPath, [generator, path, '2'], { encoding: 'utf8', timeout: 10_000 });
  assert.notEqual(second.status, 0);
  assert.equal(readFileSync(path, 'utf8'), original);
});

test('worker propagates invalid-input failure and exits promptly', () => {
  const runner = fileURLToPath(new URL('./run-worker.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [runner], { encoding: 'utf8', timeout: 10_000 });
  assert.equal(result.error, undefined);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Usage/);
});

test('worker refuses to start when the process already exceeds its memory budget', () => {
  const runner = fileURLToPath(new URL('./run-worker.mjs', import.meta.url));
  const preload = 'data:text/javascript,' + encodeURIComponent(
    'const original = process.memoryUsage; process.memoryUsage = () => ({ ...original(), rss: 2 ** 31 });',
  );
  const result = spawnSync(process.execPath, ['--import', preload, runner], { encoding: 'utf8', timeout: 10_000 });
  assert.equal(result.error, undefined);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /1 GiB process RSS safety limit/);
});

test('trace is bounded, numeric-only and restores constructors', () => {
  const Registry = globalThis.FinalizationRegistry;
  const Instance = WebAssembly.Instance;
  const trace = createMemoryTrace();
  try {
    trace.install();
    const unrelated = new FinalizationRegistry(() => {});
    const registry = new FinalizationRegistry(function __wbg_ndarray_free() {});
    const target = {};
    registry.register(target, 1, target);
    unrelated.register(target, 2);
    assert.throws(() => trace.install(), /already installed/);
    const sample = trace.capture('test');
    assert.equal(sample.wasmRegistries, 1);
    assert.equal(sample.wasmCreated, 1);
    assert.equal(registry.unregister(target), true);
    assert.equal(registry.unregister(target), false);
    assert.equal(trace.capture('unregistered').wasmUnregistered, 1);
    assert.ok(Object.entries(sample).every(([key, value]) => key === 'phase' || typeof value === 'number'));
    // Linux under QEMU can report zero RSS. Check isolation against the captured value.
    const capturedRss = sample.rss;
    const report = trace.report();
    assert.notStrictEqual(report.samples[0], sample);
    assert.equal(report.samples[0].rss, capturedRss);
    report.samples[0].rss = -1;
    assert.equal(trace.report().samples[0].rss, capturedRss, 'reports must not mutate retained samples');
    for (let i = 2; i < 128; i++) trace.capture('bounded');
    assert.throws(() => trace.capture('overflow'), /sample bound/);
  } finally {
    trace.restore();
  }
  assert.equal(globalThis.FinalizationRegistry, Registry);
  assert.equal(WebAssembly.Instance, Instance);
});

test('trace observes actual finalization and Wasm memory growth without retaining targets', () => {
  const moduleUrl = new URL('./memory-trace.mjs', import.meta.url).href;
  const result = spawnSync(process.execPath, ['--expose-gc', '--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { createMemoryTrace } from ${JSON.stringify(moduleUrl)};
    const trace = createMemoryTrace();
    trace.install();
    let callbacks = 0;
    const registry = new FinalizationRegistry(function __wbg_ndarray_free() { callbacks++; });
    (() => { const target = {}; registry.register(target, 1); })();
    const binary = Uint8Array.from([0,97,115,109,1,0,0,0,5,3,1,0,1,7,10,1,6,109,101,109,111,114,121,2,0]);
    const instance = new WebAssembly.Instance(new WebAssembly.Module(binary));
    trace.restore();
    assert.equal(trace.capture('memory').wasmMemoryBytes, 65536);
    instance.exports.memory.grow(1);
    for (let i = 0; i < 20; i++) { global.gc(); await new Promise(setImmediate); }
    const sample = trace.capture('after');
    assert.equal(sample.wasmMemoryBytes, 131072);
    assert.equal(sample.wasmFinalized, 1);
    assert.equal(sample.wasmOutstanding, 0);
    assert.equal(callbacks, 1);
  `], { encoding: 'utf8', timeout: 10_000 });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
});

async function checkMixedRanges(t, tier, dtype) {
  // Four consecutive representable readings. Even the smallest spread
  // must agree in relative terms, regardless of the absolute CSV budget.
  const single = dtype === 'float32';
  const bits = single ? 23 : 52;
  const powers = single ? [100, -90, 20, -10] : [600, -600, 20, -10];
  const steps = powers.map(power => 2 ** (power - bits));
  const rows = Array.from({ length: 4 }, (_, r) => {
    const readings = columns.map((_, j) => {
      const k = Math.floor(j / 2);
      return 2 ** powers[k] + (j % 2 ? 3 - r : r) * steps[k];
    });
    return [r, ...readings].join(',');
  });
  const file = fixture(t, [header, ...rows].join('\n'));
  const report = await runBoundedWorker(new URL('./analyze.mjs', import.meta.url), {
    argv: [file, '1', tier, '--dtype', dtype],
  });
  assert.equal(report.maxInputRounding, 0);
  assert.ok(report.maximumBudgetFraction < 1);
  const tolerance = single ? 1e-5 : 1e-12;
  for (const [j, stats] of report.statistics.entries()) {
    const k = Math.floor(j / 2);
    // The midpoint rounds to the even endpoint at step 2.
    assert.equal(stats.mean, 2 ** powers[k] + 2 * steps[k]);
    assert.ok(Math.abs(stats.populationStd / steps[k] - Math.sqrt(5) / 2) < tolerance);
    for (const [c, value] of report.correlationMatrix[j].entries()) {
      assert.ok(Math.abs(value - ((c + j) % 2 ? -1 : 1)) < tolerance);
    }
  }
}

for (const scenario of ['constant', 'one constant', 'varying']) {
  test(`bounded CSV worker handles high offsets and small spreads – ${scenario}`, {
    skip: packageInstalled ? false : 'requires the standalone consumer installed from local archives',
  }, async (t) => {
    const { tier } = await import('ndarx');
    const rows = 100_000;
    // Two equally frequent represented values 2 apart have std 1, even
    // when their midpoint cannot be stored in a Float64.
    const lines = [header];
    for (let i = 0; i < rows; i++) {
      const cells = columns.map((_, c) => scenario === 'constant' || (scenario === 'one constant' && c === 2)
        ? '1e16' : String(1e16 + 2 * ((i + c) % 2)));
      lines.push(`${i},${cells.join(',')}`);
    }
    const input = fixture(t, lines.join('\r\n') + '\r\n');
    const repeats = tier === 'native' && scenario === 'varying' ? '2' : '1';
    const result = runBoundedWorker(new URL('./analyze.mjs', import.meta.url), { argv: [input, repeats, tier] });
    if (scenario !== 'varying') {
      const column = scenario === 'constant' ? columns[0] : columns[2];
      await assert.rejects(result, new RegExp(`${column} must have finite, nonzero variation`));
      return;
    }
    const report = await result;
    assert.equal(report.runtime.tier, tier);
    if (tier === 'native') {
      assert.equal(report.runs[1].stagesMs.inputCopy, 0);
      assert.ok(report.runs.every(run => run.stagesMs.corrcoef >= 0 && run.maximumBudgetFraction < 1));
    }
    for (const [j, stats] of report.statistics.entries()) {
      assert.equal(stats.mean, 1e16);
      assert.equal(stats.populationStd, 1);
      assert.deepEqual(report.correlationMatrix[j], columns.map((_, k) => (j + k) % 2 ? -1 : 1));
    }
    assert.equal(report.maximumError, 0);
    for (const dtype of ['float64', 'float32']) await checkMixedRanges(t, tier, dtype);
  });
}

test('large reports reject errors in either estimate beyond rounding', () => {
  for (const [actual, reference] of [[1e16 + 4, 1e16], [1e16, 1e16 + 4], [NaN, 1e16]]) {
    assert.throws(() => roundingFraction('mean', actual, reference, 1e16, 1), /oracle mismatch/);
  }
  const max = Number.MAX_VALUE;
  assert.throws(() => roundingFraction('scale', max / 2, max, max, max), /oracle mismatch/);
  assert.equal(roundingFraction('scale', max, max, max, max), 0);
});

test('Float64 reporting handles midpoint ties, cancellation and widely separated exponents', {
  skip: packageInstalled ? false : 'requires the standalone consumer installed from local archives',
}, async (t) => {
  const { tier } = await import('ndarx');
  const max = Number.MAX_VALUE, base = 2 ** 60, tiny = Number.MIN_VALUE;
  const pairs = [[max, -max], [-max, max], [base, base + 256], [base + 256, base + 512],
    [1e16, 1], [1, 1e16], [2 ** 500, tiny], [tiny, 2 ** 500]];
  const input = fixture(t, [header, ...[0, 1].map(i => [i, ...pairs.map(pair => pair[i])].join(','))].join('\n'));
  const report = await runBoundedWorker(new URL('./analyze.mjs', import.meta.url), { argv: [input, '1', tier] });
  assert.deepEqual(report.statistics.map(s => s.mean),
    [0, 0, base, base + 512, 5e15, 5e15, 2 ** 499, 2 ** 499]);
  assert.deepEqual(report.statistics.map(s => s.populationStd),
    [max, max, 128, 128, 5e15, 5e15, 2 ** 499, 2 ** 499]);
});

test('large sparse CSV statistics round correctly in either row order and sign', {
  skip: packageInstalled ? false : 'requires the standalone consumer installed from local archives',
}, async (t) => {
  const { tier } = await import('ndarx');
  const rows = 99_991;
  const lines = [header];
  for (let i = 0; i < rows; i++) {
    const values = columns.map((_, j) => i === (j % 2 ? rows - 1 : 0)
      ? (j % 4 < 2 ? 1 : -1) * (j < 4 ? 1e16 : 1e14) : 0);
    lines.push([i, ...values].join(','));
  }
  const input = fixture(t, lines.join('\n'));
  const report = await runBoundedWorker(new URL('./analyze.mjs', import.meta.url), { argv: [input, '1', tier] });
  assert.ok(report.maximumError < 1e-6 && report.maximumBudgetFraction < 1);
  assert.equal(report.maximumRoundingCorrection, report.runs[0].maximumRoundingCorrection);
  // Independently rounded at 80 decimal digits from |x| * sqrt(n-1) / n.
  const sign = j => j % 4 < 2 ? 1 : -1;
  for (const [j, stats] of report.statistics.entries()) {
    assert.equal(stats.mean, sign(j) * (j < 4 ? 1e16 : 1e14) / rows);
    assert.equal(stats.populationStd, j < 4 ? 31624041587066.098 : 316240415870.66095);
    for (const [k, value] of report.correlationMatrix[j].entries()) {
      const expected = sign(j) * sign(k) * (j % 2 === k % 2 ? 1 : -1 / (rows - 1));
      assert.ok(Math.abs(value - expected) < 1e-10);
    }
  }
});

test('installed CSV worker preserves Float32 through normalization and enforces actual backend limits', {
  skip: packageInstalled ? false : 'requires the standalone consumer installed from local archives',
}, async (t) => {
  const { tier, wasmTierFlavor } = await import('ndarx');
  const run = (...argv) => runBoundedWorker(new URL('./analyze.mjs', import.meta.url), { argv });
  const rows = 100_000;
  const lines = [header];
  for (let i = 0; i <= rows; i++) {
    const cells = columns.map((_, c) => 1e6 + (c % 2 ? -1 : 1) * (i % 7) * .125);
    lines.push(`${i},${cells.join(',')}`);
  }
  const path = fixture(t, lines.slice(0, -1).join('\n'));
  const report = await run(path, tier === 'native' ? '2' : '1', '--dtype', 'float32');
  if (tier === 'native') {
    // Check a partial final block and the cached statistics input.
    assert.equal(report.runs[1].stagesMs.inputCopy, 0);
    assert.equal(report.runs[1].stagesMs.statisticsCopy, 0);
    assert.ok(report.runs.every(run => run.stagesMs.blockCorrelation >= 0 && run.maximumBudgetFraction < 1));

    // Distinct channels catch packing mistakes. The last observation is a
    // one-row block and materially changes every mean and cross product.
    const boundary = [header];
    const last = 32_768;
    for (let i = 0; i <= last; i++) {
      const value = i === last ? 128 : (i % 2 ? 1 : -1);
      boundary.push([i, ...columns.map((_, j) => (16 + value) * (j + 1))].join(','));
    }
    const exact = await run(fixture(t, boundary.slice(0, 32_769).join('\n')), '2', '--dtype', 'float32');
    assert.ok(exact.runs.every(r => !Object.hasOwn(r.stagesMs, 'blockCorrelation')));
    const tail = await run(fixture(t, boundary.join('\n')), '2', '--dtype', 'float32');
    assert.equal(tail.inputBytes, (last + 1) * 8 * 4);
    assert.equal(tail.runs[1].stagesMs.statisticsCopy, 0);
    assert.ok(tail.runs.every(r => r.stagesMs.blockCorrelation >= 0 && r.maximumBudgetFraction < 1));
    for (const [j, stats] of tail.statistics.entries()) {
      const expected = (16 + 128 / (last + 1)) * (j + 1);
      assert.ok(Math.abs(stats.mean - expected) <= expected * 2 ** -23);
      assert.ok(tail.correlationMatrix[j].every(v => Math.abs(v - 1) < 1.1e-5));
    }

    // A single pass uses axis reductions. Require identical Float32
    // statistics from the cached channel views, including a partial
    // pairwise reduction block, cancellation and shifted channels.
    const mixed = [header];
    for (let i = 0; i < 32_899; i++) {
      const cells = columns.map((_, j) => {
        const sample = (i * (j + 1) % 257) - 128;
        return j % 2 ? 1e6 + sample / 8 : sample * 2 ** (j - 4);
      });
      mixed.push([i, ...cells].join(','));
    }
    const mixedPath = fixture(t, mixed.join('\n'));
    const once = await run(mixedPath, '1', '--dtype', 'float32');
    const repeated = await run(mixedPath, '3', '--dtype', 'float32');
    assert.deepEqual(repeated.statistics, once.statistics);
    assert.ok(repeated.runs.every(r => r.maximumBudgetFraction < 1));
  }
  assert.equal(report.runtime.tier, tier);
  assert.equal(report.runtime.wasmFlavor, wasmTierFlavor);
  assert.equal(report.dtype, 'float32');
  assert.equal(report.inputBytes, rows * 8 * 4);
  assert.equal(report.maxInputRounding, 0);
  assert.ok(report.maximumBudgetFraction < 1);
  const mean = (14285 * 21 + 10) / rows;
  const scale = Math.sqrt((14285 * 91 + 30) / rows - mean ** 2) / 8;
  for (const [i, stats] of report.statistics.entries()) {
    assert.equal(stats.mean, Math.fround(1e6 + (i % 2 ? -1 : 1) * mean / 8));
    assert.ok(Math.abs(stats.populationStd - scale) < 1e-6);
    for (const [j, v] of report.correlationMatrix[i].entries()) {
      assert.ok(Math.abs(v - ((i + j) % 2 ? -1 : 1)) < 1.1e-5);
    }
  }
  const small = fixture(t, [header, ...observations].join('\n'));
  await assert.rejects(run(small, '1', tier === 'native' ? 'wasm' : 'native'), /wrong backend/);
  await assert.rejects(run(small, '1', '--dtype', 'float32', '--dtype', 'float64'), /duplicate/);
  const rounded = fixture(t, [header, '0,100000000,2,3,4,5,6,7,8', '1,100000001,3,4,5,6,7,8,9'].join('\n'));
  await assert.rejects(run(rounded, '1', '--dtype', 'float32'), /temp_c must have finite, nonzero variation/);
  const overflow = fixture(t, [header, '0,1e40,2,3,4,5,6,7,8', observations[1]].join('\n'));
  await assert.rejects(run(overflow, '1', '--dtype', 'float32'), /overflows float32/);
  if (tier === 'wasm') {
    await assert.rejects(run(path, '2', 'wasm'), /Install the matching native/);
    const above = fixture(t, lines.join('\n'));
    await assert.rejects(run(above, '1', '--dtype', 'float32'), /Wasm preview limit/);
    const diagnostic = await run(above, '1', 'wasm', '--dtype', 'float32', '--diagnostic-wasm');
    assert.equal(diagnostic.diagnosticWasm, true);
  }
});

test('default reports remain uninstrumented; traced reports preserve numerical outputs', {
  skip: packageInstalled ? false : 'requires the standalone consumer installed from local archives',
}, async (t) => {
  const { tier } = await import('ndarx');
  const input = fixture(t, [header, ...observations].join('\n'));
  const runner = fileURLToPath(new URL('./run-worker.mjs', import.meta.url));
  const reports = [[], ['--trace-memory']].map((extra) => {
    const result = spawnSync(process.execPath, [runner, input, '2', tier, ...extra], {
      encoding: 'utf8', timeout: 15_000,
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  });
  assert.equal(reports[0].dtype, 'float64');
  assert.equal(reports[0].inputBytes, 2 * 8 * 8);
  const explicit = spawnSync(process.execPath, [runner, input, '2', tier, '--dtype', 'float32', '--trace-memory'],
    { encoding: 'utf8', timeout: 15_000 });
  assert.equal(explicit.status, 0, explicit.stderr);
  const single = JSON.parse(explicit.stdout);
  assert.equal(single.dtype, 'float32');
  assert.equal(single.inputBytes, 2 * 8 * 4);
  assert.deepEqual(single.statistics, reports[0].statistics);
  assert.equal(single.memoryTrace.samples.at(-1).iteration, 2);
  assert.equal(reports[0].memoryTrace, undefined);
  assert.deepEqual(reports[0].statistics, reports[1].statistics);
  assert.deepEqual(reports[0].correlationMatrix, reports[1].correlationMatrix);
  assert.deepEqual(Object.keys(reports[0].runs[0]), Object.keys(reports[1].runs[0]));
  assert.equal(reports[1].memoryTrace.kind, 'instrumented-memory-v1');
  assert.equal(reports[1].memoryTrace.samples[0].phase, 'beforeParse');
  assert.equal(reports[1].memoryTrace.samples.at(-1).phase, 'afterYield');
  assert.equal(reports[1].memoryTrace.samples.at(-1).iteration, 2);
  for (const report of [reports[1], single]) {
    for (const { stagesMs } of report.runs) {
      assert.equal(Object.hasOwn(stagesMs, 'statisticsCopy'), report.dtype === 'float32');
      assert.equal(Object.hasOwn(stagesMs, 'transposeView'), tier === 'wasm');
      assert.ok(stagesMs.transposeCopy >= 0);
      if (tier === 'wasm') assert.equal(stagesMs.transposeCopy, 0);
    }
    if (tier === 'wasm') {
      const settled = report.memoryTrace.samples.filter(sample => sample.phase === 'afterYield');
      assert.equal(settled.length, report.iterations);
      for (const sample of settled) {
        assert.ok(sample.wasmCreated > 0);
        assert.equal(sample.wasmUnregistered, sample.wasmCreated);
        assert.equal(sample.wasmOutstanding, 0);
      }
    }
  }
});

const workerUrl = (body) => new URL('data:text/javascript,' + encodeURIComponent(
  `import { parentPort } from 'node:worker_threads'; ${body}`,
));

test('bounded worker returns only the final report and samples its heartbeat', async () => {
  const report = await runBoundedWorker(workerUrl(`
    parentPort.postMessage({ type: 'memory-phase', sample: { phase: 'test', rss: 1 } });
    await new Promise(resolve => setTimeout(resolve, 50));
    parentPort.postMessage({ type: 'result', report: { answer: 42 } });
  `));
  assert.equal(report.answer, 42);
  assert.ok(report.mainThread.timerTicks > 0);
  assert.equal(report.mainThread.maximumAllowedRss, 1024 ** 3);
});

test('bounded worker enforces deadlines and preserves partial diagnostic phases on failure', async () => {
  // A deadline can expire before worker startup under emulation. Exercise the
  // partial trace separately with a worker that exits after sending one phase.
  await assert.rejects(runBoundedWorker(workerUrl('setInterval(() => {}, 1000);'), { timeoutMs: 500 }), {
    message: /deadline/,
    memoryTrace: [],
  });
  await assert.rejects(runBoundedWorker(workerUrl(''), { timeoutMs: 300_001 }), /deadline/);
  await assert.rejects(runBoundedWorker(workerUrl(`
    parentPort.postMessage({ type: 'memory-phase', sample: { phase: 'started', rss: 1 } });
  `)), {
    message: /without a report/,
    memoryTrace: [{ phase: 'started', rss: 1 }],
  });
});

test('bounded worker terminates when its timer observes the RSS limit', async () => {
  const original = process.memoryUsage;
  let calls = 0;
  process.memoryUsage = () => {
    const memory = original();
    return { ...memory, rss: ++calls === 1 ? memory.rss : 1024 ** 3 };
  };
  try {
    await assert.rejects(runBoundedWorker(workerUrl('setInterval(() => {}, 1000);')), /1 GiB process RSS safety limit/);
  } finally {
    process.memoryUsage = original;
  }
});

test('bounded worker rejects missing, duplicate and malformed results', async () => {
  for (const [body, message] of [
    ['', /without a report/],
    ['parentPort.postMessage({ type: "result", report: {} }); parentPort.postMessage({ type: "result", report: {} });', /duplicate/],
    ['parentPort.postMessage({ type: "memory-phase", sample: { phase: "bad", heldArray: [1] } });', /trace/],
    ['for (let i = 0; i < 129; i++) parentPort.postMessage({ type: "memory-phase", sample: { phase: "flood" } });', /trace/],
  ]) await assert.rejects(runBoundedWorker(workerUrl(body)), message);
});
