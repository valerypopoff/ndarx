// Compare the JSON output from two native consumers on the same host and Node.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [, , consumer, dtype, mode] = process.argv;
const narrow = mode === 'narrow';
assert.ok(consumer && ['float32', 'float64'].includes(dtype) &&
  (narrow ? dtype === 'float64' : ['whole', 'grouped'].includes(mode)));
const { BatchClient } = await import(pathToFileURL(resolve(consumer, 'batch-preprocessing/client.mjs')));
const single = dtype === 'float32';
const Type = single ? Float32Array : Float64Array;
const wideCases = [
  [131072, 8, 16], [131073, 8, 16], [262145, 5, 15], [524289, 4, 9],
  [750003, 8, 11], [310059, 5, 17], [113301, 13, 37], [19657, 65, 293],
  [514011, 1, 11], [1048577, 2, 5], [33339, 100, 215],
];
if (single) wideCases.push([1000001, 5, 13], [1250003, 3, 9], [2097153, 3, 5]);
else wideCases.push(
  // Either side of four complete groups, then exactly 16 MiB of input.
  [250000, 8, 31], [250000, 8, 32], [262144, 8, 32],
  // A singleton output tail with and without room to reuse the snapshot.
  [262145, 7, 29], [262145, 8, 29],
);
const cases = narrow ? [
  // Input streaming threshold, then single and grouped score imports.
  [524287, 8, 2], [524288, 8, 2], [524289, 8, 3], [524289, 8, 4],
  [699050, 7, 3], [699051, 7, 2], [845307, 5, 1], [999999, 8, 2],
  [1000000, 8, 2], [1048576, 7, 2], [1048577, 5, 1], [1280013, 4, 1],
  // A column at and above 16 MiB, and wide feature rows.
  [2097152, 2, 1], [2097153, 2, 1], [32769, 128, 7], [1025, 4097, 3],
] : wideCases;
const steps = single ? [1, 2 ** -140, 2 ** 87, 1 / 1024, 1, 0.13, 0.37, 2 ** -127]
  : [2, 2 ** -970, 2 ** 960, 1 / 1024, 1, 0.13, 0.37, 2 ** -851];
const origins = single ? [2 ** 23, 0, 2 ** 107, -(2 ** 12), 1, -2.16, 7e4, 0]
  : [1e16, 0, 2 ** 990, -(2 ** 30), 1, -2.16, 7e7, 0];
function digest(...arrays) {
  const hash = createHash('sha256');
  for (const array of arrays) hash.update(array);
  return hash.digest('hex');
}

const client = new BatchClient({ expectedTier: 'native' });
const results = [];
try {
  for (const [rows, features, outputs] of cases) {
    const data = new Type(rows * features + 5).fill(NaN);
    const values = data.subarray(3, -2);
    const weights = new Type(features * outputs + 4).fill(NaN).subarray(2, -2);
    let seed = 7121;
    for (let i = 0; i < values.length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const j = i % features % steps.length;
      values[i] = origins[j] + ((seed >>> 12) % 127 - 63) * steps[j];
    }
    // Keep the represented inputs identical across architectures. Math.sin
    // can round differently before the first native operation.
    for (let j = 0; j < weights.length; j++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      weights[j] = seed / 2 ** 32 - 0.5;
    }
    const input = digest(data, weights);
    const request = { values, weights, rows, features, outputs, dtype };
    const full = await client.submit(request);
    assert.ok(full.values.every(Number.isFinite));
    assert.equal(digest(data, weights), input);
    const summary = await client.submit({ ...request, mode: 'summary' });
    assert.equal(digest(data, weights), input);
    assert.equal(client.status.generation, 1);
    assert.equal(summary.explicitGc, false);
    if (narrow) {
      const bytes = rows * Type.BYTES_PER_ELEMENT;
      const width = Math.floor(16 * 1024 ** 2 / bytes);
      const streamed = bytes * features >= 32 * 1024 ** 2 && width > 0;
      assert.equal(summary.stages.projectionColumns, outputs);
      assert.equal(summary.stages.maxScoreImportBytes, bytes * (streamed ? Math.min(width, outputs) : outputs));
      assert.equal(full.stages.projectionColumns, outputs);
    } else if (mode === 'grouped') {
      const bytes = rows * Type.BYTES_PER_ELEMENT;
      const width = Math.floor(16 * 1024 ** 2 / bytes);
      const eligible = width >= 2 && bytes * outputs >= 28 * 1024 ** 2;
      assert.equal(summary.stages.projectionColumns, eligible ? width : outputs);
      assert.equal(summary.stages.maxScoreImportBytes, 0);
      assert.equal(full.stages.projectionColumns, outputs);
    }
    results.push({ rows, features, outputs, input, full: digest(full.values),
      summary: digest(summary.mean, summary.std, summary.min, summary.max) });
  }
} finally {
  await client.close();
  assert.equal(client.status.terminationError, undefined);
}
console.log(JSON.stringify(results));
