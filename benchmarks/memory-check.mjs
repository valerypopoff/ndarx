/**
 * Memory Usage Check (C.4)
 *
 * Measures peak RSS (Resident Set Size) for three scenarios:
 *   1. 10K successive array creations
 *   2. Chain of 100 operations on 1M-element array
 *   3. 1000 view operations (Arc ref count overhead)
 *
 * Run with: node --expose-gc benchmarks/memory-check.mjs
 *
 * Requires a built native addon (npm run build first).
 */

import { fileURLToPath, pathToFileURL } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Load the compiled JS module (use pathToFileURL for Windows compatibility)
// The root index.js is the NAPI-RS platform loader; js/index.ts is TS source only.
const indexPath = join(__dirname, '..', 'index.js');
const { zeros, ones, arange, add, array } = await import(
  pathToFileURL(indexPath).href
);

// ---- Helpers ----------------------------------------------------------------

function rssKB() {
  return Math.round(process.memoryUsage().rss / 1024);
}

function gc() {
  if (typeof globalThis.gc === 'function') {
    globalThis.gc();
    globalThis.gc(); // twice to handle generational GC
  }
}

function measure(label, fn) {
  gc();
  const before = rssKB();
  fn();
  gc();
  const after = rssKB();
  const delta = after - before;
  console.log(`${label}:`);
  console.log(`  RSS before: ${before} KB`);
  console.log(`  RSS after:  ${after} KB`);
  console.log(`  Delta:      ${delta >= 0 ? '+' : ''}${delta} KB`);
  console.log();
  return { before, after, delta };
}

// ---- Scenario 1: 10K successive array creations ----------------------------

console.log('=== Scenario 1: 10K successive array creations ===\n');

// Warm up
zeros([100]);
gc();

measure('10K zeros([100]) creations (no refs kept)', () => {
  for (let i = 0; i < 10_000; i++) {
    zeros([100]);
  }
});

// Hold refs to prevent GC
const held = [];
measure('10K zeros([100]) creations (refs held)', () => {
  for (let i = 0; i < 10_000; i++) {
    held.push(zeros([100]));
  }
});
held.length = 0; // release
gc();

// ---- Scenario 2: Chain of 100 operations on 1M-element array ---------------

console.log('=== Scenario 2: Chain of 100 operations on 1M-element array ===\n');

gc();
const baseArr = ones([1_000_000]);
const baseKB = rssKB();
console.log(`After creating 1M array: ${baseKB} KB RSS\n`);

measure('100 chained add operations (intermediates discarded)', () => {
  let a = baseArr;
  for (let i = 0; i < 100; i++) {
    a = add(a, ones([1_000_000]));
    // intentionally discard intermediates; GC should reclaim
  }
  // final result goes out of scope here
});

// ---- Scenario 3: 1000 view operations (Arc ref count overhead) -------------

console.log('=== Scenario 3: 1000 view operations ===\n');

const src = arange(1_000_000);
gc();

// Views: reshape, transpose, sliceAxis — all zero-copy
measure('1000 reshape views (held)', () => {
  const views = [];
  for (let i = 0; i < 1000; i++) {
    views.push(src.reshape([1000, 1000]));
  }
  // views held until end of function
});

measure('1000 transpose views (held)', () => {
  const base2d = src.reshape([1000, 1000]);
  const views = [];
  for (let i = 0; i < 1000; i++) {
    views.push(base2d.T);
  }
});

measure('1000 sliceAxis views (held)', () => {
  const views = [];
  for (let i = 0; i < 1000; i++) {
    views.push(src.sliceAxis(0, i % 500, (i % 500) + 100));
  }
});

// ---- Summary ----------------------------------------------------------------

console.log('=== Summary ===');
console.log('Final RSS:', rssKB(), 'KB');
console.log('(Run with --expose-gc for accurate GC-forced measurements)');
if (typeof globalThis.gc !== 'function') {
  console.warn('\nWARNING: --expose-gc not passed. GC measurements may be inaccurate.');
  console.warn('Run: node --expose-gc benchmarks/memory-check.mjs');
}
