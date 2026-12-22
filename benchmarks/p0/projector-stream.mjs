// One stream per process. Compile the project recipe before timing.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const [, , tier, mode, workload] = process.argv;
assert(['native', 'wasm'].includes(tier));
assert(['recipe', 'grow', 'scoped'].includes(mode));
assert(['dense', 'normal', 'large', 'mixed'].includes(workload));
const single = workload === 'normal' || workload === 'dense';
assert(mode !== 'scoped' || single);
process.env.NDARX_FORCE_WASM = tier === 'wasm' ? '1' : '0';
const require = createRequire(new URL('../../package.json', import.meta.url));
const np = require('ndarx');
assert.equal(np.tier, tier);
const { makeProjector } = require('./target/recipes/project.js');
const weights = Float64Array.of(1, 2, -1, 3, .5, -1, 2, 0);

function processor() {
  if (mode === 'recipe') return makeProjector(4, weights);
  if (mode === 'scoped') {
    const w = np.fromFloat32Array(new Float32Array(weights), [4, 2]);
    return frame => np.withFloat32Scope(s => {
      const a = s.from(frame, [frame.length / 4, 4]);
      const z = s.matmul(s.subtract(a, s.meanAlong(a, 0)), s.borrow(w));
      return s.read(s.meanAlong(s.multiply(z, z), 0));
    });
  }
  // Previous grow-only strategy.
  const coefficients = new Float64Array(weights);
  let work = new Float64Array(0);
  return frame => {
    if (!(frame instanceof Float32Array) || !frame.length || frame.length % 4) throw new RangeError();
    if (frame.length > work.length) work = new Float64Array(frame.length);
    work.set(frame);
    const data = frame.length === work.length ? work : work.subarray(0, frame.length);
    return np.projectionMeanSquareFloat64(data, 4, coefficients);
  };
}

function packet(rows) {
  const x = new Float32Array(rows * 4);
  for (let i = 0; i < x.length; i += 4) x[i] = i % 8 ? 1 : -1;
  return x;
}
const project = processor();
const small = packet(4096);
// The summary32 fixture at phase zero. The other jobs deliberately keep
// three channels constant to exercise the constant-energy correction.
const dense = workload === 'dense';
if (dense) for (let i = 0; i < small.length; i++) small[i] = Math.sin(i * .03) + i % 11;
const expected = dense ? [49.602211858985804, 174.00039487033584] : [1, 4];
const tolerance = dense ? (mode === 'scoped' ? 2e-5 : 1e-10) : 0;
const large = single ? null : packet(1048576);
const frames = single ? [small] : workload === 'large' ? [large] : [large, small, small, small];
const samples = [];
const warmup = large ? 5 : 128;
for (let i = -warmup; i < (large ? 48 : 2048); i++) {
  const start = performance.now();
  const out = project(frames[0]);
  for (let j = 1; j < frames.length; j++) project(frames[j]);
  const us = (performance.now() - start) * 1000;
  assert(Math.abs(out[0] - expected[0]) <= tolerance);
  assert(Math.abs(out[1] - expected[1]) <= tolerance);
  if (i >= 0) samples.push(us);
}
samples.sort((a, b) => a - b);
const percentile = p => +samples[Math.ceil(p * samples.length) - 1].toFixed(2);
console.log(JSON.stringify({ node: process.version, tier, mode, workload, samples: samples.length,
  medianUs: percentile(.5), p95Us: percentile(.95), peakKiB: process.resourceUsage().maxRSS }));
