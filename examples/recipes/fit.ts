import assert from 'node:assert/strict';
import { withFloat64Scope } from 'ndarx';

// Predict demand from temperature. The leading ones fit an intercept.
const model = withFloat64Scope(s => {
  const train = s.from(Float64Array.of(1, 10, 1, 12, 1, 14), [3, 2]);
  const demand = s.from(Float64Array.of(50, 54, 58), [3, 1]);
  const fit = s.lstsq(train, demand, { diagnostics: true });
  if (!fit.fullColumnRank) throw new Error('Training columns are dependent');
  return { coefficients: s.keep(fit.coefficients), rank: fit.rank, condition: fit.conditionNumber };
});

// Borrow the fitted coefficients in later jobs without importing them again.
function predict(temperature: number) {
  return withFloat64Scope(s => {
    const row = s.from(Float64Array.of(1, temperature), [1, 2]);
    return s.read(s.matmul(row, s.borrow(model.coefficients)))[0];
  });
}

assert.equal(model.rank, 2);
assert.ok(Math.abs(predict(16) - 62) < 1e-10);
const forecast = predict(18);
assert.ok(Math.abs(forecast - 66) < 1e-10);
console.log('fit | forecast', forecast, 'rank', model.rank, 'condition', model.condition);
