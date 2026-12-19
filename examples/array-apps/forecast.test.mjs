import test from 'node:test';
import assert from 'node:assert/strict';
import * as np from 'ndarx';
import { withFloat64Scope } from 'ndarx';
import { predictForecast, trainAndScoreBatch, trainAndScore } from './forecast.mjs';

const close = (x, expected) => assert.ok(Math.abs(x - expected) < 1e-10, `${x} vs ${expected}`);

test('scoped masks isolate inputs and reject stale, foreign and mismatched selections', () => {
  let stale;
  const source = np.array([[1, 2], [3, 4], [5, 6]]);
  withFloat64Scope(s => {
    const x = s.borrow(source);
    const flags = Uint8Array.of(1, 2, 1);
    stale = s.rowMask(flags);
    flags.fill(0);
    assert.deepEqual(s.read(s.booleanMask(x, stale, [-1, 0, 0])), Float64Array.of(2, 1, 1, 6, 5, 5));
    assert.deepEqual(s.read(s.take(x, [1, 0], 1)), Float64Array.of(2, 1, 4, 3, 6, 5));
    assert.throws(() => s.booleanMask(x, stale, [2]));
    assert.throws(() => s.booleanMask(x, s.rowMask(Uint8Array.of(1))));
    assert.throws(() => s.booleanMask(x, x));
    assert.throws(() => s.read(stale));
    withFloat64Scope(other => assert.throws(() => other.booleanMask(other.borrow(source), stale)));
    const y = s.from(Float64Array.of(0, 1, 2), [3]);
    const one = s.from(Float64Array.of(1), [1]);
    for (const [op, expected] of [['equal', [1]], ['notEqual', [0, 2]], ['less', [0]],
      ['lessEqual', [0, 1]], ['greater', [2]], ['greaterEqual', [1, 2]]]) {
      assert.deepEqual([...s.read(s.booleanMask(y, s[op](y, one)))], expected);
    }
    assert.equal(s.read(s.booleanMask(x, s.rowMask(flags))).length, 0);
  });
  assert.throws(() => withFloat64Scope(s => s.booleanMask(s.borrow(source), stale)));
  assert.throws(() => withFloat64Scope(s => s.rowMask(Uint8Array.of(1))), /export/);
  assert.deepEqual(source.tolist(), [[1, 2], [3, 4], [5, 6]]);
});

test('fits an intercept, filters bad rows and predicts future readings without target leakage', () => {
  // y = 5 + 2a - 3b. Two rows fail quality, and one test target has an error of 2.
  const data = new Float64Array([
    0, 0, 1, 0, 1, 5,
    1, 1, 1, 0, 1, 7,
    2, 9, 0, 9, 1, 999,
    3, 0, 1, 1, 1, 2,
    4, 1, 1, 1, 1, 4,
    5, 4, 1, 2, 1, 9,
    6, 2, 1, 3, 0, 999,
    7, 3, 1, 3, 1, 2,
  ]);
  const { model, predictions, mae } = trainAndScore(data, 6, 5, [1, 0], { requireQuality: true });
  const batch = trainAndScoreBatch(data, 6, 5, [-1, 0], { requireQuality: true });
  assert.deepEqual(batch.predictions, np.toTypedArray(predictions));
  assert.equal(batch.mae, mae);
  const bad = data.slice();
  bad.fill(0, 30);
  assert.throws(() => trainAndScoreBatch(bad, 6, 5, [1, 0], { requireQuality: true }), /test partition/);
  assert.throws(() => trainAndScoreBatch(new Float64Array(48), 6, 5, [0], { requireQuality: true }), /training/);
  assert.deepEqual(trainAndScoreBatch(data, 6, 5, [1, 0], { requireQuality: true }).predictions, batch.predictions);
  data.fill(NaN);
  close(predictForecast(batch.model, np.array([[2, 5]])).item([0]), 9);
  close(batch.model.intercept, 5);
  close(model.intercept, 5);
  close(model.coefficients.item([0]), -3);
  close(model.coefficients.item([1]), 2);
  assert.deepEqual(predictions.shape, [2]);
  close(predictions.item([0]), 7);
  close(predictions.item([1]), 2);
  close(mae, 1);
  close(predictForecast(model, np.array([[2, 5]])).item([0]), 9);
  assert.throws(() => predictForecast(model, np.array([[1]])), /feature/);
});

test('shares weight across duplicate features and scores around a large baseline', () => {
  const x = 2 ** 45;
  const data = Float64Array.from([0, 1, 2, 3, 4].flatMap(i => [i, x + i, 1, 7 + 2 * i]));
  const { model, mae, predictions } = trainAndScore(data, 4, 3, [0, 0]);
  const batch = trainAndScoreBatch(data, 4, 3, [0, 0]);
  assert.deepEqual(batch.predictions, np.toTypedArray(predictions));
  close(batch.predictions[0], 13);
  close(batch.predictions[1], 15);
  close(batch.mae, mae);
  close(model.coefficients.item([0]), 1);
  close(model.coefficients.item([1]), 1);
  close(mae, 0);
});

test('predicts a repeating cycle with more sensors than training rows', () => {
  const features = Array.from({ length: 10 }, (_, i) => i);
  const data = Float64Array.from(Array.from({ length: 6 }, (_, i) => {
    const readings = features.map(j => (i + j) % 3);
    return [i, ...readings.flatMap(x => [x, 1]), 2 * readings[1] - readings[2]];
  }).flat());
  const { predictions, mae } = trainAndScore(data, 22, 3, features);
  const batch = trainAndScoreBatch(data, 22, 3, features);
  assert.deepEqual(batch.predictions, np.toTypedArray(predictions));
  for (let i = 0; i < 3; i++) close(predictions.item([i]), data[(i + 3) * 22 + 21]);
  close(mae, 0);
});
