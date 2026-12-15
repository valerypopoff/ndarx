#!/usr/bin/env node

/**
 * Create and verify the immutable evidence record that accompanies one
 * retained release archive set. This is intentionally separate from the
 * publish script: a record proves what was rehearsed, while publication must
 * only consume that already-proven evidence.
 */

import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';

import {
  BUILD_IDENTITY_SCHEMA,
  JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM,
  assertPathBelow,
  assertRealPathBelow,
  isFullGitSha,
} from './artifact-provenance.mjs';
import { readBoundedFile } from './bounded-evidence-file.mjs';
import { PLATFORM_PACKAGES, platformPackageName } from './package-contract.mjs';
import { assertRecoveryAlphaVersion } from './release-policy.mjs';
import { loadReleaseArchives } from './release-archives.mjs';
import {
  ALPHA_OBSERVATION_PROFILE,
  verifyCandidateObservationBundle,
} from './candidate-observations.mjs';

export const CANDIDATE_RECORD_SCHEMA = 2;
export const CANDIDATE_RECORD_RETENTION_DAYS = 30;
export const CANDIDATE_RELEASE_WORKFLOW = '.github/workflows/release.yml';
export const CANDIDATE_REQUIRED_JOBS = Object.freeze([
  'validate',
  'quality',
  'safety',
  'build-native',
  'build-wasm',
  'assemble-packages',
  'test-native',
  'test-native-macos-arm64',
  'test-native-linux-runtime',
  'test-packed-wasm',
  'test-temporary-registry',
  'candidate-observations',
]);
export const CANDIDATE_TOOLCHAIN = Object.freeze({
  node: '24',
  rust: '1.95.0',
  wasmPack: '0.13.1',
});

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const REPOSITORY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const ARCHIVE_FILE_PATTERN = /^[^/\\]+\.tgz$/;
const MAX_RECORD_BYTES = 1024 * 1024;
const RECORD_FIELDS = Object.freeze([
  'schemaVersion',
  'repository',
  'workflow',
  'sourceRevision',
  'package',
  'createdAt',
  'expiresAt',
  'toolchain',
  'manifest',
  'archives',
  'buildIdentity',
  'observations',
  'jobs',
]);

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const assertExactFields = (value, fields, label) => {
  if (!isRecord(value)) throw new Error(`${label} must be an object`);
  const actual = Object.keys(value).sort();
  const expected = [...fields].sort();
  if (!isDeepStrictEqual(actual, expected)) {
    throw new Error(`${label} fields must be exactly ${expected.join(', ')}`);
  }
};

const assertNonEmptyString = (value, label) => {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value;
};

const assertSafePositiveInteger = (value, label) => {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive safe integer`);
  }
  return value;
};

const assertExactIsoTimestamp = (value, label) => {
  const timestamp = assertNonEmptyString(value, label);
  const milliseconds = Date.parse(timestamp);
  if (!Number.isFinite(milliseconds) || new Date(milliseconds).toISOString() !== timestamp) {
    throw new Error(`${label} must be a canonical ISO-8601 timestamp`);
  }
  return milliseconds;
};

const archiveIdentity = (entry) => ({
  name: entry.name,
  file: entry.file,
  sha256: entry.sha256,
});

const expectedJobUrl = (repository, runId) =>
  `https://github.com/${repository}/actions/runs/${runId}`;

/**
 * Verify the GitHub API metadata for the run that supplied an artifact.
 * A candidate record is self-consistent by design, but promotion must also
 * prove that the referenced run was the dispatch-only rehearsal workflow.
 */
export const validateCandidateWorkflowRun = (workflowRun, {
  repository,
  runId,
  runAttempt,
  sourceRevision,
} = {}) => {
  if (!isRecord(workflowRun)) throw new Error('candidate workflow run must be an object');
  if (!REPOSITORY_PATTERN.test(repository)) {
    throw new Error('expected candidate workflow repository must be an owner/name identity');
  }
  assertSafePositiveInteger(runId, 'expected candidate workflow run ID');
  assertSafePositiveInteger(runAttempt, 'expected candidate workflow run attempt');
  if (!isFullGitSha(sourceRevision)) {
    throw new Error('expected candidate workflow source revision must be a lowercase full Git SHA');
  }
  if (workflowRun.id !== runId || workflowRun.run_attempt !== runAttempt) {
    throw new Error('GitHub workflow run ID or attempt does not match the requested candidate');
  }
  if (workflowRun.repository?.full_name !== repository) {
    throw new Error('GitHub workflow run repository does not match the requested candidate');
  }
  // The Actions run API also returns the plain repository-relative path.
  // Check the run's head SHA independently of any optional ref decoration.
  const [path, ref, extra] = typeof workflowRun.path === 'string' ? workflowRun.path.split('@') : [];
  if (path !== CANDIDATE_RELEASE_WORKFLOW || extra !== undefined
      || (ref !== undefined && !/^refs\/(heads|tags)\/\S+$/.test(ref))) {
    throw new Error('GitHub workflow run does not originate from the release rehearsal workflow');
  }
  if (workflowRun.event !== 'workflow_dispatch'
      || workflowRun.status !== 'completed'
      || workflowRun.conclusion !== 'success') {
    throw new Error('GitHub workflow run is not a completed successful manual rehearsal');
  }
  if (workflowRun.head_sha !== sourceRevision) {
    throw new Error('GitHub workflow run source revision does not match the checked-out tag');
  }
  if (workflowRun.html_url !== expectedJobUrl(repository, runId)) {
    throw new Error('GitHub workflow run URL does not match the requested candidate');
  }
  return workflowRun;
};

const assertValidBuildIdentity = (value, sourceRevision, label = 'build identity') => {
  assertExactFields(value, ['schemaVersion', 'sourceRevision', 'javascriptClosures'], label);
  if (value.schemaVersion !== BUILD_IDENTITY_SCHEMA) {
    throw new Error(`${label}.schemaVersion must equal ${BUILD_IDENTITY_SCHEMA}`);
  }
  if (!isFullGitSha(value.sourceRevision) || value.sourceRevision !== sourceRevision) {
    throw new Error(`${label}.sourceRevision must equal the candidate source revision`);
  }
  assertExactFields(value.javascriptClosures, ['stable', 'experimental', 'comparison'], `${label}.javascriptClosures`);
  for (const name of ['stable', 'experimental', 'comparison']) {
    const closure = value.javascriptClosures[name];
    assertExactFields(
      closure,
      ['algorithm', 'fileCount', 'totalSizeBytes', 'sha256'],
      `${label}.javascriptClosures.${name}`,
    );
    if (closure.algorithm !== JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM) {
      throw new Error(`${label}.javascriptClosures.${name} has an unsupported algorithm`);
    }
    if (!Number.isSafeInteger(closure.fileCount) || closure.fileCount <= 0
        || !Number.isSafeInteger(closure.totalSizeBytes) || closure.totalSizeBytes <= 0
        || !SHA256_PATTERN.test(closure.sha256)) {
      throw new Error(`${label}.javascriptClosures.${name} is incomplete or invalid`);
    }
  }
};

const assertValidJobs = (jobs, repository, runId) => {
  if (!Array.isArray(jobs) || jobs.length !== CANDIDATE_REQUIRED_JOBS.length) {
    throw new Error(`candidate jobs must contain exactly ${CANDIDATE_REQUIRED_JOBS.length} required entries`);
  }
  const expectedNames = [...CANDIDATE_REQUIRED_JOBS].sort();
  const actualNames = jobs.map((job) => job?.name).sort();
  if (!isDeepStrictEqual(actualNames, expectedNames)) {
    throw new Error('candidate jobs must name each required release prerequisite exactly once');
  }
  const expectedUrl = expectedJobUrl(repository, runId);
  for (const job of jobs) {
    assertExactFields(job, ['name', 'conclusion', 'url'], `candidate job ${job?.name ?? '(unknown)'}`);
    if (job.conclusion !== 'success') {
      throw new Error(`candidate job ${job.name} must conclude success`);
    }
    if (job.url !== expectedUrl) {
      throw new Error(`candidate job ${job.name} URL must bind repository and workflow run`);
    }
  }
};

const assertValidToolchain = (toolchain) => {
  assertExactFields(toolchain, Object.keys(CANDIDATE_TOOLCHAIN), 'candidate toolchain');
  if (!isDeepStrictEqual(toolchain, CANDIDATE_TOOLCHAIN)) {
    throw new Error('candidate toolchain does not match the reviewed release inputs');
  }
};

const assertArchiveEntries = (archives) => {
  if (!Array.isArray(archives) || archives.length !== 8) {
    throw new Error('candidate record must contain exactly one root and seven platform archives');
  }
  const names = archives.map((archive) => archive?.name);
  const files = archives.map((archive) => archive?.file);
  if (new Set(names).size !== archives.length || new Set(files).size !== archives.length) {
    throw new Error('candidate archive names and filenames must be unique');
  }
  const expectedNames = [
    'ndarx',
    ...PLATFORM_PACKAGES.map(({ target }) => platformPackageName('ndarx', target)),
  ].sort();
  const actualNames = [...names].sort();
  if (!isDeepStrictEqual(actualNames, expectedNames)) {
    throw new Error('candidate archives must name exactly the root and every declared platform package');
  }
  if (!isDeepStrictEqual(names, actualNames)) {
    throw new Error('candidate archives must be sorted by package name');
  }
  for (const archive of archives) {
    assertExactFields(archive, ['name', 'file', 'sha256'], `candidate archive ${archive?.name ?? '(unknown)'}`);
    if (!assertNonEmptyString(archive.name, 'candidate archive name')
        || !ARCHIVE_FILE_PATTERN.test(archive.file)
        || !SHA256_PATTERN.test(archive.sha256)) {
      throw new Error(`candidate archive ${archive.name} has an invalid identity`);
    }
  }
};

/** Validate a parsed candidate record before any archive or registry operation. */
export const validateCandidateRecord = (record, { now = Date.now() } = {}) => {
  assertExactFields(record, RECORD_FIELDS, 'candidate record');
  if (record.schemaVersion !== CANDIDATE_RECORD_SCHEMA) {
    if (record.schemaVersion === 1) {
      throw new Error('candidate record schema 1 predates retained observations; run a fresh release rehearsal before promotion');
    }
    throw new Error(`candidate record schemaVersion must equal ${CANDIDATE_RECORD_SCHEMA}`);
  }
  if (!REPOSITORY_PATTERN.test(record.repository)) {
    throw new Error('candidate record repository must be an owner/name identity');
  }
  assertExactFields(record.workflow, ['path', 'runId', 'runAttempt'], 'candidate workflow');
  if (record.workflow.path !== CANDIDATE_RELEASE_WORKFLOW) {
    throw new Error(`candidate workflow path must equal ${CANDIDATE_RELEASE_WORKFLOW}`);
  }
  const runId = assertSafePositiveInteger(record.workflow.runId, 'candidate workflow.runId');
  assertSafePositiveInteger(record.workflow.runAttempt, 'candidate workflow.runAttempt');
  if (!isFullGitSha(record.sourceRevision)) {
    throw new Error('candidate sourceRevision must be a lowercase full Git SHA');
  }
  assertExactFields(record.package, ['name', 'version'], 'candidate package');
  if (record.package.name !== 'ndarx') throw new Error('candidate package name must be ndarx');
  assertRecoveryAlphaVersion(record.package.version, 'candidate package version');
  const createdAt = assertExactIsoTimestamp(record.createdAt, 'candidate createdAt');
  const expiresAt = assertExactIsoTimestamp(record.expiresAt, 'candidate expiresAt');
  const expectedExpiry = createdAt + CANDIDATE_RECORD_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  if (expiresAt !== expectedExpiry) {
    throw new Error(`candidate expiry must be exactly ${CANDIDATE_RECORD_RETENTION_DAYS} days after creation`);
  }
  if (!Number.isFinite(now) || now < createdAt || now > expiresAt) {
    throw new Error('candidate evidence is not currently valid');
  }
  assertValidToolchain(record.toolchain);
  assertExactFields(record.manifest, ['file', 'sha256'], 'candidate manifest');
  if (record.manifest.file !== 'manifest.json' || !SHA256_PATTERN.test(record.manifest.sha256)) {
    throw new Error('candidate manifest must name manifest.json with a lowercase SHA-256');
  }
  assertArchiveEntries(record.archives);
  assertValidBuildIdentity(record.buildIdentity, record.sourceRevision);
  assertExactFields(record.observations, ['profile', 'manifest'], 'candidate observations');
  if (record.observations.profile !== ALPHA_OBSERVATION_PROFILE) {
    throw new Error(`candidate observations profile must equal ${ALPHA_OBSERVATION_PROFILE}`);
  }
  assertExactFields(record.observations.manifest, ['file', 'sha256'], 'candidate observation manifest');
  if (record.observations.manifest.file !== 'manifest.json'
      || !SHA256_PATTERN.test(record.observations.manifest.sha256)) {
    throw new Error('candidate observation manifest must name manifest.json with a lowercase SHA-256');
  }
  assertValidJobs(record.jobs, record.repository, runId);
  return record;
};

const normalizeReleaseDirectory = (root, releaseDirectory) => {
  const candidate = assertPathBelow(root, resolve(root, releaseDirectory), 'release directory');
  return assertRealPathBelow(root, candidate, 'release directory');
};

const archiveIdentitiesFromRelease = (archives) => [
  archiveIdentity(archives.manifest.root),
  ...archives.manifest.platforms.map(archiveIdentity),
].sort((left, right) => left.name.localeCompare(right.name));

/**
 * Create a record from a locally retained, already validated archive tree.
 * The record copies identities from `loadReleaseArchives`; callers cannot
 * provide archive hashes, package names, or the packaged build sidecar.
 */
export const createCandidateRecord = async ({
  releaseDirectory,
  repository,
  sourceRevision,
  runId,
  runAttempt,
  jobs,
  observationsDirectory,
  createdAt = new Date().toISOString(),
  root = process.cwd(),
} = {}) => {
  const normalizedRoot = resolve(root);
  const stagingDirectory = normalizeReleaseDirectory(normalizedRoot, releaseDirectory);
  const archives = await loadReleaseArchives(stagingDirectory, { root: normalizedRoot });
  assertRecoveryAlphaVersion(archives.rootPackage.version, 'retained candidate package version');
  const buildIdentity = archives.rootBuildIdentity;
  const created = assertExactIsoTimestamp(createdAt, 'candidate createdAt');
  const manifestSha256 = archives.manifestSha256;
  const observation = await verifyCandidateObservationBundle({
    observationsDirectory,
    root: normalizedRoot,
    expected: {
      repository,
      sourceRevision,
      packageIdentity: { name: archives.rootPackage.name, version: archives.rootPackage.version },
      runId,
      runAttempt,
      manifestSha256,
      buildIdentity,
    },
  });
  if (Date.parse(observation.manifest.collection.completedAt) > created) {
    throw new Error('candidate observations must complete no later than candidate creation');
  }
  const record = {
    schemaVersion: CANDIDATE_RECORD_SCHEMA,
    repository,
    workflow: {
      path: CANDIDATE_RELEASE_WORKFLOW,
      runId,
      runAttempt,
    },
    sourceRevision,
    package: {
      name: archives.rootPackage.name,
      version: archives.rootPackage.version,
    },
    createdAt,
    expiresAt: new Date(created + CANDIDATE_RECORD_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString(),
    toolchain: { ...CANDIDATE_TOOLCHAIN },
    manifest: {
      file: 'manifest.json',
      sha256: manifestSha256,
    },
    archives: archiveIdentitiesFromRelease(archives),
    buildIdentity,
    observations: {
      profile: observation.manifest.profile,
      manifest: {
        file: 'manifest.json',
        sha256: observation.manifestSha256,
      },
    },
    jobs,
  };
  return validateCandidateRecord(record, { now: created });
};

const assertExpected = (record, expected) => {
  const comparisons = [
    ['repository', record.repository, expected.repository],
    ['source revision', record.sourceRevision, expected.sourceRevision],
    ['workflow run ID', record.workflow.runId, expected.runId],
    ['workflow run attempt', record.workflow.runAttempt, expected.runAttempt],
    ['manifest SHA-256', record.manifest.sha256, expected.manifestSha256],
    ['observation manifest SHA-256', record.observations.manifest.sha256, expected.observationsSha256],
  ];
  for (const [label, actual, wanted] of comparisons) {
    if (wanted !== undefined && actual !== wanted) {
      throw new Error(`candidate ${label} does not match the requested promotion input`);
    }
  }
};

/** Revalidate a record against the exact retained archive bytes it names. */
export const verifyCandidateRecord = async ({
  record,
  releaseDirectory,
  observationsDirectory,
  root = process.cwd(),
  now = Date.now(),
  expected = {},
} = {}) => {
  validateCandidateRecord(record, { now });
  assertExpected(record, expected);
  const normalizedRoot = resolve(root);
  const stagingDirectory = normalizeReleaseDirectory(normalizedRoot, releaseDirectory);
  const archives = await loadReleaseArchives(stagingDirectory, { root: normalizedRoot });
  const actualManifestSha256 = archives.manifestSha256;
  if (actualManifestSha256 !== record.manifest.sha256) {
    throw new Error('retained manifest SHA-256 does not match the candidate record');
  }
  if (archives.rootPackage.name !== record.package.name
      || archives.rootPackage.version !== record.package.version) {
    throw new Error('retained package identity does not match the candidate record');
  }
  const actualArchives = archiveIdentitiesFromRelease(archives);
  if (!isDeepStrictEqual(actualArchives, record.archives)) {
    throw new Error('retained archive identities do not match the candidate record');
  }
  const actualBuildIdentity = archives.rootBuildIdentity;
  if (!isDeepStrictEqual(actualBuildIdentity, record.buildIdentity)) {
    throw new Error('retained root build identity does not match the candidate record');
  }
  assertValidBuildIdentity(actualBuildIdentity, record.sourceRevision, 'retained root build identity');
  const observation = await verifyCandidateObservationBundle({
    observationsDirectory,
    root: normalizedRoot,
    expected: {
      repository: record.repository,
      sourceRevision: record.sourceRevision,
      packageIdentity: record.package,
      runId: record.workflow.runId,
      runAttempt: record.workflow.runAttempt,
      manifestSha256: actualManifestSha256,
      buildIdentity: actualBuildIdentity,
    },
  });
  if (observation.manifestSha256 !== record.observations.manifest.sha256) {
    throw new Error('retained observation manifest SHA-256 does not match the candidate record');
  }
  if (Date.parse(observation.manifest.collection.completedAt) > Date.parse(record.createdAt)) {
    throw new Error('retained observations complete after candidate creation');
  }
  return Object.freeze({
    record,
    stagingDirectory,
    manifestSha256: actualManifestSha256,
    observationsSha256: observation.manifestSha256,
    // In-memory descriptors for downstream verification. Never extend schema 2.
    rootRuntimeArtifacts: archives.rootRuntimeArtifacts,
    platformNativeArtifacts: archives.platformNativeArtifacts,
  });
};

export const readCandidateRecord = async (path, { root = process.cwd() } = {}) => {
  const normalizedRoot = resolve(root);
  const recordPath = assertPathBelow(
    normalizedRoot,
    resolve(normalizedRoot, path),
    'candidate record',
  );
  const bytes = await readBoundedFile(normalizedRoot, recordPath, MAX_RECORD_BYTES);
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
  } catch (error) {
    throw new Error(`candidate record must contain valid JSON encoded as UTF-8: ${error.message}`);
  }
};

const writeRecordAtomically = async (root, output, record) => {
  const path = assertPathBelow(root, resolve(root, output), 'candidate record output');
  await mkdir(dirname(path), { recursive: true });
  assertRealPathBelow(root, dirname(path), 'candidate record output directory');
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
};

const CLI_ARGUMENTS = Object.freeze({
  create: Object.freeze([
    'release-directory',
    'output',
    'repository',
    'source-revision',
    'run-id',
    'run-attempt',
    'jobs',
    'observations-directory',
    'created-at',
  ]),
  verify: Object.freeze([
    'record',
    'release-directory',
    'repository',
    'source-revision',
    'run-id',
    'run-attempt',
    'manifest-sha256',
    'observations-directory',
    'observations-sha256',
  ]),
});

export const parseCandidateRecordArgs = (args) => {
  const [command, ...rest] = args;
  if (command !== 'create' && command !== 'verify') {
    throw new Error('Usage: candidate-record.mjs <create|verify> --key value');
  }
  const values = {};
  for (let index = 0; index < rest.length; index += 2) {
    const key = rest[index];
    const value = rest[index + 1];
    if (!key?.startsWith('--') || value === undefined) {
      throw new Error('candidate-record arguments must be unique --key value pairs');
    }
    const name = key.slice(2);
    if (Object.hasOwn(values, name)) {
      throw new Error('candidate-record arguments must be unique --key value pairs');
    }
    if (!CLI_ARGUMENTS[command].includes(name)) {
      throw new Error(`Unsupported candidate-record argument --${name}`);
    }
    values[name] = value;
  }
  return { command, values };
};

const requiredArgument = (values, key) => {
  const value = values[key];
  if (typeof value !== 'string' || value.length === 0) throw new Error(`Missing --${key}`);
  return value;
};

const parsePositiveIntegerArgument = (values, key) => {
  const value = requiredArgument(values, key);
  if (!/^\d+$/.test(value)) throw new Error(`--${key} must be a positive safe integer`);
  return assertSafePositiveInteger(Number(value), `--${key}`);
};

async function main() {
  const { command, values } = parseCandidateRecordArgs(process.argv.slice(2));
  const root = process.cwd();
  const releaseDirectory = requiredArgument(values, 'release-directory');
  if (command === 'create') {
    const jobs = await readCandidateRecord(requiredArgument(values, 'jobs'));
    if (!Array.isArray(jobs)) throw new Error('--jobs must name a JSON array of prerequisite jobs');
    const record = await createCandidateRecord({
      releaseDirectory,
      repository: requiredArgument(values, 'repository'),
      sourceRevision: requiredArgument(values, 'source-revision'),
      runId: parsePositiveIntegerArgument(values, 'run-id'),
      runAttempt: parsePositiveIntegerArgument(values, 'run-attempt'),
      jobs,
      observationsDirectory: requiredArgument(values, 'observations-directory'),
      ...(values['created-at'] ? { createdAt: values['created-at'] } : {}),
      root,
    });
    await writeRecordAtomically(root, requiredArgument(values, 'output'), record);
    console.log(`Created candidate evidence record for ${record.package.name}@${record.package.version}.`);
    return;
  }
  const record = await readCandidateRecord(requiredArgument(values, 'record'), { root });
  const expected = {
    ...(values.repository ? { repository: values.repository } : {}),
    ...(values['source-revision'] ? { sourceRevision: values['source-revision'] } : {}),
    ...(values['run-id'] ? { runId: parsePositiveIntegerArgument(values, 'run-id') } : {}),
    ...(values['run-attempt'] ? { runAttempt: parsePositiveIntegerArgument(values, 'run-attempt') } : {}),
    ...(values['manifest-sha256'] ? { manifestSha256: values['manifest-sha256'] } : {}),
    ...(values['observations-sha256'] ? { observationsSha256: values['observations-sha256'] } : {}),
  };
  const verified = await verifyCandidateRecord({
    record,
    releaseDirectory,
    observationsDirectory: requiredArgument(values, 'observations-directory'),
    expected,
    root,
  });
  console.log(`Verified candidate evidence for ${verified.record.sourceRevision}.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Candidate record failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
