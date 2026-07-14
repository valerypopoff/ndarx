/**
 * Array creation tests for ndarx.
 *
 * These tests verify that zeros/ones/empty/fromFloat64Array/fromInt32Array
 * produce arrays with correct shape, dtype, strides, size, nbytes, and values.
 */

import { describe, it, expect } from 'vitest';
import { zeros, ones, empty, fromFloat64Array, fromInt32Array, NdArray } from '../../js/experimental.js';

describe('Array creation', () => {
  describe('zeros', () => {
    it('should create a 1D float64 array of zeros', () => {
      const a = zeros([5]);
      expect(a.shape).toEqual([5]);
      expect(a.ndim).toBe(1);
      expect(a.size).toBe(5);
      expect(a.nbytes).toBe(40);
      expect(a.itemSize).toBe(8);
      expect(a.dtype).toBe('float64');
      expect(a.strides).toEqual([1]);
    });

    it('should create a 2D float64 array of zeros', () => {
      const a = zeros([3, 4]);
      expect(a.shape).toEqual([3, 4]);
      expect(a.ndim).toBe(2);
      expect(a.size).toBe(12);
      expect(a.nbytes).toBe(96);
      expect(a.dtype).toBe('float64');
      expect(a.strides).toEqual([4, 1]);
    });

    it('should create a 0-d array of zeros', () => {
      const a = zeros([]);
      expect(a.shape).toEqual([]);
      expect(a.ndim).toBe(0);
      expect(a.size).toBe(1);
      expect(a.nbytes).toBe(8);
    });

    it('should create a float32 array when dtype specified', () => {
      const a = zeros([3, 4], 'float32');
      expect(a.dtype).toBe('float32');
      expect(a.itemSize).toBe(4);
      expect(a.nbytes).toBe(48); // 12 * 4
      expect(a.strides).toEqual([4, 1]);
    });

    it('should handle empty dimensions (shape with 0)', () => {
      const a = zeros([0, 4]);
      expect(a.shape).toEqual([0, 4]);
      expect(a.size).toBe(0);
      expect(a.nbytes).toBe(0);
    });

    it('should reject invalid dtype', () => {
      expect(() => zeros([3], 'garbage')).toThrow();
    });

    it('rejects hostile shape arithmetic before attempting allocation', () => {
      expect(() => zeros([0xffffffff, 0xffffffff])).toThrow(
        /shape|dimension|addressable|overflow/i,
      );
    });

    it('rejects an arithmetically valid shape above the temporary array limit', () => {
      expect(() => zeros([134217729])).toThrow(/temporary per-array limit/i);
    });
  });

  describe('ones', () => {
    it('should create a 1D float64 array of ones', () => {
      const a = ones([5]);
      expect(a.shape).toEqual([5]);
      expect(a.dtype).toBe('float64');
      expect(a.size).toBe(5);
    });

    it('should create an int32 array of ones', () => {
      const a = ones([3, 4], 'int32');
      expect(a.dtype).toBe('int32');
      expect(a.shape).toEqual([3, 4]);
      expect(a.nbytes).toBe(48); // 12 * 4
    });

    it('should handle 0-d arrays', () => {
      const a = ones([]);
      expect(a.ndim).toBe(0);
      expect(a.size).toBe(1);
    });
  });

  describe('empty', () => {
    it('should create an array with correct shape and dtype', () => {
      const a = empty([2, 3], 'float32');
      expect(a.shape).toEqual([2, 3]);
      expect(a.dtype).toBe('float32');
      expect(a.size).toBe(6);
    });
  });

  describe('fromFloat64Array', () => {
    it('rejects an overflowing shape before accepting typed-array data', () => {
      expect(() => fromFloat64Array(new Float64Array(0), [0xffffffff, 0xffffffff])).toThrow(
        /shape|dimension|addressable|overflow/i,
      );
    });

    it('should create array from Float64Array with shape', () => {
      const data = new Float64Array([1, 2, 3, 4, 5, 6]);
      const a = fromFloat64Array(data, [2, 3]);
      expect(a.shape).toEqual([2, 3]);
      expect(a.dtype).toBe('float64');
      expect(a.size).toBe(6);
      expect(a.strides).toEqual([3, 1]);
    });

    it('should reject mismatched data length and shape', () => {
      const data = new Float64Array([1, 2, 3]);
      expect(() => fromFloat64Array(data, [2, 3])).toThrow();
    });

    it('should handle 1D arrays', () => {
      const data = new Float64Array([10, 20, 30]);
      const a = fromFloat64Array(data, [3]);
      expect(a.shape).toEqual([3]);
      expect(a.size).toBe(3);
    });

    it('should own a copy independent of later Float64Array mutations', () => {
      const data = new Float64Array([1, 2, 3]);
      const a = fromFloat64Array(data, [3]);
      data[1] = 42;
      expect(a.item([1])).toBe(2);
    });

    it('should not mutate the source Float64Array through the NdArray copy', () => {
      const data = new Float64Array([5, 6, 7]);
      const a = fromFloat64Array(data, [3]);
      a.setItemScalar([2], 99);
      expect(a.item([2])).toBe(99);
      expect(data[2]).toBe(7);
    });
  });

  describe('fromInt32Array', () => {
    it('should create array from Int32Array with shape', () => {
      const data = new Int32Array([1, 2, 3, 4]);
      const a = fromInt32Array(data, [2, 2]);
      expect(a.shape).toEqual([2, 2]);
      expect(a.dtype).toBe('int32');
      expect(a.size).toBe(4);
      expect(a.nbytes).toBe(16);
    });

    it('should reject mismatched data length', () => {
      const data = new Int32Array([1, 2]);
      expect(() => fromInt32Array(data, [3, 3])).toThrow();
    });
  });

  describe('3D arrays', () => {
    it('should create a 3D float64 array of zeros', () => {
      const a = zeros([2, 3, 4]);
      expect(a.shape).toEqual([2, 3, 4]);
      expect(a.ndim).toBe(3);
      expect(a.size).toBe(24);
      expect(a.nbytes).toBe(192);
      expect(a.strides).toEqual([12, 4, 1]);
    });

    it('should create a 3D int32 array of ones', () => {
      const a = ones([2, 3, 4], 'int32');
      expect(a.shape).toEqual([2, 3, 4]);
      expect(a.dtype).toBe('int32');
      expect(a.nbytes).toBe(96); // 24 * 4
      expect(a.strides).toEqual([12, 4, 1]);
    });
  });

  describe('dtype-specific strides', () => {
    it('int8 array should have element strides matching shape', () => {
      const a = zeros([3, 4], 'int8');
      expect(a.strides).toEqual([4, 1]);
      expect(a.nbytes).toBe(12); // 12 * 1
    });

    it('int16 array should have correct nbytes', () => {
      const a = zeros([3, 4], 'int16');
      expect(a.strides).toEqual([4, 1]);
      expect(a.nbytes).toBe(24); // 12 * 2
    });

    it('uint8 array should have correct properties', () => {
      const a = zeros([5], 'uint8');
      expect(a.dtype).toBe('uint8');
      expect(a.nbytes).toBe(5);
      expect(a.strides).toEqual([1]);
    });

    it('int64 array should have correct nbytes', () => {
      const a = zeros([3], 'int64');
      expect(a.dtype).toBe('int64');
      expect(a.itemSize).toBe(8);
      expect(a.nbytes).toBe(24); // 3 * 8
    });

    it('itemSize should be consistent with nbytes / size', () => {
      const a = zeros([2, 3], 'int16');
      expect(a.itemSize).toBe(2);
      expect(a.nbytes).toBe(a.size * a.itemSize);
    });
  });

  describe('NdArray methods', () => {
    it('transpose should return a view with reversed shape', () => {
      const a = zeros([3, 4]);
      const t = a.T;
      expect(t.shape).toEqual([4, 3]);
      expect(t.isView).toBe(true);
    });

    it('transpose of 1D should be identity shape', () => {
      const a = zeros([5]);
      const t = a.T;
      expect(t.shape).toEqual([5]);
      expect(t.isView).toBe(true);
    });

    it('transpose of 0D should be 0D', () => {
      const a = zeros([]);
      const t = a.T;
      expect(t.shape).toEqual([]);
      expect(t.ndim).toBe(0);
    });

    it('transpose of 3D should reverse all axes', () => {
      const a = zeros([2, 3, 4]);
      const t = a.T;
      expect(t.shape).toEqual([4, 3, 2]);
      expect(t.isView).toBe(true);
    });

    it('reshape should return array with new shape', () => {
      const a = zeros([3, 4]);
      const r = a.reshape([12]);
      expect(r.shape).toEqual([12]);
      expect(r.size).toBe(12);
    });

    it('reshape should reject incompatible shapes', () => {
      const a = zeros([3, 4]);
      expect(() => a.reshape([5])).toThrow();
    });

    it('reshape 2D to 3D', () => {
      const a = zeros([2, 6]);
      const r = a.reshape([2, 3, 2]);
      expect(r.shape).toEqual([2, 3, 2]);
      expect(r.size).toBe(12);
    });

    it('reshape scalar to 1D', () => {
      const a = zeros([]);
      const r = a.reshape([1]);
      expect(r.shape).toEqual([1]);
      expect(r.size).toBe(1);
    });

    it('reshape 1D to scalar', () => {
      const a = zeros([1]);
      const r = a.reshape([]);
      expect(r.shape).toEqual([]);
      expect(r.ndim).toBe(0);
      expect(r.size).toBe(1);
    });

    it('reshape with -1 should infer dimension', () => {
      const a = zeros([3, 4]);
      const r = a.reshape([-1]);
      expect(r.shape).toEqual([12]);
      expect(r.size).toBe(12);
    });

    it('reshape with -1 in multi-dim', () => {
      const a = zeros([3, 4]);
      const r = a.reshape([6, -1]);
      expect(r.shape).toEqual([6, 2]);
    });

    it('reshape with -1 in 3D', () => {
      const a = zeros([2, 6]);
      const r = a.reshape([2, -1, 3]);
      expect(r.shape).toEqual([2, 2, 3]);
    });

    it('reshape with multiple -1 should fail', () => {
      const a = zeros([12]);
      expect(() => a.reshape([-1, -1])).toThrow();
    });

    it('reshape with -1 indivisible should fail', () => {
      const a = zeros([12]);
      expect(() => a.reshape([5, -1])).toThrow();
    });

    it('reshape with -2 should fail', () => {
      const a = zeros([12]);
      expect(() => a.reshape([-2, 3])).toThrow();
    });

    it('copy should create an independent non-view array', () => {
      const a = zeros([3, 4]);
      const c = a.copy();
      expect(c.shape).toEqual([3, 4]);
      expect(c.dtype).toBe('float64');
      expect(c.isView).toBe(false);
      expect(c.size).toBe(12);
    });

    it('copy of transpose should produce owned C-contiguous array', () => {
      const a = zeros([3, 4]);
      const t = a.T;
      expect(t.isView).toBe(true);
      const c = t.copy();
      expect(c.shape).toEqual([4, 3]);
      expect(c.isView).toBe(false);
    });

    it('toString should produce a NumPy-style repr', () => {
      const a = zeros([3, 4]);
      const str = a.toString();
      expect(str).toContain('array(');
      expect(str).toContain('[');
      // float64 is the default, so no dtype suffix
    });

    it('toString should include dtype for int32', () => {
      const a = zeros([2], 'int32');
      const str = a.toString();
      expect(str).toContain('array(');
      expect(str).toContain("dtype='int32'");
    });

    it('shapeStr should format shape', () => {
      const a = zeros([3, 4]);
      expect(a.shapeStr()).toBe('(3, 4)');
    });

    it('shapeStr should have trailing comma for 1-d', () => {
      const a = zeros([5]);
      expect(a.shapeStr()).toBe('(5,)');
    });

    it('shapeStr for 0-d should be "()"', () => {
      const a = zeros([]);
      expect(a.shapeStr()).toBe('()');
    });

    it('shapeStr for 3-d', () => {
      const a = zeros([2, 3, 4]);
      expect(a.shapeStr()).toBe('(2, 3, 4)');
    });
  });

  describe('zero-size arrays', () => {
    it('zeros with zero-size dim should have size 0', () => {
      const a = zeros([0, 4]);
      expect(a.shape).toEqual([0, 4]);
      expect(a.size).toBe(0);
      expect(a.nbytes).toBe(0);
    });

    it('ones with zero-size dim', () => {
      const a = ones([0, 3]);
      expect(a.size).toBe(0);
      expect(a.nbytes).toBe(0);
    });

    it('empty with zero-size dim', () => {
      const a = empty([3, 0]);
      expect(a.size).toBe(0);
    });
  });

  describe('fromFloat64Array edge cases', () => {
    it('should handle scalar-like (1-element) array', () => {
      const data = new Float64Array([42.0]);
      const a = fromFloat64Array(data, [1]);
      expect(a.shape).toEqual([1]);
      expect(a.size).toBe(1);
      expect(a.dtype).toBe('float64');
    });

    it('should handle 3D shape', () => {
      const data = new Float64Array(24);
      const a = fromFloat64Array(data, [2, 3, 4]);
      expect(a.shape).toEqual([2, 3, 4]);
      expect(a.size).toBe(24);
      expect(a.strides).toEqual([12, 4, 1]);
    });
  });

  describe('fromInt32Array edge cases', () => {
    it('should handle 1-element array', () => {
      const data = new Int32Array([99]);
      const a = fromInt32Array(data, [1]);
      expect(a.shape).toEqual([1]);
      expect(a.dtype).toBe('int32');
    });

    it('should handle 3D shape', () => {
      const data = new Int32Array(12);
      const a = fromInt32Array(data, [2, 3, 2]);
      expect(a.shape).toEqual([2, 3, 2]);
      expect(a.size).toBe(12);
    });
  });

  describe('all supported dtypes via zeros', () => {
    const dtypeList: string[] = [
      'bool', 'int8', 'int16', 'int32', 'int64',
      'uint8', 'uint16', 'uint32', 'uint64',
      'float16', 'float32', 'float64',
      'complex64', 'complex128',
    ];

    for (const dt of dtypeList) {
      it(`should create zeros with dtype=${dt}`, () => {
        const a = zeros([3], dt);
        expect(a.dtype).toBe(dt);
        expect(a.size).toBe(3);
      });
    }
  });
});
