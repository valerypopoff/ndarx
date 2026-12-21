import { expect, it, vi } from 'vitest';
import * as loader from '../../js/loader.js';
import * as np from '../../js/index.js';
import { unwrapSupportedArray } from '../../js/supported-facade-internal.js';

const shape = [8192, 8];
const size = shape[0] * shape[1];
const snapshot = (values: Float64Array) => np.withFloat64Scope(s => s.read(s.from(values, shape)));

it('isolates simultaneous imports, nested calls, kept views and retained reads', () => {
  const values = new Float64Array(size).fill(1);
  snapshot(values);
  const held = np.withFloat64Scope(s => {
    const first = s.from(values, shape);
    values.fill(2);
    const second = s.from(values, shape);
    values.fill(3);
    expect(snapshot(values)[0]).toBe(3);
    expect(s.mean(first)).toBe(1);
    expect(s.mean(second)).toBe(2);
    return { matrix: s.keep(first), column: s.keep(s.slice(first, ':,0')), read: s.read(first) };
  });
  const borrowed = np.fromFloat64Array(values, shape);
  for (let i = 4; i <= 9; i++) {
    values.fill(i);
    np.withFloat64Scope(s => {
      expect(s.mean(s.borrow(borrowed))).toBe(3);
      const a = s.from(values, shape);
      expect(s.mean(a)).toBe(i);
    });
  }
  expect(held.read.every(x => x === 1)).toBe(true);
  expect(np.mean(held.matrix)).toBe(1);
  expect(np.mean(held.column)).toBe(1);
  expect(np.mean(borrowed)).toBe(3);
});

it('keeps offset, shared and detached input checks and recovers after a throw', () => {
  const buffer = new Float64Array(size + 2).fill(42);
  const input = buffer.subarray(1, -1);
  input.fill(-0);
  input[1] = NaN;
  input[2] = Infinity;
  input[size - 1] = Number.MIN_VALUE;
  snapshot(input);
  expect(snapshot(input)).toEqual(input);
  expect(() => snapshot(buffer)).toThrow();
  const shared = new Float64Array(new SharedArrayBuffer(size * 8)).fill(7);
  snapshot(input);
  expect(() => np.withFloat64Scope(s => {
    const a = s.from(shared, shape);
    shared.fill(8);
    expect(s.mean(a)).toBe(7);
    throw new Error('stop this batch');
  })).toThrow('stop this batch');
  const detached = new Float64Array(size);
  structuredClone(detached.buffer, { transfer: [detached.buffer] });
  expect(() => snapshot(detached)).toThrow();
  expect(snapshot(shared)[0]).toBe(8);
});

it('revalidates matrix shape and output statistics when consecutive inputs have equal byte length', () => {
  for (const width of [8, 16, 4, 32, 8, 1]) {
    const input = Float64Array.from({ length: size }, (_, i) => i % width);
    const means = np.withFloat64Scope(s => s.read(s.meanAlong(s.from(input, [size / width, width]), 0)));
    expect(means).toEqual(Float64Array.from({ length: width }, (_, i) => i));
  }
});

it.runIf(np.tier === 'native')('refuses to refill live views and shared copy-on-write backing', () => {
  type Raw = { refillF64(data: Float64Array): boolean; snapshotForAdd(): Raw | null };
  const values = new Float64Array(262144).fill(2);
  const array = np.fromFloat64Array(values, [values.length]);
  const raw = unwrapSupportedArray(array) as unknown as Raw;
  expect(raw.refillF64(values)).toBe(true);
  const saved = raw.snapshotForAdd();
  expect(saved).not.toBeNull();
  expect(raw.refillF64(values.fill(9))).toBe(false);
  expect(np.mean(array)).toBe(2);
  const matrix = np.fromFloat64Array(new Float64Array(size).fill(1), shape);
  const view = matrix.getItem(':,1');
  const owner = unwrapSupportedArray(matrix) as unknown as Raw;
  expect(owner.refillF64(new Float64Array(size))).toBe(false);
  expect(np.mean(view)).toBe(1);
});

it.runIf(np.tier === 'native')('reuses closed private matrices across alternating sizes', () => {
  const refill = vi.spyOn(loader, 'refillScopedMatrix');
  try {
    const batch = (rows: number, value: number) => np.withFloat64Scope(s => {
      const a = s.from(new Float64Array(rows * 8).fill(value), [rows, 8]);
      return s.read(s.slice(s.meanAlong(a, 0), '0:1'))[0];
    });
    // Exercise the 64 KiB boundary, 96 KiB vibration frames and the
    // original large sizes in one job before weak references can clear.
    expect(batch(1023, 0)).toBe(0);
    expect(batch(1023, 0)).toBe(0);
    expect(refill).not.toHaveBeenCalled();
    expect(batch(4097, 1)).toBe(1);
    expect(batch(4098, 2)).toBe(2);
    expect(batch(1024, 1)).toBe(1);
    expect(batch(1536, 2)).toBe(2);
    refill.mockClear();
    expect(batch(1024, 3)).toBe(3);
    expect(batch(1536, 4)).toBe(4);
    expect(batch(4097, 5)).toBe(5);
    expect(batch(4098, 6)).toBe(6);
    expect(refill).toHaveBeenCalledTimes(4);
    for (const [index, call] of refill.mock.calls.entries()) {
      expect(refill.mock.results[index].value).toBe(call[0]);
    }
  } finally {
    refill.mockRestore();
  }
});
