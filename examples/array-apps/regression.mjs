import * as np from 'ndarx';
import { checkLength, scaleExponent, transfers, vector } from './arrays.mjs';

function trainingColumn(values, peak, setup) {
  const exponent = scaleExponent(peak);
  const scale = 2 ** exponent;
  const raw = setup.load(values, [values.length]);
  const scaled = exponent ? np.divide(raw, scale) : raw;
  const origin = peak > Number.MAX_VALUE / 2 ? 0 : values[0];
  const shifted = np.subtract(scaled, origin / scale);
  const mean = np.mean(shifted);
  return { origin, offset: mean * scale, centered: np.subtract(shifted, mean), exponent };
}

function restoreSlope(value, exponent) {
  // The power of two alone can overflow even when the slope fits.
  while (exponent > 1023) { value *= 2 ** 1023; exponent -= 1023; }
  while (exponent < -1022) { value *= 2 ** -1022; exponent += 1022; }
  return value * 2 ** exponent;
}

// Fit once, then score independent held-out batches without importing
// the training set again. Shift before computing means to retain small
// variations around a large temperature or power baseline.
export function fitPowerModel(temperature, power) {
  const n = temperature?.length;
  if (!(n >= 2 && n <= 100000)) throw new RangeError('expected 2..100000 training rows');
  const xPeak = vector(temperature, n);
  const yPeak = vector(power, n);
  const setup = transfers();
  const { origin: x0, offset: mx, centered: dx, exponent: ex } = trainingColumn(temperature, xPeak, setup);
  const { origin: y0, offset: my, centered: dy, exponent: ey } = trainingColumn(power, yPeak, setup);
  const xx = np.dot(dx, dx).item([]);
  if (!(xx > 0 && Number.isFinite(xx))) throw new RangeError('invalid predictor spread');
  const slope = restoreSlope(np.dot(dx, dy).item([]) / xx, ey - ex);
  const intercept = (y0 - slope * x0) + (my - slope * mx);
  if (![slope, intercept].every(Number.isFinite)) throw new RangeError('non-finite fit');
  let scratch;
  function run(testX, testY) {
    const m = testX?.length;
    if (!(m >= 1 && m <= 100000)) throw new RangeError('expected 1..100000 test rows');
    checkLength(testX, m);
    checkLength(testY, m);
    const io = transfers();
    const centered = np.subtract(np.subtract(io.load(testX, [m]), x0), mx);
    const fitted = np.add(np.multiply(centered, slope), my);
    const predictions = io.readPredictions(np.add(fitted, y0), [m]);
    // Targets are already in JS. Avoid importing them and exporting a
    // second vector just to subtract predictions already needed here.
    // Keep the hot loop on fixed storage. Only a private working vector
    // survives a request. Both returned arrays belong to this call alone.
    const mapped = process.platform === 'darwin' && np.tier === 'wasm' && m >= 65536;
    if (mapped && (!scratch || scratch.length < m)) scratch = new Float64Array(m);
    const work = mapped ? scratch : new Float64Array(m);
    if (mapped) work.set(predictions);
    const source = mapped ? work : predictions;
    let sum = 0;
    for (let i = 0; i < m; i++) {
      const error = testY[i] - source[i];
      work[i] = error;
      sum += error * error;
    }
    // A nonfinite input or prediction always produces a nonfinite sum.
    // Recheck on that path to distinguish invalid inputs from square overflow.
    if (!Number.isFinite(sum)) {
      vector(testX, m);
      vector(testY, m);
      vector(predictions, m);
    }
    const residuals = mapped
      ? new Float64Array(new ArrayBuffer(m * 8, { maxByteLength: m * 8 }), 0, m)
      : work;
    if (mapped) residuals.set(work.subarray(0, m));
    let rmse = Math.sqrt(sum / m);
    // Rescan only when the mean square overflowed or entered the
    // subnormal range (including a false zero). Reuse the output vector.
    if (!Number.isFinite(sum) || sum < m * 2 ** -1022) {
      let peak = 0;
      for (const value of residuals) peak = Math.max(peak, Math.abs(value));
      if (!Number.isFinite(peak)) throw new RangeError('non-finite residuals');
      if (peak) {
        sum = 0;
        for (let i = 0; i < m; i++) sum += (residuals[i] / peak) ** 2;
        rmse = peak * Math.sqrt(sum / m);
      }
    }
    return { slope, intercept, predictions, residuals, rmse, copies: io.counts };
  }
  return { run, setup: setup.counts };
}
