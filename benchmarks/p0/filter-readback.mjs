// Isolate the Wasm boundary and the kernels used for fresh one-sided frames.
// Run in separate processes for each built adapter. Public workflow timings
// (including validation and cleanup) live in applications.mjs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';

const [directory = 'wasm-dist', flavor = 'ndarx_wasm_relaxed_simd'] = process.argv.slice(2);
const wasm = createRequire(import.meta.url)(resolve(directory, flavor + '.js'));
const n = 4096, bins = n / 2 + 1;
const samples = Float64Array.from({ length: n }, (_, i) =>
  Math.sin(2 * Math.PI * 17 * i / n) + 2 * Math.cos(2 * Math.PI * 50 * i / n));
const expected = Float64Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * 17 * i / n));
const snapshot = samples.slice();
const shape = Float64Array.of(n);
const gain = wasm.fromFloat64Array(new Float64Array(bins).fill(1).fill(0, 49, 52), Float64Array.of(bins));
const readings = { forward: [], gain: [], inverse: [], export: [], total: [] };
let held, error = 0;
try {
  for (let i = -128; i < 4096; i++) {
    if (i % 8 === 0) await turn();
    const start = performance.now();
    const input = wasm.fromFloat64Array(samples, shape);
    const [real, imag] = wasm.realSpectrum(input);
    const forward = performance.now();
    wasm.multiplyInto(real, gain, real);
    wasm.multiplyInto(imag, gain, imag);
    const weighted = performance.now();
    const frame = wasm.inverseRealSpectrum(real, imag, n);
    const inverse = performance.now();
    const output = frame.toF64TypedArray();
    const exported = performance.now();
    frame.free();
    imag.free();
    real.free();
    input.free();
    if (i >= 0) {
      readings.forward.push(forward - start);
      readings.gain.push(weighted - forward);
      readings.inverse.push(inverse - weighted);
      readings.export.push(exported - inverse);
      readings.total.push(exported - start);
    }
    if (!held) held = output;
    else assert.notEqual(output.buffer, held.buffer);
    for (let j = 0; j < n; j++) error = Math.max(error, Math.abs(output[j] - expected[j]));
  }
} finally {
  gain.free();
}
assert(error < 1e-12);
assert.deepEqual(samples, snapshot);
for (let j = 0; j < n; j++) assert(Math.abs(held[j] - expected[j]) < 1e-12);
const timesUs = {};
for (const [name, values] of Object.entries(readings)) {
  values.sort((a, b) => a - b);
  timesUs[name] = [values[2047] * 1000, values[3891] * 1000];
}
console.log(JSON.stringify({ node: process.version, directory, flavor, n, timesUs, error }));
