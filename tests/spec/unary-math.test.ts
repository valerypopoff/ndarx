import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

const names = ['log2', 'log10', 'log1p', 'expm1', 'sin', 'cos', 'tan', 'floor', 'ceil', 'trunc', 'round'] as const;
const values = [-Infinity, -2.5, -1.5, -1, -0.5, -1e-12, -0, 0, 1e-12, 0.5, 1.5, 2.5, 100, Infinity, NaN];
const rounded = [-Infinity, -2, -2, -1, -0, -0, -0, 0, 0, 0, 2, 2, 100, Infinity, NaN];

describe('Floating unary math', () => {
  for (const dtype of ['float32', 'float64'] as const) {
    const single = dtype === 'float32';
    const cast = single ? Math.fround : Number;
    it.each(names)('%s preserves ' + dtype + ' on dense and strided arrays', name => {
      const a = single ? np.fromFloat32Array(Float32Array.from(values), [3, 5])
        : np.fromFloat64Array(Float64Array.from(values), [3, 5]);
      const initial = np.toTypedArray(a);
      for (const input of [a, a.T, a.getItem('::-1,::2')]) {
        const source = np.toTypedArray(input);
        const result = np[name](input);
        expect(result.dtype).toBe(dtype);
        expect(result.shape).toEqual(input.shape);
        expect(result.sharesMemory(input)).toBe(false);
        const actual = result.toF64Array();
        expect(actual.length).toEqual(source.length);
        source.forEach((x, i) => {
          const want = name === 'round' ? rounded[values.findIndex(v => Object.is(cast(v), x))] : cast(Math[name](x));
          if (!Number.isFinite(want) || want === 0 || ['round', 'trunc', 'floor', 'ceil'].includes(name)) {
            expect(actual[i]).toBe(want);
          } else {
            expect(Math.abs(actual[i] - want)).toBeLessThanOrEqual(Math.abs(want) * (single ? 2e-7 : 2e-15));
          }
        });
      }
      expect(np.toTypedArray(a)).toEqual(initial);
      expect(np[name](np.zeros([3, 0], dtype)).shape).toEqual([3, 0]);
      expect(np[name](np.zeros([], dtype)).shape).toEqual([]);
      expect(() => Reflect.apply(np[name], null, [np.zeros([2], 'int32')])).toThrow(np.NdarxError);
      expect(() => Reflect.apply(np[name], null, [a, 1])).toThrow(np.NdarxError);
    });
  }
  it('distinguishes adjacent values around half ties and preserves negative zero', () => {
    const h = 0.5;
    const step = Number.EPSILON / 2;
    const a = np.fromFloat64Array(Float64Array.of(-h - step, -h, -h + step, h - step, h, h + step), [6]);
    expect(np.toTypedArray(np.round(a))).toEqual(Float64Array.of(-1, -0, -0, 0, 0, 1));
  });

  it('handles large angles, tiny positive logs and exact powers of two in dense lanes', () => {
    const angles = Float64Array.of(1e20, -1e30, 1e100, 1e300, Math.PI / 2, Math.PI, -0, Number.MAX_VALUE);
    for (const name of ['sin', 'cos', 'tan'] as const) {
      const result = np.toTypedArray(np[name](np.fromFloat64Array(angles, [8])));
      angles.forEach((x, i) => {
        const expected = Math[name](x);
        expect(Math.abs(result[i] - expected)).toBeLessThanOrEqual(Math.abs(expected) * 2e-15);
      });
    }
    const a = np.fromFloat64Array(Float64Array.of(0.5, 2, Number.MIN_VALUE, -0), [4]);
    expect(np.toTypedArray(np.log2(a))).toEqual(Float64Array.of(-1, 1, -1074, -Infinity));
  });
});
