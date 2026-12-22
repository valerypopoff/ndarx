import { expect, it } from 'vitest';
import * as np from '../../js/index.js';

it('recovers across bad packets and alternating clocks with reusable filter storage', () => {
  const ticks = Float64Array.of(0, 1, 2, 3, 4, 5, 6);
  const times = Float64Array.of(0, 2, 3, 6);
  const align = np.prepareInterp(ticks, times);
  const frame = new Float64Array(7), output = new Float64Array(7).fill(42);
  const gain = np.array([0, 1, 1, 1], 'float64');
  align(Float64Array.of(1, NaN, 3, 4), frame);
  expect(() => np.filterFloat64Frame(frame, gain, true, output)).toThrow();
  expect(output).toEqual(new Float64Array(7).fill(42));
  for (const scale of [1, 2 ** -500, 2 ** 500, -1]) {
    const samples = times.map(t => scale * t);
    align(samples, frame);
    expect(np.filterFloat64Frame(frame, gain, true, output)).toBe(output);
    output.forEach((x, i) => expect(x / scale).toBeCloseTo(i - 3, 12));
    const other = Float64Array.of(0, 1, 5, 6);
    np.interp(ticks, other, other.map(t => scale * (6 - t)), frame);
    np.filterFloat64Frame(frame, gain, true, output);
    output.forEach((x, i) => expect(x / scale).toBeCloseTo(3 - i, 12));
  }
});

it('composes scoped projection and caller-owned transfers', () => {
  const x = new Float64Array(8);
  const a = Float64Array.of(1, 3, 5, 7);
  const b = Float64Array.of(2, 4, 6, 8);
  expect(np.interleaveFloat64Into(a, b, 4, x)).toBe(x);
  const weights = Float64Array.of(1, 2);
  const expected = np.projectionMeanSquareFloat64(x, 2, weights);
  expect([...expected]).toEqual([45]);
  const w = np.fromFloat64Array(weights, [2, 1]);
  const kept = np.withFloat64Scope(s => {
    const data = s.from(x, [4, 2]);
    const z = s.matmul(s.subtract(data, s.meanAlong(data, 0)), s.borrow(w));
    return s.keep(s.meanAlong(s.multiply(z, z), 0));
  });
  const out = new Float64Array(1);
  expect(np.copyToFloat64Array(kept, out)).toBe(out);
  expect(out).toEqual(expected);
  expect(np.addIntoFloat64Array(kept, kept, out)).toBe(out);
  expect(out[0]).toBe(90);
  expect(np.toTypedArray(kept)).toEqual(expected);
  expect(np.toTypedArray(w)).toEqual(weights);
});

it('filters into independent and reusable output and recovers after failure', () => {
  const samples = Float64Array.of(3, 1, 3, 1);
  const gain = np.array([1, 1, 0]);
  const result = np.filterFloat64Frame(samples, gain);
  const dst = new Float64Array(4).fill(77);
  expect(() => np.filterFloat64Frame(samples, np.array([1, NaN, 1]), true, dst)).toThrow();
  expect([...dst]).toEqual([77, 77, 77, 77]);
  expect(np.filterFloat64Frame(samples, gain, true, dst)).toBe(dst);
  expect([...dst]).toEqual([2, 2, 2, 2]);
  dst.fill(0);
  expect([...result]).toEqual([2, 2, 2, 2]);
  expect([...samples]).toEqual([3, 1, 3, 1]);
});

it('rejects extra arguments and expires scoped handles on failure', () => {
  const samples = Float64Array.of(1, 2);
  const gain = np.ones([2]);
  expect(() => Reflect.apply(np.filterFloat64Frame, null, [samples, gain, true, samples.slice(), 1])).toThrow();
  expect(() => Reflect.apply(np.projectionMeanSquareFloat64, null, [samples, 1, samples, 1])).toThrow();
  expect(() => Reflect.apply(np.withFloat64Scope, null, [() => 1, 1])).toThrow();
  let stale!: np.ScopedFloat64;
  expect(() => np.withFloat64Scope(s => {
    stale = s.from(samples, [2]);
    throw new Error('batch failed');
  })).toThrow('batch failed');
  expect(() => np.withFloat64Scope(s => s.read(stale))).toThrow();
  expect(np.withFloat64Scope(s => s.read(s.from(samples, [2])))).toEqual(samples);
});

it('keeps repeated destination writes independent of retained inputs', () => {
  const x = np.fromFloat64Array(Float64Array.of(1, -2, 3), [3]);
  const y = np.fromFloat64Array(Float64Array.of(4, 5, -6), [3]);
  const out = new Float64Array(3);
  const saved = np.add(x, y);
  for (let i = 0; i < 128; i++) {
    np.addIntoFloat64Array(x, i % 2 ? x : y, out);
    expect([...out]).toEqual(i % 2 ? [2, -4, 6] : [5, 3, -3]);
    out.fill(NaN);
  }
  expect(np.tolist(saved)).toEqual([5, 3, -3]);
  expect(np.tolist(x)).toEqual([1, -2, 3]);
  expect(np.tolist(y)).toEqual([4, 5, -6]);
});

it('preserves each intermediate of centered products and square means', () => {
  for (const [rows, width, columns] of [[256, 1, 3], [513, 4, 2], [1027, 7, 1], [4096, 16, 5], [8193, 3, 4]]) {
    const values = Float64Array.from({ length: rows * width }, (_, i) =>
      (i % 3 === 0 ? 1e12 : -0.25) + Math.sin(i * 0.73));
    const w = np.fromFloat64Array(Float64Array.from({ length: width * columns },
      (_, i) => Math.cos(i)), [width, columns]);
    const input = np.fromFloat64Array(values, [rows, width]);
    const eager = np.fromFloat64Array(values, [rows, width]).copy();
    values.fill(NaN);
    const mean = np.mean(input, { axis: -2 });
    const centered = np.subtract(input, mean);
    const scores = np.matmul(centered, w);
    const squares = np.multiply(scores, scores);
    const result = np.mean(squares, { axis: 0 });
    const refMean = np.mean(eager, { axis: 0 });
    const refCentered = np.subtract(eager, refMean);
    const refScores = np.matmul(refCentered, w);
    const refSquares = np.multiply(refScores, refScores);
    const refResult = np.mean(refSquares, { axis: 0 });
    np.toTypedArray(result).fill(0);
    np.toTypedArray(mean).fill(0);
    for (const [actual, reference] of [[result, refResult], [input, eager], [mean, refMean],
      [scores, refScores], [centered, refCentered], [squares, refSquares]]) {
      expect(np.toTypedArray(actual)).toEqual(np.toTypedArray(reference));
      expect(actual.shape).toEqual(reference.shape);
      expect(actual.strides).toEqual(reference.strides);
    }
  }
});

it('uses the supplied center and preserves exceptional values and independent operands', () => {
  const data = Float64Array.from({ length: 1024 }, (_, i) => [1e308, -0, 1e-300, 2][i % 4]);
  data[3] = Infinity;
  data[7] = -Infinity;
  const x = np.fromFloat64Array(data, [256, 4]);
  const y = np.fromFloat64Array(new Float64Array(1024).fill(3), [256, 4]);
  const centered = np.subtract(x, np.mean(y, { axis: 0 }));
  const squares = np.multiply(x, x);
  const means = np.mean(squares, { axis: 0 });
  const other = np.multiply(x, y);
  expect(np.toTypedArray(centered)).toEqual(data.map(v => v - 3));
  expect(np.toTypedArray(other)).toEqual(data.map(v => v * 3));
  expect(np.toTypedArray(means)).toEqual(np.toTypedArray(np.mean(squares.copy(), { axis: 0 })));
  expect(np.toTypedArray(squares)).toEqual(data.map(v => v * v));
});

it('keeps whole-product rounding for narrow contractions and short final blocks', () => {
  for (const [m, k, n] of [[4097, 1, 1], [8192, 2, 4], [2048, 5, 2], [1025, 6, 2]]) {
    const input = Float64Array.from({ length: m * k }, (_, i) =>
      Math.cos(i * 3.17) * [1e-143, 1, 1e134][i % 3]);
    const w = np.fromFloat64Array(Float64Array.from({ length: k * n },
      (_, i) => Math.sin(i * 2.1)), [k, n]);
    const project = (eager: boolean) => {
      const a = np.fromFloat64Array(input, [m, k]);
      const x = eager ? a.copy() : a;
      return np.matmul(np.subtract(x, np.mean(x, { axis: 0 })), w);
    };
    const z = project(false), reference = project(true);
    const summary = (x: typeof z) => np.toTypedArray(np.mean(np.multiply(x, x), { axis: 0 }));
    expect(summary(z)).toEqual(summary(reference));
    expect(np.toTypedArray(z)).toEqual(np.toTypedArray(reference));
  }
});

it('matches whole GEMM rounding across the centered projection dispatch boundary', () => {
  for (const [rows, width, columns] of [
    [4095, 4, 2], [4096, 4, 2], [4097, 4, 2],
    [409, 16, 5], [410, 16, 5], [819, 16, 5], [821, 16, 5],
    [2049, 8, 8], [8193, 3, 4],
  ]) {
    const x = Float64Array.from({ length: rows * width }, (_, i) => Math.sin(i * .73) + (i % 3 ? 0 : 1e12));
    const w = np.fromFloat64Array(Float64Array.from({ length: width * columns }, (_, i) => Math.cos(i)), [width, columns]);
    const project = (eager: boolean) => {
      const data = np.fromFloat64Array(x, [rows, width]);
      const a = eager ? data.copy() : data;
      const z = np.matmul(np.subtract(a, np.mean(a, { axis: 0 })), w);
      const energy = np.toTypedArray(np.mean(np.multiply(z, z), { axis: 0 }));
      return [energy, np.toTypedArray(z)];
    };
    const actual = project(false), expected = project(true);
    for (let i = 0; i < 2; i++) {
      expect(Buffer.from(actual[i].buffer).equals(Buffer.from(expected[i].buffer)),
        `rows=${rows} width=${width} columns=${columns} output=${i}`).toBe(true);
    }
  }
});

it('checks the entire original span across filter block boundaries and recovers after errors', () => {
  const n = 65;
  const storage = new Float64Array(n + 2).fill(NaN);
  const input = storage.subarray(1, n + 1).fill(0);
  const gain = np.ones([33]);
  // Neither the validation scan nor the binding may use caller-supplied views.
  for (const key of ['buffer', 'byteOffset', 'length', 'subarray']) {
    Object.defineProperty(input, key, { get() { throw new Error('unexpected property access'); } });
  }
  for (const i of [0, 31, 32, 63, 64]) {
    input[i] = Infinity;
    expect(() => np.filterFloat64Frame(input, gain)).toThrow(/finite samples/);
    input[i] = 0;
  }
  input[64] = 1;
  const held = np.filterFloat64Frame(input, gain);
  const saved = held.slice();
  expect(held[64]).toBeCloseTo(1, 12);
  input[64] = -1;
  expect(np.filterFloat64Frame(input, gain)[64]).toBeCloseTo(-1, 12);
  expect(held).toEqual(saved);
  expect(storage[0]).toBeNaN();
  expect(storage[n + 1]).toBeNaN();
});

it('matches split FFT filtering on offset inputs and owns each fresh frame', () => {
  for (const n of [1, 2, 127, 128, 4095, 4096, 65536, 65537]) {
    const bins = Math.floor(n / 2) + 1;
    const backing = Float64Array.from({ length: n + 2 }, (_, i) => Math.sin(i * .6) - .25);
    const data = backing.subarray(1, n + 1);
    const saved = backing.slice();
    const weights = Float64Array.from({ length: bins }, (_, i) => (i % 7 - 3) / 8);
    const gain = np.fromFloat64Array(weights, [bins]);
    const z = np.rfft(np.fromFloat64Array(data, [n]));
    const expected = np.toTypedArray(np.irfft({
      real: np.multiply(z.real, gain), imag: np.multiply(z.imag, gain),
    }, n));
    const result = np.filterFloat64Frame(data, gain);
    expect(result.buffer).not.toBe(backing.buffer);
    expect(result.byteLength).toBe(result.buffer.byteLength);
    expect(Buffer.from(result.buffer).equals(Buffer.from(expected.buffer))).toBe(true);
    expect(backing).toEqual(saved);
    expect(np.toTypedArray(gain)).toEqual(weights);
    const transferred = structuredClone(result, { transfer: [result.buffer] });
    expect(np.filterFloat64Frame(data, gain)).toEqual(transferred);
  }
});

it('keeps owned filter results independent with odd, even and strided responses', () => {
  for (const n of [127, 4096]) {
    const bins = Math.floor(n / 2) + 1;
    const data = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 0.3) + i % 5);
    const weights = Float64Array.from({ length: 2 * bins }, (_, i) => (i % 7) / 8);
    const gain = np.fromFloat64Array(weights, [weights.length]).getItem('::2');
    const z = np.rfft(np.fromFloat64Array(data, [n]));
    const expected = np.toTypedArray(np.irfft({
      real: np.multiply(z.real, gain), imag: np.multiply(z.imag, gain),
    }, n));
    const result = np.filterFloat64Frame(data, gain);
    expect(result).toEqual(expected);
    expect(() => np.filterFloat64Frame(data, np.fromFloat64Array(
      new Float64Array(bins).fill(NaN), [bins]))).toThrow();
    const next = np.filterFloat64Frame(data, gain);
    expect(next.buffer).not.toBe(result.buffer);
    next.fill(0);
    expect(result).toEqual(expected);
    expect(np.toTypedArray(gain)).toEqual(weights.filter((_, i) => i % 2 === 0));
  }
});
