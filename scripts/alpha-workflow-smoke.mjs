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

const experimental = require('ndarx/experimental');
assert.equal(typeof experimental.empty, 'function');
const inPlace = experimental.array([1, 2, 3], [3], 'float64');
const inPlaceSource = experimental.array([10], [1], 'float64');
inPlace.addInPlace(inPlaceSource);
inPlace.multiplyScalarInPlace(2);
assert.deepEqual(Array.from(inPlace.toF64Array()), [22, 24, 26]);
`;
