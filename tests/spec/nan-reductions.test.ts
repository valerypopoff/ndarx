/**
 * NaN-aware reduction tests for ndarx.
 *
 * Tests nansumAll/Axis, nanmeanAll/Axis, nanminAll/Axis, nanmaxAll/Axis.
 */

import { describe, it, expect } from 'vitest';
import { array, zeros, NdArray } from '../../js/experimental.js';

import * as np from '../../js/index.js';

describe('supported floating reductions', () => {
  it('keeps NaN positions in the pairwise sum and divides by the valid count', () => {
    for (const missing of [false, true]) {
      const pattern = [1e16, missing ? NaN : 1, -1e16, 2, 3, 4, 5, 6];
      const x = np.fromFloat64Array(Float64Array.from({ length: 256 }, (_, i) => pattern[i % 8]), [256]);
      for (const input of [x, x.getItem('::-1')]) {
        expect(np.nansum(input)).toBe(640);
        expect(np.nanmean(input)).toBe(640 / (missing ? 224 : 256));
        const source = x.reshape([1, 256]);
        const row = input === x ? source : source.getItem(':,::-1');
        expect(np.toTypedArray(np.nansum(row, { axis: 1 }))[0]).toBe(640);
        expect(np.toTypedArray(np.nanmean(row, { axis: 1 }))[0]).toBe(640 / (missing ? 224 : 256));
      }
    }
  });
  it('distinguishes signed-zero ties from first-index arg reductions', () => {
    for (const last of [-0, 0]) {
      for (const dtype of ['float64', 'float32'] as const) {
        const x = dtype === 'float32'
          ? np.fromFloat32Array(new Float32Array([-last, last]), [2])
          : np.array([-last, last]);
        expect(Object.is(np.min(x), last)).toBe(true);
        expect(Object.is(np.max(x), last)).toBe(true);
        expect(Object.is(np.nanmin(x), -0)).toBe(true);
        expect(Object.is(np.nanmax(x), +0)).toBe(true);
        if (x.dtype === 'float64') {
          expect(np.argmin(x)).toBe(0);
          expect(np.argmax(x)).toBe(0);
        }
      }
    }
  });
});

/** Helper: read all elements as flat f64 array */
function items(a: InstanceType<typeof NdArray>): number[] {
  return a.toF64Array() as unknown as number[];
}

describe('NaN-aware reductions', () => {
  describe('nansumAll', () => {
    it('should skip NaN values', () => {
      const a = array([1, NaN, 3], [3]);
      expect(a.nansumAll()).toBe(4);
    });

    it('should work with no NaN values', () => {
      const a = array([1, 2, 3], [3]);
      expect(a.nansumAll()).toBe(6);
    });

    it('should return 0 for all-NaN array', () => {
      const a = array([NaN, NaN], [2]);
      expect(a.nansumAll()).toBe(0);
    });

    it('should return 0 for empty array', () => {
      const a = zeros([0]);
      expect(a.nansumAll()).toBe(0);
    });

    it('should work on 2D array', () => {
      const a = array([1, NaN, 3, 4, NaN, 6], [2, 3]);
      expect(a.nansumAll()).toBe(14);
    });

    it('should return 0 for scalar NaN', () => {
      const a = array([NaN], []);
      expect(a.nansumAll()).toBe(0);
    });
  });

  describe('nansumAxis', () => {
    it('should skip NaN along axis', () => {
      const a = array([1, NaN, 3, NaN, 5, 6], [2, 3]);
      const r = a.nansumAxis(1);
      expect(r.shape).toEqual([2]);
      const vals = items(r);
      expect(vals[0]).toBe(4);  // 1 + 3
      expect(vals[1]).toBe(11); // 5 + 6
    });

    it('should support keepdims', () => {
      const a = array([1, NaN, 3, 4, 5, 6], [2, 3]);
      const r = a.nansumAxis(1, true);
      expect(r.shape).toEqual([2, 1]);
    });
  });

  describe('nanmeanAll', () => {
    it('should compute mean ignoring NaN', () => {
      const a = array([1, NaN, 3], [3]);
      expect(a.nanmeanAll()).toBe(2); // (1+3)/2
    });

    it('should return NaN for all-NaN array', () => {
      const a = array([NaN, NaN], [2]);
      expect(a.nanmeanAll()).toBeNaN();
    });

    it('should work with no NaN values', () => {
      const a = array([2, 4, 6], [3]);
      expect(a.nanmeanAll()).toBe(4);
    });

    it('should return NaN on empty array', () => {
      const a = zeros([0]);
      expect(a.nanmeanAll()).toBeNaN();
    });
  });

  describe('nanmeanAxis', () => {
    it('should compute mean ignoring NaN along axis', () => {
      const a = array([1, NaN, 3, 4, 5, 6], [2, 3]);
      const r = a.nanmeanAxis(1);
      expect(r.shape).toEqual([2]);
      const vals = items(r);
      expect(vals[0]).toBe(2);  // (1+3)/2
      expect(vals[1]).toBe(5);  // (4+5+6)/3
    });

    it('should return NaN for empty slices', () => {
      const a = zeros([2, 0]);
      const r = a.nanmeanAxis(1);
      const vals = items(r);
      expect(vals[0]).toBeNaN();
      expect(vals[1]).toBeNaN();
    });
  });

  describe('nanminAll', () => {
    it('should find min ignoring NaN', () => {
      const a = array([3, NaN, 1], [3]);
      expect(a.nanminAll()).toBe(1);
    });

    it('should return NaN for all-NaN array', () => {
      const a = array([NaN, NaN], [2]);
      expect(a.nanminAll()).toBeNaN();
    });

    it('should work with no NaN values', () => {
      const a = array([3, 1, 4], [3]);
      expect(a.nanminAll()).toBe(1);
    });

    it('should error on empty array', () => {
      const a = zeros([0]);
      expect(() => a.nanminAll()).toThrow();
    });
  });

  describe('nanminAxis', () => {
    it('should find min ignoring NaN along axis', () => {
      const a = array([1, NaN, 3, 4, 5, 6], [2, 3]);
      const r = a.nanminAxis(1);
      expect(r.shape).toEqual([2]);
      const vals = items(r);
      expect(vals[0]).toBe(1);
      expect(vals[1]).toBe(4);
    });

    it('should return NaN for all-NaN row', () => {
      const a = array([NaN, NaN, NaN, 4, 5, 6], [2, 3]);
      const r = a.nanminAxis(1);
      const vals = items(r);
      expect(vals[0]).toBeNaN(); // all NaN row
      expect(vals[1]).toBe(4);
    });
  });

  describe('nanmaxAll', () => {
    it('should find max ignoring NaN', () => {
      const a = array([3, NaN, 1], [3]);
      expect(a.nanmaxAll()).toBe(3);
    });

    it('should return NaN for all-NaN array', () => {
      const a = array([NaN, NaN], [2]);
      expect(a.nanmaxAll()).toBeNaN();
    });

    it('should work with no NaN values', () => {
      const a = array([3, 1, 4], [3]);
      expect(a.nanmaxAll()).toBe(4);
    });

    it('should error on empty array', () => {
      const a = zeros([0]);
      expect(() => a.nanmaxAll()).toThrow();
    });
  });

  describe('nanmaxAxis', () => {
    it('should find max ignoring NaN along axis', () => {
      const a = array([1, NaN, 3, 4, 5, 6], [2, 3]);
      const r = a.nanmaxAxis(1);
      expect(r.shape).toEqual([2]);
      const vals = items(r);
      expect(vals[0]).toBe(3);
      expect(vals[1]).toBe(6);
    });

    it('should support keepdims', () => {
      const a = array([1, NaN, 3, 4, 5, 6], [2, 3]);
      const r = a.nanmaxAxis(1, true);
      expect(r.shape).toEqual([2, 1]);
    });
  });

  describe('NaN-aware reductions on transposed arrays', () => {
    it('nansum on transposed', () => {
      const a = array([1, NaN, 3, 4], [2, 2]);
      const t = a.T; // [[1,3],[NaN,4]]
      expect(t.nansumAll()).toBe(8);
    });

    it('nanmin on transposed', () => {
      const a = array([5, NaN, 1, 3], [2, 2]);
      const t = a.T;
      expect(t.nanminAll()).toBe(1);
    });
  });

  describe('NaN-aware reductions on sliced arrays', () => {
    it('nansum on sliced array', () => {
      const a = array([1, NaN, 3, 4, NaN], [5]);
      const s = a.sliceAxis(0, 0, 3);
      expect(s.nansumAll()).toBe(4); // 1 + 3
    });
  });

  describe('NaN-aware reductions with integer dtypes', () => {
    it('nansum on int32 (no NaN possible)', () => {
      const a = array([1, 2, 3], [3], 'int32');
      expect(a.nansumAll()).toBe(6);
    });
  });

  describe('NaN-aware reductions on 0-d arrays', () => {
    it('nanmaxAll on 0-d NaN returns NaN', () => {
      const a = array([NaN], []);
      expect(a.nanmaxAll()).toBeNaN();
    });

    it('nanmeanAll on 0-d NaN returns NaN', () => {
      const a = array([NaN], []);
      expect(a.nanmeanAll()).toBeNaN();
    });

    it('nanmaxAll on 0-d non-NaN returns value', () => {
      const a = array([7], []);
      expect(a.nanmaxAll()).toBe(7);
    });

    it('nanmeanAll on 0-d non-NaN returns value', () => {
      const a = array([5], []);
      expect(a.nanmeanAll()).toBe(5);
    });

    it('nanminAll on 0-d non-NaN returns value', () => {
      const a = array([3], []);
      expect(a.nanminAll()).toBe(3);
    });
  });
});
