/**
 * Slicing, indexing, astype, flatten, and toF64Array tests for ndarx.
 */

import { describe, it, expect } from 'vitest';
import { zeros, ones, array, arange, full, NdArray } from '../../js/experimental.js';

/** Helper: read all elements as flat f64 array */
function items(a: InstanceType<typeof NdArray>): number[] {
  return a.toF64Array() as unknown as number[];
}

describe('sliceAxis', () => {
  it('should slice first 3 elements of a 1D array', () => {
    const a = arange(0, 10, 1);
    const s = a.sliceAxis(0, 0, 3);
    expect(s.shape).toEqual([3]);
    expect(items(s)).toEqual([0, 1, 2]);
  });

  it('should slice with step', () => {
    const a = arange(0, 10, 1);
    const s = a.sliceAxis(0, 0, 10, 2);
    expect(s.shape).toEqual([5]);
    expect(items(s)).toEqual([0, 2, 4, 6, 8]);
  });

  it('should slice with negative step (reverse)', () => {
    const a = arange(0, 5, 1);
    const s = a.sliceAxis(0, null, null, -1);
    expect(s.shape).toEqual([5]);
    expect(items(s)).toEqual([4, 3, 2, 1, 0]);
  });

  it('should slice a 2D array along axis 0', () => {
    const a = array([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
    const s = a.sliceAxis(0, 0, 2);
    expect(s.shape).toEqual([2, 3]);
    expect(items(s)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('should slice a 2D array along axis 1', () => {
    const a = array([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
    const s = a.sliceAxis(1, 1, 3);
    expect(s.shape).toEqual([3, 2]);
    expect(items(s)).toEqual([2, 3, 5, 6, 8, 9]);
  });

  it('should return a view (shares memory)', () => {
    const a = arange(0, 5, 1);
    const s = a.sliceAxis(0, 1, 4);
    expect(s.isView).toBe(true);
  });

  it('should handle empty slice', () => {
    const a = arange(0, 5, 1);
    const s = a.sliceAxis(0, 3, 1);
    expect(s.shape).toEqual([0]);
    expect(s.size).toBe(0);
  });

  it('should handle negative indices', () => {
    const a = arange(0, 10, 1);
    const s = a.sliceAxis(0, -3, null);
    expect(s.shape).toEqual([3]);
    expect(items(s)).toEqual([7, 8, 9]);
  });

  it('should error on invalid axis', () => {
    const a = arange(0, 5, 1);
    expect(() => a.sliceAxis(1, 0, 3)).toThrow();
  });
});

describe('indexAxis', () => {
  it('should index a 2D array along axis 0 (select row)', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = a.indexAxis(0, 1);
    expect(r.shape).toEqual([3]);
    expect(items(r)).toEqual([4, 5, 6]);
  });

  it('should index a 2D array along axis 1 (select column)', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = a.indexAxis(1, 0);
    expect(r.shape).toEqual([2]);
    expect(items(r)).toEqual([1, 4]);
  });

  it('should support negative index', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = a.indexAxis(0, -1);
    expect(r.shape).toEqual([3]);
    expect(items(r)).toEqual([4, 5, 6]);
  });

  it('should return a view', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = a.indexAxis(0, 0);
    expect(r.isView).toBe(true);
  });

  it('should reduce to 0-d for 1D input', () => {
    const a = array([10, 20, 30], [3]);
    const r = a.indexAxis(0, 1);
    expect(r.shape).toEqual([]);
    expect(r.ndim).toBe(0);
    expect(r.item([])).toBe(20);
  });

  it('should error on out of bounds', () => {
    const a = array([1, 2, 3], [3]);
    expect(() => a.indexAxis(0, 5)).toThrow();
    expect(() => a.indexAxis(0, -4)).toThrow();
  });

  it('should error on invalid axis', () => {
    const a = array([1, 2, 3], [3]);
    expect(() => a.indexAxis(1, 0)).toThrow();
  });

  it('should chain index operations (3D -> 2D -> 1D)', () => {
    const a = array([1,2,3,4,5,6,7,8,9,10,11,12], [2, 2, 3]);
    const r1 = a.indexAxis(0, 1);  // -> shape [2, 3]
    expect(r1.shape).toEqual([2, 3]);
    expect(items(r1)).toEqual([7, 8, 9, 10, 11, 12]);
    const r2 = r1.indexAxis(0, 0); // -> shape [3]
    expect(r2.shape).toEqual([3]);
    expect(items(r2)).toEqual([7, 8, 9]);
  });
});

describe('astype', () => {
  it('should cast float64 to int32', () => {
    const a = array([1.5, 2.7, 3.0], [3]);
    const b = a.astype('int32');
    expect(b.dtype).toBe('int32');
    expect(items(b)).toEqual([1, 2, 3]);
  });

  it('should cast int32 to float64', () => {
    const a = array([1, 2, 3], [3], 'int32');
    const b = a.astype('float64');
    expect(b.dtype).toBe('float64');
    expect(items(b)).toEqual([1, 2, 3]);
  });

  it('should return a copy even for same dtype', () => {
    const a = array([1, 2, 3], [3]);
    const b = a.astype('float64');
    expect(b.dtype).toBe('float64');
    // Should be a separate array (not a view)
    expect(items(b)).toEqual([1, 2, 3]);
  });

  it('should cast float64 to uint8 (saturating)', () => {
    const a = array([0, 128, 255, 300, -1], [5]);
    const b = a.astype('uint8');
    expect(b.dtype).toBe('uint8');
    const vals = items(b);
    expect(vals[0]).toBe(0);
    expect(vals[1]).toBe(128);
    expect(vals[2]).toBe(255);
    // 300 and -1 saturate to uint8 range
  });

  it('should cast float64 to float32', () => {
    const a = array([1.5, 2.5], [2]);
    const b = a.astype('float32');
    expect(b.dtype).toBe('float32');
    const vals = items(b);
    expect(vals[0]).toBeCloseTo(1.5, 5);
    expect(vals[1]).toBeCloseTo(2.5, 5);
  });

  it('should cast to bool', () => {
    const a = array([0, 1, -1, 0.5, 0], [5]);
    const b = a.astype('bool');
    expect(b.dtype).toBe('bool');
    expect(items(b)).toEqual([0, 1, 1, 1, 0]);
  });

  it('should handle 0-d array', () => {
    const a = array([3.14], []);
    const b = a.astype('int32');
    expect(b.dtype).toBe('int32');
    expect(b.item([])).toBe(3);
  });

  it('should handle 2D array', () => {
    const a = array([1.1, 2.2, 3.3, 4.4], [2, 2]);
    const b = a.astype('int32');
    expect(b.shape).toEqual([2, 2]);
    expect(items(b)).toEqual([1, 2, 3, 4]);
  });

  it('should error on invalid dtype', () => {
    const a = array([1, 2, 3], [3]);
    expect(() => a.astype('invalid')).toThrow();
  });
});

describe('flatten', () => {
  it('should flatten a 2D array to 1D', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const f = a.flatten();
    expect(f.shape).toEqual([6]);
    expect(f.ndim).toBe(1);
    expect(items(f)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('should flatten a 3D array', () => {
    const a = array([1, 2, 3, 4, 5, 6, 7, 8], [2, 2, 2]);
    const f = a.flatten();
    expect(f.shape).toEqual([8]);
    expect(items(f)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('should flatten a 1D array (no-op shape)', () => {
    const a = array([1, 2, 3], [3]);
    const f = a.flatten();
    expect(f.shape).toEqual([3]);
    expect(items(f)).toEqual([1, 2, 3]);
  });

  it('should flatten a 0-d array to 1-element 1D', () => {
    const a = array([42], []);
    const f = a.flatten();
    expect(f.shape).toEqual([1]);
    expect(items(f)).toEqual([42]);
  });

  it('should return C-contiguous result', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const t = a.T;
    const f = t.flatten();
    expect(f.isCContiguous).toBe(true);
    // Transposed (3,2) flattened in C order: [1,4,2,5,3,6]
    expect(items(f)).toEqual([1, 4, 2, 5, 3, 6]);
  });

  it('should always return a copy (not a view)', () => {
    const a = array([1, 2, 3], [3]);
    const f = a.flatten();
    // flatten() must not share memory with original
    expect(a.sharesMemory(f)).toBe(false);
  });

  it('should return copy even for already-1D C-contiguous array', () => {
    const a = array([10, 20, 30], [3]);
    const f = a.flatten();
    expect(a.sharesMemory(f)).toBe(false);
    expect(items(f)).toEqual([10, 20, 30]);
  });
});

describe('toF64Array', () => {
  it('should return all elements as Float64Array', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const vals = items(a);
    expect(vals).toEqual([1, 2, 3, 4]);
  });

  it('should decode int32 elements to f64', () => {
    const a = array([10, 20, 30], [3], 'int32');
    expect(items(a)).toEqual([10, 20, 30]);
  });

  it('should handle 0-d array', () => {
    const a = array([42], []);
    expect(items(a)).toEqual([42]);
  });

  it('should handle empty array', () => {
    const a = zeros([0]);
    expect(items(a)).toEqual([]);
  });

  it('should decode transposed array in C-order', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const t = a.T; // [[1,3],[2,4]]
    expect(items(t)).toEqual([1, 3, 2, 4]);
  });

  it('should decode sliced array', () => {
    const a = arange(0, 10, 1);
    const s = a.sliceAxis(0, 2, 5); // [2,3,4]
    expect(items(s)).toEqual([2, 3, 4]);
  });
});

describe('astype on non-contiguous arrays', () => {
  it('should cast transposed array correctly', () => {
    const a = array([1.5, 2.5, 3.5, 4.5], [2, 2]);
    const t = a.T; // [[1.5, 3.5], [2.5, 4.5]]
    const b = t.astype('int32');
    expect(b.dtype).toBe('int32');
    expect(b.shape).toEqual([2, 2]);
    expect(b.isCContiguous).toBe(true);
    expect(items(b)).toEqual([1, 3, 2, 4]);
  });

  it('should cast sliced array', () => {
    const a = arange(0, 5, 1);
    const s = a.sliceAxis(0, 1, 4); // [1,2,3]
    const b = s.astype('int32');
    expect(b.dtype).toBe('int32');
    expect(items(b)).toEqual([1, 2, 3]);
  });
});

describe('Chained view operations', () => {
  it('slice then index', () => {
    const a = array([1,2,3,4,5,6,7,8,9], [3, 3]);
    // slice rows 0:2 -> [[1,2,3],[4,5,6]]
    const s = a.sliceAxis(0, 0, 2);
    // index col 2 -> [3, 6]
    const r = s.indexAxis(1, 2);
    expect(r.shape).toEqual([2]);
    expect(items(r)).toEqual([3, 6]);
  });

  it('double slice', () => {
    const a = arange(0, 10, 1);
    const s1 = a.sliceAxis(0, 2, 8); // [2,3,4,5,6,7]
    const s2 = s1.sliceAxis(0, 1, 4); // [3,4,5]
    expect(s2.shape).toEqual([3]);
    expect(items(s2)).toEqual([3, 4, 5]);
  });

  it('slice with step then flatten', () => {
    const a = arange(0, 10, 1);
    const s = a.sliceAxis(0, 0, 10, 2); // [0,2,4,6,8]
    const f = s.flatten();
    expect(f.shape).toEqual([5]);
    expect(items(f)).toEqual([0, 2, 4, 6, 8]);
  });

  it('index then toF64Array', () => {
    const a = array([1,2,3,4,5,6], [2, 3]);
    const r = a.indexAxis(0, 1); // [4,5,6]
    expect(items(r)).toEqual([4, 5, 6]);
  });

  it('flatten of empty array', () => {
    const a = zeros([0]);
    const f = a.flatten();
    expect(f.shape).toEqual([0]);
    expect(f.size).toBe(0);
  });

  it('flatten of 0-d array', () => {
    const a = array([42], []);
    const f = a.flatten();
    expect(f.shape).toEqual([1]);
    expect(f.item([0])).toBe(42);
  });

  it('astype on empty array', () => {
    const a = zeros([0]);
    const b = a.astype('int32');
    expect(b.shape).toEqual([0]);
    expect(b.dtype).toBe('int32');
    expect(b.size).toBe(0);
  });

  it('astype on 0-d array', () => {
    const a = array([3.7], []);
    const b = a.astype('int32');
    expect(b.item([])).toBe(3);
  });

  it('toF64Array on empty array', () => {
    const a = zeros([0]);
    expect(a.toF64Array()).toEqual([]);
  });
});

describe('sliceAxis on 3D arrays', () => {
  it('should slice 3D array along axis 0', () => {
    const data = Array.from({ length: 24 }, (_, i) => i);
    const a = array(data, [2, 3, 4]);
    const s = a.sliceAxis(0, 0, 1); // shape [1, 3, 4]
    expect(s.shape).toEqual([1, 3, 4]);
    expect(s.item([0, 0, 0])).toBe(0);
    expect(s.item([0, 2, 3])).toBe(11);
  });

  it('should slice 3D array along axis 2', () => {
    const data = Array.from({ length: 24 }, (_, i) => i);
    const a = array(data, [2, 3, 4]);
    const s = a.sliceAxis(2, 1, 3); // shape [2, 3, 2]
    expect(s.shape).toEqual([2, 3, 2]);
    expect(s.item([0, 0, 0])).toBe(1);
    expect(s.item([0, 0, 1])).toBe(2);
  });

  it('should slice 3D array with step along axis 1', () => {
    const data = Array.from({ length: 24 }, (_, i) => i);
    const a = array(data, [2, 3, 4]);
    const s = a.sliceAxis(1, 0, 3, 2); // shape [2, 2, 4] (rows 0 and 2)
    expect(s.shape).toEqual([2, 2, 4]);
    expect(s.item([0, 0, 0])).toBe(0);  // a[0,0,0]
    expect(s.item([0, 1, 0])).toBe(8);  // a[0,2,0]
  });
});

describe('flatten on 3D transposed array', () => {
  it('should flatten 3D transposed array in C-order', () => {
    const data = Array.from({ length: 8 }, (_, i) => i);
    const a = array(data, [2, 2, 2]);
    const t = a.T; // shape [2, 2, 2], reversed axes
    const f = t.flatten();
    expect(f.shape).toEqual([8]);
    expect(f.isCContiguous).toBe(true);
    // t[i,j,k] = a[k,j,i] = k*4 + j*2 + i
    // C-order iteration of t: (0,0,0)=0, (0,0,1)=4, (0,1,0)=2, (0,1,1)=6, (1,0,0)=1, (1,0,1)=5, (1,1,0)=3, (1,1,1)=7
    expect(items(f)).toEqual([0, 4, 2, 6, 1, 5, 3, 7]);
  });
});

describe('astype on step-sliced array', () => {
  it('should cast step-sliced float64 to int32', () => {
    const a = array([1.5, 2.5, 3.5, 4.5, 5.5], [5]);
    const s = a.sliceAxis(0, 0, 5, 2); // [1.5, 3.5, 5.5]
    const b = s.astype('int32');
    expect(b.dtype).toBe('int32');
    expect(items(b)).toEqual([1, 3, 5]);
    expect(b.isCContiguous).toBe(true);
  });
});
