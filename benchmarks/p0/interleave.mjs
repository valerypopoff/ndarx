// Run each compiled implementation in a fresh process. Rotate layouts in
// one hot loop so a change of width cannot hide behind process startup.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const [file = 'dist/interleave.js', count = '360', mode = 'fixed'] = process.argv.slice(2);
const { interleaveFloat64Into: join } = createRequire(import.meta.url)(resolve(file));
assert(mode === 'fixed' || mode === 'resizable');
const mixed = mode === 'resizable';
function resizableCopy(data) {
  const copy = new Float64Array(new ArrayBuffer(data.byteLength, { maxByteLength: 2 * data.byteLength }));
  copy.set(data);
  return copy;
}
const rounds = Number(count);
assert(Number.isSafeInteger(rounds) && rounds > 0);
const layouts = [[1, 1], [1, 2], [2, 1], [1, 3], [2, 2], [3, 1], [2, 3], [3, 2],
  [3, 3], [4, 4], [2, 7], [8, 1], [5, 11], [17, 5], [16, 16], [1, 64], [64, 1], [128, 128]];
// Fill in place so fixture construction does not dominate peak RSS.
function sequence(length, value) {
  const data = new Float64Array(length);
  for (let i = 0; i < length; i++) data[i] = value(i);
  return data;
}
const cases = layouts.map(([l, r]) => {
  const rows = Math.ceil(40000 / (l + r));
  const left = sequence(rows * l, i => i + 0.5);
  const right = sequence(rows * r, i => -i - 0.5);
  const out = new Float64Array(rows * (l + r));
  const expected = sequence(out.length, i => {
    const row = Math.floor(i / (l + r)), col = i % (l + r);
    return col < l ? left[row * l + col] : right[row * r + col - l];
  });
  const variable = mixed ? [left, right, out].map(resizableCopy) : [];
  return { variable, variableBytes: mixed ? Buffer.from(variable[2].buffer) : null,
    masks: mixed ? Array.from({ length: 7 }, () => []) : undefined,
    layout: l + '+' + r, left, right, rows, out, expected: Buffer.from(expected.buffer),
    bytes: Buffer.from(out.buffer), samples: [] };
});
// A separate --expose-gc run records retained bytes without retaining timings.
const memory = [];
function capture() {
  global.gc();
  memory.push(process.memoryUsage());
}
for (let i = -24; i < rounds; i++) {
  if (global.gc && i >= 0 && i % 500 === 0) capture();
  for (let j = 0; j < cases.length; j++) {
    const c = cases[(j + i + 24) % cases.length];
    const { left, right, rows, out } = c;
    // Each of the seven resizable input/output combinations is immediately
    // followed by a call with the same layout and entirely fixed storage.
    if (mixed) {
      const mask = (i + 24) % 7 + 1;
      const a = mask & 1 ? c.variable[0] : left;
      const b = mask & 2 ? c.variable[1] : right;
      const dest = mask & 4 ? c.variable[2] : out;
      dest[(i + 24) % dest.length] = NaN;
      const begin = performance.now();
      join(a, b, rows, dest);
      const elapsed = performance.now() - begin;
      if (!global.gc && i >= 0) c.masks[mask - 1].push(elapsed);
      assert(c.expected.equals(mask & 4 ? c.variableBytes : c.bytes), c.layout);
    }
    out[(i + 24) % out.length] = NaN;
    const start = performance.now();
    join(left, right, rows, out);
    const elapsed = performance.now() - start;
    if (!global.gc && i >= 0) c.samples.push(elapsed);
    assert(c.expected.equals(c.bytes), c.layout);
  }
}
if (global.gc) capture();
console.log(JSON.stringify({ mode, memory, node: process.version, file, peakKiB: process.resourceUsage().maxRSS,
  cases: global.gc ? undefined : cases.map(({ layout, samples, masks }) => ({ layout, samples, masks })) }));
