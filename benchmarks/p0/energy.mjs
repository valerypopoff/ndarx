// Fresh process per mode. Validate every cost and retain the first output.
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { runningEnergyCost, validateReadings } from '../../examples/array-apps/energy.mjs';
import * as np from '../../dist/index.js';

const mode = process.argv[2];
const meters = 4, intervals = 4096;
function fixture(phase) {
  const rates = Float64Array.from({ length: intervals }, (_, i) => (i + phase) % 96 < 32 ? .139 : .281);
  const data = new Float64Array((intervals + 1) * meters);
  data.fill(1e9, 0, meters);
  for (let i = meters; i < data.length; i++) data[i] = data[i - meters] + ((i + phase) % 17) / 10;
  return { data, rates, expected: loop(data, meters, rates) };
}
function loop(data, width, rates) {
  validateReadings(data, width, rates);
  const out = new Float64Array(rates.length * width);
  for (let i = 0; i < out.length; i++) {
    const cost = (data[i + width] - data[i]) * rates[Math.floor(i / width)];
    out[i] = i < width ? cost : out[i - width] + cost;
  }
  return out;
}
function slices(data, width, rates) {
  validateReadings(data, width, rates);
  return np.withFloat64Scope(s => {
    const x = s.from(data, [rates.length + 1, width]);
    const prices = s.from(rates, [rates.length, 1]);
    const usage = s.subtract(s.slice(x, '1:,:'), s.slice(x, ':-1,:'));
    return s.read(s.cumsum(s.multiply(usage, prices), { axis: 0 }));
  });
}
const run = { loop, slices, diff: runningEnergyCost }[mode];
assert(run);
const cases = [fixture(0), fixture(1)];
const times = [], external = [];
let held;
for (let i = -32; i < 512; i++) {
  if (i % 8 === 0) await turn();
  if (global.gc && i >= 0 && i % 64 === 0) {
    global.gc(); await turn(); global.gc();
    external.push(process.memoryUsage().external);
  }
  const { data, rates, expected } = cases[i & 1];
  const start = performance.now();
  const result = run(data, meters, rates);
  if (i >= 0 && !global.gc) times.push((performance.now() - start) * 1000);
  assert.deepEqual(result, expected);
  if (!held) held = result;
  else assert.notEqual(held.buffer, result.buffer);
}
assert.deepEqual(held, cases[0].expected);
assert.deepEqual(cases, [fixture(0), fixture(1)]);
times.sort((a,b) => a - b);
console.log(JSON.stringify({ mode, node: process.version, tier: np.tier,
  medianUs: times[255], p95Us: times[486], peakMiB: process.resourceUsage().maxRSS / 1024, external }));
