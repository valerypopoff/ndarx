// Raw sensor packets -> owned vector of all finite readings in row order.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setImmediate as turn } from 'node:timers/promises';

const peer = process.argv[2];
const rows = 4096, width = 8, rounds = Number(process.argv[3] ?? 512);
assert(Number.isSafeInteger(rounds) && rounds > 0 && rounds % 2 === 0);
const mixed = process.argv[4] === 'mixed';
const sizes = mixed ? [128, 4096, 1024, 8192, 4095, 4096] : [rows, rows];
const fixtures = sizes.map((size, k) => {
  const input = Float64Array.from({ length: size * width }, (_, i) => {
    const keep = mixed ? (i * 37 % 100) < [100, 75, 0, 90, 10, 50][k] : (i + k) % 4;
    return keep ? (i % 17 ? i / 3 : -0) : (i % 3 ? Infinity : NaN);
  });
  return { input, original: input.slice(), expected: input.filter(Number.isFinite) };
});

async function prepare() {
  const [tier, mode] = peer.split('-');
  if (tier === 'native' || tier === 'wasm') {
    process.env.NDARX_FORCE_WASM = tier === 'wasm' ? '1' : '0';
    const np = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
    assert.equal(np.tier, tier);
    if (mode === 'direct') return np.filterFiniteFloat64;
    assert.equal(mode, undefined);
    return input => np.withFloat64Scope(s => {
      const a = s.from(input, [input.length / width, width]);
      return s.read(s.booleanMask(a, s.isfinite(a)));
    });
  }
  if (peer === 'js') return input => {
    let count = 0;
    for (let i = 0; i < input.length; i++) if (Number.isFinite(input[i])) count++;
    const output = new Float64Array(count);
    for (let i = 0, j = 0; i < input.length; i++) if (Number.isFinite(input[i])) output[j++] = input[i];
    return output;
  };
  if (peer === 'numpy-ts') {
    const np = await import('numpy-ts');
    return input => {
      const a = np.frombuffer(input.buffer, 'float64', input.length, input.byteOffset);
      let mask, out;
      try {
        mask = np.isfinite(a);
        out = np.extract(mask, a);
        return new Float64Array(out.tobytes());
      } finally {
        out?.dispose();
        mask?.dispose();
        a.dispose();
      }
    };
  }
  assert.equal(peer, 'pyodide');
  const { loadBenchmarkNumpy } = await import('../pyodide-runtime.mjs');
  const { py } = await loadBenchmarkNumpy();
  return py.runPython(`
import numpy as np
from pyodide.ffi import to_js
def clean(input):
    x = np.asarray(input.to_py())
    return to_js(x[np.isfinite(x)])
clean`);
}

const run = await prepare(), times = [];
const held = run(fixtures[0].input);
for (let i = -32; i < rounds; i++) {
  if (i % 8 === 0) await turn();
  const { input, expected } = fixtures[(i + 32) % fixtures.length];
  const start = performance.now();
  const output = run(input);
  if (i >= 0) times.push(performance.now() - start);
  assert(output instanceof Float64Array);
  assert.notEqual(held.buffer, output.buffer);
  assert.deepEqual(output, expected);
}
assert.deepEqual(held, fixtures[0].expected);
for (const f of fixtures) assert.deepEqual(f.input, f.original);
times.sort((a, b) => a - b);
console.log(JSON.stringify({ peer, task: 'clean', node: process.version, rows: mixed ? sizes : rows, rounds,
  median: times[rounds / 2 - 1], p95: times[Math.ceil(rounds * .95) - 1],
  peak: process.resourceUsage().maxRSS / 1024, errors: [0], pass: true }));
