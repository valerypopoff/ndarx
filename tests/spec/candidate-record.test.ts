import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';

import {
  BUILD_IDENTITY_SCHEMA,
  JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM,
} from '../../scripts/artifact-provenance.mjs';
import {
  CANDIDATE_PACKAGE_VERSION,
  CANDIDATE_RECORD_RETENTION_DAYS,
  CANDIDATE_REQUIRED_JOBS,
  createCandidateRecord,
  readCandidateRecord,
  validateCandidateWorkflowRun,
  validateCandidateRecord,
  verifyCandidateRecord,
} from '../../scripts/candidate-record.mjs';
import {
  DIRECT_PUBLISH_GUARD,
  PLATFORM_LEGAL_FILES,
  PLATFORM_PACKAGES,
  nativeBinaryName,
  platformPackageName,
} from '../../scripts/package-contract.mjs';

const temporaryDirectories: string[] = [];
const TAR_BLOCK_SIZE = 512;
const SOURCE_REVISION = 'a'.repeat(40);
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

const buildIdentity = (sourceRevision: string | null = SOURCE_REVISION) => ({
  schemaVersion: BUILD_IDENTITY_SCHEMA,
  sourceRevision,
  javascriptClosures: Object.fromEntries(['stable', 'experimental', 'comparison'].map((name) => [
    name,
    {
      algorithm: JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM,
      fileCount: 1,
      totalSizeBytes: 1,
      sha256: SHA256,
    },
  ])),
});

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

const createReleaseFixture = async ({ identity = buildIdentity() } = {}) => {
  const root = await mkdtemp(join(tmpdir(), 'ndarx-candidate-record-'));
  temporaryDirectories.push(root);
  const staging = join(root, 'release-packages');
  await mkdir(staging);
  const rootManifest = JSON.parse(await readFile(resolve('package.json'), 'utf8')) as Record<string, unknown>;
  expect(rootManifest.version).toBe(CANDIDATE_PACKAGE_VERSION);
  await writeFile(join(root, 'package.json'), JSON.stringify(rootManifest));

  const rootBytes = rootArchive(rootManifest, identity);
  const rootEntry = await writeArchive(
    staging,
    `ndarx-${CANDIDATE_PACKAGE_VERSION}.tgz`,
    rootBytes,
    { name: 'ndarx', version: CANDIDATE_PACKAGE_VERSION },
  );
  const platforms = [];
  for (const { target } of PLATFORM_PACKAGES) {
    const packageManifest = JSON.parse(await readFile(
      resolve('npm', target, 'package.json'),
      'utf8',
    )) as Record<string, unknown>;
    expect(packageManifest.name).toBe(platformPackageName('ndarx', target));
    expect(packageManifest.version).toBe(CANDIDATE_PACKAGE_VERSION);
    const packageDirectory = join(root, 'npm', target);
    await mkdir(packageDirectory, { recursive: true });
    await writeFile(join(packageDirectory, 'package.json'), JSON.stringify(packageManifest));
    const file = `${String(packageManifest.name)}-${CANDIDATE_PACKAGE_VERSION}.tgz`;
    platforms.push(await writeArchive(
      staging,
      file,
      platformArchive(packageManifest, target),
      { target, name: packageManifest.name, version: CANDIDATE_PACKAGE_VERSION },
    ));
  }
  await writeFile(join(staging, 'manifest.json'), `${JSON.stringify({
    schemaVersion: 1,
    packageVersion: CANDIDATE_PACKAGE_VERSION,
    root: rootEntry,
    platforms,
  })}\n`);
  return { root, staging };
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
    createdAt: CREATED_AT,
    root: fixture.root,
  });

describe('candidate evidence records', () => {
  it('creates and verifies an exact retained alpha archive set', async () => {
    const fixture = await createReleaseFixture();
    const record = await createRecord(fixture);

    expect(record).toMatchObject({
      schemaVersion: 1,
      sourceRevision: SOURCE_REVISION,
      package: { name: 'ndarx', version: CANDIDATE_PACKAGE_VERSION },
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
      root: differentFixture.root,
      now: Date.parse(CREATED_AT),
    })).rejects.toThrow(/archive identities/);

    const platformFixture = await createReleaseFixture();
    const platformRecord = await createRecord(platformFixture);
    await writeFile(join(platformFixture.staging, platformRecord.archives[1].file), 'changed platform bytes');
    await expect(verifyCandidateRecord({
      record: platformRecord,
      releaseDirectory: 'release-packages',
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
    missingJob.jobs.pop();
    expect(() => validateCandidateRecord(missingJob, { now: Date.parse(CREATED_AT) }))
      .toThrow(/required entries/);

    const failedJob = structuredClone(record);
    failedJob.jobs[0].conclusion = 'failure';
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
    expect(() => validateCandidateWorkflowRun(workflowRun, {
      repository: 'valerypopoff/ndarx',
      runId: 1234,
      runAttempt: 2,
      sourceRevision: SOURCE_REVISION,
    })).not.toThrow();

    for (const [field, value, message] of [
      ['path', '.github/workflows/ci.yml@refs/heads/main', /release rehearsal/],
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
