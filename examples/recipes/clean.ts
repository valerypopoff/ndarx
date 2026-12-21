import assert from 'node:assert/strict';
import { fromFloat64Array, withFloat64Scope } from 'ndarx';

// A resident table holds primary temperature, backup, demand and sensor ID.
const table = fromFloat64Array(Float64Array.of(
  20, 19, 100, 41,
  23, 24, NaN, 42,
  Infinity, NaN, 120, 43,
  NaN, 22, 110, 44,
), [4, 4]);
// One separate backing buffer per output, each large enough for all rows.
const buffers = Array.from({ length: 3 }, () => new Float64Array(table.shape[0]));

function query(rows: number) {
  return withFloat64Scope(s => {
    const source = s.borrow(table);
    const batch = rows === table.shape[0] ? source : s.slice(source, `0:${rows},:`);
    // First finite of 0 or 1, then demand and ID. All three must be finite.
    return s.readFiniteColumns(batch, [[0, 1], 2, 3], buffers);
  });
}

// Consume each prefix before the next query. Buffer tails can hold old data.
for (const rows of [4, 3]) {
  const columns = query(rows);
  columns.forEach((col, i) => assert.equal(col.buffer, buffers[i].buffer));
  assert.deepEqual(columns.map(col => [...col]), rows === 4
    ? [[20, 22], [100, 110], [41, 44]] : [[20], [100], [41]]);
  console.log('clean | temperature, demand and ID', ...columns);
}
