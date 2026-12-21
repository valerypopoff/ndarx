// Fresh process per backend and mode. Import arrays once outside the timed loop.
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';

const mode = process.argv[2];
assert(['allclose', 'isclose', 'first', 'mask', 'experimental'].includes(mode));
const legacy = mode === 'experimental';
const np = await import(legacy ? '../../dist/experimental.js' : '../../dist/index.js');
const n = 262144;
const values = Float64Array.from({ length: n }, (_, i) => (i % 1024) - 512);
const load = x => legacy ? np.array(Array.from(x), [n]) : np.fromFloat64Array(x, [n]);
const a = load(values);
const reference = values.map(x => x + 1e-10);
const b = load(reference);
reference[mode === 'first' ? 0 : n - 1] += 1;
const mismatch = load(reference);
const compare = mode === 'mask' ? y => np.all(np.isclose(a, y))
  : mode === 'isclose' ? y => np.isclose(a, y) : y => np.allclose(a, y);
const samples = [];
for (let i = -16; i < 128; i++) {
  if (i % 4 === 0) await turn();
  const match = mode !== 'first' && i % 2 === 0;
  const start = performance.now();
  const result = compare(match ? b : mismatch);
  if (i >= 0) samples.push((performance.now() - start) * 1000);
  if (mode === 'isclose') assert.equal(np.countNonzero(result), match ? n : n - 1);
  else assert.equal(result, match);
}
samples.sort((a,b) => a - b);
console.log(JSON.stringify({ mode, node: process.version, tier: process.env.NDARX_FORCE_WASM === '1' ? 'wasm' : 'native',
  medianUs: samples[63], p95Us: samples[121], peakMiB: process.resourceUsage().maxRSS / 1024 }));
