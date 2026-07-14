import { describe, expect, it } from 'vitest';

import {
  NdArray,
  array,
  multiply,
  power,
  sum,
  zeros,
} from '../../js/experimental.js';
import { addScalar, multiplyScalar } from '../../js/experimental.js';

type ArrayInstance = InstanceType<typeof NdArray>;

const values = (a: ArrayInstance): number[] => Array.from(a.toF64Array());

describe('cross-backend numeric contract', () => {
  it('preserves uint32 low bits after modular multiplication', () => {
    const max = array([4_294_967_295], [1], 'uint32');
    const result = multiply(max, max);
    expect(result.dtype).toBe('uint32');
    expect(values(result)).toEqual([1]);
  });

  it('uses the same wrapped int32 power for contiguous and negative-stride inputs', () => {
    const base = array([1, 50_000], [2], 'int32');
    const exponent = array([2, 2], [2], 'int32');
    expect(values(power(base, exponent))).toEqual([1, -1_794_967_296]);

    const reversedBase = base.getItem('::-1');
    const reversedExponent = exponent.getItem('::-1');
    expect(values(power(reversedBase, reversedExponent))).toEqual([
      -1_794_967_296,
      1,
    ]);
  });

  it('uses exact modular arithmetic for scalar and non-contiguous out paths', () => {
    const value = 4_294_967_295;
    const a = array([value, 2], [2], 'uint32');
    expect(values(multiplyScalar(a, value))).toEqual([1, 4_294_967_294]);

    const owner = zeros([2], 'uint32');
    const reversedOut = owner.getItem('::-1');
    const returned = multiply(a, a, { out: reversedOut }) as ArrayInstance;
    expect(returned).toBe(reversedOut);
    expect(values(reversedOut)).toEqual([1, 4]);
    expect(values(owner)).toEqual([4, 1]);
  });

  it('classifies only safe integral JavaScript numbers as weak integers', () => {
    const a = array([1], [1], 'int32');
    expect(addScalar(a, Number.MAX_SAFE_INTEGER).dtype).toBe('int32');
    expect(addScalar(a, Number.MAX_SAFE_INTEGER + 1).dtype).toBe('float64');
    expect(addScalar(a, 1.5).dtype).toBe('float64');
    expect(addScalar(a, Number.POSITIVE_INFINITY).dtype).toBe('float64');
    expect(addScalar(a, Number.NaN).dtype).toBe('float64');
  });

  it('rejects negative integer exponents with the stable core identifier', () => {
    const base = array([2, 3], [2], 'int32');
    const exponent = array([2, -1], [2], 'int32');
    expect(() => power(base, exponent)).toThrow(/NDARX_E_INTEGER_NEGATIVE_POWER/);
  });

  it('rejects integer scalar reductions outside the safe-number contract', () => {
    const unsafeSum = array(
      [Number.MAX_SAFE_INTEGER, 2],
      [2],
      'int64',
    );
    expect(() => sum(unsafeSum)).toThrow(/NDARX_E_INTEGER_REDUCTION_RANGE/);
  });
});
