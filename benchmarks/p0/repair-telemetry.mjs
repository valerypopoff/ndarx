import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setImmediate as turn } from 'node:timers/promises';
import { repairTelemetry } from '../../examples/array-apps/repair-telemetry.mjs';

const np = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
const [, , bits, mode] = process.argv;
assert(['32', '64'].includes(bits) && ['direct', 'composed', 'fused', 'reuse'].includes(mode));
const T = bits === '32' ? Float32Array : Float64Array;
const scope = bits === '32' ? np.withFloat32Scope : np.withFloat64Scope;
const channels = 8, rows = Number(process.argv[4] ?? 4096);
assert(Number.isSafeInteger(rows) && rows > 0);
const iterations = Math.max(48, Math.ceil(384 * 4096 / rows));
const data = T.from({ length: rows * channels }, (_, i) =>
  i % 97 === 0 ? NaN : i % 131 === 0 ? Infinity : i % 233 === 0 ? -Infinity : (i % 251 - 125) / 10);
const original = data.slice();
const samples = data.slice();
let missing = 0, high = 0, low = 0, saturatedFrames = 0;
for (let r = 0; r < rows; r++) {
  let clipped = false;
  for (let i = r * channels; i < (r + 1) * channels; i++) {
    if (Number.isNaN(data[i])) { missing++; samples[i] = 0; }
    if (data[i] === Infinity) { high++; clipped = true; samples[i] = 16; }
    if (data[i] === -Infinity) { low++; clipped = true; samples[i] = -16; }
  }
  if (clipped) saturatedFrames++;
}
const expected = { samples, missing, high, low, saturatedFrames };

function composed() {
  return scope(s => {
    const x = s.from(data, [rows, channels]);
    const absent = s.isnan(x), pos = s.equal(x, Infinity), neg = s.equal(x, -Infinity);
    const missing = s.countNonzero(absent);
    const saturatedFrames = s.countNonzero(s.any(s.logicalOr(pos, neg), { axis: 1 }));
    const high = s.countNonzero(pos), low = s.countNonzero(neg);
    const samples = s.read(s.where(neg, -16, s.where(pos, 16, s.where(absent, 0, x))));
    return { samples, missing, high, low, saturatedFrames };
  });
}
// Previous scoped workflow, including its whole-frame memory bound.
function direct(np, data, channels) {
  if (!(data instanceof Float32Array || data instanceof Float64Array)) {
    throw new TypeError('Expected floating samples');
  }
  if (!Number.isSafeInteger(channels) || channels < 1 || data.length % channels) {
    throw new RangeError('Expected whole multichannel frames');
  }
  // Bound temporary masks to whole frames for long recordings.
  const block = Math.max(1, Math.floor(32768 / channels)) * channels;
  if (data.length <= block) return repairBlock(np, data, channels);
  const samples = data instanceof Float32Array ? new Float32Array(data.length) : new Float64Array(data.length);
  let missing = 0, saturatedFrames = 0, high = 0, low = 0;
  for (let i = 0; i < data.length; i += block) {
    const part = repairBlock(np, data.subarray(i, i + block), channels);
    samples.set(part.samples, i);
    missing += part.missing;
    saturatedFrames += part.saturatedFrames;
    high += part.high;
    low += part.low;
  }
  return { samples, missing, saturatedFrames, high, low };
}

function repairBlock(np, data, channels) {
  const scope = data instanceof Float32Array ? np.withFloat32Scope : np.withFloat64Scope;
  return scope(s => {
    const frame = s.from(data, [data.length / channels, channels]);
    const missing = s.countNonzero(s.isnan(frame));
    const saturatedFrames = s.countNonzero(s.any(s.isinf(frame), { axis: 1 }));
    const high = s.countNonzero(s.isposinf(frame));
    const low = s.countNonzero(s.isneginf(frame));
    const samples = s.read(s.nanToNum(frame, { nan: 0, posinf: 16, neginf: -16 }));
    return { samples, missing, saturatedFrames, high, low };
  });
}

const out = mode === 'reuse' ? new T(data.length) : undefined;
const run = mode === 'reuse' ? () => repairTelemetry(np, data, channels, out)
  : mode === 'fused' ? () => repairTelemetry(np, data, channels)
  : mode === 'direct' ? () => direct(np, data, channels) : composed;
const first = run(), times = [];
for (let i = -32; i < iterations; i++) {
  if (!(i % 8)) await turn();
  const start = performance.now();
  const result = run();
  if (i >= 0) times.push((performance.now() - start) * 1000);
  assert.deepEqual(result, expected);
  if (out) assert.equal(result.samples, out);
  else assert.notEqual(first.samples.buffer, result.samples.buffer);
}
assert.deepEqual(data, original);
assert.deepEqual(first, expected);
times.sort((a, b) => a - b);
console.log(JSON.stringify({
  node: process.version, tier: np.tier, bits, mode,
  rows, iterations, median: times[Math.ceil(iterations / 2) - 1], p95: times[Math.ceil(iterations * 0.95) - 1], peak: process.resourceUsage().maxRSS / 1024,
}));
