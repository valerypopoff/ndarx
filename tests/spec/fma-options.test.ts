import { describe, it, expect } from 'vitest';
import {
  NdArray,
  add,
  multiply,
  arange,
  array,
  zeros,
} from '../../js/experimental.js';
import { fma as fmaWithOpts } from '../../js/ufunc.js';
import { NdArrayLite } from '../../js/ndarray-lite.js';

const fmaAny = fmaWithOpts as any;

function items(a: InstanceType<typeof NdArray>): number[] {
  return a.toF64Array() as unknown as number[];
}

describe('fma options and parity', () => {
  it('matches chained broadcast behavior for no-opts path', () => {
    const a = arange(6).reshape([2, 3]);
    const b = array([2, 3, 4], [3]);
    const c = array([10], []);
    const fused = fmaAny(a, b, c) as InstanceType<typeof NdArray>;
    const chained = add(multiply(a, b), c) as InstanceType<typeof NdArray>;
    expect(fused.shape).toEqual(chained.shape);
    expect(fused.dtype).toBe(chained.dtype);
    expect(items(fused)).toEqual(items(chained));
  });

  it('preserves dtype promotion parity with chained path', () => {
    const a = array([1, 2, 3], [3], 'int32');
    const b = array([0.5, 0.25, 2], [3], 'float32');
    const c = array([4, 5, 6], [3], 'int32');
    const fused = fmaAny(a, b, c) as InstanceType<typeof NdArray>;
    const chained = add(multiply(a, b), c) as InstanceType<typeof NdArray>;
    expect(fused.dtype).toBe(chained.dtype);
    expect(items(fused)).toEqual(items(chained));
  });

  it('handles non-contiguous and empty inputs', () => {
    const base = arange(12).reshape([3, 4]);
    const a = base.getItem('::2, 1:4');
    const b = base.getItem('1:3, 0:3');
    const c = zeros([2, 3]);
    const out = fmaAny(a, b, c) as InstanceType<typeof NdArray>;
    const chained = add(multiply(a, b), c) as InstanceType<typeof NdArray>;
    expect(items(out)).toEqual(items(chained));

    const e = zeros([0]);
    const empty = fmaAny(e, e, e) as InstanceType<typeof NdArray>;
    expect(empty.shape).toEqual([0]);
    expect(empty.size).toBe(0);
  });

  it('supports opts.out and opts.out takes precedence over pooled', () => {
    const a = array([1, 2, 3], [3]);
    const b = array([10, 20, 30], [3]);
    const c = array([4, 5, 6], [3]);
    const out = zeros([3]);
    const returned = fmaAny(a, b, c, { out, pooled: true }) as InstanceType<typeof NdArray>;
    expect(returned).toBe(out);
    expect(items(out)).toEqual([14, 45, 96]);
  });

  it('writes back when opts.out is NdArrayLite', () => {
    const a = array([1, 2, 3], [3]);
    const b = array([10, 20, 30], [3]);
    const c = array([4, 5, 6], [3]);
    const out = (NdArrayLite as any)._fastCreate(new Float64Array(3), [3]);
    const returned = fmaAny(a, b, c, { out }) as InstanceType<typeof NdArray>;
    expect(returned).toBe(out);
    expect(Array.from(out.toF64Array() as unknown as number[])).toEqual([14, 45, 96]);
  });

  it('throws on opts.out shape mismatch', () => {
    const a = array([1, 2, 3], [3]);
    const b = array([4, 5, 6], [3]);
    const c = array([7, 8, 9], [3]);
    const out = zeros([1, 3]);
    expect(() => fmaAny(a, b, c, { out })).toThrow(/out shape mismatch/i);
  });

  it('is alias-safe for out===a/out===b/out===c', () => {
    const seed = array([1, 2, 3], [3]);
    const b = array([10, 20, 30], [3]);
    const c = array([4, 5, 6], [3]);
    const expected = items(add(multiply(seed, b), c) as InstanceType<typeof NdArray>);

    const outA = seed.copy() as InstanceType<typeof NdArray>;
    fmaAny(outA, b, c, { out: outA });
    expect(items(outA)).toEqual(expected);

    const outB = b.copy() as InstanceType<typeof NdArray>;
    fmaAny(seed, outB, c, { out: outB });
    expect(items(outB)).toEqual(expected);

    const outC = c.copy() as InstanceType<typeof NdArray>;
    fmaAny(seed, b, outC, { out: outC });
    expect(items(outC)).toEqual(expected);
  });

  it('is overlap-safe for distinct overlapping views', () => {
    const base = arange(24).reshape([6, 4]);
    const a = base.getItem('0:4, 0:3');
    const b = base.getItem('1:5, 1:4');
    const c = zeros([4, 3]);
    const out = base.getItem('2:6, 0:3');
    const expected = items(add(multiply(a, b), c) as InstanceType<typeof NdArray>);
    fmaAny(a, b, c, { out });
    expect(items(out as InstanceType<typeof NdArray>)).toEqual(expected);
  });

  it('reuses pooled output identity for repeated eligible calls', () => {
    const a = array([1, 2, 3], [3]);
    const b = array([2, 3, 4], [3]);
    const c = array([5, 6, 7], [3]);
    const o1 = fmaAny(a, b, c, { pooled: true }) as InstanceType<typeof NdArray>;
    const o2 = fmaAny(a, b, c, { pooled: true }) as InstanceType<typeof NdArray>;
    expect(o1).toBe(o2);
    expect(items(o2)).toEqual([7, 12, 19]);
  });

  it('keeps no-opts parity on forced kernel path input size (>131072)', () => {
    const n = 131_073;
    const a = arange(n);
    const b = array([2], []);
    const c = array([1], []);
    const fused = fmaAny(a, b, c) as InstanceType<typeof NdArray>;
    const chained = add(multiply(a, b), c) as InstanceType<typeof NdArray>;
    expect(fused.dtype).toBe(chained.dtype);
    expect(fused.shape).toEqual(chained.shape);
    const fv = fused.toF64Array() as unknown as number[];
    const cv = chained.toF64Array() as unknown as number[];
    expect(fv[0]).toBe(cv[0]);
    expect(fv[1]).toBe(cv[1]);
    expect(fv[fv.length - 1]).toBe(cv[cv.length - 1]);
  });
});
