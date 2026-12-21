import * as np from 'ndarx';

// Rows are complete samples of memory counters in bytes. The error budget
// applies to the centered matrix as a whole, not to individual counters.
export function compressTelemetry(values, width, fraction = 0.99) {
  if (!(values instanceof Float64Array) || !Number.isSafeInteger(width) || width < 1 ||
      values.length % width || values.length < 2 * width || typeof fraction !== 'number' ||
      !(fraction > 0 && fraction <= 1)) {
    throw new RangeError('Expected complete telemetry rows and a variance fraction in (0, 1]');
  }
  for (let j = 0; j < values.length; j++) {
    if (!Number.isSafeInteger(values[j]) || values[j] < 0) throw new RangeError('Expected byte counters');
  }
  const rows = values.length / width;
  const matrix = np.fromFloat64Array(values, [rows, width]);
  const center = np.mean(matrix, { axis: 0 });
  const [u, s, vh] = np.svd(np.subtract(matrix, center));
  const singular = np.toTypedArray(s);
  let total = 0;
  for (const x of singular) total += x * x;
  let rank = 0, retained = 0;
  while (rank < singular.length && (fraction === 1 ? singular[rank] > 0 : retained < fraction * total)) {
    retained += singular[rank++] ** 2;
  }
  const mean = np.toTypedArray(center);
  const explained = total === 0 ? 1 : retained / total;
  if (!rank) return { rows, rank, explained, mean, scores: new Float64Array(), axes: new Float64Array() };
  // Pack only the retained columns. Exporting a view makes the archive
  // independent of the full factor buffers once this call returns.
  const columns = np.ascontiguousarray(u.getItem(`:,:${rank}`));
  const scores = np.toTypedArray(np.multiply(columns, s.getItem(`:${rank}`)));
  const axes = np.toTypedArray(vh.getItem(`:${rank}`));
  return { rows, rank, explained, mean, scores, axes };
}

export function restoreTelemetry({ rows, rank, mean, scores, axes }) {
  const width = mean.length;
  if (!(mean instanceof Float64Array && scores instanceof Float64Array && axes instanceof Float64Array) ||
      !width || !Number.isSafeInteger(rows) || rows < 2 || !Number.isSafeInteger(rank) ||
      rank < 0 || rank > Math.min(width, rows) || scores.length !== rows * rank || axes.length !== rank * width) {
    throw new RangeError('Invalid telemetry archive');
  }
  if (!rank) {
    const values = new Float64Array(rows * width);
    for (let i = 0; i < rows; i++) values.set(mean, i * width);
    return values;
  }
  const centered = np.matmul(np.fromFloat64Array(scores, [rows, rank]), np.fromFloat64Array(axes, [rank, width]));
  return np.toTypedArray(np.add(centered, np.fromFloat64Array(mean, [width])));
}
