import { isSharedArrayBuffer } from 'node:util/types';
import { withFloat64Scope } from 'ndarx';

// Rows arrive in dispatch order: severity, sensor ID, timestamp, reading.
// Equal scores retain arrival order. Unscored alerts remain at the end.
export function rankAlerts(rows, limit) {
  if (!(rows instanceof Float64Array) || rows.length % 4) {
    throw new TypeError('expected Float64 rows with four fields per alert');
  }
  const count = rows.length / 4;
  if (limit === undefined) limit = count;
  if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('expected a nonnegative integer limit');
  if (!count || !limit) return new Float64Array();
  if (limit < count && limit <= 32 && count <= 2 ** 32) {
    // Keep comparisons and the final gather on the same private snapshot.
    if (isSharedArrayBuffer(rows.buffer)) rows = new Float64Array(rows);
    return shortlist(rows, limit);
  }
  const ranked = withFloat64Scope(s => {
    const table = s.from(rows, [rows.length / 4, 4]);
    const order = s.argsort(table, { column: 0, descending: true });
    return s.readRows(table, order);
  });
  return limit < count ? ranked.slice(0, limit * 4) : ranked;
}

// Keep only the best row indices. Strict improvement preserves ties even
// at the cutoff. Every numeric score outranks a missing one.
function shortlist(rows, limit) {
  const best = new Uint32Array(limit);
  let size = 0;
  for (let row = 0; row < rows.length / 4; row++) {
    const score = rows[4 * row];
    let j = size;
    if (!Number.isNaN(score)) {
      while (j && !(rows[4 * best[j - 1]] >= score)) {
        if (j < limit) best[j] = best[j - 1];
        j--;
      }
    }
    if (j < limit) best[j] = row;
    if (size < limit) size++;
  }
  const result = new Float64Array(limit * 4);
  for (let i = 0; i < limit; i++) {
    for (let field = 0; field < 4; field++) result[i * 4 + field] = rows[4 * best[i] + field];
  }
  return result;
}
