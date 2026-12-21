import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('standard deviation across floating-point scales', () => {
  for (const single of [false, true]) {
    const make = (a: number[], shape: number[]) => single
      ? np.fromFloat32Array(Float32Array.from(a), shape)
      : np.fromFloat64Array(Float64Array.from(a), shape);
    const round = single ? Math.fround : Number;
    const tiny = single ? 2 ** -149 : Number.MIN_VALUE;
    const huge = single ? (2 - 2 ** -23) * 2 ** 127 : Number.MAX_VALUE;
    const scales = single ? [1e-30, 1e-21, 1e30] : [1e-200, 1e-160, 1e200];
    for (const value of [...scales, tiny, huge]) {
      const s = round(value);
      it(`recovers represented spread at ${s}`, () => {
        const vector = make([s, -s], [2]);
        const input = [9, s, s, 3, 7, -s, s, -3];
        const matrix = make(input, [2, 4]);
        const reversed = matrix.getItem('::-1,1');
        for (const ddof of [0, 1] as const) {
          const factor = Math.sqrt(2 / (2 - ddof));
          const expected = round(s * factor);
          const check = (actual: number) => {
            if (!Number.isFinite(expected) || s === tiny) expect(actual).toBe(expected);
            else expect(Math.abs(actual / expected - 1)).toBeLessThan(single ? 2e-7 : 5e-16);
          };
          check(np.std(vector, { ddof }));
          check(np.std(reversed, { ddof }));
          const out = np.std(matrix, { axis: 0, ddof, keepdims: true });
          expect(out.shape).toEqual([1, 4]);
          expect(out.dtype).toBe(matrix.dtype);
          check(out.item([0, 1]));
          expect(out.item([0, 2])).toBe(0);
          expect(out.item([0, 3])).toBe(round(Math.sqrt(18 / (2 - ddof))));
          check(np.std(matrix.T, { axis: 1, ddof }).item([1]));
          expect(np.std(np.broadcastTo(make([s], [1]), [7]), { ddof })).toBe(0);
        }
        expect(Array.from(np.toTypedArray(matrix))).toEqual(input);
      });
    }
    it('preserves adjacent values at a huge offset and nonfinite inputs', () => {
      const x = 2 ** (single ? 110 : 900);
      const step = x * 2 ** (single ? -23 : -52);
      expect(np.std(make([x, x + step], [2]))).toBe(step / 2);
      for (const bad of [NaN, Infinity, -Infinity]) {
        expect(np.std(make([bad, x], [2]))).toBeNaN();
      }
    });
  }
});
