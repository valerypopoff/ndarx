import test from 'node:test';
import assert from 'node:assert/strict';
import { rankAlerts } from './alerts.mjs';

test('rank alerts without separating readings, IDs or timestamps from their scores', () => {
  const rows = [[NaN, 4, 1000, -1], [7, 2, 1001, 42], [3, 4, 1002, 31],
    [7, 5, 1003, 41], [NaN, 6, 1004, 0], [9, 2, 1005, 39]];
  const data = Float64Array.from(rows.flat());
  const ranked = rankAlerts(data);
  assert.deepEqual(data, Float64Array.from(rows.flat()));
  data.fill(0);
  assert.deepEqual(ranked, Float64Array.from([5, 1, 3, 2, 0, 4].flatMap(i => rows[i])));
  assert.deepEqual(rankAlerts(new Float64Array()), new Float64Array());
  assert.throws(() => rankAlerts(Float64Array.of(1, 2, 3)), TypeError);
});
