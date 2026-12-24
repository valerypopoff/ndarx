import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setImmediate } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { isMarkedAsUntransferable, parentPort } from 'node:worker_threads';
import { createMemoryTrace } from './memory-trace.mjs';
import { columnUnit, conditionColumns } from './condition-columns.mjs';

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
  try {
    return parseTelemetry(bytes, ArrayType);
  } finally {
    // The parser owns the file bytes, never the returned numerical storage.
    // Release the full-file buffer before loading the backend, even on error.
    // A small pooled Buffer may share its backing with unrelated data.
    if (bytes.byteLength === bytes.buffer.byteLength && !isMarkedAsUntransferable(bytes.buffer)) {
      bytes.buffer.transfer(0);
    }
  }
}

function parseTelemetry(bytes, ArrayType) {
  const dtype = ArrayType === Float32Array ? 'float32' : 'float64';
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
  return { rows, values, maxInputRounding };
}

// Compensate the plain-JS oracle independently of ndarx's reduction order.
function add(sums, corrections, j, term) {
  const y = term - corrections[j];
  const next = sums[j] + y;
  corrections[j] = (next - sums[j]) - y;
  sums[j] = next;
}

// A finite binary64 magnitude is an integer multiple of 2^-1074.
// Positive bit patterns sort in numerical order, including subnormals.
const fraction = (1n << 52n) - 1n;
function magnitude(bits) {
  const exponent = bits >> 52n;
  return exponent ? ((bits & fraction) | (1n << 52n)) << (exponent - 1n) : bits;
}

// Round sqrt(square) / count in those units. Compare squared midpoints
// exactly so neither division nor the square root incurs double rounding.
function roundedRoot(square, count) {
  let lo = 0n, hi = 0x7ff0000000000000n;
  while (hi - lo > 1n) {
    const mid = (lo + hi) >> 1n;
    const scaled = magnitude(mid) * count;
    if (scaled * scaled <= square) lo = mid;
    else hi = mid;
  }
  const midpoint = (magnitude(lo) + magnitude(hi)) * count;
  const difference = 4n * square - midpoint * midpoint;
  const bits = difference > 0n || (difference === 0n && (lo & 1n)) ? hi : lo;
  return new Float64Array(BigUint64Array.of(bits).buffer)[0];
}

// Accumulate before conditioning overwrites the input. Keep a common
// exponent per column so ordinary integer readings need small BigInts.
function exactMoments(values, rows, j) {
  const bits = new BigUint64Array(values.buffer, values.byteOffset, values.length);
  let sum = 0n, squares = 0n, shift = 2045n;
  for (let i = j; i < values.length; i += width) {
    if (values[i] === 0) continue;
    const word = bits[i];
    const exponent = (word >> 52n) & 2047n;
    const power = exponent ? exponent - 1n : 0n;
    if (power < shift) {
      sum <<= shift - power;
      squares <<= 2n * (shift - power);
      shift = power;
    }
    const mantissa = (word & fraction) | (exponent ? 1n << 52n : 0n);
    const x = mantissa << (power - shift);
    sum += values[i] < 0 ? -x : x;
    squares += x * x;
  }
  const n = BigInt(rows);
  const mean = roundedRoot((sum * sum) << (2n * shift), n);
  const scale = roundedRoot((n * squares - sum * sum) << (2n * shift), n);
  return { mean: sum < 0n ? -mean : mean, scale };
}

// Only refine roundoff-sized discrepancies. Check both independent
// floating-point paths before using the exact result for reporting.
export function roundingFraction(name, actual, reference, exact, scale) {
  // Apply the reduction allowance to the spread, not the offset.
  // Multiply before adding so the limit stays finite near MAX_VALUE.
  const limit = Number.EPSILON * Math.abs(exact) + 8 * Number.EPSILON * scale;
  const error = Math.max(Math.abs(actual - exact), Math.abs(reference - exact));
  assert.ok(error < limit, `independent numeric oracle mismatch for ${name}: ${error} (rounding limit ${limit})`);
  return error / limit;
}

export function referenceStatistics(values, rows) {
  const means = new Float64Array(width);
  const residualMeans = new Float64Array(width);
  const deviations = new Float64Array(width);
  const correlation = new Float64Array(width * width);
  const corrections = new Float64Array(correlation.length);
  const varies = new Uint8Array(width);
  const units = new Float64Array(width);
  const anchors = Float64Array.from(values.slice(0, width));
  // Center independently on the observation closest to zero (or zero
  // when signs differ). Keep the sum of squares in scaled units until
  // after taking the square root.
  for (let i = 0; i < values.length; i++) {
    const j = i % width;
    if (values[i] !== values[j]) varies[j] = 1;
    if ((values[i] < 0) !== (anchors[j] < 0)) anchors[j] = 0;
    else if (Math.abs(values[i]) < Math.abs(anchors[j])) anchors[j] = values[i];
    units[j] = Math.max(units[j], Math.abs(values[i]));
  }
  for (let j = 0; j < width; j++) {
    assert.ok(varies[j], `${columns[j]} must have finite, nonzero variation`);
    units[j] = columnUnit(units[j]);
  }
  const shifted = (i, j) => values[i] / units[j] - anchors[j] / units[j];
  for (let i = 0; i < values.length; i++) {
    const j = i % width;
    add(residualMeans, corrections, j, shifted(i, j));
  }
  for (let j = 0; j < width; j++) {
    residualMeans[j] /= rows;
    means[j] = (anchors[j] / units[j] + residualMeans[j]) * units[j];
  }
  // Do not subtract the rounded, reconstructed mean. The midpoint of
  // adjacent representable inputs can round to either endpoint.
  const residual = (i, j) => shifted(i, j) - residualMeans[j];
  corrections.fill(0);
  for (let i = 0; i < values.length; i++) {
    const j = i % width;
    const delta = residual(i, j);
    add(deviations, corrections, j, delta * delta);
  }
  for (let j = 0; j < width; j++) {
    deviations[j] = Math.sqrt(deviations[j] / rows);
    const scale = deviations[j] * units[j];
    assert.ok(Number.isFinite(means[j]) && Number.isFinite(scale) && scale > 0,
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
  for (let j = 0; j < width; j++) {
    deviations[j] *= units[j];
    residualMeans[j] *= units[j];
  }
  return { means, anchors, residualMeans, deviations, correlation };
}

const workspaceThreshold = 32_768;
// Limit each Float32 block to 512 KiB where repeated 1 MiB arrays caused
// RSS spikes. The original path has a lower peak on a single allowed CPU.
const compactBlocks = process.platform === 'linux' && process.arch === 'x64'
  && process.versions.node.startsWith('24.') && availableParallelism() > 1;
const blockRows = compactBlocks ? 16_384 : workspaceThreshold;

function packStatistics(values, rows) {
  // Write the eight contiguous channel vectors in one scan. This avoids
  // importing the whole row-major file just to transpose it once.
  assert.equal(width, 8);
  const out = new Float32Array(values.length);
  for (let i = 0, k = 0; i < rows; i++, k += width) {
    out[i] = values[k];
    out[rows + i] = values[k + 1];
    out[2 * rows + i] = values[k + 2];
    out[3 * rows + i] = values[k + 3];
    out[4 * rows + i] = values[k + 4];
    out[5 * rows + i] = values[k + 5];
    out[6 * rows + i] = values[k + 6];
    out[7 * rows + i] = values[k + 7];
  }
  return out;
}

function blockedCorrelation(ops, typed, values, rows, means, scales) {
  if (compactBlocks && ops.withFloat32Scope) {
    // Older preview packages expose the scope without the fused operation.
    const gram = ops.withFloat32Scope(s => s.standardizedGram?.(
      values, ops.toTypedArray(means), ops.toTypedArray(scales)));
    if (gram) return typed(ops.divide(typed(ops.fromFloat32Array(gram, [width, width])), rows));
  }
  let sum;
  for (let start = 0; start < rows; start += blockRows) {
    const count = Math.min(blockRows, rows - start);
    const slice = values.subarray(start * width, (start + count) * width);
    const block = typed(ops.fromFloat32Array(slice, [count, width]));
    const centered = typed(ops.subtract(block, means));
    const normalized = typed(ops.divide(centered, scales));
    const product = typed(ops.matmul(normalized.T, normalized));
    sum = sum ? typed(ops.add(sum, product)) : product;
  }
  // The final block can be shorter. Divide the accumulated products once.
  return typed(ops.divide(sum, rows));
}

function calculate(ndarx, values, rows, { units, origins, moments }, reference, trace, iteration, scope, workspace) {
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
  const ops = scope ?? ndarx;
  const typed = (array) => {
    // Each scope accepts only handles of its own precision. Check the
    // concrete dtype on the direct path and every exported buffer on both.
    if (!scope) assert.equal(array.dtype, dtype, 'unexpected intermediate precision');
    return array;
  };
  const exportValues = array => {
    const result = scope ? scope.read(array) : ndarx.toTypedArray(typed(array));
    assert.ok(result instanceof arrayType(dtype));
    return result;
  };
  const from = scope?.from ?? (single ? ndarx.fromFloat32Array : ndarx.fromFloat64Array);
  let samples;
  let lines = workspace?.lines;
  if (lines) {
    stagesMs.inputCopy = 0;
    if (single) stagesMs.statisticsCopy = 0;
  } else if (workspace && single && compactBlocks) {
    const packed = timed('statisticsCopy', () => packStatistics(values, rows));
    try {
      lines = timed('inputCopy', () => typed(from(packed, [width, rows])));
      workspace.lines = lines;
      // Each view shares the statistics input. A whole-vector mean uses
      // the dense Float32 pairwise kernel instead of strided axis reads.
      workspace.channels = columns.map((_, j) => typed(lines.getItem(`${j},:`)));
    } finally {
      // The import owns its copy. Release only this private scratch buffer.
      packed.buffer.transfer(0);
    }
  } else {
    samples = timed('inputCopy', () => typed(from(values, [rows, width])));
    // Retain only the contiguous statistics input across native iterations.
    lines = single ? timed('statisticsCopy', () =>
      scope ? scope.copy(scope.transpose(samples)) : typed(samples.T.copy())) : samples;
    if (workspace) workspace.lines = lines;
  }
  const axis = single ? 1 : 0;
  const columnMeans = timed('mean', () => {
    if (scope) return scope.meanAlong(lines, axis);
    if (workspace?.channels) {
      const means = Float32Array.from(workspace.channels, channel => ndarx.mean(channel));
      return typed(from(means, [width]));
    }
    return typed(ndarx.mean(lines, { axis }));
  });
  const columnScales = timed('std', () => scope ? scope.stdAlong(lines, axis) : typed(ndarx.std(lines, { axis })));
  const deviations = exportValues(columnScales);
  assert.ok(deviations.every(scale => Number.isFinite(scale) && scale > 0), 'invalid population scale');
  let actual;
  if (workspace) {
    stagesMs.transposeCopy = 0;
    actual = single
      ? timed('blockCorrelation', () => blockedCorrelation(ops, typed, values, rows, columnMeans, columnScales))
      : timed('corrcoef', () => typed(ndarx.corrcoef(lines)));
  } else {
    const standardized = timed('standardize', () => {
      const centered = typed(ops.subtract(samples, columnMeans));
      trace?.capture('standardize.subtract', iteration);
      return typed(ops.divide(centered, columnScales));
    });
    // Wasm releases the view and its owner together at iteration exit.
    // Keep the native copy, which had lower peak RSS than a native view.
    if (scope) stagesMs.transposeCopy = 0;
    const transposed = scope ? timed('transposeView', () => scope.transpose(standardized))
      : timed('transposeCopy', () => typed(standardized.T.copy()));
    actual = timed('correlationMatmul', () => ops.divide(typed(ops.matmul(transposed, standardized)), rows));
  }
  const means = exportValues(columnMeans);
  const correlation = exportValues(actual);
  assert.equal(means.length, width);
  assert.equal(deviations.length, width);
  assert.equal(correlation.length, width * width);
  let maximumError = 0;
  let maximumBudgetFraction = 0;
  let maximumRoundingCorrection = 0;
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
      const residual = (origins[j] * units[j] - reference.anchors[j]) + means[j] * units[j];
      const bias = Math.abs(residual - reference.residualMeans[j]) / reference.deviations[j];
      assert.ok(bias < 1e-5, `${columns[j]} centering exceeds Float32 budget`);
      maximumBudgetFraction = Math.max(maximumBudgetFraction, bias / 1e-5);
    }
    means[j] = (means[j] + origins[j]) * units[j];
    deviations[j] *= units[j];
    assert.ok(Number.isFinite(deviations[j]) && deviations[j] > 0, 'invalid reported population scale');
    const scale = reference.deviations[j];
    const exact = moments[j];
    if (exact) {
      maximumBudgetFraction = Math.max(maximumBudgetFraction,
        roundingFraction('mean', means[j], reference.means[j], exact.mean, exact.scale),
        roundingFraction('scale', deviations[j], scale, exact.scale, exact.scale));
      maximumRoundingCorrection = Math.max(maximumRoundingCorrection,
        Math.abs(exact.mean - means[j]), Math.abs(exact.scale - deviations[j]));
      means[j] = exact.mean;
      deviations[j] = exact.scale;
      continue;
    }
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
    maximumError, maximumBudgetFraction, maximumRoundingCorrection,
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
  // Eight epsilons can approach the absolute 1e-6 budget from 2^29
  // onward. Leave ordinary telemetry and all Float32 work unchanged.
  const moments = columns.map((_, j) => dtype === 'float64'
    && Math.max(Math.abs(reference.means[j]), reference.deviations[j]) >= 2 ** 29
    ? exactMoments(values, rows, j) : undefined);
  const oracleMs = performance.now() - oracleStarted;
  trace?.capture('afterOracle');
  const shiftStarted = performance.now();
  const transform = { units: new Float64Array(width), origins: new Float64Array(width), moments };
  conditionColumns(values, width, j => new RangeError(`${columns[j]} must have finite, nonzero variation`), transform);
  const shiftMs = performance.now() - shiftStarted;
  const memoryBefore = await settleAndSample();
  trace?.capture('beforeIterations');
  const runs = [];
  let result;
  const withScope = ndarx.tier === 'wasm' && (dtype === 'float32' ? ndarx.withFloat32Scope : ndarx.withFloat64Scope);
  const workspace = ndarx.tier === 'native' && iterations > 1 && rows > workspaceThreshold ? {} : undefined;
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const numericStarted = performance.now();
    const run = scope => calculate(ndarx, values, rows, transform, reference, trace, iteration + 1, scope, workspace);
    result = withScope ? withScope(run) : run();
    const numericMs = performance.now() - numericStarted;
    runs.push({
      numericMs,
      stagesMs: result.stagesMs,
      maximumError: result.maximumError,
      maximumRoundingCorrection: result.maximumRoundingCorrection,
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
    maximumRoundingCorrection: Math.max(...runs.map(run => run.maximumRoundingCorrection)),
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
