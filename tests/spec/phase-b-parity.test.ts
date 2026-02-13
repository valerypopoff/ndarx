import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect } from 'vitest';
import {
  NdArray,
  array,
  linalg,
  sum,
  exp,
  log,
  random,
  fft,
  ifft,
  save,
  load,
} from '../../js/index.js';

function items(a: InstanceType<typeof NdArray>): number[] {
  return Array.from(a.toF64Array());
}

describe('Phase B parity gaps', () => {
  it('sum supports axis tuple semantics including empty tuple', () => {
    const a = array([1, 2, 3], [3], 'int32');
    const noAxis = sum(a, { axis: [] }) as InstanceType<typeof NdArray>;
    expect(noAxis.shape).toEqual([3]);
    expect(noAxis.dtype).toBe('int64');
    expect(items(noAxis)).toEqual([1, 2, 3]);
  });

  it('random.choice supports weighted sampling without replacement', () => {
    random.seed(123);
    const src = array([10, 20, 30, 40], [4]);
    const out = random.choice(src, 3, false, [0.7, 0.2, 0.1, 0.0]);
    const vals = items(out as InstanceType<typeof NdArray>).sort((a, b) => a - b);
    expect(vals).toEqual([10, 20, 30]);
  });

  it('random.choice rejects empty populations with a clear error', () => {
    expect(() => random.choice(array([], [0]), 1)).toThrow(
      'a cannot be empty unless no samples are taken',
    );
  });

  it('random.shuffle shuffles along axis 0 for N-D arrays', () => {
    random.seed(7);
    const a = array([1, 2, 3, 4, 5, 6], [3, 2]);
    random.shuffle(a);

    const row0 = [a.item([0, 0]), a.item([0, 1])].join(',');
    const row1 = [a.item([1, 0]), a.item([1, 1])].join(',');
    const row2 = [a.item([2, 0]), a.item([2, 1])].join(',');
    const rows = [row0, row1, row2].sort();
    expect(rows).toEqual(['1,2', '3,4', '5,6']);
  });

  it('save/load roundtrip preserves shape, dtype, and values', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ndarx-phase-b-'));
    try {
      const file = join(dir, 'array.ndarx');
      const a = array([1, 2, 3, 4, 5, 6], [2, 3], 'int32');
      save(file, a);

      const b = load(file) as InstanceType<typeof NdArray>;
      expect(b.shape).toEqual([2, 3]);
      expect(b.dtype).toBe('int32');
      expect(items(b)).toEqual([1, 2, 3, 4, 5, 6]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('load rejects malformed files where data length does not match shape', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ndarx-phase-b-'));
    try {
      const file = join(dir, 'bad.ndarx');
      writeFileSync(file, JSON.stringify({
        format: 'ndarx.save.v1',
        shape: [2, 3],
        dtype: 'float64',
        data: [1, 2, 3],
      }));
      expect(() => load(file)).toThrow('data length 3 does not match shape');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('save/load preserves NaN and infinities', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ndarx-phase-b-'));
    try {
      const file = join(dir, 'array-special.ndarx');
      const a = array([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY], [3]);
      save(file, a);

      const b = load(file) as InstanceType<typeof NdArray>;
      const vals = items(b);
      expect(vals.length).toBe(3);
      expect(Number.isNaN(vals[0])).toBe(true);
      expect(vals[1]).toBe(Number.POSITIVE_INFINITY);
      expect(vals[2]).toBe(Number.NEGATIVE_INFINITY);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exp/log roundtrip works in parity suites (native + forced-wasm)', () => {
    const a = array([1, 2, 3], [3]);
    const out = log(exp(a as InstanceType<typeof NdArray>));
    const vals = items(out as InstanceType<typeof NdArray>);
    expect(vals[0]).toBeCloseTo(1, 12);
    expect(vals[1]).toBeCloseTo(2, 12);
    expect(vals[2]).toBeCloseTo(3, 12);
  });

  it('fft preserves complex scalar values', () => {
    const z = {
      real: array([2], []),
      imag: array([3], []),
    };
    const out = fft(z);
    expect((out.real as InstanceType<typeof NdArray>).shape).toEqual([]);
    expect((out.imag as InstanceType<typeof NdArray>).shape).toEqual([]);
    expect(items(out.real as InstanceType<typeof NdArray>)).toEqual([2]);
    expect(items(out.imag as InstanceType<typeof NdArray>)).toEqual([3]);
  });

  it('ifft preserves complex scalar values', () => {
    const z = {
      real: array([2], []),
      imag: array([3], []),
    };
    const out = ifft(z);
    expect((out.real as InstanceType<typeof NdArray>).shape).toEqual([]);
    expect((out.imag as InstanceType<typeof NdArray>).shape).toEqual([]);
    expect(items(out.real as InstanceType<typeof NdArray>)).toEqual([2]);
    expect(items(out.imag as InstanceType<typeof NdArray>)).toEqual([3]);
  });

  it('linalg.eig returns eigenvectors that satisfy Av = lambda*v for complex pairs', () => {
    const a = array([0, -1, 1, 0], [2, 2]);
    const eig = linalg.eig(a);
    const valuesReal = items(eig.valuesReal as InstanceType<typeof NdArray>);
    const valuesImag = items(eig.valuesImag as InstanceType<typeof NdArray>);
    const vectorsReal = items(eig.vectorsReal as InstanceType<typeof NdArray>);
    const vectorsImag = items(eig.vectorsImag as InstanceType<typeof NdArray>);

    const residualForColumn = (col: number): number => {
      const lambdaRe = valuesReal[col];
      const lambdaIm = valuesImag[col];
      const vxr = [vectorsReal[col], vectorsReal[2 + col]];
      const vxi = [vectorsImag[col], vectorsImag[2 + col]];

      const avRe = [-vxr[1], vxr[0]];
      const avIm = [-vxi[1], vxi[0]];

      const lvRe = [
        lambdaRe * vxr[0] - lambdaIm * vxi[0],
        lambdaRe * vxr[1] - lambdaIm * vxi[1],
      ];
      const lvIm = [
        lambdaRe * vxi[0] + lambdaIm * vxr[0],
        lambdaRe * vxi[1] + lambdaIm * vxr[1],
      ];

      return Math.max(
        Math.abs(avRe[0] - lvRe[0]),
        Math.abs(avRe[1] - lvRe[1]),
        Math.abs(avIm[0] - lvIm[0]),
        Math.abs(avIm[1] - lvIm[1]),
      );
    };

    expect(residualForColumn(0)).toBeLessThan(1e-9);
    expect(residualForColumn(1)).toBeLessThan(1e-9);
  });

  it('linalg.eig handles empty 0x0 matrices without panicking', () => {
    const a = array([], [0, 0]);
    const eig = linalg.eig(a);
    expect((eig.valuesReal as InstanceType<typeof NdArray>).shape).toEqual([0]);
    expect((eig.valuesImag as InstanceType<typeof NdArray>).shape).toEqual([0]);
    expect((eig.vectorsReal as InstanceType<typeof NdArray>).shape).toEqual([0, 0]);
    expect((eig.vectorsImag as InstanceType<typeof NdArray>).shape).toEqual([0, 0]);
  });

  it('linalg.eig keeps real-vector aliases usable for real eigenvalues', () => {
    const a = array([5], [1, 1]);
    const eig = linalg.eig(a);
    const valuesReal = items(eig.valuesReal as InstanceType<typeof NdArray>);
    const valuesImag = items(eig.valuesImag as InstanceType<typeof NdArray>);
    const vectorsReal = items(eig.vectorsReal as InstanceType<typeof NdArray>);
    const vectorsImag = items(eig.vectorsImag as InstanceType<typeof NdArray>);

    expect(valuesReal).toEqual([5]);
    expect(Math.abs(valuesImag[0])).toBeLessThan(1e-12);
    expect(Math.abs(vectorsReal[0])).toBeGreaterThan(0.9);
    expect(Math.abs(vectorsImag[0])).toBeLessThan(1e-12);

    // Backward-compatible aliases should map to real components.
    expect(items(eig.values as InstanceType<typeof NdArray>)).toEqual(valuesReal);
    expect(items(eig.vectors as InstanceType<typeof NdArray>)).toEqual(vectorsReal);
  });

  it('linalg.eig avoids zero eigenvectors on numerically challenging real matrices', () => {
    const a = array(
      [
        1, 3, -4, -3,
        -5, 2, 2, -5,
        5, -3, -3, -2,
        -3, -3, -5, -1,
      ],
      [4, 4],
    );
    const eig = linalg.eig(a);
    const valuesReal = items(eig.valuesReal as InstanceType<typeof NdArray>);
    const valuesImag = items(eig.valuesImag as InstanceType<typeof NdArray>);
    const vectorsReal = items(eig.vectorsReal as InstanceType<typeof NdArray>);
    const vectorsImag = items(eig.vectorsImag as InstanceType<typeof NdArray>);

    const residualForColumn = (col: number): number => {
      const lambdaRe = valuesReal[col];
      const lambdaIm = valuesImag[col];
      let worst = 0;
      for (let r = 0; r < 4; r++) {
        let avRe = 0;
        let avIm = 0;
        for (let c = 0; c < 4; c++) {
          const ar = a.item([r, c]);
          const vRe = vectorsReal[c * 4 + col];
          const vIm = vectorsImag[c * 4 + col];
          avRe += ar * vRe;
          avIm += ar * vIm;
        }
        const vr = vectorsReal[r * 4 + col];
        const vi = vectorsImag[r * 4 + col];
        const lvRe = lambdaRe * vr - lambdaIm * vi;
        const lvIm = lambdaRe * vi + lambdaIm * vr;
        worst = Math.max(worst, Math.abs(avRe - lvRe), Math.abs(avIm - lvIm));
      }
      return worst;
    };

    for (let col = 0; col < 4; col++) {
      const norm2 =
        vectorsReal[col] ** 2
        + vectorsReal[4 + col] ** 2
        + vectorsReal[8 + col] ** 2
        + vectorsReal[12 + col] ** 2
        + vectorsImag[col] ** 2
        + vectorsImag[4 + col] ** 2
        + vectorsImag[8 + col] ** 2
        + vectorsImag[12 + col] ** 2;
      expect(norm2).toBeGreaterThan(1e-12);
      expect(residualForColumn(col)).toBeLessThan(1e-6);
    }
  });

  it('linalg.eig remains stable on a hard non-normal matrix', () => {
    const a = array(
      [
        -2, 2, -3, -9,
        -6, -10, 3, -2,
        10, -2, -1, 7,
        4, -3, -6, -4,
      ],
      [4, 4],
    );
    const eig = linalg.eig(a);
    const valuesReal = items(eig.valuesReal as InstanceType<typeof NdArray>);
    const valuesImag = items(eig.valuesImag as InstanceType<typeof NdArray>);
    const vectorsReal = items(eig.vectorsReal as InstanceType<typeof NdArray>);
    const vectorsImag = items(eig.vectorsImag as InstanceType<typeof NdArray>);

    const residualForColumn = (col: number): number => {
      const lambdaRe = valuesReal[col];
      const lambdaIm = valuesImag[col];
      let worst = 0;
      for (let r = 0; r < 4; r++) {
        let avRe = 0;
        let avIm = 0;
        for (let c = 0; c < 4; c++) {
          const ar = a.item([r, c]);
          const vRe = vectorsReal[c * 4 + col];
          const vIm = vectorsImag[c * 4 + col];
          avRe += ar * vRe;
          avIm += ar * vIm;
        }
        const vr = vectorsReal[r * 4 + col];
        const vi = vectorsImag[r * 4 + col];
        const lvRe = lambdaRe * vr - lambdaIm * vi;
        const lvIm = lambdaRe * vi + lambdaIm * vr;
        worst = Math.max(worst, Math.abs(avRe - lvRe), Math.abs(avIm - lvIm));
      }
      return worst;
    };

    for (let col = 0; col < 4; col++) {
      expect(residualForColumn(col)).toBeLessThan(1e-5);
    }
  });
});
