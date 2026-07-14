/**
 * Benchmarks: Reduction operations at various array sizes.
 *
 * Covers: sum, mean, min, max, argmin, argmax, prod (full + axis)
 * Sizes: 1K, 100K, 10M elements
 */
import { bench, describe } from 'vitest';
import { arange, array } from '../js/experimental.js';

const sizes = [1_000, 100_000, 10_000_000] as const;
const labels = ['1K', '100K', '10M'] as const;

const arrs1d = sizes.map((n) => arange(n));

// 2D arrays for axis reductions (only up to 100K to avoid excessive memory)
const arr2d_small = array(
  Array.from({ length: 1000 }, (_, i) => i),
  [100, 10],
);
const arr2d_med = array(
  Array.from({ length: 100_000 }, (_, i) => i),
  [1000, 100],
);

describe('Reduction — sumAll', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      arrs1d[i].sumAll();
    });
  }
});

describe('Reduction — meanAll', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      arrs1d[i].meanAll();
    });
  }
});

describe('Reduction — minAll', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      arrs1d[i].minAll();
    });
  }
});

describe('Reduction — maxAll', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      arrs1d[i].maxAll();
    });
  }
});

describe('Reduction — argminAll', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      arrs1d[i].argminAll();
    });
  }
});

describe('Reduction — argmaxAll', () => {
  for (let i = 0; i < sizes.length; i++) {
    bench(labels[i], () => {
      arrs1d[i].argmaxAll();
    });
  }
});

describe('Reduction — prodAll', () => {
  // Only 1K (prod overflows quickly on large arrays)
  bench('1K', () => {
    arrs1d[0].prodAll();
  });
});

describe('Reduction — sumAxis(0) on 2D', () => {
  bench('100×10', () => {
    arr2d_small.sumAxis(0);
  });
  bench('1000×100', () => {
    arr2d_med.sumAxis(0);
  });
});

describe('Reduction — sumAxis(1) on 2D', () => {
  bench('100×10', () => {
    arr2d_small.sumAxis(1);
  });
  bench('1000×100', () => {
    arr2d_med.sumAxis(1);
  });
});

describe('Reduction — meanAxis(0) on 2D', () => {
  bench('100×10', () => {
    arr2d_small.meanAxis(0);
  });
  bench('1000×100', () => {
    arr2d_med.meanAxis(0);
  });
});
