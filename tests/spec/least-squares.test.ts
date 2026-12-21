import { describe, expect, it } from 'vitest';
import * as experimental from '../../js/experimental.js';
import * as np from '../../js/index.js';

describe('least-squares diagnostics', () => {
  const options = { diagnostics: true } as const;
  it('uses the same coefficients and reports the original spectrum across extreme scales', () => {
    for (const scale of [Number.MIN_VALUE, 1e-300, 1, 1e300]) {
      const a = np.array([[2 * scale, 0], [0, scale]]);
      const b = np.array([2 * scale, scale]);
      const fit = np.lstsq(a, b, options);
      expect(np.toTypedArray(fit.coefficients)).toEqual(np.toTypedArray(np.lstsq(a, b)));
      expect(fit.rank).toBe(2);
      expect(fit.fullColumnRank).toBe(true);
      expect(fit.conditionNumber).toBeCloseTo(2, 12);
      expect(fit.singularValues[0] / scale).toBeCloseTo(2, 12);
      expect(fit.singularValues[1] / scale).toBeCloseTo(1, 12);
      expect(fit.cutoff).toBe(2 * Number.EPSILON * fit.singularValues[0]);
    }
  });

  it('distinguishes a wide full-row-rank design from rank loss', () => {
    const a = np.array([[1, 0, 0], [0, 3, 0]]);
    const b = np.array([[1, 2], [3, 6]]);
    const wide = np.lstsq(a, b, options);
    expect(wide.rank).toBe(2);
    expect(wide.fullColumnRank).toBe(false);
    expect(wide.conditionNumber).toBeCloseTo(3, 12);
    expect(wide.coefficients.shape).toEqual([3, 2]);
    expect(np.toTypedArray(wide.coefficients)).toEqual(np.toTypedArray(np.lstsq(a, b)));
    const tall = new Float64Array(128);
    tall[0] = 1;
    tall[3] = 1e-14;
    const deficient = np.lstsq(np.fromFloat64Array(tall, [64, 2]), np.ones([64]), options);
    expect(deficient.cutoff).toBe(64 * Number.EPSILON);
    expect(deficient.rank).toBe(1);
    expect(deficient.conditionNumber).toBe(Infinity);
    expect(deficient.singularValues[1]).toBeGreaterThan(0);
    expect(deficient.coefficients.item([1])).toBe(0);
  });

  it('handles empty spectra, zero designs and empty target columns', () => {
    for (const [m, n] of [[0, 2], [2, 0], [4, 3]]) {
      const fit = np.lstsq(np.zeros([m, n]), np.zeros([m]), options);
      expect(fit.rank).toBe(0);
      expect(fit.cutoff).toBe(0);
      expect(fit.singularValues).toEqual(new Float64Array(Math.min(m, n)));
      expect(fit.conditionNumber).toBe(Infinity);
      expect(fit.coefficients.shape).toEqual([n]);
    }
    const empty = np.lstsq(np.ones([8, 1]), np.zeros([8, 0]), options);
    expect(empty.rank).toBe(1);
    expect(empty.coefficients.shape).toEqual([1, 0]);
  });

  it('reports conditioning for nearly dependent noisy columns and owns the spectrum after scope exit', () => {
    const step = 2 ** -28, rows = 4096;
    const x = new Float64Array(rows * 3), y = new Float64Array(rows);
    for (let i = 0; i < rows; i++) {
      const a = i & 1 ? 1 : -1, b = i & 2 ? 1 : -1;
      x.set([1, a, a + step * b], 3 * i);
      y[i] = 1 + a - step * b + (i & 4 ? 1 : -1) / 32;
    }
    const held = np.withFloat64Scope(s => {
      const a = s.from(x, [rows, 3]), b = s.from(y, [rows]);
      const fit = s.lstsq(a, b, options);
      expect(fit.fullColumnRank).toBe(true);
      expect(fit.conditionNumber * step).toBeCloseTo(2, 5);
      expect(s.read(fit.coefficients)).toEqual(s.read(s.lstsq(a, b)));
      return fit.singularValues;
    });
    const fresh = np.lstsq(np.fromFloat64Array(x, [rows, 3]), np.fromFloat64Array(y, [rows]), options);
    expect(held.buffer.byteLength).toBe(24);
    expect(held).toEqual(fresh.singularValues);
    held.fill(0);
    expect(fresh.singularValues[2]).toBeGreaterThan(0);
  });

  it('rejects invalid options and unrepresentable spectra without affecting ordinary fits', () => {
    const call = np.lstsq as (...args: unknown[]) => unknown;
    const a = np.ones([2, 1]), b = np.ones([2]);
    for (const bad of [{}, null, { diagnostics: 1 }, { diagnostics: true, rcond: 1 }]) {
      expect(() => call(a, b, bad)).toThrow(np.NdarxError);
    }
    const huge = np.array([[Number.MAX_VALUE], [Number.MAX_VALUE]]);
    expect(() => np.lstsq(huge, b, options)).toThrow(np.NdarxError);
    expect(np.lstsq(huge, b).shape).toEqual([1]);
    expect(np.lstsq(a, b, options).rank).toBe(1);
  });
});

describe('public Float64 least squares', () => {
  it('keeps both leading modes of a dependent checkerboard and its transpose', () => {
    for (const [m, n] of [[3, 11], [11, 3], [16, 3], [3, 16], [7, 7]]) {
      const a = Array.from({ length: m }, (_, i) =>
        Array.from({ length: n }, (_, j) => (i + j) % 2));
      const b = a.map((_, i) => [i + 1, i % 2 ? -2 : 3]);
      const fit = np.lstsq(np.array(a), np.array(b));
      const matrix = experimental.array(a);
      const inverse = experimental.linalg.pinv(matrix);
      expect(experimental.linalg.matrix_rank(matrix)).toBe(2);
      expect(inverse.shape).toEqual([n, m]);
      // Each parity block is all ones. Average its targets, then split
      // the weight equally across identical features for minimum norm.
      for (let j = 0; j < n; j++) {
        const rows = a.filter(row => row[j]).length;
        const cols = a[1 - j % 2].filter(Boolean).length;
        for (let i = 0; i < m; i++) {
          expect(inverse.item([j, i])).toBeCloseTo(a[i][j] / (rows * cols), 12);
        }
        for (let t = 0; t < 2; t++) {
          const sum = b.reduce((s, row, i) => s + row[t] * a[i][j], 0);
          expect(fit.item([j, t])).toBeCloseTo(sum / (rows * cols), 12);
        }
      }
    }
  });

  it('does not invert QR roundoff from an exact duplicate sensor', () => {
    const rows = 64_000;
    const values = Float64Array.from({ length: rows * 4 }, (_, i) =>
      ((i >> 2) >> (i % 4 % 3)) & 1 ? 1 : -1);
    const a = experimental.fromFloat64Array(values, [rows, 4]);
    expect(experimental.linalg.matrix_rank(a)).toBe(3);
    const inverse = experimental.toTypedArray(experimental.linalg.pinv(a));
    let worst = 0;
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < 4; j++) {
        const expected = values[4 * i + j] * (j === 0 || j === 3 ? 0.5 : 1);
        worst = Math.max(worst, Math.abs(inverse[j * rows + i] * rows - expected));
      }
    }
    expect(worst).toBeLessThan(1e-9);
  });

  it('scales relative cutoffs while preserving absolute rank tolerances', () => {
    const { array, linalg } = experimental;
    for (const scale of [1e-308, 1, 1e308]) {
      const a = array([[scale, 0], [0, scale]]);
      expect(linalg.matrix_rank(a)).toBe(2);
      expect(linalg.matrix_rank(a, scale / 2)).toBe(2);
      expect(linalg.matrix_rank(a, scale)).toBe(0);
      expect(linalg.pinv(a).item([1, 1]) * scale).toBeCloseTo(1, 12);
    }
    const truncated = linalg.pinv(array([[1e20, 0], [0, 1]]));
    expect(truncated.item([1, 1])).toBe(0);
    expect(() => linalg.pinv(array([[Number.MIN_VALUE]]))).toThrow();
    for (const value of [Infinity, NaN]) {
      expect(() => linalg.matrix_rank(array([[value]]))).toThrow();
      expect(() => linalg.pinv(array([[value]]))).toThrow();
    }
  });

  it('accepts contiguous offsets, leaves inputs unchanged and owns each result', () => {
    const a = np.array([[9, 9], [1, 0], [0, 1], [1, 1]]).getItem('1:');
    const b = np.array([9, 2, 3, 5]).getItem('1:');
    const fit = np.lstsq(a, b);
    expect(fit.shape).toEqual([2]);
    expect(fit.dtype).toBe('float64');
    expect(fit.isView).toBe(false);
    expect(fit.sharesMemory(a)).toBe(false);
    expect(fit.sharesMemory(b)).toBe(false);
    const out = np.toTypedArray(fit);
    out.fill(NaN);
    expect(fit.item([0])).toBeCloseTo(2, 12);
    expect(fit.item([1])).toBeCloseTo(3, 12);
    expect(np.lstsq(a, b).sharesMemory(fit)).toBe(false);
    expect(a.tolist()).toEqual([[1, 0], [0, 1], [1, 1]]);
    expect(b.tolist()).toEqual([2, 3, 5]);
  });

  it('keeps a single matrix target two-dimensional and handles empty axes', () => {
    expect(np.lstsq(np.ones([3, 1]), np.ones([3, 1])).shape).toEqual([1, 1]);
    expect(np.lstsq(np.zeros([0, 2]), np.zeros([0])).tolist()).toEqual([0, 0]);
    expect(np.lstsq(np.zeros([3, 0]), np.ones([3])).shape).toEqual([0]);
    expect(np.lstsq(np.ones([3, 2]), np.zeros([3, 0])).shape).toEqual([2, 0]);
    expect(() => np.lstsq(np.zeros([0, 50000]), np.zeros([0, 50000]))).toThrow();
  });

  it('retains small independent directions and drops sub-cutoff singular values', () => {
    const a = np.array([[1, 0, 0], [0, 1e-10, 0], [0, 0, 1e-20]]);
    const x = np.lstsq(a, np.array([1, 2e-10, 1]));
    expect(x.item([0])).toBeCloseTo(1, 12);
    expect(x.item([1])).toBeCloseTo(2, 12);
    expect(x.item([2])).toBeCloseTo(0, 12);
    const d = 1e-10;
    const design = np.array([[1, 1], [1, 1 + d], [1, 1 - d]]);
    const weights = np.lstsq(design, np.array([1, 1 - d, 1 + d]));
    expect(weights.item([0])).toBeCloseTo(2, 5);
    expect(weights.item([1])).toBeCloseTo(-1, 5);
  });

  it('handles extreme magnitudes without overflowing the projection', () => {
    for (const v of [1e308, 1e-308]) {
      const x = np.lstsq(np.array([[v], [v], [v], [v]]), np.array([v, v, v, v]));
      expect(x.item([0])).toBeCloseTo(1, 12);
    }
    const x = np.lstsq(np.array([[1], [1]]), np.array([[1e300, 1e-300], [1e300, 1e-300]]));
    expect(x.item([0, 0]) / 1e300).toBeCloseTo(1, 12);
    expect(x.item([0, 1]) / 1e-300).toBeCloseTo(1, 12);
  });

  it('preserves rank, minimum norm and target order through tall QR reduction', () => {
    const rows = 128;
    const data = new Float64Array(rows * 3);
    const targets = new Float64Array(rows * 2);
    for (let i = 0; i < rows; i++) {
      const x = i % 2 ? 1 : -1;
      const z = i % 4 < 2 ? 1 : -1;
      data.set([x, z, x], 3 * i);
      targets.set([4 * x - 3 * z, -2 * x + 5 * z], 2 * i);
    }
    const a = np.fromFloat64Array(data, [rows, 3]);
    const b = np.fromFloat64Array(targets, [rows, 2]);
    const check = (fit: np.SupportedNdArray<'float64'>, expected: number[]) => {
      expect(fit.shape).toEqual([expected.length / 2, 2]);
      np.toTypedArray(fit).forEach((v, i) => expect(v).toBeCloseTo(expected[i], 11));
    };
    check(np.lstsq(a, b), [2, -1, -3, 5, 2, -1]);
    check(np.lstsq(a.take([0, 1], 1), b), [4, -2, -3, 5]);
    check(np.lstsq(np.zeros([rows, 2]), b), [0, 0, 0, 0]);
    // The cutoff must use the original row count even after compression.
    const small = new Float64Array(rows * 2);
    small[0] = 1;
    small[3] = 1e-14;
    const result = np.lstsq(np.fromFloat64Array(small, [rows, 2]), np.ones([rows]));
    expect(result.item([0])).toBeCloseTo(1, 12);
    expect(result.item([1])).toBe(0);
  });

  it('rejects invalid inputs and recovers for the next fit', () => {
    const a = np.ones([2, 1]), b = np.ones([2]);
    const call = np.lstsq as (...args: unknown[]) => unknown;
    for (const args of [[b, b], [a, np.ones([3])], [a, np.fromFloat64Array(new Float64Array(2), [2, 1, 1])],
      [np.ones([2, 2]).T, b], [a, b.getItem('::-1')], [np.ones([2, 2], 'float32'), b],
      [a, np.array([Infinity, 1])], [np.array([[NaN], [0]]), b], [a, b, 0], [a], [{}, b]]) {
      expect(() => call(...args)).toThrow(np.NdarxError);
    }
    expect(np.lstsq(a, b).item([0])).toBeCloseTo(1, 12);
  });
});
