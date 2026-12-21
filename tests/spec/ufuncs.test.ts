/**
 * Ufunc (elementwise operation) tests for ndarx.
 *
 * Tests binary ops (add, subtract, multiply, divide, power),
 * unary ops (negative, abs, sqrt, exp, log),
 * comparison ops (equal, notEqual, less, lessEqual, greater, greaterEqual),
 * and scalar variants — all with broadcasting and dtype promotion.
 */

import { describe, it, expect } from 'vitest';
import {
  zeros, ones, array, arange, linspace, full,
  add, subtract,
  multiply, divide,
  power,
  negative, abs, sqrt, exp, log,
  equal, notEqual, less, lessEqual, greater, greaterEqual,
  NdArray,
} from '../../js/experimental.js';
import {
  addInto,
  addScalar,
  divideInto,
  divideScalar,
  multiplyInto,
  multiplyScalar,
  powerScalar,
  subtractInto,
  subtractScalar,
  Arena,
} from '../../js/experimental.js';
import { isNdArrayLite, NdArrayLite } from '../../js/ndarray-lite.js';
import {
  add as addWithOpts,
  abs as absWithOpts,
  exp as expWithOpts,
  log as logWithOpts,
  multiply as multiplyWithOpts,
  negative as negativeWithOpts,
  sqrt as sqrtWithOpts,
} from '../../js/ufunc.js';
import {
  __rawAbsInto,
  __rawExpInto,
  __rawLogInto,
  __rawNegativeInto,
  __rawSqrtInto,
} from '../../js/loader.js';

const addWithOptsAny = addWithOpts as any;
const absWithOptsAny = absWithOpts as any;
const expWithOptsAny = expWithOpts as any;
const logWithOptsAny = logWithOpts as any;
const multiplyWithOptsAny = multiplyWithOpts as any;
const negativeWithOptsAny = negativeWithOpts as any;
const sqrtWithOptsAny = sqrtWithOpts as any;

describe('NdArrayLite identity guard', () => {
  it('rejects lookalike objects while accepting fast-created Lite values', () => {
    const lite = NdArrayLite._fastCreate(new Float64Array([1, 2]), [2]);
    const lookalike = { __ndarx_NdArrayLite__: true };

    expect(isNdArrayLite(lite)).toBe(true);
    expect(isNdArrayLite(lookalike)).toBe(false);
    Reflect.deleteProperty(lite, '__ndarx_NdArrayLite__');
    expect(isNdArrayLite(lite)).toBe(true);
  });
});

/** Helper: read all elements as flat f64 array */
function items(a: InstanceType<typeof NdArray>): number[] {
  return a.toF64Array() as unknown as number[];
}

describe('Binary ufuncs', () => {
  describe('add', () => {
    it('should add two 1D arrays element-wise', () => {
      const a = array([1, 2, 3], [3]);
      const b = array([4, 5, 6], [3]);
      const c = add(a, b);
      expect(c.shape).toEqual([3]);
      expect(items(c)).toEqual([5, 7, 9]);
    });

    it('should add 2D arrays', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const b = array([10, 20, 30, 40, 50, 60], [2, 3]);
      const c = add(a, b);
      expect(c.shape).toEqual([2, 3]);
      expect(items(c)).toEqual([11, 22, 33, 44, 55, 66]);
    });

    it('copies native results back into an NdArrayLite out', () => {
      const a = array([1, 2, 3], [3]);
      const b = array([10, 20, 30], [3]);
      const out = (NdArrayLite as any)._fastCreate(new Float64Array(3), [3]);

      const returned = addWithOptsAny(a, b, { out });

      expect(returned).toBe(out);
      expect(Array.from(out.toF64Array())).toEqual([11, 22, 33]);
    });

    it('should broadcast (2,3) + (3,)', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const b = array([10, 20, 30], [3]);
      const c = add(a, b);
      expect(c.shape).toEqual([2, 3]);
      expect(items(c)).toEqual([11, 22, 33, 14, 25, 36]);
    });

    it('should broadcast (3,1) + (1,3)', () => {
      const a = array([1, 2, 3], [3, 1]);
      const b = array([10, 20, 30], [1, 3]);
      const c = add(a, b);
      expect(c.shape).toEqual([3, 3]);
      expect(items(c)).toEqual([11, 21, 31, 12, 22, 32, 13, 23, 33]);
    });

    it('should broadcast (2,3) + (2,1) column-wise', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const b = array([10, 20], [2, 1]);
      const c = add(a, b);
      expect(c.shape).toEqual([2, 3]);
      expect(items(c)).toEqual([11, 12, 13, 24, 25, 26]);
    });

    it('should handle 0-d arrays', () => {
      const a = array([5], []);
      const b = array([3], []);
      const c = add(a, b);
      expect(c.shape).toEqual([]);
      expect(c.item([])).toBe(8);
    });

    it('should handle empty arrays', () => {
      const a = zeros([0]);
      const b = zeros([0]);
      const c = add(a, b);
      expect(c.shape).toEqual([0]);
      expect(c.size).toBe(0);
    });

    it('should promote dtypes (int32 + float64 -> float64)', () => {
      const a = array([1, 2, 3], [3], 'int32');
      const b = array([0.5, 1.5, 2.5], [3]);
      const c = add(a, b);
      expect(c.dtype).toBe('float64');
    });

    it('should reuse pooled output buffer when requested', () => {
      const a = array([1, 2, 3], [3]);
      const b = array([4, 5, 6], [3]);
      const c1 = addWithOptsAny(a, b, { pooled: true });
      const c2 = addWithOptsAny(a, b, { pooled: true });
      expect(c1.bufferPtr()).toBe(c2.bufferPtr());
      expect(items(c2)).toEqual([5, 7, 9]);
    });

    it('should not alias pooled outputs across different shapes', () => {
      const a3 = array([1, 2, 3], [3]);
      const b3 = array([4, 5, 6], [3]);
      const a4 = array([1, 2, 3, 4], [4]);
      const b4 = array([5, 6, 7, 8], [4]);
      const c3 = addWithOptsAny(a3, b3, { pooled: true });
      const c4 = addWithOptsAny(a4, b4, { pooled: true });
      expect(c3).not.toBe(c4);
      expect(items(c4)).toEqual([6, 8, 10, 12]);
    });

    it('should track pooled output inside an active arena', () => {
      const a = array([1, 2, 3], [3]);
      const b = array([4, 5, 6], [3]);
      const arena = new Arena();

      arena.run(() => {
        const before = arena.size;
        const out = addWithOptsAny(a, b, { pooled: true });
        expect(items(out)).toEqual([5, 7, 9]);
        expect(arena.size).toBeGreaterThan(before);
      });
    });
  });

  describe('addScalar', () => {
    it('should add a scalar to each element', () => {
      const a = array([1, 2, 3], [3]);
      const c = addScalar(a, 10);
      expect(items(c)).toEqual([11, 12, 13]);
    });

    it('should preserve int dtype for integer-like scalar', () => {
      const a = array([1, 2, 3], [3], 'int32');
      const c = addScalar(a, 10);
      expect(c.dtype).toBe('int32');
    });

    it('should promote to float64 for fractional scalar', () => {
      const a = array([1, 2, 3], [3], 'int32');
      const c = addScalar(a, 0.5);
      expect(c.dtype).toBe('float64');
    });
  });

  describe('subtract', () => {
    it('should subtract element-wise', () => {
      const a = array([10, 20, 30], [3]);
      const b = array([1, 2, 3], [3]);
      const c = subtract(a, b);
      expect(items(c)).toEqual([9, 18, 27]);
    });

    it('should preserve operand order for (M,1) - (M,N) column broadcast', () => {
      const col = array([10, 20], [2, 1]);
      const mat = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const c = subtract(col, mat);
      expect(c.shape).toEqual([2, 3]);
      expect(items(c)).toEqual([9, 8, 7, 16, 15, 14]);
    });
  });

  describe('multiply', () => {
    it('should multiply element-wise', () => {
      const a = array([2, 3, 4], [3]);
      const b = array([5, 6, 7], [3]);
      const c = multiply(a, b);
      expect(items(c)).toEqual([10, 18, 28]);
    });

    it('should multiply with scalar', () => {
      const a = array([1, 2, 3], [3]);
      const c = multiplyScalar(a, 3);
      expect(items(c)).toEqual([3, 6, 9]);
    });

    it('should reuse pooled output buffer when requested', () => {
      const a = array([2, 3, 4], [3]);
      const b = array([5, 6, 7], [3]);
      const c1 = multiplyWithOptsAny(a, b, { pooled: true });
      const c2 = multiplyWithOptsAny(a, b, { pooled: true });
      expect(c1.bufferPtr()).toBe(c2.bufferPtr());
      expect(items(c2)).toEqual([10, 18, 28]);
    });
  });

  describe('divide', () => {
    it('should divide element-wise', () => {
      const a = array([10, 20, 30], [3]);
      const b = array([2, 5, 6], [3]);
      const c = divide(a, b);
      expect(items(c)).toEqual([5, 4, 5]);
    });

    it('should handle division by zero (Infinity)', () => {
      const a = array([1, 0, -1], [3]);
      const b = array([0, 0, 0], [3]);
      const c = divide(a, b);
      const vals = items(c);
      expect(vals[0]).toBe(Infinity);
      expect(vals[2]).toBe(-Infinity);
    });

    it('should divide by scalar', () => {
      const a = array([10, 20, 30], [3]);
      const c = divideScalar(a, 10);
      expect(items(c)).toEqual([1, 2, 3]);
    });
  });

  describe('power', () => {
    it('should compute element-wise power', () => {
      const a = array([2, 3, 4], [3]);
      const b = array([3, 2, 0.5], [3]);
      const c = power(a, b);
      const vals = items(c);
      expect(vals[0]).toBeCloseTo(8, 10);
      expect(vals[1]).toBeCloseTo(9, 10);
      expect(vals[2]).toBeCloseTo(2, 10);
    });

    it('should compute power with scalar', () => {
      const a = array([1, 2, 3, 4], [4]);
      const c = powerScalar(a, 2);
      expect(items(c)).toEqual([1, 4, 9, 16]);
    });

    it('should compute float32 power correctly on contiguous arrays', () => {
      const a = array([2, 3], [2], 'float32');
      const b = array([3, 2], [2], 'float32');
      const c = power(a, b);
      const vals = items(c);
      expect(c.dtype).toBe('float32');
      expect(vals[0]).toBeCloseTo(8, 6);
      expect(vals[1]).toBeCloseTo(9, 6);
    });
  });

  describe('addInto', () => {
    it('supports the same object as both inputs and output', () => {
      const a = array([1, 2, 3], [3]);
      addInto(a, a, a);
      expect(items(a)).toEqual([2, 4, 6]);
    });

    it('should handle aliased out with broadcasted source correctly', () => {
      const out = array([1, 2, 3], [3]);
      const scalarView = out.sliceAxis(0, 0, 1); // shape [1], value [1]
      addInto(out, scalarView, out);
      expect(items(out)).toEqual([2, 3, 4]);
    });

    it('should write into non-C-contiguous out view', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const b = array([10, 20, 30, 40, 50, 60], [2, 3]);
      const outBase = zeros([3, 2]);
      const out = outBase.T; // shape [2, 3], non-C-contiguous

      addInto(a, b, out);
      expect(items(out)).toEqual([11, 22, 33, 44, 55, 66]);
    });
  });

  describe('binary *Into writers', () => {
    const cases: Array<[string, typeof addInto, number[]]> = [
      ['addInto', addInto, [11, 22, 33]],
      ['subtractInto', subtractInto, [-9, -18, -27]],
      ['multiplyInto', multiplyInto, [10, 40, 90]],
      ['divideInto', divideInto, [0.1, 0.1, 0.1]],
    ];

    for (const [name, operation, expected] of cases) {
      it(`${name} writes through the experimental facade`, () => {
        const a = array([1, 2, 3], [3], 'float64');
        const b = array([10, 20, 30], [3], 'float64');
        const out = zeros([3], 'float64');
        expect(operation(a, b, out)).toBeUndefined();
        expect(items(out)).toEqual(expected);
      });
    }

    it('preserves shape validation for NdArrayLite inputs', () => {
      const a = new NdArrayLite(new Float64Array([1, 2, 3, 4, 5, 6]), [2, 3]);
      const b = new NdArrayLite(new Float64Array([10, 20, 30, 40, 50, 60]), [6]);
      const out = new NdArrayLite(new Float64Array(6), [2, 3]);

      expect(() => addInto(a, b, out)).toThrow(/broadcast|shape/i);
    });

    it('preserves snapshot semantics for overlapping NdArrayLite views', () => {
      const storage = new Float64Array([1, 2, 3, 4]);
      const a = new NdArrayLite(storage, [3], [1], 0, true);
      const b = new NdArrayLite(new Float64Array([10, 10, 10]), [3]);
      const out = new NdArrayLite(storage, [3], [1], 1, true);

      addInto(a, b, out);

      expect(Array.from(storage)).toEqual([1, 11, 12, 13]);
    });

    it('detects overlap across distinct typed views of one buffer', () => {
      const storage = new Float64Array([1, 2, 3, 4]);
      const a = new NdArrayLite(new Float64Array(storage.buffer, 0, 3), [3]);
      const b = new NdArrayLite(new Float64Array([10, 10, 10]), [3]);
      const out = new NdArrayLite(new Float64Array(storage.buffer, 8, 3), [3]);

      addInto(a, b, out);

      expect(Array.from(storage)).toEqual([1, 11, 12, 13]);
    });

    it('preserves overlap semantics for the ufunc options out path', () => {
      const storage = new Float64Array([1, 2, 3, 4]);
      const a = new NdArrayLite(new Float64Array(storage.buffer, 0, 3), [3]);
      const b = new NdArrayLite(new Float64Array([10, 10, 10]), [3]);
      const out = new NdArrayLite(new Float64Array(storage.buffer, 8, 3), [3]);

      addWithOptsAny(a, b, { out });

      expect(Array.from(storage)).toEqual([1, 11, 12, 13]);
    });

    it('preserves overlap semantics for unary options out', () => {
      const storage = new Float64Array([1, 2, 3, 4]);
      const a = new NdArrayLite(new Float64Array(storage.buffer, 0, 3), [3]);
      const out = new NdArrayLite(new Float64Array(storage.buffer, 8, 3), [3]);

      negativeWithOptsAny(a, { out });

      expect(Array.from(storage)).toEqual([1, -1, -2, -3]);
    });

    it('preserves overlap semantics for Lite in-place arithmetic', () => {
      const storage = new Float64Array([1, 2, 3, 4]);
      const target = new NdArrayLite(new Float64Array(storage.buffer, 8, 3), [3]);
      const source = new NdArrayLite(new Float64Array(storage.buffer, 0, 3), [3]);

      target.addInPlace(source);

      expect(Array.from(storage)).toEqual([1, 3, 5, 7]);
    });

    it('snapshots reversed strided source views before in-place mutation', () => {
      const storage = new Float64Array([1, 2, 3, 4, 5, 6]);
      const target = new NdArrayLite(storage, [3], [1], 1, true);
      const source = new NdArrayLite(storage, [3], [-2], 5, true);

      target.addInPlace(source);

      expect(Array.from(storage)).toEqual([1, 8, 7, 6, 5, 6]);
    });

    it('rejects scalar and array in-place writes to Lite broadcast views', () => {
      const source = new NdArrayLite(new Float64Array([2]), [1]);
      const target = source.broadcastTo([3]);
      const rhs = new NdArrayLite(new Float64Array([1, 1, 1]), [3]);

      expect(() => target.addScalarInPlace(1)).toThrow(/writeable|read-only/i);
      expect(() => target.addInPlace(rhs)).toThrow(/writeable|read-only/i);
      expect(() => target.setSliceScalar('...', 9)).toThrow(/writeable|read-only/i);
      expect(Array.from(source.data)).toEqual([2]);
      expect(Array.from(target.toNative().toF64Array())).toEqual([2, 2, 2]);
    });

    it('supports broadcastable Lite in-place operands', () => {
      const target = new NdArrayLite(new Float64Array([1, 2, 3, 4, 5, 6]), [2, 3]);
      const source = new NdArrayLite(new Float64Array([10, 20, 30]), [1, 3]);

      target.addInPlace(source);

      expect(Array.from(target.data)).toEqual([11, 22, 33, 14, 25, 36]);
    });

    it('rejects same-size but non-broadcastable Lite shapes', () => {
      const target = new NdArrayLite(new Float64Array(6), [2, 3]);
      const source = new NdArrayLite(new Float64Array(6), [6]);

      expect(() => target.addInPlace(source)).toThrow(/broadcast|shape/i);
    });
  });
});

describe('adapter in-place arithmetic', () => {
  it.each(['float32', 'float64'] as const)('normalizes reversed row slices without changing gaps or source vectors (%s)', dtype => {
    const owner = array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [5, 3], dtype);
    const block = owner.sliceAxis(0, 4, 0, -2);
    const centers = array([99, 3, 0.1, 9], [4], dtype).sliceAxis(0, 1, 4);
    const scales = array([3, 7, 2], [3], dtype);
    const expected = divide(subtract(block, centers), scales);
    const before = Array.from(centers.toF64Array());
    block.subtractInPlace(centers);
    block.divideInPlace(scales);
    expect(Array.from(block.toF64Array())).toEqual(Array.from(expected.toF64Array()));
    expect(Array.from(owner.toF64Array())).toEqual([
      1, 2, 3, 4, 5, 6, ...Array.from(expected.toF64Array()).slice(3), 10, 11, 12,
      ...Array.from(expected.toF64Array()).slice(0, 3),
    ]);
    expect(Array.from(centers.toF64Array())).toEqual(before);
    expect(Array.from(scales.toF64Array())).toEqual([3, 7, 2]);
  });

  it.each(['float32', 'float64'] as const)('preserves row aliases and IEEE division results (%s)', dtype => {
    const target = array([2, 4, 8, 12], [2, 2], dtype);
    target.divideInPlace(target.indexAxis(0, 0));
    expect(Array.from(target.toF64Array())).toEqual([1, 1, 4, 3]);
    const edges = array([-0, 1, 0, -1], [2, 2], dtype);
    edges.divideInPlace(array([1, -0], [2], dtype));
    expect(Array.from(edges.toF64Array())).toEqual([-0, -Infinity, 0, Infinity]);
  });

  it('exposes broadcastable array in-place methods on both adapters', () => {
    const cases: Array<[
      'addInPlace' | 'subtractInPlace' | 'multiplyInPlace' | 'divideInPlace',
      number[],
    ]> = [
      ['addInPlace', [11, 22, 33, 14, 25, 36]],
      ['subtractInPlace', [-9, -18, -27, -6, -15, -24]],
      ['multiplyInPlace', [10, 40, 90, 40, 100, 180]],
      ['divideInPlace', [0.1, 0.1, 0.1, 0.4, 0.25, 0.2]],
    ];

    for (const [method, expected] of cases) {
      const target = array([1, 2, 3, 4, 5, 6], [2, 3], 'float64');
      const source = array([10, 20, 30], [3], 'float64');

      expect(typeof target[method]).toBe('function');
      target[method](source);
      expect(Array.from(target.toF64Array())).toEqual(expected);
    }
  });

  it('exposes scalar in-place methods on both adapters', () => {
    const cases: Array<[
      'addScalarInPlace' | 'subtractScalarInPlace' | 'multiplyScalarInPlace' | 'divideScalarInPlace',
      number[],
    ]> = [
      ['addScalarInPlace', [3, 4, 5]],
      ['subtractScalarInPlace', [-1, 0, 1]],
      ['multiplyScalarInPlace', [2, 4, 6]],
      ['divideScalarInPlace', [0.5, 1, 1.5]],
    ];

    for (const [method, expected] of cases) {
      const target = array([1, 2, 3], [3], 'float64');

      expect(typeof target[method]).toBe('function');
      target[method](2);
      expect(Array.from(target.toF64Array())).toEqual(expected);
    }
  });

  it('promotes Lite array operands through raw in-place methods', () => {
    const target = array([1, 2, 3, 4, 5, 6], [2, 3], 'float64');
    const source = new NdArrayLite(new Float64Array([10, 20, 30]), [3]);

    target.addInPlace(source);

    expect(Array.from(target.toF64Array())).toEqual([11, 22, 33, 14, 25, 36]);
  });

  it('rejects in-place dtype changes without mutating the destination', () => {
    const target = array([1, 2, 3], [3], 'int32');
    const source = array([0.5, 1.5, 2.5], [3], 'float64');

    expect(() => target.addInPlace(source)).toThrow(/dtype|type/i);
    expect(() => target.divideScalarInPlace(2)).toThrow(/dtype|type/i);
    expect(Array.from(target.toF64Array())).toEqual([1, 2, 3]);
  });

  it('preserves alias snapshots and read-only broadcast errors', () => {
    const storage = array([1, 2, 3, 4], [4], 'float64');
    const target = storage.sliceAxis(0, 1, 4);
    const source = storage.sliceAxis(0, 0, 3);

    target.addInPlace(source);
    expect(Array.from(storage.toF64Array())).toEqual([1, 3, 5, 7]);

    const scalarSource = array([2], [1], 'float64');
    const broadcast = scalarSource.broadcastTo([3]);
    expect(() => broadcast.addScalarInPlace(1)).toThrow(/writeable|read-only/i);
    expect(Array.from(scalarSource.toF64Array())).toEqual([2]);
  });
});

describe('Unary ufuncs', () => {
  it('exposes all unary Into writers through the active adapter', () => {
    const input = array([1, 4, 9], [3], 'float64');
    const cases = [
      {
        name: 'negativeInto', raw: __rawNegativeInto, facade: negativeWithOptsAny,
        expected: (value: number) => -value,
      },
      {
        name: 'absInto', raw: __rawAbsInto, facade: absWithOptsAny,
        expected: (value: number) => Math.abs(value),
      },
      {
        name: 'sqrtInto', raw: __rawSqrtInto, facade: sqrtWithOptsAny,
        expected: (value: number) => Math.sqrt(value),
      },
      {
        name: 'expInto', raw: __rawExpInto, facade: expWithOptsAny,
        expected: (value: number) => Math.exp(value),
      },
      {
        name: 'logInto', raw: __rawLogInto, facade: logWithOptsAny,
        expected: (value: number) => Math.log(value),
      },
    ];

    for (const { name, raw, facade, expected } of cases) {
      expect(raw, `${name} should be exported by the active adapter`).toBeTypeOf('function');
      const rawOut = zeros([3], 'float64');
      raw!(input, rawOut);
      const facadeOut = zeros([3], 'float64');
      expect(facade(input, { out: facadeOut })).toBe(facadeOut);
      const rawValues = items(rawOut);
      const facadeValues = items(facadeOut);
      for (let index = 0; index < rawValues.length; index += 1) {
        const expectedValue = expected([1, 4, 9][index]);
        expect(rawValues[index]).toBeCloseTo(expectedValue, 12);
        expect(facadeValues[index]).toBeCloseTo(expectedValue, 12);
      }
    }
  });

  it('preserves exp/log edge-value semantics across adapters', () => {
    const values = [709, -709, Infinity, -Infinity, 1e-40, -1, 0];
    const input = array(values, [values.length], 'float64');
    const assertClose = (actual: number, expected: number): void => {
      if (Number.isNaN(expected)) {
        expect(actual).toBeNaN();
      } else if (!Number.isFinite(expected)) {
        expect(actual).toBe(expected);
      } else if (expected === 0) {
        expect(actual).toBe(expected);
      } else {
        expect(actual / expected).toBeCloseTo(1, 12);
      }
    };

    const expValues = items(exp(input));
    const logValues = items(log(input));
    const expOut = zeros([values.length], 'float64');
    const logOut = zeros([values.length], 'float64');
    expWithOptsAny(input, { out: expOut });
    logWithOptsAny(input, { out: logOut });
    const expOutValues = items(expOut);
    const logOutValues = items(logOut);
    for (let index = 0; index < values.length; index += 1) {
      assertClose(expValues[index], Math.exp(values[index]));
      assertClose(logValues[index], Math.log(values[index]));
      assertClose(expOutValues[index], Math.exp(values[index]));
      assertClose(logOutValues[index], Math.log(values[index]));
    }
  });

  it('exercises the guarded native SIMD domain for exp/log', () => {
    const expInput = array([-700, -100, -1, 0, 1, 100, 700, 700], [8], 'float64');
    const logInput = array([1e-30, 1e-20, 1e-10, 0.5, 1, 2, 10, 1e30], [8], 'float64');
    const expExpected = [-700, -100, -1, 0, 1, 100, 700, 700].map(Math.exp);
    const logExpected = [1e-30, 1e-20, 1e-10, 0.5, 1, 2, 10, 1e30].map(Math.log);

    const expValues = items(exp(expInput));
    const logValues = items(log(logInput));
    const expOut = zeros([8], 'float64');
    const logOut = zeros([8], 'float64');
    expWithOptsAny(expInput, { out: expOut });
    logWithOptsAny(logInput, { out: logOut });
    const expOutValues = items(expOut);
    const logOutValues = items(logOut);
    const assertRelative = (actual: number, expected: number): void => {
      if (expected === 0) {
        expect(actual).toBe(expected);
      } else {
        expect(actual / expected).toBeCloseTo(1, 12);
      }
    };

    for (let index = 0; index < 8; index += 1) {
      assertRelative(expValues[index], expExpected[index]);
      assertRelative(logValues[index], logExpected[index]);
      assertRelative(expOutValues[index], expExpected[index]);
      assertRelative(logOutValues[index], logExpected[index]);
    }
  });

  describe('negative', () => {
    it('should negate element-wise', () => {
      const a = array([1, -2, 3, 0], [4]);
      const c = negative(a);
      expect(items(c)).toEqual([-1, 2, -3, -0]);
    });

    it('should preserve dtype', () => {
      const a = array([1, 2, 3], [3], 'int32');
      const c = negative(a);
      expect(c.dtype).toBe('int32');
    });

    it('should handle 0-d', () => {
      const a = array([5], []);
      const c = negative(a);
      expect(c.item([])).toBe(-5);
    });

    it('supports opts.out for preallocated output', () => {
      const a = array([1, -2, 3], [3], 'int32');
      const out = zeros([3], 'int32');
      const c = negativeWithOpts(a as unknown as any, { out: out as unknown as any });
      expect(c).toBe(out);
      expect(items(out)).toEqual([-1, 2, -3]);
      expect(out.dtype).toBe('int32');
    });

    it('copies native results back into an NdArrayLite out', () => {
      const a = array([1, -2, 3], [3]);
      const out = (NdArrayLite as any)._fastCreate(new Float64Array(3), [3]);

      const returned = negativeWithOptsAny(a, { out });

      expect(returned).toBe(out);
      expect(Array.from(out.toF64Array())).toEqual([-1, 2, -3]);
    });

    it('supports the same object as unary input and output', () => {
      const a = array([1, -2, 3], [3]);
      const result = negativeWithOpts(a as unknown as any, { out: a as unknown as any });
      expect(result).toBe(a);
      expect(items(a)).toEqual([-1, 2, -3]);
    });

    it('supports pooled output reuse', () => {
      const a = array([1, -2, 3], [3]);
      const c1 = negativeWithOptsAny(a, { pooled: true });
      const c2 = negativeWithOptsAny(a, { pooled: true });
      expect(c1.bufferPtr()).toBe(c2.bufferPtr());
      expect(items(c2)).toEqual([-1, 2, -3]);
    });

    it('uses promoted int8 pooled output for bool input', () => {
      const a = array([1, 0, 1], [3], 'bool');
      const c = negativeWithOptsAny(a, { pooled: true });
      expect(c.dtype).toBe('int8');
      expect(items(c)).toEqual([-1, 0, -1]);
    });
  });

  describe('abs', () => {
    it('should compute absolute value', () => {
      const a = array([-3, -1, 0, 2, 5], [5]);
      const c = abs(a);
      expect(items(c)).toEqual([3, 1, 0, 2, 5]);
    });
  });

  describe('sqrt', () => {
    it('should compute square root', () => {
      const a = array([0, 1, 4, 9, 16], [5]);
      const c = sqrt(a);
      expect(items(c)).toEqual([0, 1, 2, 3, 4]);
    });

    it('should promote int to float64', () => {
      const a = array([4, 9], [2], 'int32');
      const c = sqrt(a);
      expect(c.dtype).toBe('float64');
    });

    it('supports opts.out for preallocated float output', () => {
      const a = array([1, 4, 9, 16], [4]);
      const out = zeros([4]);
      const c = sqrtWithOpts(a as unknown as any, { out: out as unknown as any });
      expect(c).toBe(out);
      expect(items(out)).toEqual([1, 2, 3, 4]);
      expect(out.dtype).toBe('float64');
    });

    it('supports pooled output reuse', () => {
      const a = array([1, 4, 9], [3]);
      const c1 = sqrtWithOptsAny(a, { pooled: true });
      const c2 = sqrtWithOptsAny(a, { pooled: true });
      expect(c1.bufferPtr()).toBe(c2.bufferPtr());
      expect(items(c2)).toEqual([1, 2, 3]);
    });

    it('uses promoted float64 pooled output for int32 input', () => {
      const a = array([1, 4, 9], [3], 'int32');
      const c = sqrtWithOptsAny(a, { pooled: true });
      expect(c.dtype).toBe('float64');
      expect(items(c)).toEqual([1, 2, 3]);
    });
  });

  describe('exp and log', () => {
    it('should round-trip exp(log(x)) ≈ x', () => {
      const a = array([1, 2, 3, 4, 5], [5]);
      const e = exp(a);
      const l = log(e);
      const vals = items(l);
      for (let i = 0; i < 5; i++) {
        expect(vals[i]).toBeCloseTo(i + 1, 10);
      }
    });

    it('exp(0) = 1', () => {
      const a = array([0], [1]);
      const c = exp(a);
      expect(items(c)[0]).toBeCloseTo(1, 10);
    });

    it('log(1) = 0', () => {
      const a = array([1], [1]);
      const c = log(a);
      expect(items(c)[0]).toBeCloseTo(0, 10);
    });
  });
});

describe('NaN handling in ufuncs', () => {
  it('add should propagate NaN', () => {
    const a = array([1, NaN, 3], [3]);
    const b = array([4, 5, 6], [3]);
    const c = add(a, b);
    const vals = items(c);
    expect(vals[0]).toBe(5);
    expect(vals[1]).toBeNaN();
    expect(vals[2]).toBe(9);
  });

  it('multiply NaN * 0 should be NaN', () => {
    const a = array([NaN], [1]);
    const b = array([0], [1]);
    const c = multiply(a, b);
    expect(items(c)[0]).toBeNaN();
  });

  it('0/0 should be NaN', () => {
    const a = array([0], [1]);
    const b = array([0], [1]);
    const c = divide(a, b);
    expect(items(c)[0]).toBeNaN();
  });

  it('sqrt(-1) should be NaN', () => {
    const a = array([-1, 4], [2]);
    const c = sqrt(a);
    const vals = items(c);
    expect(vals[0]).toBeNaN();
    expect(vals[1]).toBe(2);
  });

  it('log(0) should be -Infinity', () => {
    const a = array([0], [1]);
    const c = log(a);
    expect(items(c)[0]).toBe(-Infinity);
  });

  it('log(-1) should be NaN', () => {
    const a = array([-1], [1]);
    const c = log(a);
    expect(items(c)[0]).toBeNaN();
  });
});

describe('Ufuncs on non-contiguous arrays', () => {
  it('add on transposed arrays', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const t = a.T; // shape (3,2)
    const b = array([10, 20, 30, 40, 50, 60], [3, 2]);
    const c = add(t, b);
    expect(c.shape).toEqual([3, 2]);
    // t = [[1,4],[2,5],[3,6]], b = [[10,20],[30,40],[50,60]]
    expect(items(c)).toEqual([11, 24, 32, 45, 53, 66]);
  });

  it('negative on transposed array', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const t = a.T; // [[1,3],[2,4]]
    const c = negative(t);
    expect(items(c)).toEqual([-1, -3, -2, -4]);
  });

  it('add on sliced array', () => {
    const a = array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [10]);
    const s = a.sliceAxis(0, 0, 5); // [0,1,2,3,4]
    const b = array([10, 20, 30, 40, 50], [5]);
    const c = add(s, b);
    expect(items(c)).toEqual([10, 21, 32, 43, 54]);
  });
});

describe('Comparison ufuncs', () => {
  describe('equal', () => {
    it('should return bool array', () => {
      const a = array([1, 2, 3], [3]);
      const b = array([1, 0, 3], [3]);
      const c = equal(a, b);
      expect(c.dtype).toBe('bool');
      expect(items(c)).toEqual([1, 0, 1]);
    });
  });

  describe('notEqual', () => {
    it('should detect inequality', () => {
      const a = array([1, 2, 3], [3]);
      const b = array([1, 0, 3], [3]);
      const c = notEqual(a, b);
      expect(items(c)).toEqual([0, 1, 0]);
    });
  });

  describe('less', () => {
    it('should compare element-wise', () => {
      const a = array([1, 5, 3], [3]);
      const b = array([2, 3, 3], [3]);
      const c = less(a, b);
      expect(items(c)).toEqual([1, 0, 0]);
    });
  });

  describe('lessEqual', () => {
    it('should compare element-wise', () => {
      const a = array([1, 5, 3], [3]);
      const b = array([2, 3, 3], [3]);
      const c = lessEqual(a, b);
      expect(items(c)).toEqual([1, 0, 1]);
    });
  });

  describe('greater', () => {
    it('should compare element-wise', () => {
      const a = array([1, 5, 3], [3]);
      const b = array([2, 3, 3], [3]);
      const c = greater(a, b);
      expect(items(c)).toEqual([0, 1, 0]);
    });

    it('should broadcast comparisons', () => {
      const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
      const b = array([2, 2, 2], [3]);
      const c = greater(a, b);
      expect(c.shape).toEqual([2, 3]);
      expect(items(c)).toEqual([0, 0, 1, 1, 1, 1]);
    });
  });

  describe('greaterEqual', () => {
    it('should compare element-wise', () => {
      const a = array([1, 5, 3], [3]);
      const b = array([2, 3, 3], [3]);
      const c = greaterEqual(a, b);
      expect(items(c)).toEqual([0, 1, 1]);
    });
  });

  describe('NaN comparisons', () => {
    it('NaN == NaN should be false', () => {
      const a = array([NaN, 1], [2]);
      const b = array([NaN, 1], [2]);
      const c = equal(a, b);
      expect(items(c)).toEqual([0, 1]);
    });

    it('NaN < x should be false', () => {
      const a = array([NaN], [1]);
      const b = array([5], [1]);
      const c = less(a, b);
      expect(items(c)).toEqual([0]);
    });

    it('NaN > x should be false', () => {
      const a = array([NaN], [1]);
      const b = array([5], [1]);
      const c = greater(a, b);
      expect(items(c)).toEqual([0]);
    });
  });

  describe('Empty array ufuncs', () => {
    it('add on empty arrays', () => {
      const a = zeros([0]);
      const b = zeros([0]);
      const c = add(a, b);
      expect(c.shape).toEqual([0]);
      expect(c.size).toBe(0);
    });

    it('negative on empty array', () => {
      const a = zeros([0]);
      const c = negative(a);
      expect(c.shape).toEqual([0]);
      expect(c.size).toBe(0);
    });

    it('addScalar on empty array', () => {
      const a = zeros([0]);
      const c = addScalar(a, 5);
      expect(c.shape).toEqual([0]);
      expect(c.size).toBe(0);
    });

    it('equal on empty arrays', () => {
      const a = zeros([0]);
      const b = zeros([0]);
      const c = equal(a, b);
      expect(c.shape).toEqual([0]);
      expect(c.dtype).toBe('bool');
    });
  });

  describe('Comparison ufuncs on 0-d arrays', () => {
    it('equal on 0-d arrays', () => {
      const a = array([5], []);
      const b = array([5], []);
      const c = equal(a, b);
      expect(c.item([])).toBe(1);
    });

    it('less on 0-d arrays', () => {
      const a = array([3], []);
      const b = array([5], []);
      const c = less(a, b);
      expect(c.item([])).toBe(1);
    });
  });

  describe('Comparison ufuncs on transposed arrays', () => {
    it('equal on transposed 2D array', () => {
      const a = array([1,2,3,4], [2, 2]);
      const t = a.T;
      const b = array([1,3,2,4], [2, 2]);
      const c = equal(t, b);
      expect(items(c)).toEqual([1, 1, 1, 1]);
    });

    it('less on transposed vs normal', () => {
      const a = array([1,2,3,4], [2, 2]);
      const t = a.T; // [[1,3],[2,4]]
      const b = array([2,2,2,2], [2, 2]);
      const c = less(t, b);
      // t = [[1,3],[2,4]], b = [[2,2],[2,2]]
      // 1<2=true, 3<2=false, 2<2=false, 4<2=false
      expect(items(c)).toEqual([1, 0, 0, 0]);
    });
  });

  describe('Scalar ufunc variants', () => {
    it('subtractScalar basic', () => {
      const a = array([10, 20, 30], [3]);
      const c = subtractScalar(a, 5);
      expect(items(c)).toEqual([5, 15, 25]);
    });

    it('multiplyScalar basic', () => {
      const a = array([1, 2, 3], [3]);
      const c = multiplyScalar(a, 10);
      expect(items(c)).toEqual([10, 20, 30]);
    });

    it('divideScalar basic', () => {
      const a = array([10, 20, 30], [3]);
      const c = divideScalar(a, 10);
      expect(items(c)).toEqual([1, 2, 3]);
    });

    it('powerScalar basic', () => {
      const a = array([2, 3, 4], [3]);
      const c = powerScalar(a, 2);
      expect(items(c)).toEqual([4, 9, 16]);
    });

    it('addScalar with float promotes int32', () => {
      const a = array([1, 2, 3], [3], 'int32');
      const c = addScalar(a, 0.5);
      expect(c.dtype).toBe('float64');
    });

    it('addScalar with integer preserves int32', () => {
      const a = array([1, 2, 3], [3], 'int32');
      const c = addScalar(a, 1);
      expect(c.dtype).toBe('int32');
    });
  });
});

describe('Bug fix: negative on bool promotes to int8', () => {
  it('negative of bool array should produce int8', () => {
    const a = array([1, 0, 1], [3], 'bool');
    const c = negative(a);
    expect(c.dtype).toBe('int8');
    expect(items(c)).toEqual([-1, 0, -1]);
  });

  it('negative of int32 should preserve dtype', () => {
    const a = array([1, -2, 3], [3], 'int32');
    const c = negative(a);
    expect(c.dtype).toBe('int32');
    expect(items(c)).toEqual([-1, 2, -3]);
  });

  it('abs of bool should preserve bool', () => {
    const a = array([1, 0], [2], 'bool');
    const c = abs(a);
    expect(c.dtype).toBe('bool');
    expect(items(c)).toEqual([1, 0]);
  });
});

describe('Bug fix: divide on integers produces float64', () => {
  it('divide int32 / int32 should produce float64', () => {
    const a = array([10, 7], [2], 'int32');
    const b = array([3, 2], [2], 'int32');
    const c = divide(a, b);
    expect(c.dtype).toBe('float64');
    const vals = items(c);
    expect(vals[0]).toBeCloseTo(10 / 3, 10);
    expect(vals[1]).toBe(3.5);
  });

  it('divide uint8 / uint8 should produce float64', () => {
    const a = array([10], [1], 'uint8');
    const b = array([4], [1], 'uint8');
    const c = divide(a, b);
    expect(c.dtype).toBe('float64');
    expect(items(c)).toEqual([2.5]);
  });

  it('divideScalar on int32 should produce float64', () => {
    const a = array([10, 7], [2], 'int32');
    const c = divideScalar(a, 3);
    expect(c.dtype).toBe('float64');
    expect(items(c)[0]).toBeCloseTo(10 / 3, 10);
  });

  it('divide float32 / float32 stays float32', () => {
    const a = array([10, 7], [2], 'float32');
    const b = array([3, 2], [2], 'float32');
    const c = divide(a, b);
    expect(c.dtype).toBe('float32');
  });

  it('add int32 + int32 stays int32 (unaffected)', () => {
    const a = array([1, 2], [2], 'int32');
    const b = array([3, 4], [2], 'int32');
    const c = add(a, b);
    expect(c.dtype).toBe('int32');
  });

  it('multiply int32 * int32 stays int32 (unaffected)', () => {
    const a = array([2, 3], [2], 'int32');
    const b = array([4, 5], [2], 'int32');
    const c = multiply(a, b);
    expect(c.dtype).toBe('int32');
  });
});

describe('Regression: NdArrayLite view offset correctness', () => {
  it('add() correctly reads both operands when they are views with non-zero offset', () => {
    const base = array([0, 1, 2, 3, 4, 5], [6]);
    const a = base.sliceAxis(0, 0, 3); // [0,1,2], offset=0
    const b = base.sliceAxis(0, 3, 6); // [3,4,5], offset=3
    const c = add(a, b);
    expect(items(c)).toEqual([3, 5, 7]);
  });

  it('add() correctly reads a view with offset as the first operand', () => {
    const base = array([10, 20, 30, 40, 50], [5]);
    const a = base.sliceAxis(0, 2, 5); // [30,40,50], offset=2
    const b = array([1, 2, 3], [3]);
    const c = add(a, b);
    expect(items(c)).toEqual([31, 42, 53]);
  });

  it('add() correctly reads a view with offset as the second operand', () => {
    const base = array([10, 20, 30, 40, 50], [5]);
    const b = base.sliceAxis(0, 2, 5); // [30,40,50], offset=2
    const a = array([1, 2, 3], [3]);
    const c = add(a, b);
    expect(items(c)).toEqual([31, 42, 53]);
  });

  it('addInto() correctly reads/writes when all three operands are views with non-zero offset', () => {
    const srcA = array([0, 1, 2, 3, 4, 5], [6]);
    const srcB = array([0, 10, 20, 30, 40, 50], [6]);
    const dst  = array([0, 0, 0, 0, 0, 0], [6]);
    const a   = srcA.sliceAxis(0, 2, 5); // [2,3,4], offset=2
    const b   = srcB.sliceAxis(0, 2, 5); // [20,30,40], offset=2
    const out = dst.sliceAxis(0, 1, 4);  // writes into dst[1..3], offset=1
    addInto(a, b, out);
    expect(items(out)).toEqual([22, 33, 44]);
    expect(items(dst)).toEqual([0, 22, 33, 44, 0, 0]);
  });

  it('addInto() with all zero-offset operands is unaffected', () => {
    const a = array([1, 2, 3], [3]);
    const b = array([4, 5, 6], [3]);
    const out = array([0, 0, 0], [3]);
    addInto(a, b, out);
    expect(items(out)).toEqual([5, 7, 9]);
  });
});

describe('Ufuncs on sliced arrays', () => {
  it('power on sliced array', () => {
    const a = arange(1, 5, 1); // [1, 2, 3, 4]
    const s = a.sliceAxis(0, 0, 3); // [1, 2, 3]
    const b = array([2, 2, 2], [3]);
    const c = power(s, b);
    expect(items(c)).toEqual([1, 4, 9]);
  });

  it('subtractScalar on transposed array', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const t = a.T; // [[1,3],[2,4]]
    const c = subtractScalar(t, 1);
    expect(c.shape).toEqual([2, 2]);
    expect(items(c)).toEqual([0, 2, 1, 3]);
  });

  it('comparison on sliced array', () => {
    const a = arange(0, 5, 1); // [0, 1, 2, 3, 4]
    const s = a.sliceAxis(0, 1, 4); // [1, 2, 3]
    const b = array([2, 2, 2], [3]);
    const c = less(s, b);
    expect(c.dtype).toBe('bool');
    expect(items(c)).toEqual([1, 0, 0]);
  });

  it('powerScalar on int32 array', () => {
    const a = array([2, 3, 4], [3], 'int32');
    const c = powerScalar(a, 2);
    expect(items(c)).toEqual([4, 9, 16]);
    expect(c.dtype).toBe('int32');
  });
});
