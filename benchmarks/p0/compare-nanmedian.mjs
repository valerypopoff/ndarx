// Run on the Node version under test. Supply two or three built package roots.
// For a single-CPU control, launch the parent with taskset on Linux.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

// Compare the last root with a worker-local glibc setting, leaving the
// other processes at the allocator default. Pin the parent with taskset.
const roots = process.argv.slice(2);
// Use --long before any allocator option for a sustained control.
const rounds = roots[0] === '--long' ? 16384 : 4096;
if (roots[0] === '--long') roots.shift();
const limited = roots[0] === '--two-arenas';
if (limited) {
  roots.shift();
  assert(process.platform === 'linux' && process.report.getReport().header.glibcVersionRuntime,
    '--two-arenas requires glibc Linux');
}
assert(roots.length === 2 || roots.length === 3,
  'expected prior and candidate roots, optionally with a third control');
const script = fileURLToPath(new URL('channel-calibration.mjs', import.meta.url));
const env = { ...process.env, NDARX_FORCE_WASM: '1', RAYON_NUM_THREADS: '1' };
if (limited) {
  assert(!/(^|:)glibc\.malloc\.arena_max=/.test(env.GLIBC_TUNABLES ?? ''),
    'unset glibc.malloc.arena_max before comparing arena counts');
  delete env.MALLOC_ARENA_MAX;
}
const environments = roots.map((_, i) => limited && i === roots.length - 1
  ? { ...env, MALLOC_ARENA_MAX: '2' } : env);
const orders = roots.length === 2 ? [[0, 1], [1, 0]] :
  [[2, 0, 1], [0, 2, 1], [0, 1, 2], [1, 0, 2], [1, 2, 0], [2, 1, 0]];
const runs = roots.map(() => []);
for (let pass = 0; pass < 12; pass++) {
  for (const index of orders[pass % orders.length]) {
    const result = JSON.parse(execFileSync(process.execPath,
      [script, 'wasm', roots[index], 'axis', 'median', String(rounds)],
      { env: environments[index], encoding: 'utf8' }));
    assert.equal(result.error, 0);
    assert.equal(result.rounds, rounds);
    runs[index].push(result);
  }
}

function median(values) {
  values.sort((a, b) => a - b);
  const middle = values.length / 2;
  return (values[middle - 1] + values[middle]) / 2;
}
// Preserve the pass pairing. A difference of medians can flip sign
// when Linux process peaks cluster at two different RSS levels.
function pairedPeaks(samples, baseline) {
  const delta = samples.map((sample, pass) => sample.peakMiB - baseline[pass].peakMiB);
  return {
    medianDeltaMiB: median(delta),
    lower: delta.filter(d => d < 0).length,
    higher: delta.filter(d => d > 0).length,
    pairs: delta.length,
  };
}
const summary = runs.map((samples, i) => ({
  root: roots[i],
  arenaMax: environments[i].MALLOC_ARENA_MAX ?? 'default',
  medianUs: median(samples.map(r => r.medianUs)),
  p95Us: median(samples.map(r => r.p95Us)),
  peakMiB: median(samples.map(r => r.peakMiB)),
  pairedPeakVsFirst: i ? pairedPeaks(samples, runs[0]) : undefined,
  runs: samples,
}));
console.log(JSON.stringify(summary, null, 2));
