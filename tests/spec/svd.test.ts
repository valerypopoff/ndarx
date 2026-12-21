import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('reduced SVD', () => {
  it('checks reconstruction and orthogonality across shapes and scales', () => {
    for (const [m, n] of [[1, 1], [1, 6], [5, 1], [3, 3], [5, 8], [37, 5], [4, 128], [0, 3], [2, 0]]) {
      for (const scale of [0, 1, 1e-290, 1e290]) {
        const k = Math.min(m, n);
        const a = Float64Array.from({ length: m * n }, (_, i) => scale * Math.sin(i + 1));
        const [u, s, vh] = np.svd(np.fromFloat64Array(a, [m, n]));
        expect([u.shape, s.shape, vh.shape]).toEqual([[m, k], [k], [k, n]]);
        const l = np.toTypedArray(u), d = np.toTypedArray(s), r = np.toTypedArray(vh);
        for (let i = 0; i < k; i++) {
          expect(d[i] >= 0 && (!i || d[i - 1] >= d[i])).toBe(true);
          for (let j = 0; j < k; j++) {
            let left = 0, right = 0;
            for (let h = 0; h < m; h++) left += l[h * k + i] * l[h * k + j];
            for (let h = 0; h < n; h++) right += r[i * n + h] * r[j * n + h];
            expect(left).toBeCloseTo(Number(i === j), 11);
            expect(right).toBeCloseTo(Number(i === j), 11);
          }
        }
        for (let i = 0; i < m * n; i++) {
          let x = 0;
          for (let j = 0; j < k; j++) x += l[Math.floor(i / n) * k + j] * d[j] * r[j * n + i % n];
          expect(Math.abs((x - a[i]) / (scale || 1))).toBeLessThan(1e-12);
        }
      }
    }
  });

  it('retains small independent directions and orders tied singular values', () => {
    const a = np.array([[0, 4, 0], [4, 0, 0], [0, 0, 1e-20]]);
    const [u, s, vh] = np.svd(a);
    expect(s.tolist()).toEqual([4, 4, 1e-20]);
    expect(np.matmul(np.multiply(u, s), vh).tolist()).toEqual(a.tolist());
    const kept = np.toTypedArray(s);
    structuredClone(kept.buffer, { transfer: [kept.buffer] });
    expect(np.toTypedArray(s)[2]).toBe(1e-20);
  });

  it('rejects invalid input and overflow and preserves offset inputs and owned factors', () => {
    for (const a of [np.ones([2]), np.ones([2, 3]).T, np.array([[NaN]]), np.array([[Infinity]]),
      np.array([[Number.MAX_VALUE, Number.MAX_VALUE]]), np.array([[1e300, 1e-300]]),
      np.fromFloat32Array(new Float32Array(4), [2, 2])]) {
      expect(() => Reflect.apply(np.svd, null, [a])).toThrow(np.NdarxError);
    }
    const a = np.array([[99, 99], [3, 0], [0, 4]]).getItem('1:');
    expect(() => Reflect.apply(np.svd, null, [a, false])).toThrow(np.NdarxError);
    const factors = np.svd(a);
    for (const x of factors) {
      expect(x.isView).toBe(false);
      expect(x.sharesMemory(a)).toBe(false);
      for (const y of factors) if (x !== y) expect(x.sharesMemory(y)).toBe(false);
      np.toTypedArray(x).fill(42);
    }
    expect(factors[1].tolist()).toEqual([4, 3]);
    expect(a.tolist()).toEqual([[3, 0], [0, 4]]);
  });
});
