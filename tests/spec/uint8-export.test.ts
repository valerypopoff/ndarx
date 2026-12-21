import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('Clamped byte export', () => {
  for (const dtype of ['float32', 'float64'] as const) {
    const make = (data: number[], shape = [data.length]) => dtype === 'float32'
      ? np.fromFloat32Array(Float32Array.from(data), shape)
      : np.fromFloat64Array(Float64Array.from(data), shape);

    it(`matches every half-step and adjacent representable ${dtype} value`, () => {
      const data = [-Infinity, -1, -0, 0, Number.MIN_VALUE, 255, 256, Infinity, NaN];
      for (let i = 0; i < 255; i++) {
        const tie = i + 0.5;
        const ulp = 2 ** (Math.floor(Math.log2(tie)) - (dtype === 'float32' ? 23 : 52));
        data.push(tie - ulp, tie, tie + ulp);
      }
      const array = make(data);
      const bytes = np.toUint8ClampedArray(array);
      expect(bytes).toBeInstanceOf(Uint8ClampedArray);
      expect(bytes).toEqual(new Uint8ClampedArray(data));
      expect(bytes.buffer.byteLength).toBe(data.length);
      expect(np.toUint8ClampedArray(array.getItem('::-1'))).toEqual(bytes.slice().reverse());
    });

    it(`exports ${dtype} views in logical order without sharing storage`, () => {
      const owner = make([1.5, 2.5, 3.75, -5, 254.5, 300], [2, 3]);
      const bytes = np.toUint8ClampedArray(owner.T);
      expect([...bytes]).toEqual([2, 0, 2, 254, 4, 255]);
      bytes.fill(99);
      const copy = np.toUint8ClampedArray(owner.getItem('1:,:'));
      const received = structuredClone(copy, { transfer: [copy.buffer] });
      expect(copy.byteLength).toBe(0);
      expect([...received]).toEqual([0, 254, 255]);
      expect([...np.toUint8ClampedArray(owner)]).toEqual([2, 2, 4, 0, 254, 255]);
      expect(owner.item([0, 0])).toBe(1.5);
      expect([...np.toUint8ClampedArray(np.broadcastTo(make([0.5, 1.5]), [2, 2]))]).toEqual([0, 2, 0, 2]);
      expect([...np.toUint8ClampedArray(make([3.5], []))]).toEqual([4]);
      expect(np.toUint8ClampedArray(make([], [2, 0]))).toHaveLength(0);
    });
  }

  it('rejects invalid inputs before calling a backend', () => {
    const call = np.toUint8ClampedArray as (...args: unknown[]) => unknown;
    expect(() => call(np.zeros([2], 'int32'))).toThrow(expect.objectContaining({ code: 'NDARX_E_DTYPE' }));
    expect(() => call({ dtype: 'float32' })).toThrow(expect.objectContaining({ code: 'NDARX_E_TYPE' }));
    expect(() => call(np.ones([1]), true)).toThrow();
    expect(() => call()).toThrow();
  });
});
