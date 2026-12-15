import { mkdtemp, mkdir, readFile, realpath, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  buildPairwiseComparisons,
  validateComparisonEvidenceReport,
} from '../../benchmarks/comparison-schema.mjs';
import { iterationCapFor } from '../../benchmarks/comparison-lifecycle.mjs';
import {
  collectCandidateObservations,
  parseCandidateObservationArgs,
} from '../../scripts/collect-candidate-observations.mjs';
import {
  ALPHA_OBSERVATION_REPORTS,
  MAX_OBSERVATION_MANIFEST_BYTES,
  MAX_OBSERVATION_REPORT_BYTES,
  validateCandidateObservationReport,
  verifyCandidateObservationBundle,
} from '../../scripts/candidate-observations.mjs';
import {
  FIXTURE_SOURCE_REVISION,
  FIXTURE_TIME,
  fixtureBuildIdentity,
  wasmEvidenceFixture,
  writeCandidateObservationFixture,
} from '../support/candidate-observation-fixture.mjs';

const temporaryRoots: string[] = [];
const repository = 'valerypopoff/ndarx';
const packageIdentity = { name: 'ndarx', version: '0.1.0-alpha.2' };

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

async function createCollectorFixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-candidate-observation-')));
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
    manifestSha256: createHash('sha256')
      .update(await readFile(join(releaseDirectory, 'manifest.json'))).digest('hex'),
    rootBuildIdentity: fixtureBuildIdentity(),
  };
  return { root, releaseDirectory, seedDirectory, reports, archives };
}

const observationContext = async (fixture: Awaited<ReturnType<typeof createCollectorFixture>>) => ({
  sourceRevision: FIXTURE_SOURCE_REVISION,
  packageIdentity,
  manifestSha256: fixture.archives.manifestSha256,
  buildIdentity: fixture.archives.rootBuildIdentity,
});

const verifyFixture = async (fixture: Awaited<ReturnType<typeof createCollectorFixture>>) =>
  verifyCandidateObservationBundle({
    observationsDirectory: fixture.seedDirectory,
    root: fixture.root,
    expected: {
      repository, runId: 1234, runAttempt: 2,
      ...await observationContext(fixture),
    },
  });

const invalidUtf8Json = (value: Record<string, unknown>) => {
  const bytes = Buffer.from(JSON.stringify({ ...value, utf8Diagnostic: 'UTF8_SENTINEL' }));
  bytes[bytes.indexOf('UTF8_SENTINEL')] = 0xff;
  return bytes;
};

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
      now: () => timestamps.shift() ?? '2026-08-26T09:59:30.000Z',
      environment: {
        NDARX_FORCE_WASM: '1',
        RUSTUP_TOOLCHAIN: '1.95.0',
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
    expect(invoked.every(({ environment }) => environment.RUSTUP_TOOLCHAIN === '1.95.0')).toBe(true);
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

  it.each(['oversized', 'empty', 'directory', 'marked', 'invalid-utf8'])
  ('rejects %s producer output before later workloads or manifest sealing', async (kind) => {
    const fixture = await createCollectorFixture();
    let producers = 0;
    await expect(collectCandidateObservations({
      releaseDirectory: 'release-packages', outputDirectory: 'observations',
      repository, sourceRevision: FIXTURE_SOURCE_REVISION, runId: 1234, runAttempt: 2,
    }, {
      root: fixture.root,
      loadArchives: async () => fixture.archives,
      now: () => FIXTURE_TIME,
      runRetained: async ({ passthrough }) => {
        producers += 1;
        const output = passthrough[passthrough.indexOf('--output') + 1];
        if (kind === 'directory') { await mkdir(output); return; }
        await writeFile(output, kind === 'invalid-utf8'
          ? invalidUtf8Json(JSON.parse(fixture.reports.get('comparison-fixed-1')!.toString('utf8')))
          : kind === 'empty' ? '' : fixture.reports.get('comparison-fixed-1')!);
        if (kind === 'oversized') await truncate(output, MAX_OBSERVATION_REPORT_BYTES + 1);
        if (kind === 'marked') await writeFile(`${output}.in-progress.json`, '{}');
      },
    })).rejects.toThrow(/byte size is out of bounds|regular file|unfinished or failed attempt marker|valid UTF-8/);
    expect(producers).toBe(1);
    await expect(readFile(join(fixture.root, 'observations', 'manifest.json'))).rejects.toThrow();
    await expect(readFile(join(fixture.root, 'observations', 'collection.failed.json'), 'utf8'))
      .resolves.toContain('error');
  });

  it.each(['manifestSha256', 'rootBuildIdentity'])
  ('requires the validated archive snapshot %s before any producer', async (field) => {
    const fixture = await createCollectorFixture();
    let producers = 0;
    const incomplete = { ...fixture.archives, [field]: undefined };
    await expect(collectCandidateObservations({
      releaseDirectory: 'release-packages', outputDirectory: 'observations',
      repository, sourceRevision: FIXTURE_SOURCE_REVISION, runId: 1234, runAttempt: 2,
    }, {
      root: fixture.root,
      loadArchives: async () => incomplete,
      now: () => FIXTURE_TIME,
      runRetained: async () => { producers += 1; },
    })).rejects.toThrow(/retained archive identity/);
    expect(producers).toBe(0);
    await expect(readFile(join(fixture.root, 'observations', 'manifest.json'))).rejects.toThrow();
  });

  it.each(['manifest.json', 'comparison.fixed-1.json'])
  ('bounds and rejects nonregular, empty and marked %s evidence', async (file) => {
    for (const kind of ['oversized', 'empty', 'directory', 'marked']) {
      const fixture = await createCollectorFixture();
      const path = join(fixture.seedDirectory, file);
      if (kind === 'oversized') {
        await truncate(path, (file === 'manifest.json' ? MAX_OBSERVATION_MANIFEST_BYTES : MAX_OBSERVATION_REPORT_BYTES) + 1);
      } else if (kind === 'empty') {
        await truncate(path, 0);
      } else if (kind === 'directory') {
        await rm(path);
        await mkdir(path);
      } else {
        await writeFile(`${path}.in-progress.json`, '{}');
      }
      await expect(verifyFixture(fixture))
        .rejects.toThrow(/byte size is out of bounds|regular file|unfinished or failed attempt marker/);
    }
  });

  it('rejects declared oversize and actual size drift before parsing observation bytes', async () => {
    for (const size of [1, MAX_OBSERVATION_REPORT_BYTES + 1]) {
      const fixture = await createCollectorFixture();
      const path = join(fixture.seedDirectory, 'manifest.json');
      const manifest = JSON.parse(await readFile(path, 'utf8'));
      manifest.reports[0].sizeBytes = size;
      await writeFile(path, JSON.stringify(manifest));
      await expect(verifyFixture(fixture)).rejects.toThrow(size === 1
        ? /evidence byte size mismatch/ : /metadata does not match its required profile/);
    }
  });

  it('rejects invalid UTF-8 in manifest and report JSON without replacement decoding', async () => {
    const fixture = await createCollectorFixture();
    const manifestPath = join(fixture.seedDirectory, 'manifest.json');
    await writeFile(manifestPath, invalidUtf8Json(JSON.parse(await readFile(manifestPath, 'utf8'))));
    await expect(verifyFixture(fixture)).rejects.toThrow(/observation manifest.*valid UTF-8/);
    await expect(validateCandidateObservationReport('comparison-fixed-1',
      invalidUtf8Json(JSON.parse(fixture.reports.get('comparison-fixed-1')!.toString('utf8'))),
      await observationContext(fixture),
    )).rejects.toThrow(/comparison-fixed-1.*valid UTF-8/);
  });

  it('continues rejecting BOM-prefixed manifest and report JSON', async () => {
    const fixture = await createCollectorFixture();
    const bom = Buffer.from([0xef, 0xbb, 0xbf]);
    const path = join(fixture.seedDirectory, 'manifest.json');
    await writeFile(path, Buffer.concat([bom, await readFile(path)]));
    await expect(verifyFixture(fixture)).rejects.toThrow(/observation manifest must contain JSON/);
    await expect(validateCandidateObservationReport('comparison-fixed-1',
      Buffer.concat([bom, fixture.reports.get('comparison-fixed-1')!]),
      await observationContext(fixture),
    )).rejects.toThrow(/comparison-fixed-1 must contain JSON/);
  });

  it('rejects observation directory junctions even when their target stays below the fixture root', async () => {
    const fixture = await createCollectorFixture();
    const alias = join(fixture.root, 'observations-alias');
    await symlink(fixture.seedDirectory, alias, 'junction');
    await expect(verifyCandidateObservationBundle({
      observationsDirectory: alias, root: fixture.root,
      expected: { repository, runId: 1234, runAttempt: 2, ...await observationContext(fixture) },
    })).rejects.toThrow(/observations directory must be a real directory/);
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
    )).rejects.toThrow(/current v3 lifecycle/);
  });

  it('rejects missing, reordered, undercounted or over-budget case memory on either schedule', async () => {
    const fixture = await createCollectorFixture();
    const context = await observationContext(fixture);
    for (const id of ['comparison-fixed-1', 'comparison-inherited']) {
      for (const fault of ['missing', 'reordered', 'undercounted', 'invalid', 'over-budget']) {
        const report = JSON.parse(fixture.reports.get(id)!.toString('utf8'));
        const { memory } = report;
        if (fault === 'missing') memory.cases.pop();
        if (fault === 'reordered') memory.cases.reverse();
        if (fault === 'undercounted') {
          memory.maximumObservedRssBytes = memory.coordinatorMaximumRssBytes;
          memory.maximumObservedRssGrowthBytes = memory.maximumObservedRssBytes - memory.initialRssBytes;
        }
        if (fault === 'invalid') memory.cases[0].maximumObservedRssGrowthBytes++;
        if (fault === 'over-budget') {
          const child = memory.cases[0];
          child.maximumObservedRssBytes = 512 * 1024 * 1024;
          child.maximumObservedRssGrowthBytes = child.maximumObservedRssBytes - child.initialRssBytes;
        }
        await expect(validateCandidateObservationReport(
          id, Buffer.from(JSON.stringify(report)), context,
        )).rejects.toThrow(/memory|RSS/);
      }
    }
  });

  it('refuses internally consistent diagnostics with smaller batches or shorter timing targets', async () => {
    const fixture = await createCollectorFixture();
    for (const fault of ['budget', 'timing']) {
      const report = JSON.parse(fixture.reports.get('comparison-fixed-1')!.toString('utf8'));
      if (fault === 'budget') {
        const budget = 16 * 1024 * 1024;
        const id = 'bounded-output-16777216-bytes-v3';
        Object.assign(report.methodology.lifecycle, { id, allocationIterationBudgetBytes: budget });
        report.numpyPolicy.lifecyclePolicy = id;
        for (const row of report.cases) {
          row.lifecyclePolicy = id;
          row.iterationCap = iterationCapFor(row, budget);
        }
      } else {
        report.methodology.timing.targetMillisecondsPerRound = 15;
        report.numpyPolicy.targetMillisecondsPerRound = 15;
        for (const row of report.cases) row.timingPolicy.targetMillisecondsPerRound = 15;
      }
      report.comparisons = buildPairwiseComparisons(report.cases);
      expect(validateComparisonEvidenceReport(report, { requireCurrentLifecycle: true })).toEqual([]);
      await expect(validateCandidateObservationReport(
        'comparison-fixed-1', Buffer.from(JSON.stringify(report)), await observationContext(fixture),
      )).rejects.toThrow(/canonical allocation budget and timing/);
    }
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

  it('keeps alpha automatic flavor immutable and rejects historical Wasm schemas', async () => {
    const fixture = await createCollectorFixture();
    const context = await observationContext(fixture);
    for (const flavor of ['scalar', 'simd', 'relaxed-simd']) {
      const report = wasmEvidenceFixture({ ...context, flavor });
      await expect(validateCandidateObservationReport(
        'native-wasm-fixed-1', Buffer.from(JSON.stringify(report)), context,
      )).rejects.toThrow(/expected flavor/);
    }
    const historical = JSON.parse(fixture.reports.get('native-wasm-fixed-1')!.toString('utf8'));
    historical.schemaVersion = 3;
    await expect(validateCandidateObservationReport(
      'native-wasm-fixed-1', Buffer.from(JSON.stringify(historical)), context,
    )).rejects.toThrow(/schema/);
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
