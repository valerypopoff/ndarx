// Alternate thresholds on a four-sensor Float32 feed. Both paths return
// independent Float64 feature and label buffers for the next training step.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const [mode, root = '.', n = '16384', iterations = '192', cadence = '4'] = process.argv.slice(2);
assert(['direct', 'direct-js', 'previous'].includes(mode));
const np = createRequire(import.meta.url)(resolve(root, 'dist'));
const rows = Number(n), rounds = Number(iterations), direct = mode !== 'previous';
const jobsPerTurn = Number(cadence);
assert(Number.isSafeInteger(jobsPerTurn) && jobsPerTurn > 0);
assert(Number.isSafeInteger(rows) && rows > 0 && Number.isSafeInteger(rounds) && rounds >= 2);
const raw = Float32Array.from({ length: rows * 4 }, (_, i) => ((i * 11) % 257 - 121) / 14);
const labels = Float64Array.from({ length: rows }, (_, i) => 10000 + i);
const originals = [raw.slice(), labels.slice()];
const expected = [-1, 1].map(threshold => {
  const x = [], y = [];
  for (let i = 0; i < rows; i++) {
    if (raw[4*i+1] > threshold) {
      x.push(Math.max(0, Math.min(4, raw[4*i+2])), Math.max(0, Math.min(4, raw[4*i])));
      y.push(labels[i]);
    }
  }
  return [Float64Array.from(x), Float64Array.from(y)];
});

function batch(threshold) {
  const a = np.fromFloat32Array(raw, [rows, 4]), y = np.fromFloat64Array(labels, [rows]);
  const x = direct ? a.astype('float64')
    : np.fromFloat64Array(Float64Array.from(np.toTypedArray(a)), [rows, 4]);
  const column = x.getItem(':,1');
  const keep = direct ? np.greater(column, threshold) : np.greater(column.copy(), np.array([threshold]));
  const selected = x.booleanMask(keep, [2, 0]);
  const targets = y.booleanMask(keep);
  // Compare both versions using the same in-place clamp when JS owns the output.
  const result = np.toTypedArray(mode === 'direct' ? np.clip(selected, 0, 4) : selected);
  if (mode !== 'direct') {
    for (let i = 0; i < result.length; i++) result[i] = Math.max(0, Math.min(4, result[i]));
  }
  return [result, np.toTypedArray(targets)];
}

let held;
const times = [], samples = [];
for (let i = -24; i < rounds; i++) {
  if (i % jobsPerTurn === 0) await turn();
  if (global.gc && i > 0 && i % 128 === 0) {
    global.gc();
    await turn();
    global.gc();
    await turn();
    samples.push(process.memoryUsage());
  }
  const start = performance.now();
  const result = batch(i & 1 ? 1 : -1);
  if (!global.gc && i >= 0) times.push((performance.now() - start) * 1000);
  if (!held) held = result;
  else for (let j = 0; j < 2; j++) assert.notEqual(result[j].buffer, held[j].buffer);
  assert.deepEqual(result, expected[i & 1]);
}
assert.deepEqual(held, expected[0]);
assert.deepEqual([raw, labels], originals);
times.sort((a, b) => a - b);
console.log(JSON.stringify({ node: process.version, tier: np.tier, task: 'batch', mode, rows, rounds, jobsPerTurn,
  median: times[Math.ceil(rounds / 2) - 1], p95: times[Math.ceil(rounds * .95) - 1],
  peakMiB: process.resourceUsage().maxRSS / 1024, samples: global.gc ? samples : undefined }));
