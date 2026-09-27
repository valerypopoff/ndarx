/**
 * Linear algebra tests for ndarx — dot and matmul.
 */

import { describe, it, expect } from 'vitest';
import { array, zeros, dot, matmul, linalg, NdArray } from '../../js/experimental.js';

/** Helper: read all elements as flat f64 array */
function items(a: InstanceType<typeof NdArray>): number[] {
  return a.toF64Array() as unknown as number[];
}

function approxEqual(a: number, b: number, tol = 1e-10): boolean {
  return Math.abs(a - b) < tol;
}

describe('solve', () => {
  it('rejects a singular matrix for vector and matrix right-hand sides', () => {
    const a = array([1, 2, 2, 4], [2, 2]);
    expect(() => linalg.solve(a, array([3, 6], [2]))).toThrow(/singular matrix in solve/);
    expect(() => linalg.solve(a, array([3, 6], [2, 1]))).toThrow(/singular matrix in solve/);
  });
});

describe('dot', () => {
  describe('1D × 1D (inner product)', () => {
    it('should compute inner product', () => {
      const a = array([1, 2, 3], [3]);
      const b = array([4, 5, 6], [3]);
      const c = dot(a, b);
      expect(c.shape).toEqual([]);
      expect(c.ndim).toBe(0);
      expect(c.item([])).toBe(32); // 1*4 + 2*5 + 3*6
    });

    it('should handle single-element vectors', () => {
      const a = array([3], [1]);
      const b = array([7], [1]);
      const c = dot(a, b);
      expect(c.item([])).toBe(21);
    });

    it('should reject mismatched shapes', () => {
      const a = array([1, 2], [2]);
      const b = array([1, 2, 3], [3]);
      expect(() => dot(a, b)).toThrow();
    });
  });

  describe('2D × 1D (matrix-vector)', () => {
    it('should compute matrix-vector product', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const b = array([1, 2, 3], [3]);
      const c = dot(a, b);
      expect(c.shape).toEqual([2]);
      const vals = items(c);
      expect(vals[0]).toBe(14); // 1+4+9
      expect(vals[1]).toBe(32); // 4+10+18
    });

    it('should reject mismatched inner dims', () => {
      const a = array([1, 2, 3, 4], [2, 2]);
      const b = array([1, 2, 3], [3]);
      expect(() => dot(a, b)).toThrow();
    });
  });

  describe('1D × 2D (vector-matrix)', () => {
    it('should compute vector-matrix product', () => {
      const a = array([1, 2], [2]);
      const b = array([1, 2, 3, 4], [2, 2]);
      const c = dot(a, b);
      expect(c.shape).toEqual([2]);
      const vals = items(c);
      expect(vals[0]).toBe(7);  // 1*1 + 2*3
      expect(vals[1]).toBe(10); // 1*2 + 2*4
    });
  });

  describe('2D × 2D (matrix multiply)', () => {
    it('should compute matrix multiply', () => {
      const a = array([1, 2, 3, 4], [2, 2]);
      const b = array([5, 6, 7, 8], [2, 2]);
      const c = dot(a, b);
      expect(c.shape).toEqual([2, 2]);
      const vals = items(c);
      expect(vals[0]).toBe(19); // 1*5+2*7
      expect(vals[1]).toBe(22); // 1*6+2*8
      expect(vals[2]).toBe(43); // 3*5+4*7
      expect(vals[3]).toBe(50); // 3*6+4*8
    });

    it('should handle non-square matrices', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const b = array([7, 8, 9, 10, 11, 12], [3, 2]);
      const c = dot(a, b);
      expect(c.shape).toEqual([2, 2]);
      const vals = items(c);
      expect(vals[0]).toBe(58);
      expect(vals[1]).toBe(64);
      expect(vals[2]).toBe(139);
      expect(vals[3]).toBe(154);
    });

    it('should reject mismatched inner dimensions', () => {
      const a = array([1, 2, 3, 4], [2, 2]);
      const b = array([1, 2, 3, 4, 5, 6], [3, 2]);
      expect(() => dot(a, b)).toThrow();
    });
  });

  describe('0-d (scalar multiply)', () => {
    it('should multiply scalar by array', () => {
      const a = array([3], []);
      const b = array([1, 2, 3], [3]);
      const c = dot(a, b);
      expect(c.shape).toEqual([3]);
      const vals = items(c);
      expect(vals[0]).toBe(3);
      expect(vals[1]).toBe(6);
      expect(vals[2]).toBe(9);
    });

    it('should wrap int32 overflow for scalar * array', () => {
      const a = array([50000], [], 'int32');
      const b = array([50000, 1], [2], 'int32');
      const c = dot(a, b);
      expect(c.dtype).toBe('int32');
      expect(c.shape).toEqual([2]);
      expect(items(c)).toEqual([-1794967296, 50000]);
    });
  });

  describe('integer dtypes', () => {
    it('should preserve promoted integer dtype', () => {
      const a = array([1, 2, 3], [3], 'int32');
      const b = array([4, 5, 6], [3], 'int32');
      const c = dot(a, b);
      expect(c.dtype).toBe('int32');
      expect(c.item([])).toBe(32);
    });

    it('should wrap int32 overflow like NumPy', () => {
      const a = array([50000, 50000], [2], 'int32');
      const b = array([50000, 50000], [2], 'int32');
      const c = dot(a, b);
      expect(c.dtype).toBe('int32');
      expect(c.item([])).toBe(705032704);
    });

    it('should preserve bool dtype', () => {
      const a = array([1, 0, 1], [3], 'bool');
      const b = array([1, 1, 0], [3], 'bool');
      const c = dot(a, b);
      expect(c.dtype).toBe('bool');
      expect(c.item([])).toBe(1);
    });
  });

  describe('transposed arrays', () => {
    it('should handle transposed input', () => {
      const a = array([1, 2, 3, 4], [2, 2]);
      const at = a.T;
      const b = array([1, 2], [2]);
      const c = dot(at, b);
      expect(c.shape).toEqual([2]);
      const vals = items(c);
      expect(vals[0]).toBe(7);  // 1*1 + 3*2
      expect(vals[1]).toBe(10); // 2*1 + 4*2
    });
  });

  describe('N-D dot semantics', () => {
    it('should compute (2,3,4) · (4,5) -> (2,3,5)', () => {
      const a = array(Array(2 * 3 * 4).fill(1), [2, 3, 4]);
      const b = array(Array(4 * 5).fill(1), [4, 5]);
      const c = dot(a, b);
      expect(c.shape).toEqual([2, 3, 5]);
      for (const v of items(c)) {
        expect(v).toBe(4);
      }
    });

    it('should compute (2,3) · (4,3,5) -> (2,4,5)', () => {
      const a = array(Array(2 * 3).fill(1), [2, 3]);
      const b = array(Array(4 * 3 * 5).fill(1), [4, 3, 5]);
      const c = dot(a, b);
      expect(c.shape).toEqual([2, 4, 5]);
      for (const v of items(c)) {
        expect(v).toBe(3);
      }
    });

    it('should compute (2,3,4) · (4,) -> (2,3)', () => {
      const a = array(Array(2 * 3 * 4).fill(1), [2, 3, 4]);
      const b = array(Array(4).fill(1), [4]);
      const c = dot(a, b);
      expect(c.shape).toEqual([2, 3]);
      for (const v of items(c)) {
        expect(v).toBe(4);
      }
    });

    it('should compute (4,) · (2,4,3) -> (2,3)', () => {
      const a = array(Array(4).fill(1), [4]);
      const b = array(Array(2 * 4 * 3).fill(1), [2, 4, 3]);
      const c = dot(a, b);
      expect(c.shape).toEqual([2, 3]);
      for (const v of items(c)) {
        expect(v).toBe(4);
      }
    });

    it('should reject mismatched contraction dimensions', () => {
      const a = array(Array(2 * 3 * 4).fill(1), [2, 3, 4]);
      const b = array(Array(2 * 5).fill(1), [2, 5]);
      expect(() => dot(a, b)).toThrow();
    });

    it('should handle empty contraction dim: (2,3,0) · (0,4) -> zeros', () => {
      const a = zeros([2, 3, 0]);
      const b = zeros([0, 4]);
      const c = dot(a, b);
      expect(c.shape).toEqual([2, 3, 4]);
      for (const v of items(c)) {
        expect(v).toBe(0);
      }
    });
  });
});

describe('matmul', () => {
  describe('rejects 0-d arrays', () => {
    it('should throw for scalar inputs', () => {
      const a = array([3], []);
      const b = array([1, 2], [2]);
      expect(() => matmul(a, b)).toThrow();
    });
  });

  describe('1D × 1D', () => {
    it('should compute inner product', () => {
      const a = array([1, 2, 3], [3]);
      const b = array([4, 5, 6], [3]);
      const c = matmul(a, b);
      expect(c.shape).toEqual([]);
      expect(c.item([])).toBe(32);
    });
  });

  describe('2D × 2D', () => {
    it('should compute identity multiply', () => {
      const eye = array([1, 0, 0, 1], [2, 2]);
      const b = array([5, 6, 7, 8], [2, 2]);
      const c = matmul(eye, b);
      expect(c.shape).toEqual([2, 2]);
      const vals = items(c);
      expect(vals[0]).toBe(5);
      expect(vals[1]).toBe(6);
      expect(vals[2]).toBe(7);
      expect(vals[3]).toBe(8);
    });
  });

  describe('2D × 1D', () => {
    it('should compute matrix-vector', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const b = array([1, 2, 3], [3]);
      const c = matmul(a, b);
      expect(c.shape).toEqual([2]);
      const vals = items(c);
      expect(vals[0]).toBe(14);
      expect(vals[1]).toBe(32);
    });
  });

  describe('1D × 2D', () => {
    it('should compute vector-matrix', () => {
      const a = array([1, 2], [2]);
      const b = array([1, 2, 3, 4], [2, 2]);
      const c = matmul(a, b);
      expect(c.shape).toEqual([2]);
      const vals = items(c);
      expect(vals[0]).toBe(7);
      expect(vals[1]).toBe(10);
    });
  });

  describe('batched matmul (3D)', () => {
    it('should batch matmul (2,2,3) × (2,3,2) → (2,2,2)', () => {
      const a = array(
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        [2, 2, 3],
      );
      const b = array(
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        [2, 3, 2],
      );
      const c = matmul(a, b);
      expect(c.shape).toEqual([2, 2, 2]);
      const vals = items(c);
      // Batch 0: [[1,2,3],[4,5,6]] @ [[1,2],[3,4],[5,6]]
      expect(vals[0]).toBe(22);
      expect(vals[1]).toBe(28);
      expect(vals[2]).toBe(49);
      expect(vals[3]).toBe(64);
    });

    it('should broadcast batch dims (1,2,3) × (2,3,2) → (2,2,2)', () => {
      const a = array([1, 2, 3, 4, 5, 6], [1, 2, 3]);
      const b = array(
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        [2, 3, 2],
      );
      const c = matmul(a, b);
      expect(c.shape).toEqual([2, 2, 2]);
    });

    it('should handle 3D × 1D → 2D', () => {
      const a = array(
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        [2, 2, 3],
      );
      const b = array([1, 2, 3], [3]);
      const c = matmul(a, b);
      expect(c.shape).toEqual([2, 2]);
      const vals = items(c);
      expect(vals[0]).toBe(14);
      expect(vals[1]).toBe(32);
      expect(vals[2]).toBe(50);
      expect(vals[3]).toBe(68);
    });

    it('should handle 1D × 3D → 2D', () => {
      const a = array([1, 2, 3], [3]);
      const b = array(
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        [2, 3, 2],
      );
      const c = matmul(a, b);
      expect(c.shape).toEqual([2, 2]);
      const vals = items(c);
      expect(vals[0]).toBe(22);
      expect(vals[1]).toBe(28);
    });
  });

  describe('empty dimensions', () => {
    it('should handle (2,0) × (0,3) → (2,3) zeros', () => {
      const a = zeros([2, 0]);
      const b = zeros([0, 3]);
      const c = matmul(a, b);
      expect(c.shape).toEqual([2, 3]);
      const vals = items(c);
      for (const v of vals) {
        expect(v).toBe(0);
      }
    });

    it('should handle zero batch dims without crashing: (0,2,3) × (0,3,4) → (0,2,4)', () => {
      const a = zeros([0, 2, 3]);
      const b = zeros([0, 3, 4]);
      const c = matmul(a, b);
      expect(c.shape).toEqual([0, 2, 4]);
      expect(c.size).toBe(0);
      expect(items(c)).toEqual([]);
    });

    it('should handle broadcast with zero batch dims: (1,2,3) × (0,3,4) → (0,2,4)', () => {
      const a = zeros([1, 2, 3]);
      const b = zeros([0, 3, 4]);
      const c = matmul(a, b);
      expect(c.shape).toEqual([0, 2, 4]);
      expect(c.size).toBe(0);
      expect(items(c)).toEqual([]);
    });

    it('should handle zero rows: (0,3) × (3,2) → (0,2)', () => {
      const a = zeros([0, 3]);
      const b = zeros([3, 2]);
      const c = matmul(a, b);
      expect(c.shape).toEqual([0, 2]);
      expect(c.size).toBe(0);
      expect(items(c)).toEqual([]);
    });

    it('should handle zero columns: (2,3) × (3,0) → (2,0)', () => {
      const a = zeros([2, 3]);
      const b = zeros([3, 0]);
      const c = matmul(a, b);
      expect(c.shape).toEqual([2, 0]);
      expect(c.size).toBe(0);
      expect(items(c)).toEqual([]);
    });
  });

  describe('mixed dtypes', () => {
    it('should handle float32 × float64', () => {
      const a = array([1, 2, 3, 4], [2, 2], 'float32');
      const b = array([5, 6, 7, 8], [2, 2], 'float64');
      const c = matmul(a, b);
      expect(c.dtype).toBe('float64');
      expect(c.shape).toEqual([2, 2]);
    });
  });

  describe('integer and bool dtypes', () => {
    it('should preserve int32 dtype for int32 @ int32', () => {
      const a = array([1, 2, 3, 4], [2, 2], 'int32');
      const b = array([5, 6, 7, 8], [2, 2], 'int32');
      const c = matmul(a, b);
      expect(c.dtype).toBe('int32');
      expect(items(c)).toEqual([19, 22, 43, 50]);
    });

    it('should wrap int32 overflow like NumPy', () => {
      const a = array([50000, 50000], [1, 2], 'int32');
      const b = array([50000, 50000], [2, 1], 'int32');
      const c = matmul(a, b);
      expect(c.dtype).toBe('int32');
      expect(c.shape).toEqual([1, 1]);
      expect(c.item([0, 0])).toBe(705032704);
    });

    it('should preserve bool dtype for bool @ bool', () => {
      const a = array([1, 0, 1, 1], [2, 2], 'bool');
      const b = array([1, 1, 0, 1], [2, 2], 'bool');
      const c = matmul(a, b);
      expect(c.dtype).toBe('bool');
      expect(items(c)).toEqual([1, 1, 1, 1]);
    });
  });

  describe('matmul shape mismatch', () => {
    it('should reject incompatible inner dims', () => {
      const a = array([1, 2, 3, 4], [2, 2]);
      const b = array([1, 2, 3, 4, 5, 6], [3, 2]);
      expect(() => matmul(a, b)).toThrow();
    });
  });
});

describe('dot NaN propagation', () => {
  it('should propagate NaN in 1D × 1D dot', () => {
    const a = array([1, NaN, 3], [3]);
    const b = array([4, 5, 6], [3]);
    const c = dot(a, b);
    expect(c.item([])).toBeNaN();
  });

  it('should propagate NaN in 2D × 2D dot', () => {
    const a = array([1, NaN, 3, 4], [2, 2]);
    const b = array([5, 6, 7, 8], [2, 2]);
    const c = dot(a, b);
    const vals = items(c);
    expect(vals[0]).toBeNaN();
    expect(vals[1]).toBeNaN();
    expect(vals[2]).toBe(43);
    expect(vals[3]).toBe(50);
  });

  it('should propagate NaN in matmul', () => {
    const a = array([NaN, 1, 2, 3], [2, 2]);
    const b = array([1, 0, 0, 1], [2, 2]);
    const c = matmul(a, b);
    // NaN*0=NaN in IEEE754, so entire row 0 is NaN
    expect(items(c)[0]).toBeNaN();
    expect(items(c)[1]).toBeNaN();
    expect(items(c)[2]).toBe(2);
    expect(items(c)[3]).toBe(3);
  });
});

describe('dot empty vectors', () => {
  it('should return 0 for empty 1D × 1D dot', () => {
    const a = zeros([0]);
    const b = zeros([0]);
    const c = dot(a, b);
    expect(c.shape).toEqual([]);
    expect(c.item([])).toBe(0);
  });
});

describe('matmul with 3D C-contiguous input', () => {
  it('should compute (2,2,3) × (2,3,4) with ones', () => {
    const a = array(Array(12).fill(1), [2, 2, 3]);
    const b = array(Array(24).fill(1), [2, 3, 4]);
    const c = matmul(a, b);
    expect(c.shape).toEqual([2, 2, 4]);
    for (const v of items(c)) {
      expect(v).toBe(3);
    }
  });
});
