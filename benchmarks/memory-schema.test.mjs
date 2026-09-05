import assert from 'node:assert/strict';
import test from 'node:test';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';
import {
  MEMORY_LIMITS_BYTES,
  MEMORY_MEASUREMENT_POLICY,
  MEMORY_REPORT_SCHEMA,
  MEMORY_REPORT_SUITE,
  MEMORY_WORKLOAD,
  deriveMemoryHealth,
  validateMemoryEvidenceReport,
} from './memory-schema.mjs';

function fixture() {
  const packageIdentity = { name: 'ndarx', version: '0.1.0-alpha.1' };
  const threads = Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, '1']));
  const rssBytes = { baseline: 100, peak: 200, afterGc: 120, peakGrowth: 100, steadyGrowth: 20 };
  return {
    schemaVersion: MEMORY_REPORT_SCHEMA,
    suite: MEMORY_REPORT_SUITE,
    generatedAt: '2026-09-05T00:00:00.000Z',
    packageIdentity,
    packageVersion: packageIdentity.version,
    node: 'v24.18.0',
    backend: 'native',
    workload: { ...MEMORY_WORKLOAD },
    environment: {
      suite: MEMORY_REPORT_SUITE,
      tier: 'native',
      node: 'v24.18.0',
      threadEnvironment: { ...threads },
      policy: { ...MEMORY_MEASUREMENT_POLICY, threadEnvironment: { ...threads } },
    },
    rssBytes,
    limitsBytes: { ...MEMORY_LIMITS_BYTES },
    allocationFailureCode: 'NDARX_E_VALUE',
    artifactProvenance: { packageIdentity: { ...packageIdentity } },
    health: deriveMemoryHealth(rssBytes),
  };
}

const reject = (mutate, pattern) => {
  const report = fixture();
  mutate(report);
  assert.match(validateMemoryEvidenceReport(report).join('; '), pattern);
};

test('current alpha payload validates without pretending artifact acceptance or fixed threads', () => {
  assert.deepEqual(validateMemoryEvidenceReport(fixture()), []);
  const diagnostic = fixture();
  diagnostic.backend = diagnostic.environment.tier = 'wasm';
  for (const key of BENCHMARK_THREAD_ENV_KEYS) {
    diagnostic.environment.threadEnvironment[key] = 'unset';
    diagnostic.environment.policy.threadEnvironment[key] = 'unset';
  }
  diagnostic.environment.threadEnvironment.OMP_NUM_THREADS = '';
  diagnostic.environment.policy.threadEnvironment.OMP_NUM_THREADS = '';
  assert.deepEqual(validateMemoryEvidenceReport(diagnostic), []);
});

test('schema, suite and canonical generation timestamp fail closed', () => {
  for (const value of [null, [], 'report', {}, { schemaVersion: 3, suite: MEMORY_REPORT_SUITE }]) {
    assert.match(validateMemoryEvidenceReport(value).join('; '), /schema or suite/);
  }
  reject((report) => { report.suite = 'other'; }, /schema or suite/);
  for (const value of [undefined, null, 0, '', 'invalid', '2026-09-05', '2026-09-05T00:00:00Z']) {
    reject((report) => { report.generatedAt = value; }, /canonical ISO timestamp/);
  }
});

test('package and artifact identities must exactly mirror the runtime version', () => {
  for (const value of [null, {}, { name: 'other', version: '1' }, { name: 'ndarx', version: '' }]) {
    reject((report) => { report.packageIdentity = value; }, /packageVersion/);
  }
  reject((report) => { report.packageVersion = 'different'; }, /packageVersion/);
  reject((report) => { report.packageIdentity.extra = true; }, /packageVersion/);
  reject((report) => { report.artifactProvenance.packageIdentity.version = 'different'; }, /artifact package identity/);
  reject((report) => { delete report.artifactProvenance; }, /artifact package identity/);
});

test('Node, suite and native or Wasm backend must mirror captured environment', () => {
  reject((report) => { report.node = ''; }, /Node version/);
  reject((report) => { report.environment.node = 'v20.0.0'; }, /Node version/);
  reject((report) => { report.environment.tier = 'wasm'; }, /backend/);
  reject((report) => { report.backend = report.environment.tier = 'js'; }, /backend/);
  reject((report) => { report.environment.suite = 'other'; }, /environment suite/);
  reject((report) => { delete report.environment; }, /Node version.*backend.*environment suite/);
});

test('every realized workload field is required and exact', () => {
  for (const key of Object.keys(MEMORY_WORKLOAD)) {
    reject((report) => { report.workload[key] += 1; }, /complete alpha memory workload/);
    reject((report) => { delete report.workload[key]; }, /complete alpha memory workload/);
  }
  reject((report) => { report.workload.extra = 1; }, /complete alpha memory workload/);
  reject((report) => { report.workload = null; }, /complete alpha memory workload/);
});

test('GC and sampled-peak policies cannot silently change or omit a field', () => {
  for (const key of Object.keys(MEMORY_MEASUREMENT_POLICY)) {
    reject((report) => { report.environment.policy[key] = 'different'; }, /measurement policy/);
    reject((report) => { delete report.environment.policy[key]; }, /measurement policy/);
  }
  reject((report) => { report.environment.policy.extra = true; }, /measurement policy/);
  reject((report) => { report.environment.policy = null; }, /measurement policy/);
});

test('thread inventory is complete and consistent across both captured copies', () => {
  for (const key of BENCHMARK_THREAD_ENV_KEYS) {
    reject((report) => { delete report.environment.threadEnvironment[key]; }, /numeric thread environment/);
    reject((report) => { delete report.environment.policy.threadEnvironment[key]; }, /numeric thread environment/);
    reject((report) => { report.environment.policy.threadEnvironment[key] = '2'; }, /numeric thread environment/);
  }
  reject((report) => { report.environment.threadEnvironment.EXTRA_THREADS = '1'; }, /numeric thread environment/);
  reject((report) => { report.environment.policy.threadEnvironment.OMP_NUM_THREADS = 1; }, /numeric thread environment/);
});

test('RSS requires exact safe-integer byte fields with nonnegative sampled values', () => {
  for (const key of ['baseline', 'peak', 'afterGc', 'peakGrowth']) {
    for (const value of [-1, 1.5, '100', null, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      reject((report) => { report.rssBytes[key] = value; }, /RSS observations must be safe integers/);
    }
  }
  for (const value of [1.5, '20', null, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    reject((report) => { report.rssBytes.steadyGrowth = value; }, /RSS observations must be safe integers/);
  }
  reject((report) => { report.rssBytes = null; }, /RSS observations must be safe integers/);
  reject((report) => { delete report.rssBytes.afterGc; }, /RSS observations must be safe integers/);
  reject((report) => { report.rssBytes.extra = 1; }, /RSS observations must be safe integers/);
});

test('derived peak and steady growth must match original byte observations', () => {
  reject((report) => { report.rssBytes.peakGrowth += 1; }, /sampled peak growth is inconsistent/);
  reject((report) => { report.rssBytes.steadyGrowth += 1; }, /steady growth is inconsistent/);
  reject((report) => { report.rssBytes.peak = 99; report.rssBytes.peakGrowth = 0; }, /sampled peak growth is inconsistent/);
});

test('all-zero RSS cannot manufacture a passing alpha observation', () => {
  const report = fixture();
  report.rssBytes = { baseline: 0, peak: 0, afterGc: 0, peakGrowth: 0, steadyGrowth: 0 };
  assert.match(validateMemoryEvidenceReport(report).join('; '), /absolute RSS snapshots must be positive/);
  assert.throws(() => deriveMemoryHealth(report.rssBytes), /absolute RSS snapshots must be positive/);
});

test('each absolute RSS snapshot must be positive even when growth arithmetic is consistent', () => {
  for (const key of ['baseline', 'peak', 'afterGc']) {
    const report = fixture();
    report.rssBytes[key] = 0;
    report.rssBytes.peakGrowth = report.rssBytes.peak - report.rssBytes.baseline;
    report.rssBytes.steadyGrowth = report.rssBytes.afterGc - report.rssBytes.baseline;
    assert.match(validateMemoryEvidenceReport(report).join('; '), /absolute RSS snapshots must be positive/);
  }
});

test('positive unchanged RSS permits zero peak and steady growth', () => {
  const report = fixture();
  report.rssBytes = { baseline: 100, peak: 100, afterGc: 100, peakGrowth: 0, steadyGrowth: 0 };
  report.health = deriveMemoryHealth(report.rssBytes);
  assert.equal(report.health.status, 'pass');
  assert.deepEqual(validateMemoryEvidenceReport(report), []);
});

test('signed post-GC growth may be negative without discarding the observation', () => {
  const report = fixture();
  report.rssBytes.afterGc = 80;
  report.rssBytes.steadyGrowth = -20;
  report.health = deriveMemoryHealth(report.rssBytes);
  assert.deepEqual(validateMemoryEvidenceReport(report), []);
});

test('final post-GC RSS is outside the sampled peak window and may exceed it', () => {
  const report = fixture();
  report.rssBytes.afterGc = 220;
  report.rssBytes.steadyGrowth = 120;
  report.health = deriveMemoryHealth(report.rssBytes);
  assert.deepEqual(validateMemoryEvidenceReport(report), []);
});

test('unchanged alpha limits are inclusive and health is derived rather than trusted', () => {
  const report = fixture();
  report.rssBytes.peakGrowth = MEMORY_LIMITS_BYTES.maxPeakGrowth;
  report.rssBytes.steadyGrowth = MEMORY_LIMITS_BYTES.maxSteadyGrowth;
  report.rssBytes.peak = report.rssBytes.baseline + report.rssBytes.peakGrowth;
  report.rssBytes.afterGc = report.rssBytes.baseline + report.rssBytes.steadyGrowth;
  report.health = deriveMemoryHealth(report.rssBytes);
  assert.deepEqual(validateMemoryEvidenceReport(report), []);
  for (const key of ['peak', 'afterGc']) {
    const failure = structuredClone(report);
    failure.rssBytes[key] += 1;
    failure.rssBytes[key === 'peak' ? 'peakGrowth' : 'steadyGrowth'] += 1;
    failure.health = deriveMemoryHealth(failure.rssBytes);
    assert.equal(failure.health.status, 'fail');
    assert.match(validateMemoryEvidenceReport(failure).join('; '), /exceeds the alpha memory policy/);
    failure.health = { status: 'pass', peakGrowthWithinLimit: true, steadyGrowthWithinLimit: true };
    assert.match(validateMemoryEvidenceReport(failure).join('; '), /health outcome is not derived/);
  }
  reject((value) => { value.health.status = 'fail'; }, /health outcome is not derived/);
  reject((value) => { value.health.extra = true; }, /health outcome is not derived/);
});

test('recorded limits and allocation-failure contract cannot be weakened', () => {
  for (const key of Object.keys(MEMORY_LIMITS_BYTES)) {
    reject((report) => { report.limitsBytes[key] += 1; }, /alpha memory limits/);
    reject((report) => { delete report.limitsBytes[key]; }, /alpha memory limits/);
  }
  reject((report) => { report.limitsBytes.extra = 1; }, /alpha memory limits/);
  reject((report) => { report.allocationFailureCode = 'NDARX_E_INTERNAL'; }, /allocation limit rejection/);
});

test('health derivation rejects malformed arithmetic before generating an outcome', () => {
  assert.throws(() => deriveMemoryHealth(null), /RSS observations/);
  assert.throws(() => deriveMemoryHealth({ ...fixture().rssBytes, steadyGrowth: 21 }), /steady growth/);
  assert.throws(() => deriveMemoryHealth({ ...fixture().rssBytes, peakGrowth: 101 }), /sampled peak growth/);
});
