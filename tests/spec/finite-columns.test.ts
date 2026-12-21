import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('scoped finite column readback', () => {
  const table = np.array([
    [NaN, -0, 10], [Infinity, 1, NaN], [2, 3, 30], [-Infinity, NaN, 40],
    [Number.MIN_VALUE, -1, Number.MAX_VALUE],
  ]);
  const read = (columns: (number | number[])[], out?: Float64Array[]) =>
    np.withFloat64Scope(s => s.readFiniteColumns(s.borrow(table), columns, out));

  it('preserves the first finite reading and alignment, including repeated columns', () => {
    const [x, y] = read([[0, 1], -1]);
    expect(x).toEqual(Float64Array.of(-0, 2, Number.MIN_VALUE));
    expect(y).toEqual(Float64Array.of(10, 30, Number.MAX_VALUE));
    const many = read([[0, 1, 2], -1, 2]);
    expect(many[0]).toEqual(Float64Array.of(-0, 2, 40, Number.MIN_VALUE));
    expect(many[1]).toEqual(many[2]);
    expect(many[1].buffer).not.toBe(many[2].buffer);
    x.fill(99);
    expect(read([[0, 1]])[0]).toEqual(Float64Array.of(-0, 1, 2, Number.MIN_VALUE));
    expect(table.item([0, 1])).toBe(-0);
    expect(read([0, [2, 1]])[1]).toEqual(Float64Array.of(30, Number.MAX_VALUE));
  });

  it('selects two independent fallbacks across partial tiles and shared views', () => {
    for (const rows of [127, 128, 129, 257, 8191]) {
      const raw = new Float64Array(rows * 4).fill(NaN);
      const x: number[] = [], y: number[] = [];
      for (let i = 0; i < rows; i++) {
        if (i >= 128 && i < 256) continue;
        raw.set([i % 2 ? Infinity : -0, i, i % 3 ? i : -Infinity, Number.MIN_VALUE], i * 4);
        x.push(i % 2 ? i : -0);
        y.push(i % 3 ? i : Number.MIN_VALUE);
      }
      const source = np.fromFloat64Array(raw, [rows, 4]);
      const pair = [[0, 1], [-2, -1]];
      const result = np.withFloat64Scope(s => s.readFiniteColumns(s.borrow(source), pair));
      expect(result).toEqual([Float64Array.from(x), Float64Array.from(y)]);
      const reversed = np.withFloat64Scope(s =>
        s.readFiniteColumns(s.slice(s.borrow(source), '::-1,:'), pair));
      expect(reversed).toEqual([Float64Array.from(x.reverse()), Float64Array.from(y.reverse())]);
      expect(np.toTypedArray(source)).toEqual(raw);
    }
    const empty = np.withFloat64Scope(s =>
      s.readFiniteColumns(s.from(new Float64Array(6).fill(Infinity), [2, 3]), [0, 2]));
    expect(empty).toEqual([new Float64Array(), new Float64Array()]);
    expect(empty[0].buffer).not.toBe(empty[1].buffer);
  });

  it('returns prefix views and leaves rejected rows and surrounding bytes untouched', () => {
    const a = new Float64Array(8).fill(42), b = new Float64Array(5).fill(42);
    const [x, y] = read([[0, 1], 2], [a.subarray(1, 6), b]);
    expect(x.buffer).toBe(a.buffer);
    expect(y.buffer).toBe(b.buffer);
    expect(a).toEqual(Float64Array.of(42, -0, 2, Number.MIN_VALUE, 42, 42, 42, 42));
    expect(b).toEqual(Float64Array.of(10, 30, Number.MAX_VALUE, 42, 42));
    const all = [a, b, new Float64Array(5)];
    read([1, 0, 2], all);
    expect(a[2]).toBe(2);
    expect(b[2]).toBe(Number.MAX_VALUE);
  });

  it('validates selectors and destinations before writing and recovers', () => {
    for (const spec of [[], [[]], [3], [-4], [0.5], [NaN], new Array(2)]) {
      expect(() => read(spec)).toThrow();
    }
    const a = new Float64Array(6).fill(12);
    for (const bad of [a.subarray(1), new Float64Array(4), new Float64Array(new SharedArrayBuffer(40))]) {
      expect(() => read([0, 1], [a, bad])).toThrow();
    }
    expect(() => read([0, 1], [a])).toThrow();
    expect(a).toEqual(new Float64Array(6).fill(12));
    let old!: np.ScopedFloat64;
    np.withFloat64Scope(s => { old = s.borrow(table); });
    expect(() => np.withFloat64Scope(s => s.readFiniteColumns(old, [0]))).toThrow();
    expect(read([0])[0]).toHaveLength(2);
  });

  it('owns exact output buffers across tile boundaries, sparse batches and scratch reuse', () => {
    const held: Array<[Float64Array[], Float64Array[]]> = [];
    for (const n of [127, 128, 129, 1023, 1024, 2047, 2048, 4095, 4096, 8191, 8192,
      8193, 16384, 32767, 32768, 32769, 43690, 43691, 131072, 131073, 257]) {
      const raw = new Float64Array(n * 3);
      const x: number[] = [], y: number[] = [];
      for (let i = 0; i < n; i++) {
        const selected = i % 257 === 0 || i % 257 === 256 || i === n - 1;
        const t = i % 2 ? -0 : Number.MIN_VALUE;
        raw.set([NaN, t, selected ? i : Infinity], 3 * i);
        if (selected) { x.push(t); y.push(i); }
      }
      const columns = np.withFloat64Scope(s => s.readFiniteColumns(s.from(raw, [n, 3]), [[0, 1], 2]));
      expect(columns[0].buffer).not.toBe(columns[1].buffer);
      for (const column of columns) expect(column.buffer.byteLength).toBe(column.byteLength);
      held.push([columns, [Float64Array.from(x), Float64Array.from(y)]]);
      raw.fill(123);
      const dense = np.withFloat64Scope(s => s.readFiniteColumns(s.from(raw, [n, 3]), [2, 1, 0]));
      expect(dense[0]).toHaveLength(n);
      dense[1].fill(99);
      expect(dense[2][n - 1]).toBe(123);
    }
    for (const [columns, expected] of held) expect(columns).toEqual(expected);
  });

  it('selects large pairs with reversed selectors, fallback values and reusable outputs', () => {
    const n = 131073;
    const data = new Float64Array(n * 3).fill(NaN);
    for (const i of [0, 127, 128, 1023, 1024, n - 1]) data.set([Infinity, -i, i + 1], 3 * i);
    data.set([Number.MIN_VALUE, 7, Number.MAX_VALUE], 3 * 8192);
    data.set([4, 5, Infinity], 3 * 8193);
    const table = np.fromFloat64Array(data, [n, 3]);
    const x = Float64Array.of(-0, -127, -128, -1023, -1024, Number.MIN_VALUE, 1 - n);
    const y = Float64Array.of(1, 128, 129, 1024, 1025, Number.MAX_VALUE, n);
    const held = np.withFloat64Scope(s => s.readFiniteColumns(s.borrow(table), [-1, [0, 1]]));
    expect(held).toEqual([y, x]);
    const buffers = [new Float64Array(n).fill(88), new Float64Array(n).fill(99)];
    np.withFloat64Scope(s => {
      const view = s.slice(s.borrow(table), '::-1,::-1');
      expect(s.readFiniteColumns(view, [[-1, 1], 0])).toEqual([x.slice().reverse(), y.slice().reverse()]);
      const reused = s.readFiniteColumns(view, [0, [2, 1]], buffers);
      expect(reused).toEqual([y.slice().reverse(), x.slice().reverse()]);
      expect(reused[0].buffer).toBe(buffers[0].buffer);
      expect(buffers[1][x.length]).toBe(99);
    });
    expect(held).toEqual([y, x]);
    expect(np.toTypedArray(table)).toEqual(data);
  });

  it('handles multiple transfer blocks, reversed views and changing selection density', () => {
    const rows = 91387;
    const data = Float64Array.from({ length: rows * 3 }, (_, i) => i % 7 === 0 ? NaN : i);
    const source = np.fromFloat64Array(data, [rows, 3]);
    const a = [], b = [];
    for (let i = rows - 1; i >= 0; i--) {
      const x = Number.isFinite(data[i*3]) ? data[i*3] : data[i*3+1];
      if (Number.isFinite(x) && Number.isFinite(data[i*3+2])) {
        a.push(x);
        b.push(data[i*3+2]);
      }
    }
    for (const buffers of [undefined, [new Float64Array(rows), new Float64Array(rows)]]) {
      const out = np.withFloat64Scope(s =>
        s.readFiniteColumns(s.slice(s.borrow(source), '::-1,:'), [[0, 1], 2], buffers));
      expect(out[0]).toEqual(Float64Array.from(a));
      expect(out[1]).toEqual(Float64Array.from(b));
    }
    expect(np.toTypedArray(source)).toEqual(data);
  });
});
