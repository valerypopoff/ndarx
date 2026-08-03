/**
 * Benchmarks: Current reduction throughput at large sizes (C.1)
 *
 * Measures the current adaptive sumAll, meanAll, minAll, and maxAll kernels.
 * A native build with multiple Rayon workers may use parallel reduction above
 * its operation-specific threshold; a one-worker or unsupported path remains
 * scalar. This file does not claim to compare parallel and scalar kernels.
 *
 * Note: 100M float64 = 800 MB — allocation may take a moment on first run.
 */
import { bench, describe } from 'vitest';
import { ones, arange } from '../js/experimental.js';

// Pre-allocate once to avoid measuring allocation time
const arr1M   = ones([1_000_000]);
const arr10M  = ones([10_000_000]);
const arr100M = ones([100_000_000]);

// Also test with arange (non-constant values, harder for CPU prefetch)
const range1M  = arange(1_000_000);
const range10M = arange(10_000_000);

// ---------------------------------------------------------------------------
// sumAll — current adaptive kernel throughput
// ---------------------------------------------------------------------------

describe('reduction-throughput — sumAll (ones, current adaptive kernel)', () => {
  bench('1M elements', () => {
    arr1M.sumAll();
  });

  bench('10M elements', () => {
    arr10M.sumAll();
  });

  bench('100M elements', () => {
    arr100M.sumAll();
  });
});

describe('reduction-throughput — sumAll (arange, current adaptive kernel)', () => {
  bench('1M elements', () => {
    range1M.sumAll();
  });

  bench('10M elements', () => {
    range10M.sumAll();
  });
});

// ---------------------------------------------------------------------------
// meanAll — current adaptive kernel plus final division
// ---------------------------------------------------------------------------

describe('reduction-throughput — meanAll (ones, current adaptive kernel)', () => {
  bench('1M elements', () => {
    arr1M.meanAll();
  });

  bench('10M elements', () => {
    arr10M.meanAll();
  });

  bench('100M elements', () => {
    arr100M.meanAll();
  });
});

// ---------------------------------------------------------------------------
// minAll / maxAll — current adaptive comparison kernels
// ---------------------------------------------------------------------------

describe('reduction-throughput — minAll (current adaptive kernel)', () => {
  bench('1M elements', () => {
    arr1M.minAll();
  });

  bench('10M elements', () => {
    arr10M.minAll();
  });
});

describe('reduction-throughput — maxAll (current adaptive kernel)', () => {
  bench('1M elements', () => {
    arr1M.maxAll();
  });

  bench('10M elements', () => {
    arr10M.maxAll();
  });
});
