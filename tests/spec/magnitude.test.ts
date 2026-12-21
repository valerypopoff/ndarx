import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('Stable magnitudes', () => {
  for (const single of [false, true]) {
    const dtype = single ? 'float32' : 'float64';
    const raw = (xs: number[]) => single ? Float32Array.from(xs) : Float64Array.from(xs);
    const make = (xs: number[], shape = [xs.length]) => single
      ? np.fromFloat32Array(Float32Array.from(xs), shape)
      : np.fromFloat64Array(Float64Array.from(xs), shape);
    const round = single ? Math.fround : (x: number) => x;
    const max = single ? Math.fround(3.4028234663852886e38) : Number.MAX_VALUE;
    const tiny = single ? 2 ** -149 : Number.MIN_VALUE;

    it(dtype + ' avoids false overflow and underflow on arrays and offset vectors', () => {
      for (const x of [tiny, single ? 2 ** -100 : 2 ** -700, 1, single ? 2 ** 100 : 2 ** 700, max]) {
        const array = make([-x, x]);
        const view = raw([9, -x, x, 9]).subarray(1, 3);
        expect(np.rms(array)).toBe(x);
        expect(np.rms(view)).toBe(x);
        const expected = round(x * Math.SQRT2);
        for (const value of [np.norm(view), np.norm(array)]) {
          if (Number.isFinite(expected)) expect(Math.abs(value - expected)).toBeLessThanOrEqual(expected * 3e-15);
          else expect(value).toBe(Infinity);
        }
      }
      expect(np.norm(make([3, -4]))).toBe(5);
      expect(np.norm(raw([3, -4]))).toBe(5);
      expect(np.rms(make([0, max, 0, 0]))).toBe(max / 2);
      expect(np.norm(make([-0]))).toBe(0);
      expect(np.rms(raw([-0]))).toBe(0);
    });

    it(dtype + ' handles empty, invalid, transposed and stepped slices', () => {
      expect(np.norm(make([]))).toBe(0);
      expect(np.rms(raw([]))).toBeNaN();
      expect(np.norm(make([], [0, 2]), { axis: 0 }).tolist()).toEqual([0, 0]);
      expect(np.rms(make([], [2, 0]), { axis: 1 }).tolist()).toEqual([NaN, NaN]);
      for (const op of [np.rms, np.norm]) {
        expect(op(make([-Infinity, NaN]))).toBeNaN();
        expect(op(raw([Infinity, NaN]))).toBeNaN();
        expect(op(make([0, -Infinity]))).toBe(Infinity);
        expect(op(raw([-Infinity]))).toBe(Infinity);
        expect(op(make([-3], []))).toBe(3);
      }
      const m = make([3, 99, 4, 99, 0, 99, 5, 99], [2, 4]).getItem(':,::2');
      const result = np.norm(m, { axis: -1, keepdims: true });
      expect(result.shape).toEqual([2, 1]);
      expect(result.dtype).toBe(dtype);
      expect(result.tolist()).toEqual([[5], [5]]);
      expect(np.rms(m.copy().T, { axis: 0 }).tolist()).toEqual([round(Math.sqrt(12.5)), round(Math.sqrt(12.5))]);
      expect(np.norm(m)).toBe(round(Math.sqrt(50)));
      expect(() => np.norm(m, { axis: 2 })).toThrow();
      expect(() => Reflect.apply(np.rms, null, [m, { ddof: 1 }])).toThrow();
    });
  }

  it('keeps large, tiny and nonfinite channels independent across pairwise block boundaries', () => {
    for (const width of [2, 3, 4, 8, 9]) {
      const rows = 8193;
      const x = Float64Array.from({ length: rows * width }, (_, i) =>
        [1e200, 1e-200, NaN, 0, -Infinity, 1, -2, Number.MIN_VALUE, -0][i % width]);
      const a = np.fromFloat64Array(x, [rows, width]);
      for (const op of [np.norm, np.rms]) {
        const out = np.toTypedArray(op(a, { axis: 0, keepdims: true }));
        for (let j = 0; j < width; j++) expect(out[j]).toBe(op(a.getItem(':,' + j)));
      }
    }
  });

  it('preserves small contributions to long vectors and independent extreme scales', () => {
    const x = new Float64Array(65537).fill(2 ** -27);
    x[0] = 1;
    const expected = Math.sqrt(1 + 2 ** -38);
    expect(Math.abs(np.norm(x) - expected)).toBeLessThan(2e-15);
    expect(Math.abs(np.norm(np.fromFloat64Array(x, [x.length])) - expected)).toBeLessThan(2e-15);
    for (const scale of [2 ** 700, 2 ** -700]) {
      const v = Float64Array.of(3 * scale, -4 * scale, 0, 0);
      expect(np.norm(v)).toBe(5 * scale);
      expect(np.rms(v)).toBe(2.5 * scale);
    }
  });

  it('handles both scopes, detached views and shared input snapshots', () => {
    const x = new Float64Array(new SharedArrayBuffer(16));
    x.set([3, 4]);
    expect(np.norm(x)).toBe(5);
    const detached = x.slice();
    structuredClone(detached.buffer, { transfer: [detached.buffer] });
    expect(() => np.rms(detached)).toThrow();
    expect(() => Reflect.apply(np.norm, null, [new Int32Array(2)])).toThrow();
    expect(() => Reflect.apply(np.norm, null, [x, { axis: 0 }])).toThrow();
    np.withFloat32Scope(s => {
      const a = s.from(Float32Array.of(3, 4), [1, 2]);
      expect(s.norm(a)).toBe(5);
      expect(s.rms(a)).toBe(Math.fround(Math.sqrt(12.5)));
      expect(s.read(s.normAlong(a, 1))).toEqual(Float32Array.of(5));
      expect(s.read(s.rmsAlong(a, 0))).toEqual(Float32Array.of(3, 4));
    });
    np.withFloat64Scope(s => {
      const a = s.from(x, [1, 2]);
      expect(s.norm(a)).toBe(5);
      expect(s.rms(a)).toBe(Math.sqrt(12.5));
      expect(s.read(s.normAlong(a, 1))).toEqual(Float64Array.of(5));
      expect(s.read(s.rmsAlong(a, 0))).toEqual(Float64Array.of(3, 4));
    });
  });
});
