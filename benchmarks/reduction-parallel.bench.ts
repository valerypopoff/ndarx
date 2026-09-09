/**
 * Benchmarks: Current reduction throughput at large sizes (C.1)
 *
 * Measures the current adaptive sumAll, meanAll, minAll, and maxAll kernels.
 * A native build with multiple Rayon workers may use parallel reduction above
 * its operation-specific threshold; a one-worker or unsupported path remains
 * scalar. This file does not claim to compare parallel and scalar kernels.
 *
 * Fixtures are created only for selected cases, outside warmup/run timing,
 * and shared by kind/size for this file, as in the original inventory.
 * A selected 100M case still needs 800 MB; selecting 1M must not allocate it. This lazy setup
 * differs from the old eagerly allocated inventory.
 */
import { bench, describe } from 'vitest';
import { ones, arange } from '../js/experimental.js';

type Reduction = 'sumAll' | 'meanAll' | 'minAll' | 'maxAll';
const fixtures = new Map<string, ReturnType<typeof ones>>();

function reductionSuite(title: string, operation: Reduction, sizes: readonly number[], kind: 'ones' | 'arange' = 'ones') {
  describe(title, () => {
    for (const size of sizes) {
      let array: ReturnType<typeof ones> | undefined;
      const expected = kind === 'ones'
        ? (operation === 'sumAll' ? size : 1)
        : ({ sumAll: size * (size - 1) / 2, meanAll: (size - 1) / 2, minAll: 0, maxAll: size - 1 })[operation];
      const validate = (fixture: ReturnType<typeof ones>) => {
        const actual = fixture[operation]();
        if (actual !== expected) throw new Error(`${operation} ${kind} ${size}: expected ${expected}, received ${actual}`);
      };
      bench(`${size / 1_000_000}M elements`, () => {
        array![operation]();
      }, {
        setup() {
          // Tinybench calls setup separately for warmup and measured run. Share
          // the selected input across both phases and later operations so the
          // 800 MB fixture is never duplicated merely to run another case.
          const key = `${kind}/${size}`;
          const fixture = fixtures.get(key) ?? (kind === 'ones' ? ones([size]) : arange(size));
          validate(fixture);
          fixtures.set(key, fixture);
          array = fixture;
        },
        teardown() {
          try {
            if (array) validate(array);
          } finally {
            // Clear the task's binding; the file owns the shared selected cache.
            array = undefined;
          }
        },
      });
    }
  });
}

const sizes = [1_000_000, 10_000_000] as const;
const largeSizes = [...sizes, 100_000_000];

reductionSuite('reduction-throughput — sumAll (ones, current adaptive kernel)', 'sumAll', largeSizes);
reductionSuite('reduction-throughput — sumAll (arange, current adaptive kernel)', 'sumAll', sizes, 'arange');
reductionSuite('reduction-throughput — meanAll (ones, current adaptive kernel)', 'meanAll', largeSizes);
reductionSuite('reduction-throughput — minAll (current adaptive kernel)', 'minAll', sizes);
reductionSuite('reduction-throughput — maxAll (current adaptive kernel)', 'maxAll', sizes);
