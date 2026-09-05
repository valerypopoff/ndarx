import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPairwiseComparisons, summarizeComparisonRounds } from './comparison-schema.mjs';
import { encode, fixture, mutateJson, mutateReport } from '../tests/support/protected-evidence-fixture.mjs';
import {
  PROTECTED_BASELINE_SCOPE, evaluateProtectedEvidence,
  validateProtectedBaselineEnvelope, verifyProtectedEvidenceBytes,
} from './protected-baseline-schema.mjs';
const evaluate = (pair) => evaluateProtectedEvidence(pair.baseline, pair.candidate);
const invalid = (pair, pattern) => {
  const verdict = evaluate(pair);
  assert.equal(verdict.exitCode, 2, JSON.stringify(verdict.reasons));
  assert.equal(verdict.status, 'invalid');
  assert.match(verdict.reasons.join('; '), pattern);
};

test('full retained native reports pass across different candidate source/archive/package identities without establishing acceptance', () => {
  const pair = fixture();
  assert.deepEqual(validateProtectedBaselineEnvelope(pair.baseline.envelope), []);
  assert.equal(verifyProtectedEvidenceBytes(pair.baseline.envelope, pair.baseline.files).reports.length, 3);
  const verdict = evaluate(pair);
  assert.equal(verdict.exitCode, 0, verdict.reasons.join('; '));
  assert.equal(verdict.status, 'pass');
  assert.equal(verdict.acceptanceEstablished, false);
  assert.equal(verdict.scope, PROTECTED_BASELINE_SCOPE);
  assert.ok(verdict.rows.length > 60);
  assert.ok(verdict.rows.some((row) => !row.decision && row.implementation.startsWith('NumPy/')));
  assert.notEqual(pair.baseline.envelope.build.sourceRevision, pair.candidate.envelope.build.sourceRevision);
});

test('fixed throughput floor accepts exactly 90%, fails below it and records improvement', () => {
  assert.equal(evaluate(fixture(undefined, [90, 90, 90])).exitCode, 0);
  const regression = evaluate(fixture(undefined, [89.999, 89.999, 89.999]));
  assert.equal(regression.exitCode, 1, regression.reasons.join('; '));
  assert.ok(regression.rows.some((row) => row.status === 'regression'));
  assert.ok(evaluate(fixture(undefined, [125, 125, 125])).rows.some((row) => row.status === 'improvement'));
});

test('within-run and across-run MAD are independently bounded on either side', () => {
  for (const role of ['baseline', 'candidate']) {
    const noisy = fixture(role === 'baseline' ? [80, 100, 120] : undefined,
      role === 'candidate' ? [80, 100, 120] : undefined);
    invalid(noisy, /across-run 5% MAD/);
    const pair = fixture();
    mutateReport(pair, role, 1, (report) => {
      const statistics = report.cases[0].measurements[0].statistics;
      statistics.roundHz = [80, 120, 80, 120, 80, 120, 80, 120, 80, 120, 80, 120];
      Object.assign(statistics, summarizeComparisonRounds(statistics.roundHz));
      report.comparisons = buildPairwiseComparisons(report.cases);
    });
    invalid(pair, /within-run or across-run 5% MAD/);
    const row = evaluate(pair).rows[0];
    assert.equal(row[role].acrossRunMadPercent, 0);
    assert.equal(row[role].withinRunMadPercent[1], 20);
  }
  assert.equal(evaluate(fixture([95, 100, 105], [95, 100, 105])).exitCode, 0);
});

test('raw metrics cannot be forged, hidden by a median, or substituted with RSD', () => {
  for (const value of [0, -1, null, '100']) {
    const pair = fixture();
    mutateReport(pair, 'candidate', 0, (report) => { report.cases[0].measurements[0].statistics.roundHz[0] = value; });
    invalid(pair, /positive value per round/);
  }
  for (const field of ['medianHz', 'medianNs', 'madPercent']) {
    const pair = fixture();
    mutateReport(pair, 'candidate', 0, (report) => { report.cases[0].measurements[0].statistics[field] = 7; });
    invalid(pair, /must match the raw rounds/);
  }
  const pair = fixture();
  mutateReport(pair, 'candidate', 0, (report) => {
    const stats = report.cases[0].measurements[0].statistics;
    delete stats.madPercent;
    stats.rsdPercent = 0;
  });
  invalid(pair, /madPercent/);
});

test('minimum counts, UUIDs, duplicate report bytes, interval overlap and report time bounds fail closed', () => {
  for (const change of [
    (envelope) => { envelope.observations.pop(); },
    (envelope) => { envelope.observations[1].id = envelope.observations[0].id; },
    (envelope) => { envelope.observations[1].report.sha256 = envelope.observations[0].report.sha256; },
    (envelope) => { envelope.observations[1].startedAt = envelope.observations[0].completedAt; },
    (envelope) => { envelope.observations[0].startedAt = '2026-99-99T00:00:00.000Z'; },
  ]) {
    const pair = fixture();
    change(pair.candidate.envelope);
    invalid(pair, /observations|observation|timestamp|digest/);
  }
  const pair = fixture();
  mutateReport(pair, 'candidate', 0, (report) => { report.generatedAt = '2026-09-05T10:59:30.000Z'; });
  invalid(pair, /outside its observation/);
  const cross = fixture();
  cross.candidate.envelope.observations[0].id = cross.baseline.envelope.observations[0].id;
  invalid(cross, /distinct observations/);
});

test('mixed source/archive/loaded closure builds are rejected within each side', () => {
  for (const role of ['baseline', 'candidate']) for (const change of [
    (report) => { report.source.nativeArtifact.sha256 = '9'.repeat(64); },
    (report) => { report.source.releaseProvenance.archives[0].sha256 = '9'.repeat(64); },
    (report) => { report.source.releaseProvenance.manifestSha256 = '9'.repeat(64); },
  ]) {
    const pair = fixture();
    mutateReport(pair, role, 1, change);
    invalid(pair, /single retained build identity/);
  }
  const pair = fixture();
  mutateReport(pair, 'candidate', 0, (report) => { report.source.loadedJavaScriptClosure.sha256 = '9'.repeat(64); });
  invalid(pair, /ordered loaded closure/);
});

test('legacy, subset, invented suite/flavor, omitted canonical cases and false retained eligibility are rejected', () => {
  for (const change of [
    (report) => { report.schemaVersion = 2; },
    (report) => { report.selection.caseSet = 'subset'; },
    (report) => { report.suite = 'memory'; },
    (report) => { report.cases.pop(); },
    (report) => { report.source.packageMode = 'checkout'; },
    (report) => { report.source.sourceArtifactMatch = 'not-established'; },
  ]) {
    const pair = fixture();
    mutateReport(pair, 'candidate', 0, change);
    invalid(pair, /schemaVersion|caseSet|suite|case order|provenance|inconsistent|package mode|retained/);
  }
  for (const key of ['scope', 'suite', 'flavor']) {
    const pair = fixture();
    pair.candidate.envelope[key] = 'beta-full';
    invalid(pair, /native comparisons only/);
  }
});

test('literal paths, exact inventories, hashes, byte sizes and unsupported versions are enforced', () => {
  for (const path of ['../report.json', '/report.json', 'C:/report.json', 'a\\b.json', '*.json', 'a/./b.json', 'NUL.json']) {
    const pair = fixture();
    pair.candidate.envelope.observations[0].report.file = path;
    invalid(pair, /portable literal relative path/);
  }
  for (const change of [
    (input) => input.files.delete('reports/1.json'),
    (input) => input.files.set('extra.json', encode({})),
    (input) => { input.envelope.observations[0].report.sizeBytes += 1; },
    (input) => { input.envelope.observations[0].report.sha256 = '9'.repeat(64); },
    (input) => { input.envelope.schemaVersion = 2; },
    (input) => { input.envelope.suites = ['native', 'memory']; },
  ]) {
    const pair = fixture();
    change(pair.candidate);
    invalid(pair, /inventory|byte size|digest|schemaVersion|fields/);
  }
});

test('host, dependency, thread, case-manifest, lifecycle and measurement policy changes cannot compare', () => {
  for (const change of [
    (report) => { report.environment.cpuModel = 'different CPU'; },
    (report) => { report.environment.dependencies.ndarray = '2.0.0'; },
    (report) => { report.environment.threadEnvironment.OPENBLAS_NUM_THREADS = '8'; },
    (report) => { report.environment.rustFlags = '-C target-cpu=native'; },
    (report) => { report.numpyEnvironment.threadPools[0].version = 'different'; },
  ]) {
    const pair = fixture();
    mutateReport(pair, 'candidate', 0, change);
    invalid(pair, /host\/runtime|NumPy\/backend|measurement policy/);
  }
  const policy = fixture();
  mutateJson(policy, 'candidate', 'policy', (value) => { value.throughputFloor = 0.01; });
  invalid(policy, /fixed 90% throughput floor/);
  const manifest = fixture();
  mutateJson(manifest, 'candidate', 'caseManifest', (value) => { value.cases[0].label = 'changed'; });
  invalid(manifest, /case manifest digest/);
});

test('review identity is bound to original evidence and cannot be silently replaced or predates capture', () => {
  const pair = fixture();
  pair.baseline.envelope.observations[0].id = '10000000-0000-4000-8000-000000000001';
  invalid(pair, /reviewed baseline evidence/);
  const candidate = fixture();
  mutateJson(candidate, 'candidate', 'baselineReview', (review) => { review.id = 'different-review'; });
  invalid(candidate, /baselineReview identity/);
  const early = fixture();
  mutateJson(early, 'candidate', 'baselineReview', (review) => { review.reviewedAt = '2026-09-06T00:00:00.000Z'; });
  invalid(early, /predates baseline review/);
});

test('operation input and iteration contracts remain matched across all observations', () => {
  const pair = fixture();
  mutateReport(pair, 'candidate', 1, (report) => { report.cases[0].iterationCap += 1; });
  invalid(pair, /operation inputs, allocation, schedule and peer versions/);
  const inputs = fixture();
  mutateReport(inputs, 'candidate', 1, (report) => {
    const row = report.cases[0];
    row.inputChecksum.exactSha256 = '9'.repeat(64);
    for (const measurement of row.measurements) for (const input of measurement.correctness.inputs) {
      input.before.exactSha256 = row.inputChecksum.exactSha256;
      input.after.exactSha256 = row.inputChecksum.exactSha256;
    }
  });
  invalid(inputs, /operation inputs, allocation, schedule and peer versions/);
  const versions = fixture();
  mutateReport(versions, 'candidate', 1, (report) => { report.cases[0].measurements.at(-1).libraryVersion = '1.0.0'; });
  invalid(versions, /measured library version/);
  const shape = fixture();
  mutateReport(shape, 'candidate', 0, (report) => { report.cases[0].measurements[0].correctness.outputShape = [1]; });
  invalid(shape, /outputShape/);
});

test('temporary artifact and NumPy installation paths do not alter portable identity', () => {
  const pair = fixture();
  mutateReport(pair, 'candidate', 1, (report) => {
    report.source.loadedJavaScriptClosure.root = '/different/dist';
    for (const artifact of report.source.loadedJavaScriptArtifacts) artifact.path = `/different/${artifact.path}`;
    report.source.stableEntry = `/different/${report.source.stableEntry}`;
    report.source.experimentalEntry = `/different/${report.source.experimentalEntry}`;
    report.source.nativeArtifact.path = `/different/${report.source.nativeArtifact.path}`;
    report.source.releaseProvenance.path = '/different/record.json';
    report.numpyEnvironment.threadPools[0].filepath = '/different/libopenblas.so';
  });
  assert.equal(evaluate(pair).exitCode, 0, evaluate(pair).reasons.join('; '));
});

test('derived percentage overflow fails closed even with finite stable raw rounds', () => {
  const pair = fixture([1, 1, 1], [1e307, 1e307, 1e307]);
  invalid(pair, /percentage change is not finite/);
});
