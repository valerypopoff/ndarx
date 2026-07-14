/**
 * Benchmarks: Broadcasting operations.
 *
 * Covers various broadcast shape combos for binary ufuncs.
 */
import { bench, describe } from 'vitest';
import { arange, ones, add, multiply } from '../js/experimental.js';

// (N,) + scalar-like (1,)
const vec10k = arange(10000);
const scalar = ones([1]);

// (M, N) + (N,) — row broadcast
const mat100x100 = arange(10000).reshape([100, 100]);
const row100 = arange(100);

// (M, N) + (M, 1) — column broadcast
const col100 = arange(100).reshape([100, 1]);

// (M, 1, P) + (1, N, 1) — 3D broadcast
const a3d = arange(1000).reshape([10, 1, 100]);
const b3d = ones([1, 10, 1]);

describe('Broadcasting — add (N,) + (1,)', () => {
  bench('10K + scalar', () => {
    add(vec10k, scalar);
  });
});

describe('Broadcasting — add (M,N) + (N,)', () => {
  bench('100×100 + (100,)', () => {
    add(mat100x100, row100);
  });
});

describe('Broadcasting — add (M,N) + (M,1)', () => {
  bench('100×100 + (100,1)', () => {
    add(mat100x100, col100);
  });
});

describe('Broadcasting — multiply 3D', () => {
  bench('(10,1,100) × (1,10,1)', () => {
    multiply(a3d, b3d);
  });
});
