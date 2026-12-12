// Keep registration separate so lifecycle tests can inject a collector
// without mocking Vitest's own suite functions.
type Reduction = 'sumAll' | 'meanAll' | 'minAll' | 'maxAll';
type Fixture = Record<Reduction, () => number>;

export function registerReductionBenchmarks({ describe, bench, ones, arange }: {
  describe: (title: string, register: () => void) => void;
  bench: (title: string, run: () => void, options: { setup(): void; teardown(): void }) => void;
  ones: (shape: number[]) => Fixture;
  arange: (size: number) => Fixture;
}) {
  const fixtures = new Map<string, Fixture>();

  function reductionSuite(title: string, operation: Reduction, sizes: readonly number[], kind: 'ones' | 'arange' = 'ones') {
    describe(title, () => {
      for (const size of sizes) {
        let array: Fixture | undefined;
        const expected = kind === 'ones'
          ? (operation === 'sumAll' ? size : 1)
          : ({ sumAll: size * (size - 1) / 2, meanAll: (size - 1) / 2, minAll: 0, maxAll: size - 1 })[operation];
        const validate = (fixture: Fixture) => {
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
}
