import * as np from 'ndarx';
import { withFloat64Scope } from 'ndarx';
import { prepareForecast, prepareWith } from './prepare.mjs';

// prepareForecast has already centered X using the training partition alone.
// Retain only the means and fitted coefficients for future predictions.
export function fitForecast({ trainX, trainY, center }) {
  const targetMean = np.mean(trainY);
  const coefficients = np.lstsq(trainX, np.subtract(trainY, targetMean));
  const intercept = targetMean - np.dot(center, coefficients).item([]);
  return { center, targetMean, coefficients, intercept };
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
  return withFloat64Scope(s => {
    const { trainX, trainY, testX, testY, center } = prepareWith(s, data, width, split, features, options);
    const targetMean = s.mean(trainY);
    const coefficients = s.lstsq(trainX, s.subtract(trainY, targetMean));
    const intercept = targetMean - s.read(s.dot(center, coefficients))[0];
    const predictions = s.add(s.matmul(testX, coefficients), targetMean);
    const mae = s.mean(s.abs(s.subtract(predictions, testY)));
    const model = { center: s.keep(center), coefficients: s.keep(coefficients), targetMean, intercept };
    return { model, predictions: s.read(predictions), mae };
  });
}

export function trainAndScore(data, width, split, features, options) {
  const prepared = prepareForecast(data, width, split, features, options);
  const model = fitForecast(prepared);
  const predictions = predictCentered(model, prepared.testX);
  const mae = np.mean(np.abs(np.subtract(predictions, prepared.testY)));
  return { model, predictions, mae };
}
