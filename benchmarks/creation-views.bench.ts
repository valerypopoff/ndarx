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
import { zeros, arange, linspace, array, full } from '../js/experimental.js';

// Keep large-allocation cases bounded so the full `npm run bench` suite does
// not exhaust native memory under long adaptive runs.
const LARGE_ALLOC_OPTS = { iterations: 16, warmupIterations: 2 };
const LARGE_COPY_OPTS = { iterations: 10, warmupIterations: 1 };
const SAFE_BENCH_OPTS = { time: 80, warmupTime: 0 };
const safeBench = (
  name: string,
  fn: () => void,
  opts: Record<string, number> = {},
) => bench(name, fn, { ...SAFE_BENCH_OPTS, ...opts });


// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------

describe('Creation — zeros', () => {
  safeBench('10 elements', () => {
    zeros([10]);
  });
  safeBench('1K elements', () => {
    zeros([1000]);
  });
  safeBench('256K elements', () => {
    zeros([262_144]);
  }, LARGE_ALLOC_OPTS);
});

describe('Creation — arange', () => {
  safeBench('10 elements', () => {
    arange(10);
  });
  safeBench('1K elements', () => {
    arange(1000);
  });
  safeBench('256K elements', () => {
    arange(262_144);
  }, LARGE_ALLOC_OPTS);
});

describe('Creation — linspace', () => {
  safeBench('10 elements', () => {
    linspace(0, 1, 10);
  });
  safeBench('1K elements', () => {
    linspace(0, 1, 1000);
  });
  safeBench('256K elements', () => {
    linspace(0, 1, 262_144);
  }, LARGE_ALLOC_OPTS);
});

describe('Creation — array (from JS data)', () => {
  const data10 = Array.from({ length: 10 }, (_, i) => i);
  const data1k = Array.from({ length: 1000 }, (_, i) => i);
  const data100k = Array.from({ length: 100_000 }, (_, i) => i);

  safeBench('10 elements', () => {
    array(data10, [10]);
  });
  safeBench('1K elements', () => {
    array(data1k, [1000]);
  });
  safeBench('100K elements', () => {
    array(data100k, [100_000]);
  });
});

// ---------------------------------------------------------------------------
// Small-array FFI overhead (the "honesty" benchmark)
// ---------------------------------------------------------------------------

describe('FFI overhead — tiny arrays', () => {
  safeBench('zeros([1])', () => {
    zeros([1]);
  });
  safeBench('zeros([])', () => {
    zeros([]);
  });
  safeBench('arange(1)', () => {
    arange(1);
  });
  safeBench('full([], 42)', () => {
    full([], 42);
  });
});

describe('FFI overhead — property access on small array', () => {
  const small = arange(10);
  safeBench('shape getter', () => {
    void small.shape;
  });
  safeBench('dtype getter', () => {
    void small.dtype;
  });
  safeBench('size getter', () => {
    void small.size;
  });
  safeBench('item([0])', () => {
    small.item([0]);
  });
});

// ---------------------------------------------------------------------------
// View operations (zero-copy)
// ---------------------------------------------------------------------------

describe('View — transpose', () => {
  const mat = arange(10000).reshape([100, 100]);
  safeBench('100×100', () => {
    void mat.T;
  });
});

describe('View — reshape', () => {
  const arr = arange(10000);
  safeBench('10K → 100×100', () => {
    arr.reshape([100, 100]);
  });
  safeBench('10K → 10×10×100', () => {
    arr.reshape([10, 10, 100]);
  });
});

describe('View — sliceAxis', () => {
  const arr = arange(100000);
  safeBench('100K[::2]', () => {
    arr.sliceAxis(0, null, null, 2);
  });
  safeBench('100K[1000:2000]', () => {
    arr.sliceAxis(0, 1000, 2000);
  });
});

// ---------------------------------------------------------------------------
// Copy operations
// ---------------------------------------------------------------------------

describe('Copy — copy()', () => {
  const arr1k = arange(1000);
  const arr256k = arange(262_144);
  safeBench('1K', () => {
    arr1k.copy();
  });
  safeBench('256K', () => {
    arr256k.copy();
  }, LARGE_COPY_OPTS);
});

describe('Copy — flatten()', () => {
  const mat = arange(10000).reshape([100, 100]).T;
  safeBench('100×100 transposed', () => {
    mat.flatten();
  });
});

describe('Copy — astype float64→int32', () => {
  const arr = arange(10000);
  safeBench('10K', () => {
    arr.astype('int32');
  });
});
