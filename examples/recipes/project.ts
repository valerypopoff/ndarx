import assert from 'node:assert/strict';
import { projectionMeanSquareFloat64 } from 'ndarx';

// Three rows of paired readings. Each weight column defines one output.
const readings = Float64Array.of(1, 2, 3, 4, 5, 6);
const weights = Float64Array.of(
  1,  1,
  1, -1,
);

// Center each input column, project and reduce without storing all scores.
const energy = projectionMeanSquareFloat64(readings, 2, weights);
// The centered sums are -4, 0, 4. The centered differences are all zero.
assert.ok(Math.abs(energy[0] - 32 / 3) < 1e-12);
assert.equal(energy[1], 0);
console.log('project | mean square of sum and difference', energy);
