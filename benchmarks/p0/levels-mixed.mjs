// Calibrated Float64 triples -> owned RMS axes and resultant, including silence.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PerformanceObserver } from 'node:perf_hooks';
import { setImmediate as turn } from 'node:timers/promises';

const [tier, root = '.', mode = 'mixed'] = process.argv.slice(2);
assert(['native', 'wasm', 'scaled'].includes(tier));
assert(['short', 'mixed', 'signals', 'profile', 'copy'].includes(mode));
const profile = mode === 'profile' || mode === 'copy';
assert(!profile || tier !== 'scaled');
process.env.NDARX_FORCE_WASM = tier === 'wasm' ? '1' : '0';
const np = tier === 'scaled' ? null : createRequire(resolve(root, 'package.json'))('ndarx');
if (np) assert.equal(np.tier, tier);
const run = np ? (await import(pathToFileURL(resolve(root, 'examples/array-apps/signal.mjs')))).vibrationLevels
  : function scaled(input) {
    const axes = new Float64Array(3);
    for (let j = 0; j < 3; j++) {
      let peak = 0, sum = 0;
      for (let i = j; i < input.length; i += 3) peak = Math.max(peak, Math.abs(input[i]));
      if (peak === 0) continue;
      for (let i = j; i < input.length; i += 3) sum += (input[i] / peak) ** 2;
      axes[j] = peak * Math.sqrt(sum / (input.length / 3));
    }
    return { axes, resultant: Math.hypot(...axes) };
  };

function frame(rows, levels, kind) {
  const input = Float64Array.from({ length: rows * 3 }, (_, i) => (i % 2 ? -1 : 1) * levels[i % 3]);
  return { input, saved: input.slice(), levels, resultant: Math.hypot(...levels), kind };
}
const short = mode === 'short';
const ordinary = frame(4096, [3, 4, 12], 'active');
const quiet = frame(4096, [1.5, 2, 0], 'quiet');
const frames = short ? [ordinary, quiet] : [
  ordinary, quiet, frame(2048, [0, 2, 1], 'quiet'), frame(8192, [3, 4, 1], 'active'),
  frame(2048, [7, 4, 2], 'active'), frame(8192, [0, 0, 0], 'quiet'),
  frame(4096, [2, 0, 4], 'quiet'), frame(4096, [1, 1, 3], 'active'),
];
if (mode === 'signals') {
  // No silent channels. Include zero crossings, late starts and an impulse.
  for (const [id, f] of frames.entries()) {
    const rows = f.input.length / 3;
    const delay = id % 2 ? rows * 3 / 4 : 0;
    for (let i = 0; i < rows; i++) {
      f.input[3*i] = 3 * Math.sin(i * 2 * Math.PI / 64);
      f.input[3*i+1] = i < delay ? 0 : 4 * Math.cos(i * 2 * Math.PI / 128);
      f.input[3*i+2] = i === rows - 1 - (id % 2) ? -12 : 0;
    }
    f.saved = f.input.slice();
    f.levels = [3 / Math.SQRT2, 4 * Math.sqrt((rows - delay) / (2 * rows)), 12 / Math.sqrt(rows)];
    f.resultant = Math.hypot(...f.levels);
  }
}
const exceptional = frame(4096, [1e200, 1e-200, 0], 'extreme');
function check(result, f) {
  const { axes, resultant } = result;
  assert(axes instanceof Float64Array && axes.length === 3 && axes.buffer !== f.input.buffer);
  for (let j = 0; j < 3; j++) assert(Math.abs(axes[j] - f.levels[j]) <= f.levels[j] * 1e-12);
  assert(Math.abs(resultant - f.resultant) <= f.resultant * 1e-12);
}
const gc = [];
const observer = new PerformanceObserver(list => {
  for (const e of list.getEntries()) gc.push([e.startTime, e.startTime + e.duration]);
});
if (profile) observer.observe({ entryTypes: ['gc'] });
const samples = [], stages = [];
let held;
const rounds = short ? 512 : 8192;
for (let i = short ? -32 : -512; i < rounds; i++) {
  if (!(i % 8)) await turn();
  const f = !short && mode !== 'signals' && (i & 31) === 31 ? exceptional : frames[i & (frames.length - 1)];
  const start = performance.now();
  let result;
  if (profile) {
    const x = mode === 'copy' ? f.input.slice() : f.input;
    const ready = performance.now();
    const axes = np.rmsColumns(x, 3);
    const reduced = performance.now();
    result = { axes, resultant: np.norm(axes) };
    const end = performance.now();
    if (i >= 0) stages.push({ start, ready, reduced, end, kind: f.kind, rows: x.length / 3 });
  } else result = run(f.input);
  if (i >= 0) samples.push((performance.now() - start) * 1000);
  check(result, f);
  if (held) assert.notEqual(held.axes.buffer, result.axes.buffer);
  held ??= result;
}
await turn();
await turn();
observer.disconnect();
check(held, ordinary);
for (const f of [...frames, exceptional]) assert.deepEqual(f.input, f.saved);
const peak = process.resourceUsage().maxRSS / 1024;
function stats(values) {
  values.sort((a, b) => a - b);
  return { median: values[Math.ceil(values.length / 2) - 1], p95: values[Math.ceil(values.length * .95) - 1] };
}
const report = { platform: process.platform, node: process.version, tier, mode, rounds, peak };
if (!profile) Object.assign(report, stats(samples));
else {
  const time = (from, to, data = stages) => stats(data.map(r => (r[to] - r[from]) * 1000));
  const threshold = stats(stages.map(r => (r.end - r.start) * 1000)).p95;
  const tail = stages.filter(r => (r.end - r.start) * 1000 >= threshold);
  const reduction = kind => time('ready', 'reduced', stages.filter(r => r.kind === kind && r.rows === 4096));
  Object.assign(report, { copy: time('start', 'ready'), active: reduction('active'), quiet: reduction('quiet'),
    extreme: reduction('extreme'), norm: time('reduced', 'end'), tail: tail.length,
    overlap: tail.filter(r => gc.some(([a, b]) => a < r.end && b > r.start)).length });
}
console.log(JSON.stringify(report));
