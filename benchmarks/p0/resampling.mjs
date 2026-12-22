// Resample irregular vibration packets onto a uniform clock, then measure RMS.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const [tier, root = '.', order = 'time', path = 'raw', api = 'supported'] = process.argv.slice(2);
assert(['raw', 'array', 'resident'].includes(path));
assert(['supported', 'experimental'].includes(api));
const ndarx = tier === 'native' || tier === 'wasm';
assert((ndarx || (path === 'raw' && ['js', 'numpy-ts', 'pyodide'].includes(tier))) &&
  ['time', 'shuffled'].includes(order));
process.env.NDARX_FORCE_WASM = tier === 'wasm' ? '1' : '0';
const np = ndarx && createRequire(resolve(root, 'package.json'))(api === 'supported' ? 'ndarx' : 'ndarx/experimental');
if (ndarx) assert.equal(np.showRuntime().backend.tier, tier);

// Finite, prevalidated increasing positions. Avoid restarting the search
// on every tick but keep arbitrary queries logarithmic.
function linear(x, xp, fp) {
  const out = new Float64Array(x.length);
  let lo = 0;
  for (let i = 0; i < x.length; i++) {
    const q = x[i];
    if (q <= xp[0]) { out[i] = fp[0]; continue; }
    if (q >= xp[xp.length - 1]) { out[i] = fp[fp.length - 1]; continue; }
    if (q >= xp[lo + 1]) lo++;
    if (q < xp[lo] || q >= xp[lo + 1]) {
      let hi = xp.length - 1;
      lo = 0;
      while (hi - lo > 1) {
        const mid = (lo + hi) >>> 1;
        if (xp[mid] <= q) lo = mid;
        else hi = mid;
      }
    }
    const t = (q - xp[lo]) / (xp[lo + 1] - xp[lo]);
    out[i] = fp[lo] + t * (fp[lo + 1] - fp[lo]);
  }
  return out;
}

async function prepare() {
  if (ndarx) return np.interp;
  if (tier === 'js') return linear;
  if (tier === 'pyodide') {
    const { loadBenchmarkNumpy } = await import('../pyodide-runtime.mjs');
    const { py } = await loadBenchmarkNumpy();
    return py.runPython(`
import numpy as np
from pyodide.ffi import to_js
def resample(x, xp, fp):
    return to_js(np.interp(x.to_py(), xp.to_py(), fp.to_py()))
resample`);
  }
  const lib = await import('numpy-ts');
  return (x, xp, fp) => {
    const inputs = [x, xp, fp].map(a => lib.frombuffer(a.buffer, 'float64'));
    let result;
    try {
      result = lib.interp(...inputs);
      return new Float64Array(result.tobytes());
    } finally {
      result?.dispose();
      for (const a of inputs) a.dispose();
    }
  };
}
const run = await prepare();
const vector = values => np.fromFloat64Array(values, [values.length]);
const clock = 1_700_000_000_000;
const signal = t => Math.abs(t % 128 - 64) / 32 - 1;
// Sample every turning point so the analytical triangle is exact.
const ticks = Float64Array.from({ length: 4097 }, (_, i) => clock + 2 * i - Number(i % 4 === 1));
const samples = ticks.map(t => signal(t - clock));
const grid = Float64Array.from({ length: 8192 }, (_, i) =>
  clock + (order === 'time' ? i : (i * 4051) % 8192));
const expected = grid.map(t => signal(t - clock));
const originals = [ticks.slice(), samples.slice(), grid.slice()];
const rms = values => {
  let sum = 0;
  for (const value of values) sum += value * value;
  return Math.sqrt(sum / values.length);
};
const reference = rms(expected);
const resident = path === 'resident' ? [grid, ticks, samples].map(vector) : undefined;
const times = [];
let held;
for (let i = -32; i < 512; i++) {
  if (!(i % 8)) await turn();
  const start = performance.now();
  const output = path === 'raw' ? run(grid, ticks, samples)
    : resident ? np.toTypedArray(np.interp(...resident))
    : np.toTypedArray(np.interp(vector(grid), vector(ticks), vector(samples)));
  const value = rms(output);
  if (i >= 0) times.push((performance.now() - start) * 1000);
  assert.equal(value, reference);
  assert.deepEqual(output, expected);
  if (!held) held = output;
  else assert.notEqual(output.buffer, held.buffer);
}
assert.deepEqual(held, expected);
assert.deepEqual([ticks, samples, grid], originals);
if (resident) assert.deepEqual(resident.map(a => np.toTypedArray(a)), [grid, ticks, samples]);
times.sort((a, b) => a - b);
const peakMiB = process.resourceUsage().maxRSS / 1024;
const v = (...values) => Float64Array.of(...values);
const midpoint = (w, h) => run(v(0), v(-w, w), v(-h, h))[0] === 0;
const extremes = [midpoint(1, 1e308), midpoint(1e308, 1)];
run.destroy?.();
console.log(JSON.stringify({ tier, node: process.version, order, path, api: ndarx ? api : tier, rounds: times.length,
  medianUs: times[255], p95Us: times[486], peakMiB, extremes }));
