import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';
import { unwrapSupportedArray } from '../../js/supported-facade-internal.js';
import * as experimental from '../../js/experimental.js';

describe('batch joins and owned readback', () => {
  it('joins and clips Float32 sensor batches without changing precision or row order', () => {
    const a = np.fromFloat32Array(Float32Array.of(1, 2, -1, 4), [2, 2]);
    const b = np.fromFloat32Array(Float32Array.of(5, 6, 7, 8), [2, 2]);
    const rows = np.concatenate([a, np.zeros([0, 2], 'float32'), b.getItem('::-1,:')]);
    expect(np.toTypedArray(np.clip(rows, 0, 7))).toEqual(Float32Array.of(1, 2, 0, 4, 7, 7, 5, 6));
    expect(rows.sharesMemory(a)).toBe(false);
    expect(np.hstack([a.T, b]).tolist()).toEqual([[1, -1, 5, 6], [2, 4, 7, 8]]);
    expect(np.stack([a, b], { axis: -1 }).tolist()).toEqual([[[1, 5], [2, 6]], [[-1, 7], [4, 8]]]);
    const v = a.getItem('0,::-1');
    expect(np.vstack([v, v]).tolist()).toEqual([[2, 1], [2, 1]]);
    const scalar = np.fromFloat32Array(Float32Array.of(2), []);
    expect(np.hstack([scalar, scalar]).tolist()).toEqual([2, 2]);
    expect(np.vstack([scalar, scalar]).tolist()).toEqual([[2], [2]]);
    for (const op of [np.concatenate, np.stack, np.vstack, np.hstack]) {
      for (const mixed of [[a, np.ones([2, 2])], [np.ones([2, 2]), a]]) {
        expect(() => Reflect.apply(op, null, [mixed])).toThrow(/NDARX_E_DTYPE/);
      }
      const result = op([a, b]);
      expect(result.dtype).toBe('float32');
      expect(result.sharesMemory(b)).toBe(false);
    }
  });

  it('preserves Float32 bits and independent transfers at the 1 MiB Wasm readback threshold', () => {
    const words = new Uint32Array(131072);
    words.set([0x80000000, 0x7fc00042, 1, 0xff800000]);
    const a = np.fromFloat32Array(new Float32Array(words.buffer), [16384, 8]);
    const joined = np.concatenate([a, a]);
    const first = np.toTypedArray(joined);
    expect(first).toBeInstanceOf(Float32Array);
    const moved = structuredClone(first, { transfer: [first.buffer] });
    expect(first.byteLength).toBe(0);
    expect(new Uint32Array(moved.buffer, words.byteLength, 4)).toEqual(words.slice(0, 4));
    moved.fill(0);
    expect(new Uint32Array(np.toTypedArray(joined).buffer, 0, 4)).toEqual(words.slice(0, 4));
  });

  it('preserves Float64 bits across row and column joins, exports and transfers', () => {
    const bits = new BigUint64Array([
      0x7ff8000000000042n, 0x8000000000000000n, 1n, 0x7fefffffffffffffn,
      0x7ff0000000000000n, 0xfff0000000000000n, 0n, 0xfff8000000000001n,
    ]);
    const expected = bits.slice();
    const a = np.fromFloat64Array(new Float64Array(bits.buffer), [2, 4]);
    bits.fill(0n);
    const left = a.getItem(':,:1'), right = a.getItem(':,1:');
    const stripe = np.hstack([left, np.zeros([2, 0]), right]);
    const joined = np.vstack([stripe, a, stripe]);
    const verify = (out: Float64Array, repetitions: number) => {
      const words = new BigUint64Array(out.buffer, out.byteOffset, out.length);
      expect(words.length).toBe(repetitions * expected.length);
      for (let i = 0; i < repetitions; i++) {
        expect([...words.subarray(i * 8, i * 8 + 8)]).toEqual([...expected]);
      }
    };
    expect(joined.sharesMemory(stripe)).toBe(false);
    expect(stripe.sharesMemory(a)).toBe(false);
    const out = np.toTypedArray(joined);
    if (!(out.buffer instanceof ArrayBuffer)) throw new Error("expected transferable storage");
    verify(structuredClone(out, { transfer: [out.buffer] }), 3);
    np.toTypedArray(joined).fill(0);
    verify(np.toTypedArray(joined), 3);
    verify(np.toTypedArray(stripe), 1);
    verify(np.toTypedArray(a), 1);
  });

  it('keeps imported batches and earlier exports intact across allocation bursts', () => {
    const input = new Float64Array(32768);
    const words = new BigUint64Array(input.buffer);
    const batches = Array.from({ length: 16 }, (_, i) => {
      words[0] = 0x7ff8000000000001n + BigInt(i);
      words[words.length - 1] = 0x8000000000000000n + BigInt(i);
      return np.fromFloat64Array(input, [8192, 4]);
    });
    input.fill(1);
    const joined = np.concatenate(batches);
    const alias = joined.getItem('1:,:');
    const initial = np.toTypedArray(joined);
    const repeated = np.toTypedArray(joined);
    if (!(initial.buffer instanceof ArrayBuffer)) throw new Error('expected transferable storage');
    const transferred = structuredClone(initial, { transfer: [initial.buffer] });
    expect(initial.byteLength).toBe(0);
    expect(new BigUint64Array(transferred.buffer)[0]).toBe(0x7ff8000000000001n);
    transferred.fill(42);
    expect(alias.item([0, 1])).toBe(0);
    if (np.tier === 'wasm' && process.platform === 'win32' && process.arch === 'x64'
        && process.versions.node.startsWith('22.')) {
      expect(Reflect.get(repeated.buffer, 'resizable')).toBe(false);
      const buffer = transferred.buffer as ArrayBuffer & { maxByteLength: number; resize(n: number): void };
      expect(buffer.maxByteLength).toBe(transferred.byteLength);
      buffer.resize(8);
      expect(transferred.length).toBe(0);
      expect(np.toTypedArray(joined)[1]).toBe(0);
    }
    const later = np.toTypedArray(np.concatenate(batches.slice().reverse()));
    const forward = new BigUint64Array(repeated.buffer, repeated.byteOffset, repeated.length);
    const reverse = new BigUint64Array(later.buffer, later.byteOffset, later.length);
    for (let i = 0; i < batches.length; i++) {
      expect(forward[i * input.length]).toBe(0x7ff8000000000001n + BigInt(i));
      expect(reverse[(batches.length - i) * input.length - 1]).toBe(0x8000000000000000n + BigInt(i));
    }
  });

  it.runIf(np.tier === 'wasm')('rejects a mismatched private export destination before writing', () => {
    const array = np.ones([2, 3]);
    expect('toF64TypedArrayInto' in array).toBe(false);
    const raw = unwrapSupportedArray(array) as { toF64TypedArrayInto(out: Float64Array): void };
    const out = new Float64Array(5);
    expect(() => raw.toF64TypedArrayInto(out)).toThrow(/length/);
    expect([...out]).toEqual([0, 0, 0, 0, 0]);
    expect(np.toTypedArray(array)[0]).toBe(1);
  });

  it('keeps offset, repeated, reversed and gapped batches usable after a failed join', () => {
    const x = np.fromFloat64Array(Float64Array.from({ length: 35 }, (_, i) => i), [7, 5]);
    const a = x.getItem('1::2,1:4'), b = x.getItem('1:4,2:5');
    expect(() => np.concatenate([a, x])).toThrow(np.NdarxError);
    expect(np.concatenate([a, b, a], { axis: -1 }).tolist()).toEqual([
      [6, 7, 8, 7, 8, 9, 6, 7, 8],
      [16, 17, 18, 12, 13, 14, 16, 17, 18],
      [26, 27, 28, 17, 18, 19, 26, 27, 28],
    ]);
    const reversed = a.getItem('::-1');
    const result = np.concatenate([a, np.zeros([0, 3]), reversed, b]);
    const first = [[6, 7, 8], [16, 17, 18], [26, 27, 28]];
    const second = [[7, 8, 9], [12, 13, 14], [17, 18, 19]];
    expect(result.tolist()).toEqual([...first, ...first.slice().reverse(), ...second]);
    expect(np.stack([a, b, a], { axis: 0 }).tolist()).toEqual([first, second, first]);
    expect(x.item([1, 1])).toBe(6);
  });

  it('never consumes or aliases mutable inputs, including repeated raw handles', () => {
    const a = experimental.array([[1, 2], [3, 4]]);
    const joined = experimental.concatenate([a, a]);
    a.setItemScalar([0, 0], 42);
    expect(joined.tolist()).toEqual([[1, 2], [3, 4], [1, 2], [3, 4]]);
    joined.setItemScalar([1, 0], 99);
    expect(a.tolist()).toEqual([[42, 2], [3, 4]]);
    expect(experimental.concatenate([a, a]).item([2, 0])).toBe(42);
  });
});
