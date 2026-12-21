/**
 * Bounded, independently-oracled cases for the report-only peer/workflow
 * diagnostic. These intentionally do not extend the protected NumPy scorecard:
 * the peer inventory, output contracts and scenario labels are different.
 */
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  createPreprocessDemoSamples,
  PREPROCESS_COLUMN_COUNT,
  PREPROCESS_PROJECTION_WEIGHTS,
  PREPROCESS_PROJECTION_WIDTH,
} from '../examples/preprocess-contract.mjs';

export const WORKFLOW_DIAGNOSTIC_CASE_SCHEMA = 1;
export const WORKFLOW_COLUMN_COUNT = PREPROCESS_COLUMN_COUNT;
export const WORKFLOW_PROJECTION_WIDTH = PREPROCESS_PROJECTION_WIDTH;
export const WORKFLOW_PROJECTION_WEIGHTS = PREPROCESS_PROJECTION_WEIGHTS;

const freezeCase = (value) => Object.freeze({ dtype: 'float64', ...value });

export const WORKFLOW_DIAGNOSTIC_CASES = Object.freeze([
  freezeCase({ id: 'roundtrip-100k', kind: 'operation', operation: 'roundtrip', size: 100_000, profile: 'smoke' }),
  freezeCase({ id: 'roundtrip-1m', kind: 'operation', operation: 'roundtrip', size: 1_000_000, profile: 'full' }),
  freezeCase({ id: 'add-1k', kind: 'operation', operation: 'add', size: 1_000, profile: 'full' }),
  freezeCase({ id: 'add-100k', kind: 'operation', operation: 'add', size: 100_000, profile: 'smoke' }),
  freezeCase({ id: 'add-1m', kind: 'operation', operation: 'add', size: 1_000_000, profile: 'full' }),
  freezeCase({ id: 'sum-1k', kind: 'operation', operation: 'sum', size: 1_000, profile: 'full' }),
  freezeCase({ id: 'sum-100k', kind: 'operation', operation: 'sum', size: 100_000, profile: 'smoke' }),
  freezeCase({ id: 'sum-1m', kind: 'operation', operation: 'sum', size: 1_000_000, profile: 'full' }),
  freezeCase({ id: 'sum-10m', kind: 'operation', operation: 'sum', size: 10_000_000, profile: 'full' }),
  freezeCase({ id: 'concatenate-2x100k', kind: 'operation', operation: 'concatenate', size: 100_000, profile: 'smoke' }),
  freezeCase({ id: 'matmul-256', kind: 'operation', operation: 'matmul', size: 256, profile: 'smoke' }),
  freezeCase({ id: 'matmul-512', kind: 'operation', operation: 'matmul', size: 512, profile: 'full' }),
  freezeCase({ id: 'preprocess-inline-1k', kind: 'workflow', scenario: 'inline', rows: 1_000, profile: 'smoke' }),
  freezeCase({ id: 'preprocess-inline-10k', kind: 'workflow', scenario: 'inline', rows: 10_000, profile: 'full' }),
  freezeCase({ id: 'preprocess-inline-100k', kind: 'workflow', scenario: 'inline', rows: 100_000, profile: 'full' }),
  freezeCase({ id: 'preprocess-worker-1k', kind: 'workflow', scenario: 'owned-worker', rows: 1_000, profile: 'full' }),
  freezeCase({ id: 'preprocess-worker-10k', kind: 'workflow', scenario: 'owned-worker', rows: 10_000, profile: 'full' }),
  freezeCase({ id: 'preprocess-worker-100k', kind: 'workflow', scenario: 'owned-worker', rows: 100_000, profile: 'full' }),
  ...['full', 'summary'].flatMap(outputMode => ['inline', 'owned-worker'].map(scenario =>
    freezeCase({ id: `batch-${outputMode}-${scenario === 'inline' ? 'inline' : 'worker'}-1k`,
      kind: 'workflow', task: 'batch-projection', outputMode, scenario, rows: 1_000, profile: 'full' }))),
]);

// Explicit selection keeps existing Float64 profiles and peer schedules stable.
const singlePrecisionCases = WORKFLOW_DIAGNOSTIC_CASES
  .filter(({ id }) => ['roundtrip-100k', 'roundtrip-1m', 'sum-1m', 'sum-10m', 'add-100k',
    'matmul-256', 'batch-full-inline-1k'].includes(id))
  .map(item => freezeCase({ ...item, id: item.id + '-f32', dtype: 'float32' }));
// Explicit selection only. The original cases retain their unconditioned
// inputs and full projection export for historical comparisons.
export const CONDITIONED_WORKFLOW_CASES = Object.freeze(WORKFLOW_DIAGNOSTIC_CASES
  .filter(item => item.kind === 'workflow' && (item.rows === 100_000 || item.task === 'batch-projection'))
  .map(item => freezeCase({ ...item, id: 'conditioned-' + item.id, conditioned: true })));
const CASE_BY_ID = new Map([...WORKFLOW_DIAGNOSTIC_CASES, ...singlePrecisionCases, ...CONDITIONED_WORKFLOW_CASES]
  .map((benchmarkCase) => [benchmarkCase.id, benchmarkCase]));
const MAX_ELEMENTS = 10_000_000;
const MAX_ROWS = Math.floor(MAX_ELEMENTS / WORKFLOW_COLUMN_COUNT);
const DEFAULT_TOLERANCE = Object.freeze({ absolute: 1e-9, relative: 1e-10 });

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function checksum(values) {
  const view = ArrayBuffer.isView(values)
    ? Buffer.from(values.buffer, values.byteOffset, values.byteLength)
    : Buffer.from(JSON.stringify(values));
  return createHash('sha256').update(view).digest('hex');
}

function makeVector(length, salt) {
  assert(Number.isSafeInteger(length) && length > 0 && length <= MAX_ELEMENTS,
    `vector length must be a positive safe integer up to ${MAX_ELEMENTS}`);
  const values = new Float64Array(length);
  for (let index = 0; index < length; index += 1) {
    // Deliberately non-monotonic values avoid accidentally granting an
    // implementation a special arange/sum fast path while remaining exactly
    // reproducible in the independent oracle.
    const cycle = ((index * (salt * 17 + 11)) % 997) - 498;
    values[index] = ((index % 251) - 125) * 0.125 + cycle * 0.0009765625 + salt * 0.03125;
  }
  return values;
}

export function createPreprocessSamples(rows) {
  assert(Number.isSafeInteger(rows) && rows > 0 && rows <= MAX_ROWS,
    `preprocess rows must be a positive safe integer up to ${MAX_ROWS}`);
  return createPreprocessDemoSamples(rows);
}

function flattenNested(value, target = []) {
  if (Array.isArray(value)) {
    for (const entry of value) flattenNested(entry, target);
  } else {
    assert(typeof value === 'number', 'peer output contains a non-numeric value');
    target.push(value);
  }
  return target;
}

export function flatFloat64(value) {
  if (value instanceof Float64Array) return new Float64Array(value);
  if (ArrayBuffer.isView(value)) return Float64Array.from(value);
  if (typeof value === 'number') return Float64Array.of(value);
  return Float64Array.from(flattenNested(value));
}

function operationOracle(benchmarkCase, inputs) {
  const { operation } = benchmarkCase;
  if (operation === 'roundtrip') return { values: Float64Array.from(inputs.source), shape: [inputs.source.length] };
  if (operation === 'add') {
    const output = new Float64Array(inputs.left.length);
    for (let index = 0; index < output.length; index += 1) output[index] = inputs.left[index] + inputs.right[index];
    return { values: output, shape: [output.length] };
  }
  if (operation === 'sum') {
    let total = 0;
    for (const value of inputs.source) total += value;
    return { values: Float64Array.of(total), shape: [] };
  }
  if (operation === 'concatenate') {
    const output = new Float64Array(inputs.left.length + inputs.right.length);
    output.set(inputs.left);
    output.set(inputs.right, inputs.left.length);
    return { values: output, shape: [2, inputs.left.length] };
  }
  if (operation === 'matmul') {
    const size = benchmarkCase.size;
    const output = new Float64Array(size * size);
    for (let row = 0; row < size; row += 1) {
      for (let column = 0; column < size; column += 1) {
        let total = 0;
        for (let inner = 0; inner < size; inner += 1) {
          total += inputs.left[(row * size) + inner] * inputs.right[(inner * size) + column];
        }
        output[(row * size) + column] = total;
      }
    }
    return { values: output, shape: [size, size] };
  }
  throw new Error(`unknown operation diagnostic case ${operation}`);
}

// Keep expected outputs independent of both the measured adapter and
// the reduction order used by its backend.
function compensatedMean(rows, read) {
  let sum = 0, correction = 0;
  for (let row = 0; row < rows; row++) {
    const term = read(row) - correction;
    const next = sum + term;
    correction = (next - sum) - term;
    sum = next;
  }
  return sum / rows;
}

export function preprocessOracle(rows, samples, outputMode) {
  const shifted = (row, column) => samples[row * WORKFLOW_COLUMN_COUNT + column] - samples[column];
  const centers = new Float64Array(WORKFLOW_COLUMN_COUNT);
  const scales = new Float64Array(WORKFLOW_COLUMN_COUNT);
  for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column++) {
    centers[column] = compensatedMean(rows, row => shifted(row, column));
    scales[column] = Math.sqrt(compensatedMean(rows, row => (shifted(row, column) - centers[column]) ** 2));
    assert(Number.isFinite(scales[column]) && scales[column] > 0,
      `preprocess oracle has a constant column ${column}`);
  }
  const standardizedMeans = new Float64Array(WORKFLOW_COLUMN_COUNT);
  const firstProjection = new Float64Array(WORKFLOW_PROJECTION_WIDTH);
  const complete = outputMode ? new Float64Array(rows * WORKFLOW_PROJECTION_WIDTH) : null;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column += 1) {
      const standardized = (shifted(row, column) - centers[column]) / scales[column];
      standardizedMeans[column] += standardized;
      if (row === 0 || complete) {
        for (let output = 0; output < WORKFLOW_PROJECTION_WIDTH; output += 1) {
          const value = standardized * WORKFLOW_PROJECTION_WEIGHTS[(column * WORKFLOW_PROJECTION_WIDTH) + output];
          if (row === 0) firstProjection[output] += value;
          if (complete) complete[row * WORKFLOW_PROJECTION_WIDTH + output] += value;
        }
      }
    }
  }
  for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column += 1) standardizedMeans[column] /= rows;
  if (outputMode === 'full') return { values: complete, shape: [rows, WORKFLOW_PROJECTION_WIDTH] };
  if (outputMode === 'summary') {
    const values = new Float64Array(4 * WORKFLOW_PROJECTION_WIDTH);
    for (let output = 0; output < WORKFLOW_PROJECTION_WIDTH; output++) {
      const read = row => complete[row * WORKFLOW_PROJECTION_WIDTH + output];
      let min = Infinity, max = -Infinity;
      const mean = compensatedMean(rows, row => {
        const value = read(row);
        min = Math.min(min, value); max = Math.max(max, value);
        return value;
      });
      values[output] = mean;
      values[WORKFLOW_PROJECTION_WIDTH + output] = Math.sqrt(compensatedMean(rows, row => (read(row) - mean) ** 2));
      values[2 * WORKFLOW_PROJECTION_WIDTH + output] = min; values[3 * WORKFLOW_PROJECTION_WIDTH + output] = max;
    }
    return { values, shape: [4, WORKFLOW_PROJECTION_WIDTH] };
  }
  const values = new Float64Array(WORKFLOW_COLUMN_COUNT + WORKFLOW_PROJECTION_WIDTH);
  values.set(standardizedMeans);
  values.set(firstProjection, WORKFLOW_COLUMN_COUNT);
  return { values, shape: [WORKFLOW_COLUMN_COUNT + WORKFLOW_PROJECTION_WIDTH] };
}

function createOperationFixture(benchmarkCase) {
  const { operation, size, dtype } = benchmarkCase;
  const vector = (length, salt) => {
    const data = makeVector(length, salt);
    if (dtype === 'float64') return data;
    // Eighths keep the 256-term products and this periodic sum exactly
    // representable, so these diagnostics need no relaxed operation tolerance.
    return Float32Array.from(data, x => Math.round(x * 8) / 8);
  };
  if (operation === 'add') {
    const inputs = { left: vector(size, 3), right: vector(size, 7) };
    return { inputs, expected: operationOracle(benchmarkCase, inputs) };
  }
  if (operation === 'sum' || operation === 'roundtrip') {
    const inputs = { source: vector(size, 5) };
    return { inputs, expected: operationOracle(benchmarkCase, inputs) };
  }
  if (operation === 'concatenate') {
    const inputs = { left: vector(size, 11), right: vector(size, 13) };
    return { inputs, expected: operationOracle(benchmarkCase, inputs) };
  }
  if (operation === 'matmul') {
    const length = size * size;
    const inputs = { left: vector(length, 17), right: vector(length, 19) };
    return { inputs, expected: operationOracle(benchmarkCase, inputs) };
  }
  throw new Error(`unknown operation diagnostic case ${operation}`);
}

function fixtureInputHash(inputs) {
  const hash = createHash('sha256');
  for (const [name, values] of Object.entries(inputs).sort(([left], [right]) => left.localeCompare(right))) {
    hash.update(name);
    hash.update('\0');
    hash.update(checksum(values));
    hash.update('\0');
  }
  return hash.digest('hex');
}

export function createWorkflowFixture(benchmarkCase) {
  if (!benchmarkCase || typeof benchmarkCase !== 'object') throw new Error('diagnostic case is required');
  const single = benchmarkCase.dtype === 'float32';
  assert(benchmarkCase.dtype === 'float64' || (single && isDeepStrictEqual(CASE_BY_ID.get(benchmarkCase.id), benchmarkCase)),
    'workflow diagnostic only supports float64 or registered float32 cases');
  const fixture = benchmarkCase.kind === 'operation'
    ? createOperationFixture(benchmarkCase)
    : (() => {
      const data = createPreprocessSamples(benchmarkCase.rows);
      const samples = single ? Float32Array.from(data) : data;
      return { inputs: { samples }, expected: preprocessOracle(benchmarkCase.rows, samples,
        benchmarkCase.task === 'batch-projection' ? benchmarkCase.outputMode : undefined) };
    })();
  return Object.freeze({
    schemaVersion: WORKFLOW_DIAGNOSTIC_CASE_SCHEMA,
    case: benchmarkCase,
    ...fixture,
    inputHash: fixtureInputHash(fixture.inputs),
    expectedHash: checksum(fixture.expected.values),
    tolerance: !single ? DEFAULT_TOLERANCE : benchmarkCase.kind === 'workflow'
      ? Object.freeze({ absolute: 2e-5, relative: 2e-5 })
      : Object.freeze({ absolute: 0, relative: 0 }),
  });
}

export function verifyWorkflowOutput(fixture, actual, label = 'diagnostic output') {
  assert(fixture?.expected?.values instanceof Float64Array, 'diagnostic fixture expected values are missing');
  const single = fixture.case.dtype === 'float32';
  if (fixture.case.conditioned || fixture.case.operation === 'roundtrip' || (single && fixture.case.operation !== 'sum')) {
    const Type = single ? Float32Array : Float64Array;
    assert(actual instanceof Type && actual.byteLength === actual.buffer.byteLength
      && Object.values(fixture.inputs).every(input => input.buffer !== actual.buffer),
      `${label} must return an owned ${Type.name}`);
  }
  const values = flatFloat64(actual);
  const expected = fixture.expected.values;
  assert(values.length === expected.length,
    `${label} length mismatch: expected ${expected.length}, received ${values.length}`);
  for (let index = 0; index < expected.length; index += 1) {
    const received = values[index];
    const target = expected[index];
    const limit = fixture.tolerance.absolute + Math.abs(target) * fixture.tolerance.relative;
    if (!Number.isFinite(received) || !(Math.abs(received - target) <= limit)) {
      throw new Error(`${label}[${index}] expected ${target}, received ${received}`);
    }
  }
  assert(fixtureInputHash(fixture.inputs) === fixture.inputHash, `${label} mutated diagnostic input`);
  return { length: values.length, sha256: checksum(values), shape: fixture.expected.shape };
}

export function selectWorkflowCases({ profile = 'smoke', caseIds = [] } = {}) {
  assert(profile === 'smoke' || profile === 'full', 'diagnostic profile must be smoke or full');
  const selected = caseIds.length === 0
    ? WORKFLOW_DIAGNOSTIC_CASES.filter((benchmarkCase) => profile === 'full' || benchmarkCase.profile === 'smoke')
    : caseIds.map((id) => {
      const benchmarkCase = CASE_BY_ID.get(id);
      if (!benchmarkCase) throw new Error(`unknown workflow diagnostic case ${id}`);
      return benchmarkCase;
    });
  assert(new Set(selected.map((benchmarkCase) => benchmarkCase.id)).size === selected.length,
    'workflow diagnostic case selections must not contain duplicates');
  return selected;
}

export function invalidWorkflowInputs() {
  const samples = createPreprocessSamples(2);
  const constant = new Float64Array(samples.length).fill(1);
  const nonFinite = new Float64Array(samples);
  nonFinite[3] = Number.NaN;
  return Object.freeze({
    constant,
    nonFinite,
    wrongLength: new Float64Array(samples.length - 1),
  });
}
