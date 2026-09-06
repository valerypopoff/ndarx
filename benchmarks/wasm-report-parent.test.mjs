import assert from 'node:assert/strict';
import test from 'node:test';
import { wasmFixture } from '../tests/support/protected-wasm-fixture.mjs';
import { parseArgs, runWasmTier, wasmWorkerArgs } from './wasm-report.mjs';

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
  assert.throws(() => parseArgs(['--json', '  ']), /invalid value/);
  assert.throws(() => parseArgs(['--json', 'report\0.json']), /invalid value/);
  assert.deepEqual(parseArgs(['--case', 'add_100K', '--case', 'add_1M']).caseIds, ['add_100K', 'add_1M']);
});

test('parent binds its owned receipt and verifies installed bytes before returning a worker observation', async () => {
  const fixture = workerFixture();
  const expectedExecution = structuredClone(fixture.result.execution);
  const events = [];
  const observed = await runWasmTier('native', 1, 'native->wasm', fixture.root, true, fixture.options, {
    commandRunner: async (command, args, options) => {
      events.push('child');
      assert.equal(command, process.execPath);
      assert.deepEqual(args, wasmWorkerArgs('native', fixture.root, true, fixture.options));
      assert.equal(options.cwd, fixture.root);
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
