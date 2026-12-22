import * as np from 'ndarx';
import { prepareForecast, prepareBatch } from './prepare.mjs';

function wantsDiagnostics(options) {
  const enabled = options?.diagnostics;
  if (enabled !== undefined && typeof enabled !== 'boolean') {
    throw new TypeError('diagnostics must be a boolean');
  }
  return enabled === true;
}

// Only the spectrum and scalar metadata can escape a scoped solve directly.
function report({ rank, fullColumnRank, singularValues, cutoff, conditionNumber }) {
  return { rank, fullColumnRank, singularValues, cutoff, conditionNumber };
}

function conditionLimit(options) {
  const limit = options?.maxConditionNumber;
  if (limit !== undefined && (!Number.isFinite(limit) || limit < 1)) {
    throw new RangeError('maxConditionNumber must be a finite number of at least 1');
  }
  return limit;
}

function annotate(model, fit, diagnostics, limit) {
  if (diagnostics) model.diagnostics = report(fit);
  if (limit === undefined) return;
  // Wide designs can have a finite singular-value ratio and nonunique coefficients.
  const { fullColumnRank, rank, conditionNumber } = fit;
  if (fullColumnRank && conditionNumber <= limit) return;
  model.conditionWarning = {
    code: fullColumnRank ? 'ILL_CONDITIONED' : 'RANK_DEFICIENT',
    rank, conditionNumber, maxConditionNumber: limit,
    message: fullColumnRank
      ? 'Training features exceed the conditioning limit. Check feature scales and test independent sensor shifts.'
      : 'Training features lack full column rank. Check redundant features or collect more independent rows.',
  };
}

// prepareForecast has already centered X using the training partition alone.
export function fitForecast({ trainX, trainY, center, reference, targetReference }, options) {
  const diagnostics = wantsDiagnostics(options);
  const limit = conditionLimit(options);
  const inspect = diagnostics || limit !== undefined;
  const targetMean = np.mean(trainY);
  const y = np.subtract(trainY, targetMean);
  const fit = inspect ? np.lstsq(trainX, y, { diagnostics: true }) : np.lstsq(trainX, y);
  const coefficients = inspect ? fit.coefficients : fit;
  const intercept = targetMean - np.dot(center, coefficients).item([]);
  const model = { center, targetMean, coefficients, intercept };
  if (reference) {
    model.reference = reference;
    model.targetReference = targetReference;
    model.intercept += targetReference - np.dot(reference, coefficients).item([]);
  }
  if (inspect) annotate(model, fit, diagnostics, limit);
  return model;
}

function predictCentered(model, centered) {
  const result = np.add(np.matmul(centered, model.coefficients), model.targetMean);
  return model.reference ? np.add(result, model.targetReference) : result;
}

// New rows contain only the selected readings, in training column order.
export function predictForecast(model, readings) {
  if (readings.ndim !== 2 || readings.shape[1] !== model.center.size) {
    throw new RangeError('expected one column per fitted feature');
  }
  if (model.reference) readings = np.subtract(readings, model.reference);
  return predictCentered(model, np.subtract(readings, model.center));
}

// Batch output is already an owned JS buffer. Restore the two offsets in
// order and score the rounded values without allocating residual arrays.
function scoreRelative(model, predictions, actual) {
  let total = 0, correction = 0;
  for (let i = 0; i < predictions.length; i++) {
    predictions[i] = (predictions[i] + model.targetMean) + model.targetReference;
    const error = Math.abs(predictions[i] - actual[i]);
    const next = total + error;
    correction += total >= error ? (total - next) + error : (error - next) + total;
    total = next;
  }
  let mae = (total + correction) / predictions.length;
  // The sum can overflow even when every residual and their mean are finite.
  if (!Number.isFinite(mae)) {
    let scale = 0;
    for (let i = 0; i < predictions.length; i++) {
      scale = Math.max(scale, Math.abs(predictions[i] - actual[i]));
    }
    mae = scale;
    if (Number.isFinite(scale) && scale > 0) {
      let scaled = 0;
      for (let i = 0; i < predictions.length; i++) {
        scaled += Math.abs(predictions[i] - actual[i]) / scale;
      }
      mae = (scaled / predictions.length) * scale;
    }
  }
  return { model, predictions, mae };
}

// Repeated training batches return an independent model and a JS prediction
// buffer. All training matrices, masks and residuals expire together.
export function trainAndScoreBatch(data, width, split, features, options) {
  if (np.tier === 'native') {
    const prepared = prepareBatch(undefined, data, width, split, features, options);
    const model = fitForecast(prepared, options);
    if (model.reference) {
      return scoreRelative(model, np.toTypedArray(np.matmul(prepared.testX, model.coefficients)),
        prepared.testY instanceof Float64Array ? prepared.testY : np.toTypedArray(prepared.testY));
    }
    const { predictions, mae } = scoreCentered(model, prepared);
    return { model, predictions: np.toTypedArray(predictions), mae };
  }
  const diagnostics = wantsDiagnostics(options);
  const limit = conditionLimit(options);
  const inspect = diagnostics || limit !== undefined;
  return np.withFloat64Scope(s => {
    const prepared = prepareBatch(s, data, width, split, features, options);
    const { trainX, trainY, testX, testY, center } = prepared;
    const targetMean = s.mean(trainY);
    const y = s.subtract(trainY, targetMean);
    const fit = inspect ? s.lstsq(trainX, y, { diagnostics: true }) : s.lstsq(trainX, y);
    const coefficients = inspect ? fit.coefficients : fit;
    const intercept = targetMean - s.read(s.dot(center, coefficients))[0];
    const model = { center: s.keep(center), coefficients: s.keep(coefficients), targetMean, intercept };
    if (inspect) annotate(model, fit, diagnostics, limit);
    if (prepared.reference) {
      model.reference = s.keep(prepared.reference);
      model.targetReference = prepared.targetReference;
      model.intercept += prepared.targetReference - s.read(s.dot(prepared.reference, coefficients))[0];
      return scoreRelative(model, s.read(s.matmul(testX, coefficients)),
        testY instanceof Float64Array ? testY : s.read(testY));
    }
    const predictions = s.add(s.matmul(testX, coefficients), targetMean);
    const mae = s.mean(s.abs(s.subtract(predictions, testY)));
    return { model, predictions: s.read(predictions), mae };
  });
}

// Put labeled, independently shifted readings after split. Do not return
// a deployable model until both the training and holdout checks pass.
export function trainValidatedBatch(data, width, split, features, options) {
  const { maxConditionNumber, maxHoldoutMAE, requireQuality, diagnostics, centering } = options ?? {};
  if (maxConditionNumber === undefined || !Number.isFinite(maxHoldoutMAE) || maxHoldoutMAE < 0) {
    throw new RangeError('Set maxConditionNumber and a finite, nonnegative maxHoldoutMAE');
  }
  const batch = trainAndScoreBatch(data, width, split, features, { requireQuality, diagnostics, maxConditionNumber, centering });
  const warning = batch.model.conditionWarning;
  if (warning) throw new Error(warning.message, { cause: warning });
  if (!Number.isFinite(batch.mae) || batch.mae > maxHoldoutMAE) {
    throw new RangeError('Shifted holdout error exceeds the forecast budget');
  }
  return batch;
}

export function trainAndScore(data, width, split, features, options) {
  const prepared = prepareForecast(data, width, split, features, options);
  const model = fitForecast(prepared, options);
  return scoreCentered(model, prepared);
}

function scoreCentered(model, prepared) {
  const predictions = predictCentered(model, prepared.testX);
  const mae = np.mean(np.abs(np.subtract(predictions, prepared.testY)));
  return { model, predictions, mae };
}
