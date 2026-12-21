import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';
import { unwrapSupportedArray } from '../../js/supported-facade-internal.js';

describe('composed row and feature selection', () => {
  const mask = (bits: number[]) => np.equal(np.fromUint8Array(Uint8Array.from(bits), [bits.length]), np.ones([bits.length]));

  it('selects rows even on square matrices and keeps same-shape masks flat', () => {
    const a = np.array([[1, 2], [3, 4]], 'float64');
    expect(a.booleanMask(mask([0, 1])).tolist()).toEqual([[3, 4]]);
    expect(a.booleanMask(np.greater(a, np.ones([2, 2]))).tolist()).toEqual([2, 3, 4]);
    expect(a.booleanMask(mask([0, 0])).shape).toEqual([0, 2]);
    expect(a.booleanMask(mask([0, 0]), [1]).shape).toEqual([0, 1]);
    expect(a.booleanMask(mask([1, 1]), []).shape).toEqual([2, 0]);
    expect(a.getItem(':,:0').booleanMask(mask([1, 0])).shape).toEqual([1, 0]);
    expect(a.getItem(':0').booleanMask(mask([])).shape).toEqual([0, 2]);
    expect('filterRows' in a).toBe(false);
  });

  it('copies selected bytes and aligns strided labels through subsequent writes', () => {
    const values = new Float64Array([NaN, -0, 7, 1, 2, 8, Number.MIN_VALUE, Infinity, 9]);
    const a = np.fromFloat64Array(values, [3, 3]);
    const reversed = a.getItem('::-1,:');
    const keep = mask([1, 0, 1]);
    const x = reversed.getItem(':,:2').booleanMask(keep, [1, 0, 1]);
    const y = reversed.getItem(':,-1').booleanMask(keep);
    expect(x.sharesMemory(a)).toBe(false);
    expect(x.isCContiguous).toBe(true);
    const raw = unwrapSupportedArray(a) as { setItemScalar(indices: number[], value: number): void };
    raw.setItemScalar([0, 1], 100);
    raw.setItemScalar([2, 2], 200);
    expect([...np.toTypedArray(x)]).toEqual([Infinity, Number.MIN_VALUE, Infinity, -0, NaN, -0]);
    expect(y.tolist()).toEqual([9, 7]);
    const all = a.booleanMask(mask([1, 1, 1]));
    expect(all.sharesMemory(a)).toBe(false);
    expect(all.tolist()).toEqual(a.tolist());
  });

  it('rejects shape mismatches and invalid columns even if no rows survive', () => {
    const a = np.array([[1, 2, 3], [4, 5, 6]], 'float64');
    expect(() => a.booleanMask(mask([1, 0, 1]))).toThrow();
    expect(() => a.booleanMask(np.equal(a, a), [1])).toThrow();
    expect(() => a.getItem(':,1').booleanMask(mask([1, 1]), [0])).toThrow();
    for (const cols of [[3], [-4], [0.5], [NaN], new Array<number>(1)]) {
      expect(() => a.booleanMask(mask([0, 0]), cols)).toThrow();
    }
    expect(a.booleanMask(mask([1, 0]), [-1, 0]).tolist()).toEqual([[3, 1]]);
  });

  for (const dtype of ['float32', 'float64'] as const) {
    it(`preserves ${dtype} reversed, transposed, empty and scalar views`, () => {
      const values = [1, 2, 3, 4, 5, 6, 7, 8, 9];
      const a = dtype === 'float32'
        ? np.fromFloat32Array(new Float32Array(values), [3, 3])
        : np.fromFloat64Array(new Float64Array(values), [3, 3]);
      const window = a.getItem('::-1,1:');
      const view = window.getItem('1:,::-1');
      expect(view.sharesMemory(a)).toBe(true);
      expect(view.dtype).toBe(dtype);
      expect(view.copy().tolist()).toEqual([[6, 5], [3, 2]]);
      expect(a.T.getItem('1:,::-1').getItem('...,0').copy().tolist()).toEqual([8, 9]);
      expect(window.getItem('1:1,:').shape).toEqual([0, 2]);
      expect(window.getItem('-1,-1').item([])).toBe(3);
      expect(() => window.getItem('::0')).toThrow();
      expect(() => window.getItem('3')).toThrow();
    });
  }

  it('keeps views live and gathers independent in either direction', () => {
    const a = np.fromFloat64Array(Float64Array.from({ length: 20 }, (_, i) => i), [4, 5]);
    const window = a.getItem('::-1,1:4');
    const rows = window.take([-1, 2, 2], 0);
    const columns = np.take(window, [-1, 0], 1);
    expect(rows.sharesMemory(a)).toBe(false);
    expect(columns.isCContiguous).toBe(true);
    const view = window.getItem('-1,::-1');
    const raw = unwrapSupportedArray(a) as { setItemScalar(indices: number[], value: number): void };
    raw.setItemScalar([0, 1], 99);
    expect(view.item([2])).toBe(99);
    expect(rows.tolist()).toEqual([[1, 2, 3], [6, 7, 8], [6, 7, 8]]);
    expect(columns.tolist()).toEqual([[18, 16], [13, 11], [8, 6], [3, 1]]);
    expect(window.take([], 1).shape).toEqual([4, 0]);
    expect(() => window.take([3], 1)).toThrow();
    expect(a.T.getItem('1:4,::-1').take([2, 0], 0).tolist()).toEqual([[18, 13, 8, 3], [16, 11, 6, 99]]);
  });

  it('handles broadcast strides and the higher-rank cursor', () => {
    const a = np.broadcastTo(np.array([1, 2, 3], 'float64'), [3, 3]);
    expect(a.getItem('1:,::-1').take([0, 1], 0).tolist()).toEqual([[3, 2, 1], [3, 2, 1]]);
    const cube = np.fromFloat64Array(Float64Array.from({ length: 12 }, (_, i) => i), [2, 2, 3]);
    expect(cube.getItem('::-1,:,::2').take([1, 0], 1).tolist()).toEqual([
      [[9, 11], [6, 8]], [[3, 5], [0, 2]],
    ]);
  });
});
