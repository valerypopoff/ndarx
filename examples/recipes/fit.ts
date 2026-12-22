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
// Set both limits in application units. The labeled holdout is outside
// training and must never be reused to fit the model.
function validate(model: ReturnType<typeof train>, x: Float64Array, y: Float64Array) {
  if (!(model.conditionNumber <= 1e6)) throw new Error('Review conditioning before prediction');
  if (!x.length || x.length !== y.length) throw new Error('Expected labeled holdout');
  const estimated = predict(model, x);
  for (let i = 0; i < x.length; i++) {
    if (!(Math.abs(estimated[i] - y[i]) <= 0.1)) throw new Error('Review shifted holdout');
  }
  return model;
}
const candidate = train(Float64Array.of(10, 12, 14), demand);
const model = validate(candidate, Float64Array.of(22), Float64Array.of(74));
assert.throws(() => validate(candidate, Float64Array.of(22), Float64Array.of(90)), /holdout/);
const first = predict(model, Float64Array.of(16, 18));
const second = predict(model, Float64Array.of(20));
assert.ok(Math.abs(first[0] - 62) < 1e-10 && Math.abs(first[1] - 66) < 1e-10);
assert.ok(Math.abs(second[0] - 70) < 1e-10);
assert.throws(() => train(Float64Array.of(10, 10, 10), demand), /dependent/);

// This example's warning threshold is application-specific. Full rank alone is insufficient.
const shifted = train(Float64Array.of(1e6, 1e6 + 2, 1e6 + 4), demand);
assert.throws(() => validate(shifted, Float64Array.of(1e6 + 6), Float64Array.of(62)), /conditioning/);
console.log('fit | validated forecasts', first, second);

// Fit two clocks in ticks. Freeze both origins from training alone and
// reuse them for later batches. Adding the absolute origin rounds to a tick.
const tick = 2 ** -22;
const clock = Float64Array.from({ length: 64 }, (_, i) => 1_700_000_000 + (i % 2) * tick);
const target = clock.map(t => 1_700_000_010 + 2 * (t - clock[0]));
const x0 = clock[0], y0 = target[0];
const ticks = (times: Float64Array, origin: number) => times.map(t => (t - origin) / tick);
const clockFit = train(ticks(clock, x0), ticks(target, y0));
const later = Float64Array.of(x0 + 2 * tick, x0 + 3 * tick);
const labels = Float64Array.of(y0 + 4 * tick, y0 + 6 * tick);
validate(clockFit, ticks(later, x0), ticks(labels, y0));
const future = predict(clockFit, ticks(Float64Array.of(x0 + 4 * tick), x0));
assert.equal(y0 + future[0] * tick, y0 + 8 * tick);
console.log('fit | clock forecast in ticks', future[0]);

// Two nearly identical sensors during training can move independently later.
// The balanced noise is orthogonal to the design. The true weights are [1, 2, -1].
function fitSensors(step: number, grouped: boolean) {
  const rows = 4096;
  const x = new Float64Array(rows * 3), y = new Float64Array(rows);
  for (let i = 0; i < rows; i++) {
    const pattern = grouped ? i >> 9 : i;
    const a = pattern & 1 ? 1 : -1, b = pattern & 2 ? 1 : -1;
    x[3*i] = 1;
    x[3*i+1] = a;
    x[3*i+2] = a + b * step;
    y[i] = 1 + a - b * step + (pattern & 4 ? 1 : -1) / 32;
  }
  return withFloat64Scope(s => {
    const fit = s.lstsq(s.from(x, [rows, 3]), s.from(y, [rows]), { diagnostics: true });
    if (!fit.fullColumnRank) throw new Error('Dependent sensors');
    return { weights: s.read(fit.coefficients), conditionNumber: fit.conditionNumber };
  });
}

function predictSensors(fit: ReturnType<typeof fitSensors>, a: number, b: number) {
  if (fit.conditionNumber > 1e6) throw new Error('Review sensor coverage before predicting');
  const [bias, left, right] = fit.weights;
  return bias + left * a + right * b;
}

for (const grouped of [false, true]) {
  const healthy = fitSensors(2 ** -4, grouped);
  const fragile = fitSensors(2 ** -28, grouped);
  assert.throws(() => predictSensors(fragile, 1, -1), /Review/);
  // Offline audit only. Compare rejected coefficients with known holdout labels.
  const [bias, left, right] = fragile.weights;
  let worst = 0;
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const expected = 1 + 2 * a - b;
    assert.ok(Math.abs(predictSensors(healthy, a, b) - expected) < 1e-9);
    worst = Math.max(worst, Math.abs(bias + left * a + right * b - expected));
  }
  console.log('fit | full rank, prediction blocked, shifted holdout error', worst);
}
