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

test('consecutive dense camera calls honor new limits and the final partial tile', () => {
  const rows = 8195, tiny = 2 ** -149;
  const data = new Float32Array(4 * rows + 2).fill(NaN).subarray(1, -1);
  const plane = new Float32Array(rows + 2);
  const cloud = new Float32Array(3 * rows + 2);
  const dst = { aligned: plane.subarray(1, -1), selected: cloud.subarray(1, -1) };
  for (let i = 0; i < rows; i++) data.set([-0, -i, tiny, 1], i * 4);
  data.set([1, 2, 8, 0.8], 4095 * 4);
  data.set([1, 2, 4, 0.9], 4096 * 4);
  data.set([Infinity, 0, 2, 1], 8191 * 4);
  data.set([1, 0, NaN, 1], 8192 * 4);
  data.set([1, -0, 3, 1], 8194 * 4);
  const saved = data.slice();
  for (const [min, max] of [[0.8, 8], [0.9, 4], [1, 3], [0.8, 8]]) {
    plane.fill(17);
    cloud.fill(19);
    const expected = selectDepth(np, np.fromFloat32Array(saved, [rows, 4]), min, max);
    const result = depthFrame(data, min, max, dst);
    assert.deepEqual(result, expected);
    assert.equal(result.depth, dst.aligned);
    assert.equal(result.xyz.buffer, cloud.buffer);
    assert.equal(plane[0], 17);
    assert.equal(plane[rows + 1], 17);
    assert.equal(cloud[0], 19);
    assert(cloud.subarray(1 + result.xyz.length).every(x => x === 19));
    assert.deepEqual(data, saved);
  }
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

test('keeps raster order across index limits, changing density and prior outputs', () => {
  const held = [];
  for (const rows of [65535, 65536, 65537, 19200, 65, 1]) {
    const input = new Float32Array(rows * 4);
    for (const stride of [1, 31, rows, 0]) {
      const expected = new Float32Array(rows);
      const points = [];
      for (let i = 0; i < rows; i++) {
        const keep = stride !== 0 && (rows - i - 1) % stride === 0;
        input.set([i, -i, 2, keep ? 1 : 0], i * 4);
        if (keep) {
          expected[i] = 2;
          points.push(i, -i, 2);
        }
      }
      const result = depthFrame(input);
      assert.deepEqual(result.depth, expected);
      assert.deepEqual(result.xyz, new Float32Array(points));
      for (const values of [result.depth, result.xyz]) {
        assert.equal(values.byteLength, values.buffer.byteLength);
        assert.notEqual(values.buffer, input.buffer);
      }
      if (stride === rows) held.push([result.xyz, rows - 1]);
    }
    input.fill(NaN);
  }
  for (const [xyz, last] of held) assert.deepEqual(xyz, Float32Array.of(last, -last, 2));
});

test('reuses offset buffers for shared inputs with irregular depth and confidence', () => {
  const rows = 19207;
  const points = new Float32Array(new SharedArrayBuffer((4 * rows + 2) * 4), 4, 4 * rows);
  const aligned = new Float32Array(rows + 2).fill(-7);
  const selected = new Float32Array(rows * 3 + 2).fill(-9);
  const dst = { aligned: aligned.subarray(1, -1), selected: selected.subarray(1, -1) };
  let seed = 1;
  for (let i = 0; i < points.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    points[i] = seed / 2 ** 32 * (i % 4 === 2 ? 10 : 1);
  }
  for (const min of [0, 0.79, 1]) {
    const expected = selectDepth(np, np.fromFloat32Array(points.slice(), [rows, 4]), min, 8);
    const actual = depthFrame(points, min, 8, dst);
    assert.deepEqual(actual, expected);
    assert.equal(actual.depth, dst.aligned);
    assert.equal(actual.xyz.buffer, selected.buffer);
    assert.equal(aligned[0], -7);
    assert.equal(aligned.at(-1), -7);
    assert.equal(selected[0], -9);
    assert.equal(selected.at(-1), -9);
  }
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
      const dst = { aligned: new Float32Array(rows).fill(NaN), selected: new Float32Array(rows * 3) };
      assert.deepEqual(depthFrame(input, min, max, dst), ref);
      assert.deepEqual(input, before);
    }
  }
});
