import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('Float32 channel selection', () => {
  it('selects the strongest calibrated channel for each valid frame', () => {
    const input = Float32Array.of(8, 0, 9, 3, NaN, 1, 1, 6, 2);
    const table = np.fromFloat32Array(input, [3, 3]);
    const valid = np.all(np.isfinite(table), { axis: 1 });
    const x = np.take(table.booleanMask(valid), [2, 0, 1], 1);
    const calibrated = np.clip(x, 0, 7);
    const best = np.argmax(calibrated, { axis: -1, keepdims: true });
    expect(best.dtype).toBe('int32');
    expect(best.shape).toEqual([2, 1]);
    expect(np.toTypedArray(best)).toEqual(Int32Array.of(0, 2));
    expect(np.toTypedArray(np.takeAlongAxis(calibrated, best, 1))).toEqual(Float32Array.of(7, 6));
    expect(calibrated.sharesMemory(x)).toBe(false);
    expect(x.tolist()).toEqual([[9, 8, 0], [2, 1, 6]]);
    expect(table.take([-1, 0, 0], 0).dtype).toBe('float32');
    expect(np.toTypedArray(table)).toEqual(input);
  });

  it('uses first ties and NaNs in logical order, including through views', () => {
    for (const x of [np.array([[1, 1, 0], [NaN, 2, NaN]]),
      np.fromFloat32Array(Float32Array.of(1, 1, 0, NaN, 2, NaN), [2, 3])]) {
      const y = x.getItem(':,::-1');
      expect(np.argmax(y)).toBe(3);
      expect(np.argmin(y)).toBe(3);
      expect(np.toTypedArray(np.argmax(y, { axis: 1 }))).toEqual(Int32Array.of(1, 0));
      expect(np.toTypedArray(np.argmin(x.T.getItem('::-1,:'), { axis: 0 }))).toEqual(Int32Array.of(0, 0));
      expect(np.argmin(y.getItem('0,:'), { axis: 0 }).shape).toEqual([]);
      expect(() => np.argmax(y, { axis: 2 })).toThrow();
      expect(() => np.argmin(y, { axis: 1, keepdims: 1 } as never)).toThrow();
      expect(() => np.argmax(np.zeros([3, 0]), { axis: 1 })).toThrow();
    }
  });

  it('preserves signed zeros, open ends, NaNs and reversed bounds', () => {
    const a = np.fromFloat32Array(Float32Array.of(NaN, -0, 0, Infinity, -Infinity), [5]);
    const x = a.getItem('::-1');
    expect(np.toTypedArray(np.clip(x, 0, .1))).toEqual(Float32Array.of(0, .1, 0, -0, NaN));
    expect(np.toTypedArray(np.clip(x, 2, 1))).toEqual(Float32Array.of(1, 1, 1, 1, NaN));
    expect(np.toTypedArray(np.clip(x, null, 0))).toEqual(Float32Array.of(-Infinity, 0, 0, -0, NaN));
    expect(() => a.take([5], 0)).toThrow();
    expect(a.take([], 0).size).toBe(0);
  });

  it('keeps private indices local to their scope', () => {
    let stale!: () => unknown;
    np.withFloat32Scope(s => {
      const a = s.from(Float32Array.of(1, 9, 4, 3), [2, 2]);
      const b = s.clip(s.take(a, [1, 0], 1), 0, 5);
      const i = s.argmax(b, { axis: 1, keepdims: true });
      expect(s.argmin(b)).toBe(1);
      expect(s.read(s.takeAlongAxis(b, i, 1))).toEqual(Float32Array.of(5, 4));
      stale = () => s.readIndices(i);
    });
    expect(stale).toThrow();
    np.withFloat64Scope(s => {
      const x = s.from(Float64Array.of(2, 1), [2]);
      expect(s.readIndices(s.argmin(x, { axis: 0 }))).toEqual(Int32Array.of(1));
    });
  });
});
