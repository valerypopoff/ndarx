import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import * as ndarx from '../../js/index.js';
import { dtypes as implementationDtypes } from '../../js/dtypes.js';
import { NdArray as BackendNdArray } from '../../js/loader.js';

const expectErrorCode = (
  operation: () => unknown,
  code: ndarx.NdarxErrorCode,
): ndarx.NdarxError => {
  let caught: unknown;
  try {
    operation();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ndarx.NdarxError);
  expect((caught as ndarx.NdarxError).code).toBe(code);
  return caught as ndarx.NdarxError;
};

const contract = JSON.parse(
  readFileSync(join(process.cwd(), 'docs', 'public-api-contract.json'), 'utf8'),
) as {
  runtimeExports: Array<{ name: string }>;
  supportedArrayMembers: Array<{ name: string; kind: 'method' | 'property' }>;
  forbiddenStableRuntimeMembers: string[];
};

describe('supported alpha package root', () => {
  function checkTypedImport<T extends Float32Array | Float64Array | Int32Array>(
    Storage: { new (buffer: ArrayBufferLike, offset: number, length: number): T; BYTES_PER_ELEMENT: number },
    from: (data: T, shape: number[]) => ndarx.SupportedNdArray,
  ) {
    const width = Storage.BYTES_PER_ELEMENT;
    for (const BufferType of [ArrayBuffer, SharedArrayBuffer]) {
      const source = new Storage(new BufferType(5 * width), width, 3);
      source.set([7, -1, 3]);
      for (const key of ['buffer', 'length', 'byteOffset', 'byteLength']) {
        Object.defineProperty(source, key, { get() { throw new Error(`read caller ${key}`); } });
      }
      const result = from(source, [3]);
      source.fill(0);
      expect(Array.from(ndarx.toTypedArray(result))).toEqual([7, -1, 3]);
      expectErrorCode(() => from(source, [2]), 'NDARX_E_VALUE');
    }
    const buffer = new ArrayBuffer(0);
    const empty = new Storage(buffer, 0, 0);
    expect(from(empty, [0]).size).toBe(0);
    structuredClone(buffer, { transfer: [buffer] });
    expectErrorCode(() => from(empty, [0]), 'NDARX_E_TYPE');
  }

  it('uses intrinsic typed input bounds and owns ordinary and shared subviews on both adapters', () => {
    checkTypedImport<Float64Array>(Float64Array, ndarx.fromFloat64Array);
    checkTypedImport<Float32Array>(Float32Array, ndarx.fromFloat32Array);
    checkTypedImport<Int32Array>(Int32Array, ndarx.fromInt32Array);
  });

  it('matches the machine-readable runtime export contract exactly', () => {
    expect(Object.keys(ndarx).sort()).toEqual(
      contract.runtimeExports.map((record) => record.name).sort(),
    );
  });

  it('exposes only the contracted object and prototype surface', () => {
    const array = ndarx.array([1, 2, 3]);
    const contracted = contract.supportedArrayMembers.map((member) => member.name).sort();
    expect(array).toBeInstanceOf(ndarx.NdArray);
    expect(Object.getPrototypeOf(array)).toBe(ndarx.NdArray.prototype);
    expect(Reflect.ownKeys(array).sort()).toEqual(contracted);
    expect(Reflect.ownKeys(Object.getPrototypeOf(array)).sort()).toEqual(contracted);
    expect(Object.getPrototypeOf(Object.getPrototypeOf(array))).toBeNull();

    for (const member of contract.forbiddenStableRuntimeMembers) {
      expect(member in array, member).toBe(false);
      expect((array as unknown as Record<string, unknown>)[member], member).toBeUndefined();
    }

    for (const member of ['setItemScalar', 'sliceAxis', 'sumAll', 'toF64View', 'toF64TypedArray']) {
      expect(member in array, member).toBe(false);
      expect((array as unknown as Record<string, unknown>)[member], member).toBeUndefined();
    }

    const reshaped = array.reshape([3, 1]);
    expect(reshaped).toBeInstanceOf(ndarx.NdArray);
    expect(Reflect.ownKeys(reshaped).sort()).toEqual(contracted);
    expect('bufferPtr' in reshaped).toBe(false);

    const shape = reshaped.shape;
    const strides = reshaped.strides;
    expect(Object.isFrozen(shape)).toBe(true);
    expect(Object.isFrozen(strides)).toBe(true);
    expect(reshaped.shape).toBe(shape);
    expect(reshaped.strides).toBe(strides);
  });

  it('exposes every contracted supported array member with the recorded kind', () => {
    const array = ndarx.array([[1, 2], [3, 4]]) as unknown as Record<string, unknown>;
    for (const member of contract.supportedArrayMembers) {
      expect(member.name in array, member.name).toBe(true);
      if (member.kind === 'method') {
        expect(typeof array[member.name], member.name).toBe('function');
      } else {
        expect(typeof array[member.name], member.name).not.toBe('function');
      }
    }
  });

  it('exposes only dtype labels with an alpha-supported role', () => {
    expect(Object.keys(ndarx.supportedDtypes).sort()).toEqual([
      'bool',
      'float32',
      'float64',
      'int32',
      'uint32',
      'uint8',
    ]);
    expect(ndarx.isSupportedDType('float64')).toBe(true);
    expect(ndarx.isSupportedDType('int64')).toBe(false);
    for (const inheritedName of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(ndarx.isSupportedDType(inheritedName)).toBe(false);
    }
    expect(Object.isFrozen(ndarx.supportedDtypes)).toBe(true);
    expect(ndarx.supportedDtypes.float64).not.toBe(implementationDtypes.float64);
  });

  it('requires concrete, numeric shape arrays without backend coercion', () => {
    const shapeLike = { 0: 2, length: 1 };
    const coercible = { valueOf: () => 2 };
    const vector = ndarx.array([1, 2]);

    for (const operation of [
      () => (ndarx.zeros as unknown as (shape: unknown) => unknown)(shapeLike),
      () => (ndarx.ones as unknown as (shape: unknown) => unknown)(new Uint8Array([2])),
      () => (vector.reshape as unknown as (shape: unknown) => unknown)([coercible]),
      () => (ndarx.broadcastTo as unknown as (
        array: ndarx.INdArray,
        shape: unknown,
      ) => unknown)(vector, [1, coercible]),
      () => (ndarx.arange as unknown as (...args: unknown[]) => unknown)(coercible, 5, 1),
      () => (ndarx.linspace as unknown as (...args: unknown[]) => unknown)('2', 4, 3),
      () => (ndarx.array as unknown as (...args: unknown[]) => unknown)([1], 'junk', 'float64'),
      () => (ndarx.array as unknown as (...args: unknown[]) => unknown)([1], {}),
      () => (ndarx.array as unknown as (...args: unknown[]) => unknown)(1, [1], 'float64'),
    ]) {
      expectErrorCode(operation, 'NDARX_E_TYPE');
    }
  });

  it('snapshots supported containers and options exactly once before dispatch', () => {
    let dataReads = 0;
    const data = [0];
    Object.defineProperty(data, 0, {
      configurable: true,
      enumerable: true,
      get: () => (++dataReads === 1 ? 7 : 'not numeric'),
    });
    expect((ndarx.array as unknown as (value: unknown) => ndarx.INdArray)(data).tolist())
      .toEqual([7]);
    expect(dataReads).toBe(1);

    let reshapeReads = 0;
    const reshapeShape = [0];
    Object.defineProperty(reshapeShape, 0, {
      enumerable: true,
      get: () => (++reshapeReads === 1 ? 2 : { valueOf: () => 2 }),
    });
    expect((ndarx.array([1, 2]).reshape as unknown as (
      shape: unknown,
    ) => ndarx.INdArray)(reshapeShape).shape).toEqual([2]);
    expect(reshapeReads).toBe(1);

    let dtypeReads = 0;
    const frombufferOptions = Object.defineProperty({}, 'dtype', {
      enumerable: true,
      get: () => (++dtypeReads === 1 ? 'float64' : 'uint8'),
    });
    const buffered = (ndarx.frombuffer as unknown as (
      buffer: Buffer,
      options: object,
    ) => ndarx.INdArray)(Buffer.alloc(8), frombufferOptions);
    expect(buffered.dtype).toBe('float64');
    expect(buffered.size).toBe(1);
    expect(dtypeReads).toBe(1);

    const matrix = ndarx.array([[1, 2], [3, 4]]);
    let axisReads = 0;
    const axisOptions = Object.defineProperty({}, 'axis', {
      enumerable: true,
      get: () => (++axisReads === 1 ? 0 : [0, 1]),
    });
    expect((ndarx.sum as unknown as (
      array: ndarx.INdArray,
      options: object,
    ) => ndarx.INdArray)(matrix, axisOptions).tolist()).toEqual([4, 6]);
    expect(axisReads).toBe(1);

    let indexReads = 0;
    const indices = [0];
    Object.defineProperty(indices, 0, {
      enumerable: true,
      get: () => (++indexReads === 1 ? 1 : 0.5),
    });
    expect((ndarx.take as unknown as (
      array: ndarx.INdArray,
      indices: number[],
      axis: number,
    ) => ndarx.INdArray)(matrix, indices, 0).tolist()).toEqual([[3, 4]]);
    expect(indexReads).toBe(1);

    const row = ndarx.array([[5, 6]]);
    let pairReads = 0;
    const pair = [row, row];
    Object.defineProperty(pair, 0, {
      enumerable: true,
      get: () => (++pairReads === 1 ? row : {}),
    });
    let joinAxisReads = 0;
    const joinOptions = Object.defineProperty({}, 'axis', {
      enumerable: true,
      get: () => (++joinAxisReads === 1 ? 0 : 9),
    });
    expect((ndarx.stack as unknown as (
      arrays: unknown[],
      options: object,
    ) => ndarx.INdArray)(pair, joinOptions).shape).toEqual([2, 1, 2]);
    expect(pairReads).toBe(1);
    expect(joinAxisReads).toBe(1);

    // Validate the list length before allocating a JavaScript staging array.
    // A Proxy keeps this a bounded regression test rather than an allocation
    // stress test while exercising the public runtime boundary.
    const oversizedList = new Proxy([], {
      get(target, property, receiver) {
        if (property === 'length') return Number.MAX_SAFE_INTEGER;
        return Reflect.get(target, property, receiver);
      },
    });
    expectErrorCode(
      () => (ndarx.concatenate as unknown as (arrays: unknown) => unknown)(oversizedList),
      'NDARX_E_VALUE',
    );

    let listLengthReads = 0;
    const unstableLengthList = new Proxy([row], {
      get(target, property, receiver) {
        if (property === 'length') {
          listLengthReads += 1;
          return listLengthReads === 1 ? 1 : Number.MAX_SAFE_INTEGER;
        }
        return Reflect.get(target, property, receiver);
      },
    });
    expect((ndarx.concatenate as unknown as (
      arrays: unknown,
    ) => ndarx.INdArray)(unstableLengthList).tolist()).toEqual([[5, 6]]);
    expect(listLengthReads).toBe(1);
  });

  it('uses receiver-sensitive shared methods and rejects forged backend prototypes', () => {
    const left = ndarx.array([1]);
    const right = ndarx.array([[2]]);
    const detachedCopy = left.copy;
    expect(detachedCopy.call(right).tolist()).toEqual([[2]]);
    expectErrorCode(() => (detachedCopy as unknown as () => unknown)(), 'NDARX_E_TYPE');

    const shapeGetter = Object.getOwnPropertyDescriptor(left, 'shape')?.get;
    expect(shapeGetter?.call(right)).toEqual([1, 1]);
    expectErrorCode(() => shapeGetter?.call({}), 'NDARX_E_TYPE');

    const forged = Object.create(BackendNdArray.prototype) as ndarx.INdArray;
    expectErrorCode(
      () => ndarx.ascontiguousarray(forged as ndarx.SupportedNdArray<'float64'>),
      'NDARX_E_TYPE',
    );
  });

  it('uses captured backend descriptors after raw prototype mutation', () => {
    const prototype = BackendNdArray.prototype as unknown as Record<string, unknown>;
    const copyDescriptor = Object.getOwnPropertyDescriptor(prototype, 'copy');
    const dtypeDescriptor = Object.getOwnPropertyDescriptor(prototype, 'dtype');
    expect(copyDescriptor).toBeDefined();
    expect(dtypeDescriptor).toBeDefined();

    try {
      Object.defineProperty(prototype, 'copy', {
        configurable: true,
        value: () => Object.create(prototype),
      });
      Object.defineProperty(prototype, 'dtype', {
        configurable: true,
        get: () => 'int32',
      });

      const array = ndarx.array([[1, 2]]);
      expect(array.dtype).toBe('float64');
      expect(array.copy().tolist()).toEqual([[1, 2]]);
      expect(ndarx.stack([array, array]).tolist()).toEqual([[[1, 2]], [[1, 2]]]);
    } finally {
      if (copyDescriptor !== undefined) {
        Object.defineProperty(prototype, 'copy', copyDescriptor);
      }
      if (dtypeDescriptor !== undefined) {
        Object.defineProperty(prototype, 'dtype', dtypeDescriptor);
      }
    }
  });

  it('normalizes hostile thrown values without leaking accessor failures', () => {
    const secondary = new Error('secondary accessor failure');
    const hostile = Object.create(ndarx.NdarxError.prototype) as object;
    Object.defineProperty(hostile, 'message', { value: 'primary failure' });
    Object.defineProperty(hostile, 'code', {
      get: () => {
        throw secondary;
      },
    });
    const data = [0];
    Object.defineProperty(data, 0, {
      get: () => {
        throw hostile;
      },
    });

    const error = expectErrorCode(
      () => (ndarx.array as unknown as (value: unknown) => unknown)(data),
      'NDARX_E_UNKNOWN',
    );
    expect(error).not.toBe(secondary);
    expect(error.message).not.toContain('secondary accessor failure');
  });

  it('assigns deterministic codes to supported edge-case failures', () => {
    const matrix = ndarx.array([[1, 2], [3, 4]]);
    const empty = ndarx.array([]);
    const failures: Array<[() => unknown, ndarx.NdarxErrorCode]> = [
      [() => matrix.getItem('::0'), 'NDARX_E_INDEX'],
      [() => matrix.getItem('0, 0, 0'), 'NDARX_E_INDEX'],
      [() => ndarx.dot(ndarx.array([1, 2]), ndarx.array([1, 2, 3])), 'NDARX_E_VALUE'],
      [() => ndarx.matmul(ndarx.array([[1, 2]]), ndarx.array([[1, 2]])), 'NDARX_E_VALUE'],
      [() => ndarx.frombuffer(Buffer.alloc(8), { dtype: 'float64', count: 2 }), 'NDARX_E_VALUE'],
      [() => ndarx.nanmin(empty), 'NDARX_E_VALUE'],
      [() => (ndarx.std as unknown as (
        array: ndarx.INdArray,
        options: { ddof: unknown },
      ) => unknown)(matrix, { ddof: '0' }), 'NDARX_E_TYPE'],
    ];
    for (const [operation, code] of failures) expectErrorCode(operation, code);

    const cyclic: unknown[] = [];
    cyclic.push(cyclic);
    expectErrorCode(
      () => (ndarx.array as unknown as (value: unknown) => unknown)(cyclic),
      'NDARX_E_VALUE',
    );
  });

  it('enforces operation-specific dtype roles at the supported facade', () => {
    const callArray = ndarx.array as unknown as (
      data: number[],
      shape: number[],
      dtype: string,
    ) => ndarx.INdArray;
    const callZeros = ndarx.zeros as unknown as (
      shape: number[],
      dtype: unknown,
    ) => ndarx.INdArray;

    for (const unsupported of [
      () => callArray([1], [1], 'int32'),
      () => callZeros([1], 'uint8'),
      () => ndarx.frombuffer(Buffer.alloc(4), { dtype: 'int32' as 'float64' }),
    ]) {
      let error: unknown;
      try {
        unsupported();
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(ndarx.NdarxError);
      expect((error as ndarx.NdarxError).code).toBe('NDARX_E_DTYPE');
    }

    const integers = ndarx.zeros([2], 'int32');
    expect(ndarx.toTypedArray(integers)).toBeInstanceOf(Int32Array);
    for (const unsupported of [
      () => ndarx.add(integers, integers),
      () => ndarx.sum(integers),
      () => integers.reshape([1, 2]),
      () => ndarx.toBuffer(integers),
    ]) {
      try {
        unsupported();
        throw new Error('expected supported facade to reject an unsupported dtype role');
      } catch (error) {
        expect(error).toBeInstanceOf(ndarx.NdarxError);
        expect((error as ndarx.NdarxError).code).toBe('NDARX_E_DTYPE');
      }
    }

    let bufferTypeError: unknown;
    try {
      (ndarx.frombuffer as unknown as (value: Uint8Array) => ndarx.INdArray)(
        new Uint8Array(8),
      );
    } catch (error) {
      bufferTypeError = error;
    }
    expect(bufferTypeError).toBeInstanceOf(ndarx.NdarxError);
    expect((bufferTypeError as ndarx.NdarxError).code).toBe('NDARX_E_TYPE');

    const hostileDtype = {
      [Symbol.toPrimitive]: () => {
        throw new Error('dtype coercion must not escape');
      },
    };
    expectErrorCode(() => callZeros([1], hostileDtype), 'NDARX_E_DTYPE');

    const castIntegers = ndarx.array([1]).astype('int32');
    expect(castIntegers.dtype).toBe('int32');
    expect(() => castIntegers.copy()).toThrow(ndarx.NdarxError);
    try {
      castIntegers.copy();
    } catch (error) {
      expect((error as ndarx.NdarxError).code).toBe('NDARX_E_DTYPE');
    }

    expect(() => (ndarx.array([1]).astype as (dtype: string) => unknown)('uint32'))
      .toThrow(ndarx.NdarxError);
  });

  it('reports sanitized immutable runtime diagnostics through both names', () => {
    const info = ndarx.showRuntime();
    expect(ndarx.show_runtime()).toEqual(info);
    expect(info.package.name).toBe('ndarx');
    expect(info.package.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(info.package.buildIdentity === null || /^[a-f0-9]{40}$/.test(info.package.buildIdentity))
      .toBe(true);
    expect(info.backend.tier).toBe(ndarx.tier);
    expect(info.backend.wasmFlavor).toBe(ndarx.wasmTierFlavor);
    expect(info.platform.target).toContain(process.arch);
    expect(info.platform.package).toBe(
      info.backend.tier === 'native' ? `ndarx-${info.platform.target}` : null,
    );
    expect(info.runtime.node).toBe(process.version);
    expect(JSON.stringify(info)).not.toContain(process.cwd());
    expect(Object.isFrozen(info)).toBe(true);
    expect(Object.isFrozen(info.backend)).toBe(true);
  });

  it('rejects option combinations outside the recorded alpha scope', () => {
    const array = ndarx.array([[1, 2], [3, 4]]);
    expect(ndarx.sum(array, { ddof: undefined })).toBe(10);
    expect(ndarx.std(array, { keepdims: undefined })).toBeCloseTo(Math.sqrt(1.25));
    const unsupported: Array<{
      call: () => unknown;
      code: ndarx.NdarxErrorCode;
    }> = [
      {
        call: () => (ndarx.sum as unknown as (
          value: ndarx.INdArray,
          options: { axis: number[] },
        ) => unknown)(array, { axis: [0, 1] }),
        code: 'NDARX_E_AXIS',
      },
      {
        call: () => (ndarx.std as unknown as (
          value: ndarx.INdArray,
          options: { ddof: number },
        ) => unknown)(array, { ddof: 2 }),
        code: 'NDARX_E_VALUE',
      },
      {
        call: () => (ndarx.sum as unknown as (
          value: ndarx.INdArray,
          options: { ddof: number },
        ) => unknown)(array, { ddof: 0 }),
        code: 'NDARX_E_VALUE',
      },
      {
        call: () => (ndarx.variance as unknown as (
          value: ndarx.INdArray,
          options: { keepdims: boolean },
        ) => unknown)(array, { keepdims: false }),
        code: 'NDARX_E_VALUE',
      },
      {
        call: () => (ndarx.add as unknown as (
          left: ndarx.INdArray,
          right: ndarx.INdArray,
          options: { dtype: string },
        ) => unknown)(array, array, { dtype: 'float32' }),
        code: 'NDARX_E_TYPE',
      },
      {
        call: () => (ndarx.sum as unknown as (
          value: ndarx.INdArray,
          options: { keepdims: boolean },
        ) => unknown)(array, { keepdims: true }),
        code: 'NDARX_E_VALUE',
      },
      {
        call: () => (ndarx.min as unknown as (
          value: ndarx.INdArray,
          options: { axis: number; keepdims: boolean },
        ) => unknown)(array, { axis: 0, keepdims: 'true' } as unknown as { axis: number; keepdims: boolean }),
        code: 'NDARX_E_TYPE',
      },
    ];

    for (const example of unsupported) {
      let error: unknown;
      try {
        example.call();
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(ndarx.NdarxError);
      expect((error as ndarx.NdarxError).code).toBe(example.code);
    }
  });

  it('normalizes free-function and supported method errors', () => {
    let constructionError: unknown;
    try {
      ndarx.array([[1], [2, 3]]);
    } catch (error) {
      constructionError = error;
    }
    expect(constructionError).toBeInstanceOf(ndarx.NdarxError);
    expect((constructionError as ndarx.NdarxError).code).toBe('NDARX_E_VALUE');

    const array = ndarx.array([1, 2, 3]);
    let reshapeError: unknown;
    try {
      array.reshape([2, 2]);
    } catch (error) {
      reshapeError = error;
    }
    expect(reshapeError).toBeInstanceOf(ndarx.NdarxError);
    expect((reshapeError as ndarx.NdarxError).code).toBe('NDARX_E_RESHAPE');

    let allocationError: unknown;
    try {
      ndarx.zeros([2 ** 31]);
    } catch (error) {
      allocationError = error;
    }
    expect(allocationError).toBeInstanceOf(ndarx.NdarxError);
    expect((allocationError as ndarx.NdarxError).code).toBe('NDARX_E_VALUE');

    for (const wrongTypedInput of [
      () => (ndarx.fromFloat64Array as unknown as (
        data: Int32Array,
        shape: number[],
      ) => unknown)(new Int32Array([1]), [1]),
      () => (ndarx.fromInt32Array as unknown as (
        data: Float64Array,
        shape: number[],
      ) => unknown)(new Float64Array([1]), [1]),
    ]) {
      try {
        wrongTypedInput();
        throw new Error('expected a typed-array class mismatch');
      } catch (error) {
        expect(error).toBeInstanceOf(ndarx.NdarxError);
        expect((error as ndarx.NdarxError).code).toBe('NDARX_E_TYPE');
      }
    }

    const fake = {
      dtype: 'float64',
      shape: [1],
      strides: [1],
      isCContiguous: true,
    } as unknown as ndarx.INdArray;
    for (const call of [
      () => ndarx.add(fake, array),
      () => ndarx.sum(fake),
      () => array.sharesMemory(fake),
    ]) {
      try {
        call();
        throw new Error('expected a forged array object to be rejected');
      } catch (error) {
        expect(error).toBeInstanceOf(ndarx.NdarxError);
        expect((error as ndarx.NdarxError).code).toBe('NDARX_E_TYPE');
      }
    }
  });

  it('keeps scalar and axis reduction results distinct at runtime', () => {
    const array = ndarx.array([[1, 2], [3, 4]]);
    expect(ndarx.sum(array)).toBe(10);
    expect(ndarx.sum(array, { axis: 0 }).tolist()).toEqual([4, 6]);
    expect(ndarx.sum(array, { axis: 0, keepdims: true }).tolist()).toEqual([[4, 6]]);
    expect(ndarx.std(array, { ddof: 0 })).toBeCloseTo(Math.sqrt(1.25));
    expect(ndarx.std(array, { axis: 1 }).shape).toEqual([2]);
    expect(ndarx.argmin(array)).toBe(0);
    expect(ndarx.argmax(array)).toBe(3);
  });

  it('makes rank-zero array return-kind deviations explicit', () => {
    const left = ndarx.array([1, 2, 3]);
    const right = ndarx.array([4, 5, 6]);
    for (const result of [
      left.getItem(0),
      ndarx.dot(left, right),
      ndarx.matmul(left, right),
    ]) {
      expect(result).toBeInstanceOf(ndarx.NdArray);
      expect(result.shape).toEqual([]);
      expect(result.item([])).toBeTypeOf('number');
    }
  });

  it('supports the documented equal-batch rank-3 matmul family without widening batch broadcasting', () => {
    const batchOneLeft = ndarx.arrayFromFlat([1, 2, 3, 4, 5, 6], [1, 2, 3]);
    const batchOneRight = ndarx.arrayFromFlat(
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      [1, 3, 4],
    );
    const batchOneProduct = ndarx.matmul(batchOneLeft, batchOneRight);
    expect(batchOneProduct.shape).toEqual([1, 2, 4]);
    expect(batchOneProduct.tolist()).toEqual([[[38, 44, 50, 56], [83, 98, 113, 128]]]);
    expect(batchOneLeft.tolist()).toEqual([[[1, 2, 3], [4, 5, 6]]]);
    expect(batchOneRight.tolist()).toEqual([[[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12]]]);

    const batchThreeProduct = ndarx.matmul(
      ndarx.arrayFromFlat(Array.from({ length: 6 }, (_, index) => index), [3, 1, 2]),
      ndarx.arrayFromFlat(Array.from({ length: 18 }, (_, index) => index + 1), [3, 2, 3]),
    );
    expect(batchThreeProduct.shape).toEqual([3, 1, 3]);
    expect(batchThreeProduct.tolist()).toEqual([[[4, 5, 6]], [[44, 49, 54]], [[132, 141, 150]]]);

    const emptyBatch = ndarx.matmul(
      ndarx.arrayFromFlat([], [0, 2, 3]),
      ndarx.arrayFromFlat([], [0, 3, 4]),
    );
    expect(emptyBatch.shape).toEqual([0, 2, 4]);
    expect(emptyBatch.toF64Array()).toEqual([]);

    const emptyContract = ndarx.matmul(
      ndarx.arrayFromFlat([], [2, 3, 0]),
      ndarx.arrayFromFlat([], [2, 0, 4]),
    );
    expect(emptyContract.shape).toEqual([2, 3, 4]);
    expect(Array.from(emptyContract.toF64Array())).toEqual(new Array(24).fill(0));

    const mismatchedBatch = expectErrorCode(
      () => ndarx.matmul(
        ndarx.zeros([1, 2, 3]),
        ndarx.zeros([2, 3, 4]),
      ),
      'NDARX_E_VALUE',
    );
    expect(mismatchedBatch.message).toContain('equal batch dimensions');
    expectErrorCode(
      () => ndarx.matmul(
        ndarx.zeros([2, 2, 3]),
        ndarx.zeros([2, 4, 2]),
      ),
      'NDARX_E_VALUE',
    );
    expectErrorCode(
      () => ndarx.matmul(
        ndarx.zeros([2, 3]),
        ndarx.zeros([1, 3, 4]),
      ),
      'NDARX_E_VALUE',
    );
    expectErrorCode(
      () => ndarx.matmul(batchOneLeft.T, batchOneRight),
      'NDARX_E_VALUE',
    );
    expectErrorCode(
      () => ndarx.matmul(
        ndarx.zeros([1, 2, 3], 'int32') as unknown as ndarx.INdArray,
        batchOneRight,
      ),
      'NDARX_E_DTYPE',
    );
  });

  it('multiplies dense rank-2 transpose views without widening vector/batch layouts', () => {
    const owner = ndarx.array([[1,2],[3,4],[5,6]]);
    const gram = ndarx.matmul(owner.T, owner);
    expect(gram.tolist()).toEqual([[35,44],[44,56]]);
    expect(gram.sharesMemory(owner)).toBe(false);
    expect(owner.tolist()).toEqual([[1,2],[3,4],[5,6]]);
    const left = ndarx.array([[1,3,5],[2,4,6]]).T;
    const right = ndarx.array([[2,6],[3,7],[4,8],[5,9]]).T;
    expect(ndarx.matmul(left,right).tolist()).toEqual([[14,17,20,23],[30,37,44,51],[46,57,68,79]]);
    expectErrorCode(() => ndarx.matmul(owner.getItem('::-1,:'), owner.T), 'NDARX_E_VALUE');
    expectErrorCode(() => ndarx.dot(owner.T, owner), 'NDARX_E_VALUE');
  });

  it('contracts TypedArray and Buffer import/export paths', () => {
    const typedInput = new Float64Array([1.25, 2.5]);
    const array = ndarx.fromFloat64Array(typedInput, [2]);
    const typedOutput = ndarx.toTypedArray(array);
    expect(typedOutput).toBeInstanceOf(Float64Array);
    expect(Array.from(typedOutput)).toEqual([1.25, 2.5]);

    const buffer = ndarx.toBuffer(array);
    const roundtrip = ndarx.frombuffer(buffer, { dtype: 'float64' });
    expect(roundtrip.tolist()).toEqual([1.25, 2.5]);
  });

  it('rejects layouts, ranks, joins, and argument forms outside manifest scope', () => {
    const matrix = ndarx.array([[1, 2], [3, 4]]);
    const row = ndarx.array([[5, 6]]);
    expect(ndarx.sum(matrix.T)).toBe(10);
    const failures: Array<{ call: () => unknown; code: ndarx.NdarxErrorCode }> = [
      { call: () => (ndarx.sum as unknown as (...args: unknown[]) => unknown)(matrix, { axis: 0, keepdims: null }), code: 'NDARX_E_TYPE' },
      { call: () => (ndarx.mean as unknown as (...args: unknown[]) => unknown)(matrix, { axis: 0, keepdims: 'true' }), code: 'NDARX_E_TYPE' },
      { call: () => (ndarx.argmin as unknown as (...args: unknown[]) => unknown)(matrix, { axis: 0 }), code: 'NDARX_E_TYPE' },
      { call: () => (ndarx.arange as unknown as (...args: unknown[]) => unknown)(0, 3, 0.5, 'int32'), code: 'NDARX_E_VALUE' },
      { call: () => (ndarx.arange as unknown as (...args: unknown[]) => unknown)(-2, 2, 1, 'uint32'), code: 'NDARX_E_VALUE' },
      { call: () => (ndarx.full as unknown as (...args: unknown[]) => unknown)([1], '1'), code: 'NDARX_E_TYPE' },
      { call: () => ndarx.full([1], Number.NaN, 'int32'), code: 'NDARX_E_VALUE' },
      { call: () => ndarx.full([1], Number.POSITIVE_INFINITY, 'int32'), code: 'NDARX_E_VALUE' },
      { call: () => ndarx.full([1], 2_147_483_648, 'int32'), code: 'NDARX_E_VALUE' },
      { call: () => ndarx.full([1], 2, 'bool'), code: 'NDARX_E_VALUE' },
      { call: () => ndarx.array([Number.NaN]).astype('int32'), code: 'NDARX_E_VALUE' },
      { call: () => ndarx.array([Number.POSITIVE_INFINITY]).astype('int32'), code: 'NDARX_E_VALUE' },
      { call: () => ndarx.array([2_147_483_648]).astype('int32'), code: 'NDARX_E_VALUE' },
      { call: () => ndarx.array([1.5]).astype('int32'), code: 'NDARX_E_VALUE' },
      { call: () => (matrix.copy as unknown as (order: string) => unknown)('F'), code: 'NDARX_E_TYPE' },
      { call: () => (matrix.getItem as unknown as (index: unknown) => unknown)({}), code: 'NDARX_E_TYPE' },
      { call: () => (matrix.item as unknown as (indices: unknown) => unknown)(null), code: 'NDARX_E_TYPE' },
      { call: () => (matrix.item as unknown as (indices: unknown) => unknown)(['0', 0]), code: 'NDARX_E_INDEX' },
      { call: () => matrix.item([0]), code: 'NDARX_E_INDEX' },
      { call: () => matrix.item([0.5, 0]), code: 'NDARX_E_INDEX' },
      { call: () => matrix.getItem('newaxis'), code: 'NDARX_E_INDEX' },
      { call: () => (ndarx.take as unknown as (a: ndarx.INdArray, i: number[]) => unknown)(matrix, [0]), code: 'NDARX_E_TYPE' },
      { call: () => ndarx.take(matrix, [0.5], 0), code: 'NDARX_E_INDEX' },
      { call: () => (ndarx.concatenate as unknown as (a: ndarx.INdArray[]) => unknown)([]), code: 'NDARX_E_VALUE' },
      { call: () => (ndarx.concatenate as unknown as (
        a: ndarx.INdArray[],
        o: { axis: number },
      ) => unknown)([matrix, matrix], { axis: 2 }), code: 'NDARX_E_AXIS' },
      { call: () => (ndarx.concatenate as unknown as (...args: unknown[]) => unknown)([matrix, matrix], { axis: null }), code: 'NDARX_E_AXIS' },
      { call: () => ndarx.hstack([matrix, ndarx.array([5, 6])]), code: 'NDARX_E_VALUE' },
      { call: () => (ndarx.array as unknown as (value: number[][][]) => unknown)([[[1]]]), code: 'NDARX_E_VALUE' },
      { call: () => (ndarx.linspace as unknown as (a: number, b: number) => unknown)(0, 1), code: 'NDARX_E_TYPE' },
      { call: () => (ndarx.zeros as unknown as (...args: unknown[]) => unknown)([1], 'float64', 'extra'), code: 'NDARX_E_TYPE' },
      { call: () => (ndarx.add as unknown as (...args: unknown[]) => unknown)(matrix, matrix, undefined), code: 'NDARX_E_TYPE' },
      { call: () => (ndarx.sum as unknown as (...args: unknown[]) => unknown)(matrix, {}, 'extra'), code: 'NDARX_E_TYPE' },
      { call: () => (ndarx.dot as unknown as (...args: unknown[]) => unknown)(matrix, matrix, 'extra'), code: 'NDARX_E_TYPE' },
      { call: () => (ndarx.fromFloat64Array as unknown as (...args: unknown[]) => unknown)(new Float64Array([1]), [1], 'extra'), code: 'NDARX_E_TYPE' },
      { call: () => (ndarx.frombuffer as unknown as (...args: unknown[]) => unknown)(Buffer.alloc(8), { count: null }), code: 'NDARX_E_TYPE' },
      { call: () => (ndarx.frombuffer as unknown as (...args: unknown[]) => unknown)(Buffer.alloc(8), { offset: null }), code: 'NDARX_E_TYPE' },
      { call: () => ndarx.frombuffer(Buffer.alloc(8), { count: -2 }), code: 'NDARX_E_VALUE' },
      { call: () => ndarx.frombuffer(Buffer.alloc(8), { offset: 0.5 }), code: 'NDARX_E_VALUE' },
    ];

    for (const failure of failures) {
      try {
        failure.call();
        throw new Error('expected alpha scope rejection');
      } catch (error) {
        expect(error).toBeInstanceOf(ndarx.NdarxError);
        expect((error as ndarx.NdarxError).code).toBe(failure.code);
      }
    }
  });

  it('supports scalar arithmetic on either side and strided Float64 arithmetic', () => {
    const vector = ndarx.array([1, 2, 3]);
    const transposed = ndarx.array([[1, 2], [3, 4]]).T;

    expect(ndarx.add(vector, 2).tolist()).toEqual([3, 4, 5]);
    expect(ndarx.subtract(10, vector).tolist()).toEqual([9, 8, 7]);
    expect(ndarx.multiply(2, vector).tolist()).toEqual([2, 4, 6]);
    expect(ndarx.divide(12, vector).tolist()).toEqual([12, 6, 4]);
    expect(ndarx.power(2, vector).tolist()).toEqual([2, 4, 8]);
    expect(ndarx.power(vector, 2).tolist()).toEqual([1, 4, 9]);
    expect(ndarx.add(transposed, transposed).tolist()).toEqual([[2, 6], [4, 8]]);
    expect(ndarx.negative(transposed).tolist()).toEqual([[-1, -3], [-2, -4]]);
    expectErrorCode(
      () => (ndarx.add as unknown as (left: number, right: number) => unknown)(1, 2),
      'NDARX_E_TYPE',
    );
  });

  it('joins n-ary Float64 inputs across documented ranks and layouts', () => {
    const first = ndarx.array([1, 2]);
    const second = ndarx.array([3, 4]);
    const third = ndarx.array([5, 6]);
    const matrix = ndarx.array([[1, 2], [3, 4]]);
    const transposed = matrix.T;
    const scalarOne = ndarx.arrayFromFlat([1], []);
    const scalarTwo = ndarx.arrayFromFlat([2], []);
    const cube = ndarx.arrayFromFlat([1, 2, 3, 4], [1, 2, 2]);

    expect(ndarx.concatenate([first, second, third], { axis: -1 }).tolist())
      .toEqual([1, 2, 3, 4, 5, 6]);
    expect(ndarx.concatenate([cube, cube, cube], { axis: -3 }).shape).toEqual([3, 2, 2]);
    expect(ndarx.stack([first, second, third], { axis: -1 }).tolist())
      .toEqual([[1, 3, 5], [2, 4, 6]]);
    expect(ndarx.stack([scalarOne, scalarTwo]).tolist()).toEqual([1, 2]);
    expect(ndarx.stack([transposed, transposed, transposed], { axis: 1 }).tolist())
      .toEqual([[[1, 3], [1, 3], [1, 3]], [[2, 4], [2, 4], [2, 4]]]);
    expect(ndarx.vstack([first, second, third]).tolist())
      .toEqual([[1, 2], [3, 4], [5, 6]]);
    expect(ndarx.vstack([scalarOne, scalarTwo]).tolist()).toEqual([[1], [2]]);
    expect(ndarx.hstack([first, second, third]).tolist()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(ndarx.hstack([scalarOne, scalarTwo]).tolist()).toEqual([1, 2]);
    expect(ndarx.concatenate([transposed, transposed, transposed], { axis: 1 }).tolist())
      .toEqual([[1, 3, 1, 3, 1, 3], [2, 4, 2, 4, 2, 4]]);
    expect(ndarx.vstack([transposed, transposed]).tolist())
      .toEqual([[1, 3], [2, 4], [1, 3], [2, 4]]);
    expect(ndarx.hstack([transposed, transposed]).tolist())
      .toEqual([[1, 3, 1, 3], [2, 4, 2, 4]]);
  });
});
