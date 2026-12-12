import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setImmediate } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parentPort } from 'node:worker_threads';
import { createMemoryTrace } from './memory-trace.mjs';

export const columns = [
  'temp_c', 'pressure_bar', 'vibration_mm_s', 'power_kw',
  'flow_l_min', 'humidity_pct', 'current_a', 'speed_rpm',
];
const width = columns.length;

// Deliberately a bounded, unquoted numeric CSV format, not a general CSV parser.
function arrayType(dtype) {
  if (dtype === 'float32') return Float32Array;
  if (dtype === 'float64') return Float64Array;
  throw new TypeError('dtype must be float32 or float64');
}

export function readTelemetry(input, dtype = 'float64') {
  const ArrayType = arrayType(dtype);
  assert.ok(statSync(input).size <= 256 * 1024 * 1024, 'CSV exceeds the 256 MiB limit');
  // Keep the file as bytes. Decoding the whole file and splitting a million
  // rows leaves a large temporary JS heap competing with native arrays.
  const bytes = readFileSync(input);
  let end = bytes.length;
  while (end && (bytes[end - 1] === 32 || (bytes[end - 1] >= 9 && bytes[end - 1] <= 13))) end--;
  const csv = bytes.subarray(0, end);
  const headerEnd = csv.indexOf(10);
  assert.ok(headerEnd >= 0 && csv.toString('utf8', 0, headerEnd).replace(/\r$/, '') ===
    ['sample_id', ...columns].join(','), 'unexpected CSV header');
  // Count LF bytes first to allocate the exact input shape. Only decode one
  // row at a time and retain at most one extra field for width validation.
  let rows = 0;
  for (let i = headerEnd; i !== -1; i = csv.indexOf(10, i + 1)) {
    if (++rows > 1_000_000) assert.fail('expected 2..1000000 observations');
  }
  assert.ok(rows >= 2, 'expected 2..1000000 observations');
  const values = new ArrayType(rows * width);
  let maxInputRounding = 0;
  let start = headerEnd + 1;
  for (let row = 0; row < rows; row += 1) {
    const next = row === rows - 1 ? csv.length : csv.indexOf(10, start);
    const fields = csv.toString('utf8', start, next).split(',', width + 2);
    start = next + 1;
    if (fields.length !== width + 1) assert.fail(`row ${row} width`);
    if (fields[0] !== String(row)) assert.fail(`row ${row} sample_id`);
    for (let column = 0; column < width; column += 1) {
      const field = fields[column + 1];
      if (!field.trim()) assert.fail(`row ${row}, column ${column} is empty`);
      const value = Number(field);
      if (!Number.isFinite(value)) assert.fail(`row ${row}, column ${column} is not finite`);
      const represented = dtype === 'float32' ? Math.fround(value) : value;
      if (!Number.isFinite(represented)) assert.fail(`row ${row}, column ${column} overflows ${dtype}`);
      maxInputRounding = Math.max(maxInputRounding, Math.abs(value - represented));
      values[row * width + column] = represented;
    }
  }
  // The raw CSV and split strings are not retained during numerical work.
  return { rows, values, maxInputRounding };
}

// Compensate the plain-JS oracle independently of ndarx's reduction order.
function add(sums, corrections, j, term) {
  const y = term - corrections[j];
  const next = sums[j] + y;
  corrections[j] = (next - sums[j]) - y;
  sums[j] = next;
}

export function referenceStatistics(values, rows) {
  const means = new Float64Array(width);
  const residualMeans = new Float64Array(width);
  const deviations = new Float64Array(width);
  const correlation = new Float64Array(width * width);
  const corrections = new Float64Array(correlation.length);
  const varies = new Uint8Array(width);
  for (let i = 0; i < values.length; i++) {
    const j = i % width;
    if (values[i] !== values[j]) varies[j] = 1;
    add(residualMeans, corrections, j, values[i] - values[j]);
  }
  for (let j = 0; j < width; j++) {
    assert.ok(varies[j], `${columns[j]} must have finite, nonzero variation`);
    residualMeans[j] /= rows;
    means[j] = values[j] + residualMeans[j];
  }
  // Do not subtract the rounded, reconstructed mean. The midpoint of
  // adjacent representable inputs can round to either endpoint.
  const residual = (i, j) => (values[i] - values[j]) - residualMeans[j];
  corrections.fill(0);
  for (let i = 0; i < values.length; i++) {
    const j = i % width;
    const delta = residual(i, j);
    add(deviations, corrections, j, delta * delta);
  }
  for (let j = 0; j < width; j++) {
    deviations[j] = Math.sqrt(deviations[j] / rows);
    assert.ok(Number.isFinite(means[j]) && Number.isFinite(deviations[j]) && deviations[j] > 0,
      `${columns[j]} must have finite, nonzero variation`);
  }
  corrections.fill(0);
  const z = new Float64Array(width);
  for (let row = 0; row < rows; row++) {
    for (let j = 0; j < width; j++) z[j] = residual(row * width + j, j) / deviations[j];
    for (let a = 0; a < width; a++) {
      for (let b = 0; b < width; b++) add(correlation, corrections, a * width + b, z[a] * z[b]);
    }
  }
  for (let i = 0; i < correlation.length; i++) correlation[i] /= rows;
  return { means, residualMeans, deviations, correlation };
}

function calculate(ndarx, values, rows, origins, reference, trace, iteration) {
  const stagesMs = {};
  const timed = (name, operation) => {
    const started = performance.now();
    const value = operation();
    stagesMs[name] = performance.now() - started;
    trace?.capture(name, iteration);
    return value;
  };
  const single = values instanceof Float32Array;
  const dtype = single ? 'float32' : 'float64';
  const typed = (array) => {
    assert.equal(array.dtype, dtype, 'unexpected intermediate precision');
    return array;
  };
  const exportValues = array => {
    const result = ndarx.toTypedArray(typed(array));
    assert.ok(result instanceof arrayType(dtype));
    return result;
  };
  const from = single ? ndarx.fromFloat32Array : ndarx.fromFloat64Array;
  const samples = timed('inputCopy', () => typed(from(values, [rows, width])));
  // Keep the original orientation for broadcasting and the final product.
  const lines = single ? timed('statisticsCopy', () => typed(samples.T.copy())) : samples;
  const axis = single ? 1 : 0;
  const columnMeans = timed('mean', () => typed(ndarx.mean(lines, { axis })));
  const columnScales = timed('std', () => typed(ndarx.std(lines, { axis })));
  const deviations = exportValues(columnScales);
  assert.ok(deviations.every(scale => Number.isFinite(scale) && scale > 0), 'invalid population scale');
  const standardized = timed('standardize', () => {
    const centered = typed(ndarx.subtract(samples, columnMeans));
    trace?.capture('standardize.subtract', iteration);
    return typed(ndarx.divide(centered, columnScales));
  });
  // Dense transpose matmul is supported, but the no-copy CSV variant had much
  // higher ordinary peak RSS. Keep the accepted application control until a
  // memory-safe improvement is demonstrated; this is not a kernel limitation.
  const transposed = timed('transposeCopy', () => typed(standardized.T.copy()));
  const actual = timed('correlationMatmul', () => ndarx.divide(typed(ndarx.matmul(transposed, standardized)), rows));
  const means = exportValues(columnMeans);
  const correlation = exportValues(actual);
  assert.equal(means.length, width);
  assert.equal(deviations.length, width);
  assert.equal(correlation.length, width * width);
  let maximumError = 0;
  let maximumBudgetFraction = 0;
  function check(name, actual, expected, budget) {
    const error = Math.abs(actual - expected);
    assert.ok(error < budget, `independent numeric oracle mismatch for ${name}: ${error} (limit ${budget})`);
    maximumBudgetFraction = Math.max(maximumBudgetFraction, error / budget);
    maximumError = Math.max(maximumError, error);
  }
  for (let j = 0; j < width; j++) {
    if (single) {
      // Check the shifted center separately. Relative error on the
      // reconstructed mean can hide an error larger than the whole spread.
      const bias = Math.abs(means[j] - reference.residualMeans[j]) / reference.deviations[j];
      assert.ok(bias < 1e-5, `${columns[j]} centering exceeds Float32 budget`);
      maximumBudgetFraction = Math.max(maximumBudgetFraction, bias / 1e-5);
    }
    means[j] += origins[j];
    const scale = reference.deviations[j];
    check('mean', means[j], reference.means[j], single
      ? 1e-5 * scale + 2 ** -23 * Math.abs(reference.means[j]) + 1e-6 : 1e-6);
    check('scale', deviations[j], scale, single ? 1e-5 * scale : 1e-6);
  }
  for (let i = 0; i < correlation.length; i++) {
    const target = reference.correlation[i];
    check('correlation', correlation[i], target, single ? 1e-6 + 1e-5 * Math.abs(target) : 1e-6);
  }
  const statistics = columns.map((column, i) => ({
    column, mean: means[i], populationStd: deviations[i],
  }));
  const pairs = [];
  for (let j = 0; j < width; j += 1) {
    for (let k = j + 1; k < width; k += 1) {
      pairs.push({ columns: [columns[j], columns[k]], correlation: correlation[j * width + k] });
    }
  }
  pairs.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));
  return {
    stagesMs,
    maximumError, maximumBudgetFraction,
    statistics,
    correlationMatrix: Array.from({ length: width }, (_, i) => Array.from(correlation.subarray(i * width, (i + 1) * width))),
    strongestCorrelations: pairs.slice(0, 5),
    memoryWhileArraysLive: process.memoryUsage(),
  };
}

async function settleAndSample() {
  // The caller's numerical locals have gone out of scope. Give backend
  // finalizers turns to run; GC is optional and its use is recorded explicitly.
  await setImmediate();
  global.gc?.();
  await setImmediate();
  global.gc?.();
  await setImmediate();
  return process.memoryUsage();
}

export async function analyzeCsv(input, iterations = 3, expectedTier, { dtype = 'float64', memoryTrace = false, onMemorySample, diagnosticWasm = false } = {}) {
  assert.ok(input && Number.isSafeInteger(iterations) && iterations >= 1 && iterations <= 10,
    'Usage: node analyze.mjs <input.csv> [iterations: 1..10] [native|wasm] [--dtype float32|float64] [--trace-memory] [--diagnostic-wasm]');
  assert.ok(expectedTier === undefined || expectedTier === 'native' || expectedTier === 'wasm',
    'expected backend must be native or wasm');
  assert.equal(typeof memoryTrace, 'boolean', 'memoryTrace must be boolean');
  assert.ok(onMemorySample === undefined || typeof onMemorySample === 'function', 'onMemorySample must be a function');
  arrayType(dtype);
  assert.ok(diagnosticWasm === false || (diagnosticWasm === true && expectedTier === 'wasm'),
    'diagnostic access requires explicit wasm');
  const trace = memoryTrace ? createMemoryTrace(onMemorySample) : undefined;
  const started = performance.now();
  trace?.capture('beforeParse');
  const { rows, values, maxInputRounding } = readTelemetry(input, dtype);
  const parseMs = performance.now() - started;
  trace?.capture('afterParse');
  const loadStarted = performance.now();
  let ndarx;
  trace?.install();
  try {
    ndarx = await import('ndarx');
  } finally {
    trace?.restore();
  }
  const loadMs = performance.now() - loadStarted;
  const loaded = trace?.capture('afterLoad');
  if (expectedTier) assert.equal(ndarx.tier, expectedTier, 'package loaded the wrong backend');
  if (trace && ndarx.tier === 'wasm') {
    assert.ok(loaded.wasmRegistries === 1 && loaded.wasmMemoryBytes > 0,
      'Wasm trace requires a fresh worker and the expected generated binding');
  }
  if (ndarx.tier === 'wasm' && !diagnosticWasm && rows * iterations > 100_000) {
    throw new RangeError('CSV Wasm preview limit is 100000 rows across iterations. Install the matching native archive for larger jobs.');
  }
  const oracleStarted = performance.now();
  const reference = referenceStatistics(values, rows);
  const oracleMs = performance.now() - oracleStarted;
  trace?.capture('afterOracle');
  const origins = values.slice(0, width);
  const shiftStarted = performance.now();
  for (let i = 0; i < values.length; i++) values[i] -= origins[i % width];
  const shiftMs = performance.now() - shiftStarted;
  const memoryBefore = await settleAndSample();
  trace?.capture('beforeIterations');
  const runs = [];
  let result;
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const numericStarted = performance.now();
    result = calculate(ndarx, values, rows, origins, reference, trace, iteration + 1);
    const numericMs = performance.now() - numericStarted;
    runs.push({
      numericMs,
      stagesMs: result.stagesMs,
      maximumError: result.maximumError,
      maximumBudgetFraction: result.maximumBudgetFraction,
      memoryWhileArraysLive: result.memoryWhileArraysLive,
      memoryAfterYield: await settleAndSample(),
    });
    trace?.capture('afterYield', iteration + 1);
  }
  return {
    task: 'telemetry-correlation',
    dtype, maxInputRounding, diagnosticWasm, shiftMs, inputBytes: values.byteLength,
    maximumBudgetFraction: Math.max(...runs.map(run => run.maximumBudgetFraction)),
    rows,
    columns,
    iterations,
    runtime: {
      node: process.version,
      platform: process.platform,
      architecture: process.arch,
      packageEntry: import.meta.resolve('ndarx'),
      tier: ndarx.tier,
      wasmFlavor: ndarx.wasmTierFlavor,
      buildIdentity: ndarx.showRuntime().package.buildIdentity,
      explicitGc: typeof global.gc === 'function',
    },
    parseMs,
    loadMs,
    oracleMs,
    elapsedMs: performance.now() - started,
    memoryBefore,
    runs,
    maximumError: Math.max(...runs.map((run) => run.maximumError)),
    statistics: result.statistics,
    correlationMatrix: result.correlationMatrix,
    strongestCorrelations: result.strongestCorrelations,
    ...(trace ? { memoryTrace: trace.report() } : {}),
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(3);
  const iterations = args.length && !args[0].startsWith('--') ? Number(args.shift()) : 3;
  const tier = args.length && !args[0].startsWith('--') ? args.shift() : undefined;
  let dtype = 'float64';
  const seen = new Set();
  while (args.length) {
    const option = args.shift();
    assert.ok(!seen.has(option), 'duplicate analyzer argument');
    seen.add(option);
    if (option === '--dtype') {
      assert.ok(args.length, 'missing dtype');
      dtype = args.shift();
    } else assert.ok(['--trace-memory', '--diagnostic-wasm'].includes(option), 'unexpected analyzer argument');
  }
  const report = await analyzeCsv(process.argv[2], iterations, tier, {
    dtype, memoryTrace: seen.has('--trace-memory'), diagnosticWasm: seen.has('--diagnostic-wasm'),
    onMemorySample: (sample) => parentPort?.postMessage({ type: 'memory-phase', sample }),
  });
  if (parentPort) parentPort.postMessage({ type: 'result', report });
  else console.log(JSON.stringify(report, null, 2));
}
