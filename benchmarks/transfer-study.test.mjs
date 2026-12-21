import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkflowAdapters } from './workflow-adapters.mjs';
import { boundaries, checkBoundary, prepareProjection, projectionFixture } from './transfer-study.mjs';

test('full projections agree with the independent oracle in both real implementations', async () => {
  const fixture = projectionFixture(1_000);
  for (const adapter of await createWorkflowAdapters({ include: ['ndarx-stable', 'numpy-ts'] })) {
    const results = boundaries.map(boundary => checkBoundary(adapter, fixture, boundary));
    assert.deepEqual(results.map(r => r.length), [2_000, 2_000, 2_000]);
    assert.equal(new Set(results.map(r => r.sha256)).size, 1);
  }
});

test('only input import and output delivery move across the three boundaries', () => {
  const fixture = projectionFixture(1_000);
  for (const boundary of boundaries) {
    const events = [];
    const owned = new Set();
    const ops = { release: value => assert(owned.delete(value)), export: () => events.push('export') };
    for (const op of ['load', 'mean', 'std', 'subtract', 'divide', 'matmul']) {
      ops[op] = () => {
        events.push(op);
        const value = {};
        owned.add(value);
        return value;
      };
    }
    const runner = prepareProjection(ops, fixture, boundary);
    assert.deepEqual(events, boundary === 'resident' ? ['load', 'load'] : ['load']);
    for (let i = 0; i < 2; i++) {
      events.length = 0;
      const result = runner.run(fixture.inputs.samples.slice());
      assert.deepEqual(events, [
        ...(boundary === 'resident' ? [] : ['load']),
        'mean', 'std', 'subtract', 'divide', 'matmul',
        ...(boundary === 'complete' ? ['export'] : []),
      ]);
      if (boundary !== 'complete') ops.release(result);
    }
    runner.dispose();
    assert.equal(owned.size, 0);
  }
});

test('preflight rejects mutations, recycled outputs and errors beyond the first row', async () => {
  const [adapter] = await createWorkflowAdapters({ include: ['numpy-ts'] });
  const ops = adapter.projectionOps;
  const fixture = projectionFixture(1_000);
  const check = overrides => checkBoundary({ ...adapter, projectionOps: { ...ops, ...overrides } },
    fixture, 'complete');
  assert.throws(() => check({ load(data, shape) {
    const input = ops.load(data, shape);
    if (shape[0] === 1_000) data[0] = NaN;
    return input;
  } }), /changed request/);
  const reused = fixture.expected.values.slice();
  assert.throws(() => check({ export: value => value.shape[1] === 2 ? reused : ops.export(value) }),
    /reused output/);
  assert.throws(() => check({ export(value) {
    const result = ops.export(value);
    if (value.shape[1] === 2) result[result.length - 1] = NaN;
    return result;
  } }), /1999.*received NaN/);
  assert.throws(() => projectionFixture(0), /unregistered/);
  assert.throws(() => prepareProjection(ops, fixture, 'unknown'), /unknown transfer/);
});
