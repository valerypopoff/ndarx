import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

const operations = [
  ['equal', np.equal, (a: number, b: number) => a === b],
  ['notEqual', np.notEqual, (a: number, b: number) => a !== b],
  ['less', np.less, (a: number, b: number) => a < b],
  ['lessEqual', np.lessEqual, (a: number, b: number) => a <= b],
  ['greater', np.greater, (a: number, b: number) => a > b],
  ['greaterEqual', np.greaterEqual, (a: number, b: number) => a >= b],
] as const;

const error = (code: string) => expect.objectContaining({ code: 'NDARX_E_' + code });

describe('Float64 preparation', () => {
  const data = [-Infinity, -2, -0, 0, 2, Infinity, NaN];
  const table = np.array(data.map((x, i) => [100 + i, x]));
  const column = table.getItem(':,1');

  for (const [name, compare, ref] of operations) {
    it(name + ' accepts a number on either side and reads strided views directly', () => {
      for (const threshold of [0, 1.5, -Infinity, Infinity, NaN]) {
        const mask = compare(column, threshold);
        expect(mask.dtype).toBe('bool');
        expect(mask.shape).toEqual([data.length]);
        expect(mask.isCContiguous).toBe(true);
        expect(Array.from(mask.toF64Array())).toEqual(data.map(x => +ref(x, threshold)));
        expect(Array.from(compare(threshold, table.getItem('::-1,1')).toF64Array()))
          .toEqual(data.map(x => +ref(threshold, x)).reverse());
      }
      const stepped = table.getItem('::2,1');
      const row = np.array([[-1], [2]]);
      const projected = compare(row, stepped);
      expect(projected.shape).toEqual([2, 4]);
      expect(Array.from(projected.toF64Array())).toEqual(
        [-1, 2].flatMap(x => data.filter((_, i) => i % 2 === 0).map(y => +ref(x, y))));
      const repeated = np.broadcastTo(np.array([1]), [2, data.length]);
      expect(Array.from(compare(table.T, repeated).toF64Array())).toEqual(
        [...data.map((_, i) => 100 + i), ...data].map(x => +ref(x, 1)));
      expect(compare(np.zeros([0, 2]), 1).shape).toEqual([0, 2]);
      expect(compare(2, np.array(1)).shape).toEqual([]);
      expect(Array.from(column.toF64Array())).toEqual(data);
    });
  }

  it('keeps labels aligned with the same mask, including in a scope', () => {
    const x = np.array([[1, 2], [3, 4], [5, 3]]);
    const y = np.array([10, 20, 30]);
    const mask = np.greater(x.getItem(':,1'), 2);
    expect(x.booleanMask(mask).tolist()).toEqual([[3, 4], [5, 3]]);
    expect(y.booleanMask(mask).tolist()).toEqual([20, 30]);
    const retained = np.withFloat64Scope(s => {
      const a = s.borrow(x);
      const m = s.less(2, s.slice(a, ':,1'));
      expect(s.read(s.booleanMask(s.borrow(y), m))).toEqual(Float64Array.of(20, 30));
      const selected = s.booleanMask(a, s.greater(s.slice(a, ':,1'), 2));
      return s.keep(s.clip(selected, null, 4));
    });
    expect(retained.tolist()).toEqual([[3, 4], [4, 3]]);
    expect(x.tolist()).toEqual([[1, 2], [3, 4], [5, 3]]);
  });

  it('widens the represented Float32 values into independent contiguous storage', () => {
    const input = Float32Array.of(99, -0, 0, 2 ** -149, 1 / 3, -(2 ** 127), NaN, -Infinity, Infinity, 99);
    const expected = Float64Array.from(input.subarray(1, 9));
    const base = np.fromFloat32Array(input, [5, 2]);
    const view = base.getItem('1:4,:');
    const converted = view.astype('float64');
    input.fill(42);
    expect(converted.shape).toEqual([3, 2]);
    expect(converted.dtype).toBe('float64');
    expect(converted.sharesMemory(view)).toBe(false);
    expect(np.toTypedArray(converted)).toEqual(expected.subarray(1, 7));
    const full = base.astype('float64');
    expect(np.toTypedArray(full).subarray(1, 9)).toEqual(expected);
    np.toTypedArray(full).fill(0);
    expect(np.toTypedArray(full).subarray(1, 9)).toEqual(expected);
    expect(np.fromFloat32Array(Float32Array.of(-0), []).astype('float64').item([])).toBe(-0);
    expect(np.zeros([2, 0], 'float32').astype('float64').shape).toEqual([2, 0]);
    expect(() => base.T.astype('float64')).toThrow(error('VALUE'));
    const a = np.fromFloat32Array(Float32Array.of(1, 0, 0, 1, 1, 1), [3, 2]).astype('float64');
    const coefficients = np.lstsq(a, np.array([2, 3, 5]));
    expect(coefficients.item([0])).toBeCloseTo(2, 12);
    expect(coefficients.item([1])).toBeCloseTo(3, 12);
  });

  it('clips strided inputs, keeps NaNs and signed zeros, and always owns the result', () => {
    const bounded = np.clip(column, -1, 1);
    expect(bounded.sharesMemory(table)).toBe(false);
    expect(bounded.isCContiguous).toBe(true);
    expect(np.toTypedArray(bounded)).toEqual(Float64Array.of(-1, -1, -0, 0, 1, 1, NaN));
    expect(np.toTypedArray(np.clip(column, 0, null))).toEqual(Float64Array.of(0, 0, -0, 0, 2, Infinity, NaN));
    expect(np.toTypedArray(np.clip(column, null, -0))).toEqual(Float64Array.of(-Infinity, -2, -0, 0, -0, -0, NaN));
    expect(np.toTypedArray(np.clip(column, 3, -1))).toEqual(Float64Array.of(-1, -1, -1, -1, -1, -1, NaN));
    expect(np.clip(np.array(-1), 2, null).item([])).toBe(2);
    expect(np.clip(np.zeros([0, 3]), 0, 1).shape).toEqual([0, 3]);
    expect(np.clip(np.broadcastTo(np.array([-1, 4]), [2, 2]), 0, 2).tolist()).toEqual([[0, 2], [0, 2]]);
    expect(np.clip(table.T.getItem(':,::-2'), -2, 2).tolist()).toEqual([[2, 2, 2, 2], [NaN, 2, -0, -2]]);
    expect(np.toTypedArray(np.clip(column, -Infinity, Infinity))).toEqual(Float64Array.from(data));
    expect(Array.from(column.toF64Array())).toEqual(data);
  });

  it('rejects invalid inputs without corrupting later requests', () => {
    const compare = np.greater as (...args: unknown[]) => unknown;
    const clip = np.clip as (...args: unknown[]) => unknown;
    const f32 = np.zeros([1], 'float32');
    for (const args of [[1, 2], [table, '2'], [table], [table, 1, 2], [1, {}]]) {
      expect(() => compare(...args)).toThrow(error('TYPE'));
    }
    expect(() => compare(column, np.zeros([3]))).toThrow(error('VALUE'));
    expect(() => compare(f32, table)).toThrow(error('DTYPE'));
    expect(np.clip(f32, 0, 1).dtype).toBe('float32');
    expect(() => clip(np.zeros([2], 'int32'), 0, 1)).toThrow(error('DTYPE'));
    for (const args of [[table], [table, 0], [table, 0, 1, 2], [table, {}, 1], [table, undefined, 2]]) {
      expect(() => clip(...args)).toThrow(error('TYPE'));
    }
    for (const args of [[null, null], [NaN, 1], [0, NaN]]) {
      expect(() => clip(column, ...args)).toThrow(error('VALUE'));
    }
    expect(np.clip(column, 0, 1).booleanMask(np.greater(column, 0)).tolist()).toEqual([1, 1]);
  });
});
