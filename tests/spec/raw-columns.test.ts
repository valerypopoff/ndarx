import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('Raw channel reductions', () => {
  it('distinguishes signed silence from underflow in every lane, tail and block', () => {
    for (const rows of [7, 8, 9, 128, 129, 8192, 8195]) {
      const x = new Float64Array(rows * 3).fill(-0);
      const quiet = np.rmsColumns(x, 3);
      expect(quiet).toEqual(Float64Array.of(0, 0, 0));
      for (let pos = Math.max(0, rows - 16); pos < rows; pos++) {
        x[pos * 3 + 1] = -1e-200; // its square rounds to zero
        const axes = np.rmsColumns(x, 3);
        expect(axes).toEqual(Float64Array.of(0, 1e-200 * Math.sqrt(1 / rows), 0));
        x[pos * 3 + 1] = 0;
      }
      expect(quiet).toEqual(Float64Array.of(0, 0, 0));
    }
  });

  it('keeps pairwise rounding for bursts across block boundaries', () => {
    const rows = 16407;
    for (const start of [133, 4097, 8191, 8192, 8201, 16384]) {
      const x = new Float64Array(rows * 3);
      for (let i = start; i < rows - 1; i++) {
        const sample = Math.sin(i);
        x[3 * i] = sample;
        x[3 * i + 1] = sample * 1e-200;
        x[3 * i + 2] = sample * 1e200;
      }
      const a = np.fromFloat64Array(x, [rows, 3]);
      expect(np.rmsColumns(x, 3)).toEqual(np.toTypedArray(np.rms(a, { axis: 0 })));
    }
  });

  it('recovers later larger readings without mixing quiet, exceptional and faulty channels', () => {
    const x = new Float64Array(4096 * 4);
    x[32] = Number.MIN_VALUE;
    x[1024] = 3e-200;
    x[x.length - 4] = -4e-200;
    x[x.length - 3] = Number.MAX_VALUE;
    x[x.length - 2] = NaN;
    const held = np.rmsColumns(x, 4);
    expect(held[0] / (5e-200 / 64)).toBeCloseTo(1, 14);
    expect(held[1]).toBe(Number.MAX_VALUE / 64);
    expect(held[2]).toBeNaN();
    expect(held[3]).toBe(0);
    x.fill(0);
    expect(np.rmsColumns(x, 4)).toEqual(new Float64Array(4));
  });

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
