// Paired latency control. Use separate processes for peak RSS.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const require = createRequire(new URL('../../package.json', import.meta.url));
const [previous, order, storage] = process.argv.slice(2);
assert(previous && ['time', 'shuffled', 'mixed'].includes(order) && ['fresh', 'reuse'].includes(storage));
const packages = [require(resolve(previous)), require('ndarx')];
assert.equal(packages[0].tier, packages[1].tier);
const base = 1_700_000_000_000;
const ticks = Float64Array.from({ length: 8192 }, (_, i) => base + i);
const times = Float64Array.from({ length: 4097 }, (_, i) => base + 2*i - Number(i % 4 === 1));
const signals = [1, -3].map(k => times.map(t => k * Math.sin((t-base) / 17)));
const shuffled = ticks.map((_, i) => ticks[i * 4051 % ticks.length]);
const clocks = order === 'mixed'
  ? [ticks, ticks.map(t => t + .5), shuffled, ticks.map((_, i) => times[i % times.length])]
  : [order === 'time' ? ticks : shuffled];
const references = clocks.map(clock => signals.map(y => packages[0].interp(clock, times, y)));
const dst = storage === 'reuse' ? new Float64Array(ticks.length) : undefined;
const stages = ['setup', 'first', 'short', 'transition', 'steady'];
const stats = packages.map(() => stages.map(() => []));
for (let pass = -16; pass < 96; pass++) {
  await turn();
  const index = (pass + 16) % clocks.length;
  const expected = references[index];
  const grids = [];
  for (let i = -1; i < 72; i++) {
    const stage = i < 0 ? 0 : i === 0 ? 1 : i < 8 ? 2 : i < 40 ? 3 : 4;
    const y = signals[i & 1];
    for (let j = 0; j < 2; j++) {
      const k = j ^ ((Math.floor(pass / clocks.length) + i) & 1);
      const start = performance.now();
      const result = i < 0 ? packages[k].prepareInterp(clocks[index], times) : grids[k](y, dst);
      const elapsed = (performance.now() - start) * 1000;
      if (pass >= 0) stats[k][stage].push(elapsed);
      if (i < 0) grids[k] = result;
      else {
        assert.deepEqual(result, expected[i & 1]);
        if (dst) assert.equal(result, dst);
      }
    }
  }
}
for (const [k, samples] of stats.entries()) {
  for (const [i, values] of samples.entries()) {
    values.sort((a, b) => a - b);
    console.log(JSON.stringify({ node: process.version, tier: packages[k].tier, order, storage,
      build: k ? 'new' : 'old', stage: stages[i], calls: values.length,
      median: values[values.length/2-1], p95: values[Math.ceil(values.length*.95)-1] }));
  }
}
