/**
 * Phase 5 API tests — free functions, _like helpers, tolist, toString,
 * where_, clip, arrayNested, options-object reductions.
 */

import { describe, it, expect } from 'vitest';
import {
  zeros, ones, full, array, arange, NdArray,
  // Phase 5 free function reductions
  sum, mean, min, max, prod, argmin, argmax,
  nansum, nanmean, nanmin, nanmax,
  // Phase 5 creation helpers
  zerosLike, onesLike, emptyLike, fullLike,
  // Phase 5 utilities
  reshape, transpose, flatten, tolist,
  // Phase 5 nested array creation
  arrayNested, inferShapeAndFlatten,
  // Conditional & clipping
  where_, clipArray,
  // Ufuncs for testing
  greater, equal,
  // Phase 6 — loader / tier
  tier,
  wasmTierFlavor,
  linalgBackendConfig,
  // Phase 6 — loader re-exports (verify they exist)
  empty, fromFloat64Array, fromInt32Array, linspace,
  sumAllScalar, meanAllScalar, minAllScalar, maxAllScalar,
  cumsum, cumprod,
  concatenate,
  add, addScalar, subtract, subtractScalar, multiply, multiplyScalar,
  fma,
  divide, divideScalar, power, powerScalar,
  negative, abs, sqrt, exp, log,
  notEqual, less, lessEqual, greaterEqual,
  dot, matmul,
  outer, tensordot, kron, cross,
} from '../../js/experimental.js';

/** Helper: read all elements as flat f64 array */
function items(a: InstanceType<typeof NdArray>): number[] {
  return a.toF64Array() as unknown as number[];
}

// =========================================================================
// Free function reductions with options objects
// =========================================================================

describe('Free function reductions', () => {
  describe('sum', () => {
    it('full reduction returns number', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      expect(sum(a)).toBe(21);
    });

    it('axis reduction returns NdArray', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const r = sum(a, { axis: 0 });
      expect(r.shape).toEqual([3]);
      expect(items(r)).toEqual([5, 7, 9]);
    });

    it('axis reduction with keepdims', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const r = sum(a, { axis: 1, keepdims: true });
      expect(r.shape).toEqual([2, 1]);
      expect(items(r)).toEqual([6, 15]);
    });

    it('full reduction on 0-d', () => {
      const a = array([42], []);
      expect(sum(a)).toBe(42);
    });
  });

  describe('mean', () => {
    it('full reduction', () => {
      const a = array([1, 2, 3, 4], [4]);
      expect(mean(a)).toBe(2.5);
    });

    it('axis reduction', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const r = mean(a, { axis: 0 });
      expect(r.shape).toEqual([3]);
      expect(items(r)).toEqual([2.5, 3.5, 4.5]);
    });
  });

  describe('min / max', () => {
    it('min full reduction', () => {
      const a = array([3, 1, 4, 1, 5], [5]);
      expect(min(a)).toBe(1);
    });

    it('max full reduction', () => {
      const a = array([3, 1, 4, 1, 5], [5]);
      expect(max(a)).toBe(5);
    });

    it('min axis', () => {
      const a = array([3, 1, 4, 2], [2, 2]);
      const r = min(a, { axis: 1 });
      expect(items(r)).toEqual([1, 2]);
    });

    it('max axis', () => {
      const a = array([3, 1, 4, 2], [2, 2]);
      const r = max(a, { axis: 1 });
      expect(items(r)).toEqual([3, 4]);
    });
  });

  describe('prod', () => {
    it('full reduction', () => {
      const a = array([1, 2, 3, 4], [4]);
      expect(prod(a)).toBe(24);
    });

    it('axis reduction', () => {
      const a = array([1, 2, 3, 4], [2, 2]);
      const r = prod(a, { axis: 0 });
      expect(items(r)).toEqual([3, 8]);
    });
  });

  describe('argmin / argmax', () => {
    it('argmin full', () => {
      const a = array([3, 1, 4, 1, 5], [5]);
      expect(argmin(a)).toBe(1);
    });

    it('argmax full', () => {
      const a = array([3, 1, 4, 1, 5], [5]);
      expect(argmax(a)).toBe(4);
    });

    it('argmin axis', () => {
      const a = array([3, 1, 4, 2], [2, 2]);
      const r = argmin(a, { axis: 1 });
      expect(items(r)).toEqual([1, 1]);
    });

    it('argmax axis', () => {
      const a = array([3, 1, 4, 2], [2, 2]);
      const r = argmax(a, { axis: 1 });
      expect(items(r)).toEqual([0, 0]);
    });
  });

  describe('NaN-aware reductions', () => {
    it('nansum skips NaN', () => {
      const a = array([1, NaN, 3], [3]);
      expect(nansum(a)).toBe(4);
    });

    it('nanmean skips NaN', () => {
      const a = array([1, NaN, 3], [3]);
      expect(nanmean(a)).toBe(2);
    });

    it('nanmin skips NaN', () => {
      const a = array([NaN, 5, 2], [3]);
      expect(nanmin(a)).toBe(2);
    });

    it('nanmax skips NaN', () => {
      const a = array([NaN, 5, 2], [3]);
      expect(nanmax(a)).toBe(5);
    });

    it('nansum axis', () => {
      const a = array([1, NaN, 3, 4], [2, 2]);
      const r = nansum(a, { axis: 1 });
      expect(items(r)).toEqual([1, 7]);
    });
  });
});

// =========================================================================
// _like creation helpers
// =========================================================================

describe('Creation helpers (_like)', () => {
  it('zerosLike preserves shape and dtype', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3], 'int32');
    const z = zerosLike(a);
    expect(z.shape).toEqual([2, 3]);
    expect(z.dtype).toBe('int32');
    expect(items(z)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('zerosLike with dtype override', () => {
    const a = array([1, 2, 3], [3], 'int32');
    const z = zerosLike(a, 'float64');
    expect(z.dtype).toBe('float64');
    expect(z.shape).toEqual([3]);
  });

  it('onesLike', () => {
    const a = array([1, 2, 3], [3]);
    const o = onesLike(a);
    expect(o.shape).toEqual([3]);
    expect(items(o)).toEqual([1, 1, 1]);
  });

  it('emptyLike produces zero-filled array', () => {
    const a = array([1, 2], [2]);
    const e = emptyLike(a);
    expect(e.shape).toEqual([2]);
    expect(items(e)).toEqual([0, 0]);
  });

  it('fullLike', () => {
    const a = array([1, 2, 3], [3], 'int32');
    const f = fullLike(a, 42);
    expect(f.shape).toEqual([3]);
    expect(f.dtype).toBe('int32');
    expect(items(f)).toEqual([42, 42, 42]);
  });

  it('zerosLike on 0-d array', () => {
    const a = array([5], []);
    const z = zerosLike(a);
    expect(z.shape).toEqual([]);
    expect(z.ndim).toBe(0);
  });

  it('onesLike with dtype override', () => {
    const a = array([1, 2], [2], 'float32');
    const o = onesLike(a, 'int32');
    expect(o.dtype).toBe('int32');
  });
});

describe('concatenate', () => {
  it('concatenates 2-D active-backend arrays along axis 0', () => {
    const a = array([[1, 2], [3, 4]]);
    const b = array([[5, 6]]);
    const out = concatenate([a, b], { axis: 0 });
    expect(out.shape).toEqual([3, 2]);
    expect(tolist(out)).toEqual([[1, 2], [3, 4], [5, 6]]);
  });

  it('throws on mismatched non-concat dimensions for active-backend inputs', () => {
    const a = array([[1, 2], [3, 4]]);
    const b = array([[5, 6, 7]]);
    expect(() => concatenate([a, b], { axis: 0 })).toThrow();
  });
});

// =========================================================================
// tolist
// =========================================================================

describe('tolist', () => {
  it('0-d returns number', () => {
    const a = array([42], []);
    expect(tolist(a)).toBe(42);
  });

  it('1-d returns flat array', () => {
    const a = array([1, 2, 3], [3]);
    expect(tolist(a)).toEqual([1, 2, 3]);
  });

  it('2-d returns nested array', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    expect(tolist(a)).toEqual([[1, 2, 3], [4, 5, 6]]);
  });

  it('3-d returns deeply nested', () => {
    const a = array([1, 2, 3, 4, 5, 6, 7, 8], [2, 2, 2]);
    expect(tolist(a)).toEqual([[[1, 2], [3, 4]], [[5, 6], [7, 8]]]);
  });

  it('empty array', () => {
    const a = zeros([0]);
    expect(tolist(a)).toEqual([]);
  });

  it('int32 values decoded to numbers', () => {
    const a = array([10, 20, 30], [3], 'int32');
    expect(tolist(a)).toEqual([10, 20, 30]);
  });

  it('transposed 2-d', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const t = a.T; // shape [3, 2]
    const result = tolist(t);
    expect(result).toEqual([[1, 4], [2, 5], [3, 6]]);
  });
});

// =========================================================================
// toString (NumPy-style repr)
// =========================================================================

describe('toString (NumPy-style)', () => {
  it('0-d array', () => {
    const a = array([42], []);
    const s = a.toString();
    expect(s).toContain('array(');
    expect(s).toContain('42');
  });

  it('1-d array', () => {
    const a = array([1, 2, 3], [3]);
    const s = a.toString();
    expect(s).toContain('array(');
    expect(s).toContain('[');
    expect(s).toContain('1');
    expect(s).toContain('3');
  });

  it('2-d array', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const s = a.toString();
    expect(s).toContain('array(');
    expect(s).toContain('[[');
  });

  it('non-default dtype shown in repr', () => {
    const a = array([1, 2], [2], 'int32');
    const s = a.toString();
    expect(s).toContain("dtype='int32'");
  });

  it('float64 default dtype not shown', () => {
    const a = array([1, 2], [2]);
    const s = a.toString();
    expect(s).not.toContain('dtype');
  });

  it('empty array', () => {
    const a = zeros([0]);
    const s = a.toString();
    expect(s).toContain('array(');
    expect(s).toContain('[]');
  });
});

// =========================================================================
// where_
// =========================================================================

describe('where_', () => {
  it('basic ternary selection', () => {
    const cond = array([1, 0, 1, 0], [4], 'bool');
    const x = array([10, 20, 30, 40], [4]);
    const y = array([1, 2, 3, 4], [4]);
    const r = where_(cond, x, y);
    expect(items(r)).toEqual([10, 2, 30, 4]);
  });

  it('with broadcasting', () => {
    const cond = array([1, 0, 1], [3], 'bool');
    const x = array([10, 20, 30], [3]);
    const y = array([0], [1]);
    const r = where_(cond, x, y);
    expect(items(r)).toEqual([10, 0, 30]);
  });

  it('2-d condition with broadcast x/y', () => {
    const cond = array([1, 0, 0, 1], [2, 2], 'bool');
    const x = array([99], [1]);
    const y = array([0], [1]);
    const r = where_(cond, x, y);
    expect(r.shape).toEqual([2, 2]);
    expect(items(r)).toEqual([99, 0, 0, 99]);
  });

  it('0-d condition', () => {
    const cond = array([1], [], 'bool');
    const x = array([42], []);
    const y = array([0], []);
    const r = where_(cond, x, y);
    expect(r.ndim).toBe(0);
    expect(items(r)).toEqual([42]);
  });

  it('dtype promotion', () => {
    const cond = array([1, 0], [2], 'bool');
    const x = array([1, 2], [2], 'int32');
    const y = array([0.5, 1.5], [2]);
    const r = where_(cond, x, y);
    expect(r.dtype).toBe('float64');
    expect(items(r)).toEqual([1, 1.5]);
  });

  it('combined with comparison ufunc', () => {
    const a = array([1, 5, 3, 7, 2], [5]);
    const threshold = array([3, 3, 3, 3, 3], [5]);
    const cond = greater(a, threshold);
    const z = zeros([5]);
    const r = where_(cond, a, z);
    expect(items(r)).toEqual([0, 5, 0, 7, 0]);
  });
});

// =========================================================================
// clip (method + free function)
// =========================================================================

describe('clip', () => {
  it('method: both bounds', () => {
    const a = array([1, 5, 10, -3, 7], [5]);
    const r = a.clip(0, 8);
    expect(items(r)).toEqual([1, 5, 8, 0, 7]);
  });

  it('method: min only', () => {
    const a = array([-5, 0, 5], [3]);
    const r = a.clip(0, null);
    expect(items(r)).toEqual([0, 0, 5]);
  });

  it('method: max only', () => {
    const a = array([-5, 0, 5], [3]);
    const r = a.clip(null, 0);
    expect(items(r)).toEqual([-5, 0, 0]);
  });

  it('free function clipArray', () => {
    const a = array([1, 5, 10], [3]);
    const r = clipArray(a, 2, 8);
    expect(items(r)).toEqual([2, 5, 8]);
  });

  it('preserves dtype', () => {
    const a = array([1, 100, 200], [3], 'int32');
    const r = a.clip(0, 150);
    expect(r.dtype).toBe('int32');
    expect(items(r)).toEqual([1, 100, 150]);
  });

  it('0-d array', () => {
    const a = array([5], []);
    const r = a.clip(0, 3);
    expect(r.ndim).toBe(0);
    expect(items(r)).toEqual([3]);
  });

  it('NaN passes through', () => {
    const a = array([NaN, 1, 5], [3]);
    const r = a.clip(0, 3);
    const vals = items(r);
    expect(vals[0]).toBeNaN();
    expect(vals[1]).toBe(1);
    expect(vals[2]).toBe(3);
  });

  it('no bounds throws', () => {
    const a = array([1], [1]);
    expect(() => a.clip(null, null)).toThrow();
  });
});

// =========================================================================
// arrayNested + inferShapeAndFlatten
// =========================================================================

describe('arrayNested', () => {
  it('1-d from flat array', () => {
    const a = arrayNested([1, 2, 3]);
    expect(a.shape).toEqual([3]);
    expect(items(a)).toEqual([1, 2, 3]);
  });

  it('2-d from nested array', () => {
    const a = arrayNested([[1, 2, 3], [4, 5, 6]]);
    expect(a.shape).toEqual([2, 3]);
    expect(items(a)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('3-d from deeply nested', () => {
    const a = arrayNested([[[1, 2], [3, 4]], [[5, 6], [7, 8]]]);
    expect(a.shape).toEqual([2, 2, 2]);
    expect(items(a)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('0-d from scalar', () => {
    const a = arrayNested(42);
    expect(a.shape).toEqual([]);
    expect(a.ndim).toBe(0);
    expect(a.item([])).toBe(42);
  });

  it('with dtype', () => {
    const a = arrayNested([1, 2, 3], 'int32');
    expect(a.dtype).toBe('int32');
  });

  it('empty array', () => {
    const a = arrayNested([]);
    expect(a.shape).toEqual([0]);
    expect(a.size).toBe(0);
  });
});

describe('inferShapeAndFlatten', () => {
  it('scalar', () => {
    const { flat, shape } = inferShapeAndFlatten(42);
    expect(flat).toEqual([42]);
    expect(shape).toEqual([]);
  });

  it('1-d', () => {
    const { flat, shape } = inferShapeAndFlatten([1, 2, 3]);
    expect(flat).toEqual([1, 2, 3]);
    expect(shape).toEqual([3]);
  });

  it('2-d', () => {
    const { flat, shape } = inferShapeAndFlatten([[1, 2], [3, 4]]);
    expect(flat).toEqual([1, 2, 3, 4]);
    expect(shape).toEqual([2, 2]);
  });

  it('ragged array throws', () => {
    expect(() => inferShapeAndFlatten([[1, 2], [3]])).toThrow();
  });

  it('non-number leaf throws', () => {
    expect(() => inferShapeAndFlatten([['a', 'b']])).toThrow();
  });
});

// =========================================================================
// Free function utilities: reshape, transpose, flatten
// =========================================================================

describe('Free function utilities', () => {
  it('reshape returns correct shape', () => {
    const a = arange(6);
    const r = reshape(a, [2, 3]);
    expect(r.shape).toEqual([2, 3]);
    expect(items(r)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('transpose reverses axes', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const t = transpose(a);
    expect(t.shape).toEqual([3, 2]);
  });

  it('flatten returns 1-D copy', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const f = flatten(a);
    expect(f.shape).toEqual([6]);
    expect(items(f)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

// =========================================================================
// Edge cases & integration
// =========================================================================

describe('Integration / chaining', () => {
  it('arrayNested → tolist round-trip', () => {
    const data = [[1, 2, 3], [4, 5, 6]];
    const a = arrayNested(data);
    expect(tolist(a)).toEqual(data);
  });

  it('3-d arrayNested → tolist round-trip', () => {
    const data = [[[1, 2], [3, 4]], [[5, 6], [7, 8]]];
    const a = arrayNested(data);
    expect(tolist(a)).toEqual(data);
  });

  it('where_ + zerosLike pattern', () => {
    const a = arrayNested([1, 5, 3, 7, 2]);
    const thresh = arrayNested([3, 3, 3, 3, 3]);
    const cond = greater(a, thresh);
    const r = where_(cond, a, zerosLike(a));
    expect(items(r)).toEqual([0, 5, 0, 7, 0]);
  });

  it('sum with axis on reshaped array', () => {
    const a = reshape(arange(12), [3, 4]);
    const s = sum(a, { axis: 1 });
    expect(s.shape).toEqual([3]);
    expect(items(s)).toEqual([6, 22, 38]);
  });

  it('clip then sum', () => {
    const a = arrayNested([1, 10, 20, -5, 3]);
    const clipped = a.clip(0, 10);
    expect(sum(clipped)).toBe(24); // 1 + 10 + 10 + 0 + 3
  });

  it('flatten then tolist', () => {
    const a = arrayNested([[1, 2], [3, 4]]);
    const f = flatten(a);
    expect(tolist(f)).toEqual([1, 2, 3, 4]);
  });

  it('transpose then tolist', () => {
    const a = arrayNested([[1, 2, 3], [4, 5, 6]]);
    const t = transpose(a);
    expect(tolist(t)).toEqual([[1, 4], [2, 5], [3, 6]]);
  });
});

// =========================================================================
// Additional edge case coverage
// =========================================================================

describe('Reduction free functions — edge cases', () => {
  it('sum on empty array returns 0', () => {
    const a = zeros([0]);
    expect(sum(a)).toBe(0);
  });

  it('prod on empty array returns 1', () => {
    const a = zeros([0]);
    expect(prod(a)).toBe(1);
  });

  it('sum on transposed array', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const t = a.T; // shape [3, 2]
    expect(sum(t)).toBe(21);
  });

  it('mean on 0-d', () => {
    const a = array([7], []);
    expect(mean(a)).toBe(7);
  });

  it('min on 0-d', () => {
    const a = array([42], []);
    expect(min(a)).toBe(42);
  });

  it('max on 0-d', () => {
    const a = array([42], []);
    expect(max(a)).toBe(42);
  });

  it('argmin on 0-d returns 0', () => {
    const a = array([99], []);
    expect(argmin(a)).toBe(0);
  });

  it('argmax on 0-d returns 0', () => {
    const a = array([99], []);
    expect(argmax(a)).toBe(0);
  });

  it('nansum all-NaN returns 0', () => {
    const a = array([NaN, NaN], [2]);
    expect(nansum(a)).toBe(0);
  });

  it('nanmean all-NaN returns NaN', () => {
    const a = array([NaN, NaN], [2]);
    expect(nanmean(a)).toBeNaN();
  });

  it('sum axis with negative axis', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = sum(a, { axis: -1 }); // last axis
    expect(r.shape).toEqual([2]);
    expect(items(r)).toEqual([6, 15]);
  });
});

describe('where_ — edge cases', () => {
  it('where_ on transposed arrays', () => {
    const cond = array([1, 0, 0, 1], [2, 2], 'bool');
    const x = array([10, 20, 30, 40], [2, 2]);
    const y = zeros([2, 2]);
    // Use transposed x and y
    const r = where_(cond, x.T, y.T);
    // cond = [[1,0],[0,1]], x.T = [[10,30],[20,40]], y.T = [[0,0],[0,0]]
    expect(items(r)).toEqual([10, 0, 0, 40]);
  });

  it('where_ empty arrays', () => {
    const cond = array([], [0], 'bool');
    const x = zeros([0]);
    const y = zeros([0]);
    const r = where_(cond, x, y);
    expect(r.shape).toEqual([0]);
    expect(r.size).toBe(0);
  });

  it('where_ NaN in x/y passes through', () => {
    const cond = array([1, 0], [2], 'bool');
    const x = array([NaN, 2], [2]);
    const y = array([3, NaN], [2]);
    const r = where_(cond, x, y);
    const vals = items(r);
    expect(vals[0]).toBeNaN();
    expect(vals[1]).toBeNaN();
  });
});

describe('clip — edge cases', () => {
  it('clip on transposed 2D', () => {
    const a = array([1, 10, 5, -3], [2, 2]);
    const t = a.T; // [[1, 5], [10, -3]]
    const r = t.clip(0, 8);
    expect(r.shape).toEqual([2, 2]);
    expect(items(r)).toEqual([1, 5, 8, 0]);
  });

  it('clipArray on sliced array', () => {
    const a = arange(10);
    const s = a.sliceAxis(0, 2, 7); // [2, 3, 4, 5, 6]
    const r = clipArray(s, 3, 5);
    expect(items(r)).toEqual([3, 3, 4, 5, 5]);
  });

  it('clip empty array', () => {
    const a = zeros([0]);
    const r = a.clip(0, 1);
    expect(r.shape).toEqual([0]);
    expect(r.size).toBe(0);
  });
});

describe('tolist — edge cases', () => {
  it('tolist on sliced array', () => {
    const a = arange(6);
    const s = a.sliceAxis(0, 1, 4); // [1, 2, 3]
    expect(tolist(s)).toEqual([1, 2, 3]);
  });

  it('tolist on 2D sliced', () => {
    const a = array([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
    const s = a.sliceAxis(0, 0, 2); // first 2 rows
    expect(tolist(s)).toEqual([[1, 2, 3], [4, 5, 6]]);
  });

  it('tolist on zero-size 2D', () => {
    const a = zeros([0, 3]);
    expect(tolist(a)).toEqual([]);
  });
});

describe('arrayNested — edge cases', () => {
  it('non-array non-number throws', () => {
    expect(() => arrayNested('hello' as any)).toThrow();
  });

  it('deeply nested 4D', () => {
    const data = [[[[1, 2], [3, 4]], [[5, 6], [7, 8]]]];
    const a = arrayNested(data);
    expect(a.shape).toEqual([1, 2, 2, 2]);
    expect(items(a)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('single-element nested', () => {
    const a = arrayNested([[1]]);
    expect(a.shape).toEqual([1, 1]);
    expect(items(a)).toEqual([1]);
  });
});

describe('toString — edge cases', () => {
  it('float values show decimal', () => {
    const a = array([1.5, 2.5], [2]);
    const s = a.toString();
    expect(s).toContain('1.5');
    expect(s).toContain('2.5');
  });

  it('NaN and Infinity in toString', () => {
    const a = array([NaN, Infinity, -Infinity], [3]);
    const s = a.toString();
    expect(s).toContain('nan');
    expect(s).toContain('inf');
    expect(s).toContain('-inf');
  });

  it('toString on transposed array', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const t = a.T;
    const s = t.toString();
    expect(s).toContain('array(');
    // Transposed: [[1,3],[2,4]]
    expect(s).toContain('1');
    expect(s).toContain('3');
  });
});

describe('Creation helpers — edge cases', () => {
  it('fullLike with dtype override', () => {
    const a = array([1, 2, 3], [3], 'int32');
    const f = fullLike(a, 99, 'float64');
    expect(f.dtype).toBe('float64');
    expect(f.shape).toEqual([3]);
  });

  it('emptyLike with dtype override', () => {
    const a = array([1, 2], [2], 'int32');
    const e = emptyLike(a, 'float32');
    expect(e.dtype).toBe('float32');
    expect(e.shape).toEqual([2]);
  });

  it('zerosLike on transposed array', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const z = zerosLike(a.T);
    expect(z.shape).toEqual([3, 2]);
    expect(z.dtype).toBe('float64');
    expect(items(z)).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

// =========================================================================
// Phase 5 audit — additional coverage
// =========================================================================

describe('Reduction free functions — negative axis for all ops', () => {
  it('mean axis -1', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = mean(a, { axis: -1 });
    expect(r.shape).toEqual([2]);
    expect(items(r)).toEqual([2, 5]);
  });

  it('min axis -1', () => {
    const a = array([3, 1, 4, 2, 7, 5], [2, 3]);
    const r = min(a, { axis: -1 });
    expect(items(r)).toEqual([1, 2]);
  });

  it('max axis -1', () => {
    const a = array([3, 1, 4, 2, 7, 5], [2, 3]);
    const r = max(a, { axis: -1 });
    expect(items(r)).toEqual([4, 7]);
  });

  it('prod axis -1', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const r = prod(a, { axis: -1 });
    expect(items(r)).toEqual([2, 12]);
  });

  it('argmin axis -1', () => {
    const a = array([3, 1, 4, 2], [2, 2]);
    const r = argmin(a, { axis: -1 });
    // row 0: [3,1] → min at index 1; row 1: [4,2] → min at index 1
    expect(items(r)).toEqual([1, 1]);
  });

  it('argmax axis -1', () => {
    const a = array([3, 1, 4, 2], [2, 2]);
    const r = argmax(a, { axis: -1 });
    expect(items(r)).toEqual([0, 0]);
  });
});

describe('NaN-aware reductions — axis + keepdims', () => {
  it('nansum axis with keepdims', () => {
    const a = array([1, NaN, 3, 4, NaN, 6], [2, 3]);
    const r = nansum(a, { axis: 1, keepdims: true });
    expect(r.shape).toEqual([2, 1]);
    expect(items(r)).toEqual([4, 10]);
  });

  it('nanmean axis', () => {
    const a = array([1, NaN, 3, 4, NaN, 6], [2, 3]);
    const r = nanmean(a, { axis: 1 });
    expect(r.shape).toEqual([2]);
    expect(items(r)).toEqual([2, 5]);
  });

  it('nanmin axis', () => {
    const a = array([NaN, 5, 2, 3, NaN, 1], [2, 3]);
    const r = nanmin(a, { axis: 1 });
    expect(items(r)).toEqual([2, 1]);
  });

  it('nanmax axis', () => {
    const a = array([NaN, 5, 2, 3, NaN, 8], [2, 3]);
    const r = nanmax(a, { axis: 1 });
    expect(items(r)).toEqual([5, 8]);
  });

  it('nansum negative axis', () => {
    const a = array([1, NaN, 3, 4], [2, 2]);
    const r = nansum(a, { axis: -1 });
    expect(items(r)).toEqual([1, 7]);
  });
});

describe('Creation helpers — value verification', () => {
  it('onesLike values are all 1', () => {
    const a = array([5, 6, 7], [3]);
    const o = onesLike(a);
    expect(items(o)).toEqual([1, 1, 1]);
  });

  it('fullLike with dtype override verifies values', () => {
    const a = array([1, 2, 3], [3], 'int32');
    const f = fullLike(a, 99, 'float64');
    expect(items(f)).toEqual([99, 99, 99]);
  });

  it('emptyLike values are all 0', () => {
    const a = array([1, 2, 3], [3], 'float32');
    const e = emptyLike(a);
    expect(items(e)).toEqual([0, 0, 0]);
  });

  it('onesLike on 0-d', () => {
    const a = array([5], []);
    const o = onesLike(a);
    expect(o.shape).toEqual([]);
    expect(o.item([])).toBe(1);
  });

  it('fullLike on 0-d', () => {
    const a = array([5], []);
    const f = fullLike(a, 42);
    expect(f.shape).toEqual([]);
    expect(f.item([])).toBe(42);
  });
});

describe('tolist — additional edge cases', () => {
  it('tolist on zero-inner-dim 2D ([2,0])', () => {
    const a = zeros([2, 0]);
    expect(tolist(a)).toEqual([[], []]);
  });

  it('tolist on float32 array', () => {
    const a = array([1, 2, 3], [3], 'float32');
    const result = tolist(a);
    expect(result).toEqual([1, 2, 3]);
  });

  it('tolist on single-element array', () => {
    const a = array([99], [1]);
    expect(tolist(a)).toEqual([99]);
  });

  it('tolist on reshaped array', () => {
    const a = reshape(arange(6), [2, 3]);
    expect(tolist(a)).toEqual([[0, 1, 2], [3, 4, 5]]);
  });
});

describe('toString — bool dtype (True/False)', () => {
  it('1-d bool array shows True/False', () => {
    const a = array([1, 0, 1], [3], 'bool');
    const s = a.toString();
    expect(s).toContain('True');
    expect(s).toContain('False');
    expect(s).toContain("dtype='bool'");
  });

  it('2-d bool array shows True/False', () => {
    const a = array([1, 0, 0, 1], [2, 2], 'bool');
    const s = a.toString();
    expect(s).toContain('True');
    expect(s).toContain('False');
  });

  it('0-d bool shows True', () => {
    const a = array([1], [], 'bool');
    const s = a.toString();
    expect(s).toContain('True');
  });

  it('0-d bool shows False', () => {
    const a = array([0], [], 'bool');
    const s = a.toString();
    expect(s).toContain('False');
  });
});

describe('clipArray — null bounds', () => {
  it('clipArray with min only', () => {
    const a = array([-5, 0, 5], [3]);
    const r = clipArray(a, 0, null);
    expect(items(r)).toEqual([0, 0, 5]);
  });

  it('clipArray with max only', () => {
    const a = array([-5, 0, 5], [3]);
    const r = clipArray(a, null, 0);
    expect(items(r)).toEqual([-5, 0, 0]);
  });

  it('clipArray no bounds throws', () => {
    const a = array([1], [1]);
    expect(() => clipArray(a, null, null)).toThrow();
  });
});

describe('Free function utilities — edge cases', () => {
  it('transpose on 1-D is no-op', () => {
    const a = arange(5);
    const t = transpose(a);
    expect(t.shape).toEqual([5]);
  });

  it('transpose on 0-D', () => {
    const a = array([42], []);
    const t = transpose(a);
    expect(t.shape).toEqual([]);
    expect(t.item([])).toBe(42);
  });

  it('flatten on 0-D', () => {
    const a = array([42], []);
    const f = flatten(a);
    expect(f.shape).toEqual([1]);
    expect(items(f)).toEqual([42]);
  });

  it('reshape with -1', () => {
    const a = arange(6);
    const r = reshape(a, [2, -1]);
    expect(r.shape).toEqual([2, 3]);
  });

  it('flatten on transposed array', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const f = flatten(a.T);
    expect(f.shape).toEqual([6]);
    expect(items(f)).toEqual([1, 4, 2, 5, 3, 6]);
  });
});

describe('inferShapeAndFlatten — additional edge cases', () => {
  it('empty nested [[]] gives shape [1, 0]', () => {
    const { flat, shape } = inferShapeAndFlatten([[]]);
    expect(flat).toEqual([]);
    expect(shape).toEqual([1, 0]);
  });

  it('deeply empty [[[]]] gives shape [1, 1, 0]', () => {
    const { flat, shape } = inferShapeAndFlatten([[[]]]);
    expect(flat).toEqual([]);
    expect(shape).toEqual([1, 1, 0]);
  });

  it('single number nested [[42]] gives shape [1, 1]', () => {
    const { flat, shape } = inferShapeAndFlatten([[42]]);
    expect(flat).toEqual([42]);
    expect(shape).toEqual([1, 1]);
  });
});

describe('arrayNested — additional edge cases', () => {
  it('nested empty [[]] gives shape [1, 0]', () => {
    const a = arrayNested([[]]);
    expect(a.shape).toEqual([1, 0]);
    expect(a.size).toBe(0);
  });

  it('single number gives 0-d', () => {
    const a = arrayNested(0);
    expect(a.shape).toEqual([]);
    expect(a.ndim).toBe(0);
    expect(a.item([])).toBe(0);
  });

  it('negative values', () => {
    const a = arrayNested([-1, -2, -3]);
    expect(items(a)).toEqual([-1, -2, -3]);
  });

  it('float values', () => {
    const a = arrayNested([1.5, 2.5, 3.5]);
    expect(items(a)).toEqual([1.5, 2.5, 3.5]);
  });
});

describe('Integration — Phase 5 patterns', () => {
  it('arrayNested → clip → tolist', () => {
    const a = arrayNested([[-3, 0, 5], [10, -1, 3]]);
    const clipped = a.clip(0, 5);
    expect(tolist(clipped)).toEqual([[0, 0, 5], [5, 0, 3]]);
  });

  it('arrayNested → sum axis → tolist', () => {
    const a = arrayNested([[1, 2], [3, 4], [5, 6]]);
    const s = sum(a, { axis: 0 });
    expect(tolist(s)).toEqual([9, 12]);
  });

  it('where_ + onesLike pattern', () => {
    const a = arrayNested([1, 5, 3, 7, 2]);
    const thresh = arrayNested([3, 3, 3, 3, 3]);
    const cond = greater(a, thresh);
    const r = where_(cond, a, onesLike(a));
    expect(items(r)).toEqual([1, 5, 1, 7, 1]);
  });

  it('reshape → mean axis → item', () => {
    const a = reshape(arange(12), [3, 4]);
    const m = mean(a, { axis: 1 });
    expect(m.shape).toEqual([3]);
    expect(m.item([0])).toBe(1.5);
    expect(m.item([1])).toBe(5.5);
    expect(m.item([2])).toBe(9.5);
  });

  it('nanmean on mixed NaN → tolist', () => {
    const a = arrayNested([1, NaN, 3, NaN]);
    expect(nanmean(a)).toBe(2);
    expect(nansum(a)).toBe(4);
  });

  it('tolist free function matches arrayNested round-trip for 3D', () => {
    const data = [[[1, 2], [3, 4]], [[5, 6], [7, 8]]];
    const a = arrayNested(data);
    const result = tolist(a);
    expect(result).toEqual(data);
  });
});

// =========================================================================
// Phase 6 — Loader, tier, and API surface completeness
// =========================================================================

describe('Phase 6 — Loader & tier', () => {
  it('tier matches the active binding', () => {
    // In dev/CI native jobs tier is 'native'; in CI test-wasm job tier is 'wasm'.
    // Both are valid — this test verifies the loader resolved to one of them.
    expect(['native', 'wasm']).toContain(tier);
  });

  it('tier is a string', () => {
    expect(typeof tier).toBe('string');
    expect(['native', 'wasm']).toContain(tier);
  });

  it('wasmTierFlavor matches the tier contract', () => {
    if (tier === 'native') {
      expect(wasmTierFlavor).toBeNull();
      return;
    }

    expect(['relaxed-simd', 'simd', 'scalar']).toContain(wasmTierFlavor);
  });

  it('linalgBackendConfig reports compiled backend descriptors', () => {
    const cfg = linalgBackendConfig as unknown;
    if (typeof cfg !== 'function') {
      return;
    }
    const resolved = (cfg as () => { matmul: string; decomposition: string })();
    expect(typeof resolved.matmul).toBe('string');
    expect(typeof resolved.decomposition).toBe('string');
    expect(resolved.matmul.length).toBeGreaterThan(0);
    expect(resolved.decomposition.length).toBeGreaterThan(0);
  });
});

describe('Phase 6 — Loader re-exports are all defined', () => {
  it('NdArray class is defined', () => {
    expect(NdArray).toBeDefined();
    expect(typeof NdArray).toBe('function');
  });

  it('creation functions are all defined', () => {
    expect(typeof zeros).toBe('function');
    expect(typeof ones).toBe('function');
    expect(typeof empty).toBe('function');
    expect(typeof full).toBe('function');
    expect(typeof array).toBe('function');
    expect(typeof arange).toBe('function');
    expect(typeof linspace).toBe('function');
    expect(typeof fromFloat64Array).toBe('function');
    expect(typeof fromInt32Array).toBe('function');
  });

  it('scalar reduction binding exports are defined and return correct values', () => {
    expect(typeof sumAllScalar).toBe('function');
    expect(typeof meanAllScalar).toBe('function');
    expect(typeof minAllScalar).toBe('function');
    expect(typeof maxAllScalar).toBe('function');

    const a = array([3, 1, 4, 2], [2, 2]);
    expect(sumAllScalar(a)).toBe(10);
    expect(meanAllScalar(a)).toBe(2.5);
    expect(minAllScalar(a)).toBe(1);
    expect(maxAllScalar(a)).toBe(4);
  });

  it('binary ufuncs are all defined', () => {
    expect(typeof add).toBe('function');
    expect(typeof addScalar).toBe('function');
    expect(typeof subtract).toBe('function');
    expect(typeof subtractScalar).toBe('function');
    expect(typeof multiply).toBe('function');
    expect(typeof multiplyScalar).toBe('function');
    expect(typeof divide).toBe('function');
    expect(typeof divideScalar).toBe('function');
    expect(typeof power).toBe('function');
    expect(typeof powerScalar).toBe('function');
  });

  it('unary ufuncs are all defined', () => {
    expect(typeof negative).toBe('function');
    expect(typeof abs).toBe('function');
    expect(typeof sqrt).toBe('function');
    expect(typeof exp).toBe('function');
    expect(typeof log).toBe('function');
  });

  it('comparison ufuncs are all defined', () => {
    expect(typeof equal).toBe('function');
    expect(typeof notEqual).toBe('function');
    expect(typeof less).toBe('function');
    expect(typeof lessEqual).toBe('function');
    expect(typeof greater).toBe('function');
    expect(typeof greaterEqual).toBe('function');
  });

  it('linear algebra functions are all defined', () => {
    expect(typeof dot).toBe('function');
    expect(typeof matmul).toBe('function');
    expect(typeof outer).toBe('function');
    expect(typeof tensordot).toBe('function');
    expect(typeof kron).toBe('function');
    expect(typeof cross).toBe('function');
  });

  it('conditional & clipping are all defined', () => {
    expect(typeof where_).toBe('function');
    expect(typeof clipArray).toBe('function');
  });

  it('NdArray instance has all expected methods', () => {
    const a = arange(6).reshape([2, 3]);
    // Properties
    expect(a.shape).toEqual([2, 3]);
    expect(a.ndim).toBe(2);
    expect(typeof a.size).toBe('number');
    expect(typeof a.nbytes).toBe('number');
    expect(typeof a.dtype).toBe('string');
    expect(typeof a.isView).toBe('boolean');
    expect(typeof a.isCContiguous).toBe('boolean');
    expect(typeof a.isFContiguous).toBe('boolean');
    // Methods
    expect(typeof a.reshape).toBe('function');
    expect(typeof a.copy).toBe('function');
    expect(typeof a.item).toBe('function');
    expect(typeof a.toString).toBe('function');
    expect(typeof a.tolistFlat).toBe('function');
    expect(typeof a.clip).toBe('function');
    expect(typeof a.astype).toBe('function');
    expect(typeof a.sliceAxis).toBe('function');
    expect(typeof a.indexAxis).toBe('function');
    expect(typeof a.flatten).toBe('function');
    expect(typeof a.toF64Array).toBe('function');
    // Indexing methods
    expect(typeof a.getItem).toBe('function');
    expect(typeof a.getItemSpecs).toBe('function');
    expect(typeof a.booleanMask).toBe('function');
    expect(typeof a.take).toBe('function');
    expect(typeof a.setItemScalar).toBe('function');
    expect(typeof a.setSliceScalar).toBe('function');
    expect(typeof a.setSliceArray).toBe('function');
    expect(typeof a.setBooleanMaskScalar).toBe('function');
    // Reduction methods
    expect(typeof a.sumAll).toBe('function');
    expect(typeof a.sumAxis).toBe('function');
    expect(typeof a.meanAll).toBe('function');
    expect(typeof a.meanAxis).toBe('function');
    expect(typeof a.minAll).toBe('function');
    expect(typeof a.minAxis).toBe('function');
    expect(typeof a.maxAll).toBe('function');
    expect(typeof a.maxAxis).toBe('function');
    expect(typeof a.argminAll).toBe('function');
    expect(typeof a.argminAxis).toBe('function');
    expect(typeof a.argmaxAll).toBe('function');
    expect(typeof a.argmaxAxis).toBe('function');
    expect(typeof a.prodAll).toBe('function');
    expect(typeof a.prodAxis).toBe('function');
    // NaN-aware reductions
    expect(typeof a.nansumAll).toBe('function');
    expect(typeof a.nansumAxis).toBe('function');
    expect(typeof a.nanmeanAll).toBe('function');
    expect(typeof a.nanmeanAxis).toBe('function');
    expect(typeof a.nanminAll).toBe('function');
    expect(typeof a.nanminAxis).toBe('function');
    expect(typeof a.nanmaxAll).toBe('function');
    expect(typeof a.nanmaxAxis).toBe('function');
    // View properties
    expect(typeof a.sharesMemory).toBe('function');
    expect(typeof a.bufferPtr).toBe('function');
    expect(typeof a.shapeStr).toBe('function');

    const maybeMetadata = a as unknown as {
      metadata?: () => {
        shape: number[];
        strides: number[];
        dtype: string;
        ndim: number;
        size: number;
        nbytes: number;
        itemSize: number;
        isView: boolean;
        isCContiguous: boolean;
        isFContiguous: boolean;
      };
    };
    if (typeof maybeMetadata.metadata === 'function') {
      const metadata = maybeMetadata.metadata();
      expect(metadata.shape).toEqual([2, 3]);
      expect(metadata.strides).toEqual([3, 1]);
      expect(metadata.dtype).toBe('float64');
      expect(metadata.ndim).toBe(2);
      expect(metadata.size).toBe(6);
      expect(metadata.nbytes).toBe(48);
      expect(metadata.itemSize).toBe(8);
      expect(metadata.isView).toBe(true);
      expect(metadata.isCContiguous).toBe(true);
      expect(metadata.isFContiguous).toBe(false);
    }
  });

  it('shape returns a regular Array (not TypedArray)', () => {
    const a = arange(6).reshape([2, 3]);
    expect(Array.isArray(a.shape)).toBe(true);
  });

  it('strides returns a regular Array (not TypedArray)', () => {
    const a = arange(6).reshape([2, 3]);
    expect(Array.isArray(a.strides)).toBe(true);
  });

  it('toF64Array returns a regular Array (not TypedArray)', () => {
    const a = array([1, 2, 3], [3]);
    const result = a.toF64Array();
    expect(Array.isArray(result)).toBe(true);
  });

  it('toF64View provides a live view only when the active array tier supports it', () => {
    const a = array([1, 2, 3], [3], 'float64');
    const maybe = a as unknown as { toF64View?: () => Float64Array | null };
    if (typeof maybe.toF64View !== 'function') {
      return;
    }

    const result = maybe.toF64View();

    if (result !== null) {
      result[1] = 42;
      expect(a.item([1])).toBe(42);
    } else {
      // Non-viewable layouts/dtypes return null.
      expect(result).toBeNull();
    }
  });

  it('native toF64View does not expose Rust-owned storage', () => {
    if (tier !== 'native') return;

    const a = fromFloat64Array(new Float64Array([1, 2, 3]), [3]);
    const maybe = a as unknown as { toF64View?: () => Float64Array | null };
    expect(typeof maybe.toF64View).toBe('function');
    expect(maybe.toF64View?.()).toBeNull();
  });

  it('tolistFlat returns a regular Array (not TypedArray)', () => {
    const a = array([1, 2, 3], [3]);
    const result = a.tolistFlat();
    expect(Array.isArray(result)).toBe(true);
  });

  it('all loader exports produce correct results (smoke test)', () => {
    const a = arange(4);
    const b = ones([4]);
    // Binary ufuncs
    expect(items(add(a, b))).toEqual([1, 2, 3, 4]);
    expect(items(subtract(a, b))).toEqual([-1, 0, 1, 2]);
    expect(items(multiply(a, b))).toEqual([0, 1, 2, 3]);
    // Scalar variants
    expect(items(addScalar(a, 10))).toEqual([10, 11, 12, 13]);
    expect(items(subtractScalar(a, 1))).toEqual([-1, 0, 1, 2]);
    expect(items(multiplyScalar(a, 2))).toEqual([0, 2, 4, 6]);
    expect(items(divideScalar(a, 2))).toEqual([0, 0.5, 1, 1.5]);
    expect(items(powerScalar(a, 2))).toEqual([0, 1, 4, 9]);
    // Unary
    expect(items(negative(b))).toEqual([-1, -1, -1, -1]);
    expect(items(abs(negative(b)))).toEqual([1, 1, 1, 1]);
    expect(items(sqrt(array([0, 1, 4, 9], [4])))).toEqual([0, 1, 2, 3]);
    // Comparisons
    expect(items(less(a, b))).toEqual([1, 0, 0, 0]);
    expect(items(lessEqual(a, b))).toEqual([1, 1, 0, 0]);
    expect(items(notEqual(a, b))).toEqual([1, 0, 1, 1]);
    expect(items(greaterEqual(a, b))).toEqual([0, 1, 1, 1]);
    // Linear algebra
    const d = dot(a, b);
    expect(d.item([])).toBe(6); // 0+1+2+3
    expect(items(outer(array([1, 2], [2]), array([3, 4], [2])))).toEqual([3, 4, 6, 8]);
    expect(items(tensordot(array([1, 2, 3, 4], [2, 2]), array([5, 6, 7, 8], [2, 2]), 1))).toEqual([19, 22, 43, 50]);
    expect(items(kron(array([1, 0, 0, 1], [2, 2]), array([1, 2, 3, 4], [2, 2])))).toEqual([1, 2, 0, 0, 3, 4, 0, 0, 0, 0, 1, 2, 0, 0, 3, 4]);
    expect(items(cross(array([1, 0, 0], [3]), array([0, 1, 0], [3])))).toEqual([0, 0, 1]);
    // Creation
    expect(empty([2]).shape).toEqual([2]);
    expect(items(linspace(0, 1, 3))).toEqual([0, 0.5, 1]);
    expect(items(fromFloat64Array(new Float64Array([1, 2]), [2]))).toEqual([1, 2]);
    expect(items(fromInt32Array(new Int32Array([10, 20]), [2]))).toEqual([10, 20]);
  });

  it('binary ufuncs support opts.out (NumPy-style out parameter)', () => {
    const a = array([8, 6, 4], [3]);
    const b = array([2, 3, 4], [3]);

    const addOut = zeros([3]);
    const subOut = zeros([3]);
    const mulOut = zeros([3]);
    const divOut = zeros([3]);

    expect(add(a, b, { out: addOut })).toBe(addOut);
    expect(subtract(a, b, { out: subOut })).toBe(subOut);
    expect(multiply(a, b, { out: mulOut })).toBe(mulOut);
    expect(divide(a, b, { out: divOut })).toBe(divOut);

    expect(items(addOut)).toEqual([10, 9, 8]);
    expect(items(subOut)).toEqual([6, 3, 0]);
    expect(items(mulOut)).toEqual([16, 18, 16]);
    expect(items(divOut)).toEqual([4, 2, 1]);
  });

  it('cumsum/cumprod support opts.out and return the provided buffer', () => {
    const a = array([1, 2, 3, 4], [4]);
    const csumOut = zeros([4]);
    const cprodOut = zeros([4]);

    expect(cumsum(a, { out: csumOut })).toBe(csumOut);
    expect(cumprod(a, { out: cprodOut })).toBe(cprodOut);

    expect(items(csumOut)).toEqual([1, 3, 6, 10]);
    expect(items(cprodOut)).toEqual([1, 2, 6, 24]);
  });

  it('cumulative direct writers report eligibility and preserve dtype arithmetic', () => {
    const floatInput = array([16_777_216, 1, 1], [3], 'float32');
    const floatOut = zeros([3], 'float32');
    expect(typeof floatInput.cumsumInto).toBe('function');
    expect(floatInput.cumsumInto!(floatOut)).toBe(true);
    expect(items(floatOut)).toEqual([16_777_216, 16_777_216, 16_777_216]);

    const intInput = array([2_147_483_647, 1, 1], [3], 'int32');
    const intOut = zeros([3], 'int32');
    expect(cumsum(intInput, { out: intOut })).toBe(intOut);
    expect(items(intOut)).toEqual([2_147_483_647, -2_147_483_648, -2_147_483_647]);

    const productInput = array([2_147_483_647, 2], [2], 'int32');
    const productOut = zeros([2], 'int32');
    expect(cumprod(productInput, { out: productOut })).toBe(productOut);
    expect(items(productOut)).toEqual([2_147_483_647, -2]);
  });

  it('cumulative opts.out falls back safely for aliases and strided outputs', () => {
    const aliased = array([1, 2, 10, 20], [2, 2]);
    expect(aliased.cumsumInto!(aliased, 1)).toBe(false);
    expect(cumsum(aliased, { axis: 1, out: aliased })).toBe(aliased);
    expect(items(aliased)).toEqual([1, 3, 10, 30]);

    const input = array([1, 2, 10, 20], [2, 2]);
    const owner = zeros([2, 2]);
    const stridedOut = owner.T;
    expect(input.cumsumInto!(stridedOut, 1)).toBe(false);
    expect(cumsum(input, { axis: 1, out: stridedOut })).toBe(stridedOut);
    expect(items(stridedOut)).toEqual([1, 3, 10, 30]);
    expect(items(owner)).toEqual([1, 10, 3, 30]);

    const uintInput = array([1, 2, 3], [3], 'uint8');
    const uintOut = zeros([3], 'uint8');
    expect(uintInput.cumsumInto!(uintOut)).toBe(false);
    expect(cumsum(uintInput, { out: uintOut })).toBe(uintOut);
    expect(items(uintOut)).toEqual([1, 3, 6]);
  });

  it('cumsum rejects opts.out with mismatched shape', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const badOut = zeros([2, 2]);
    expect(() => cumsum(a, { out: badOut })).toThrow(/out shape mismatch/);
  });

  it('fma computes a*b+c in one call', () => {
    const a = array([1, 2, 3], [3]);
    const b = array([10, 20, 30], [3]);
    const c = array([5, 6, 7], [3]);

    const out = fma(a, b, c) as InstanceType<typeof NdArray>;
    expect(out.shape).toEqual([3]);
    expect(items(out)).toEqual([15, 46, 97]);

    const chained = add(multiply(a, b), c) as InstanceType<typeof NdArray>;
    expect(items(out)).toEqual(items(chained));
  });
});

// =========================================================================
// Phase 6 Audit v7 — cross-tier return type contracts
// =========================================================================

describe('Phase 6 — Return type contracts (cross-tier safety)', () => {
  it('shape elements are plain numbers', () => {
    const a = zeros([3, 4, 5]);
    for (const dim of a.shape) {
      expect(typeof dim).toBe('number');
    }
  });

  it('strides elements are plain numbers', () => {
    const a = arange(24).reshape([2, 3, 4]);
    for (const s of a.strides) {
      expect(typeof s).toBe('number');
    }
  });

  it('shape is immutable and not user-mutable through cache', () => {
    const a = arange(6).reshape([2, 3]);
    const shape = a.shape as unknown as number[];
    expect(() => { shape[0] = 999; }).toThrow();
    expect(a.shape).toEqual([2, 3]);
  });

  it('strides is immutable and not user-mutable through cache', () => {
    const a = arange(6).reshape([2, 3]);
    const strides = a.strides as unknown as number[];
    expect(() => { strides[0] = 999; }).toThrow();
    expect(a.strides).toEqual([3, 1]);
  });

  it('tolistFlat elements are plain numbers', () => {
    const a = array([1.5, 2.5, 3.5], [3]);
    const flat = a.tolistFlat();
    expect(flat.length).toBe(3);
    for (const v of flat) {
      expect(typeof v).toBe('number');
    }
  });

  it('toF64Array elements are plain numbers', () => {
    const a = array([10, 20, 30], [3], 'int32');
    const arr = a.toF64Array();
    expect(arr.length).toBe(3);
    for (const v of arr) {
      expect(typeof v).toBe('number');
    }
  });

  it('size returns a plain number', () => {
    const a = zeros([10, 20]);
    expect(typeof a.size).toBe('number');
    expect(a.size).toBe(200);
  });

  it('nbytes returns a plain number', () => {
    const a = zeros([10], 'float64');
    expect(typeof a.nbytes).toBe('number');
    expect(a.nbytes).toBe(80);
  });

  it('item returns a plain number', () => {
    const a = array([42], []);
    const v = a.item([]);
    expect(typeof v).toBe('number');
    expect(v).toBe(42);
  });

  it('sumAll returns a plain number', () => {
    const a = array([1, 2, 3], [3]);
    const v = a.sumAll();
    expect(typeof v).toBe('number');
    expect(v).toBe(6);
  });

  it('fromFloat64Array accepts TypedArray input', () => {
    const typed = new Float64Array([1, 2, 3, 4]);
    const a = fromFloat64Array(typed, [2, 2]);
    expect(a.shape).toEqual([2, 2]);
    expect(items(a)).toEqual([1, 2, 3, 4]);
  });

  it('fromInt32Array accepts TypedArray input', () => {
    const typed = new Int32Array([10, 20, 30]);
    const a = fromInt32Array(typed, [3]);
    expect(a.shape).toEqual([3]);
    expect(a.dtype).toBe('int32');
    expect(items(a)).toEqual([10, 20, 30]);
  });
});

describe('Refactor regressions', () => {
  it('binary ufunc throws for incompatible shapes even when sizes match', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const b = array([10, 20, 30, 40, 50, 60], [6]);
    expect(() => add(a, b)).toThrow(/broadcast together/i);
  });

  it('backend views observe subsequent mutation without a promotion cache', () => {
    const base = array([1, 2, 3, 4, 5], [5]);
    const view = base.getItem('1:4');

    expect(items(view)).toEqual([2, 3, 4]);
    view.setItemScalar([0], 12);
    expect(items(view.copy())).toEqual([12, 3, 4]);
    expect(base.item([1])).toBe(12);
  });
});
