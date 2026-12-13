import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { compareLocalReports, compareLocalReportSets, readReport } from './compare-local-reports.mjs';
import { comparisonReport } from '../tests/support/candidate-observation-fixture.mjs';
import { buildPairwiseComparisons, summarizeComparisonRounds } from './comparison-schema.mjs';
import { javascriptClosureDigest } from '../scripts/artifact-provenance.mjs';

function fixture(sourceRevision = 'a'.repeat(40), policy = 'canonical') {
  const report = structuredClone(comparisonReport({ packageIdentity: { name: 'ndarx', version: '0.1.0-alpha.1' }, sourceRevision, manifestSha256: 'b'.repeat(64), threadMode: '1', policy }));
  Object.assign(report.environment, {
    logicalCpuCount: 8, totalMemoryBytes: 1024, v8: 'test', napi: '9', rustc: '1.95.0',
    rustHost: 'x86_64-test', rustFlags: 'none', targetFeatures: 'default', ndarxTier: 'native',
    threadEnvironment: { RAYON_NUM_THREADS: '1' }, dependencies: { ndarray: '1.0.0' },
  });
  return report;
}

test('only the known current manifest selects the current NumPy pin', () => {
  const current = fixture(undefined, 'current-alpha');
  const peer = structuredClone(current);
  const text = readFileSync(new URL('./comparison-cases-current.json', import.meta.url), 'utf8')
    .replaceAll('\r\n', '\n');
  for (const bytes of [text, text.replaceAll('\n', '\r\n')]) {
    const hash = createHash('sha256').update(bytes).digest('hex');
    for (const report of [current, peer]) {
      report.selection.manifestSha256 = report.source.manifest.sha256 = hash;
    }
    assert.equal(compareLocalReports(current, peer).claimEligibility.eligible, false);
  }
  peer.numpyEnvironment.numpy = '2.2.6';
  assert.throws(() => compareLocalReports(current, peer), /pinned NumPy 2\.5\.3/);
  peer.numpyEnvironment.numpy = '2.5.3';
  peer.selection.manifestSha256 = peer.source.manifest.sha256 = 'd'.repeat(64);
  assert.throws(() => compareLocalReports(current, peer), /pinned NumPy 2\.2\.6/);
  assert.throws(() => compareLocalReports(current, fixture()), /different host, dependency, manifest/);
});

test('current manifest contracts hold even when both reports have the same defect', () => {
  const report = fixture(undefined, 'current-alpha');
  report.cases = report.cases.slice(1, 3);
  report.memory.cases = report.memory.cases.slice(1, 3);
  report.comparisons = buildPairwiseComparisons(report.cases);
  const ids = report.cases.map(entry => entry.id);
  Object.assign(report.selection, { caseSet: 'subset', selectedCaseCount: ids.length, selectedCaseIds: ids });
  report.claimEligibility.reasons.push('case-subset');
  assert.ok(compareLocalReports(report, report).rows.length > 0);

  for (const change of [
    r => { r.selection.manifestCaseCount++; },
    r => { r.cases[0].label = 'unrelated'; },
    r => { r.cases[0].measurements.find(m => m.library === 'NumPy').libraryVersion = '2.2.6'; },
    r => { r.cases.reverse(); r.memory.cases.reverse(); r.selection.selectedCaseIds.reverse(); },
  ]) {
    const altered = structuredClone(report);
    change(altered);
    altered.comparisons = buildPairwiseComparisons(altered.cases);
    assert.throws(() => compareLocalReports(altered, altered), /current manifest/);
  }
});

function setRounds(report, values) {
  const statistics = report.cases[0].measurements[0].statistics;
  statistics.roundHz = values;
  Object.assign(statistics, summarizeComparisonRounds(values));
  report.comparisons = buildPairwiseComparisons(report.cases);
}

function reportSets(beforeHz = [100, 100, 100], afterHz = [120, 120, 120]) {
  const make = (values, side) => values.map((hz, index) => {
    const report = fixture(side === 0 ? 'a'.repeat(40) : 'c'.repeat(40));
    report.generatedAt = new Date(Date.UTC(2026, 8, 7, 12, index * 2 + side)).toISOString();
    setRounds(report, Array(12).fill(hz));
    return report;
  });
  return [make(beforeHz, 0), make(afterHz, 1)];
}

function repairSets() {
  const sets = reportSets();
  for (const [side, reports] of sets.entries()) for (const [index, report] of reports.entries()) {
    report.generatedAt = new Date(Date.UTC(2026, 8, 27, 9, index * 2 + side)).toISOString();
  }
  // Completion order for three alternating pairs is B,A / A,B / B,A.
  [sets[0][1].generatedAt, sets[1][1].generatedAt] = [sets[1][1].generatedAt, sets[0][1].generatedAt];
  for (const report of sets[0]) setRounds(report, [90, 100, 110, 90, 100, 110, 90, 100, 110, 90, 100, 110]);
  for (const report of sets[1]) setRounds(report, Array(12).fill(150));
  return sets;
}

test('prospective stability repair requires explicit case, counterbalanced pairs and unchanged controls', () => {
  const sets = repairSets();
  const caseId = sets[0][0].cases[0].id;
  assert.equal(compareLocalReportSets(...sets).rows[0].status, 'unstable', 'default policy is not relaxed');
  const verdict = compareLocalReportSets(...sets, { stabilityRepairCaseIds: [caseId] });
  assert.equal(verdict.rows[0].status, 'stability-repair-pass');
  assert.equal(verdict.rows[0].stabilityRepair.conservativeRatio, 1.5);
  assert.ok(verdict.rows[0].warnings.includes('within-observation-mad-above-5-percent'), 'raw baseline warning is retained');
  assert.equal(verdict.stabilityRepairPolicy.verdict, 'local-diagnostic-pass');
  assert.equal(verdict.pairs.length, 3);
  assert.equal(verdict.claimEligibility.eligible, false);
  assert.throws(() => compareLocalReportSets(...sets, { stabilityRepairCaseIds: ['missing'] }), /no unstable ndarx baseline/);
  const old = repairSets();
  for (const reports of old) for (const report of reports) report.generatedAt = report.generatedAt.replace('2026-09-27', '2026-09-07');
  assert.throws(() => compareLocalReportSets(...old, { stabilityRepairCaseIds: [caseId] }), /postdate frozen policy/);
  assert.throws(() => compareLocalReportSets(...sets, { stabilityRepairCaseIds: [caseId, caseId] }), /distinct non-empty/);
  const wrongOrder = repairSets();
  [wrongOrder[0][1].generatedAt, wrongOrder[1][1].generatedAt] = [wrongOrder[1][1].generatedAt, wrongOrder[0][1].generatedAt];
  assert.throws(() => compareLocalReportSets(...wrongOrder, { stabilityRepairCaseIds: [caseId] }), /counterbalanced/);
  const drifting = repairSets();
  for (const report of drifting[1]) {
    const measurement = report.cases[0].measurements[2];
    measurement.statistics.roundHz = Array(12).fill(120);
    Object.assign(measurement.statistics, summarizeComparisonRounds(measurement.statistics.roundHz));
    report.comparisons = buildPairwiseComparisons(report.cases);
  }
  assert.equal(compareLocalReportSets(...drifting, { stabilityRepairCaseIds: [caseId] }).stabilityRepairPolicy.verdict,
    'inconclusive-or-regressed');
});

test('stability repair rejects insufficient pair gain, weak lower bound and candidate variation', () => {
  const caseId = repairSets()[0][0].cases[0].id;
  const weakPair = repairSets();
  setRounds(weakPair[1][1], Array(12).fill(105));
  let row = compareLocalReportSets(...weakPair, { stabilityRepairCaseIds: [caseId] }).rows[0];
  assert.equal(row.status, 'unstable');
  assert.ok(row.stabilityRepair.reasons.includes('paired-improvement-not-above-10-percent'));
  const weakBound = repairSets();
  setRounds(weakBound[0][1], Array(12).fill(130));
  for (const [index, report] of weakBound[1].entries()) setRounds(report, Array(12).fill(index === 1 ? 145 : 115));
  row = compareLocalReportSets(...weakBound, { stabilityRepairCaseIds: [caseId] }).rows[0];
  assert.equal(row.status, 'unstable');
  assert.ok(row.stabilityRepair.reasons.includes('conservative-bound-below-110-percent'));
  const noisyCandidate = repairSets();
  setRounds(noisyCandidate[1][1], Array(12).fill(220));
  row = compareLocalReportSets(...noisyCandidate, { stabilityRepairCaseIds: [caseId] }).rows[0];
  assert.equal(row.status, 'unstable');
  assert.ok(row.stabilityRepair.reasons.includes('candidate-is-unstable'));
});

test('stability-repair CLI is opt-in and retains an immutable diagnostic verdict', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ndarx-local-stability-repair-'));
  try {
    const sets = repairSets();
    const caseId = sets[0][0].cases[0].id;
    const paths = sets.map((reports, side) => reports.map((report, index) => {
      const path = join(directory, `${side}-${index}.json`);
      writeFileSync(path, JSON.stringify(report));
      return path;
    }));
    const runner = fileURLToPath(new URL('./compare-local-reports.mjs', import.meta.url));
    const args = paths.flatMap((group, side) => group.flatMap((path) => [side === 0 ? '--before' : '--after', path]));
    const invoke = (extra = []) => spawnSync(process.execPath, [runner, ...args, ...extra], { encoding: 'utf8', windowsHide: true });
    assert.equal(invoke().status, 2, 'default policy remains inconclusive');
    const output = join(directory, 'verdict.json');
    const accepted = invoke(['--stability-repair-case', caseId, '--output', output]);
    assert.equal(accepted.status, 0, accepted.stderr);
    assert.equal(JSON.parse(readFileSync(output)).stabilityRepairPolicy.verdict, 'local-diagnostic-pass');
    assert.equal(invoke(['--stability-repair-case', caseId, '--output', output]).status, 2, 'verdict cannot be overwritten');
    assert.equal(invoke(['--stability-repair-case', 'missing']).status, 2);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('local comparison permits changed build identity and rejects forged medians and MAD', () => {
  const before = fixture();
  const after = fixture('c'.repeat(40));
  setRounds(after, Array(12).fill(120));
  const verdict = compareLocalReports(before, after);
  assert.equal(verdict.rows[0].status, 'improvement');
  assert.equal(verdict.rows[0].afterHz, 120);
  assert.equal(verdict.rows[0].afterMadPercent, 0);
  assert.equal(verdict.claimEligibility.eligible, false);
  after.cases[0].measurements[0].statistics.madPercent = 999;
  assert.throws(() => compareLocalReports(before, after), /must match the raw rounds/);
});

test('loss threshold is fixed and noisy observations are inconclusive', () => {
  for (const [hz, expected] of [[90, 'unchanged'], [89.999, 'regression'], [110, 'unchanged'], [110.001, 'improvement']]) {
    const after = fixture();
    setRounds(after, Array(12).fill(hz));
    assert.equal(compareLocalReports(fixture(), after).rows[0].status, expected);
  }
  const unstable = fixture();
  setRounds(unstable, [1, 100, 1, 100, 1, 100, 1, 100, 1, 100, 1, 100]);
  assert.equal(compareLocalReports(fixture(), unstable).rows[0].status, 'unstable');
});

test('mismatched host, measurement policy, selected cases and invalid rounds fail closed', () => {
  for (const mutate of [
    (report) => { report.environment.cpuModel = 'another CPU'; },
    (report) => { delete report.environment.rustFlags; },
    (report) => { report.methodology.timing.warmupCalls = 4; },
    (report) => { report.selection.selectedCaseIds.reverse(); },
    (report) => { report.cases[0].measurements[0].statistics.roundHz[0] = -1; },
    (report) => { report.cases[0].measurements[0].libraryVersion = 'changed competitor'; report.cases[0].measurements[0].library = 'Float64Array'; },
  ]) {
    const changed = fixture(); mutate(changed);
    assert.throws(() => compareLocalReports(fixture(), changed));
  }
});

test('single and repeated comparisons reject changed declared history or timed-work contracts', () => {
  for (const [field, value] of [
    ['caseOrder', 'reverse case order'],
    ['inputConstructionTimed', true],
    ['correctnessGuardTimed', true],
    ['outputUse', 'results retained until process exit'],
    ['schedulePolicy', { id: 'different-order-policy' }],
  ]) {
    const before = fixture();
    const after = fixture();
    after.methodology[field] = value;
    assert.throws(() => compareLocalReports(before, after), /methodology/, field);
    const sets = reportSets();
    // Each individual pair agrees. Group validation must still reject the
    // later pair's changed methodology instead of pooling incompatible work.
    sets[0][1].methodology[field] = value;
    sets[1][1].methodology[field] = value;
    assert.throws(() => compareLocalReportSets(...sets), /methodology/, field);
  }
});

test('finite raw measurements cannot produce an overflowing percentage verdict', () => {
  for (const [left, right] of [[1e-200, 1e200], [1, 1e307], [1e200, 1e-200]]) {
    const reports = [fixture(), fixture()];
    for (const [index, hz] of [left, right].entries()) {
      for (const row of reports[index].cases) for (const measurement of row.measurements) {
        measurement.statistics.roundHz = Array(12).fill(hz);
        Object.assign(measurement.statistics, summarizeComparisonRounds(measurement.statistics.roundHz));
      }
      reports[index].comparisons = buildPairwiseComparisons(reports[index].cases);
    }
    assert.throws(() => compareLocalReports(...reports), /derived throughput change must be finite/);
  }
});

test('repeated comparison preserves every pair and summarizes original rounds without claiming acceptance', () => {
  const sets = reportSets();
  const verdict = compareLocalReportSets(...sets);
  const row = verdict.rows[0];
  assert.equal(row.status, 'improvement');
  assert.equal(row.beforeHz, 100);
  assert.equal(row.afterHz, 120);
  assert.deepEqual(row.before.withinRunMadPercent, [0, 0, 0]);
  assert.equal(row.after.acrossRunMadPercent, 0);
  assert.equal(row.after.minimumMedianHz, 120);
  assert.equal(row.after.maximumMedianHz, 120);
  assert.equal(row.after.rangePercent, 0);
  assert.deepEqual(row.after.observations[0], { medianHz: 120, medianNs: 1e9 / 120,
    madPercent: 0, minimumHz: 120, maximumHz: 120 });
  assert.equal(verdict.pairs.length, 3);
  for (const [index, pair] of verdict.pairs.entries()) {
    assert.deepEqual(pair.rows, compareLocalReports(sets[0][index], sets[1][index]).rows);
  }
  assert.deepEqual(verdict.observationOrder.map((entry) => entry.side), ['before', 'after', 'before', 'after', 'before', 'after']);
  assert.equal(verdict.claimEligibility.eligible, false);
  assert.ok(verdict.claimEligibility.reasons.includes('independent-process-execution-not-established'));
});

test('repeated comparison enforces group size, unique timestamps and supplied chronological order', () => {
  const [before, after] = reportSets();
  for (const sets of [[before.slice(0, 2), after.slice(0, 2)], [before, after.slice(0, 2)],
    [Array(33).fill(before[0]), Array(33).fill(after[0])], [null, after]]) {
    assert.throws(() => compareLocalReportSets(...sets), /equal groups of 3\.\.32/);
  }
  for (const mutate of [
    (sets) => sets[0].reverse(),
    (sets) => { sets[0][1] = structuredClone(sets[0][0]); },
    (sets) => { sets[1][0].generatedAt = sets[0][0].generatedAt; },
    (sets) => { sets[0][1].generatedAt = 'not-a-timestamp'; },
    (sets) => { sets[0][1].generatedAt = '2026-09-07'; },
  ]) {
    const sets = reportSets(); mutate(sets);
    assert.throws(() => compareLocalReportSets(...sets), /unique ISO timestamps/);
  }
});

test('all observations retain strict conditions and one actual source identity per side', () => {
  for (const mutate of [
    (report) => { report.source.nativeArtifact.sha256 = '9'.repeat(64); },
    (report) => { report.source.runtimeIdentity.extra = 'changed'; },
    (report) => {
      report.source.loadedJavaScriptArtifacts[0].sha256 = '9'.repeat(64);
      report.source.loadedJavaScriptClosure.sha256 = javascriptClosureDigest(report.source.loadedJavaScriptArtifacts);
    },
  ]) {
    const sets = reportSets(); mutate(sets[0][1]);
    assert.throws(() => compareLocalReportSets(...sets), /one native, JavaScript, package and runtime identity/);
  }
  // A matching changed pair must not bypass the first pair's condition check.
  const sets = reportSets();
  sets[0][1].environment.cpuModel = 'other CPU';
  sets[1][1].environment.cpuModel = 'other CPU';
  assert.throws(() => compareLocalReportSets(...sets), /different host/);
  const forged = reportSets();
  forged[1][2].cases[0].measurements[0].statistics.medianHz = 999;
  assert.throws(() => compareLocalReportSets(...forged), /must match the raw rounds/);
});

test('unknown source revisions stay unknown while identical artifact identities remain comparable', () => {
  const sets = reportSets();
  for (const reports of sets) for (const report of reports) {
    report.source.gitRevision = null;
    report.source.sourceArtifactMatch = 'not-established';
    Object.assign(report.source.sourceArtifactMatchComponents, {
      nativeBuildIdentityMatchesRevision: false, javascriptBuildIdentityMatchesRevision: false,
      javascriptSourceMatch: 'not-established',
    });
    report.claimEligibility.eligible = false;
    report.claimEligibility.reasons = ['source-revision-unavailable', 'native-build-identity-mismatch',
      'javascript-build-identity-mismatch', 'complete-source-artifact-match-not-established'];
  }
  const verdict = compareLocalReportSets(...sets);
  assert.equal(verdict.before.sourceRevision, null);
  assert.equal(verdict.after.sourceRevision, null);
  assert.equal(verdict.claimEligibility.eligible, false);
});

test('within and across observation MAD both matter and exact 5 percent and 90 percent boundaries are retained', () => {
  const within = reportSets();
  setRounds(within[1][2], [1, 100, 1, 100, 1, 100, 1, 100, 1, 100, 1, 100]);
  const withinRow = compareLocalReportSets(...within).rows[0];
  assert.equal(withinRow.status, 'unstable');
  assert.ok(withinRow.warnings.includes('within-observation-mad-above-5-percent'));
  const acrossRow = compareLocalReportSets(...reportSets([100, 100, 100], [80, 100, 120])).rows[0];
  assert.equal(acrossRow.status, 'unstable');
  assert.equal(acrossRow.after.acrossRunMadPercent, 20);
  assert.ok(acrossRow.warnings.includes('across-observation-mad-above-5-percent'));
  const boundary = compareLocalReportSets(...reportSets([95, 100, 105], [85.5, 90, 94.5])).rows[0];
  assert.equal(boundary.before.acrossRunMadPercent, 5);
  assert.equal(boundary.status, 'unchanged');
  assert.equal(compareLocalReportSets(...reportSets([100, 100, 100], [89.999, 89.999, 89.999])).rows[0].status, 'regression');
});

test('zero-MAD outliers and disagreeing original verdicts cannot be averaged to green', () => {
  const loss = compareLocalReportSets(...reportSets([100, 100, 100], [80, 100, 100]));
  assert.equal(loss.rows[0].after.acrossRunMadPercent, 0);
  assert.equal(loss.rows[0].medianStatus, 'unchanged');
  assert.equal(loss.rows[0].status, 'unstable');
  assert.equal(loss.pairs[0].rows[0].status, 'regression');
  assert.ok(loss.rows[0].warnings.includes('paired-verdicts-disagree-with-aggregate'));
  const range = compareLocalReportSets(...reportSets([100, 100, 100], [120, 120, 200])).rows[0];
  assert.equal(range.after.acrossRunMadPercent, 0);
  assert.equal(range.status, 'unstable');
  assert.ok(range.warnings.includes('observation-range-exceeds-throughput-change'));
});

test('offline input reads enforce remaining aggregate and per-file byte caps before large allocations', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ndarx-local-input-limit-'));
  try {
    const path = join(directory, 'report.json');
    const bytes = Buffer.from(JSON.stringify({ label: 'numeric \u03a3' }));
    writeFileSync(path, bytes);
    const input = readReport(path, bytes.length);
    assert.equal(input.sizeBytes, bytes.length, 'budget counts original UTF-8 bytes, not characters');
    assert.deepEqual(input.report, { label: 'numeric \u03a3' });
    assert.throws(() => readReport(path, bytes.length - 1), /128 MiB aggregate limit/);
    assert.throws(() => readReport(path, 0), /128 MiB aggregate limit/);
    for (const remaining of [-1, NaN, Infinity, 0.5, 128 * 1024 * 1024 + 1]) {
      assert.throws(() => readReport(path, remaining), /remaining report input budget/);
    }
    // Extending the small fixture avoids constructing a 64 MiB JavaScript buffer.
    truncateSync(path, 64 * 1024 * 1024 + 1);
    assert.throws(() => readReport(path), /at most 64 MiB/);
    assert.throws(() => readReport(directory), /regular file/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('repeated CLI keeps original inputs and pair verdicts and fails closed for duplicated or unfinished observations', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ndarx-local-repeat-'));
  try {
    const runner = fileURLToPath(new URL('./compare-local-reports.mjs', import.meta.url));
    const paths = [0, 1].map((side) => [0, 1, 2].map((index) => join(directory, `${side}-${index}.json`)));
    const writeSets = (sets) => sets.forEach((reports, side) => reports.forEach((report, index) => writeFileSync(paths[side][index], JSON.stringify(report))));
    const args = paths.flatMap((group, side) => group.flatMap((path) => [side === 0 ? '--before' : '--after', path]));
    const invoke = (extra = [], selectedArgs = args) => spawnSync(process.execPath, [runner, ...selectedArgs, ...extra], { encoding: 'utf8', windowsHide: true });
    writeSets(reportSets([100, 100, 100], [80, 80, 80]));
    const output = join(directory, 'verdict.json');
    const result = invoke(['--output', output]);
    assert.equal(result.status, 1, result.stderr);
    const verdict = JSON.parse(readFileSync(output));
    assert.equal(verdict.inputs.before.length, 3);
    assert.match(verdict.inputs.after[2].sha256, /^[a-f0-9]{64}$/);
    assert.equal(verdict.pairs.length, 3);
    assert.equal(verdict.rows[0].status, 'regression');
    assert.equal(invoke(['--output', output]).status, 2, 'never overwrite a verdict');
    writeSets(reportSets([100, 100, 100], [80, 100, 100]));
    assert.equal(invoke().status, 2, 'a hidden original regression remains inconclusive');
    writeSets(reportSets());
    assert.equal(invoke().status, 0);
    assert.equal(invoke([], args.slice(0, -2)).status, 2, 'group counts must match');
    writeFileSync(paths[1][2], readFileSync(paths[1][1]));
    assert.match(invoke().stderr, /distinct observations/);
    writeSets(reportSets());
    writeFileSync(`${paths[1][2]}.in-progress.json`, '{}');
    assert.match(invoke().stderr, /unfinished attempt/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('real offline CLI retains a verdict and distinguishes stable regression from instability', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ndarx-local-compare-'));
  try {
    const before = join(directory, 'before.json');
    const after = join(directory, 'after.json');
    const output = join(directory, 'verdict.json');
    writeFileSync(before, JSON.stringify(fixture()));
    const candidate = fixture();
    setRounds(candidate, Array(12).fill(80));
    writeFileSync(after, JSON.stringify(candidate));
    const runner = fileURLToPath(new URL('./compare-local-reports.mjs', import.meta.url));
    const invoke = (extra = []) => spawnSync(process.execPath, [runner, '--before', before, '--after', after, ...extra], { encoding: 'utf8', windowsHide: true });
    assert.equal(invoke(['--output', output]).status, 1);
    assert.equal(JSON.parse(readFileSync(output)).rows[0].status, 'regression');
    assert.equal(invoke(['--output', output]).status, 2, 'a prior verdict must not be replaced');
    setRounds(candidate, [1, 100, 1, 100, 1, 100, 1, 100, 1, 100, 1, 100]);
    writeFileSync(after, JSON.stringify(candidate));
    assert.equal(invoke().status, 2);
    setRounds(candidate, Array(12).fill(101));
    writeFileSync(after, JSON.stringify(candidate));
    assert.equal(invoke().status, 0);
    writeFileSync(`${after}.in-progress.json`, '{}');
    const incomplete = invoke();
    assert.equal(incomplete.status, 2);
    assert.match(incomplete.stderr, /unfinished attempt/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
