/** Real offline installation/ownership fixtures; all reports and native bytes are synthetic. */
import assert from 'node:assert/strict';
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCandidateRecord, CANDIDATE_REQUIRED_JOBS } from '../../scripts/candidate-record.mjs';
import { createCandidateObservationManifest, ALPHA_OBSERVATION_REPORTS } from '../../scripts/candidate-observations.mjs';
import { runRetainedBenchmark } from '../../scripts/benchmark-retained-package.mjs';
import { runBoundedCommand } from '../../scripts/run-bounded-command.mjs';
import { writeRetainedArchiveFixture } from './retained-archive-fixture.mjs';
import { writeCandidateObservationFixture, FIXTURE_TIME } from './candidate-observation-fixture.mjs';
import { encode } from './protected-evidence-fixture.mjs';
import { SYNTHETIC_EVIDENCE_LABEL } from './retained-collector-producer-fixture.mjs';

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

export async function cleanupRetainedCollectorFixture(t, root) {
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

export async function setupRetainedCollectorIntegration(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-retained-integration-')));
  t.after(() => cleanupRetainedCollectorFixture(t, root));
  const archives = await writeRetainedArchiveFixture({ root });
  const observationsDirectory = await writeAlphaFixture(archives);
  const record = await createCandidateRecord({ root, releaseDirectory: archives.releaseDirectory, observationsDirectory,
    repository: archives.repository, sourceRevision: archives.sourceRevision, runId: archives.runId, runAttempt: archives.runAttempt,
    jobs: CANDIDATE_REQUIRED_JOBS.map((name) => ({ name, conclusion: 'success',
      url: `https://github.com/${archives.repository}/actions/runs/${archives.runId}` })) });
  const recordPath = join(root, 'candidate-record.json');
  await writeFile(recordPath, encode(record));
  const userconfig = join(root, 'offline.npmrc');
  await writeFile(userconfig, 'offline=true\nregistry=http://127.0.0.1:9\naudit=false\nfund=false\n');
  const environment = { ...process.env };
  for (const key of Object.keys(environment)) if (/^(npm_config_|node_options$)/i.test(key)) delete environment[key];
  Object.assign(environment, { npm_config_offline: 'true', npm_config_registry: 'http://127.0.0.1:9',
    npm_config_cache: join(root, 'npm-cache'), npm_config_userconfig: userconfig });
  const options = { candidateRecord: recordPath, releaseDirectory: archives.releaseDirectory,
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
  return { root, archives, options, dependencies, commands, runs, record };
}
