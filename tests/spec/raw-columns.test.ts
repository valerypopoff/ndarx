import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('Raw channel reductions', () => {
  for (const Type of [Float32Array, Float64Array]) {
    const single = Type === Float32Array;
    const max = single ? 3.4028234663852886e38 : Number.MAX_VALUE;
    const tiny = single ? 2 ** -149 : Number.MIN_VALUE;
    const offset = single ? 2 ** 22 : 2 ** 51;

    it(Type.name + ' handles extreme channels, faults and missing readings independently', () => {
      const x = Type.of(max, tiny, 0, NaN, Infinity, offset, NaN,
        -max, -tiny, -0, 2, NaN, offset + 1, NaN);
      const axes = np.rmsColumns(x, 7);
      expect(axes.slice(0, 5)).toEqual(Type.of(max, tiny, 0, NaN, NaN));
      const { std, missing } = np.nanstdColumns(x, 7);
      expect(missing).toBe(4);
      expect(std).toEqual(Type.of(max, tiny, 0, 0, NaN, .5, NaN));
      expect(np.nanstdColumns(Type.of(Infinity, 2), 1).std[0]).toBeNaN();
      expect(np.rmsColumns(Type.of(Infinity, 2), 1)[0]).toBe(Infinity);
      expect(np.nanstdColumns(new Type(), 2)).toEqual({ missing: 0, std: Type.of(NaN, NaN) });
      expect(np.rmsColumns(new Type(), 2)).toEqual(Type.of(NaN, NaN));
    });

    it(Type.name + ' preserves the shaped kernels across widths, tails and mixed scales', () => {
      let seed = 318;
      const draw = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32 - .5;
      for (const width of [1, 3, 8, 13]) for (const rows of [1, 7, 8, 127, 128, 129, 513, 8192, 8195]) {
        const x = Type.from({ length: width * rows }, (_, i) => {
          const v = draw(), col = i % width;
          if (col === 1) return offset + Math.round(v * 10);
          if (col === 2) return v * (single ? 1e-32 : 1e-190);
          if (col === 3) return v * (single ? 1e32 : 1e190);
          return col === 4 && v < -.25 ? NaN : v;
        });
        const a = single ? np.fromFloat32Array(x as Float32Array, [rows, width])
          : np.fromFloat64Array(x as Float64Array, [rows, width]);
        expect(np.rmsColumns(x, width)).toEqual(np.toTypedArray(np.rms(a, { axis: 0 })));
        const result = np.nanstdColumns(x, width);
        expect(result.std).toEqual(np.toTypedArray(np.nanstd(a, { axis: 0 })));
        expect(result.missing).toBe(np.countNonzero(np.isnan(a)));
      }
    });

    it(Type.name + ' isolates offset and shared inputs and keeps outputs transferable', () => {
      for (const buffer of [new ArrayBuffer(64), new SharedArrayBuffer(64)]) {
        const x = new Type(buffer, Type.BYTES_PER_ELEMENT, 4);
        x.set([3, 4, -3, -4]);
        const rms = np.rmsColumns(x, 2);
        const { std } = np.nanstdColumns(x, 2);
        expect(x).toEqual(Type.of(3, 4, -3, -4));
        x.fill(0);
        for (const output of [std, rms]) {
          expect(structuredClone(output, { transfer: [output.buffer] })).toEqual(Type.of(3, 4));
        }
      }
    });
  }

  it('rejects wrong dtypes, detached views and partial rows', () => {
    const detached = new Float64Array(4);
    structuredClone(detached, { transfer: [detached.buffer] });
    for (const op of [np.rmsColumns, np.nanstdColumns]) {
      for (const args of [[detached, 2], [new Uint32Array(4), 1], [new Float64Array(3), 2],
        [new Float64Array(4), 0], [Float32Array.of(1), 1, {}], [new Float64Array(), 2 ** 32]]) {
        expect(() => Reflect.apply(op, null, args)).toThrow();
      }
    }
  });
});
