// One channel per call. All modes reuse the final output and frequency response.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const [tier, variant, root = '.', rounds = '1024', size = '8192'] = process.argv.slice(2);
const recipe = variant.startsWith('recipe-');
const mode = recipe ? variant.slice(7) : variant;
const n = Number(size), count = Number(rounds);
const jsStable = tier === 'js-stable';
const peer = jsStable || ['fft.js', 'pyodide', 'js-mean'].includes(tier);
assert(jsStable ? variant === 'recipe-prepared-stable' :
  peer ? mode === 'prepared-into' : ['native', 'wasm'].includes(tier));
assert(['raw', 'raw-into', 'prepared', 'prepared-into', 'prepared-mean', 'resident', 'import'].includes(mode)
  || (recipe && mode === 'prepared-stable'));
assert(!recipe || !peer || jsStable);
assert(Number.isInteger(n) && n >= 128 && n % 128 === 0 && Number.isInteger(count) && count > 0);
// Load the same recipe backend for the JS control as for its paired run.
if (!jsStable) process.env.NDARX_FORCE_WASM = tier === 'wasm' ? '1' : '0';
const np = peer ? null : createRequire(resolve(root, 'package.json'))('ndarx');
if (np) assert.equal(np.showRuntime().backend.tier, tier);
// Compile with npm run recipes -- filter. Load the same demo for each
// recipe control and read the final stdout line for benchmark JSON.
const demo = recipe && createRequire(resolve(root, 'package.json'))('./target/recipes/filter.js');
const vector = x => np.fromFloat64Array(x, [x.length]);
const clock = 1700000000000;
const ticks = Float64Array.from({ length: n }, (_, i) => clock + i);
const times = Float64Array.from({ length: n / 2 + 1 }, (_, i) => clock + i * 2 - Number(i % 4 === 1));
const wave = t => Math.abs((t - clock) % 128 - 64) / 32 - 1;
const channels = Array.from({ length: 8 }, (_, i) => times.map(t => 10 + (i + 1) * wave(t)));
const reference = ticks.map(wave);
const center = mode === 'prepared-mean' ? removeMean : mode === 'prepared-stable' ? demo.removeOffset : null;
const gain = np && !center && vector(new Float64Array(n / 2 + 1).fill(1, 1));
const output = new Float64Array(n);
const scratch = mode.endsWith('-into') || center ? new Float64Array(n) : undefined;
const align = np && mode.startsWith('prepared') ? np.prepareInterp(ticks, times) : undefined;
const resident = mode === 'resident' && [vector(ticks), vector(times), channels.map(vector)];
// Equivalent only for a filter that removes DC and keeps every other bin.
function removeMean(frame, out) {
  let sum = 0;
  for (let i = 0; i < n; i++) sum += frame[i];
  for (let i = 0; i < n; i++) out[i] = frame[i] - sum / n;
  return out;
}
async function preparePeer() {
  if (tier === 'pyodide') {
    const { loadBenchmarkNumpy } = await import('../pyodide-runtime.mjs');
    const { py } = await loadBenchmarkNumpy();
    const prepare = py.runPython(`
import numpy as np
def prepare(x, xp):
    ticks, times = x.to_py(), xp.to_py()
    def run(channel, out):
        spectrum = np.fft.rfft(np.interp(ticks, times, channel.to_py()))
        spectrum[0] = 0
        out.assign(np.fft.irfft(spectrum))
    return run
prepare`);
    const run = prepare(ticks, times);
    prepare.destroy();
    return { run, close: () => run.destroy() };
  }
  // Fixed in-range grid. JS controls amortize the search across calls.
  const left = new Uint32Array(n), weight = new Float64Array(n);
  for (let i = 0, k = 0; i < n; i++) {
    while (times[k + 1] < ticks[i]) k++;
    left[i] = k;
    weight[i] = (ticks[i] - times[k]) / (times[k + 1] - times[k]);
  }
  const fft = tier === 'fft.js' && new (createRequire(import.meta.url)('fft.js'))(n);
  const z = fft && new Float64Array(2 * n), time = fft && new Float64Array(2 * n);
  return { run(channel, out) {
    for (let i = 0; i < n; i++) {
      const k = left[i];
      scratch[i] = channel[k] + weight[i] * (channel[k + 1] - channel[k]);
    }
    if (fft) {
      fft.realTransform(z, scratch);
      z[0] = z[1] = 0;
      fft.completeSpectrum(z);
      fft.inverseTransform(time, z);
      for (let i = 0; i < n; i++) out[i] = time[2 * i];
    } else {
      // Same compensated centering as the recipe isolates grid application.
      (center ?? removeMean)(scratch, out);
    }
  } };
}
const control = peer && await preparePeer();
function processChannel(i) {
  const channel = channels[i];
  if (control) {
    control.run(channel, output);
    return output;
  }
  const frame = resident ? np.toTypedArray(np.interp(resident[0], resident[1], resident[2][i]))
    : mode === 'import' ? np.toTypedArray(np.interp(vector(ticks), vector(times), vector(channel)))
    : align ? (scratch ? align(channel, scratch) : align(channel))
    : scratch ? np.interp(ticks, times, channel, scratch) : np.interp(ticks, times, channel);
  return center ? center(frame, output) : np.filterFloat64Frame(frame, gain, true, output);
}
const durations = [];
let error = 0;
for (let k = -64; k < count; k++) {
  if ((k & 7) === 0) await turn();
  const i = k & 7;
  const start = performance.now();
  const result = processChannel(i);
  if (k >= 0) durations.push((performance.now() - start) * 1000);
  assert.equal(result, output);
  for (let j = 0; j < n; j++) error = Math.max(error, Math.abs(result[j] - (i + 1) * reference[j]));
}
control.close?.();
assert(error < 1e-12);
durations.sort((a, b) => a - b);
console.log(JSON.stringify({ platform: process.platform, node: process.version, tier, mode: variant, n, count,
  median: durations[Math.ceil(count / 2) - 1], p95: durations[Math.ceil(count * .95) - 1],
  peak: process.resourceUsage().maxRSS / 1024, error }));
