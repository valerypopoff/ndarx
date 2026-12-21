import * as np from 'ndarx';

// Train only on known-good sensor windows, one observation per row.
export function fitDetector(training, width) {
  if (!(training instanceof Float64Array) || !Number.isSafeInteger(width) ||
      width < 1 || training.length % width || training.length / width <= width) {
    throw new RangeError('Need more complete training rows than features');
  }
  if (np.tier === 'wasm') {
    const lower = np.withFloat64Scope(s => {
      const samples = s.from(training, [training.length / width, width]);
      return s.read(s.cholesky(s.cov(samples)));
    });
    return makeScorer(training, width, lower);
  }
  const samples = np.fromFloat64Array(training, [training.length / width, width]);
  const lower = np.cholesky(np.cov(samples));
  return makeScorer(training, width, np.toTypedArray(lower));
}

// Greedy selection in sensor priority order. Compare only with retained
// columns so a discarded proxy cannot eliminate a later, distinct signal.
export function selectSensors(correlation, width, cutoff = 0.999) {
  if (!Number.isFinite(cutoff) || cutoff <= 0 || cutoff > 1 ||
      !Number.isSafeInteger(width) || width < 1 || correlation.length !== width * width) {
    throw new RangeError('Invalid correlation matrix or cutoff');
  }
  const kept = [], dropped = [];
  for (let sensor = 0; sensor < width; sensor++) {
    if (Number.isNaN(correlation[sensor * width + sensor])) {
      dropped.push({ sensor, reason: 'constant' });
      continue;
    }
    // Normalizing exact duplicates can round just below one.
    const match = kept.find(i => Math.abs(correlation[sensor * width + i]) >= cutoff * (1 - 2 * Number.EPSILON));
    if (match === undefined) kept.push(sensor);
    else dropped.push({ sensor, reason: 'correlated', match, r: correlation[sensor * width + match] });
  }
  if (!kept.length) throw new RangeError('All sensors are constant');
  return { kept: Object.freeze(kept), dropped };
}

export function fitScreenedDetector(training, width, cutoff = 0.999) {
  if (!(training instanceof Float64Array) || !Number.isSafeInteger(width) ||
      width < 1 || training.length % width || training.length < 2 * width) {
    throw new RangeError('Need at least two complete training rows');
  }
  const rows = training.length / width;
  const samples = np.tier === 'native' ? np.fromFloat64Array(training, [rows, width]) : null;
  const [correlations, scales] = samples
    ? [np.toTypedArray(np.corrcoef(samples)), np.toTypedArray(np.std(samples, { axis: 0, ddof: 1 }))]
    : np.withFloat64Scope(s => {
      const x = s.from(training, [rows, width]);
      return [s.read(s.corrcoef(x)), s.read(s.stdAlong(x, 0, 1))];
    });
  const { kept, dropped } = selectSensors(correlations, width, cutoff);
  const count = kept.length;
  if (rows <= count) throw new RangeError('Need more training rows than retained sensors');

  // If R = L L^T then the sample covariance factor is diag(std) L.
  // Only the small retained correlation matrix needs to be gathered.
  const retained = new Float64Array(count * count);
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < count; j++) retained[i * count + j] = correlations[kept[i] * width + kept[j]];
  }
  const lower = samples ? np.toTypedArray(np.cholesky(np.fromFloat64Array(retained, [count, count])))
    : np.withFloat64Scope(s => s.read(s.cholesky(s.from(retained, [count, count]))));
  for (let i = 0; i < count; i++) {
    const scale = scales[kept[i]];
    if (!(scale > 0 && Number.isFinite(scale))) throw new RangeError('Unrepresentable sensor scale');
    for (let j = 0; j <= i; j++) lower[i * count + j] *= scale;
  }
  const score = makeScorer(training, width, lower, kept);
  return { kept, dropped, score };
}

// Keep a split center so a fractional mean survives a large sensor baseline.
// The scorer retains only the center, lower factor and one scratch row.
export function makeScorer(training, stride, lower, columns) {
  const width = columns?.length ?? stride;
  if (!Number.isSafeInteger(stride) || stride < 1 || !training.length ||
      training.length % stride || lower.length !== width * width) {
    throw new RangeError('Incompatible training and factor dimensions');
  }
  const origin = columns ? Float64Array.from(columns, j => training[j]) : training.slice(0, width);
  const mean = new Float64Array(width);
  const work = new Float64Array(width);
  for (let offset = 0; offset < training.length; offset += stride) {
    for (let j = 0; j < width; j++) {
      const y = (training[offset + (columns ? columns[j] : j)] - origin[j]) - work[j];
      const next = mean[j] + y;
      work[j] = (next - mean[j]) - y;
      mean[j] = next;
    }
  }
  for (let j = 0; j < width; j++) mean[j] /= training.length / stride;

  function evaluate(batch, threshold) {
    if (!(batch instanceof Float64Array) || batch.length % stride) {
      throw new RangeError('Expected complete Float64 sensor rows');
    }
    const rows = batch.length / stride;
    const scores = threshold === undefined ? new Float64Array(rows) : null;
    let alerts = 0;
    for (let r = 0; r < rows; r++) {
      let distance = 0;
      for (let i = 0; i < width; i++) {
        let residual = (batch[r * stride + (columns ? columns[i] : i)] - origin[i]) - mean[i];
        for (let j = 0; j < i; j++) residual -= lower[i * width + j] * work[j];
        const z = residual / lower[i * width + i];
        work[i] = z;
        distance += z * z;
      }
      if (!Number.isFinite(distance)) throw new RangeError('Nonfinite anomaly score');
      if (scores) scores[r] = distance;
      else if (distance > threshold) alerts++;
    }
    return scores ?? alerts;
  }

  const score = batch => evaluate(batch);
  score.countAbove = (batch, threshold) => {
    if (!Number.isFinite(threshold)) throw new RangeError('Expected a finite cutoff');
    return evaluate(batch, threshold);
  };
  return score;
}

// Calibrate once on a separate healthy window. Ties at the cutoff stay normal.
export function calibrate(score, healthy, targetRate = 0.01) {
  if (!Number.isFinite(targetRate) || targetRate <= 0 || targetRate >= 0.5) {
    throw new RangeError('Expected a false alarm target between 0 and 0.5');
  }
  const values = score(healthy);
  if (values.length * targetRate < 1) {
    throw new RangeError('Need at least one expected tail observation for calibration');
  }
  const levels = np.percentile(values, [50, 100 * (1 - targetRate)]);
  const [baseline, threshold] = np.toTypedArray(levels);
  if (!Number.isFinite(baseline) || !Number.isFinite(threshold)) throw new RangeError('Invalid calibration scores');
  return Object.freeze({ baseline, threshold, targetRate });
}

// Count strict exceedances on existing scores. Keep raw scores in JS
// and keep ndarx scores on their backend until the scalar is ready.
export function countAlerts(scores, threshold) {
  if (!Number.isFinite(threshold)) throw new RangeError('Expected a finite cutoff');
  if (scores instanceof Float64Array) {
    let count = 0;
    for (let i = 0; i < scores.length; i++) count += Number(scores[i] > threshold);
    return count;
  }
  if (scores.dtype !== 'float64' || scores.ndim !== 1) {
    throw new TypeError('Expected a Float64 score vector');
  }
  return np.withFloat64Scope(s => s.countNonzero(s.greater(s.borrow(scores), threshold)));
}

// Supply independently labeled holdouts. Never retune on these observations.
export function evaluateDetector(score, calibration, healthy, faults) {
  const normal = score(healthy);
  const abnormal = score(faults);
  if (!normal.length || !abnormal.length) throw new RangeError('Both holdouts must be nonempty');
  const falsePositives = countAlerts(normal, calibration.threshold);
  const truePositives = countAlerts(abnormal, calibration.threshold);
  const median = np.median(normal);
  return {
    healthy: normal.length, faults: abnormal.length,
    falsePositives, truePositives, falseNegatives: abnormal.length - truePositives,
    falsePositiveRate: falsePositives / normal.length, detectionRate: truePositives / abnormal.length,
    medianShift: median - calibration.baseline,
  };
}
