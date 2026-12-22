import { describe, expect, it } from 'vitest';
import {
  NdarxError, add, array, fromFloat64Array, interp, prepareInterp, toTypedArray, zeros,
} from '../../js/index.js';

const vector = (...v: number[]) => fromFloat64Array(Float64Array.from(v), [v.length]);

describe('supported linear resampling', () => {
  it('handles overflowing widths, cancellation and subnormal readings on both routes', () => {
    const m = Number.MAX_VALUE;
    for (const [x, l, r, a, b, expected] of [
      [0, -1, 1, -1e308, 1e308, 0], [0, -1e308, 1e308, -1, 1, 0],
      [1, 0, 3, -m / 2, m, 0], [1, -m, m, -m, m, 1],
      [Number.MIN_VALUE, 0, 1e308, 0, 1e308, Number.MIN_VALUE],
    ]) {
      expect(interp(Float64Array.of(x), Float64Array.of(l, r), Float64Array.of(a, b))[0]).toBe(expected);
      expect(prepareInterp(Float64Array.of(x), Float64Array.of(l, r))(Float64Array.of(a, b))[0]).toBe(expected);
      expect(toTypedArray(interp(vector(x), vector(l, r), vector(a, b)))[0]).toBe(expected);
    }
  });

  it('rejects invalid grids and preserves previous outputs across scratch reuse and failures', () => {
    const q = vector(1, 2, 5), t = vector(0, 2, 6), y = vector(2, 6, 10);
    const held = interp(q, t, y);
    for (const times of [[0, 0, 1], [0, NaN, 2], [0, 1, Infinity], [2, 1, 0], []]) {
      expect(() => interp(q, vector(...times), y)).toThrow(NdarxError);
    }
    expect(() => interp(q, t, vector(2))).toThrow(NdarxError);
    expect(() => interp(q, t, zeros([3], 'float32') as never)).toThrow(NdarxError);
    expect(() => interp(q, t, zeros([3, 1], 'float64'))).toThrow(NdarxError);
    expect(() => Reflect.apply(interp, null, [q, t])).toThrow(NdarxError);
    expect(() => Reflect.apply(interp, null, [q, t, Float64Array.of(1)])).toThrow(NdarxError);
    expect(toTypedArray(interp(q, t, t))).toEqual(Float64Array.of(1, 2, 5));
    expect(toTypedArray(held)).toEqual(Float64Array.of(4, 6, 9));
    expect(held.tolist()).toEqual([4, 6, 9]);
    expect(toTypedArray(add(held, 1))).toEqual(Float64Array.of(5, 7, 10));
    expect(toTypedArray(q)).toEqual(Float64Array.of(1, 2, 5));
    expect(toTypedArray(y)).toEqual(Float64Array.of(2, 6, 10));
  });

  it('honors query shape, strided views, exact knots and unordered queries', () => {
    const q = array([[3, -1], [1, 2]], 'float64').T;
    const result = interp(q, vector(0, 1, 3), vector(4, -0, NaN));
    expect(result.shape).toEqual([2, 2]);
    expect(toTypedArray(result)).toEqual(Float64Array.of(NaN, -0, 4, NaN));
    expect(toTypedArray(interp(vector(), vector(0), vector(7)))).toHaveLength(0);
    expect(toTypedArray(interp(vector(NaN, -Infinity, Infinity), vector(0), vector(7))))
      .toEqual(Float64Array.of(NaN, 7, 7));
  });

  it('keeps the same answers above the bounded workspace limit', () => {
    const q = Float64Array.from({ length: 131073 }, (_, i) => i % 5);
    const out = interp(fromFloat64Array(q, [q.length]), vector(0, 4), vector(0, 8));
    expect(toTypedArray(out)).toEqual(q.map(v => v * 2));
  });

  it('returns independent raw packets, handles offsets and rejects detached storage', () => {
    const packet = Float64Array.of(99, 0, 2, 5, 99);
    const grid = packet.subarray(1, 4);
    const q = new Float64Array(new SharedArrayBuffer(8));
    q[0] = 1;
    const held = interp(q, grid, grid);
    interp(q, grid, grid).fill(9);
    expect(packet).toEqual(Float64Array.of(99, 0, 2, 5, 99));
    q[0] = 2;
    expect(held).toEqual(Float64Array.of(1));
    structuredClone(packet.buffer, { transfer: [packet.buffer] });
    expect(() => interp(grid, q, q)).toThrow(NdarxError);
  });
});

describe('prepared packet interpolation', () => {
  const v = (...xs: number[]) => Float64Array.of(...xs);

  it.each(['direct', 'prepared'])('reuses separate %s storage and recovers without partial writes', mode => {
    const x = v(1, 3, 0), xp = v(0, 2, 4), fp = v(-0, 4, 6);
    const run = mode === 'prepared' ? prepareInterp(x, xp)
      : (y: Float64Array, dst?: Float64Array) => interp(x, xp, y, dst);
    const backing = v(99, 7, 7, 7, 99);
    const dst = backing.subarray(1, 4);
    const held = run(fp);
    expect(() => run(v(1), dst)).toThrow(NdarxError);
    expect(() => run(fp, fp)).toThrow(NdarxError);
    expect(() => run(backing.subarray(0, 3), dst)).toThrow(NdarxError);
    if (mode === 'direct') {
      expect(() => run(fp, x)).toThrow(NdarxError);
      expect(() => run(fp, xp)).toThrow(NdarxError);
      expect(() => interp(x, v(0, 1, 1), fp, dst)).toThrow(NdarxError);
    }
    const detached = v(0, 0, 0);
    structuredClone(detached.buffer, { transfer: [detached.buffer] });
    for (const invalid of [detached, new Float64Array(new SharedArrayBuffer(24)),
      new Float32Array(3), v(1), v(1, 2, 3, 4), null]) {
      expect(() => run(fp, invalid as never)).toThrow(NdarxError);
    }
    expect(backing).toEqual(v(99, 7, 7, 7, 99));
    expect(run(fp, dst)).toBe(dst);
    expect(backing).toEqual(v(99, 2, 5, -0, 99));
    run(v(0, 8, 12), dst);
    expect(dst).toEqual(v(4, 10, 0));
    expect(held).toEqual(v(2, 5, -0));
    expect(fp).toEqual(v(-0, 4, 6));
  });

  it('validates empty destinations and keeps the ndarray signature strict', () => {
    const dst = v(), t = v(1), align = prepareInterp(v(), t);
    expect(align(t, dst)).toBe(dst);
    expect(interp(v(), t, t, dst)).toBe(dst);
    structuredClone(dst.buffer, { transfer: [dst.buffer] });
    expect(() => align(t, dst)).toThrow(NdarxError);
    expect(() => interp(v(), t, t, dst)).toThrow(NdarxError);
    const a = vector(1);
    expect(() => Reflect.apply(interp, null, [a, a, a, t])).toThrow(NdarxError);
    expect(() => Reflect.apply(align, null, [t, v(), v()])).toThrow(NdarxError);
  });

  it('snapshots visible coordinates and isolates channels across grid changes', () => {
    const times = v(99, 0, 2, 4, 99).subarray(1, 4);
    const ticks = new Float64Array(new SharedArrayBuffer(24));
    ticks.set([3, 1, 0]);
    const align = prepareInterp(ticks, times);
    times[1] = 1;
    ticks[0] = 4;
    const changed = prepareInterp(ticks, times);
    structuredClone(times.buffer, { transfer: [times.buffer] });
    const samples = v(0, 4, 6);
    const held = align(samples);
    expect(changed(samples)).toEqual(v(6, 4, 0));
    samples.set([2, 4, 10]);
    const second = align(samples);
    expect(second).toEqual(v(7, 3, 2));
    second.fill(0);
    expect(held).toEqual(v(5, 2, 0));
    expect(samples).toEqual(v(2, 4, 10));
  });

  it('isolates overlapping clock spans through repeated preparation and cache updates', () => {
    const buffer = Reflect.construct(ArrayBuffer, [264 * 8, { maxByteLength: 528 * 8 }]);
    const backing = new Float64Array(buffer);
    backing.set(Array.from({ length: 264 }, (_, i) => i - 1));
    const times = backing.subarray(1, 132), ticks = backing.subarray(2, 263);
    const y = times.map(t => t * t);
    const first = interp(ticks, times, y);
    const align = prepareInterp(ticks, times);
    backing[2] = 0.5;
    backing[132] = 7.25;
    const second = interp(ticks, times, y);
    const changed = prepareInterp(ticks, times);
    expect(second).not.toEqual(first);
    buffer.resize(0);
    for (let i = 0; i < 43; i++) {
      expect(align(y)).toEqual(first);
      expect(changed(y)).toEqual(second);
    }
  });

  it('snapshots each shared clock independently of the other clock', () => {
    for (const mask of [0, 1, 2, 3]) {
      const clock = (bit: number) => new Float64Array(mask & bit ? new SharedArrayBuffer(56) : new ArrayBuffer(56), 8, 5);
      const times = clock(1), ticks = clock(2);
      times.set([0, 2, 3, 6, 7]);
      ticks.set([-1, 1, 3, 5, NaN]);
      const y = v(-0, 2, 9, 12, 16);
      const expected = interp(ticks, times, y);
      for (const view of [times, ticks]) {
        Object.defineProperties(view, {
          byteLength: { value: 0 }, length: { value: 0 }, byteOffset: { value: 0 }, buffer: { value: null },
        });
      }
      const align = prepareInterp(ticks, times);
      times.fill(0);
      ticks.fill(0);
      for (let i = 0; i < 42; i++) expect(align(y)).toEqual(expected);
    }
  });

  it('matches direct interpolation for shuffled ticks, knots and nonfinite samples', () => {
    const ticks = v(NaN, Infinity, -Infinity, 0, 2, 3, -0.5, 1, 1, -1, 0.25);
    for (const times of [v(0), v(-1, 0, 1, 3)]) {
      const align = prepareInterp(ticks, times);
      for (let i = 0; i < 40; i++) align(times);
      for (const values of [v(-0, 1, NaN, 2), v(Infinity, -Infinity, -0, 0), v(5, -9, 4, 7)]) {
        const y = values.subarray(0, times.length);
        const expected = interp(ticks, times, y);
        align(y).forEach((value, i) => expect(value).toBe(expected[i]));
      }
    }
    expect(prepareInterp(v(), v(0))(v(1))).toEqual(v());
  });

  it.each([32767, 32768, 65538])('preserves endpoint and NaN codes with %i positions', n => {
    const times = Float64Array.from({length: n}, (_, i) => i);
    const ticks = v(n, n - 1, n - 1.5, NaN, 0, n - 2, 0.5);
    const align = prepareInterp(ticks, times);
    const expected = interp(ticks, times, times);
    for (let i = 0; i < 42; i++) expect(align(times)).toEqual(expected);
  });

  it('agrees bit for bit on irregular signals across channel scales', () => {
    const times = Float64Array.from({ length: 257 }, (_, i) => i * i + i / 3);
    const ticks = Float64Array.from({ length: 1024 }, (_, i) => (i * 4051 % 65536) + 0.125);
    const align = prepareInterp(ticks, times);
    for (let i = 0; i < 40; i++) align(times);
    for (const scale of [Number.MIN_VALUE, 1e-295, 1, 1e308]) {
      const y = times.map(t => Math.sin(t) * scale);
      const expected = interp(ticks, times, y);
      expect(new Uint8Array(align(y).buffer)).toEqual(new Uint8Array(expected.buffer));
      const dst = new Float64Array(ticks.length);
      expect(align(y, dst)).toEqual(expected);
      dst.fill(NaN);
      expect(interp(ticks, times, y, dst)).toEqual(expected);
    }
  });

  it('checks estimated intervals on skewed clocks, overflowing spans and repeated knots', () => {
    const m = Number.MAX_VALUE;
    for (const times of [
      v(-m, -3, -1, 0, 1, 2, m),
      v(0, Number.MIN_VALUE, 2 * Number.MIN_VALUE, 5 * Number.MIN_VALUE),
      v(-1, 0, 1, 2, 3, 4, 5, 4096),
      v(42),
    ]) {
      const ticks = Float64Array.from([...times, ...times].reverse().concat(
        [NaN, Infinity, -Infinity, 3.5, -0, Number.MIN_VALUE, 256, -2, 4095, 1.5]));
      const samples = times.map((_, i) => i % 2 ? -i : i * i);
      const expected = interp(ticks, times, samples);
      const align = prepareInterp(ticks, times);
      for (let i = 0; i < 43; i++) expect(align(samples)).toEqual(expected);
    }
  });

  it('keeps repeating copy lanes exact across tails and late exceptions', () => {
    for (const n of [135, 32768]) {
      const times = Float64Array.from({ length: n }, (_, i) => 2 * i - Number(i % 4 === 1));
      const extreme = [-0, 0, Infinity, -Infinity, NaN, Number.MAX_VALUE, -Number.MAX_VALUE];
      const channels = [times.map(t => Math.sin(t)), times.map((_, i) => extreme[i % extreme.length])];
      for (const last of [262, NaN, 0, 261.5, 259]) {
        const ticks = Float64Array.from({ length: 263 }, (_, i) => i);
        ticks[262] = last;
        const align = prepareInterp(ticks, times);
        const out = new Float64Array(ticks.length);
        const expected = channels.map(y => interp(ticks, times, y));
        for (let i = 0; i < 44; i++) {
          expect(align(channels[i % 2], out)).toBe(out);
          expect(Object.is(out[0], expected[i % 2][0])).toBe(true);
          expect(out.every((value, j) => Object.is(value, expected[i % 2][j]))).toBe(true);
        }
      }
    }
  });

  it('keeps exact fallback coordinates through partial and full fraction caching', () => {
    const m = Number.MAX_VALUE;
    // The original query at MIN_VALUE would be lost if rounded to a
    // fraction between -1 and 1. Also exercise a span that overflows.
    const cases = [
      { times: v(-1, 1), ticks: v(Number.MIN_VALUE, 0, -Number.MIN_VALUE), y: v(-m, m) },
      { times: v(-m, m), ticks: v(0, 1, -1), y: v(-m, m) },
      { times: v(0, 3), ticks: v(1, 2, -0, 3, NaN), y: v(-m / 2, m) },
      { times: v(0, 3), ticks: v(1, 2, 3, 4, NaN), y: v(m, -m / 2) },
      { times: v(0, 3), ticks: v(1, 2, 3, 4, NaN), y: v(-0, 0) },
    ];
    for (const { times, ticks, y } of cases) {
      const x = Float64Array.from({ length: 131 }, (_, i) => ticks[i % ticks.length]);
      const normal = v(11, 23);
      const expected = [normal, y].map(a => interp(x, times, a));
      const align = prepareInterp(x, times);
      const storage = new Float64Array(x.length + 2).fill(42);
      const out = storage.subarray(1, -1);
      x.fill(0);
      times.fill(0);
      for (let i = 0; i < 44; i++) {
        if (i === 16) {
          const prior = out.slice();
          expect(() => align(v(1), out)).toThrow();
          expect(out).toEqual(prior);
        }
        const a = i % 2 ? y : normal;
        expect(align(a, out)).toBe(out);
        expect(Buffer.from(out.buffer, out.byteOffset, out.byteLength).equals(
          Buffer.from(expected[i % 2].buffer))).toBe(true);
      }
      expect(storage[0]).toBe(42);
      expect(storage[storage.length - 1]).toBe(42);
    }
  });

  it('uses intrinsic spans, shared input snapshots and separate output after warmup', () => {
    const align = prepareInterp(v(0, 1, 2), v(0, 2));
    const input = v(99, 4, 8, 99).subarray(1, 3);
    const storage = v(11, 0, 0, 0, 22);
    const out = storage.subarray(1, 4);
    for (const view of [input, out]) {
      Object.defineProperties(view, {
        length: { value: 0 }, byteOffset: { value: 0 }, buffer: { value: null },
      });
    }
    for (let i = 0; i < 44; i++) expect(align(input, out)).toBe(out);
    expect(storage).toEqual(v(11, 4, 6, 8, 22));
    expect(() => align(storage.subarray(1, 3), out)).toThrow(NdarxError);
    const shared = new Float64Array(new SharedArrayBuffer(16));
    shared.set([2, 10]);
    const held = align(shared);
    shared.fill(0);
    expect(held).toEqual(v(2, 6, 10));
    expect(align(shared)).toEqual(v(0, 0, 0));
    structuredClone(storage.buffer, { transfer: [storage.buffer] });
    expect(() => align(input, out)).toThrow(NdarxError);
    expect(align(input)).toEqual(v(4, 6, 8));
  });

  it('rejects invalid grids and channels and recovers after failure', () => {
    for (const grid of [v(), v(1, 1), v(2, 0), v(NaN), v(0, Infinity)]) {
      expect(() => prepareInterp(v(0), grid)).toThrow(NdarxError);
    }
    const detached = v(0, 1);
    structuredClone(detached.buffer, { transfer: [detached.buffer] });
    const align = prepareInterp(v(0.5), v(0, 1));
    for (const bad of [detached, new Float32Array(2), [0, 1], vector(0, 1)]) {
      expect(() => prepareInterp(bad as never, v(0))).toThrow(NdarxError);
      expect(() => prepareInterp(v(0), bad as never)).toThrow(NdarxError);
      expect(() => align(bad as never)).toThrow(NdarxError);
    }
    expect(() => align(v(1))).toThrow(NdarxError);
    expect(() => Reflect.apply(align, null, [])).toThrow(NdarxError);
    expect(() => Reflect.apply(prepareInterp, null, [])).toThrow(NdarxError);
    expect(align(v(0, 2))).toEqual(v(1));
  });
});
