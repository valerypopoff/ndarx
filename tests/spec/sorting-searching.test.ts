import { describe, expect, it } from 'vitest';
import { array, arange, argsort, searchsorted, sort } from '../../js/experimental.js';

describe('sorting/searching', () => {
  it('sort handles 1D 1K input', () => {
    const n = 1_000;
    const a = arange(n).sliceAxis(0, null, null, -1);
    const out = sort(a);
    expect(out.shape).toEqual([n]);
    expect(out.item([0])).toBe(0);
    expect(out.item([n - 1])).toBe(n - 1);
  });

  it('sort handles 2D axis sort', () => {
    const a = array([3, 1, 2, 6, 4, 5], [2, 3]);
    const out = sort(a, 1);
    expect(out.shape).toEqual([2, 3]);
    expect(out.toF64Array()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('argsort returns stable index shape contract', () => {
    const a = array([30, 10, 20], [3]);
    const out = argsort(a);
    expect(out.shape).toEqual([3]);
    expect(out.toF64Array()).toEqual([1, 2, 0]);
  });

  it('argsort accepts positional axis form', () => {
    const a = array([3, 1, 2, 6, 4, 5], [2, 3]);
    const out = argsort(a, 1);
    expect(out.shape).toEqual([2, 3]);
    expect(out.toF64Array()).toEqual([1, 2, 0, 1, 2, 0]);
  });

  it('searchsorted supports 1D values and side option', () => {
    const a = array([1, 3, 5, 7], [4]);
    const v = array([0, 3, 4, 9], [4]);
    const left = searchsorted(a, v, 'left');
    const right = searchsorted(a, v, 'right');
    expect(left.toF64Array()).toEqual([0, 1, 2, 4]);
    expect(right.toF64Array()).toEqual([0, 2, 2, 4]);
  });
});
