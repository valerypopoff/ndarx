import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('Missing readings', () => {
  for (const single of [false, true]) {
    const make = (data: number[], shape = [data.length]) => single
      ? np.fromFloat32Array(Float32Array.from(data), shape)
      : np.fromFloat64Array(Float64Array.from(data), shape);
    const round = single ? Math.fround : (x: number) => x;
    const dtype = single ? 'float32' : 'float64';

    it(dtype + ' distinguishes isnan from isfinite and preserves invalid infinities', () => {
      const x = make([NaN, -Infinity, -0, 0, Infinity, NaN]);
      expect(np.countNonzero(np.isnan(x))).toBe(2);
      expect(np.countNonzero(np.isfinite(x))).toBe(2);
      expect(np.where(np.isnan(x), 1, x).tolist()).toEqual([1, -Infinity, -0, 0, Infinity, 1]);
      for (const op of [np.nanvar, np.nanstd]) {
        for (const values of [[], [NaN], [NaN, Infinity], [1, -Infinity]]) {
          expect(op(make(values))).toBeNaN();
        }
        expect(op(make([NaN, 2]))).toBe(0);
        expect(op(make([2, NaN]), { ddof: 1 })).toBeNaN();
        expect(op(make([3], []))).toBe(0);
      }
    });

    it(dtype + ' distinguishes identical arrays from views sharing storage', () => {
      const data = make([99, 1, 2, NaN, 4, 1, 3, NaN, 4, 99]);
      const a = data.getItem('1:5').reshape([2, 2]);
      const b = data.getItem('5:9').reshape([2, 2]);
      expect(np.countNonzero(np.isnan(a))).toBe(1);
      expect(np.countNonzero(np.notEqual(a, b))).toBe(2);
      expect(np.countNonzero(np.isnan(a.T))).toBe(1);
      expect(np.countNonzero(np.isnan(make([], [0, 2])))).toBe(0);
    });

    it(dtype + ' counts observations per slice, respecting shape, strides and ddof', () => {
      const a = make([1, NaN, 7, NaN, 3, NaN, NaN, Infinity, 5, NaN, NaN, 9], [3, 4]);
      const result = np.nanvar(a, { axis: -2, keepdims: true, ddof: 1 });
      expect(result.dtype).toBe(dtype);
      expect(result.shape).toEqual([1, 4]);
      expect(result.tolist()).toEqual([[4, NaN, NaN, NaN]]);
      expect(np.nanstd(a.T, { axis: 1 }).tolist()).toEqual([round(Math.sqrt(8/3)), NaN, 0, NaN]);
      const view = a.getItem(':,::2');
      expect(np.nanvar(view)).toBe(5);
      expect(np.nanstd(view, { axis: -1 }).tolist()).toEqual([3, 0, 0]);
      expect(np.countNonzero(np.isnan(view))).toBe(2);
      expect(np.nanstd(make([], [0, 3]), { axis: 0 }).tolist()).toEqual([NaN, NaN, NaN]);
      expect(np.nanvar(make([], [0, 3]), { axis: 1 }).shape).toEqual([0]);
      const cube = make([1, 2, 3, 4, NaN, 3, 1, 5], [2, 2, 2]);
      expect(np.nanvar(cube, { axis: 1 }).tolist()).toEqual([[1, 1], [0, 1]]);
    });

    it(dtype + ' scales before subtraction and rounds only at output', () => {
      const huge = single ? Math.fround(3.4028234663852886e38) : Number.MAX_VALUE;
      const tiny = single ? 2 ** -149 : Number.MIN_VALUE;
      const offset = single ? 2 ** 24 : 1e16;
      const a = make([NaN, -huge, huge, NaN, -tiny, tiny, offset, NaN, offset + 2], [3, 3]);
      expect(np.nanstd(a, { axis: 1 }).tolist()).toEqual([huge, tiny, 1]);
      expect(np.nanvar(a, { axis: 1 }).tolist()).toEqual([Infinity, 0, 1]);
      expect(np.nanstd(a.getItem(0))).toBe(huge);
      expect(np.nanstd(a.getItem(1))).toBe(tiny);
      expect(np.nanstd(make([huge, NaN, huge]))).toBe(0);
      expect(np.nanvar(make([offset, NaN, offset + 2]), { ddof: 1 })).toBe(2);
      const x = single ? 2 ** 63 : 2 ** 511;
      expect(np.nanvar(make([-x, x, NaN, -x, x]))).toBe(x * x);
    });
  }

  it('validates dtype, axis, arity and options', () => {
    const a = np.array([1, 2]);
    for (const op of [np.nanstd, np.nanvar, np.isnan]) {
      expect(() => Reflect.apply(op, null, [np.isfinite(a)])).toThrow();
      expect(() => Reflect.apply(op, null, [a, {}, {}])).toThrow();
    }
    for (const op of [np.nanstd, np.nanvar]) {
      for (const opts of [{ axis: 1 }, { ddof: 2 }, { axis: 0.5 }, { keepdims: true }, { out: a }]) {
        expect(() => Reflect.apply(op, null, [a, opts])).toThrow();
      }
    }
  });

  it('keeps scope exports independent and accepts delayed Wasm matrices', () => {
    const values = Float64Array.of(1, NaN, 3, 5);
    const actual = np.withFloat64Scope(s => {
      const a = s.from(values, [2, 2]);
      expect(s.nanvar(a, 1)).toBe(4);
      expect(s.countNonzero(s.isnan(a))).toBe(1);
      return s.keep(s.nanstdAlong(a, 0));
    });
    expect(actual.tolist()).toEqual([1, 0]);
    const out = np.withFloat32Scope(s => {
      const a = s.from(Float32Array.from(values), [2, 2]);
      expect(s.nanstd(a, 1)).toBe(2);
      expect(s.countNonzero(s.isnan(a))).toBe(1);
      return s.read(s.nanvarAlong(a, 0, 1));
    });
    expect(out).toEqual(Float32Array.of(2, NaN));
    const data = new Float64Array(131072).fill(3);
    data[1] = NaN;
    const matrix = np.fromFloat64Array(data, [65536, 2]);
    data.fill(0);
    expect(np.nanstd(matrix, { axis: 0 }).tolist()).toEqual([0, 0]);
    expect(np.countNonzero(np.isnan(matrix))).toBe(1);
  });
});
