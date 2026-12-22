// Measure setup alone, with optional output pressure between grids.
// Run each package in a fresh process so the other build cannot trigger GC.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const [root, order, storage, rounds = '1024'] = process.argv.slice(2);
const { prepareInterp, interp, tier } = createRequire(import.meta.url)(resolve(root));
assert(['time', 'shuffled'].includes(order) && ['fresh', 'reuse', 'setup'].includes(storage));
const base = 1_700_000_000_000;
const ticks = Float64Array.from({ length: 8192 }, (_, i) => base + (order === 'time' ? i : i*4051 % 8192));
const times = Float64Array.from({ length: 4097 }, (_, i) => base + 2*i - Number(i % 4 === 1));
const y = times.map(t => Math.sin((t-base) / 17));
const expected = interp(ticks, times, y);
const dst = storage === 'reuse' ? new Float64Array(ticks.length) : undefined;
const timings = [];
for (let i = -64; i < Number(rounds); i++) {
  await turn();
  const start = performance.now();
  const align = prepareInterp(ticks, times);
  if (i >= 0) timings.push((performance.now() - start) * 1000);
  if (storage !== 'setup' || i === 0) {
    let result;
    for (let k = 0; k < (storage === 'setup' ? 1 : 72); k++) result = align(y, dst);
    assert.deepEqual(result, expected);
  }
}
timings.sort((a,b) => a-b);
const pct = p => timings[Math.ceil(p * timings.length)-1];
console.log(JSON.stringify({node:process.version,tier,order,storage,count:timings.length,
  median:pct(.5),p95:pct(.95),p99:pct(.99),peak:process.resourceUsage().maxRSS/1024}));
