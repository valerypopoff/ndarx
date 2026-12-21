import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('sample covariance and lower Cholesky', () => {
  it('uses rows as observations, keeps offsets and owns both results', () => {
    const a = np.array([[99, 99], [0, 1], [1, 0], [2, 2]]).getItem('1:');
    const c = np.cov(a);
    expect(c.tolist()).toEqual([[1, 0.5], [0.5, 1]]);
    const l = np.cholesky(c);
    expect(c.sharesMemory(a)).toBe(false);
    expect(l.sharesMemory(c)).toBe(false);
    expect(np.cov(a).sharesMemory(c)).toBe(false);
    expect(np.cholesky(c).sharesMemory(l)).toBe(false);
    np.toTypedArray(l).fill(0);
    np.toTypedArray(c).fill(0);
    expect(l.item([0, 1])).toBe(0);
    expect(l.item([1, 1])).toBeCloseTo(Math.sqrt(0.75), 14);
    expect(c.tolist()).toEqual([[1, 0.5], [0.5, 1]]);
    expect(a.tolist()).toEqual([[0, 1], [1, 0], [2, 2]]);
    expect(np.cov(np.array([[2], [4]])).tolist()).toEqual([[2]]);
    expect(np.cholesky(np.zeros([0, 0])).shape).toEqual([0, 0]);
  });

  it('keeps small variation on a large baseline and scales each feature independently', () => {
    const base = 1e16;
    expect(np.cov(np.array([[base, 2], [base + 2, -2]])).tolist()).toEqual([[2, -4], [-4, 8]]);
    const c = np.cov(np.array([[1e154, -1e-154], [-1e154, 1e-154], [0, 0]]));
    expect(c.item([0, 0]) / 1e308).toBeCloseTo(1, 14);
    expect(c.item([1, 1]) / 1e-308).toBeCloseTo(1, 14);
    expect(c.item([1, 0])).toBeCloseTo(-1, 14);
    expect(c.item([0, 1])).toBe(c.item([1, 0]));
    expect(np.cov(np.array([[1e308], [1e308]])).tolist()).toEqual([[0]]);
  });

  it('reconstructs a dense positive-definite matrix using only the lower triangle', () => {
    const a = np.array([[4, 2, -2], [2, 10, 5], [-2, 5, 9]]);
    const l = np.cholesky(a);
    expect(l.tolist()).toEqual([[2, 0, 0], [1, 3, 0], [-1, 2, 2]]);
    expect(np.matmul(l, l.T).tolist()).toEqual(a.tolist());
    expect(np.cholesky(np.array([[4, 99], [2, 5]])).tolist()).toEqual([[2, 0], [1, 2]]);
  });

  it('rejects unsupported inputs and recovers after bad data and singularity', () => {
    const a = np.array([[4, 2], [2, 5]]);
    for (const fn of [np.cov, np.cholesky]) {
      const call = fn as (...args: unknown[]) => unknown;
      for (const args of [[], [a, false], [{}], [np.ones([3])], [a.T], [np.ones([2, 2], 'float32')]]) {
        expect(() => call(...args)).toThrow(np.NdarxError);
      }
      for (const v of [Infinity, -Infinity, NaN]) {
        expect(() => fn(np.array([[v, 0], [0, 1]]))).toThrow(expect.objectContaining({ code: 'NDARX_E_VALUE' }));
      }
    }
    for (const x of [np.ones([1, 2]), np.zeros([2, 0]), np.zeros([2, 50000]), np.array([[1e308], [-1e308]])]) {
      expect(() => np.cov(x)).toThrow(np.NdarxError);
    }
    for (const x of [np.ones([2, 3]), np.array([[1, 2], [2, 1]]), np.cov(np.ones([3, 2]))]) {
      expect(() => np.cholesky(x)).toThrow(expect.objectContaining({ code: 'NDARX_E_VALUE' }));
    }
    expect(np.cholesky(a).tolist()).toEqual([[2, 0], [1, 2]]);
  });
});
