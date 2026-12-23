import { describe, expect, it, vi } from 'vitest';
import * as loader from '../../js/loader.js';
import * as np from '../../js/index.js';
import { unwrapSupportedArray } from '../../js/supported-facade-internal.js';

const rows = 32769;
const width = 4;
const matrix = (data: Float64Array) => np.fromFloat64Array(data, [rows, width]);
const vector = (...values: number[]) => np.fromFloat64Array(Float64Array.from(values), [width]);
const write = (a: object, index: number[], value: number) =>
  (unwrapSupportedArray(a) as { setItemScalar(i: number[], v: number): void }).setItemScalar(index, value);

describe('large dense matrix lifetime', () => {
  it('isolates repeated statistics, option variants and results after alias writes', () => {
    const a = matrix(new Float64Array(rows * width).fill(8));
    const first = np.mean(a, { axis: 0 });
    write(first, [0], 91);
    expect(np.mean(a, { axis: -2 }).item([0])).toBe(8);
    expect(np.mean(a, { axis: 0, keepdims: true }).shape).toEqual([1, width]);
    const derived = np.subtract(a, vector(2, 2, 2, 2));
    expect(np.mean(derived, { axis: 0 }).item([0])).toBe(6);
    const alias = a.T;
    write(alias, [0, 0], 8 + rows);
    expect(np.mean(a, { axis: 0 }).item([0])).toBe(9);
    expect(np.mean(derived, { axis: 0 }).item([0])).toBe(6);
    expect(np.std(a, { axis: 0, ddof: 1 }).item([0])).toBeCloseTo(Math.sqrt(rows));
  });

  it('keeps independent inputs and copies while transpose views share writes', async () => {
    const data = new Float64Array(rows * width + 5).subarray(5).fill(9);
    const a = matrix(data);
    data.fill(0);
    structuredClone(data.buffer, { transfer: [data.buffer] });
    const t = a.T, copy = t.copy(), originalCopy = a.copy();
    const bias = vector(1, 2, 3, 4), scale = vector(2, 1, 4, 5);
    const centered = np.subtract(a, bias);
    const result = np.divide(centered, scale);
    write(bias, [0], 99);
    write(scale, [0], 99);
    write(centered, [0, 0], 99);
    write(t, [0, 0], 32);
    await new Promise(resolve => setImmediate(resolve));
    expect(a.item([0, 0])).toBe(32);
    expect(t.sharesMemory(a)).toBe(true);
    expect(originalCopy.item([0, 0])).toBe(9);
    expect(copy.item([0, 0])).toBe(9);
    expect(copy.sharesMemory(a)).toBe(false);
    expect(result.item([0, 0])).toBe(4);
    const out = np.toTypedArray(result);
    out.fill(0);
    expect(result.item([0, 0])).toBe(4);
  });

  it('matches materialized reductions, broadcasts and Gram products', () => {
    const data = Float64Array.from({ length: rows * width }, (_, i) =>
      (i % 4 === 0 ? 2 ** 40 : -0.5) + (i % 73) / 3);
    const a = matrix(data), control = matrix(data);
    // Force the ordinary backend owner before running reference operations.
    unwrapSupportedArray(control);
    const options = { axis: -2, keepdims: true, ddof: 1 };
    const compareMeans = (x: typeof a, y: typeof a) => {
      for (const keepdims of [false, true]) {
        const opts = { axis: -2, keepdims };
        const actual = np.mean(x, opts), expected = np.mean(y, opts);
        expect(actual.shape).toEqual(expected.shape);
        expect(np.toTypedArray(actual)).toEqual(np.toTypedArray(expected));
      }
    };
    compareMeans(a, control);
    const bias = vector(0.3, 2, -5, 7);
    compareMeans(np.subtract(a, bias), np.subtract(control, bias));
    for (const op of [np.std, np.variance]) {
      expect(np.toTypedArray(op(a, options))).toEqual(np.toTypedArray(op(control, options)));
    }
    const normalize = (x: typeof a) => np.divide(np.subtract(x, np.mean(x, { axis: 0 })), np.std(x, { axis: 0 }));
    const fast = normalize(a), baseline = normalize(control);
    const gram = (x: typeof a) => np.toTypedArray(np.matmul(x.T.copy(), x));
    expect(gram(fast)).toEqual(gram(baseline));
    const actual = np.toTypedArray(fast);
    expect(Buffer.from(actual.buffer).equals(Buffer.from(np.toTypedArray(baseline).buffer))).toBe(true);
    expect(actual.length).toBe(data.length);
  });

  it('preserves exceptional values and recovers after invalid options and shapes', () => {
    const data = new Float64Array(new SharedArrayBuffer(rows * width * 8)).fill(1);
    data.set([-0, Infinity, -Infinity, NaN]);
    const a = matrix(data);
    data.fill(42);
    expect(() => np.std(a, { axis: 0, ddof: 2 })).toThrow();
    const out = np.toTypedArray(np.divide(a, vector(2, 1, 0, 1)));
    expect(Array.from(out.subarray(0, 4))).toEqual([-0, Infinity, -Infinity, NaN]);
    expect(() => np.subtract(a, np.ones([3]))).toThrow();
    expect(a.item([1, 1])).toBe(1);
  });
});

describe('large Float64 vector scalar operations', () => {
  it('isolates forks, repeat exports and mutable views after import', () => {
    const n = 100000;
    const data = new Float64Array(n + 2).subarray(1, -1).fill(3);
    const source = np.fromFloat64Array(data, [n]);
    data.fill(99);
    structuredClone(data.buffer, { transfer: [data.buffer] });
    const shifted = np.subtract(source, 2);
    const scaled = np.multiply(shifted, 7);
    const branch = np.add(shifted, 8);
    expect(scaled.shape).toEqual([n]);
    expect(scaled.dtype).toBe('float64');
    np.toTypedArray(scaled).fill(0);
    write(source, [0], 11);
    const view = shifted.reshape([2, n / 2]);
    write(view, [0, 0], 17);
    expect(shifted.item([0])).toBe(17);
    expect(np.toTypedArray(scaled)[0]).toBe(7);
    expect(np.toTypedArray(branch)[0]).toBe(9);
    expect(np.toTypedArray(np.add(source, 1))[0]).toBe(12);
  });

  it.each([65535, 65536, 100000])('matches eager rounding across long chains at length %i', n => {
    const values = new Float64Array(new SharedArrayBuffer(n * 8)).fill(0.1);
    values.set([-0, 0, Number.MIN_VALUE, Number.MAX_VALUE, 2 ** 53, -Infinity, Infinity, NaN]);
    const a = np.fromFloat64Array(values, [n]), control = np.fromFloat64Array(values, [n]);
    unwrapSupportedArray(control);
    values.fill(123);
    const apply = (x: typeof a) => {
      for (let i = 0; i < 3; i++) {
        x = np.add(np.divide(np.multiply(np.subtract(x, 0.1), 0.3), 7), 0.01);
      }
      return x;
    };
    const result = apply(a);
    expect(Buffer.from(np.toTypedArray(result).buffer).equals(Buffer.from(np.toTypedArray(apply(control)).buffer))).toBe(true);
    expect(Array.from(np.toTypedArray(np.divide(a, 0)).slice(0, 3))).toEqual([NaN, NaN, Infinity]);
    expect(Object.is(np.toTypedArray(np.multiply(a, 1))[0], -0)).toBe(true);
    expect(np.subtract(10, result).item([n - 1])).toBe(10 - result.item([n - 1]));
    expect(() => np.fromFloat64Array(values, [n + 1])).toThrow();
  });
});

it('centered affine chains round every operation before independent export', () => {
  const values = new Float64Array(100000).fill(2 ** 53);
  values.set([-0, 1, 1 + 2 ** -27, -Infinity, Infinity, NaN, Number.MIN_VALUE]);
  const input = np.fromFloat64Array(values, [values.length]);
  const centered = np.subtract(np.subtract(input, 0), 0);
  const scaled = np.multiply(centered, 1 - 2 ** -27);
  const output = np.add(np.add(scaled, -1), 0);
  const actual = np.toTypedArray(output);
  const expected = values.map(x => ((x - 0 - 0) * (1 - 2 ** -27) - 1) + 0);
  expect(actual[2]).toBe(0);
  expect(actual.every((value, i) => Object.is(value, expected[i]))).toBe(true);
  actual.fill(42);
  expect(np.toTypedArray(output)[2]).toBe(0);
  expect(np.toTypedArray(scaled)[2]).toBe(1);
});

it('avoids native scalar temporaries for large Linux regression batches', () => {
  if (np.tier !== 'native' || process.platform !== 'linux' || process.arch !== 'x64'
      || !['22', '26'].includes(process.versions.node.split('.')[0])) return;
  const kernel = vi.spyOn(loader, 'invokeStableScalarBinaryKernel');
  const method = vi.spyOn(loader, 'invokeStableBackendMethod');
  try {
    const predict = (n: number) => {
      const x = np.fromFloat64Array(new Float64Array(n).fill(10), [n]);
      const centered = np.subtract(np.subtract(x, 8), 1);
      return np.toTypedArray(np.add(np.add(np.multiply(centered, 3), 0.5), 100));
    };
    expect(predict(65535)[0]).toBe(103.5);
    expect(kernel).toHaveBeenCalled();
    kernel.mockClear();
    method.mockClear();
    expect(predict(65536)[0]).toBe(103.5);
    expect(kernel).not.toHaveBeenCalled();
    // Node 26 copies the private input straight into the final export.
    if (loader.nativeCopyInto && process.versions.node.startsWith('26.')) {
      expect(method.mock.calls.filter(call => call[1] === 'toF64TypedArray')).toHaveLength(1);
    }
  } finally {
    method.mockRestore();
    kernel.mockRestore();
  }
});

it('exports short shifts independently before reuse, branching and materialization', () => {
  const fast = np.tier === 'native' && process.platform === 'linux' && process.arch === 'x64'
    && process.versions.node.startsWith('26.') && loader.nativeCopyInto;
  const kernel = vi.spyOn(loader, 'invokeStableScalarBinaryKernel');
  try {
    for (const n of [65536, 100000, 131072, 131073]) {
      const values = new Float64Array(n).fill(2 ** 53);
      values.set([-0, 0, Number.MIN_VALUE, -Infinity, Infinity, NaN]);
      const input = np.fromFloat64Array(values, [n]);
      kernel.mockClear();
      const a = np.subtract(input, 0);
      const b = np.subtract(a, 0.25);
      const first = np.toTypedArray(a);
      const second = np.toTypedArray(b);
      if (fast && n <= 131072) expect(kernel).not.toHaveBeenCalled();
      expect(first.every((v, i) => Object.is(v, values[i] - 0))).toBe(true);
      expect(second.every((v, i) => Object.is(v, values[i] - 0 - 0.25))).toBe(true);
      expect(first.buffer).not.toBe(second.buffer);
      first.fill(17);
      const moved = structuredClone(second, { transfer: [second.buffer] });
      expect(second.byteLength).toBe(0);
      moved.fill(18);
      const branch = np.multiply(b, 2);
      expect(np.toTypedArray(a).every((v, i) => Object.is(v, values[i] - 0))).toBe(true);
      expect(np.toTypedArray(b).every((v, i) => Object.is(v, values[i] - 0 - 0.25))).toBe(true);
      write(b, [0], 9);
      expect(np.toTypedArray(branch)[0]).toBe(-0.5);
      expect(np.toTypedArray(input)[0]).toBe(-0);
    }
  } finally {
    kernel.mockRestore();
  }
});

it('isolates regression branches from views obtained before and after capture', () => {
  const n = 100000;
  const reshape = np.fromFloat64Array(Float64Array.of(1), [1]).reshape;
  for (const before of [true, false]) {
    const source = np.fromFloat64Array(new Float64Array(n).fill(12), [n]);
    // A borrowed method bypasses the original facade's property getter.
    const alias = before ? reshape.call(source, [n]) : undefined;
    const a = np.subtract(source, 2);
    const b = np.subtract(source, 4);
    expect(np.toTypedArray(source)[0]).toBe(12);
    write(alias ?? reshape.call(source, [n]), [0], 99);
    expect(source.item([0])).toBe(99);
    expect(np.toTypedArray(a)[0]).toBe(10);
    expect(np.toTypedArray(b)[0]).toBe(8);
    expect(np.toTypedArray(np.subtract(source, 4))[0]).toBe(95);
  }
});

it('exports every shifted regression prefix into independent storage across the size threshold', () => {
  const origin = 2 ** 52;
  for (const n of [65535, 65536, 65537]) {
    const x = Float64Array.from({ length: n }, (_, i) => origin + i % 31 - 15);
    x.set([NaN, Infinity, -Infinity, -Number.MAX_VALUE, origin]);
    const shifted = np.subtract(np.fromFloat64Array(x, [n]), origin);
    const centered = np.subtract(shifted, 0.25);
    const scaled = np.multiply(centered, -1.5);
    const offset = np.add(scaled, 0.125);
    const result = np.add(offset, 2 ** 40);
    const expected = x.slice();
    const scratch = new Float64Array(n);
    for (const [branch, step] of [
      [shifted, (v: number) => v - origin],
      [centered, (v: number) => v - 0.25],
      [scaled, (v: number) => v * -1.5],
      [offset, (v: number) => v + 0.125],
      [result, (v: number) => v + 2 ** 40],
    ] as const) {
      for (let i = 0; i < n; ++i) expected[i] = step(expected[i]);
      const fresh = np.toTypedArray(branch);
      expect(fresh.buffer.byteLength).toBe(n * 8);
      const moved = structuredClone(fresh, { transfer: [fresh.buffer] });
      expect(fresh.byteLength).toBe(0);
      expect(moved.every((v, i) => Object.is(v, expected[i]))).toBe(true);
      moved.fill(42);
      np.copyToFloat64Array(branch, scratch);
      expect(scratch.every((v, i) => Object.is(v, expected[i]))).toBe(true);
    }
  }
});

it('keeps centered vector branches independent through partial reads, writes and fallback', () => {
  const n = 100000;
  const values = new Float64Array(n + 2).fill(12).subarray(1, n + 1);
  const input = np.fromFloat64Array(values, [n]);
  const shifted = np.subtract(input, 8);
  const centered = np.subtract(shifted, 1);
  const scaled = np.multiply(centered, 2);
  const offset = np.add(scaled, 0.5);
  const result = np.add(offset, 100);
  values.fill(0);
  write(input, [0], 9);
  write(centered, [1], 15);
  const target = new Float64Array(n + 2).fill(-1);
  const view = target.subarray(1, n + 1);
  for (const [branch, value] of [[shifted, 4], [scaled, 6], [offset, 6.5], [result, 106.5]] as const) {
    expect(np.copyToFloat64Array(branch, view)).toBe(view);
    expect(view.every(x => x === value)).toBe(true);
    np.toTypedArray(branch).fill(NaN);
    expect(branch.item([0])).toBe(value);
  }
  expect(target[0]).toBe(-1);
  expect(target[n + 1]).toBe(-1);
  expect(centered.item([1])).toBe(15);
  expect(np.divide(np.subtract(input, 1), 2).item([0])).toBe(4);
  expect(np.subtract(20, np.subtract(input, 1)).item([1])).toBe(9);
});

it('handles offset scalar operations in both orders with independent exports', () => {
  const data = Float64Array.of(99, -0, 3, -7, Infinity, -Infinity, NaN, Number.MIN_VALUE, 9, 2);
  const a = np.fromFloat64Array(data, [data.length]).getItem('1:');
  for (const [result, expected] of [
    [np.subtract(2, a), data.slice(1).map(x => 2 - x)],
    [np.divide(a, 2), data.slice(1).map(x => x / 2)],
    [np.divide(2, a), data.slice(1).map(x => 2 / x)],
  ] as const) {
    expect(result.sharesMemory(a)).toBe(false);
    np.toTypedArray(result).fill(42);
    expect(Array.from(np.toTypedArray(result))).toEqual(Array.from(expected));
  }
  expect(Array.from(np.toTypedArray(a))).toEqual(Array.from(data.slice(1)));
});

it('keeps centered products and squares independent after writes through aliases', () => {
  const data = new Float64Array(768).fill(4);
  data[0] = 260;
  const x = np.fromFloat64Array(data, [256, 3]);
  const center = np.mean(x, { axis: 0 });
  const centered = np.subtract(x, center);
  const rawSquares = np.multiply(x, x);
  write(x.T, [0, 0], 0);
  write(center, [0], 1);
  const weights = np.fromFloat64Array(Float64Array.of(2, 1, 0), [3, 1]);
  const scores = np.matmul(centered, weights);
  const squares = np.multiply(scores, scores);
  write(weights, [0, 0], 0);
  write(centered, [0, 0], 0);
  expect(scores.item([0, 0])).toBe(510);
  write(scores, [0, 0], 1);
  expect(np.mean(squares, { axis: 0 }).item([0])).toBe(1020);
  expect(squares.item([0, 0])).toBe(510 ** 2);
  expect(rawSquares.item([0, 0])).toBe(260 ** 2);
  expect(x.item([0, 0])).toBe(0);
  expect(x.sharesMemory(centered)).toBe(false);
  expect(scores.sharesMemory(squares)).toBe(false);
});

it('exports deferred vectors into disjoint views without consuming the expression', () => {
  const n = 65536;
  const data = Float64Array.from({ length: n }, (_, i) => (i % 27) / 3);
  data.set([-0, 0, Number.MIN_VALUE, 2 ** 53, Number.MAX_VALUE, -Infinity, Infinity, NaN]);
  const x = np.fromFloat64Array(data, [n]);
  const centered = np.subtract(np.subtract(x, 0.1), 0.2);
  const y = np.add(np.add(np.multiply(centered, 1.25), 0.7), 100);
  const backing = new Float64Array(n + 2).fill(17);
  const out = backing.subarray(1, -1);
  Object.defineProperty(out, 'set', { value() { throw new Error('unexpected set'); } });
  expect(() => np.copyToFloat64Array(y, backing)).toThrow();
  expect(backing.every(v => v === 17)).toBe(true);
  expect(() => np.copyToFloat64Array(y, new Float64Array(new SharedArrayBuffer(n * 8)))).toThrow();
  for (const expr of [x, centered, y, np.divide(centered, 7)]) {
    expect(np.copyToFloat64Array(expr, out)).toBe(out);
    const first = np.toTypedArray(expr);
    expect(first.every((value, i) => Object.is(value, out[i]))).toBe(true);
    expect(backing[0]).toBe(17);
    expect(backing[n + 1]).toBe(17);
    out.fill(0);
    const transferred = structuredClone(first, { transfer: [first.buffer] });
    expect(first.byteLength).toBe(0);
    expect(np.toTypedArray(expr)).toEqual(transferred);
  }
});
