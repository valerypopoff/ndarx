// Calibrate each channel separately, then count held-out alarms on raw packets.
// node benchmarks/p0/channel-calibration.mjs native [consumer-project]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const [peer, root = '.', mode = 'axis', statistic = 'percentiles'] = process.argv.slice(2);
const rows = 4096, channels = 8, rounds = Number(process.argv[6] ?? 128);
assert(Number.isSafeInteger(rounds) && rounds > 0 && rounds % 2 === 0);
assert(['percentiles', 'median'].includes(statistic));
const medianOnly = statistic === 'median';
const levels = medianOnly ? [50] : [50, 99];
const countOffset = levels.length * channels;
const thresholdOffset = countOffset - channels;
function fixture(phase) {
  const input = Float64Array.from({ length: rows * channels }, (_, i) => {
    const column = i % channels, row = Math.floor(i / channels);
    if ((phase && column === 7) || (row + phase) % 8 === column) return NaN;
    return column + Math.sin(0.003 * i + phase) + (row % 37) / 10;
  });
  const holdout = Float64Array.from({ length: 256 * channels }, (_, i) =>
    i % 47 === 0 ? NaN : i % channels + Math.cos(i * 0.07) + (i % 43) / 10);
  // Use a sorted reference independent of the selectors and packing loop.
  const expected = new Float64Array(countOffset + channels);
  for (let j = 0; j < channels; j++) {
    const valid = input.filter((x, i) => i % channels === j && !Number.isNaN(x)).sort();
    for (const [k, q] of levels.entries()) {
      const t = q / 100 * (valid.length - 1), lo = Math.floor(t), hi = Math.ceil(t);
      expected[k * channels + j] = valid.length ? valid[lo] + (valid[hi] - valid[lo]) * (t - lo) : NaN;
    }
    expected[countOffset + j] = holdout.filter((x, i) =>
      i % channels === j && x > expected[thresholdOffset + j]).length;
  }
  return { input, holdout, expected, before: input.slice(), saved: holdout.slice() };
}

async function prepare() {
  if (peer === 'pyodide') {
    const { loadBenchmarkNumpy } = await import('../pyodide-runtime.mjs');
    const { py } = await loadBenchmarkNumpy();
    return py.runPython(`
import numpy as np, warnings
from pyodide.ffi import to_js
def calibrate(data):
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="All-NaN slice encountered")
        return to_js(np.nanpercentile(np.asarray(data.to_py()).reshape(-1, 8), ${JSON.stringify(levels)}, axis=0).ravel())
calibrate`);
  }
  if (peer === 'numpy-ts') {
    const np = await import('numpy-ts'), q = np.array(levels);
    return input => {
      const data = np.frombuffer(input.buffer, 'float64');
      let table, output;
      try {
        table = data.reshape([rows, channels]);
        output = np.nanpercentile(table, q, 0);
        return new Float64Array(output.tobytes());
      } finally {
        output?.dispose(); table?.dispose(); data.dispose();
      }
    };
  }
  assert(['native', 'wasm', 'js'].includes(peer));
  const np = peer === 'js' ? null : createRequire(resolve(root, 'package.json'))('ndarx');
  if (np) assert.equal(np.showRuntime().backend.tier, peer);
  assert(['axis','packed','unscoped'].includes(mode));
  if (np && medianOnly && mode === 'axis') return input => np.withFloat64Scope(s =>
    s.read(s.nanmedianAlong(s.from(input, [rows, channels]), 0)));
  if (np && mode === 'axis') return input => np.withFloat64Scope(s =>
    s.read(s.nanpercentileAlong(s.from(input, [rows, channels]), levels, 0)));
  if (np && mode === 'unscoped') return input => {
    const table = np.fromFloat64Array(input, [rows, channels]);
    return np.toTypedArray(medianOnly ? np.nanmedian(table, { axis: 0 }) : np.nanpercentile(table, levels, { axis: 0 }));
  };
  const scratch = new Float64Array(rows);
  return input => {
    const out = new Float64Array(countOffset);
    for (let j = 0; j < channels; j++) {
      let n = 0;
      for (let i = j; i < input.length; i += channels) {
        if (!Number.isNaN(input[i])) scratch[n++] = input[i];
      }
      if (!n) { out[j] = out[thresholdOffset + j] = NaN; continue; }
      const packed = scratch.subarray(0, n);
      if (np && medianOnly) out[j] = np.median(packed);
      else if (np) {
        const result = np.toTypedArray(np.percentile(packed, levels));
        out[j] = result[0]; out[channels + j] = result[1];
      } else {
        packed.sort();
        for (let k = 0; k < levels.length; k++) {
          const t = levels[k] / 100 * (n - 1), lo = Math.floor(t), hi = Math.ceil(t);
          out[k * channels + j] = packed[lo] + (packed[hi] - packed[lo]) * (t - lo);
        }
      }
    }
    return out;
  };
}

const reduce = await prepare();
function count(input, holdout) {
  if (input.includes(Infinity) || input.includes(-Infinity)) throw new RangeError('Saturated calibration reading');
  const summary = reduce(input);
  if (summary.length !== countOffset) throw new Error('unexpected threshold count');
  const result = new Float64Array(countOffset + channels);
  result.set(summary);
  for (let i = 0; i < holdout.length; i++) {
    const j = i % channels;
    if (holdout[i] > result[thresholdOffset + j]) result[countOffset + j]++;
  }
  return result;
}
const frames = [fixture(0), fixture(1)], times = [];
let held, error = 0;
for (let i = -32; i < rounds; i++) {
  if (!(i % 8)) await turn();
  const { input, holdout, expected } = frames[i & 1];
  const start = performance.now();
  const result = count(input, holdout);
  if (i >= 0) times.push((performance.now() - start) * 1000);
  for (let k = 0; k < result.length; k++) {
    if (k >= countOffset || Number.isNaN(expected[k])) assert.equal(result[k], expected[k]);
    else error = Math.max(error, Math.abs(result[k] - expected[k]));
  }
  assert(error < 1e-12);
  if (!held) held = [result, result.slice()];
  else assert.notEqual(result.buffer, held[0].buffer);
}
assert.deepEqual(held[0], held[1]);
for (const frame of frames) {
  assert.deepEqual(frame.input, frame.before);
  assert.deepEqual(frame.holdout, frame.saved);
}
times.sort((a, b) => a - b);
console.log(JSON.stringify({ peer, mode, statistic, node: process.version, rounds,
  medianUs: times[rounds / 2 - 1], p95Us: times[Math.ceil(rounds * .95) - 1],
  peakMiB: process.resourceUsage().maxRSS / 1024, error }));
