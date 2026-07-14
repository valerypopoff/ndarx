import { bench, describe } from 'vitest';
import { arange, array, sort } from '../js/experimental.js';

const n1k = arange(1_000).sliceAxis(0, null, null, -1);
const n100k = arange(100_000).sliceAxis(0, null, null, -1);
const n1m = arange(1_000_000).sliceAxis(0, null, null, -1);

const axisBase = array(Array.from({ length: 1_000 * 100 }, (_, i) => i), [1_000, 100]);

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
