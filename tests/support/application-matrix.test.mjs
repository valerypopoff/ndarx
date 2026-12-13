import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { financial, projection, telemetry as telemetryAnswer } from './application-answers.mjs';
import { fixtures, key, profile } from './application-cases.mjs';
import { checkRows } from './application-matrix.mjs';
import { grade } from './application-reference.mjs';

test('all 20 installed cases are required exactly once, on one installation identity per group', () => {
  const rows = profile.tasks.map(task => ({ label: key(task), binding: 'expected' }));
  assert.deepEqual(rows.map(row => row.label), ['T-float64', 'T-float32', 'B-float64', 'B-float32', 'F-float64']);
  assert.deepEqual(profile.majors, [22, 24]);
  assert.deepEqual(profile.tiers, ['native', 'wasm']);
  checkRows(rows, 'expected');
  for (const bad of [rows.slice(1), [...rows, rows[0]], [rows[1], ...rows.slice(1)],
    [{ ...rows[0], binding: 'different' }, ...rows.slice(1)]]) {
    assert.throws(() => checkRows(bad, 'expected'));
  }
});

const context = { node: process.version, revision: 'one', consumer: resolve('standalone'),
  task: 'T', tier: 'native', flavor: null, dtype: 'float64' };
function telemetry(csv) {
  return telemetryAnswer(csv, context, pathToFileURL(join(context.consumer, 'node_modules/ndarx/dist/index.js')).href);
}

test('zero exit and self-reported success cannot hide a wrong or missing telemetry answer', () => {
  const { small, series } = fixtures('T');
  const result = { small: telemetry(small), series: telemetry(series) };
  assert.equal(result.small.statistics[0].populationStd, Math.sqrt(5));
  const report = { ...context, explicitGc: false, controls: ['constant', 'malformed', 'recovered'],
    peakRss: 1000, elapsedMs: 200, iterations: Array.from({ length: 3 }, () => ({ rss: 500, elapsedMs: 30, result })) };
  assert.equal(grade(report, context).checked, 480);
  for (const mutate of [
    r => { r.series.statistics[2].mean += 1; }, r => { r.small.correlationMatrix[7][7] = null; },
    r => { r.series.strongestCorrelations.reverse(); }, r => { r.series.statistics.reverse(); },
    r => { r.small.runtime.tier = 'wasm'; }, r => { r.small.dtype = 'float32'; },
    r => { r.series.runtime.buildIdentity = 'other'; }, r => { r.series.runtime.explicitGc = true; },
  ]) {
    const copy = structuredClone(report);
    mutate(copy.iterations[1].result);
    assert.throws(() => grade(copy, context));
  }
  for (const patch of [{ peakRss: 1024 ** 3 }, { elapsedMs: 60000 }, { controls: [] },
    { iterations: report.iterations.slice(1) }, { tier: 'wasm' }]) {
    assert.throws(() => grade({ ...report, ...patch }, context));
  }
});

function challenge(task, controls, result, checked, corruptions) {
  const expected = { ...context, task };
  const report = { ...expected, controls, explicitGc: false, peakRss: 1000, elapsedMs: 200,
    iterations: Array.from({ length: 3 }, () => ({ rss: 500, elapsedMs: 30, result: structuredClone(result) })) };
  assert.equal(grade(report, expected).checked, checked);
  for (const change of corruptions) {
    const copy = structuredClone(report);
    change(copy.iterations[2].result);
    assert.throws(() => grade(copy, expected));
  }
}

const backend = { tier: 'native', wasmFlavor: null };
test('batch grader checks the real generator, last score and summary independently', () => {
  const results = projection(backend, 'float64');
  challenge('B', ['queue-full', 'queued-abort', 'invalid-job', 'recovered'], results, 12438, [
    r => { r[2].values[4095] += 1; }, r => { r[3].std.reverse(); },
    r => { r[0].shape.reverse(); }, r => { r[1].transferBytes = 0; },
  ]);
});

test('financial grader detects shifted dates, population moments and lost small covariance', () => {
  const result = financial({ package: { buildIdentity: context.revision }, backend, runtime: { node: context.node } });
  challenge('F', ['missing-date', 'zero-price', 'recovered'], result, 9108, [
    r => { r.series.windows.at(-1).end = '2020-01-01'; }, r => { r.small.windows[0].covariance /= 2; },
    r => { r.near.windows.forEach(w => { w.covariance = 0; }); }, r => { r.series.ddof = 0; },
  ]);
});
