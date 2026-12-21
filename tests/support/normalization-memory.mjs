// One untimed, ordinary-GC observation per process. Exercise the existing
// experimental API on a private import, never on a caller's live matrix.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { generateRequest } from '../../examples/batch-preprocessing/contract.mjs';
import { conditionColumns } from '../../examples/condition-columns.mjs';

const [, , consumer, dtype, mode, layout, tier] = process.argv;
assert.ok(consumer && ['float64', 'float32'].includes(dtype) && ['fresh', 'inplace', 'fused'].includes(mode)
  && ['whole', 'slice'].includes(layout) && ['native', 'wasm'].includes(tier),
  'Usage: node tests/support/normalization-memory.mjs <consumer> float64|float32 fresh|inplace|fused whole|slice native|wasm');
assert.equal(globalThis.gc, undefined);
const require = createRequire(resolve(consumer, 'package.json'));
const entry = require.resolve('ndarx/experimental');
assert.equal(entry, resolve(consumer, 'node_modules/ndarx/dist/experimental.js'));
const np = require(entry);
assert.equal(np.tier, tier);
const suffix = { scalar: '', simd: '_simd', 'relaxed-simd': '_relaxed_simd' }[np.wasmTierFlavor];
const raw = require(resolve(dirname(entry), '..', tier === 'native'
  ? 'index.js' : `wasm-dist/ndarx_wasm${suffix}.js`));
const diagnostic = typeof raw.__ndarxNormalizeColumns === 'function';
assert.equal(np.__ndarxNormalizeColumns, undefined);
assert.equal(require('ndarx').__ndarxNormalizeColumns, undefined);
if (mode === 'fused') assert.ok(diagnostic, 'fused requires a benchmark-diagnostics build');
const rows = tier === 'native' ? 1_000_000 : 100_000;
const { values, weights } = generateRequest(rows, 8, 2, 'full', dtype);
const peak = () => process.resourceUsage().maxRSS * 1024;
const hash = buffer => createHash('sha256').update(buffer).digest('hex');
conditionColumns(values, 8, () => new Error('unexpected constant'));
const input = hash(values);
const x = np.frombuffer(values.buffer, { dtype }).reshape([rows, 8]);
const w = np.frombuffer(weights.buffer, { dtype }).reshape([8, 2]);
const single = dtype === 'float32';
const lines = single ? x.T.copy() : x;
const axis = single ? 1 : 0;
const means = np.mean(lines, { axis });
const scales = np.std(lines, { axis });
const statistics = [means, scales].map(a => hash(np.toTypedArray(a)));
const pad = layout === 'slice' ? 4 : 0;
const block = pad ? x.sliceAxis(0, pad, rows - pad) : x;
const peaks = { before: peak() };
let z;
if (mode === 'fused') {
  z = raw.__ndarxNormalizeColumns(block, means, scales);
} else if (mode === 'fresh') {
  const centered = np.subtract(block, means);
  peaks.subtract = peak();
  z = np.divide(centered, scales);
} else {
  block.subtractInPlace(means);
  peaks.subtract = peak();
  block.divideInPlace(scales);
  z = block;
}
peaks.normalize = peak();
if (mode !== 'fused') peaks.divide = peaks.normalize;
const scores = np.matmul(z, w);
const actual = np.toTypedArray(scores);
peaks.export = peak();
for (const array of [x, w, lines, means, scales, block, z, scores]) assert.equal(array.dtype, dtype);
assert.equal(actual.length, (rows - 2 * pad) * 2);
assert.ok(actual instanceof (single ? Float32Array : Float64Array));
assert.equal(hash(values), input);
// Full ownership and intermediate checks allocate extra typed exports.
// Keep them strictly after the final measured high-water mark.
assert.deepEqual([means, scales].map(a => hash(np.toTypedArray(a))), statistics);
if (mode !== 'inplace') assert.equal(hash(np.toTypedArray(x)), input);
const normalized = hash(np.toTypedArray(z));
if (pad) {
  assert.equal(x.item([0, 0]), values[0]);
  assert.equal(x.item([rows - 1, 7]), values.at(-1));
}
const patterns = Array.from({ length: 8 }, (_, i) => {
  let score = 0;
  for (let c = 0; c < 8; c++) {
    score += [-3, -1, 1, 3][((i >> 1) + c) % 4] / Math.sqrt(5) * weights[c * 2 + i % 2];
  }
  return score;
});
for (let i = 0; i < actual.length; i++) {
  const expected = patterns[i % 8];
  const tolerance = single ? 1e-6 + 1e-5 * Math.abs(expected) : 1e-10 * (1 + Math.abs(expected));
  if (!(Math.abs(actual[i] - expected) <= tolerance)) assert.fail('wrong projection at ' + i);
}
console.log(JSON.stringify({ node: process.version, entry, tier, flavor: np.wasmTierFlavor, dtype, mode,
  layout, rows, peaks, diagnostic, input, statistics, normalized, output: hash(actual), checked: actual.length }));
