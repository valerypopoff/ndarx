import { describe, expect, it } from 'vitest';

import * as ndarx from '../../js/index.js';

const expectNdarxError = (operation: () => unknown): void => {
  let error: unknown;
  try {
    operation();
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(ndarx.NdarxError);
  expect((error as ndarx.NdarxError).code).toMatch(/^NDARX_E_/);
};

describe('Stable alpha direct evidence', () => {
  it('frombuffer covers uint8 plus safe count and offset options', () => {
    const raw = Buffer.alloc(32);
    raw.writeDoubleLE(10, 0);
    raw.writeDoubleLE(20, 8);
    raw.writeDoubleLE(30, 16);
    raw.writeDoubleLE(40, 24);

    expect(ndarx.frombuffer(raw, {
      dtype: 'float64',
      count: 2,
      offset: 8,
    }).tolist()).toEqual([20, 30]);
    const bytes = Buffer.from([4, 3, 2, 1]);
    const byteArray = ndarx.frombuffer(bytes, {
      dtype: 'uint8',
    });
    bytes[0] = 99;
    expect(byteArray.toF64Array()).toEqual([4, 3, 2, 1]);

    expectNdarxError(() => ndarx.frombuffer(Buffer.alloc(8), {
      dtype: 'float64',
      count: 2,
    }));
    expectNdarxError(() => ndarx.frombuffer(Buffer.alloc(10), {
      dtype: 'float64',
      offset: 1,
    }));
  });

  it('fromFloat64Array copies input and checks shape length', () => {
    const input = new Float64Array([1.25, 2.5]);
    const array = ndarx.fromFloat64Array(input, [2]);
    input[0] = 99;
    expect(array.tolist()).toEqual([1.25, 2.5]);
    expectNdarxError(() => ndarx.fromFloat64Array(new Float64Array([1]), [2]));
  });

  it('fromInt32Array copies input and checks shape length', () => {
    const input = new Int32Array([1, -2]);
    const array = ndarx.fromInt32Array(input, [2]);
    input[0] = 99;
    expect(Array.from(ndarx.toTypedArray(array))).toEqual([1, -2]);
    expectNdarxError(() => ndarx.fromInt32Array(new Int32Array([1]), [2]));
  });

  it('toTypedArray preserves dtype, traversal order, and copy ownership', () => {
    const reversed = ndarx.array([1, 2, 3]).getItem('::-1');
    const floats = ndarx.toTypedArray(reversed);
    expect(floats).toBeInstanceOf(Float64Array);
    expect(Array.from(floats)).toEqual([3, 2, 1]);
    floats[0] = 99;
    expect(Array.from(reversed.toF64Array())).toEqual([3, 2, 1]);

    const second = ndarx.toTypedArray(reversed);
    expect(Array.from(second)).toEqual([3, 2, 1]);
    second[1] = 88;
    expect(Array.from(floats)).toEqual([99, 2, 1]);
    expect(Array.from(reversed.toF64Array())).toEqual([3, 2, 1]);

    const special = ndarx.toTypedArray(ndarx.array([Number.NaN, -0, Number.POSITIVE_INFINITY]));
    expect(Number.isNaN(special[0])).toBe(true);
    expect(Object.is(special[1], -0)).toBe(true);
    expect(special[2]).toBe(Number.POSITIVE_INFINITY);
    expect(ndarx.toTypedArray(ndarx.array([]))).toEqual(new Float64Array());

    const transferable = ndarx.toTypedArray(reversed);
    const transferred = structuredClone(transferable, { transfer: [transferable.buffer] });
    expect(transferable.byteLength).toBe(0);
    expect(Array.from(transferred)).toEqual([3, 2, 1]);
    transferred[0] = 77;
    expect(Array.from(reversed.toF64Array())).toEqual([3, 2, 1]);

    const integers = ndarx.fromInt32Array(new Int32Array([4, 5]), [2]);
    const ints = ndarx.toTypedArray(integers);
    expect(ints).toBeInstanceOf(Int32Array);
    expect(Array.from(ints)).toEqual([4, 5]);
    ints[0] = 99;
    expect(integers.item([0])).toBe(4);
    const transferredInts = structuredClone(ints, { transfer: [ints.buffer] });
    expect(ints.byteLength).toBe(0);
    expect(Array.from(transferredInts)).toEqual([99, 5]);
    transferredInts[1] = 77;
    expect(integers.item([1])).toBe(5);
  });

  it('toBuffer copies strided float64 values in C traversal order', () => {
    const reversed = ndarx.array([1, 2, 3]).getItem('::-1');
    const buffer = ndarx.toBuffer(reversed);
    expect(ndarx.frombuffer(buffer).tolist()).toEqual([3, 2, 1]);
    buffer.writeDoubleLE(99, 0);
    expect(Array.from(reversed.toF64Array())).toEqual([3, 2, 1]);
  });

  it('ascontiguousarray preserves C input and materializes a transpose', () => {
    const matrix = ndarx.array([[1, 2], [3, 4]]);
    expect(ndarx.ascontiguousarray(matrix)).toBe(matrix);

    const transposed = matrix.T;
    const contiguous = ndarx.ascontiguousarray(transposed);
    expect(contiguous.isCContiguous).toBe(true);
    expect(contiguous.tolist()).toEqual([[1, 3], [2, 4]]);
    expect(contiguous.sharesMemory(matrix)).toBe(false);
  });

  it('broadcastTo exposes immutable zero-stride shared-view metadata', () => {
    const source = ndarx.array([10, 20, 30]);
    const broadcast = ndarx.broadcastTo(source, [2, 3]);
    expect(broadcast.shape).toEqual([2, 3]);
    expect(broadcast.strides).toEqual([0, 1]);
    expect(broadcast.isView).toBe(true);
    expect(broadcast.sharesMemory(source)).toBe(true);
    expect('setItemScalar' in broadcast).toBe(false);
    expect(Reflect.set(broadcast, 'shape', [6])).toBe(false);
    expectNdarxError(() => ndarx.broadcastTo(source, [2, 2]));
  });
});
