import * as np from 'ndarx';
import { prepareForecast, withPreparedForecast } from './prepare.mjs';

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
export function fitForecast({ trainX, trainY, center }, options) {
  const diagnostics = wantsDiagnostics(options);
  const limit = conditionLimit(options);
  const inspect = diagnostics || limit !== undefined;
  const targetMean = np.mean(trainY);
  const y = np.subtract(trainY, targetMean);
  const fit = inspect ? np.lstsq(trainX, y, { diagnostics: true }) : np.lstsq(trainX, y);
  const coefficients = inspect ? fit.coefficients : fit;
  const intercept = targetMean - np.dot(center, coefficients).item([]);
  const model = { center, targetMean, coefficients, intercept };
  if (inspect) annotate(model, fit, diagnostics, limit);
  return model;
}

function predictCentered(model, centered) {
  return np.add(np.matmul(centered, model.coefficients), model.targetMean);
}

// New rows contain only the selected readings, in training column order.
export function predictForecast(model, readings) {
  if (readings.ndim !== 2 || readings.shape[1] !== model.center.size) {
    throw new RangeError('expected one column per fitted feature');
  }
  return predictCentered(model, np.subtract(readings, model.center));
}

// Repeated training batches return an independent model and a JS prediction
// buffer. All training matrices, masks and residuals expire together.
export function trainAndScoreBatch(data, width, split, features, options) {
  if (np.tier === 'native') {
    const { model, predictions, mae } = trainAndScore(data, width, split, features, options);
    return { model, predictions: np.toTypedArray(predictions), mae };
  }
  const diagnostics = wantsDiagnostics(options);
  const limit = conditionLimit(options);
  const inspect = diagnostics || limit !== undefined;
  return withPreparedForecast(data, width, split, features, options, (s, prepared) => {
    const { trainX, trainY, testX, testY, center } = prepared;
    const targetMean = s.mean(trainY);
    const y = s.subtract(trainY, targetMean);
    const fit = inspect ? s.lstsq(trainX, y, { diagnostics: true }) : s.lstsq(trainX, y);
    const coefficients = inspect ? fit.coefficients : fit;
    const intercept = targetMean - s.read(s.dot(center, coefficients))[0];
    const predictions = s.add(s.matmul(testX, coefficients), targetMean);
    const mae = s.mean(s.abs(s.subtract(predictions, testY)));
    const model = { center: s.keep(center), coefficients: s.keep(coefficients), targetMean, intercept };
    if (inspect) annotate(model, fit, diagnostics, limit);
    return { model, predictions: s.read(predictions), mae };
  });
}

export function trainAndScore(data, width, split, features, options) {
  const prepared = prepareForecast(data, width, split, features, options);
  const model = fitForecast(prepared, options);
  const predictions = predictCentered(model, prepared.testX);
  const mae = np.mean(np.abs(np.subtract(predictions, prepared.testY)));
  return { model, predictions, mae };
}
