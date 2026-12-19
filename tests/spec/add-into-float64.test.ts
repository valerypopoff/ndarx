import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';
import { addIntoFloat64Array as fill } from '../../js/index.js';
import { unwrapSupportedArray } from '../../js/supported-facade-internal.js';

describe('supported Float64 addition into caller storage', () => {
  it('keeps imports and previous exports isolated across reuse and transfer', () => {
    const n = 1_000_003;
    const x = new Float64Array(n).fill(1);
    const y = new Float64Array(n).fill(Number.EPSILON);
    x.set([-0, -0, Infinity, NaN, Number.MAX_VALUE, Number.MIN_VALUE]);
    y.set([-0, 0, -Infinity, 1, Number.MAX_VALUE, Number.MIN_VALUE]);
    x[n - 1] = -2;
    const a = np.fromFloat64Array(x, [n]), b = np.fromFloat64Array(y, [n]);
    const old = np.toTypedArray(a);
    const saved = np.add(a, b);
    expect(fill(a, b, x)).toBe(x);
    expect(x.every((v, i) => Object.is(v, old[i] + y[i]))).toBe(true);
    const pending = np.add(a, b);
    expect(fill(pending, b, x)).toBe(x);
    expect(x.every((v, i) => Object.is(v, (old[i] + y[i]) + y[i]))).toBe(true);
    expect(fill(a, a, x)).toBe(x);
    const moved = structuredClone(x, { transfer: [x.buffer] });
    expect(moved.every((v, i) => Object.is(v, old[i] + old[i]))).toBe(true);
    expect(() => fill(a, b, x)).toThrow();
    expect(np.toTypedArray(saved).every((v, i) => Object.is(v, old[i] + y[i]))).toBe(true);
    expect(np.toTypedArray(a).every((v, i) => Object.is(v, old[i]))).toBe(true);
  });

  it('rejects incompatible destinations and operands before writing', () => {
    const a = np.fromFloat64Array(new Float64Array([1, 2]), [2]);
    const out = new Float64Array(2).fill(9);
    const sub = new Float64Array(3).fill(7).subarray(1);
    Object.defineProperty(sub, 'buffer', { value: out.buffer });
    for (const bad of [sub, new Float64Array(1), new Float64Array(new SharedArrayBuffer(16)),
      new Float32Array(2), new DataView(out.buffer), new Proxy(out, {})]) {
      expect(() => fill(a, a, bad as Float64Array)).toThrow();
    }
    expect(() => fill(a, a.reshape([1, 2]), out)).toThrow();
    expect(() => fill(a, np.fromFloat64Array(new Float64Array(1), [1]), out)).toThrow();
    expect([...sub]).toEqual([7, 7]);
    expect([...out]).toEqual([9, 9]);
    const empty = np.fromFloat64Array(new Float64Array(), [0]);
    const zero = new Float64Array();
    expect(fill(empty, empty, zero)).toBe(zero);
    structuredClone(zero, { transfer: [zero.buffer] });
    expect(() => fill(empty, empty, zero)).toThrow();
  });

  it.runIf(np.tier === 'native')('also validates the private destination at the native boundary', () => {
    const a = np.fromFloat64Array(new Float64Array([1]), [1]);
    expect('addIntoF64' in a).toBe(false);
    const raw = unwrapSupportedArray(a) as { addIntoF64(other: object, buffer: unknown): void };
    const detached = new ArrayBuffer(8);
    structuredClone(detached, { transfer: [detached] });
    for (const bad of [detached, new SharedArrayBuffer(8), new ArrayBuffer(16), new Float64Array(1)]) {
      expect(() => raw.addIntoF64(raw, bad)).toThrow();
    }
  });
});
