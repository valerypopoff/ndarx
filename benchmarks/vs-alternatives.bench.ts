// @ts-nocheck
/**
 * Operation-aligned JavaScript comparison microbenchmarks.
 *
 * Each describe block is one comparison contract. Implementations in a block
 * therefore share operation, shape, float64 data, input fixture, and allocation
 * semantics. NumPy and environment-stamped stable/experimental evidence belong
 * in comparison-report.mjs; this Vitest inventory is the focused JS view.
 */
import { bench, describe } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

import * as stable from '../js/index.js';
import * as experimental from '../js/experimental.js';

const require = createRequire(import.meta.url);
const ndarray = require('ndarray');
const ndarrayOps = require('ndarray-ops');
const manifest = JSON.parse(
  readFileSync(new URL('./comparison-cases.json', import.meta.url), 'utf8'),
);
const ALLOCATION_ITERATION_BUDGET_BYTES = 128 * 1024 * 1024;

type Implementation = {
  id: string;
  run: () => number | Float64Array | unknown;
  materialize: (value: unknown) => number | Float64Array;
};

function makeArange(n: number): Float64Array {
  const values = new Float64Array(n);
  for (let index = 0; index < n; index += 1) values[index] = index;
  return values;
}

function makeSortFixture(n: number): Float64Array {
  const values = new Float64Array(n);
  const { sortMultiplier, sortModulus } = manifest.fixture;
  for (let index = 0; index < n; index += 1) {
    values[index] = ((index + 1) * sortMultiplier) % sortModulus;
  }
  return values;
}

function ndarxImplementation(benchmarkCase: any, surface: 'stable' | 'experimental'): Implementation {
  const library = surface === 'stable' ? stable : experimental;
  const n = benchmarkCase.shape.at(-1);
  let run: Implementation['run'];
  if (benchmarkCase.operation === 'add') {
    const left = library.arange(n);
    const right = library.arange(n);
    if (benchmarkCase.allocation === 'preallocate') {
      const out = library.zeros([n]);
      run = () => {
        library.addInto(left, right, out);
        return out;
      };
    } else {
      run = () => library.add(left, right);
    }
  } else if (benchmarkCase.operation === 'sum') {
    const source = library.arange(n);
    run = () => library.sum(source);
  } else if (benchmarkCase.operation === 'concatenate') {
    const left = library.arange(n).reshape([1, n]);
    const right = library.arange(n).reshape([1, n]);
    run = () => library.concatenate([left, right], { axis: 0 });
  } else if (benchmarkCase.operation === 'cumsum') {
    const source = library.arange(n);
    if (benchmarkCase.allocation === 'preallocate') {
      const out = library.zeros([n]);
      run = () => {
        library.cumsum(source, { out });
        return out;
      };
    } else {
      run = () => library.cumsum(source);
    }
  } else if (benchmarkCase.operation === 'sort') {
    const source = library.array(Array.from(makeSortFixture(n)));
    run = () => library.sort(source);
  } else {
    throw new Error(`unsupported Vitest comparison operation ${benchmarkCase.operation}`);
  }
  return {
    id: `ndarx [${surface}]`,
    run,
    materialize: (value) => (
      typeof value === 'number' ? value : library.toTypedArray(value)
    ),
  };
}

function rawImplementation(benchmarkCase: any): Implementation {
  const n = benchmarkCase.shape.at(-1);
  let run: Implementation['run'];
  if (benchmarkCase.operation === 'add') {
    const left = makeArange(n);
    const right = makeArange(n);
    if (benchmarkCase.allocation === 'preallocate') {
      const out = new Float64Array(n);
      run = () => {
        for (let index = 0; index < n; index += 1) out[index] = left[index] + right[index];
        return out;
      };
    } else {
      run = () => {
        const out = new Float64Array(n);
        for (let index = 0; index < n; index += 1) out[index] = left[index] + right[index];
        return out;
      };
    }
  } else if (benchmarkCase.operation === 'sum') {
    const source = makeArange(n);
    run = () => {
      let total = 0;
      for (let index = 0; index < n; index += 1) total += source[index];
      return total;
    };
  } else if (benchmarkCase.operation === 'concatenate') {
    const left = makeArange(n);
    const right = makeArange(n);
    run = () => {
      const out = new Float64Array(n * 2);
      out.set(left);
      out.set(right, n);
      return out;
    };
  } else if (benchmarkCase.operation === 'cumsum') {
    const source = makeArange(n);
    const scan = (out: Float64Array) => {
      out[0] = source[0];
      for (let index = 1; index < n; index += 1) out[index] = out[index - 1] + source[index];
      return out;
    };
    if (benchmarkCase.allocation === 'preallocate') {
      const out = new Float64Array(n);
      run = () => scan(out);
    } else {
      run = () => scan(new Float64Array(n));
    }
  } else if (benchmarkCase.operation === 'sort') {
    const source = makeSortFixture(n);
    run = () => Float64Array.from(source).sort();
  } else {
    throw new Error(`unsupported Float64Array operation ${benchmarkCase.operation}`);
  }
  return { id: 'Float64Array', run, materialize: (value) => value as Float64Array };
}

function ndarrayOpsImplementation(benchmarkCase: any): Implementation {
  const n = benchmarkCase.shape.at(-1);
  const left = ndarray(makeArange(n), [n]);
  if (benchmarkCase.operation === 'add') {
    const right = ndarray(makeArange(n), [n]);
    const out = ndarray(new Float64Array(n), [n]);
    return {
      id: 'ndarray-ops',
      run: () => {
        ndarrayOps.add(out, left, right);
        return out;
      },
      materialize: (value) => value.data,
    };
  }
  return {
    id: 'ndarray-ops',
    run: () => ndarrayOps.sum(left),
    materialize: (value) => value as number,
  };
}

function assertClose(actual: number, expected: number, label: string): void {
  const tolerance = Math.max(1e-9, Math.abs(expected) * 1e-10);
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > tolerance) {
    throw new Error(`${label}: expected ${expected}, received ${actual}`);
  }
}

function verify(benchmarkCase: any, implementation: Implementation): void {
  const output = implementation.materialize(implementation.run());
  const n = benchmarkCase.shape.at(-1);
  if (benchmarkCase.operation === 'sum') {
    assertClose(output as number, n * (n - 1) / 2, implementation.id);
    return;
  }
  const values = output as Float64Array;
  if (benchmarkCase.operation === 'add') {
    for (const index of [0, Math.floor(n / 2), n - 1]) {
      assertClose(values[index], 2 * index, `${implementation.id} add[${index}]`);
    }
  } else if (benchmarkCase.operation === 'concatenate') {
    if (values.length !== n * 2) throw new Error(`${implementation.id} concatenate length mismatch`);
    assertClose(values[n + Math.floor(n / 2)], Math.floor(n / 2), implementation.id);
  } else if (benchmarkCase.operation === 'cumsum') {
    for (const index of [0, Math.floor(n / 2), n - 1]) {
      assertClose(values[index], index * (index + 1) / 2, implementation.id);
    }
  } else if (benchmarkCase.operation === 'sort') {
    for (let index = 1; index < values.length; index += 1) {
      if (values[index - 1] > values[index]) throw new Error(`${implementation.id} sort is not monotonic`);
    }
  }
}

function benchmarkOptions(benchmarkCase: any): Record<string, number> {
  if (benchmarkCase.allocation !== 'allocate') {
    return { time: 80, warmupTime: 0 };
  }
  const n = benchmarkCase.shape.at(-1);
  const outputElements = benchmarkCase.operation === 'concatenate' ? n * 2 : n;
  const iterations = Math.max(
    1,
    Math.floor(ALLOCATION_ITERATION_BUDGET_BYTES / (outputElements * 8)),
  );
  // A 1ms time floor is shorter than the capped iteration batch, so iterations
  // dominate while Tinybench still produces a valid sample distribution.
  return { time: 1, warmupTime: 0, iterations, warmupIterations: 1 };
}

const jsCases = manifest.cases.filter((benchmarkCase: any) => (
  benchmarkCase.operation !== 'matmul' && benchmarkCase.jsBaselines.length > 0
));

for (const benchmarkCase of jsCases) {
  describe(`${benchmarkCase.id} (matched float64 ${benchmarkCase.allocation})`, () => {
    const implementationIds = [
      ...benchmarkCase.ndarxSurfaces.map((surface: string) => `ndarx [${surface}]`),
      ...benchmarkCase.jsBaselines,
    ];
    for (const implementationId of implementationIds) {
      let implementation: Implementation | undefined;
      const makeImplementation = (): Implementation => {
        if (implementationId.startsWith('ndarx [')) {
          const surface = implementationId.includes('[stable]') ? 'stable' : 'experimental';
          return ndarxImplementation(benchmarkCase, surface);
        }
        return implementationId === 'Float64Array'
          ? rawImplementation(benchmarkCase)
          : ndarrayOpsImplementation(benchmarkCase);
      };
      const options = {
        ...benchmarkOptions(benchmarkCase),
        setup: () => {
          implementation = makeImplementation();
          verify(benchmarkCase, implementation);
        },
        teardown: () => {
          implementation = undefined;
          globalThis.gc?.();
        },
      };
      bench(implementationId, () => {
        if (!implementation) throw new Error(`missing benchmark implementation ${implementationId}`);
        return implementation.run();
      }, options);
    }
  });
}
