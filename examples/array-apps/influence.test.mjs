import assert from 'node:assert/strict';
import test from 'node:test';
import * as np from 'ndarx';
import { withFloat64Scope } from 'ndarx';
import { diagnoseBatch, diagnoseFit } from './influence.mjs';

test('one QR fit matches deleting and refitting every observation', () => {
  const rows = Array.from({ length: 32 }, (_, i) => [1, i / 10, Math.cos(i)]);
  const y = rows.map(([, a, b], i) => 7 + 2 * a - b + (i === 9 ? 3 : 0));
  const design = np.array(rows), targets = np.array(y);
  const { coefficients, leverage, errors } = diagnoseFit(design, targets);
  const scoped = diagnoseBatch(Float64Array.from(rows.flat()), Float64Array.from(y), 3);
  assert.deepEqual(scoped, { coefficients: np.toTypedArray(coefficients), errors, leverage });
  const reference = np.toTypedArray(np.lstsq(design, targets));
  np.toTypedArray(coefficients).forEach((v, i) => assert.ok(Math.abs(v - reference[i]) < 1e-11));
  assert.ok(Math.abs(leverage.reduce((a, b) => a + b, 0) - 3) < 1e-12);
  assert.equal(errors.indexOf(Math.max(...errors)), 9);
  for (let i = 0; i < rows.length; i++) {
    const keep = (_, j) => j !== i;
    const beta = np.lstsq(np.array(rows.filter(keep)), np.array(y.filter(keep)));
    const predicted = rows[i].reduce((v, x, j) => v + x * beta.item([j]), 0);
    assert.ok(Math.abs(y[i] - predicted - errors[i]) < 1e-11);
  }
  errors.fill(NaN);
  assert.deepEqual(targets.tolist(), y);
  assert.deepEqual(design.tolist(), rows);
});

test('scoped solvers keep borrowed inputs intact and survive repeated failed fits', () => {
  const a = np.array([[3, 0], [0, 2]]);
  const b = np.array([[6, 9], [8, 10]]);
  const expected = [2, 3, 4, 5];
  const retained = withFloat64Scope(s => {
    const x = s.borrow(a), y = s.borrow(b);
    const [q, r] = s.qr(x);
    assert.deepEqual(s.read(s.matmul(q, r)), np.toTypedArray(a));
    const [u, sigma, vh] = s.svd(x);
    const rebuilt = s.read(s.matmul(s.multiply(u, sigma), vh));
    rebuilt.forEach((v, i) => assert.ok(Math.abs(v - np.toTypedArray(a)[i]) < 1e-12));
    s.read(s.lstsq(x, y)).forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-12));
    return s.keep(s.solve(x, y));
  });
  const targets = Float64Array.of(1, 2, 3);
  for (let i = 0; i < 16; i++) {
    assert.throws(() => diagnoseBatch(new Float64Array(6), targets, 2), /full-rank/);
    assert.throws(() => diagnoseBatch(Float64Array.of(1, 0, 1, 0, 1, 1), targets, 2), /deleting/);
    assert.throws(() => withFloat64Scope(s => s.solve(s.from(new Float64Array(4), [2, 2]), s.borrow(b))));
    const good = diagnoseBatch(Float64Array.of(1, 0, 0, 2e-8, 1, 2e-8), targets, 2);
    assert.ok(good.errors.every(Number.isFinite));
  }
  assert.deepEqual(a.tolist(), [[3, 0], [0, 2]]);
  assert.deepEqual(b.tolist(), [[6, 9], [8, 10]]);
  assert.deepEqual([...np.toTypedArray(retained)], expected);
});

test('rejects singular fits and unsafe deletions, then recovers', () => {
  const y = np.array([1, 2, 3]);
  // A conservative bound can exceed the limit for an acceptable design.
  const borderline = np.array([[1, 0], [0, 2e-8], [1, 2e-8]]);
  assert.ok(diagnoseFit(borderline, y).errors.every(Number.isFinite));
  assert.throws(() => diagnoseFit(np.array([[1, 0], [0, 1e-10], [1, 1e-10]]), y), /full-rank/);
  assert.throws(() => diagnoseFit(np.ones([3, 2]), y), /full-rank/);
  assert.throws(() => diagnoseFit(np.array([[1, 0], [1, 0], [1, 1]]), y), /deleting/);
  assert.throws(() => diagnoseFit(np.ones([3, 3]), y), /observations/);
  assert.throws(() => diagnoseFit(np.ones([3, 1]), np.array([1, NaN, 2])));
  const { errors } = diagnoseFit(np.ones([3, 1]), y);
  assert.ok(Math.abs(errors[0] + 1.5) < 1e-12);
});
