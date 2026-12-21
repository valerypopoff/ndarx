import assert from 'node:assert/strict';
import { withFloat64Scope } from 'ndarx';

// Each row contains severity and sensor ID. Ties keep arrival order.
const alerts = Float64Array.of(7, 101, NaN, 102, 9, 103, 7, 104);
const queue = withFloat64Scope(s => {
  // For an existing ndarx Float64 matrix, use s.borrow(matrix) instead of importing again.
  const table = s.from(alerts, [4, 2]);
  const order = s.argsort(table, { column: 0, descending: true });
  return s.readRows(table, order);
});

assert.deepEqual(queue, Float64Array.of(9, 103, 7, 101, 7, 104, NaN, 102));
console.log('rank | severity and sensor ID', queue);
