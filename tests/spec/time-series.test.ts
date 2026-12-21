import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('Time series', () => {
  it('takes repeated differences along any axis and handles exhausted axes', () => {
    const x = np.array([[1, 3, 8], [3, 4, 6], [9, 10, 11]]);
    expect(np.diff(x).tolist()).toEqual([[2, 5], [1, 2], [1, 1]]);
    expect(np.diff(x, { axis: -2, n: 2 }).tolist()).toEqual([[4, 5, 7]]);
    expect(np.diff(x.T, { n: 2 }).tolist()).toEqual([[4], [5], [7]]);
    expect(np.diff(x, { n: 0 })).toBe(x);
    expect(np.diff(x, { n: Number.MAX_SAFE_INTEGER }).shape).toEqual([3, 0]);
    expect(np.diff(x, { axis: 0, n: 3 }).shape).toEqual([0, 3]);
    const empty = np.fromFloat64Array(new Float64Array(), [2, 0, 3]);
    expect(np.diff(empty).shape).toEqual([2, 0, 2]);
    expect(np.diff(empty, { axis: 1 }).shape).toEqual([2, 0, 3]);
    expect(np.cumsum(empty).shape).toEqual([0]);
    expect(np.cumsum(empty, { axis: 1 }).shape).toEqual([2, 0, 3]);
    expect(np.diff(x).sharesMemory(x)).toBe(false);
    expect(np.cumsum(x).sharesMemory(x)).toBe(false);
  });

  it('flattens in logical order and preserves independent lanes, signs and nonfinite propagation', () => {
    const x = np.array([[-0, 1, 2], [-0, 4, 6]]);
    expect(np.cumsum(x, { axis: 0 }).tolist()).toEqual([[-0, 1, 2], [-0, 5, 8]]);
    expect(np.cumsum(x.T).tolist()).toEqual([-0, -0, 1, 5, 7, 13]);
    expect(np.cumsum(x.T, { axis: -1 }).tolist()).toEqual([[-0, -0], [1, 5], [2, 8]]);
    const view = x.getItem(':,::-1');
    expect(np.diff(view).tolist()).toEqual([[-1, -1], [-2, -4]]);
    expect(np.cumsum(view, { axis: -1 }).tolist()).toEqual([[2, 3, 3], [6, 10, 10]]);
    const v = np.array([1, Infinity, Infinity, -Infinity, 7, NaN]);
    expect(np.diff(v).tolist()).toEqual([Infinity, NaN, -Infinity, Infinity, NaN]);
    expect(np.cumsum(v).tolist()).toEqual([1, Infinity, Infinity, NaN, NaN, NaN]);
    expect(np.cumsum(np.array([1e16, 1, -1e16])).tolist()).toEqual([1e16, 1e16, 0]);
    const scalar = np.fromFloat64Array(Float64Array.of(-0), []);
    expect(np.cumsum(scalar, { axis: 0 }).tolist()).toEqual([-0]);
    expect(() => np.diff(scalar)).toThrow();
  });

  it('rounds each Float32 step and preserves scope ownership on identity and failure', () => {
    const x = np.fromFloat32Array(Float32Array.of(2 ** 24, 1, -(2 ** 24)), [3]);
    expect(np.cumsum(x).dtype).toBe('float32');
    expect(np.cumsum(x).tolist()).toEqual([2 ** 24, 2 ** 24, 0]);
    expect(np.diff(x, { n: 2 }).tolist()).toEqual([-1]);
    np.withFloat32Scope(s => {
      const h = s.borrow(x);
      expect(s.diff(h, { n: 0 })).toBe(h);
      expect(s.read(s.cumsum(s.diff(h)))).toEqual(Float32Array.of(-16777215, -33554432));
    });
    expect(np.toTypedArray(x)[1]).toBe(1);
    np.withFloat64Scope(s => {
      const h = s.from(Float64Array.of(1, 4, 2), [3]);
      np.withFloat64Scope(other => { expect(() => other.diff(h)).toThrow(); });
      expect(() => s.cumsum(h, { axis: 1 })).toThrow();
      expect(s.read(s.cumsum(s.diff(h)))).toEqual(Float64Array.of(3, 1));
    });
  });

  it('rejects invalid orders, axes, types and options', () => {
    const x = np.array([1, 2]);
    for (const n of [-1, .5, Infinity, Number.MAX_SAFE_INTEGER + 1]) expect(() => np.diff(x, { n })).toThrow();
    for (const fn of [np.diff, np.cumsum]) {
      for (const args of [[], [np.equal(x, 1)], [x, 1], [x, {}, {}], [x, { out: x }],
        [x, { axis: -2 }], [x, { axis: 1 }], [x, { axis: .1 }]]) {
        expect(() => Reflect.apply(fn, null, args)).toThrow();
      }
    }
  });
});
