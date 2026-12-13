import assert from 'node:assert/strict';
import { profile } from './tasks.mjs';

function valid(job, native) {
  const { rows, cols, x, weights, bias } = job;
  const dimension = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;
  const vector = (v, length) => Array.isArray(v) && v.length === length && v.every(Number.isFinite);
  return dimension(rows, native ? 32 : 16) && dimension(cols, native ? 12 : 32) &&
    vector(x, rows * cols) && (!native || (vector(weights, cols * 2) && vector(bias, 2)));
}

export function grade({ role, jobs, answers, events, runtime, entry }) {
  const native = role === 'native';
  assert.ok(profile.roles.includes(role));
  assert.equal(runtime.backend.tier, role);
  assert.ok(Array.isArray(answers) && answers.length === jobs.length, 'missing results');
  const [first, ...calls] = events;
  assert.equal(first.name, 'import');
  assert.equal(first.path, entry);
  assert.deepEqual(first.runtime, runtime);
  assert.ok(native ? first.threadId === 0 : Number.isInteger(first.threadId) && first.threadId > 0, 'wrong thread');
  for (const event of events) {
    assert.equal(event.threadId, first.threadId, 'worker replaced');
    assert.ok(Number.isSafeInteger(event.rss) && event.rss > 0 && event.rss < profile.peakBytes, 'RSS');
  }
  let checked = 0, rejected = 0, maxError = 0;
  function compare(actual, expected) {
    assert.ok(Array.isArray(actual) && actual.length === expected.length, 'output length');
    expected.forEach((x, i) => {
      const error = Math.abs(actual[i] - x);
      assert.ok(Number.isFinite(actual[i]) && error < profile.absolute + profile.relative * Math.abs(x),
        'incorrect numerical answer');
      checked++;
      maxError = Math.max(maxError, error);
    });
  }
  for (const [i, job] of jobs.entries()) {
    const answer = answers[i];
    const start = calls.shift();
    assert.equal(start?.name, 'showRuntime', 'missing job diagnostic');
    assert.deepEqual(start.value, runtime);
    assert.deepEqual(answer.runtime, runtime);
    const ops = [];
    while (calls.length && calls[0].name !== 'showRuntime') ops.push(calls.shift());
    if (!valid(job, native)) {
      assert.deepEqual(answer, { runtime, error: 'INVALID' });
      assert.equal(ops.length, 0, 'computed on invalid input');
      rejected++;
      continue;
    }
    assert.ok(!Object.hasOwn(answer, 'error'));
    const { rows, cols, x, weights, bias } = job;
    const data = Array.from({ length: rows }, (_, r) => x.slice(r * cols, (r + 1) * cols));
    if (native) {
      const values = data.flatMap(row => [0, 1].map(k =>
        row.reduce((total, a, j) => total + a * weights[j * 2 + k], 0)));
      const points = values.map((v, j) => v + bias[j % 2]);
      const energy = data.map((_, j) => points[2 * j] ** 2 + points[2 * j + 1] ** 2);
      const [product] = ops;
      assert.equal(product?.name, 'matmul');
      assert.ok(product.changed && product.imported, 'missing ownership probe');
      assert.deepEqual(product.x, x);
      assert.deepEqual(product.weights, weights);
      compare(product.product, values);
      assert.ok(ops.length >= 3 && ops.slice(1).every(op => op.name === 'toTypedArray'));
      assert.ok(ops.some(op => op.copied), 'missing export mutation');
      for (const op of ops.slice(1)) compare(op.values, values);
      assert.equal(answer.owned, true);
      compare(answer.points, points);
      compare(answer.energy, energy);
    } else {
      const min = data.map(row => Math.min(...row));
      const max = data.map(row => Math.max(...row));
      const mean = data.map(row => row.reduce((s, a) => s + a, 0) / cols);
      assert.deepEqual(ops.map(op => op.name).sort(), ['max', 'mean', 'min']);
      for (const op of ops) compare(op.values, { mean, min, max }[op.name]);
      compare(answer.means, mean);
      compare(answer.spans, max.map((v, j) => v - min[j]));
    }
  }
  assert.equal(calls.length, 0);
  return { checked, rejected, maxError, threadId: first.threadId, peakRss: Math.max(...events.map(e => e.rss)) };
}
