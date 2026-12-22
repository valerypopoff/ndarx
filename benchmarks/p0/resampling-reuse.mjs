// Compare public direct and prepared calls with finite in-range controls.
// Include grid rebuilds in the latency samples.
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(new URL('../../package.json', import.meta.url));
const { interp, prepareInterp, tier } = require(process.argv[5] ? resolve(process.argv[5]) : 'ndarx');

const [mode, order, span] = process.argv.slice(2);
const channels = Number(span);
assert(['direct', 'prepared', 'finite', 'indexed', 'weighted'].includes(mode));
assert(['time', 'shuffled'].includes(order) && [1, 8, 64].includes(channels));
const clock = 1_700_000_000_000;
const query = Float64Array.from({ length: 8192 }, (_, i) =>
  clock + (order === 'time' ? i : i * 4051 % 8192));
const wave = t => Math.abs((t - clock) % 128 - 64) / 32 - 1;
const packets = [-1, 1].map(sign => {
  const t = Float64Array.from({ length: 4097 }, (_, i) => clock + 2 * i + sign * Number(i % 4 === 1));
  return { t, values: [t.map(wave), t.map(x => 2 * wave(x) + 3)] };
});
const expected = [query.map(wave), query.map(x => 2 * wave(x) + 3)];
const index = ['indexed', 'weighted'].includes(mode) ? new Uint32Array(query.length) : null;
const fraction = mode === 'weighted' ? new Float64Array(query.length) : null;
function search(t, y, out) {
  let lo = 0;
  for (let i = 0; i < query.length; i++) {
    const x = query[i];
    if (x >= t[lo + 1]) lo++;
    if (x < t[lo] || x >= t[lo + 1]) {
      lo = 0;
      let hi = t.length - 1;
      while (hi - lo > 1) {
        const mid = (hi + lo) >>> 1;
        if (t[mid] <= x) lo = mid;
        else hi = mid;
      }
    }
    if (out) {
      const f = (x - t[lo]) / (t[lo + 1] - t[lo]);
      out[i] = y[lo] + f * (y[lo + 1] - y[lo]);
    } else {
      index[i] = lo;
      if (fraction) fraction[i] = (x - t[lo]) / (t[lo + 1] - t[lo]);
    }
  }
}
let resample;
function evaluate(t, y) {
  if (mode === 'prepared') return resample(y);
  if (mode === 'direct') return interp(query, t, y);
  const out = new Float64Array(query.length);
  if (!index) { search(t, y, out); return out; }
  for (let i = 0; i < query.length; i++) {
    const j = index[i];
    const f = fraction ? fraction[i] : (query[i] - t[j]) / (t[j + 1] - t[j]);
    out[i] = y[j] + f * (y[j + 1] - y[j]);
  }
  return out;
}
const times = [], groups = [], starts = [];
let total = 0, held;
for (let k = -64; k < 1024; k++) {
  if (!(k % 8)) await turn();
  const { t, values } = packets[Math.floor(k / channels) & 1];
  const start = performance.now();
  if (mode === 'prepared' && !(k % channels)) resample = prepareInterp(query, t);
  if (index && !(k % channels)) search(t);
  const output = evaluate(t, values[k & 1]);
  let sum = 0;
  for (const x of output) sum += x * x;
  const rms = Math.sqrt(sum / output.length);
  const elapsed = (performance.now() - start) * 1000;
  if (k >= 0) {
    times.push(elapsed);
    if (!(k % channels)) starts.push(elapsed);
    total += elapsed;
    if ((k + 1) % channels === 0) { groups.push(total); total = 0; }
  }
  assert(Number.isFinite(rms));
  assert.deepEqual(output, expected[k & 1]);
  held ??= output;
  assert.deepEqual(held, expected[0]);
}
const percentile = (a, p) => a.sort((x, y) => x - y)[Math.ceil(a.length * p) - 1];
console.log(JSON.stringify({ mode, order, channels, node: process.version, tier,
  firstUs: percentile(starts, .5), medianUs: percentile(times, .5),
  meanUs: times.reduce((a, b) => a + b) / times.length, p95Us: percentile(times, .95),
  groupP95Us: percentile(groups, .95), peakMiB: process.resourceUsage().maxRSS / 1024 }));
