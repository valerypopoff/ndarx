import { describe, it, expect } from 'vitest';
import {
  NdArray,
  array,
  positive,
  reciprocal,
  exp2,
  arcsinh,
  arccosh,
  arctanh,
  asinh,
  acosh,
  atanh,
  copysign,
  trunc,
  fix,
  rint,
  sinc,
  logaddexp,
  logaddexp2,
  frexp,
  ldexp,
  nextafter,
  spacing,
  gcd,
  lcm,
  floor_divide,
  float_power,
  modf,
  divmod,
  real,
  imag,
  conj,
  conjugate,
  add,
} from '../../js/index.js';
import { isNdArrayLite } from '../../js/ndarray-lite.js';

function items(a: InstanceType<typeof NdArray>): number[] {
  return a.toF64Array() as unknown as number[];
}

describe('Phase 3 — Ufunc long tail', () => {
  it('positive/reciprocal/exp2', () => {
    const a = array([-2, 4], [2]);
    expect(items(positive(a))).toEqual([-2, 4]);
    expect(items(reciprocal(a))).toEqual([-0.5, 0.25]);
    expect(items(exp2(array([0, 3], [2])))).toEqual([1, 8]);
  });

  it('inverse hyperbolic helpers and aliases', () => {
    const a = array([0, 1], [2]);
    expect(items(arcsinh(a))[0]).toBeCloseTo(0, 12);
    expect(items(asinh(a))[1]).toBeCloseTo(Math.asinh(1), 12);

    const b = array([1, 2], [2]);
    expect(items(arccosh(b))[0]).toBeCloseTo(0, 12);
    expect(items(acosh(b))[1]).toBeCloseTo(Math.acosh(2), 12);

    const c = array([0, 0.5], [2]);
    expect(items(arctanh(c))[0]).toBeCloseTo(0, 12);
    expect(items(atanh(c))[1]).toBeCloseTo(Math.atanh(0.5), 12);
  });

  it('copysign, trunc, fix, rint, sinc', () => {
    const a = array([-2, 3], [2]);
    const s = array([1, -0], [2]);
    expect(items(copysign(a, s))).toEqual([2, -3]);

    const t = array([-1.7, -0.2, 0.2, 1.7], [4]);
    expect(items(trunc(t))).toEqual([-1, -0, 0, 1]);
    expect(items(fix(t))).toEqual([-1, -0, 0, 1]);

    const r = items(rint(array([0.5, 1.5, 2.5, -0.5, -1.5], [5])));
    expect(r[0]).toBe(0);
    expect(r[1]).toBe(2);
    expect(r[2]).toBe(2);
    expect(Object.is(r[3], -0)).toBe(true);
    expect(r[4]).toBe(-2);

    const si = items(sinc(array([0, 1], [2])));
    expect(si[0]).toBe(1);
    expect(Math.abs(si[1])).toBeLessThan(1e-12);
  });

  it('logaddexp and logaddexp2 are stable', () => {
    const a = array([1000, -1000], [2]);
    const b = array([1000, -1001], [2]);
    const l = items(logaddexp(a, b));
    expect(l[0]).toBeCloseTo(1000 + Math.log(2), 10);
    expect(l[1]).toBeCloseTo(-1000 + Math.log(1 + Math.exp(-1)), 10);

    const l2 = items(logaddexp2(array([10, 3], [2]), array([10, 2], [2])));
    expect(l2[0]).toBeCloseTo(11, 10);
    expect(l2[1]).toBeCloseTo(3 + Math.log2(1 + Math.pow(2, -1)), 10);
  });

  it('frexp/ldexp round-trip', () => {
    const a = array([8, -0.75, 0], [3]);
    const [m, e] = frexp(a);
    const mv = items(m);
    const ev = items(e);
    expect(mv[0]).toBeCloseTo(0.5, 12);
    expect(ev[0]).toBe(4);
    expect(mv[1]).toBeCloseTo(-0.75, 12);
    expect(ev[1]).toBe(0);
    expect(mv[2]).toBe(0);
    expect(ev[2]).toBe(0);

    const rt = ldexp(m, e);
    const rv = items(rt);
    expect(rv[0]).toBeCloseTo(8, 12);
    expect(rv[1]).toBeCloseTo(-0.75, 12);
    expect(rv[2]).toBe(0);
  });

  it('nextafter and spacing', () => {
    const n = items(nextafter(array([1, 0], [2]), array([2, -1], [2])));
    expect(n[0]).toBeGreaterThan(1);
    expect(n[0]).toBeLessThan(2);
    expect(n[1]).toBeLessThan(0);

    const s = items(spacing(array([1, -1], [2])));
    expect(s[0]).toBeGreaterThan(0);
    expect(s[1]).toBeGreaterThan(0);
  });

  it('gcd/lcm/floor_divide/float_power/modf/divmod', () => {
    expect(items(gcd(array([12, -9], [2]), array([18, 6], [2])))).toEqual([6, 3]);
    expect(items(lcm(array([6, -9], [2]), array([8, 6], [2])))).toEqual([24, 18]);
    expect(items(floor_divide(array([7, -7], [2]), array([3, 3], [2])))).toEqual([2, -3]);
    expect(items(float_power(array([9, 4], [2]), array([0.5, 0.5], [2])))).toEqual([3, 2]);

    const [frac, integ] = modf(array([-3.5, 2.25], [2]));
    expect(items(frac)).toEqual([-0.5, 0.25]);
    expect(items(integ)).toEqual([-3, 2]);

    const [q, r] = divmod(array([7, -7], [2]), array([3, 3], [2]));
    expect(items(q)).toEqual([2, -3]);
    expect(items(r)).toEqual([1, 2]);
  });

  it('real/imag/conj/conjugate', () => {
    const base = array([1, 2], [2]);
    expect(items(real(base))).toEqual([1, 2]);
    expect(items(imag(base))).toEqual([0, 0]);

    const z = { real: array([1, -2], [2]), imag: array([3, -4], [2]) };
    const zr = real(z);
    const zi = imag(z);
    expect(items(zr)).toEqual([1, -2]);
    expect(items(zi)).toEqual([3, -4]);

    const c1 = conj(z) as { real: InstanceType<typeof NdArray>; imag: InstanceType<typeof NdArray> };
    const c2 = conjugate(z) as { real: InstanceType<typeof NdArray>; imag: InstanceType<typeof NdArray> };
    expect(items(c1.real)).toEqual([1, -2]);
    expect(items(c1.imag)).toEqual([-3, 4]);
    expect(items(c2.imag)).toEqual([-3, 4]);
  });

  it('pooled lite ufunc outputs do not alias native after promotion', () => {
    const a = array([1, 2, 3], [3]);
    const b = array([10, 20, 30], [3]);
    const out = add(a, b);
    expect(isNdArrayLite(out)).toBe(true);

    const liteOut = out as unknown as { toNative(): InstanceType<typeof NdArray>; setItemScalar(idx: number[], v: number): void };
    const native = liteOut.toNative();
    liteOut.setItemScalar([0], 999);

    expect(native.item([0])).toBe(11);
  });
});
