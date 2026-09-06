/**
 * Benchmarks: Linear algebra operations (dot, matmul).
 *
 * Covers: 1D dot, 2D matmul at various matrix sizes
 * Sizes: 10×10 to 1000×1000
 *
 * Keep this supported-root Vitest inventory unchanged. Local rectangular,
 * batched, stepped and transposed allocating matmul probes live in
 * layout-diagnostics.mjs, with explicit stable/experimental/raw support and
 * bounded finalizer-aware batches. Run `npm run bench:layout -- --list`.
 */
import { bench, describe } from 'vitest';
import { arange, dot, matmul } from '../js/index.js';

// 1D vectors
const vec100 = arange(100);
const vec500 = arange(500);
const vec1000 = arange(1000);
const vec10000 = arange(10000);

// 2D matrices
const mat10 = arange(100).reshape([10, 10]);
const mat50 = arange(2500).reshape([50, 50]);
const mat100 = arange(10000).reshape([100, 100]);
const mat500 = arange(250000).reshape([500, 500]);
const mat1000 = arange(1000000).reshape([1000, 1000]);

describe('dot — 1D inner product', () => {
  bench('100', () => {
    dot(vec100, vec100);
  });
  bench('1K', () => {
    dot(vec1000, vec1000);
  });
  bench('10K', () => {
    dot(vec10000, vec10000);
  });
});

describe('matmul — 2D × 2D', () => {
  bench('10×10', () => {
    matmul(mat10, mat10);
  });
  bench('50×50', () => {
    matmul(mat50, mat50);
  });
  bench('100×100', () => {
    matmul(mat100, mat100);
  });
  bench('500×500', () => {
    matmul(mat500, mat500);
  });
});

describe('matmul — large (1000×1000)', () => {
  bench('1000×1000', () => {
    matmul(mat1000, mat1000);
  });
});

describe('dot — 2D × 1D (matrix-vector)', () => {
  bench('100×100 · 100', () => {
    dot(mat100, vec100);
  });
  bench('500×500 · 500', () => {
    dot(mat500, vec500);
  });
});
