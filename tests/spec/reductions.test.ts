/**
 * Reduction operation tests for ndarx.
 *
 * Tests sum, mean, min, max, argmin, argmax, prod — both full reductions
 * and axis reductions with keepdims support.
 */

import { describe, it, expect } from 'vitest';
import { zeros, array, arange, NdArray, sum, mean } from '../../js/experimental.js';
import { NdArrayLite } from '../../js/ndarray-lite.js';
import * as stable from '../../js/index.js';
import { sumAllScalar, meanAllScalar } from '../../js/loader.js';

/** Helper: read all elements as flat f64 array */
function items(a: InstanceType<typeof NdArray>): number[] {
  return a.toF64Array() as unknown as number[];
}

describe('large scalar reduction entry points', () => {
  it.each([99_999, 100_000, 100_001])('preserves sum and mean across the dispatch boundary at %i elements', (length) => {
    // Dyadic mixed-sign inputs have an exact sum under either association order.
    const pattern = [0.25, -0.5, 0.75, -1];
    const input = Array.from({ length }, (_, index) => pattern[index % pattern.length]);
    const expected = input.reduce((total, value) => total + value, 0);
    const supported = stable.array(input);
    const experimental = array(input, [length]);
    expect(stable.sum(supported)).toBe(expected);
    expect(sum(experimental)).toBe(expected);
    expect(experimental.sumAll()).toBe(expected);
    expect(sumAllScalar(experimental)).toBe(expected);
    for (const actual of [stable.mean(supported), mean(experimental), experimental.meanAll(), meanAllScalar(experimental)]) {
      expect(actual).toBe(expected / length);
    }
  });

  it.each([Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN])(
    'preserves nonfinite scalar results across a chunk boundary (%s)', (special) => {
      const input = new Array<number>(100_001).fill(0.25);
      input[65_536] = special;
      const supported = stable.array(input);
      const experimental = array(input, [input.length]);
      for (const actual of [stable.sum(supported), sum(experimental), experimental.sumAll(), sumAllScalar(experimental)]) {
        expect(actual).toBe(special);
      }
    },
  );
});

describe('Full reductions (all axes)', () => {
  describe('sumAll', () => {
    it('should sum all elements of a 1D array', () => {
      const a = array([1, 2, 3, 4], [4]);
      expect(a.sumAll()).toBe(10);
    });

    it('should sum all elements of a 2D array', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      expect(a.sumAll()).toBe(21);
    });

    it('should sum a 0-d array', () => {
      const a = array([42], []);
      expect(a.sumAll()).toBe(42);
    });

    it('should return 0 for empty array', () => {
      const a = zeros([0]);
      expect(a.sumAll()).toBe(0);
    });
  });

  describe('meanAll', () => {
    it('should compute mean of 1D array', () => {
      const a = array([1, 2, 3, 4], [4]);
      expect(a.meanAll()).toBe(2.5);
    });

    it('should error on empty array', () => {
      const a = zeros([0]);
      expect(() => a.meanAll()).toThrow();
    });
  });

  describe('minAll', () => {
    it('should find minimum element', () => {
      const a = array([3, 1, 4, 1, 5], [5]);
      expect(a.minAll()).toBe(1);
    });

    it('should error on empty array', () => {
      const a = zeros([0]);
      expect(() => a.minAll()).toThrow();
    });
  });

  describe('maxAll', () => {
    it('should find maximum element', () => {
      const a = array([3, 1, 4, 1, 5], [5]);
      expect(a.maxAll()).toBe(5);
    });
  });

  describe('prodAll', () => {
    it('should compute product of all elements', () => {
      const a = array([2, 3, 4], [3]);
      expect(a.prodAll()).toBe(24);
    });

    it('should return 1 for empty array', () => {
      const a = zeros([0]);
      expect(a.prodAll()).toBe(1);
    });
  });

  describe('argminAll', () => {
    it('should return flat index of minimum', () => {
      const a = array([3, 1, 4, 2], [4]);
      expect(a.argminAll()).toBe(1);
    });

    it('should error on empty array', () => {
      const a = zeros([0]);
      expect(() => a.argminAll()).toThrow();
    });
  });

  describe('argmaxAll', () => {
    it('should return flat index of maximum', () => {
      const a = array([3, 1, 4, 2], [4]);
      expect(a.argmaxAll()).toBe(2);
    });
  });
});

describe('NdArrayLite Phase 4 reduction/cumulative fast paths', () => {
  it('handles single-axis reductions on NdArrayLite without native promotion', () => {
    const lite2d = new NdArrayLite(new Float64Array([1, 4, 9, 16, 25, 36]), [2, 3]) as unknown as {
      __ndarx_NdArrayLite__?: boolean;
      sumAxis(axis: number): { toF64Array(): number[] | Float64Array };
      meanAxis(axis: number): { toF64Array(): number[] | Float64Array };
      minAxis(axis: number): { toF64Array(): number[] | Float64Array };
      maxAxis(axis: number): { toF64Array(): number[] | Float64Array };
      argminAxis(axis: number): { toF64Array(): number[] | Float64Array };
      argmaxAxis(axis: number): { toF64Array(): number[] | Float64Array };
      prodAxis(axis: number): { toF64Array(): number[] | Float64Array };
    };

    expect(lite2d.__ndarx_NdArrayLite__).toBe(true);
    expect(Array.from(lite2d.sumAxis(1).toF64Array())).toEqual([14, 77]);
    expect(Array.from(lite2d.meanAxis(0).toF64Array())).toEqual([8.5, 14.5, 22.5]);
    expect(Array.from(lite2d.minAxis(1).toF64Array())).toEqual([1, 16]);
    expect(Array.from(lite2d.maxAxis(0).toF64Array())).toEqual([16, 25, 36]);
    expect(Array.from(lite2d.argminAxis(1).toF64Array())).toEqual([0, 0]);
    expect(Array.from(lite2d.argmaxAxis(0).toF64Array())).toEqual([1, 1, 1]);
    expect(Array.from(lite2d.prodAxis(1).toF64Array())).toEqual([36, 14400]);
  });

  it('computes axis-aware cumsum/cumprod correctly on NdArrayLite', () => {
    const lite2d = new NdArrayLite(new Float64Array([1, 4, 9, 16, 25, 36]), [2, 3]) as unknown as {
      __ndarx_NdArrayLite__?: boolean;
      cumsum(axis?: number | null): { shape: readonly number[]; toF64Array(): number[] | Float64Array };
      cumprod(axis?: number | null): { shape: readonly number[]; toF64Array(): number[] | Float64Array };
    };

    expect(lite2d.__ndarx_NdArrayLite__).toBe(true);

    const csumAxis1 = lite2d.cumsum(1);
    expect(Array.from(csumAxis1.shape)).toEqual([2, 3]);
    expect(Array.from(csumAxis1.toF64Array())).toEqual([1, 5, 14, 16, 41, 77]);

    const cprodAxis0 = lite2d.cumprod(0);
    expect(Array.from(cprodAxis0.shape)).toEqual([2, 3]);
    expect(Array.from(cprodAxis0.toF64Array())).toEqual([1, 4, 9, 16, 100, 324]);

    const csumFlat = lite2d.cumsum(null);
    expect(Array.from(csumFlat.shape)).toEqual([6]);
    expect(Array.from(csumFlat.toF64Array())).toEqual([1, 5, 14, 30, 55, 91]);
  });
});

describe('Axis reductions', () => {
  describe('sumAxis', () => {
    it('should sum along axis 0 of a 2D array', () => {
      // [[1, 2, 3], [4, 5, 6]] -> sum axis=0 -> [5, 7, 9]
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const r = a.sumAxis(0);
      expect(r.shape).toEqual([3]);
      expect(items(r)).toEqual([5, 7, 9]);
    });

    it('should sum along axis 1 of a 2D array', () => {
      // [[1, 2, 3], [4, 5, 6]] -> sum axis=1 -> [6, 15]
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const r = a.sumAxis(1);
      expect(r.shape).toEqual([2]);
      expect(items(r)).toEqual([6, 15]);
    });

    it('should preserve dims with keepdims=true', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const r = a.sumAxis(0, true);
      expect(r.shape).toEqual([1, 3]);
      expect(items(r)).toEqual([5, 7, 9]);
    });

    it('should handle 3D array axis reduction', () => {
      // shape (2,2,3), sum axis=1 -> (2,3)
      const a = array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [2, 2, 3]);
      const r = a.sumAxis(1);
      expect(r.shape).toEqual([2, 3]);
      expect(items(r)).toEqual([5, 7, 9, 17, 19, 21]);
    });

    it('should support negative axis', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const r = a.sumAxis(-1);
      expect(r.shape).toEqual([2]);
      expect(items(r)).toEqual([6, 15]);
    });
  });

  describe('meanAxis', () => {
    it('should compute mean along axis 1', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const r = a.meanAxis(1);
      expect(r.shape).toEqual([2]);
      expect(items(r)).toEqual([2, 5]);
    });

    it('should return float64 dtype', () => {
      const a = array([1, 2, 3, 4], [2, 2], 'int32');
      const r = a.meanAxis(0);
      expect(r.dtype).toBe('float64');
    });
  });

  describe('minAxis / maxAxis', () => {
    it('should find min along axis', () => {
      const a = array([3, 1, 2, 6, 5, 4], [2, 3]);
      const r = a.minAxis(1);
      expect(r.shape).toEqual([2]);
      expect(items(r)).toEqual([1, 4]);
    });

    it('should find max along axis', () => {
      const a = array([1, 5, 3, 4, 2, 6], [2, 3]);
      const r = a.maxAxis(0);
      expect(r.shape).toEqual([3]);
      expect(items(r)).toEqual([4, 5, 6]);
    });
  });

  describe('argminAxis / argmaxAxis', () => {
    it('should return argmin along axis 1', () => {
      // [[3, 1, 2], [6, 5, 4]] -> argmin axis=1 -> [1, 2]
      const a = array([3, 1, 2, 6, 5, 4], [2, 3]);
      const r = a.argminAxis(1);
      expect(r.shape).toEqual([2]);
      expect(items(r)).toEqual([1, 2]);
    });

    it('should return argmax along axis 0', () => {
      // [[1, 5], [3, 2]] -> argmax axis=0 -> [1, 0]
      const a = array([1, 5, 3, 2], [2, 2]);
      const r = a.argmaxAxis(0);
      expect(r.shape).toEqual([2]);
      expect(items(r)).toEqual([1, 0]);
    });

    it('should have int64 result dtype', () => {
      const a = array([1, 2, 3], [3]);
      const r = a.argminAxis(0);
      expect(r.dtype).toBe('int64');
    });
  });

  describe('prodAxis', () => {
    it('should compute product along axis', () => {
      // [[1, 2], [3, 4]] -> prod axis=0 -> [3, 8]
      const a = array([1, 2, 3, 4], [2, 2]);
      const r = a.prodAxis(0);
      expect(r.shape).toEqual([2]);
      expect(items(r)).toEqual([3, 8]);
    });
  });

  describe('error cases', () => {
    it('should error on axis out of bounds', () => {
      const a = array([1, 2, 3], [3]);
      expect(() => a.sumAxis(1)).toThrow();
    });

    it('should error on negative axis out of bounds', () => {
      const a = array([1, 2, 3], [3]);
      expect(() => a.sumAxis(-2)).toThrow();
    });
  });
});

describe('NaN propagation in min/max', () => {
  it('minAll should propagate NaN', () => {
    const a = array([3, NaN, 1], [3]);
    expect(a.minAll()).toBeNaN();
  });

  it('maxAll should propagate NaN', () => {
    const a = array([3, NaN, 1], [3]);
    expect(a.maxAll()).toBeNaN();
  });

  it('minAll should propagate NaN when first element', () => {
    const a = array([NaN, 2, 1], [3]);
    expect(a.minAll()).toBeNaN();
  });

  it('maxAll should propagate NaN when first element', () => {
    const a = array([NaN, 2, 5], [3]);
    expect(a.maxAll()).toBeNaN();
  });

  it('minAxis should propagate NaN per row', () => {
    // [[1, NaN, 3], [4, 5, 6]] -> min axis=1 -> [NaN, 4]
    const a = array([1, NaN, 3, 4, 5, 6], [2, 3]);
    const r = a.minAxis(1);
    expect(r.shape).toEqual([2]);
    const vals = items(r);
    expect(vals[0]).toBeNaN();
    expect(vals[1]).toBe(4);
  });

  it('maxAxis should propagate NaN per row', () => {
    const a = array([1, NaN, 3, 4, 5, 6], [2, 3]);
    const r = a.maxAxis(1);
    const vals = items(r);
    expect(vals[0]).toBeNaN();
    expect(vals[1]).toBe(6);
  });
});

describe('Reductions on transposed arrays', () => {
  it('sumAll of transposed array', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const t = a.T;
    expect(t.sumAll()).toBe(21);
  });

  it('sumAxis of transposed 2D array', () => {
    // a = [[1,2,3],[4,5,6]], t = [[1,4],[2,5],[3,6]] shape (3,2)
    // sum axis=0 of t -> [6, 15]
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const t = a.T;
    const r = t.sumAxis(0);
    expect(r.shape).toEqual([2]);
    expect(items(r)).toEqual([6, 15]);
  });
});

describe('Reduction dtype upcast', () => {
  it('sum of int32 should upcast to int64', () => {
    const a = array([1, 2, 3], [3], 'int32');
    const r = a.sumAxis(0);
    expect(r.dtype).toBe('int64');
  });

  it('sum of uint8 should upcast to uint64', () => {
    const a = array([1, 2, 3], [3], 'uint8');
    const r = a.sumAxis(0);
    expect(r.dtype).toBe('uint64');
  });

  it('sum of float32 stays float32', () => {
    const a = array([1, 2, 3], [3], 'float32');
    const r = a.sumAxis(0);
    expect(r.dtype).toBe('float32');
  });

  it('prod of int32 should upcast to int64', () => {
    const a = array([1, 2, 3], [3], 'int32');
    const r = a.prodAxis(0);
    expect(r.dtype).toBe('int64');
  });

  it('mean of int32 returns float64', () => {
    const a = array([1, 2, 3, 4], [2, 2], 'int32');
    const r = a.meanAxis(0);
    expect(r.dtype).toBe('float64');
  });
});

describe('argmin/argmax NaN handling', () => {
  it('argminAll returns index of first NaN (middle)', () => {
    const a = array([3, NaN, 1], [3]);
    expect(a.argminAll()).toBe(1);
  });

  it('argmaxAll returns index of first NaN (middle)', () => {
    const a = array([3, NaN, 1], [3]);
    expect(a.argmaxAll()).toBe(1);
  });

  it('argminAll returns 0 when NaN is first', () => {
    const a = array([NaN, 2, 1], [3]);
    expect(a.argminAll()).toBe(0);
  });

  it('argmaxAll returns 0 when NaN is first', () => {
    const a = array([NaN, 2, 5], [3]);
    expect(a.argmaxAll()).toBe(0);
  });

  it('argminAll returns last index when NaN is last', () => {
    const a = array([3, 1, NaN], [3]);
    expect(a.argminAll()).toBe(2);
  });

  it('argmaxAll returns last index when NaN is last', () => {
    const a = array([3, 5, NaN], [3]);
    expect(a.argmaxAll()).toBe(2);
  });

  it('argminAll with multiple NaNs returns first NaN index', () => {
    const a = array([3, NaN, 1, NaN], [4]);
    expect(a.argminAll()).toBe(1);
  });

  it('argminAxis propagates NaN', () => {
    // [[3, NaN, 2], [6, 5, 4]] -> argmin axis=1 -> [1, 2]
    const a = array([3, NaN, 2, 6, 5, 4], [2, 3]);
    const r = a.argminAxis(1);
    expect(items(r)).toEqual([1, 2]);
  });

  it('argmaxAxis propagates NaN', () => {
    // [[3, NaN, 2], [6, 5, 4]] -> argmax axis=1 -> [1, 0]
    const a = array([3, NaN, 2, 6, 5, 4], [2, 3]);
    const r = a.argmaxAxis(1);
    expect(items(r)).toEqual([1, 0]);
  });
});

describe('Reductions on sliced arrays', () => {
  it('sumAll on sliced array', () => {
    const a = arange(0, 10, 1);
    const s = a.sliceAxis(0, 2, 5); // [2, 3, 4]
    expect(s.sumAll()).toBe(9);
  });

  it('sumAxis on sliced 2D array', () => {
    const a = array([1,2,3,4,5,6,7,8,9], [3, 3]);
    const s = a.sliceAxis(0, 0, 2); // [[1,2,3],[4,5,6]]
    const r = s.sumAxis(1);
    expect(items(r)).toEqual([6, 15]);
  });

  it('minAll on indexed array', () => {
    const a = array([1,2,3,4,5,6], [2, 3]);
    const row = a.indexAxis(0, 1); // [4, 5, 6]
    expect(row.minAll()).toBe(4);
  });
});

describe('NaN propagation in sum/mean/prod', () => {
  it('sumAll should propagate NaN', () => {
    const a = array([1, NaN, 3], [3]);
    expect(a.sumAll()).toBeNaN();
  });

  it('meanAll should propagate NaN', () => {
    const a = array([1, NaN, 3], [3]);
    expect(a.meanAll()).toBeNaN();
  });

  it('prodAll should propagate NaN', () => {
    const a = array([2, NaN, 3], [3]);
    expect(a.prodAll()).toBeNaN();
  });

  it('sumAxis should propagate NaN per row', () => {
    const a = array([1, NaN, 3, 4, 5, 6], [2, 3]);
    const r = a.sumAxis(1);
    const vals = items(r);
    expect(vals[0]).toBeNaN();
    expect(vals[1]).toBe(15);
  });

  it('meanAxis should propagate NaN per row', () => {
    const a = array([1, NaN, 3, 4, 5, 6], [2, 3]);
    const r = a.meanAxis(1);
    const vals = items(r);
    expect(vals[0]).toBeNaN();
    expect(vals[1]).toBe(5);
  });

  it('prodAxis should propagate NaN per row', () => {
    const a = array([2, NaN, 3, 1, 2, 3], [2, 3]);
    const r = a.prodAxis(1);
    const vals = items(r);
    expect(vals[0]).toBeNaN();
    expect(vals[1]).toBe(6);
  });
});

describe('Reductions on bool arrays', () => {
  it('sumAll counts trues', () => {
    const a = array([1, 0, 1, 1, 0], [5], 'bool');
    expect(a.sumAll()).toBe(3);
  });

  it('prodAll on bool', () => {
    const a = array([1, 1, 1], [3], 'bool');
    expect(a.prodAll()).toBe(1);
    const b = array([1, 0, 1], [3], 'bool');
    expect(b.prodAll()).toBe(0);
  });

  it('meanAll on bool', () => {
    const a = array([1, 0, 1, 0], [4], 'bool');
    expect(a.meanAll()).toBe(0.5);
  });

  it('minAll / maxAll on bool', () => {
    const a = array([1, 0, 1], [3], 'bool');
    expect(a.minAll()).toBe(0);
    expect(a.maxAll()).toBe(1);
  });
});

describe('Reduction keepdims multi-axis', () => {
  it('sumAxis with keepdims on 3D', () => {
    const data = Array.from({ length: 24 }, (_, i) => i);
    const a = array(data, [2, 3, 4]);
    const r = a.sumAxis(1, true);
    expect(r.shape).toEqual([2, 1, 4]);
  });
});

describe('Reductions on 0-d arrays', () => {
  it('prodAll on 0-d array', () => {
    const a = array([42], []);
    expect(a.prodAll()).toBe(42);
  });

  it('meanAll on 0-d array', () => {
    const a = array([5], []);
    expect(a.meanAll()).toBe(5);
  });

  it('minAll on 0-d array', () => {
    const a = array([7], []);
    expect(a.minAll()).toBe(7);
  });

  it('maxAll on 0-d array', () => {
    const a = array([-3], []);
    expect(a.maxAll()).toBe(-3);
  });

  it('argminAll on 0-d array', () => {
    const a = array([99], []);
    expect(a.argminAll()).toBe(0);
  });

  it('argmaxAll on 0-d array', () => {
    const a = array([99], []);
    expect(a.argmaxAll()).toBe(0);
  });
});

describe('3D reductions', () => {
  it('sumAxis on 3D along middle axis', () => {
    // shape [2, 3, 2], values 0..11
    const data = Array.from({ length: 12 }, (_, i) => i);
    const a = array(data, [2, 3, 2]);
    const r = a.sumAxis(1);
    expect(r.shape).toEqual([2, 2]);
    // a[0,:,:] = [[0,1],[2,3],[4,5]] -> sum axis=0 -> [6, 9]
    expect(items(r)).toEqual([6, 9, 24, 27]);
  });

  it('maxAxis on 3D along last axis', () => {
    const data = Array.from({ length: 12 }, (_, i) => i);
    const a = array(data, [2, 3, 2]);
    const r = a.maxAxis(2);
    expect(r.shape).toEqual([2, 3]);
    // max of pairs: [1, 3, 5, 7, 9, 11]
    expect(items(r)).toEqual([1, 3, 5, 7, 9, 11]);
  });
});
