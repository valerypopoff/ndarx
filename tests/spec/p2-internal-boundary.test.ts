import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import * as core from '../../js/p2-core.js';
import { asNdArray } from '../../js/p2-internal.js';
import * as arrayDomain from '../../js/p2-array.js';
import * as fftDomain from '../../js/p2-fft.js';
import * as indexing from '../../js/p2-indexing.js';
import * as ioDomain from '../../js/p2-io.js';
import * as linalgDomain from '../../js/p2-linalg.js';
import * as miscDomain from '../../js/p2-misc.js';
import * as randomDomain from '../../js/p2-random.js';
import * as stackDomain from '../../js/p2-stack.js';
import * as statsDomain from '../../js/p2-stats.js';
import * as ufuncDomain from '../../js/p2-ufunc.js';
import { NdArrayLite } from '../../js/ndarray-lite.js';

const P2_INTERNAL_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-internal.ts'),
  'utf8',
);
const P2_INTERNAL_IMPORTS = Array.from(
  P2_INTERNAL_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_INDEXING_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-indexing.ts'),
  'utf8',
);
const P2_INDEXING_IMPORTS = Array.from(
  P2_INDEXING_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_ARRAY_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-array.ts'),
  'utf8',
);
const P2_ARRAY_IMPORTS = Array.from(
  P2_ARRAY_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_FFT_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-fft.ts'),
  'utf8',
);
const P2_FFT_IMPORTS = Array.from(
  P2_FFT_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_LINALG_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-linalg.ts'),
  'utf8',
);
const P2_LINALG_IMPORTS = Array.from(
  P2_LINALG_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_LINALG_INTERNAL_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-linalg-internal.ts'),
  'utf8',
);
const P2_LINALG_INTERNAL_IMPORTS = Array.from(
  P2_LINALG_INTERNAL_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_IO_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-io.ts'),
  'utf8',
);
const P2_IO_IMPORTS = Array.from(
  P2_IO_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_UFUNC_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-ufunc.ts'),
  'utf8',
);
const P2_UFUNC_IMPORTS = Array.from(
  P2_UFUNC_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_UFUNC_INTERNAL_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-ufunc-internal.ts'),
  'utf8',
);
const P2_UFUNC_INTERNAL_IMPORTS = Array.from(
  P2_UFUNC_INTERNAL_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_STATS_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-stats.ts'),
  'utf8',
);
const P2_STATS_IMPORTS = Array.from(
  P2_STATS_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_STATS_INTERNAL_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-stats-internal.ts'),
  'utf8',
);
const P2_STATS_INTERNAL_IMPORTS = Array.from(
  P2_STATS_INTERNAL_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_RANDOM_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-random.ts'),
  'utf8',
);
const P2_RANDOM_IMPORTS = Array.from(
  P2_RANDOM_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_MISC_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-misc.ts'),
  'utf8',
);
const P2_MISC_IMPORTS = Array.from(
  P2_MISC_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_MISC_INTERNAL_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-misc-internal.ts'),
  'utf8',
);
const P2_MISC_INTERNAL_IMPORTS = Array.from(
  P2_MISC_INTERNAL_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_STACK_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-stack.ts'),
  'utf8',
);
const P2_STACK_IMPORTS = Array.from(
  P2_STACK_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_CORE_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-core.ts'),
  'utf8',
);

describe('p2 ownership boundaries', () => {
  it('normalizes nested input through a low-level utility without changing array construction', () => {
    const value = asNdArray([[1, 2], [3, 4]]);

    expect(value.shape).toEqual([2, 2]);
    expect(Array.from(value.toF64Array())).toEqual([1, 2, 3, 4]);
  });

  it('does not depend on the broad API or a p2 domain module', () => {
    expect(P2_INTERNAL_IMPORTS).not.toContain('./api.js');
    expect(P2_INTERNAL_IMPORTS.some(
      (specifier) => /^\.\/p2-(?!internal\.js$)/.test(specifier),
    )).toBe(false);
  });

  it('keeps the indexing domain independent from the compatibility barrel', () => {
    expect(P2_INDEXING_IMPORTS).not.toContain('./p2-core.js');
    expect(indexing).not.toHaveProperty('transposeWithAxes');
    expect(indexing).not.toHaveProperty('computeBroadcastShape');
    expect(indexing).not.toHaveProperty('canCast');

    const input = asNdArray([[1, 0], [0, 2]]);
    expect(indexing.transpose(input).shape).toEqual([2, 2]);
    expect(indexing.nonzero(input).map((axis) => Array.from(axis.toF64Array()))).toEqual([[0, 1], [0, 1]]);
  });

  it('keeps the compatibility barrel as the same indexing implementation', () => {
    for (const [name, implementation] of Object.entries(indexing)) {
      if (typeof implementation === 'function') {
        expect((core as Record<string, unknown>)[name]).toBe(implementation);
      }
    }
  });

  it('keeps the array construction domain independent and barrel-compatible', () => {
    expect(P2_ARRAY_IMPORTS).not.toContain('./p2-core.js');

    const input = arrayDomain.asarray([[1, 2], [3, 4]]);
    expect(input.shape).toEqual([2, 2]);
    expect(Array.from(arrayDomain.atleast_2d([1, 2]).toF64Array())).toEqual([1, 2]);
    expect(arrayDomain.vander(asNdArray([1, 2]), 2).shape).toEqual([2, 2]);
    expect(Array.from((arrayDomain.indices([2, 2]) as typeof input).toF64Array())).toEqual([
      0, 0, 1, 1,
      0, 1, 0, 1,
    ]);

    for (const [name, implementation] of Object.entries(arrayDomain)) {
      if (typeof implementation === 'function') {
        expect((core as Record<string, unknown>)[name]).toBe(implementation);
      }
    }
  });

  it('keeps the ufunc domain independent and barrel-compatible', () => {
    expect(P2_UFUNC_IMPORTS).not.toContain('./p2-core.js');
    expect(P2_UFUNC_INTERNAL_IMPORTS).not.toContain('./p2-core.js');
    expect(ufuncDomain).not.toHaveProperty('unaryMap');
    expect(ufuncDomain).not.toHaveProperty('binaryMap');

    const input = asNdArray([-2, 0, 2]);
    expect(Array.from(ufuncDomain.square(input).toF64Array())).toEqual([4, 0, 4]);
    expect(Array.from(ufuncDomain.logicalAnd(input, asNdArray([0, 1, 1])).toF64Array())).toEqual([0, 0, 1]);
    expect(Array.from(ufuncDomain.bitwiseXor(asNdArray([1, 2]), asNdArray([3, 1])).toF64Array())).toEqual([2, 3]);
    expect(ufuncDomain.logaddexp(asNdArray([Number.POSITIVE_INFINITY]), asNdArray([0])).item([0])).toBe(Infinity);
    expect(ufuncDomain.logaddexp2(asNdArray([Number.POSITIVE_INFINITY]), asNdArray([0])).item([0])).toBe(Infinity);
    expect(ufuncDomain.logaddexp(asNdArray([Number.POSITIVE_INFINITY]), asNdArray([Number.NaN])).item([0])).toBeNaN();
    expect(ufuncDomain.logaddexp2(asNdArray([Number.POSITIVE_INFINITY]), asNdArray([Number.NaN])).item([0])).toBeNaN();
    expect(ufuncDomain.copysign(asNdArray([1]), asNdArray([Number.NaN])).item([0])).toBe(1);
    const signedNaNs = new NdArrayLite(new Float64Array([Number.NaN, -Number.NaN]), [2]);
    const signedNaNInputs = new NdArrayLite(new Float64Array([1, 1]), [2]);
    expect(ufuncDomain.copysign(signedNaNInputs, signedNaNs).item([1])).toBe(-1);
    expect(Array.from(ufuncDomain.signbit(signedNaNs).toF64Array())).toEqual([0, 1]);
    const mixedZeroMax = ufuncDomain.maximum(asNdArray([-0]), asNdArray([0])).item([0]);
    const mixedZeroMin = ufuncDomain.minimum(asNdArray([-0]), asNdArray([0])).item([0]);
    expect(Object.is(mixedZeroMax, 0)).toBe(true);
    expect(Object.is(mixedZeroMin, 0)).toBe(true);
    const fmaxZeros = Array.from(ufuncDomain.fmax(asNdArray([-0, 0]), asNdArray([0, -0])).toF64Array());
    const fminZeros = Array.from(ufuncDomain.fmin(asNdArray([-0, 0]), asNdArray([0, -0])).toF64Array());
    expect(fmaxZeros.every((value) => Object.is(value, 0))).toBe(true);
    expect(fminZeros.every((value) => Object.is(value, -0))).toBe(true);
    const remainderZeros = Array.from(ufuncDomain.remainder(asNdArray([-0, 0]), asNdArray([3, -3])).toF64Array());
    expect(Object.is(remainderZeros[0], 0)).toBe(true);
    expect(Object.is(remainderZeros[1], -0)).toBe(true);
    const [fractional, integral] = ufuncDomain.modf(asNdArray([-2, -0, 2]));
    expect(Object.is(fractional.item([0]), -0)).toBe(true);
    expect(Object.is(fractional.item([1]), -0)).toBe(true);
    expect(Object.is(integral.item([1]), -0)).toBe(true);

    for (const [name, implementation] of Object.entries(ufuncDomain)) {
      if (typeof implementation === 'function') {
        expect((core as Record<string, unknown>)[name]).toBe(implementation);
      }
    }
  });

  it('keeps the FFT domain independent and barrel-compatible', () => {
    expect(P2_FFT_IMPORTS).not.toContain('./p2-core.js');

    const input = asNdArray([1, 0, 0, 0]);
    const transformed = fftDomain.fft(input);
    expect(Array.from(transformed.real.toF64Array())).toEqual([1, 1, 1, 1]);
    expect(Array.from(transformed.imag.toF64Array())).toEqual([0, 0, 0, 0]);

    const realSpectrum = fftDomain.rfft(input);
    expect(Array.from(realSpectrum.real.toF64Array())).toEqual([1, 1, 1]);
    expect(Array.from(fftDomain.fftfreq(4).toF64Array())).toEqual([0, 0.25, 0.5, -0.25]);
    const shiftedNoAxes = fftDomain.fftshift(input, []);
    expect(shiftedNoAxes).not.toBe(input);
    expect(Array.from(shiftedNoAxes.toF64Array())).toEqual([1, 0, 0, 0]);
    expect(fftDomain.fftshift(asNdArray([]).reshape([0, 2]), 1).shape).toEqual([0, 2]);
    const shortSpectrum = { real: asNdArray([1, 2]), imag: asNdArray([0, 0]) };
    const paddedInverse = fftDomain.irfft(shortSpectrum, 8);
    expect(paddedInverse.shape).toEqual([8]);
    expect(paddedInverse.item([0])).toBeCloseTo(0.625, 12);
    expect(paddedInverse.item([1])).toBeCloseTo(0.4785533905932738, 12);
    const truncatedInverse = fftDomain.irfft(
      { real: asNdArray([1, 2, 3]), imag: asNdArray([0, 0, 0]) },
      3,
    );
    expect(truncatedInverse.item([0])).toBeCloseTo(1.6666666666666667, 12);
    expect(truncatedInverse.item([1])).toBeCloseTo(-0.3333333333333333, 12);
    expect(truncatedInverse.item([2])).toBeCloseTo(-0.3333333333333333, 12);
    expect(() => fftDomain.fftn(asNdArray([[1, 2], [3, 4]]), [0, 0])).toThrow(/axes entries must be unique/i);
    const spectrumNd = fftDomain.rfftn(asNdArray([[1, 2, 3], [4, 5, 6]]), [0, 1]);
    expect(() => fftDomain.irfftn(spectrumNd, [3], [0, 1])).toThrow(/one length per axis/i);
    expect(fftDomain.irfftn(spectrumNd, [3, 4], [0, 1]).shape).toEqual([3, 4]);
    const wideSpectrum = fftDomain.rfftn(asNdArray([[1, 2, 3, 4], [5, 6, 7, 8]]), [0, 1]);
    const truncatedNd = fftDomain.irfftn(wideSpectrum, [2, 3], [0, 1]);
    expect(truncatedNd.item([0, 0])).toBeCloseTo(2, 12);
    expect(truncatedNd.item([0, 1])).toBeCloseTo(2.8452994616207485, 12);

    for (const [name, implementation] of Object.entries(fftDomain)) {
      if (typeof implementation === 'function') {
        expect((core as Record<string, unknown>)[name]).toBe(implementation);
      }
    }
  });

  it('keeps the linalg domain independent and barrel-compatible', () => {
    expect(P2_LINALG_IMPORTS).not.toContain('./p2-core.js');
    expect(P2_LINALG_INTERNAL_IMPORTS).not.toContain('./p2-core.js');
    expect(P2_LINALG_INTERNAL_IMPORTS.some(
      (specifier) => /^\.\/p2-(?!internal\.js$)/.test(specifier),
    )).toBe(false);
    expect(linalgDomain).not.toHaveProperty('estimateEigenvaluesFallback');
    expect(core).not.toHaveProperty('estimateEigenvaluesFallback');

    const input = asNdArray([[1, 2], [3, 4]]);
    expect(linalgDomain.trace(input)).toBe(5);
    expect(Array.from(linalgDomain.einsum('ij,jk->ik', input, input).toF64Array())).toEqual([
      7, 10, 15, 22,
    ]);
    expect(Array.from(linalgDomain.linalg.diagonal(input).toF64Array())).toEqual([1, 4]);

    expect(linalgDomain.linalg).toBe(core.linalg);
    for (const [name, implementation] of Object.entries(linalgDomain)) {
      if (typeof implementation === 'function') {
        expect((core as Record<string, unknown>)[name]).toBe(implementation);
      }
    }
  });

  it('keeps the I/O domain independent and barrel-compatible', () => {
    expect(P2_IO_IMPORTS).not.toContain('./p2-core.js');
    expect(P2_IO_IMPORTS.some(
      (specifier) => /^\.\/p2-(?!internal\.js$)/.test(specifier),
    )).toBe(false);

    expect(Array.from(ioDomain.fromstring('1 2 3').toF64Array())).toEqual([1, 2, 3]);
    expect(Array.from(ioDomain.fromiter([4, 5], 'int32').toF64Array())).toEqual([4, 5]);
    expect(Array.from(ioDomain.fromfunction((i, j) => i * 10 + j, [2, 2]).toF64Array())).toEqual([
      0, 1, 10, 11,
    ]);

    for (const [name, implementation] of Object.entries(ioDomain)) {
      if (typeof implementation === 'function') {
        expect((core as Record<string, unknown>)[name]).toBe(implementation);
      }
    }
  });

  it('keeps the characterized miscellaneous domain independent and barrel-compatible', () => {
    expect(P2_MISC_IMPORTS).not.toContain('./p2-core.js');
    expect(P2_MISC_IMPORTS.some(
      (specifier) => /^\.\/p2-(?!internal\.js$|indexing\.js$|misc-internal\.js$)/.test(specifier),
    )).toBe(false);
    expect(P2_MISC_INTERNAL_IMPORTS).not.toContain('./p2-core.js');
    expect(P2_MISC_INTERNAL_IMPORTS.some(
      (specifier) => /^\.\/p2-/.test(specifier),
    )).toBe(false);
    expect(miscDomain).not.toHaveProperty('partition');
    expect(miscDomain).not.toHaveProperty('packbits');
    expect(miscDomain).not.toHaveProperty('i0Scalar');
    expect(miscDomain.flatiter(asNdArray([[1, 2], [3, 4]])).toArray()).toEqual([1, 2, 3, 4]);
    expect(Array.from(miscDomain.ndindex([2, 2]))).toEqual([
      [0, 0], [0, 1], [1, 0], [1, 1],
    ]);
    expect(Array.from(miscDomain.ndenumerate(asNdArray([[1, 2], [3, 4]])))).toEqual([
      [[0, 0], 1], [[0, 1], 2], [[1, 0], 3], [[1, 1], 4],
    ]);
    expect(miscDomain.broadcast_shapes([2, 1], [1, 3])).toEqual([2, 3]);
    expect(Array.from(miscDomain.broadcast(asNdArray([1, 2]), asNdArray([[10], [20]])))).toEqual([
      [1, 10], [2, 10], [1, 20], [2, 20],
    ]);
    expect(Array.from(miscDomain.nditer([
      asNdArray([1, 2]),
      asNdArray([[10], [20]]),
    ]))).toEqual([[1, 10], [2, 10], [1, 20], [2, 20]]);
    expect(Array.from(miscDomain.nditer(asNdArray([[1, 2], [3, 4]]), { order: 'F' }))).toEqual([1, 3, 2, 4]);
    expect(miscDomain.i0(asNdArray([0])).item([0])).toBe(1);
    const previousBufferSize = miscDomain.setbufsize(1024);
    expect(miscDomain.getbufsize()).toBe(1024);
    miscDomain.setbufsize(previousBufferSize);
    expect(miscDomain.show_runtime().runtime.engine).toBe('node');

    for (const [name, implementation] of Object.entries(miscDomain)) {
      if (typeof implementation === 'function') {
        expect((core as Record<string, unknown>)[name]).toBe(implementation);
      }
    }
  });

  it('keeps the composition/stacking domain independent and barrel-compatible', () => {
    expect(P2_STACK_IMPORTS).not.toContain('./p2-core.js');
    expect(P2_STACK_IMPORTS).not.toContain('./p2-misc-compat.js');
    expect(P2_STACK_IMPORTS.some(
      (specifier) => /^\.\/p2-(?!internal\.js$|indexing\.js$)/.test(specifier),
    )).toBe(false);
    expect(stackDomain).not.toHaveProperty('atLeast3d');
    expect(stackDomain).not.toHaveProperty('splitOnAxis');

    const nested = stackDomain.block([
      [asNdArray([[1]]), asNdArray([[2]])],
      [asNdArray([[3]]), asNdArray([[4]])],
    ]);
    expect(nested.shape).toEqual([2, 2]);
    expect(Array.from(nested.toF64Array())).toEqual([1, 2, 3, 4]);
    expect(() => stackDomain.block([])).toThrow(/block requires non-empty arrays/i);

    const left = asNdArray([1, 2]);
    const right = asNdArray([3, 4]);
    const depthStacked = stackDomain.dstack([left, right]);
    expect(depthStacked.shape).toEqual([1, 2, 2]);
    expect(Array.from(depthStacked.toF64Array())).toEqual([1, 3, 2, 4]);
    const scalarDepthStacked = stackDomain.dstack([asNdArray(1), asNdArray(2)]);
    expect(scalarDepthStacked.shape).toEqual([1, 1, 2]);
    expect(Array.from(scalarDepthStacked.toF64Array())).toEqual([1, 2]);
    expect(stackDomain.dstack([asNdArray([[1], [2]]), asNdArray([[3], [4]])]).shape).toEqual([2, 1, 2]);
    expect(() => stackDomain.dstack([])).toThrow(/need at least one array/i);

    const columns = stackDomain.columnStack([left, right]);
    expect(columns.shape).toEqual([2, 2]);
    expect(Array.from(columns.toF64Array())).toEqual([1, 3, 2, 4]);
    expect(Array.from(stackDomain.columnStack([
      asNdArray([[1], [2]]), asNdArray([[3], [4]]),
    ]).toF64Array())).toEqual([1, 3, 2, 4]);
    expect(() => stackDomain.columnStack([])).toThrow(/need at least one array/i);
    expect(() => stackDomain.columnStack([asNdArray([[[1]]])])).toThrow(/1-D or 2-D/i);

    const rows = stackDomain.rowStack([left, right]);
    expect(rows.shape).toEqual([2, 2]);
    expect(Array.from(rows.toF64Array())).toEqual([1, 2, 3, 4]);

    const matrix = asNdArray([[1, 2], [3, 4]]);
    const verticalByIndex = stackDomain.vsplit(matrix, [1]);
    expect(verticalByIndex.map((part) => Array.from(part.toF64Array()))).toEqual([[1, 2], [3, 4]]);
    expect(stackDomain.vsplit(matrix, 2).map((part) => part.shape)).toEqual([[1, 2], [1, 2]]);
    expect(() => stackDomain.vsplit(asNdArray([1]), 1)).toThrow(/2 or more dimensions/i);

    const horizontalByIndex = stackDomain.hsplit(matrix, [1]);
    expect(horizontalByIndex.map((part) => Array.from(part.toF64Array()))).toEqual([[1, 3], [2, 4]]);
    expect(stackDomain.hsplit(asNdArray([1, 2, 3, 4]), 2).map((part) => Array.from(part.toF64Array()))).toEqual([
      [1, 2], [3, 4],
    ]);

    const cube = asNdArray([[[1, 2, 3, 4]], [[5, 6, 7, 8]]]);
    const depthByIndex = stackDomain.dsplit(cube, [2]);
    expect(depthByIndex.map((part) => Array.from(part.toF64Array()))).toEqual([
      [1, 2, 5, 6], [3, 4, 7, 8],
    ]);
    expect(stackDomain.dsplit(cube, 2).map((part) => part.shape)).toEqual([[2, 1, 2], [2, 1, 2]]);
    expect(() => stackDomain.dsplit(matrix, 1)).toThrow(/3 or more dimensions/i);

    const unstacked = stackDomain.unstack(matrix, -1);
    expect(unstacked.map((part) => Array.from(part.toF64Array()))).toEqual([[1, 3], [2, 4]]);
    const withoutIndexAxis = {
      ndim: matrix.ndim,
      shape: matrix.shape,
      take: matrix.take.bind(matrix),
    } as unknown as import('../../js/p2-internal.js').NdArrayLike;
    expect(stackDomain.unstack(withoutIndexAxis, 1).map((part) => Array.from(part.toF64Array()))).toEqual([
      [1, 3], [2, 4],
    ]);

    for (const [name, implementation] of Object.entries(stackDomain)) {
      if (typeof implementation === 'function') {
        expect((core as Record<string, unknown>)[name]).toBe(implementation);
      }
    }
  });

  it('keeps the statistics domain independent and barrel-compatible', () => {
    expect(P2_STATS_IMPORTS).not.toContain('./p2-core.js');
    expect(P2_STATS_INTERNAL_IMPORTS).not.toContain('./p2-core.js');
    expect(statsDomain).not.toHaveProperty('minMaxNumbers');

    const input = asNdArray([1, 2, 1, 3]);
    expect(Array.from(statsDomain.unique(input).toF64Array())).toEqual([1, 2, 3]);
    expect(statsDomain.unique(asNdArray([-0, 0])).shape).toEqual([1]);
    expect(statsDomain.quantile(input, 0.5)).toBe(1.5);
    expect(statsDomain.quantile(asNdArray([1, Number.NaN]), 0)).toBeNaN();
    expect(() => statsDomain.quantile(input, Number.NaN)).toThrow(/quantile q must be in \[0, 1\]/i);
    expect(() => statsDomain.nanquantile(input, 2)).toThrow(/quantile q must be in \[0, 1\]/i);
    expect((statsDomain.nanquantile(input, []) as typeof input).shape).toEqual([0]);
    expect((statsDomain.nanquantile(asNdArray([[1, Number.NaN], [3, 4]]), [], 0) as typeof input).shape).toEqual([0, 2]);
    const scalarAxes = asNdArray([1, Number.NaN]);
    const noAxisVar = statsDomain.nanvar(scalarAxes, { axis: [] }) as typeof scalarAxes;
    expect(noAxisVar.shape).toEqual([2]);
    expect(noAxisVar.item([0])).toBe(0);
    expect(noAxisVar.item([1])).toBeNaN();
    expect(Array.from((statsDomain.nanprod(scalarAxes, { axis: [] }) as typeof scalarAxes).toF64Array())).toEqual([1, 1]);
    const emptyColumn = asNdArray([[], []]);
    expect((statsDomain.nanvar(emptyColumn, { axis: 0 }) as typeof input).shape).toEqual([0]);
    expect((statsDomain.nanprod(emptyColumn, { axis: 0 }) as typeof input).shape).toEqual([0]);
    expect((statsDomain.nanquantile(emptyColumn, 0.5, 0) as typeof input).shape).toEqual([0]);
    expect((statsDomain.nanquantile(emptyColumn, [0.25, 0.75], 0) as typeof input).shape).toEqual([2, 0]);
    expect(statsDomain.nancumsum(emptyColumn, { axis: 0 }).shape).toEqual([2, 0]);
    expect(statsDomain.ptp(asNdArray([1, Number.NaN]))).toBeNaN();
    expect(() => statsDomain.digitize(asNdArray([1]), asNdArray([0, 2, 1]))).toThrow(/monotonically/i);
    expect(Array.from(statsDomain.digitize(asNdArray([Number.NaN]), asNdArray([0, 1])).toF64Array())).toEqual([2]);
    expect(() => statsDomain.histogram_bin_edges(asNdArray([1, 2]), [0, 2, 1])).toThrow(/monotonically/i);
    expect(() => statsDomain.histogram(input, 2, [0, Number.POSITIVE_INFINITY])).toThrow(/finite bounds/i);
    expect(() => statsDomain.histogram_bin_edges(input, 2, [Number.NEGATIVE_INFINITY, 1])).toThrow(/finite bounds/i);
    expect(() => statsDomain.histogramdd(asNdArray([[1, 2]]), [2.5, 2])).toThrow(/positive safe integer/i);
    expect(() => statsDomain.histogramdd(asNdArray([[1, 2]]), [1_000_000, 1_000_000])).toThrow(/temporary per-array limit/i);
    expect(() => statsDomain.histogramdd(asNdArray([[1, 2]]), 2, [[0, 1]])).toThrow(/one \[min, max\] pair per dimension/i);
    expect(Array.from(statsDomain.anyWithAxis(asNdArray([[0, 1], [0, 0]]), { axis: 0 }).toF64Array())).toEqual([0, 1]);
    expect(Array.from(statsDomain.histogram(input, 2).hist.toF64Array())).toEqual([2, 2]);
    const partitioned = statsDomain.partition(asNdArray([[3, 1], [4, 1]]), -2);
    expect(Array.from(partitioned.toF64Array())).toEqual([1, 1, 3, 4]);
    expect(partitioned.shape).toEqual([4]);
    expect(Array.from(statsDomain.argpartition(asNdArray([3, 1, 4, 1]), 1).toF64Array())).toEqual([1, 3, 0, 2]);
    expect(Array.from(statsDomain.lexsort([
      asNdArray([2, 1, 2, 1]),
      asNdArray([1, 1, 0, 0]),
    ]).toF64Array())).toEqual([3, 2, 1, 0]);
    expect(statsDomain.lexsort([]).shape).toEqual([0]);
    expect(() => statsDomain.partition(asNdArray([]), 0)).toThrow(/kth\(=0\) out of bounds/i);
    expect(() => statsDomain.lexsort([asNdArray([1]), asNdArray([1, 2])])).toThrow(/same length/i);
    expect(() => statsDomain.partition(input, 1.5)).toThrow(/kth must be a safe integer/i);
    expect(() => statsDomain.argpartition(input, Number.NaN)).toThrow(/kth must be a safe integer/i);
    const specialSort = asNdArray([Number.NaN, 1, -0, 0, -1]);
    expect(Array.from(statsDomain.partition(specialSort, 1).toF64Array())).toEqual([
      -1, -0, Number.NaN, 1, 0,
    ]);
    expect(Array.from(statsDomain.argpartition(specialSort, 1).toF64Array())).toEqual([4, 2, 0, 1, 3]);
    expect(Array.from(statsDomain.lexsort([specialSort]).toF64Array())).toEqual([4, 2, 3, 1, 0]);
    expect(Array.from(statsDomain.lexsort([
      asNdArray([2, Number.NaN, 1]),
      asNdArray([0, 0, 0]),
    ]).toF64Array())).toEqual([2, 0, 1]);
    expect(Array.from(statsDomain.sortComplex(asNdArray([3, 1, 2])).toF64Array())).toEqual([1, 2, 3]);
    const sortedSpecial = statsDomain.sortComplex(asNdArray([Number.NaN, 1, -0, 0]));
    expect(Array.from(sortedSpecial.toF64Array()).slice(0, 3)).toEqual([-0, 0, 1]);
    expect(sortedSpecial.item([3])).toBeNaN();

    for (const [name, implementation] of Object.entries(statsDomain)) {
      if (typeof implementation === 'function') {
        expect((core as Record<string, unknown>)[name]).toBe(implementation);
      }
    }
  });

  it('keeps the random domain independent and barrel-compatible', () => {
    expect(P2_RANDOM_IMPORTS).not.toContain('./p2-core.js');
    expect(P2_CORE_SOURCE).not.toMatch(/export const random\s*=/);
    expect(P2_CORE_SOURCE).not.toMatch(/export class Generator\s*\{/);
    expect(randomDomain.random).toBe(core.random);
    expect(randomDomain.Generator).toBe(core.Generator);
    expect(randomDomain.default_rng).toBe(core.default_rng);

    const rng = randomDomain.default_rng(42);
    expect(rng.random([2, 2]).shape).toEqual([2, 2]);
    expect(randomDomain.random.rand(2).shape).toEqual([2]);

    // Exercise the optional native random kernel path as well as the small-array fallback.
    const large = randomDomain.random.rand(8193);
    expect(large.shape).toEqual([8193]);
    expect(Number.isFinite(large.item([8192]))).toBe(true);
  });

  it('validates coordinate mode and order before choosing an optional kernel', () => {
    const coordinates = [[0], [1]];
    const dims = [2, 2];

    expect(() => indexing.ravel_multi_index(
      coordinates,
      dims,
      'invalid' as never,
    )).toThrow(/mode must be 'raise', 'wrap', or 'clip'/i);
    expect(() => indexing.ravel_multi_index(
      coordinates,
      dims,
      'raise',
      'invalid' as never,
    )).toThrow(/order must be 'C' or 'F'/i);
    expect(() => indexing.unravel_index(
      [0],
      dims,
      'invalid' as never,
    )).toThrow(/order must be 'C' or 'F'/i);
  });
});
