/**
 * TEST ONLY: real archive validation, offline npm, nine owned reporting children,
 * installed-byte binding and cleanup. Every RSS value/native artifact is synthetic;
 * this suite performs no memory/performance measurement or accepted evidence collection.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { collectProtectedMemoryEvidence } from './collect-protected-memory-evidence.mjs';
import { verifyCandidateRecord } from './candidate-record.mjs';
import { nativeBinaryName, platformPackageName } from './package-contract.mjs';
import { readProtectedEvidence } from '../benchmarks/evaluate-protected-evidence.mjs';
import { protectedEvidenceDigest } from '../benchmarks/protected-evidence-common.mjs';
import { protectedMemoryBuild, protectedMemoryConditions } from '../benchmarks/protected-memory-schema.mjs';
import { memoryFixture, encodeMemory, putMemoryFile } from '../tests/support/protected-memory-fixture.mjs';
import { setupRetainedCollectorIntegration } from '../tests/support/retained-collector-integration-fixture.mjs';
import { normalizeMemoryFixtureEnvironment } from '../tests/support/retained-memory-producer-fixture.mjs';
import { SYNTHETIC_EVIDENCE_LABEL } from '../tests/support/retained-collector-producer-fixture.mjs';

const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const helperUrl = new URL('../tests/support/retained-memory-producer-fixture.mjs', import.meta.url).href;

async function writeBaselineFixture(root, baseline, target) {
  const time = Date.now() - 20 * 60_000;
  for (const [index, observation] of baseline.envelope.observations.entries()) {
    const report = normalizeMemoryFixtureEnvironment(JSON.parse(baseline.files.get(observation.report.file)));
    const provenance = report.artifactProvenance;
    provenance.packageRoot = join(root, 'synthetic-baseline-consumers', String(index), 'node_modules', 'ndarx');
    for (const artifact of provenance.loadedJavaScriptArtifacts) {
      artifact.path = join(provenance.packageRoot, 'dist', ...artifact.relativePath.split('/'));
    }
    provenance.loadedJavaScriptArtifacts.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
    provenance.nativeArtifact.path = join(provenance.packageRoot, nativeBinaryName(target));
    provenance.loadedNativeArtifacts = [provenance.nativeArtifact.path];
    provenance.releaseProvenance.path = join(provenance.packageRoot, 'benchmark-release-provenance.json');
    const platform = provenance.releaseProvenance.archives[1];
    platform.name = platformPackageName('ndarx', target);
    platform.file = `${platform.name}-${report.packageVersion}.tgz`;
    observation.startedAt = new Date(time + index * 60_000).toISOString();
    report.generatedAt = new Date(time + index * 60_000 + 10_000).toISOString();
    observation.completedAt = new Date(time + index * 60_000 + 50_000).toISOString();
    observation.report = putMemoryFile(baseline, observation.report.file, encodeMemory(report));
  }
  const first = JSON.parse(baseline.files.get(baseline.envelope.observations[0].report.file));
  baseline.envelope.build = protectedMemoryBuild(first);
  const host = JSON.parse(baseline.files.get(baseline.envelope.hostProfile.file));
  Object.assign(host, { environment: protectedMemoryConditions(first, '1').environment,
    reviewedAt: new Date(time - 60_000).toISOString() });
  baseline.envelope.hostProfile = putMemoryFile(baseline, baseline.envelope.hostProfile.file, encodeMemory(host));
  const review = JSON.parse(baseline.files.get(baseline.envelope.baselineReview.file));
  Object.assign(review, { reviewedAt: new Date(time + 9 * 60_000).toISOString(),
    evidenceSha256: protectedEvidenceDigest(baseline.envelope) });
  baseline.envelope.baselineReview = putMemoryFile(baseline, baseline.envelope.baselineReview.file, encodeMemory(review));
  const directory = join(root, 'memory-baseline');
  for (const [file, bytes] of baseline.files) {
    await mkdir(dirname(join(directory, file)), { recursive: true });
    await writeFile(join(directory, file), bytes);
  }
  const path = join(directory, 'envelope.json');
  await writeFile(path, encodeMemory(baseline.envelope));
  return path;
}

async function setup(t) {
  const paths = await setupRetainedCollectorIntegration(t);
  const pair = memoryFixture();
  paths.options.baselineEnvelope = await writeBaselineFixture(paths.root, pair.baseline, paths.archives.target);
  const templatePath = join(paths.root, 'synthetic-memory-template.json');
  await writeFile(templatePath, pair.candidate.files.get('reports/1.json'));
  await mkdir(join(paths.root, 'benchmarks'));
  await writeFile(join(paths.root, 'benchmarks', 'memory-check.mjs'),
    `// TEST ONLY: synthetic RSS, real installed-package facts; no memory measurement.\nimport { runRetainedMemoryFixtureProducer } from ${JSON.stringify(helperUrl)};\nawait runRetainedMemoryFixtureProducer(${JSON.stringify(templatePath)});\n`);
  return paths;
}

test('nine sequential real retained children bind synthetic memory reports to installed bytes before cleanup', { timeout: 120_000 }, async (t) => {
  const paths = await setup(t);
  const runRetained = paths.dependencies.runRetained;
  const inspected = [];
  let active = false;
  paths.dependencies.runRetained = async (options, context) => {
    assert.equal(active, false, 'installations/producers must not overlap');
    active = true;
    assert.equal(typeof context.afterProducer, 'function', 'memory collection must bind before cleanup');
    const receipt = await runRetained(options, { ...context,
      afterProducer: async (producer) => {
        const reportPath = options.passthrough[1];
        const bytes = await readFile(reportPath);
        const report = JSON.parse(bytes);
        const provenance = report.artifactProvenance;
        assert.equal(existsSync(producer.packageRoot), true);
        assert.equal(producer.suite, 'memory');
        assert.equal(producer.manifestSha256, paths.archives.manifestSha256);
        assert.deepEqual(producer.buildIdentity, paths.archives.buildIdentity);
        for (const descriptor of [provenance.nativeArtifact, ...provenance.loadedJavaScriptArtifacts]) {
          const installed = await readFile(descriptor.path);
          assert.equal(digest(installed), descriptor.sha256);
          assert.equal(installed.length, descriptor.sizeBytes);
        }
        const release = await readFile(provenance.releaseProvenance.path);
        assert.equal(digest(release), provenance.releaseProvenance.sha256);
        await context.afterProducer(producer);
        inspected.push({
          bytes,
          packageRoot: producer.packageRoot,
          execution: producer.producer.result.execution,
        });
      },
    });
    assert.equal(existsSync(receipt.packageRoot), false);
    active = false;
    return receipt;
  };
  const { receipt, verdict, envelopePath } = await collectProtectedMemoryEvidence(paths.options, paths.dependencies);
  assert.equal(verdict.exitCode, 0);
  assert.equal(receipt.acceptanceEstablished, false);
  assert.deepEqual(receipt.authority, { workflowAuthenticated: false, baselineReviewAuthorized: false, physicalHostControlEstablished: false });
  assert.equal(paths.runs.length, 9);
  assert.equal(inspected.length, 9);
  assert.equal(new Set(inspected.map(({ packageRoot }) => packageRoot)).size, 9);
  // Windows may legally reuse a PID after a sequential child exits. The
  // retained package roots prove distinct children; keep the receipt check
  // about the actual child lifetime rather than an OS allocator detail.
  for (const { execution } of inspected) {
    assert.ok(Number.isSafeInteger(execution?.pid) && execution.pid > 0);
    assert.equal(execution.status, 0);
    assert.equal(execution.signal, null);
    assert.ok(Date.parse(execution.completedAt) >= Date.parse(execution.startedAt));
  }
  assert.equal(paths.commands.length, 18);
  for (let index = 0; index < 9; index += 1) {
    const installer = paths.commands[index * 2];
    const producer = paths.commands[index * 2 + 1];
    assert.equal(installer.args[1], 'install');
    assert.ok(installer.args.includes('--ignore-scripts'));
    assert.ok(installer.args.includes('--omit=optional'));
    assert.deepEqual(installer.args.slice(-2), [paths.archives.rootTarball, paths.archives.platformTarballs.get(paths.archives.target)]);
    assert.equal(producer.args[0], '--expose-gc');
    assert.equal(producer.args[1], join(paths.root, 'benchmarks', 'memory-check.mjs'));
  }
  const candidate = await readProtectedEvidence(envelopePath);
  assert.equal(candidate.envelope.observations.length, 9);
  assert.equal(candidate.envelope.build.nativeArtifactSha256, paths.archives.nativeArtifact.sha256);
  assert.equal(candidate.envelope.build.javascriptClosureSha256, paths.archives.buildIdentity.javascriptClosures.stable.sha256);
  for (const [index, observation] of candidate.envelope.observations.entries()) {
    assert.deepEqual(candidate.files.get(observation.report.file), inspected[index].bytes);
    assert.equal(JSON.parse(inspected[index].bytes).testFixture, SYNTHETIC_EVIDENCE_LABEL);
    assert.equal(receipt.observations[index].consumerCleanupComplete, true);
    assert.match(receipt.observations[index].producer.stdout, /TEST ONLY/);
    if (index > 0) assert.ok(Date.parse(receipt.observations[index].producer.execution.startedAt)
      > Date.parse(receipt.observations[index - 1].producer.execution.completedAt));
  }
  assert.equal(existsSync(paths.dependencies.hostLockDirectory), false);
  await verifyCandidateRecord({ record: paths.record, root: paths.root, releaseDirectory: paths.options.releaseDirectory,
    observationsDirectory: paths.options.observationsDirectory });
});

test('memory collection rejects corrupted real archives before npm or producer launch', { timeout: 30_000 }, async (t) => {
  const paths = await setup(t);
  await appendFile(paths.archives.rootTarball, 'changed archive bytes');
  await assert.rejects(collectProtectedMemoryEvidence(paths.options, paths.dependencies), /checksum mismatch/);
  assert.equal(paths.commands.length, 0);
  assert.equal(paths.runs.length, 0);
  assert.equal(existsSync(paths.options.outputDirectory), false);
});

test('installed artifact or original report mutation blocks the next real memory child', { timeout: 120_000 }, async (t) => {
  for (const mutation of [
    'native-bytes', 'native-bytes-and-report', 'javascript-bytes', 'release-provenance',
    'report-after-hook', 'archive-after-observation',
  ]) {
    const paths = await setup(t);
    const runRetained = paths.dependencies.runRetained;
    let packageRoot;
    paths.dependencies.runRetained = (options, context) => runRetained(options, { ...context,
      afterProducer: async (producer) => {
        packageRoot = producer.packageRoot;
        const reportPath = options.passthrough[1];
        const report = await json(reportPath);
        const provenance = report.artifactProvenance;
        if (mutation.startsWith('native-bytes')) {
          await appendFile(provenance.nativeArtifact.path, '\n');
          if (mutation === 'native-bytes-and-report') {
            const forged = await readFile(provenance.nativeArtifact.path);
            Object.assign(provenance.nativeArtifact, { sha256: digest(forged), sizeBytes: forged.length });
            await writeFile(reportPath, encodeMemory(report));
          }
        }
        if (mutation === 'javascript-bytes') await appendFile(provenance.loadedJavaScriptArtifacts[0].path, '\n');
        if (mutation === 'release-provenance') await appendFile(provenance.releaseProvenance.path, '\n');
        await context.afterProducer(producer);
        if (mutation === 'report-after-hook') await appendFile(reportPath, '\n');
      },
    });
    if (mutation === 'archive-after-observation') paths.dependencies.afterObservation = async ({ index }) => {
      if (index === 0) await appendFile(paths.archives.platformTarballs.get(paths.archives.target), '\n');
    };
    const rejection = {
      'native-bytes': /inspected native artifact bytes/,
      'native-bytes-and-report': /installed native bytes against retained platform archive/,
      'javascript-bytes': /evidence byte size mismatch/,
      'release-provenance': /inspected release provenance bytes/,
      'report-after-hook': /report bytes verified before installed consumer cleanup/,
      'archive-after-observation': /checksum mismatch/,
    }[mutation];
    await assert.rejects(collectProtectedMemoryEvidence(paths.options, paths.dependencies), rejection);
    assert.equal(paths.runs.length, 1, mutation);
    assert.equal(paths.commands.length, 2, mutation);
    assert.equal(existsSync(packageRoot), false, 'failed binding must still clean the retained consumer');
    assert.equal(existsSync(join(paths.options.outputDirectory, 'collection.json')), false);
    assert.equal((await json(join(paths.options.outputDirectory, 'collection.failed.json'))).acceptanceEstablished, false);
    assert.equal(existsSync(paths.dependencies.hostLockDirectory), false);
  }
});
