import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('Float64 median and linear percentile', () => {
  it('selects without changing input views, level order or prior results', () => {
    const source = np.array([99, 6, 2, 8, 4]);
    const a = source.getItem('1:');
    const q = [100, 12.5, 50, 12.5] as const;
    const result = np.percentile(a, q);
    expect(result.tolist()).toEqual([8, 2.75, 5, 2.75]);
    expect(np.median(a)).toBe(5);
    expect(np.percentile(a, 50)).toBe(5);
    expect(np.percentile(a, [50]).shape).toEqual([1]);
    expect(np.percentile(a, []).shape).toEqual([0]);
    expect(result.sharesMemory(a)).toBe(false);
    expect(np.percentile(a, q).sharesMemory(result)).toBe(false);
    np.toTypedArray(result).fill(0);
    expect(result.item([0])).toBe(8);
    expect(source.tolist()).toEqual([99, 6, 2, 8, 4]);
  });

  it('reads a private snapshot of the visible Float64 vector only', () => {
    const original = Float64Array.of(99, 6, 2, 8, 4, -99);
    const data = original.subarray(1, 5);
    const levels = np.percentile(data, [50, 0, 100], { axis: -1, keepdims: true });
    expect(levels.shape).toEqual([3, 1]);
    expect(np.median(data)).toBe(5);
    expect(Array.from(data)).toEqual([6, 2, 8, 4]);
    data.fill(NaN);
    expect(levels.tolist()).toEqual([[5], [2], [8]]);
    expect(np.median(data)).toBeNaN();
    expect(() => np.median(new Float64Array(new SharedArrayBuffer(8)))).toThrow(np.NdarxError);
    expect(() => np.median(new Float64Array())).toThrow(np.NdarxError);
  });

  it('handles extreme values, subnormals and large equal endpoints', () => {
    const hi = Number.MAX_VALUE;
    expect(np.median(np.array([hi, hi]))).toBe(hi);
    expect(np.median(np.array([-hi, hi]))).toBe(0);
    expect(np.percentile(np.array([-hi, hi]), 75) / hi).toBeCloseTo(0.5, 14);
    expect(np.median(np.array([Number.MIN_VALUE, 3 * Number.MIN_VALUE]))).toBe(2 * Number.MIN_VALUE);
    expect(np.median(np.array([1, Infinity]))).toBe(Infinity);
    expect(np.percentile(np.array([-Infinity, Infinity]), 0)).toBe(-Infinity);
  });

  it('propagates NaN only inside the reduced slice and preserves axes', () => {
    const a = np.array([[1, 2, NaN], [4, 5, 6]]);
    expect(np.median(a)).toBeNaN();
    expect(np.median(a, { axis: -1, keepdims: true }).tolist()).toEqual([[NaN], [5]]);
    expect(np.percentile(a, [100, 0], { axis: 0 }).tolist()).toEqual([[4, 5, NaN], [1, 2, NaN]]);
    expect(np.percentile(np.ones([3]), 25, { axis: 0 }).shape).toEqual([]);
    expect(np.percentile(np.zeros([0, 2]), [25, 75], { axis: 1 }).shape).toEqual([2, 0]);
    expect(np.percentile(a, [], { axis: 0 }).shape).toEqual([0, 3]);
  });

  it('rejects invalid levels, domains and options and recovers', () => {
    const a = np.ones([2, 3]);
    const call = np.percentile as (...args: unknown[]) => unknown;
    for (const q of [-1, 101, NaN, Infinity, [50, -1], '20', null, new Array(2), [1, '2']]) {
      expect(() => call(a, q)).toThrow(np.NdarxError);
    }
    for (const args of [[a], [a, 1, 2], [a, 1, { axis: 2 }], [a, 1, { axis: -3 }],
      [a, 1, { keepdims: true }], [a, 1, { axis: 1, keepdims: 1 }], [a, 1, { ddof: 1 }],
      [a.T, 1], [np.ones([2], 'float32'), 1], [np.zeros([0, 3]), 50, { axis: 0 }]]) {
      expect(() => call(...args)).toThrow(np.NdarxError);
    }
    expect(() => np.median(np.zeros([0]))).toThrow(np.NdarxError);
    expect(np.percentile(a, 0)).toBe(1);
  });
});
