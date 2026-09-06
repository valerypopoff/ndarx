/** Real offline installation/ownership fixtures; all reports and native bytes are synthetic. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCandidateRecord, CANDIDATE_REQUIRED_JOBS } from '../../scripts/candidate-record.mjs';
import { createCandidateObservationManifest, ALPHA_OBSERVATION_REPORTS } from '../../scripts/candidate-observations.mjs';
import { runRetainedBenchmark } from '../../scripts/benchmark-retained-package.mjs';
import { runBoundedCommand } from '../../scripts/run-bounded-command.mjs';
import { collectCompiledJavaScriptArtifacts } from '../../scripts/artifact-provenance.mjs';
import { nativeBinaryName, platformPackageName } from '../../scripts/package-contract.mjs';
import { wasmFlavorFiles } from '../../benchmarks/wasm-flavor-package.mjs';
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
  const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const archiveReferences = [archives.manifest.root, archives.manifest.platforms.find((entry) => entry.target === archives.target)]
    .map(({ name, file, sha256 }) => ({ name, file, sha256 }));
  const releasePath = join(archives.root, 'benchmark-release-provenance.json');
  const releaseBytes = encode({ schemaVersion: 1, packageRoot: archives.root, packageIdentity: archives.packageIdentity,
    manifestSha256: archives.manifestSha256, archives: archiveReferences });
  await writeFile(releasePath, releaseBytes);
  const releaseProvenance = { path: releasePath, sha256: digest(releaseBytes),
    manifestSha256: archives.manifestSha256, archives: archiveReferences };
  // Keep the alpha schema declarations bound to actual packaged fixture bytes.
  // These are still synthetic reports, never observed native/Wasm measurements.
  const nativePath = join(archives.root, nativeBinaryName(archives.target));
  const nativeBytes = await readFile(archives.nativeArtifact.path);
  await writeFile(nativePath, nativeBytes);
  const nativeArtifact = { path: nativePath, sha256: digest(nativeBytes), sizeBytes: nativeBytes.length };
  const stableArtifacts = collectCompiledJavaScriptArtifacts(join(archives.root, 'dist'), { entries: ['index.js'] })
    .map(({ path, relativePath, sha256, sizeBytes }) => ({ path, relativePath, sha256, sizeBytes }));
  const wasmArtifacts = [];
  for (const relativePath of wasmFlavorFiles('scalar')) {
    const path = join(archives.root, relativePath);
    const bytes = await readFile(path);
    wasmArtifacts.push({ path, relativePath, sha256: digest(bytes), sizeBytes: bytes.length });
  }
  const host = { platform: process.platform, arch: process.arch, node: process.version };
  const workerHost = { ...host, v8: process.versions.v8, napi: process.versions.napi ?? 'unavailable' };
  const shiftWorkerTime = (value) => new Date(Date.parse(value) + Date.parse(alphaTime) - Date.parse(FIXTURE_TIME)).toISOString();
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
      report.artifactProvenance.packageRoot = archives.root;
      report.artifactProvenance.loadedJavaScriptClosure = archives.buildIdentity.javascriptClosures.stable;
    } else {
      Object.assign(report.environment, workerHost);
      Object.assign(report.artifactProvenance, { packageRoot: archives.root, nativeArtifact,
        loadedJavaScriptArtifacts: stableArtifacts, loadedJavaScriptClosure: archives.buildIdentity.javascriptClosures.stable,
        wasmArtifacts });
      for (const [index, sample] of report.samples.entries()) for (const tier of ['native', 'wasm']) {
        const run = sample[tier];
        Object.assign(run.artifactProvenance, { packageRoot: archives.root,
          loadedJavaScriptArtifacts: stableArtifacts, loadedJavaScriptClosure: archives.buildIdentity.javascriptClosures.stable,
          nativeArtifact: tier === 'native' ? nativeArtifact : null,
          loadedNativeArtifacts: tier === 'native' ? [nativePath] : [], loadedWasmArtifacts: tier === 'wasm' ? wasmArtifacts : [] });
        Object.assign(run.environment, workerHost);
        run.runtime.platform = { target: archives.target, package: tier === 'native' ? platformPackageName('ndarx', archives.target) : null,
          os: host.platform, arch: host.arch };
        run.runtime.runtime = { engine: 'node', node: host.node, v8: workerHost.v8,
          napi: process.versions.napi ?? null, modules: process.versions.modules ?? null };
        const original = alpha.reports[id].samples[index][tier];
        run.timestamp = shiftWorkerTime(original.timestamp);
        run.execution.startedAt = shiftWorkerTime(original.execution.startedAt);
        run.execution.completedAt = shiftWorkerTime(original.execution.completedAt);
      }
      report.runtime = { native: report.samples[0].native.runtime, wasm: report.samples[0].wasm.runtime };
      report.artifacts = [nativeArtifact, stableArtifacts.find((artifact) => artifact.relativePath === 'index.js'), ...wasmArtifacts]
        .map((artifact) => ({ ...artifact, status: 'present' }));
    }
    // These are schema fixtures, not hosted observations. All archive references
    // nevertheless name the real bytes the production validators will reopen.
    if (report.source?.releaseProvenance) report.source.releaseProvenance = releaseProvenance;
    else report.artifactProvenance.releaseProvenance = releaseProvenance;
    report.testFixture = SYNTHETIC_EVIDENCE_LABEL;
    const bytes = encode(report);
    reports[id] = { bytes };
    await writeFile(join(directory, file), bytes);
  }
  const manifest = createCandidateObservationManifest({
    candidate: { repository: archives.repository, sourceRevision: archives.sourceRevision,
      package: archives.packageIdentity, workflow: { runId: archives.runId, runAttempt: archives.runAttempt },
      archiveManifestSha256: archives.manifestSha256 },
    host, reports,
    startedAt: new Date(Date.parse(alphaTime) - 97_000).toISOString(),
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

export async function setupRetainedCollectorIntegration(t, { wasmFlavors } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-retained-integration-')));
  t.after(() => cleanupRetainedCollectorFixture(t, root));
  const archives = await writeRetainedArchiveFixture({ root, ...(wasmFlavors ? { wasmFlavors } : {}) });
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
