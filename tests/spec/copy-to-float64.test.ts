import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';
import { copyToFloat64Array as copy } from '../../js/index.js';
import { unwrapSupportedArray } from '../../js/supported-facade-internal.js';

describe('supported Float64 readback', () => {
  it('writes only the actual view and preserves IEEE bits in logical order', () => {
    const bits = new BigUint64Array([0x7ff8000000000042n, 1n, 0x8000000000000000n,
      0x7fefffffffffffffn, 0x7ff0000000000000n, 0xfff0000000000000n]);
    const a = np.fromFloat64Array(new Float64Array(bits.buffer), [2, 3]);
    const storage = new BigUint64Array(8).fill(42n);
    const view = new Float64Array(storage.buffer, 8, 6);
    Object.defineProperties(view, {
      buffer: { value: new ArrayBuffer(48) }, byteOffset: { value: 0 },
      length: { value: 7 }, set: { value: () => { throw Error('unexpected set'); } },
    });
    expect(copy(a, view)).toBe(view);
    expect([...storage]).toEqual([42n, ...bits, 42n]);
    copy(a.getItem('::-1,::-1'), view);
    expect([...storage]).toEqual([42n, ...bits.slice().reverse(), 42n]);
    const out = new Float64Array(bits.buffer);
    copy(a.T, out);
    expect([...bits]).toEqual([storage[6], storage[3], storage[5], storage[2], storage[4], storage[1]]);
    out.fill(0);
    expect(np.toTypedArray(a)[1]).toBe(Number.MIN_VALUE);
  });

  it('rejects invalid destinations without modifying them, then recovers', () => {
    const a = np.ones([2, 2]);
    const out = new Float64Array(4).fill(7);
    const shared = new Float64Array(new SharedArrayBuffer(32));
    Object.defineProperty(shared, 'buffer', { value: out.buffer });
    for (const bad of [shared, new Float32Array(4), new Proxy(out, {}), new DataView(out.buffer),
      out.subarray(1), new Float64Array(5)]) {
      expect(() => copy(a, bad as Float64Array)).toThrow();
    }
    expect(() => copy(np.ones([4], 'float32') as typeof a, out)).toThrow();
    expect([...out]).toEqual([7, 7, 7, 7]);
    expect([...copy(a, out)]).toEqual([1, 1, 1, 1]);
    structuredClone(out, { transfer: [out.buffer] });
    const empty = np.zeros([0]);
    expect(() => copy(empty, out)).toThrow();
    expect(copy(empty, new Float64Array(0)).length).toBe(0);
    const buffer = Reflect.construct(ArrayBuffer, [32, { maxByteLength: 32 }]);
    const stale = new Float64Array(buffer, 8, 3);
    buffer.resize(0);
    expect(() => copy(empty, stale)).toThrow();
  });

  it.runIf(np.tier === 'native')('checks raw offsets and bounds before borrowing destination bytes', () => {
    const raw = unwrapSupportedArray(np.ones([2])) as { copyF64Into(buffer: unknown, offset: number): void };
    const output = new Float64Array(3).fill(9);
    for (const offset of [-8, 1, 0.5, NaN, Infinity, 16, 2 ** 32]) {
      expect(() => raw.copyF64Into(output.buffer, offset)).toThrow();
    }
    expect(() => raw.copyF64Into(new SharedArrayBuffer(24), 0)).toThrow();
    expect([...output]).toEqual([9, 9, 9]);
    raw.copyF64Into(output.buffer, 8);
    expect([...output]).toEqual([9, 1, 1]);
  });
});
