import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createVitest, parseCLI } from 'vitest/node';
import { defaultExclude } from 'vitest/config';
import { parseArgs, vitestInvocation } from './run-vitest-benches.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const originalDefaultExcludes = [...defaultExclude];
const live = 'benchmarks/reduction-parallel.bench.ts';
const competitor = 'benchmarks/vs-alternatives.bench.ts';
const archive = 'benchmarks/reports/local/before/source/benchmarks/reduction-parallel.bench.ts';
const dependency = 'node_modules/copied/benchmarks/reduction-parallel.bench.ts';
const build = 'dist/benchmarks/reduction-parallel.bench.ts';

const staged = 'target/consumer/benchmarks/reduction-parallel.bench.ts';

const scenarios = [
  { name: 'direct file selection', filters: [live], expected: [live] },
  { name: 'direct complete inventory', filters: [], expected: [live, competitor] },
  { name: 'wrapper default inventory', wrapper: [], expected: [live] },
  { name: 'wrapper custom live file', wrapper: ['--filter', live, '--name', 'sumAll.*1M'], expected: [live] },
  { name: 'wrapper explicit competitor', wrapper: ['--filter', competitor], expected: [competitor] },
  { name: 'explicit archive path', filters: [archive], expected: [] },
  { name: 'wrapper explicit archive path', wrapper: ['--filter', archive], expected: [] },
  { name: 'explicit dependency path', filters: [dependency], expected: [] },
  { name: 'installed consumer path', filters: [staged], expected: [] },
  { name: 'explicit build path', filters: [build], expected: [] },
];

for (const scenario of scenarios) {
  test(`real no-timing Vitest discovery: ${scenario.name}`, async (t) => {
    const temporary = mkdtempSync(join(tmpdir(), 'ndarx-vitest-discovery-'));
    t.after(() => rmSync(temporary, { recursive: true, force: true }));
    for (const path of [live, competitor, archive, dependency, build, staged]) {
      const target = join(temporary, path);
      mkdirSync(dirname(target), { recursive: true });
      // Glob discovery must never execute any module, including the live one.
      writeFileSync(target, 'throw new Error("discovery imported a benchmark module");\n');
    }

    let filters = scenario.filters;
    let options = {};
    if (scenario.wrapper) {
      const invocation = vitestInvocation(parseArgs(scenario.wrapper), join(temporary, 'unused.json'));
      const parsed = parseCLI(['vitest', ...invocation.args.slice(1)]);
      filters = parsed.filter;
      options = parsed.options;
      // Installed Vitest's CLI normalizes this before passing options to createVitest.
      if (options.exclude) {
        options.cliExclude = options.exclude;
        delete options.exclude;
      }
    }

    const context = await createVitest('benchmark', {
      ...options,
      root: temporary,
      config: join(root, 'vitest.config.ts'),
      watch: false,
    });
    try {
      const selected = (await context.globTestSpecifications(filters))
        .map((specification) => relative(temporary, specification.moduleId).replaceAll('\\', '/'));
      assert.deepEqual(selected.sort(), [...scenario.expected].sort());
      for (const pattern of originalDefaultExcludes) assert.ok(context.config.exclude.includes(pattern));
      assert.ok(context.config.exclude.includes('benchmarks/reports/**'));
      assert.deepEqual(context.state.getFiles(), [], 'glob discovery does not collect or run benchmark modules');
    } finally {
      await context.close();
    }
    assert.deepEqual(defaultExclude, originalDefaultExcludes, 'CLI exclusions do not mutate Vitest global defaults');
  });
}
