import assert from 'node:assert/strict';
import { withFloat64Scope } from 'ndarx';

// One predictor. Pack the intercept column once, only for training.
function train(x: Float64Array, y: Float64Array) {
  if (x.length !== y.length || x.length < 2) throw new Error('Expected at least two pairs');
  const design = new Float64Array(2 * x.length);
  for (let i = 0; i < x.length; i++) {
    design[2 * i] = 1;
    design[2 * i + 1] = x[i];
  }
  return withFloat64Scope(s => {
    const features = s.from(design, [x.length, 2]);
    // A vector target gives a coefficient vector. Use [y.length, 1] for a column matrix.
    const targets = s.from(y, [y.length]);
    const fit = s.lstsq(features, targets, { diagnostics: true });
    if (!fit.fullColumnRank) throw new Error('Training columns are dependent');
    const [intercept, slope] = s.read(fit.coefficients);
    return { intercept, slope, conditionNumber: fit.conditionNumber };
  });
}

// For raw single-feature batches, two scalars suffice. Each call owns its output.
function predict(model: ReturnType<typeof train>, batch: Float64Array) {
  const result = new Float64Array(batch.length);
  for (let i = 0; i < batch.length; i++) result[i] = model.intercept + model.slope * batch[i];
  return result;
}

const demand = Float64Array.of(50, 54, 58);
const model = train(Float64Array.of(10, 12, 14), demand);
const first = predict(model, Float64Array.of(16, 18));
const second = predict(model, Float64Array.of(20));
assert.ok(Math.abs(first[0] - 62) < 1e-10 && Math.abs(first[1] - 66) < 1e-10);
assert.ok(Math.abs(second[0] - 70) < 1e-10);
assert.throws(() => train(Float64Array.of(10, 10, 10), demand), /dependent/);

// This example's warning threshold is application-specific. Full rank alone is insufficient.
const shifted = train(Float64Array.of(1e6, 1e6 + 2, 1e6 + 4), demand);
const needsReview = (m: typeof model) => m.conditionNumber > 1e6;
assert.equal(needsReview(model), false);
assert.equal(needsReview(shifted), true);
console.log('fit | forecasts', first, second, 'shifted design needs review', needsReview(shifted));
