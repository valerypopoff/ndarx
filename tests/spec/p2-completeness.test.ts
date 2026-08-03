import { describe, it, expect } from 'vitest';
import { cStrides } from '../../js/p2-internal.js';
import * as setops from '../../js/p2-setops.js';
import {
  NdArray,
  array,
  arange,
  unique,
  uniqueWithIndices,
  quantile,
  percentile,
  histogram,
  cov,
  corrcoef,
  diagflat,
  tri,
  tile,
  repeat,
  ravel,
  squeeze,
  expandDims,
  swapaxes,
  moveaxis,
  permute_dims,
  rollaxis,
  matrix_transpose,
  broadcast_shapes,
  broadcast,
  flatiter,
  iterable,
  ndindex,
  ndenumerate,
  nditer,
  nested_iters,
  broadcastTo,
  broadcastArrays,
  flip,
  fliplr,
  flipud,
  rot90,
  roll,
  takeAlongAxis,
  putAlongAxis,
  append,
  delete as delete_,
  insert,
  resize,
  trim_zeros,
  pad,
  choose,
  place,
  put,
  putmask,
  fill_diagonal,
  mask_indices,
  dsplit,
  unstack,
  square,
  log2,
  log10,
  log1p,
  expm1,
  sin,
  cos,
  tan,
  arcsin,
  arccos,
  arctan,
  arctan2,
  sinh,
  cosh,
  tanh,
  isfinite,
  isnan,
  isinf,
  sign,
  signbit,
  mod,
  remainder,
  fmod,
  floor,
  ceil,
  round,
  maximum,
  minimum,
  fmax,
  fmin,
  heaviside,
  logicalAnd,
  logicalOr,
  logicalXor,
  logicalNot,
  isclose,
  allclose,
  any,
  all,
  countNonzero,
  ptp,
  nanargmin,
  nanargmax,
  isin,
  in1d,
  intersect1d,
  union1d,
  setdiff1d,
  setxor1d,
  bitwiseAnd,
  bitwiseOr,
  bitwiseXor,
  bitwiseInvert,
  leftShift,
  rightShift,
  partition,
  argpartition,
  lexsort,
  nanToNum,
  average,
  applyAlongAxis,
  vectorize,
  select,
  convolve,
  correlate,
  interp,
  block,
  copyto,
  irfft,
  irfftn,
  ifft2,
  fft,
  fft2,
  fftfreq,
  ihfft,
  rfft,
  rfftfreq,
  zeros,
  dstack,
  columnStack,
  rowStack,
  vsplit,
  hsplit,
  linalg,
  einsum,
  random,
} from '../../js/experimental.js';

function items(a: InstanceType<typeof NdArray>): number[] {
  return a.toF64Array() as unknown as number[];
}

describe('P2 completeness: sorting/statistics', () => {
  it('unique returns sorted unique values', () => {
    const a = array([3, 1, 2, 1, 3, 2], [6], 'int32');
    const u = unique(a);
    expect(items(u)).toEqual([1, 2, 3]);
  });

  it('uniqueWithIndices returns values/indices/inverse/counts', () => {
    const a = array([3, 1, 2, 1], [4], 'int32');
    const r = uniqueWithIndices(a);
    expect(items(r.values)).toEqual([1, 2, 3]);
    expect(items(r.indices)).toEqual([1, 2, 0]);
    expect(items(r.inverse)).toEqual([2, 0, 1, 0]);
    expect(items(r.counts)).toEqual([2, 1, 1]);
  });

  it('quantile/percentile full reductions', () => {
    const a = array([0, 1, 2, 3, 4], [5]);
    expect(quantile(a, 0.5)).toBe(2);
    expect(percentile(a, 25)).toBe(1);
  });

  it('quantile along axis', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const q = quantile(a, 0.5, 1) as InstanceType<typeof NdArray>;
    expect(q.shape).toEqual([2]);
    expect(items(q)).toEqual([2, 5]);
  });

  it('histogram returns counts and edges', () => {
    const a = array([0, 1, 2, 3, 4], [5]);
    const { hist, edges } = histogram(a, 4, [0, 4]);
    expect(items(hist)).toEqual([1, 1, 1, 2]);
    expect(items(edges)).toEqual([0, 1, 2, 3, 4]);

    const explicit = histogram(array([1], [1]), [0, 2]);
    expect(items(explicit.hist)).toEqual([1]);
    expect(items(explicit.edges)).toEqual([0, 2]);
    expect(() => histogram(a, [0, 2, 1])).toThrow(/increase monotonically/i);
  });

  it('cov and corrcoef produce square matrices', () => {
    const m = array([1, 2, 3, 4, 2, 4, 6, 8], [2, 4]);
    const c = cov(m);
    const r = corrcoef(m);
    expect(c.shape).toEqual([2, 2]);
    expect(r.shape).toEqual([2, 2]);
    expect(r.item([0, 0])).toBeCloseTo(1, 10);
    expect(r.item([1, 1])).toBeCloseTo(1, 10);
  });
});

describe('P2 internal shape guards', () => {
  it('rejects overflowing iteration shapes before entering the loop', () => {
    expect(() => Array.from(ndindex([0x7fff_ffff, 0x7fff_ffff]))).toThrow(/shape product overflow/i);
  });

  it('rejects overflowing C strides before flat-index arithmetic loses precision', () => {
    expect(() => cStrides([0x7fff_ffff, 0x7fff_ffff])).toThrow(/shape product overflow/i);
  });

  it('checks stride metadata length before allocating a stride vector', () => {
    expect(() => cStrides(new Array(65).fill(1))).toThrow(/metadata length 65 exceeds the limit/i);
  });
});

describe('P2 set-operation domain owner', () => {
  it('exposes the set-operation implementation through its domain module', () => {
    const a = array([1, 2, 3, 4], [2, 2], 'int32');
    const b = array([3, 4, 5], [3], 'int32');

    expect(isin).toBe(setops.isin);
    expect(in1d).toBe(setops.in1d);
    expect(intersect1d).toBe(setops.intersect1d);
    expect(union1d).toBe(setops.union1d);
    expect(setdiff1d).toBe(setops.setdiff1d);
    expect(setxor1d).toBe(setops.setxor1d);
    expect(Array.from(setops.isin(a, b).toF64Array())).toEqual([0, 0, 1, 1]);
    expect(Array.from(setops.in1d(a, b).toF64Array())).toEqual([0, 0, 1, 1]);
    expect(Array.from(setops.intersect1d(a, b).toF64Array())).toEqual([3, 4]);
    expect(Array.from(setops.union1d(a, b).toF64Array())).toEqual([1, 2, 3, 4, 5]);
    expect(Array.from(setops.setdiff1d(a, b).toF64Array())).toEqual([1, 2]);
    expect(Array.from(setops.setxor1d(a, b).toF64Array())).toEqual([1, 2, 5]);
    const transposed = a.transposeAxes!([1, 0]);
    expect(Array.from(setops.in1d(transposed, b).toF64Array())).toEqual([0, 1, 0, 1]);
  });

  it('preserves membership shape/dtype and SameValueZero edge semantics', () => {
    const values = array([Number.NaN, -0, 2], [3], 'float64');
    const tests = array([Number.NaN, 0], [2], 'float64');
    const result = setops.isin(values, tests);

    expect(result.shape).toEqual([3]);
    expect(String(result.dtype)).toBe('bool');
    expect(Array.from(result.toF64Array())).toEqual([1, 1, 0]);
    expect(setops.in1d(array([], [0], 'float64'), tests).shape).toEqual([0]);
  });
});

describe('Phase 1 convenience layer: array manipulation + indexing wrappers', () => {
  it('append supports axis and flattened mode', () => {
    const a = array([1, 2, 3, 4], [2, 2], 'int32');
    const b = append(a, array([5, 6], [1, 2], 'int32'), 0);
    expect(b.shape).toEqual([3, 2]);
    expect(items(b)).toEqual([1, 2, 3, 4, 5, 6]);

    const c = append(a, array([5, 6], [2], 'int32'));
    expect(c.shape).toEqual([6]);
    expect(items(c)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('delete removes scalar/list/slice indices', () => {
    const a = arange(0, 6, 1);
    expect(items(delete_(a, 2))).toEqual([0, 1, 3, 4, 5]);
    expect(items(delete_(a, [1, 4]))).toEqual([0, 2, 3, 5]);
    expect(items(delete_(a, { start: 1, stop: 6, step: 2 }))).toEqual([0, 2, 4]);
  });

  it('insert supports scalar values and multiple insertion points', () => {
    const a = arange(0, 4, 1);
    const b = insert(a, [1, 1, 4], 9);
    expect(items(b)).toEqual([0, 9, 9, 1, 2, 3, 9]);
  });

  it('insert with scalar obj inserts all provided values before the same index', () => {
    const a = arange(0, 3, 1);
    const b = insert(a, 1, array([9, 8], [2], 'int32'));
    expect(items(b)).toEqual([0, 9, 8, 1, 2]);
  });

  it('resize follows NumPy repeat semantics including empty source', () => {
    const a = array([1, 2, 3], [3], 'int32');
    const b = resize(a, [8]);
    expect(items(b)).toEqual([1, 2, 3, 1, 2, 3, 1, 2]);

    const e = resize(array([], [0], 'int32'), [3]);
    expect(items(e)).toEqual([0, 0, 0]);
  });

  it('trim_zeros supports front/back trimming variants', () => {
    const a = array([0, 0, 1, 2, 0], [5], 'int32');
    expect(items(trim_zeros(a, 'f'))).toEqual([1, 2, 0]);
    expect(items(trim_zeros(a, 'b'))).toEqual([0, 0, 1, 2]);
    expect(items(trim_zeros(a, 'fb'))).toEqual([1, 2]);
  });

  it('pad supports constant, edge, reflect modes and per-axis constants', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const c = pad(a, 1, 'constant', { constant_values: [[9, 8], [7, 6]] });
    expect(c.shape).toEqual([4, 4]);
    expect(c.item([0, 0])).toBe(7);
    expect(c.item([3, 3])).toBe(6);

    const e = pad(a, [1, 1], 'edge');
    expect(items(e).slice(0, 4)).toEqual([1, 1, 2, 2]);

    const r = pad(array([1, 2, 3], [3]), 2, 'reflect');
    expect(items(r)).toEqual([3, 2, 1, 2, 3, 2, 1]);
  });

  it('choose supports wrap/clip/raise modes', () => {
    const idx = array([0, 1, -1, 3], [4], 'int32');
    const choices = [array([10, 10, 10, 10], [4]), array([20, 20, 20, 20], [4]), array([30, 30, 30, 30], [4])];
    expect(items(choose(idx, choices, 'wrap'))).toEqual([10, 20, 30, 10]);
    expect(items(choose(idx, choices, 'clip'))).toEqual([10, 20, 10, 30]);
    expect(() => choose(idx, choices, 'raise')).toThrow();
  });

  it('place mutates entries selected by flat mask and cycles values', () => {
    const a = array([1, 2, 3, 4, 5], [5], 'int32');
    const m = array([1, 0, 1, 1, 0], [5], 'bool');
    place(a, m, array([9, 8], [2], 'int32'));
    expect(items(a)).toEqual([9, 2, 8, 9, 5]);
  });

  it('put supports wrap and clip index modes', () => {
    const a = array([0, 0, 0, 0], [4], 'int32');
    put(a, array([-1, 4, 1], [3], 'int32'), array([5, 6], [2], 'int32'), 'wrap');
    expect(items(a)).toEqual([6, 5, 0, 5]);

    const b = array([0, 0, 0], [3], 'int32');
    put(b, [10, -10], [7], 'clip');
    expect(items(b)).toEqual([7, 0, 7]);
  });

  it('putmask mutates where mask is true and cycles values', () => {
    const a = array([1, 2, 3, 4], [2, 2], 'int32');
    const m = array([1, 0, 1, 1], [2, 2], 'bool');
    putmask(a, m, array([9, 8], [2], 'int32'));
    expect(items(a)).toEqual([9, 2, 9, 8]);
  });

  it('fill_diagonal supports wrap and vector values', () => {
    const a = zeros([3, 2]);
    fill_diagonal(a, array([1, 2], [2]), true);
    expect(items(a)).toEqual([1, 0, 0, 2, 1, 0]);
  });

  it('mask_indices returns row/col tuples from mask function', () => {
    const [r, c] = mask_indices(3, (x, k = 0) => {
      void x;
      const out = zeros([3, 3]);
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          if (j - i >= k) out.setItemScalar([i, j], 1);
        }
      }
      return out;
    }, 1);
    expect(items(r)).toEqual([0, 0, 1]);
    expect(items(c)).toEqual([1, 2, 2]);
  });

  it('dsplit and unstack split arrays along depth and axis', () => {
    const a = arange(0, 24, 1).reshape([2, 3, 4]);
    const ds = dsplit(a, 2);
    expect(ds.length).toBe(2);
    expect(ds[0].shape).toEqual([2, 3, 2]);

    const us = unstack(a, 1);
    expect(us.length).toBe(3);
    expect(us[0].shape).toEqual([2, 4]);
    expect(items(us[0])).toEqual([0, 1, 2, 3, 12, 13, 14, 15]);
  });
});

describe('P2 completeness: ufunc + logic + reduction helpers', () => {
  it('advanced unary ufuncs map correctly', () => {
    const a = array([0, 1, 4], [3]);
    expect(items(square(a))).toEqual([0, 1, 16]);
    expect(items(log2(array([1, 2, 4], [3])))).toEqual([0, 1, 2]);
    expect(items(log10(array([1, 10, 100], [3])))).toEqual([0, 1, 2]);
    expect(items(log1p(array([0, 1, 3], [3])))).toEqual([0, Math.log(2), Math.log(4)]);
    expect(items(expm1(array([0, 1], [2])))[0]).toBeCloseTo(0, 12);
  });

  it('trig/hyperbolic families produce expected values', () => {
    const a = array([0], [1]);
    expect(items(sin(a))[0]).toBeCloseTo(0, 12);
    expect(items(cos(a))[0]).toBeCloseTo(1, 12);
    expect(items(tan(a))[0]).toBeCloseTo(0, 12);
    expect(items(arcsin(a))[0]).toBeCloseTo(0, 12);
    expect(items(arccos(array([1], [1])))[0]).toBeCloseTo(0, 12);
    expect(items(arctan(a))[0]).toBeCloseTo(0, 12);
    expect(items(arctan2(array([1], [1]), array([1], [1])))[0]).toBeCloseTo(Math.PI / 4, 12);
    expect(items(sinh(a))[0]).toBeCloseTo(0, 12);
    expect(items(cosh(a))[0]).toBeCloseTo(1, 12);
    expect(items(tanh(a))[0]).toBeCloseTo(0, 12);
  });

  it('finite/sign/remainder/rounding helpers work', () => {
    const a = array([Number.NaN, Number.POSITIVE_INFINITY, -2, -0], [4]);
    expect(items(isfinite(a))).toEqual([0, 0, 1, 1]);
    expect(items(isnan(a))).toEqual([1, 0, 0, 0]);
    expect(items(isinf(a))).toEqual([0, 1, 0, 0]);
    expect(items(sign(a))).toEqual([Number.NaN, 1, -1, -0]);
    expect(items(signbit(a))).toEqual([0, 0, 1, 1]);

    const x = array([-5, 5], [2]);
    const y = array([3, 3], [2]);
    expect(items(mod(x, y))).toEqual([1, 2]);
    expect(items(remainder(x, y))).toEqual([1, 2]);
    expect(items(fmod(x, y))).toEqual([-2, 2]);
    expect(items(floor(array([1.9, -1.1], [2])))).toEqual([1, -2]);
    expect(items(ceil(array([1.1, -1.9], [2])))).toEqual([2, -1]);
    expect(items(round(array([1.4, 1.5, -1.5], [3])))).toEqual([1, 2, -1]);
  });

  it('max/min/heaviside and logical helpers work', () => {
    const a = array([1, Number.NaN, 3], [3]);
    const b = array([2, 2, Number.NaN], [3]);
    expect(items(maximum(a, b))).toEqual([2, Number.NaN, Number.NaN]);
    expect(items(minimum(a, b))).toEqual([1, Number.NaN, Number.NaN]);
    expect(items(fmax(a, b))).toEqual([2, 2, 3]);
    expect(items(fmin(a, b))).toEqual([1, 2, 3]);
    expect(items(heaviside(array([-1, 0, 2], [3]), array([9, 8, 7], [3])))).toEqual([0, 8, 1]);

    const x = array([0, 1, 2], [3]);
    const y = array([0, 0, 3], [3]);
    expect(items(logicalAnd(x, y))).toEqual([0, 0, 1]);
    expect(items(logicalOr(x, y))).toEqual([0, 1, 1]);
    expect(items(logicalXor(x, y))).toEqual([0, 1, 0]);
    expect(items(logicalNot(x))).toEqual([1, 0, 0]);
    expect(items(isclose(array([1, 2], [2]), array([1 + 1e-9, 3], [2])))).toEqual([1, 0]);
    expect(allclose(array([1, 2], [2]), array([1 + 1e-9, 2], [2]))).toBe(true);
  });

  it('any/all/count_nonzero/ptp/nanargmin/nanargmax work', () => {
    const a = array([0, 1, 2], [3]);
    expect(any(a)).toBe(true);
    expect(all(a)).toBe(false);
    expect(countNonzero(a)).toBe(2);
    expect(ptp(a)).toBe(2);

    const b = array([Number.NaN, 3, 1, 2], [4]);
    expect(nanargmin(b)).toBe(2);
    expect(nanargmax(b)).toBe(1);
  });
});

describe('P2 completeness: array manipulation + advanced indexing', () => {
  it('Phase 2 foundations: broadcast_shapes/broadcast/flatiter/iterable', () => {
    expect(broadcast_shapes([3], [2, 1], [1, 3])).toEqual([2, 3]);
    expect(() => broadcast_shapes([2], [3])).toThrow(/cannot be broadcast together/i);

    const a = array([1, 2, 3], [3]);
    const b = array([10, 20], [2, 1]);
    const br = broadcast(a, b);
    expect(br.shape).toEqual([2, 3]);
    expect(br.nd).toBe(2);
    expect(br.numiter).toBe(2);
    expect(Array.from(br)).toEqual([
      [1, 10],
      [2, 10],
      [3, 10],
      [1, 20],
      [2, 20],
      [3, 20],
    ]);

    const fi = flatiter(arange(0, 6, 1).reshape([2, 3]));
    expect(fi.size).toBe(6);
    expect(fi.toArray()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(fi.next().value).toBe(0);
    expect(fi.index).toBe(1);
    expect(fi.coords).toEqual([0, 1]);

    const flatProp = (a.reshape([1, 3]) as InstanceType<typeof NdArray> & { flat: IterableIterator<number> }).flat;
    expect(Array.from(flatProp)).toEqual([1, 2, 3]);

    expect(iterable([1, 2, 3])).toBe(true);
    expect(iterable(fi)).toBe(true);
    expect(iterable(123)).toBe(false);
    expect(iterable(null)).toBe(false);
  });

  it('ravel returns 1-D view-compatible flattening', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const out = ravel(a);
    expect(out.shape).toEqual([4]);
    expect(items(out)).toEqual([1, 2, 3, 4]);
  });

  it('squeeze removes unit dimensions and supports explicit axis', () => {
    const a = array([1, 2, 3], [1, 3, 1]);
    const all = squeeze(a);
    expect(all.shape).toEqual([3]);
    expect(items(all)).toEqual([1, 2, 3]);

    const onlyLast = squeeze(a, 2);
    expect(onlyLast.shape).toEqual([1, 3]);
    expect(items(onlyLast)).toEqual([1, 2, 3]);
  });

  it('expandDims inserts axes at requested positions', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const b = expandDims(a, 0);
    expect(b.shape).toEqual([1, 2, 2]);
    const c = expandDims(a, [0, 3]);
    expect(c.shape).toEqual([1, 2, 2, 1]);
  });

  it('swapaxes and moveaxis reorder dimensions', () => {
    const a = array([1, 2, 3, 4, 5, 6], [1, 2, 3]);
    const s = swapaxes(a, 1, 2);
    expect(s.shape).toEqual([1, 3, 2]);
    expect(items(s)).toEqual([1, 4, 2, 5, 3, 6]);

    const m = moveaxis(a, 2, 0);
    expect(m.shape).toEqual([3, 1, 2]);
    expect(items(m)).toEqual([1, 4, 2, 5, 3, 6]);
  });

  it('axis reordering helpers preserve view semantics (no copy)', () => {
    const a = arange(24).reshape([2, 3, 4]);
    const t = permute_dims(a, [2, 0, 1]);
    const r = rollaxis(a, 2, 1);
    const mSrc = arange(12).reshape([3, 4]);
    const m = matrix_transpose(mSrc);

    expect(t.sharesMemory(a)).toBe(true);
    expect(r.sharesMemory(a)).toBe(true);
    expect(m.sharesMemory(mSrc)).toBe(true);
  });

  it('broadcastTo returns read-only view over shared storage', () => {
    const src = array([1, 2, 3], [1, 3]);
    const b = broadcastTo(src, [4, 3]);
    expect(b.sharesMemory(src)).toBe(true);
    expect(items(b)).toEqual([1, 2, 3, 1, 2, 3, 1, 2, 3, 1, 2, 3]);

    expect(() => b.setItemScalar([0, 0], 99)).toThrow(/writeable|writeable|read-only/i);
  });

  it('copyto writes into broadcast materialized destination when needed', () => {
    const dst = zeros([2, 3]);
    const src = array([5, 6, 7], [3]);
    copyto(dst, src);
    expect(items(dst)).toEqual([5, 6, 7, 5, 6, 7]);
  });

  it('moveaxis rejects duplicate source/destination axes', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    expect(() => moveaxis(a, [0, 0], [0, 1])).toThrow(/source axes must be unique/i);
    expect(() => moveaxis(a, [0, 1], [1, 1])).toThrow(/destination axes must be unique/i);
  });

  it('broadcastTo and broadcastArrays follow NumPy broadcasting rules', () => {
    const a = array([1, 2, 3], [3]);
    const b = broadcastTo(a, [2, 3]);
    expect(b.shape).toEqual([2, 3]);
    expect(items(b)).toEqual([1, 2, 3, 1, 2, 3]);

    const x = array([1, 2, 3], [3]);
    const y = array([10, 20], [2, 1]);
    const [bx, by] = broadcastArrays(x, y);
    expect(bx.shape).toEqual([2, 3]);
    expect(by.shape).toEqual([2, 3]);
    expect(items(bx)).toEqual([1, 2, 3, 1, 2, 3]);
    expect(items(by)).toEqual([10, 10, 10, 20, 20, 20]);
  });

  it('broadcastTo validates shape dimensions', () => {
    const a = array([1, 2, 3], [3]);
    expect(() => broadcastTo(a, [2, -1])).toThrow(/non-negative integers/i);
    expect(() => broadcastTo(a, [2.5 as unknown as number, 3])).toThrow(/non-negative integers/i);
  });

  it('flip variants and rot90 produce expected orientations', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    expect(items(flip(a))).toEqual([6, 5, 4, 3, 2, 1]);
    expect(items(fliplr(a))).toEqual([3, 2, 1, 6, 5, 4]);
    expect(items(flipud(a))).toEqual([4, 5, 6, 1, 2, 3]);

    const r1 = rot90(a, 1);
    expect(r1.shape).toEqual([3, 2]);
    expect(items(r1)).toEqual([3, 6, 2, 5, 1, 4]);
  });

  it('flip rejects duplicate axis entries', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    expect(() => flip(a, [0, 0])).toThrow(/axis entries must be unique/i);
  });

  it('roll supports flattened and axis-aware rolling', () => {
    const a = array([1, 2, 3, 4], [4]);
    expect(items(roll(a, 1))).toEqual([4, 1, 2, 3]);

    const b = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const rb = roll(b, 1, 1);
    expect(rb.shape).toEqual([2, 3]);
    expect(items(rb)).toEqual([3, 1, 2, 6, 4, 5]);
  });

  it('takeAlongAxis and putAlongAxis work for axis-based gather/scatter', () => {
    const a = array([10, 20, 30, 40, 50, 60], [2, 3]);
    const idx = array([2, 1, 0, 0, 2, 1], [2, 3], 'int32');
    const taken = takeAlongAxis(a, idx, 1);
    expect(taken.shape).toEqual([2, 3]);
    expect(items(taken)).toEqual([30, 20, 10, 40, 60, 50]);

    const out = array([0, 0, 0, 0, 0, 0], [2, 3]);
    putAlongAxis(out, idx, taken, 1);
    expect(items(out)).toEqual([10, 20, 30, 40, 50, 60]);
  });

  it('Phase 4 iterators: ndindex and ndenumerate expose NumPy-like tuples', () => {
    expect(Array.from(ndindex([2, 3]))).toEqual([
      [0, 0], [0, 1], [0, 2],
      [1, 0], [1, 1], [1, 2],
    ]);
    expect(Array.from(ndindex([]))).toEqual([[]]);
    expect(Array.from(ndindex([2, 0]))).toEqual([]);

    const a = array([10, 20, 30, 40], [2, 2]);
    expect(Array.from(ndenumerate(a))).toEqual([
      [[0, 0], 10],
      [[0, 1], 20],
      [[1, 0], 30],
      [[1, 1], 40],
    ]);

    const scalar = array([7], []);
    expect(Array.from(ndenumerate(scalar))).toEqual([
      [[], 7],
    ]);
  });

  it('Phase 4 iterators: nditer supports C/F order, readonly contract, and broadcast tuples', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const cIt = nditer(a, { order: 'C' });
    expect(Array.from(cIt)).toEqual([1, 2, 3, 4]);

    const fIt = nditer(a, { order: 'F' });
    expect(Array.from(fIt)).toEqual([1, 3, 2, 4]);

    const x = array([1, 2, 3], [3]);
    const y = array([10, 20], [2, 1]);
    const tupleIt = nditer([x, y]);
    expect(tupleIt.shape).toEqual([2, 3]);
    expect(tupleIt.numiter).toBe(2);
    expect(tupleIt.readonly).toBe(true);
    expect(Array.from(tupleIt)).toEqual([
      [1, 10], [2, 10], [3, 10],
      [1, 20], [2, 20], [3, 20],
    ]);

    const stepIt = nditer(array([5, 6], [2]));
    expect(stepIt.iternext()).toBe(true);
    expect(stepIt.value).toBe(5);
    expect(stepIt.index).toBe(1);
    stepIt.reset();
    expect(stepIt.value).toBeUndefined();
    expect(Array.from(stepIt)).toEqual([5, 6]);

    expect(() => nditer(a, { order: 'Z' as unknown as 'C' })).toThrow(/order must be 'C' or 'F'/i);
    expect(() => nditer(a, { readonly: false })).toThrow(/read-only iteration only/i);
  });

  it('Phase 4 iterators: nested_iters shim returns outer + per-operand iterators', () => {
    const a = array([1, 2, 3], [3]);
    const b = array([10, 20], [2, 1]);
    const ni = nested_iters([a, b], { order: 'F' });

    expect(ni.shape).toEqual([2, 3]);
    expect(ni.order).toBe('F');
    expect(ni.readonly).toBe(true);
    expect(Array.from(ni.outer)).toEqual([
      [1, 10], [1, 20], [2, 10], [2, 20], [3, 10], [3, 20],
    ]);
    expect(ni.iters).toHaveLength(2);
    expect(Array.from(ni.iters[0])).toEqual([1, 2, 3]);
    expect(Array.from(ni.iters[1])).toEqual([10, 20]);
  });
});

describe('P2 completeness: set routines', () => {
  it('isin / in1d check membership', () => {
    const a = array([1, 2, 3, 4, 5], [5]);
    const test = array([2, 4], [2]);
    expect(items(isin(a, test))).toEqual([0, 1, 0, 1, 0]);
    expect(items(in1d(a, test))).toEqual([0, 1, 0, 1, 0]);
  });

  it('intersect1d / union1d / setdiff1d / setxor1d', () => {
    const a = array([1, 2, 3, 4], [4]);
    const b = array([3, 4, 5, 6], [4]);
    expect(items(intersect1d(a, b))).toEqual([3, 4]);
    expect(items(union1d(a, b))).toEqual([1, 2, 3, 4, 5, 6]);
    expect(items(setdiff1d(a, b))).toEqual([1, 2]);
    expect(items(setxor1d(a, b))).toEqual([1, 2, 5, 6]);
  });
});

describe('P2 completeness: bitwise operations', () => {
  it('bitwise and/or/xor/invert/shift', () => {
    const a = array([0b1010, 0b1100], [2]);
    const b = array([0b1100, 0b0110], [2]);
    expect(items(bitwiseAnd(a, b))).toEqual([0b1000, 0b0100]);
    expect(items(bitwiseOr(a, b))).toEqual([0b1110, 0b1110]);
    expect(items(bitwiseXor(a, b))).toEqual([0b0110, 0b1010]);
    expect(items(bitwiseInvert(array([0], [1])))[0]).toBe(-1);
    expect(items(leftShift(array([1], [1]), array([3], [1])))).toEqual([8]);
    expect(items(rightShift(array([8], [1]), array([2], [1])))).toEqual([2]);
  });
});

describe('P2 completeness: sorting gaps', () => {
  it('partition places kth element correctly', () => {
    const a = array([3, 1, 4, 1, 5], [5]);
    const p = partition(a, 2);
    const pItems = items(p);
    // Element at index 2 should be same as sorted[2]
    const sorted = items(a).slice().sort((x, y) => x - y);
    expect(pItems[2]).toBe(sorted[2]);
    // Everything before kth <= kth element
    for (let i = 0; i < 2; i++) expect(pItems[i]).toBeLessThanOrEqual(pItems[2]);
    // Everything after kth >= kth element
    for (let i = 3; i < 5; i++) expect(pItems[i]).toBeGreaterThanOrEqual(pItems[2]);
  });

  it('partition flattens N-D input to 1-D output', () => {
    const a = array([3, 1, 4, 1], [2, 2]);
    const p = partition(a, 1);
    expect(p.shape).toEqual([4]);
  });

  it('argpartition returns valid indices', () => {
    const a = array([3, 1, 4, 1, 5], [5]);
    const ap = argpartition(a, 2);
    const apItems = items(ap);
    expect(apItems.length).toBe(5);
    // All indices should be present
    expect(apItems.slice().sort((x, y) => x - y)).toEqual([0, 1, 2, 3, 4]);
  });

  it('lexsort sorts by last key primary', () => {
    const keys = [
      array([1, 2, 1, 2], [4]),
      array([10, 10, 20, 20], [4]),
    ];
    const idx = lexsort(keys);
    const idxItems = items(idx);
    // Primary key is keys[1] (last), secondary is keys[0]
    // Expected sort: (10,1)=idx0, (10,2)=idx1, (20,1)=idx2, (20,2)=idx3
    expect(idxItems).toEqual([0, 1, 2, 3]);
  });
});

describe('P2 completeness: misc helpers', () => {
  it('nanToNum replaces NaN/inf correctly', () => {
    const a = array([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1], [4]);
    const r = nanToNum(a, 0, 999, -999);
    expect(items(r)).toEqual([0, 999, -999, 1]);
  });

  it('average with and without weights', () => {
    const a = array([1, 2, 3, 4], [4]);
    expect(average(a)).toBe(2.5);
    const w = array([1, 1, 1, 5], [4]);
    expect(average(a, w)).toBeCloseTo(3.25, 10);
  });

  it('applyAlongAxis applies function along axis', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const sums = applyAlongAxis(
      (slice) => {
        const d = items(slice);
        return d.reduce((s, v) => s + v, 0);
      },
      1,
      a,
    );
    expect(items(sums)).toEqual([6, 15]);
  });

  it('vectorize wraps scalar function for arrays', () => {
    const vfn = vectorize((x: number, y: number) => x + y * 2);
    const a = array([1, 2, 3], [3]);
    const b = array([10, 20, 30], [3]);
    expect(items(vfn(a, b))).toEqual([21, 42, 63]);
  });

  it('select picks from condlist/choicelist', () => {
    const x = array([0, 1, 2, 3, 4], [5]);
    const c1 = array([1, 0, 0, 0, 0], [5]);
    const c2 = array([0, 0, 0, 0, 1], [5]);
    const ch1 = array([10, 10, 10, 10, 10], [5]);
    const ch2 = array([20, 20, 20, 20, 20], [5]);
    const r = select([c1, c2], [ch1, ch2], -1);
    expect(items(r)).toEqual([10, -1, -1, -1, 20]);
  });

  it('convolve and correlate', () => {
    const a = array([1, 2, 3], [3]);
    const v = array([0, 1, 0.5], [3]);
    const full = convolve(a, v, 'full');
    expect(full.shape).toEqual([5]);
    expect(items(full)[2]).toBeCloseTo(2.5, 10);

    const valid = correlate(a, v, 'valid');
    expect(valid.shape).toEqual([1]);
  });

  it('interp performs linear interpolation', () => {
    const x = array([0.5, 1.5, 2.5], [3]);
    const xp = array([0, 1, 2, 3], [4]);
    const fp = array([0, 10, 20, 30], [4]);
    const r = interp(x, xp, fp);
    expect(items(r)).toEqual([5, 15, 25]);
  });

  it('block concatenates nested arrays', () => {
    const a = array([1, 2], [1, 2]);
    const b = array([3, 4], [1, 2]);
    const r = block([a, b]);
    expect(r.shape).toEqual([2, 2]);
    expect(items(r)).toEqual([1, 2, 3, 4]);
  });
});

describe('P2 completeness: linalg extensions', () => {
  it('trace computes matrix diagonal sum', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    expect(linalg.trace(a)).toBe(5);
    expect(linalg.trace(a, 1)).toBe(2);
  });

  it('outer computes outer product', () => {
    const a = array([1, 2, 3], [3]);
    const b = array([4, 5], [2]);
    const r = linalg.outer(a, b);
    expect(r.shape).toEqual([3, 2]);
    expect(items(r)).toEqual([4, 5, 8, 10, 12, 15]);
  });

  it('outer preserves promoted dtype', () => {
    const a = array([1, 2], [2], 'int32');
    const b = array([3, 4], [2], 'int32');
    const r = linalg.outer(a, b);
    expect(r.dtype).toBe('int32');
    expect(items(r)).toEqual([3, 4, 6, 8]);
  });

  it('cross computes 3D cross product', () => {
    const a = array([1, 0, 0], [3]);
    const b = array([0, 1, 0], [3]);
    const c = linalg.cross(a, b);
    expect(items(c)).toEqual([0, 0, 1]);
  });

  it('cross preserves promoted dtype', () => {
    const a = array([1, 0, 0], [3], 'int32');
    const b = array([0, 1, 0], [3], 'int32');
    const c = linalg.cross(a, b);
    expect(c.dtype).toBe('int32');
    expect(items(c)).toEqual([0, 0, 1]);
  });

  it('kron computes Kronecker product', () => {
    const a = array([1, 0, 0, 1], [2, 2]);
    const b = array([1, 2, 3, 4], [2, 2]);
    const r = linalg.kron(a, b);
    expect(r.shape).toEqual([4, 4]);
    expect(items(r)).toEqual([1, 2, 0, 0, 3, 4, 0, 0, 0, 0, 1, 2, 0, 0, 3, 4]);
  });

  it('kron preserves promoted dtype', () => {
    const a = array([1, 0, 0, 1], [2, 2], 'int32');
    const b = array([1, 2, 3, 4], [2, 2], 'int32');
    const r = linalg.kron(a, b);
    expect(r.dtype).toBe('int32');
    expect(items(r)).toEqual([1, 2, 0, 0, 3, 4, 0, 0, 0, 0, 1, 2, 0, 0, 3, 4]);
  });

  it('multiDot chains matrix multiplications', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const b = array([5, 6, 7, 8], [2, 2]);
    const r = linalg.multiDot([a, b]);
    expect(r.shape).toEqual([2, 2]);
    expect(items(r)).toEqual([19, 22, 43, 50]);
  });

  it('cond computes condition number', () => {
    const a = array([1, 0, 0, 1], [2, 2]);
    expect(linalg.cond(a)).toBeCloseTo(1, 10);
  });

  it('eigh/eigvals/eigvalsh work for symmetric matrix', () => {
    const a = array([2, 0, 0, 3], [2, 2]);
    const { values, vectors } = linalg.eigh(a);
    expect(values.shape).toEqual([2]);
    expect(vectors.shape).toEqual([2, 2]);

    const ev = linalg.eigvals(a);
    expect(ev.real.shape).toEqual([2]);
    expect(ev.imag.shape).toEqual([2]);

    const evh = linalg.eigvalsh(a);
    expect(evh.shape).toEqual([2]);
  });

  it('tensordot contracts specified axes', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const b = array([5, 6, 7, 8], [2, 2]);
    const r = linalg.tensordot(a, b, 1);
    expect(r.shape).toEqual([2, 2]);
    expect(items(r)).toEqual([19, 22, 43, 50]);
  });
});

describe('P2 completeness: random extensions', () => {
  it('random.permutation returns shuffled range or array', () => {
    random.seed(42);
    const p = random.permutation(5);
    expect(p.shape).toEqual([5]);
    const pItems = items(p).sort((a, b) => a - b);
    expect(pItems).toEqual([0, 1, 2, 3, 4]);
  });

  it('random.permutation permutes array along axis 0 and preserves dtype/shape', () => {
    random.seed(7);
    const a = array([1, 2, 3, 4, 5, 6], [3, 2], 'int32');
    const out = random.permutation(a);
    expect(out.shape).toEqual([3, 2]);
    expect(out.dtype).toBe('int32');

    const rows = [
      [out.item([0, 0]), out.item([0, 1])].join(','),
      [out.item([1, 0]), out.item([1, 1])].join(','),
      [out.item([2, 0]), out.item([2, 1])].join(','),
    ].sort();
    expect(rows).toEqual(['1,2', '3,4', '5,6']);
  });

  it('random.permutation validates numeric input', () => {
    expect(() => random.permutation(-1)).toThrow('x must be non-negative');
    expect(() => random.permutation(3.5)).toThrow('x must be a safe integer');
  });

  it('random.normal produces samples with correct shape', () => {
    random.seed(42);
    const n = random.normal(0, 1, [10]);
    expect(n.shape).toEqual([10]);
  });

  it('random.uniform produces samples in range', () => {
    random.seed(42);
    const u = random.uniform(2, 5, [100]);
    const vals = items(u);
    for (const v of vals) {
      expect(v).toBeGreaterThanOrEqual(2);
      expect(v).toBeLessThan(5);
    }
  });

  it('random.binomial/poisson/beta/gamma produce correct shapes', () => {
    random.seed(42);
    const bn = random.binomial(10, 0.5, [5]);
    expect(bn.shape).toEqual([5]);
    for (const v of items(bn)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(10);
    }

    const po = random.poisson(3, [5]);
    expect(po.shape).toEqual([5]);
    for (const v of items(po)) expect(v).toBeGreaterThanOrEqual(0);

    const be = random.beta(2, 5, [5]);
    expect(be.shape).toEqual([5]);
    for (const v of items(be)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }

    const ga = random.gamma(2, 1, [5]);
    expect(ga.shape).toEqual([5]);
    for (const v of items(ga)) expect(v).toBeGreaterThan(0);
  });

  it('random parameter validation rejects invalid distributions', () => {
    expect(() => random.randint(0.1, 3)).toThrow('low must be a safe integer');
    expect(() => random.normal(0, -1, [2])).toThrow('scale must be non-negative');
    expect(() => random.binomial(-1, 0.5, [2])).toThrow('n must be non-negative');
    expect(() => random.binomial(2, 1.1, [2])).toThrow('p must be in [0, 1]');
    expect(() => random.poisson(-1, [2])).toThrow('lam must be non-negative');
    expect(() => random.beta(0, 1, [2])).toThrow('a must be positive');
    expect(() => random.gamma(0, 1, [2])).toThrow('shape must be positive');
  });

  it('rejects hostile random output sizes before allocating JS or native storage', () => {
    const firstF64ElementBeyondLimit = 1024 * 1024 * 1024 / 8 + 1;
    const limit = /temporary per-array limit/;

    expect(() => random.rand(firstF64ElementBeyondLimit)).toThrow(limit);
    expect(() => random.randn(firstF64ElementBeyondLimit)).toThrow(limit);
    expect(() => random.randint(0, 10, [firstF64ElementBeyondLimit])).toThrow(limit);
    expect(() => random.exponential(1, [firstF64ElementBeyondLimit])).toThrow(limit);
    expect(() => random.standard_t(3, [firstF64ElementBeyondLimit])).toThrow(limit);
    expect(() => random.beta(2, 5, [firstF64ElementBeyondLimit])).toThrow(limit);
    expect(() => random.gamma(2, 1, [firstF64ElementBeyondLimit])).toThrow(limit);
    expect(() => random.rand(Number.MAX_SAFE_INTEGER + 1)).toThrow(/invalid shape dimension/);
  });
});

describe('P2 completeness: FFT extensions', () => {
  it('irfft inverts rfft', () => {
    const a = array([1, 2, 3, 4], [4]);
    const spectrum = rfft(a);
    const reconstructed = irfft(spectrum);
    const vals = items(reconstructed);
    expect(vals.length).toBe(4);
    for (let i = 0; i < 4; i++) {
      expect(vals[i]).toBeCloseTo([1, 2, 3, 4][i], 10);
    }
  });

  it('rejects hostile inverse-FFT and frequency sizes before JS staging allocation', () => {
    const maxF64Elements = 1024 * 1024 * 1024 / 8;
    const firstF64ElementBeyondLimit = maxF64Elements + 1;
    const spectrum = {
      real: array([1], [1]),
      imag: array([0], [1]),
    };
    const limit = /temporary per-array limit/;

    expect(() => irfft(spectrum, firstF64ElementBeyondLimit)).toThrow(limit);
    expect(() => irfftn(spectrum, [firstF64ElementBeyondLimit], [0])).toThrow(limit);
    expect(() => fftfreq(firstF64ElementBeyondLimit)).toThrow(limit);
    expect(() => rfftfreq(maxF64Elements * 2)).toThrow(limit);
    expect(() => ihfft(array([1], [1]), firstF64ElementBeyondLimit)).toThrow(limit);
    expect(() => irfft(spectrum, Number.MAX_SAFE_INTEGER + 1)).toThrow(/positive safe integer/);
  });

  it('ifft2 inverts fft2', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const spectrum = fft2(a);
    const inv = ifft2(spectrum);
    const realVals = items(inv.real);
    for (let i = 0; i < 4; i++) {
      expect(realVals[i]).toBeCloseTo([1, 2, 3, 4][i], 10);
    }
    const imagVals = items(inv.imag);
    for (const v of imagVals) {
      expect(Math.abs(v)).toBeLessThan(1e-10);
    }
  });
});

describe('P2 completeness: creation/reshape/concat', () => {
  it('diagflat builds diagonal matrix from flattened input', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const d = diagflat(a);
    expect(d.shape).toEqual([4, 4]);
    expect(d.item([0, 0])).toBe(1);
    expect(d.item([1, 1])).toBe(2);
    expect(d.item([2, 2])).toBe(3);
    expect(d.item([3, 3])).toBe(4);
  });

  it('tri creates lower-triangular ones matrix', () => {
    const t = tri(3, 4, 0);
    expect(t.shape).toEqual([3, 4]);
    expect(items(t)).toEqual([1, 0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 0]);
  });

  it('tile repeats array pattern', () => {
    const a = array([1, 2], [2]);
    const t = tile(a, 3);
    expect(t.shape).toEqual([6]);
    expect(items(t)).toEqual([1, 2, 1, 2, 1, 2]);
  });

  it('repeat works with axis and scalar repeats', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const r = repeat(a, 2, 1);
    expect(r.shape).toEqual([2, 4]);
    expect(items(r)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it('dstack/columnStack/rowStack/vsplit/hsplit', () => {
    const a = array([1, 2, 3], [3]);
    const b = array([4, 5, 6], [3]);

    const ds = dstack([a, b]);
    expect(ds.shape).toEqual([1, 3, 2]);

    const cs = columnStack([a, b]);
    expect(cs.shape).toEqual([3, 2]);
    expect(items(cs)).toEqual([1, 4, 2, 5, 3, 6]);

    const rs = rowStack([a, b]);
    expect(rs.shape).toEqual([2, 3]);

    const m = arange(0, 12, 1).reshape([3, 4]);
    const vs = vsplit(m, 3);
    expect(vs.length).toBe(3);
    expect(vs[0].shape).toEqual([1, 4]);
    const hs = hsplit(m, 2);
    expect(hs.length).toBe(2);
    expect(hs[0].shape).toEqual([3, 2]);
  });
});

describe('P2 completeness: linalg + einsum', () => {
  it('linalg.lu factors matrix', () => {
    const a = array([4, 3, 6, 3], [2, 2]);
    const { p, l, u } = linalg.lu(a);
    expect(p.shape).toEqual([2, 2]);
    expect(l.shape).toEqual([2, 2]);
    expect(u.shape).toEqual([2, 2]);
  });

  it('linalg.eig works for symmetric matrices', () => {
    const a = array([2, 0, 0, 3], [2, 2]);
    const { values, vectors } = linalg.eig(a);
    expect(values.shape).toEqual([2]);
    expect(vectors.shape).toEqual([2, 2]);
    const vals = items(values).sort((x, y) => x - y);
    expect(vals[0]).toBeCloseTo(2, 8);
    expect(vals[1]).toBeCloseTo(3, 8);
  });

  it('einsum matches common contractions', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const b = array([5, 6, 7, 8], [2, 2]);

    const mm = einsum('ij,jk->ik', a, b);
    expect(mm.shape).toEqual([2, 2]);
    expect(items(mm as InstanceType<typeof NdArray>)).toEqual([19, 22, 43, 50]);

    const tr = einsum('ii->', a);
    expect(tr.shape).toEqual([]);
    expect(tr.item([])).toBe(5);

    const rs = einsum('ij->i', a);
    expect(items(rs as InstanceType<typeof NdArray>)).toEqual([3, 7]);
  });
});

describe('P2 completeness: random + fancy indexing assignment', () => {
  it('random module provides deterministic seed and generation', () => {
    random.seed(12345);
    const a1 = random.rand(2, 2);
    random.seed(12345);
    const a2 = random.rand(2, 2);
    expect(items(a1)).toEqual(items(a2));

    const z = random.randn(2);
    expect(z.shape).toEqual([2]);

    const r = random.randint(0, 10, [3]);
    expect(r.shape).toEqual([3]);
    for (const v of items(r)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(10);
    }
  });

  it('random.choice and random.shuffle', () => {
    random.seed(1);
    const src = array([10, 20, 30, 40], [4]);
    const c = random.choice(src, 3);
    expect(c.shape).toEqual([3]);
    random.shuffle(src);
    expect(src.shape).toEqual([4]);
  });

  it('fancy getItem and setItem wrappers', () => {
    const a = array([10, 20, 30, 40, 50], [5]);
    const picked = a.getItem([0, 2, 4]);
    expect(items(picked)).toEqual([10, 30, 50]);

    a.setItem([0, 2, 4], [1, 2, 3]);
    expect(items(a)).toEqual([1, 20, 2, 40, 3]);

    const m = array([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
    const choose = m.getItem([[0, 1], [2, 0]]);
    expect(items(choose)).toEqual([3, 4]);
    m.setItem([[0, 1], [2, 0]], [99, 88]);
    expect(m.item([0, 2])).toBe(99);
    expect(m.item([1, 0])).toBe(88);

    m.setItem('0:2, 0:2', array([1, 0, 0, 1], [2, 2]));
    expect(items(m).slice(0, 6)).toEqual([1, 0, 99, 0, 1, 6]);
  });
});
