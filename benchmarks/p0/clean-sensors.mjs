// Compare resident table -> independent JS feature and target buffers.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';
import { composed, manual } from './clean-sensors-control.mjs';
import { cleanSensors } from '../../examples/array-apps/clean-sensors.mjs';

const [mode, root = '.'] = process.argv.slice(2);
assert(['manual', 'direct', 'application', 'export', 'loop', 'composed', 'reuse', 'loop-reuse'].includes(mode));
const np = createRequire(import.meta.url)(resolve(root, 'dist'));
const n = Number(process.argv[4] ?? 32768);
const jobs = Number(process.argv[5] ?? 128);
assert(Number.isSafeInteger(jobs) && jobs > 0);
assert(Number.isSafeInteger(n) && n > 0);
const raw = new Float64Array(n * 3);
const expectedX = [], expectedY = [];
for (let i = 0; i < n; i++) {
  const a = i % 5 ? i / 100 : NaN;
  const b = i % 7 ? -i : Infinity;
  const y = i % 11 ? i : -Infinity;
  raw.set([a, b, y], i * 3);
  if (i % 11 && (i % 5 || i % 7)) {
    expectedX.push(i % 5 ? a : b);
    expectedY.push(y);
  }
}
const expected = { temperatures: Float64Array.from(expectedX), targets: Float64Array.from(expectedY) };
const table = np.fromFloat64Array(raw, [n, 3]);

// Previous public route builds flags in JS and gathers with the same row mask.
function exported() {
  const a = np.toTypedArray(table.getItem(':,0'));
  const b = np.toTypedArray(table.getItem(':,1'));
  const y = table.getItem(':,2');
  const labels = np.toTypedArray(y);
  const flags = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(a[i])) a[i] = b[i];
    flags[i] = Number(Number.isFinite(a[i]) && Number.isFinite(labels[i]));
  }
  return np.withFloat64Scope(s => {
    const keep = s.rowMask(flags);
    return { temperatures: s.read(s.booleanMask(s.from(a, [n]), keep)),
      targets: s.read(s.booleanMask(s.borrow(y), keep)) };
  });
}

function loop() {
  const data = transfer ? np.copyToFloat64Array(table, transfer) : np.toTypedArray(table);
  const [temperatures, targets] = outputs ?? [new Float64Array(n), new Float64Array(n)];
  let count = 0;
  for (let i = 0; i < data.length; i += 3) {
    const t = Number.isFinite(data[i]) ? data[i] : data[i+1];
    if (Number.isFinite(t) && Number.isFinite(data[i+2])) {
      temperatures[count] = t;
      targets[count++] = data[i+2];
    }
  }
  if (outputs) return { temperatures: temperatures.subarray(0, count), targets: targets.subarray(0, count) };
  return { temperatures: temperatures.slice(0, count), targets: targets.slice(0, count) };
}
const reuse = mode === 'reuse' || mode === 'loop-reuse';
const outputs = reuse ? [new Float64Array(n), new Float64Array(n)] : undefined;
const transfer = mode === 'loop-reuse' ? new Float64Array(raw.length) : undefined;
const run = {
  manual: () => manual(np, table),
  application: () => cleanSensors(np, table),
  direct: () => np.withFloat64Scope(s => {
    const [temperatures, targets] = s.readFiniteColumns(s.borrow(table), [[0, 1], 2]);
    return { temperatures, targets };
  }),
  reuse: () => cleanSensors(np, table, outputs),
  composed: () => composed(np, table),
  export: exported,
  loop,
  'loop-reuse': loop,
}[mode];
const first = run(), times = [];
for (let i = -16; i < jobs; i++) {
  await turn();
  const start = performance.now();
  const output = run();
  if (i >= 0) times.push((performance.now() - start) * 1000);
  assert.deepEqual(output, expected);
  if (reuse) {
    assert.equal(output.temperatures.buffer, outputs[0].buffer);
    assert.equal(output.targets.buffer, outputs[1].buffer);
  } else for (const key of Object.keys(output)) assert.notEqual(first[key].buffer, output[key].buffer);
}
assert.deepEqual(first, expected);
assert.deepEqual(np.toTypedArray(table), raw);
times.sort((a,b) => a-b);
console.log(JSON.stringify({ node: process.version, tier: np.tier, mode, rows: n,
  kept: first.targets.length, jobs, median: times[Math.ceil(jobs / 2) - 1],
  p95: times[Math.ceil(jobs * .95) - 1], peakMiB: process.resourceUsage().maxRSS / 1024 }));
