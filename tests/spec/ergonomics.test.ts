import { describe, expect, it } from 'vitest';
import * as n from '../../js/index.js';

describe('Composing supported operations', () => {
  it('shares layout changes on reversed, singleton and empty dimensions', () => {
    for (const dtype of ['float32', 'float64'] as const) {
      const a = n.array([[1, 2, 3], [4, 5, 6]]).copy();
      const x = (dtype === 'float32' ? a.astype(dtype) : a).getItem('::-1,::-1');
      const b = n.expandDims(x, [0, -1]);
      expect(b.shape).toEqual([1, 2, 3, 1]);
      expect(n.squeeze(b).tolist()).toEqual([[6, 5, 4], [3, 2, 1]]);
      expect(n.squeeze(b, 0).shape).toEqual([2, 3, 1]);
      const t = n.transpose(b, [0, 2, 1, -1]);
      expect(t.shape).toEqual([1, 3, 2, 1]);
      for (const y of [n.squeeze(t), n.swapaxes(x, -1, 0), n.transpose(x)]) {
        expect(y.sharesMemory(x)).toBe(true);
        expect(y.dtype).toBe(dtype);
        expect(y.tolist()).toEqual([[6, 3], [5, 2], [4, 1]]);
      }
    }
    expect(n.squeeze(n.zeros([1, 0, 1])).shape).toEqual([0]);
    expect(n.squeeze(n.expandDims(n.array(7), -1)).item()).toBe(7);
    const v = n.broadcastTo(n.array([3]), [2, 3]);
    expect(n.squeeze(n.expandDims(v, 1)).tolist()).toEqual([[3, 3, 3], [3, 3, 3]]);
    for (const fn of [() => n.squeeze(v, 0), () => n.expandDims(v, [0, -4]),
      () => n.transpose(v, [1, -1]), () => n.transpose(v, [0]), () => n.swapaxes(v, 2, 1)]) {
      expect(fn).toThrow(n.NdarxError);
    }
  });

  it('rounds JS inputs once and reads a single value at any rank', () => {
    const a = [[0.1, -0], [NaN, 1e100]];
    const x = n.array(a, 'float32');
    a[0][0] = 123;
    expect(x.tolist()).toEqual([[Math.fround(.1), -0], [NaN, Infinity]]);
    expect(n.array([16777217], [1, 1], 'float32').item()).toBe(16777216);
    expect(n.arrayFromFlat([0.2], [], 'float32').item()).toBe(Math.fround(.2));
    expect(n.array([[], []], 'float32').shape).toEqual([2, 0]);
    expect(() => n.array([1, []] as never, 'float32')).toThrow();
    expect(n.array(0.2, 'float32').item()).toBe(Math.fround(.2));
    expect(n.array([0, 3]).getItem('1:').item()).toBe(3);
    expect(() => n.zeros(0).item()).toThrow(/exactly one/);
    expect(() => x.item()).toThrow(/exactly one/);
    expect(() => n.array([[0], []], 'float32')).toThrow();
    expect(() => n.array([1], [2], 'float32')).toThrow();
    expect(() => (n.array as Function)(new Float64Array(1), 'float32')).toThrow();
    expect(() => x.T.reshape([4])).toThrow(/ascontiguousarray/);
    expect(() => (n.where as Function)(n.isfinite(x), x, n.zeros(x.shape))).toThrow(/astype/);
  });

  it('keeps implicit JSON strict even after explicit nullable export', () => {
    const x = n.array([[NaN, -Infinity], [0, Infinity]]).T;
    const out = x.toJSON({ nonFinite: 'null' });
    expect(out).toEqual({ shape: [2, 2], dtype: 'float64', data: [null, 0, null, null] });
    out.data.fill(1);
    expect(() => JSON.stringify({ x })).toThrow(/nonFinite/);
    expect(() => x.toJSON()).toThrow(/index 0/);
    for (const value of [{}, null, {nonFinite: 0}, {nonFinite:'null', extra:true}]) {
      expect(() => (x.toJSON as Function)(value)).toThrow(n.NdarxError);
    }
    expect(() => n.broadcastTo(n.array([0]), [1048577]).toJSON({nonFinite:'null'})).toThrow(/too large/);
  });

  it('keeps integer identifiers aligned with a mask and returns owned bytes', () => {
    const ids = n.array(Int32Array.of(2147483647, 0, -2147483648));
    const keep = n.isfinite(n.array([4, NaN, 1]));
    const bytes = n.toTypedArray(keep);
    expect(bytes).toEqual(Uint8Array.of(1, 0, 1));
    bytes.fill(0);
    expect(ids.booleanMask(keep).tolist()).toEqual([2147483647, -2147483648]);
    expect(ids.take([-1, 0], 0).tolist()).toEqual([-2147483648, 2147483647]);
    expect(n.take(ids, [2, 0], 0).tolist()).toEqual([-2147483648, 2147483647]);
    expect(n.take(ids, n.flatnonzero(keep), 0).tolist()).toEqual(ids.booleanMask(keep).tolist());
    const table = n.array(Int32Array.of(1, 2, 3, 4, 5, 6), [3, 2]);
    expect(table.booleanMask(keep, [1, 0]).tolist()).toEqual([[2, 1], [6, 5]]);
    expect(table.booleanMask(n.greater(n.array([[1,0],[0,1],[1,0]]), 0)).tolist()).toEqual([1,4,5]);
    expect(() => n.take(ids, [3], 0)).toThrow();
  });

  it('finds nonzero positions in logical order including NaNs', () => {
    const table = n.array([[0, 1, NaN], [-1, 0, -0]]).T;
    expect(n.flatnonzero(table).tolist()).toEqual([1, 2, 4]);
    expect(n.nonzero(table).map(v => v.tolist())).toEqual([[0, 1, 2], [1, 0, 0]]);
    expect(n.argwhere(table).tolist()).toEqual([[0, 1], [1, 0], [2, 0]]);
    expect(n.argwhere(n.isnan(table)).tolist()).toEqual([[2, 0]]);
    expect(n.argwhere(n.zeros([0, 2])).shape).toEqual([0, 2]);
    expect(n.argwhere(n.array(1)).shape).toEqual([1, 0]);
    expect(() => n.nonzero(n.array(0))).toThrow(/scalar/);
  });

  it('gathers ranked prefixes and offset ranges without exporting the complete permutation', () => {
    const scores = n.array([0.5, NaN, 1, 1, -0.25]);
    const ids = n.array(Int32Array.of(9, 10, -2147483648, 2147483647, 5));
    const order = n.argsort(scores, { descending: true });
    const best = order.getItem(':2');
    expect(best.sharesMemory(order)).toBe(true);
    expect(n.toTypedArray(n.take(ids, best, 0))).toEqual(Int32Array.of(-2147483648, 2147483647));
    expect(scores.take(best, 0).tolist()).toEqual([1, 1]);
    const page = order.getItem('1:-1');
    expect(page.sharesMemory(order)).toBe(true);
    expect(n.toTypedArray(page)).toEqual(Int32Array.of(3, 0, 4));
    expect(ids.take(page, 0).tolist()).toEqual([2147483647, 9, 5]);
    expect(ids.take(order.getItem(':0'), 0).tolist()).toEqual([]);
    expect(order.getItem(-1).item()).toBe(1);
    expect(() => order.getItem('::0')).toThrow(/step/);
    expect(() => order.getItem(5)).toThrow();
    expect(order.tolist()).toEqual([2, 3, 0, 4, 1]);
  });

  it('packs strided Int32 slices and returns independent coordinate lists', () => {
    const table = n.array(Int32Array.of(0, 2, 2, 0, 1, 1), [3, 2]);
    const column = table.getItem('::-1,0');
    expect(column.sharesMemory(table)).toBe(false);
    expect(n.toTypedArray(column)).toEqual(Int32Array.of(1, 2, 0));
    expect(table.take(column, 0).tolist()).toEqual([[2, 0], [1, 1], [0, 2]]);
    expect(table.getItem([2, 1]).tolist()).toEqual([[1, 1], [2, 0]]);
    expect(table.getItem([[1, 2], [0]]).tolist()).toEqual([2, 1]);
    const coords = n.argwhere(table);
    const rows: number[][] = n.tolist(coords);
    expect(rows).toEqual([[0, 1], [1, 0], [2, 0], [2, 1]]);
    rows[0][0] = 9;
    expect(coords.tolist()[0]).toEqual([0, 1]);
    expect(n.argwhere(n.array(1)).tolist()).toEqual([[]]);
    expect(n.argwhere(n.array(0)).tolist()).toEqual([]);
    expect(n.array(new Int32Array(), [2, 0]).tolist()).toEqual([[], []]);
  });

  it('sorts views and integer labels with NaNs last and preserves the source', () => {
    const a = n.array([[2, NaN, 1], [0, 4, 3]], 'float32');
    expect(n.sort(a).tolist()).toEqual([[1, 2, NaN], [0, 3, 4]]);
    expect(n.sort(a.T, {axis: 0, descending: true}).tolist()).toEqual([[2, 4], [1, 3], [NaN, 0]]);
    expect(n.sort(a.T, {axis: null}).tolist()).toEqual([0, 1, 2, 3, 4, NaN]);
    expect(n.sort(n.array(Int32Array.of(3, 2, 2))).tolist()).toEqual([2, 2, 3]);
    expect(a.item([0, 0])).toBe(2);
    expect(n.sort(a).sharesMemory(a)).toBe(false);
    expect(() => n.sort(a, { axis: 3 })).toThrow();
  });

  it('gathers independent lane lengths from offsets without losing bits', () => {
    const ix = n.array(Int32Array.of(-1, 0, 1, -1), [2, 2]);
    const f = n.array([[0, 0, 0], [1, 2, -0], [4, 5, 6]]).getItem('1:,:');
    expect(n.takeAlongAxis(f, ix, 1).tolist()).toEqual([[-0, 1], [5, 6]]);
    expect(n.takeAlongAxis(f.astype('float32'), ix, 1).tolist()).toEqual([[-0, 1], [5, 6]]);
    const ints = n.array(Int32Array.of(1, 2, 3, 4, 5, 6), [2, 3]);
    expect(n.takeAlongAxis(ints, ix, -1).tolist()).toEqual([[3, 1], [5, 6]]);
    expect(n.takeAlongAxis(ix, n.array(Int32Array.of(0, 1, 1, 0), [2, 2]), 1).tolist()).toEqual([[-1, 0], [-1, 1]]);
    expect(() => n.takeAlongAxis(ints, n.array(Int32Array.of(0, 3), [2, 1]), 1)).toThrow();
    expect(n.sort(n.zeros([3, 0])).shape).toEqual([3, 0]);
  });

  it('preserves exact quantile boundaries, missing channels and shape', () => {
    for (const input of [n.array([-1e100, 0, 1, 2]), Float64Array.of(-1e100, 0, 1, 2)]) {
      expect(n.quantile(input, 1 / 3)).toBe(0);
      expect(n.quantile(input, [0, .5, 1]).tolist()).toEqual([-1e100, .5, 2]);
      expect(n.nanquantile(input, 1 / 3)).toBe(0);
    }
    const x = n.array([[1, NaN], [3, NaN], [NaN, NaN]]);
    expect(n.nanquantile(x, [.25, .75], {axis:0, keepdims:true}).tolist()).toEqual([[[1.5,NaN]], [[2.5,NaN]]]);
    expect(n.quantile(x, .5, {axis:0}).tolist()).toEqual([NaN, NaN]);
    expect(n.quantile(n.array([-Number.MAX_VALUE,Number.MAX_VALUE]), .5)).toBe(0);
    for (const q of [50, -.1, 1.1, Infinity, NaN]) expect(() => n.quantile(x, q)).toThrow(/\[0, 1\]/);
    expect(() => n.nanquantile(x, [0, 1.1])).toThrow();
    expect(n.nanquantile(x, .5)).toBe(2);
  });
});
