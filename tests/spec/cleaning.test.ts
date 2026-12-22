import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('raw finite filtering', () => {
  it('returns only finite values in order with exact, transferable, independent storage', () => {
    for (const n of [0, 1, 7, 95, 96, 97, 127, 128, 129, 32767, 32768, 32769, 131073]) {
      const raw = Float64Array.from({ length: n + 2 }, (_, i) =>
        [Number.MIN_VALUE, -0, NaN, Number.MAX_VALUE, Infinity, -Infinity, -Number.MIN_VALUE, i][i % 8]);
      const input = raw.subarray(1, n + 1);
      const before = raw.slice(), expected = input.filter(Number.isFinite);
      const first = np.filterFiniteFloat64(input);
      const second = np.filterFiniteFloat64(input);
      expect(first.buffer).not.toBe(raw.buffer);
      expect(first.buffer).not.toBe(second.buffer);
      expect(first.buffer.byteLength).toBe(expected.byteLength);
      expect(first).toEqual(expected);
      second.fill(42);
      expect(raw).toEqual(before);
      raw.fill(7);
      const moved = structuredClone(first, { transfer: [first.buffer] });
      expect(first.byteLength).toBe(0);
      expect(moved).toEqual(expected);
    }
  });

  it('keeps exact finite bit patterns across empty and dense tiles', () => {
    const raw = new Float64Array(96 * 5 + 1);
    const words = new BigUint64Array(raw.buffer);
    let seed = 73n;
    for (let i = 0; i < raw.length; i++) {
      seed = BigInt.asUintN(64, seed * 6364136223846793005n + 1n);
      words[i] = seed;
    }
    raw.fill(Infinity, 96, 192);
    raw.fill(-0, 192, 288);
    words[0] = 0x7ff0000000000001n;
    words[raw.length - 1] = 0x8000000000000001n;
    const expected = words.filter((_, i) => Number.isFinite(raw[i]));
    const result = np.filterFiniteFloat64(raw);
    expect(new BigUint64Array(result.buffer)).toEqual(expected);
    const prefix = np.filterFiniteFloat64(raw, new Float64Array(raw.length));
    expect(new BigUint64Array(prefix.buffer, prefix.byteOffset, prefix.length)).toEqual(expected);
  });

  it('borrows exactly the finite prefix and preserves input, suffix and owned results across reuse', () => {
    const input = Float64Array.of(9, -0, NaN, Number.MIN_VALUE, -Infinity, Number.MAX_VALUE, 7).subarray(1, 6);
    const before = input.slice();
    const owned = np.filterFiniteFloat64(input);
    const storage = new Float64Array(8).fill(42);
    const out = storage.subarray(2, 7);
    const first = np.filterFiniteFloat64(input, out);
    expect(first.buffer).toBe(storage.buffer);
    expect(first.byteOffset).toBe(out.byteOffset);
    expect(first).toEqual(owned);
    expect(storage).toEqual(Float64Array.of(42, 42, -0, Number.MIN_VALUE, Number.MAX_VALUE, 42, 42, 42));
    for (const empty of [new Float64Array(), Float64Array.of(NaN, Infinity)]) {
      const none = np.filterFiniteFloat64(empty, out);
      expect(none.buffer).toBe(storage.buffer);
      expect(none.byteOffset).toBe(out.byteOffset);
      expect(none.length).toBe(0);
      expect(first).toEqual(owned);
    }
    expect(np.filterFiniteFloat64(Float64Array.of(1, 2, 3, 4, 5), out)).toEqual(Float64Array.of(1, 2, 3, 4, 5));
    expect(first).toEqual(Float64Array.of(1, 2, 3));
    expect(owned).toEqual(before.filter(Number.isFinite));
    expect(input).toEqual(before);
  });

  it('rejects unsafe destinations before writing, even when no values would survive', () => {
    const call = np.filterFiniteFloat64 as (...args: unknown[]) => unknown;
    const storage = Float64Array.of(1, 2, 3, 4);
    const detached = new Float64Array(4);
    structuredClone(detached, { transfer: [detached.buffer] });
    for (const bad of [null, new Float32Array(4), new Proxy(storage, {}), detached,
      new Float64Array(new SharedArrayBuffer(32))]) {
      expect(() => call(new Float64Array(), bad)).toThrow(TypeError);
    }
    const input = storage.subarray(0, 2);
    for (const dest of [storage, storage.subarray(1), storage.subarray(2)]) {
      expect(() => call(input, dest)).toThrow(TypeError);
    }
    expect(() => call(Float64Array.of(8, NaN), storage.subarray(0, 1))).toThrow(RangeError);
    expect(() => call(Float64Array.of(NaN), new Float64Array())).toThrow(RangeError);
    expect(() => call(Float64Array.of(8), storage, 0)).toThrow(TypeError);
    expect(storage).toEqual(Float64Array.of(1, 2, 3, 4));
  });

  it('handles all accepted and rejected packets, rejecting unsafe views before reading', () => {
    const input = Float64Array.of(1, -0, Number.MIN_VALUE);
    const output = np.filterFiniteFloat64(input);
    expect(output).toEqual(input);
    expect(output.buffer).not.toBe(input.buffer);
    expect(np.filterFiniteFloat64(Float64Array.of(Infinity, NaN, -Infinity))).toEqual(new Float64Array());
    const call = np.filterFiniteFloat64 as (...args: unknown[]) => unknown;
    const detached = new Float64Array(1);
    structuredClone(detached, { transfer: [detached.buffer] });
    for (const args of [[], [input, input], [new Float32Array(1)], [[1]], [detached],
      [new Float64Array(new SharedArrayBuffer(8))], [new Proxy(input, {})]]) {
      expect(() => call(...args)).toThrow(TypeError);
    }
  });

  it('uses intrinsic view bounds even with shadowed properties and resizable storage', () => {
    const BufferClass = ArrayBuffer as new (size: number, options: { maxByteLength: number }) =>
      ArrayBuffer & { resize(n: number): void };
    const backing = new BufferClass(48, { maxByteLength: 80 });
    const input = new Float64Array(backing, 8, 4);
    input.set([1, -0, NaN, 3]);
    for (const key of ['length', 'buffer', 'byteOffset', 'filter', 'slice', 'constructor']) {
      Object.defineProperty(input, key, { get() { throw Error('shadowed'); } });
    }
    const held = np.filterFiniteFloat64(input);
    const target = new BufferClass(48, { maxByteLength: 80 });
    const out = new Float64Array(target, 8);
    for (const key of ['length', 'buffer', 'byteOffset', 'subarray', 'constructor']) {
      Object.defineProperty(out, key, { get() { throw Error('shadowed'); } });
    }
    const prefix = np.filterFiniteFloat64(input, out);
    target.resize(80);
    expect(prefix.byteOffset).toBe(8);
    expect(prefix).toEqual(held);
    target.resize(16);
    expect(() => np.filterFiniteFloat64(input, out)).toThrow(RangeError);
    target.resize(0);
    expect(() => np.filterFiniteFloat64(new Float64Array(), out)).toThrow(TypeError);
    backing.resize(8);
    expect(() => np.filterFiniteFloat64(input)).toThrow(TypeError);
    expect(held).toEqual(Float64Array.of(1, -0, 3));
  });
});

describe('Data cleaning', () => {
  const x = np.array([[1, -0], [Infinity, NaN], [-Infinity, 4]]);
  const values = (a: ReturnType<typeof np.isfinite>) => Array.from(a.toF64Array());

  it('gathers matching matrix masks in row order from offset views into owned vectors', () => {
    const source = np.array([[99, 98], [-0, Number.MIN_VALUE], [NaN, Infinity], [97, 96]]);
    const input = source.getItem('1:3,:');
    const selection = np.isfinite(np.array([[1, NaN], [1, 1]]));
    const held = input.booleanMask(selection);
    expect(held.shape).toEqual([3]);
    expect(held.sharesMemory(input)).toBe(false);
    expect(np.toTypedArray(held)).toEqual(Float64Array.of(-0, NaN, Infinity));
    const finite = np.withFloat64Scope(s => {
      const a = s.borrow(input);
      return s.read(s.booleanMask(a, s.isfinite(a)));
    });
    expect(finite).toEqual(Float64Array.of(-0, Number.MIN_VALUE));
    finite.fill(123);
    expect(np.toTypedArray(held)).toEqual(Float64Array.of(-0, NaN, Infinity));
    expect(np.toTypedArray(input)).toEqual(Float64Array.of(-0, Number.MIN_VALUE, NaN, Infinity));
  });

  it('keeps independent element selections across export, transfer and backend reuse', () => {
    for (const kept of [32767, 32768, 32769, 65536]) {
      const data = Float64Array.from({ length: 65536 }, (_, i) =>
        i >= kept ? NaN : i % 2 ? -0 : i / 3);
      const table = np.fromFloat64Array(data, [8192, 8]);
      const mask = np.isfinite(table);
      const result = table.booleanMask(mask);
      const expected = data.slice(0, kept);
      expect(result.shape).toEqual([kept]);
      expect(np.sum(result)).toBeCloseTo(expected.reduce((acc, value) => acc + value, 0), 4);
      expect(np.max(result)).toBe(expected[(kept - 1) & ~1]);
      const first = np.toTypedArray(result);
      expect(first).toEqual(expected);
      structuredClone(first, { transfer: [first.buffer] });
      expect(first.byteLength).toBe(0);
      np.toTypedArray(table.booleanMask(mask)).fill(42);
      expect(np.toTypedArray(result)).toEqual(expected);
      expect(result.sharesMemory(table)).toBe(false);
      expect(np.toTypedArray(result)).toEqual(expected);
      expect(np.toTypedArray(table)).toEqual(data);
    }
  });

  it('isfinite handles reversed columns, Float32 and scalar values', () => {
    expect(values(np.isfinite(x.getItem('::-1,1')))).toEqual([1, 0, 1]);
    expect(values(np.isfinite(np.fromFloat32Array(Float32Array.of(0, NaN, Infinity, -Infinity), [4]))))
      .toEqual([1, 0, 0, 0]);
    expect(values(np.isfinite(np.array(Number.MAX_VALUE)))).toEqual([1]);
    expect(values(np.isfinite(x.T))).toEqual([1, 0, 0, 1, 0, 1]);
    expect(np.isfinite(x).nbytes).toBe(6);
  });

  it('logicalAnd logicalOr logicalNot compose and broadcast without mutating inputs', () => {
    const a = np.isfinite(x);
    const b = np.greater(np.array([1, -1]), 0);
    expect(values(np.logicalAnd(a, b))).toEqual([1, 0, 0, 0, 0, 0]);
    expect(values(np.logicalOr(a, b))).toEqual([1, 1, 1, 0, 1, 1]);
    expect(values(np.logicalNot(a))).toEqual([0, 0, 1, 1, 1, 0]);
    expect(values(np.logicalAnd(a, a))).toEqual([1, 1, 0, 0, 0, 1]);
    expect(np.logicalNot(a).sharesMemory(a)).toBe(false);
  });

  it('where selects only the chosen value, including signed zeros and aliased views', () => {
    const m = np.isfinite(x);
    const clean = np.where(m, x, np.array([10, 20]));
    expect(clean.tolist()).toEqual([[1, -0], [10, 20], [10, 4]]);
    expect(clean.sharesMemory(x)).toBe(false);
    expect(np.where(m, x, x.getItem('::-1,:')).tolist()).toEqual([[1, -0], [Infinity, NaN], [1, 4]]);
    expect(np.where(m, 0, -1).tolist()).toEqual([[0, 0], [-1, -1], [-1, 0]]);
    expect(np.where(np.isfinite(np.array(NaN)), 1, -0).item([])).toBe(-0);
    expect(np.where(np.isfinite(np.zeros([0, 2])), 1, 2).shape).toEqual([0, 2]);
    expect(np.where(np.isfinite(x.getItem(':,0')), x.getItem('::-1,1'), NaN).tolist()).toEqual([4, NaN, NaN]);
    expect(np.where(np.isfinite(np.array([[1], [NaN]])), np.array([3, 4]), 0).tolist()).toEqual([[3, 4], [0, 0]]);
  });

  it('rejects invalid masks, mismatched dimensions and expired handles then recovers', () => {
    const mask = np.isfinite(x);
    expect(() => Reflect.apply(np.logicalNot, null, [x])).toThrow();
    expect(() => Reflect.apply(np.isfinite, null, [mask])).toThrow();
    expect(() => Reflect.apply(np.where, null, [x, x, x])).toThrow();
    expect(() => np.where(mask, np.zeros([3]), 0)).toThrow();
    expect(() => np.logicalAnd(mask, np.isfinite(np.zeros([3])))).toThrow();
    let saved!: np.ScopedMask;
    np.withFloat64Scope(s => { saved = s.isfinite(s.borrow(x)); });
    expect(() => np.withFloat64Scope(s => s.read(s.where(saved, 0, 1)))).toThrow();
    expect(np.withFloat64Scope(s => {
      const a = s.borrow(x);
      const good = s.logicalAnd(s.isfinite(a), s.logicalNot(s.less(a, 0)));
      return s.read(s.where(s.logicalOr(good, good), a, 0));
    })).toEqual(Float64Array.of(1, -0, 0, 0, 0, 4));
  });
});
