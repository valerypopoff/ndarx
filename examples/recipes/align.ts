import assert from 'node:assert/strict';
import { withFloat32Scope } from 'ndarx';

// One feature row and one label per observation. Reject incomplete rows.
const readings = Float32Array.of(10, 1, NaN, 2, 30, 3, 40, 4);
const labels = Float32Array.of(0, 1, 1, Infinity);
const batch = withFloat32Scope(s => {
  const x = s.from(readings, [4, 2]);
  const y = s.from(labels, [4]);
  const complete = s.all(s.isfinite(x), { axis: 1 });
  const keep = s.logicalAnd(complete, s.isfinite(y));
  return {
    // Select columns in model order while gathering the rows.
    features: s.read(s.booleanMask(x, keep, [1, 0])),
    targets: s.read(s.booleanMask(y, keep)),
  };
});

assert.deepEqual(batch.features, Float32Array.of(1, 10, 3, 30));
assert.deepEqual(batch.targets, Float32Array.of(0, 1));
console.log('align | features and targets', batch);
