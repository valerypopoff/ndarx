import { withFloat64Scope } from 'ndarx';

// Rows arrive in dispatch order: severity, sensor ID, timestamp, reading.
// Equal scores retain arrival order. Unscored alerts remain at the end.
export function rankAlerts(rows) {
  if (!(rows instanceof Float64Array) || rows.length % 4) {
    throw new TypeError('expected Float64 rows with four fields per alert');
  }
  if (!rows.length) return new Float64Array();
  return withFloat64Scope(s => {
    const table = s.from(rows, [rows.length / 4, 4]);
    const order = s.argsort(table, { column: 0, descending: true });
    return s.readRows(table, order);
  });
}
