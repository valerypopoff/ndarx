/**
 * Extended array creation tests for ndarx.
 *
 * Tests array, arange, linspace, and full creation functions.
 */

import { describe, it, expect } from 'vitest';
import { array, arange, linspace, full, zeros } from '../../js/experimental.js';

describe('array', () => {
  it('should create a 1D float64 array from data', () => {
    const a = array([1, 2, 3], [3]);
    expect(a.shape).toEqual([3]);
    expect(a.dtype).toBe('float64');
    expect(a.size).toBe(3);
    expect(a.item([0])).toBe(1);
    expect(a.item([1])).toBe(2);
    expect(a.item([2])).toBe(3);
  });

  it('should create a 2D array', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    expect(a.shape).toEqual([2, 3]);
    expect(a.item([0, 0])).toBe(1);
    expect(a.item([0, 2])).toBe(3);
    expect(a.item([1, 0])).toBe(4);
    expect(a.item([1, 2])).toBe(6);
  });

  it('should create an int32 array', () => {
    const a = array([10, 20, 30], [3], 'int32');
    expect(a.dtype).toBe('int32');
    expect(a.item([0])).toBe(10);
    expect(a.item([1])).toBe(20);
    expect(a.item([2])).toBe(30);
  });

  it('should create a float32 array', () => {
    const a = array([1.5, 2.5], [2], 'float32');
    expect(a.dtype).toBe('float32');
    expect(a.size).toBe(2);
    expect(a.item([0])).toBeCloseTo(1.5, 5);
    expect(a.item([1])).toBeCloseTo(2.5, 5);
  });

  it('should reject mismatched data and shape', () => {
    expect(() => array([1, 2, 3], [2, 3])).toThrow();
  });

  it('should handle 3D shape', () => {
    const data = Array.from({ length: 24 }, (_, i) => i);
    const a = array(data, [2, 3, 4]);
    expect(a.shape).toEqual([2, 3, 4]);
    expect(a.size).toBe(24);
    expect(a.item([0, 0, 0])).toBe(0);
    expect(a.item([1, 2, 3])).toBe(23);
  });

  it('should handle 0-d (scalar) array', () => {
    const a = array([42], []);
    expect(a.ndim).toBe(0);
    expect(a.size).toBe(1);
    expect(a.item([])).toBe(42);
  });

  it('should cast float to int32', () => {
    const a = array([1.9, 2.1, 3.7], [3], 'int32');
    expect(a.item([0])).toBe(1);
    expect(a.item([1])).toBe(2);
    expect(a.item([2])).toBe(3);
  });

  it('should handle negative values with uint8', () => {
    // Rust saturating cast: -1.0 as u8 -> 0, values clamp to [0, 255]
    const a = array([-1, 0, 255], [3], 'uint8');
    expect(a.item([0])).toBe(0); // saturates to 0
    expect(a.item([1])).toBe(0);
    expect(a.item([2])).toBe(255);
  });
});

describe('arange', () => {
  it('should create range with single stop argument', () => {
    const a = arange(5);
    expect(a.shape).toEqual([5]);
    expect(a.dtype).toBe('float64');
    for (let i = 0; i < 5; i++) {
      expect(a.item([i])).toBe(i);
    }
  });

  it('should create range with start and stop', () => {
    const a = arange(2, 7);
    expect(a.shape).toEqual([5]);
    expect(a.item([0])).toBe(2);
    expect(a.item([4])).toBe(6);
  });

  it('should create range with start, stop, step', () => {
    const a = arange(0, 10, 2);
    expect(a.shape).toEqual([5]);
    expect(a.item([0])).toBe(0);
    expect(a.item([1])).toBe(2);
    expect(a.item([2])).toBe(4);
    expect(a.item([3])).toBe(6);
    expect(a.item([4])).toBe(8);
  });

  it('should handle fractional step', () => {
    const a = arange(0, 1, 0.25);
    expect(a.shape).toEqual([4]);
    expect(a.item([0])).toBeCloseTo(0.0, 10);
    expect(a.item([1])).toBeCloseTo(0.25, 10);
    expect(a.item([2])).toBeCloseTo(0.5, 10);
    expect(a.item([3])).toBeCloseTo(0.75, 10);
  });

  it('should create int32 range', () => {
    const a = arange(0, 5, 1, 'int32');
    expect(a.dtype).toBe('int32');
    expect(a.shape).toEqual([5]);
    for (let i = 0; i < 5; i++) {
      expect(a.item([i])).toBe(i);
    }
  });

  it('should return empty for start >= stop with positive step', () => {
    const a = arange(5, 5);
    expect(a.size).toBe(0);

    const b = arange(10, 5);
    expect(b.size).toBe(0);
  });

  it('should handle negative step', () => {
    const a = arange(5, 0, -1);
    expect(a.shape).toEqual([5]);
    expect(a.item([0])).toBe(5);
    expect(a.item([4])).toBe(1);
  });

  it('should reject step=0', () => {
    expect(() => arange(0, 10, 0)).toThrow();
  });

  it('should reject NaN arguments', () => {
    expect(() => arange(NaN)).toThrow();
    expect(() => arange(0, NaN)).toThrow();
    expect(() => arange(0, 10, NaN)).toThrow();
  });

  it('should reject Infinity arguments', () => {
    expect(() => arange(Infinity)).toThrow();
    expect(() => arange(0, Infinity)).toThrow();
    expect(() => arange(0, 10, Infinity)).toThrow();
    expect(() => arange(-Infinity, 0)).toThrow();
  });

  it('should create arange(10) matching NumPy', () => {
    const a = arange(10);
    expect(a.shape).toEqual([10]);
    for (let i = 0; i < 10; i++) {
      expect(a.item([i])).toBe(i);
    }
  });
});

describe('linspace', () => {
  it('should create 50 points by default', () => {
    const a = linspace(0, 1);
    expect(a.shape).toEqual([50]);
    expect(a.dtype).toBe('float64');
    expect(a.item([0])).toBeCloseTo(0.0, 10);
    expect(a.item([49])).toBeCloseTo(1.0, 10);
  });

  it('should create specified number of points', () => {
    const a = linspace(0, 1, 5);
    expect(a.shape).toEqual([5]);
    expect(a.item([0])).toBeCloseTo(0.0, 10);
    expect(a.item([1])).toBeCloseTo(0.25, 10);
    expect(a.item([2])).toBeCloseTo(0.5, 10);
    expect(a.item([3])).toBeCloseTo(0.75, 10);
    expect(a.item([4])).toBeCloseTo(1.0, 10);
  });

  it('should handle num=1', () => {
    const a = linspace(5, 10, 1);
    expect(a.shape).toEqual([1]);
    expect(a.item([0])).toBe(5);
  });

  it('should handle num=0', () => {
    const a = linspace(0, 1, 0);
    expect(a.size).toBe(0);
  });

  it('should reject NaN arguments', () => {
    expect(() => linspace(NaN, 1, 5)).toThrow();
    expect(() => linspace(0, NaN, 5)).toThrow();
  });

  it('should reject Infinity arguments', () => {
    expect(() => linspace(Infinity, 1, 5)).toThrow();
    expect(() => linspace(0, -Infinity, 5)).toThrow();
  });

  it('should handle negative range', () => {
    const a = linspace(1, -1, 3);
    expect(a.item([0])).toBeCloseTo(1.0, 10);
    expect(a.item([1])).toBeCloseTo(0.0, 10);
    expect(a.item([2])).toBeCloseTo(-1.0, 10);
  });

  it('should create float32 linspace', () => {
    const a = linspace(0, 1, 5, 'float32');
    expect(a.dtype).toBe('float32');
    expect(a.item([0])).toBeCloseTo(0.0, 5);
    expect(a.item([4])).toBeCloseTo(1.0, 5);
  });

  it('100 points from 0 to 1 matching NumPy', () => {
    const a = linspace(0, 1, 100);
    expect(a.shape).toEqual([100]);
    expect(a.item([0])).toBeCloseTo(0.0, 14);
    expect(a.item([99])).toBeCloseTo(1.0, 14);
    // Midpoint
    expect(a.item([50])).toBeCloseTo(50 / 99, 10);
  });
});

describe('full', () => {
  it('should create float64 array filled with value', () => {
    const a = full([3, 4], 7.0);
    expect(a.shape).toEqual([3, 4]);
    expect(a.dtype).toBe('float64');
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 4; j++) {
        expect(a.item([i, j])).toBe(7.0);
      }
    }
  });

  it('should create int32 array filled with value', () => {
    const a = full([2, 2], 42, 'int32');
    expect(a.dtype).toBe('int32');
    expect(a.item([0, 0])).toBe(42);
    expect(a.item([1, 1])).toBe(42);
  });

  it('should handle 0-d array', () => {
    const a = full([], 99.5);
    expect(a.ndim).toBe(0);
    expect(a.size).toBe(1);
    expect(a.item([])).toBe(99.5);
  });

  it('should handle zero-size dimension', () => {
    const a = full([0, 3], 5.0);
    expect(a.size).toBe(0);
  });

  it('should handle bool dtype', () => {
    const a = full([3], 1, 'bool');
    expect(a.dtype).toBe('bool');
    for (let i = 0; i < 3; i++) {
      expect(a.item([i])).toBe(1);
    }
  });

  it('should handle negative fill value', () => {
    const a = full([2], -3.14);
    expect(a.item([0])).toBeCloseTo(-3.14, 10);
    expect(a.item([1])).toBeCloseTo(-3.14, 10);
  });

  it('should create 1D array', () => {
    const a = full([5], 2.5);
    expect(a.shape).toEqual([5]);
    for (let i = 0; i < 5; i++) {
      expect(a.item([i])).toBe(2.5);
    }
  });

  it('should handle uint16 dtype', () => {
    const a = full([3], 1000, 'uint16');
    expect(a.dtype).toBe('uint16');
    for (let i = 0; i < 3; i++) {
      expect(a.item([i])).toBe(1000);
    }
  });

  it('should handle float16 dtype', () => {
    const a = full([2], 0.5, 'float16');
    expect(a.dtype).toBe('float16');
    expect(a.item([0])).toBeCloseTo(0.5, 3);
  });

  it('should handle complex64 dtype', () => {
    const a = full([2], 5.0, 'complex64');
    expect(a.dtype).toBe('complex64');
    expect(a.nbytes).toBe(16);
    expect(a.item([0])).toBe(5);
    expect(a.item([1])).toBe(5);
  });

  it('should handle complex128 dtype', () => {
    const a = full([2], 3.14, 'complex128');
    expect(a.dtype).toBe('complex128');
    expect(a.nbytes).toBe(32);
    expect(a.item([0])).toBeCloseTo(3.14, 10);
  });
});

describe('array zero-size', () => {
  it('should handle zero-size 1D shape', () => {
    const a = array([], [0]);
    expect(a.shape).toEqual([0]);
    expect(a.size).toBe(0);
    expect(a.nbytes).toBe(0);
  });

  it('should handle zero-size 2D shape', () => {
    const a = array([], [0, 4]);
    expect(a.shape).toEqual([0, 4]);
    expect(a.size).toBe(0);
  });

  it('should handle zero-size int32', () => {
    const a = array([], [0], 'int32');
    expect(a.dtype).toBe('int32');
    expect(a.size).toBe(0);
  });
});

describe('arange edge cases', () => {
  it('should handle fractional step with non-obvious count', () => {
    const a = arange(0, 1, 0.3);
    expect(a.size).toBe(4); // 0, 0.3, 0.6, 0.9
    expect(a.item([0])).toBeCloseTo(0.0, 10);
    expect(a.item([3])).toBeCloseTo(0.9, 10);
  });

  it('should handle step 0.5', () => {
    const a = arange(0, 2.5, 0.5);
    expect(a.size).toBe(5);
    expect(a.item([0])).toBe(0);
    expect(a.item([4])).toBeCloseTo(2.0, 10);
  });

  it('should handle step 0.25 exactly', () => {
    const a = arange(0, 1, 0.25);
    expect(a.size).toBe(4);
  });
});

describe('linspace edge cases', () => {
  it('should handle start == stop', () => {
    const a = linspace(5, 5, 10);
    expect(a.size).toBe(10);
    for (let i = 0; i < 10; i++) {
      expect(a.item([i])).toBe(5);
    }
  });

  it('should handle start == stop with 1 point', () => {
    const a = linspace(3, 3, 1);
    expect(a.size).toBe(1);
    expect(a.item([0])).toBe(3);
  });

  it('should produce int32 linspace', () => {
    const a = linspace(0, 10, 11, 'int32');
    expect(a.dtype).toBe('int32');
    expect(a.item([0])).toBe(0);
    expect(a.item([10])).toBe(10);
    expect(a.item([5])).toBe(5);
  });
});
