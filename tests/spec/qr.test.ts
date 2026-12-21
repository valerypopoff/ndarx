import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('reduced QR', () => {
  it('checks reconstruction and orthogonality across shapes and column scales', () => {
    for (const [m, n] of [[0, 3], [2, 0], [1, 1], [1, 7], [6, 1], [5, 5], [4, 13], [97, 5]]) {
      for (const scale of [0, 1, 1e-290, 1e290]) {
        const k = Math.min(m, n);
        const data = Float64Array.from({ length: m * n }, (_, i) =>
          Math.sin(i + 1) * (i % n === 0 ? scale : 1));
        const a = np.fromFloat64Array(data, [m, n]);
        const [q, r] = np.qr(a);
        expect([q.shape, r.shape]).toEqual([[m, k], [k, n]]);
        const l = np.toTypedArray(q), u = np.toTypedArray(r);
        for (let i = 0; i < k; i++) {
          for (let j = 0; j < k; j++) {
            if (j < i) expect(u[i * n + j]).toBe(0);
            let dot = 0;
            for (let h = 0; h < m; h++) dot += l[h * k + i] * l[h * k + j];
            expect(dot).toBeCloseTo(Number(i === j), 11);
          }
        }
        for (let i = 0; i < data.length; i++) {
          let value = 0;
          for (let h = 0; h < k; h++) value += l[Math.floor(i / n) * k + h] * u[h * n + i % n];
          expect(Math.abs((value - data[i]) / (i % n === 0 && scale ? scale : 1))).toBeLessThan(1e-12);
        }
      }
    }
  });

  it('rejects invalid matrices and returns independent factors after failure', () => {
    for (const a of [np.ones([2]), np.ones([2, 3]).T, np.array([[NaN]]), np.array([[Infinity]]),
      np.array([[Number.MAX_VALUE], [Number.MAX_VALUE]]), np.array([[1e300], [1e-300]]),
      np.fromFloat32Array(new Float32Array(4), [2, 2])]) {
      expect(() => Reflect.apply(np.qr, null, [a])).toThrow(np.NdarxError);
    }
    const a = np.array([[9, 9], [1e300, 0], [0, 1e-300]]).getItem('1:');
    expect(() => Reflect.apply(np.qr, null, [a, 'complete'])).toThrow(np.NdarxError);
    const [q, r] = np.qr(a);
    expect(q.sharesMemory(r)).toBe(false);
    for (const x of [q, r]) {
      expect(x.isView).toBe(false);
      expect(x.sharesMemory(a)).toBe(false);
      np.toTypedArray(x).fill(NaN);
    }
    expect(Math.abs(r.item([0, 0])) / 1e300).toBeCloseTo(1, 12);
    expect(Math.abs(r.item([1, 1])) / 1e-300).toBeCloseTo(1, 12);
    expect(a.item([1, 1])).toBe(1e-300);
  });
});
