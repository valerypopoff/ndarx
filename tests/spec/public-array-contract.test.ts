import { describe, expect, it } from 'vitest';
import {
  NdArray,
  abs,
  add,
  arange,
  array,
  arrayFromFlat,
  asanyarray,
  asarray,
  ascontiguousarray,
  broadcastTo,
  concatenate,
  chunked,
  chunkedAsync,
  cumsum,
  default_rng,
  diag_indices,
  empty,
  expandDims,
  fft,
  flatten,
  full,
  histogram,
  eye,
  fromiter,
  fromfunction,
  linspace,
  insert,
  max,
  mean,
  meshgrid,
  negative,
  ones,
  pad,
  random,
  ravel,
  ravel_multi_index,
  reshape,
  resize,
  roll,
  rot90,
  sqrt,
  prod,
  nansum,
  nanmean,
  nanmin,
  nanmax,
  min,
  squeeze,
  sum,
  swapaxes,
  tier,
  transpose,
  unravel_index,
  vander,
  zeros,
} from '../../js/experimental.js';
import type { INdArray } from '../../js/ndarray.js';
import { NdArrayLite } from '../../js/ndarray-lite.js';
import {
  arrayFromFlat as stableArrayFromFlat,
  matmul as stableMatmul,
} from '../../js/index.js';

const forcedWasm = ['1', 'true'].includes(
  (process.env.NDARX_FORCE_WASM ?? '').trim().toLowerCase(),
);

function expectPublicBackendArray(value: INdArray): void {
  expect(value).toBeInstanceOf(NdArray);
  expect(value.constructor).toBe(NdArray);
  expect('__ndarx_NdArrayLite__' in value).toBe(false);
  expect('data' in value).toBe(false);
  expect('toNative' in value).toBe(false);
}

describe('public array contract', () => {
  it('routes the complete public suite through the selected facade tier', () => {
    if (forcedWasm) {
      expect(tier).toBe('wasm');
    } else {
      expect(tier).toBe('native');
    }
  });

  it('keeps the stable rank-3 matmul boundary independent of the broad backend surface', () => {
    const result = stableMatmul(
      stableArrayFromFlat(Array.from({ length: 6 }, (_, index) => index), [3, 1, 2]),
      stableArrayFromFlat(Array.from({ length: 18 }, (_, index) => index + 1), [3, 2, 3]),
    );
    expect(result.shape).toEqual([3, 1, 3]);
    expect(result.tolist()).toEqual([[[4, 5, 6]], [[44, 49, 54]], [[132, 141, 150]]]);
    expect(() => stableMatmul(
      stableArrayFromFlat([1, 2, 3, 4, 5, 6], [1, 2, 3]),
      stableArrayFromFlat(Array.from({ length: 24 }, (_, index) => index), [2, 3, 4]),
    )).toThrow(/equal batch dimensions/);
  });

  it('keeps factory identity stable across scalar, empty, threshold, and dtype cases', () => {
    const values = [
      array(42),
      empty([0]),
      zeros([65_535]),
      zeros([65_536]),
      zeros([65_537]),
      zeros([3], 'float32'),
      zeros([3], 'int32'),
      ones([3]),
      full([3], 7),
      arange(3),
      linspace(0, 1, 3),
    ];

    for (const value of values) expectPublicBackendArray(value);

  });

  it('materializes zero-length chunk callback results on the active backend', async () => {
    const input = zeros([0]);
    const makeLite = () => new NdArrayLite(new Float64Array(0), [0]);

    expectPublicBackendArray(chunked(input, 4, makeLite));
    expectPublicBackendArray(await chunkedAsync(input, 4, async () => makeLite()));
  });

  it('keeps operation, long-tail, random, and FFT results on the active backend', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const b = array([5, 6, 7, 8], [2, 2]);
    random.seed(123);
    const spectrum = fft(array([1, 0, 0, 0]));

    const values = [
      add(a, b),
      negative(a),
      abs(negative(a)),
      sqrt(a),
      a.copy(),
      a.astype('float64'),
      a.reshape([4]),
      a.flatten(),
      a.T,
      concatenate([a, b]),
      cumsum(a),
      sum(a, { axis: 0 }),
      random.rand(2, 2),
      spectrum.real,
      spectrum.imag,
    ];

    for (const value of values) expectPublicBackendArray(value);
    // wasm-bindgen's owned `NdArray[]` conversion must not consume callers.
    expect(a.item([0, 0])).toBe(1);
    expect(b.item([0, 0])).toBe(5);
  });

  it('promotes deep-imported Lite inputs at every public conversion and view boundary', () => {
    const lite = new NdArrayLite(new Float64Array([1, 2, 3, 4]), [2, 2]);
    const singletonLite = new NdArrayLite(new Float64Array([1, 2, 3, 4]), [1, 2, 2]);
    const rowLite = new NdArrayLite(new Float64Array([1, 2]), [1, 2]);

    const values = [
      asarray(lite),
      asanyarray(lite),
      ascontiguousarray(lite),
      reshape(lite, [4]),
      transpose(lite),
      flatten(lite),
      ravel(lite),
      squeeze(singletonLite, 0),
      expandDims(lite, 0),
      swapaxes(lite, 0, 1),
      broadcastTo(rowLite, [3, 2]),
    ];

    for (const value of values) expectPublicBackendArray(value);

    const reductions = [
      sum(lite, { axis: 0 }),
      mean(lite, { axis: 0 }),
      min(lite, { axis: 0 }),
      max(lite, { axis: 0 }),
      prod(lite, { axis: 0 }),
      nansum(lite, { axis: 0 }),
      nanmean(lite, { axis: 0 }),
      nanmin(lite, { axis: 0 }),
      nanmax(lite, { axis: 0 }),
    ];
    for (const value of reductions) expectPublicBackendArray(value);

    const shared = new SharedArrayBuffer(16);
    const sharedValues = new Float64Array(shared);
    sharedValues.set([5, 6]);
    const sharedLite = new NdArrayLite(sharedValues, [2]);
    const promotedShared = asarray(sharedLite);
    sharedValues.fill(99);
    expect(Array.from(promotedShared.toF64Array())).toEqual([5, 6]);
  });

  it('exposes immutable metadata and detached value snapshots', () => {
    const a = array([[1, 2], [3, 4]]);
    const originalShape = Array.from(a.shape);
    const originalStrides = Array.from(a.strides);

    expect(Object.isFrozen(a.shape)).toBe(true);
    expect(Object.isFrozen(a.strides)).toBe(true);
    expect(() => {
      (a.shape as number[])[0] = 99;
    }).toThrow();
    expect(() => {
      (a.strides as number[])[0] = 99;
    }).toThrow();
    expect(a.shape).toEqual(originalShape);
    expect(a.strides).toEqual(originalStrides);

    const snapshot = a.toF64Array();
    snapshot[0] = 999;
    expect(a.item([0, 0])).toBe(1);
  });

  it('keeps axis transforms shared and broadcasts shared plus read-only', () => {
    const base = arange(24).reshape([2, 3, 4]);
    const transformed = [
      base.transposeAxes([2, 0, 1]),
      base.swapAxes(0, 2),
      base.moveAxis(2, 0),
    ];

    for (const view of transformed) {
      expectPublicBackendArray(view);
      expect(view.sharesMemory(base)).toBe(true);
    }

    transformed[0].setItemScalar([0, 0, 0], 99);
    expect(base.item([0, 0, 0])).toBe(99);

    const source = array([[1, 2, 3]]);
    const broadcast = source.broadcastTo([4, 3]);
    expectPublicBackendArray(broadcast);
    expect(broadcast.sharesMemory(source)).toBe(true);
    expect(() => broadcast.setItemScalar([0, 0], 10)).toThrow(/writeable|read-only/i);
    expect(source.item([0, 0])).toBe(1);
  });

  it('copies last-axis index views by logical stride rather than physical adjacency', () => {
    const base = arange(6).reshape([2, 3]);
    const firstColumn = base.getItem('...,0');

    expect(Array.from(firstColumn.toF64Array())).toEqual([0, 3]);
    expect(Array.from(firstColumn.copy().toF64Array())).toEqual([0, 3]);
    expect(Array.from(firstColumn.flatten().toF64Array())).toEqual([0, 3]);
  });

  it('rejects positive and negative out-of-bounds reads and writes', () => {
    const a = array([1, 2, 3]);

    expect(() => a.item([3])).toThrow();
    expect(() => a.item([-4])).toThrow();
    expect(() => a.setItemScalar([3], 10)).toThrow();
    expect(() => a.setItemScalar([-4], 10)).toThrow();
    expect(Array.from(a.toF64Array())).toEqual([1, 2, 3]);
  });

  it('rejects fractional, unsafe, and cross-backend-out-of-range integer inputs', () => {
    const a = array([1, 2, 3, 4], [2, 2]);

    expect(() => zeros([0.5, 0])).toThrow(/integer/);
    expect(() => zeros([2 ** 31, 0])).toThrow(/range|limit/);
    expect(() => empty([Number.MAX_SAFE_INTEGER + 1, 0])).toThrow(/safe integer/);
    expect(() => a.item([0.5, 0])).toThrow(/integer/);
    expect(() => a.reshape([Number.NaN])).toThrow(/finite integer/);
    expect(() => a.sliceAxis(0.5, 0, 1, 1)).toThrow(/integer/);
    expect(() => a.indexAxis(0, 0.5)).toThrow(/integer/);
    expect(() => a.varAll(0.5)).toThrow(/integer/);
    expect(() => eye(2.5)).toThrow(/integer/);
    expect(() => random.randint(-2_147_483_649, 1, [0])).toThrow(/int32/);
    expect(() => default_rng(1).integers(0, 2_147_483_649, 0)).toThrow(/int32/);
    expect(() => ravel_multi_index([[0.5]], [2])).toThrow(/integer/);
    expect(() => unravel_index([0.5], [2])).toThrow(/integer/);
    expect(() => roll(a, 0.5)).toThrow(/integer/);
    expect(() => rot90(a, 0.5)).toThrow(/integer/);
    expect(() => pad(a, 0.5)).toThrow(/integer/);
    expect(() => pad(a, 2 ** 31)).toThrow(/integer/);
  });

  it('rejects hostile JS staging requests before allocation', () => {
    const firstF64ElementBeyondLimit = 1024 * 1024 * 1024 / 8 + 1;
    const one = array([1]);

    expect(() => vander(one, firstF64ElementBeyondLimit)).toThrow(/temporary per-array limit/);
    expect(() => diag_indices(firstF64ElementBeyondLimit)).toThrow(/temporary per-array limit/);
    expect(() => diag_indices(1, firstF64ElementBeyondLimit)).toThrow(/temporary per-array limit/);
    expect(() => diag_indices(0, 2 ** 32)).toThrow(/dimension/);
    expect(() => histogram(one, firstF64ElementBeyondLimit)).toThrow(/temporary per-array limit/);
    expect(() => default_rng(1).random(firstF64ElementBeyondLimit)).toThrow(/temporary per-array limit/);
    expect(() => resize(one, [firstF64ElementBeyondLimit])).toThrow(/temporary per-array limit/);
    expect(() => pad(one, firstF64ElementBeyondLimit)).toThrow(/temporary per-array limit/);
    expect(() => fromfunction(() => 1, [firstF64ElementBeyondLimit])).toThrow(/temporary per-array limit/);

    const hugeVectorView = broadcastTo(array([1], [1], 'bool'), [firstF64ElementBeyondLimit]);
    expect(() => meshgrid(hugeVectorView)).toThrow(/temporary per-array limit/);

    const hugeEmpty = empty([2_147_483_647, 0]);
    expect(() => insert(hugeEmpty, 0, 1, 1)).toThrow(/temporary per-array limit/);

    let pulls = 0;
    const values = {
      *[Symbol.iterator](): Generator<number> {
        pulls++;
        yield 1;
      },
    };
    expect(() => fromiter(values, undefined, firstF64ElementBeyondLimit)).toThrow(
      /temporary per-array limit/,
    );
    expect(pulls).toBe(0);
    expect(() => fromiter(values, undefined, Number.MAX_SAFE_INTEGER + 1)).toThrow(
      /non-negative integer/,
    );
    expect(fromiter(values, undefined, 0).shape).toEqual([0]);
    expect(pulls).toBe(0);

    const hugeFlat = new Array<number>(firstF64ElementBeyondLimit);
    expect(() => arrayFromFlat(hugeFlat, [firstF64ElementBeyondLimit])).toThrow(
      /temporary per-array limit/,
    );

    const nested = new Array<unknown>(65_536);
    nested[0] = new Array<unknown>(65_536);
    expect(() => array(nested)).toThrow(/temporary per-array limit/);
  });

  it('rejects hostile metadata vectors before copying them across the backend boundary', () => {
    const hugeMetadata = new Array<number>(0xffff_ffff);
    expect(() => zeros(hugeMetadata)).toThrow(/metadata length|rank/);

    const base = zeros([1]);
    expect(() => base.sumAxis(hugeMetadata)).toThrow(/metadata length/);

    const cyclic: unknown[] = [];
    cyclic.push(cyclic);
    expect(() => array(cyclic)).toThrow(/rank/);
    expect(() => asarray(cyclic)).toThrow(/rank/);

    let iterated = false;
    const customShape = [1];
    customShape[Symbol.iterator] = function* () {
      iterated = true;
      yield 2;
    };
    expect(zeros(customShape).shape).toEqual([1]);
    expect(iterated).toBe(false);

    const customData = [3];
    customData[Symbol.iterator] = function* () {
      iterated = true;
      yield 9;
    };
    expect(asarray(customData).item([0])).toBe(3);
    expect(iterated).toBe(false);
  });

  it('rejects coercible non-numbers in flat constructors', () => {
    expect(() => arrayFromFlat([1, '2'] as unknown as number[], [2])).toThrow(/flat number/);
    expect(() => arrayFromFlat([1, null] as unknown as number[], [2])).toThrow(/flat number/);
    expect(Array.from(arrayFromFlat([Number.NaN], [1]).toF64Array())[0]).toBeNaN();
  });

  it('rejects native-only metadata even when an array has no elements', () => {
    const hugeEmpty = empty([2_147_483_647, 0], 'bool');
    expect(() => concatenate([hugeEmpty, hugeEmpty], 0)).toThrow(/dimension|cross-backend|limit/);
    expect(() => hugeEmpty.tolist()).toThrow(/nested output|limit/);

    const base = zeros([2, 2]);
    expect(() => base.getItem('::2147483647')).toThrow(/stride|overflow|cross-backend/);
    expect(() => base.sliceAxis(0, undefined, undefined, -2_147_483_648)).toThrow(
      /stride|overflow|cross-backend/
    );
  });

  it('handles large histogram inputs without variadic min/max argument overflow', () => {
    const size = 200_000;
    const input = array(Array.from({ length: size }, (_, index) => index % 10), [size]);
    const { hist: counts } = histogram(input, 10);
    const total = Array.from(counts.toF64Array()).reduce((sum, count) => sum + count, 0);
    expect(total).toBe(size);
  });
});
