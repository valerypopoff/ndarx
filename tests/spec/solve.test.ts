import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('public Float64 solve', () => {
  it('pivots contiguous offset views without aliasing or changing inputs', () => {
    const a = np.array([[9, 9], [0, 2], [3, 1]]).getItem('1:');
    const b = np.array([9, 4, 5]).getItem('1:');
    const x = np.solve(a, b);
    expect(x.dtype).toBe('float64');
    expect(x.isView).toBe(false);
    expect(x.sharesMemory(a)).toBe(false);
    expect(x.sharesMemory(b)).toBe(false);
    expect(np.solve(a, b).sharesMemory(x)).toBe(false);
    np.toTypedArray(x).fill(NaN);
    expect(x.tolist()).toEqual([1, 2]);
    expect(a.tolist()).toEqual([[0, 2], [3, 1]]);
    expect(b.tolist()).toEqual([4, 5]);
  });

  it('keeps the RHS rank, including empty systems and zero columns', () => {
    expect(np.solve(np.ones([1, 1]), np.ones([1, 1])).shape).toEqual([1, 1]);
    expect(np.solve(np.zeros([0, 0]), np.zeros([0])).shape).toEqual([0]);
    expect(np.solve(np.zeros([2, 2]), np.zeros([2, 0])).shape).toEqual([2, 0]);
  });

  it('scales extreme equations and their corresponding target rows together', () => {
    const a = np.array([[1e308, 1e308], [1e308, -1e308]]);
    expect(np.solve(a, np.array([1e308, 0])).tolist()).toEqual([0.5, 0.5]);
    const mixed = np.array([[0, 1e-310], [1e308, 0]]);
    const targets = np.array([[1e-310, 2e-310], [1e308, -1e308]]);
    expect(np.solve(mixed, targets).tolist()).toEqual([[1, -1], [1, 2]]);
  });

  it('rejects invalid shapes, dtypes, layouts and arities', () => {
    const a = np.array([[2, 0], [0, 3]]), b = np.ones([2]);
    const call = np.solve as (...args: unknown[]) => unknown;
    for (const args of [[b, b], [np.ones([2, 3]), b], [a, np.ones([3])],
      [a, np.fromFloat64Array(new Float64Array(2), [2, 1, 1])],
      [a.T, b], [a, b.getItem('::-1')], [np.ones([2, 2], 'float32'), b],
      [a, np.ones([2], 'float32')], [a, b, 0], [a], [{}, b]]) {
      expect(() => call(...args)).toThrow(np.NdarxError);
    }
  });

  it('reports detected singularity and invalid arithmetic, then recovers', () => {
    const singular = np.array([[1, 2], [2, 4]]);
    for (const [a, b] of [[singular, np.ones([2])], [singular, np.ones([2, 2])],
      [np.array([[NaN]]), np.ones([1])], [np.ones([1, 1]), np.array([Infinity])],
      [np.array([[1e-100]]), np.array([1e300])]]) {
      expect(() => np.solve(a, b)).toThrow(expect.objectContaining({ code: 'NDARX_E_VALUE' }));
    }
    expect(np.solve(np.array([[2]]), np.array([6])).tolist()).toEqual([3]);
  });
});
