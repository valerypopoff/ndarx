import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  truncate,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { loadCandidate } from '../../scripts/application-promotion.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CANDIDATE_RECORD_RETENTION_DAYS,
  CANDIDATE_REQUIRED_JOBS,
  createCandidateRecord,
  parseCandidateRecordArgs,
  readCandidateRecord,
  validateCandidateWorkflowRun,
  validateCandidateRecord,
  verifyCandidateRecord,
} from '../../scripts/candidate-record.mjs';
import {
  FIXTURE_SOURCE_REVISION,
  fixtureBuildIdentity,
  writeCandidateObservationFixture,
} from '../support/candidate-observation-fixture.mjs';
import {
  DIRECT_PUBLISH_GUARD,
  PLATFORM_LEGAL_FILES,
  PLATFORM_PACKAGES,
  nativeBinaryName,
  platformPackageName,
  platformOptionalDependencies,
} from '../../scripts/package-contract.mjs';

const temporaryDirectories: string[] = [];
const TAR_BLOCK_SIZE = 512;
const SOURCE_REVISION = FIXTURE_SOURCE_REVISION;
const CREATED_AT = '2026-08-26T10:00:00.000Z';
const SHA256 = 'b'.repeat(64);

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true })));
});

const octal = (value: number, length: number): string =>
  value.toString(8).padStart(length - 1, '0') + '\0';

const tarEntry = (path: string, data: Buffer, type = '0'): Buffer => {
  const header = Buffer.alloc(TAR_BLOCK_SIZE);
  header.write(path, 0, 100, 'utf8');
  header.write(octal(0o644, 8), 100, 8, 'ascii');
  header.write(octal(0, 8), 108, 8, 'ascii');
  header.write(octal(0, 8), 116, 8, 'ascii');
  header.write(octal(data.length, 12), 124, 12, 'ascii');
  header.write(octal(0, 12), 136, 12, 'ascii');
  header.fill(32, 148, 156);
  header.write(type, 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.write(checksum.toString(8).padStart(6, '0'), 148, 6, 'ascii');
  header[154] = 0;
  header[155] = 32;
  const padding = Buffer.alloc(Math.ceil(data.length / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE - data.length);
  return Buffer.concat([header, data, padding]);
};

const npmArchive = (entries: Array<{ path: string; data?: Buffer | string; type?: string }>): Buffer =>
  gzipSync(Buffer.concat([
    ...entries.map((entry) => tarEntry(
      entry.path,
      Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data ?? ''),
      entry.type,
    )),
    Buffer.alloc(TAR_BLOCK_SIZE * 2),
  ]));

const buildIdentity = (sourceRevision: string | null = SOURCE_REVISION) => (
  fixtureBuildIdentity(sourceRevision)
);

const rootArchive = (packageManifest: Record<string, unknown>, identity = buildIdentity()) => npmArchive([
  { path: 'package/package.json', data: JSON.stringify(packageManifest) },
  { path: 'package/LICENSE', data: 'MIT' },
  { path: 'package/README.md', data: '# ndarx' },
  { path: 'package/index.js', data: 'module.exports = {};' },
  { path: 'package/dist/index.js', data: 'module.exports = {};' },
  { path: 'package/dist/index.d.ts', data: 'export {};' },
  { path: 'package/dist/experimental.js', data: 'module.exports = {};' },
  { path: 'package/dist/experimental.d.ts', data: 'export {};' },
  { path: 'package/dist/release-metadata/THIRD_PARTY_NOTICES.md', data: '# notices' },
  { path: 'package/dist/release-metadata/sbom.spdx.json', data: '{}' },
  { path: 'package/dist/release-metadata/build-identity.json', data: JSON.stringify(identity) },
  { path: 'package/wasm-dist/ndarx_wasm.js', data: '' },
  { path: 'package/wasm-dist/ndarx_wasm_bg.wasm', data: '' },
  { path: 'package/wasm-dist/ndarx_wasm.d.ts', data: '' },
]);

const platformArchive = (manifest: Record<string, unknown>, target: string) => {
  const binary = nativeBinaryName(target);
  return npmArchive([
    { path: 'package/package.json', data: JSON.stringify(manifest) },
    { path: 'package/LICENSE', data: 'MIT' },
    { path: `package/${binary}`, data: 'native-binary' },
    ...PLATFORM_LEGAL_FILES.map((file) => ({
      path: `package/${file}`,
      data: file.endsWith('.json') ? '{}' : '# notices',
    })),
  ]);
};

const writeArchive = async (
  directory: string,
  file: string,
  bytes: Buffer,
  fields: Record<string, unknown>,
) => {
  await writeFile(join(directory, file), bytes);
  return {
    ...fields,
    file,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
};

const createReleaseFixture = async ({
  identity = buildIdentity(),
  version,
}: { identity?: ReturnType<typeof buildIdentity>; version?: string } = {}) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-candidate-record-')));
  temporaryDirectories.push(root);
  const staging = join(root, 'release-packages');
  await mkdir(staging);
  const rootManifest = JSON.parse(await readFile(resolve('package.json'), 'utf8')) as Record<string, unknown>;
  // The historical A4 record format accepts recovery alphas only.
  const packageVersion = version ?? '0.1.0-alpha.1';
  rootManifest.version = packageVersion;
  rootManifest.optionalDependencies = platformOptionalDependencies('ndarx', packageVersion);
  await writeFile(join(root, 'package.json'), JSON.stringify(rootManifest));

  const rootBytes = rootArchive(rootManifest, identity);
  const rootEntry = await writeArchive(
    staging,
    `ndarx-${packageVersion}.tgz`,
    rootBytes,
    { name: 'ndarx', version: packageVersion },
  );
  const platforms = [];
  for (const { target } of PLATFORM_PACKAGES) {
    const packageManifest = JSON.parse(await readFile(
      resolve('npm', target, 'package.json'),
      'utf8',
    )) as Record<string, unknown>;
    expect(packageManifest.name).toBe(platformPackageName('ndarx', target));
    packageManifest.version = packageVersion;
    const packageDirectory = join(root, 'npm', target);
    await mkdir(packageDirectory, { recursive: true });
    await writeFile(join(packageDirectory, 'package.json'), JSON.stringify(packageManifest));
    const file = `${String(packageManifest.name)}-${packageVersion}.tgz`;
    platforms.push(await writeArchive(
      staging,
      file,
      platformArchive(packageManifest, target),
      { target, name: packageManifest.name, version: packageVersion },
    ));
  }
  await writeFile(join(staging, 'manifest.json'), `${JSON.stringify({
    schemaVersion: 1,
    packageVersion,
    root: rootEntry,
    platforms,
  })}\n`);
  const observations = join(root, 'observations');
  await mkdir(observations);
  await writeCandidateObservationFixture({
    directory: observations,
    releaseDirectory: staging,
    packageIdentity: { name: 'ndarx', version: packageVersion },
  });
  return { root, staging, observations, packageVersion };
};

const candidateJobs = () => CANDIDATE_REQUIRED_JOBS.map((name) => ({
  name,
  conclusion: 'success',
  url: 'https://github.com/valerypopoff/ndarx/actions/runs/1234',
}));

const createRecord = async (fixture: Awaited<ReturnType<typeof createReleaseFixture>>) =>
  createCandidateRecord({
    releaseDirectory: 'release-packages',
    repository: 'valerypopoff/ndarx',
    sourceRevision: SOURCE_REVISION,
    runId: 1234,
    runAttempt: 2,
    jobs: candidateJobs(),
    observationsDirectory: 'observations',
    createdAt: CREATED_AT,
    root: fixture.root,
  });

describe('candidate evidence records', () => {
  it('binds A5 to original A4 record bytes, observed files and the exact attempt', async () => {
    const fixture = await createReleaseFixture();
    const record = await createRecord(fixture);
    // Use the fixture's real observations and archives within their original lifetime.
    const evidence = join(fixture.root, 'candidate-evidence');
    await mkdir(evidence);
    await rename(fixture.staging, join(evidence, 'release-packages'));
    await rename(fixture.observations, join(evidence, 'observations'));
    const raw = JSON.stringify(record, null, 2) + '\n';
    await writeFile(join(evidence, 'candidate-record.json'), raw);
    const time = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(CREATED_AT));
    try {
      const verified = await loadCandidate({ runId: 1234, runAttempt: 2 }, fixture.root);
      expect(verified.recordSha256).toBe(createHash('sha256').update(raw).digest('hex'));
      expect(verified.platformNativeArtifacts.size).toBe(7);
      expect(verified.rootRuntimeArtifacts.has('dist/index.js')).toBe(true);
      expect(verified.rootRuntimeArtifacts.has('wasm-dist/ndarx_wasm_bg.wasm')).toBe(true);
      await expect(loadCandidate({ runId: 1234, runAttempt: 1 }, fixture.root)).rejects.toThrow(/attempt/);
      await writeFile(join(evidence, 'observations/manifest.json'), '{}');
      await expect(loadCandidate({}, fixture.root)).rejects.toThrow();
      // A corrupt archive manifest must stop promotion before observation replay.
      await writeFile(join(evidence, 'release-packages/manifest.json'), '{"schemaVersion":0}');
      await expect(loadCandidate({}, fixture.root)).rejects.toThrow(/schemaVersion must equal 1/);
    } finally {
      time.mockRestore();
    }
  });

  it('creates and verifies an exact retained alpha archive set', async () => {
    const fixture = await createReleaseFixture();
    const record = await createRecord(fixture);

    expect(record).toMatchObject({
      schemaVersion: 2,
      sourceRevision: SOURCE_REVISION,
      package: { name: 'ndarx', version: fixture.packageVersion },
      manifest: { file: 'manifest.json' },
    });
    expect(record.archives).toHaveLength(8);
    expect(record.createdAt).toBe(CREATED_AT);
    expect(record.expiresAt).toBe(
      new Date(Date.parse(CREATED_AT) + CANDIDATE_RECORD_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString(),
    );
    await expect(verifyCandidateRecord({
      record,
      releaseDirectory: 'release-packages',
      observationsDirectory: 'observations',
      root: fixture.root,
      now: Date.parse(CREATED_AT),
      expected: {
        repository: 'valerypopoff/ndarx',
        sourceRevision: SOURCE_REVISION,
        runId: 1234,
        runAttempt: 2,
        manifestSha256: record.manifest.sha256,
      },
    })).resolves.toMatchObject({ manifestSha256: record.manifest.sha256 });
  });

  it('fails closed for changed archive bytes, changed manifest identity, and a mismatched record', async () => {
    const fixture = await createReleaseFixture();
    const record = await createRecord(fixture);
    await writeFile(join(fixture.staging, record.archives[0].file), 'changed archive bytes');
    await expect(verifyCandidateRecord({
      record,
      releaseDirectory: 'release-packages',
      observationsDirectory: 'observations',
      root: fixture.root,
      now: Date.parse(CREATED_AT),
    })).rejects.toThrow(/checksum mismatch/);

    const differentFixture = await createReleaseFixture();
    const differentRecord = await createRecord(differentFixture);
    const wrongArtifact = structuredClone(differentRecord);
    wrongArtifact.archives[0].file = 'different.tgz';
    expect(() => validateCandidateRecord(wrongArtifact, { now: Date.parse(CREATED_AT) }))
      .not.toThrow();
    await expect(verifyCandidateRecord({
      record: wrongArtifact,
      releaseDirectory: 'release-packages',
      observationsDirectory: 'observations',
      root: differentFixture.root,
      now: Date.parse(CREATED_AT),
    })).rejects.toThrow(/archive identities/);

    const platformFixture = await createReleaseFixture();
    const platformRecord = await createRecord(platformFixture);
    await writeFile(join(platformFixture.staging, platformRecord.archives[1].file), 'changed platform bytes');
    await expect(verifyCandidateRecord({
      record: platformRecord,
      releaseDirectory: 'release-packages',
      observationsDirectory: 'observations',
      root: platformFixture.root,
      now: Date.parse(CREATED_AT),
    })).rejects.toThrow(/checksum mismatch/);
  });

  it('rejects invalid identities, incomplete prerequisites, stale evidence, and unsafe directories', async () => {
    const fixture = await createReleaseFixture();
    const record = await createRecord(fixture);

    const abbreviated = structuredClone(record);
    abbreviated.sourceRevision = SOURCE_REVISION.slice(0, 12);
    expect(() => validateCandidateRecord(abbreviated, { now: Date.parse(CREATED_AT) }))
      .toThrow(/full Git SHA/);

    const missingJob = structuredClone(record);
    missingJob.jobs = missingJob.jobs.filter(job => job.name !== 'test-native-macos-arm64');
    expect(() => validateCandidateRecord(missingJob, { now: Date.parse(CREATED_AT) }))
      .toThrow(/required entries/);

    const failedJob = structuredClone(record);
    failedJob.jobs.find(job => job.name === 'test-native-macos-arm64')!.conclusion = 'failure';
    expect(() => validateCandidateRecord(failedJob, { now: Date.parse(CREATED_AT) }))
      .toThrow(/conclude success/);

    const duplicateJob = structuredClone(record);
    duplicateJob.jobs[1].name = duplicateJob.jobs[0].name;
    expect(() => validateCandidateRecord(duplicateJob, { now: Date.parse(CREATED_AT) }))
      .toThrow(/required release prerequisite/);

    const crossRepository = structuredClone(record);
    crossRepository.jobs[0].url = 'https://github.com/other/repository/actions/runs/1234';
    expect(() => validateCandidateRecord(crossRepository, { now: Date.parse(CREATED_AT) }))
      .toThrow(/bind repository and workflow run/);

    const unknownField = { ...record, unreviewed: true };
    expect(() => validateCandidateRecord(unknownField, { now: Date.parse(CREATED_AT) }))
      .toThrow(/fields must be exactly/);

    const extraArchive = structuredClone(record);
    extraArchive.archives.push({
      name: 'ndarx-extra',
      file: 'ndarx-extra.tgz',
      sha256: 'd'.repeat(64),
    });
    expect(() => validateCandidateRecord(extraArchive, { now: Date.parse(CREATED_AT) }))
      .toThrow(/exactly one root and seven platform archives/);

    expect(() => validateCandidateRecord(record, {
      now: Date.parse(record.expiresAt) + 1,
    })).toThrow(/not currently valid/);

    const wrongPackageSet = structuredClone(record);
    wrongPackageSet.archives[0].name = 'ndarx-shadow';
    expect(() => validateCandidateRecord(wrongPackageSet, { now: Date.parse(CREATED_AT) }))
      .toThrow(/every declared platform package/);
    expect(() => validateCandidateRecord(record, {
      now: Date.parse(record.createdAt) - 1,
    })).toThrow(/not currently valid/);

    await expect(createCandidateRecord({
      releaseDirectory: '../release-packages',
      repository: 'valerypopoff/ndarx',
      sourceRevision: SOURCE_REVISION,
      runId: 1234,
      runAttempt: 2,
      jobs: candidateJobs(),
      observationsDirectory: 'observations',
      createdAt: CREATED_AT,
      root: fixture.root,
    })).rejects.toThrow(/must remain below/);
  });

  it('rejects dirty, missing, or mismatched root JavaScript build identities', async () => {
    const fixture = await createReleaseFixture({ identity: buildIdentity(null) });
    await expect(createRecord(fixture)).rejects.toThrow(/sourceRevision must equal/);

    const mismatch = await createReleaseFixture({ identity: buildIdentity('c'.repeat(40)) });
    await expect(createRecord(mismatch)).rejects.toThrow(/sourceRevision must equal/);
  });

  // Each version owns one awaited archive/observation fixture and cleanup cycle.
  // Combining all seven under one timeout let later setup race afterEach removal.
  it.each(['0.1.0-alpha.1', '0.1.0-alpha.2', '0.1.0-alpha.17'])
  ('carries the complete retained evidence contract for recovery version %s', async (version) => {
    const fixture = await createReleaseFixture({ version });
    const record = await createRecord(fixture);
    expect(record.package.version).toBe(version);
    await expect(verifyCandidateRecord({
      record,
      releaseDirectory: 'release-packages',
      observationsDirectory: 'observations',
      root: fixture.root,
      now: Date.parse(CREATED_AT),
    })).resolves.toMatchObject({ observationsSha256: record.observations.manifest.sha256 });
  });

  it.each(['0.1.0-beta.1', '0.1.0', '0.1.0-alpha.0', '0.1.0-alpha.02'])
  ('rejects retained evidence creation outside the recovery alpha contract: %s', async (version) => {
    const fixture = await createReleaseFixture({ version });
    await expect(createRecord(fixture)).rejects.toThrow(/recovery alpha version/);
  });

  it('revalidates each report rather than trusting only the observation-manifest digest', async () => {
    const fixture = await createReleaseFixture();
    const record = await createRecord(fixture);
    const memoryPath = join(fixture.observations, 'memory.native.json');
    const changedBytes = await readFile(memoryPath);
    // Preserve size so this exercises digest verification after bounded size checks.
    changedBytes[0] = 91;
    await writeFile(memoryPath, changedBytes);
    await expect(verifyCandidateRecord({
      record,
      releaseDirectory: 'release-packages',
      observationsDirectory: 'observations',
      root: fixture.root,
      now: Date.parse(CREATED_AT),
    })).rejects.toThrow(/observation memory-native bytes do not match its manifest/);
  });

  it('attests that the requested artifact came from the completed release rehearsal', () => {
    const workflowRun = {
      id: 1234,
      run_attempt: 2,
      repository: { full_name: 'valerypopoff/ndarx' },
      path: '.github/workflows/release.yml@refs/heads/main',
      event: 'workflow_dispatch',
      status: 'completed',
      conclusion: 'success',
      head_sha: SOURCE_REVISION,
      html_url: 'https://github.com/valerypopoff/ndarx/actions/runs/1234',
    };
    for (const path of [workflowRun.path, '.github/workflows/release.yml',
      '.github/workflows/release.yml@refs/heads/codex/p61-candidate']) {
      expect(() => validateCandidateWorkflowRun({ ...workflowRun, path }, {
        repository: 'valerypopoff/ndarx',
        runId: 1234,
        runAttempt: 2,
        sourceRevision: SOURCE_REVISION,
      })).not.toThrow();
    }

    for (const [field, value, message] of [
      ['path', '.github/workflows/ci.yml@refs/heads/main', /release rehearsal/],
      ['path', '.github/workflows/release.yml.bak', /release rehearsal/],
      ['path', '.github/workflows/release.yml@', /release rehearsal/],
      ['path', '.github/workflows/release.yml@other', /release rehearsal/],
      ['run_attempt', 1, /run ID or attempt/],
      ['head_sha', 'c'.repeat(40), /source revision/],
      ['conclusion', 'failure', /completed successful/],
    ] as const) {
      const changed = { ...workflowRun, [field]: value };
      expect(() => validateCandidateWorkflowRun(changed, {
        repository: 'valerypopoff/ndarx',
        runId: 1234,
        runAttempt: 2,
        sourceRevision: SOURCE_REVISION,
      })).toThrow(message);
    }
  });

  it('does not read a candidate record outside the retained artifact root', async () => {
    const fixture = await createReleaseFixture();
    await expect(readCandidateRecord('../candidate-record.json', { root: fixture.root }))
      .rejects.toThrow(/must remain below/);
  });

  it.each(['oversized', 'empty', 'directory', 'marked', 'invalid-utf8', 'bom'])
  ('rejects %s candidate-record input before JSON can be trusted', async (kind) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-record-input-')));
    temporaryDirectories.push(root);
    const path = join(root, 'candidate-record.json');
    if (kind === 'directory') {
      await mkdir(path);
    } else {
      await writeFile(path, kind === 'invalid-utf8'
        ? Buffer.from([123, 34, 110, 111, 116, 101, 34, 58, 34, 255, 34, 125])
        : kind === 'bom' ? Buffer.from([0xef, 0xbb, 0xbf, 123, 125])
          : kind === 'empty' ? '' : '{}');
      if (kind === 'oversized') await truncate(path, 1024 * 1024 + 1);
      if (kind === 'marked') await writeFile(`${path}.in-progress.json`, '{}');
    }
    await expect(readCandidateRecord(path, { root }))
      .rejects.toThrow(/byte size is out of bounds|regular file|unfinished or failed attempt marker|valid JSON encoded as UTF-8/);
  });

  it('reads valid UTF-8 JSON at the exact candidate-record byte limit', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-record-input-')));
    temporaryDirectories.push(root);
    const bytes = Buffer.alloc(1024 * 1024, 32);
    bytes.write('{"note":"café"}', 0, 'utf8');
    await writeFile(join(root, 'candidate-record.json'), bytes);
    await expect(readCandidateRecord('candidate-record.json', { root })).resolves.toEqual({ note: 'café' });
  });

  it('rejects a candidate-record parent junction instead of reading its redirected target', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-record-input-')));
    temporaryDirectories.push(root);
    const physical = join(root, 'physical');
    await mkdir(physical);
    await writeFile(join(physical, 'candidate-record.json'), '{}');
    const alias = join(root, 'alias');
    await symlink(physical, alias, 'junction');
    await expect(readCandidateRecord(join(alias, 'candidate-record.json'), { root }))
      .rejects.toThrow(/physical.*symlink\/junction/);
  });

  it('rejects unsupported candidate-record CLI arguments before reading artifacts', () => {
    const result = spawnSync(
      process.execPath,
      [resolve('scripts/candidate-record.mjs'), 'verify', '--unreviewed', 'value'],
      { cwd: process.cwd(), encoding: 'utf8' },
    );
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}\n${result.stderr}`)
      .toMatch(/Unsupported candidate-record argument --unreviewed/);
  });

  it.each(['create', 'verify'])('rejects every duplicate %s option before reading artifacts', (command) => {
    const shared = [
      ['release-directory', 'missing-archives'],
      ['repository', 'owner/ndarx'],
      ['source-revision', SOURCE_REVISION],
      ['run-id', '1234'],
      ['run-attempt', '2'],
      ['observations-directory', 'missing-observations'],
    ];
    const options = [...shared, ...(command === 'create' ? [
      ['output', 'candidate.json'], ['jobs', 'missing-jobs.json'], ['created-at', CREATED_AT],
    ] : [
      ['record', 'missing-candidate.json'], ['manifest-sha256', SHA256], ['observations-sha256', SHA256],
    ])];
    const args = options.flatMap(([name, value]) => [`--${name}`, value]);
    expect(parseCandidateRecordArgs([command, ...args])).toEqual({
      command, values: Object.fromEntries(options),
    });
    for (const [name, value] of options) {
      for (const duplicate of [value, `${value}-different`]) {
        for (const position of ['before', 'after']) {
          const pair = [`--${name}`, duplicate];
          expect(() => parseCandidateRecordArgs([
            command,
            ...(position === 'before' ? [...pair, ...args] : [...args, ...pair]),
          ])).toThrow(/candidate-record arguments must be unique --key value pairs/);
        }
      }
    }
  });

  it('routes both real CLI commands through duplicate validation before any file read', () => {
    for (const command of ['create', 'verify']) {
      const result = spawnSync(process.execPath, [
        resolve('scripts/candidate-record.mjs'), command,
        '--release-directory', 'missing-archives', '--release-directory', 'another-missing-directory',
      ], { cwd: process.cwd(), encoding: 'utf8', windowsHide: true, timeout: 5_000 });
      expect(result.error).toBeUndefined();
      expect(result.signal).toBeNull();
      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toMatch(/candidate-record arguments must be unique --key value pairs/);
    }
  });

  it('keeps archive package contracts aligned with the generated platform manifests', async () => {
    const fixture = await createReleaseFixture();
    const record = await createRecord(fixture);
    expect(record.archives.map(({ name }) => name)).toEqual([
      'ndarx',
      ...PLATFORM_PACKAGES.map(({ target }) => platformPackageName('ndarx', target)).sort(),
    ]);
    expect(DIRECT_PUBLISH_GUARD).toContain('Refusing direct npm publish');
  });
});
