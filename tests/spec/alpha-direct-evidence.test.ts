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
  it('composes sample statistics, keepdims and rank-3 reshape without changing scalar return kinds', () => {
    const matrix = ndarx.fromFloat64Array(new Float64Array([1,2,3,4,5,6]),[2,3]);
    expect(ndarx.sum(matrix.T)).toBe(21);
    expect(ndarx.mean(matrix.getItem('::-1,:'))).toBe(3.5);
    expect(ndarx.variance(ndarx.array([1,2,3]),{ddof:1})).toBe(1);
    expect(ndarx.std(ndarx.array([1,2,3]),{ddof:1})).toBe(1);
    expect(Number.isNaN(ndarx.std(ndarx.array([1]),{ddof:1}))).toBe(true);
    const reads={axis:0,ddof:0,keepdims:0};
    const options={get axis(){reads.axis++;return 1;},get ddof():1{reads.ddof++;return 1;},
      get keepdims(){reads.keepdims++;return true;}};
    const deviations=ndarx.std(matrix.T,options);
    expect(reads).toEqual({axis:1,ddof:1,keepdims:1});
    expect(deviations.shape).toEqual([3,1]);
    for(const value of deviations.toF64Array()) expect(value).toBeCloseTo(Math.sqrt(4.5),12);
    for(const operation of [ndarx.sum,ndarx.mean,ndarx.min,ndarx.max,ndarx.prod,
      ndarx.nansum,ndarx.nanmean,ndarx.nanmin,ndarx.nanmax]) {
      expect(operation(matrix.T,{axis:-1,keepdims:true}).shape).toEqual([3,1]);
      expectNdarxError(()=>operation(matrix,{axis:1.5}));
    }
    expectNdarxError(()=>ndarx.std(ndarx.array([]),{ddof:1}));
    expectNdarxError(()=>ndarx.variance(ndarx.zeros([0,3]),{axis:0,ddof:1}));
    const cube=ndarx.arrayFromFlat(Array.from({length:24},(_,i)=>i),[24]).reshape([2,-1,4]);
    expect(cube.shape).toEqual([2,3,4]);
    expect(cube.reshape([4,6]).shape).toEqual([4,6]);
    expect(cube.reshape([24]).sharesMemory(cube)).toBe(true);
    expect(ndarx.fromFloat64Array(new Float64Array(),[0,3]).reshape([0,1,3]).shape).toEqual([0,1,3]);
    expectNdarxError(()=>matrix.reshape([-1,-1]));
    expectNdarxError(()=>matrix.reshape([1,1,2,3]));
    expectNdarxError(()=>matrix.T.reshape([6]));
  });

  it.each([
    ['add', ndarx.add, (a: number,b: number) => a+b],
    ['subtract', ndarx.subtract, (a: number,b: number) => a-b],
    ['multiply', ndarx.multiply, (a: number,b: number) => a*b],
    ['divide', ndarx.divide, (a: number,b: number) => a/b],
    ['power', ndarx.power, (a: number,b: number) => a**b],
    ['equal', ndarx.equal, (a: number,b: number) => Number(a===b)],
    ['notEqual', ndarx.notEqual, (a: number,b: number) => Number(a!==b)],
    ['less', ndarx.less, (a: number,b: number) => Number(a<b)],
    ['lessEqual', ndarx.lessEqual, (a: number,b: number) => Number(a<=b)],
    ['greater', ndarx.greater, (a: number,b: number) => Number(a>b)],
    ['greaterEqual', ndarx.greaterEqual, (a: number,b: number) => Number(a>=b)],
  ] as const)('broadcasts %s symmetrically without changing accepted equal-shape ranks', (_name, operation, reference) => {
    const vector = ndarx.array([10,20,30]);
    const values = [1,2,3,4,5,6];
    const matrix = ndarx.fromFloat64Array(Float64Array.from(values), [2,3]);
    const left = operation(vector,matrix);
    expect(left.shape).toEqual([2,3]);
    expect(Array.from(left.toF64Array())).toEqual(values.map((value,i) => reference([10,20,30][i%3],value)));
    expect(Array.from(operation(matrix,vector).toF64Array())).toEqual(values.map((value,i) => reference(value,[10,20,30][i%3])));
    const column = ndarx.arrayFromFlat([1,2,3],[3,1]);
    const row = ndarx.arrayFromFlat([4,3,2,1],[1,4]);
    expect(operation(column,row).shape).toEqual([3,4]);
    expect(Array.from(operation(column,row).toF64Array())).toEqual([1,2,3].flatMap(a => [4,3,2,1].map(b => reference(a,b))));
    const rank3 = operation(ndarx.arrayFromFlat(values,[2,1,3]), ndarx.arrayFromFlat([2,3,4,5],[1,4,1]));
    expect(rank3.shape).toEqual([2,4,3]);
    expect(Array.from(rank3.toF64Array())).toEqual(Array.from({length:24},(_,i) => reference(values[Math.floor(i/12)*3+i%3],[2,3,4,5][Math.floor(i/3)%4])));
    const scalar = ndarx.fromFloat64Array(new Float64Array([2]),[]);
    expect(Array.from(operation(scalar,matrix).toF64Array())).toEqual(values.map(value => reference(2,value)));
    expect(Array.from(operation(matrix,scalar).toF64Array())).toEqual(values.map(value => reference(value,2)));
    for (const shape of [[0,3],[2,0,3]]) {
      const result=operation(ndarx.fromFloat64Array(new Float64Array(),shape), ndarx.array([1,2,3]));
      expect(result.shape).toEqual(shape); expect(result.size).toBe(0);
    }
    const high = ndarx.fromFloat64Array(new Float64Array([2]),Array(64).fill(1));
    expect(operation(high,high).item(Array(64).fill(0))).toBe(reference(2,2));
    expectNdarxError(() => operation(matrix,ndarx.array([1,2])));
    expectNdarxError(() => operation(ndarx.zeros([0,3]),matrix));
    expectNdarxError(() => operation(ndarx.zeros([32769,1]),ndarx.zeros([1,32769])));
    expect(Array.from(ndarx.toTypedArray(matrix))).toEqual(values);
  });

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

  it('exports scalar, offset, transpose and broadcast values as independent transferable copies', () => {
    const owner = ndarx.fromFloat64Array(new Float64Array([1, 2, 3, 4, 5, 6]), [2, 3]);
    const cases = [
      { array: owner.T, expected: [1, 4, 2, 5, 3, 6] },
      { array: owner.getItem('1:,:').T, expected: [4, 5, 6] },
      { array: owner.getItem(':,::-1'), expected: [3, 2, 1, 6, 5, 4] },
      { array: ndarx.broadcastTo(ndarx.array([7, 8, 9]), [2, 3]), expected: [7, 8, 9, 7, 8, 9] },
      { array: ndarx.fromFloat64Array(new Float64Array([-0]), []), expected: [-0] },
      { array: ndarx.fromFloat64Array(new Float64Array(), [0, 3]), expected: [] },
    ];
    for (const { array, expected } of cases) {
      const output = ndarx.toTypedArray(array);
      expect(Array.from(output)).toEqual(expected);
      const transferred = structuredClone(output, { transfer: [output.buffer] });
      expect(output.byteLength).toBe(0);
      expect(Array.from(transferred)).toEqual(expected);
      if (transferred.length) transferred[0] = 999;
      expect(Array.from(ndarx.toTypedArray(array))).toEqual(expected);
    }
    expect(Array.from(ndarx.toTypedArray(owner))).toEqual([1, 2, 3, 4, 5, 6]);
  });

  for (const dtype of ['float32', 'float64'] as const) {
    it(`materializes supported ${dtype} views in logical C order`, () => {
      const data = Array.from({ length: 12 }, (_, i) => i);
      const x = dtype === 'float32'
        ? ndarx.fromFloat32Array(new Float32Array(data), [3, 4])
        : ndarx.fromFloat64Array(new Float64Array(data), [3, 4]);
      const cases = [
        [x.T, [4, 3], [1, 4], false, true, [0, 4, 8, 1, 5, 9, 2, 6, 10, 3, 7, 11]],
        [x.getItem('1:,:'), [2, 4], [4, 1], true, false, data.slice(4)],
        [x.getItem(':,::2'), [3, 2], [4, 2], false, false, [0, 2, 4, 6, 8, 10]],
        [x.getItem('::2,::-1'), [2, 4], [8, -1], false, false, [3, 2, 1, 0, 11, 10, 9, 8]],
        [ndarx.broadcastTo(x.getItem('1:2,:'), [3, 4]), [3, 4], [0, 1], false, false, [4, 5, 6, 7, 4, 5, 6, 7, 4, 5, 6, 7]],
        [x.getItem('1:1,::2'), [0, 2], [4, 2], true, true, []],
      ] as const;
      for (const [view, shape, strides, c, f, values] of cases) {
        expect(view.shape).toEqual(shape);
        expect(view.strides).toEqual(strides);
        expect([view.isView, view.isCContiguous, view.isFContiguous]).toEqual([true, c, f]);
        expect(view.sharesMemory(x)).toBe(true);
        const converted = ndarx.ascontiguousarray(view);
        expect(converted === view).toBe(c);
        const flat = view.flatten();
        for (const result of [view.copy(), flat, converted]) {
          expect(result.shape).toEqual(result === flat ? [values.length] : shape);
          expect(result.dtype).toBe(dtype);
          expect(result.nbytes).toBe(values.length * x.itemSize);
          expect(result.isCContiguous).toBe(true);
          expect(result.sharesMemory(x)).toBe(result === converted && c);
          expect(Array.from(ndarx.toTypedArray(result))).toEqual(values);
        }
        expect(view.strides).toEqual(strides);
        expect(Array.from(ndarx.toTypedArray(x))).toEqual(data);
      }
    });
  }

  it('materializes a stepped vector before C-only reshape', () => {
    const view = ndarx.arange(10).getItem('::2');
    expect(view.strides).toEqual([2]);
    expectNdarxError(() => view.reshape([5, 1]));
    for (const result of [view.copy(), view.flatten(), ndarx.ascontiguousarray(view)]) {
      expect(result.reshape([5, 1]).tolist()).toEqual([[0], [2], [4], [6], [8]]);
    }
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
