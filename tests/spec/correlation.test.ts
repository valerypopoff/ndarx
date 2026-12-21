import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('public Pearson correlation', () => {
  it.each([2, 3, 4, 5])('matches the general summation order for %i sensors', width => {
    const rows = Array.from({ length: 139 }, (_, i) => Array.from({ length: 7 }, (_, j) =>
      j === 0 ? 1e16 + (i % 7) * 2 : Math.sin(i * (j + 1)) * (j === 1 ? 1e-135 : 1)));
    const compact = np.array(rows.map(row => row.slice(0, width)));
    for (const op of [np.cov, np.corrcoef]) {
      const full = op(np.array(rows));
      const actual = op(compact);
      for (let i = 0; i < width; i++) {
        for (let j = 0; j < width; j++) expect(actual.item([i, j])).toBe(full.item([i, j]));
      }
    }
  });

  it('preserves contiguous offsets, input isolation and result ownership', () => {
    const input = np.array([[99, 99], [1, 3], [2, 1], [3, 2]]).getItem('1:');
    const r = np.corrcoef(input);
    expect(r.dtype).toBe('float64');
    expect(r.isView).toBe(false);
    expect(r.sharesMemory(input)).toBe(false);
    expect(r.sharesMemory(np.corrcoef(input))).toBe(false);
    np.toTypedArray(r).fill(NaN);
    expect(r.item([1, 0])).toBeCloseTo(-0.5, 14);
    expect(r.item([1, 0])).toBe(r.item([0, 1]));
    expect(input.tolist()).toEqual([[1, 3], [2, 1], [3, 2]]);
  });

  it('keeps constants undefined without contaminating other columns', () => {
    const r = np.corrcoef(np.array([[7, 0, 1], [7, 1, 0], [7, 0, -1]]));
    expect(r.tolist()).toEqual([[NaN, NaN, NaN], [NaN, 1, 0], [NaN, 0, 1]]);
    expect(np.corrcoef(np.ones([3, 1])).tolist()).toEqual([[NaN]]);
    expect(np.corrcoef(np.array([[1], [2]])).tolist()).toEqual([[1]]);
  });

  it('normalizes extreme units without overflow, underflow or losing small variation', () => {
    const x = np.array([[1e308, -1e-310, 1e16 + 2], [0, 0, 1e16], [-1e308, 1e-310, 1e16 - 2]]);
    const r = np.corrcoef(x);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const v = r.item([i, j]);
        expect(Math.abs(v)).toBeLessThanOrEqual(1);
        expect(v).toBeCloseTo((i === 1) === (j === 1) ? 1 : -1, 14);
        expect(v).toBe(r.item([j, i]));
      }
    }
  });

  it('preserves correlations of nearly equal readings in tiny units', () => {
    const base = 1e-140;
    const step = base * Number.EPSILON;
    const data = [[base, 0], [base + step, 1], [base + 3 * step, 2]];
    const normalized = data.map(([x, y]) => [(x - base) / step, y]);
    const r = np.corrcoef(np.array(data)).item([1, 0]);
    expect(r).toBeCloseTo(np.corrcoef(np.array(normalized)).item([1, 0]), 14);
  });

  it('rejects invalid inputs and recovers', () => {
    const call = np.corrcoef as (...args: unknown[]) => unknown;
    for (const args of [[], [np.ones([2, 2]), false], [np.ones([1, 2])], [np.zeros([2, 0])],
      [np.ones([2])], [np.ones([2, 3]).T], [np.ones([3, 2], 'float32')], [np.zeros([2, 50000])],
      [np.array([[Infinity], [1]])], [np.array([[0], [NaN]])]]) {
      expect(() => call(...args)).toThrow(np.NdarxError);
    }
    expect(np.corrcoef(np.array([[1], [3]])).item([0, 0])).toBe(1);
  });
});
