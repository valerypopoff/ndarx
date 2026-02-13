/**
 * Data value verification tests for ndarx.
 *
 * These tests use the item() method to verify that array creation functions
 * actually produce correct element values, not just correct metadata.
 */

import { describe, it, expect } from 'vitest';
import { zeros, ones, empty, full, fromFloat64Array, fromInt32Array, array, arange, linspace } from '../../index.js';

describe('zeros values', () => {
  it('float64 zeros should contain 0.0', () => {
    const a = zeros([3, 4]);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 4; j++) {
        expect(a.item([i, j])).toBe(0);
      }
    }
  });

  it('int32 zeros should contain 0', () => {
    const a = zeros([5], 'int32');
    for (let i = 0; i < 5; i++) {
      expect(a.item([i])).toBe(0);
    }
  });

  it('float32 zeros should contain 0.0', () => {
    const a = zeros([2, 3], 'float32');
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 3; j++) {
        expect(a.item([i, j])).toBe(0);
      }
    }
  });

  it('bool zeros should contain 0', () => {
    const a = zeros([3], 'bool');
    for (let i = 0; i < 3; i++) {
      expect(a.item([i])).toBe(0);
    }
  });

  it('0-d zeros should contain 0', () => {
    const a = zeros([]);
    expect(a.item([])).toBe(0);
  });
});

describe('ones values', () => {
  it('float64 ones should contain 1.0', () => {
    const a = ones([3, 4]);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 4; j++) {
        expect(a.item([i, j])).toBe(1);
      }
    }
  });

  it('int32 ones should contain 1', () => {
    const a = ones([5], 'int32');
    for (let i = 0; i < 5; i++) {
      expect(a.item([i])).toBe(1);
    }
  });

  it('float32 ones should contain 1.0', () => {
    const a = ones([4], 'float32');
    for (let i = 0; i < 4; i++) {
      expect(a.item([i])).toBe(1);
    }
  });

  it('int8 ones should contain 1', () => {
    const a = ones([3], 'int8');
    for (let i = 0; i < 3; i++) {
      expect(a.item([i])).toBe(1);
    }
  });

  it('uint8 ones should contain 1', () => {
    const a = ones([3], 'uint8');
    for (let i = 0; i < 3; i++) {
      expect(a.item([i])).toBe(1);
    }
  });

  it('int64 ones should contain 1', () => {
    const a = ones([2], 'int64');
    for (let i = 0; i < 2; i++) {
      expect(a.item([i])).toBe(1);
    }
  });

  it('bool ones should contain 1', () => {
    const a = ones([3], 'bool');
    for (let i = 0; i < 3; i++) {
      expect(a.item([i])).toBe(1);
    }
  });

  it('0-d ones should contain 1', () => {
    const a = ones([]);
    expect(a.item([])).toBe(1);
  });
});

describe('fromFloat64Array values', () => {
  it('should preserve specific values in 1D', () => {
    const data = new Float64Array([10.5, 20.25, 30.75]);
    const a = fromFloat64Array(data, [3]);
    expect(a.item([0])).toBe(10.5);
    expect(a.item([1])).toBe(20.25);
    expect(a.item([2])).toBe(30.75);
  });

  it('should preserve values in 2D with correct indexing', () => {
    const data = new Float64Array([1, 2, 3, 4, 5, 6]);
    const a = fromFloat64Array(data, [2, 3]);
    // Row 0: 1, 2, 3
    expect(a.item([0, 0])).toBe(1);
    expect(a.item([0, 1])).toBe(2);
    expect(a.item([0, 2])).toBe(3);
    // Row 1: 4, 5, 6
    expect(a.item([1, 0])).toBe(4);
    expect(a.item([1, 1])).toBe(5);
    expect(a.item([1, 2])).toBe(6);
  });

  it('should preserve values in 3D', () => {
    // 2x2x2 array with values 0-7
    const data = new Float64Array([0, 1, 2, 3, 4, 5, 6, 7]);
    const a = fromFloat64Array(data, [2, 2, 2]);
    expect(a.item([0, 0, 0])).toBe(0);
    expect(a.item([0, 0, 1])).toBe(1);
    expect(a.item([0, 1, 0])).toBe(2);
    expect(a.item([0, 1, 1])).toBe(3);
    expect(a.item([1, 0, 0])).toBe(4);
    expect(a.item([1, 0, 1])).toBe(5);
    expect(a.item([1, 1, 0])).toBe(6);
    expect(a.item([1, 1, 1])).toBe(7);
  });

  it('should handle negative values and special floats', () => {
    const data = new Float64Array([-1.5, 0, 1e-10, 1e10]);
    const a = fromFloat64Array(data, [4]);
    expect(a.item([0])).toBe(-1.5);
    expect(a.item([1])).toBe(0);
    expect(a.item([2])).toBe(1e-10);
    expect(a.item([3])).toBe(1e10);
  });
});

describe('fromInt32Array values', () => {
  it('should preserve specific values', () => {
    const data = new Int32Array([10, -20, 30, -40]);
    const a = fromInt32Array(data, [2, 2]);
    expect(a.item([0, 0])).toBe(10);
    expect(a.item([0, 1])).toBe(-20);
    expect(a.item([1, 0])).toBe(30);
    expect(a.item([1, 1])).toBe(-40);
  });

  it('should handle large values', () => {
    const data = new Int32Array([2147483647, -2147483648, 0]);
    const a = fromInt32Array(data, [3]);
    expect(a.item([0])).toBe(2147483647);
    expect(a.item([1])).toBe(-2147483648);
    expect(a.item([2])).toBe(0);
  });
});

describe('copy preserves values', () => {
  it('copy of float64 array preserves all values', () => {
    const data = new Float64Array([1, 2, 3, 4, 5, 6]);
    const a = fromFloat64Array(data, [2, 3]);
    const c = a.copy();

    expect(c.isView).toBe(false);
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 3; j++) {
        expect(c.item([i, j])).toBe(a.item([i, j]));
      }
    }
  });

  it('copy of transpose preserves transposed values', () => {
    const data = new Float64Array([1, 2, 3, 4, 5, 6]);
    const a = fromFloat64Array(data, [2, 3]);
    const t = a.T;
    const c = t.copy();

    expect(c.shape).toEqual([3, 2]);
    expect(c.isView).toBe(false);

    // c[i,j] should equal a[j,i]
    expect(c.item([0, 0])).toBe(1); // a[0,0]
    expect(c.item([0, 1])).toBe(4); // a[1,0]
    expect(c.item([1, 0])).toBe(2); // a[0,1]
    expect(c.item([1, 1])).toBe(5); // a[1,1]
    expect(c.item([2, 0])).toBe(3); // a[0,2]
    expect(c.item([2, 1])).toBe(6); // a[1,2]
  });
});

describe('transpose values', () => {
  it('transpose reverses element access order', () => {
    const data = new Float64Array([1, 2, 3, 4, 5, 6]);
    const a = fromFloat64Array(data, [2, 3]);
    const t = a.T;

    // t[i,j] = a[j,i]
    expect(t.item([0, 0])).toBe(1); // a[0,0]
    expect(t.item([1, 0])).toBe(2); // a[0,1]
    expect(t.item([2, 0])).toBe(3); // a[0,2]
    expect(t.item([0, 1])).toBe(4); // a[1,0]
    expect(t.item([1, 1])).toBe(5); // a[1,1]
    expect(t.item([2, 1])).toBe(6); // a[1,2]
  });

  it('double transpose returns original values', () => {
    const data = new Float64Array([10, 20, 30, 40, 50, 60]);
    const a = fromFloat64Array(data, [2, 3]);
    const tt = a.T.T;

    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 3; j++) {
        expect(tt.item([i, j])).toBe(a.item([i, j]));
      }
    }
  });
});

describe('reshape values', () => {
  it('reshape preserves element order', () => {
    const data = new Float64Array([1, 2, 3, 4, 5, 6]);
    const a = fromFloat64Array(data, [2, 3]);
    const r = a.reshape([6]);

    for (let i = 0; i < 6; i++) {
      expect(r.item([i])).toBe(i + 1);
    }
  });

  it('reshape 1D to 2D preserves values in C order', () => {
    const data = new Float64Array([1, 2, 3, 4, 5, 6]);
    const a = fromFloat64Array(data, [6]);
    const r = a.reshape([2, 3]);

    expect(r.item([0, 0])).toBe(1);
    expect(r.item([0, 1])).toBe(2);
    expect(r.item([0, 2])).toBe(3);
    expect(r.item([1, 0])).toBe(4);
    expect(r.item([1, 1])).toBe(5);
    expect(r.item([1, 2])).toBe(6);
  });

  it('reshape with -1 inferred dim preserves values', () => {
    const data = new Float64Array([1, 2, 3, 4, 5, 6]);
    const a = fromFloat64Array(data, [6]);
    const r = a.reshape([3, -1]);

    expect(r.shape).toEqual([3, 2]);
    expect(r.item([0, 0])).toBe(1);
    expect(r.item([0, 1])).toBe(2);
    expect(r.item([1, 0])).toBe(3);
    expect(r.item([1, 1])).toBe(4);
    expect(r.item([2, 0])).toBe(5);
    expect(r.item([2, 1])).toBe(6);
  });
});

describe('ones with all dtypes values', () => {
  const dtypeList: string[] = [
    'bool', 'int8', 'int16', 'int32', 'int64',
    'uint8', 'uint16', 'uint32', 'uint64',
    'float16', 'float32', 'float64',
    'complex64', 'complex128',
  ];

  for (const dt of dtypeList) {
    it(`ones with dtype=${dt} should contain 1`, () => {
      const a = ones([3], dt);
      expect(a.dtype).toBe(dt);
      expect(a.size).toBe(3);
      // item() returns real part for complex, which is 1.0
      for (let i = 0; i < 3; i++) {
        expect(a.item([i])).toBe(1);
      }
    });
  }
});

describe('zeros with all dtypes values', () => {
  const dtypeList: string[] = [
    'bool', 'int8', 'int16', 'int32', 'int64',
    'uint8', 'uint16', 'uint32', 'uint64',
    'float16', 'float32', 'float64',
    'complex64', 'complex128',
  ];

  for (const dt of dtypeList) {
    it(`zeros with dtype=${dt} should contain 0`, () => {
      const a = zeros([3], dt);
      for (let i = 0; i < 3; i++) {
        expect(a.item([i])).toBe(0);
      }
    });
  }
});

describe('view/copy memory relationship (Phase 1 item 12)', () => {
  it('transpose shares memory with original', () => {
    const a = zeros([3, 4]);
    const t = a.T;
    expect(t.sharesMemory(a)).toBe(true);
    expect(a.sharesMemory(t)).toBe(true);
  });

  it('reshape shares memory with original', () => {
    const a = zeros([3, 4]);
    const r = a.reshape([12]);
    expect(r.sharesMemory(a)).toBe(true);
  });

  it('copy does NOT share memory with original', () => {
    const a = zeros([3, 4]);
    const c = a.copy();
    expect(c.sharesMemory(a)).toBe(false);
  });

  it('copy of transpose does NOT share memory', () => {
    const a = zeros([3, 4]);
    const c = a.T.copy();
    expect(c.sharesMemory(a)).toBe(false);
  });

  it('bufferPtr matches for views, differs for copies', () => {
    const a = zeros([3, 4]);
    const t = a.T;
    const c = a.copy();
    expect(t.bufferPtr()).toBe(a.bufferPtr());
    expect(c.bufferPtr()).not.toBe(a.bufferPtr());
  });

  it('independent arrays do not share memory', () => {
    const a = zeros([3, 4]);
    const b = zeros([3, 4]);
    expect(a.sharesMemory(b)).toBe(false);
  });

  it('mayShareMemory is true for views and false for independent arrays', () => {
    const a = zeros([3, 4]);
    const t = a.T;
    const b = zeros([3, 4]);
    expect(t.mayShareMemory(a)).toBe(true);
    expect(a.mayShareMemory(b)).toBe(false);
  });

  it('mayShareMemory can be false for disjoint views of same backing buffer', () => {
    const a = arange(10);
    const left = a.getItem('0:5');
    const right = a.getItem('5:10');
    expect(left.sharesMemory(right)).toBe(true);
    expect(left.mayShareMemory(right)).toBe(false);
  });

  it('mayShareMemory is false for empty views', () => {
    const a = arange(10);
    const e1 = a.getItem('0:0');
    const e2 = a.getItem('5:5');
    expect(e1.sharesMemory(e2)).toBe(true);
    expect(e1.mayShareMemory(e2)).toBe(false);
  });
});

describe('contiguity flags', () => {
  it('2D C-contiguous array', () => {
    const a = zeros([3, 4]);
    expect(a.isCContiguous).toBe(true);
    expect(a.isFContiguous).toBe(false);
  });

  it('1D array is both C and F contiguous', () => {
    const a = zeros([5]);
    expect(a.isCContiguous).toBe(true);
    expect(a.isFContiguous).toBe(true);
  });

  it('0-d array is both C and F contiguous', () => {
    const a = zeros([]);
    expect(a.isCContiguous).toBe(true);
    expect(a.isFContiguous).toBe(true);
  });

  it('transpose of 2D is F-contiguous, not C', () => {
    const a = zeros([3, 4]);
    const t = a.T;
    expect(t.isCContiguous).toBe(false);
    expect(t.isFContiguous).toBe(true);
  });

  it('transpose of 1D remains both contiguous', () => {
    const a = zeros([5]);
    const t = a.T;
    expect(t.isCContiguous).toBe(true);
    expect(t.isFContiguous).toBe(true);
  });
});

describe('float16 item() round-trip', () => {
  it('ones float16 should read back as 1', () => {
    const a = ones([3], 'float16');
    for (let i = 0; i < 3; i++) {
      expect(a.item([i])).toBe(1);
    }
  });

  it('zeros float16 should read back as 0', () => {
    const a = zeros([3], 'float16');
    for (let i = 0; i < 3; i++) {
      expect(a.item([i])).toBe(0);
    }
  });

  it('full float16 with small value', () => {
    const a = full([2], 0.5, 'float16');
    expect(a.item([0])).toBeCloseTo(0.5, 3);
    expect(a.item([1])).toBeCloseTo(0.5, 3);
  });
});

describe('fromFloat64Array 0-d edge case', () => {
  it('should create a 0-d scalar from single-element Float64Array', () => {
    const data = new Float64Array([42.0]);
    const a = fromFloat64Array(data, []);
    expect(a.ndim).toBe(0);
    expect(a.size).toBe(1);
    expect(a.item([])).toBe(42);
  });
});

describe('fromInt32Array 0-d edge case', () => {
  it('should create a 0-d scalar from single-element Int32Array', () => {
    const data = new Int32Array([99]);
    const a = fromInt32Array(data, []);
    expect(a.ndim).toBe(0);
    expect(a.size).toBe(1);
    expect(a.item([])).toBe(99);
  });
});

describe('full with complex dtypes', () => {
  it('full complex64 should have real part equal to fill value', () => {
    const a = full([2], 5.0, 'complex64');
    expect(a.dtype).toBe('complex64');
    expect(a.nbytes).toBe(16); // 2 * 8
    // item() returns real part
    expect(a.item([0])).toBe(5);
    expect(a.item([1])).toBe(5);
  });

  it('full complex128 should have real part equal to fill value', () => {
    const a = full([2], 3.14, 'complex128');
    expect(a.dtype).toBe('complex128');
    expect(a.nbytes).toBe(32); // 2 * 16
    expect(a.item([0])).toBeCloseTo(3.14, 10);
    expect(a.item([1])).toBeCloseTo(3.14, 10);
  });
});

describe('arange with non-default dtypes', () => {
  it('arange float32', () => {
    const a = arange(0, 3, 1, 'float32');
    expect(a.dtype).toBe('float32');
    expect(a.size).toBe(3);
    expect(a.item([0])).toBeCloseTo(0, 5);
    expect(a.item([2])).toBeCloseTo(2, 5);
  });

  it('arange uint8', () => {
    const a = arange(0, 5, 1, 'uint8');
    expect(a.dtype).toBe('uint8');
    expect(a.size).toBe(5);
    for (let i = 0; i < 5; i++) {
      expect(a.item([i])).toBe(i);
    }
  });
});

describe('linspace with non-default dtypes', () => {
  it('linspace int32', () => {
    const a = linspace(0, 4, 5, 'int32');
    expect(a.dtype).toBe('int32');
    expect(a.item([0])).toBe(0);
    expect(a.item([4])).toBe(4);
  });
});

describe('fromFloat64Array zero-size', () => {
  it('should handle zero-size 1D shape', () => {
    const data = new Float64Array([]);
    const a = fromFloat64Array(data, [0]);
    expect(a.shape).toEqual([0]);
    expect(a.size).toBe(0);
    expect(a.nbytes).toBe(0);
  });

  it('should handle zero-size 2D shape', () => {
    const data = new Float64Array([]);
    const a = fromFloat64Array(data, [0, 4]);
    expect(a.shape).toEqual([0, 4]);
    expect(a.size).toBe(0);
  });
});

describe('fromInt32Array zero-size', () => {
  it('should handle zero-size 1D shape', () => {
    const data = new Int32Array([]);
    const a = fromInt32Array(data, [0]);
    expect(a.shape).toEqual([0]);
    expect(a.size).toBe(0);
    expect(a.dtype).toBe('int32');
  });
});

describe('copy of zero-size array', () => {
  it('should copy zero-size array preserving shape', () => {
    const a = zeros([0, 4]);
    const c = a.copy();
    expect(c.shape).toEqual([0, 4]);
    expect(c.size).toBe(0);
    expect(c.isView).toBe(false);
  });

  it('should copy zero-size 3D array', () => {
    const a = zeros([3, 0, 4]);
    const c = a.copy();
    expect(c.shape).toEqual([3, 0, 4]);
    expect(c.size).toBe(0);
    expect(c.isView).toBe(false);
  });
});

describe('reshape zero-size with -1', () => {
  it('reshape [0] to [0, -1] should give [0, 1]', () => {
    const a = zeros([0]);
    const r = a.reshape([0, -1]);
    expect(r.shape).toEqual([0, 1]);
    expect(r.size).toBe(0);
  });

  it('reshape [0] to [-1, 3] should give [0, 3]', () => {
    const a = zeros([0]);
    const r = a.reshape([-1, 3]);
    expect(r.shape).toEqual([0, 3]);
    expect(r.size).toBe(0);
  });

  it('reshape zero-size to zero-size explicit', () => {
    const a = zeros([0, 4]);
    const r = a.reshape([0, 2, 2]);
    expect(r.shape).toEqual([0, 2, 2]);
    expect(r.size).toBe(0);
  });
});

describe('item error handling', () => {
  it('should throw for out-of-bounds index', () => {
    const a = zeros([3, 4]);
    expect(() => a.item([3, 0])).toThrow();
    expect(() => a.item([0, 4])).toThrow();
  });

  it('should throw for wrong number of dimensions', () => {
    const a = zeros([3, 4]);
    expect(() => a.item([0])).toThrow();
    expect(() => a.item([0, 0, 0])).toThrow();
  });

  it('should work for 0-d array with empty indices', () => {
    const a = zeros([]);
    expect(a.item([])).toBe(0);
  });
});

describe('copy contiguity guarantees', () => {
  it('copy always produces C-contiguous array', () => {
    const a = zeros([3, 4]);
    const t = a.T;
    expect(t.isCContiguous).toBe(false);
    const c = t.copy();
    expect(c.isCContiguous).toBe(true);
    expect(c.isView).toBe(false);
  });

  it('copy of reshaped array is C-contiguous', () => {
    const a = zeros([2, 6]);
    const r = a.reshape([3, 4]);
    const c = r.copy();
    expect(c.isCContiguous).toBe(true);
    expect(c.isView).toBe(false);
    expect(c.sharesMemory(r)).toBe(false);
  });

  it('copy of 1D is both C and F contiguous', () => {
    const a = arange(5);
    const c = a.copy();
    expect(c.isCContiguous).toBe(true);
    expect(c.isFContiguous).toBe(true);
    expect(c.isView).toBe(false);
  });
});

describe('item with negative signed-int values', () => {
  it('int8 negative value', () => {
    const a = full([1], -42, 'int8');
    expect(a.item([0])).toBe(-42);
  });

  it('int16 min value', () => {
    const a = full([1], -32768, 'int16');
    expect(a.item([0])).toBe(-32768);
  });

  it('int32 negative value', () => {
    const a = full([1], -100000, 'int32');
    expect(a.item([0])).toBe(-100000);
  });

  it('int64 negative value', () => {
    const a = full([1], -999, 'int64');
    expect(a.item([0])).toBe(-999);
  });
});

describe('full with negative fill for integer types', () => {
  it('negative fill with int32 preserves sign', () => {
    const a = full([3], -7, 'int32');
    for (let i = 0; i < 3; i++) {
      expect(a.item([i])).toBe(-7);
    }
  });

  it('negative fill with uint8 saturates to 0 (Rust semantics)', () => {
    const a = full([2], -5, 'uint8');
    for (let i = 0; i < 2; i++) {
      expect(a.item([i])).toBe(0);
    }
  });

  it('negative fill with uint16 saturates to 0', () => {
    const a = full([2], -1, 'uint16');
    for (let i = 0; i < 2; i++) {
      expect(a.item([i])).toBe(0);
    }
  });

  it('overflow fill with uint8 saturates to 255', () => {
    const a = full([2], 300, 'uint8');
    for (let i = 0; i < 2; i++) {
      expect(a.item([i])).toBe(255);
    }
  });
});

describe('arange with less common dtypes', () => {
  it('arange negative step with int32', () => {
    const a = arange(5, 0, -1, 'int32');
    expect(a.dtype).toBe('int32');
    expect(a.size).toBe(5);
    expect(a.item([0])).toBe(5);
    expect(a.item([4])).toBe(1);
  });

  it('arange with int8', () => {
    const a = arange(0, 5, 1, 'int8');
    expect(a.dtype).toBe('int8');
    expect(a.size).toBe(5);
    for (let i = 0; i < 5; i++) {
      expect(a.item([i])).toBe(i);
    }
  });

  it('arange with float16', () => {
    const a = arange(0, 3, 1, 'float16');
    expect(a.dtype).toBe('float16');
    expect(a.size).toBe(3);
    expect(a.item([0])).toBeCloseTo(0, 2);
    expect(a.item([2])).toBeCloseTo(2, 2);
  });
});

describe('linspace with less common dtypes', () => {
  it('linspace with float16', () => {
    const a = linspace(0, 1, 3, 'float16');
    expect(a.dtype).toBe('float16');
    expect(a.item([0])).toBeCloseTo(0, 2);
    expect(a.item([1])).toBeCloseTo(0.5, 2);
    expect(a.item([2])).toBeCloseTo(1, 2);
  });

  it('linspace with uint8', () => {
    const a = linspace(0, 10, 11, 'uint8');
    expect(a.dtype).toBe('uint8');
    expect(a.item([0])).toBe(0);
    expect(a.item([10])).toBe(10);
    expect(a.item([5])).toBe(5);
  });

  it('linspace with int8', () => {
    const a = linspace(0, 4, 5, 'int8');
    expect(a.dtype).toBe('int8');
    expect(a.item([0])).toBe(0);
    expect(a.item([4])).toBe(4);
  });
});

describe('transpose preserves view memory relationship', () => {
  it('reshape then transpose shares memory', () => {
    const a = arange(12);
    const r = a.reshape([3, 4]);
    const t = r.T;
    expect(t.sharesMemory(a)).toBe(true);
    expect(t.sharesMemory(r)).toBe(true);
  });

  it('double transpose shares memory with original', () => {
    const a = zeros([3, 4]);
    const tt = a.T.T;
    expect(tt.sharesMemory(a)).toBe(true);
  });
});

describe('NaN/Infinity → integer dtype encoding (Rust saturating cast)', () => {
  it('NaN stored as int32 gives 0', () => {
    const a = array([NaN], [1], 'int32');
    expect(a.item([0])).toBe(0);
  });

  it('NaN stored as uint8 gives 0', () => {
    const a = array([NaN], [1], 'uint8');
    expect(a.item([0])).toBe(0);
  });

  it('NaN stored as int8 gives 0', () => {
    const a = array([NaN], [1], 'int8');
    expect(a.item([0])).toBe(0);
  });

  it('NaN stored as int64 gives 0', () => {
    const a = array([NaN], [1], 'int64');
    expect(a.item([0])).toBe(0);
  });

  it('+Infinity stored as int32 gives MAX', () => {
    const a = array([Infinity], [1], 'int32');
    expect(a.item([0])).toBe(2147483647);
  });

  it('-Infinity stored as int32 gives MIN', () => {
    const a = array([-Infinity], [1], 'int32');
    expect(a.item([0])).toBe(-2147483648);
  });

  it('+Infinity stored as uint8 gives 255', () => {
    const a = array([Infinity], [1], 'uint8');
    expect(a.item([0])).toBe(255);
  });

  it('-Infinity stored as uint8 gives 0', () => {
    const a = array([-Infinity], [1], 'uint8');
    expect(a.item([0])).toBe(0);
  });

  it('NaN stored as bool gives 1 (NaN != 0)', () => {
    const a = full([1], NaN, 'bool');
    expect(a.item([0])).toBe(1);
  });
});

describe('NaN/Infinity preserved in float dtypes', () => {
  it('NaN stored as float64 gives NaN', () => {
    const a = array([NaN], [1]);
    expect(a.item([0])).toBeNaN();
  });

  it('NaN stored as float32 gives NaN', () => {
    const a = array([NaN], [1], 'float32');
    expect(a.item([0])).toBeNaN();
  });

  it('+Infinity stored as float64 gives Infinity', () => {
    const a = array([Infinity], [1]);
    expect(a.item([0])).toBe(Infinity);
  });

  it('-Infinity stored as float64 gives -Infinity', () => {
    const a = array([-Infinity], [1]);
    expect(a.item([0])).toBe(-Infinity);
  });

  it('+Infinity stored as float32 gives Infinity', () => {
    const a = array([Infinity], [1], 'float32');
    expect(a.item([0])).toBe(Infinity);
  });
});

describe('complex dtype arange/linspace', () => {
  it('arange with complex128 dtype', () => {
    const a = arange(0, 3, 1, 'complex128');
    expect(a.dtype).toBe('complex128');
    expect(a.size).toBe(3);
    expect(a.item([0])).toBe(0);
    expect(a.item([1])).toBe(1);
    expect(a.item([2])).toBe(2);
  });

  it('arange with complex64 dtype', () => {
    const a = arange(0, 3, 1, 'complex64');
    expect(a.dtype).toBe('complex64');
    expect(a.size).toBe(3);
    expect(a.item([0])).toBe(0);
    expect(a.item([1])).toBe(1);
    expect(a.item([2])).toBe(2);
  });

  it('linspace with complex128 dtype', () => {
    const a = linspace(0, 1, 3, 'complex128');
    expect(a.dtype).toBe('complex128');
    expect(a.size).toBe(3);
    expect(a.item([0])).toBe(0);
    expect(a.item([1])).toBeCloseTo(0.5, 10);
    expect(a.item([2])).toBeCloseTo(1.0, 10);
  });

  it('linspace with complex64 dtype', () => {
    const a = linspace(0, 1, 3, 'complex64');
    expect(a.dtype).toBe('complex64');
    expect(a.size).toBe(3);
    expect(a.item([0])).toBeCloseTo(0, 5);
    expect(a.item([1])).toBeCloseTo(0.5, 5);
    expect(a.item([2])).toBeCloseTo(1.0, 5);
  });
});

describe('linspace boundary cases', () => {
  it('linspace with exactly 2 points', () => {
    const a = linspace(0, 10, 2);
    expect(a.size).toBe(2);
    expect(a.item([0])).toBe(0);
    expect(a.item([1])).toBe(10);
  });

  it('linspace descending with 5 points', () => {
    const a = linspace(10, -10, 5);
    expect(a.item([0])).toBe(10);
    expect(a.item([1])).toBe(5);
    expect(a.item([2])).toBeCloseTo(0, 10);
    expect(a.item([3])).toBe(-5);
    expect(a.item([4])).toBe(-10);
  });
});

describe('copy of transpose preserves all element values', () => {
  it('3D transpose copy preserves values', () => {
    const data = Array.from({ length: 24 }, (_, i) => i);
    const a = array(data, [2, 3, 4]);
    const t = a.T; // shape [4, 3, 2]
    const c = t.copy();
    expect(c.shape).toEqual([4, 3, 2]);
    expect(c.isCContiguous).toBe(true);
    expect(c.isView).toBe(false);

    // t[i,j,k] = a[k,j,i] = k*12 + j*4 + i
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 3; j++) {
        for (let k = 0; k < 2; k++) {
          expect(c.item([i, j, k])).toBe(k * 12 + j * 4 + i);
        }
      }
    }
  });
});

describe('fromFloat64Array 0-d wrong data length', () => {
  it('should reject 2 elements for 0-d shape', () => {
    const data = new Float64Array([1, 2]);
    expect(() => fromFloat64Array(data, [])).toThrow();
  });

  it('should reject 0 elements for 0-d shape', () => {
    const data = new Float64Array([]);
    expect(() => fromFloat64Array(data, [])).toThrow();
  });
});

describe('fromInt32Array 0-d wrong data length', () => {
  it('should reject 2 elements for 0-d shape', () => {
    const data = new Int32Array([1, 2]);
    expect(() => fromInt32Array(data, [])).toThrow();
  });

  it('should reject 0 elements for 0-d shape', () => {
    const data = new Int32Array([]);
    expect(() => fromInt32Array(data, [])).toThrow();
  });
});

describe('array with bool dtype casting', () => {
  it('should cast 0 to false, nonzero to true', () => {
    const a = array([0, 1, 0.5, -1], [4], 'bool');
    expect(a.dtype).toBe('bool');
    expect(a.item([0])).toBe(0);
    expect(a.item([1])).toBe(1);
    expect(a.item([2])).toBe(1); // 0.5 != 0 → true
    expect(a.item([3])).toBe(1); // -1 != 0 → true
  });
});

describe('full with int64 value verification', () => {
  it('full int64 preserves value', () => {
    const a = full([3], 999, 'int64');
    expect(a.dtype).toBe('int64');
    for (let i = 0; i < 3; i++) {
      expect(a.item([i])).toBe(999);
    }
  });

  it('full uint64 preserves value', () => {
    const a = full([2], 42, 'uint64');
    expect(a.dtype).toBe('uint64');
    for (let i = 0; i < 2; i++) {
      expect(a.item([i])).toBe(42);
    }
  });
});

describe('linspace with int64 dtype', () => {
  it('linspace int64 endpoints', () => {
    const a = linspace(0, 10, 11, 'int64');
    expect(a.dtype).toBe('int64');
    expect(a.item([0])).toBe(0);
    expect(a.item([10])).toBe(10);
    expect(a.item([5])).toBe(5);
  });
});

describe('reshape zero-size with -1 and nonzero known product', () => {
  it('reshape [0,6] to [-1, 2, 3] gives [0, 2, 3]', () => {
    const a = zeros([0, 6]);
    const r = a.reshape([-1, 2, 3]);
    expect(r.shape).toEqual([0, 2, 3]);
    expect(r.size).toBe(0);
  });

  it('reshape [6] to [0, -1] should throw (nonzero elements, zero dim)', () => {
    const a = arange(6);
    expect(() => a.reshape([0, -1])).toThrow();
  });
});

describe('arange with uint16 dtype', () => {
  it('arange uint16 values', () => {
    const a = arange(0, 5, 1, 'uint16');
    expect(a.dtype).toBe('uint16');
    expect(a.size).toBe(5);
    for (let i = 0; i < 5; i++) {
      expect(a.item([i])).toBe(i);
    }
  });
});

describe('full with NaN/Infinity fill values', () => {
  it('full with NaN fill and int32 gives 0', () => {
    const a = full([3], NaN, 'int32');
    for (let i = 0; i < 3; i++) {
      expect(a.item([i])).toBe(0);
    }
  });

  it('full with Infinity fill and int32 gives MAX', () => {
    const a = full([2], Infinity, 'int32');
    expect(a.item([0])).toBe(2147483647);
    expect(a.item([1])).toBe(2147483647);
  });

  it('full with NaN fill and float64 gives NaN', () => {
    const a = full([2], NaN);
    expect(a.item([0])).toBeNaN();
    expect(a.item([1])).toBeNaN();
  });

  it('full with Infinity fill and float64 gives Infinity', () => {
    const a = full([2], Infinity);
    expect(a.item([0])).toBe(Infinity);
    expect(a.item([1])).toBe(Infinity);
  });
});
