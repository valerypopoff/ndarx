import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';
import { repairTelemetry } from '../../examples/array-apps/repair-telemetry.mjs';

describe('Nonfinite telemetry', () => {
  for (const T of [Float32Array, Float64Array]) {
    const single = T === Float32Array;
    const max = single ? 3.4028234663852886e38 : Number.MAX_VALUE;
    const from = (data: number[], shape: number[]) => single
      ? np.fromFloat32Array(Float32Array.from(data), shape)
      : np.fromFloat64Array(Float64Array.from(data), shape);

    it(T.name + ' preserves finite data and treats both signs independently', () => {
      const values = [NaN, Infinity, -Infinity, 0, -0, max, -max, single ? 2 ** -149 : Number.MIN_VALUE];
      const a = from(values, [2, 4]);
      for (const input of [a, a.T, a.getItem('::-1,::-2'), a.getItem('0,::-1')]) {
        const source = np.toTypedArray(input);
        const repaired = np.nanToNum(input);
        expect(repaired.shape).toEqual(input.shape);
        expect(repaired.dtype).toBe(input.dtype);
        expect(repaired.sharesMemory(input)).toBe(false);
        expect(np.toTypedArray(repaired)).toEqual(source.map(x =>
          Number.isNaN(x) ? 0 : x === Infinity ? max : x === -Infinity ? -max : x));
        for (const name of ['isinf', 'isposinf', 'isneginf'] as const) {
          const mask = np[name](input);
          expect(mask.dtype).toBe('bool');
          expect(mask.shape).toEqual(input.shape);
          expect(mask.nbytes).toBe(source.length);
          const selected = np.where(mask, np.ones(input.shape, input.dtype), 0);
          expect(np.toTypedArray(selected)).toEqual(source.map(x =>
            Number((name !== 'isneginf' && x === Infinity) || (name !== 'isposinf' && x === -Infinity))));
        }
      }
      expect(np.toTypedArray(np.nanToNum(a, { nan: -0, posinf: 0.1 })))
        .toEqual(new T([-0, 0.1, -max, ...values.slice(3)]));
      expect(np.toTypedArray(a)).toEqual(new T(values));
      expect(np.nanToNum(from([NaN], [])).shape).toEqual([]);
      expect(np.isneginf(from([-Infinity], [])).item([])).toBe(1);
      expect(np.isinf(from([], [0, 3])).shape).toEqual([0, 3]);
      expect(np.nanToNum(from([], [0, 3])).shape).toEqual([0, 3]);
    });

    it(T.name + ' repairs frames without shifting channels or retaining output aliases', () => {
      const input = new T([NaN, 2, Infinity, -Infinity, -0, 3, 17, -Infinity]);
      const first = repairTelemetry(np, input, 2);
      expect(first).toEqual({
        samples: new T([0, 2, 16, -16, -0, 3, 17, -16]),
        missing: 1, saturatedFrames: 2, high: 1, low: 2,
      });
      expect(input[2]).toBe(Infinity);
      input.fill(1);
      expect(repairTelemetry(np, input, 2).samples).toEqual(input);
      expect(first.samples[2]).toBe(16);
      expect(() => repairTelemetry(np, input, 3)).toThrow(RangeError);
    });
  }

  it('counts complete three-channel frames across the former block boundary', () => {
    const input = new Float32Array(32766 + 6);
    input.set([NaN, Infinity, -Infinity, -Infinity, 0, 2, 3, 4, Infinity], 32766 - 3);
    const result = repairTelemetry(np, input, 3);
    expect(result.samples.slice(-9)).toEqual(Float32Array.of(0, 16, -16, -16, 0, 2, 3, 4, 16));
    expect(result).toMatchObject({ saturatedFrames: 3, high: 2, low: 2, missing: 1 });
    expect(repairTelemetry(np, new Float64Array(0), 3).samples).toEqual(new Float64Array(0));
  });

  for (const T of [Float32Array, Float64Array]) {
    it(T.name + ' single-pass repair counts original faults and isolates offset views', () => {
      const max = T === Float32Array ? 3.4028234663852886e38 : Number.MAX_VALUE;
      const input = new T([9, Infinity, NaN, -Infinity, NaN, -0, max, Infinity, Infinity, 1, 9]);
      const x = input.subarray(1, 10);
      const saved = input.slice();
      const result = np.nanToNumWithCounts(x, 3);
      expect(result).toEqual({
        values: new T([max, 0, -max, 0, -0, max, max, max, 1]),
        nanCount: 2, posinfCount: 3, neginfCount: 1, infiniteRows: 2,
      });
      const dst = new T(11).fill(-7);
      const out = dst.subarray(1, 10);
      const stats = np.nanToNumWithCounts(x, 1, { nan: -0, posinf: 0.1, neginf: 0 }, out);
      expect(stats.values).toBe(out);
      expect(stats.infiniteRows).toBe(4);
      expect(dst).toEqual(new T([-7, 0.1, -0, 0, -0, -0, max, 0.1, 0.1, 1, -7]));
      expect(input).toEqual(saved);
      x.fill(3);
      expect(np.nanToNumWithCounts(x, 3, {}, out).infiniteRows).toBe(0);
      expect(out).toEqual(x);
      expect(result.values[0]).toBe(max);
      expect(np.nanToNumWithCounts(new T(0), 3)).toEqual({
        values: new T(0), nanCount: 0, posinfCount: 0, neginfCount: 0, infiniteRows: 0,
      });
    });
  }

  it('validates before writing and supports shared input snapshots', () => {
    const x = Float32Array.of(Infinity, NaN, -0, -Infinity);
    const out = new Float32Array(4).fill(7);
    for (const w of [0, -1, 1.1, 3, Infinity]) {
      expect(() => np.nanToNumWithCounts(x, w, {}, out)).toThrow();
    }
    for (const bad of [x, x.subarray(1), new Float32Array(3), new Float64Array(4),
      new Float32Array(new SharedArrayBuffer(16))]) {
      expect(() => Reflect.apply(np.nanToNumWithCounts, null, [x, 2, {}, bad])).toThrow();
    }
    expect(() => np.nanToNumWithCounts(x, 2, { posinf: 1e100 }, out)).toThrow();
    expect(() => np.nanToNumWithCounts(x, 2, {
      get nan() { structuredClone(x.buffer, { transfer: [x.buffer] }); return 0; },
    }, out)).toThrow();
    expect(out).toEqual(new Float32Array(4).fill(7));
    const shared = new Float32Array(new SharedArrayBuffer(16));
    shared.set([Infinity, NaN, -0, -Infinity]);
    expect(np.nanToNumWithCounts(shared, 2, { posinf: 1, neginf: -1 }, out).infiniteRows).toBe(2);
    expect(out).toEqual(Float32Array.of(1, 0, -0, -1));
  });

  it('rejects invalid replacements and recovers after a scoped failure', () => {
    const x = np.fromFloat32Array(Float32Array.of(NaN), [1]);
    for (const options of [{ nan: Infinity }, { neginf: NaN }, { posinf: 1e39 }, { copy: false }, { nan: '0' }, null]) {
      expect(() => Reflect.apply(np.nanToNum, null, [x, options])).toThrow(np.NdarxError);
    }
    for (const fn of [np.nanToNum, np.isinf, np.isposinf, np.isneginf]) {
      expect(() => Reflect.apply(fn, null, [np.zeros([1], 'int32')])).toThrow(np.NdarxError);
      expect(() => Reflect.apply(fn, null, [x, {}, {}])).toThrow(np.NdarxError);
    }
    expect(() => np.withFloat32Scope(s => s.read(s.nanToNum(s.borrow(x), { nan: 1e100 })))).toThrow();
    expect(np.withFloat32Scope(s => s.read(s.nanToNum(s.borrow(x))))).toEqual(Float32Array.of(0));
  });
});
