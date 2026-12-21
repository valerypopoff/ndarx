// One workload per process. Keep reference arithmetic outside the ndarx pipeline.
import assert from 'node:assert/strict';
import * as np from 'ndarx';
import { conditionColumns } from '../../examples/condition-columns.mjs';
import { generateRequest } from '../../examples/batch-preprocessing/contract.mjs';
import { readTelemetry, referenceStatistics } from '../../examples/preview-consumer/analyze.mjs';

const [, , workload, layout, path, expectedTier] = process.argv;
assert.ok(['batch', 'csv'].includes(workload) && ['direct', 'fast', 'translated', 'conditioned'].includes(layout));
if (expectedTier) assert.equal(np.tier, expectedTier);
const batch = workload === 'batch';
const rows = 1_000_000;
const source = batch ? generateRequest(rows, 8, 8) : readTelemetry(path);
assert.equal(source.rows, rows);
const data = new Float32Array(source.values);
assert.equal(data.length, rows * 8);
let maxInputRounding = 0;
for (let i = 0; i < data.length; i++) {
  maxInputRounding = Math.max(maxInputRounding, Math.abs(source.values[i] - data[i]));
}
if (batch) assert.equal(maxInputRounding, 0);
const reference = referenceStatistics(data, rows);
const errors = {};
let failures = 0;
function check(name, actual, expected, absolute = 1e-6, relative = 1e-5) {
  const error = Math.abs(actual - expected);
  errors[name] = Math.max(errors[name] ?? 0, error);
  if (!(error <= absolute + relative * Math.abs(expected))) failures++;
}
function f32(array) {
  assert.equal(array.dtype, 'float32');
  assert.equal(array.nbytes, 4 * array.size);
  return array;
}
function export32(array, count = 8) {
  const output = np.toTypedArray(f32(array));
  assert.ok(output instanceof Float32Array);
  assert.equal(output.length, count);
  return output;
}
const origins = layout === 'translated' ? data.slice(0, 8) : new Float64Array(8);
const units = new Float64Array(8).fill(1);
if (layout === 'conditioned') {
  conditionColumns(data, 8, j => new RangeError('constant column ' + j), { units, origins });
} else {
  for (let i = 0; i < data.length; i++) data[i] -= origins[i % 8];
}
const x = f32(np.fromFloat32Array(data, [rows, 8]));
const axis = layout === 'direct' ? 0 : 1;
const lines = axis ? f32(x.T.copy()) : x;
const centers = f32(np.mean(lines, { axis }));
const scales = f32(np.std(lines, { axis }));
const means = export32(centers), deviations = export32(scales);
for (let j = 0; j < 8; j++) {
  const residual = (origins[j] * units[j] - reference.anchors[j]) + means[j] * units[j];
  check('centerInScaleUnits', (residual - reference.residualMeans[j]) / reference.deviations[j], 0, 1e-5);
  check('scale', deviations[j] * units[j], reference.deviations[j], 0);
}
const z = f32(np.divide(f32(np.subtract(x, centers)), scales));
const samples = export32(z, rows * 8);
for (let i = 0; i < samples.length; i++) {
  const j = i % 8;
  const centered = (Math.fround(source.values[i]) - reference.anchors[j]) - reference.residualMeans[j];
  check('standardized', samples[i], centered / reference.deviations[j]);
}
if (batch) {
  const weights = f32(np.fromFloat32Array(new Float32Array(source.weights), [8, 8]));
  const projected = f32(np.matmul(z, weights));
  const actual = export32(projected, rows * 8);
  const expected = Array.from({ length: 32 }, (_, i) => {
    let sum = 0;
    for (let c = 0; c < 8; c++) sum += [-3, -1, 1, 3][(Math.floor(i / 8) + c) % 4] / Math.sqrt(5) * source.weights[c * 8 + i % 8];
    return sum;
  });
  for (let i = 0; i < actual.length; i++) check('projection', actual[i], expected[i % 32]);
  const scores = axis ? f32(projected.T.copy()) : projected;
  for (const [k, op] of [np.mean, np.std, np.min, np.max].entries()) {
    const vector = export32(op(scores, { axis }));
    for (let j = 0; j < 8; j++) {
      const p = expected.filter((_, i) => i % 8 === j);
      check('summary', vector[j], [0, Math.sqrt(p.reduce((s, v) => s + v * v, 0) / 4), Math.min(...p), Math.max(...p)][k]);
    }
  }
} else {
  const gram = f32(np.matmul(f32(z.T.copy()), z));
  const actual = export32(np.divide(gram, rows), 64);
  for (let i = 0; i < 64; i++) check('correlation', actual[i], reference.correlation[i]);
}
console.log(JSON.stringify({ workload, layout, node: process.version, tier: np.tier, flavor: np.wasmTierFlavor,
  maxInputRounding, lastMean: (means[7] + origins[7]) * units[7], errors, failures, peakKiB: process.resourceUsage().maxRSS }));
if (failures) process.exitCode = 1;
