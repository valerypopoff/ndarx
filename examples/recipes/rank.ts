import assert from 'node:assert/strict';
import { withFloat64Scope } from 'ndarx';

// Each row contains severity and sensor ID. Ties keep arrival order.
const alerts = Float64Array.of(7, 101, NaN, 102, 9, 103, 7, 104);
// For a small dashboard, keep just the winning indices. This recipe
// assumes a private two-column input. Copy shared data before ranking.
function rankAlerts(rows: Float64Array, limit = rows.length / 2): Float64Array {
  if (rows.length % 2) throw new TypeError('expected severity and ID pairs');
  if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('invalid limit');
  const count = rows.length / 2;
  if (!limit || !count) return new Float64Array();
  if (limit < count && limit <= 32 && count <= 2 ** 32) {
    const best = new Uint32Array(limit);
    for (let i = 0; i < count; i++) {
      const score = rows[2 * i];
      let j = Math.min(i, limit);
      // Stop at equal scores. A numeric score always displaces a NaN.
      while (j && !Number.isNaN(score) && !(rows[2 * best[j - 1]] >= score)) {
        if (j < limit) best[j] = best[j - 1];
        j--;
      }
      if (j < limit) best[j] = i;
    }
    const out = new Float64Array(limit * 2);
    for (let i = 0; i < limit; i++) {
      out[2 * i] = rows[2 * best[i]];
      out[2 * i + 1] = rows[2 * best[i] + 1];
    }
    return out;
  }

  const ranked = withFloat64Scope(s => {
    // For an existing ndarx Float64 matrix, use s.borrow(matrix).
    const table = s.from(rows, [count, 2]);
    const order = s.argsort(table, { column: 0, descending: true });
    return s.readRows(table, order);
  });
  return limit < count ? ranked.slice(0, 2 * limit) : ranked;
}

const top = rankAlerts(alerts, 2);
assert.deepEqual(top, Float64Array.of(9, 103, 7, 101));
const queue = rankAlerts(alerts);
assert.deepEqual(queue, Float64Array.of(9, 103, 7, 101, 7, 104, NaN, 102));
console.log('rank | severity and sensor ID', queue);
