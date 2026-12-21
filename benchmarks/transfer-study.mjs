/** Untimed feasibility check for the transfer study. Never produces a timing claim. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorkflowAdapters, readLocalWorkflowContext } from './workflow-adapters.mjs';
import { createWorkflowFixture, verifyWorkflowOutput, WORKFLOW_COLUMN_COUNT as columns,
  WORKFLOW_PROJECTION_WIDTH as width, WORKFLOW_PROJECTION_WEIGHTS as weights } from './workflow-cases.mjs';

export const boundaries = Object.freeze(['resident', 'import', 'complete']);

export function projectionFixture(rows) {
  assert([1_000, 10_000, 100_000].includes(rows), 'unregistered study size');
  return createWorkflowFixture({ id: `transfer-${rows}`, rows, dtype: 'float64', kind: 'workflow',
    task: 'batch-projection', outputMode: 'full', scenario: 'inline' });
}

// The model is fixed for all three boundaries. Only request data moves.
export function prepareProjection(ops, fixture, boundary, inspect = null) {
  assert(boundaries.includes(boundary), 'unknown transfer boundary');
  const shape = [fixture.case.rows, columns];
  const load = data => ops.load(data, shape);
  const model = ops.load(Float64Array.from(weights), [columns, width]);
  let resident;
  try {
    if (boundary === 'resident') resident = load(fixture.inputs.samples);
  } catch (error) {
    ops.release(model);
    throw error;
  }
  return {
    run(samples) {
      const temporaries = [];
      const hold = value => { temporaries.push(value); return value; };
      try {
        const input = resident ?? hold(load(samples));
        const center = hold(ops.mean(input));
        const scale = hold(ops.std(input));
        const standardized = hold(ops.divide(hold(ops.subtract(input, center)), scale));
        const result = hold(ops.matmul(standardized, model));
        inspect?.(input, result);
        if (boundary === 'complete') return ops.export(result);
        return temporaries.pop(); // Transfer ownership to the caller for deferred export.
      } finally {
        for (const value of temporaries.reverse()) ops.release(value);
      }
    },
    dispose() {
      if (resident) ops.release(resident);
      ops.release(model);
    },
  };
}

export function checkBoundary(adapter, fixture, boundary) {
  const ops = adapter.projectionOps;
  const reference = fixture.inputs.samples.slice();
  const label = `${adapter.id}/${fixture.case.rows}/${boundary}`;
  const runner = prepareProjection(ops, fixture, boundary, (input, result) => {
    assert.deepEqual(result.shape, fixture.expected.shape, label);
    assert.equal(result.dtype, 'float64', label);
    assert.deepEqual(ops.export(input), reference, `${label} changed runtime input`);
  });
  function invoke() {
    const request = reference.slice();
    const result = runner.run(request);
    let values;
    if (boundary === 'complete') values = result;
    else {
      try {
        values = ops.export(result);
      } finally {
        ops.release(result);
      }
    }
    assert(values instanceof Float64Array && values.buffer instanceof ArrayBuffer
      && values.buffer !== request.buffer && values.buffer !== fixture.inputs.samples.buffer
      && values.buffer.byteLength === values.byteLength, `${label} needs an owned result`);
    assert.deepEqual(request, reference, `${label} changed request`);
    return values;
  }
  try {
    const first = invoke();
    const checked = verifyWorkflowOutput(fixture, first, label);
    const second = invoke();
    assert.notEqual(first.buffer, second.buffer, `${label} reused output`);
    first.fill(NaN);
    const repeated = verifyWorkflowOutput(fixture, second, label);
    assert.equal(repeated.sha256, checked.sha256, `${label} repeat changed`);
    let maximumAbsoluteError = 0;
    for (let i = 0; i < second.length; i++) {
      maximumAbsoluteError = Math.max(maximumAbsoluteError, Math.abs(second[i] - fixture.expected.values[i]));
    }
    return { boundary, ...checked, maximumAbsoluteError };
  } finally {
    runner.dispose();
  }
}

function sources() {
  return Object.fromEntries(['transfer-study.mjs', 'workflow-adapters.mjs', 'workflow-cases.mjs',
    '../examples/preprocess-contract.mjs', 'package-lock.json'].map(name => [
    name, createHash('sha256').update(readFileSync(new URL(name, import.meta.url))).digest('hex'),
  ]));
}

export async function preflight(localPackageRoot) {
  const context = await readLocalWorkflowContext({ localPackageRoot });
  const before = sources();
  const adapters = await createWorkflowAdapters({
    include: ['ndarx-stable', 'numpy-ts'], packageRoot: context.localPackageRoot,
  });
  for (const { projectionOps: ops, id } of adapters) {
    const data = Float64Array.of(1, 2, 3, 4);
    const input = ops.load(data, [2, 2]);
    try {
      data.fill(NaN);
      const copy = ops.export(input);
      assert.deepEqual(copy, Float64Array.of(1, 2, 3, 4), `${id} aliases request`);
      copy.fill(NaN);
      assert.deepEqual(ops.export(input), Float64Array.of(1, 2, 3, 4), `${id} aliases export`);
    } finally {
      ops.release(input);
    }
  }
  const cases = [100_000, 1_000, 10_000].map(rows => {
    const fixture = projectionFixture(rows);
    return { rows, inputHash: fixture.inputHash, oracleHash: fixture.expectedHash, tolerance: fixture.tolerance,
      implementations: adapters.map(adapter => {
        const checks = boundaries.map(boundary => checkBoundary(adapter, fixture, boundary));
        assert.equal(new Set(checks.map(check => check.sha256)).size, 1,
          `${adapter.id}/${rows} changed output across boundaries`);
        return { id: adapter.id, checks };
      }) };
  });
  await readLocalWorkflowContext(context);
  const [peer] = await createWorkflowAdapters({ include: ['numpy-ts'] });
  assert.deepEqual(peer.provenance, adapters[1].provenance, 'numpy-ts source changed during preflight');
  assert.deepEqual(sources(), before, 'study source changed during preflight');
  return { schemaVersion: 1, purpose: 'untimed-preflight', claimEligible: false, node: process.version,
    platform: process.platform, arch: process.arch, sources: before,
    peers: adapters.map(adapter => adapter.provenance), cases };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [flag, root, ...rest] = process.argv.slice(2);
  assert(flag === '--local-package-root' && root && !rest.length,
    'usage: npm run bench:transfer:preflight -- --local-package-root <installed ndarx>');
  console.log(JSON.stringify(await preflight(root), null, 2));
}
