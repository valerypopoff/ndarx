/**
 * Broadcasting Tests (Evaluation Plan — Section B.1)
 *
 * Verifies every standard NumPy broadcasting example and edge case:
 *   - (3,) + (2,3)       → (2,3)
 *   - (1,3) + (3,1)      → (3,3)
 *   - (3,1,1)+(1,4,1)+(1,1,5)   → (3,4,5)
 *   - Broadcasting with 0-size dims: (0,3) + (1,3) → (0,3)
 *   - Scalar (shape []) broadcast against any shape
 *   - Shape mismatch throws
 */

import { describe, it, expect } from 'vitest';
import {
  array, zeros, ones, arange,
  add, subtract, multiply, divide,
  equal,
  NdArray,
} from '../../js/experimental.js';

/** Helper: read all elements as flat f64 array */
function items(a: InstanceType<typeof NdArray>): number[] {
  return a.toF64Array() as unknown as number[];
}

// ---------------------------------------------------------------------------
// Standard broadcasting rules
// ---------------------------------------------------------------------------

describe('standard broadcasting examples', () => {
  it('(3,) + (2,3) → (2,3)', () => {
    // [[1,2,3],[4,5,6]] + [10,20,30] = [[11,22,33],[14,25,36]]
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const b = array([10, 20, 30], [3]);
    const r = add(a, b);
    expect(r.shape).toEqual([2, 3]);
    expect(items(r)).toEqual([11, 22, 33, 14, 25, 36]);
  });

  it('(1,3) + (3,1) → (3,3)', () => {
    // [[1,2,3]] + [[10],[20],[30]] = outer sum
    const a = array([1, 2, 3], [1, 3]);
    const b = array([10, 20, 30], [3, 1]);
    const r = add(a, b);
    expect(r.shape).toEqual([3, 3]);
    expect(items(r)).toEqual([11, 12, 13, 21, 22, 23, 31, 32, 33]);
  });

  it('(2,3) + scalar → (2,3)', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const b = array([10], []);
    const r = add(a, b);
    expect(r.shape).toEqual([2, 3]);
    expect(items(r)).toEqual([11, 12, 13, 14, 15, 16]);
  });

  it('(3,) + (3,1) → (3,3)', () => {
    // [1,2,3] + [[0],[10],[20]] = [[1,2,3],[11,12,13],[21,22,23]]
    const a = array([1, 2, 3], [3]);
    const b = array([0, 10, 20], [3, 1]);
    const r = add(a, b);
    expect(r.shape).toEqual([3, 3]);
    expect(items(r)).toEqual([1, 2, 3, 11, 12, 13, 21, 22, 23]);
  });

  it('(1,) + (5,) → (5,)', () => {
    const a = array([10], [1]);
    const b = array([1, 2, 3, 4, 5], [5]);
    const r = add(a, b);
    expect(r.shape).toEqual([5]);
    expect(items(r)).toEqual([11, 12, 13, 14, 15]);
  });

  it('(2,1,3) + (1,4,3) → (2,4,3)', () => {
    // All 1s: 2×1×3 + 1×4×3 = 2×4×3, each element = 2
    const a = ones([2, 1, 3]);
    const b = ones([1, 4, 3]);
    const r = add(a, b);
    expect(r.shape).toEqual([2, 4, 3]);
    for (const v of items(r)) {
      expect(v).toBe(2);
    }
  });

  it('(3,1,1) + (1,4,1) + (1,1,5) → (3,4,5)', () => {
    const a = ones([3, 1, 1]);
    const b = ones([1, 4, 1]);
    const c = ones([1, 1, 5]);
    const r = add(add(a, b), c);
    expect(r.shape).toEqual([3, 4, 5]);
    for (const v of items(r)) {
      expect(v).toBe(3); // 1+1+1
    }
  });

  it('(4,3) - (1,3) → (4,3)', () => {
    const a = array([1,2,3, 4,5,6, 7,8,9, 10,11,12], [4, 3]);
    const b = array([1, 2, 3], [1, 3]);
    const r = subtract(a, b);
    expect(r.shape).toEqual([4, 3]);
    expect(items(r)).toEqual([0,0,0, 3,3,3, 6,6,6, 9,9,9]);
  });

  it('column vector × row vector → outer product', () => {
    // [1,2,3] × [1,2,3] as outer product
    const a = array([1, 2, 3], [3, 1]);
    const b = array([1, 2, 3], [1, 3]);
    const r = multiply(a, b);
    expect(r.shape).toEqual([3, 3]);
    expect(items(r)).toEqual([1,2,3, 2,4,6, 3,6,9]);
  });
});

// ---------------------------------------------------------------------------
// Scalar (0-d) broadcasts against any shape
// ---------------------------------------------------------------------------

describe('scalar (0-d) broadcasting', () => {
  it('0-d + 1D → 1D', () => {
    const a = array([5], []);
    const b = array([1, 2, 3], [3]);
    const r = add(a, b);
    expect(r.shape).toEqual([3]);
    expect(items(r)).toEqual([6, 7, 8]);
  });

  it('0-d + 2D → 2D', () => {
    const a = array([10], []);
    const b = array([1, 2, 3, 4], [2, 2]);
    const r = add(a, b);
    expect(r.shape).toEqual([2, 2]);
    expect(items(r)).toEqual([11, 12, 13, 14]);
  });

  it('0-d * 3D → 3D', () => {
    const a = array([2], []);
    const b = ones([2, 3, 4]);
    const r = multiply(a, b);
    expect(r.shape).toEqual([2, 3, 4]);
    for (const v of items(r)) {
      expect(v).toBe(2);
    }
  });

  it('1D + 0-d → 1D (commutative)', () => {
    const a = array([1, 2, 3], [3]);
    const b = array([5], []);
    const r = add(a, b);
    expect(r.shape).toEqual([3]);
    expect(items(r)).toEqual([6, 7, 8]);
  });
});

// ---------------------------------------------------------------------------
// 0-size dimensions
// ---------------------------------------------------------------------------

describe('broadcasting with 0-size dimensions', () => {
  it('(0,3) + (1,3) → (0,3)', () => {
    const a = zeros([0, 3]);
    const b = zeros([1, 3]);
    const r = add(a, b);
    expect(r.shape).toEqual([0, 3]);
    expect(r.size).toBe(0);
  });

  it('(1,3) + (0,3) → (0,3)', () => {
    const a = zeros([1, 3]);
    const b = zeros([0, 3]);
    const r = add(a, b);
    expect(r.shape).toEqual([0, 3]);
    expect(r.size).toBe(0);
  });

  it('(3,0) + (3,1) → (3,0)', () => {
    const a = zeros([3, 0]);
    const b = zeros([3, 1]);
    const r = add(a, b);
    expect(r.shape).toEqual([3, 0]);
    expect(r.size).toBe(0);
  });

  it('scalar + (0,) → (0,)', () => {
    const a = array([5], []);
    const b = zeros([0]);
    const r = add(a, b);
    expect(r.shape).toEqual([0]);
    expect(r.size).toBe(0);
  });

  it('(0,) + (0,) → (0,)', () => {
    const a = zeros([0]);
    const b = zeros([0]);
    const r = add(a, b);
    expect(r.shape).toEqual([0]);
    expect(r.size).toBe(0);
    expect(items(r)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Higher-dimensional broadcasting (>2D)
// ---------------------------------------------------------------------------

describe('>2D broadcasting', () => {
  it('(2,3,4) + (4,) → (2,3,4)', () => {
    const a = ones([2, 3, 4]);
    const b = array([1, 2, 3, 4], [4]);
    const r = add(a, b);
    expect(r.shape).toEqual([2, 3, 4]);
    // every row [1,2,3,4] + 1 = [2,3,4,5]
    const vals = items(r);
    for (let i = 0; i < 24; i++) {
      expect(vals[i]).toBe(1 + (i % 4) + 1);
    }
  });

  it('(4,1,1) + (1,3,1) → (4,3,1)', () => {
    const a = ones([4, 1, 1]);
    const b = ones([1, 3, 1]);
    const r = add(a, b);
    expect(r.shape).toEqual([4, 3, 1]);
    for (const v of items(r)) {
      expect(v).toBe(2);
    }
  });

  it('(2,1,4,1) + (1,3,1,5) → (2,3,4,5)', () => {
    const a = ones([2, 1, 4, 1]);
    const b = ones([1, 3, 1, 5]);
    const r = add(a, b);
    expect(r.shape).toEqual([2, 3, 4, 5]);
    for (const v of items(r)) {
      expect(v).toBe(2);
    }
  });

  it('(10,1,100) × (1,10,1) → (10,10,100)', () => {
    const a = arange(1000).reshape([10, 1, 100]);
    const b = ones([1, 10, 1]);
    const r = multiply(a, b);
    expect(r.shape).toEqual([10, 10, 100]);
    // multiplying by ones should preserve source values replicated across axis 1
    const vals = items(r);
    expect(vals[0]).toBe(0);
    expect(vals[99]).toBe(99);
    expect(vals[100]).toBe(0);
    expect(vals[199]).toBe(99);
    expect(vals[9999]).toBe(999);
  });

  it('5-D: (1,1,1,1,3) + (2,1,1,1,1) → (2,1,1,1,3)', () => {
    const a = ones([1, 1, 1, 1, 3]);
    const b = ones([2, 1, 1, 1, 1]);
    const r = add(a, b);
    expect(r.shape).toEqual([2, 1, 1, 1, 3]);
    for (const v of items(r)) {
      expect(v).toBe(2);
    }
  });
});

// ---------------------------------------------------------------------------
// Broadcasting — values correctness
// ---------------------------------------------------------------------------

describe('broadcasting — values correctness', () => {
  it('arange values broadcast correctly', () => {
    // [[0,1,2],[3,4,5]] + [10,20,30]
    const a = arange(6).reshape([2, 3]);
    const b = array([10, 20, 30], [3]);
    const r = add(a, b);
    expect(items(r)).toEqual([10, 21, 32, 13, 24, 35]);
  });

  it('subtract broadcasts correctly', () => {
    // [[1,2,3],[4,5,6]] - [[1],[2]]
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const b = array([1, 2], [2, 1]);
    const r = subtract(a, b);
    expect(items(r)).toEqual([0, 1, 2, 2, 3, 4]);
  });

  it('comparison broadcasts correctly', () => {
    // [1,2,3,4] > [[2],[3]] → [[F,F,T,T],[F,F,F,T]]
    const a = array([1, 2, 3, 4], [4]);
    const b = array([2, 3], [2, 1]);
    const r = equal(a, b);
    expect(r.shape).toEqual([2, 4]);
    const vals = items(r);
    // a==2 for each: [0,1,0,0] broadcast with b rows
    expect(vals[0]).toBe(0); // 1==2
    expect(vals[1]).toBe(1); // 2==2
    expect(vals[2]).toBe(0); // 3==2
    expect(vals[3]).toBe(0); // 4==2
  });
});

// ---------------------------------------------------------------------------
// Broadcasting — shape mismatch throws
// ---------------------------------------------------------------------------

describe('broadcasting — shape mismatch throws', () => {
  it('(3,) + (4,) throws', () => {
    expect(() => add(zeros([3]), zeros([4]))).toThrow();
  });

  it('(2,3) + (3,2) throws', () => {
    expect(() => add(zeros([2, 3]), zeros([3, 2]))).toThrow();
  });

  it('(2,3) + (2,4) throws', () => {
    expect(() => add(zeros([2, 3]), zeros([2, 4]))).toThrow();
  });

  it('(2,3,4) + (2,3,5) throws', () => {
    expect(() => add(zeros([2, 3, 4]), zeros([2, 3, 5]))).toThrow();
  });
});
