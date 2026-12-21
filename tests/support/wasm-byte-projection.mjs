// Run in a fresh process per installed root-only Wasm consumer.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const [, , directory, count = '160'] = process.argv;
assert.ok(directory && ['160', '1000'].includes(count));
assert.equal(global.gc, undefined);
const np = createRequire(resolve(directory, 'package.json'))('ndarx');
assert.equal(np.tier, 'wasm');
const width = 640, height = 360, rows = width * height;
const matrix = np.fromFloat64Array(Float64Array.of(
  1.125, 0, 0, -0.125, 1, -0.0625, 0, 0, 1.0625,
), [3, 3]);
const source = Uint8Array.from({ length: rows * 3 }, (_, i) => i * 37);
const expected = new Uint8ClampedArray(source.length);
function correct(i) {
  const r = source[i], g = source[i + 1], b = source[i + 2];
  expected[i] = r + (r - g) / 8;
  expected[i + 1] = g;
  expected[i + 2] = b + (b - g) / 16;
}
for (let i = 0; i < source.length; i += 3) correct(i);
const reference = Buffer.from(expected.buffer);
const times = [];
let warmPeakMiB;
const peakMiB = () => process.resourceUsage().maxRSS / 1024;
for (let i = 0; i < Number(count); i++) {
  await turn();
  source[i] ^= 255;
  correct(i - i % 3);
  const start = performance.now();
  const input = np.fromUint8Array(source, [rows, 3]);
  const product = np.matmul(input, matrix).reshape([height, width, 3]);
  const output = np.toUint8ClampedArray(product);
  times.push(performance.now() - start);
  assert.ok(output instanceof Uint8ClampedArray);
  assert.ok(reference.equals(Buffer.from(output.buffer, output.byteOffset, output.byteLength)));
  if (i === 159) warmPeakMiB = peakMiB();
}
times.sort((a, b) => a - b);
console.log(JSON.stringify({ node: process.version, flavor: np.wasmTierFlavor, frames: times.length,
  medianMs: times[times.length / 2 - 1], p95Ms: times[times.length * 0.95 - 1],
  warmPeakMiB, peakMiB: peakMiB() }));
