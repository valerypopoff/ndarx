import { describe, expect, it } from 'vitest';
import { existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  NdArray,
  array,
  arange,
  asarray,
  asanyarray,
  asarray_chkfinite,
  ascontiguousarray,
  asfortranarray,
  require,
  atleast_1d,
  atleast_2d,
  atleast_3d,
  logspace,
  geomspace,
  indices,
  ix_,
  ogrid,
  mgrid,
  vander,
  transpose,
  rollaxis,
  permute_dims,
  matrix_transpose,
  unique,
  searchsorted,
  take,
  nonzero,
  argwhere,
  flatnonzero,
  extract,
  compress,
  ravel_multi_index,
  unravel_index,
  diag_indices,
  diag_indices_from,
  tril_indices,
  tril_indices_from,
  triu_indices,
  triu_indices_from,
  default_rng,
  savez_compressed,
  loadz,
} from '../../js/experimental.js';

function vals(a: InstanceType<typeof NdArray>): number[] {
  return Array.from(a.toF64Array());
}

describe('P0 4.1 creation parity', () => {
  it('asarray/asanyarray/ascontiguousarray/asfortranarray/require wrappers', () => {
    const base = asarray([[1, 2], [3, 4]]);
    expect(vals(asanyarray(base))).toEqual([1, 2, 3, 4]);
    expect(vals(ascontiguousarray(base.T))).toEqual([1, 3, 2, 4]);
    expect(vals(asfortranarray(base))).toEqual([1, 2, 3, 4]);
    expect(vals(require(base, { requirements: ['C'] }))).toEqual([1, 2, 3, 4]);
  });

  it('asarray_chkfinite rejects NaN and infinities', () => {
    const finite = asarray_chkfinite([[1, 2], [3, 4]]);
    expect(vals(finite)).toEqual([1, 2, 3, 4]);

    expect(() => asarray_chkfinite([1, Number.NaN, 3])).toThrow(/infs or NaNs/i);
    expect(() => asarray_chkfinite([1, Number.POSITIVE_INFINITY, 3])).toThrow(/infs or NaNs/i);
  });

  it('atleast_* helpers', () => {
    expect((atleast_1d(3) as InstanceType<typeof NdArray>).shape).toEqual([1]);
    expect((atleast_2d([1, 2, 3]) as InstanceType<typeof NdArray>).shape).toEqual([1, 3]);
    expect((atleast_3d(array([1, 2], [2])) as InstanceType<typeof NdArray>).shape).toEqual([1, 2, 1]);
  });

  it('logspace/geomspace', () => {
    expect(vals(logspace(0, 3, 4))).toEqual([1, 10, 100, 1000]);
    expect(vals(geomspace(1, 1000, 4))).toEqual([1, 10, 100, 1000]);
  });

  it('indices/ix_/ogrid/mgrid/vander', () => {
    const idx = indices([2, 3]) as InstanceType<typeof NdArray>;
    expect(idx.shape).toEqual([2, 2, 3]);

    const [ix0, ix1] = ix_([0, 2], [1, 3, 5]);
    expect(ix0.shape).toEqual([2, 1]);
    expect(ix1.shape).toEqual([1, 3]);

    const [og0, og1] = ogrid('0:2:1', '0:3:1');
    expect(og0.shape).toEqual([2, 1]);
    expect(og1.shape).toEqual([1, 3]);

    const [mg0, mg1] = mgrid('0:2:1', '0:3:1');
    expect(mg0.shape).toEqual([2, 3]);
    expect(mg1.shape).toEqual([2, 3]);

    const v = vander(array([1, 2, 3], [3]), 3);
    expect(vals(v)).toEqual([1, 1, 1, 4, 2, 1, 9, 3, 1]);
  });
});

describe('P0 4.1 array manipulation parity', () => {
  it('transpose axes, rollaxis, permute_dims, matrix_transpose', () => {
    const a = arange(0, 24, 1).reshape([2, 3, 4]);
    expect(transpose(a, [1, 0, 2]).shape).toEqual([3, 2, 4]);
    expect(rollaxis(a, 2, 0).shape).toEqual([4, 2, 3]);
    expect(permute_dims(a, [2, 1, 0]).shape).toEqual([4, 3, 2]);
    expect(matrix_transpose(a).shape).toEqual([2, 4, 3]);
  });
});

describe('P0 4.1 sorting/random/indexing parity', () => {
  it('unique supports options and axis', () => {
    const u = unique(array([3, 1, 2, 1], [4]), { return_index: true, return_inverse: true, return_counts: true }) as {
      values: InstanceType<typeof NdArray>;
      indices: InstanceType<typeof NdArray>;
      inverse: InstanceType<typeof NdArray>;
      counts: InstanceType<typeof NdArray>;
    };
    expect(vals(u.values)).toEqual([1, 2, 3]);
    expect(vals(u.indices)).toEqual([1, 2, 0]);
    expect(vals(u.inverse)).toEqual([2, 0, 1, 0]);
    expect(vals(u.counts)).toEqual([2, 1, 1]);

    const ax = unique(array([[1, 2], [1, 2], [3, 4]]), { axis: 0 }) as InstanceType<typeof NdArray>;
    expect(ax.shape).toEqual([2, 2]);
    expect(vals(ax)).toEqual([1, 2, 3, 4]);
  });

  it('searchsorted supports sorter', () => {
    const a = array([30, 10, 20], [3]);
    const v = array([15, 25], [2]);
    const out = searchsorted(a, v, 'left', [1, 2, 0]);
    expect(vals(out)).toEqual([1, 2]);
  });

  it('Generator.choice axis/shuffle and integers dtype/endpoint', () => {
    const rng = default_rng(123);
    const ints = rng.integers(0, 2, 100, { endpoint: true, dtype: 'int32' });
    const iv = vals(ints);
    expect(iv.every((v) => Number.isInteger(v) && v >= 0 && v <= 2)).toBe(true);

    const picked = rng.choice(array([[1, 2], [3, 4], [5, 6]]), 2, false, undefined, 0, true);
    expect(picked.shape).toEqual([2, 2]);
  });

  it('Generator.choice uses weighted sampling without replacement', () => {
    const rng = default_rng(123);
    const picked = rng.choice(array([10, 20, 30, 40]), 3, false, [0.7, 0.2, 0.1, 0]);
    expect(vals(picked).sort((a, b) => a - b)).toEqual([10, 20, 30]);
  });
});

describe('P0 4.1 indexing helpers', () => {
  it('take/nonzero/argwhere/flatnonzero/extract/compress', () => {
    const a = array([[0, 2, 0], [3, 0, 4]]);
    expect(vals(take(a, [2, 0], 1))).toEqual([0, 0, 4, 3]);
    expect(nonzero(a).length).toBe(2);
    expect(vals(argwhere(a))).toEqual([0, 1, 1, 0, 1, 2]);
    expect(vals(flatnonzero(a))).toEqual([1, 3, 5]);
    expect(vals(extract(array([1, 0, 1, 0, 1, 0], [6]), a))).toEqual([0, 0, 0]);
    expect(vals(compress([1, 0], a, 0))).toEqual([0, 2, 0]);
  });

  it('ravel_multi_index/unravel_index and diagonal/triangle index helpers', () => {
    expect(vals(ravel_multi_index([[0, 1, 1], [0, 1, 2]], [2, 3]))).toEqual([0, 4, 5]);
    expect(vals(ravel_multi_index([[2, -1], [1, 5]], [3, 4], 'wrap', 'F'))).toEqual([5, 5]);
    expect(vals(ravel_multi_index([[-1, 99], [1, 2]], [3, 4], 'clip'))).toEqual([1, 10]);
    const unr = unravel_index([0, 4, 5], [2, 3]);
    expect(vals(unr[0])).toEqual([0, 1, 1]);
    expect(vals(unr[1])).toEqual([0, 1, 2]);
    const unrF = unravel_index([0, 5, 11], [3, 4], 'F');
    expect(vals(unrF[0])).toEqual([0, 2, 2]);
    expect(vals(unrF[1])).toEqual([0, 1, 3]);

    expect(diag_indices(3).length).toBe(2);
    expect(diag_indices_from(array([[1, 2], [3, 4]])).length).toBe(2);
    expect(vals(tril_indices(3)[0]).length).toBe(6);
    expect(vals(triu_indices(3)[0]).length).toBe(6);
    expect(vals(tril_indices_from(array([[1, 2], [3, 4]]))[0]).length).toBe(3);
    expect(vals(triu_indices_from(array([[1, 2], [3, 4]]))[0]).length).toBe(3);
  });
});

describe('P0 4.1 I/O parity', () => {
  it('savez_compressed roundtrip', () => {
    const path = join(tmpdir(), `ndarx_savez_compressed_${Date.now()}.json.gz`);
    try {
      savez_compressed(path, {
        a: array([1, 2, 3], [3]),
        b: array([[4, 5], [6, 7]]),
      });
      const out = loadz(path);
      expect(vals(out.a)).toEqual([1, 2, 3]);
      expect(vals(out.b)).toEqual([4, 5, 6, 7]);
    } finally {
      if (existsSync(path)) unlinkSync(path);
    }
  });
});
