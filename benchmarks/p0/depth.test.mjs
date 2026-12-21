import * as np from '../../dist/index.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { depthFrame, selectDepth } from '../../examples/array-apps/depth.mjs';

test('depth pixels stay aligned and XYZ rows stay in raster order', () => {
  const input = Float32Array.of(
    99, 1, 2, 0.1, 0.8, -0, 4, 8, 1, 0, 0, 1, 0.79,
    NaN, 1, 1, 1, 2, Infinity, 1, 1, 3, 4, Infinity, 1, 1, 2, 3, NaN,
    2, 3, 0, 1, 1, 1, 9, 1, 1, 2, 1, 1.1, 99,
  ).subarray(1, -1);
  const saved = input.slice();
  const { depth, xyz } = depthFrame(input);
  assert.deepEqual(input, saved);
  assert.deepEqual(depth, Float32Array.of(0.1, 8, 0, 0, 0, 0, 0, 0, 0, 0));
  assert.deepEqual(xyz, Float32Array.of(1, 2, 0.1, -0, 4, 8));
  assert.notEqual(depth.buffer, xyz.buffer);
  input.fill(0);
  assert.deepEqual(depthFrame(input).xyz, new Float32Array());
  assert.equal(xyz[0], 1);
  assert.equal(depth[1], 8);
});

test('reject invalid frames and recover with empty and threshold-boundary inputs', () => {
  assert.throws(() => depthFrame(new Float64Array(4)), TypeError);
  assert.throws(() => depthFrame(new Float32Array(3)), TypeError);
  const input = Float32Array.of(1, 2, 0.1, 0.7);
  for (const min of [-1, NaN, 1.1]) assert.throws(() => depthFrame(input, min), RangeError);
  for (const max of [0, -1, Infinity, 1e100, Number.MIN_VALUE]) {
    assert.throws(() => depthFrame(input, 0.7, max), RangeError);
  }
  assert.deepEqual(depthFrame(input, 0.7, 0.1).xyz, input.slice(0, 3));
  assert.deepEqual(depthFrame(new Float32Array()), { depth: new Float32Array(), xyz: new Float32Array() });
});

test('agrees with ordinary masks across partial blocks, resizes and extreme thresholds', () => {
  const buffer = new ArrayBuffer(0, { maxByteLength: 257 * 16 });
  const input = new Float32Array(buffer);
  const tiny = 2 ** -149, large = Math.fround(3.4028234663852886e38);
  for (const rows of [1, 63, 64, 65, 257, 127, 129]) {
    buffer.resize(rows * 16);
    for (let i = 0; i < rows; i++) {
      input.set([i % 7 ? -0 : NaN, i % 13 ? large : -Infinity,
        [tiny, -0, 1, 8, large, Infinity, NaN][i % 7],
        [0, 0.8, 1, 1.1, NaN][i % 5]], 4 * i);
    }
    input.set([-0, tiny, tiny, 1], input.length - 4);
    for (const [min, max] of [[0, tiny], [0.8, 8], [1, large]]) {
      const before = input.slice();
      const ref = selectDepth(np, np.fromFloat32Array(before, [rows, 4]), min, max);
      assert.deepEqual(depthFrame(input, min, max), ref);
      assert.deepEqual(input, before);
    }
  }
});
