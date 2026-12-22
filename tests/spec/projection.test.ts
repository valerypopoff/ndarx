import { expect, it } from 'vitest';
import * as np from '../../js/index.js';
import { projectionMeanSquareFloat64 as project } from '../../js/index.js';

function chain(x: Float64Array, width: number, weights: Float64Array) {
  const a = np.fromFloat64Array(x, [x.length / width, width]);
  const w = np.fromFloat64Array(weights, [width, weights.length / width]);
  const z = np.matmul(np.subtract(a, np.mean(a, { axis: 0 })), w);
  return np.toTypedArray(np.mean(np.multiply(z, z), { axis: 0 }));
}

it('retains fractional clock centers on request without changing default rounding', () => {
  const base = 1_700_000_000, tick = 2 ** -22;
  for (const [width, outputs] of [[1, 1], [4, 2], [16, 32], [32, 16], [64, 8]]) {
    const w = new Float64Array(width * outputs);
    w.fill(1, 0, outputs);
    const x = new Float64Array(256 * width);
    for (const grouped of [true, false]) {
      for (let i = 0; i < 256; i++) x[i * width] = base + tick * (grouped ? i >> 7 : i % 2);
      const saved = x.slice();
      const precise = project(x, width, w, { centering: 'relative' });
      expect(precise.every(v => v === (tick / 2) ** 2)).toBe(true);
      expect(project(x, width, w)).toEqual(chain(x, width, w));
      expect(x).toEqual(saved);
      x.fill(0);
      expect(precise[0]).toBe((tick / 2) ** 2);
    }
  }
});

it('centers mixed-sign, offset and ordinary channels independently', () => {
  const opts = { centering: 'relative' } as const;
  const a = 2 ** 52;
  const w = Float64Array.of(1, 2, -1, 1, 1, 0);
  const x = Float64Array.of(a, -a, 1, a + 1, -a - 1, -1);
  expect([...project(x, 3, w, opts)]).toEqual([0, 0.25]);
  // Exercise multiple output tiles and a partial last tile.
  const weights = Float64Array.from({ length: 67 }, (_, i) => i - 32);
  const data = Float64Array.from({ length: 130 }, (_, i) => a + (i & 1));
  expect(project(data, 1, weights, opts)).toEqual(weights.map(v => v*v/4));
  const ordinary = Float64Array.of(-1, 2, 1, -2);
  expect(project(ordinary, 2, w, opts)).toEqual(project(ordinary, 2, w));
  // Force the scaled retry when summing otherwise finite squares.
  const scale = 2 ** 512;
  expect(project(Float64Array.of(a, a + 1, a, a + 1), 1, Float64Array.of(scale), opts)[0]).toBe(2 ** 1022);
  expect(() => Reflect.apply(project, null, [x, 3, w, { centering: 'unknown' }])).toThrow();
  expect(() => Reflect.apply(project, null, [x, 3, w, { ...opts, extra: 1 }])).toThrow();
});

it('recovers sparse overflowing squares only for relative projections across kernels', () => {
  const opts = { centering: 'relative' } as const;
  for (const [features, outputs] of [[1, 1], [4, 2], [7, 13], [16, 32], [32, 16], [64, 8]]) {
    const x = new Float64Array(4096 * features);
    x[0] = 2 ** 513;
    x[features] = -x[0];
    const w = new Float64Array(features * outputs);
    w[outputs - 1] = -1;
    if (outputs > 2) {
      w[1] = 2 ** -513;
      w[2] = 1;
    }
    const expected = new Float64Array(outputs);
    expected[outputs - 1] = 2 ** 1015;
    if (outputs > 2) {
      expected[1] = 2 ** -11;
      expected[2] = 2 ** 1015;
    }
    expect(project(x, features, w)[outputs - 1]).toBe(Infinity);
    const precise = project(x, features, w, opts);
    expect(precise).toEqual(expected);
    expect(x[0]).toBe(2 ** 513);
    expect(w[outputs - 1]).toBe(-1);
    x.fill(0);
    w.fill(0);
    expect(precise).toEqual(expected);
  }
});

it('keeps the fractional center during retry and restores non-power-of-two means', () => {
  const opts = { centering: 'relative' } as const;
  const x = new Float64Array(4096 * 2);
  for (let i = 0; i < 4096; i++) x[2*i+1] = 2 ** 52 + (i % 2);
  x[0] = 2 ** 513;
  x[2] = -x[0];
  expect(project(x, 2, Float64Array.of(1, 0, 0, 1), opts)).toEqual(Float64Array.of(2 ** 1015, .25));
  // Only the two flipped rows survive cancellation. Dropping the half-tick
  // during the retry would give every other row a large spurious score.
  for (let i = 0; i < 4096; i++) x[2*i] = ((i % 2) - .5) * (i < 2 ? -1 : 1);
  const weight = 2 ** 513;
  expect(project(x, 2, Float64Array.of(weight, -weight), opts)[0]).toBe(2 ** 1015);
  const sparse = new Float64Array(257);
  sparse[255] = -(2 ** 513);
  sparse[256] = -sparse[255];
  expect(project(sparse, 1, Float64Array.of(1), opts)[0]).toBe(2 ** 1023 * (16 / 257));
});

it('preserves true overflow and NaNs instead of clamping to a finite energy', () => {
  const opts = { centering: 'relative' } as const;
  const w = Float64Array.of(1, 0, Infinity, NaN);
  for (const a of [1.5 * 2 ** 512, 2 ** 600]) {
    expect([...project(Float64Array.of(a, -a), 1, w, opts)]).toEqual([Infinity, 0, Infinity, NaN]);
  }
  for (const a of [NaN, Infinity, -Infinity]) {
    expect(project(Float64Array.of(0, a), 1, w, opts).every(Number.isNaN)).toBe(true);
  }
});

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
