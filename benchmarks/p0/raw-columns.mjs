import * as np from '../../dist/index.js';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';

const [task, mode, precision = '64', pattern = 'regular'] = process.argv.slice(2);
assert(['levels', 'spread'].includes(task) && ['32', '64'].includes(precision));
assert(['regular', 'sparse', 'mixed'].includes(pattern));
const single = precision === '32', levels = task === 'levels';
const Type = single ? Float32Array : Float64Array;
const scope = single ? np.withFloat32Scope : np.withFloat64Scope;
const width = levels ? 3 : 8;
const batches = (pattern === 'mixed' ? [8192, 2048, 8192, 4096] : levels ? [4096, 4096] : [8192, 8192]).map((rows, phase) => {
  const data = Type.from({ length: rows * width }, (_, i) => {
    const j = i % width, r = Math.floor(i / width);
    if (levels) return (r % 2 ? 1 : -1) * (phase % 2 && j === 2 ? 0 : j + 1 + phase);
    const absent = (pattern === 'sparse' || (pattern === 'mixed' && phase >= 2))
      ? ((Math.imul((r >> 1) + j, 2654435761) >>> 28) === 0) : ((r >> 1) + j + phase) % 2 === 0;
    return absent ? NaN : 1000 + (r % 2 ? 1 : -1) * (j + 1 + phase);
  });
  const shape = [rows, width];
  const a = single ? np.fromFloat32Array(data, shape) : np.fromFloat64Array(data, shape);
  const reduced = levels ? np.rms(a, { axis: 0 }) : np.nanstd(a, { axis: 0 });
  return {
    data, shape, a, reduced, copy: data.slice(), expected: np.toTypedArray(reduced),
    missing: np.countNonzero(np.isnan(a))
  };
});

function js({ data, shape }) {
  const out = new Type(width);
  let missing = 0;
  for (let j = 0; j < width; j++) {
    let n = 0, sum = 0, peak = 0;
    for (let i = j; i < data.length; i += width) {
      const x = data[i];
      if (levels) peak = Math.max(peak, Math.abs(x));
      else if (Number.isNaN(x)) missing++;
      else { n++; sum += x; }
    }
    if (levels && peak === 0) continue;
    const mean = sum / n;
    let moment = 0;
    for (let i = j; i < data.length; i += width) {
      const x = data[i];
      if (levels) moment += (x / peak) ** 2;
      else if (!Number.isNaN(x)) moment += (x - mean) ** 2;
    }
    out[j] = levels ? peak * Math.sqrt(moment / shape[0]) : Math.sqrt(moment / n);
  }
  return { out, missing };
}

const operations = {
  import: b => scope(s => { s.from(b.data, b.shape); }),
  reduce: b => scope(s => { const a = s.borrow(b.a); if (levels) s.rmsAlong(a, 0); else s.nanstdAlong(a, 0); }),
  mask: b => scope(s => s.countNonzero(s.isnan(s.borrow(b.a)))),
  export: b => np.toTypedArray(b.reduced),
  scoped: b => scope(s => {
    const a = s.from(b.data, b.shape);
    return { out: s.read(levels ? s.rmsAlong(a, 0) : s.nanstdAlong(a, 0)), missing: levels ? 0 : s.countNonzero(s.isnan(a)) };
  }),
  js,
  raw: b => {
    if (levels) return { out: np.rmsColumns(b.data, width), missing: 0 };
    const { std, missing } = np.nanstdColumns(b.data, width);
    return { out: std, missing };
  },
};
const run = operations[mode], times = [], external = [];
let held;
for (let i = -64; i < 512; i++) {
  if (i % 8 === 0) await turn();
  if (global.gc && i >= 0 && i % 64 === 0) { global.gc(); await turn(); global.gc(); external.push(process.memoryUsage().external); }
  const batch = batches[(i + 64) % batches.length];
  const t = performance.now();
  const result = run(batch);
  if (i >= 0 && !global.gc) times.push((performance.now() - t) * 1000);
  if (result?.out) {
    assert.deepEqual(result.out, batch.expected);
    assert.equal(result.missing, batch.missing);
    if (held) assert.notEqual(result.out.buffer, held.buffer);
    held ??= result.out;
  }
}
if (held) assert.deepEqual(held, batches[0].expected);
for (const b of batches) assert.deepEqual(b.data, b.copy);
times.sort((a, b) => a - b);
console.log(JSON.stringify({
  node: process.version, tier: np.tier, task, mode, precision, pattern,
  medianUs: times[255], p95Us: times[486], peakMiB: process.resourceUsage().maxRSS / 1024, external
}));
