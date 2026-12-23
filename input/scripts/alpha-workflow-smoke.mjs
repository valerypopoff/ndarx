import { existsSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import { join } from 'node:path';

// Only operate on a disposable installation. Keep the natural fallback check
// separate. Higher-priority glue must be absent when loading a lower flavor.
export async function probePackedWasmFlavors(packageRoot, probe, { requireAll = false } = {}) {
  const flavors = [
    ['relaxed-simd', 'ndarx_wasm_relaxed_simd'],
    ['simd', 'ndarx_wasm_simd'],
    ['scalar', 'ndarx_wasm'],
  ];
  const renamed = [];
  const tested = [];
  try {
    for (const [flavor, stem] of flavors) {
      const path = join(packageRoot, 'wasm-dist', stem + '.js');
      if (!existsSync(path)) {
        if (requireAll) throw new Error('Missing packed Wasm flavor: ' + flavor);
        continue;
      }
      await probe(flavor);
      tested.push(flavor);
      if (flavor === 'scalar') break;
      const disabled = path + '.disabled';
      if (existsSync(disabled)) throw new Error('Wasm probe destination exists: ' + disabled);
      await rename(path, disabled);
      renamed.push([disabled, path]);
    }
    return tested;
  } finally {
    for (const [from, to] of renamed.reverse()) await rename(from, to);
  }
}

export const alphaWorkflowSmokeSource = ({ expectedTier, expectedWasmFlavor = null, expectedBuildIdentity = null }) => `'use strict';
const assert = require('node:assert/strict');
const np = require('ndarx');

assert.equal(np.tier, ${JSON.stringify(expectedTier)});
${expectedBuildIdentity === null ? '' : `assert.equal(np.showRuntime().package.buildIdentity, ${JSON.stringify(expectedBuildIdentity)});`}
if (np.tier === 'wasm') {
  assert.ok(['relaxed-simd', 'simd', 'scalar'].includes(np.wasmTierFlavor));
  ${expectedWasmFlavor === null
    ? ''
    : `assert.equal(np.wasmTierFlavor, ${JSON.stringify(expectedWasmFlavor)});`}
}

// Check actual strided views through the installed public entrypoint.
for (const Type of [Float32Array, Float64Array]) {
  const from = Type === Float32Array ? np.fromFloat32Array : np.fromFloat64Array;
  const base = from(Type.from({ length: 10 }, (_, i) => i), [10]);
  assert.equal(np.ascontiguousarray(base), base);
  const view = base.getItem('::-2');
  assert.deepEqual(view.strides, [-2]);
  assert.throws(() => view.reshape([5, 1]), /NDARX_E_VALUE/);
  for (const dense of [view.copy(), view.flatten(), np.ascontiguousarray(view)]) {
    assert.equal(dense.dtype, base.dtype);
    assert.equal(dense.sharesMemory(base), false);
    assert.ok(dense.isCContiguous);
    assert.deepEqual(dense.reshape([5, 1]).tolist(), [[9], [7], [5], [3], [1]]);
  }
  const repeated = np.broadcastTo(base.getItem('1:2'), [3]);
  assert.deepEqual(Array.from(np.toTypedArray(repeated.copy())), [1, 1, 1]);
  assert.equal(base.getItem('0:0').flatten().size, 0);
}

// Exercise the installed reduction engines, including the outer
// accumulation boundary and cancellation, before accepting this package.
const large64 = np.fromFloat64Array(new Float64Array(100000).fill(1e16), [1, 100000]);
assert.equal(np.variance(large64), 0);
assert.equal(np.toTypedArray(np.std(large64, { axis: 1 }))[0], 0);
const varying64 = np.fromFloat64Array(Float64Array.from({ length: 100000 }, (_, i) => 1e12 + i % 7), [100000]);
// 14,285 cycles of offsets 0..6 and a final 0..4. Use exact offset
// counts, independent of the rounded absolute mean returned to JS.
const offsetMean = (14285 * 21 + 10) / 100000;
const offsetVariance = (14285 * 91 + 30) / 100000 - offsetMean ** 2;
assert.ok(Math.abs(np.variance(varying64) - offsetVariance) < 1e-12);
const large32 = np.fromFloat32Array(new Float32Array(10000).fill(1e8), [10000]);
assert.equal(np.variance(large32), 0);
for (const [Type, from, rows, base, step] of [
  [Float64Array, np.fromFloat64Array, 100000, 1e16, 2],
  [Float32Array, np.fromFloat32Array, 10000, 1e8, 8],
]) {
  const readings = Type.from({ length: rows * 2 }, (_, i) => i % 4 === 3 ? base + step : base);
  const columns = from(readings, [rows, 2]);
  assert.deepEqual(np.tolist(np.std(columns, { axis: 0 })), [0, step / 2]);
}
const cancellation = np.fromFloat64Array(Float64Array.from({ length: 256 }, (_, i) =>
  [1e16, 1, -1e16, 2, 3, 4, 5, 6][i % 8]), [256]);
assert.equal(np.sum(cancellation), 640);
assert.equal(np.nanmean(cancellation), 2.5);
assert.ok(Object.is(np.min(np.array([0, -0])), -0));

const samples = np.array([
  [120, 10, 0.20],
  [135, 12, 0.25],
  [150, 15, 0.30],
  [165, 17, 0.35],
], 'float64');
const centers = np.mean(samples, { axis: 0 });
const scales = np.std(samples, { axis: 0 });
const standardized = np.divide(np.subtract(samples, centers), scales);
assert.deepEqual(samples.shape, [4, 3]);
assert.deepEqual(centers.shape, [3]);
assert.deepEqual(scales.shape, [3]);
for (const value of np.tolist(np.mean(standardized, { axis: 0 }))) {
  assert.ok(Math.abs(value) < 1e-12, 'standardized column mean must be zero');
}

const weights = np.array([[0.5, 1], [1.5, 0], [-1, 2]], 'float64');
const projected = np.matmul(samples, weights);
assert.deepEqual(projected.shape, [4, 2]);
assert.deepEqual(np.tolist(projected)[0], [74.8, 120.4]);

const source = new Float64Array([1.5, 2.5, 3.5, 4.5]);
const interop = np.fromFloat64Array(source, [2, 2]);
source[0] = 99;
assert.deepEqual(np.tolist(interop), [[1.5, 2.5], [3.5, 4.5]]);
assert.deepEqual(Array.from(np.toTypedArray(interop)), [1.5, 2.5, 3.5, 4.5]);
const bytes = np.toBuffer(interop);
const roundtrip = np.frombuffer(bytes, { dtype: 'float64' }).reshape([2, 2]);
assert.deepEqual(np.tolist(roundtrip), [[1.5, 2.5], [3.5, 4.5]]);

// Exercise the supported functions before loading the prototype extensions.
{
  const data = new Float64Array(4);
  assert.deepEqual(np.filterFiniteFloat64(Float64Array.of(-0, NaN, 2)), Float64Array.of(-0, 2));
  np.interleaveFloat64Into(Float64Array.of(1, 3), Float64Array.of(2, 4), 2, data);
  assert.deepEqual([...data], [1, 2, 3, 4]);
  const energy = np.projectionMeanSquareFloat64(data, 2, Float64Array.of(1, 2));
  assert.deepEqual([...energy], [9]);
  const vector = np.withFloat64Scope(s => s.keep(s.from(data, [4])));
  const out = new Float64Array(4);
  assert.equal(np.copyToFloat64Array(vector, out), out);
  assert.deepEqual(out, data);
  assert.equal(np.addIntoFloat64Array(vector, vector, out), out);
  assert.deepEqual([...out], [2, 4, 6, 8]);
  assert.equal(np.filterFloat64Frame(data, np.ones([3]), true, out), out);
  assert.deepEqual(out, data);
}
const experimental = require('ndarx/experimental');
const missingReadings = np.array([[1, NaN], [3, 5]]);
assert.equal(np.countNonzero(np.isnan(missingReadings)), 1);
assert.deepEqual(np.nanvar(missingReadings, { axis: 0 }).tolist(), [1, 0]);
assert.equal(np.nanstd(np.array([NaN, 1, 3])), 1);
const finiteMask = np.isfinite(np.array([1, NaN, Infinity]));
assert.equal(np.any(finiteMask), true);
assert.equal(np.all(finiteMask), false);
assert.equal(np.countNonzero(finiteMask), 1);
const selected32 = np.withFloat32Scope(s => {
  const a = s.from(Float32Array.of(1, 2, 3, NaN), [2, 2]);
  const keep = s.isfinite(s.slice(a, ':,1'));
  assert.equal(s.countNonzero(keep), 1);
  return s.read(s.booleanMask(a, keep, [1, 0]));
});
assert.deepEqual(selected32, Float32Array.of(2, 1));
const f32Input = new Float32Array([1.25, 2.5, 3.75, 5]);
const f32 = np.fromFloat32Array(f32Input, [2, 2]);
f32Input.fill(99);
assert.equal(f32.dtype, 'float32');
assert.equal(f32.nbytes, 16);
const f32Export = np.toTypedArray(f32.T);
assert.ok(f32Export instanceof Float32Array);
assert.deepEqual(Array.from(f32Export), [1.25, 3.75, 2.5, 5]);
f32Export[0] = -1;
assert.equal(f32.item([0, 0]), 1.25);
assert.equal(f32.T.copy().sharesMemory(f32), false);
assert.equal(np.mean(f32), 3.125);
const f32Means = np.mean(f32, { axis: 0 });
const f32Scales = np.std(f32, { axis: 0 });
const f32Normalized = np.divide(np.subtract(f32, f32Means), f32Scales);
const f32Gram = np.matmul(f32Normalized.T, f32Normalized);
for (const value of [f32Means, f32Scales, f32Normalized, f32Gram]) {
  assert.equal(value.dtype, 'float32');
  assert.ok(np.toTypedArray(value) instanceof Float32Array);
}
assert.deepEqual(Array.from(np.toTypedArray(f32Gram)), [2, 2, 2, 2]);
assert.throws(() => np.dot(f32, f32), /NDARX_E_DTYPE/);

// The application layout reduces contiguous translated features along axis 1.
const shifted = np.subtract(f32, np.fromFloat32Array(new Float32Array([1.25, 2.5]), [2]));
const lines = shifted.T.copy();
const normalized = np.divide(np.subtract(shifted, np.mean(lines, { axis: 1 })), np.std(lines, { axis: 1 }));
const projection = np.matmul(normalized, np.fromFloat32Array(new Float32Array([2, -1]), [2, 1]));
assert.equal(projection.dtype, 'float32');
assert.deepEqual(Array.from(np.toTypedArray(projection)), [-1, 1]);
assert.deepEqual(Array.from(np.toTypedArray(np.std(projection.T.copy(), { axis: 1 }))), [1]);

assert.equal(typeof experimental.empty, 'function');
const inPlace = experimental.array([1, 2, 3], [3], 'float64');
const inPlaceSource = experimental.array([10], [1], 'float64');
inPlace.addInPlace(inPlaceSource);
inPlace.multiplyScalarInPlace(2);
assert.deepEqual(Array.from(inPlace.toF64Array()), [22, 24, 26]);
`;
