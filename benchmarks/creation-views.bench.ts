/**
 * Benchmarks: Array creation, slicing, transpose, reshape, and FFI overhead.
 *
 * Covers:
 * - Creation functions (zeros, ones, arange, linspace, array)
 * - View operations (transpose, reshape, sliceAxis)
 * - Small-array FFI overhead (critical: shows where native < pure JS)
 * - Copy operations (copy, flatten, astype)
 */
import { bench, describe } from 'vitest';
import { zeros, ones, arange, linspace, array, full } from '../js/index.js';

// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------

describe('Creation — zeros', () => {
  bench('10 elements', () => {
    zeros([10]);
  });
  bench('1K elements', () => {
    zeros([1000]);
  });
  bench('1M elements', () => {
    zeros([1_000_000]);
  });
});

describe('Creation — arange', () => {
  bench('10 elements', () => {
    arange(10);
  });
  bench('1K elements', () => {
    arange(1000);
  });
  bench('1M elements', () => {
    arange(1_000_000);
  });
});

describe('Creation — linspace', () => {
  bench('10 elements', () => {
    linspace(0, 1, 10);
  });
  bench('1K elements', () => {
    linspace(0, 1, 1000);
  });
  bench('1M elements', () => {
    linspace(0, 1, 1_000_000);
  });
});

describe('Creation — array (from JS data)', () => {
  const data10 = Array.from({ length: 10 }, (_, i) => i);
  const data1k = Array.from({ length: 1000 }, (_, i) => i);
  const data100k = Array.from({ length: 100_000 }, (_, i) => i);

  bench('10 elements', () => {
    array(data10, [10]);
  });
  bench('1K elements', () => {
    array(data1k, [1000]);
  });
  bench('100K elements', () => {
    array(data100k, [100_000]);
  });
});

// ---------------------------------------------------------------------------
// Small-array FFI overhead (the "honesty" benchmark)
// ---------------------------------------------------------------------------

describe('FFI overhead — tiny arrays', () => {
  bench('zeros([1])', () => {
    zeros([1]);
  });
  bench('zeros([])', () => {
    zeros([]);
  });
  bench('arange(1)', () => {
    arange(1);
  });
  bench('full([], 42)', () => {
    full([], 42);
  });
});

describe('FFI overhead — property access on small array', () => {
  const small = arange(10);
  bench('shape getter', () => {
    void small.shape;
  });
  bench('dtype getter', () => {
    void small.dtype;
  });
  bench('size getter', () => {
    void small.size;
  });
  bench('item([0])', () => {
    small.item([0]);
  });
});

// ---------------------------------------------------------------------------
// View operations (zero-copy)
// ---------------------------------------------------------------------------

describe('View — transpose', () => {
  const mat = arange(10000).reshape([100, 100]);
  bench('100×100', () => {
    void mat.T;
  });
});

describe('View — reshape', () => {
  const arr = arange(10000);
  bench('10K → 100×100', () => {
    arr.reshape([100, 100]);
  });
  bench('10K → 10×10×100', () => {
    arr.reshape([10, 10, 100]);
  });
});

describe('View — sliceAxis', () => {
  const arr = arange(100000);
  bench('100K[::2]', () => {
    arr.sliceAxis(0, null, null, 2);
  });
  bench('100K[1000:2000]', () => {
    arr.sliceAxis(0, 1000, 2000);
  });
});

// ---------------------------------------------------------------------------
// Copy operations
// ---------------------------------------------------------------------------

describe('Copy — copy()', () => {
  const arr1k = arange(1000);
  const arr1m = arange(1_000_000);
  bench('1K', () => {
    arr1k.copy();
  });
  bench('1M', () => {
    arr1m.copy();
  });
});

describe('Copy — flatten()', () => {
  const mat = arange(10000).reshape([100, 100]).T;
  bench('100×100 transposed', () => {
    mat.flatten();
  });
});

describe('Copy — astype float64→int32', () => {
  const arr = arange(10000);
  bench('10K', () => {
    arr.astype('int32');
  });
});
