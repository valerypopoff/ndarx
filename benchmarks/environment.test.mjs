import assert from 'node:assert/strict';
import test from 'node:test';
import { baselineMismatches, captureBenchmarkEnvironment } from './environment.mjs';
import { compareLocalReports } from './compare-local-reports.mjs';
import { protectedComparisonConditions } from './protected-baseline-schema.mjs';
import { comparisonReport } from '../tests/support/candidate-observation-fixture.mjs';

const options = { tier: 'native', suite: 'environment-unit-test', policy: { samples: 3 } };
const verbose = 'rustc 1.95.0 (fixture 2026-01-01)\r\nrelease: 1.95.0\r\nhost: x86_64-fixture\r\n';
const successfulProbe = () => ({ status: 0, stdout: verbose });
const capture = (env = {}, commandRunner = successfulProbe, signal) =>
  captureBenchmarkEnvironment(options, { env, commandRunner, signal });

test('collector probes once with execution/output bounds and keeps legacy string keys', async () => {
  const env = { PATH: 'fixture-path', RAYON_NUM_THREADS: '1' };
  const controller = new AbortController();
  const calls = [];
  const result = await capture(env, async (...args) => {
    calls.push(args);
    return successfulProbe();
  }, controller.signal);
  assert.deepEqual(calls, [['rustc', ['--version', '--verbose'], {
    env: { ...env, RUSTUP_AUTO_INSTALL: '0' },
    signal: controller.signal, timeout: 5000, stdio: 'pipe', maxBuffer: 65536,
  }]]);
  assert.equal(Object.hasOwn(env, 'RUSTUP_AUTO_INSTALL'), false);
  assert.equal(result.rustc, '1.95.0');
  assert.equal(result.rustHost, 'x86_64-fixture');
  for (const key of ['rustc', 'rustHost', 'rustFlags', 'targetFeatures']) {
    assert.equal(typeof result[key], 'string');
    assert.ok(result[key].length > 0);
  }
  assert.deepEqual(result.compilerMetadata, {
    scope: 'collector-process-v1', artifactBuild: 'not-observed',
    declarations: { CARGO_ENCODED_RUSTFLAGS: null, RUSTFLAGS: null, NDARX_BENCH_TARGET_FEATURES: null },
  });
  assert.match(result.rustFlags, /^collector-process-v1:/);
  assert.match(result.targetFeatures, /artifact features not observed/);
  assert.doesNotMatch(result.targetFeatures, /default compiler/);
  assert.equal(result.threadEnvironment.RAYON_NUM_THREADS, '1');
  assert.equal(result.threadEnvironment.OMP_NUM_THREADS, 'unset');
  assert.equal(result.policy, options.policy);
});

test('a missing pinned compiler stays unavailable even when the caller enables rustup downloads', async () => {
  const env = Object.freeze({ RUSTUP_AUTO_INSTALL: '1', RUSTUP_TOOLCHAIN: 'missing' });
  const probes = [];
  const result = await capture(env, (_command, _args, options) => {
    probes.push(options.env);
    return { status: 1, stderr: 'toolchain is not installed' };
  });
  // Check outside the optional probe, which deliberately catches ordinary errors.
  assert.deepEqual(probes, [{ RUSTUP_AUTO_INSTALL: '0', RUSTUP_TOOLCHAIN: 'missing' }]);
  assert.equal(result.rustc, 'unavailable');
  assert.equal(result.rustHost, 'unavailable');
});

test('same verbose output supplies version fallback without a second process', async () => {
  for (const [stdout, version, host] of [
    ['rustc 1.96.0-dev (fixture)\nhost: fixture-host\n', '1.96.0-dev (fixture)', 'fixture-host'],
    ['rustc 1.96.0-dev (fixture)\nrelease: \nhost: fixture-host\n', '1.96.0-dev (fixture)', 'fixture-host'],
    ['release: 1.95.0\nhost: \nLLVM version: 22\n', '1.95.0', 'unavailable'],
    ['', 'unavailable', 'unavailable'],
    ['unexpected output', 'unavailable', 'unavailable'],
  ]) {
    let calls = 0;
    const result = await capture({}, () => { calls += 1; return { status: 0, stdout }; });
    assert.equal(calls, 1);
    assert.equal(result.rustc, version);
    assert.equal(result.rustHost, host);
  }
});

test('ordinary metadata failures remain unavailable without retrying or trusting failed stdout', async () => {
  for (const code of ['ENOENT', 'COMMAND_FAILED', 'ETIMEDOUT', 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER']) {
    let calls = 0;
    const result = await capture({}, async () => {
      calls += 1;
      throw Object.assign(new Error('fixture probe failure'), { code, stdout: verbose });
    });
    assert.equal(calls, 1);
    assert.equal(result.rustc, 'unavailable');
    assert.equal(result.rustHost, 'unavailable');
  }
  const failed = await capture({}, () => ({ status: 1, stdout: verbose }));
  assert.equal(failed.rustc, 'unavailable');
  assert.equal(failed.rustHost, 'unavailable');
});

test('cancellation and unconfirmed cleanup are not optional metadata failures', async () => {
  for (const properties of [
    { code: 'ABORT_ERR' }, { code: 'SIGINT' }, { code: 'SIGTERM' },
    { code: 'ETIMEDOUT', cleanupComplete: false },
    { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', cleanupComplete: false },
  ]) {
    const error = Object.assign(new Error('fixture stop'), properties);
    let calls = 0;
    await assert.rejects(capture({}, () => { calls += 1; throw error; }), (actual) => actual === error);
    assert.equal(calls, 1);
  }
});

test('raw declarations retain unset, empty, whitespace and encoded flags without claiming build facts', async () => {
  const env = {
    CARGO_ENCODED_RUSTFLAGS: '-C\u001ftarget-cpu=native',
    RUSTFLAGS: ' -C target-feature=+avx2 ',
    NDARX_BENCH_TARGET_FEATURES: ' declared by caller ',
  };
  const result = await capture(env);
  assert.deepEqual(result.compilerMetadata.declarations, env);
  assert.equal(result.compilerMetadata.artifactBuild, 'not-observed');
  assert.equal(result.rustFlags, `collector-process-v1: ${JSON.stringify({
    CARGO_ENCODED_RUSTFLAGS: env.CARGO_ENCODED_RUSTFLAGS, RUSTFLAGS: env.RUSTFLAGS,
  })}`);
  assert.match(result.targetFeatures, /declared by caller/);
  assert.match(result.targetFeatures, /artifact features not observed/);
  const unset = await capture();
  for (const value of ['', ' ']) {
    const current = await capture({ CARGO_ENCODED_RUSTFLAGS: value, NDARX_BENCH_TARGET_FEATURES: value });
    assert.notEqual(current.rustFlags, unset.rustFlags);
    assert.notEqual(current.targetFeatures, unset.targetFeatures);
    assert.equal(current.compilerMetadata.declarations.CARGO_ENCODED_RUSTFLAGS, value);
    assert.equal(current.compilerMetadata.declarations.RUSTFLAGS, null);
  }
  const emptyEncoded = await capture({ ...env, CARGO_ENCODED_RUSTFLAGS: '' });
  const absentEncoded = await capture({ RUSTFLAGS: env.RUSTFLAGS, NDARX_BENCH_TARGET_FEATURES: env.NDARX_BENCH_TARGET_FEATURES });
  assert.notEqual(emptyEncoded.rustFlags, absentEncoded.rustFlags);
});

test('declarations and thread conditions are captured before awaiting the compiler probe', async () => {
  const env = { RUSTFLAGS: 'initial', RAYON_NUM_THREADS: '1' };
  let probeEnv;
  const result = await capture(env, async (_command, _args, childOptions) => {
    probeEnv = childOptions.env;
    env.RUSTFLAGS = 'changed';
    env.RAYON_NUM_THREADS = '9';
    await Promise.resolve();
    return successfulProbe();
  });
  assert.equal(probeEnv.RUSTFLAGS, 'initial');
  assert.equal(probeEnv.RAYON_NUM_THREADS, '1');
  assert.equal(result.compilerMetadata.declarations.RUSTFLAGS, 'initial');
  assert.equal(result.threadEnvironment.RAYON_NUM_THREADS, '1');
});

function comparison(environment) {
  const report = comparisonReport({
    packageIdentity: { name: 'ndarx', version: '0.1.0-alpha.1' },
    sourceRevision: 'a'.repeat(40), manifestSha256: 'b'.repeat(64), threadMode: '1',
  });
  Object.assign(report.environment, environment, {
    ndarxTier: 'native', dependencies: { ndarray: '1.0.0', 'ndarray-ops': '1.0.0' },
  });
  return report;
}

test('existing regression, local and protected projections distinguish legacy and scoped compiler conditions', async () => {
  for (const env of [{}, { RUSTFLAGS: '-C target-cpu=native', NDARX_BENCH_TARGET_FEATURES: 'native' }]) {
    const current = await capture(env);
    const legacy = { ...current };
    delete legacy.compilerMetadata;
    const flags = String(env.CARGO_ENCODED_RUSTFLAGS || env.RUSTFLAGS || '').trim();
    legacy.rustFlags = flags || 'none';
    legacy.targetFeatures = env.NDARX_BENCH_TARGET_FEATURES || flags || 'default compiler target features (no override declared)';
    assert.deepEqual(baselineMismatches({ schemaVersion: 2, environment: current }, current), []);
    assert.deepEqual(baselineMismatches({ schemaVersion: 2, environment: legacy }, current)
      .map((message) => message.split(':')[0]), ['rustFlags', 'targetFeatures']);
    const currentReport = comparison(current);
    const legacyReport = comparison(legacy);
    assert.doesNotThrow(() => compareLocalReports(currentReport, structuredClone(currentReport)));
    assert.throws(() => compareLocalReports(legacyReport, currentReport), /different host/);
    assert.notDeepEqual(protectedComparisonConditions(legacyReport), protectedComparisonConditions(currentReport));
  }
});

test('raw declaration differences participate in existing condition comparisons', async () => {
  const first = await capture({ RUSTFLAGS: 'same', CARGO_ENCODED_RUSTFLAGS: '' });
  for (const env of [
    { RUSTFLAGS: 'same' },
    { RUSTFLAGS: 'different', CARGO_ENCODED_RUSTFLAGS: '' },
    { RUSTFLAGS: 'same', CARGO_ENCODED_RUSTFLAGS: '', NDARX_BENCH_TARGET_FEATURES: '' },
  ]) {
    const second = await capture(env);
    assert.ok(baselineMismatches({ schemaVersion: 2, environment: first }, second).length > 0);
    assert.throws(() => compareLocalReports(comparison(first), comparison(second)), /different host/);
    assert.notDeepEqual(protectedComparisonConditions(comparison(first)), protectedComparisonConditions(comparison(second)));
  }
});
