#!/usr/bin/env node

/** Collect the fixed alpha observation profile from one immutable archive set. */

import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import { assertPathBelow, assertRealPathBelow, isFullGitSha } from './artifact-provenance.mjs';
import { BENCHMARK_THREAD_ENV_KEYS } from '../benchmarks/environment.mjs';
import {
  ALPHA_OBSERVATION_REPORTS,
  createCandidateObservationManifest,
  validateCandidateObservationReport,
  verifyCandidateObservationBundle,
} from './candidate-observations.mjs';
import { runRetainedBenchmark } from './benchmark-retained-package.mjs';
import { readRootArchiveBuildIdentity } from './npm-archive.mjs';
import { loadReleaseArchives } from './release-archives.mjs';

const REPOSITORY = /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const positiveInteger = (value, label) => {
  if (!/^[1-9]\d*$/.test(String(value))) throw new Error(`${label} must be a positive decimal integer`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`${label} must be a safe integer`);
  return parsed;
};
const sha256 = async (path) => createHash('sha256').update(await readFile(path)).digest('hex');
const boundedFailureMessage = (error) => String(error instanceof Error ? error.message : error)
  .slice(0, 4 * 1024);

export const CANDIDATE_OBSERVATION_TIMEOUT_MINUTES = 90;

export function parseCandidateObservationArgs(args) {
  const values = {};
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index];
    const value = args[index + 1];
    if (!key?.startsWith('--') || value === undefined) {
      throw new Error('candidate observation arguments must be unique --key value pairs');
    }
    const name = key.slice(2);
    if (Object.hasOwn(values, name)) {
      throw new Error('candidate observation arguments must be unique --key value pairs');
    }
    if (!['release-directory', 'output-directory', 'repository', 'source-revision', 'run-id', 'run-attempt'].includes(name)) {
      throw new Error(`Unsupported candidate observation argument --${name}`);
    }
    values[name] = value;
  }
  for (const key of ['release-directory', 'output-directory', 'repository', 'source-revision', 'run-id', 'run-attempt']) {
    if (!values[key]) throw new Error(`Missing --${key}`);
  }
  if (!REPOSITORY.test(values.repository)) throw new Error('--repository must be an owner/name identity');
  if (!isFullGitSha(values['source-revision'])) throw new Error('--source-revision must be a lowercase full Git SHA');
  return {
    releaseDirectory: values['release-directory'],
    outputDirectory: values['output-directory'],
    repository: values.repository,
    sourceRevision: values['source-revision'],
    runId: positiveInteger(values['run-id'], '--run-id'),
    runAttempt: positiveInteger(values['run-attempt'], '--run-attempt'),
  };
}

const outputPathFor = (directory, id) => resolve(
  directory,
  ALPHA_OBSERVATION_REPORTS.find((entry) => entry.id === id).file,
);

async function writeAtomically(path, contents) {
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(temporary, contents, 'utf8');
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

const assertCollectorOptions = (options) => {
  if (!options || typeof options !== 'object') throw new Error('candidate observation options must be an object');
  for (const key of ['releaseDirectory', 'outputDirectory']) {
    if (typeof options[key] !== 'string' || options[key].length === 0) {
      throw new Error(`candidate observation ${key} must be a non-empty path`);
    }
  }
  if (!REPOSITORY.test(options.repository)) throw new Error('candidate observation repository must be an owner/name identity');
  if (!isFullGitSha(options.sourceRevision)) throw new Error('candidate observation sourceRevision must be a lowercase full Git SHA');
  for (const key of ['runId', 'runAttempt']) positiveInteger(options[key], `candidate observation ${key}`);
};

/** Run the profile and seal one portable observations directory. */
export async function collectCandidateObservations(options, {
  root = process.cwd(),
  runRetained = runRetainedBenchmark,
  loadArchives = loadReleaseArchives,
  readBuildIdentity = readRootArchiveBuildIdentity,
  now = () => new Date().toISOString(),
  environment = process.env,
} = {}) {
  assertCollectorOptions(options);
  const normalizedRoot = resolve(root);
  const outputDirectory = assertPathBelow(
    normalizedRoot,
    resolve(normalizedRoot, options.outputDirectory),
    'observation output directory',
  );
  const outputParent = dirname(outputDirectory);
  await mkdir(outputParent, { recursive: true });
  assertRealPathBelow(normalizedRoot, outputParent, 'observation output parent');
  try {
    await mkdir(outputDirectory);
  } catch (error) {
    if (error?.code === 'EEXIST') throw new Error('observation output directory must be fresh and empty');
    throw error;
  }
  const startedAt = now();
  const cleanEnvironment = { ...environment };
  delete cleanEnvironment.NDARX_FORCE_WASM;
  const fixedThreadEnvironment = {
    ...cleanEnvironment,
    ...Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, '1'])),
  };
  try {
    const archives = await loadArchives(options.releaseDirectory, { root: normalizedRoot });
    const manifestSha256 = await sha256(resolve(archives.stagingDirectory, 'manifest.json'));
    const buildIdentity = await readBuildIdentity(archives.rootTarball);
    if (archives.rootPackage.name !== 'ndarx' || buildIdentity?.sourceRevision !== options.sourceRevision) {
      throw new Error('retained archive identity does not match the requested source revision');
    }
    const reportContext = {
      sourceRevision: options.sourceRevision,
      packageIdentity: { name: archives.rootPackage.name, version: archives.rootPackage.version },
      manifestSha256,
      buildIdentity,
    };
    const common = {
      releaseDirectory: archives.stagingDirectory,
      root: normalizedRoot,
    };
    const reports = {};
    const runAndValidate = async ({ id, suite, passthrough, environment: childEnvironment }) => {
      await runRetained({ ...common, suite, passthrough }, {
        root: normalizedRoot,
        environment: childEnvironment,
      });
      const bytes = await readFile(outputPathFor(outputDirectory, id));
      const report = await validateCandidateObservationReport(id, bytes, reportContext);
      reports[id] = { bytes };
      return report;
    };
    const fixed = await runAndValidate({
      id: 'comparison-fixed-1',
      suite: 'comparison',
      passthrough: ['--threads', '1', '--output', outputPathFor(outputDirectory, 'comparison-fixed-1')],
      environment: fixedThreadEnvironment,
    });
    await runAndValidate({
      id: 'comparison-inherited',
      suite: 'comparison',
      passthrough: ['--threads', 'inherited', '--output', outputPathFor(outputDirectory, 'comparison-inherited')],
      environment: cleanEnvironment,
    });
    await mkdir(resolve(outputDirectory, 'diagnostics'));
    await runAndValidate({
      id: 'native-wasm-fixed-1',
      suite: 'wasm',
      passthrough: [
        '--threads', '1', '--samples', '4',
        '--json', outputPathFor(outputDirectory, 'native-wasm-fixed-1'),
        '--out', resolve(outputDirectory, 'diagnostics', 'native-wasm.fixed-1.md'),
      ],
      environment: fixedThreadEnvironment,
    });
    await runAndValidate({
      id: 'memory-native',
      suite: 'memory',
      passthrough: ['--json', outputPathFor(outputDirectory, 'memory-native')],
      environment: fixedThreadEnvironment,
    });
    // The reports attest to the archive set that was installed at the start of
    // collection. Re-read the complete set before sealing so a changed archive
    // cannot inherit observations from the earlier bytes.
    const finalArchives = await loadArchives(options.releaseDirectory, { root: normalizedRoot });
    const finalManifestSha256 = await sha256(resolve(finalArchives.stagingDirectory, 'manifest.json'));
    const finalBuildIdentity = await readBuildIdentity(finalArchives.rootTarball);
    if (finalManifestSha256 !== manifestSha256
        || !isDeepStrictEqual(finalArchives.rootPackage, archives.rootPackage)
        || !isDeepStrictEqual(finalBuildIdentity, buildIdentity)) {
      throw new Error('retained archives changed while candidate observations were collected');
    }
    const completedAt = now();
    const manifest = createCandidateObservationManifest({
      candidate: {
        repository: options.repository,
        sourceRevision: options.sourceRevision,
        package: { name: archives.rootPackage.name, version: archives.rootPackage.version },
        workflow: { runId: options.runId, runAttempt: options.runAttempt },
        archiveManifestSha256: manifestSha256,
      },
      host: {
        platform: fixed.environment?.platform,
        arch: fixed.environment?.arch,
        os: fixed.environment?.os,
        cpuModel: fixed.environment?.cpuModel,
        logicalCpuCount: fixed.environment?.logicalCpuCount,
        totalMemoryBytes: fixed.environment?.totalMemoryBytes,
        node: fixed.environment?.node,
      },
      reports,
      startedAt,
      completedAt,
    });
    await writeAtomically(resolve(outputDirectory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    return await verifyCandidateObservationBundle({
      observationsDirectory: outputDirectory,
      root: normalizedRoot,
      expected: {
        repository: options.repository,
        sourceRevision: options.sourceRevision,
        packageIdentity: { name: archives.rootPackage.name, version: archives.rootPackage.version },
        runId: options.runId,
        runAttempt: options.runAttempt,
        manifestSha256,
        buildIdentity,
      },
    });
  } catch (error) {
    await writeFile(resolve(outputDirectory, 'collection.failed.json'), `${JSON.stringify({
      startedAt,
      failedAt: now(),
      error: boundedFailureMessage(error),
    }, null, 2)}\n`, 'utf8');
    throw error;
  }
}

async function main() {
  if (process.argv.includes('--help')) {
    process.stdout.write('Usage: collect-candidate-observations.mjs --release-directory <dir> --output-directory <dir> --repository <owner/name> --source-revision <sha> --run-id <id> --run-attempt <attempt>\n');
    return;
  }
  const options = parseCandidateObservationArgs(process.argv.slice(2));
  const observation = await collectCandidateObservations(options);
  process.stdout.write(`Candidate observations sealed: ${observation.manifestSha256}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Candidate observation collection failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
