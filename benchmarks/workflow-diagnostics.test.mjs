import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createDemoSamples } from '../examples/preprocess-worker.mjs';
import {
  createPreprocessSamples,
  createWorkflowFixture,
  selectWorkflowCases,
  verifyWorkflowOutput,
} from './workflow-cases.mjs';
import {
  collectWorkflowDiagnostic,
  createWorkflowDiagnosticReport,
  invokeWorkflowDiagnosticWorker,
  parseWorkflowDiagnosticArgs,
  runOwnedWorkflowWorker,
  runWorkflowDiagnostic,
} from './workflow-diagnostics.mjs';

test('workflow diagnostic keeps the peer set counterbalanced and requires a fresh output', () => {
  assert.throws(() => parseWorkflowDiagnosticArgs([]), /--output is required/);
  assert.throws(() => parseWorkflowDiagnosticArgs([
    '--output', 'report.json', '--rounds', '5',
  ]), /Williams cycles of 6/);
  const parsed = parseWorkflowDiagnosticArgs([
    '--output', 'report.json', '--case', 'add-100k', '--rounds', '6', '--processes', '3',
  ]);
  assert.deepEqual(parsed.caseIds, ['add-100k']);
  assert.deepEqual(parsed.implementations, ['ndarx-stable', 'numpy-ts', 'typedarray']);
});

test('workflow diagnostic fixtures fail closed for unsupported dtype, wrong values, and mutation', () => {
  const benchmarkCase = selectWorkflowCases({ caseIds: ['add-100k'], profile: 'full' })[0];
  const fixture = createWorkflowFixture(benchmarkCase);
  assert.throws(() => verifyWorkflowOutput(fixture, new Float64Array(fixture.expected.values.length)), /expected/);

  const mutated = createWorkflowFixture(benchmarkCase);
  mutated.inputs.left[0] += 1;
  assert.throws(() => verifyWorkflowOutput(mutated, mutated.expected.values), /mutated diagnostic input/);

  assert.throws(() => createWorkflowFixture({ ...benchmarkCase, dtype: 'float32' }), /only supports float64/);
});

test('workflow diagnostic shares the documented worker recipe fixture exactly', () => {
  assert.deepEqual(createPreprocessSamples(17), createDemoSamples(17));
});

test('worker process failures remain errors rather than becoming missing timing rows', () => {
  assert.throws(() => invokeWorkflowDiagnosticWorker({ mode: 'cold' }, {
    now: () => 0,
    spawn: () => ({ status: 1, stdout: '', stderr: 'missing benchmark peer' }),
  }), /worker failed.*missing benchmark peer/);
  assert.throws(() => invokeWorkflowDiagnosticWorker({ mode: 'cold' }, {
    now: () => 0,
    spawn: () => ({ status: 0, stdout: 'not-json', stderr: '' }),
  }), /one valid JSON result/);
});

test('workflow diagnostic rejects cross-process peer/backend provenance drift', async () => {
  const options = parseWorkflowDiagnosticArgs([
    '--output', 'report.json', '--case', 'sum-100k', '--rounds', '6', '--processes', '3',
  ]);
  const peer = (runtime) => ({
    id: 'ndarx-stable', package: { name: 'ndarx', version: '0.1.0-alpha.1' },
    root: '.', manifestSha256: 'manifest', resolvedEntry: 'index.js', resolvedEntrySha256: 'entry', runtime,
  });
  const typed = { id: 'typedarray', package: null, runtime: { implementation: 'plain-javascript-float64' } };
  const numpy = {
    id: 'numpy-ts', package: { name: 'numpy-ts', version: '1.7.0' }, root: 'benchmarks/node_modules/numpy-ts',
    manifestSha256: 'numpy-manifest', resolvedEntry: 'benchmarks/node_modules/numpy-ts/index.js',
    resolvedEntrySha256: 'numpy-entry', runtime: { backend: 'package-selected', version: '1.7.0' },
  };
  const invokeWorker = (request) => {
    const peers = {
      'ndarx-stable': peer(request.processIndex === 1 ? { tier: 'wasm' } : { tier: 'native' }),
      'numpy-ts': numpy,
      typedarray: typed,
    };
    if (request.mode === 'warm') {
      return {
        pid: request.processIndex + 1,
        processIndex: request.processIndex,
        unsupported: [],
        peers,
        finalMemory: {},
        records: request.implementations.map((implementation) => ({
          implementation,
          status: 'pass',
          calibratedIterations: 1,
          correctness: {},
          rounds: Array.from({ length: request.rounds }, (_, index) => ({
            round: index + 1, millisecondsPerCall: 1, elapsedMs: 1, iterations: 1, correctness: {}, memory: {},
          })),
        })),
      };
    }
    return {
      pid: request.processIndex + 10,
      processIndex: request.processIndex,
      implementation: request.implementation,
      status: 'pass',
      taskElapsedMs: 1,
      correctness: {},
      peer: peers[request.implementation],
    };
  };
  await assert.rejects(
    collectWorkflowDiagnostic(options, { invokeWorker }),
    /warm process 1 resolved ndarx-stable with different package or backend provenance/,
  );
});

test('owned-worker scenario keeps caller input, returns its message, and terminates every worker', async () => {
  const created = [];
  class FakeWorker extends EventEmitter {
    constructor(url) {
      super();
      this.url = url;
      this.terminated = false;
      created.push(this);
    }

    postMessage(message) {
      this.message = message;
      queueMicrotask(() => this.emit('message', { ok: true, result: Float64Array.of(1, 2) }));
    }

    terminate() {
      this.terminated = true;
      return Promise.resolve(0);
    }
  }
  const samples = Float64Array.of(3, 4);
  const result = await runOwnedWorkflowWorker('typedarray', { id: 'worker-case' }, samples, {
    WorkerClass: FakeWorker,
  });
  assert.deepEqual(result, Float64Array.of(1, 2));
  assert.equal(created.length, 1);
  assert.equal(created[0].message.samples, samples);
  assert.equal(created[0].terminated, true);

  class FailingWorker extends FakeWorker {
    postMessage() {
      queueMicrotask(() => this.emit('message', { ok: false, error: 'worker task failed' }));
    }
  }
  await assert.rejects(
    runOwnedWorkflowWorker('typedarray', { id: 'worker-case' }, samples, { WorkerClass: FailingWorker }),
    /worker task failed/,
  );
  assert.equal(created.at(-1).terminated, true);

  class TerminationFailingWorker extends FakeWorker {
    terminate() {
      this.terminated = true;
      return Promise.reject(new Error('could not terminate worker'));
    }
  }
  await assert.rejects(
    runOwnedWorkflowWorker('typedarray', { id: 'worker-case' }, samples, { WorkerClass: TerminationFailingWorker }),
    /termination failed.*could not terminate worker/,
  );

  class EarlyExitWorker extends FakeWorker {
    postMessage() {
      queueMicrotask(() => this.emit('exit', 0));
    }
  }
  await assert.rejects(
    runOwnedWorkflowWorker('typedarray', { id: 'worker-case' }, samples, { WorkerClass: EarlyExitWorker }),
    /exited before returning a result \(code 0\)/,
  );

  class SilentWorker extends FakeWorker {
    postMessage() {}
  }
  await assert.rejects(
    runOwnedWorkflowWorker('typedarray', { id: 'worker-case' }, samples, {
      WorkerClass: SilentWorker,
      timeoutMs: 20,
    }),
    /timed out after 20 ms/,
  );
  assert.equal(created.at(-1).terminated, true);

  class HangingTerminationWorker extends FakeWorker {
    terminate() {
      this.terminated = true;
      return new Promise(() => {});
    }
  }
  await assert.rejects(
    runOwnedWorkflowWorker('typedarray', { id: 'worker-case' }, samples, {
      WorkerClass: HangingTerminationWorker,
      timeoutMs: 20,
    }),
    /timed out after 20 ms/,
  );
  assert.equal(created.at(-1).terminated, true);
});

test('failed collection retains a failure marker and does not publish a partial output', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ndarx-workflow-diagnostic-'));
  const output = join(directory, 'report.json');
  let published = false;
  let failed = null;
  try {
    await assert.rejects(() => runWorkflowDiagnostic({
      ...parseWorkflowDiagnosticArgs(['--output', output, '--case', 'add-100k']),
    }, {
      createOutput: () => ({
        publish: () => { published = true; },
        fail: (error) => { failed = error; },
      }),
      invokeWorker: () => { throw new Error('unavailable benchmark dependency'); },
    }), /unavailable benchmark dependency/);
    assert.equal(published, false);
    assert.match(String(failed?.message), /unavailable benchmark dependency/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('report is permanently labelled as local diagnostic evidence', () => {
  const report = createWorkflowDiagnosticReport({
    processes: 3, warmups: 1, targetMs: 75,
  }, []);
  assert.equal(report.reportOnly, true);
  assert.equal(report.claimEligibility.eligible, false);
  assert.ok(report.claimEligibility.reasons.includes('not-alpha-observation'));
  assert.equal(report.environment.threadEnvironment.RAYON_NUM_THREADS, process.env.RAYON_NUM_THREADS ?? 'unset');
  assert.equal(report.environment.hostControl.load, 'not-observed');
});
