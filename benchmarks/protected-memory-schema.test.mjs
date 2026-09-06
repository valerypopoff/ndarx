import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PROTECTED_MEMORY_SCOPE, evaluateProtectedMemoryEvidence, protectedMemoryBuild, protectedMemoryConditions,
  validateProtectedMemoryEnvelope, verifyProtectedMemoryEvidenceBytes, summarizeProtectedMemoryReports,
} from './protected-memory-schema.mjs';
import { deriveMemoryHealth } from './memory-schema.mjs';
import { MAX_MEMORY_NATIVE_ARTIFACT_BYTES } from './memory-provenance.mjs';
import { javascriptClosureMetadata } from '../scripts/artifact-provenance.mjs';
import {
  memoryFixture, mutateMemoryReport, mutateMemoryJson, bindMemoryReview, putMemoryFile,
} from '../tests/support/protected-memory-fixture.mjs';

const evaluate = (pair) => evaluateProtectedMemoryEvidence(pair.baseline, pair.candidate);

test('exported memory group statistics reject incomplete, oversized and invalid metric inputs', () => {
  const reports = Array.from({ length: 9 }, () => ({ rssBytes: { peak: 100 } }));
  assert.equal(summarizeProtectedMemoryReports(reports, 'peak').medianBytes, 100);
  for (const invalid of [null, [], reports.slice(1), [...reports, reports[0]]]) {
    assert.throws(() => summarizeProtectedMemoryReports(invalid, 'peak'), /exactly nine/);
  }
  assert.throws(() => summarizeProtectedMemoryReports(reports, 'baseline'), /decision metric/);
  for (const peak of [undefined, null, 0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => summarizeProtectedMemoryReports([{ rssBytes: { peak } }, ...reports.slice(1)], 'peak'), /positive safe integer/);
  }
});
const invalid = (pair, pattern) => {
  const verdict = evaluate(pair);
  assert.equal(verdict.exitCode, 2, JSON.stringify(verdict));
  assert.equal(verdict.status, 'invalid');
  assert.equal(verdict.acceptanceEstablished, false);
  assert.match(verdict.reasons.join('; '), pattern);
  return verdict;
};

test('nine original native memory observations per side pass without establishing acceptance', () => {
  const pair = memoryFixture();
  assert.deepEqual(validateProtectedMemoryEnvelope(pair.baseline.envelope), []);
  assert.equal(verifyProtectedMemoryEvidenceBytes(pair.baseline.envelope, pair.baseline.files).reports.length, 9);
  const verdict = evaluate(pair);
  assert.equal(verdict.exitCode, 0, verdict.reasons.join('; '));
  assert.equal(verdict.scope, PROTECTED_MEMORY_SCOPE);
  assert.equal(verdict.acceptanceEstablished, false);
  assert.deepEqual(verdict.rows.map((row) => row.metric), ['peak', 'afterGc']);
  assert.notEqual(pair.baseline.envelope.build.sourceRevision, pair.candidate.envelope.build.sourceRevision);
  assert.notEqual(pair.baseline.envelope.build.nativeArtifactSha256, pair.candidate.envelope.build.nativeArtifactSha256);
  assert.equal(verdict.diagnostics.baseline.length, 9);
  assert.ok(verdict.limitations.some((value) => value.includes('not variability within one process')));
});

test('110% median boundary passes and one byte above fails for each absolute metric', () => {
  for (const field of ['candidatePeak', 'candidateAfterGc']) {
    assert.equal(evaluate(memoryFixture({ [field]: 110 })).exitCode, 0);
    const regression = evaluate(memoryFixture({ [field]: 111 }));
    assert.equal(regression.exitCode, 1, regression.reasons.join('; '));
    assert.ok(regression.rows.some((row) => row.medianGrowthExceeded));
    assert.equal(regression.acceptanceEstablished, false);
  }
});

test('110% decisions stay exact near the safe-integer limit even when the displayed ratio rounds', () => {
  const baseline = 8_000_000_000_000_000;
  const boundary = 8_800_000_000_000_000;
  const options = { baselinePeak: baseline, baselineAfterGc: baseline,
    budgets: { maxSampledPeakRssBytes: Number.MAX_SAFE_INTEGER, maxAfterGcRssBytes: Number.MAX_SAFE_INTEGER } };
  assert.equal(evaluate(memoryFixture({ ...options, candidatePeak: boundary, candidateAfterGc: boundary })).exitCode, 0);
  const over = evaluate(memoryFixture({ ...options, candidatePeak: boundary + 1, candidateAfterGc: boundary + 1 }));
  assert.equal(over.exitCode, 1, over.reasons.join('; '));
  assert.ok(over.rows.every((row) => row.medianGrowthExceeded));
});

test('groups are chronological triplets and decisions use the median of group medians', () => {
  const values = [99, 100, 100, 99, 100, 100, 99, 99, 99];
  const verdict = evaluate(memoryFixture({ candidatePeak: values }));
  assert.equal(verdict.exitCode, 0);
  assert.deepEqual(verdict.rows[0].candidate.groupMediansBytes, [100, 100, 99]);
  assert.equal(verdict.rows[0].candidate.medianBytes, 100);
  assert.equal([...values].sort((a, b) => a - b)[4], 99, 'a flat median would change the contract');
});

test('within-group and across-group MAD are separate on both sides and accept exactly 5%', () => {
  for (const role of ['baseline', 'candidate']) {
    for (const [kind, values] of [
      ['within', [80, 100, 120, 100, 100, 100, 100, 100, 100]],
      ['across', [80, 80, 80, 100, 100, 100, 120, 120, 120]],
    ]) {
      const verdict = invalid(memoryFixture({ [`${role}Peak`]: values }), /within-group or across-group 5% MAD/);
      const side = verdict.rows[0][role];
      if (kind === 'within') {
        assert.equal(side.withinGroupMadPercent[0], 20);
        assert.equal(side.acrossGroupMadPercent, 0);
      } else {
        assert.deepEqual(side.withinGroupMadPercent, [0, 0, 0]);
        assert.equal(side.acrossGroupMadPercent, 20);
      }
    }
  }
  const edge = [95, 100, 105, 95, 100, 105, 95, 100, 105];
  assert.equal(evaluate(memoryFixture({ baselinePeak: edge, candidatePeak: edge })).exitCode, 0);
});

test('every raw candidate observation respects explicit absolute budgets despite a passing median and MAD', () => {
  for (const [field, budget] of [['candidatePeak', 'maxSampledPeakRssBytes'], ['candidateAfterGc', 'maxAfterGcRssBytes']]) {
    const values = [100, 100, 1000, 100, 100, 100, 100, 100, 100];
    const atBudget = evaluate(memoryFixture({ [field]: values }));
    assert.equal(atBudget.exitCode, 0);
    const warning = atBudget.rows.find((row) => row.candidate.maximumBytes === 1000);
    assert.deepEqual(warning.candidateObservationAbove110Percent, [3]);
    const over = evaluate(memoryFixture({ [field]: values,
      budgets: { maxSampledPeakRssBytes: 1000, maxAfterGcRssBytes: 1000, [budget]: 999 } }));
    assert.equal(over.exitCode, 1, over.reasons.join('; '));
    assert.ok(over.rows.some((row) => row.candidateBudgetExceeded && !row.medianGrowthExceeded));
  }
});

test('an over-budget baseline is inadmissible and candidate instability takes precedence over regression', () => {
  invalid(memoryFixture({ baselinePeak: [100, 100, 1001, 100, 100, 100, 100, 100, 100] }), /baseline observation exceeds/);
  const verdict = invalid(memoryFixture({ candidatePeak: [100, 200, 1100, 100, 100, 100, 100, 100, 100] }), /5% MAD/);
  assert.match(verdict.reasons.join('; '), /candidate observation exceeds/);
});

test('zero and negative post-GC growth remain diagnostics, never ratio denominators', () => {
  for (const initial of [100, 110]) {
    const verdict = evaluate(memoryFixture({ baselinePeak: 120, candidatePeak: 120,
      baselineInitial: initial, candidateInitial: initial }));
    assert.equal(verdict.exitCode, 0, verdict.reasons.join('; '));
    assert.equal(verdict.diagnostics.baseline[0].steadyGrowthBytes, 100 - initial);
    assert.ok(verdict.rows.every((row) => Number.isFinite(row.rssRatio)));
  }
});

test('post-GC RSS may exceed the separate sampled-peak window', () => {
  const verdict = evaluate(memoryFixture({ baselineAfterGc: 120, candidateAfterGc: 120 }));
  assert.equal(verdict.exitCode, 0, verdict.reasons.join('; '));
  assert.equal(verdict.rows[0].baseline.medianBytes, 100);
  assert.equal(verdict.rows[1].baseline.medianBytes, 120);
});

test('all individual metrics and derived alpha health are validated before aggregation', () => {
  for (const value of [0, -1, null, '100', 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    const pair = memoryFixture();
    mutateMemoryReport(pair, 'candidate', 0, (report) => { report.rssBytes.peak = value; });
    invalid(pair, /RSS observations|sampled peak growth/);
  }
  for (const mutate of [
    (report) => { delete report.rssBytes.peakGrowth; },
    (report) => { report.rssBytes.steadyGrowth = 100; },
    (report) => { report.health.status = 'fail'; },
    (report) => { report.limitsBytes.maxSteadyGrowth += 1; },
    (report) => { report.rssBytes.peakGrowth = 257 * 1024 ** 2; report.rssBytes.peak = 100 + report.rssBytes.peakGrowth; report.health = deriveMemoryHealth(report.rssBytes); },
  ]) {
    const pair = memoryFixture();
    mutateMemoryReport(pair, 'candidate', 0, mutate);
    invalid(pair, /RSS observations|growth|health outcome|alpha memory limits/);
  }
});

test('scope, counts, UUIDs, distinct bytes and sequential intervals cannot be weakened', () => {
  for (const mutate of [
    (envelope) => { envelope.scope = 'ndarx-protected-native-comparison-v1'; },
    (envelope) => { envelope.flavor = 'scalar'; },
    (envelope) => { envelope.observations.pop(); },
    (envelope) => { envelope.observations[1].id = envelope.observations[0].id; },
    (envelope) => { envelope.observations[1].report.sha256 = envelope.observations[0].report.sha256; },
    (envelope) => { envelope.observations[1].startedAt = envelope.observations[0].completedAt; },
  ]) {
    const pair = memoryFixture(); mutate(pair.candidate.envelope);
    invalid(pair, /native memory only|nine observations|duplicate|non-overlapping/);
  }
  const pair = memoryFixture();
  pair.candidate.envelope.observations[0].id = pair.baseline.envelope.observations[0].id;
  invalid(pair, /distinct observations/);
});

test('workload, thread and host policies must describe the exact current protocol', () => {
  for (const [key, mutate, pattern] of [
    ['workload', (value) => { value.workload.heldArrays += 1; }, /complete current alpha memory workload/],
    ['policy', (value) => { value.groupSize = 1; }, /groups of three/],
    ['policy', (value) => { value.maximumGrowthRatio = 1.11; }, /fixed 110%/],
    ['policy', (value) => { value.maximumWithinGroupMadPercent = 6; }, /5% MAD/],
    ['policy', (value) => { value.measurement.threadEnvironment.RAYON_NUM_THREADS = '2'; }, /pin every/],
    ['hostProfile', (value) => { delete value.environment.compilerMetadata; }, /host environment/],
    ['hostProfile', (value) => { value.environment.compilerMetadata.artifactBuild = 'observed'; }, /collector compiler/],
  ]) {
    const pair = memoryFixture(); mutateMemoryJson(pair, 'baseline', key, mutate); invalid(pair, pattern);
  }
  for (const value of [0, -1, null, '1000', 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    const pair = memoryFixture();
    mutateMemoryJson(pair, 'baseline', 'policy', (policy) => { policy.budgets.maxSampledPeakRssBytes = value; });
    invalid(pair, /positive safe integer/);
  }
  const drift = memoryFixture();
  mutateMemoryReport(drift, 'candidate', 0, (report) => { report.environment.cpuModel = 'different'; });
  invalid(drift, /host\/runtime/);
});

test('thread launch intent is policy-owned and inherited all-ones is not inferred as fixed', () => {
  const inherited = memoryFixture({ threadMode: 'inherited' });
  assert.equal(evaluate(inherited).exitCode, 0);
  const report = JSON.parse(inherited.baseline.files.get('reports/1.json'));
  assert.equal(protectedMemoryConditions(report, 'inherited').measurement.threadMode, 'inherited');
  assert.throws(() => protectedMemoryConditions(report), /policy-owned thread mode/);
  const varied = memoryFixture({ threadMode: 'inherited', threadEnvironment: {
    ...report.environment.threadEnvironment, RAYON_NUM_THREADS: 'unset', OMP_NUM_THREADS: '2',
  } });
  assert.equal(evaluate(varied).exitCode, 0);
  mutateMemoryReport(varied, 'candidate', 0, (value) => {
    value.environment.threadEnvironment.RAYON_NUM_THREADS = '3';
    value.environment.policy.threadEnvironment.RAYON_NUM_THREADS = '3';
  });
  invalid(varied, /thread environment/);
});

test('inherited empty and whitespace thread declarations are preserved, while null is not emitted by the producer', () => {
  const original = memoryFixture();
  const report = JSON.parse(original.baseline.files.get('reports/1.json'));
  for (const value of ['', ' ', 'unset']) {
    const pair = memoryFixture({ threadMode: 'inherited',
      threadEnvironment: { ...report.environment.threadEnvironment, RAYON_NUM_THREADS: value } });
    const verdict = evaluate(pair);
    assert.equal(verdict.exitCode, 0, verdict.reasons.join('; '));
    assert.equal(verdict.policy.measurement.threadEnvironment.RAYON_NUM_THREADS, value);
  }
  invalid(memoryFixture({ threadMode: 'inherited',
    threadEnvironment: { ...report.environment.threadEnvironment, RAYON_NUM_THREADS: null } }), /preserve strings/);
  invalid(memoryFixture({ threadMode: '1',
    threadEnvironment: { ...report.environment.threadEnvironment, RAYON_NUM_THREADS: '' } }), /pin every/);
});

test('legacy identity-less reports and forged eligibility cannot qualify for memory protection', () => {
  for (const mutate of [
    (report) => { delete report.artifactProvenance.nativeArtifact; },
    (report) => { delete report.artifactProvenance.loadedJavaScriptArtifacts; },
    (report) => { report.artifactProvenance.javascriptClosureKind = 'comparison'; },
    (report) => { delete report.claimEligibility; },
    (report) => { report.claimEligibility.eligible = false; },
    (report) => { report.claimEligibility.reasons = ['unreviewed']; },
    (report) => { report.artifactProvenance.sourceArtifactMatchComponents.bindingMatchesJavaScript = false; },
    (report) => { report.artifactProvenance.packageMode = 'package-root'; },
    (report) => { report.source.worktreeDirty = true; },
    (report) => { report.artifactProvenance.bindingBuildIdentity = 'f'.repeat(40); },
  ]) {
    const pair = memoryFixture(); mutateMemoryReport(pair, 'candidate', 0, mutate);
    invalid(pair, /native artifact|JavaScript|eligibility|provenance|retained-package|binding build/);
  }
});

test('native and loaded JavaScript descriptor paths, digests, ordering and sizes are checked', () => {
  for (const mutate of [
    (report) => { report.artifactProvenance.nativeArtifact.path += '.other'; },
    (report) => { report.artifactProvenance.nativeArtifact.sha256 = 'invalid'; },
    (report) => { report.artifactProvenance.nativeArtifact.sizeBytes = 0; },
    (report) => { report.artifactProvenance.loadedNativeArtifacts.push('/other.node'); },
    (report) => { report.artifactProvenance.loadedJavaScriptArtifacts[0].relativePath = '../index.js'; },
    (report) => { report.artifactProvenance.loadedJavaScriptArtifacts[0].path = '/other.js'; },
    (report) => { report.artifactProvenance.loadedJavaScriptArtifacts.reverse(); },
    (report) => { report.artifactProvenance.loadedJavaScriptArtifacts[0].sizeBytes += 1; },
    (report) => { report.artifactProvenance.loadedJavaScriptClosure.sha256 = '0'.repeat(64); },
  ]) {
    const pair = memoryFixture(); mutateMemoryReport(pair, 'candidate', 0, mutate);
    invalid(pair, /artifact|loaded native|JavaScript|relative path/);
  }
});

test('single retained build identity and fresh consumer declarations are enforced within each side', () => {
  for (const role of ['baseline', 'candidate']) {
    const mixed = memoryFixture();
    mutateMemoryReport(mixed, role, 2, (report) => { report.artifactProvenance.nativeArtifact.sha256 = 'f'.repeat(64); });
    invalid(mixed, /single retained memory build/);
    const reused = memoryFixture();
    const first = JSON.parse(reused[role].files.get('reports/1.json'));
    mutateMemoryReport(reused, role, 1, (report) => { report.artifactProvenance = first.artifactProvenance; });
    invalid(reused, /distinct fresh installed consumers/);
  }
});

test('native producer byte cap and size-bearing same-build artifact details cannot be bypassed', () => {
  const oversized = memoryFixture();
  mutateMemoryReport(oversized, 'candidate', 0, (report) => {
    report.artifactProvenance.nativeArtifact.sizeBytes = MAX_MEMORY_NATIVE_ARTIFACT_BYTES + 1;
  });
  invalid(oversized, /producer byte limit/);
  for (const role of ['baseline', 'candidate']) {
    for (const mutate of [
      (report) => { report.artifactProvenance.nativeArtifact.sizeBytes += 1; },
      (report) => {
        const provenance = report.artifactProvenance;
        provenance.loadedJavaScriptArtifacts[0].sizeBytes += 1;
        provenance.loadedJavaScriptClosure = javascriptClosureMetadata('', provenance.loadedJavaScriptArtifacts);
      },
    ]) {
      const pair = memoryFixture();
      mutateMemoryReport(pair, role, 1, mutate);
      invalid(pair, /single retained memory artifact details/);
    }
  }
});

function windowsMemoryFixture() {
  const pair = memoryFixture();
  for (const role of ['baseline', 'candidate']) {
    for (let index = 0; index < 9; index += 1) mutateMemoryReport(pair, role, index, (report) => {
      Object.assign(report.environment, { platform: 'win32', os: 'fixture Windows', rustHost: 'x86_64-pc-windows-msvc' });
      const provenance = report.artifactProvenance;
      const root = `C:\\fixture\\${role}-${index}\\node_modules\\ndarx`;
      provenance.packageRoot = root;
      provenance.nativeArtifact.path = `${root}\\ndarx.win32-x64-msvc.node`;
      provenance.loadedNativeArtifacts = [provenance.nativeArtifact.path];
      provenance.releaseProvenance.path = `${root}\\benchmark-release-provenance.json`;
      provenance.releaseProvenance.archives[1].name = 'ndarx-win32-x64-msvc';
      provenance.releaseProvenance.archives[1].file = 'ndarx-win32-x64-msvc.tgz';
      provenance.loadedJavaScriptArtifacts = ['foo0.js', 'foo/bar.js', 'index.js'].map((name, fileIndex) => ({
        path: `${root}\\dist\\${name.replaceAll('/', '\\')}`, relativePath: name,
        sha256: String(fileIndex + 1).repeat(64), sizeBytes: 10,
      }));
      provenance.loadedJavaScriptClosure = javascriptClosureMetadata('', provenance.loadedJavaScriptArtifacts);
    });
    const first = JSON.parse(pair[role].files.get('reports/1.json'));
    pair[role].envelope.build = protectedMemoryBuild(first);
    mutateMemoryJson(pair, role, 'hostProfile', (host) => {
      host.environment = protectedMemoryConditions(first, '1').environment;
    });
  }
  return bindMemoryReview(pair);
}

test('Windows native descriptors use declared host paths and preserve the producer absolute-path ordering', () => {
  const pair = windowsMemoryFixture();
  assert.equal(evaluate(pair).exitCode, 0, evaluate(pair).reasons.join('; '));
  mutateMemoryReport(pair, 'candidate', 0, (report) => {
    report.artifactProvenance.loadedJavaScriptArtifacts.sort((a, b) => a.relativePath < b.relativePath ? -1 : 1);
    report.artifactProvenance.loadedJavaScriptClosure = javascriptClosureMetadata('', report.artifactProvenance.loadedJavaScriptArtifacts);
  });
  invalid(pair, /ordered loaded JavaScript closure/);
});

test('POSIX and Windows package-root declarations reject embedded NUL even when every artifact path agrees', () => {
  for (const fixture of [memoryFixture, windowsMemoryFixture]) {
    for (const role of ['baseline', 'candidate']) {
      const pair = fixture();
      for (let index = 0; index < 9; index += 1) mutateMemoryReport(pair, role, index, (report) => {
        const provenance = report.artifactProvenance;
        const original = provenance.packageRoot;
        const replaced = `${original}\0invalid`;
        const replaceRoot = (path) => replaced + path.slice(original.length);
        provenance.packageRoot = replaced;
        provenance.nativeArtifact.path = replaceRoot(provenance.nativeArtifact.path);
        provenance.loadedNativeArtifacts = provenance.loadedNativeArtifacts.map(replaceRoot);
        provenance.releaseProvenance.path = replaceRoot(provenance.releaseProvenance.path);
        for (const artifact of provenance.loadedJavaScriptArtifacts) artifact.path = replaceRoot(artifact.path);
      });
      invalid(pair, /absolute normalized path without NUL bytes/);
    }
  }
});

test('review identity, review timing and observation generatedAt remain bound to original evidence', () => {
  for (const [key, mutate, pattern] of [
    ['baselineReview', (review) => { review.evidenceSha256 = 'f'.repeat(64); }, /reviewed memory baseline/],
    ['baselineReview', (review) => { review.reviewedAt = '2026-09-02T00:00:00.000Z'; }, /review predates/],
    ['hostProfile', (host) => { host.reviewedAt = '2026-09-04T00:00:00.000Z'; }, /predates host review/],
  ]) {
    const pair = memoryFixture();
    // Mutate the baseline reference directly: the generic convenience helper rebinds its review.
    const input = pair.baseline;
    const value = JSON.parse(input.files.get(input.envelope[key].file));
    mutate(value);
    input.envelope[key] = putMemoryFile(input, input.envelope[key].file, Buffer.from(JSON.stringify(value)));
    if (key !== 'baselineReview') bindMemoryReview(pair);
    invalid(pair, pattern);
  }
  const early = memoryFixture();
  mutateMemoryReport(early, 'candidate', 0, (report) => { report.generatedAt = '2026-09-01T00:00:00.000Z'; });
  invalid(early, /outside its observation/);
  const mismatch = memoryFixture();
  mutateMemoryJson(mismatch, 'candidate', 'policy', (policy) => { policy.budgets.maxAfterGcRssBytes += 1; });
  invalid(mismatch, /policy identity/);
});

test('literal references, exact byte inventories, hashes and UTF-8 reject malformed original evidence', () => {
  for (const path of ['../report.json', 'C:/report.json', 'a\\b.json', 'NUL.json', '*.json']) {
    const pair = memoryFixture(); pair.candidate.envelope.observations[0].report.file = path;
    invalid(pair, /portable literal relative path/);
  }
  const extra = memoryFixture(); extra.candidate.files.set('extra.json', Buffer.from('{}'));
  invalid(extra, /complete memory evidence inventory/);
  const missing = memoryFixture(); missing.candidate.files.delete('reports/1.json');
  invalid(missing, /complete memory evidence inventory/);
  const corrupt = memoryFixture(); corrupt.candidate.files.get('reports/1.json')[0] = 91;
  invalid(corrupt, /digest mismatch/);
  const utf8 = memoryFixture();
  utf8.candidate.envelope.observations[0].report = putMemoryFile(utf8.candidate, 'reports/1.json', Buffer.from([123, 34, 255, 34, 58, 49, 125]));
  invalid(utf8, /invalid UTF-8 JSON/);
});
