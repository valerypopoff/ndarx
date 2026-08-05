import { describe, expect, it } from 'vitest';
import {
  NdArray,
  array,
  default_rng,
  fftshift,
  hfft,
  histogram,
  histogram_bin_edges,
  ifftshift,
  ihfft,
  inner,
  linalg,
  matvec,
  nancumprod,
  nancumsum,
  nanmedian,
  nanpercentile,
  nanprod,
  nanquantile,
  nanstd,
  nanvar,
  random,
  vdot,
  vecdot,
  vecmat,
  einsum_path,
  zeros,
} from '../../js/experimental.js';

function vals(a: InstanceType<typeof NdArray>): number[] {
  return Array.from(a.toF64Array());
}

function q1d(sortedInput: number[], q: number): number {
  const sorted = sortedInput.slice().sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  const t = pos - lo;
  return sorted[lo] * (1 - t) + sorted[hi] * t;
}

describe('P1 4.2 reductions', () => {
  it('nanmedian/nanquantile/nanpercentile ignore NaN', () => {
    const a = array([1, Number.NaN, 3, 5], [4]);
    expect(nanmedian(a)).toBe(3);
    expect(nanquantile(a, 0.25)).toBe(2);
    expect(nanpercentile(a, 75)).toBe(4);
  });

  it('nanvar/nanstd support ddof and axis/keepdims', () => {
    const a = array([1, Number.NaN, 3, 4, 5, Number.NaN], [2, 3]);
    expect(nanvar(a, { ddof: 1 })).toBeCloseTo(35 / 12, 12);
    expect(nanstd(a, { ddof: 1 })).toBeCloseTo(Math.sqrt(35 / 12), 12);
    const v = nanvar(a, { axis: 1, keepdims: true }) as InstanceType<typeof NdArray>;
    expect(v.shape).toEqual([2, 1]);
    expect(vals(v)[0]).toBeCloseTo(1, 12);
    expect(vals(v)[1]).toBeCloseTo(0.25, 12);
  });

  it('nanprod/nancumsum/nancumprod treat NaN as identity', () => {
    const a = array([2, Number.NaN, 3, 4], [4]);
    expect(nanprod(a)).toBe(24);
    expect(vals(nancumsum(a))).toEqual([2, 2, 5, 9]);
    expect(vals(nancumprod(a))).toEqual([2, 2, 6, 24]);
  });

  it('nan* helpers support out= for array-returning paths', () => {
    const a = array([1, Number.NaN, 3, 5], [2, 2]);

    const varOut = zeros([2]);
    const stdOut = zeros([2]);
    const prodOut = zeros([2]);
    const csumOut = zeros([2, 2]);
    const cprodOut = zeros([2, 2]);

    expect(nanvar(a, { axis: 1, out: varOut })).toBe(varOut);
    expect(nanstd(a, { axis: 1, out: stdOut })).toBe(stdOut);
    expect(nanprod(a, { axis: 1, out: prodOut })).toBe(prodOut);
    expect(nancumsum(a, { axis: 1, out: csumOut })).toBe(csumOut);
    expect(nancumprod(a, { axis: 1, out: cprodOut })).toBe(cprodOut);

    expect(vals(varOut)).toEqual([0, 1]);
    expect(vals(stdOut)).toEqual([0, 1]);
    expect(vals(prodOut)).toEqual([1, 15]);
    expect(vals(csumOut)).toEqual([1, 1, 3, 8]);
    expect(vals(cprodOut)).toEqual([1, 1, 3, 15]);
  });

  it('histogram_bin_edges supports integer bins and strategy strings', () => {
    const a = array([0, 1, 2, 3, 4, 5], [6]);
    const e1 = histogram_bin_edges(a, 5);
    expect(e1.shape).toEqual([6]);
    expect(vals(e1)[0]).toBe(0);
    expect(vals(e1)[5]).toBe(5);
    const e2 = histogram_bin_edges(a, 'auto');
    expect(e2.shape[0]).toBeGreaterThanOrEqual(2);
  });
});

describe('P1 4.2 kernel specialization matrix', () => {
  it('large strided dtype-specialized paths stay numerically correct', () => {
    const f32 = array(Array.from({ length: 64 }, (_, i) => i + 1), [8, 8], 'float32').T;
    const i32 = array(Array.from({ length: 64 }, (_, i) => 64 - i), [8, 8], 'int32');

    const q = nanquantile(f32, [0.25, 0.5, 0.75], 1) as InstanceType<typeof NdArray>;
    expect(q.shape).toEqual([3, 8]);
    const qExpected: number[] = [];
    const f32Vals = vals(f32);
    for (const qq of [0.25, 0.5, 0.75]) {
      for (let r = 0; r < 8; r++) {
        const row = f32Vals.slice(r * 8, (r + 1) * 8);
        qExpected.push(q1d(row, qq));
      }
    }
    expect(vals(q)).toEqual(qExpected);

    const { hist } = histogram(i32, 8, [1, 65]);
    expect(vals(hist)).toEqual([8, 8, 8, 8, 8, 8, 8, 8]);

    const av = vals(f32);
    const bv = vals(i32);
    const expectedVdot = av.reduce((acc, v, idx) => acc + v * bv[idx], 0);
    expect(vdot(f32, i32)).toBeCloseTo(expectedVdot, 10);

    const vd = vecdot(f32, i32, 1) as InstanceType<typeof NdArray>;
    const expectedVecdot = new Array<number>(8).fill(0);
    for (let r = 0; r < 8; r++) {
      let acc = 0;
      for (let c = 0; c < 8; c++) acc += av[r * 8 + c] * bv[r * 8 + c];
      expectedVecdot[r] = acc;
    }
    expect(vals(vd)).toEqual(expectedVecdot);
  });

  it('small-array fallback remains correct for tiny inputs', () => {
    const tiny = array([1, 2, 3, 4], [2, 2], 'int32').T;
    expect(nanquantile(tiny, 0.5)).toBe(2.5);

    const { hist } = histogram(tiny, 2, [1, 5]);
    expect(vals(hist)).toEqual([2, 2]);

    expect(vdot(tiny, tiny)).toBe(30);
    const out = vecdot(tiny, tiny, 1) as InstanceType<typeof NdArray>;
    expect(vals(out)).toEqual([10, 20]);
  });
});

describe('P1 4.2 linalg', () => {
  it('vdot/inner/vecdot/matvec/vecmat', () => {
    const a = array([1, 2, 3], [3]);
    const b = array([4, 5, 6], [3]);
    expect(vdot(a, b)).toBe(32);
    expect((inner(a, b) as InstanceType<typeof NdArray>).item([])).toBe(32);
    expect(vecdot(a, b)).toBe(32);
    const emptyRows = array([], [0]).reshape([0, 2]);
    expect((vecdot(emptyRows, emptyRows, 1) as InstanceType<typeof NdArray>).shape).toEqual([0]);

    const m = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const v = array([1, 1, 1], [3]);
    expect(vals(matvec(m, v))).toEqual([6, 15]);
    const vm = vecmat(array([1, 1], [2]), array([1, 2, 3, 4], [2, 2]));
    expect(vals(vm)).toEqual([4, 6]);
  });

  it('einsum_path returns path summary tuple', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const b = array([5, 6, 7, 8], [2, 2]);
    const [path, detail] = einsum_path('ij,jk->ik', a, b);
    expect(Array.isArray(path)).toBe(true);
    expect(typeof detail).toBe('string');
  });

  it('slogdet/matrix_power/tensorinv/tensorsolve/matrix_norm/vector_norm/svdvals', () => {
    const a = array([4, 0, 0, 9], [2, 2]);
    const sd = linalg.slogdet(a);
    expect(sd.sign).toBe(1);
    expect(sd.logabsdet).toBeCloseTo(Math.log(36), 12);

    const mp = linalg.matrix_power(array([1, 1, 0, 1], [2, 2]), 3);
    expect(vals(mp)).toEqual([1, 3, 0, 1]);

    const t = array([1, 0, 0, 1], [2, 2]);
    const tinv = linalg.tensorinv(t, 1);
    for (const [i, v] of vals(tinv).entries()) {
      expect(v).toBeCloseTo([1, 0, 0, 1][i], 12);
    }

    const ts = linalg.tensorsolve(array([2, 0, 0, 3], [2, 2]), array([4, 9], [2]));
    expect(vals(ts)).toEqual([2, 3]);

    expect(linalg.matrix_norm(a, 'fro')).toBeCloseTo(Math.sqrt(97), 12);
    expect(linalg.vector_norm(array([3, 4], [2]), 2)).toBeCloseTo(5, 12);
    const s = linalg.svdvals(array([3, 0, 0, 2], [2, 2]));
    expect(s.shape).toEqual([2]);
    expect(vals(s)[0]).toBeGreaterThanOrEqual(vals(s)[1]);
  });
});

describe('P1 4.2 fft + random', () => {
  it('fftshift and ifftshift are inverse operations', () => {
    const a = array([0, 1, 2, 3, 4, 5], [6]);
    const shifted = fftshift(a);
    const restored = ifftshift(shifted);
    expect(vals(restored)).toEqual(vals(a));
  });

  it('hfft and ihfft operate on Hermitian shortcut paths', () => {
    const a = array([1, 2, 3, 4], [4]);
    const spectrum = ihfft(a);
    const restored = hfft(spectrum, 4);
    const out = vals(restored);
    for (let i = 0; i < 4; i++) expect(out[i]).toBeCloseTo([1, 2, 3, 4][i], 10);
  });

  it('Generator.bytes/spawn/permuted and random distributions', () => {
    const rng = default_rng(123);
    const bytes = rng.bytes(8);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBe(8);

    const children = rng.spawn(2);
    expect(children.length).toBe(2);
    const c0 = vals(children[0].random(4));
    const c1 = vals(children[1].random(4));
    expect(c0).not.toEqual(c1);

    const p = rng.permuted(array([1, 2, 3, 4, 5, 6], [3, 2]), 0);
    expect(p.shape).toEqual([3, 2]);

    random.seed(7);
    const e = random.exponential(2, [128]);
    expect(vals(e).every((v) => v >= 0)).toBe(true);

    const t = random.standard_t(5, [64]);
    expect(t.shape).toEqual([64]);

    const mvn = random.multivariate_normal([0, 1], [[1, 0], [0, 4]], [10]);
    expect(mvn.shape).toEqual([10, 2]);
  });

  it('random distribution kernels remain seed-deterministic', () => {
    random.seed(101);
    const e1 = vals(random.exponential(1.5, [32]));
    const t1 = vals(random.standard_t(7, [32]));
    const m1 = vals(random.multivariate_normal([0, 1], [[1, 0], [0, 2]], [8]));

    random.seed(101);
    const e2 = vals(random.exponential(1.5, [32]));
    const t2 = vals(random.standard_t(7, [32]));
    const m2 = vals(random.multivariate_normal([0, 1], [[1, 0], [0, 2]], [8]));

    expect(e1).toEqual(e2);
    expect(t1).toEqual(t2);
    expect(m1).toEqual(m2);
  });
});
