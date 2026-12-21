import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';
import { unwrapSupportedArray } from '../../js/supported-facade-internal.js';

// Exercise the public contract on both tiers. The private escape simulates
// mutation through an experimental alias, including after a clamped export.
function write(array: object, index: number[], value: number) {
  const raw = unwrapSupportedArray(array) as { setItemScalar(i: number[], v: number): void };
  raw.setItemScalar(index, value);
}

const rows = 65536;
const weights = () => np.fromFloat64Array(Float64Array.of(0.5, -1, 1, 1.25), [2, 2]);

describe('large Float64 byte projections', () => {
  it('isolates both operands and keeps pending views attached to the same product', () => {
    const bytes = new Uint8Array(rows * 2 + 7).subarray(7);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i * 37;
    const expected = new Float64Array(bytes.length);
    for (let i = 0; i < bytes.length; i += 2) {
      expected[i] = bytes[i] / 2 + bytes[i + 1];
      expected[i + 1] = 1.25 * bytes[i + 1] - bytes[i];
    }
    const input = np.fromUint8Array(bytes, [rows, 2]);
    bytes.fill(0);
    structuredClone(bytes.buffer, { transfer: [bytes.buffer] });
    const w = weights();
    const product = np.matmul(input, w);
    const view = product.reshape([256, 256, 2]);
    const sibling = product.reshape([rows * 2]);
    write(input, [0, 0], 200);
    write(w, [1, 0], 99);
    const output = np.toUint8ClampedArray(view);
    const reference = Buffer.from(new Uint8ClampedArray(expected));
    expect(Buffer.from(output).equals(reference)).toBe(true);
    output.fill(0);
    expect(Buffer.from(np.toUint8ClampedArray(sibling)).equals(reference)).toBe(true);
    expect(Buffer.from(np.toTypedArray(product).buffer).equals(Buffer.from(expected.buffer))).toBe(true);
    expect(view.sharesMemory(product)).toBe(true);
    write(view, [0, 0, 1], 17.5);
    expect(sibling.item([1])).toBe(17.5);
    expect(np.toUint8ClampedArray(product)[1]).toBe(18);
    expect(input.item([0, 0])).toBe(200);
  });

  it('handles shared bytes, rectangular results, errors and independent exports', () => {
    const input = new Uint8Array(new SharedArrayBuffer(rows * 2)).fill(3);
    const a = np.fromUint8Array(input, [rows, 2]);
    input.fill(0);
    const b = np.fromFloat64Array(Float64Array.of(1.5, -1, Infinity, 0, 0, -Infinity), [2, 3]);
    const product = np.matmul(a, b);
    const bytes = np.toUint8ClampedArray(product);
    expect(bytes.length).toBe(rows * 3);
    expect(bytes.every((v, i) => v === (i % 3 === 0 ? 4 : 0))).toBe(true);
    structuredClone(bytes.buffer, { transfer: [bytes.buffer] });
    expect(() => product.reshape([rows, 2])).toThrow();
    expect(product.reshape([-1, 3]).shape).toEqual([rows, 3]);
    expect(product.item([0, 2])).toBeNaN();
    expect(() => np.matmul(a, np.ones([3, 1]))).toThrow();
    expect(np.matmul(a, weights().T).item([0, 0])).toBe(-1.5);
  });

  it('keeps a retained reshape usable across later jobs and memory growth', () => {
    const w = weights();
    const project = (value: number) =>
      np.matmul(np.fromUint8Array(new Uint8Array(rows * 2).fill(value), [rows, 2]), w).reshape([rows * 2]);
    const kept = project(9);
    for (let i = 0; i < 24; i++) expect(np.toUint8ClampedArray(project(i))[0]).toBe(
      Uint8ClampedArray.of(1.5 * i)[0],
    );
    expect(np.toUint8ClampedArray(kept)[0]).toBe(14);
    expect(kept.item([0])).toBe(13.5);
  });
});
