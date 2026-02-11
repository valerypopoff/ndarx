/**
 * Benchmarks: Elementwise operations at various array sizes.
 *
 * Covers: add, multiply, power, sqrt, abs, negative
 * Sizes: 1K, 100K, 10M elements
 */
import { bench, describe } from 'vitest';
import { zeros, ones, arange, add, multiply, power, powerScalar, sqrt, abs, negative, addScalar } from '../js/index.js';

// Pre-allocate arrays at each size tier
const sizes = [1_000, 100_000, 10_000_000] as const;
const labels = ['1K', '100K', '10M'] as const;

const arrays = sizes.map((n) => ({
  a: arange(n),
  b: ones([n]),
}));

describe('Elementwise — add (array + array)', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      add(arrays[i].a, arrays[i].b);
    });
  }
});

describe('Elementwise — addScalar (array + scalar)', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      addScalar(arrays[i].a, 1.0);
    });
  }
});

describe('Elementwise — multiply (array × array)', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      multiply(arrays[i].a, arrays[i].b);
    });
  }
});

describe('Elementwise — power (array ** scalar)', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      powerScalar(arrays[i].a, 2);
    });
  }
});

describe('Elementwise — sqrt', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      sqrt(arrays[i].a);
    });
  }
});

describe('Elementwise — abs', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      abs(arrays[i].a);
    });
  }
});

describe('Elementwise — negative', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      negative(arrays[i].a);
    });
  }
});
