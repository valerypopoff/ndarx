import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { compareLocalReports } from './compare-local-reports.mjs';
import { comparisonReport } from '../tests/support/candidate-observation-fixture.mjs';
import { buildPairwiseComparisons, summarizeComparisonRounds } from './comparison-schema.mjs';

function fixture(sourceRevision = 'a'.repeat(40)) {
  const report = comparisonReport({ packageIdentity: { name: 'ndarx', version: '0.1.0-alpha.1' }, sourceRevision, manifestSha256: 'b'.repeat(64), threadMode: '1' });
  Object.assign(report.environment, {
    logicalCpuCount: 8, totalMemoryBytes: 1024, v8: 'test', napi: '9', rustc: '1.95.0',
    rustHost: 'x86_64-test', rustFlags: 'none', targetFeatures: 'default', ndarxTier: 'native',
    threadEnvironment: { RAYON_NUM_THREADS: '1' }, dependencies: { ndarray: '1.0.0' },
  });
  return report;
}

function setRounds(report, values) {
  const statistics = report.cases[0].measurements[0].statistics;
  statistics.roundHz = values;
  Object.assign(statistics, summarizeComparisonRounds(values));
  report.comparisons = buildPairwiseComparisons(report.cases);
}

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
