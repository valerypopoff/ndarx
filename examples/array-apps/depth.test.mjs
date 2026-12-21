import test from 'node:test';
import assert from 'node:assert/strict';
import { depthFrame } from './depth.mjs';

test('depth selection keeps raster holes and aligned coordinates across recovery', () => {
  const points = Float32Array.of(1, 2, 8, .8, NaN, 3, 2, 1, 4, 5, 1, .7, 6, 7, 2, 1);
  const first = depthFrame(points);
  assert.throws(() => depthFrame(points.subarray(1)), TypeError);
  points.fill(0);
  assert.deepEqual(depthFrame(points).xyz, new Float32Array());
  assert.deepEqual(first, { depth: Float32Array.of(8, 0, 0, 2), xyz: Float32Array.of(1, 2, 8, 6, 7, 2) });
});
