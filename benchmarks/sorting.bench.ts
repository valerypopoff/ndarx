import { bench, describe } from 'vitest';
import { arange, array, sort } from '../js/experimental.js';

const n1k = arange(1_000).sliceAxis(0, null, null, -1);
const n100k = arange(100_000).sliceAxis(0, null, null, -1);
const n1m = arange(1_000_000).sliceAxis(0, null, null, -1);

const axisRows = 1_000;
const axisColumns = 100;

// Use independent modular permutations for rows and columns. The resulting
// matrix contains each integer exactly once and has descending neighbours in
// every row and every column, so neither axis benchmark receives sorted input.
const axisValues = Array.from({ length: axisRows * axisColumns }, (_, index) => {
  const row = Math.floor(index / axisColumns);
  const column = index % axisColumns;
  const permutedRow = (row * 811 + 37) % axisRows;
  const permutedColumn = (column * 37 + 11) % axisColumns;
  return permutedRow * axisColumns + permutedColumn;
});

function hasDescendingPair(start: number, stride: number, length: number): boolean {
  for (let i = 1; i < length; i++) {
    if (axisValues[start + (i - 1) * stride] > axisValues[start + i * stride]) return true;
  }
  return false;
}

for (let row = 0; row < axisRows; row++) {
  if (!hasDescendingPair(row * axisColumns, 1, axisColumns)) {
    throw new Error(`axis-sort fixture row ${row} is already sorted`);
  }
}
for (let column = 0; column < axisColumns; column++) {
  if (!hasDescendingPair(column, axisColumns, axisRows)) {
    throw new Error(`axis-sort fixture column ${column} is already sorted`);
  }
}

const axisBase = array(axisValues, [axisRows, axisColumns]);

describe('sort throughput', () => {
  bench('sort 1K', () => {
    sort(n1k);
  });

  bench('sort 100K', () => {
    sort(n100k);
  });

  bench('sort 1M', () => {
    sort(n1m);
  });
});

describe('sort axis variants', () => {
  bench('sort axis=0 (1000x100)', () => {
    sort(axisBase, { axis: 0 });
  });

  bench('sort axis=1 (1000x100)', () => {
    sort(axisBase, { axis: 1 });
  });
});
