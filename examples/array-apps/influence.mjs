import * as np from 'ndarx';
import { withFloat64Scope } from 'ndarx';

// Back substitution bounds each component of R^-1 b for |b_i| <= 1.
// n times the two infinity norms bounds the spectral condition number.
// Use the small SVD when cancellation could make this bound too loose.
function checkCondition(data, n, singularValues) {
  const bounds = new Float64Array(n);
  let norm = 0, inverse = 0;
  for (let i = n - 1; i >= 0; i--) {
    const diagonal = Math.abs(data[i * n + i]);
    let sum = diagonal, rhs = 1;
    for (let j = i + 1; j < n; j++) {
      const magnitude = Math.abs(data[i * n + j]);
      sum += magnitude;
      rhs += magnitude * bounds[j];
    }
    bounds[i] = rhs / diagonal;
    norm = Math.max(norm, sum);
    inverse = Math.max(inverse, bounds[i]);
  }
  if (n * norm * inverse < 1 / Math.sqrt(Number.EPSILON)) return;
  const singular = singularValues();
  if (singular[n - 1] <= Math.sqrt(Number.EPSILON) * singular[0]) {
    throw new RangeError('expected a well-conditioned full-rank design');
  }
}

// The caller supplies a fixed design, including the intercept if wanted.
// No fitting or data-dependent preprocessing takes place before row deletion.
export function diagnoseFit(design, targets) {
  const [rows, columns] = design.shape;
  if (design.ndim !== 2 || !columns || rows <= columns ||
      targets.ndim !== 1 || targets.size !== rows) {
    throw new RangeError('expected more observations than coefficients and one target per row');
  }
  const [q, r] = np.qr(design);
  checkCondition(np.toTypedArray(r), columns, () => np.toTypedArray(np.svd(r)[1]));
  const projection = np.matmul(targets, q);
  return deletionErrors(targets, q, projection, np.solve(r, projection));
}

// Repeated fits from row-major JS batches. Only independent exports survive.
export function diagnoseBatch(design, targets, columns) {
  const rows = targets.length;
  if (!Number.isSafeInteger(columns) || columns < 1 || rows <= columns ||
      design.length !== rows * columns) {
    throw new RangeError('expected more observations than coefficients and one target per row');
  }
  if (np.tier === 'native') {
    const fit = diagnoseFit(np.fromFloat64Array(design, [rows, columns]), np.fromFloat64Array(targets, [rows]));
    return { ...fit, coefficients: np.toTypedArray(fit.coefficients) };
  }
  // The JS targets already hold the original values. Copy them once for
  // the mutable residuals instead of exporting another backend snapshot.
  return withFloat64Scope(s => {
    const x = s.from(design, [rows, columns]);
    const y = s.from(targets, [rows]);
    const [q, r] = s.qr(x);
    checkCondition(s.read(r), columns, () => s.read(s.svd(r)[1]));
    const projection = s.matmul(y, q);
    const coefficients = s.read(s.solve(r, projection));
    return scoreRows(new Float64Array(targets), s.read(q), s.read(projection), coefficients, columns);
  });
}

// A reduced SVD's left factor spans the same space. The benchmark uses
// this function with both bases to keep the scoring work identical.
export function deletionErrors(targets, basis, projection, coefficients) {
  const columns = basis.shape[1];
  // Compute fitted values from the orthogonal projection while visiting
  // each row for leverage. Reuse the owned target export for errors.
  const errors = np.toTypedArray(targets);
  const values = np.toTypedArray(basis), weights = np.toTypedArray(projection);
  return scoreRows(errors, values, weights, coefficients, columns);
}

function scoreRows(errors, values, weights, coefficients, columns) {
  const rows = errors.length;
  const leverage = new Float64Array(rows);
  for (let i = 0; i < rows; i++) {
    let h = 0, fitted = 0;
    for (let j = 0; j < columns; j++) {
      const value = values[i * columns + j];
      h += value * value;
      fitted += value * weights[j];
    }
    if (!(1 - h > Math.sqrt(Number.EPSILON))) {
      throw new RangeError('deleting this row makes the fit unstable');
    }
    leverage[i] = h;
    errors[i] = (errors[i] - fitted) / (1 - h);
    if (!Number.isFinite(errors[i])) throw new RangeError('nonfinite deletion error');
  }
  return { coefficients, leverage, errors };
}
