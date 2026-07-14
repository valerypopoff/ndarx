/**
 * Benchmarks: Indexing and advanced indexing operations.
 *
 * Covers: getItem (string-based), booleanMask, take
 */
import { bench, describe } from 'vitest';
import { arange, array } from '../js/experimental.js';

const arr1d = arange(100000);
const arr2d = arange(10000).reshape([100, 100]);

describe('Indexing — getItem string (basic slice)', () => {
  bench('1D[::2] on 100K', () => {
    arr1d.getItem('::2');
  });
  bench('2D[10:50, 20:80] on 100×100', () => {
    arr2d.getItem('10:50, 20:80');
  });
  bench('2D[..., 0] on 100×100', () => {
    arr2d.getItem('..., 0');
  });
});

describe('Indexing — booleanMask', () => {
  // Create a bool mask (every other element)
  const mask1k = array(
    Array.from({ length: 1000 }, (_, i) => (i % 2 === 0 ? 1 : 0)),
    [1000],
    'bool',
  );
  const src1k = arange(1000);

  const mask10k = array(
    Array.from({ length: 10000 }, (_, i) => (i % 3 === 0 ? 1 : 0)),
    [10000],
    'bool',
  );
  const src10k = arange(10000);

  bench('1K elements, 50% true', () => {
    src1k.booleanMask(mask1k);
  });
  bench('10K elements, 33% true', () => {
    src10k.booleanMask(mask10k);
  });
});

describe('Indexing — take', () => {
  const indices100 = Array.from({ length: 100 }, (_, i) => i * 10);
  const indices1k = Array.from({ length: 1000 }, (_, i) => i);

  bench('take 100 from 100K', () => {
    arr1d.take(indices100, 0);
  });
  bench('take 1K from 100K', () => {
    arr1d.take(indices1k, 0);
  });
});
