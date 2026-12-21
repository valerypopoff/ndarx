import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';
import { interleaveFloat64Into as join } from '../../js/index.js';

describe('supported Float64 column interleave', () => {
  it('preserves bit patterns, offsets and padding even with shadowed properties', () => {
    const bits = new BigUint64Array([
      0x7ff0000000000001n, 0x8000000000000000n, 1n, 0xfff8000000000042n,
      0x7ff0000000000000n, 0xfff0000000000000n, 99n, 99n, 99n, 99n, 99n, 99n, 99n, 99n,
    ]);
    const [a, b, c, d, e, f] = bits;
    const left = new Float64Array(bits.buffer, 0, 4);
    const right = new Float64Array(bits.buffer, 32, 2);
    const out = new Float64Array(bits.buffer, 56, 6);
    Object.defineProperties(out, {
      buffer: { value: new ArrayBuffer(48) }, byteOffset: { value: 0 }, length: { value: 2 },
    });
    expect(join(left, right, 2, out)).toBe(out);
    expect([...bits]).toEqual([a, b, c, d, e, f, 99n, a, b, e, c, d, f, 99n]);
  });

  it.each([
    [1, 5, 3], [1, 64, 1], [21, 1, 2], [32, 1, 1], [13, 3, 2],
    [409, 3, 2], [512, 1, 1], [513, 1, 1], [19, 126, 1], [3, 1, 127], [3, 128, 1],
    [257, 1, 1], [257, 3, 2], [257, 2, 3], [53, 1, 64], [53, 64, 1], [17, 17, 5],
  ])('preserves raw bits for %i rows of %i + %i columns across buffer types', (rows, left, right) => {
    const patterns = [0x7ff0000000000001n, 0xfff8000000000042n, 0x8000000000000000n,
      1n, 0x7fefffffffffffffn, 0xfff0000000000000n, 0n];
    const width = left + right;
    const block = (width: number, resizable: boolean) => {
      const bytes = (rows * width + 2) * 8;
      const buffer = resizable ? Reflect.construct(ArrayBuffer, [bytes, { maxByteLength: bytes }])
        : new ArrayBuffer(bytes);
      const bits = new BigUint64Array(buffer);
      for (let i = 0; i < bits.length; i++) bits[i] = patterns[(i + width) % patterns.length];
      return { bits, data: new Float64Array(buffer, 8, width * rows) };
    };
    for (const mask of [0, 1, 2, 3, 4, 5, 6, 7, 0]) {
      const a = block(left, !!(mask & 1)), b = block(right, !!(mask & 2)), out = block(width, !!(mask & 4));
      const expected = out.bits.slice();
      for (let i = 0; i < rows; i++) {
        const x = 1 + i * left, y = 1 + i * right, dest = 1 + i * width;
        expected.set(a.bits.subarray(x, x + left), dest);
        expected.set(b.bits.subarray(y, y + right), dest + left);
      }
      Object.defineProperties(out.data, { length: { value: 0 }, byteOffset: { value: 0 } });
      for (let i = 0; i < 64; i++) join(a.data, b.data, rows, out.data);
      expect(out.bits).toEqual(expected);
    }
  });

  it('rechecks disjoint storage and tracked lengths after shrinking and regrowing', () => {
    const buffer = Reflect.construct(ArrayBuffer, [2048, { maxByteLength: 2048 }]) as
      ArrayBuffer & { resize(bytes: number): void };
    const left = new Float64Array(buffer, 0, 64).fill(1);
    const right = new Float64Array(buffer, 512, 64).fill(2);
    const out = new Float64Array(buffer, 1024);
    const expected = Float64Array.from({ length: 128 }, (_, i) => 1 + i % 2);
    expect(join(left, right, 64, out)).toEqual(expected);
    expect(() => join(left, right, 64, new Float64Array(buffer, 1016, 128))).toThrow();
    buffer.resize(1536);
    out.fill(7);
    expect(() => join(left, right, 64, out)).toThrow();
    expect(out).toEqual(new Float64Array(64).fill(7));
    buffer.resize(512);
    expect(() => join(left, right, 64, out)).toThrow();
    buffer.resize(2048);
    right.fill(2);
    expect(join(right, left, 64, out)).toEqual(expected.reverse());
  });

  it('matches dense joins for uneven widths and reused inputs', () => {
    for (const rows of [1, 2, 31, 128]) {
      for (const [a, b] of [[1, 1], [3, 2], [2, 7], [17, 5]]) {
        const x = Float64Array.from({ length: rows * a }, (_, i) => i + 1);
        const y = a === b ? x : Float64Array.from({ length: rows * b }, (_, i) => -i - 1);
        const reference = np.concatenate([np.fromFloat64Array(x, [rows, a]),
          np.fromFloat64Array(y, [rows, b])], { axis: 1 });
        expect(join(x, y, rows, new Float64Array(x.length + y.length))).toEqual(np.toTypedArray(reference));
      }
    }
  });

  it('rejects malformed or overlapping views before the first write', () => {
    const x = Float64Array.of(1, 2);
    const out = new Float64Array(4).fill(7);
    const shared = new Float64Array(new SharedArrayBuffer(16));
    const detached = x.slice();
    structuredClone(detached, { transfer: [detached.buffer] });
    for (const bad of [shared, detached, new Float32Array(2), new Proxy(x, {}), out.subarray(1, 3)]) {
      expect(() => join(x, bad as Float64Array, 2, out)).toThrow();
    }
    for (const rows of [1, 2]) {
      expect(() => join(out.subarray(0, 2), x, rows, out)).toThrow();
      expect(() => join(new Float64Array(0), out, rows, new Float64Array(4))).toThrow();
    }
    for (const rows of [0, -1, NaN, Infinity, 1.5, 3, 4]) expect(() => join(x, x, rows, out)).toThrow();
    expect(() => join(x, x, 2, out.subarray(1))).toThrow();
    expect(() => join(x, x, 2, new Float64Array(new SharedArrayBuffer(32)))).toThrow();
    expect([...out]).toEqual([7, 7, 7, 7]);
    expect([...join(x, x, 2, out)]).toEqual([1, 1, 2, 2]);
  });
});
