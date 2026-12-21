import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('supported Fourier transforms', () => {
  it('keeps owned vector metadata independent of input shape, stride and views', () => {
    const shape = [4];
    const x = np.fromFloat64Array(Float64Array.of(9, 1, 2, 3), shape);
    shape[0] = 1;
    expect(x.shape).toEqual([4]);
    const empty = np.fromFloat64Array(new Float64Array(0), [-0]);
    expect(empty.size).toBe(0);
    expect(empty.shape).toEqual([0]);
    const slice = x.getItem('1:');
    expect(slice.isView).toBe(true);
    const z = np.fft(slice);
    for (const a of [x, z.real, z.imag, np.ifft(z).real]) {
      expect(a.shape).toEqual([a === x ? 4 : 3]);
      expect(a.strides).toEqual([1]);
      expect(a.isView).toBe(false);
      expect(a.isCContiguous && a.isFContiguous).toBe(true);
      expect(a.nbytes).toBe(a.size * 8);
      expect(Object.isFrozen(a.strides) && Object.isFrozen(a.shape)).toBe(true);
    }
  });

  it('honors overlapping offsets and returns independent owned components', () => {
    const source = np.array([99, 1, 2, 3, 4]);
    const real = source.getItem('1:4');
    const imag = source.getItem('2:');
    const first = np.fft({ real, imag });
    const other = np.fft({ real, imag });
    expect(first.real.sharesMemory(source)).toBe(false);
    expect(first.real.sharesMemory(first.imag)).toBe(false);
    expect(first.real.sharesMemory(other.real)).toBe(false);
    expect(first.imag.sharesMemory(other.imag)).toBe(false);
    np.toTypedArray(other.imag).fill(NaN);
    const back = np.ifft(first);
    for (let j = 0; j < 3; j++) {
      expect(back.real.item([j])).toBeCloseTo(j + 1, 13);
      expect(back.imag.item([j])).toBeCloseTo(j + 2, 13);
    }
    expect(source.tolist()).toEqual([99, 1, 2, 3, 4]);
  });

  it('scales near the limits before inverse normalization', () => {
    for (const a of [Number.MAX_VALUE, Number.MIN_VALUE]) {
      expect(np.ifft(np.array([a, a])).real.tolist()).toEqual([a, 0]);
      expect(np.ifft({ real: np.array([a, a]), imag: np.array([a, -a]) }).imag.tolist()).toEqual([0, a]);
    }
    expect(() => np.fft(np.array([1e308, 1e308]))).toThrow(/overflow/);
  });

  it('returns only the independent bins with owned storage and correct endpoint weights', () => {
    for (const n of [1, 2, 3, 6, 7, 31, 512, 4095, 4096]) {
      const source = np.fromFloat64Array(Float64Array.from({ length: n + 1 },
        (_, j) => Math.cos(17 * j) + (j % 2 ? 1 : -1)), [n + 1]);
      const input = source.getItem('1:');
      const z = np.rfft(input), full = np.fft(input);
      const bins = Math.floor(n / 2) + 1;
      for (const part of ['real', 'imag'] as const) {
        expect(z[part].shape).toEqual([bins]);
        expect(z[part].isView).toBe(false);
        expect(z[part].sharesMemory(source)).toBe(false);
        expect(np.toTypedArray(z[part])).toEqual(np.toTypedArray(full[part]).slice(0, bins));
      }
      expect(z.real.sharesMemory(z.imag)).toBe(false);
      const re = np.toTypedArray(z.real), im = np.toTypedArray(z.imag);
      let energy = 0;
      for (let k = 0; k < bins; k++) {
        const endpoint = k === 0 || k * 2 === n;
        if (endpoint) expect(im[k]).toBe(0);
        energy += (endpoint ? 1 : 2) * (re[k] ** 2 + im[k] ** 2);
      }
      const reference = np.toTypedArray(input).reduce((sum, x) => sum + x * x, 0);
      expect(Math.abs(energy / n - reference)).toBeLessThan(reference * 1e-12);
    }
  });

  it('scales real spectra and rejects complex input and overflow', () => {
    for (const a of [Number.MAX_VALUE, Number.MIN_VALUE]) {
      expect(np.rfft(np.array([0, a])).real.tolist()).toEqual([a, -a]);
    }
    expect(() => np.rfft(np.array([1e308, 1e308]))).toThrow(/overflow/);
    const x = np.array([1, 2]);
    expect(() => Reflect.apply(np.rfft, null, [{ real: x, imag: x }])).toThrow(np.NdarxError);
    expect(np.rfft(x).real.tolist()).toEqual([3, -1]);
  });

  it('reconstructs odd and even frames with independent owned results', () => {
    for (const n of [1, 2, 3, 4, 5, 31, 128, 255, 4095, 4096]) {
      const x = Float64Array.from({ length: n }, (_, j) => Math.sin(3 * j) - Math.cos(7 * j));
      const z = np.rfft(np.fromFloat64Array(x, [n]));
      const restored = np.irfft(z, n);
      expect(restored.shape).toEqual([n]);
      expect(restored.isView).toBe(false);
      expect(restored.sharesMemory(z.real)).toBe(false);
      expect(restored.sharesMemory(z.imag)).toBe(false);
      expect(restored.sharesMemory(np.irfft(z, n))).toBe(false);
      const y = np.toTypedArray(restored);
      expect(y.reduce((err, v, i) => Math.max(err, Math.abs(v - x[i])), 0)).toBeLessThan(1e-12);
    }
  });

  it('handles shared offsets, extremes and ignored imaginary endpoints', () => {
    const a = np.array([100, 1, 2, 3, 4]);
    const z = { real: a.getItem('1:4'), imag: a.getItem('2:') };
    expect(np.irfft(z, 4).tolist()).toEqual([2, -2, 0, 1]);
    expect(a.tolist()).toEqual([100, 1, 2, 3, 4]);
    for (const v of [Number.MAX_VALUE, Number.MIN_VALUE]) {
      const real = np.array([v, v]);
      const imag = np.array([Number.MAX_VALUE, -Number.MAX_VALUE]);
      expect(np.irfft({ real, imag }, 2).tolist()).toEqual([v, 0]);
    }
    const m = Number.MAX_VALUE;
    const big = { real: np.array([m, m, 0, -m, -m]), imag: np.array([0, -m, -m, -m, 0]) };
    expect(() => np.irfft(big, 8)).toThrow(/overflow/);
  });

  it('rejects invalid real inverse inputs before returning a result and recovers', () => {
    const real = np.array([1, 2]), z = { real, imag: real };
    for (const n of [0, -1, 1.5, NaN, Infinity, 4, Number.MAX_SAFE_INTEGER, 2 ** 32 + 2]) {
      expect(() => np.irfft(z, n)).toThrow(np.NdarxError);
    }
    for (const bad of [undefined, null, real, { real }, { ...z, extra: 1 }, { real, imag: np.zeros([1]) },
      { real, imag: np.array([Infinity, 0]) }, { real, imag: np.array([0, NaN]) },
      { real, imag: real.getItem('::-1') }, { real, imag: np.zeros([1, 2]) },
      { real, imag: np.fromFloat32Array(new Float32Array(2), [2]) }]) {
      expect(() => Reflect.apply(np.irfft, null, [bad, 2])).toThrow(np.NdarxError);
    }
    expect(() => Reflect.apply(np.irfft, null, [z])).toThrow(np.NdarxError);
    expect(np.irfft(z, 2).tolist()).toEqual([1.5, -0.5]);
  });

  for (const op of [np.fft, np.ifft, np.rfft]) {
    it(op.name + ' rejects malformed inputs and recovers', () => {
      const real = np.array([1, 2]);
      for (const value of [null, {}, { real }, { real, imag: np.ones([1]) }, np.zeros([0]),
        np.zeros([2, 1]), np.array([NaN]), { real, imag: np.array([0, Infinity]) },
        np.fromFloat32Array(new Float32Array(2), [2]), real.getItem('::-1')]) {
        expect(() => Reflect.apply(op, null, [value])).toThrow(np.NdarxError);
      }
      expect(() => Reflect.apply(op, null, [real, 1])).toThrow(np.NdarxError);
      expect(op(np.array([7])).real.tolist()).toEqual([7]);
    });
  }
});
