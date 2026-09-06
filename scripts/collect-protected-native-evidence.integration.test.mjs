/**
 * Real archive validation, offline npm installation, retained child execution,
 * and collector integration. Positive measurement rows/native bytes are fixtures;
 * the real producer is exercised only as a tiny diagnostic that MUST be rejected.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { appendFile, lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createCandidateRecord, CANDIDATE_REQUIRED_JOBS, verifyCandidateRecord } from './candidate-record.mjs';
import { createCandidateObservationManifest, ALPHA_OBSERVATION_REPORTS } from './candidate-observations.mjs';
import { collectProtectedNativeEvidence } from './collect-protected-native-evidence.mjs';
import { runRetainedBenchmark } from './benchmark-retained-package.mjs';
import { runBoundedCommand } from './run-bounded-command.mjs';
import { validateComparisonEvidenceReport } from '../benchmarks/comparison-schema.mjs';
import { readProtectedEvidence } from '../benchmarks/evaluate-protected-evidence.mjs';
import { protectedComparisonConditions, protectedEvidenceDigest } from '../benchmarks/protected-baseline-schema.mjs';
import { writeRetainedArchiveFixture } from '../tests/support/retained-archive-fixture.mjs';
import { writeCandidateObservationFixture, FIXTURE_TIME } from '../tests/support/candidate-observation-fixture.mjs';
import { encode, fixture, put } from '../tests/support/protected-evidence-fixture.mjs';
import {
  normalizeFixtureEnvironment, SYNTHETIC_EVIDENCE_LABEL,
} from '../tests/support/retained-collector-producer-fixture.mjs';

const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const helperUrl = new URL('../tests/support/retained-collector-producer-fixture.mjs', import.meta.url).href;
const producerUrl = new URL('../benchmarks/comparison-report.mjs', import.meta.url).href;

async function writeAlphaFixture(archives) {
  const directory = join(archives.root, 'alpha-observations');
  await mkdir(directory);
  const alpha = await writeCandidateObservationFixture({ directory, releaseDirectory: archives.releaseDirectory,
    repository: archives.repository, packageIdentity: archives.packageIdentity, sourceRevision: archives.sourceRevision,
    runId: archives.runId, runAttempt: archives.runAttempt });
  const alphaTime = new Date(Date.now() - 20_000).toISOString();
  const reports = {};
  for (const { id, file } of ALPHA_OBSERVATION_REPORTS) {
    const report = JSON.parse(JSON.stringify(alpha.reports[id]).replaceAll(FIXTURE_TIME, alphaTime));
    if (id.startsWith('comparison-')) {
      report.source.loadedJavaScriptArtifacts = archives.comparisonArtifacts;
      report.source.loadedJavaScriptClosure = { root: join(archives.root, 'dist'), ...archives.buildIdentity.javascriptClosures.comparison };
      report.source.stableEntry = join(archives.root, 'dist', 'index.js');
      report.source.experimentalEntry = join(archives.root, 'dist', 'experimental.js');
      report.source.nativeArtifact = archives.nativeArtifact;
    } else if (id === 'memory-native') {
      report.artifactProvenance.loadedJavaScriptClosure = archives.buildIdentity.javascriptClosures.stable;
    } else {
      for (const sample of report.samples) for (const tier of ['native', 'wasm']) {
        sample[tier].artifactProvenance.loadedJavaScriptClosure = archives.buildIdentity.javascriptClosures.stable;
      }
    }
    // These are schema fixtures, not hosted observations. All archive references
    // nevertheless name the real bytes the production validators will reopen.
    const provenance = report.source?.releaseProvenance ?? report.artifactProvenance?.releaseProvenance;
    provenance.archives = [archives.manifest.root, archives.manifest.platforms.find((entry) => entry.target === archives.target)]
      .map(({ name, file: archiveFile, sha256 }) => ({ name, file: archiveFile, sha256 }));
    report.testFixture = SYNTHETIC_EVIDENCE_LABEL;
    const bytes = encode(report);
    reports[id] = { bytes };
    await writeFile(join(directory, file), bytes);
  }
  const manifest = createCandidateObservationManifest({
    candidate: { repository: archives.repository, sourceRevision: archives.sourceRevision,
      package: archives.packageIdentity, workflow: { runId: archives.runId, runAttempt: archives.runAttempt },
      archiveManifestSha256: archives.manifestSha256 },
    host: alpha.manifest.host, reports,
    startedAt: new Date(Date.parse(alphaTime) - 1000).toISOString(),
    completedAt: new Date(Date.parse(alphaTime) + 1000).toISOString(),
  });
  await writeFile(join(directory, 'manifest.json'), encode(manifest));
  return directory;
}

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

async function cleanupFixture(t, root) {
  try {
    // existsSync follows links and misses a dangling replacement lock. Preserve
    // every existing lock entry, and fail closed if it cannot be inspected.
    await lstat(join(root, 'measurement.lock'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      await rm(root, { recursive: true, force: true });
      return;
    }
    t.diagnostic(`Preserving integration fixture at ${root}: cannot inspect the measurement lock (${error.message}).`);
    return;
  }
  t.diagnostic(`Preserving integration fixture and cleanup evidence at ${root}: the measurement lock remains.`);
}

async function setup(t, { realDiagnostic = false } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-retained-integration-')));
  t.after(() => cleanupFixture(t, root));
  const archives = await writeRetainedArchiveFixture({ root });
  const observationsDirectory = await writeAlphaFixture(archives);
  const record = await createCandidateRecord({ root, releaseDirectory: archives.releaseDirectory, observationsDirectory,
    repository: archives.repository, sourceRevision: archives.sourceRevision, runId: archives.runId, runAttempt: archives.runAttempt,
    jobs: CANDIDATE_REQUIRED_JOBS.map((name) => ({ name, conclusion: 'success',
      url: `https://github.com/${archives.repository}/actions/runs/${archives.runId}` })) });
  const recordPath = join(root, 'candidate-record.json');
  await writeFile(recordPath, encode(record));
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
  const userconfig = join(root, 'offline.npmrc');
  await writeFile(userconfig, 'offline=true\nregistry=http://127.0.0.1:9\naudit=false\nfund=false\n');
  const environment = { ...process.env };
  for (const key of Object.keys(environment)) if (/^(npm_config_|node_options$)/i.test(key)) delete environment[key];
  Object.assign(environment, { npm_config_offline: 'true', npm_config_registry: 'http://127.0.0.1:9',
    npm_config_cache: join(root, 'npm-cache'), npm_config_userconfig: userconfig });
  const options = { baselineEnvelope, candidateRecord: recordPath, releaseDirectory: archives.releaseDirectory,
    observationsDirectory, outputDirectory: join(root, 'protected'), repository: record.repository,
    sourceRevision: record.sourceRevision, runId: record.workflow.runId, runAttempt: record.workflow.runAttempt,
    manifestSha256: record.manifest.sha256, observationsSha256: record.observations.manifest.sha256 };
  const commands = [];
  const runs = [];
  const dependencies = { root, environment, signal: t.signal, hostLockDirectory: join(root, 'measurement.lock'),
    // This explicit test-only seam permits a synthetic fixture checkout/source
    // identity. Actual candidate/archive/bundle/report/process validators remain enabled.
    verifyCheckout: async ({ sourceRevision }) => assert.equal(sourceRevision, record.sourceRevision),
    runRetained: async (input, context) => {
      runs.push(input);
      return runRetainedBenchmark(input, { ...context,
        commandRunner: async (command, args, processOptions) => {
          commands.push({ command, args: [...args], ...processOptions });
          assert.equal(processOptions.env.npm_config_offline, 'true');
          assert.equal(processOptions.env.npm_config_registry, 'http://127.0.0.1:9');
          return runBoundedCommand(command, args, processOptions);
        } });
    } };
  return { root, archives, options, dependencies, commands, runs, record, producerPath };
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
  const { receipt, verdict, envelopePath } = await collectProtectedNativeEvidence(paths.options, paths.dependencies);
  assert.equal(verdict.exitCode, 0);
  assert.equal(receipt.acceptanceEstablished, false);
  assert.deepEqual(receipt.authority, { workflowAuthenticated: false, baselineReviewAuthorized: false, physicalHostControlEstablished: false });
  assert.equal(paths.runs.length, 3);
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
