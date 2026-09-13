/**
 * Bounded, independently-oracled cases for the report-only peer/workflow
 * diagnostic. These intentionally do not extend the protected NumPy scorecard:
 * the peer inventory, output contracts and scenario labels are different.
 */
import { createHash } from 'node:crypto';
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
  freezeCase({ id: 'add-100k', kind: 'operation', operation: 'add', size: 100_000, profile: 'smoke' }),
  freezeCase({ id: 'add-1m', kind: 'operation', operation: 'add', size: 1_000_000, profile: 'full' }),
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
]);

const CASE_BY_ID = new Map(WORKFLOW_DIAGNOSTIC_CASES.map((benchmarkCase) => [benchmarkCase.id, benchmarkCase]));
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

function preprocessOracle(rows, samples) {
  const means = new Float64Array(WORKFLOW_COLUMN_COUNT);
  const scales = new Float64Array(WORKFLOW_COLUMN_COUNT);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column += 1) means[column] += samples[(row * WORKFLOW_COLUMN_COUNT) + column];
  }
  for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column += 1) means[column] /= rows;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column += 1) {
      const distance = samples[(row * WORKFLOW_COLUMN_COUNT) + column] - means[column];
      scales[column] += distance * distance;
    }
  }
  for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column += 1) {
    scales[column] = Math.sqrt(scales[column] / rows);
    assert(Number.isFinite(scales[column]) && scales[column] !== 0,
      `preprocess oracle has a constant column ${column}`);
  }
  const standardizedMeans = new Float64Array(WORKFLOW_COLUMN_COUNT);
  const firstProjection = new Float64Array(WORKFLOW_PROJECTION_WIDTH);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column += 1) {
      const standardized = (samples[(row * WORKFLOW_COLUMN_COUNT) + column] - means[column]) / scales[column];
      standardizedMeans[column] += standardized;
      if (row === 0) {
        for (let output = 0; output < WORKFLOW_PROJECTION_WIDTH; output += 1) {
          firstProjection[output] += standardized * WORKFLOW_PROJECTION_WEIGHTS[(column * WORKFLOW_PROJECTION_WIDTH) + output];
        }
      }
    }
  }
  for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column += 1) standardizedMeans[column] /= rows;
  const values = new Float64Array(WORKFLOW_COLUMN_COUNT + WORKFLOW_PROJECTION_WIDTH);
  values.set(standardizedMeans);
  values.set(firstProjection, WORKFLOW_COLUMN_COUNT);
  return { values, shape: [WORKFLOW_COLUMN_COUNT + WORKFLOW_PROJECTION_WIDTH] };
}

function createOperationFixture(benchmarkCase) {
  const { operation, size } = benchmarkCase;
  if (operation === 'add') {
    const inputs = { left: makeVector(size, 3), right: makeVector(size, 7) };
    return { inputs, expected: operationOracle(benchmarkCase, inputs) };
  }
  if (operation === 'sum') {
    const inputs = { source: makeVector(size, 5) };
    return { inputs, expected: operationOracle(benchmarkCase, inputs) };
  }
  if (operation === 'concatenate') {
    const inputs = { left: makeVector(size, 11), right: makeVector(size, 13) };
    return { inputs, expected: operationOracle(benchmarkCase, inputs) };
  }
  if (operation === 'matmul') {
    const length = size * size;
    const inputs = { left: makeVector(length, 17), right: makeVector(length, 19) };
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
  assert(benchmarkCase.dtype === 'float64', 'workflow diagnostic only supports float64 cases');
  const fixture = benchmarkCase.kind === 'operation'
    ? createOperationFixture(benchmarkCase)
    : (() => {
      const samples = createPreprocessSamples(benchmarkCase.rows);
      return { inputs: { samples }, expected: preprocessOracle(benchmarkCase.rows, samples) };
    })();
  return Object.freeze({
    schemaVersion: WORKFLOW_DIAGNOSTIC_CASE_SCHEMA,
    case: benchmarkCase,
    ...fixture,
    inputHash: fixtureInputHash(fixture.inputs),
    expectedHash: checksum(fixture.expected.values),
    tolerance: DEFAULT_TOLERANCE,
  });
}

export function verifyWorkflowOutput(fixture, actual, label = 'diagnostic output') {
  assert(fixture?.expected?.values instanceof Float64Array, 'diagnostic fixture expected values are missing');
  const values = flatFloat64(actual);
  const expected = fixture.expected.values;
  assert(values.length === expected.length,
    `${label} length mismatch: expected ${expected.length}, received ${values.length}`);
  for (let index = 0; index < expected.length; index += 1) {
    const received = values[index];
    const target = expected[index];
    const limit = fixture.tolerance.absolute + Math.abs(target) * fixture.tolerance.relative;
    assert(Number.isFinite(received) && Math.abs(received - target) <= limit,
      `${label}[${index}] expected ${target}, received ${received}`);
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
