/**
 * Benchmarks: Reduction scalability — sumAll at large sizes (C.1)
 *
 * Measures sumAll on 1M, 10M, 100M elements to show whether the current
 * scalar reduction loop is acceptable or whether parallelism is needed.
 *
 * Also benchmarks prodAll and meanAll at scale to compare reduction kernels.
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
// sumAll — shows reduction loop throughput
// ---------------------------------------------------------------------------

describe('reduction-parallel — sumAll (ones)', () => {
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

describe('reduction-parallel — sumAll (arange, non-constant)', () => {
  bench('1M elements', () => {
    range1M.sumAll();
  });

  bench('10M elements', () => {
    range10M.sumAll();
  });
});

// ---------------------------------------------------------------------------
// meanAll — same loop, additional divide at end
// ---------------------------------------------------------------------------

describe('reduction-parallel — meanAll (ones)', () => {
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
// minAll / maxAll — branch-heavy loop
// ---------------------------------------------------------------------------

describe('reduction-parallel — minAll', () => {
  bench('1M elements', () => {
    arr1M.minAll();
  });

  bench('10M elements', () => {
    arr10M.minAll();
  });
});

describe('reduction-parallel — maxAll', () => {
  bench('1M elements', () => {
    arr1M.maxAll();
  });

  bench('10M elements', () => {
    arr10M.maxAll();
  });
});
