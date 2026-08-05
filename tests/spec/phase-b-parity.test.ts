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
  rfft,
  save,
  load,
} from '../../js/experimental.js';

function items(a: InstanceType<typeof NdArray>): number[] {
  return Array.from(a.toF64Array());
}

function hasFftJsRuntime(): boolean {
  try {
    const localRequire = new Function('return require')() as (id: string) => unknown;
    return !!localRequire('fft.js');
  } catch {
    return false;
  }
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

  it('load reports null and primitive payloads as malformed files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ndarx-phase-b-'));
    try {
      const nullFile = join(dir, 'null.ndarx');
      writeFileSync(nullFile, 'null');
      expect(() => load(nullFile)).toThrow('expected ndarx.save.v1 file');

      const primitiveFile = join(dir, 'primitive.ndarx');
      writeFileSync(primitiveFile, JSON.stringify('not-an-array'));
      expect(() => load(primitiveFile)).toThrow('expected ndarx.save.v1 file');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('load rejects serialized shapes beyond the staging limit before constructing an array', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ndarx-phase-b-'));
    try {
      const file = join(dir, 'oversized.ndarx');
      writeFileSync(file, JSON.stringify({
        format: 'ndarx.save.v1',
        shape: [134_217_729],
        dtype: 'float64',
        data: [],
      }));
      expect(() => load(file)).toThrow(/temporary per-array limit/);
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

  it('1-D power-of-2 fft/ifft/rfft fast path does not alias outputs across calls', () => {
    const n = 256;
    const src = array(Array.from({ length: n }, (_, i) => Math.sin(i * 0.13)), [n]);
    const src2 = array(Array.from({ length: n }, (_, i) => Math.cos(i * 0.07)), [n]);
    const fftJsAvailable = hasFftJsRuntime();

    const f1 = fft(src);
    const f1Baseline = [
      (f1.real as InstanceType<typeof NdArray>).item([0]),
      (f1.imag as InstanceType<typeof NdArray>).item([1]),
    ];
    const f2 = fft(src);
    const fftAliased = Object.is(f1.real, f2.real) || Object.is(f1.imag, f2.imag);
    if (fftJsAvailable) {
      expect(fftAliased).toBe(false);
    }
    expect(items(f1.real as InstanceType<typeof NdArray>)[0]).toBeCloseTo(items(f2.real as InstanceType<typeof NdArray>)[0], 12);

    // A subsequent FFT call on different input must not mutate prior visible outputs.
    fft(src2);
    expect((f1.real as InstanceType<typeof NdArray>).item([0])).toBeCloseTo(f1Baseline[0], 12);
    expect((f1.imag as InstanceType<typeof NdArray>).item([1])).toBeCloseTo(f1Baseline[1], 12);

    const i1 = ifft(f1);
    const i2 = ifft(f1);
    const ifftAliased = Object.is(i1.real, i2.real) || Object.is(i1.imag, i2.imag);
    if (fftJsAvailable) {
      expect(ifftAliased).toBe(false);
    }
    expect(items(i1.real as InstanceType<typeof NdArray>)[0]).toBeCloseTo(items(i2.real as InstanceType<typeof NdArray>)[0], 12);

    const r1 = rfft(src);
    const r2 = rfft(src);
    const rfftAliased = Object.is(r1.real, r2.real) || Object.is(r1.imag, r2.imag);
    if (fftJsAvailable) {
      expect(rfftAliased).toBe(false);
    }
    expect(items(r1.real as InstanceType<typeof NdArray>)[0]).toBeCloseTo(items(r2.real as InstanceType<typeof NdArray>)[0], 12);
  });

  it('4096-point fft/ifft roundtrip stays numerically stable', () => {
    const n = 4096;
    const srcVals = Array.from({ length: n }, (_, i) => Math.sin(i * 0.005) + Math.cos(i * 0.011));
    const src = array(srcVals, [n]);
    const out = fft(src);
    const back = ifft(out);
    const vals = items(back.real as InstanceType<typeof NdArray>);
    expect(vals.length).toBe(n);
    expect(vals[0]).toBeCloseTo(srcVals[0], 8);
    expect(vals[1024]).toBeCloseTo(srcVals[1024], 8);
    expect(vals[2048]).toBeCloseTo(srcVals[2048], 8);
    expect(vals[4095]).toBeCloseTo(srcVals[4095], 8);
  });

  it('rfft falls back to complex path when fft.js realTransform throws at probe time', () => {
    if (!hasFftJsRuntime()) return;

    const localRequire = new Function('return require')() as (id: string) => unknown;
    const FFT = localRequire('fft.js') as { prototype: { realTransform: (...args: unknown[]) => unknown } };
    const original = FFT.prototype.realTransform;

    try {
      FFT.prototype.realTransform = () => {
        throw new Error('forced realTransform probe failure');
      };

      // Use an uncommon size so this test exercises fresh cache initialization.
      const n = 32768;
      const src = array(Array.from({ length: n }, (_, i) => Math.sin(i * 0.0013)), [n]);
      const out = rfft(src);
      const outR = out.real as InstanceType<typeof NdArray>;
      const outI = out.imag as InstanceType<typeof NdArray>;
      const full = fft(src);
      const fullR = full.real as InstanceType<typeof NdArray>;
      const fullI = full.imag as InstanceType<typeof NdArray>;

      expect(outR.shape).toEqual([Math.floor(n / 2) + 1]);
      expect(outI.shape).toEqual([Math.floor(n / 2) + 1]);
      expect(Number.isFinite(outR.item([0]))).toBe(true);
      expect(Number.isFinite(outI.item([0]))).toBe(true);
      for (const k of [0, 1, 7, 1024, Math.floor(n / 4), Math.floor(n / 2)]) {
        expect(outR.item([k])).toBeCloseTo(fullR.item([k]), 8);
        expect(outI.item([k])).toBeCloseTo(fullI.item([k]), 8);
      }
    } finally {
      FFT.prototype.realTransform = original;
    }
  });

  it('rfft fallback path remains correct when realTransform probe marks it unprofitable', () => {
    if (!hasFftJsRuntime()) return;
    const mode = (typeof process !== 'undefined' ? process.env.NDARX_FFT_TARGETS_MODE : undefined)?.toLowerCase();
    if (mode === 'baseline') return;

    const localRequire = new Function('return require')() as (id: string) => unknown;
    const FFT = localRequire('fft.js') as {
      prototype: { realTransform: (...args: unknown[]) => unknown };
    };
    const original = FFT.prototype.realTransform;

    try {
      FFT.prototype.realTransform = function realTransformWithSlowdown(this: unknown, ...args: unknown[]) {
        // Make realTransform measurably slower during cache warm-up so useRealTransform flips off.
        for (let i = 0; i < 5000; i++) {
          Math.sqrt(i);
        }
        return original.apply(this, args);
      };

      // Use an uncommon size to force fresh fft.js cache setup with the patched probe behavior.
      const n = 8192;
      const src = array(Array.from({ length: n }, (_, i) => Math.sin(i * 0.0009) + Math.cos(i * 0.0017)), [n]);
      const out = rfft(src);
      const outR = out.real as InstanceType<typeof NdArray>;
      const outI = out.imag as InstanceType<typeof NdArray>;
      const full = fft(src);
      const fullR = full.real as InstanceType<typeof NdArray>;
      const fullI = full.imag as InstanceType<typeof NdArray>;

      for (const k of [0, 1, 7, 127, 1024, Math.floor(n / 2)]) {
        expect(outR.item([k])).toBeCloseTo(fullR.item([k]), 8);
        expect(outI.item([k])).toBeCloseTo(fullI.item([k]), 8);
      }
    } finally {
      FFT.prototype.realTransform = original;
    }
  });

  it('ifft falls back to transform path when fft.js inverseTransform probe fails', () => {
    if (!hasFftJsRuntime()) return;

    const localRequire = new Function('return require')() as (id: string) => unknown;
    const FFT = localRequire('fft.js') as { prototype: { inverseTransform: (...args: unknown[]) => unknown } };
    const original = FFT.prototype.inverseTransform;

    try {
      FFT.prototype.inverseTransform = () => {
        throw new Error('forced inverseTransform probe failure');
      };

      // Use an uncommon size to force fresh fft.js cache setup in this test.
      const n = 16384;
      const srcVals = Array.from({ length: n }, (_, i) => Math.sin(i * 0.0017) + Math.cos(i * 0.0023));
      const src = array(srcVals, [n]);
      const spectrum = fft(src);
      const back = ifft(spectrum);
      const out = back.real as InstanceType<typeof NdArray>;

      expect(out.shape).toEqual([n]);
      for (const idx of [0, 1, 127, 1024, 8191, 16383]) {
        expect(out.item([idx])).toBeCloseTo(srcVals[idx], 8);
      }
    } finally {
      FFT.prototype.inverseTransform = original;
    }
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
