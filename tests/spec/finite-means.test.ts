// Adversarial finite means, including the output of a public cleaning operation.
import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('finite results when intermediates exceed the dtype', () => {
  for (const single of [false, true]) {
    const dtype = single ? 'float32' : 'float64';
    const max = single ? 2 ** 128 - 2 ** 104 : Number.MAX_VALUE;
    const make = (x: number[], shape = [x.length]) => single
      ? np.fromFloat32Array(Float32Array.from(x), shape)
      : np.fromFloat64Array(Float64Array.from(x), shape);
    it(dtype + ' keeps finite repaired means independent of saturation order', () => {
      const source = make([Infinity, Infinity, -Infinity, -Infinity]);
      const x = np.nanToNum(source);
      expect(np.mean(x)).toBe(0);
      expect(np.nanmean(x)).toBe(0);
      expect(np.mean(x.getItem('::-1'))).toBe(0);
      expect(np.mean(make([max, -max, max, -max]))).toBe(0);
      expect(np.mean(make([max, max, 0, 0]))).toBe(max / 2);
      expect(np.mean(make([max, max, 1, -max, -max]))).toBe(single ? Math.fround(.2) : .2);
      expect(np.tolist(source)).toEqual([Infinity, Infinity, -Infinity, -Infinity]);
    });
    it(dtype + ' distinguishes missing values and true infinities on each axis', () => {
      const x = make([max, max, max, max, -max, 0, -max, 0, NaN, NaN], [5, 2]);
      expect(np.tolist(np.nanmean(x, { axis: 0 }))).toEqual([0, max / 2]);
      expect(np.tolist(np.nanmean(x.T, { axis: -1, keepdims: true }))).toEqual([[0], [max / 2]]);
      expect(np.mean(x)).toBeNaN();
      expect(np.nanmean(make([NaN, NaN]))).toBeNaN();
      expect(np.mean(make([max, max, -Infinity]))).toBe(-Infinity);
      expect(np.nanmean(make([Infinity, NaN, -Infinity]))).toBeNaN();
      expect(np.sum(make([max, max]))).toBe(Infinity);
    });
  }

  it('preserves cancellation across blocks in tall columns and parallel reductions', () => {
    const m = Number.MAX_VALUE;
    const rows = 131072;
    const x = Float64Array.from({ length: rows * 2 }, (_, i) =>
      i < rows ? m : i % 2 ? 0 : -m);
    const a = np.fromFloat64Array(x, [rows, 2]);
    expect(np.tolist(np.mean(a, { axis: 0 }))).toEqual([0, m / 2]);
    expect(np.mean(a)).toBe(m / 4);
    expect(np.nanmean(a)).toBe(m / 4);
  });

  it('centers saturated inputs and averages overflowing sums of finite energies', () => {
    const m = Number.MAX_VALUE;
    const z = np.projectionMeanSquareFloat64(Float64Array.of(m, m, -m, -m), 1, Float64Array.of(1 / m));
    expect(z[0]).toBeCloseTo(1, 12);
    const input = Float64Array.of(0, 0, 1e154, -1e154);
    expect(np.projectionMeanSquareFloat64(input, 1, Float64Array.of(1))[0]).toBe(5e307);
  });

  it('interpolates both ways without overflowing and retains subnormal midpoints', () => {
    const tiny = Number.MIN_VALUE;
    for (const sign of [-1, 1]) {
      const hi = sign * 1e308;
      expect(np.tolist(np.linspace(-hi, hi, 3))).toEqual([-hi, 0, hi]);
      expect(np.tolist(np.linspace(0, sign * 2 * tiny, 5))).toEqual(
        [0, sign * 0, sign * tiny, sign * 2 * tiny, sign * 2 * tiny]);
    }
    // At index 9 the exact value is -5.5 units. Computing 9/14 first
    // biases it toward -5. The reverse grid must make the same tie choice.
    const units = (a: number, b: number) => Array.from(
      np.toTypedArray(np.linspace(a * tiny, b * tiny, 15)), v => v / tiny);
    const expected = [-19, -18, -16, -14, -13, -12, -10, -8, -7, -6, -4, -2, -1, 0, 2];
    expect(units(-19, 2)).toEqual(expected);
    expect(units(2, -19)).toEqual(expected.reverse());
    const offCenter = np.tolist(np.linspace(-1.2e308, 6e307, 4)) as number[];
    expect(offCenter[2]).toBe(0);
    expect(np.tolist(np.linspace(6e307, -1.2e308, 4))).toEqual(offCenter.reverse());
    expect(np.tolist(np.linspace(2 * tiny, 0, 5))).toEqual([2 * tiny, 2 * tiny, tiny, 0, 0]);
    expect(np.tolist(np.linspace(-1e308, 1e308, 1))).toEqual([-1e308]);
    expect(np.tolist(np.linspace(-1e308, 1e308, 0))).toEqual([]);
  });
});
