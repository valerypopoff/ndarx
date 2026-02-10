/**
 * Data value verification tests for ndarx.
 *
 * These tests use the item() method to verify that array creation functions
 * actually produce correct element values, not just correct metadata.
 */

import { describe, it, expect } from 'vitest';
import { zeros, ones, empty, fromFloat64Array, fromInt32Array } from '../../index.js';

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
