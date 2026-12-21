import { describe, expect, it, vi } from 'vitest';
import * as np from '../../js/index.js';
import * as loader from '../../js/loader.js';
import { unwrapSupportedArray } from '../../js/supported-facade-internal.js';

const matrix = (data: Float64Array, width = 4) => np.fromFloat64Array(data, [data.length / width, width]);
const write = (a: object, i: number[], v: number) =>
  (unwrapSupportedArray(a) as { setItemScalar(i: number[], v: number): void }).setItemScalar(i, v);
const weights = Float64Array.of(1, 2, -1, 3, .5, -1, 2, 0);

function evaluate(data: Float64Array, w: Float64Array, eager: boolean) {
  const x = matrix(data), m = np.mean(x, { axis: 0 });
  if (eager) unwrapSupportedArray(x);
  const z = np.matmul(np.subtract(x, m), matrix(w, 2));
  if (eager) unwrapSupportedArray(z);
  const squares = np.multiply(z, z);
  const mean = np.mean(squares, { axis: -2 });
  return [mean, z, squares, m].map(a => np.toTypedArray(a));
}

describe('automatic sensor projection', () => {
  it('matches eager arithmetic for arbitrary coefficients, tails and shifted energy', () => {
    let seed = 3211;
    const draw = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32 - .5;
    for (const rows of [255, 256, 257, 511, 512, 513, 4095, 4096, 4097, 8191, 8192, 8193, 16384, 16385]) {
      const data = Float64Array.from({ length: rows * 4 }, (_, i) => i % 4 ? draw() : 1e12 + draw());
      const w = weights.map(draw);
      const actual = evaluate(data, w, false);
      const expected = evaluate(data, w, true);
      actual.forEach((v, i) => expect(Buffer.from(v.buffer).equals(Buffer.from(expected[i].buffer))).toBe(true));
    }
    for (const scale of [1e-150, 1e150, 1e153, -0, Infinity, NaN]) {
      const data = Float64Array.from({ length: 1024 }, (_, i) => i % 4 ? 0 : (i % 8 ? -scale : scale));
      const [actual] = evaluate(data, weights, false);
      expect(actual).toEqual(evaluate(data, weights, true)[0]);
    }
  });

  it('snapshots weights, centered data and scores across alias writes', () => {
    const input = new Float64Array(1024).fill(4);
    input[0] = 260;
    const x = matrix(input), m = np.mean(x, { axis: 0 });
    const a = np.subtract(x, m), w = matrix(weights, 2);
    const z = np.matmul(a, w);
    const sq = np.multiply(z, z);
    input.fill(0);
    write(x.T, [0, 0], 1);
    write(m, [0], 0);
    write(w, [0, 1], 0);
    write(a, [0, 0], 0);
    expect(z.item([0, 1])).toBe(510);
    write(z, [0, 1], 0);
    const result = np.mean(sq, { axis: 0 });
    expect(np.toTypedArray(result)).toEqual(Float64Array.of(255, 1020));
    expect(np.mean(sq, { axis: 0, keepdims: true }).tolist()).toEqual([[255, 1020]]);
    write(sq, [0, 1], 0);
    expect(result.tolist()).toEqual([255, 1020]);
    expect(sq.sharesMemory(z)).toBe(false);
  });

  it('keeps wide scores and squared scores independent after reducing them', () => {
    const rows = 4096, width = 16, columns = 5;
    const data = Float64Array.from({ length: rows * width }, (_, i) => 1e12 + Math.sin(i));
    const coefficients = Float64Array.from({ length: width * columns }, (_, i) => Math.cos(i));
    const x = matrix(data, width), w = matrix(coefficients, columns);
    const eager = x.copy();
    const reference = np.matmul(np.subtract(eager, np.mean(eager, { axis: 0 })), w);
    const expected = np.multiply(reference, reference);
    const z = np.matmul(np.subtract(x, np.mean(x, { axis: 0 })), w);
    const squares = np.multiply(z, z);
    data.fill(0);
    write(x, [0, 0], 0);
    write(w, [0, 0], 0);
    const means = np.mean(squares, { axis: -2 });
    expect(np.toTypedArray(means)).toEqual(np.toTypedArray(np.mean(expected, { axis: 0 })));
    expect(z.shape).toEqual([rows, columns]);
    expect(np.toTypedArray(z)).toEqual(np.toTypedArray(reference));
    write(z, [0, 0], 0);
    expect(squares.shape).toEqual([rows, columns]);
    expect(np.toTypedArray(squares)).toEqual(np.toTypedArray(expected));
  });

  it('fuses a scoped reduction while preserving retained outputs and recovery', () => {
    const data = new Float64Array(16384);
    const w = matrix(weights, 2);
    const invoke = vi.spyOn(loader, 'invokeStableBackendMethod');
    const release = vi.spyOn(loader, 'releasePrivateTemporary');
    try {
      const run = (fail: boolean) => np.withFloat64Scope(s => {
        const x = s.from(data, [4096, 4]);
        const z = s.matmul(s.subtract(x, s.meanAlong(x, 0)), s.borrow(w));
        if (fail) throw new Error('discard frame');
        const v = s.read(s.meanAlong(s.multiply(z, z), 0));
        return { v, scores: s.keep(z) };
      });
      expect(() => run(true)).toThrow('discard frame');
      if (np.tier === 'wasm') expect(release).toHaveBeenCalledTimes(1);
      const held = run(false);
      if (loader.sensorFusion) expect(invoke.mock.calls.some(call => call[1] === 'sensorEnergy')).toBe(true);
      data[0] = 4096;
      expect(run(false).v).toEqual(Float64Array.of(4095, 16380));
      expect(held.v).toEqual(Float64Array.of(0, 0));
      expect(held.scores.item([0, 1])).toBe(0);
      expect(w.item([0, 1])).toBe(2);
    } finally {
      invoke.mockRestore();
      release.mockRestore();
    }
  });
});
