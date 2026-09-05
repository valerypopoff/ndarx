import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';
import {
  REGRESSION_CASES,
  evaluateRegression,
  preflightRegressionBaselines,
  summarizeRegressionRounds,
  validateRegressionReport,
} from './regression-policy.mjs';

function report(throughput = 100, source = 'a'.repeat(40)) {
  const rounds = Array.from({ length: 3 }, () => ({ opsPerSec: throughput, meanMs: 1000 / throughput }));
  return {
    schemaVersion: 2,
    observationId: randomUUID(),
    samples: 3,
    environment: {
      suite: 'ndarx-regression-v2', platform: 'linux', arch: 'x64', os: 'test',
      cpuModel: 'test CPU', node: 'v24', v8: 'test', napi: '10', tier: 'native',
      rustc: 'test', rustHost: 'test', rustFlags: 'none', targetFeatures: 'test',
      logicalCpuCount: 8, totalMemoryBytes: 1024,
      threadEnvironment: Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, '1'])),
      policy: { samples: 3, rawRounds: true },
      sourceRevision: source, nativeBuildIdentity: source, javascriptBuildIdentity: source,
      worktreeDirty: false, sourceArtifactMatch: true, bindingMatchesJavaScript: true,
    },
    results: Object.fromEntries(Object.entries(REGRESSION_CASES).map(([name, family]) => [name, {
      family, ndarx: { ...summarizeRegressionRounds(rounds), rounds: structuredClone(rounds) },
    }])),
  };
}

function baseline(throughput = 100) {
  return { baselinePath: 'baseline.json', baseline: report(throughput) };
}

function metric(record) {
  return record.results.add_1M.ndarx;
}

function legacy(record) {
  delete record.environment.policy.rawRounds;
  for (const { ndarx } of Object.values(record.results)) {
    delete ndarx.rounds;
    delete ndarx.madPct;
  }
  return record;
}

test('fixed threshold passes its exact boundary and detects regressions and improvements', () => {
  for (const [throughput, status, exitCode] of [
    [100, 'UNCHANGED', 0], [90, 'UNCHANGED', 0], [89.999, 'REGRESSED', 1],
    [110, 'UNCHANGED', 0], [110.001, 'IMPROVED', 0],
  ]) {
    const verdict = evaluateRegression(report(throughput), [baseline()]);
    assert.equal(verdict.exitCode, exitCode);
    assert.equal(verdict.cases[0].status, status);
    assert.equal(verdict.kind, 'checkout-diagnostic');
  }
});

test('one invalid baseline value cannot be hidden by the median', () => {
  const records = [baseline(), baseline(), baseline()];
  metric(records[0].baseline).opsPerSec = -1;
  assert.throws(() => evaluateRegression(report(), records), /finite positive/);
});

test('candidate noise cannot hide a 99 percent slowdown', () => {
  const candidate = legacy(report(1));
  const measurement = metric(candidate);
  measurement.rsdPct = 200;
  const records = [{ baseline: legacy(report()) }];
  const verdict = evaluateRegression(candidate, records);
  assert.equal(verdict.exitCode, 2);
  assert.equal(verdict.cases[0].status, 'UNSTABLE');
  assert.match(verdict.cases[0].reason, /within-run RSD/);
  // Even an explicitly relaxed stability ceiling never changes the throughput floor.
  assert.equal(evaluateRegression(candidate, records, { rsdThreshold: 200 }).exitCode, 1);
});

test('all individual throughput and latency values must be positive finite numbers', () => {
  for (const field of ['opsPerSec', 'meanMs']) {
    for (const invalid of [0, -1, NaN, Infinity, -Infinity, '100', null, undefined]) {
      const candidate = report();
      metric(candidate)[field] = invalid;
      assert.throws(() => validateRegressionReport(candidate), /finite positive/);
      const records = [baseline()];
      metric(records[0].baseline)[field] = invalid;
      assert.throws(() => preflightRegressionBaselines(records, candidate.environment), /finite positive/);
    }
  }
});

test('missing, negative, or non-finite variability is invalid, never zero noise', () => {
  for (const field of ['rsdPct', 'madPct']) {
    for (const invalid of [-1, NaN, Infinity, '0', null, undefined]) {
      const candidate = report();
      metric(candidate)[field] = invalid;
      assert.throws(() => validateRegressionReport(candidate), /finite non-negative|raw rounds/);
    }
  }
});

test('raw rounds are retained and RSD and MAD are computed as different statistics', () => {
  const rounds = [90, 100, 110].map((opsPerSec) => ({ opsPerSec, meanMs: 1000 / opsPerSec }));
  const summary = summarizeRegressionRounds(rounds);
  assert.equal(summary.opsPerSec, 100);
  assert.ok(Math.abs(summary.rsdPct - 10) < 1e-10);
  assert.ok(Math.abs(summary.madPct - 10) < 1e-10);
  const outlier = summarizeRegressionRounds([100, 100, 200].map((opsPerSec) => ({ opsPerSec, meanMs: 1000 / opsPerSec })));
  assert.equal(outlier.madPct, 0);
  assert.ok(outlier.rsdPct > 40);
  const candidate = report();
  metric(candidate).rounds[2].opsPerSec = 200;
  assert.throws(() => validateRegressionReport(candidate), /does not match its raw rounds/);
  metric(candidate).rounds[2].opsPerSec = -1;
  assert.throws(() => validateRegressionReport(candidate), /round 2 throughput/);
});

test('case completeness, families, sample counts and measurement identities fail preflight', () => {
  for (const mutate of [
    (value) => { delete value.results.add_1M; },
    (value) => { value.results.extra = value.results.add_1M; },
    (value) => { value.results.add_1M.family = 'wrong'; },
    (value) => { value.samples = 1; },
    (value) => { value.samples = 3.5; },
    (value) => { value.samples = '3'; },
    (value) => { value.environment.policy.samples = 4; },
    (value) => { metric(value).rounds.pop(); },
    (value) => { delete metric(value).rounds; delete metric(value).madPct; },
    (value) => { value.observationId = ''; },
    (value) => { delete value.environment.cpuModel; },
  ]) {
    const value = report();
    mutate(value);
    assert.throws(() => validateRegressionReport(value));
  }
});

test('baseline within-run and across-run variability both fail preflight', () => {
  const noisy = baseline();
  const rounds = [90, 100, 110].map((opsPerSec) => ({ opsPerSec, meanMs: 1000 / opsPerSec }));
  noisy.baseline.results.add_1M.ndarx = { ...summarizeRegressionRounds(rounds), rounds };
  assert.throws(() => preflightRegressionBaselines([noisy], report().environment), /within-run RSD/);
  assert.throws(() => preflightRegressionBaselines([baseline(80), baseline(100), baseline(120)], report().environment), /across-baseline MAD/);
});

test('duplicate observations, mixed baseline builds and mismatched measurement conditions are rejected', () => {
  const saved = baseline();
  assert.throws(() => evaluateRegression(report(), [saved, structuredClone(saved)]), /repeats an observationId/);
  assert.throws(() => evaluateRegression(saved.baseline, [saved]), /candidate repeats/);
  const otherBuild = { baselinePath: 'other.json', baseline: report(100, 'b'.repeat(40)) };
  assert.throws(() => evaluateRegression(report(), [saved, otherBuild]), /different source/);
  for (const mutate of [
    (value) => { value.environment.cpuModel = 'other'; },
    (value) => { value.environment.policy.rawRounds = false; },
    (value) => { value.environment.threadEnvironment.RAYON_NUM_THREADS = '2'; },
  ]) {
    const candidate = report();
    mutate(candidate);
    assert.throws(() => evaluateRegression(candidate, [saved]), /not comparable/);
  }
  assert.equal(evaluateRegression(report(100, 'b'.repeat(40)), [saved]).exitCode, 0);
});

test('legacy summary-only diagnostics are explicit and cannot satisfy gate raw-round requirements', () => {
  const old = legacy(report());
  assert.equal(validateRegressionReport(old), old);
  assert.throws(() => validateRegressionReport(old, 'old', { requireIdentity: true }), /missing raw rounds/);
});

test('invalid enforcement settings are rejected', () => {
  for (const options of [{ threshold: 100 }, { threshold: -1 }, { rsdThreshold: NaN }, { madThreshold: -1 }, { minimumCount: 0 }]) {
    assert.throws(() => evaluateRegression(report(), [baseline()], options));
  }
});
