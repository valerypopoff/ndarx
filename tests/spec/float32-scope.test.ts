import { describe, expect, it, vi } from 'vitest';
import * as np from '../../js/index.js';
import * as loader from '../../js/loader.js';

describe('Float32 scope', () => {
  it('owns imports and exports independently and preserves Float32 edge values', () => {
    const input = Float32Array.of(-0, 2 ** -149, NaN, Infinity, -Infinity, 0.1);
    const original = input.slice();
    const { kept, read } = np.withFloat32Scope(s => {
      const a = s.from(input, [3, 2]);
      input.fill(42);
      const flat = s.reshape(s.copy(a), [6]);
      const finite = s.isfinite(flat);
      const valid = s.logicalAnd(finite, s.lessEqual(flat, 0.1));
      const other = s.logicalOr(s.greater(0, flat), s.notEqual(flat, flat));
      expect(s.read(s.booleanMask(flat, other))).toEqual(Float32Array.of(NaN, -Infinity));
      expect(s.read(s.booleanMask(flat, valid))).toEqual(Float32Array.of(-0, 2 ** -149, 0.1));
      expect(s.read(s.where(s.logicalNot(finite), 0, flat))).toEqual(Float32Array.of(-0, 2 ** -149, 0, 0, 0, 0.1));
      expect(s.read(s.where(s.equal(flat, 0.1), flat, 0))).toEqual(Float32Array.of(0, 0, 0, 0, 0, 0.1));
      const selected = s.booleanMask(a, s.rowMask(Uint8Array.of(1, 2, 1)), [1, 0]);
      expect(s.read(selected)).toEqual(Float32Array.of(2 ** -149, -0, 0.1, -Infinity));
      return { kept: s.keep(s.slice(a, ':,0')), read: s.read(a) };
    });
    expect(read).toEqual(original);
    read.fill(5);
    expect(np.toTypedArray(kept)).toEqual(Float32Array.of(-0, NaN, -Infinity));
  });

  it('selects Doppler radar returns by speed and signal strength, preserving range order', () => {
    // Range, bearing, radial velocity, signal level. Keep approaching targets.
    const data = new Float32Array(new SharedArrayBuffer(20 * 4));
    data.set([5, -0, -0.1, 20, 1, 2, -3, 9, 2, 1, 1, 30, 4, 2, -6, 10, NaN, 0, -1, 20]);
    const result = np.withFloat32Scope(s =>
      s.selectRows(data, [null, null, [-6, -0.1], [10, 30]], [1, 0, 2], 3));
    data.fill(0);
    expect(result.aligned).toEqual(Float32Array.of(20, 0, 0, 10, 0));
    expect(result.selected).toEqual(Float32Array.of(-0, 5, -0.1, 2, 4, -6));
    expect(result.aligned.buffer).not.toBe(result.selected.buffer);
    expect(result.selected.buffer.byteLength).toBe(24);
  });

  it('preserves valid signed zeros, subnormals, duplicate columns and Float32 bounds', () => {
    np.withFloat32Scope(s => {
      const v = 2 ** -149;
      const data = Float32Array.of(99, -0, 0.1, v, 0, 0.1, -v, NaN, 0.1, 0, 1, Infinity, 2, 99).subarray(1, 13);
      const out = s.selectRows(data, [null, [0.1, 0.1], null], [2, 0, 2], 0);
      expect(out.aligned).toEqual(Float32Array.of(-0, 0, 0, 0));
      expect(out.selected).toEqual(Float32Array.of(v, -0, v, -v, 0, -v));
      const zero = s.selectRows(Float32Array.of(1, 2, -0, 3), [null, null, [0, 0], null], [0, 1, 2], 2);
      expect(zero.selected).toEqual(Float32Array.of(1, 2, -0));
      expect(zero.aligned).toEqual(Float32Array.of(-0));
    });
  });

  it('validates row selection before reading, recovers and expires on scope exit', () => {
    const data = Float32Array.of(1, 2);
    const select = np.withFloat32Scope(s => {
      expect(() => s.selectRows(data, [], [0], 0)).toThrow();
      expect(() => s.selectRows(data, [null, null, null], [0], 0)).toThrow();
      expect(() => s.selectRows(data, [null], [1], 0)).toThrow();
      expect(() => s.selectRows(data, [null], [], 0)).toThrow();
      expect(() => s.selectRows(data, [null], [0], 0.5)).toThrow();
      for (const limit of [NaN, Infinity, 1e40, -1]) {
        expect(() => s.selectRows(data, [[0, limit]], [0], 0)).toThrow();
      }
      const detached = data.slice();
      const columns = [0];
      Object.defineProperty(columns, 0, { get() {
        structuredClone(detached.buffer, { transfer: [detached.buffer] });
        return 0;
      } });
      expect(() => s.selectRows(detached, [null], columns, 0)).toThrow();
      expect(s.selectRows(data, [null], [0], 0).selected).toEqual(data);
      return s.selectRows;
    });
    expect(() => select(data, [null], [0], 0)).toThrow(/closed/);
  });

  it('composes arithmetic, dense multiplication and reductions', () => {
    np.withFloat32Scope(s => {
      const a = s.from(Float32Array.of(1, 2, 3, 4), [2, 2]);
      const b = s.divide(s.abs(s.multiply(s.subtract(s.add(a, a), a), -2)), 2);
      expect(s.read(s.matmul(a, b))).toEqual(Float32Array.of(7, 10, 15, 22));
      expect(s.mean(b)).toBe(2.5);
      expect(s.std(b)).toBeCloseTo(Math.sqrt(1.25));
      expect(s.read(s.meanAlong(b, 0))).toEqual(Float32Array.of(2, 3));
      expect(s.read(s.stdAlong(b, 1))).toEqual(Float32Array.of(0.5, 0.5));
      expect(s.read(s.stdAlong(b, 0, 1))).toEqual(Float32Array.of(Math.SQRT2, Math.SQRT2));
    });
  });

  it('expires handles and masks, rejects foreign values and enforces synchronous use', () => {
    const invoke = (fn: unknown) => Reflect.apply(np.withFloat32Scope, undefined, [fn]);
    expect(() => invoke(async () => 1)).toThrow(/synchronous/);
    expect(() => invoke(() => ({ then() {} }))).toThrow(/synchronous/);
    expect(() => invoke((s: np.Float32Scope) => s.from(Float32Array.of(1), [1]))).toThrow(/export/);
    expect(() => invoke((s: np.Float32Scope) => s.rowMask(Uint8Array.of(1)))).toThrow(/export/);
    const stale = np.withFloat32Scope(s => {
      const a = s.from(Float32Array.of(1), [1]);
      const m = s.greaterEqual(a, 1);
      expect(() => Reflect.apply(s.where, s, [m, 1, 2])).toThrow(/array/);
      expect(() => Reflect.apply(s.borrow, s, [np.fromFloat64Array(Float64Array.of(1), [1])])).toThrow();
      np.withFloat32Scope(t => {
        expect(() => t.read(a)).toThrow(/this Float32 scope/);
        expect(() => t.logicalNot(m)).toThrow(/this Float32 scope/);
      });
      np.withFloat64Scope(t => expect(() => t.logicalNot(m)).toThrow(/this Float64 scope/));
      return [() => s.read(a), () => s.logicalNot(m)];
    });
    for (const use of stale) expect(use).toThrow(/closed/);
  });

  it('releases private Wasm temporaries synchronously on success and failure, preserving borrowed arrays', () => {
    const source = np.fromFloat32Array(Float32Array.of(1, 2, 3, 4), [2, 2]);
    const release = vi.spyOn(loader, 'releasePrivateTemporary');
    let expired!: () => unknown;
    try {
      for (const fail of [true, false]) {
        release.mockClear();
        const run = () => np.withFloat32Scope(s => {
          const a = s.borrow(source);
          const column = s.slice(a, ':,1');
          const valid = s.isfinite(column);
          const filtered = s.booleanMask(a, valid, [1]);
          expired = () => s.read(filtered);
          if (fail) throw new Error('frame aborted');
          return s.keep(filtered);
        });
        if (fail) expect(run).toThrow('frame aborted');
        else expect(np.toTypedArray(run())).toEqual(Float32Array.of(2, 4));
        if (np.tier === 'wasm') expect(release).toHaveBeenCalledTimes(3);
        expect(expired).toThrow(/closed/);
        expect(np.toTypedArray(source)).toEqual(Float32Array.of(1, 2, 3, 4));
      }
    } finally {
      release.mockRestore();
    }
  });
});
