/**
 * Controlled creation/views microbenchmark.
 *
 * Why this exists:
 * - `benchmarks/creation-views.bench.ts` can exhaust native memory under
 *   Vitest bench because repeated 1M allocations trigger lazy finalization.
 * - This script runs fixed iteration counts with forced GC between cases.
 *
 * Run (the script refuses to benchmark without exposed GC):
 *   node --expose-gc benchmarks/creation-views.microbench.mjs
 */

const usage = `Usage: node --expose-gc benchmarks/creation-views.microbench.mjs

Runs the fixed-iteration creation/view microbenchmark. No options are accepted.`;

const args = process.argv.slice(2);
if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
  console.log(usage);
  process.exit(0);
}
if (args.length !== 0) {
  console.error(`Unknown argument${args.length === 1 ? '' : 's'}: ${args.join(' ')}`);
  console.error(usage);
  process.exit(2);
}
if (typeof globalThis.gc !== 'function') {
  console.error(
    'global.gc is unavailable; rerun with: node --expose-gc benchmarks/creation-views.microbench.mjs',
  );
  process.exit(1);
}

const { zeros, arange, linspace, array, full } = await import('../dist/experimental.js');

function forceGc() {
  globalThis.gc();
  globalThis.gc();
}

function bench(
  label,
  fn,
  reps,
  warmup = Math.min(10, Math.max(2, Math.floor(reps / 20))),
) {
  for (let i = 0; i < warmup; i++) fn();
  forceGc();
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < reps; i++) fn();
  const dtMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const meanMs = dtMs / reps;
  const hz = 1000 / meanMs;
  console.log(`${label}: ${hz.toFixed(2)} hz (${meanMs.toFixed(4)} ms)`);
  forceGc();
}

console.log('== creation/views microbench (controlled reps) ==');

bench('zeros [10]', () => zeros([10]), 20000);
bench('zeros [1K]', () => zeros([1000]), 4000);
bench('zeros [1M]', () => zeros([1_000_000]), 40);

bench('arange 10', () => arange(10), 20000);
bench('arange 1K', () => arange(1000), 4000);
bench('arange 1M', () => arange(1_000_000), 40);

bench('linspace 10', () => linspace(0, 1, 10), 20000);
bench('linspace 1K', () => linspace(0, 1, 1000), 4000);
bench('linspace 1M', () => linspace(0, 1, 1_000_000), 40);

const data10 = Array.from({ length: 10 }, (_, i) => i);
const data1k = Array.from({ length: 1000 }, (_, i) => i);
const data100k = Array.from({ length: 100_000 }, (_, i) => i);
bench('array from JS 10', () => array(data10, [10]), 20000);
bench('array from JS 1K', () => array(data1k, [1000]), 2000);
bench('array from JS 100K', () => array(data100k, [100_000]), 60);

bench('ffi zeros([1])', () => zeros([1]), 100000);
bench('ffi zeros([])', () => zeros([]), 100000);
bench('ffi arange(1)', () => arange(1), 100000);
bench('ffi full([],42)', () => full([], 42), 100000);

const small = arange(10);
bench('ffi shape getter', () => {
  void small.shape;
}, 500000);
bench('ffi dtype getter', () => {
  void small.dtype;
}, 500000);
bench('ffi size getter', () => {
  void small.size;
}, 500000);
bench('ffi item([0])', () => {
  small.item([0]);
}, 500000);

const mat = arange(10000).reshape([100, 100]);
const arr10k = arange(10000);
const arr100k = arange(100000);
bench('view T on 100x100', () => {
  void mat.T;
}, 500000);
bench('view reshape 10K->100x100', () => {
  arr10k.reshape([100, 100]);
}, 300000);
bench('view reshape 10K->10x10x100', () => {
  arr10k.reshape([10, 10, 100]);
}, 300000);
bench('view sliceAxis 100K[::2]', () => {
  arr100k.sliceAxis(0, null, null, 2);
}, 300000);
bench('view sliceAxis 100K[1000:2000]', () => {
  arr100k.sliceAxis(0, 1000, 2000);
}, 300000);

const arr1k = arange(1000);
const arr1m = arange(1_000_000);
const matT = arange(10000).reshape([100, 100]).T;
bench('copy copy() 1K', () => {
  arr1k.copy();
}, 2000);
bench('copy copy() 1M', () => {
  arr1m.copy();
}, 40);
bench('copy flatten() 100x100 T', () => {
  matT.flatten();
}, 2000);
bench('copy astype int32 10K', () => {
  arr10k.astype('int32');
}, 2000);
