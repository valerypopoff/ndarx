import assert from 'node:assert/strict';
import test from 'node:test';
import { withFloat64Scope } from 'ndarx';
import { choleskyFloat64, correlationStatsFloat64 } from 'ndarx/experimental';
import { countAlerts, fitDetector, fitScreenedDetector, selectSensors, calibrate, evaluateDetector } from './anomaly.mjs';
import { runCalibration, runScreenedCalibration, sensorBank, sensorWindow } from './calibration.mjs';

test('scopes release temporaries while retained views, inputs and exports stay independent', async () => {
  const np = await import('ndarx');
  const base = np.array([99, 1, 2, 3, 4]);
  const view = base.getItem('1:');
  let closed, stale;
  const saved = withFloat64Scope(s => {
    closed = s;
    const x = s.borrow(view);
    const a = s.reshape(x, [2, 2]);
    stale = s.slice(a, ':,1');
    assert.deepEqual(s.read(stale), Float64Array.of(2, 4));
    assert.deepEqual(s.read(s.meanAlong(a, 0)), Float64Array.of(2, 3));
    assert.deepEqual(s.read(s.stdAlong(a, 0)), Float64Array.of(1, 1));
    assert.equal(s.mean(x), 2.5);
    assert.deepEqual(s.read(s.irfft(s.rfft(x), 4)), Float64Array.of(1, 2, 3, 4));
    withFloat64Scope(inner => {
      assert.throws(() => inner.read(x), /handle/);
      const y = inner.from(Float64Array.of(1, 2), [2]);
      assert.throws(() => s.read(y), /handle/);
      assert.deepEqual(inner.read(inner.multiply(y, 2)), Float64Array.of(2, 4));
    });
    return { array: s.keep(stale), data: s.read(s.matmul(a, a)) };
  });
  assert.throws(() => withFloat64Scope(s => s.borrow(view)), /export/);
  assert.throws(() => closed.read(stale), /closed/);
  assert.throws(() => closed.from(Float64Array.of(1), [1]), /closed/);
  assert.throws(() => withFloat64Scope(s => s.keep(stale)), /handle/);
  assert.deepEqual(saved.array.tolist(), [2, 4]);
  assert.deepEqual(saved.data, Float64Array.of(7, 10, 15, 22));
  assert.deepEqual(view.tolist(), [1, 2, 3, 4]);
  assert.deepEqual(base.tolist(), [99, 1, 2, 3, 4]);
});

test('scopes reject asynchronous callbacks and recover from failed decompositions', () => {
  assert.throws(() => withFloat64Scope(async () => 1), /synchronous/);
  assert.throws(() => withFloat64Scope(() => Promise.resolve(1)), /synchronous/);
  const input = Float64Array.of(1, 2, 1, 4, 3, 2, 3, 4);
  for (let i = 0; i < 32; i++) {
    assert.throws(() => withFloat64Scope(s => s.cholesky(s.from(new Float64Array(4), [2, 2]))));
    const result = withFloat64Scope(s => {
      const x = s.from(input, [4, 2]);
      return s.read(s.cholesky(s.corrcoef(x)));
    });
    assert.deepEqual(result, Float64Array.of(1, 0, 0, 1));
  }
});

test('sensor chains preserve retained exports across invalid fits and reuse', () => {
  const storage = Float64Array.of(99, 1, 2, 1, 4, 3, 2, 3, 4, 99);
  const samples = storage.subarray(1, 9);
  const saved = storage.slice();
  const factor = choleskyFloat64(samples, 2, 'samples');
  const [correlation, deviations] = correlationStatsFloat64(samples, 2);
  const reference = Math.sqrt(4 / 3);
  for (let i = 0; i < 32; i++) {
    assert.throws(() => choleskyFloat64(new Float64Array(8), 2, 'samples'));
    assert.throws(() => choleskyFloat64(Float64Array.of(1, 2, 2, 1), 2, 'matrix'));
    assert.throws(() => correlationStatsFloat64(samples, 3));
    assert.throws(() => choleskyFloat64(samples, 0, 'matrix'));
    choleskyFloat64(correlation, 2, 'matrix').fill(NaN);
    correlationStatsFloat64(samples, 2)[0].fill(NaN);
  }
  assert.deepEqual(storage, saved);
  assert.deepEqual(correlation, Float64Array.of(1, 0, 0, 1));
  assert.deepEqual(deviations, Float64Array.of(reference, reference));
  assert.deepEqual(factor, Float64Array.of(reference, 0, 0, reference));
});

test('flags a broken sensor relationship even with individually ordinary readings', () => {
  // Temperature and load track one another, with independent variation.
  const train = Float64Array.of(18, 45, 18, 47, 22, 53, 22, 55);
  const score = fitDetector(train, 2);
  train.fill(NaN);
  const batch = Float64Array.of(20, 50, 22, 55, 22, 45);
  const scores = score(batch);
  // Independent coordinates are (temperature-20)/2 and load-50-2*(temperature-20).
  const expected = [0, 1.5, 61.5];
  scores.forEach((v, i) => assert(Math.abs(v - expected[i]) < 1e-11));
  assert.deepEqual(Array.from(scores, x => x > 9), [false, false, true]);
  assert.equal(score.countAbove(batch, scores[1]), 1);
  assert.equal(score.countAbove(new Float64Array(), 0), 0);
  assert.throws(() => score.countAbove(batch, NaN), RangeError);
  scores.fill(0);
  assert.throws(() => score(Float64Array.of(1, NaN)), RangeError);
  assert.throws(() => score(Float64Array.of(1)), RangeError);
  assert(score(batch)[2] > 60);
  assert.equal(score(new Float64Array()).length, 0);
});

test('rejects degenerate training and preserves a fractional center at large offsets', () => {
  assert.throws(() => fitDetector(Float64Array.of(1, 2, 3, 4), 2));
  assert.throws(() => fitDetector(Float64Array.of(1, 1, 2, 1, 3, 1), 2), /positive definite/);
  const base = 1e16;
  const score = fitDetector(Float64Array.of(base, base + 2), 1);
  for (const x of score(Float64Array.of(base, base + 2))) assert(Math.abs(x - 0.5) < 1e-14);
});

test('calibration uses healthy scores only and accepts ties without an alert', () => {
  const identity = x => x;
  const scores = Float64Array.of(4, 1, 2, 3, 4);
  const calibration = calibrate(identity, scores, 0.2);
  assert.deepEqual(calibration, { baseline: 3, threshold: 4, targetRate: 0.2 });
  const report = evaluateDetector(identity, calibration, Float64Array.of(4, 5), Float64Array.of(3, 6));
  assert.equal(report.falsePositives, 1);
  assert.equal(report.falseNegatives, 1);
  assert.equal(report.medianShift, 1.5);
  assert.equal(calibration.threshold, 4);
  for (const rate of [0, 0.5, NaN, 0.01]) assert.throws(() => calibrate(identity, scores, rate), RangeError);
});

test('reports false alarms and missed faults on independent seeded holdouts', () => {
  const { calibration, report } = runCalibration();
  assert.equal(calibration.targetRate, 0.01);
  assert.equal(report.healthy, 100000);
  assert.equal(report.faults, 10000);
  assert.equal(report.falsePositives, 864);
  assert.equal(report.truePositives, 8642);
  assert.equal(report.falseNegatives, 1358);
  assert.equal(report.falsePositiveRate, 0.00864);
  assert.equal(report.detectionRate, 0.8642);
});

test('screening preserves the two-sensor holdout and cutoff', () => {
  const { kept, dropped, calibration, report } = runScreenedCalibration();
  const original = runCalibration();
  assert.deepEqual(kept, [0, 3]);
  assert.deepEqual(dropped.map(x => [x.sensor, x.reason, x.match]),
    [[1, 'correlated', 0], [2, 'constant', undefined], [4, 'correlated', 3]]);
  assert(dropped[0].r > 0.999 && dropped[2].r < -0.999);
  assert(Math.abs(calibration.threshold - original.calibration.threshold) < 1e-10);
  assert.equal(report.falsePositives, original.report.falsePositives);
  assert.equal(report.truePositives, original.report.truePositives);
});

test('screening freezes the training selection and scores original-width batches directly', () => {
  const training = sensorBank(1024, 11);
  const { score, kept } = fitScreenedDetector(training, 5);
  training.fill(NaN);
  const batch = sensorBank(64, 12);
  const expected = fitDetector(sensorWindow(1024, 11), 2)(sensorWindow(64, 12));
  for (let i = 0; i < batch.length; i += 5) {
    batch[i + 1] = 1e6;
    batch[i + 2] = -1e6;
    batch[i + 4] = i;
  }
  assert.throws(() => { kept[0] = 1; }, TypeError);
  assert.throws(() => score(Float64Array.of(1, 2)), RangeError);
  const actual = score(batch);
  actual.forEach((v, i) => assert(Math.abs(v - expected[i]) < 1e-10));
});

test('only retained sensors can remove later columns, and invalid training fails clearly', () => {
  const matrix = [1, 0.9, 0.7, 0.9, 1, 0.9, 0.7, 0.9, 1];
  assert.deepEqual(selectSensors(matrix, 3, 0.85).kept, [0, 2]);
  assert.deepEqual(fitScreenedDetector(Float64Array.of(1, 2, 2, 4, 3, 6), 2, 1).kept, [0]);
  for (const cutoff of [NaN, 0, 1.1]) assert.throws(() => fitScreenedDetector(sensorBank(10, 1), 5, cutoff));
  assert.throws(() => fitScreenedDetector(Float64Array.of(1, 1, 1, 1), 2), /constant/);
  assert.throws(() => fitScreenedDetector(Float64Array.of(1, 2, 3), 2), /complete/);
  assert.throws(() => fitScreenedDetector(Float64Array.of(1, 2, 3, NaN), 2), /finite/);
});

test('strict alert counts agree on JS and resident scores without consuming the vector', async () => {
  const np = await import('ndarx');
  const values = Float64Array.of(4, 5, 6, 3, 5, 7);
  const resident = np.fromFloat64Array(values, [values.length]);
  for (const scores of [values, resident]) {
    assert.equal(countAlerts(scores, 5), 2);
    assert.equal(countAlerts(scores, 7), 0);
    assert.equal(countAlerts(scores, 2), 6);
    assert.throws(() => countAlerts(scores, NaN), /finite/);
  }
  assert.deepEqual(np.toTypedArray(resident), values);
  assert.throws(() => countAlerts(resident.reshape([2, 3]), 5), /vector/);
});
