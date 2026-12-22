import { createRequire } from 'node:module';
import { setImmediate as turn } from 'node:timers/promises';
import assert from 'node:assert/strict';

const [, , peer, task] = process.argv;
const workflows = {
  fit: ['native','wasm','numpy-ts','ml-matrix','pyodide'],
  signal: ['native','wasm','numpy-ts','fft.js','pyodide'],
  summary: ['fused','native','wasm','numpy-ts','ml-matrix','pyodide','js','stdlib','ndarray'],
};
if (peer === 'all') {
  const { spawnSync } = await import('node:child_process');
  const jobs = Object.entries(workflows).flatMap(([name, peers]) => peers.map(p => [p, name]));
  if (task === 'reverse') jobs.reverse();
  for (const job of jobs) {
    const child = spawnSync(process.execPath, [process.argv[1], ...job], {stdio:'inherit', timeout: 180000});
    if (child.status !== 0) {
      console.error(...job, child.error?.message ?? 'failed');
      process.exitCode = 1;
    }
  }
  process.exit(process.exitCode ?? 0);
}
// Supplemental summary peers use the separate benchmarks/ installation.
// Keep the CPU Float32 probe out of the Float64 sweep.
const extraSummary = task === 'summary' && ['numjs', 'mathjs', 'tfjs'].includes(peer);
const singlePrecision = task === 'summary32';
const floatPeers = ['native', 'wasm', 'native-wide', 'wasm-wide', 'js', 'tfjs', 'numpy-ts', 'pyodide'];
const scopedNative = peer === 'native-scoped' && ['fit', 'summary'].includes(task);
assert((singlePrecision && floatPeers.includes(peer)) || scopedNative || extraSummary ||
  (task === 'mixed' && peer === 'wasm') || workflows[task]?.includes(peer), 'Expected all [reverse] or a supported peer and task');
const reuse = process.argv[4] === 'reuse';
if (reuse) assert(task === 'mixed' || (task === 'signal' && ['native','wasm','fft.js'].includes(peer)));
const root = createRequire(new URL('../../package.json', import.meta.url));
const require = createRequire(import.meta.url);
// The numpy-ts tall fit can take minutes. Keep its two correctness calls
// separate from warm latency rankings and bound the all-mode child.
const probe = peer === 'numpy-ts' && task === 'fit';
const N = probe && process.argv[4] !== 'full' ? 256 : 4096;
const vector = (n, f) => Float64Array.from({ length: n }, (_, i) => f(i));
const weights = Float64Array.of(1, 2, -1, 3, .5, -1, 2, 0);
const test = vector(128 * 4, i => i % 4 ? Math.cos(i) : 1);

function summary(x, sum, gemm) {
  const means = new Float64Array(4), out = new Float64Array(2);
  if (sum) {
    for (let j = 0; j < 4; j++) means[j] = sum(N, x.subarray(j), 4);
  } else {
    for (let i = 0; i < x.length; i++) means[i % 4] += x[i];
  }
  for (let j = 0; j < 4; j++) means[j] /= N;
  if (gemm) {
    const centered = x.map((v, i) => v - means[i % 4]);
    const scores = gemm(centered);
    for (let i = 0; i < scores.length; i++) out[i % 2] += scores[i] ** 2;
  } else {
    for (let i = 0; i < x.length; i += 4) {
      const a = x[i] - means[0], b = x[i+1] - means[1];
      const c = x[i+2] - means[2], d = x[i+3] - means[3];
      out[0] += (a - b + .5*c + 2*d) ** 2;
      out[1] += (2*a + 3*b - c) ** 2;
    }
  }
  out[0] /= N;
  out[1] /= N;
  return out;
}

function fixture(k, task) {
  if (task === 'signal') {
    const wave = (i, bin) => Math.sin(2*Math.PI*i*bin/N + k);
    const expected = vector(N, i => .25 + wave(i, 120));
    return { x: expected.map((v,i) => v + 2*wave(i, 50)), expected };
  }
  if (task === 'summary' || task === 'summary32') {
    const T = task === 'summary32' ? Float32Array : Float64Array;
    const x = T.from({ length: N*4 }, (_, i) => Math.sin(i*.03 + k) + i%11);
    return { x, expected: summary(x) };
  }
  assert.equal(task, 'fit');
  const x = vector(N*4, i => i%4 ? Math.sin(i*(i%4)) : 1);
  if (k) for (let i = 3; i < x.length; i += 4) x[i] = x[i-1];
  const predict = (a, i) => 3 + 2*a[i+1] - (k ? 1 : 3)*a[i+2] + (k ? -1 : 1)*a[i+3];
  // Independent test columns distinguish minimum-norm solutions on duplicated training data.
  return { x, y: vector(N, i => predict(x, 4*i)), expected: vector(128, i => predict(test, 4*i)) };
}

async function prepare(task, destination) {
  if (singlePrecision && /^(native|wasm)/.test(peer)) {
    const [tier, mode] = peer.split('-');
    process.env.NDARX_FORCE_WASM = tier === 'wasm' ? '1' : '0';
    const n = root('ndarx');
    assert.equal(n.showRuntime().backend.tier, tier);
    // Time widening into reusable scratch and narrowing the owned result.
    if (mode === 'wide') {
      const scratch = new Float64Array(N * 4);
      return x => {
        scratch.set(x);
        return new Float32Array(n.projectionMeanSquareFloat64(scratch, 4, weights));
      };
    }
    const w = n.fromFloat32Array(new Float32Array(weights), [4,2]);
    return x => n.withFloat32Scope(s => {
      const a = s.from(x, [N,4]);
      const z = s.matmul(s.subtract(a, s.meanAlong(a,0)), s.borrow(w));
      return s.read(s.meanAlong(s.multiply(z,z),0));
    });
  }
  if (scopedNative || peer === 'native' || peer === 'wasm') {
    process.env.NDARX_FORCE_WASM = peer === 'wasm' ? '1' : '0';
    const n = root('ndarx');
    assert.equal(n.showRuntime().backend.tier, scopedNative ? 'native' : peer);
    if (task === 'signal') {
      const { vibrationNotch } = await import('../../examples/array-apps/signal.mjs');
      const { run } = vibrationNotch(N, N, 49, 51);
      return destination ? x => run(x, destination) : run;
    }
    const w = n.fromFloat64Array(weights, [4,2]);
    if (scopedNative || peer === 'wasm') {
      const { withFloat64Scope } = root('ndarx');
      return (x,y) => withFloat64Scope(s => {
        const a = s.from(x,[N,4]);
        if (y) return s.read(s.matmul(s.from(test,[128,4]), s.lstsq(a,s.from(y,[N]))));
        const z = s.matmul(s.subtract(a,s.meanAlong(a,0)), s.borrow(w));
        return s.read(s.meanAlong(s.multiply(z,z),0));
      });
    }
    return (x,y) => {
      const a = n.fromFloat64Array(x,[N,4]);
      if (y) return n.toTypedArray(n.matmul(n.fromFloat64Array(test,[128,4]), n.lstsq(a,n.fromFloat64Array(y,[N]))));
      const z = n.matmul(n.subtract(a,n.mean(a,{axis:0})),w);
      return n.toTypedArray(n.mean(n.multiply(z,z),{axis:0}));
    };
  }
  if (peer === 'fused') {
    const { projectionMeanSquareFloat64 } = root('ndarx');
    return x => projectionMeanSquareFloat64(x, 4, weights);
  }
  if (peer === 'js') return singlePrecision ? x => new Float32Array(summary(x)) : x => summary(x);
  if (peer === 'stdlib') {
    const sum = require('@stdlib/blas-ext-base-dsum');
    return x => summary(x, sum);
  }
  if (peer === 'numjs') {
    const nj = require('../numjs-numeric.cjs');
    const w = nj.array(weights, 'float64').reshape([4,2]);
    return x => summary(x, null, a => nj.dot(nj.array(a, 'float64').reshape([N,4]), w).selection.data);
  }
  if (peer === 'mathjs') {
    const math = require('mathjs');
    const w = math.reshape(Array.from(weights), [4,2]);
    return x => summary(x, null, a => math.multiply(math.reshape(Array.from(a), [N,4]), w).flat());
  }
  if (peer === 'tfjs') {
    const tf = require('@tensorflow/tfjs');
    await tf.setBackend('cpu');
    const w = tf.tensor2d(Float32Array.from(weights), [4,2]);
    return x => tf.tidy(() => {
      const a = tf.tensor2d(singlePrecision ? x : Float32Array.from(x), [N,4]);
      const z = a.sub(a.mean(0)).matMul(w);
      const out = z.square().mean(0).dataSync();
      return singlePrecision ? out : Float64Array.from(out);
    });
  }
  if (peer === 'ndarray') {
    const array = require('ndarray'), gemm = require('ndarray-gemm');
    const w = array(weights,[4,2]);
    return x => summary(x, null, a => {
      const z = array(new Float64Array(N*2),[N,2]);
      gemm(z, array(a,[N,4]), w);
      return z.data;
    });
  }
  if (peer === 'fft.js') {
    const fft = new (require('fft.js'))(N);
    const z = new Float64Array(N*2), time = new Float64Array(N*2);
    return x => {
      fft.realTransform(z,x);
      z.fill(0,98,104);
      fft.completeSpectrum(z);
      fft.inverseTransform(time,z);
      const out = destination ?? new Float64Array(N);
      for (let i = 0; i < N; i++) out[i] = time[2*i];
      return out;
    };
  }
  if (peer === 'ml-matrix') {
    const { Matrix, solve } = require('ml-matrix');
    const w = Matrix.from1DArray(4,2,weights);
    return (x,y) => {
      const a = Matrix.from1DArray(N,4,x);
      if (y) return Float64Array.from(Matrix.from1DArray(128,4,test).mmul(solve(a,Matrix.columnVector(y),true)).to1DArray());
      const z = a.subRowVector(a.mean('column')).mmul(w);
      return Float64Array.from(z.mul(z).mean('column'));
    };
  }
  if (peer === 'numpy-ts') {
    const n = await import('numpy-ts');
    const T = singlePrecision ? Float32Array : Float64Array;
    const wrap = a => n.frombuffer(a.buffer,singlePrecision ? 'float32' : 'float64',a.length,a.byteOffset);
    const w = wrap(singlePrecision ? new T(weights) : weights).reshape([4,2]);
    return (x,y) => {
      const temps = [];
      const keep = a => (temps.push(a), a);
      const read = a => new T(keep(a).tobytes());
      try {
        const v = keep(wrap(x));
        if (task === 'signal') {
          const z = keep(n.fft.rfft(v));
          z.data.fill(0,98,104);
          return read(n.fft.irfft(z));
        }
        const a = keep(v.reshape([N,4]));
        if (y) {
          const fit = n.linalg.lstsq(a,keep(wrap(y)));
          temps.push(fit.x,fit.residuals,fit.s);
          return read(n.matmul(keep(keep(wrap(test)).reshape([128,4])),fit.x));
        }
        const z = keep(n.matmul(keep(n.subtract(a,keep(n.mean(a,0)))),w));
        return read(n.mean(keep(n.multiply(z,z)),0));
      } finally {
        for (const a of temps.reverse()) a?.dispose();
      }
    };
  }
  assert.equal(peer,'pyodide');
  const { loadBenchmarkNumpy } = await import('../pyodide-runtime.mjs');
  const { py } = await loadBenchmarkNumpy();
  const run = py.runPython(`
import numpy as np
from pyodide.ffi import to_js
w = np.array([[1.,2.],[-1.,3.],[.5,-1.],[2.,0.]])
w32 = w.astype(np.float32)
def run(x,y,t,task):
    a = np.asarray(x.to_py())
    if task == 'signal':
        z = np.fft.rfft(a)
        z[49:52] = 0
        return to_js(np.fft.irfft(z))
    a = a.reshape(-1,4)
    if task == 'fit':
        b = np.linalg.lstsq(a,np.asarray(y.to_py()),rcond=None)[0]
        return to_js(np.asarray(t.to_py()).reshape(-1,4) @ b)
    z = (a-a.mean(0)) @ (w32 if task == 'summary32' else w)
    return to_js((z*z).mean(0))
run`);
  return (x,y) => run(x,y,test,task);
}

// Alternate jobs in one runtime. Retain the first output of each workflow
// across the others and verify recovery from failed imports between batches.
async function mixed(rounds) {
  const jobs = [];
  for (const name of ['fit', 'signal', 'summary']) {
    const dst = reuse && name === 'signal' ? new Float64Array(N) : undefined;
    jobs.push({name, dst, cases: [fixture(0, name), fixture(1, name)], run: await prepare(name, dst),
      times: [], error: 0});
  }
  const { withFloat64Scope } = root('ndarx');
  for (let i = -32; i < rounds; i++) {
    if (i % 8 === 0) await turn();
    if (i % 256 === 0) {
      assert.throws(() => withFloat64Scope(s => {
        s.from(weights, [4,2]);
        s.from(weights, [4,3]);
      }));
    }
    for (const job of jobs) {
      const { x, y, expected } = job.cases[i & 1];
      const start = performance.now();
      const result = job.run(x, y);
      if (i >= 0) job.times.push(performance.now() - start);
      assert(result instanceof Float64Array && result.length === expected.length);
      if (job.dst) assert.equal(result, job.dst);
      else if (!job.held) { job.held = result; job.snapshot = result.slice(); }
      else assert.notEqual(result.buffer, job.held.buffer);
      for (let j = 0; j < expected.length; j++) {
        job.error = Math.max(job.error, Math.abs(result[j] - expected[j]));
      }
    }
  }
  const peak = process.resourceUsage().maxRSS / 1024;
  for (const {name, cases, held, snapshot, times, error} of jobs) {
    if (held) assert.deepEqual(held, snapshot);
    assert.deepEqual(cases, [fixture(0, name), fixture(1, name)]);
    assert(error < 1e-9);
    times.sort((a,b) => a-b);
    console.log(JSON.stringify({peer, task:name, mixed:true, reuse, node:process.version, rounds,
      median:times[rounds/2-1], p95:times[Math.ceil(rounds*.95)-1], peak, error, pass:true}));
  }
}

if (task === 'mixed') {
  const rounds = Number(process.env.NDARX_APP_ROUNDS ?? 2048);
  assert(Number.isSafeInteger(rounds) && rounds >= 2 && rounds % 2 === 0);
  await mixed(rounds);
} else {
  try {
    await single();
  } catch (e) {
    console.log(JSON.stringify({peer,task,error:String(e.stack).slice(0,240)}));
    process.exitCode = 1;
  }
}

async function single() {
  const Output = singlePrecision ? Float32Array : Float64Array;
  // Absolute limits for the two ordinary fixtures. The offset case below
  // measures a different precision trade-off and never enters these timings.
  const tolerance = singlePrecision ? 1e-3 : 1e-9;
  const cases = [fixture(0,task),fixture(1,task)];
  const destination = reuse ? new Float64Array(N) : undefined;
  const run = await prepare(task, destination);
  const rounds = probe ? 2 : Number(process.env.NDARX_APP_ROUNDS ?? 128);
  assert(Number.isSafeInteger(rounds) && rounds >= 2 && rounds % 2 === 0);
  const times = [], errors = [0,0];
  let held, snapshot;
  for (let i = probe ? 0 : -32; i < rounds; i++) {
    if (i % 8 === 0) await turn();
    const { x,y,expected } = cases[i&1];
    const start = performance.now();
    const result = run(x,y);
    if (i >= 0) times.push(performance.now()-start);
    assert(result instanceof Output && result.length === expected.length);
    if (reuse) assert.equal(result, destination);
    else if (!held) { held = result; snapshot = result.slice(); }
    else assert.notEqual(result.buffer,held.buffer);
    for (let j = 0; j < expected.length; j++) errors[i&1] = Math.max(errors[i&1],Math.abs(expected[j]-result[j]));
  }
  if (!reuse) assert.deepEqual(held, snapshot);
  assert.deepEqual(cases, [fixture(0,task),fixture(1,task)]);
  const pass = errors.every(e => e < tolerance);
  if (!pass) process.exitCode = 1;
  times.sort((a,b) => a-b);
  const peak = process.resourceUsage().maxRSS / 1024;
  let offset;
  if (singlePrecision) {
    // The exact first-column mean 2^24 + 1 is halfway between Float32 values.
    const x = Float32Array.from({ length: N * 4 }, (_, i) => i % 4 ? 0 : 2 ** 24 + (i % 8 ? 2 : 0));
    const saved = x.slice(), result = run(x);
    assert.deepEqual(x, saved);
    assert.deepEqual(held, snapshot);
    assert(result instanceof Output && result.length === 2 && result.every(Number.isFinite));
    offset = { expected: [1,4], observed: Array.from(result) };
    if (peer.endsWith('-wide') || peer === 'js') assert.deepEqual(offset.observed, offset.expected);
  }
  console.log(JSON.stringify({peer,task,reuse,rows:N,node:process.version,probeMs:probe ? times : undefined,rounds,
    median:probe ? undefined : times[rounds/2-1],p95:probe ? undefined : times[Math.ceil(rounds*.95)-1],
    peak,errors,pass,offset}));
}
