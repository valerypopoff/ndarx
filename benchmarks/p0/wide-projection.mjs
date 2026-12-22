// One process per shape and method so peak RSS belongs to a single case.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setImmediate as turn } from 'node:timers/promises';

const require = createRequire(new URL('../../package.json', import.meta.url));
const [mode, ...shape] = process.argv.slice(2);
const [features, outputs, rows = 4096, rounds = 128] = shape.map(Number);
assert([features, outputs, rows, rounds].every(n => Number.isSafeInteger(n) && n > 0));
const x = Float64Array.from({ length: rows * features }, (_, i) => Math.sin(i * .137) + i % 13);
const w = Float64Array.from({ length: features * outputs }, (_, i) => Math.cos(i * .71));
const clock = mode === 'clock' || mode === 'relative';
const packet = mode === 'packet' || mode === 'recipe';
if (clock) {
  // All output channels see one alternating clock with unit weight.
  assert.equal(rows % 2, 0);
  x.fill(0);
  w.fill(0, outputs);
  w.fill(1, 0, outputs);
  for (let r = 0; r < rows; r++) x[r * features] = 1_700_000_000 + (r % 2) * 2 ** -22;
}
if (packet) x.set(new Float32Array(x));
function reference() {
  const means = new Float64Array(features), result = new Float64Array(outputs);
  for (let i = 0; i < x.length; i += features)
    for (let j = 0; j < features; j++) means[j] += x[i + j];
  for (let j = 0; j < features; j++) means[j] /= rows;
  const scores = new Float64Array(outputs);
  for (let i = 0; i < x.length; i += features) {
    scores.fill(0);
    for (let j = 0; j < features; j++) {
      const v = x[i + j] - means[j];
      for (let k = 0; k < outputs; k++) scores[k] += v * w[j * outputs + k];
    }
    for (let k = 0; k < outputs; k++) result[k] += scores[k] ** 2;
  }
  for (let k = 0; k < outputs; k++) result[k] /= rows;
  return result;
}
function prepare() {
  if (mode === 'js') return reference;
  const n = require(mode === 'prior' ? process.env.NDARX_PRIOR : 'ndarx');
  if (process.env.NDARX_EXPECT_TIER) assert.equal(n.tier, process.env.NDARX_EXPECT_TIER);
  if (clock) {
    const options = { centering: 'relative' };
    if (mode === 'clock') return () => n.projectionMeanSquareFloat64(x, features, w, options);
    // Reference subtracted at ingestion, outside timing.
    for (let r = 0; r < rows; r++) x[r * features] -= 1_700_000_000;
    return () => n.projectionMeanSquareFloat64(x, features, w);
  }
  if (packet) {
    const { makeProjector } = require('./target/recipes/project.js');
    const input = new Float32Array(x);
    if (mode === 'recipe') {
      const project = makeProjector(features, w);
      return () => project(input);
    }
    const scratch = new Float64Array(x.length);
    return () => {
      scratch.set(input);
      return n.projectionMeanSquareFloat64(scratch, features, w);
    };
  }
  if (mode === 'chain') {
    assert.equal(n.tier, 'native');
    const weights = n.fromFloat64Array(w, [features, outputs]);
    return () => {
      const a = n.fromFloat64Array(x, [rows, features]);
      const z = n.matmul(n.subtract(a, n.mean(a, { axis: 0 })), weights);
      return n.toTypedArray(n.mean(n.multiply(z, z), { axis: 0 }));
    };
  }
  assert(['prior', 'fused'].includes(mode));
  const { projectionMeanSquareFloat64 } = n;
  return () => projectionMeanSquareFloat64(x, features, w);
}
const run = prepare(), expected = clock ? new Float64Array(outputs).fill(2 ** -46) : reference(), times = [];
let error = 0;
for (let i = -32; i < rounds; i++) {
  if (i % 8 === 0) await turn();
  const start = performance.now();
  const actual = run();
  if (i >= 0) times.push((performance.now() - start) * 1000);
  assert.equal(actual.length, outputs);
  for (let k = 0; k < outputs; k++)
    error = Math.max(error, Math.abs(actual[k] - expected[k]) / Math.max(1, Math.abs(expected[k])));
}
assert(clock ? error === 0 : error < 1e-10);
times.sort((a, b) => a - b);
console.log(JSON.stringify({ node: process.version, mode, features, outputs, rows, rounds, error,
  median: times[Math.ceil(rounds / 2) - 1], p95: times[Math.ceil(rounds * .95) - 1],
  peak: process.resourceUsage().maxRSS / 1024 }));
