import { describe, it, expect } from 'vitest';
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
  dstack,
  columnStack,
  rowStack,
  vsplit,
  hsplit,
  linalg,
  einsum,
  random,
} from '../../js/index.js';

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

