import test from 'node:test';
import assert from 'node:assert/strict';
import * as np from 'ndarx';
import { withFloat64Scope } from 'ndarx';
import { prepareForecast } from './prepare.mjs';
import { fitForecast, predictForecast, trainAndScoreBatch, trainAndScore, trainValidatedBatch } from './forecast.mjs';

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

test('reports the centered training design after filtering and keeps the default model unchanged', () => {
  // The flagged outlier must not affect either singular value. After
  // centering, the retained columns are orthogonal with norms 4 and 2.
  const data = Float64Array.of(
    0, 8, 1, 19, 1, 4,
    1, 12, 1, 19, 1, 8,
    2, 1e10, 0, 1e12, 1, 0,
    3, 8, 1, 21, 1, 2,
    4, 12, 1, 21, 1, 6,
    5, 10, 1, 20, 1, 5,
  );
  const args = [data, 6, 5, [0, 1]];
  const options = { requireQuality: true, diagnostics: true };
  const prepared = prepareForecast(...args, options);
  const first = fitForecast(prepared, options);
  const d = first.diagnostics;
  assert.equal(d.rank, 2);
  assert.equal(d.fullColumnRank, true);
  assert.ok(d.singularValues instanceof Float64Array);
  close(d.singularValues[0], 4);
  close(d.singularValues[1], 2);
  close(d.conditionNumber, 2);
  assert.ok(Math.abs(d.cutoff / Number.EPSILON - 16) < 1e-10);
  assert.equal('coefficients' in d, false);
  for (const maxConditionNumber of [0, .99, NaN, Infinity, null, '2', true]) {
    assert.throws(() => fitForecast(prepared, { maxConditionNumber }), /maxConditionNumber/);
  }
  assert.equal('conditionWarning' in fitForecast(prepared, { maxConditionNumber: d.conditionNumber }), false);
  const guarded = fitForecast(prepared, { maxConditionNumber: 1, diagnostics: false });
  assert.equal(guarded.conditionWarning.code, 'ILL_CONDITIONED');
  assert.equal(guarded.conditionWarning.conditionNumber, d.conditionNumber);
  assert.equal('diagnostics' in guarded, false);
  assert.deepEqual(np.toTypedArray(guarded.coefficients), np.toTypedArray(first.coefficients));
  for (const run of [trainAndScore, trainAndScoreBatch]) {
    assert.throws(() => run(...args, { diagnostics: 'true' }), /boolean/);
    const plain = run(...args, { requireQuality: true });
    assert.equal('diagnostics' in run(...args, { ...options, diagnostics: false }).model, false);
    assert.equal('diagnostics' in plain.model, false);
    const { model, mae } = run(...args, options);
    assert.deepEqual(model.diagnostics, d);
    assert.notEqual(model.diagnostics.singularValues.buffer, d.singularValues.buffer);
    assert.equal(mae, plain.mae);
    assert.equal(model.intercept, plain.model.intercept);
    assert.deepEqual(np.toTypedArray(model.coefficients), np.toTypedArray(plain.model.coefficients));
    model.diagnostics.singularValues.fill(0);
    close(predictForecast(model, np.array([[10, 20]])).item([0]), 5);
    close(d.singularValues[0], 4);
    const redundant = run(data, 6, 5, [0, 0], { ...options, maxConditionNumber: 1e8 }).model;
    assert.equal(redundant.conditionWarning.code, 'RANK_DEFICIENT');
    const duplicate = redundant.diagnostics;
    assert.equal(duplicate.rank, 1);
    assert.equal(duplicate.fullColumnRank, false);
    assert.equal(duplicate.conditionNumber, Infinity);
  }
});

test('a finite ratio alone cannot clear a wide design', () => {
  const model = fitForecast({
    trainX: np.array([[1, 0, 0], [0, 1, 0]]),
    trainY: np.array([1, 2]),
    center: np.array([0, 0, 0]),
  }, { maxConditionNumber: 100 });
  assert.equal(model.conditionWarning.code, 'RANK_DEFICIENT');
  assert.equal(model.conditionWarning.conditionNumber, 1);
  assert.equal(model.conditionWarning.rank, 2);
});

test('full rank can conceal sensitivity when held-out sensors move independently', t => {
  const rows = 4096;
  for (const bits of [4, 28]) for (const grouped of [false, true]) {
    const step = 2 ** -bits;
    const data = new Float64Array((rows + 4) * 6);
    for (let i = 0; i < rows + 4; i++) {
      const pattern = grouped && i < rows ? i >> 9 : i;
      const a = pattern & 1 ? 1 : -1, b = pattern & 2 ? 1 : -1;
      const z = i < rows ? a + b * step : b;
      const noise = i < rows ? (pattern & 4 ? 1 : -1) / 32 : 0;
      data.set([i, a, 1, z, 1, 1 + 2 * a - z + noise], i * 6);
    }
    const original = data.slice();
    const args = [data, 6, rows, [0, 1]];
    const plain = trainAndScoreBatch(...args, { requireQuality: true });
    const opts = { requireQuality: true, diagnostics: true, maxConditionNumber: 1e6 };
    const batch = trainAndScoreBatch(...args, opts);
    const ordinary = trainAndScore(...args, opts);
    assert.deepEqual(batch.predictions, plain.predictions);
    assert.deepEqual(batch.predictions, np.toTypedArray(ordinary.predictions));
    assert.equal(batch.mae, plain.mae);
    const guardOnly = trainAndScoreBatch(...args, { requireQuality: true, maxConditionNumber: 1e6 });
    assert.equal('diagnostics' in guardOnly.model, false);
    assert.deepEqual(guardOnly.model.conditionWarning, batch.model.conditionWarning);
    assert.deepEqual(guardOnly.predictions, plain.predictions);
    const reference = np.array([0, 4, -2, 2]);
    const accuracy = { rtol: 0, atol: 1e-9 };
    const matches = np.isclose(ordinary.predictions, reference, accuracy);
    assert.equal(np.allclose(ordinary.predictions, reference, accuracy), np.all(matches));
    if (bits === 4) assert.ok(np.all(matches));
    assert.equal(guardOnly.mae, plain.mae);
    assert.equal('conditionWarning' in plain.model, false);
    assert.equal(batch.model.conditionWarning?.code, bits === 28 ? 'ILL_CONDITIONED' : undefined);
    const limits = { ...opts, maxHoldoutMAE: 1e-8 };
    if (bits === 28) {
      assert.throws(() => trainValidatedBatch(...args, limits), e => e.cause?.code === 'ILL_CONDITIONED');
    } else {
      const badLabels = data.slice();
      badLabels[6 * rows + 5] += 10;
      assert.throws(() => trainValidatedBatch(badLabels, ...args.slice(1), limits), /holdout error/);
      assert.throws(() => trainValidatedBatch(...args, opts), /maxHoldoutMAE/);
      assert.deepEqual(trainValidatedBatch(...args, limits).predictions, batch.predictions);
    }
    assert.deepEqual(batch.model.conditionWarning, ordinary.model.conditionWarning);
    assert.deepEqual(np.toTypedArray(batch.model.coefficients), np.toTypedArray(plain.model.coefficients));
    const d = batch.model.diagnostics;
    assert.deepEqual(d, ordinary.model.diagnostics);
    assert.equal(d.rank, 2);
    assert.equal(d.fullColumnRank, true);
    // X'X / rows has trace 2 + step² and determinant step².
    const expected = (2 + step ** 2 + Math.sqrt(4 + step ** 4)) / (2 * step);
    assert.ok(Math.abs(d.conditionNumber / expected - 1) < 1e-5);
    const errors = batch.predictions.map((v, i) => Math.abs(v - data[6 * (rows + i) + 5]));
    const shifted = Math.max(...errors);
    close(batch.mae, errors.reduce((a, b) => a + b, 0) / 4);
    if (bits === 4) assert.ok(shifted < 1e-9);
    assert.deepEqual(data, original);
    const same = data.slice();
    // Keep an independent holdout with the original sensor relationship,
    // using noise-free labels so it measures prediction error alone.
    for (let i = 0; i < 4; i++) {
      const a = data[6*i+1], z = data[6*i+3];
      same.set([rows + i, a, 1, z, 1, 1 + 2 * a - z], 6 * (rows + i));
    }
    const repeated = trainAndScoreBatch(same, 6, rows, [0, 1], opts);
    assert.deepEqual(repeated.model.diagnostics, d);
    assert.deepEqual(repeated.model.conditionWarning, batch.model.conditionWarning);
    const inRange = Math.max(...repeated.predictions.map((v, i) => Math.abs(v - same[6 * (rows + i) + 5])));
    assert.ok(inRange < 1e-7);
    t.diagnostic(JSON.stringify({ bits, grouped, condition: d.conditionNumber, inRange, shifted }));
  }
});

test('relative forecasts preserve adjacent timestamps in either role after filtering and reuse', () => {
  const base = 1_700_000_000, tick = 2 ** -22;
  for (const reverse of [0, 1]) for (const clock of ['feature', 'target', 'both']) {
    const x = i => clock === 'target' ? i : base + tick * i;
    const y = i => clock === 'feature' ? i : base + tick * i;
    const table = new Float64Array(67 * 4);
    table.set([0, -1e30, 0, 1e30]);
    for (let i = 0; i < 66; i++) {
      const t = i < 64 ? (i + reverse) % 2 : i - 62;
      table.set([i, x(t), 1, y(t)], (i + 1) * 4);
    }
    const original = table.slice();
    const options = { requireQuality: true, centering: 'relative', diagnostics: true,
      maxConditionNumber: 2, maxHoldoutMAE: .3 * (clock === 'feature' ? 1 : tick) };
    const { model, predictions, mae } = trainValidatedBatch(table, 4, 65, [0], options);
    assert.equal(model.diagnostics.conditionNumber, 1);
    assert.equal(model.targetReference, y(reverse));
    assert.deepEqual(np.toTypedArray(model.reference), Float64Array.of(x(reverse)));
    const check = values => {
      assert.equal(values.length, 2);
      for (let i = 0; i < 2; i++) {
        assert(Math.abs(values[i] - y(i + 2)) < 1e-12 * (clock === 'feature' ? 1 : tick));
      }
    };
    check(predictions);
    assert.equal(mae, (Math.abs(predictions[0] - y(2)) + Math.abs(predictions[1] - y(3))) / 2);
    const plain = trainAndScore(table.subarray(4), 4, 64, [0], { centering: 'relative' });
    check(np.toTypedArray(plain.predictions));
    const unfiltered = trainAndScoreBatch(table.subarray(4), 4, 64, [0], { centering: 'relative' });
    check(unfiltered.predictions);
    assert.deepEqual(table, original);
    table[table.length - 1] = y(5);
    assert.throws(() => trainValidatedBatch(table, 4, 65, [0], options), /holdout/);
    table.fill(0);
    check(np.toTypedArray(predictForecast(model, np.array([[x(2)], [x(3)]]))));
    check(predictions);
  }
});

test('relative batches keep shifted forecasts guarded and score finite large residuals', () => {
  const table = Float64Array.of(0, 1, 1, 0, 1, 2, 1, 0, 2, 3, 1, 1e308, 3, 4, 1, -1e308);
  const options = { requireQuality: true, centering: 'relative', maxConditionNumber: 2, maxHoldoutMAE: 1e308 };
  assert.equal(trainValidatedBatch(table, 4, 2, [0], options).mae, 1e308);
  assert.throws(() => trainValidatedBatch(table, 4, 2, [0, 0], options), /rank/);
  assert.throws(() => trainAndScoreBatch(table, 4, 2, [0], { centering: 'invalid' }), /centering/);
});

test('a failed last flag cannot leak into relative feature references or reordered predictions', () => {
  const base = 1_700_000_000, tick = 2 ** -22;
  const table = Float64Array.of(
    0, -1e10, 0, -1e10, 1, -1e10,
    1, base, 1, 10, 1, 5,
    2, base + tick, 1, 10, 1, 6,
    3, base, 1, 11, 1, 7,
    4, base + tick, 1, 11, 1, 8,
    5, base + 2 * tick, 1, 12, 1, 11);
  const { model, predictions } = trainAndScoreBatch(table, 6, 5, [1, 0],
    { requireQuality: true, centering: 'relative' });
  assert.deepEqual(model.reference.tolist(), [10, base]);
  close(predictions[0], 11);
  close(predictForecast(model, np.array([[12, base + 3 * tick]])).item([0]), 12);
});
