import { describe, expect, it, vi } from 'vitest';
import * as np from '../../js/index.js';
import * as loader from '../../js/loader.js';

describe('Float32 scope', () => {
  it('standardizedGram matches blocked Float32 products including a one-row tail', () => {
    for (const [rows, width] of [[1, 64], [17, 1], [16384, 3], [32769, 8]]) {
      const x = new Float32Array(rows * width + 2).subarray(1, -1);
      const center = Float32Array.from({ length: width }, (_, j) => 1e6 + j);
      const scales = Float32Array.from(center, (_, j) => 3 + j);
      for (let i = 0; i < x.length; i++) x[i] = 1e6 + (i % 53) / 8;
      x[x.length - 1] += 512;
      const before = x.slice();
      const expected = new Float32Array(width * width);
      for (let start = 0; start < rows; start += 16384) {
        const count = Math.min(rows - start, 16384);
        const values = x.subarray(start * width, (start + count) * width);
        const product = np.withFloat32Scope(s => {
          const a = s.from(values, [count, width]);
          const z = s.divide(s.subtract(a, s.from(center, [width])), s.from(scales, [width]));
          return s.read(s.matmul(s.transpose(z), z));
        });
        // Preserve signed zero on the first product, as in the CSV worker.
        if (!start) expected.set(product);
        else for (let j = 0; j < expected.length; j++) expected[j] += product[j];
      }
      Object.defineProperties(x, { length: { value: 0 }, buffer: { value: null }, byteOffset: { value: 0 } });
      const run = () => np.withFloat32Scope(s => s.standardizedGram(x, center, scales));
      const result = run();
      run().fill(0);
      expect(x.slice()).toEqual(before);
      x.fill(0);
      expect(result).toEqual(expected);
    }
  });

  it('standardizedGram validates dimensions, dtype and scope lifetime', () => {
    const x = Float32Array.of(1, 3);
    const shared = new Float32Array(new SharedArrayBuffer(8)).fill(2);
    let expired!: () => Float32Array;
    np.withFloat32Scope(s => {
      expired = () => s.standardizedGram(x, x, x);
      expect(s.standardizedGram(shared, x, x)).toEqual(Float32Array.of(1, -1/3, -1/3, Math.fround(-1/3) ** 2));
      for (const bad of [new Float32Array(), new Float32Array(3), new Float64Array(2) as any]) {
        expect(() => s.standardizedGram(bad, x, x)).toThrow();
        expect(() => s.standardizedGram(x, bad, x)).toThrow();
        expect(() => s.standardizedGram(x, x, bad)).toThrow();
      }
      const wide = new Float32Array(65);
      expect(() => s.standardizedGram(wide, wide, wide)).toThrow();
    });
    expect(expired).toThrow();
  });

  it('selectFloat32Rows preserves signed zero, offsets, isolation and scoped results', () => {
    const input = Float32Array.of(7, -0, 0.8, 2, NaN, 3, 1, 7).subarray(1, 7);
    const ranges = [null, [0.8, 1]] as const;
    const expected = np.withFloat32Scope(s => s.selectRows(input, ranges, [1, 0], 0));
    Object.defineProperties(input, {
      length: { value: 1 }, buffer: { value: null }, byteOffset: { value: 0 },
    });
    const own = np.selectFloat32Rows(input, ranges, [1, 0], 0);
    const dest = { aligned: new Float32Array(3), selected: new Float32Array(6).fill(9) };
    const reuse = np.selectFloat32Rows(input, ranges, [1, 0], 0, dest);
    expect(reuse.aligned).toBe(dest.aligned);
    expect(reuse.selected.buffer).toBe(dest.selected.buffer);
    expect([...reuse.aligned]).toEqual([-0, 0, 3]);
    expect([...dest.selected]).toEqual([Math.fround(0.8), -0, 1, 3, 9, 9]);
    expect(reuse).toEqual(expected);
    input.fill(0);
    dest.selected.fill(0);
    dest.aligned.fill(0);
    expect(own).toEqual(expected);
  });

  it('selectFloat32Rows validates the entire destination before writing', () => {
    const input = Float32Array.of(1, 2);
    const aligned = Float32Array.of(7, 7);
    for (const selected of [aligned, input, new Float32Array(1), new Float32Array(new SharedArrayBuffer(8))]) {
      expect(() => np.selectFloat32Rows(input, [null], [0], 0, { aligned, selected })).toThrow();
      expect([...aligned]).toEqual([7, 7]);
    }
    expect(() => np.selectFloat32Rows(input, [null, null, null], [0], 0)).toThrow();
    expect(() => np.selectFloat32Rows(new Float64Array(2) as any, [null], [0], 0)).toThrow();
    expect(() => Reflect.apply(np.selectFloat32Rows, null, [input, [null], [0], 0, undefined, 1])).toThrow();
    const shared = new Float32Array(new SharedArrayBuffer(8)).fill(2);
    const result = np.selectFloat32Rows(shared, [null], [0], 0);
    shared.fill(0);
    expect([...result.selected]).toEqual([2, 2]);
    structuredClone(input.buffer, { transfer: [input.buffer] });
    expect(() => np.selectFloat32Rows(input, [null], [0], 0)).toThrow();
  });

  it('routes consecutive dense frames independently for each reusable plane', () => {
    if (!loader.selectDenseXYZ) return;
    const simd = vi.spyOn(loader, 'selectDenseXYZ');
    try {
      const rows = 4096;
      const frame = new Float32Array(rows * 4).fill(1);
      const empty = new Float32Array(frame.length);
      const a = new Float32Array(rows), b = new Float32Array(rows);
      const selected = new Float32Array(rows * 3);
      np.withFloat32Scope(s => {
        const run = (data: Float32Array, aligned: Float32Array) =>
          s.selectRows(data, [null, null, [2 ** -149, 8], [0.8, 1]], [0, 1, 2], 2, { aligned, selected });
        run(frame, a);
        run(frame, b);
        run(empty, a);
        run(frame, a);
        expect(simd).not.toHaveBeenCalled();
        run(frame, b);
        run(frame, a);
        expect(simd).toHaveBeenCalledTimes(2);
      });
    } finally {
      simd.mockRestore();
    }
  });

  it('packs dense XYZ tiles exactly when acceptance changes after the prefix', () => {
    const tiny = 2 ** -149, max = Math.fround(3.4028234663852886e38);
    const bounds = [null, null, [tiny, 8], [0.8, 1]] as const;
    for (const rows of [4095, 4096, 4097, 8195, 19200]) {
      const data = new Float32Array(4 * rows + 2).subarray(1, -1);
      const plane = new Float32Array(rows + 2);
      const packed = new Float32Array(rows * 3 + 2);
      const dst = { aligned: plane.subarray(1, -1), selected: packed.subarray(1, -1) };
      np.withFloat32Scope(s => {
        for (const pattern of ['all', 'empty tile', 'alternating', 'all']) {
          for (let i = 0; i < rows; i++) {
            const k = 4 * i;
            data[k] = i % 2 ? -0 : max;
            data[k + 1] = -i;
            data[k + 2] = i % 2 ? tiny : 8;
            data[k + 3] = i % 2 ? 0.8 : 1;
            if (pattern === 'empty tile' && i >= 4096 && i < 8192) data[k + 3] = 0;
            if (pattern === 'alternating' && i >= 64 && i % 2) data[k + (i >> 1) % 4] = NaN;
          }
          if (pattern !== 'all') {
            data[4 * 64] = Infinity;
            data[4 * 65 + 1] = -Infinity;
            data[4 * 66 + 2] = -0;
            data[4 * 67 + 3] = 1.01;
            data[4 * 4094 + 2] = 8.01;
          }
          plane.fill(17);
          packed.fill(19);
          const saved = data.slice();
          const expected = s.selectRows(data, bounds, [0, 1, 2], 2);
          const actual = s.selectRows(data, bounds, [0, 1, 2], 2, dst);
          expect(actual).toEqual(expected);
          expect(actual.aligned).toBe(dst.aligned);
          expect(actual.selected.buffer).toBe(packed.buffer);
          expect(plane[0]).toBe(17);
          expect(plane[rows + 1]).toBe(17);
          expect(packed[0]).toBe(19);
          expect(packed.subarray(1 + actual.selected.length).every(x => x === 19)).toBe(true);
          expect(data).toEqual(saved);
        }
      });
    }
  });

  it('matches numeric XYZ selection for irregular Float32 bit patterns without touching spare capacity', () => {
    const tiny = 2 ** -149, max = 3.4028234663852886e38;
    const bounds = [null, null, [tiny, max], [0.5, 1]] as const;
    for (const rows of [1023, 1024, 4099]) {
      const input = new Float32Array(rows * 4 + 2).subarray(1, -1);
      const words = new Uint32Array(input.buffer, input.byteOffset, input.length);
      let seed = 123;
      for (let i = 0; i < rows; i++) {
        // Force frequent transitions, with a rejected first row.
        input.set([-0, -max, tiny, i % 2 ? 0.5 : 0], 4 * i);
        if (i < 64) continue;
        input[4 * i + 3] = 1;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        words[4 * i + i % 4] = seed;
      }
      const edges = [0, -0, tiny, -tiny, max, -max, Infinity, -Infinity, NaN, 0.5, 1];
      for (let c = 0; c < 4; c++) {
        edges.forEach((v, j) => {
          const k = 4 * (64 + c * edges.length + j);
          input.set([1, -0, 3, 1], k);
          input[k + c] = v;
        });
      }
      input[input.length - 1] = NaN;
      const saved = words.slice();
      const plane = new Float32Array(rows + 2).fill(12);
      const packed = new Float32Array(3 * rows + 2).fill(13);
      const dst = { aligned: plane.subarray(1, -1), selected: packed.subarray(1, -1) };
      np.withFloat32Scope(s => {
        const expected = s.selectRows(input, bounds, [0, 1, 2], 2);
        const actual = s.selectRows(input, bounds, [0, 1, 2], 2, dst);
        expect(actual).toEqual(expected);
        expect(actual.selected.buffer).toBe(packed.buffer);
        expect(packed[0]).toBe(13);
        expect(packed.subarray(actual.selected.length + 1).every(x => x === 13)).toBe(true);
        expect(plane[0]).toBe(12);
        expect(plane[rows + 1]).toBe(12);
        expect(words).toEqual(saved);
        input.fill(0);
        packed.fill(13);
        expect(s.selectRows(input, bounds, [0, 1, 2], 2, dst).selected).toHaveLength(0);
        expect(packed.every(x => x === 13)).toBe(true);
      });
    }
  });

  it('packs every XYZ lane and partial group exactly while preserving the unused suffix', () => {
    const tiny = 2 ** -149;
    const limits = [null, null, [-1, 1], [0.8, 1]] as const;
    np.withFloat32Scope(s => {
      for (let tail = 0; tail < 8; tail++) {
        const rows = 16 + tail;
        const points = new Float32Array(rows * 4);
        const plane = new Float32Array(rows + 2);
        const packed = new Float32Array(rows * 3 + 2);
        const dst = { aligned: plane.subarray(1, -1), selected: packed.subarray(1, -1) };
        for (let lane = 0; lane < 8; lane++) {
          plane.fill(7);
          packed.fill(9);
          for (let i = 0; i < rows; i++) {
            const z = [-1, -tiny, -0, 0, tiny, 1, 0.5, -0.5][i % 8];
            points.set([i, -i, z, 0.8], i * 4);
            if (i % 8 === lane) points[i * 4 + (tail % 4)] = tail < 4 ? Infinity : NaN;
          }
          const expected = s.selectRows(points, limits, [0, 1, 2], 2);
          const result = s.selectRows(points, limits, [0, 1, 2], 2, dst);
          expect(result).toEqual(expected);
          expect(plane[0]).toBe(7);
          expect(plane[rows + 1]).toBe(7);
          expect(packed[0]).toBe(9);
          expect(packed.subarray(1 + result.selected.length).every(v => v === 9)).toBe(true);
        }
      }
    });
  });

  it('writes only the visible prefix and clears rejected pixels between frames', () => {
    const xy = Float32Array.of(-0, 3, 1, 1, 9, 0, 5, 1, 1, 2, 3, 1);
    const plane = new Float32Array(5).fill(77), packed = new Float32Array(11).fill(88);
    const dst = { aligned: plane.subarray(1, 4), selected: packed.subarray(1, 10) };
    np.withFloat32Scope(s => {
      const run = () => s.selectRows(xy, [null, null, [1, 4], [0, 1]], [0, 1, 2], 2, dst);
      const out = run();
      expect(out.aligned).toBe(dst.aligned);
      expect(out.selected.buffer).toBe(packed.buffer);
      expect(plane).toEqual(Float32Array.of(77, 1, 0, 3, 77));
      expect(out.selected).toEqual(Float32Array.of(-0, 3, 1, 1, 2, 3));
      expect(packed).toEqual(Float32Array.of(88, -0, 3, 1, 1, 2, 3, 88, 88, 88, 88));
      xy.fill(NaN);
      expect(run().selected).toHaveLength(0);
      expect(plane).toEqual(Float32Array.of(77, 0, 0, 0, 77));
    });
  });

  it('validates both destinations before writing, including aliases and detached views', () => {
    const data = Float32Array.of(-0, 2, 1, NaN);
    const aligned = Float32Array.of(7, 7), selected = new Float32Array(4).fill(9);
    const detached = selected.slice();
    structuredClone(detached.buffer, { transfer: [detached.buffer] });
    np.withFloat32Scope(s => {
      const run = (a: Float32Array, b: Float32Array) =>
        s.selectRows(data, [null, null], [1, 1], 0, { aligned: a, selected: b });
      for (const bad of [data, selected.subarray(1), detached, new Float32Array(new SharedArrayBuffer(16)),
        new Float64Array(4) as never]) expect(() => run(aligned, bad)).toThrow();
      expect(() => run(data.subarray(0, 2), selected)).toThrow();
      expect(() => run(selected.subarray(0, 2), selected)).toThrow();
      expect(aligned).toEqual(Float32Array.of(7, 7));
      expect(selected).toEqual(Float32Array.of(9, 9, 9, 9));
      expect(run(aligned, selected).selected).toEqual(Float32Array.of(2, 2));
      expect(aligned).toEqual(Float32Array.of(-0, 0));
      expect(data).toEqual(Float32Array.of(-0, 2, 1, NaN));
    });
  });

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

  it('isolates packed XYZ selections across shared input, negative bounds and column changes', () => {
    const data = new Float32Array(new SharedArrayBuffer(16 * 4));
    data.set([-0, 2, -3, 1, 4, 5, 0, 1, 7, 8, -1, 0, 10, Infinity, -2, 1]);
    const bounds = [null, null, [-3, -1], [0, 1]] as const;
    const held = np.withFloat32Scope(s => {
      const first = s.selectRows(data, bounds, [0, 1, 2], 2);
      expect(s.selectRows(data, bounds, [2, 1, 2], 2).selected)
        .toEqual(Float32Array.of(-3, 2, -3, -1, 8, -1));
      data.fill(0);
      expect(s.selectRows(data, bounds, [0, 1, 2], 2).selected).toHaveLength(0);
      return first;
    });
    expect(held.aligned).toEqual(Float32Array.of(-3, 0, -1, 0));
    expect(held.selected).toEqual(Float32Array.of(-0, 2, -3, 7, 8, -1));
    expect(held.aligned.buffer).not.toBe(held.selected.buffer);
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
