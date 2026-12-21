import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

const exact = { rtol: 0, atol: 0 };
const bits = (m: np.SupportedNdArray<'bool'>) => np.where(m, 1, 0).tolist();

describe('Close comparisons', () => {
  it('uses the second operand as reference, including scalar broadcasts and inclusive limits', () => {
    const x = np.array([9, 10, 11]);
    const opts = { rtol: .1, atol: 0 };
    expect(np.allclose(x, 10, opts)).toBe(true);
    expect(bits(np.isclose(10, x, opts))).toEqual([0, 1, 1]);
    expect(np.allclose(10, x, opts)).toBe(false);
    expect(bits(np.isclose(np.array([1e-8, 1.01e-8, 1e-300]), 0))).toEqual([1, 0, 1]);
    expect(np.allclose(np.array([Number.MIN_VALUE]), 0, exact)).toBe(false);
    expect(np.allclose(np.array([Number.MAX_VALUE]), -Number.MAX_VALUE)).toBe(false);
  });

  it('handles NaNs, signed zeros and infinities independently of tolerance', () => {
    const a = np.array([NaN, Infinity, -Infinity, 0, -0, 1, NaN]);
    const b = np.array([NaN, Infinity, Infinity, -0, 0, Infinity, 2]);
    expect(bits(np.isclose(a, b))).toEqual([0, 1, 0, 1, 1, 0, 0]);
    expect(bits(np.isclose(a, b, { equalNan: true }))).toEqual([1, 1, 0, 1, 1, 0, 0]);
    expect(np.allclose(a, a)).toBe(false);
    expect(np.allclose(a, a, { equalNan: true })).toBe(true);
    expect(np.allclose(np.array([NaN]), NaN, { equalNan: true })).toBe(true);
  });

  it('broadcasts views, including shared owners, rank zero and empty dimensions', () => {
    const x = np.array([[1, 2, 3], [1, 4, 3]]);
    expect(bits(np.isclose(x, x.getItem('0,:')))).toEqual([[1, 1, 1], [1, 0, 1]]);
    expect(np.allclose(x.T, np.array([[1], [2], [3]]))).toBe(false);
    expect(np.allclose(x.getItem(':,::2'), np.array([1, 3]))).toBe(true);
    expect(bits(np.isclose(x.getItem(':,::-1'), x))).toEqual([[0, 1, 0], [0, 1, 0]]);
    const empty = np.fromFloat64Array(new Float64Array(), [0, 3]);
    expect(np.allclose(empty, x.getItem('0,:'))).toBe(true);
    expect(np.isclose(empty, 1).shape).toEqual([0, 3]);
    expect(np.isclose(np.fromFloat64Array(Float64Array.of(1), []), 1).shape).toEqual([]);
  });

  it('respects Float32 arithmetic and scoped lifetimes', () => {
    const a = np.fromFloat32Array(Float32Array.of(1, 2), [2]);
    expect(bits(np.isclose(a, 1 + 2 ** -26, exact))).toEqual([1, 0]);
    expect(np.withFloat32Scope(s => {
      const x = s.borrow(a);
      return s.allclose(x, x) && s.countNonzero(s.isclose(2, x)) === 1;
    })).toBe(true);
    np.withFloat64Scope(s => {
      const x = s.from(Float64Array.of(1, 2), [2]);
      expect(s.allclose(x, x)).toBe(true);
      expect(s.any(s.isclose(x, 1))).toBe(true);
      np.withFloat64Scope(other => { expect(() => other.allclose(x, 1)).toThrow(); });
    });
  });

  it('rejects mismatched operands, invalid tolerances and extra arguments', () => {
    const a = np.array([1, 2]);
    for (const f of [np.isclose, np.allclose]) {
      for (const args of [[1, 2], [a], [a, np.array([1, 2, 3])], [a, np.equal(a, 1)],
        [a, np.fromFloat32Array(Float32Array.of(1, 2), [2])], [a, a, {}, {}],
        ...[null, 1, { atol: NaN }, { atol: -1 }, { rtol: Infinity }, { rtol: null },
          { equalNan: 1 }, { equal_nan: true }].map(o => [a, a, o])]) {
        expect(() => Reflect.apply(f, null, args)).toThrow();
      }
    }
  });
});
