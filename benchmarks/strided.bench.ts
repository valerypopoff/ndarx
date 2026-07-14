/**
 * Benchmarks: Strided iteration overhead (C.1)
 *
 * Compares ufuncs on:
 *   - C-contiguous input (best case — stride == element size, no extra work)
 *   - F-contiguous input (transposed — stride jumps require gather)
 *   - Non-contiguous sliced input (e.g. every-other-element strides)
 *
 * This reveals how much overhead the strided iterator adds compared to a
 * simple contiguous memory scan.
 */
import { bench, describe } from 'vitest';
import { arange, add, sqrt } from '../js/experimental.js';

// ---------------------------------------------------------------------------
// Setup: C-contiguous, F-contiguous (transpose), non-contiguous (sliced)
// ---------------------------------------------------------------------------

// 1000×1000 = 1M elements
const N = 1000;
const base = arange(N * N).reshape([N, N]);

// C-contiguous: row-major, strides [1000, 1] (best case)
const cContig = base;

// F-contiguous (transpose): strides [1, 1000] — every row is a stride jump
const fContig = base.T;

// Non-contiguous slice: every-other-element along axis 0 → shape [500, 1000]
const strided = base.sliceAxis(0, null, null, 2);

// Smaller versions for higher iteration rate
const baseSmall = arange(100 * 100).reshape([100, 100]);
const cSmall = baseSmall;
const fSmall = baseSmall.T;
const stridedSmall = baseSmall.sliceAxis(0, null, null, 2);

// ---------------------------------------------------------------------------
// add (binary ufunc)
// ---------------------------------------------------------------------------

describe('strided — add 1M (1000×1000)', () => {
  bench('C-contiguous', () => {
    add(cContig, cContig);
  });
  bench('F-contiguous (transposed)', () => {
    add(fContig, fContig);
  });
  bench('strided slice (every-other row)', () => {
    add(strided, strided);
  });
});

describe('strided — add 10K (100×100)', () => {
  bench('C-contiguous', () => {
    add(cSmall, cSmall);
  });
  bench('F-contiguous (transposed)', () => {
    add(fSmall, fSmall);
  });
  bench('strided slice (every-other row)', () => {
    add(stridedSmall, stridedSmall);
  });
});

// ---------------------------------------------------------------------------
// sqrt (unary ufunc)
// ---------------------------------------------------------------------------

describe('strided — sqrt 1M (1000×1000)', () => {
  bench('C-contiguous', () => {
    sqrt(cContig);
  });
  bench('F-contiguous (transposed)', () => {
    sqrt(fContig);
  });
  bench('strided slice (every-other row)', () => {
    sqrt(strided);
  });
});

// ---------------------------------------------------------------------------
// sumAxis (reduction on axis)
// ---------------------------------------------------------------------------

describe('strided — sumAxis(0) on 1000×1000', () => {
  bench('C-contiguous', () => {
    cContig.sumAxis(0);
  });
  bench('F-contiguous (transposed)', () => {
    fContig.sumAxis(0);
  });
  bench('strided slice (every-other row)', () => {
    strided.sumAxis(0);
  });
});
