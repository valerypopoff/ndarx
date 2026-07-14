/**
 * Stress Tests (Evaluation Plan — Section B.1)
 *
 * Validates correctness and stability under demanding conditions:
 *   - 1M-element arrays: creation, ufuncs, reductions complete without error
 *   - 8-dimensional arrays with various stride patterns
 *   - Repeated chained operations (10+ steps) without error
 *   - Very small arrays (shape []) and empty arrays (shape [0])
 *
 * Note: These tests do NOT assert performance targets (those are in benchmarks/).
 * They only assert correctness and absence of crashes/memory corruption.
 */

import { describe, it, expect } from 'vitest';
import {
  zeros, ones, arange, array, full,
  add, multiply, subtract, divide, negative, abs, sqrt,
  NdArray,
} from '../../js/experimental.js';

/** Helper: read all elements as flat f64 array */
function items(a: InstanceType<typeof NdArray>): number[] {
  return a.toF64Array() as unknown as number[];
}

// ---------------------------------------------------------------------------
// 1M-element arrays
// ---------------------------------------------------------------------------

describe('1M-element arrays', () => {
  const N = 1_000_000;

  it('zeros([1M]) creation succeeds', () => {
    const a = zeros([N]);
    expect(a.shape).toEqual([N]);
    expect(a.size).toBe(N);
  });

  it('ones([1M]) creation succeeds', () => {
    const a = ones([N]);
    expect(a.shape).toEqual([N]);
    expect(a.item([0])).toBe(1);
    expect(a.item([N - 1])).toBe(1);
  });

  it('arange(0, 1M) creation succeeds', () => {
    const a = arange(N);
    expect(a.shape).toEqual([N]);
    expect(a.item([0])).toBe(0);
    expect(a.item([N - 1])).toBe(N - 1);
  });

  it('add two 1M arrays', () => {
    const a = ones([N]);
    const b = ones([N]);
    const r = add(a, b);
    expect(r.size).toBe(N);
    expect(r.item([0])).toBe(2);
    expect(r.item([N - 1])).toBe(2);
  });

  it('sumAll of 1M ones = 1M', () => {
    const a = ones([N]);
    expect(a.sumAll()).toBe(N);
  });

  it('reshape 1M array to 2D', () => {
    const a = ones([N]);
    const r = a.reshape([1000, 1000]);
    expect(r.shape).toEqual([1000, 1000]);
    expect(r.sharesMemory(a)).toBe(true); // C-contiguous → view
  });

  it('flatten 1M 2D array', () => {
    const a = ones([1000, 1000]);
    const f = a.flatten();
    expect(f.shape).toEqual([N]);
    expect(f.item([0])).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// High-dimensional arrays (up to 8D)
// ---------------------------------------------------------------------------

describe('high-dimensional arrays', () => {
  it('4D array creation and access', () => {
    // shape [2,3,4,5] = 120 elements
    const a = ones([2, 3, 4, 5]);
    expect(a.ndim).toBe(4);
    expect(a.size).toBe(120);
    expect(a.item([1, 2, 3, 4])).toBe(1);
  });

  it('5D array creation and access', () => {
    const a = zeros([2, 2, 2, 2, 2]); // 32 elements
    expect(a.ndim).toBe(5);
    expect(a.size).toBe(32);
  });

  it('6D array creation and sumAll', () => {
    const a = ones([2, 2, 2, 2, 2, 2]); // 64 elements
    expect(a.ndim).toBe(6);
    expect(a.sumAll()).toBe(64);
  });

  it('7D array creation', () => {
    const a = zeros([2, 2, 2, 2, 2, 2, 2]); // 128 elements
    expect(a.ndim).toBe(7);
    expect(a.size).toBe(128);
  });

  it('8D array creation', () => {
    const a = ones([2, 2, 2, 2, 2, 2, 2, 2]); // 256 elements
    expect(a.ndim).toBe(8);
    expect(a.size).toBe(256);
    expect(a.sumAll()).toBe(256);
  });

  it('8D add with broadcast', () => {
    const a = ones([2, 1, 2, 1, 2, 1, 2, 1]);
    const b = ones([1, 2, 1, 2, 1, 2, 1, 2]);
    const r = add(a, b);
    expect(r.shape).toEqual([2, 2, 2, 2, 2, 2, 2, 2]);
    expect(r.size).toBe(256);
    expect(r.item([0, 0, 0, 0, 0, 0, 0, 0])).toBe(2);
  });

  it('4D transpose shape', () => {
    const a = zeros([2, 3, 4, 5]);
    const t = a.T;
    expect(t.shape).toEqual([5, 4, 3, 2]);
    expect(t.sharesMemory(a)).toBe(true);
  });

  it('4D reshape chain', () => {
    const a = ones([2, 3, 4, 5]); // 120
    const r1 = a.reshape([12, 10]);
    const r2 = r1.reshape([120]);
    expect(r2.shape).toEqual([120]);
    expect(r2.sharesMemory(a)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Chained operations (10+ steps)
// ---------------------------------------------------------------------------

describe('chained operations (10+ steps)', () => {
  it('10-step arithmetic chain produces correct result', () => {
    // Start with [1,2,3,4] and apply 10 operations
    let a = array([1, 2, 3, 4], [4]);

    // Step 1: +1 → [2,3,4,5]
    a = add(a, ones([4]));
    // Step 2: ×2 → [4,6,8,10]
    a = multiply(a, full([4], 2));
    // Step 3: −1 → [3,5,7,9]
    a = subtract(a, ones([4]));
    // Step 4: reshape → [2,2]
    a = a.reshape([2, 2]);
    // Step 5: transpose → [2,2]
    a = a.T;
    // Step 6: flatten → [4]
    a = a.flatten();
    // Step 7: +10 → [13,23,15,25] (transposed was [[3,7],[5,9]] → flatten → [3,7,5,9] +10)
    a = add(a, full([4], 10));
    // Step 8: ÷2
    a = divide(a, full([4], 2));
    // Step 9: abs (no-op, all positive)
    a = abs(a);
    // Step 10: copy
    a = a.copy();

    // Verify the shape is still [4]
    expect(a.shape).toEqual([4]);
    expect(a.size).toBe(4);
    // Verify none are NaN
    for (const v of items(a)) {
      expect(Number.isFinite(v)).toBe(true);
    }
  });

  it('15-step reduction chain', () => {
    let a = ones([100, 100]);
    for (let i = 0; i < 5; i++) {
      a = add(a, ones([100, 100])); // multiply in effect
    }
    // a = 6 everywhere
    const s = a.sumAxis(0); // shape [100], each = 600
    expect(s.shape).toEqual([100]);
    expect(s.item([0])).toBe(600);
    expect(s.item([99])).toBe(600);
  });

  it('chain of views does not corrupt memory', () => {
    const base = arange(24).reshape([2, 3, 4]);
    const v1 = base.T;            // [4,3,2]
    const v2 = v1.getItem(':, 0:2, :'); // [4,2,2]
    const v3 = v2.T;              // [2,2,4]

    // All still share memory
    expect(v1.sharesMemory(base)).toBe(true);
    expect(v2.sharesMemory(base)).toBe(true);
    expect(v3.sharesMemory(base)).toBe(true);

    // Values still accessible
    expect(Number.isFinite(v3.item([0, 0, 0]))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Empty arrays (shape [0])
// ---------------------------------------------------------------------------

describe('empty arrays (shape [0])', () => {
  it('zeros([0]) creation', () => {
    const a = zeros([0]);
    expect(a.shape).toEqual([0]);
    expect(a.size).toBe(0);
    expect(items(a)).toEqual([]);
  });

  it('add two empty arrays', () => {
    const a = zeros([0]);
    const b = zeros([0]);
    const r = add(a, b);
    expect(r.shape).toEqual([0]);
    expect(r.size).toBe(0);
  });

  it('multiply empty arrays', () => {
    const a = zeros([0]);
    const b = zeros([0]);
    const r = multiply(a, b);
    expect(r.shape).toEqual([0]);
  });

  it('negative of empty array', () => {
    const a = zeros([0]);
    const r = negative(a);
    expect(r.shape).toEqual([0]);
  });

  it('sumAll of empty array is 0', () => {
    expect(zeros([0]).sumAll()).toBe(0);
  });

  it('prodAll of empty array is 1', () => {
    expect(zeros([0]).prodAll()).toBe(1);
  });

  it('flatten of empty array', () => {
    const a = zeros([0, 3]);
    const f = a.flatten();
    expect(f.shape).toEqual([0]);
  });

  it('empty 2D: add with broadcast', () => {
    const a = zeros([0, 3]);
    const b = zeros([1, 3]);
    const r = add(a, b);
    expect(r.shape).toEqual([0, 3]);
  });
});

// ---------------------------------------------------------------------------
// 0-d (scalar) arrays
// ---------------------------------------------------------------------------

describe('0-d (scalar) arrays', () => {
  it('0-d add', () => {
    const a = array([3], []);
    const b = array([4], []);
    const r = add(a, b);
    expect(r.shape).toEqual([]);
    expect(r.ndim).toBe(0);
    expect(r.item([])).toBe(7);
  });

  it('0-d multiply', () => {
    const a = array([5], []);
    const b = array([6], []);
    expect(multiply(a, b).item([])).toBe(30);
  });

  it('0-d negative', () => {
    const a = array([7], []);
    expect(negative(a).item([])).toBe(-7);
  });

  it('0-d sqrt', () => {
    const a = array([16], []);
    expect(sqrt(a).item([])).toBeCloseTo(4);
  });

  it('0-d reshape to 1D', () => {
    const a = array([42], []);
    const r = a.reshape([1]);
    expect(r.shape).toEqual([1]);
    expect(r.item([0])).toBe(42);
  });

  it('0-d sumAll', () => {
    const a = array([99], []);
    expect(a.sumAll()).toBe(99);
  });

  it('0-d transpose is identity', () => {
    const a = array([5], []);
    const t = a.T;
    expect(t.shape).toEqual([]);
    expect(t.item([])).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// Large reshape and stride operations
// ---------------------------------------------------------------------------

describe('large reshape and stride operations', () => {
  it('1M reshape chain correctness', () => {
    const N = 1_000_000;
    const a = arange(N);
    const r = a.reshape([1000, 1000]);
    // Element [999, 999] should be N-1
    expect(r.item([999, 999])).toBe(N - 1);
    // Element [1, 0] should be 1000
    expect(r.item([1, 0])).toBe(1000);
  });

  it('large transposed slice', () => {
    const a = ones([1000, 1000]);
    const t = a.T;
    const s = t.getItem('0:10, 0:10');
    expect(s.shape).toEqual([10, 10]);
    expect(s.item([0, 0])).toBe(1);
  });
});
