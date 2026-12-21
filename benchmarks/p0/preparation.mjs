// Compare the same resident input and independent ndarx output in fresh processes.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const [task, mode, root = '.'] = process.argv.slice(2);
assert(['threshold', 'widen', 'clip', 'compare'].includes(task));
assert(['previous', 'direct'].includes(mode));
const np = createRequire(import.meta.url)(resolve(root, 'dist'));
const direct = mode === 'direct';
const rows = 65536;
const input = Float32Array.from({length: rows}, (_, i) => ((i % 257) - 128) / 7);
const source = task === 'widen'
  ? np.fromFloat32Array(input, [rows])
  : task === 'threshold'
    ? np.fromFloat64Array(Float64Array.from({length: rows * 4}, (_, i) =>
        i % 4 === 1 ? input[i >> 2] : i % 4), [rows, 4]).getItem(':,1')
    : np.fromFloat64Array(Float64Array.from(input), [rows]);
const cutoff = np.array([0.5]);
const tasks = {
  threshold: direct ? () => np.greater(source, 0.5) : () => np.greater(source.copy(), np.array([0.5])),
  compare: () => np.greater(source, cutoff),
  widen: direct ? () => source.astype('float64')
    : () => np.fromFloat64Array(Float64Array.from(np.toTypedArray(source)), [rows]),
  clip: direct ? () => np.clip(source, -1, 1) : () => {
    const x = np.toTypedArray(source);
    for (let i = 0; i < x.length; i++) x[i] = Math.min(1, Math.max(-1, x[i]));
    return np.fromFloat64Array(x, [rows]);
  },
};
const run = tasks[task];
const expected = Float64Array.from(input, x =>
  task === 'widen' ? x : task === 'clip' ? Math.min(1, Math.max(-1, x)) : +(x > 0.5));
const first = run();
assert.deepEqual(Float64Array.from(first.toF64Array()), expected);
const times = [];
for (let i = -24; i < 192; i++) {
  if (i % 8 === 0) await turn();
  const start = performance.now();
  const result = run();
  const elapsed = performance.now() - start;
  if (i >= 0) times.push(elapsed * 1000);
  assert.equal(result.size, rows);
}
assert.deepEqual(Float64Array.from(first.toF64Array()), expected);
assert.deepEqual(Float64Array.from(source.toF64Array()), Float64Array.from(input));
times.sort((a,b) => a-b);
console.log(JSON.stringify({node: process.version, tier: np.tier, task, mode, rows,
  median: times[95], p95: times[182], peakMiB: process.resourceUsage().maxRSS / 1024}));
