import { describe, it, expect } from 'vitest';
import {
  NdArray,
  array,
  arange,
  zeros,
  // P0
  outer,
  tensordot,
  kron,
  cross,
  broadcast_shapes,
  append,
  delete as delete_,
  insert,
  resize,
  dsplit,
  unstack,
  // P1
  pad,
  choose,
  place,
  put,
  putmask,
  fill_diagonal,
  trim_zeros,
  real,
  imag,
  conj,
  // P2
  logaddexp,
  logaddexp2,
  frexp,
  ldexp,
  nextafter,
  spacing,
  gcd,
  lcm,
  floor_divide,
  divmod,
  modf,
  ndindex,
  ndenumerate,
  iterable,
  // P3
  nditer,
  nested_iters,
  i0,
  setbufsize,
  getbufsize,
  show_runtime,
} from '../../js/experimental.js';

function items(a: InstanceType<typeof NdArray>): number[] {
  return a.toF64Array() as unknown as number[];
}

describe('Prioritization matrix completion regression', () => {
  it('P0: linalg exports and behavior smoke', () => {
    expect(items(outer(array([1, 2], [2]), array([3, 4], [2])))).toEqual([3, 4, 6, 8]);
    expect(items(tensordot(array([1, 2, 3, 4], [2, 2]), array([5, 6, 7, 8], [2, 2]), 1))).toEqual([19, 22, 43, 50]);
    expect(items(kron(array([1, 0, 0, 1], [2, 2]), array([1, 2, 3, 4], [2, 2])))).toEqual([1, 2, 0, 0, 3, 4, 0, 0, 0, 0, 1, 2, 0, 0, 3, 4]);
    expect(items(cross(array([1, 0, 0], [3]), array([0, 1, 0], [3])))).toEqual([0, 0, 1]);
  });

  it('P0: broadcast_shapes + append/delete/insert/resize + dsplit/unstack', () => {
    expect(broadcast_shapes([3], [2, 1], [1, 3])).toEqual([2, 3]);

    const base = array([1, 2, 3, 4], [2, 2], 'int32');
    expect(items(append(base, array([5, 6], [2], 'int32')))).toEqual([1, 2, 3, 4, 5, 6]);
    expect(items(delete_(arange(0, 6, 1), [1, 4]))).toEqual([0, 2, 3, 5]);
    expect(items(insert(arange(0, 4, 1), [1, 1, 4], 9))).toEqual([0, 9, 9, 1, 2, 3, 9]);
    expect(items(resize(array([1, 2, 3], [3], 'int32'), [8]))).toEqual([1, 2, 3, 1, 2, 3, 1, 2]);

    const cube = arange(0, 24, 1).reshape([2, 3, 4]);
    const ds = dsplit(cube, 2);
    expect(ds).toHaveLength(2);
    expect(ds[0].shape).toEqual([2, 3, 2]);

    const us = unstack(cube, 1);
    expect(us).toHaveLength(3);
    expect(us[0].shape).toEqual([2, 4]);
  });

  it('P1: pad, indexing mutators, trim_zeros, and real/imag/conj smoke', () => {
    const p = pad(array([1, 2, 3], [3]), 1, 'edge');
    expect(items(p)).toEqual([1, 1, 2, 3, 3]);

    const idx = array([0, 1, -1, 3], [4], 'int32');
    const choices = [array([10, 10, 10, 10], [4]), array([20, 20, 20, 20], [4]), array([30, 30, 30, 30], [4])];
    expect(items(choose(idx, choices, 'clip'))).toEqual([10, 20, 10, 30]);

    const a = array([1, 2, 3, 4], [2, 2], 'int32');
    const m = array([1, 0, 1, 1], [2, 2], 'bool');
    place(a, m, array([9, 8], [2], 'int32'));
    expect(items(a)).toEqual([9, 2, 8, 9]);

    const b = array([0, 0, 0], [3], 'int32');
    put(b, [10, -10], [7], 'clip');
    expect(items(b)).toEqual([7, 0, 7]);

    const c = array([1, 2, 3, 4], [2, 2], 'int32');
    putmask(c, m, array([5], [1], 'int32'));
    expect(items(c)).toEqual([5, 2, 5, 5]);

    const d = zeros([3, 2]);
    fill_diagonal(d, array([1, 2], [2]), true);
    expect(items(d)).toEqual([1, 0, 0, 2, 1, 0]);

    expect(items(trim_zeros(array([0, 0, 1, 2, 0], [5], 'int32'), 'fb'))).toEqual([1, 2]);
    expect(items(real(array([1, 2], [2])))).toEqual([1, 2]);
    expect(items(imag(array([1, 2], [2])))).toEqual([0, 0]);
    expect(items(conj(array([1, -2], [2])))).toEqual([1, -2]);
  });

  it('P2: ufunc long-tail + iteration helper smoke', () => {
    expect(items(logaddexp(array([0], [1]), array([0], [1])))[0]).toBeCloseTo(Math.log(2), 12);
    expect(items(logaddexp2(array([10], [1]), array([10], [1])))[0]).toBeCloseTo(11, 12);

    const [m, e] = frexp(array([8], [1]));
    expect(items(m)).toEqual([0.5]);
    expect(items(e)).toEqual([4]);
    expect(items(ldexp(m, e))).toEqual([8]);

    expect(items(nextafter(array([1], [1]), array([2], [1])))[0]).toBeGreaterThan(1);
    expect(items(spacing(array([1], [1])))[0]).toBeGreaterThan(0);
    expect(items(gcd(array([12], [1]), array([18], [1])))).toEqual([6]);
    expect(items(lcm(array([6], [1]), array([8], [1])))).toEqual([24]);
    expect(items(floor_divide(array([-7], [1]), array([3], [1])))).toEqual([-3]);

    const [q, r] = divmod(array([7], [1]), array([3], [1]));
    expect(items(q)).toEqual([2]);
    expect(items(r)).toEqual([1]);

    const [frac, integ] = modf(array([-3.5], [1]));
    expect(items(frac)).toEqual([-0.5]);
    expect(items(integ)).toEqual([-3]);

    expect(Array.from(ndindex([2, 2]))).toEqual([[0, 0], [0, 1], [1, 0], [1, 1]]);
    expect(Array.from(ndenumerate(array([10, 20], [2])))).toEqual([[[0], 10], [[1], 20]]);
    expect(iterable([1, 2, 3])).toBe(true);
    expect(iterable(123)).toBe(false);
  });

  it('P3: nditer/nested_iters + i0/bufsize/show_runtime smoke', () => {
    expect(Array.from(nditer(array([1, 2, 3], [3])))).toEqual([1, 2, 3]);

    const ni = nested_iters([array([1, 2, 3], [3]), array([10, 20], [2, 1])], { order: 'F' });
    expect(ni.shape).toEqual([2, 3]);
    expect(Array.from(ni.outer)).toEqual([
      [1, 10], [1, 20], [2, 10], [2, 20], [3, 10], [3, 20],
    ]);

    expect(items(i0(array([0, 1], [2])))[0]).toBeCloseTo(1, 12);

    const original = getbufsize();
    try {
      const prev = setbufsize(4096);
      expect(prev).toBe(original);
      expect(getbufsize()).toBe(4096);
    } finally {
      setbufsize(original);
    }

    const runtime = show_runtime();
    expect(['native', 'wasm']).toContain(runtime.backend.tier);
    expect(runtime.runtime.engine).toBe('node');
    expect(runtime.runtime.node).toBe(process.version);
  });
});
