import { describe, expect, it, vi } from 'vitest';
import * as np from '../../js/index.js';
import * as loader from '../../js/loader.js';

describe('scoped transpose', () => {
  it('reverses axes, preserves precision and exports independent copies', () => {
    for (const shape of [[], [3], [2, 3], [2, 3, 4], [2, 0]]) {
      const n = shape.reduce((a, b) => a * b, 1);
      const data = Float64Array.from({ length: n }, (_, i) => i === 0 ? -0 : i);
      const single = Float32Array.from(data);
      const a = np.fromFloat64Array(data, shape);
      const b = np.fromFloat32Array(single, shape);
      const kept = np.withFloat64Scope(s => {
        const view = s.transpose(s.borrow(a));
        expect(s.read(view)).toEqual(np.toTypedArray(a.T));
        return s.keep(view);
      });
      const copy = np.withFloat32Scope(s => {
        const view = s.transpose(s.borrow(b));
        expect(s.read(view)).toEqual(np.toTypedArray(b.T));
        return s.keep(view);
      });
      expect(kept.sharesMemory(a)).toBe(false);
      expect(copy.sharesMemory(b)).toBe(false);
      expect(kept.shape).toEqual([...shape].reverse());
      expect(copy.shape).toEqual(kept.shape);
      expect(np.toTypedArray(kept.T)).toEqual(data);
      expect(np.toTypedArray(copy.T)).toEqual(single);
      expect(np.toTypedArray(a)).toEqual(data);
      expect(np.toTypedArray(b)).toEqual(single);
    }
  });

  it('releases the Wasm view on failure and computes a Gram matrix on recovery', () => {
    const source = np.array([[1, 2], [3, 4], [5, 6]]);
    const release = vi.spyOn(loader, 'releasePrivateTemporary');
    let stale!: np.ScopedFloat64;
    try {
      expect(() => np.withFloat64Scope(s => {
        const x = s.borrow(source);
        stale = s.transpose(x);
        expect(() => Reflect.apply(s.transpose, s, [x, [0, 1]])).toThrow();
        throw new Error('discard batch');
      })).toThrow('discard batch');
      if (np.tier === 'wasm') expect(release).toHaveBeenCalledTimes(1);
      const gram = np.withFloat64Scope(s => {
        expect(() => s.transpose(stale)).toThrow(/this Float64 scope/);
        const x = s.borrow(source);
        return s.read(s.matmul(s.transpose(x), x));
      });
      expect(gram).toEqual(Float64Array.of(35, 44, 44, 56));
      expect(np.toTypedArray(source)).toEqual(Float64Array.of(1, 2, 3, 4, 5, 6));
    } finally {
      release.mockRestore();
    }
  });
});
