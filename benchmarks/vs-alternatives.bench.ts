// @ts-nocheck
/**
 * Benchmarks: ndarx vs ndarray-ops vs numjs vs plain Float64Array loop.
 *
 * Operations covered:
 *   - elementwise add  (float64, array + array)
 *   - elementwise multiply (float64, array × array)
 *   - sum reduction    (float64, all elements)
 *   - matrix multiply  (float64, square NxN)
 *
 * Libraries compared:
 *   ndarx       — this library (Rust core via napi-rs); allocates output each call
 *   ndarray-ops — scijs ndarray ecosystem (TypedArray-backed); uses pre-alloc output (idiomatic)
 *   numjs       — NumPy-like JS library (nicolaspanel/numjs); allocates output each call
 *   Float64Array — plain JS typed-array loop (zero-dependency baseline)
 */
import { bench, describe } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const ndarray = require('ndarray');
const ops = require('ndarray-ops');
const gemm = require('ndarray-gemm');
const nj = require('./numjs-numeric.cjs');

import { add, addInto, multiply, matmul, arange, zeros, sort, concatenate, cumsum } from '../js/experimental.js';

// ── helpers ──────────────────────────────────────────────────────────────────

function makeF64(n: number): Float64Array {
  const a = new Float64Array(n);
  for (let i = 0; i < n; i++) a[i] = i + 1;
  return a;
}

// ── elementwise add ───────────────────────────────────────────────────────────
//   ndarx: allocates new output on every call (cost is included)
//   ndarray-ops: writes into a pre-allocated output buffer (idiomatic usage)
//   Float64Array loop: writes into a pre-allocated output buffer

const addSizes = [1_000, 100_000, 1_000_000] as const;
const addLabels = ['1K', '100K', '1M'] as const;

// ndarx
const ndarxA = addSizes.map((n) => arange(n));
const ndarxB = addSizes.map((n) => arange(n));
const ndarxAddOut = addSizes.map((n) => zeros([n]));

// ndarray-ops
const ndA = addSizes.map((n) => ndarray(makeF64(n), [n]));
const ndB = addSizes.map((n) => ndarray(makeF64(n), [n]));
const ndAddOut = addSizes.map((n) => ndarray(new Float64Array(n), [n]));

// Float64Array
const rawA = addSizes.map((n) => makeF64(n));
const rawB = addSizes.map((n) => makeF64(n));
const rawAddOut = addSizes.map((n) => new Float64Array(n));

// numjs
const njA = addSizes.map((n) => nj.arange(n));
const njB = addSizes.map((n) => nj.arange(n));

describe('add — ndarx (allocates output)', () => {
  for (let i = 0; i < addSizes.length; i++) {
    bench(addLabels[i], () => {
      add(ndarxA[i], ndarxB[i]);
    });
  }
});

describe('add — ndarx (pooled output)', () => {
  for (let i = 0; i < addSizes.length; i++) {
    bench(addLabels[i], () => {
      add(ndarxA[i], ndarxB[i], { pooled: true });
    });
  }
});

describe('add — ndarx (pre-alloc out=)', () => {
  for (let i = 0; i < addSizes.length; i++) {
    bench(addLabels[i], () => {
      addInto(ndarxA[i], ndarxB[i], ndarxAddOut[i]);
    });
  }
});

describe('add — ndarray-ops (pre-alloc output)', () => {
  for (let i = 0; i < addSizes.length; i++) {
    bench(addLabels[i], () => {
      ops.add(ndAddOut[i], ndA[i], ndB[i]);
    });
  }
});

describe('add — numjs (allocates output)', () => {
  for (let i = 0; i < addSizes.length; i++) {
    bench(addLabels[i], () => {
      nj.add(njA[i], njB[i]);
    });
  }
});

describe('add — Float64Array loop (pre-alloc output)', () => {
  for (let i = 0; i < addSizes.length; i++) {
    const n = addSizes[i];
    bench(addLabels[i], () => {
      const a = rawA[i];
      const b = rawB[i];
      const out = rawAddOut[i];
      for (let j = 0; j < n; j++) out[j] = a[j] + b[j];
    });
  }
});

describe('multiply — ndarx (alloc output)', () => {
  for (let i = 0; i < addSizes.length; i++) {
    bench(addLabels[i], () => {
      multiply(ndarxA[i], ndarxB[i]);
    });
  }
});

// ── sum reduction ─────────────────────────────────────────────────────────────

const sumSizes = [100_000, 1_000_000, 10_000_000] as const;
const sumLabels = ['100K', '1M', '10M'] as const;

// ndarx
const ndarxS = sumSizes.map((n) => arange(n));

// ndarray-ops
const ndS = sumSizes.map((n) => ndarray(makeF64(n), [n]));

// Float64Array
const rawS = sumSizes.map((n) => makeF64(n));

// numjs
const njS = sumSizes.map((n) => nj.arange(n));

describe('sum — ndarx', () => {
  for (let i = 0; i < sumSizes.length; i++) {
    bench(sumLabels[i], () => {
      ndarxS[i].sumAll();
    });
  }
});

describe('sum — ndarray-ops', () => {
  for (let i = 0; i < sumSizes.length; i++) {
    bench(sumLabels[i], () => {
      ops.sum(ndS[i]);
    });
  }
});

describe('sum — numjs', () => {
  for (let i = 0; i < sumSizes.length; i++) {
    bench(sumLabels[i], () => {
      njS[i].sum();
    });
  }
});

describe('sum — Float64Array loop', () => {
  for (let i = 0; i < sumSizes.length; i++) {
    const n = sumSizes[i];
    bench(sumLabels[i], () => {
      let s = 0;
      const a = rawS[i];
      for (let j = 0; j < n; j++) s += a[j];
      return s; // prevent dead-code elimination
    });
  }
});

// ── matrix multiply ───────────────────────────────────────────────────────────

const matSizes = [64, 256, 512] as const;
const matLabels = ['64×64', '256×256', '512×512'] as const;

// ndarx (use non-zero data matching other libraries)
const ndarxMA = matSizes.map((n) => arange(n * n).reshape([n, n]));
const ndarxMB = matSizes.map((n) => arange(n * n).reshape([n, n]));

// ndarray-gemm
const ndMA = matSizes.map((n) => ndarray(makeF64(n * n), [n, n]));
const ndMB = matSizes.map((n) => ndarray(makeF64(n * n), [n, n]));
const ndMOut = matSizes.map((n) => ndarray(new Float64Array(n * n), [n, n]));

// Float64Array naive triple loop
const rawMA = matSizes.map((n) => makeF64(n * n));
const rawMB = matSizes.map((n) => makeF64(n * n));
const rawMOut = matSizes.map((n) => new Float64Array(n * n));

// numjs
const njMA = matSizes.map((n) => nj.arange(n * n).reshape(n, n));
const njMB = matSizes.map((n) => nj.arange(n * n).reshape(n, n));

describe('matmul — ndarx (alloc output)', () => {
  for (let i = 0; i < matSizes.length; i++) {
    bench(matLabels[i], () => {
      matmul(ndarxMA[i], ndarxMB[i]);
    });
  }
});

describe('matmul — ndarray-gemm (pre-alloc output)', () => {
  for (let i = 0; i < matSizes.length; i++) {
    bench(matLabels[i], () => {
      gemm(ndMOut[i], ndMA[i], ndMB[i]);
    });
  }
});

describe('matmul — numjs (alloc output)', () => {
  for (let i = 0; i < matSizes.length; i++) {
    bench(matLabels[i], () => {
      nj.dot(njMA[i], njMB[i]);
    });
  }
});

describe('matmul — Float64Array naive triple loop (pre-alloc output)', () => {
  for (let i = 0; i < matSizes.length; i++) {
    const n = matSizes[i];
    bench(matLabels[i], () => {
      const A = rawMA[i];
      const B = rawMB[i];
      const C = rawMOut[i];
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          let s = 0;
          for (let k = 0; k < n; k++) s += A[r * n + k] * B[k * n + c];
          C[r * n + c] = s;
        }
      }
    });
  }
});

// ── sort ──────────────────────────────────────────────────────────────────────

const sortSizes = [1_000, 100_000, 1_000_000] as const;
const sortLabels = ['1K', '100K', '1M'] as const;

// ndarx — must re-create unsorted array each iteration (sort is not in-place)
const ndarxSortSrc = sortSizes.map((n) => arange(n));

// numjs
const njSortSrc = sortSizes.map((n) => nj.arange(n));

// Float64Array — Array.prototype.sort on a TypedArray
const rawSort = sortSizes.map((n) => {
  const a = new Float64Array(n);
  for (let i = 0; i < n; i++) a[i] = n - i; // reverse order = worst case
  return a;
});

describe('sort — ndarx', () => {
  for (let i = 0; i < sortSizes.length; i++) {
    bench(sortLabels[i], () => {
      sort(ndarxSortSrc[i]);
    });
  }
});

describe('sort — Float64Array.sort', () => {
  for (let i = 0; i < sortSizes.length; i++) {
    bench(sortLabels[i], () => {
      Float64Array.from(rawSort[i]).sort();
    });
  }
});

// ── concatenate ───────────────────────────────────────────────────────────────

const concatSizes = [1_000, 100_000] as const;
const concatLabels = ['2×1K', '2×100K'] as const;

// ndarx
const ndarxConA = concatSizes.map((n) => arange(n));
const ndarxConB = concatSizes.map((n) => arange(n));

// Float64Array manual concat
const rawConA = concatSizes.map((n) => makeF64(n));
const rawConB = concatSizes.map((n) => makeF64(n));

describe('concat — ndarx', () => {
  for (let i = 0; i < concatSizes.length; i++) {
    bench(concatLabels[i], () => {
      concatenate([ndarxConA[i], ndarxConB[i]]);
    });
  }
});

describe('concat — Float64Array manual', () => {
  for (let i = 0; i < concatSizes.length; i++) {
    const n = concatSizes[i];
    bench(concatLabels[i], () => {
      const out = new Float64Array(n * 2);
      out.set(rawConA[i], 0);
      out.set(rawConB[i], n);
      return out;
    });
  }
});

// ── cumulative sum ────────────────────────────────────────────────────────────

const cumSizes = [1_000, 100_000, 1_000_000] as const;
const cumLabels = ['1K', '100K', '1M'] as const;

// ndarx
const ndarxCum = cumSizes.map((n) => arange(n));

// Float64Array running sum
const rawCum = cumSizes.map((n) => makeF64(n));
const rawCumOut = cumSizes.map((n) => new Float64Array(n));

describe('cumsum — ndarx', () => {
  for (let i = 0; i < cumSizes.length; i++) {
    bench(cumLabels[i], () => {
      cumsum(ndarxCum[i]);
    });
  }
});

describe('cumsum — Float64Array loop (pre-alloc)', () => {
  for (let i = 0; i < cumSizes.length; i++) {
    const n = cumSizes[i];
    bench(cumLabels[i], () => {
      const a = rawCum[i];
      const out = rawCumOut[i];
      out[0] = a[0];
      for (let j = 1; j < n; j++) out[j] = out[j - 1] + a[j];
      return out;
    });
  }
});
