/**
 * Dtype Promotion Tests (Evaluation Plan — Section B.1)
 *
 * Verifies:
 *   - All 5 binary ufuncs produce the correct result dtype (not just `add`)
 *   - Weak scalar (NEP 50) rules: integer-like scalar keeps array dtype;
 *     fractional scalar promotes to float64
 *   - Divide always produces float64 from integer inputs
 *   - Comparison ops always produce bool
 */

import { describe, it, expect } from 'vitest';
import {
  array,
  add, subtract, multiply, divide, power,
  equal, notEqual, less, lessEqual, greater, greaterEqual,
  NdArray, promote_types,
} from '../../js/experimental.js';
import {
  addScalar,
  divideScalar,
  multiplyScalar,
  powerScalar,
  subtractScalar,
} from '../../js/experimental.js';
import { promoteTypes } from '../../js/experimental-dtype-policy.js';

const PROMOTION_DTYPES = [
  'bool', 'int8', 'int16', 'int32', 'int64', 'uint8', 'uint16', 'uint32', 'uint64',
  'float16', 'float32', 'float64', 'complex64', 'complex128',
] as const;

const EXPECTED_PROMOTION_MATRIX: readonly (readonly string[])[] = [
  ['bool', 'int8', 'int16', 'int32', 'int64', 'uint8', 'uint16', 'uint32', 'uint64', 'float16', 'float32', 'float64', 'complex64', 'complex128'],
  ['int8', 'int8', 'int16', 'int32', 'int64', 'int16', 'int32', 'int64', 'float64', 'float16', 'float32', 'float64', 'complex64', 'complex128'],
  ['int16', 'int16', 'int16', 'int32', 'int64', 'int16', 'int32', 'int64', 'float64', 'float32', 'float32', 'float64', 'complex64', 'complex128'],
  ['int32', 'int32', 'int32', 'int32', 'int64', 'int32', 'int32', 'int64', 'float64', 'float64', 'float64', 'float64', 'complex128', 'complex128'],
  ['int64', 'int64', 'int64', 'int64', 'int64', 'int64', 'int64', 'int64', 'float64', 'float64', 'float64', 'float64', 'complex128', 'complex128'],
  ['uint8', 'int16', 'int16', 'int32', 'int64', 'uint8', 'uint16', 'uint32', 'uint64', 'float16', 'float32', 'float64', 'complex64', 'complex128'],
  ['uint16', 'int32', 'int32', 'int32', 'int64', 'uint16', 'uint16', 'uint32', 'uint64', 'float32', 'float32', 'float64', 'complex64', 'complex128'],
  ['uint32', 'int64', 'int64', 'int64', 'int64', 'uint32', 'uint32', 'uint32', 'uint64', 'float64', 'float64', 'float64', 'complex128', 'complex128'],
  ['uint64', 'float64', 'float64', 'float64', 'float64', 'uint64', 'uint64', 'uint64', 'uint64', 'float64', 'float64', 'float64', 'complex128', 'complex128'],
  ['float16', 'float16', 'float32', 'float64', 'float64', 'float16', 'float32', 'float64', 'float64', 'float16', 'float32', 'float64', 'complex64', 'complex128'],
  ['float32', 'float32', 'float32', 'float64', 'float64', 'float32', 'float32', 'float64', 'float64', 'float32', 'float32', 'float64', 'complex64', 'complex128'],
  ['float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'complex128', 'complex128'],
  ['complex64', 'complex64', 'complex64', 'complex128', 'complex128', 'complex64', 'complex64', 'complex128', 'complex128', 'complex64', 'complex64', 'complex128', 'complex64', 'complex128'],
  ['complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128'],
];

describe('centralized NEP-50 promotion matrix', () => {
  for (let row = 0; row < PROMOTION_DTYPES.length; row += 1) {
    for (let column = 0; column < PROMOTION_DTYPES.length; column += 1) {
      const left = PROMOTION_DTYPES[row];
      const right = PROMOTION_DTYPES[column];
      const expected = EXPECTED_PROMOTION_MATRIX[row][column];
      it(`${left} + ${right} → ${expected}`, () => {
        expect(promoteTypes(left, right)).toBe(expected);
        expect(promote_types(left, right)).toBe(expected);
      });
    }
  }

  it('rejects unknown dtype labels at the centralized owner', () => {
    expect(() => promoteTypes('not-a-dtype', 'float64')).toThrow("unknown dtype 'not-a-dtype'");
    expect(() => promoteTypes('float64', 'not-a-dtype')).toThrow("unknown dtype 'not-a-dtype'");
  });
});

/** Helper: read all elements as flat f64 array */
function items(a: InstanceType<typeof NdArray>): number[] {
  return a.toF64Array() as unknown as number[];
}

// ---------------------------------------------------------------------------
// Binary ufuncs — output dtype for same-dtype inputs
// ---------------------------------------------------------------------------

describe('binary ufuncs — result dtype, same dtype inputs', () => {
  const dtypePairs: Array<[string, number[], string]> = [
    ['int32',   [1, 2],   'int32'],
    ['int64',   [1, 2],   'int64'],
    ['uint8',   [1, 2],   'uint8'],
    ['float32', [1, 2],   'float32'],
    ['float64', [1, 2],   'float64'],
  ];

  for (const [dt, data, expectedDtype] of dtypePairs) {
    const a = () => array(data, [2], dt as any);
    const b = () => array(data, [2], dt as any);

    it(`add(${dt}, ${dt}) → ${expectedDtype}`, () => {
      expect(add(a(), b()).dtype).toBe(expectedDtype);
    });

    it(`subtract(${dt}, ${dt}) → ${expectedDtype}`, () => {
      expect(subtract(a(), b()).dtype).toBe(expectedDtype);
    });

    it(`multiply(${dt}, ${dt}) → ${expectedDtype}`, () => {
      expect(multiply(a(), b()).dtype).toBe(expectedDtype);
    });

    it(`power(${dt}, ${dt}) → ${expectedDtype}`, () => {
      expect(power(a(), b()).dtype).toBe(expectedDtype);
    });
  }
});

// ---------------------------------------------------------------------------
// divide — always float64 from integer inputs
// ---------------------------------------------------------------------------

describe('divide — always produces float64 from integers', () => {
  const intDtypes = ['int8', 'int16', 'int32', 'int64', 'uint8', 'uint16', 'uint32', 'uint64', 'bool'];

  for (const dt of intDtypes) {
    it(`divide(${dt}, ${dt}) → float64`, () => {
      const data = dt === 'bool' ? [1, 0] : [4, 2];
      const a = array(data, [2], dt as any);
      const b = array(data, [2], dt as any);
      expect(divide(a, b).dtype).toBe('float64');
    });
  }

  it('divide(float32, float32) → float32', () => {
    const a = array([4, 2], [2], 'float32');
    const b = array([2, 1], [2], 'float32');
    expect(divide(a, b).dtype).toBe('float32');
  });

  it('divide(float64, float64) → float64', () => {
    const a = array([4, 2], [2], 'float64');
    const b = array([2, 1], [2], 'float64');
    expect(divide(a, b).dtype).toBe('float64');
  });
});

// ---------------------------------------------------------------------------
// Binary ufuncs — cross-dtype promotion
// ---------------------------------------------------------------------------

describe('binary ufuncs — cross-dtype promotion', () => {
  it('int32 + int64 → int64', () => {
    const a = array([1, 2], [2], 'int32');
    const b = array([3, 4], [2], 'int64');
    expect(add(a, b).dtype).toBe('int64');
  });

  it('int32 + float64 → float64', () => {
    const a = array([1, 2], [2], 'int32');
    const b = array([1.0, 2.0], [2], 'float64');
    expect(add(a, b).dtype).toBe('float64');
  });

  it('float32 + float64 → float64', () => {
    const a = array([1, 2], [2], 'float32');
    const b = array([1.0, 2.0], [2], 'float64');
    expect(add(a, b).dtype).toBe('float64');
  });

  it('uint8 + int32 → int32', () => {
    const a = array([1, 2], [2], 'uint8');
    const b = array([3, 4], [2], 'int32');
    expect(add(a, b).dtype).toBe('int32');
  });

  it('bool + int32 → int32', () => {
    const a = array([1, 0], [2], 'bool');
    const b = array([3, 4], [2], 'int32');
    expect(add(a, b).dtype).toBe('int32');
  });

  it('bool + float64 → float64', () => {
    const a = array([1, 0], [2], 'bool');
    const b = array([1.0, 2.0], [2], 'float64');
    expect(add(a, b).dtype).toBe('float64');
  });

  it('multiply: float32 × float64 → float64', () => {
    const a = array([1, 2], [2], 'float32');
    const b = array([1.0, 2.0], [2], 'float64');
    expect(multiply(a, b).dtype).toBe('float64');
  });

  it('subtract: int64 − uint8 → int64', () => {
    const a = array([10, 20], [2], 'int64');
    const b = array([1, 2], [2], 'uint8');
    expect(subtract(a, b).dtype).toBe('int64');
  });
});

// ---------------------------------------------------------------------------
// Comparison ops — always produce bool
// ---------------------------------------------------------------------------

describe('comparison ops — always produce bool', () => {
  const opsAndNames = [
    ['equal',        equal],
    ['notEqual',     notEqual],
    ['less',         less],
    ['lessEqual',    lessEqual],
    ['greater',      greater],
    ['greaterEqual', greaterEqual],
  ] as const;

  const dtypes = ['int32', 'float32', 'float64', 'bool'] as const;

  for (const [name, op] of opsAndNames) {
    for (const dt of dtypes) {
      it(`${name}(${dt}, ${dt}) → bool`, () => {
        const data = dt === 'bool' ? [1, 0] : [1, 2];
        const a = array(data, [2], dt);
        const b = array(data, [2], dt);
        expect(op(a, b).dtype).toBe('bool');
      });
    }
  }
});

// ---------------------------------------------------------------------------
// Weak scalar (NEP 50) rules — scalar variants
// ---------------------------------------------------------------------------

describe('weak scalar — NEP 50 rules', () => {
  it('int32 + integer scalar stays int32', () => {
    const a = array([1, 2, 3], [3], 'int32');
    const r = addScalar(a, 1);
    expect(r.dtype).toBe('int32');
  });

  it('int32 + fractional scalar promotes to float64', () => {
    const a = array([1, 2, 3], [3], 'int32');
    const r = addScalar(a, 1.5);
    expect(r.dtype).toBe('float64');
    expect(items(r)[0]).toBeCloseTo(2.5);
  });

  it('uint8 + integer scalar stays uint8', () => {
    const a = array([1, 2, 3], [3], 'uint8');
    const r = addScalar(a, 1);
    expect(r.dtype).toBe('uint8');
  });

  it('float32 + integer scalar stays float32', () => {
    const a = array([1, 2, 3], [3], 'float32');
    const r = addScalar(a, 1);
    expect(r.dtype).toBe('float32');
  });

  it('float32 + fractional scalar stays float32', () => {
    const a = array([1, 2, 3], [3], 'float32');
    const r = addScalar(a, 0.5);
    expect(r.dtype).toBe('float32');
  });

  it('int64 + fractional scalar promotes to float64', () => {
    const a = array([1, 2], [2], 'int64');
    const r = addScalar(a, 3.14);
    expect(r.dtype).toBe('float64');
  });

  it('subtractScalar: int32 − integer stays int32', () => {
    const a = array([5, 6], [2], 'int32');
    const r = subtractScalar(a, 2);
    expect(r.dtype).toBe('int32');
    expect(items(r)).toEqual([3, 4]);
  });

  it('multiplyScalar: uint8 × integer stays uint8', () => {
    const a = array([2, 3], [2], 'uint8');
    const r = multiplyScalar(a, 3);
    expect(r.dtype).toBe('uint8');
    expect(items(r)).toEqual([6, 9]);
  });

  it('divideScalar: int32 / integer → float64', () => {
    const a = array([4, 6], [2], 'int32');
    const r = divideScalar(a, 2);
    expect(r.dtype).toBe('float64');
  });

  it('powerScalar: int32 ^ integer stays int32', () => {
    const a = array([2, 3], [2], 'int32');
    const r = powerScalar(a, 2);
    expect(r.dtype).toBe('int32');
    expect(items(r)).toEqual([4, 9]);
  });

  it('powerScalar: float64 ^ fractional stays float64', () => {
    const a = array([4.0, 9.0], [2], 'float64');
    const r = powerScalar(a, 0.5);
    expect(r.dtype).toBe('float64');
    expect(items(r)[0]).toBeCloseTo(2.0);
    expect(items(r)[1]).toBeCloseTo(3.0);
  });
});

// ---------------------------------------------------------------------------
// Correctness spot-checks (not just dtype)
// ---------------------------------------------------------------------------

describe('ufunc correctness across dtypes', () => {
  it('subtract int32 values correct', () => {
    const a = array([10, 20, 30], [3], 'int32');
    const b = array([1, 2, 3], [3], 'int32');
    expect(items(subtract(a, b))).toEqual([9, 18, 27]);
  });

  it('multiply uint8 values correct', () => {
    const a = array([2, 3, 4], [3], 'uint8');
    const b = array([5, 6, 7], [3], 'uint8');
    expect(items(multiply(a, b))).toEqual([10, 18, 28]);
  });

  it('power float64 values correct', () => {
    const a = array([2.0, 3.0], [2]);
    const b = array([3.0, 2.0], [2]);
    const r = power(a, b);
    expect(items(r)[0]).toBeCloseTo(8.0);
    expect(items(r)[1]).toBeCloseTo(9.0);
  });

  it('divide int32 ÷ int32 = float64 correct', () => {
    const a = array([6, 9], [2], 'int32');
    const b = array([2, 3], [2], 'int32');
    const r = divide(a, b);
    expect(r.dtype).toBe('float64');
    expect(items(r)).toEqual([3, 3]);
  });
});
