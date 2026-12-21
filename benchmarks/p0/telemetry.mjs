// Same client and facade in both directories, only the solver binaries differ.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate as turn } from 'node:timers/promises';

const [build = '.', mode = 'bench'] = process.argv.slice(2);
const root = resolve(build);
const np = createRequire(resolve(root, 'package.json'))('ndarx');
const { compressTelemetry, restoreTelemetry } = await import(pathToFileURL(resolve(root, 'examples/array-apps/telemetry.mjs')));
const csv = readFileSync(new URL('./telemetry.csv', import.meta.url), 'utf8').trim().split(/\r?\n/);
assert.equal(csv.shift(), 'rss,heapTotal,heapUsed,external,arrayBuffers');
const data = Float64Array.from(csv.flatMap(row => row.split(',').map(Number)));
assert.equal(data.length, 2000);
const archive = compressTelemetry(data, 5);
const payload = archive.mean.byteLength + archive.scores.byteLength + archive.axes.byteLength;
assert.equal(archive.rank, 2);
assert.equal(payload, 6520);
const restored = restoreTelemetry(archive);
let error = 0, total = 0;
for (let i = 0; i < data.length; i++) {
  error += (restored[i] - data[i]) ** 2;
  total += (data[i] - archive.mean[i % 5]) ** 2;
}
assert(Math.abs(1 - error / total - archive.explained) < 1e-12);
if (mode === 'oracle') {
  console.log(JSON.stringify({ rank: archive.rank, explained: archive.explained, restored: [...restored] }));
} else {
  assert(['bench', 'long'].includes(mode));
  const count = mode === 'long' ? 2500 : 500;
  const times = [];
  const base = process.memoryUsage.rss();
  for (let i = 0; i < count + 50; i++) {
    const start = performance.now();
    const packed = compressTelemetry(data, 5);
    const output = restoreTelemetry(packed);
    if (i >= 50) times.push((performance.now() - start) * 1000);
    assert.equal(packed.rank, archive.rank);
    assert.deepEqual(output, restored);
    if (i % 10 === 9) await turn();
  }
  times.sort((a, b) => a - b);
  console.log(JSON.stringify({ build, node: process.version, tier: np.tier, flavor: np.wasmTierFlavor,
    count, median: times[count / 2 - 1], p95: times[0.95 * count - 1], peak: process.resourceUsage().maxRSS / 1024,
    growth: (process.memoryUsage.rss() - base) / 1048576, payload, explained: archive.explained }));
}
