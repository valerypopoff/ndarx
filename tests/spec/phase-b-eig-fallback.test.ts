import { describe, expect, it, vi } from 'vitest';

vi.mock('../../js/loader.js', async () => {
  const actual = await vi.importActual<typeof import('../../js/loader.js')>('../../js/loader.js');
  return {
    ...actual,
    linalgEigvalsComplex: undefined,
  };
});

import { array } from '../../js/api.js';
import { NdArray } from '../../js/loader.js';
import { linalg } from '../../js/p2.js';

function items(a: InstanceType<typeof NdArray>): number[] {
  return Array.from(a.toF64Array());
}

describe('Phase B - eig fallback robustness (without native eigvals binding)', () => {
  it('handles 0x0 matrices', () => {
    const a = array([], [0, 0]);
    const eig = linalg.eig(a);
    expect((eig.valuesReal as InstanceType<typeof NdArray>).shape).toEqual([0]);
    expect((eig.valuesImag as InstanceType<typeof NdArray>).shape).toEqual([0]);
    expect((eig.vectorsReal as InstanceType<typeof NdArray>).shape).toEqual([0, 0]);
    expect((eig.vectorsImag as InstanceType<typeof NdArray>).shape).toEqual([0, 0]);
  });

  it('handles 1x1 matrices', () => {
    const a = array([7], [1, 1]);
    const eig = linalg.eig(a);
    expect(items(eig.valuesReal as InstanceType<typeof NdArray>)).toEqual([7]);
    expect(items(eig.valuesImag as InstanceType<typeof NdArray>)).toEqual([0]);

    const vr = items(eig.vectorsReal as InstanceType<typeof NdArray>);
    const vi = items(eig.vectorsImag as InstanceType<typeof NdArray>);
    expect(Math.abs(vr[0])).toBeGreaterThan(0.9);
    expect(Math.abs(vi[0])).toBeLessThan(1e-12);
  });
});
