import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { parseArgs, recordVitestObservation, validateVitestMeasurements, vitestInvocation } from './run-vitest-benches.mjs';

const entry = fileURLToPath(new URL('./run-vitest-benches.mjs', import.meta.url));
const root = dirname(dirname(entry));

test('default invocation preserves the one-shot serialized first-party inventory', () => {
  const options = parseArgs([]);
  assert.equal(options.threads, '1');
  assert.equal(options.tier, 'native');
  assert.equal(options.output, join(root, 'benchmarks', 'reports', 'current-vitest.json'));
  assert.deepEqual(vitestInvocation(options, 'raw.json'), {
    filters: ['benchmarks/'],
    excludes: ['benchmarks/reports/**', 'benchmarks/vs-alternatives.bench.ts'],
    nameFilter: null,
    args: [
      join(root, 'node_modules', 'vitest', 'vitest.mjs'),
      'bench', '--run', '--no-file-parallelism', '--maxWorkers=1',
      '--outputJson', 'raw.json', 'benchmarks/',
      '--exclude', 'benchmarks/reports/**',
      '--exclude', 'benchmarks/vs-alternatives.bench.ts',
    ],
  });
});

test('named selection keeps regex and paths as literal CLI argument data', () => {
  const filter = 'benchmarks/a path/$(do-not-run); "quoted".bench.ts';
  const name = String.raw`^-sum \[100K\] (stable|experimental)$`;
  const options = parseArgs(['--filter', filter, '--name', name, '--filter', 'other.bench.ts']);
  const invocation = vitestInvocation(options, 'raw output;$(literal).json');
  assert.deepEqual(invocation.filters, [filter, 'other.bench.ts']);
  assert.deepEqual(invocation.excludes, ['benchmarks/reports/**']);
  assert.equal(invocation.nameFilter, name);
  assert.equal(invocation.args.at(-1), `--testNamePattern=${name}`);
  assert.equal(invocation.args.filter((arg) => arg.startsWith('--testNamePattern=')).length, 1);
  assert.ok(invocation.args.includes(filter));
  assert.equal(invocation.args[invocation.args.indexOf('--outputJson') + 1], 'raw output;$(literal).json');
  assert.ok(invocation.args.includes('--run'));
  assert.ok(invocation.args.includes('--maxWorkers=1'));
});

test('named selection accepts an option-looking regex as one named value', () => {
  const invocation = vitestInvocation(parseArgs(['--name', '-sum', '--filter', 'x.bench.ts']), 'raw.json');
  assert.equal(invocation.args.at(-1), '--testNamePattern=-sum');
});

test('installed Vitest CLI interprets the literal invocation without changing selectors', async () => {
  const { parseCLI } = await import('vitest/node');
  const filter = 'benchmarks/a path/$(literal); "quoted".bench.ts';
  const name = String.raw`-sum \[1M\] (stable|experimental)$`;
  const invocation = vitestInvocation(parseArgs(['--filter', filter, '--name', name]), 'raw output.json');
  const parsed = parseCLI(['vitest', ...invocation.args.slice(1)]);
  assert.deepEqual(parsed.filter, [filter]);
  assert.equal(parsed.options.testNamePattern, name);
  assert.equal(parsed.options.outputJson, 'raw output.json');
  assert.equal(parsed.options.run, true);
  assert.equal(parsed.options.fileParallelism, false);
  assert.equal(parsed.options.maxWorkers, 1);
});

test('selectors fail closed on missing, empty, invalid, repeated, and unbounded values', () => {
  for (const args of [
    ['--name'], ['--name', ''], ['--name', '  '], ['--name', '['],
    ['--name', 'sum'], ['--name', 'sum', '--filter', ''],
    ['--filter', '  '], ['--filter', '-t'], ['--filter'],
    ['--filter', 'x.bench.ts', '--name', 'sum', '--name', 'mean'],
    ['--filter', 'x.bench.ts', '--testNamePattern', 'sum'],
  ]) assert.throws(() => parseArgs(args), undefined, JSON.stringify(args));
});

test('thread and tier validation remain intact', () => {
  assert.equal(parseArgs(['--threads', 'inherited', '--tier', 'wasm']).threads, 'inherited');
  assert.equal(parseArgs(['--threads', '2']).threads, '2');
  for (const args of [['--threads', '0'], ['--threads', '1.5'],
    ['--threads', '9007199254740992'], ['--threads', '9'.repeat(400)], ['--tier', 'gpu']]) {
    assert.throws(() => parseArgs(args));
  }
});

function observationFixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'ndarx-vitest-observation-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const outputPath = join(directory, 'wrapped.json');
  const rawOutputPath = join(directory, 'attempt.raw.json');
  const details = {
    suite: 'ndarx-vitest-benchmark-inventory', requestedTier: 'wasm',
    thread: { mode: '1', policy: 'fixed:1', environment: { RAYON_NUM_THREADS: '1' } },
    filters: ['benchmarks/reduction-parallel.bench.ts'],
    excludes: ['benchmarks/reports/**'], nameFilter: 'sumAll.* 1M elements$',
  };
  return { directory, outputPath, rawOutputPath, details };
}

function measuredReport() {
  return { files: [{ groups: [{ benchmarks: [{ name: 'sum', hz: 12.5, sampleCount: 2 }] }] }] };
}

test('a successful retry preserves the previous failed marker and raw observation', async (t) => {
  const fixture = observationFixture(t);
  const { outputPath, rawOutputPath, details } = fixture;
  const markerPath = `${outputPath}.in-progress.json`;
  await assert.rejects(recordVitestObservation({
    ...fixture,
    runChild() { writeFileSync(rawOutputPath, 'partial first attempt'); return { status: 1 }; },
    wrapReport() { assert.fail('failed child must not wrap'); },
  }), /exited with 1/);
  const previousBytes = readFileSync(markerPath, 'utf8');
  const retryRaw = join(fixture.directory, 'retry.raw.json');
  const raw = measuredReport();
  await recordVitestObservation({
    ...fixture, rawOutputPath: retryRaw, details: { ...details, nameFilter: 'retry' },
    runChild() { writeFileSync(retryRaw, JSON.stringify(raw)); return { status: 0 }; },
    wrapReport: (vitest) => ({ vitest }),
  });
  const saved = readFileSync(`${retryRaw}.previous-attempt.json`, 'utf8');
  assert.equal(saved, previousBytes);
  const previous = JSON.parse(saved);
  assert.equal(previous.state, 'failed');
  assert.equal(previous.rawOutputPath, rawOutputPath);
  assert.equal(previous.nameFilter, details.nameFilter);
  assert.equal(readFileSync(rawOutputPath, 'utf8'), 'partial first attempt');
  assert.deepEqual(JSON.parse(readFileSync(outputPath, 'utf8')), { vitest: raw });
  assert.equal(existsSync(retryRaw), false);
  assert.equal(existsSync(markerPath), false);
});

test('retry preserves malformed prior marker bytes and refuses to overwrite prior history', async (t) => {
  const fixture = observationFixture(t);
  const { outputPath, rawOutputPath } = fixture;
  const markerPath = `${outputPath}.in-progress.json`;
  const history = `${rawOutputPath}.previous-attempt.json`;
  writeFileSync(markerPath, '{unfinished marker');
  writeFileSync(outputPath, 'previous output');
  writeFileSync(history, 'existing receipt');
  await assert.rejects(recordVitestObservation({
    ...fixture,
    runChild() { assert.fail('history collision must fail before launching'); },
    wrapReport() { assert.fail('history collision must fail before wrapping'); },
  }), { code: 'EEXIST' });
  assert.equal(readFileSync(history, 'utf8'), 'existing receipt');
  assert.equal(readFileSync(markerPath, 'utf8'), '{unfinished marker');
  assert.equal(readFileSync(outputPath, 'utf8'), 'previous output');
  const retryRaw = join(fixture.directory, 'new-attempt.raw.json');
  await assert.rejects(recordVitestObservation({
    ...fixture, rawOutputPath: retryRaw,
    runChild: () => ({ status: 1 }),
    wrapReport() { assert.fail('failed child must not wrap'); },
  }), /exited with 1/);
  assert.equal(readFileSync(`${retryRaw}.previous-attempt.json`, 'utf8'), '{unfinished marker');
});

for (const scenario of [
  { name: 'failed child with partial raw JSON', child: { status: 1 }, raw: '{partial', error: /exited with 1/ },
  { name: 'signaled child', child: { status: null, signal: 'SIGTERM' }, raw: '{}', error: /SIGTERM/ },
  { name: 'spawn failure', child: { status: null, error: new Error('spawn denied') }, error: /spawn denied/ },
  { name: 'missing raw JSON', child: { status: 0 }, error: /without its requested JSON/ },
  { name: 'malformed raw JSON', child: { status: 0 }, raw: '{malformed', error: SyntaxError },
  { name: 'empty measurement set', child: { status: 0 }, raw: JSON.stringify({ files: [] }), error: /without any measured/ },
  { name: 'incomplete measurement', child: { status: 0 }, raw: JSON.stringify({ files: [{ groups: [{ benchmarks: [{ hz: 0, sampleCount: 0 }] }] }] }), error: /completed positive measurement/ },
  { name: 'report wrapping failure', child: { status: 0 }, raw: JSON.stringify(measuredReport()), error: /wrapper failed/, wrapError: true },
]) {
  test(`observation failure retains evidence and selectors: ${scenario.name}`, async (t) => {
    const fixture = observationFixture(t);
    const { directory, outputPath, rawOutputPath, details } = fixture;
    writeFileSync(outputPath, 'previous successful report');
    let wrapped = false;
    await assert.rejects(recordVitestObservation({
      ...fixture,
      runChild() {
        const marker = JSON.parse(readFileSync(`${outputPath}.in-progress.json`, 'utf8'));
        assert.equal(marker.state, 'in-progress');
        assert.equal(marker.rawOutputPath, rawOutputPath);
        for (const [key, value] of Object.entries(details)) assert.deepEqual(marker[key], value);
        assert.equal(existsSync(outputPath), false);
        if (scenario.raw !== undefined) writeFileSync(rawOutputPath, scenario.raw);
        return scenario.child;
      },
      wrapReport() {
        wrapped = true;
        throw new Error('wrapper failed');
      },
    }), scenario.error);
    assert.equal(wrapped, Boolean(scenario.wrapError));
    const marker = JSON.parse(readFileSync(`${outputPath}.in-progress.json`, 'utf8'));
    assert.equal(marker.state, 'failed');
    for (const [key, value] of Object.entries(details)) assert.deepEqual(marker[key], value);
    assert.equal(marker.rawOutputPath, scenario.raw === undefined ? null : rawOutputPath);
    assert.equal(existsSync(outputPath), false);
    assert.equal(existsSync(rawOutputPath), scenario.raw !== undefined);
    if (scenario.raw !== undefined) assert.equal(readFileSync(rawOutputPath, 'utf8'), scenario.raw);
    const archived = readdirSync(directory).filter((name) => name.startsWith('wrapped.last-successful-'));
    assert.equal(archived.length, 1);
    assert.equal(readFileSync(join(directory, archived[0]), 'utf8'), 'previous successful report');
  });
}

test('successful observation removes raw data only after validated wrapped publication', async (t) => {
  const fixture = observationFixture(t);
  const { outputPath, rawOutputPath, details } = fixture;
  const raw = measuredReport();
  await recordVitestObservation({
    ...fixture,
    runChild() {
      writeFileSync(rawOutputPath, JSON.stringify(raw));
      return { status: 0 };
    },
    async wrapReport(vitest) {
      assert.deepEqual(vitest, raw);
      assert.equal(existsSync(rawOutputPath), true);
      assert.equal(existsSync(outputPath), false);
      assert.equal(JSON.parse(readFileSync(`${outputPath}.in-progress.json`, 'utf8')).state, 'in-progress');
      return { policy: details, vitest };
    },
  });
  assert.deepEqual(JSON.parse(readFileSync(outputPath, 'utf8')), { policy: details, vitest: raw });
  assert.equal(existsSync(rawOutputPath), false);
  assert.equal(existsSync(`${outputPath}.in-progress.json`), false);
});

test('measured report validation accepts the observed nested Vitest report shape', () => {
  assert.equal(validateVitestMeasurements({ files: [
    { groups: [] },
    { groups: [{ benchmarks: [{ name: 'sum', hz: 12.5, sampleCount: 2, samples: [] }] }] },
  ] }), 1);
});

test('empty, all-skipped, malformed, and incomplete reports cannot become successful observations', () => {
  for (const report of [
    null, {}, { files: [] }, { files: [{ groups: [] }] },
    { files: [{ groups: [{ benchmarks: [] }] }] },
    { files: [{}] }, { files: [{ groups: [{}] }] },
    ...[null, {}, { hz: 0, sampleCount: 2 }, { hz: Infinity, sampleCount: 2 },
      { hz: 1, sampleCount: 0 }, { hz: 1, sampleCount: 1.5 }]
      .map((benchmark) => ({ files: [{ groups: [{ benchmarks: [benchmark] }] }] })),
  ]) assert.throws(() => validateVitestMeasurements(report));
});

test('import does not execute main or change thread policy', () => {
  // --help makes an accidental main invocation harmless but still observable.
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    process.argv = [process.execPath, 'import-probe.mjs', '--help'];
    const before = JSON.stringify(process.env);
    await import(${JSON.stringify(new URL('./run-vitest-benches.mjs', import.meta.url).href)});
    if (JSON.stringify(process.env) !== before) throw new Error('import changed environment');
    process.stdout.write('imported');
  `], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 10000 });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, 'imported');
  assert.equal(result.stderr, '');
});

test('help exits without preflight, output attempts, or benchmark execution', (t) => {
  const temporary = mkdtempSync(join(tmpdir(), 'ndarx-vitest-help-'));
  t.after(() => rmSync(temporary, { recursive: true, force: true }));
  const output = join(temporary, 'never-written.json');
  const result = spawnSync(process.execPath, [entry, '--help', '--name', 'sum', '--output', output], {
    cwd: temporary, encoding: 'utf8', windowsHide: true, timeout: 10000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--name <regex>/);
  assert.equal(result.stderr, '');
  assert.equal(existsSync(output), false);
  assert.deepEqual(readdirSync(temporary), []);
});
