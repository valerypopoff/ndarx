import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wasmFixture } from '../tests/support/protected-wasm-fixture.mjs';
import { commitWasmReport, parseArgs, runWasmTier, wasmWorkerArgs } from './wasm-report.mjs';
import { beginComparisonOutputAttempt, failComparisonOutputAttempt } from './comparison-output.mjs';

function workerFixture() {
  const input = wasmFixture().candidate;
  const report = JSON.parse(input.files.get(input.envelope.observations[0].report.file));
  const { execution, ...payload } = report.samples[0].native;
  const result = { status: 0, signal: null, stdout: JSON.stringify(payload), stderr: '', execution };
  const options = parseArgs(['--wasm-flavor', 'scalar']);
  const root = payload.artifactProvenance.packageRoot;
  return { payload, result, options, root };
}

test('parent CLI rejects ambiguous singleton options but preserves repeatable workload selection', () => {
  for (const [flag, value] of [
    ['--samples', '4'], ['--threads', '1'], ['--target-ms', '2'], ['--wasm-flavor', 'scalar'],
    ['--package-root', 'package'], ['--release-provenance', 'provenance'], ['--out', 'report.md'], ['--json', 'report.json'],
  ]) assert.throws(() => parseArgs([flag, value, flag, value]), /duplicate option/);
  assert.throws(() => parseArgs(['--help', '-h']), /duplicate option/);
  assert.throws(() => parseArgs(['--list-cases', '--list-cases']), /duplicate option/);
  assert.throws(() => parseArgs(['--json-only', '--json-only', '--json', 'report.json']), /duplicate option/);
  assert.throws(() => parseArgs(['--json', '  ']), /invalid value/);
  assert.throws(() => parseArgs(['--json', 'report\0.json']), /invalid value/);
  assert.deepEqual(parseArgs(['--case', 'add_100K', '--case', 'add_1M']).caseIds, ['add_100K', 'add_1M']);
});

test('JSON-only requires a single explicit JSON destination and never selects or forwards Markdown output', () => {
  assert.equal(parseArgs([]).jsonOnly, false);
  assert.match(parseArgs([]).outPath, /wasm-slowdown\.md$/);
  for (const flavor of ['scalar', 'simd', 'relaxed-simd']) {
    const options = parseArgs(['--samples', '4', '--threads', '1', '--wasm-flavor', flavor,
      '--json-only', '--json', 'fresh-report.json']);
    assert.equal(options.jsonOnly, true);
    assert.equal(options.outPath, null);
    assert.equal(options.jsonPath, 'fresh-report.json');
    assert.equal(options.samples, 4);
    assert.equal(options.threads, '1');
    for (const tier of ['native', 'wasm']) {
      const args = wasmWorkerArgs(tier, 'installed-package', true, options);
      assert.deepEqual(args.slice(1), [tier, '--package-root', 'installed-package', '--wasm-flavor', flavor]);
    }
  }
  assert.throws(() => parseArgs(['--json-only']), /requires an explicit --json/);
  for (const args of [
    ['--json-only', '--json', 'report.json', '--out', 'report.md'],
    ['--out', 'report.md', '--json', 'report.json', '--json-only'],
  ]) assert.throws(() => parseArgs(args), /forbids --out/);
  assert.throws(() => parseArgs(['--json-only', '--json', 'benchmarks/reports/wasm-slowdown.md']), /default Markdown report/);
  assert.throws(() => parseArgs(['--wasm-flavor', 'scalar', '--json-only', '--json', 'benchmarks/reports/wasm-slowdown.json']), /separate/);
});

test('JSON-only publication skips Markdown formatting and removes isolation before writing JSON', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-json-only-publication-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const json = join(root, 'report.json');
  const attempt = beginComparisonOutputAttempt(json);
  let cleaned = false;
  const report = { synthetic: true }; // Deliberately lacks the fields required by the Markdown formatter.
  commitWasmReport(report, null, attempt, { dispose() {
    assert.equal(existsSync(json), false);
    assert.equal(existsSync(attempt.markerPath), true);
    cleaned = true;
  } });
  assert.equal(cleaned, true);
  assert.equal(attempt.finished, true);
  assert.deepEqual(JSON.parse(await readFile(json, 'utf8')), report);
  assert.deepEqual(await readdir(root), ['report.json']);
});

test('JSON-only cleanup failure cannot publish success and preserves the failed JSON attempt', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-json-only-cleanup-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const attempt = beginComparisonOutputAttempt(join(root, 'report.json'));
  assert.throws(() => commitWasmReport({ synthetic: true }, null, attempt, {
    dispose() { throw new Error('synthetic isolation cleanup failure'); },
  }), /synthetic isolation cleanup failure/);
  assert.equal(attempt.finished, false);
  assert.equal(existsSync(attempt.outputPath), false);
  failComparisonOutputAttempt(attempt, { error: 'synthetic isolation cleanup failure' });
  assert.equal(JSON.parse(await readFile(attempt.markerPath, 'utf8')).state, 'failed');
  assert.deepEqual(await readdir(root), ['report.json.in-progress.json']);
});

test('parent binds its owned receipt and verifies installed bytes before returning a worker observation', async (t) => {
  const previous = process.env.RUSTUP_TOOLCHAIN;
  t.after(() => {
    if (previous === undefined) delete process.env.RUSTUP_TOOLCHAIN;
    else process.env.RUSTUP_TOOLCHAIN = previous;
  });
  process.env.RUSTUP_TOOLCHAIN = '1.95.0';
  const fixture = workerFixture();
  const expectedExecution = structuredClone(fixture.result.execution);
  const events = [];
  const observed = await runWasmTier('native', 1, 'native->wasm', fixture.root, true, fixture.options, {
    commandRunner: async (command, args, options) => {
      events.push('child');
      assert.equal(command, process.execPath);
      assert.deepEqual(args, wasmWorkerArgs('native', fixture.root, true, fixture.options));
      assert.equal(options.cwd, fixture.root);
      assert.equal(options.env.RUSTUP_TOOLCHAIN, '1.95.0');
      assert.equal(options.stdio, 'pipe');
      return fixture.result;
    },
    verifyArtifacts: async (run, { packageRoot }) => {
      events.push('inspect');
      assert.equal(packageRoot, fixture.root);
      assert.deepEqual(run.execution, expectedExecution);
      fixture.result.execution.pid += 100;
    },
  });
  assert.deepEqual(events, ['child', 'inspect']);
  assert.deepEqual(observed.execution, expectedExecution, 'receipt must not alias runner-owned mutable state');
});

test('malformed timing and missing/failed execution receipts fail before installed-file inspection', async () => {
  for (const change of [
    ({ result }) => { delete result.execution; },
    ({ result }) => { result.execution.status = 1; },
    ({ payload, result }) => { payload.results.add_100K.meanMs *= 2; result.stdout = JSON.stringify(payload); },
  ]) {
    const fixture = workerFixture();
    change(fixture);
    await assert.rejects(runWasmTier('native', 1, 'native->wasm', fixture.root, true, fixture.options, {
      commandRunner: async () => fixture.result,
      verifyArtifacts: async () => assert.fail('invalid child evidence must not inspect installed bytes'),
    }), /invalid native worker evidence/);
  }
});

test('physical verification and child cleanup failures cannot return a worker observation', async () => {
  const fixture = workerFixture();
  await assert.rejects(runWasmTier('native', 1, 'native->wasm', fixture.root, true, fixture.options, {
    commandRunner: async () => fixture.result,
    verifyArtifacts: async () => { throw new Error('installed bytes changed'); },
  }), /installed bytes changed/);
  const failure = Object.assign(new Error('child could not be stopped'), { cleanupComplete: false });
  const error = await runWasmTier('native', 1, 'native->wasm', fixture.root, true, fixture.options, {
    commandRunner: async () => { throw failure; },
    verifyArtifacts: async () => assert.fail('failed child must not inspect installed bytes'),
  }).catch((value) => value);
  assert.equal(error, failure);
  assert.equal(error.cleanupComplete, false);
  assert.match(error.message, /failed native worker for sample 1/);
});
