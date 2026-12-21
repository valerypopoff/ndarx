import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';
import { unwrapSupportedArray } from '../../js/supported-facade-internal.js';

const write = (a: object, value: number) =>
  (unwrapSupportedArray(a) as { setItemScalar(index: number[], v: number): void }).setItemScalar([0], value);

describe('owned Float64 vector addition', () => {
  it.runIf(np.tier === 'native')('declines snapshots for aliased and previously written owners', () => {
    const n = 1048579;
    const a = np.fromFloat64Array(new Float64Array(n), [n]);
    const b = np.fromFloat64Array(new Float64Array(n), [n]);
    const snapshot = (x: object) =>
      (unwrapSupportedArray(x) as { snapshotForAdd(): object | null }).snapshotForAdd();
    expect(snapshot(a)).toBeTruthy();
    const alias = a.reshape([n]);
    expect(snapshot(a)).toBeNull();
    expect(snapshot(alias)).toBeNull();
    write(b, 10);
    expect(snapshot(b)).toBeNull();
    expect('snapshotForAdd' in a).toBe(false);
    expect('addToF64' in a).toBe(false);
  });

  it('isolates input spans, aliased writes, transfers and subsequent native materialization', () => {
    const n = 1_000_003;
    const source = new Float64Array(n + 2).fill(3);
    const a = np.fromFloat64Array(source.subarray(1, n + 1), [n]);
    const b = np.fromFloat64Array(new Float64Array(n).fill(5), [n]);
    source.fill(-1);
    expect(np.toTypedArray(np.add(a, b))[0]).toBe(8);
    const sum = np.add(a, b);
    const twice = np.add(a, a);
    write(a.reshape([n]), 12);
    write(b, 10);
    const first = np.toTypedArray(sum);
    expect(first.byteOffset).toBe(0);
    expect(first.buffer.byteLength).toBe(n * 8);
    expect(first.every(x => x === 8)).toBe(true);
    first[0] = 99;
    structuredClone(first, { transfer: [first.buffer] });
    expect(first.byteLength).toBe(0);
    expect(np.toTypedArray(sum)[0]).toBe(8);
    expect(np.toTypedArray(twice)[0]).toBe(6);
    expect(np.toTypedArray(np.add(a, b))[0]).toBe(22);
    expect(sum.sharesMemory(a)).toBe(false);
    const copy = sum.copy();
    write(sum, 2);
    expect(np.toTypedArray(sum)[0]).toBe(2);
    expect(copy.item([0])).toBe(8);
    expect(a.item([0])).toBe(12);
    expect(b.item([0])).toBe(10);
  });

  it('matches IEEE addition at the threshold, odd tails and beyond the pool limit', () => {
    for (const n of [131072, 131073, 1048579]) {
      const x = new Float64Array(n).fill(1);
      const y = new Float64Array(n).fill(Number.EPSILON);
      x.set([-0, -0, Infinity, NaN, Number.MAX_VALUE, Number.MIN_VALUE]);
      y.set([-0, 0, -Infinity, 1, Number.MAX_VALUE, Number.MIN_VALUE]);
      x[n - 1] = -2;
      const a = np.fromFloat64Array(x, [n]), b = np.fromFloat64Array(y, [n]);
      const eager = np.toTypedArray(np.add(a, b));
      const result = np.add(a, b);
      const out = np.toTypedArray(result);
      expect(out.every((v, i) => Object.is(v, x[i] + y[i]) && Object.is(v, eager[i]))).toBe(true);
      expect(np.toTypedArray(np.add(result, b))[n - 1]).toBe((x[n - 1] + y[n - 1]) + y[n - 1]);
    }
  });
});
