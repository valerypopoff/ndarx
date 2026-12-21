import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('Mask reductions', () => {
  it('returns scalar any, all and countNonzero for empty, scalar and multidimensional masks', () => {
    for (const [data, shape] of [
      [[], [0]], [[], [2, 0]], [[0], []], [[1], []],
      [[0, 0], [2]], [[1, 1], [2]], [[1, 0, 1, 1], [2, 2]],
      [[1, 0, 1, 0], [1, 2, 2]],
    ] as [number[], number[]][]) {
      const mask = np.equal(np.fromFloat64Array(Float64Array.from(data), shape), 1);
      expect(np.any(mask)).toBe(data.some(Boolean));
      expect(np.all(mask)).toBe(data.every(Boolean));
      expect(np.countNonzero(mask)).toBe(data.filter(Boolean).length);
      expect(np.countNonzero(np.logicalNot(mask))).toBe(data.length - np.countNonzero(mask));
    }
  });

  it('checks nonfinite readings on sliced inputs without coercing numeric arrays', () => {
    const x = np.array([[1, 2, NaN], [Infinity, -0, -Infinity]]);
    const valid = np.isfinite(x.getItem(':,::2'));
    expect(np.countNonzero(valid)).toBe(1);
    expect(np.all(valid)).toBe(false);
    expect(np.any(valid)).toBe(true);
    for (const op of [np.any, np.all, np.countNonzero]) {
      for (const args of [[], [x], [valid, 0], [true], [Uint8Array.of(1)], [{ dtype: 'bool' }]]) {
        expect(() => Reflect.apply(op, null, args)).toThrow();
      }
    }
  });

  it('keeps features and targets aligned and reports missing columns', () => {
    const x = np.array([[1, 2], [3, NaN], [Infinity, 5], [7, 8]]);
    const valid = np.isfinite(x);
    const rows = np.all(valid, { axis: -1 });
    expect(rows.dtype).toBe('bool');
    expect(x.booleanMask(rows).tolist()).toEqual([[1, 2], [7, 8]]);
    expect(np.array([10, 20, 30, 40]).booleanMask(rows).tolist()).toEqual([10, 40]);
    const counts = np.countNonzero(np.logicalNot(valid), { axis: 0, keepdims: true });
    expect(counts.shape).toEqual([1, 2]);
    expect(np.toTypedArray(counts)).toEqual(Int32Array.of(1, 1));
    expect(np.countNonzero(np.any(np.logicalNot(valid), { axis: 1 }))).toBe(2);
    expect(np.all(rows, { axis: 0 }).shape).toEqual([]);
  });

  it('handles empty lanes, large counts and malformed options', () => {
    const empty = np.isfinite(np.zeros([3, 0]));
    expect(np.countNonzero(np.all(empty, { axis: 1 }))).toBe(3);
    expect(np.any(np.any(empty, { axis: 1 }))).toBe(false);
    expect(np.toTypedArray(np.countNonzero(empty, { axis: 1 }))).toEqual(new Int32Array(3));
    expect(np.all(empty, { axis: 0 }).shape).toEqual([0]);
    expect(np.countNonzero(np.isfinite(np.zeros([2, 65537])), {axis: 1}).item([1])).toBe(65537);
    for (const op of [np.any, np.all, np.countNonzero]) {
      for (const opts of [{}, {axis: 2}, {axis: -3}, {axis: 0.1}, {axis: [0]}, {axis: 0, keepdims: 1}, {axis: 0, out: empty}]) {
        expect(() => Reflect.apply(op, null, [empty, opts])).toThrow();
      }
    }
  });

  it('supports both scopes and rejects expired axis reductions', () => {
    let expired!: () => unknown;
    for (const run of [np.withFloat32Scope, np.withFloat64Scope]) {
      run(s => {
        const flags = s.rowMask(Uint8Array.of(1, 0, 1));
        const counts = s.countNonzero(flags, { axis: 0, keepdims: true });
        expect(s.readIndices(counts)).toEqual(Int32Array.of(2));
        expect(s.all(s.any(flags, { axis: 0 }))).toBe(true);
        expired = () => s.readIndices(counts);
      });
      expect(expired).toThrow();
    }
    np.withFloat32Scope(s => {
      const x = s.from(Float32Array.of(1, 2, 3, NaN, 4, 5), [3, 2]);
      const keep = s.all(s.isfinite(x), { axis: 1 });
      expect(s.read(s.booleanMask(x, keep))).toEqual(Float32Array.of(1, 2, 4, 5));
    });
  });

  it('counts large masks exactly including the final partial block', () => {
    const data = new Float32Array(131075).fill(1);
    data[0] = NaN;
    data[data.length - 1] = Infinity;
    const valid = np.isfinite(np.fromFloat32Array(data, [data.length]));
    expect(np.countNonzero(valid)).toBe(data.length - 2);
    expect(np.all(valid)).toBe(false);
    expect(np.any(valid)).toBe(true);
  });

  it('reduces only local live masks in both scopes and exports plain scalars', () => {
    let expired!: () => number;
    const result = np.withFloat32Scope(s => {
      const mask = s.isfinite(s.from(Float32Array.of(1, NaN, 2), [3]));
      expired = () => s.countNonzero(mask);
      np.withFloat64Scope(t => {
        expect(() => t.any(mask)).toThrow();
        const empty = t.rowMask(new Uint8Array());
        expect(t.any(empty)).toBe(false);
        expect(t.all(empty)).toBe(true);
        expect(t.countNonzero(empty)).toBe(0);
        const flags = t.rowMask(Uint8Array.of(1, 0, 1, 2));
        expect(t.countNonzero(flags)).toBe(2);
        expect(() => Reflect.apply(t.all, t, [flags, 0])).toThrow();
      });
      return [s.any(mask), s.all(mask), s.countNonzero(mask)];
    });
    expect(result).toEqual([true, false, 2]);
    expect(expired).toThrow(/closed/);
  });
});
