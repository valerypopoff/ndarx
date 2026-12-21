import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('Stable ranking', () => {
  it('preserves tie order for zeros, NaNs, infinities and repeated values in both directions', () => {
    const x = np.array([NaN, 0, -0, 5, NaN, 5, -Infinity, Infinity, 0]);
    const asc = np.argsort(x);
    const desc = np.argsort(x, { descending: true });
    expect(asc.dtype).toBe('int32');
    expect(np.toTypedArray(asc)).toEqual(Int32Array.of(6, 1, 2, 8, 3, 5, 7, 0, 4));
    expect(np.toTypedArray(desc)).toEqual(Int32Array.of(7, 3, 5, 1, 2, 8, 6, 0, 4));
    const ids = np.fromInt32Array(Int32Array.of(0, 1, 2, 3, 4, 5, 6, 7, 8), [9]);
    const copy = np.toTypedArray(desc);
    const transferred = structuredClone(copy, { transfer: [copy.buffer] });
    expect(copy.byteLength).toBe(0);
    transferred.fill(0);
    expect(np.toTypedArray(np.take(ids, desc, 0))).toEqual(np.toTypedArray(desc));
    expect(x.take(desc, -1).tolist()).toEqual([Infinity, 5, 5, 0, -0, 0, -Infinity, NaN, NaN]);
    expect(np.take(x, asc, 0).sharesMemory(x)).toBe(false);
  });

  it('sorts logical lanes and gathers independent values on transposed and reversed views', () => {
    const x = np.array([[3, 2, 1], [1, 2, 1]]);
    expect(np.toTypedArray(np.argsort(x))).toEqual(Int32Array.of(2, 1, 0, 0, 2, 1));
    const order = np.argsort(x, { axis: -2 });
    expect(np.takeAlongAxis(x, order, 0).tolist()).toEqual([[1, 2, 1], [3, 2, 1]]);
    const view = x.T.getItem('::-1,:');
    expect(np.toTypedArray(np.argsort(view, { axis: null }))).toEqual(Int32Array.of(0, 1, 5, 2, 3, 4));
    expect(np.takeAlongAxis(view, np.argsort(view), -1).tolist()).toEqual([[1, 1], [2, 2], [1, 3]]);
    const cols = np.fromInt32Array(Int32Array.of(-1, -1, 1, 0), [2, 2]);
    expect(np.takeAlongAxis(x, cols, 1).tolist()).toEqual([[1, 1], [2, 1]]);
    expect(np.take(x.T, np.fromInt32Array(Int32Array.of(-1, 0, 0), [3]), 1).tolist())
      .toEqual([[1, 3, 3], [2, 2, 2], [1, 1, 1]]);
  });

  it('supports empty, scalar, int32 and Float32 keys and rejects invalid selections', () => {
    const empty = np.fromFloat64Array(new Float64Array(), [0, 3]);
    expect(np.argsort(empty).shape).toEqual([0, 3]);
    expect(np.takeAlongAxis(empty, np.argsort(empty), 0).size).toBe(0);
    expect(np.toTypedArray(np.argsort(np.fromFloat64Array(Float64Array.of(3), [])))).toEqual(Int32Array.of(0));
    const ids = np.fromInt32Array(Int32Array.of(2147483647, -2147483648, 1), [3]);
    expect(np.toTypedArray(np.argsort(ids))).toEqual(Int32Array.of(1, 2, 0));
    const a = np.fromFloat32Array(Float32Array.of(2, 1, 1), [3]);
    expect(np.take(a, np.argsort(a), 0).tolist()).toEqual([1, 1, 2]);
    expect(() => np.take(a, ids, 0)).toThrow();
    expect(() => np.takeAlongAxis(a, ids, 0)).toThrow();
    expect(() => np.takeAlongAxis(empty, ids, 1)).toThrow();
    expect(() => np.take(a, np.argsort(empty), 0)).toThrow();
    for (const opts of [null, { axis: 1 }, { axis: -2 }, { descending: 1 }, { kind: 'quick' }]) {
      expect(() => Reflect.apply(np.argsort, null, [a, opts])).toThrow();
    }
  });

  it('matches stable ordering at the counting threshold and falls back for late outliers', () => {
    for (const n of [1023, 1024, 8192]) {
      const data = Float64Array.from({ length: n * 2 }, (_, i) => i % 2 ? i : (i / 2) % 256);
      data[0] = -0;
      data[6] = NaN;
      for (const last of [NaN, 255, -1, 256, 1.25, Infinity, -Infinity]) {
        data[data.length - 2] = last;
        for (const descending of [false, true]) {
          const expected = Array.from({ length: n }, (_, i) => i).sort((a, b) => {
            const x = data[2 * a], y = data[2 * b];
            return Number(Number.isNaN(x)) - Number(Number.isNaN(y)) || (descending ? y - x : x - y);
          });
          const actual = np.withFloat64Scope(s => {
            const table = s.from(data, [n, 2]);
            return s.readIndices(s.argsort(table, { column: 0, descending }));
          });
          expect(actual).toEqual(Int32Array.from(expected));
        }
      }
    }
  });

  it('ranks a column with the same stable row order on either floating scope', () => {
    const rows = Float64Array.of(1, NaN, 2, -0, 3, Infinity, 4, 0, 5, -Infinity, 6, NaN);
    np.withFloat64Scope(s => {
      const table = s.from(rows, [6, 2]);
      const order = s.argsort(table, { column: -1, descending: true });
      expect(s.readIndices(order)).toEqual(Int32Array.of(2, 1, 3, 4, 0, 5));
      const ranked = s.readRows(table, order);
      expect(ranked).toEqual(Float64Array.of(3, Infinity, 2, -0, 4, 0, 5, -Infinity, 1, NaN, 6, NaN));
      const reversed = s.slice(table, '::-1,::-1');
      expect(s.readIndices(s.argsort(reversed, { column: 0 }))).toEqual(Int32Array.of(1, 2, 4, 3, 0, 5));
      for (const opts of [{ column: 2 }, { column: -3 }, { column: 0.1 },
        { column: 1, axis: null }, { column: 1, descending: 1 }]) {
        expect(() => Reflect.apply(s.argsort, s, [table, opts])).toThrow();
      }
      expect(() => s.argsort(s.slice(table, ':,0'), { column: 0 })).toThrow();
      const empty = s.from(new Float64Array(), [0, 2]);
      expect(s.readIndices(s.argsort(empty, { column: 1 }))).toHaveLength(0);
      expect(s.readRows(table, order)).toEqual(ranked);
    });
    np.withFloat32Scope(s => {
      const table = s.from(Float32Array.from(rows), [6, 2]);
      const order = s.argsort(table, { column: 1 });
      expect(s.readIndices(order)).toEqual(Int32Array.of(4, 1, 3, 2, 0, 5));
      expect(s.read(s.take(table, order, 0))[0]).toBe(5);
    });
  });

  it('keeps scoped permutations private and reusable for aligned selection', () => {
    np.withFloat64Scope(s => {
      const x = s.from(Float64Array.of(1, 11, 3, 22, 1, 33), [3, 2]);
      const p = s.argsort(s.slice(x, ':,0'), { descending: true });
      const ranked = s.readRows(x, p);
      expect(ranked).toEqual(Float64Array.of(3, 22, 1, 11, 1, 33));
      ranked.fill(0);
      expect(s.readRows(x, p)).toEqual(s.read(s.take(x, p, 0)));
      expect(() => s.readRows(x, s.argsort(x))).toThrow();
    });
    np.withFloat32Scope(s => {
      const a = s.from(Float32Array.of(3, 1, 3), [3]);
      const p = s.argsort(a);
      expect(s.readIndices(p)).toEqual(Int32Array.of(1, 0, 2));
      expect(s.read(s.take(a, p, 0))).toEqual(Float32Array.of(1, 3, 3));
      expect(s.read(s.takeAlongAxis(a, p, 0))).toEqual(Float32Array.of(1, 3, 3));
      np.withFloat64Scope(other => { expect(() => other.readIndices(p)).toThrow(); });
    });
  });
});
