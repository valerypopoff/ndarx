import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('NaN-aware order statistics', () => {
  it('closes all registries when a result getter throws during scope exit', () => {
    const frame = Float64Array.of(1, NaN, 3, 4, 5, 8);
    const escaped: (() => unknown)[] = [];
    expect(() => np.withFloat64Scope(s => {
      const table = s.from(frame, [3, 2]);
      const median = s.nanmedianAlong(table, 0);
      const mask = s.isfinite(table);
      const counts = s.countNonzero(mask, { axis: 0 });
      escaped.push(() => s.read(table), () => s.read(median),
        () => s.countNonzero(mask), () => s.readIndices(counts));
      expect(s.readIndices(counts)).toEqual(Int32Array.of(3, 2));
      return { get then(): unknown { throw new Error('result rejected'); } };
    })).toThrow('result rejected');
    for (const use of escaped) expect(use).toThrow(/closed/);
    expect(np.withFloat64Scope(s => s.read(s.nanmedianAlong(s.from(frame, [3, 2]), 0))))
      .toEqual(Float64Array.of(3, 6));
  });

  it('selects only the valid prefix when middle-axis slices shrink and refill', () => {
    const input = Float64Array.of(
      9, NaN, 1, NaN, 5, NaN, 3, NaN,
      NaN, 2, NaN, 8, 7, NaN, NaN, 6,
    );
    const a = np.fromFloat64Array(input, [2, 4, 2]);
    expect(np.toTypedArray(np.nanmedian(a, { axis: 1 })))
      .toEqual(Float64Array.of(4, NaN, 7, 6));
    expect(np.toTypedArray(np.nanpercentile(a, [0, 25, 50, 75, 100], { axis: -2 })))
      .toEqual(Float64Array.of(
        1, NaN, 7, 2, 2.5, NaN, 7, 4, 4, NaN, 7, 6,
        6, NaN, 7, 7, 9, NaN, 7, 8,
      ));
  });

  it('isolates reduction methods across nested scopes and recovery', () => {
    let expired!: () => number;
    const result = np.withFloat64Scope(outer => {
      const { countNonzero, isfinite, nanmedianAlong, read } = outer;
      const input = outer.from(Float64Array.of(1, NaN, 5, 6, 3, NaN), [3, 2]);
      const medians = nanmedianAlong(input, 0);
      const mask = isfinite(medians);
      expect(countNonzero(mask)).toBe(2);
      expect(() => np.withFloat64Scope(inner => {
        const local = inner.isfinite(inner.from(Float64Array.of(2, NaN), [2]));
        expired = () => inner.countNonzero(local);
        expect(expired()).toBe(1);
        expect(() => countNonzero(local)).toThrow(TypeError);
        return inner.countNonzero(mask);
      })).toThrow(TypeError);
      expect(expired).toThrow(/closed/);
      expect(countNonzero(mask)).toBe(2);
      return read(medians);
    });
    expect(result).toEqual(Float64Array.of(3, 6));
  });

  it('checks the actual buffer across realms and preserves the scoped snapshot', () => {
    for (const shared of [false, true]) {
      const frame: Float64Array = runInNewContext(
        'new Float64Array(new (shared ? SharedArrayBuffer : ArrayBuffer)(64), 8, 6)', { shared });
      frame.set([2, NaN, 1, 6, NaN, 3]);
      Object.defineProperty(frame.buffer, Symbol.toStringTag, {
        value: shared ? 'ArrayBuffer' : 'SharedArrayBuffer',
      });
      if (shared) expect(() => np.nanmedian(frame)).toThrow(np.NdarxError);
      else expect(np.nanmedian(frame)).toBe(2.5);
      const result = np.withFloat64Scope(s => {
        const a = s.from(frame, [2, 3]);
        frame.fill(42);
        return s.read(s.nanmedianAlong(a, 0));
      });
      expect(result).toEqual(Float64Array.of(4, NaN, 2));
    }
  });

  it('keeps scoped owners isolated through direct reads, promotion and cleanup', () => {
    const source = Float64Array.of(99, 2, NaN, 1, 6, NaN, 3, 99);
    let stale!: np.ScopedFloat64;
    const kept = np.withFloat64Scope(s => {
      const a = s.from(source.subarray(1, 7), [2, 3]);
      source.fill(99);
      const columns = s.nanmedianAlong(a, -2);
      stale = columns;
      const first = s.read(columns);
      expect(first).toEqual(Float64Array.of(4, NaN, 2));
      first.fill(0);
      expect(s.read(s.nanmedianAlong(columns, 0))[0]).toBe(3);
      expect(s.read(columns)).toEqual(Float64Array.of(4, NaN, 2));
      expect(s.read(s.nanmedianAlong(a, -1))).toEqual(Float64Array.of(1.5, 4.5));
      expect(s.read(s.nanpercentileAlong(a, [50], 0))).toEqual(Float64Array.of(4, NaN, 2));
      expect(s.read(s.nanmedianAlong(a, 0))).toEqual(Float64Array.of(4, NaN, 2));
      return s.keep(columns);
    });
    expect(() => np.withFloat64Scope(s => s.read(stale))).toThrow(TypeError);
    expect(() => np.withFloat64Scope(s => {
      const a = s.from(source, [2, 4]);
      const m = s.nanmedianAlong(a, 0);
      expect(() => np.withFloat64Scope(inner => inner.read(m))).toThrow(TypeError);
      throw new Error('aborted calibration');
    })).toThrow('aborted calibration');
    expect(np.withFloat64Scope(s => s.read(s.nanmedianAlong(s.from(source, [4, 2]), 0))))
      .toEqual(Float64Array.of(99, 99));
    expect(kept.tolist()).toEqual([4, NaN, 2]);
  });

  it('rejects escaping raw handles and supports reuse after a scope closes', () => {
    const run = np.withFloat64Scope as (fn: (s: np.Float64Scope) => unknown) => unknown;
    const frame = Float64Array.of(8, 1, NaN, 3, 2, 5);
    let closed!: np.Float64Scope;
    let stale!: np.ScopedFloat64;
    expect(() => run(s => {
      closed = s;
      stale = s.from(frame, [3, 2]);
      return s.nanmedianAlong(stale, 0);
    })).toThrow(/read\(\) or keep\(\)/);
    expect(() => closed.read(stale)).toThrow(/closed/);
    const result = np.withFloat64Scope(s => {
      expect(() => s.nanmedianAlong(stale, 0)).toThrow(TypeError);
      const a = s.from(frame, [3, 2]);
      s.read(a).fill(-1);
      const m = s.nanmedianAlong(a, 0);
      const copy = s.keep(m);
      expect(s.read(s.add(m, 1))).toEqual(Float64Array.of(6, 4));
      return copy;
    });
    expect(result.tolist()).toEqual([5, 3]);
  });

  it('keeps scalar-level metadata and scoped readback correct on either axis', () => {
    const input = Float64Array.of(1, NaN, -0, 3, NaN, 0);
    const table = np.fromFloat64Array(input, [2, 3]);
    for (const axis of [0, -1]) {
      const size = axis === 0 ? 3 : 2;
      const result = np.nanmedian(table, { axis });
      expect(result.shape).toEqual([size]);
      expect(result.strides).toEqual([1]);
      expect(result.nbytes).toBe(8 * size);
      const single = np.nanpercentile(table, [50], { axis });
      expect(single.shape).toEqual([1, size]);
      expect(single.isFContiguous).toBe(true);
      const pair = np.nanpercentile(table, [50, 99], { axis });
      expect(pair.strides).toEqual([size, 1]);
      expect(pair.nbytes).toBe(16 * size);
      expect(pair.isFContiguous).toBe(false);
      expect(np.nanmedian(table, { axis, keepdims: true }).shape).toEqual(axis === 0 ? [1, 3] : [2, 1]);
    }
    const held = np.withFloat64Scope(s => {
      const a = s.from(input, [2, 3]);
      input.fill(99);
      for (const bad of [undefined, NaN, 2, -3, 0.5]) {
        expect(() => s.nanmedianAlong(a, bad as number)).toThrow(np.NdarxError);
      }
      const columns = s.nanmedianAlong(a, -2);
      const first = s.read(columns);
      s.read(columns).fill(123);
      expect(s.read(s.nanmedianAlong(a, 1))).toEqual(Float64Array.of(0.5, 1.5));
      return first;
    });
    for (let i = 0; i < 256; i++) {
      expect(np.nanmedian(table)).toBe(0.5);
      expect(np.median(input)).toBe(99);
    }
    expect(held).toEqual(Float64Array.of(2, NaN, -0));
  });

  it('falls back for borrowed views, empty slices and higher ranks', () => {
    np.withFloat64Scope(s => {
      const table = np.array([[1, 2], [3, 4]]);
      expect(() => s.nanmedianAlong(s.borrow(table.T), 0)).toThrow(np.NdarxError);
      expect(() => s.nanmedianAlong(s.borrow(np.zeros([0, 2])), 0)).toThrow(np.NdarxError);
      const cube = s.from(Float64Array.of(1, 2, 3, NaN), [2, 1, 2]);
      expect(s.read(s.nanmedianAlong(cube, 0))).toEqual(Float64Array.of(2, 2));
      expect(s.read(s.nanmedianAlong(s.borrow(table), 0))).toEqual(Float64Array.of(2, 3));
    });
  });

  it('preserves one-item level axes, duplicate levels and missing slices', () => {
    const a = np.array([[NaN, 10, NaN], [2, NaN, NaN], [4, 30, NaN]]);
    const before = a.tolist();
    const result = np.nanpercentile(a, [50], { axis: 0 });
    expect(result.shape).toEqual([1, 3]);
    expect(result.tolist()).toEqual([[3, 20, NaN]]);
    expect(np.nanmedian(a, { axis: -1, keepdims: true }).tolist()).toEqual([[10], [2], [17]]);
    expect(np.nanpercentile(a, [100, 50, 0, 50, 25], { axis: 0 }).tolist()).toEqual([
      [4, 30, NaN], [3, 20, NaN], [2, 10, NaN], [3, 20, NaN], [2.5, 15, NaN],
    ]);
    expect(np.nanpercentile(a, [], { axis: 0 }).shape).toEqual([0, 3]);
    expect(np.median(a)).toBeNaN();
    expect(np.nanmedian(a)).toBe(7);
    expect(a.tolist()).toEqual(before);
    expect(result.sharesMemory(a)).toBe(false);
  });

  it('skips only NaN and handles extreme magnitudes without mutating the vector', () => {
    const m = Number.MAX_VALUE, d = Number.MIN_VALUE;
    const data = Float64Array.of(99, -m, NaN, m, 99).subarray(1, 4);
    const out = np.nanpercentile(data, [50, 0, 100]);
    expect(data).toEqual(Float64Array.of(-m, NaN, m));
    data.fill(NaN);
    expect(np.nanmedian(data)).toBeNaN();
    expect(out.tolist()).toEqual([0, -m, m]);
    expect(np.nanmedian(Float64Array.of(d, NaN, 3*d))).toBe(2*d);
    expect(np.nanpercentile(Float64Array.of(0, NaN, -0), [0, 100]).tolist()).toEqual([-0, 0]);
    expect(np.nanmedian(Float64Array.of(1, NaN, Infinity))).toBe(Infinity);
    expect(np.nanmedian(Float64Array.of(-Infinity, NaN, Infinity))).toBeNaN();
  });

  it('checks errors and survives repeated scoped reads', () => {
    expect(() => np.nanmedian(np.ones([2], 'float32'))).toThrow(np.NdarxError);
    expect(() => np.nanmedian(new Float64Array())).toThrow(np.NdarxError);
    expect(() => np.nanmedian(new Float64Array(new SharedArrayBuffer(16)))).toThrow(np.NdarxError);
    expect(() => np.nanpercentile(np.ones([2]), 101)).toThrow(np.NdarxError);
    expect(() => np.nanmedian(np.ones([2]), { axis: 2 })).toThrow(np.NdarxError);
    const read = (v: number) => np.withFloat64Scope(s => {
      const a = s.from(Float64Array.of(NaN, v, 2, 3), [2, 2]);
      expect(s.read(s.nanmedianAlong(a, 0))).toEqual(Float64Array.of(2, (v + 3) / 2));
      return s.read(s.nanpercentileAlong(a, [0, 100], 0));
    });
    const held = read(1);
    read(10);
    expect(held).toEqual(Float64Array.of(2, 1, 2, 3));
  });
});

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
