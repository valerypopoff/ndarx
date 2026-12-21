import { expect, it } from 'vitest';
import * as np from '../../js/index.js';
import { projectionMeanSquareFloat64 as project } from '../../js/index.js';

function chain(x: Float64Array, width: number, weights: Float64Array) {
  const a = np.fromFloat64Array(x, [x.length / width, width]);
  const w = np.fromFloat64Array(weights, [width, weights.length / width]);
  const z = np.matmul(np.subtract(a, np.mean(a, { axis: 0 })), w);
  return np.toTypedArray(np.mean(np.multiply(z, z), { axis: 0 }));
}

it('matches the composed chain through leaf, tree and buffer boundaries', () => {
  for (const rows of [1, 7, 8, 9, 127, 128, 129, 257, 8191, 8192, 8193, 16411]) {
    for (const [features, outputs] of [[4, 2], [4, 1], [3, 5], [1, 1]]) {
      const x = Float64Array.from({ length: rows * features + 1 },
        (_, i) => 1e12 + Math.sin(i) * 10).subarray(1);
      const w = Float64Array.from({ length: features * outputs + 1 },
        (_, i) => (i % 7 - 3) / 8).subarray(1);
      expect(project(x, features, w)).toEqual(chain(x, features, w));
    }
  }
});

it('keeps wide projections exact across dispatch, lane, block and remainder boundaries', () => {
  for (const [features, outputs] of [[5, 4], [8, 9], [16, 8], [16, 32], [32, 17], [64, 8], [64, 9]]) {
    const w = Float64Array.from({ length: features * outputs + 1 },
      (_, i) => (i % 13 - 6) / 16).subarray(1);
    for (const rows of [255, 256, 257, 263, 8193, 8199, 8200, 8319]) {
      const x = Float64Array.from({ length: rows * features + 1 },
        (_, i) => 1e12 + Math.sin(i) * 10).subarray(1);
      expect(project(x, features, w)).toEqual(chain(x, features, w));
    }
  }
});

it('matches individual projections with shifted, extreme and nonfinite channels', () => {
  const features = 9, outputs = 15, rows = 8199;
  const x = Float64Array.from({ length: features * rows }, (_, i) =>
    i % features === 0 ? (i % 2 ? 1 : -1) : Math.sin(i));
  const w = Float64Array.from({ length: features * outputs }, (_, i) => Math.cos(i));
  // One stable shifted column followed by an eight-wide tile, a four-wide
  // tile and a scalar tail. A second shifted column falls inside the tile.
  for (const k of [0, 6]) {
    for (let j = 0; j < features; j++) w[j * outputs + k] = j === 0 ? 1 : 0;
  }
  w[2] = NaN;
  w[8] = Infinity;
  for (const k of [4, 10]) {
    for (let j = 0; j < features; j++) w[j * outputs + k] *= k === 4 ? 1e150 : 1e-150;
  }
  const before = x.slice(), weights = w.slice();
  const result = project(x, features, w);
  for (let k = 0; k < outputs; k++) {
    const column = Float64Array.from({ length: features }, (_, j) => w[j * outputs + k]);
    expect(result[k]).toBe(project(x, features, column)[0]);
  }
  expect(x).toEqual(before);
  expect(w).toEqual(weights);
  w.fill(0);
  expect(project(x, features, w)).toEqual(new Float64Array(outputs));
  expect(result[0]).toBeGreaterThan(0);
});

it('matches scalar projections exactly for all native widths and overlapping inputs', () => {
  for (const features of [16, 32, 64]) {
    const outputs = 512 / features;
    for (const rows of [255, 256, 263, 8193, 8319, 16411]) {
      const x = Float64Array.from({ length: rows * features + 1 },
        (_, i) => Math.sin(i * .47) * (i % 7)).subarray(1);
      const w = x.subarray(0, 512);
      const before = x.slice();
      const actual = project(x, features, w);
      for (let k = 0; k < outputs; k++) {
        const column = Float64Array.from({ length: features }, (_, j) => w[j * outputs + k]);
        expect(actual[k]).toBe(project(x, features, column)[0]);
      }
      expect(x.every((v, i) => Object.is(v, before[i]))).toBe(true);
      w.fill(0);
      expect(project(x, features, w)).toEqual(new Float64Array(outputs));
      expect(actual[0]).toBeGreaterThan(0);
    }
  }
});

it('retains shifted energy corrections and isolates nonfinite output channels', () => {
  for (const features of [16, 32, 64]) {
    const outputs = 512 / features;
    const x = Float64Array.from({ length: features * 513 }, (_, i) =>
      i % features ? Math.sin(i) : (i / features) % 2 ? -1 : 1);
    const w = new Float64Array(512);
    w.set([1, 1e150, 1e-150, Infinity, NaN]);
    w[outputs + 1] = 1e143;
    const actual = project(x, features, w);
    for (let k = 0; k < outputs; k++) {
      const column = Float64Array.from({ length: features }, (_, j) => w[j * outputs + k]);
      expect(actual[k]).toBe(project(x, features, column)[0]);
    }
  }
});

it('uses current weights and keeps independent results without mutating inputs', () => {
  const x = Float64Array.of(1, 2, 3, 4, 3, 4, 5, 6);
  const w = Float64Array.of(1, 0, 0, 1, 0, 0, 0, 1);
  const held = project(x, 4, w);
  w[0] = 3;
  expect([...project(x, 4, w)]).toEqual([9, 4]);
  expect([...held]).toEqual([1, 4]);
  expect([...x]).toEqual([1, 2, 3, 4, 3, 4, 5, 6]);
  expect([...w]).toEqual([3, 0, 0, 1, 0, 0, 0, 1]);
});

it('propagates nonfinite values and handles large and tiny finite scales', () => {
  const w = Float64Array.of(1, 0, 0, 1, 0, 0, 0, 1);
  for (const v of [NaN, Infinity, -Infinity, 1e150, 1e-150]) {
    const x = Float64Array.of(v, v, v, v, -v, -v, -v, -v);
    expect(project(x, 4, w)).toEqual(chain(x, 4, w));
  }
});

it('handles late shift rejection and overflowing sums of finite residuals', () => {
  const w = Float64Array.of(1, 0, 0, 1, 0, 0, 0, 1);
  const x = new Float64Array(257 * 4).fill(10);
  x[x.length - 1] = -12;
  expect(project(x, 4, w)).toEqual(chain(x, 4, w));
  const huge = new Float64Array(256).fill(1.25e307);
  huge[0] = 1e307;
  const small = Float64Array.of(1e-306);
  expect(project(huge, 1, small)).toEqual(chain(huge, 1, small));
  expect(Number.isFinite(project(huge, 1, small)[0])).toBe(true);
});

it('rejects invalid storage and incomplete shapes and recovers', () => {
  const x = Float64Array.of(1, 2, 3, 4);
  for (const width of [0, -1, 3, 1.5, Infinity, NaN]) expect(() => project(x, width, x)).toThrow();
  for (const bad of [new Float64Array(), new Float64Array(new SharedArrayBuffer(32)),
    new Float32Array(4) as unknown as Float64Array, x.subarray(1)]) {
    expect(() => project(bad, 2, x)).toThrow();
    expect(() => project(x, 2, bad)).toThrow();
  }
  Object.defineProperty(x, 'length', { value: 100 });
  expect([...project(x, 2, x)]).toEqual([16, 36]);
});
