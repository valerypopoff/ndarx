/** Synthetic original-byte gate inputs; no measurements or archive authority. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { unlinkSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { requiredBackendsFixture } from './protected-required-backends-fixture.mjs';
import { fixtureBuildIdentity } from './candidate-observation-fixture.mjs';
import { PROTECTED_BASELINE_SET_SCOPE } from '../../scripts/protected-gate-inputs.mjs';
import { readProtectedEvidence } from '../../benchmarks/evaluate-protected-evidence.mjs';
import { hash } from '../../benchmarks/protected-evidence-common.mjs';
import { evidencePathState, sameEvidenceFile, sameEvidenceIdentity } from '../../scripts/evidence-file-identity.mjs';

export const gateBytes = (value) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
const descriptor = (file, bytes) => ({ file, sha256: hash(bytes), sizeBytes: bytes.length });
export const readGateJson = async (path) => JSON.parse(await readFile(path, 'utf8'));

async function writeBundle(root, input) {
  await mkdir(root, { recursive: true });
  for (const [file, bytes] of input.files) {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), bytes, { flag: 'wx' });
  }
  const path = join(root, 'envelope.json');
  await writeFile(path, gateBytes(input.envelope), { flag: 'wx' });
  return path;
}

export async function protectedGateFixture(t, { flavors = ['scalar'], timing, changeInput, changeBaselineSet } = {}) {
  const input = requiredBackendsFixture({ flavors, timing });
  changeInput?.(input);
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-protected-gate-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const baselineRoot = join(root, 'baselines');
  await mkdir(baselineRoot);
  const repository = 'fixture-owner/ndarx';
  const baselineSet = {
    schemaVersion: 1, scope: PROTECTED_BASELINE_SET_SCOPE, repository,
    backendPolicy: descriptor('required-backends.json', input.policyBytes), baselines: [],
  };
  await writeFile(join(baselineRoot, baselineSet.backendPolicy.file), input.policyBytes);
  const baselinePaths = [];
  for (const [index, entry] of input.entries.entries()) {
    const directory = `scope-${index + 1}`;
    const path = await writeBundle(join(baselineRoot, directory), entry.baseline);
    baselinePaths.push(path);
    baselineSet.baselines.push({ scope: entry.scope, ...(entry.flavor ? { flavor: entry.flavor } : {}),
      envelope: descriptor(`${directory}/envelope.json`, await readFile(path)) });
  }
  changeBaselineSet?.(baselineSet);
  const build = input.comparison.candidate.envelope.build;
  const record = {
    repository, sourceRevision: build.sourceRevision, package: build.packageIdentity,
    workflow: { runId: 123, runAttempt: 2 },
    manifest: { file: 'manifest.json', sha256: build.releaseManifestSha256 },
    observations: { manifest: { file: 'manifest.json', sha256: 'e'.repeat(64) } },
    buildIdentity: fixtureBuildIdentity(build.sourceRevision), archives: build.archives,
  };
  const comparisonReport = JSON.parse(input.comparison.candidate.files.get('reports/1.json'));
  const memoryReport = JSON.parse(input.memory.candidate.files.get('reports/1.json'));
  const { root: _consumer, ...comparisonClosure } = comparisonReport.source.loadedJavaScriptClosure;
  record.buildIdentity.javascriptClosures.comparison = comparisonClosure;
  record.buildIdentity.javascriptClosures.stable = memoryReport.artifactProvenance.loadedJavaScriptClosure;
  const options = {
    baselineSet: join(baselineRoot, 'baseline-set.json'), baselineSetSha256: '',
    candidateRecord: join(root, 'candidate-record.json'), releaseDirectory: join(root, 'release'),
    observationsDirectory: join(root, 'observations'), outputDirectory: join(root, 'attempt-one'),
    repository, sourceRevision: record.sourceRevision, runId: 123, runAttempt: 2,
    manifestSha256: record.manifest.sha256, observationsSha256: record.observations.manifest.sha256,
  };
  const saveBaselineSet = async () => {
    const bytes = gateBytes(baselineSet);
    await writeFile(options.baselineSet, bytes);
    options.baselineSetSha256 = hash(bytes);
  };
  await saveBaselineSet();
  await writeFile(options.candidateRecord, gateBytes(record));
  await mkdir(options.releaseDirectory);
  await mkdir(options.observationsDirectory);
  const retainedPath = join(options.releaseDirectory, 'retained-archive.fixture');
  const retainedBytes = Buffer.from('TEST ONLY: immutable archive verifier fixture\n');
  await writeFile(retainedPath, retainedBytes);
  const expected = Object.fromEntries(['repository', 'sourceRevision', 'runId', 'runAttempt', 'manifestSha256', 'observationsSha256']
    .map((key) => [key, options[key]]));
  const state = { calls: [], retractions: [], verifyCandidateCalls: 0, verifyCheckoutCalls: 0, activeCollections: 0 };
  const controls = {};
  let tick = Date.parse('2026-09-06T12:00:00.000Z');
  const dependencies = {
    root, hostLockDirectory: join(root, 'host.lock'), now: () => new Date(tick += 1000).toISOString(),
    environment: { RAYON_NUM_THREADS: '8', NDARX_FORCE_WASM: '1' },
    async verifyCheckout(actual) {
      state.verifyCheckoutCalls += 1;
      assert.equal(actual.root, root);
      assert.equal(actual.sourceRevision, record.sourceRevision);
      await controls.verifyCheckout?.(actual);
      return { root, sourceRevision: record.sourceRevision, worktreeDirty: false };
    },
    async verifyCandidate(actual) {
      state.verifyCandidateCalls += 1;
      assert.equal(actual.root, root);
      assert.equal(actual.releaseDirectory, options.releaseDirectory);
      assert.equal(actual.observationsDirectory, options.observationsDirectory);
      assert.deepEqual(actual.expected, expected);
      assert.deepEqual(actual.record, record);
      assert.deepEqual(await readFile(retainedPath), retainedBytes);
      await controls.verifyCandidate?.(actual);
      return { record, stagingDirectory: options.releaseDirectory,
        manifestSha256: options.manifestSha256, observationsSha256: options.observationsSha256 };
    },
    async collect(profile, actual, context) {
      assert.equal(++state.activeCollections, 1, 'required scopes must be sequential');
      try {
        const scopeStartedAt = context.now();
        assert.ok(context.signal instanceof AbortSignal);
        context.signal.throwIfAborted();
        assert.equal(context.root, root);
        const index = baselinePaths.indexOf(actual.baselineEnvelope);
        assert.ok(index >= 0, 'collector must receive an original baseline envelope');
        const entry = input.entries[index];
        const common = { ...options, baselineEnvelope: actual.baselineEnvelope, outputDirectory: actual.outputDirectory };
        delete common.baselineSet;
        delete common.baselineSetSha256;
        assert.deepEqual(actual, common, 'only exact collector arguments are forwarded');
        const call = { index, scope: entry.scope, flavor: entry.flavor, outputDirectory: actual.outputDirectory, profile, context };
        state.calls.push(call);
        await controls.beforeCollect?.(call);
        context.signal.throwIfAborted();
        await mkdir(actual.outputDirectory);
        const envelopePath = await writeBundle(join(actual.outputDirectory, 'candidate'), entry.candidate);
        const baseline = await readProtectedEvidence(actual.baselineEnvelope);
        const candidate = await readProtectedEvidence(envelopePath);
        const verdict = profile.evaluate(baseline, candidate);
        const processReports = [];
        const observations = [];
        await mkdir(join(actual.outputDirectory, 'processes'));
        for (const [observationIndex, observation] of candidate.envelope.observations.entries()) {
          const process = { observationId: observation.id, syntheticFixture: true, scope: entry.scope,
            producer: { execution: { id: randomUUID(), startedAt: observation.startedAt, completedAt: observation.completedAt },
              stdout: 'TEST ONLY: no process or timing was executed', stderr: '' } };
          const bytes = gateBytes(process);
          const file = `processes/${observationIndex + 1}.json`;
          await writeFile(join(actual.outputDirectory, file), bytes, { flag: 'wx' });
          processReports.push(descriptor(file, bytes));
          observations.push(process);
          await context.afterObservation?.({ index: observationIndex, outputDirectory: actual.outputDirectory });
        }
        const verdictBytes = gateBytes(verdict);
        await writeFile(join(actual.outputDirectory, 'verdict.json'), verdictBytes, { flag: 'wx' });
        const receipt = { schemaVersion: 1, suite: profile.suite, attemptId: randomUUID(),
          startedAt: scopeStartedAt, completedAt: context.now(), acceptanceEstablished: false,
          candidate: expected,
          candidateRecord: descriptor(relative(root, options.candidateRecord).replaceAll('\\', '/'), await readFile(options.candidateRecord)),
          runner: { root, sourceRevision: record.sourceRevision, worktreeDirty: false },
          documents: { baseline: baseline.document, candidate: candidate.document }, observations, processReports,
          verdict: { ...descriptor('verdict.json', verdictBytes), status: verdict.status, exitCode: verdict.exitCode },
          authority: { workflowAuthenticated: false, baselineReviewAuthorized: false, physicalHostControlEstablished: false } };
        const collectionBytes = gateBytes(receipt);
        await writeFile(join(actual.outputDirectory, 'collection.json'), collectionBytes, { flag: 'wx' });
        const directoryIdentity = evidencePathState(actual.outputDirectory);
        const summaries = ['collection.json', 'verdict.json'].map((name) => {
          const path = join(actual.outputDirectory, name);
          return { path, identity: evidencePathState(path) };
        });
        const result = { receipt, verdict, envelopePath,
          summaryDocuments: { collection: descriptor('collection.json', collectionBytes), verdict: descriptor('verdict.json', verdictBytes) },
          retractSummary() {
          state.retractions.push(index);
          if (!sameEvidenceIdentity(directoryIdentity, evidencePathState(actual.outputDirectory))) return;
          for (const { path, identity } of summaries) {
            try {
              if (sameEvidenceFile(identity, evidencePathState(path))) unlinkSync(path);
            } catch (error) {
              if (error.code !== 'ENOENT') throw error;
            }
          }
        } };
        await controls.afterCollect?.(call, result);
        return result;
      } finally {
        state.activeCollections -= 1;
      }
    },
  };
  return { root, input, baselineRoot, baselinePaths, baselineSet, saveBaselineSet,
    options, dependencies, controls, state, record, expected, retainedPath, retainedBytes };
}
