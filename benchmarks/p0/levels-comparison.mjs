// Full calibrated vibration frames -> three RMS levels and their resultant.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setImmediate as turn } from 'node:timers/promises';

const peer = process.argv[2];
const rows = 4096, rounds = 512;
const finish = axes => ({ axes, resultant: Math.hypot(...axes) });

async function prepare() {
  if (['native', 'wasm', 'native-scoped', 'wasm-scoped'].includes(peer)) {
    const backend = peer.split('-')[0];
    process.env.NDARX_FORCE_WASM = backend === 'wasm' ? '1' : '0';
    const np = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
    assert.equal(np.tier, backend);
    if (peer.endsWith('-scoped')) return samples => np.withFloat64Scope(s => {
      const axes = s.read(s.rmsAlong(s.from(samples, [samples.length / 3, 3]), 0));
      return { axes, resultant: np.norm(axes) };
    });
    return (await import('../../examples/array-apps/signal.mjs')).vibrationLevels;
  }
  const scaled = x => {
    const axes = new Float64Array(3);
    for (let j = 0; j < 3; j++) {
      let peak = 0, sum = 0;
      for (let i = j; i < x.length; i += 3) peak = Math.max(peak, Math.abs(x[i]));
      if (!peak) continue;
      for (let i = j; i < x.length; i += 3) sum += (x[i] / peak) ** 2;
      axes[j] = peak * Math.sqrt(sum / rows);
    }
    return finish(axes);
  };
  if (peer === 'js-scaled') return scaled;
  if (peer === 'js' || peer === 'js-guarded') return x => {
    let a = 0, b = 0, c = 0;
    for (let i = 0; i < x.length; i += 3) {
      a += x[i] ** 2;
      b += x[i+1] ** 2;
      c += x[i+2] ** 2;
    }
    if (peer === 'js-guarded' && (!Number.isFinite(a + b + c) || Math.min(a,b,c) < rows * 2 ** -1022)) {
      return scaled(x);
    }
    return finish(Float64Array.of(Math.sqrt(a / rows), Math.sqrt(b / rows), Math.sqrt(c / rows)));
  };
  if (peer === 'numpy-ts') {
    const n = await import('numpy-ts');
    return x => {
      const temps = [];
      const keep = a => (temps.push(a), a);
      try {
        const v = keep(n.frombuffer(x.buffer, 'float64', x.length, x.byteOffset));
        const a = keep(v.reshape([rows, 3]));
        const m = keep(n.mean(keep(n.multiply(a, a)), 0));
        return finish(new Float64Array(keep(n.sqrt(m)).tobytes()));
      } finally {
        for (const a of temps.reverse()) a.dispose();
      }
    };
  }
  if (peer === 'ml-matrix') {
    const { Matrix } = await import('ml-matrix');
    return x => {
      const a = Matrix.from1DArray(rows, 3, x);
      return finish(Float64Array.from(a.mul(a).mean('column'), Math.sqrt));
    };
  }
  assert(['pyodide', 'pyodide-scaled'].includes(peer));
  const { loadBenchmarkNumpy } = await import('../pyodide-runtime.mjs');
  const { py } = await loadBenchmarkNumpy();
  const levels = py.runPython(`
import numpy as np
from pyodide.ffi import to_js
def levels(x, scaled):
    a = np.asarray(x.to_py()).reshape(-1,3)
    if scaled:
        peak = np.max(np.abs(a), axis=0)
        peak[peak == 0] = 1
        return to_js(peak * np.sqrt(np.mean(np.square(a / peak), axis=0)))
    return to_js(np.sqrt(np.mean(np.square(a), axis=0)))
levels`);
  return x => finish(levels(x, peer.endsWith('-scaled')));
}

function fixture(levels) {
  const input = Float64Array.from({ length: rows * 3 }, (_, i) => (i % 2 ? -1 : 1) * levels[i % 3]);
  return { input, saved: input.slice(), expected: finish(Float64Array.from(levels)) };
}
function check(out, data) {
  assert(out.axes instanceof Float64Array && out.axes.length === 3);
  assert.notEqual(out.axes.buffer, data.input.buffer);
  const ref = data.expected;
  return [...out.axes, out.resultant].every((v,i) => {
    const expected = i === 3 ? ref.resultant : ref.axes[i];
    return v === expected || Math.abs(v - expected) <= expected * 1e-12;
  });
}
const run = await prepare();
const frames = [fixture([3,4,12]), fixture([1.5,2,0])];
const times = [];
let held;
const warmup = Number(process.env.NDARX_LEVEL_WARMUP ?? 32);
assert(Number.isSafeInteger(warmup) && warmup >= 0 && warmup % 2 === 0);
for (let i = -warmup; i < rounds; i++) {
  if (!(i % 8)) await turn();
  const data = frames[i & 1];
  const start = performance.now();
  const result = run(data.input);
  if (i >= 0) times.push(performance.now() - start);
  assert(check(result, data));
  if (held) assert.notEqual(result.axes.buffer, held.axes.buffer);
  held ??= result;
}
assert(check(held, frames[0]));
for (const frame of frames) assert.deepEqual(frame.input, frame.saved);
times.sort((a,b) => a - b);
const peak = process.resourceUsage().maxRSS / 1024;
const extremes = [[1e200,1e-200,0],[0,Number.MIN_VALUE,0],[Number.MAX_VALUE,0,0]].map(values => {
  const frame = fixture(values);
  const pass = check(run(frame.input), frame);
  assert.deepEqual(frame.input, frame.saved);
  return pass;
});
if (['native','wasm','native-scoped','wasm-scoped','js-scaled','js-guarded','pyodide-scaled'].includes(peer)) assert(extremes.every(Boolean));
console.log(JSON.stringify({peer,task:'levels',node:process.version,warmup,rounds,median:times[255],
  p95:times[Math.ceil(.95*rounds)-1],peak,extremes,pass:true}));
