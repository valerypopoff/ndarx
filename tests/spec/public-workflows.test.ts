import { expect, it } from 'vitest';
import * as np from '../../js/index.js';

it('composes scoped projection and caller-owned transfers', () => {
  const x = new Float64Array(8);
  const a = Float64Array.of(1, 3, 5, 7);
  const b = Float64Array.of(2, 4, 6, 8);
  expect(np.interleaveFloat64Into(a, b, 4, x)).toBe(x);
  const weights = Float64Array.of(1, 2);
  const expected = np.projectionMeanSquareFloat64(x, 2, weights);
  expect([...expected]).toEqual([45]);
  const w = np.fromFloat64Array(weights, [2, 1]);
  const kept = np.withFloat64Scope(s => {
    const data = s.from(x, [4, 2]);
    const z = s.matmul(s.subtract(data, s.meanAlong(data, 0)), s.borrow(w));
    return s.keep(s.meanAlong(s.multiply(z, z), 0));
  });
  const out = new Float64Array(1);
  expect(np.copyToFloat64Array(kept, out)).toBe(out);
  expect(out).toEqual(expected);
  expect(np.addIntoFloat64Array(kept, kept, out)).toBe(out);
  expect(out[0]).toBe(90);
  expect(np.toTypedArray(kept)).toEqual(expected);
  expect(np.toTypedArray(w)).toEqual(weights);
});

it('filters into independent and reusable output and recovers after failure', () => {
  const samples = Float64Array.of(3, 1, 3, 1);
  const gain = np.array([1, 1, 0]);
  const result = np.filterFloat64Frame(samples, gain);
  const dst = new Float64Array(4).fill(77);
  expect(() => np.filterFloat64Frame(samples, np.array([1, NaN, 1]), true, dst)).toThrow();
  expect([...dst]).toEqual([77, 77, 77, 77]);
  expect(np.filterFloat64Frame(samples, gain, true, dst)).toBe(dst);
  expect([...dst]).toEqual([2, 2, 2, 2]);
  dst.fill(0);
  expect([...result]).toEqual([2, 2, 2, 2]);
  expect([...samples]).toEqual([3, 1, 3, 1]);
});

it('rejects extra arguments and expires scoped handles on failure', () => {
  const samples = Float64Array.of(1, 2);
  const gain = np.ones([2]);
  expect(() => Reflect.apply(np.filterFloat64Frame, null, [samples, gain, true, samples.slice(), 1])).toThrow();
  expect(() => Reflect.apply(np.projectionMeanSquareFloat64, null, [samples, 1, samples, 1])).toThrow();
  expect(() => Reflect.apply(np.withFloat64Scope, null, [() => 1, 1])).toThrow();
  let stale!: np.ScopedFloat64;
  expect(() => np.withFloat64Scope(s => {
    stale = s.from(samples, [2]);
    throw new Error('batch failed');
  })).toThrow('batch failed');
  expect(() => np.withFloat64Scope(s => s.read(stale))).toThrow();
  expect(np.withFloat64Scope(s => s.read(s.from(samples, [2])))).toEqual(samples);
});

it('keeps repeated destination writes independent of retained inputs', () => {
  const x = np.fromFloat64Array(Float64Array.of(1, -2, 3), [3]);
  const y = np.fromFloat64Array(Float64Array.of(4, 5, -6), [3]);
  const out = new Float64Array(3);
  const saved = np.add(x, y);
  for (let i = 0; i < 128; i++) {
    np.addIntoFloat64Array(x, i % 2 ? x : y, out);
    expect([...out]).toEqual(i % 2 ? [2, -4, 6] : [5, 3, -3]);
    out.fill(NaN);
  }
  expect(np.tolist(saved)).toEqual([5, 3, -3]);
  expect(np.tolist(x)).toEqual([1, -2, 3]);
  expect(np.tolist(y)).toEqual([4, 5, -6]);
});
