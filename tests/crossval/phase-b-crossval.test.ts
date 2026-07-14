import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  NdArray,
  array,
  arange,
  sum,
  mean,
  einsum,
  linalg,
  fft,
  ifft,
  fft2,
  rfft,
} from '../../js/experimental.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const fixtures = JSON.parse(
  readFileSync(join(__dirname, 'phase_b_fixtures.json'), 'utf8'),
) as Record<string, unknown>;

function items(a: InstanceType<typeof NdArray>): number[] {
  return Array.from(a.toF64Array());
}

function flattenNested(v: unknown): number[] {
  if (typeof v === 'number') return [v];
  if (!Array.isArray(v)) throw new Error('expected nested number array');
  const out: number[] = [];
  for (const x of v) out.push(...flattenNested(x));
  return out;
}

function expectCloseArray(actual: number[], expected: number[], tol = 1e-8): void {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < actual.length; i++) {
    expect(actual[i]).toBeCloseTo(expected[i], Math.max(0, Math.floor(-Math.log10(tol))));
  }
}

describe('Phase B cross-validation fixtures vs NumPy', () => {
  it('multi-axis reductions match fixtures', () => {
    const a = arange(0, 24, 1).reshape([2, 3, 4]);
    const s = sum(a, { axis: [0, 2] }) as InstanceType<typeof NdArray>;
    const sk = sum(a, { axis: [0, 2], keepdims: true }) as InstanceType<typeof NdArray>;
    const mk = mean(a, { axis: [0, 2], keepdims: true }) as InstanceType<typeof NdArray>;

    expect(s.shape).toEqual([3]);
    expect(sk.shape).toEqual([1, 3, 1]);
    expect(mk.shape).toEqual([1, 3, 1]);
    expectCloseArray(items(s), fixtures.sum_axis_0_2 as number[]);
    expectCloseArray(items(sk), flattenNested(fixtures.sum_axis_0_2_keepdims));
    expectCloseArray(items(mk), flattenNested(fixtures.mean_axis_0_2_keepdims));
  });

  it('einsum ellipsis contractions match fixtures', () => {
    const x = arange(0, 24, 1).reshape([2, 3, 4]);
    const y = arange(0, 40, 1).reshape([2, 4, 5]);
    const z = einsum('...ij,...jk->...ik', x, y) as InstanceType<typeof NdArray>;
    expect(z.shape).toEqual([2, 3, 5]);
    expectCloseArray(items(z), flattenNested(fixtures.einsum_ellipsis_matmul));

    const trInput = arange(0, 18, 1).reshape([2, 3, 3]);
    const tr = einsum('...ii->...', trInput) as InstanceType<typeof NdArray>;
    expect(tr.shape).toEqual([2]);
    expectCloseArray(items(tr), fixtures.einsum_trace_ellipsis as number[]);

    // NumPy implicit-mode contract: output labels are alphabetically ordered.
    const m = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const implicit = einsum('ji', m) as InstanceType<typeof NdArray>;
    expect(implicit.shape).toEqual([3, 2]);
    expectCloseArray(items(implicit), [1, 4, 2, 5, 3, 6]);
  });

  it('linalg.eig returns NumPy-matching eigenvalues for general real matrix', () => {
    const m = array([0, -1, 1, 0], [2, 2]);
    const eig = linalg.eig(m);
    const valuesReal = items(eig.valuesReal as InstanceType<typeof NdArray>);
    const valuesImag = items(eig.valuesImag as InstanceType<typeof NdArray>);

    const pairs = valuesReal.map((re, i) => ({ re, im: valuesImag[i] }))
      .sort((a, b) => a.im - b.im);

    const expectedRe = fixtures.eig_values_real as number[];
    const expectedIm = fixtures.eig_values_imag as number[];
    expectCloseArray(pairs.map((x) => x.re), expectedRe);
    expectCloseArray(pairs.map((x) => x.im), expectedIm);
  });

  it('fft/ifft/fft2/rfft match fixtures', () => {
    const v = array([0, 1, 2, 3], [4]);
    const fv = fft(v);
    expectCloseArray(items(fv.real as InstanceType<typeof NdArray>), fixtures.fft_real as number[]);
    expectCloseArray(items(fv.imag as InstanceType<typeof NdArray>), fixtures.fft_imag as number[]);

    const iv = ifft(fv);
    expectCloseArray(items(iv.real as InstanceType<typeof NdArray>), fixtures.ifft_real as number[]);
    expectCloseArray(items(iv.imag as InstanceType<typeof NdArray>), fixtures.ifft_imag as number[]);

    const m2 = array([1, 2, 3, 4], [2, 2]);
    const f2 = fft2(m2);
    expectCloseArray(items(f2.real as InstanceType<typeof NdArray>), flattenNested(fixtures.fft2_real));
    expectCloseArray(items(f2.imag as InstanceType<typeof NdArray>), flattenNested(fixtures.fft2_imag));

    const rv = rfft(array([0, 1, 2, 3, 4], [5]));
    expectCloseArray(items(rv.real as InstanceType<typeof NdArray>), fixtures.rfft_real as number[]);
    expectCloseArray(items(rv.imag as InstanceType<typeof NdArray>), fixtures.rfft_imag as number[]);
  });
});
