/**
 * Real archive validation, offline npm installation, retained child execution,
 * and collector integration. Positive measurement rows/native bytes are fixtures;
 * the real producer is exercised only as a tiny diagnostic that MUST be rejected.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { verifyCandidateRecord } from './candidate-record.mjs';
import { collectProtectedNativeEvidence } from './collect-protected-native-evidence.mjs';
import { validateComparisonEvidenceReport } from '../benchmarks/comparison-schema.mjs';
import { readProtectedEvidence } from '../benchmarks/evaluate-protected-evidence.mjs';
import { protectedComparisonConditions, protectedEvidenceDigest } from '../benchmarks/protected-baseline-schema.mjs';
import { encode, fixture, put } from '../tests/support/protected-evidence-fixture.mjs';
import {
  normalizeFixtureEnvironment, SYNTHETIC_EVIDENCE_LABEL,
} from '../tests/support/retained-collector-producer-fixture.mjs';
import {
  cleanupRetainedCollectorFixture as cleanupFixture, setupRetainedCollectorIntegration,
} from '../tests/support/retained-collector-integration-fixture.mjs';

const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const helperUrl = new URL('../tests/support/retained-collector-producer-fixture.mjs', import.meta.url).href;
const producerUrl = new URL('../benchmarks/comparison-report.mjs', import.meta.url).href;
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function writeBaselineFixture(root, baseline) {
  const time = Date.now() - 600_000;
  for (const [index, observation] of baseline.envelope.observations.entries()) {
    const report = normalizeFixtureEnvironment(JSON.parse(baseline.files.get(observation.report.file)));
    observation.startedAt = new Date(time + index * 60_000).toISOString();
    report.generatedAt = new Date(time + index * 60_000 + 10_000).toISOString();
    observation.completedAt = new Date(time + index * 60_000 + 50_000).toISOString();
    observation.report = put(baseline, observation.report.file, encode(report));
  }
  const conditions = protectedComparisonConditions(JSON.parse(baseline.files.get(baseline.envelope.observations[0].report.file)));
  const host = JSON.parse(baseline.files.get(baseline.envelope.hostProfile.file));
  Object.assign(host, { environment: conditions.environment, numpy: conditions.numpy, reviewedAt: new Date(time - 60_000).toISOString() });
  baseline.envelope.hostProfile = put(baseline, baseline.envelope.hostProfile.file, encode(host));
  const review = JSON.parse(baseline.files.get(baseline.envelope.baselineReview.file));
  Object.assign(review, { reviewedAt: new Date(time + 240_000).toISOString(), evidenceSha256: protectedEvidenceDigest(baseline.envelope) });
  baseline.envelope.baselineReview = put(baseline, baseline.envelope.baselineReview.file, encode(review));
  const directory = join(root, 'baseline');
  for (const [file, bytes] of baseline.files) {
    await mkdir(dirname(join(directory, file)), { recursive: true });
    await writeFile(join(directory, file), bytes);
  }
  const path = join(directory, 'envelope.json');
  await writeFile(path, encode(baseline.envelope));
  return path;
}

async function setup(t, { realDiagnostic = false } = {}) {
  const paths = await setupRetainedCollectorIntegration(t);
  const { root } = paths;
  const pair = fixture();
  const baselineEnvelope = await writeBaselineFixture(root, pair.baseline);
  const templatePath = join(root, 'synthetic-comparison-template.json');
  await writeFile(templatePath, pair.candidate.files.get('reports/1.json'));
  await mkdir(join(root, 'benchmarks'));
  await writeFile(join(root, 'benchmarks', 'comparison-cases.json'), pair.baseline.files.get(pair.baseline.envelope.caseManifest.file));
  const producerPath = join(root, 'benchmarks', 'comparison-report.mjs');
  const producer = realDiagnostic
    ? `// TEST ONLY: bounded diagnostic from the real producer; collector must reject it.\nprocess.argv.push('--skip-python', '--quick', '--case', 'add/float64/allocate/1K', '--rounds', '6', '--target-ms', '0.1', '--warmup', '0');\nawait import(${JSON.stringify(producerUrl)});\n`
    : `// TEST ONLY: synthetic measurements, real installed-package facts.\nimport { runRetainedCollectorFixtureProducer } from ${JSON.stringify(helperUrl)};\nrunRetainedCollectorFixtureProducer(${JSON.stringify(templatePath)});\n`;
  await writeFile(producerPath, producer);
  paths.options.baselineEnvelope = baselineEnvelope;
  return { ...paths, producerPath };
}

test('fixture cleanup preserves a dangling replacement lock and removes only unlocked fixtures', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-retained-cleanup-test-')));
  const lock = join(root, 'measurement.lock');
  const target = join(root, 'lock-target');
  const diagnostics = [];
  const context = { diagnostic: (message) => diagnostics.push(message) };
  try {
    await mkdir(target);
    await symlink(target, lock, process.platform === 'win32' ? 'junction' : 'dir');
    await rm(target, { recursive: true });
    assert.equal(existsSync(lock), false, 'the regression fixture must be a dangling lock');
    await cleanupFixture(context, root);
    assert.equal((await lstat(lock)).isSymbolicLink(), true);
    assert.equal(diagnostics.length, 1);
    assert.match(diagnostics[0], /measurement lock remains/);
    await unlink(lock);
    await cleanupFixture(context, root);
    assert.equal(existsSync(root), false);
  } finally {
    // This test owns only a synthetic lock; no retained child is launched here.
    await rm(root, { recursive: true, force: true });
  }
});

test('real archives, candidate verification, offline npm, child receipts and collector compose successfully', { timeout: 90_000 }, async (t) => {
  const paths = await setup(t);
  const run = paths.dependencies.runRetained;
  const inspected = [];
  paths.dependencies.runRetained = (input, context) => run(input, { ...context, afterProducer: async (hook) => {
    const report = await json(input.passthrough[3]);
    assert.equal(existsSync(hook.packageRoot), true, 'the actual owned consumer must still exist at inspection');
    const bytes = await readFile(report.source.nativeArtifact.path);
    assert.deepEqual({ sha256: digest(bytes), sizeBytes: bytes.length }, hook.archives.platformNativeArtifacts.get(hook.target));
    await context.afterProducer(hook);
    inspected.push(hook.packageRoot);
  } });
  const { receipt, verdict, envelopePath } = await collectProtectedNativeEvidence(paths.options, paths.dependencies);
  assert.equal(verdict.exitCode, 0);
  assert.equal(receipt.acceptanceEstablished, false);
  assert.deepEqual(receipt.authority, { workflowAuthenticated: false, baselineReviewAuthorized: false, physicalHostControlEstablished: false });
  assert.equal(paths.runs.length, 3);
  assert.equal(inspected.length, 3);
  const installers = paths.commands.filter((command) => command.args[1] === 'install');
  const producers = paths.commands.filter((command) => command.args[0] === '--expose-gc');
  assert.equal(installers.length, 3);
  assert.equal(producers.length, 3);
  for (const installer of installers) {
    assert.ok(installer.args.includes('--ignore-scripts'));
    assert.ok(installer.args.includes('--omit=optional'));
    assert.deepEqual(installer.args.slice(-2), [paths.archives.rootTarball, paths.archives.platformTarballs.get(paths.archives.target)]);
  }
  const candidate = await readProtectedEvidence(envelopePath);
  assert.equal(candidate.envelope.build.nativeArtifactSha256, paths.archives.nativeArtifact.sha256);
  assert.equal(candidate.envelope.build.javascriptClosureSha256, paths.archives.buildIdentity.javascriptClosures.comparison.sha256);
  assert.equal(candidate.envelope.build.releaseManifestSha256, paths.archives.manifestSha256);
  for (const [index, observation] of candidate.envelope.observations.entries()) {
    const report = JSON.parse(candidate.files.get(observation.report.file));
    assert.equal(report.testFixture, SYNTHETIC_EVIDENCE_LABEL);
    assert.equal(report.source.runtimeIdentity.syntheticNonExecutableArtifact, true);
    assert.match(receipt.observations[index].producer.stdout, /TEST ONLY/);
    assert.equal(receipt.observations[index].consumerCleanupComplete, true);
    assert.equal(existsSync(receipt.observations[index].packageRoot), false, 'real disposable consumer must be removed');
  }
  await verifyCandidateRecord({ record: paths.record, root: paths.root, releaseDirectory: paths.options.releaseDirectory,
    observationsDirectory: paths.options.observationsDirectory });
});

test('installed artifact corruption and coherent native claims stop before the next real installation', { timeout: 90_000 }, async (t) => {
  for (const variant of ['native', 'native-and-claim', 'javascript', 'provenance', 'post-inspection-report']) {
    const paths = await setup(t);
    const run = paths.dependencies.runRetained;
    let installedRoot;
    paths.dependencies.runRetained = (input, context) => run(input, { ...context, afterProducer: async (hook) => {
      installedRoot = hook.packageRoot;
      const output = input.passthrough[3];
      const report = await json(output);
      if (variant === 'post-inspection-report') {
        await context.afterProducer(hook);
        await appendFile(output, '\n');
        return;
      }
      const artifact = variant === 'javascript' ? report.source.loadedJavaScriptArtifacts[0]
        : variant === 'provenance' ? report.source.releaseProvenance : report.source.nativeArtifact;
      const bytes = await readFile(artifact.path);
      bytes[0] ^= 1;
      await writeFile(artifact.path, bytes);
      if (variant === 'native-and-claim') {
        artifact.sha256 = digest(bytes);
        await writeFile(output, encode(report));
      }
      await context.afterProducer(hook);
    } });
    const rejection = variant === 'native-and-claim' ? /retained platform archive/
      : variant === 'post-inspection-report' ? /report bytes verified before installed consumer cleanup/
        : /inspected (native artifact|JavaScript artifact|release provenance) bytes/;
    await assert.rejects(collectProtectedNativeEvidence(paths.options, paths.dependencies), rejection);
    assert.equal(paths.runs.length, 1, variant);
    assert.equal(paths.commands.filter((command) => command.args[1] === 'install').length, 1);
    assert.equal(existsSync(installedRoot), false, 'owned consumer must be removed after a failed inspection');
    assert.equal(existsSync(join(paths.options.outputDirectory, 'collection.json')), false);
    assert.equal(existsSync(paths.dependencies.hostLockDirectory), false);
    assert.equal((await json(join(paths.options.outputDirectory, 'collection.failed.json'))).acceptanceEstablished, false);
  }
});

test('real installed-package producer diagnostic reaches schema validation and is rejected for its profile', { timeout: 45_000 }, async (t) => {
  const paths = await setup(t, { realDiagnostic: true });
  await assert.rejects(collectProtectedNativeEvidence(paths.options, paths.dependencies), /full canonical NumPy comparison profile/);
  assert.equal(paths.runs.length, 1);
  const report = await json(join(paths.options.outputDirectory, 'candidate', 'reports', '1.json'));
  assert.deepEqual(validateComparisonEvidenceReport(report, { requireCurrentLifecycle: true }), []);
  assert.equal(report.source.sourceArtifactMatch, 'established', 'rejection must not conceal a broken installed archive or closure');
  assert.equal(report.source.packageMode, 'retained-package');
  assert.equal(report.source.releaseProvenance.manifestSha256, paths.archives.manifestSha256);
  assert.equal(report.source.nativeArtifact.sha256, paths.archives.nativeArtifact.sha256);
  assert.equal(report.source.loadedJavaScriptClosure.sha256, paths.archives.buildIdentity.javascriptClosures.comparison.sha256);
  assert.deepEqual(report.claimEligibility.reasons.slice().sort(), ['case-subset', 'numpy-skipped', 'quick-smoke-policy']);
  assert.equal(existsSync(join(paths.options.outputDirectory, 'collection.json')), false);
  assert.equal(existsSync(dirname(dirname(report.source.stableEntry))), false, 'real retained consumer must be removed after diagnostic production');
  assert.equal((await json(join(paths.options.outputDirectory, 'collection.failed.json'))).acceptanceEstablished, false);
});

test('real archive corruption is rejected before any installer process', { timeout: 30_000 }, async (t) => {
  const paths = await setup(t);
  await appendFile(paths.archives.rootTarball, 'changed archive bytes');
  await assert.rejects(collectProtectedNativeEvidence(paths.options, paths.dependencies), /checksum mismatch/);
  assert.equal(paths.commands.length, 0);
  assert.equal(paths.runs.length, 0);
  assert.equal(existsSync(paths.options.outputDirectory), false);
});

test('archive and alpha-report changes after the first real child prevent the second installation', { timeout: 60_000 }, async (t) => {
  for (const target of ['archive', 'alpha-report', 'alpha-report-size']) {
    const paths = await setup(t);
    paths.dependencies.afterObservation = async ({ index }) => {
      if (index !== 0) return;
      const path = target === 'archive' ? paths.archives.platformTarballs.get(paths.archives.target)
        : join(paths.options.observationsDirectory, 'comparison.fixed-1.json');
      if (target === 'alpha-report') {
        const bytes = await readFile(path);
        bytes[0] ^= 1;
        await writeFile(path, bytes);
      } else await appendFile(path, '\n');
    };
    const rejection = target === 'archive' ? /checksum mismatch/
      : target === 'alpha-report' ? /bytes do not match/ : /evidence byte size mismatch/;
    await assert.rejects(collectProtectedNativeEvidence(paths.options, paths.dependencies), rejection);
    assert.equal(paths.runs.length, 1);
    assert.equal(paths.commands.filter((command) => command.args[1] === 'install').length, 1);
    assert.equal(existsSync(join(paths.options.outputDirectory, 'collection.json')), false);
    assert.equal((await json(join(paths.options.outputDirectory, 'collection.failed.json'))).acceptanceEstablished, false);
  }
});
