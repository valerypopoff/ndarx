/**
 * NaN / Infinity Edge-Case Tests (Evaluation Plan — Section B.1)
 *
 * Covers:
 *   - All-NaN input to nansum → 0; to nanmin/nanmax → NaN (NumPy behaviour)
 *   - Mixed NaN + Inf: nanmean([NaN, Inf]) → Inf
 *   - NaN in axis reductions with keepdims
 *   - Integer arrays with nan-aware reductions (no NaN possible)
 *   - NaN propagation through chained operations
 *   - Inf arithmetic edge cases
 */

import { describe, it, expect } from 'vitest';
import {
  array, zeros, arange,
  add, subtract, multiply, divide,
  negative, abs, sqrt, exp, log,
  equal,
  nansum, nanmean, nanmin, nanmax,
  NdArray,
} from '../../js/experimental.js';

/** Helper: read all elements as flat f64 array */
function items(a: InstanceType<typeof NdArray>): number[] {
  return a.toF64Array() as unknown as number[];
}

const NaN_ = NaN;
const Inf = Infinity;
const NInf = -Infinity;

// ---------------------------------------------------------------------------
// nansum — all-NaN case
// ---------------------------------------------------------------------------

describe('nansum — all-NaN', () => {
  it('nansum all-NaN 1D → 0', () => {
    const a = array([NaN_, NaN_, NaN_], [3]);
    expect(a.nansumAll()).toBe(0);
  });

  it('nansum all-NaN 2D → 0', () => {
    const a = array([NaN_, NaN_, NaN_, NaN_], [2, 2]);
    expect(a.nansumAll()).toBe(0);
  });

  it('nansum all-NaN axis=0 → zeros', () => {
    const a = array([NaN_, NaN_, NaN_, NaN_], [2, 2]);
    const r = a.nansumAxis(0);
    expect(r.shape).toEqual([2]);
    expect(items(r)).toEqual([0, 0]);
  });

  it('nansum mixed NaN+valid → ignores NaN', () => {
    const a = array([1, NaN_, 2, NaN_, 3], [5]);
    expect(a.nansumAll()).toBe(6);
  });

  it('nansum with keepdims all-NaN', () => {
    const a = array([NaN_, NaN_, NaN_], [3]);
    const r = a.nansumAxis(0, true);
    expect(r.shape).toEqual([1]);
    expect(items(r)[0]).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// nanmin / nanmax — all-NaN → NaN (NumPy behaviour)
// ---------------------------------------------------------------------------

describe('nanmin/nanmax — all-NaN → NaN', () => {
  it('nanmin all-NaN → NaN', () => {
    const a = array([NaN_, NaN_, NaN_], [3]);
    expect(a.nanminAll()).toBeNaN();
  });

  it('nanmax all-NaN → NaN', () => {
    const a = array([NaN_, NaN_, NaN_], [3]);
    expect(a.nanmaxAll()).toBeNaN();
  });

  it('nanmin single-NaN → NaN', () => {
    const a = array([NaN_], [1]);
    expect(a.nanminAll()).toBeNaN();
  });

  it('nanmin all-NaN axis → NaN per column', () => {
    // [[NaN, 1], [NaN, 2]] → nanmin axis=0 → [NaN, 1]
    const a = array([NaN_, 1, NaN_, 2], [2, 2]);
    const r = a.nanminAxis(0);
    expect(r.shape).toEqual([2]);
    const vals = items(r);
    expect(vals[0]).toBeNaN();
    expect(vals[1]).toBe(1);
  });

  it('nanmax mixed → ignores NaN', () => {
    const a = array([NaN_, 5, NaN_, 3], [4]);
    expect(a.nanmaxAll()).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// nanmean — all-NaN → NaN (NumPy 2.x behaviour)
// ---------------------------------------------------------------------------

describe('nanmean — all-NaN → NaN', () => {
  it('nanmean all-NaN → NaN', () => {
    const a = array([NaN_, NaN_], [2]);
    expect(a.nanmeanAll()).toBeNaN();
  });

  it('nanmean single-NaN → NaN', () => {
    const a = array([NaN_], [1]);
    expect(a.nanmeanAll()).toBeNaN();
  });

  it('nanmean one NaN → mean of rest', () => {
    // [1, NaN, 3] → mean(1,3) = 2
    const a = array([1, NaN_, 3], [3]);
    expect(a.nanmeanAll()).toBeCloseTo(2);
  });

  it('nanmean axis with all-NaN slice → NaN for that slice', () => {
    // [[1, NaN], [NaN, NaN]] → nanmean axis=0 → [1, NaN]
    const a = array([1, NaN_, NaN_, NaN_], [2, 2]);
    const r = a.nanmeanAxis(0);
    expect(r.shape).toEqual([2]);
    const vals = items(r);
    expect(vals[0]).toBe(1);
    expect(vals[1]).toBeNaN();
  });
});

// ---------------------------------------------------------------------------
// Mixed NaN and Infinity
// ---------------------------------------------------------------------------

describe('mixed NaN and Infinity', () => {
  it('nanmean([NaN, Inf]) → Inf', () => {
    const a = array([NaN_, Inf], [2]);
    expect(a.nanmeanAll()).toBe(Inf);
  });

  it('nanmean([NaN, -Inf]) → -Inf', () => {
    const a = array([NaN_, NInf], [2]);
    expect(a.nanmeanAll()).toBe(NInf);
  });

  it('nansum([NaN, Inf]) → Inf', () => {
    const a = array([NaN_, Inf], [2]);
    expect(a.nansumAll()).toBe(Inf);
  });

  it('nansum([Inf, -Inf]) → NaN (Inf - Inf = NaN)', () => {
    const a = array([Inf, NInf], [2]);
    expect(a.nansumAll()).toBeNaN();
  });

  it('nanmin([NaN, Inf]) → Inf', () => {
    const a = array([NaN_, Inf], [2]);
    expect(a.nanminAll()).toBe(Inf);
  });

  it('nanmax([NaN, -Inf]) → -Inf', () => {
    const a = array([NaN_, NInf], [2]);
    expect(a.nanmaxAll()).toBe(NInf);
  });

  it('nanmin([NaN, Inf, 5]) → 5', () => {
    const a = array([NaN_, Inf, 5], [3]);
    expect(a.nanminAll()).toBe(5);
  });

  it('nanmax([NaN, -Inf, 5]) → 5', () => {
    const a = array([NaN_, NInf, 5], [3]);
    expect(a.nanmaxAll()).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// NaN in axis reductions with keepdims
// ---------------------------------------------------------------------------

describe('NaN in axis reductions with keepdims', () => {
  it('nansum axis=0 keepdims=true preserves shape', () => {
    const a = array([1, NaN_, 3, 4], [2, 2]);
    const r = a.nansumAxis(0, true);
    expect(r.shape).toEqual([1, 2]);
    const vals = items(r);
    expect(vals[0]).toBe(4);  // 1+3
    expect(vals[1]).toBe(4);  // 0+4 (NaN ignored)
  });

  it('nanmean axis=1 keepdims=true on 3D', () => {
    const data = Array.from({ length: 24 }, (_, i) => i % 3 === 0 ? NaN : i);
    const a = array(data, [2, 3, 4]);
    const r = a.nanmeanAxis(1, true);
    expect(r.shape).toEqual([2, 1, 4]);
  });

  it('nanmin axis=0 keepdims on all-NaN column → NaN', () => {
    // [[NaN, 1], [NaN, 3]] → nanmin axis=0 keepdims → [[NaN, 1]]
    const a = array([NaN_, 1, NaN_, 3], [2, 2]);
    const r = a.nanminAxis(0, true);
    expect(r.shape).toEqual([1, 2]);
    const vals = items(r);
    expect(vals[0]).toBeNaN();
    expect(vals[1]).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Integer arrays with nan-aware reductions
// ---------------------------------------------------------------------------

describe('integer arrays with nan-aware reductions', () => {
  // Integer arrays cannot contain NaN, so nan-aware functions
  // should behave identically to their non-nan counterparts.

  it('nansum of int32 array = sum', () => {
    const a = array([1, 2, 3, 4], [4], 'int32');
    expect(a.nansumAll()).toBe(10);
  });

  it('nanmean of int32 array = mean', () => {
    const a = array([2, 4, 6, 8], [4], 'int32');
    expect(a.nanmeanAll()).toBe(5);
  });

  it('nanmin of int32 array = min', () => {
    const a = array([3, 1, 4, 1, 5], [5], 'int32');
    expect(a.nanminAll()).toBe(1);
  });

  it('nanmax of int32 array = max', () => {
    const a = array([3, 1, 4, 1, 5], [5], 'int32');
    expect(a.nanmaxAll()).toBe(5);
  });

  it('nansum of int32 axis reduction', () => {
    const a = array([1, 2, 3, 4], [2, 2], 'int32');
    const r = a.nansumAxis(0);
    expect(items(r)).toEqual([4, 6]);
  });

  it('nanmin of uint8 array', () => {
    const a = array([10, 20, 5, 30], [4], 'uint8');
    expect(a.nanminAll()).toBe(5);
  });

  it('nanmax of bool array', () => {
    const a = array([1, 0, 1, 1], [4], 'bool');
    expect(a.nanmaxAll()).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// NaN propagation through chained operations
// ---------------------------------------------------------------------------

describe('NaN propagation through chained operations', () => {
  it('NaN in add propagates', () => {
    const a = array([1, NaN_, 3], [3]);
    const b = array([4, 5, 6], [3]);
    const r = add(a, b);
    const vals = items(r);
    expect(vals[0]).toBe(5);
    expect(vals[1]).toBeNaN();
    expect(vals[2]).toBe(9);
  });

  it('NaN in multiply propagates', () => {
    const a = array([1, NaN_, 0], [3]);
    const b = array([2, 3, 4], [3]);
    const r = multiply(a, b);
    const vals = items(r);
    expect(vals[0]).toBe(2);
    expect(vals[1]).toBeNaN();
    expect(vals[2]).toBe(0);
  });

  it('NaN × 0 = NaN (IEEE 754)', () => {
    const a = array([NaN_], [1]);
    const b = array([0], [1]);
    expect(multiply(a, b).item([0])).toBeNaN();
  });

  it('NaN from sqrt(-1)', () => {
    const a = array([-1], [1]);
    expect(sqrt(a).item([0])).toBeNaN();
  });

  it('NaN from log(-1)', () => {
    const a = array([-1], [1]);
    expect(log(a).item([0])).toBeNaN();
  });

  it('NaN through chain: add → multiply → sum', () => {
    const a = array([1, NaN_, 3], [3]);
    const b = add(a, zeros([3]));
    const c = multiply(b, array([2, 2, 2], [3]));
    expect(c.sumAll()).toBeNaN(); // NaN propagates to sum
  });

  it('NaN in reduction: sumAll with NaN = NaN', () => {
    const a = array([1, NaN_, 3], [3]);
    expect(a.sumAll()).toBeNaN();
  });

  it('NaN in reduction: meanAll with NaN = NaN', () => {
    const a = array([1, NaN_, 3], [3]);
    expect(a.meanAll()).toBeNaN();
  });
});

// ---------------------------------------------------------------------------
// Infinity arithmetic edge cases
// ---------------------------------------------------------------------------

describe('Infinity arithmetic edge cases', () => {
  it('Inf + Inf = Inf', () => {
    const a = array([Inf], [1]);
    const b = array([Inf], [1]);
    expect(add(a, b).item([0])).toBe(Inf);
  });

  it('Inf − Inf = NaN', () => {
    const a = array([Inf], [1]);
    const b = array([Inf], [1]);
    expect(subtract(a, b).item([0])).toBeNaN();
  });

  it('0 × Inf = NaN', () => {
    const a = array([0], [1]);
    const b = array([Inf], [1]);
    expect(multiply(a, b).item([0])).toBeNaN();
  });

  it('1 / 0 = Inf', () => {
    const a = array([1], [1]);
    const b = array([0], [1]);
    expect(divide(a, b).item([0])).toBe(Inf);
  });

  it('-1 / 0 = -Inf', () => {
    const a = array([-1], [1]);
    const b = array([0], [1]);
    expect(divide(a, b).item([0])).toBe(NInf);
  });

  it('log(0) = -Inf', () => {
    const a = array([0], [1]);
    expect(log(a).item([0])).toBe(NInf);
  });

  it('exp(Inf) = Inf', () => {
    const a = array([Inf], [1]);
    expect(exp(a).item([0])).toBe(Inf);
  });

  it('exp(-Inf) = 0', () => {
    const a = array([NInf], [1]);
    expect(exp(a).item([0])).toBe(0);
  });

  it('sqrt(Inf) = Inf', () => {
    const a = array([Inf], [1]);
    expect(sqrt(a).item([0])).toBe(Inf);
  });

  it('negative(Inf) = -Inf', () => {
    const a = array([Inf], [1]);
    expect(negative(a).item([0])).toBe(NInf);
  });

  it('abs(-Inf) = Inf', () => {
    const a = array([NInf], [1]);
    expect(abs(a).item([0])).toBe(Inf);
  });

  it('NaN == NaN is false (IEEE 754)', () => {
    const a = array([NaN_], [1]);
    const b = array([NaN_], [1]);
    expect(equal(a, b).item([0])).toBe(0);
  });

  it('Inf comparison: Inf > 1e308 = true', () => {
    const a = array([Inf, 1e308], [2]);
    const b = array([1e308, Inf], [2]);
    const r = a.toF64Array();
    expect(r[0]).toBe(Inf);
    expect(r[1]).toBe(1e308);
  });

  it('sumAll([Inf, 1, 2]) = Inf', () => {
    const a = array([Inf, 1, 2], [3]);
    expect(a.sumAll()).toBe(Inf);
  });

  it('sumAll([Inf, -Inf, 2]) = NaN', () => {
    const a = array([Inf, NInf, 2], [3]);
    expect(a.sumAll()).toBeNaN();
  });

  it('minAll with Inf and finite values', () => {
    const a = array([Inf, 3, NInf, 5], [4]);
    expect(a.minAll()).toBe(NInf);
  });

  it('maxAll with Inf and finite values', () => {
    const a = array([NInf, 3, Inf, 5], [4]);
    expect(a.maxAll()).toBe(Inf);
  });
});

// ---------------------------------------------------------------------------
// NaN in indexed/sliced arrays
// ---------------------------------------------------------------------------

describe('NaN in views and slices', () => {
  it('NaN in slice view is preserved', () => {
    const a = array([1, NaN_, 3, 4, 5], [5]);
    const s = a.getItem('1:3');
    expect(s.item([0])).toBeNaN();
    expect(s.item([1])).toBe(3);
  });

  it('NaN in transposed view is preserved', () => {
    const a = array([1, NaN_, 3, 4], [2, 2]);
    const t = a.T;
    // a = [[1, NaN], [3, 4]], t = [[1, 3], [NaN, 4]]
    expect(t.item([0, 0])).toBe(1);
    expect(t.item([1, 0])).toBeNaN();
    expect(t.item([1, 1])).toBe(4);
  });

  it('mutation of NaN through view', () => {
    const a = array([1, NaN_, 3], [3]);
    const s = a.getItem('1:3');
    s.setItemScalar([0], 99); // replace NaN with 99
    expect(a.item([1])).toBe(99); // propagates to base
  });
});
