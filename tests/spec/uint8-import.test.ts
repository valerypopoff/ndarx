import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('Uint8 floating import', () => {
  for (const dtype of ['float32', 'float64'] as const) {
    it(`widens every byte exactly with block tails and private ${dtype} storage`, () => {
      const Type = dtype === 'float32' ? Float32Array : Float64Array;
      for (const n of [0, 1, 15, 16, 17, 255, 256, 257, 4097]) {
        const bytes = new Uint8Array(n + 5).fill(213);
        const view = bytes.subarray(3, 3 + n);
        for (let i = 0; i < n; i++) view[i] = i;
        const expected = new Type(view);
        const result = np.fromUint8Array(view, [1, n], dtype);
        expect(result.shape).toEqual([1, n]);
        expect(result.dtype).toBe(dtype);
        view.fill(11);
        structuredClone(bytes.buffer, { transfer: [bytes.buffer] });
        const output = np.toTypedArray(result);
        expect(output).toEqual(expected);
        output.fill(0);
        expect(np.toTypedArray(result)).toEqual(expected);
      }
    });

    it(`uses intrinsic offsets and snapshots shared bytes for ${dtype}`, () => {
      const source = new Uint8Array(new SharedArrayBuffer(8), 3, 3);
      source.set([0, 128, 255]);
      for (const key of ['length', 'byteOffset', 'byteLength', 'buffer']) {
        Object.defineProperty(source, key, { get() { throw new Error('read shadowed ' + key); } });
      }
      const result = np.fromUint8Array(source, [1, 1, 3], dtype);
      source.fill(0);
      expect(Array.from(np.toTypedArray(result))).toEqual([0, 128, 255]);
    });
  }

  it('defaults to Float64 and isolates offset Buffer views', () => {
    const bytes = Buffer.from([99, 255, 1, 7, 88]);
    const result = np.fromUint8Array(bytes.subarray(1, 4), [3]);
    expect(np.toTypedArray(result)).toEqual(Float64Array.of(255, 1, 7));
    expect(np.fromUint8Array(bytes.subarray(1, 2), []).item([])).toBe(255);
    expect([...bytes]).toEqual([99, 255, 1, 7, 88]);
  });

  it('rejects an out-of-bounds resizable view even for an empty shape product', () => {
    const buffer = Reflect.construct(ArrayBuffer, [4, { maxByteLength: 8 }]);
    const bytes = new Uint8Array(buffer, 2, 2);
    buffer.resize(1);
    expect(() => np.fromUint8Array(bytes, [0])).toThrow(expect.objectContaining({ code: 'NDARX_E_TYPE' }));
  });

  it('checks dtype, shape and expanded byte limits before conversion', () => {
    const view = new Uint8Array(1);
    const call = np.fromUint8Array as (...args: unknown[]) => unknown;
    for (const wrong of [new Uint8ClampedArray(1), new Int8Array(1), new Uint16Array(1), [0]]) {
      expect(() => call(wrong, [1])).toThrow(expect.objectContaining({ code: 'NDARX_E_TYPE' }));
    }
    for (const wrong of ['uint8', null, 'Float64']) {
      expect(() => call(view, [1], wrong)).toThrow(expect.objectContaining({ code: 'NDARX_E_DTYPE' }));
    }
    expect(() => call(view, [1], 'float32', true)).toThrow();
    expect(() => call(view, [2])).toThrow(/length/);
    expect(() => call(view, [2 ** 28])).toThrow(/byte size/);
    expect(() => call(view, [2 ** 29], 'float32')).toThrow(/byte size/);
    for (const n of [0, 1]) {
      const data = new Uint8Array(n);
      structuredClone(data.buffer, { transfer: [data.buffer] });
      expect(() => call(data, [n])).toThrow(expect.objectContaining({ code: 'NDARX_E_TYPE' }));
    }
  });
});
