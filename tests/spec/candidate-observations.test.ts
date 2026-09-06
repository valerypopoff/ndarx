import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  buildPairwiseComparisons,
  validateComparisonEvidenceReport,
} from '../../benchmarks/comparison-schema.mjs';
import {
  collectCandidateObservations,
  parseCandidateObservationArgs,
} from '../../scripts/collect-candidate-observations.mjs';
import {
  ALPHA_OBSERVATION_REPORTS,
  validateCandidateObservationReport,
  verifyCandidateObservationBundle,
} from '../../scripts/candidate-observations.mjs';
import {
  FIXTURE_SOURCE_REVISION,
  FIXTURE_TIME,
  fixtureBuildIdentity,
  writeCandidateObservationFixture,
} from '../support/candidate-observation-fixture.mjs';

const temporaryRoots: string[] = [];
const repository = 'valerypopoff/ndarx';
const packageIdentity = { name: 'ndarx', version: '0.1.0-alpha.2' };

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

async function createCollectorFixture() {
  const root = await mkdtemp(join(tmpdir(), 'ndarx-candidate-observation-'));
  temporaryRoots.push(root);
  const releaseDirectory = join(root, 'release-packages');
  const seedDirectory = join(root, 'seed-observations');
  await mkdir(releaseDirectory);
  await mkdir(seedDirectory);
  await writeFile(join(releaseDirectory, 'manifest.json'), '{"schemaVersion":1}\n');
  await writeCandidateObservationFixture({
    directory: seedDirectory,
    releaseDirectory,
    repository,
    packageIdentity,
  });
  const reports = new Map(await Promise.all(ALPHA_OBSERVATION_REPORTS.map(async ({ id, file }) => [
    id,
    await readFile(join(seedDirectory, file)),
  ] as const)));
  const archives = {
    stagingDirectory: releaseDirectory,
    rootTarball: join(releaseDirectory, 'ndarx.tgz'),
    rootPackage: packageIdentity,
  };
  return { root, releaseDirectory, seedDirectory, reports, archives };
}

const observationContext = async (fixture: Awaited<ReturnType<typeof createCollectorFixture>>) => ({
  sourceRevision: FIXTURE_SOURCE_REVISION,
  packageIdentity,
  manifestSha256: createHash('sha256')
    .update(await readFile(join(fixture.releaseDirectory, 'manifest.json')))
    .digest('hex'),
  buildIdentity: fixtureBuildIdentity(),
});

describe('candidate observation collection', () => {
  it('seals exactly the fixed profile from fresh retained-package children', async () => {
    const fixture = await createCollectorFixture();
    const invoked: Array<{ suite: string; passthrough: string[]; environment: Record<string, string | undefined> }> = [];
    let archiveLoads = 0;
    const timestamps = ['2026-08-26T09:58:00.000Z', '2026-08-26T09:59:30.000Z'];
    const observation = await collectCandidateObservations({
      releaseDirectory: 'release-packages',
      outputDirectory: 'observations',
      repository,
      sourceRevision: FIXTURE_SOURCE_REVISION,
      runId: 1234,
      runAttempt: 2,
    }, {
      root: fixture.root,
      loadArchives: async () => {
        archiveLoads += 1;
        return fixture.archives;
      },
      readBuildIdentity: async () => fixtureBuildIdentity(),
      now: () => timestamps.shift() ?? '2026-08-26T09:59:30.000Z',
      environment: {
        NDARX_FORCE_WASM: '1',
        RAYON_NUM_THREADS: '7',
        OMP_NUM_THREADS: '6',
      },
      runRetained: async ({ suite, passthrough }, { environment }) => {
        invoked.push({ suite, passthrough, environment });
        const outputFlag = suite === 'comparison' ? '--output' : '--json';
        const output = passthrough[passthrough.indexOf(outputFlag) + 1];
        const id = suite === 'comparison'
          ? invoked.filter((entry) => entry.suite === 'comparison').length === 1
            ? 'comparison-fixed-1'
            : 'comparison-inherited'
          : suite === 'wasm' ? 'native-wasm-fixed-1' : 'memory-native';
        await writeFile(output, fixture.reports.get(id)!);
      },
    });

    expect(invoked.map(({ suite }) => suite)).toEqual(['comparison', 'comparison', 'wasm', 'memory']);
    expect(archiveLoads).toBe(2);
    expect(invoked.every(({ environment }) => environment.NDARX_FORCE_WASM === undefined)).toBe(true);
    for (const index of [0, 2, 3]) {
      expect(invoked[index].environment).toMatchObject({
        RAYON_NUM_THREADS: '1',
        OMP_NUM_THREADS: '1',
        MKL_NUM_THREADS: '1',
        OPENBLAS_NUM_THREADS: '1',
      });
    }
    expect(invoked[1].environment).toMatchObject({ RAYON_NUM_THREADS: '7', OMP_NUM_THREADS: '6' });
    expect(observation.manifest.reports.map(({ id }) => id))
      .toEqual(ALPHA_OBSERVATION_REPORTS.map(({ id }) => id));
    await expect(verifyCandidateObservationBundle({
      observationsDirectory: 'observations',
      root: fixture.root,
      expected: {
        repository,
        sourceRevision: FIXTURE_SOURCE_REVISION,
        packageIdentity,
        runId: 1234,
        runAttempt: 2,
        manifestSha256: observation.manifest.candidate.archiveManifestSha256,
        buildIdentity: fixtureBuildIdentity(),
      },
    })).resolves.toMatchObject({ manifestSha256: observation.manifestSha256 });
  });

  it('does not seal a partial collection and preserves a bounded failure marker', async () => {
    const fixture = await createCollectorFixture();
    await expect(collectCandidateObservations({
      releaseDirectory: 'release-packages',
      outputDirectory: 'observations',
      repository,
      sourceRevision: FIXTURE_SOURCE_REVISION,
      runId: 1234,
      runAttempt: 2,
    }, {
      root: fixture.root,
      loadArchives: async () => fixture.archives,
      readBuildIdentity: async () => fixtureBuildIdentity(),
      now: () => FIXTURE_TIME,
      runRetained: async () => { throw new Error('synthetic retained report failure'); },
    })).rejects.toThrow(/synthetic retained report failure/);
    await expect(readFile(join(fixture.root, 'observations', 'manifest.json'))).rejects.toThrow();
    await expect(readFile(join(fixture.root, 'observations', 'collection.failed.json'), 'utf8'))
      .resolves.toContain('synthetic retained report failure');
  });

  it('rejects a completed malformed report before launching later workloads', async () => {
    const fixture = await createCollectorFixture();
    const suites: string[] = [];
    await expect(collectCandidateObservations({
      releaseDirectory: 'release-packages',
      outputDirectory: 'observations',
      repository,
      sourceRevision: FIXTURE_SOURCE_REVISION,
      runId: 1234,
      runAttempt: 2,
    }, {
      root: fixture.root,
      loadArchives: async () => fixture.archives,
      readBuildIdentity: async () => fixtureBuildIdentity(),
      now: () => FIXTURE_TIME,
      runRetained: async ({ suite, passthrough }) => {
        suites.push(suite);
        const outputFlag = suite === 'comparison' ? '--output' : '--json';
        await writeFile(passthrough[passthrough.indexOf(outputFlag) + 1], '{not JSON');
      },
    })).rejects.toThrow(/comparison-fixed-1 must contain JSON/);
    expect(suites).toEqual(['comparison']);
    await expect(readFile(join(fixture.root, 'observations', 'manifest.json'))).rejects.toThrow();
  });

  it('derives the native memory health outcome from the recorded RSS values', async () => {
    const fixture = await createCollectorFixture();
    const memoryPath = join(fixture.seedDirectory, 'memory.native.json');
    // The helper's seed is a complete portable bundle; update its own digest so
    // this test reaches semantic validation rather than only hash validation.
    const memory = JSON.parse(await readFile(memoryPath, 'utf8'));
    memory.rssBytes.peak = memory.rssBytes.baseline + 300 * 1024 * 1024;
    memory.rssBytes.peakGrowth = 300 * 1024 * 1024;
    const memoryBytes = Buffer.from(`${JSON.stringify(memory)}\n`);
    await writeFile(memoryPath, memoryBytes);
    const manifestPath = join(fixture.seedDirectory, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    const entry = manifest.reports.find(({ id }) => id === 'memory-native');
    entry.sha256 = createHash('sha256').update(memoryBytes).digest('hex');
    entry.sizeBytes = memoryBytes.length;
    await writeFile(manifestPath, `${JSON.stringify(manifest)}\n`);

    await expect(verifyCandidateObservationBundle({
      observationsDirectory: 'seed-observations',
      root: fixture.root,
      expected: {
        repository,
        sourceRevision: FIXTURE_SOURCE_REVISION,
        packageIdentity,
        runId: 1234,
        runAttempt: 2,
        manifestSha256: manifest.candidate.archiveManifestSha256,
        buildIdentity: fixtureBuildIdentity(),
      },
    })).rejects.toThrow(/RSS growth exceeds|health outcome is not derived/);
  });

  it('reports an incomplete closure as invalid evidence instead of an internal exception', async () => {
    const fixture = await createCollectorFixture();
    const report = JSON.parse(fixture.reports.get('memory-native')!.toString('utf8'));
    delete report.artifactProvenance.loadedJavaScriptClosure;
    await expect(validateCandidateObservationReport(
      'memory-native',
      Buffer.from(`${JSON.stringify(report)}\n`),
      await observationContext(fixture),
    )).rejects.toThrow(/loaded JavaScript closure/);
  });

  it('rejects historical synchronous-GC comparison reports at the current candidate boundary', async () => {
    const fixture = await createCollectorFixture();
    const report = JSON.parse(fixture.reports.get('comparison-fixed-1')!.toString('utf8'));
    const legacyId = 'bounded-output-134217728-bytes-v1';
    report.methodology.lifecycle = {
      id: legacyId,
      allocationIterationBudgetBytes: 134_217_728,
      nodeGarbageCollection: 'outside-timed-region-between-implementations',
    };
    report.numpyPolicy.lifecyclePolicy = legacyId;
    for (const row of report.cases) row.lifecyclePolicy = legacyId;
    report.comparisons = buildPairwiseComparisons(report.cases);
    delete report.memory;
    expect(validateComparisonEvidenceReport(report)).toEqual([]);
    await expect(validateCandidateObservationReport(
      'comparison-fixed-1', Buffer.from(`${JSON.stringify(report)}\n`), await observationContext(fixture),
    )).rejects.toThrow(/current v2 lifecycle/);
  });

  it('requires complete fixed-thread evidence and balanced native/Wasm pairs', async () => {
    const fixture = await createCollectorFixture();
    const wasm = JSON.parse(fixture.reports.get('native-wasm-fixed-1')!.toString('utf8'));
    wasm.samples[1].order = 'native->wasm';
    await expect(validateCandidateObservationReport(
      'native-wasm-fixed-1',
      Buffer.from(`${JSON.stringify(wasm)}\n`),
      await observationContext(fixture),
    )).rejects.toThrow(/two pairs in each counterbalanced direction/);

    const missingRoot = JSON.parse(fixture.reports.get('native-wasm-fixed-1')!.toString('utf8'));
    for (const sample of missingRoot.samples) {
      delete sample.native.artifactProvenance.packageRoot;
      delete sample.wasm.artifactProvenance.packageRoot;
    }
    await expect(validateCandidateObservationReport(
      'native-wasm-fixed-1',
      Buffer.from(`${JSON.stringify(missingRoot)}\n`),
      await observationContext(fixture),
    )).rejects.toThrow(/tiers must load one installed package root/);

    const memory = JSON.parse(fixture.reports.get('memory-native')!.toString('utf8'));
    memory.environment.policy.threadEnvironment = {};
    await expect(validateCandidateObservationReport(
      'memory-native',
      Buffer.from(`${JSON.stringify(memory)}\n`),
      await observationContext(fixture),
    )).rejects.toThrow(/fixed numeric thread environment/);
  });

  it('accepts producer-sorted Wasm rows while rejecting duplicate or missing workload rows', async () => {
    const fixture = await createCollectorFixture();
    const report = JSON.parse(fixture.reports.get('native-wasm-fixed-1')!.toString('utf8'));
    // The fixture calls the real report summarizer: rows are alphabetic even
    // though worker fixture execution places reductions before matrix cases.
    const names = report.rows.map(({ name }: { name: string }) => name);
    expect(names).toEqual(names.slice().sort());
    const context = await observationContext(fixture);
    await expect(validateCandidateObservationReport(
      'native-wasm-fixed-1', Buffer.from(JSON.stringify(report)), context,
    )).resolves.toBeDefined();
    for (const rows of [report.rows.slice(1), [...report.rows.slice(1), report.rows[1]]]) {
      await expect(validateCandidateObservationReport(
        'native-wasm-fixed-1', Buffer.from(JSON.stringify({ ...report, rows })), context,
      )).rejects.toThrow(/exactly match the declared worker case inventory/);
    }
  });

  it('rejects diagnostic Wasm selection or timing even when eligibility is forged', async () => {
    const fixture = await createCollectorFixture();
    const original = JSON.parse(fixture.reports.get('native-wasm-fixed-1')!.toString('utf8'));
    const context = await observationContext(fixture);
    for (const selection of [
      undefined,
      { ...original.selection, caseSet: 'subset' },
      { ...original.selection, selectedCaseIds: original.selection.selectedCaseIds.slice(1) },
      { ...original.selection, timingMode: 'custom', targetMilliseconds: 20, warmupMilliseconds: 20 },
    ]) {
      const report = { ...original, selection };
      await expect(validateCandidateObservationReport(
        'native-wasm-fixed-1', Buffer.from(JSON.stringify(report)), context,
      )).rejects.toThrow(/every case with the default timing policy/);
    }
    const workerOverride = structuredClone(original);
    workerOverride.samples[3].wasm.selection.targetMilliseconds = 20;
    await expect(validateCandidateObservationReport(
      'native-wasm-fixed-1', Buffer.from(JSON.stringify(workerOverride)), context,
    )).rejects.toThrow(/sample 4 wasm must use the full default selection/);
  });

  it('rejects malformed generated timestamps before continuing collection', async () => {
    const fixture = await createCollectorFixture();
    const comparison = JSON.parse(fixture.reports.get('comparison-fixed-1')!.toString('utf8'));
    comparison.generatedAt = 'not-a-timestamp';
    await expect(validateCandidateObservationReport(
      'comparison-fixed-1',
      Buffer.from(`${JSON.stringify(comparison)}\n`),
      await observationContext(fixture),
    )).rejects.toThrow(/generatedAt must be a canonical ISO-8601 timestamp/);
  });

  it('rejects same-value and conflicting duplicates for every owned collector option', () => {
    const options = [
      ['--release-directory', 'release-packages', 'other-release-packages'],
      ['--output-directory', 'observations', 'other-observations'],
      ['--repository', repository, 'another-owner/ndarx'],
      ['--source-revision', FIXTURE_SOURCE_REVISION, 'b'.repeat(40)],
      ['--run-id', '1234', '5678'],
      ['--run-attempt', '2', '3'],
    ];
    const args = options.flatMap(([flag, value]) => [flag, value]);
    expect(parseCandidateObservationArgs(args)).toMatchObject({
      releaseDirectory: 'release-packages',
      outputDirectory: 'observations',
      repository,
      sourceRevision: FIXTURE_SOURCE_REVISION,
      runId: 1234,
      runAttempt: 2,
    });
    for (const [flag, value, alternative] of options) {
      for (const duplicate of [value, alternative]) {
        expect(() => parseCandidateObservationArgs([...args, flag, duplicate]))
          .toThrow(/unique --key value pairs/);
        expect(() => parseCandidateObservationArgs([flag, duplicate, ...args]))
          .toThrow(/unique --key value pairs/);
      }
    }
  });

  it('rejects malformed collector arguments before any archive operation', () => {
    expect(parseCandidateObservationArgs([
      '--release-directory', 'release-packages',
      '--output-directory', 'observations',
      '--repository', repository,
      '--source-revision', FIXTURE_SOURCE_REVISION,
      '--run-id', '1234',
      '--run-attempt', '2',
    ])).toMatchObject({ runId: 1234, runAttempt: 2 });
    expect(() => parseCandidateObservationArgs([
      '--release-directory', 'release-packages',
      '--output-directory', 'observations',
      '--repository', repository,
      '--source-revision', 'short',
      '--run-id', '1234',
      '--run-attempt', '2',
    ])).toThrow(/full Git SHA/);
  });
});
