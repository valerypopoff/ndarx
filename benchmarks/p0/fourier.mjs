// From the repository root, run one method and band width per process.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const require = createRequire(resolve('package.json'));
const [method, width = '2047'] = process.argv.slice(2);
const bins = Number(width);
const n = 4096;
assert(['fft', 'full', 'bank', 'fft.js', 'oracle'].includes(method));
assert([1, 64, 2047].includes(bins));
const tone = bins === 1 ? 1 : bins === 64 ? 37 : 797;
const frames = Array.from({ length: 8 }, (_, index) =>
  Float64Array.from({ length: n }, (_, t) =>
    9.81 + 1.5 * Math.cos(2 * Math.PI * tone * t / n + index / 8) +
    0.25 * Math.sin(2 * Math.PI * 15 * t / n)));

// Same DC removal, validation, tie rule, and independent amplitude results
// for the bounded finite test frames. Reuse the interleaved FFT workspace.
function direct(FFT) {
  const plan = new FFT(n);
  const input = new Float64Array(n);
  const z = new Float64Array(2 * n);
  return { run(samples) {
    assert.equal(samples.length, n);
    let sum = 0, span = 0;
    for (let t = 0; t < n; t++) {
      input[t] = samples[t] - samples[0];
      sum += input[t];
      span = Math.max(span, Math.abs(input[t]));
    }
    if (!Number.isFinite(span)) throw new RangeError();
    const mean = sum / n;
    for (let t = 0; t < n; t++) input[t] -= mean;
    plan.realTransform(z, input);
    const amplitudes = new Float64Array(bins);
    let peak = 0;
    for (let k = 1; k <= bins; k++) {
      amplitudes[k - 1] = 2 * Math.hypot(z[2 * k] / n, z[2 * k + 1] / n);
      peak = Math.max(peak, amplitudes[k - 1]);
    }
    if (!Number.isFinite(peak) || peak <= 1e-12 * span) throw new RangeError();
    const bin = amplitudes.findIndex(x => peak - x <= peak * 1e-12) + 1;
    return { amplitudes, bin, hz: bin * 4 };
  } };
}

const FFT = method === 'fft.js' ? require('fft.js') : null;
const monitor = FFT ? null : (await import('../../examples/array-apps/signal.mjs')).vibrationMonitor;
if (method === 'oracle') {
  const np = require('ndarx');
  const x = frames[3];
  const z = np.fft(np.fromFloat64Array(x, [n]));
  const half = np.rfft(np.fromFloat64Array(x, [n]));
  for (const part of ['real', 'imag']) {
    assert.deepEqual(np.toTypedArray(half[part]), np.toTypedArray(z[part]).subarray(0, n / 2 + 1));
  }
  const y = np.ifft(z);
  const { amplitudes, hz } = monitor(n, 4 * n, 1, bins, 'fft').run(x);
  const ref = direct(require('fft.js')).run(x);
  assert.equal(hz, ref.hz);
  for (let j = 0; j < bins; j++) assert(Math.abs(amplitudes[j] - ref.amplitudes[j]) < 1e-12);
  const plan = new (require('fft.js'))(n);
  const f = new Float64Array(n * 2);
  const back = new Float64Array(n * 2);
  plan.realTransform(f, x);
  plan.completeSpectrum(f);
  plan.inverseTransform(back, f);
  const arrays = [z.real, z.imag, y.real, y.imag].map(a => Array.from(np.toTypedArray(a)));
  for (let k = 0; k < n * 2; k++) {
    assert(Math.abs(f[k] - arrays[k % 2][k >> 1]) < 1e-10);
    assert(Math.abs(back[k] - arrays[2 + k % 2][k >> 1]) < 1e-12);
  }
  console.log(JSON.stringify({ x: [...x], arrays, amplitudes: [...amplitudes], hz }));
} else {
  const base = process.memoryUsage.rss();
  const start = performance.now();
  const app = FFT ? direct(FFT) : monitor(n, 4 * n, 1, bins, method);
  const setupMs = performance.now() - start;
  const first = app.run(frames[0]);
  const firstMs = performance.now() - start - setupMs;
  for (let j = 0; j < bins; j++) {
    const expected = j + 1 === tone ? 1.5 : j === 14 ? 0.25 : 0;
    assert(Math.abs(first.amplitudes[j] - expected) < 1e-12);
  }
  const times = [], rss = [];
  for (let batch = -4; batch < 64; batch++) {
    await turn();
    for (const x of frames) {
      const t = performance.now();
      const result = app.run(x);
      if (batch >= 0) times.push((performance.now() - t) * 1000);
      assert.equal(result.hz, tone * 4);
      assert(Math.abs(result.amplitudes[tone - 1] - 1.5) < 1e-12);
    }
    rss.push(process.memoryUsage.rss());
  }
  times.sort((a, b) => a - b);
  const mib = bytes => bytes / 1048576;
  console.log(JSON.stringify({ node: process.version, wasm: process.env.NDARX_FORCE_WASM, method, bins,
    setupMs, firstMs, medianUs: times[256], p95Us: times[486], peakMiB: process.resourceUsage().maxRSS / 1024,
    growthMiB: mib(Math.max(...rss) - base), tailMiB: mib(rss.at(-1) - rss[35]),
    setupBytes: app.setup?.importBytes ?? 0, importBytes: first.copies?.importBytes ?? 0,
    exportBytes: first.copies?.exportBytes ?? 0 }));
}
