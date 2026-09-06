import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { BENCHMARK_THREAD_ENV_KEYS, captureBenchmarkThreadEnvironment } from '../benchmarks/environment.mjs';
import { readProtectedEvidence } from '../benchmarks/evaluate-protected-evidence.mjs';
import {
  evaluateProtectedMemoryEvidence, protectedMemoryBuild, protectedMemoryConditions,
  verifyProtectedMemoryEvidenceBytes,
} from '../benchmarks/protected-memory-schema.mjs';
import { fixtureBuildIdentity } from '../tests/support/candidate-observation-fixture.mjs';
import {
  bindMemoryReview, encodeMemory, memoryFixture, mutateMemoryJson, mutateMemoryReport,
} from '../tests/support/protected-memory-fixture.mjs';
import { JAVASCRIPT_BUILD_IDENTITY_SIDECAR, javascriptClosureMetadata } from './artifact-provenance.mjs';
import { currentPlatformTarget, nativeBinaryName, platformPackageName } from './package-contract.mjs';
import {
  collectProtectedMemoryEvidence, parseProtectedMemoryEvidenceArgs,
} from './collect-protected-memory-evidence.mjs';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const missing = async (path) => assert.rejects(readFile(path), { code: 'ENOENT' });
const target = currentPlatformTarget();
const nativeBytes = Buffer.from('non-executable native-memory collector test fixture');
const javascriptBytes = new Map([
  ['index.js', Buffer.from('exports.fixture = require("./internal/runtime.js");\n')],
  ['internal/runtime.js', Buffer.from('module.exports = "synthetic memory evidence only";\n')],
]);
const nativeDescriptor = { sha256: digest(nativeBytes), sizeBytes: nativeBytes.length };

function bindReport(report, packageRoot) {
  report.environment.platform = process.platform;
  report.environment.arch = process.arch;
  const provenance = report.artifactProvenance;
  provenance.packageRoot = packageRoot;
  provenance.loadedJavaScriptArtifacts = [...javascriptBytes].map(([relativePath, bytes]) => ({
    path: join(packageRoot, 'dist', relativePath), relativePath, sha256: digest(bytes), sizeBytes: bytes.length,
  })).sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  provenance.loadedJavaScriptClosure = javascriptClosureMetadata('', provenance.loadedJavaScriptArtifacts);
  provenance.nativeArtifact = { path: join(packageRoot, nativeBinaryName(target)), ...nativeDescriptor };
  provenance.loadedNativeArtifacts = [provenance.nativeArtifact.path];
  const archives = provenance.releaseProvenance.archives;
  const platform = archives.find((entry) => entry.name !== 'ndarx');
  platform.name = platformPackageName('ndarx', target);
  platform.file = `${platform.name}-${report.packageIdentity.version}.tgz`;
  const release = { schemaVersion: 1, packageRoot, packageIdentity: report.packageIdentity,
    manifestSha256: provenance.releaseProvenance.manifestSha256, archives };
  const releaseBytes = encodeMemory(release);
  provenance.releaseProvenance.path = join(packageRoot, 'benchmark-release-provenance.json');
  provenance.releaseProvenance.sha256 = digest(releaseBytes);
  return releaseBytes;
}

async function writeBundle(directory, input) {
  await mkdir(directory, { recursive: true });
  for (const [file, bytes] of input.files) {
    const path = join(directory, file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
  const path = join(directory, 'envelope.json');
  await writeFile(path, encodeMemory(input.envelope));
  return path;
}

async function setup(t, pair = memoryFixture()) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-protected-memory-collector-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  // Portable pure fixtures become host-native absolute paths. Both reviewed
  // sides are rebound before hashing; no historical or retained bytes are edited.
  for (const role of ['baseline', 'candidate']) {
    for (let index = 0; index < 9; index += 1) {
      mutateMemoryReport(pair, role, index, (report) => bindReport(report,
        join(root, `template-${role}-${index + 1}`, 'node_modules', 'ndarx')));
    }
    const report = JSON.parse(pair[role].files.get('reports/1.json'));
    pair[role].envelope.build = protectedMemoryBuild(report);
    const mode = JSON.parse(pair[role].files.get(pair[role].envelope.policy.file)).measurement.threadMode;
    mutateMemoryJson(pair, role, 'hostProfile', (host) => {
      host.environment = protectedMemoryConditions(report, mode).environment;
    });
  }
  bindMemoryReview(pair);
  verifyProtectedMemoryEvidenceBytes(pair.baseline.envelope, pair.baseline.files);
  verifyProtectedMemoryEvidenceBytes(pair.candidate.envelope, pair.candidate.files);
  const reportTemplate = JSON.parse(pair.candidate.files.get('reports/1.json'));
  const buildIdentity = structuredClone(fixtureBuildIdentity('c'.repeat(40)));
  buildIdentity.javascriptClosures.stable = reportTemplate.artifactProvenance.loadedJavaScriptClosure;
  const record = {
    repository: 'fixture/ndarx', sourceRevision: 'c'.repeat(40),
    package: { name: 'ndarx', version: '0.1.0-alpha.2' },
    workflow: { runId: 123, runAttempt: 2 },
    manifest: { file: 'manifest.json', sha256: 'd'.repeat(64) },
    observations: { manifest: { file: 'manifest.json', sha256: 'e'.repeat(64) } },
    buildIdentity, archives: pair.candidate.envelope.build.archives,
  };
  const options = {
    baselineEnvelope: await writeBundle(join(root, 'baseline'), pair.baseline),
    candidateRecord: join(root, 'candidate-record.json'),
    releaseDirectory: join(root, 'release'), observationsDirectory: join(root, 'alpha-observations'),
    outputDirectory: join(root, 'protected'), repository: record.repository,
    sourceRevision: record.sourceRevision, runId: record.workflow.runId, runAttempt: record.workflow.runAttempt,
    manifestSha256: record.manifest.sha256, observationsSha256: record.observations.manifest.sha256,
  };
  await writeFile(options.candidateRecord, encodeMemory(record));
  await mkdir(options.releaseDirectory);
  await mkdir(options.observationsDirectory);
  const retainedPath = join(options.releaseDirectory, 'retained-archive.fixture');
  const retainedBytes = Buffer.from('immutable retained archive authority fixture');
  await writeFile(retainedPath, retainedBytes);
  const archives = {
    rootPackage: record.package, rootBuildIdentity: buildIdentity, manifestSha256: record.manifest.sha256,
    manifest: { root: record.archives.find((entry) => entry.name === 'ndarx'),
      platforms: [{ ...record.archives.find((entry) => entry.name !== 'ndarx'), target }] },
    platformNativeArtifacts: new Map([[target, nativeDescriptor]]),
  };
  const control = {};
  const calls = [];
  const events = [];
  const originalReports = [];
  let active = 0;
  let verifierCalls = 0;
  let clock = Date.parse('2026-09-06T12:00:00.000Z');
  const now = () => new Date(clock += 1000).toISOString();
  const policy = JSON.parse(pair.baseline.files.get(pair.baseline.envelope.policy.file));
  const dependencies = {
    root, hostLockDirectory: join(root, 'host.lock'), now,
    environment: { ...policy.measurement.threadEnvironment, NDARX_FORCE_WASM: '1' },
    verifyCheckout: async ({ root: actualRoot, sourceRevision }) => {
      assert.equal(actualRoot, root);
      assert.equal(sourceRevision, record.sourceRevision);
      return { root, sourceRevision, worktreeDirty: false };
    },
    // This explicit injection supplies retained archive authority only. Real
    // report/envelope validators and installed byte inspection remain active.
    verifyCandidate: async (input) => {
      verifierCalls += 1;
      assert.equal(input.root, root);
      assert.equal(input.releaseDirectory, options.releaseDirectory);
      assert.equal(input.observationsDirectory, options.observationsDirectory);
      assert.deepEqual(input.record, record);
      assert.deepEqual(input.expected, { repository: options.repository, sourceRevision: options.sourceRevision,
        runId: options.runId, runAttempt: options.runAttempt,
        manifestSha256: options.manifestSha256, observationsSha256: options.observationsSha256 });
      assert.deepEqual(await readFile(retainedPath), retainedBytes, 'retained archive bytes changed');
      return { record, stagingDirectory: options.releaseDirectory,
        manifestSha256: record.manifest.sha256, observationsSha256: record.observations.manifest.sha256 };
    },
    runRetained: async (input, context) => {
      assert.equal(++active, 1, 'memory producers must not overlap');
      const index = calls.length;
      calls.push({ input, context });
      events.push(`start:${index}`);
      const consumer = join(root, `consumer-${control.consumerIndex ?? index + 1}`);
      const packageRoot = join(consumer, 'node_modules', 'ndarx');
      try {
        assert.equal(input.suite, 'memory');
        assert.equal(input.releaseDirectory, options.releaseDirectory);
        assert.equal(context.root, root);
        assert.ok(context.signal instanceof AbortSignal);
        assert.equal(typeof context.afterProducer, 'function', 'installed bytes must be inspected before cleanup');
        assert.equal(context.stdio, 'pipe');
        assert.equal(context.maxBuffer, 1024 * 1024);
        assert.deepEqual(input.passthrough, ['--json', join(options.outputDirectory, 'candidate', 'reports', `${index + 1}.json`)]);
        assert.deepEqual(captureBenchmarkThreadEnvironment(context.environment), policy.measurement.threadEnvironment);
        assert.equal(context.environment.NDARX_FORCE_WASM, undefined);
        const startedAt = now();
        const report = JSON.parse(pair.candidate.files.get(`reports/${index + 1}.json`));
        report.generatedAt = now();
        const releaseBytes = bindReport(report, packageRoot);
        for (const [relativePath, bytes] of javascriptBytes) {
          const path = join(packageRoot, 'dist', relativePath);
          await mkdir(dirname(path), { recursive: true });
          await writeFile(path, bytes);
        }
        await mkdir(dirname(join(packageRoot, JAVASCRIPT_BUILD_IDENTITY_SIDECAR)), { recursive: true });
        await writeFile(join(packageRoot, JAVASCRIPT_BUILD_IDENTITY_SIDECAR), encodeMemory(buildIdentity));
        await writeFile(join(packageRoot, 'package.json'), encodeMemory(record.package));
        await writeFile(report.artifactProvenance.nativeArtifact.path, nativeBytes);
        await writeFile(report.artifactProvenance.releaseProvenance.path, releaseBytes);
        const output = input.passthrough[1];
        const bytes = encodeMemory(report);
        originalReports.push(bytes);
        await writeFile(output, bytes);
        const completedAt = now();
        const entrypoint = join(root, 'benchmarks', 'memory-check.mjs');
        const execution = { pid: 123 + index, startedAt, completedAt, status: 0, signal: null };
        const producer = { command: process.execPath, entrypoint,
          args: ['--expose-gc', entrypoint, '--package-root', packageRoot,
            '--release-provenance', join(packageRoot, 'benchmark-release-provenance.json'), ...input.passthrough],
          result: { status: 0, signal: null, stdout: '', stderr: '', execution } };
        const hook = { suite: 'memory', packageRoot, target, archives,
          buildIdentity, manifestSha256: record.manifest.sha256, producer, signal: context.signal };
        const details = { index, input, context, output, report, hook, packageRoot };
        await control.beforeHook?.(details);
        context.signal.throwIfAborted();
        if (!control.skipHook) {
          await context.afterProducer(hook);
          events.push(`inspected:${index}`);
          if (control.repeatHook) await context.afterProducer(hook);
        }
        await control.afterHook?.(details);
        context.signal.throwIfAborted();
        const receipt = { schemaVersion: 1, suite: 'memory', target,
          packageIdentity: record.package, archiveManifestSha256: record.manifest.sha256, packageRoot,
          producer: { command: producer.command, entrypoint, args: [...producer.args],
            execution: structuredClone(execution), stdout: '', stderr: '' },
          consumerCleanupComplete: control.cleanupComplete !== false };
        await control.mutateReceipt?.(receipt, details);
        return receipt;
      } finally {
        if (control.cleanupComplete !== false) {
          await rm(consumer, { recursive: true, force: true });
          events.push(`cleaned:${index}`);
        }
        events.push(`end:${index}`);
        active -= 1;
      }
    },
  };
  return { root, pair, record, options, dependencies, control, calls, events, archives,
    originalReports, retainedPath, verifierCalls: () => verifierCalls };
}

async function expectFailed(paths, pattern) {
  await assert.rejects(collectProtectedMemoryEvidence(paths.options, paths.dependencies), pattern);
  await missing(join(paths.options.outputDirectory, 'collection.json'));
  const marker = await readJson(join(paths.options.outputDirectory, 'collection.failed.json'));
  assert.equal(marker.acceptanceEstablished, false);
  return marker;
}

test('memory collector parses only complete explicit candidate identities and paths', async (t) => {
  const paths = await setup(t);
  const fields = [['baseline-envelope', 'baselineEnvelope'], ['candidate-record', 'candidateRecord'],
    ['release-directory', 'releaseDirectory'], ['observations-directory', 'observationsDirectory'],
    ['output-directory', 'outputDirectory'], ['repository', 'repository'], ['source-revision', 'sourceRevision'],
    ['run-id', 'runId'], ['run-attempt', 'runAttempt'], ['manifest-sha256', 'manifestSha256'],
    ['observations-sha256', 'observationsSha256']];
  const argv = fields.flatMap(([flag, key]) => [`--${flag}`, String(paths.options[key])]);
  assert.deepEqual(parseProtectedMemoryEvidenceArgs(argv), paths.options);
  assert.deepEqual(parseProtectedMemoryEvidenceArgs(['--help']), { help: true });
  for (const suffix of [['--threads', '8'], ['--quick', 'true'], ['--repository', 'duplicate/ndarx']]) {
    assert.throws(() => parseProtectedMemoryEvidenceArgs([...argv, ...suffix]));
  }
  for (const value of ['0', '01', '1e2', '-1', '9007199254740992']) {
    const invalid = [...argv];
    invalid[invalid.indexOf('--run-id') + 1] = value;
    assert.throws(() => parseProtectedMemoryEvidenceArgs(invalid));
  }
  assert.throws(() => parseProtectedMemoryEvidenceArgs(argv.slice(0, -1)), /value/);
});

test('collects nine fresh sequential memory processes with installed-byte inspection before every cleanup', async (t) => {
  const paths = await setup(t);
  paths.dependencies.environment.RAYON_NUM_THREADS = '8';
  const { receipt, verdict, envelopePath } = await collectProtectedMemoryEvidence(paths.options, paths.dependencies);
  assert.equal(paths.calls.length, 9);
  assert.deepEqual(paths.events, Array.from({ length: 9 }, (_, index) =>
    [`start:${index}`, `inspected:${index}`, `cleaned:${index}`, `end:${index}`]).flat());
  assert.ok(paths.verifierCalls() >= 11, 'candidate inputs are revalidated before processes and final sealing');
  const baseline = await readProtectedEvidence(paths.options.baselineEnvelope);
  const candidate = await readProtectedEvidence(envelopePath);
  assert.deepEqual(verdict, evaluateProtectedMemoryEvidence(baseline, candidate));
  assert.equal(verdict.status, 'pass');
  assert.equal(verdict.exitCode, 0);
  assert.equal(verdict.acceptanceEstablished, false);
  assert.equal(receipt.suite, 'ndarx-protected-native-memory-collection');
  assert.equal(receipt.acceptanceEstablished, false);
  assert.deepEqual(receipt.authority, { workflowAuthenticated: false, baselineReviewAuthorized: false, physicalHostControlEstablished: false });
  assert.equal(new Set(receipt.observations.map((entry) => entry.packageRoot)).size, 9);
  assert.equal(new Set(candidate.envelope.observations.map((entry) => entry.id)).size, 9);
  for (const key of ['workload', 'policy', 'hostProfile', 'baselineReview']) {
    assert.deepEqual(candidate.files.get(candidate.envelope[key].file), baseline.files.get(baseline.envelope[key].file));
  }
  for (const [index, observation] of candidate.envelope.observations.entries()) {
    assert.equal(observation.report.file, `reports/${index + 1}.json`);
    assert.deepEqual(candidate.files.get(observation.report.file), paths.originalReports[index]);
    await assert.rejects(readdir(receipt.observations[index].packageRoot), { code: 'ENOENT' });
    if (index) assert.ok(Date.parse(observation.startedAt) > Date.parse(candidate.envelope.observations[index - 1].completedAt));
  }
  assert.deepEqual(await readJson(join(paths.options.outputDirectory, 'collection.json')), receipt);
  await missing(join(paths.options.outputDirectory, 'collection.in-progress.json'));
  await missing(join(paths.options.outputDirectory, 'collection.failed.json'));
  await assert.rejects(readdir(paths.dependencies.hostLockDirectory), { code: 'ENOENT' });
});

test('inherited thread mode preserves empty, whitespace, and unset environment declarations exactly', async (t) => {
  const threadEnvironment = Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((key, index) => [key, ['', ' ', 'unset', '4'][index % 4]]));
  const paths = await setup(t, memoryFixture({ threadMode: 'inherited', threadEnvironment }));
  for (const [key, value] of Object.entries(threadEnvironment)) if (value === 'unset') delete paths.dependencies.environment[key];
  const { verdict } = await collectProtectedMemoryEvidence(paths.options, paths.dependencies);
  assert.equal(verdict.status, 'pass');
  assert.equal(paths.calls.length, 9);
  for (const { context } of paths.calls) assert.deepEqual(captureBenchmarkThreadEnvironment(context.environment), threadEnvironment);
});

test('inherited environment mismatch and injected Node options reject before launching any child', async (t) => {
  for (const change of [
    (paths) => { paths.dependencies.environment.RAYON_NUM_THREADS = '2'; },
    (paths) => { paths.dependencies.environment.NODE_OPTIONS = '--require unexpected.cjs'; },
  ]) {
    const paths = await setup(t, memoryFixture({ threadMode: 'inherited' }));
    change(paths);
    await assert.rejects(collectProtectedMemoryEvidence(paths.options, paths.dependencies), /environment|NODE_OPTIONS/);
    assert.equal(paths.calls.length, 0);
    await missing(join(paths.options.outputDirectory, 'collection.json'));
    await assert.rejects(readdir(paths.dependencies.hostLockDirectory), { code: 'ENOENT' });
  }
});

test('unstable and over-budget reviewed baselines reject before installing consumers', async (t) => {
  for (const configuration of [
    { baselinePeak: [80, 100, 120, 100, 100, 100, 100, 100, 100] },
    { baselineAfterGc: [100, 100, 100, 120, 120, 120, 140, 140, 140] },
    { baselinePeak: [100, 100, 1001, 100, 100, 100, 100, 100, 100] },
    { baselineAfterGc: [100, 100, 100, 100, 100, 100, 100, 100, 1001] },
  ]) {
    const paths = await setup(t, memoryFixture(configuration));
    await assert.rejects(collectProtectedMemoryEvidence(paths.options, paths.dependencies), /baseline.*MAD|baseline.*budget/);
    assert.equal(paths.calls.length, 0);
    await missing(join(paths.options.outputDirectory, 'collection.json'));
    await assert.rejects(readdir(paths.dependencies.hostLockDirectory), { code: 'ENOENT' });
  }
});

test('malformed first report fails inside the installed-consumer hook before a second producer', async (t) => {
  const paths = await setup(t);
  paths.control.beforeHook = async ({ output }) => writeFile(output, '{incomplete JSON');
  await expectFailed(paths, /JSON/);
  assert.equal(paths.calls.length, 1);
  assert.deepEqual(paths.events, ['start:0', 'cleaned:0', 'end:0']);
  await assert.rejects(readdir(paths.dependencies.hostLockDirectory), { code: 'ENOENT' });
});

test('missing and repeated installed-consumer hooks cannot seal even otherwise valid reports', async (t) => {
  for (const flag of ['skipHook', 'repeatHook']) {
    const paths = await setup(t);
    paths.control[flag] = true;
    await expectFailed(paths, /before.*cleanup|exactly once|inspect/i);
    assert.equal(paths.calls.length, 1);
  }
});

test('physical native, JavaScript, and provenance mutation is rejected before consumer cleanup', async (t) => {
  for (const artifact of ['nativeArtifact', 'javascript', 'releaseProvenance']) {
    const paths = await setup(t);
    paths.control.beforeHook = async ({ report }) => {
      const path = artifact === 'javascript' ? report.artifactProvenance.loadedJavaScriptArtifacts[0].path
        : report.artifactProvenance[artifact].path;
      const bytes = await readFile(path);
      bytes[0] ^= 1;
      await writeFile(path, bytes);
    };
    await expectFailed(paths, /artifact bytes|provenance bytes/);
    assert.equal(paths.calls.length, 1);
    assert.deepEqual(paths.events, ['start:0', 'cleaned:0', 'end:0']);
  }
});

test('installed native bytes must match the retained platform archive, not only the report', async (t) => {
  const paths = await setup(t);
  paths.archives.platformNativeArtifacts.set(target, { ...nativeDescriptor, sha256: 'f'.repeat(64) });
  await expectFailed(paths, /retained platform archive/);
  assert.equal(paths.calls.length, 1);
});

test('retained identity, manifest and target hook ownership cannot be replaced by report declarations', async (t) => {
  for (const mutate of [
    (hook) => { hook.buildIdentity = { ...hook.buildIdentity, sourceRevision: 'f'.repeat(40) }; },
    (hook) => { hook.manifestSha256 = 'f'.repeat(64); },
    (hook) => { hook.suite = 'comparison'; },
    (hook) => { hook.target = target === 'darwin-arm64' ? 'win32-x64-msvc' : 'darwin-arm64'; },
    (hook) => { hook.packageRoot = join(hook.packageRoot, 'another-consumer'); },
  ]) {
    const paths = await setup(t);
    paths.control.beforeHook = ({ hook }) => mutate(hook);
    await expectFailed(paths, /inspected|artifact path/);
    assert.equal(paths.calls.length, 1);
  }
});

test('self-consistent provenance JSON with a different subject is rejected after its exact hash is checked', async (t) => {
  const paths = await setup(t);
  paths.control.beforeHook = async ({ output, report }) => {
    const provenance = report.artifactProvenance.releaseProvenance;
    const release = await readJson(provenance.path);
    release.packageRoot = join(paths.root, 'another-consumer');
    const bytes = encodeMemory(release);
    await writeFile(provenance.path, bytes);
    provenance.sha256 = digest(bytes);
    await writeFile(output, encodeMemory(report));
  };
  await expectFailed(paths, /provenance declarations/);
  assert.equal(paths.calls.length, 1);
});

test('candidate stable closure identity is checked before subsequent memory processes', async (t) => {
  const paths = await setup(t);
  paths.record.buildIdentity.javascriptClosures.stable = {
    ...paths.record.buildIdentity.javascriptClosures.stable, totalSizeBytes: 1,
  };
  await writeFile(paths.options.candidateRecord, encodeMemory(paths.record));
  await expectFailed(paths, /stable closure against retained candidate identity/);
  assert.equal(paths.calls.length, 1);
});

test('a valid report with host or thread drift stops before the second producer', async (t) => {
  for (const mutate of [
    (report) => { report.environment.cpuModel = 'another host'; },
    (report) => { report.environment.threadEnvironment.RAYON_NUM_THREADS = '8'; report.environment.policy.threadEnvironment.RAYON_NUM_THREADS = '8'; },
  ]) {
    const paths = await setup(t);
    paths.control.beforeHook = async ({ output, report }) => { mutate(report); await writeFile(output, encodeMemory(report)); };
    await expectFailed(paths, /environment|policy|thread/);
    assert.equal(paths.calls.length, 1);
  }
});

test('report changes after installed-byte inspection are rejected even when JSON is still valid', async (t) => {
  const paths = await setup(t);
  paths.control.afterHook = async ({ output }) => writeFile(output, Buffer.concat([await readFile(output), Buffer.from(' ')]));
  await expectFailed(paths, /report bytes verified before installed consumer cleanup/);
  assert.equal(paths.calls.length, 1);
  assert.deepEqual(paths.events, ['start:0', 'inspected:0', 'cleaned:0', 'end:0']);
});

test('final receipts must preserve the exact inspected execution, package root and target', async (t) => {
  for (const mutate of [
    (receipt) => { receipt.producer.execution.pid += 1; },
    (receipt) => { receipt.producer.execution.status = 1; },
    (receipt) => { receipt.producer.args.push('--quick'); },
    (receipt) => { receipt.packageRoot = join(receipt.packageRoot, 'another'); },
    (receipt) => { receipt.target = target === 'darwin-arm64' ? 'win32-x64-msvc' : 'darwin-arm64'; },
  ]) {
    const paths = await setup(t);
    paths.control.mutateReceipt = mutate;
    await expectFailed(paths, /inspected/);
    assert.equal(paths.calls.length, 1);
  }
});

test('reusing a cleaned consumer path is not a fresh protected observation', async (t) => {
  const paths = await setup(t);
  paths.control.consumerIndex = 1;
  await expectFailed(paths, /fresh installed consumer/);
  assert.equal(paths.calls.length, 2);
});

test('candidate record and retained archive changes stop before another process', async (t) => {
  for (const mutate of [
    async (paths) => writeFile(paths.options.candidateRecord, encodeMemory({ ...paths.record, repository: 'changed/ndarx' })),
    async (paths) => writeFile(paths.retainedPath, 'modified archive authority'),
  ]) {
    const paths = await setup(t);
    paths.dependencies.afterObservation = async ({ index }) => { if (index === 0) await mutate(paths); };
    await expectFailed(paths, /bytes|record|archive/);
    assert.equal(paths.calls.length, 1);
  }
});

test('baseline, previous-report and receipt mutations cannot inherit a passing collection', async (t) => {
  for (const file of ['baseline', 'report', 'receipt']) {
    const paths = await setup(t);
    paths.dependencies.afterObservation = async ({ index, outputDirectory }) => {
      if (index !== 0) return;
      const path = file === 'baseline' ? join(dirname(paths.options.baselineEnvelope), 'reports', '1.json')
        : file === 'report' ? join(outputDirectory, 'candidate', 'reports', '1.json')
          : join(outputDirectory, 'processes', '1.json');
      await writeFile(path, Buffer.concat([await readFile(path), Buffer.from(' ')]));
    };
    await expectFailed(paths, /bytes|size|digest|validation/);
    assert.equal(paths.calls.length, 1);
  }
});

test('cancellation after inspection or after an observation releases the lock and never seals', async (t) => {
  for (const stage of ['afterHook', 'afterObservation']) {
    const paths = await setup(t);
    const controller = new AbortController();
    paths.dependencies.signal = controller.signal;
    if (stage === 'afterHook') paths.control.afterHook = () => controller.abort();
    else paths.dependencies.afterObservation = () => controller.abort();
    await expectFailed(paths, /abort|cancel/i);
    assert.equal(paths.calls.length, 1);
    await assert.rejects(readdir(paths.dependencies.hostLockDirectory), { code: 'ENOENT' });
  }
});

test('incomplete consumer cleanup preserves the host lock and a non-accepting failure record', async (t) => {
  const paths = await setup(t);
  paths.control.cleanupComplete = false;
  const marker = await expectFailed(paths, /incomplete consumer cleanup/);
  assert.equal(marker.measurementLockPreserved, true);
  assert.equal(paths.calls.length, 1);
  assert.ok((await readdir(paths.dependencies.hostLockDirectory)).includes('owner.json'));
  assert.ok((await readdir(join(paths.root, 'consumer-1', 'node_modules', 'ndarx'))).includes('package.json'));
});

test('stable absolute-budget outliers produce a complete regression despite unchanged median RSS', async (t) => {
  const paths = await setup(t, memoryFixture({ candidatePeak: [100, 100, 1001, 100, 100, 100, 100, 100, 100] }));
  const { verdict, receipt } = await collectProtectedMemoryEvidence(paths.options, paths.dependencies);
  assert.equal(paths.calls.length, 9);
  assert.equal(verdict.status, 'regression');
  assert.equal(verdict.exitCode, 1);
  const peak = verdict.rows.find((row) => row.metric === 'peak');
  assert.equal(peak.candidate.medianBytes, 100);
  assert.equal(peak.candidate.stable, true);
  assert.equal(peak.candidateBudgetExceeded, true);
  assert.deepEqual(peak.candidateObservationAbove110Percent, [3]);
  assert.equal(receipt.verdict.exitCode, 1);
  assert.equal(receipt.acceptanceEstablished, false);
});

test('complete verdict respects the exact 110 percent boundary and one-byte regression', async (t) => {
  for (const candidatePeak of [110, 111]) {
    const paths = await setup(t, memoryFixture({ candidatePeak }));
    const { verdict } = await collectProtectedMemoryEvidence(paths.options, paths.dependencies);
    assert.equal(paths.calls.length, 9);
    assert.equal(verdict.status, candidatePeak === 110 ? 'pass' : 'regression');
    assert.equal(verdict.exitCode, candidatePeak === 110 ? 0 : 1);
    assert.equal(verdict.acceptanceEstablished, false);
  }
});

test('candidate instability retains the full invalid verdict without a completed collection receipt', async (t) => {
  const paths = await setup(t, memoryFixture({ candidatePeak: [80, 100, 120, 100, 100, 100, 100, 100, 100] }));
  await expectFailed(paths, /collection is invalid.*MAD/);
  assert.equal(paths.calls.length, 9);
  const verdict = await readJson(join(paths.options.outputDirectory, 'verdict.json'));
  assert.equal(verdict.status, 'invalid');
  assert.equal(verdict.exitCode, 2);
  assert.equal(verdict.rows.length, 2);
  assert.equal(verdict.acceptanceEstablished, false);
});
