import assert from 'node:assert/strict';
import test from 'node:test';

import { comparisonReport } from '../tests/support/candidate-observation-fixture.mjs';
import { buildPairwiseComparisons, validateComparisonEvidenceReport } from './comparison-schema.mjs';
import { evaluateCurrentAlphaPerformanceFloor } from './alpha-performance-floor.mjs';

const packageIdentity = { name: 'ndarx', version: '0.1.0-alpha.1' };
const revision = 'a'.repeat(40);
const manifestSha256 = 'b'.repeat(64);

function reports() {
  return [0, 1, 2].map((offset) => {
    const report = comparisonReport({
      packageIdentity,
      sourceRevision: revision,
      manifestSha256,
      threadMode: '1',
      policy: 'current-alpha',
    });
    report.generatedAt = `2026-09-09T12:0${offset}:00.000Z`;
    return report;
  });
}

test('current-alpha floor evaluates exactly three retained stable-root reports', () => {
  const inputs = reports();
  for (const report of inputs) {
    assert.deepEqual(validateComparisonEvidenceReport(report, {
      requireCurrentLifecycle: true,
      expectedNumpyVersion: '2.5.3',
    }), []);
  }
  const verdict = evaluateCurrentAlphaPerformanceFloor(inputs);
  assert.equal(verdict.status, 'pass');
  assert.equal(verdict.acceptanceEstablished, false);
  assert.equal(verdict.rows.length, 8);
  assert.ok(verdict.rows.every((row) => row.ndarxToNumpy.medianHz === 1));
});

test('current-alpha floor fails a single below-floor raw observation instead of averaging it away', () => {
  const inputs = reports();
  const measurement = inputs[1].cases[0].measurements.find((entry) => (
    entry.library === 'ndarx' && entry.apiSurface === 'stable'
  ));
  measurement.statistics.roundHz = Array.from({ length: 12 }, () => 79);
  measurement.statistics.medianHz = 79;
  measurement.statistics.medianNs = 1e9 / 79;
  inputs[1].comparisons = buildPairwiseComparisons(inputs[1].cases);
  const verdict = evaluateCurrentAlphaPerformanceFloor(inputs);
  assert.equal(verdict.status, 'fail');
  assert.ok(verdict.rows[0].failures.includes('run-2-below-floor'));
});

test('current-alpha floor rejects an unfrozen or mismatched observation set', () => {
  const dirty = reports();
  dirty[0].source.worktreeDirty = true;
  assert.throws(() => evaluateCurrentAlphaPerformanceFloor(dirty), /invalid|clean retained package/);

  const mismatched = reports();
  mismatched[2].environment.node = 'v25.0.0';
  assert.throws(() => evaluateCurrentAlphaPerformanceFloor(mismatched), /different host, runtime, thread, or measurement conditions/);
});

test('current-alpha floor rejects missing condition provenance instead of treating it as matching', () => {
  const incomplete = reports();
  delete incomplete[0].environment.v8;
  assert.throws(
    () => evaluateCurrentAlphaPerformanceFloor(incomplete),
    /must record every comparable environment field: v8/,
  );

  const incompleteThreadPolicy = reports();
  delete incompleteThreadPolicy[1].environment.threadEnvironment.OMP_NUM_THREADS;
  assert.throws(
    () => evaluateCurrentAlphaPerformanceFloor(incompleteThreadPolicy),
    /must record every Node thread override fixed to one/,
  );

  const incompleteReleaseProvenance = reports();
  delete incompleteReleaseProvenance[2].source.releaseProvenance.archives[1].file;
  assert.throws(
    () => evaluateCurrentAlphaPerformanceFloor(incompleteReleaseProvenance),
    /must record complete retained-release archive provenance/,
  );

});
