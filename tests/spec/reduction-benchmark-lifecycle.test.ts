import { Bench, Task } from 'tinybench';
import { afterEach, describe, expect, it, vi } from 'vitest';

type RegisteredBench = {
  group: string;
  name: string;
  run: () => unknown;
  options: { setup: () => void; teardown: () => void };
};

async function collectBenchmarks() {
  vi.resetModules();
  const registered: RegisteredBench[] = [];
  const created: ReturnType<typeof fixture>[] = [];
  let group = '';
  function fixture(kind: 'ones' | 'arange', size: number) {
    const array = {
      kind, size,
      sumAll: vi.fn(() => kind === 'ones' ? size : size * (size - 1) / 2),
      meanAll: vi.fn(() => 1),
      minAll: vi.fn(() => 1),
      maxAll: vi.fn(() => 1),
    };
    created.push(array);
    return array;
  }
  const ones = vi.fn((shape: number[]) => fixture('ones', shape[0]));
  const arange = vi.fn((size: number) => fixture('arange', size));
  vi.doMock('vitest', () => ({
    describe: (name: string, register: () => void) => {
      const previous = group;
      group = name;
      try { register(); } finally { group = previous; }
    },
    bench: (name: string, run: () => unknown, options: RegisteredBench['options']) => {
      registered.push({ group, name, run, options });
    },
  }));
  vi.doMock('../../js/experimental.js', () => ({ ones, arange }));
  await import('../../benchmarks/reduction-parallel.bench.js');
  return { registered, created, ones, arange };
}

afterEach(() => {
  vi.doUnmock('vitest');
  vi.doUnmock('../../js/experimental.js');
  vi.resetModules();
});

describe('selected-only reduction benchmark fixtures', () => {
  it('registers the existing inventory without allocating even the 800 MB fixture', async () => {
    const { registered, created } = await collectBenchmarks();
    expect(registered).toHaveLength(12);
    expect(registered.map(({ group, name }) => `${group} / ${name}`)).toEqual([
      ...['1M', '10M', '100M'].map((size) => `reduction-throughput — sumAll (ones, current adaptive kernel) / ${size} elements`),
      ...['1M', '10M'].map((size) => `reduction-throughput — sumAll (arange, current adaptive kernel) / ${size} elements`),
      ...['1M', '10M', '100M'].map((size) => `reduction-throughput — meanAll (ones, current adaptive kernel) / ${size} elements`),
      ...['minAll', 'maxAll'].flatMap((op) => ['1M', '10M'].map((size) => `reduction-throughput — ${op} (current adaptive kernel) / ${size} elements`)),
    ]);
    expect(created).toEqual([]);
  });

  for (let selected = 0; selected < 12; selected++) {
    it(`binds only selected case ${selected + 1}, with no timed allocation`, async () => {
      const { registered, created, ones, arange } = await collectBenchmarks();
      const entry = registered[selected];
      expect(created).toHaveLength(0);
      entry.options.setup();
      expect(created).toHaveLength(1);
      const expectedSize = Number(entry.name.match(/^\d+/)![0]) * 1_000_000;
      const expectedKind = entry.group.includes('(arange,') ? 'arange' : 'ones';
      expect(created[0]).toMatchObject({ kind: expectedKind, size: expectedSize });
      expect(ones).toHaveBeenCalledTimes(expectedKind === 'ones' ? 1 : 0);
      expect(arange).toHaveBeenCalledTimes(expectedKind === 'arange' ? 1 : 0);
      const method = entry.group.match(/— (\w+)/)![1] as 'sumAll' | 'meanAll' | 'minAll' | 'maxAll';
      expect(created[0][method]).toHaveBeenCalledTimes(1); // Untimed correctness guard.
      entry.run(); entry.run(); entry.run();
      expect(created).toHaveLength(1);
      expect(created[0][method]).toHaveBeenCalledTimes(4);
      entry.options.teardown();
      expect(created[0][method]).toHaveBeenCalledTimes(5); // Post-timing guard.
      expect(() => entry.run()).toThrow(); // Task binding is cleared after this phase.
      entry.options.setup();
      expect(created).toHaveLength(1); // Reuse the file-owned fixture, including warmup -> run.
      entry.options.teardown();
    });
  }

  it('the installed Tinybench lifecycle creates once and reuses the fixture from warmup to run', async () => {
    const { registered, created } = await collectBenchmarks();
    const entry = registered[0];
    let clock = 0;
    const bench = new Bench({ ...entry.options, time: 0, iterations: 1,
      warmupTime: 0, warmupIterations: 1, now: () => ++clock, throws: true });
    const task = new Task(bench, entry.name, entry.run);
    expect(created).toHaveLength(0);
    await task.warmup();
    expect(created).toHaveLength(1);
    expect(() => entry.run()).toThrow();
    await task.run();
    expect(created).toHaveLength(1);
    expect(task.result?.error).toBeUndefined();
    expect(task.runs).toBe(1);
    expect(() => entry.run()).toThrow();
  });

  it('the full inventory retains the original five shared fixtures, not one allocation per operation', async () => {
    const { registered, created } = await collectBenchmarks();
    for (const entry of registered) {
      entry.options.setup();
      entry.run();
      entry.options.teardown();
    }
    expect(created.map(({ kind, size }) => `${kind}/${size}`)).toEqual([
      'ones/1000000', 'ones/10000000', 'ones/100000000', 'arange/1000000', 'arange/10000000',
    ]);
    expect(created.reduce((total, array) => total + array.size * 8, 0)).toBe(976_000_000);
  });

  it('bad setup values fail before publishing a runnable fixture', async () => {
    const { registered, ones } = await collectBenchmarks();
    ones.mockImplementationOnce(() => ({ kind: 'ones', size: 1_000_000,
      sumAll: vi.fn(() => NaN), meanAll: vi.fn(() => 1), minAll: vi.fn(() => 1), maxAll: vi.fn(() => 1) }));
    const entry = registered[0];
    expect(() => entry.options.setup()).toThrow(/expected/);
    expect(() => entry.run()).toThrow();
    expect(() => entry.options.teardown()).not.toThrow();
  });

  it('a failed post-timing guard still releases the fixture reference', async () => {
    const { registered, created } = await collectBenchmarks();
    const entry = registered[0];
    entry.options.setup();
    created[0].sumAll.mockReturnValue(0);
    expect(() => entry.options.teardown()).toThrow(/expected/);
    expect(() => entry.run()).toThrow();
  });
});
