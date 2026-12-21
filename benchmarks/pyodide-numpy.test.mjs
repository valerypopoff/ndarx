/** Explicit offline integration checks after bench:install and bench:install:pyodide. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createWorkflowAdapters } from './workflow-adapters.mjs';
import { createWorkflowFixture, selectWorkflowCases, verifyWorkflowOutput } from './workflow-cases.mjs';
import { invokeWorkflowDiagnosticWorker } from './workflow-diagnostics.mjs';

test('cached Pyodide runs real NumPy with owned JS results and reusable prepared inputs', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('unexpected network access'); });
  const [adapter] = await createWorkflowAdapters({ include: ['pyodide-numpy'] });
  const { info, packages: { numpy } } = JSON.parse(readFileSync(
    new URL('./node_modules/pyodide/pyodide-lock.json', import.meta.url), 'utf8'));
  assert.deepEqual(adapter.provenance.runtime, {
    backend: 'pyodide-wasm', pythonVersion: info.python, numpyVersion: numpy.version, wheelSha256: numpy.sha256,
  });
  const cases = selectWorkflowCases({ caseIds: [
    'roundtrip-100k', 'add-1k', 'sum-1k', 'concatenate-2x100k', 'matmul-256',
    'preprocess-inline-1k', 'batch-full-inline-1k', 'batch-summary-inline-1k',
    'conditioned-preprocess-inline-100k', 'conditioned-batch-full-inline-1k', 'conditioned-batch-summary-inline-1k',
    'roundtrip-100k-f32', 'roundtrip-1m-f32', 'sum-1m-f32', 'sum-10m-f32',
    'add-100k-f32', 'matmul-256-f32', 'batch-full-inline-1k-f32',
  ] });
  for (const benchmarkCase of cases) {
    const fixture = createWorkflowFixture(benchmarkCase);
    assert.equal(adapter.supports(benchmarkCase), null);
    const run = adapter.createRunner(fixture);
    try {
      const original = benchmarkCase.conditioned && fixture.inputs.samples.slice();
      if (original) {
        fixture.inputs.samples.fill(1e16);
        assert.throws(run, /constant column/);
        fixture.inputs.samples.set(original);
        fixture.inputs.samples[0] = NaN;
        assert.throws(run, /NaN/);
        fixture.inputs.samples.set(original);
      }
      const first = run();
      const Type = benchmarkCase.dtype === 'float32' && benchmarkCase.operation !== 'sum'
        ? Float32Array : Float64Array;
      assert.ok(first instanceof Type, benchmarkCase.id);
      assert.equal(first.byteLength, first.buffer.byteLength);
      verifyWorkflowOutput(fixture, first, benchmarkCase.id);
      first.fill(NaN);
      const second = run();
      assert.notEqual(second.buffer, first.buffer);
      verifyWorkflowOutput(fixture, second, benchmarkCase.id);
      if (original) assert.deepEqual(fixture.inputs.samples, original);
    } finally {
      run.dispose();
    }
    assert.throws(run, /destroyed/);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('Pyodide cold child and nested Worker use the cached peer and emit one JSON result', () => {
  const record = invokeWorkflowDiagnosticWorker({
    mode: 'cold', implementation: 'pyodide-numpy', caseId: 'preprocess-worker-1k', processIndex: 0,
  });
  assert.equal(record.status, 'pass');
  assert.equal(record.peer.package.name, 'pyodide');
  assert.equal(record.correctness.length, 10);
  assert.ok(record.adapterLoadMs > 0 && record.taskElapsedMs > 0);
  assert.ok(record.rssBeforeAdapterBytes > 0 && record.rssAfterAdapterBytes > 0);
});
