/**
 * Benchmarks: Dtype overhead — int32 vs float64 (C.1)
 *
 * Compares elementwise add for int32 vs float64 at sizes 1K, 100K, 10M.
 * Since ndarx converts integer dtypes to f64 for computation, int32 incurs
 * an encode/decode round-trip. This benchmark quantifies that overhead.
 */
import { bench, describe } from 'vitest';
import { array, ones, add, addScalar, multiply } from '../js/experimental.js';

const sizes = [1_000, 100_000, 10_000_000] as const;
const labels = ['1K', '100K', '10M'] as const;

// Pre-allocate float64 arrays
const f64Arrays = sizes.map((n) => ({
  a: array(Array.from({ length: n }, (_, i) => i % 1000), [n], 'float64'),
  b: ones([n], 'float64' as any),
}));

// Pre-allocate int32 arrays (same values)
const i32Arrays = sizes.map((n) => ({
  a: array(Array.from({ length: n }, (_, i) => i % 1000), [n], 'int32'),
  b: array(Array.from({ length: n }, () => 1), [n], 'int32'),
}));

// ---------------------------------------------------------------------------
// add (array + array)
// ---------------------------------------------------------------------------

describe('dtype-overhead — add float64', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      add(f64Arrays[i].a, f64Arrays[i].b);
    });
  }
});

describe('dtype-overhead — add int32', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      add(i32Arrays[i].a, i32Arrays[i].b);
    });
  }
});

// ---------------------------------------------------------------------------
// addScalar (array + scalar)
// ---------------------------------------------------------------------------

describe('dtype-overhead — addScalar float64', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      addScalar(f64Arrays[i].a, 1.0);
    });
  }
});

describe('dtype-overhead — addScalar int32', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      addScalar(i32Arrays[i].a, 1);
    });
  }
});

// ---------------------------------------------------------------------------
// multiply (array × array)
// ---------------------------------------------------------------------------

describe('dtype-overhead — multiply float64', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      multiply(f64Arrays[i].a, f64Arrays[i].b);
    });
  }
});

describe('dtype-overhead — multiply int32', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      multiply(i32Arrays[i].a, i32Arrays[i].b);
    });
  }
});
