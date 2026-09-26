#!/usr/bin/env node

import { existsSync } from 'node:fs';
import {
  copyFile,
  mkdir,
  mkdtemp,
  rm,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import {
  assertRealPathBelow,
  resolveNdarxPackageRoot,
} from './artifact-provenance.mjs';
import {
  currentPlatformTarget,
  nativeBinaryName,
  platformPackageName,
} from './package-contract.mjs';
import { loadReleaseArchives } from './release-archives.mjs';
import { runBoundedCommand } from './run-bounded-command.mjs';
import { getPhysicalTemporaryDirectory } from './physical-temporary-directory.mjs';
import { assertDirectoryChain } from './bounded-evidence-file.mjs';
import { evidencePathState, sameEvidenceIdentity } from './evidence-file-identity.mjs';

function usage() {
  return `Usage: node scripts/benchmark-retained-package.mjs [options] [-- benchmark options]

Options:
  --release-directory <path>  Retained archive directory (default: release-packages)
  --suite <comparison|wasm|memory|workflow>  Runner (workflow is report-only)
  --help                      Show this message

The archive set is validated before npm runs. The selected root and native
platform archive are installed into a disposable consumer; reports receive its
installed ndarx directory through --package-root and cannot load checkout dist.
`;
}

export function parseRetainedBenchmarkArgs(args) {
  if (!Array.isArray(args) || args.some((argument) => typeof argument !== 'string' || argument.includes('\0'))) {
    throw new Error('retained benchmark arguments must be an array of strings without NUL bytes');
  }
  const options = {
    releaseDirectory: 'release-packages',
    suite: 'comparison',
    passthrough: [],
  };
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { ...options, help: true };
  const seen = new Set();
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--') {
      options.passthrough = args.slice(index + 1);
      break;
    }
    if (arg === '--help' || arg === '-h') throw new Error('--help must be used alone');
    if (seen.has(arg)) throw new Error(`duplicate retained benchmark option ${arg}`);
    seen.add(arg);
    if (arg === '--release-directory') {
      const value = args[index + 1];
      if (!value?.trim() || value.startsWith('--') || value === '-h') {
        throw new Error('--release-directory requires a path');
      }
      options.releaseDirectory = value;
      index += 1;
    } else if (arg === '--suite') {
      const value = args[index + 1];
      if (!['comparison', 'wasm', 'memory', 'workflow'].includes(value)) {
        throw new Error('--suite must be comparison, wasm, memory, or workflow');
      }
      options.suite = value;
      index += 1;
    } else {
      throw new Error(`unknown option ${arg}; put benchmark options after --`);
    }
  }
  validateRetainedBenchmarkOptions(options);
  return options;
}

const resolveNpmCli = () => {
  const executableDirectory = dirname(process.execPath);
  const candidates = [
    process.env.npm_execpath,
    join(executableDirectory, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    resolve(executableDirectory, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  const npmCli = candidates.find((candidate) => candidate && existsSync(candidate));
  if (!npmCli) {
    throw new Error('Could not locate npm-cli.js. Run this command through npm run bench:retained.');
  }
  return npmCli;
};

function validateRetainedBenchmarkOptions(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)
      || !['comparison', 'wasm', 'memory', 'workflow'].includes(options.suite)) {
    throw new Error('retained benchmark suite must be comparison, wasm, memory, or workflow');
  }
  if (typeof options.releaseDirectory !== 'string' || !options.releaseDirectory.trim()
      || options.releaseDirectory.includes('\0')) {
    throw new Error('retained benchmark releaseDirectory must be a non-empty path without NUL bytes');
  }
  if (options.help !== undefined && options.help !== false) {
    throw new Error('help must be handled without running a retained benchmark');
  }
  if (!Array.isArray(options.passthrough)) {
    throw new Error('retained benchmark passthrough arguments must be an array');
  }
  for (const argument of options.passthrough) {
    if (typeof argument !== 'string' || argument.includes('\0')) {
      throw new Error('retained benchmark passthrough arguments must be strings without NUL bytes');
    }
    if (/^--(?:package-root|release-provenance)(?:=|$)/.test(argument)
        || (options.suite === 'workflow' && /^--worker(?:=|$)/.test(argument))) {
      throw new Error(`${argument} is owned by the retained-package runner and cannot be passed after --`);
    }
  }
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    const error = new Error('retained benchmark cancelled');
    error.code = 'ABORT_ERR';
    throw error;
  }
}

const asError = (value) => value instanceof Error ? value : new Error(String(value), { cause: value });

function assertSuccessfulCommandResult(result, label = 'retained producer') {
  // Old fixture runners returned void. They remain usable for boundary tests,
  // but cannot produce the execution receipt a protected collector requires.
  if (result === undefined) return;
  if (result?.status !== 0 || result?.signal !== null) {
    const error = new Error(`${label} did not complete successfully (${result?.signal ?? result?.status ?? 'missing status'})`);
    Object.assign(error, {
      code: result?.signal || 'COMMAND_FAILED',
      status: result?.status,
      signal: result?.signal,
      stdout: result?.stdout ?? '',
      stderr: result?.stderr ?? '',
      execution: result?.execution ?? null,
    });
    throw error;
  }
  if (result.execution != null && (result.execution.status !== result.status
      || result.execution.signal !== result.signal)) {
    const error = new Error(`${label} execution receipt disagrees with its command result`);
    error.code = 'INVALID_COMMAND_RECEIPT';
    throw error;
  }
}

async function prepareInstalledConsumer({
  archives,
  target,
  temporaryRoot,
  commandRunner = runBoundedCommand,
  npmCli = resolveNpmCli(),
  environment = process.env,
  signal,
  stdio = 'inherit',
  maxBuffer = 16 * 1024 * 1024,
}) {
  const consumer = join(temporaryRoot, 'consumer');
  await mkdir(consumer);
  await writeFile(
    join(consumer, 'package.json'),
    `${JSON.stringify({ private: true, type: 'commonjs' }, null, 2)}\n`,
    'utf8',
  );
  const platformTarball = archives.platformTarballs.get(target);
  const installResult = await commandRunner(process.execPath, [
    npmCli,
    'install',
    '--ignore-scripts',
    '--omit=optional',
    '--no-audit',
    '--no-fund',
    '--no-package-lock',
    archives.rootTarball,
    platformTarball,
  ], { cwd: consumer, env: environment, timeout: 5 * 60 * 1000, signal, stdio, maxBuffer });
  assertSuccessfulCommandResult(installResult, 'retained installer');

  const packageRoot = join(consumer, 'node_modules', archives.rootPackage.name);
  const platformPackage = platformPackageName(archives.rootPackage.name, target);
  const binary = nativeBinaryName(target);
  const installedPlatformBinary = join(consumer, 'node_modules', platformPackage, binary);
  const localBinary = join(packageRoot, binary);
  await copyFile(installedPlatformBinary, localBinary);
  // The generated native loader prefers a colocated binary. Removing the
  // sibling optional package means every loaded benchmark artifact remains
  // below --package-root while retaining the exact validated bytes.
  await rm(join(consumer, 'node_modules', platformPackage), { recursive: true, force: true });
  return packageRoot;
}

export async function runRetainedBenchmark(options, {
  root = process.cwd(),
  loadArchives = loadReleaseArchives,
  targetForHost = currentPlatformTarget,
  createTemporaryRoot = (prefix) => mkdtemp(prefix),
  prepareConsumer = prepareInstalledConsumer,
  commandRunner = runBoundedCommand,
  afterProducer,
  remove = rm,
  write = writeFile,
  environment = process.env,
  signal,
  stdio = 'inherit',
  maxBuffer = 16 * 1024 * 1024,
} = {}) {
  validateRetainedBenchmarkOptions(options);
  if (!['inherit', 'pipe'].includes(stdio)) throw new Error('retained benchmark stdio must be inherit or pipe');
  if (!Number.isSafeInteger(maxBuffer) || maxBuffer <= 0) {
    throw new Error('retained benchmark maxBuffer must be a positive integer');
  }
  if (afterProducer !== undefined && typeof afterProducer !== 'function') {
    throw new Error('retained benchmark afterProducer must be a function');
  }
  if (signal !== undefined && (typeof signal?.aborted !== 'boolean'
      || typeof signal?.addEventListener !== 'function'
      || typeof signal?.removeEventListener !== 'function')) {
    throw new Error('retained benchmark signal must be an AbortSignal');
  }
  // Do not let a caller mutate validated provenance ownership while async
  // archive validation or installation is in progress.
  const { releaseDirectory, suite } = options;
  const passthrough = [...options.passthrough];
  const childEnvironment = { ...environment };
  const benchmarkRoot = resolve(root);
  throwIfAborted(signal);
  const archives = await loadArchives(releaseDirectory, { root: benchmarkRoot });
  throwIfAborted(signal);
  const manifestSha256 = archives.manifestSha256;
  const buildIdentity = archives.rootBuildIdentity;
  if (typeof manifestSha256 !== 'string' || !/^[a-f\d]{64}$/.test(manifestSha256)) {
    throw new Error('validated retained archives must provide a lowercase manifest SHA-256 snapshot');
  }
  const target = targetForHost();
  const platformTarball = archives.platformTarballs.get(target);
  if (!platformTarball) throw new Error(`retained archives do not contain ${target}`);
  const platformEntry = archives.manifest.platforms.find((entry) => entry.target === target);
  if (!platformEntry) throw new Error(`retained manifest does not describe ${target}`);

  const temporaryRoot = await createTemporaryRoot(join(getPhysicalTemporaryDirectory(), 'ndarx-retained-benchmark-'));
  let temporaryIdentity;
  const assertTemporaryOwned = () => {
    assertDirectoryChain(temporaryRoot);
    if (!sameEvidenceIdentity(temporaryIdentity, evidencePathState(temporaryRoot))) {
      throw new Error(`retained temporary directory identity changed; replacement must remain untouched: ${temporaryRoot}`);
    }
  };
  let failure = null;
  let receipt;
  let consumerCleanupComplete = false;
  try {
    assertDirectoryChain(temporaryRoot);
    temporaryIdentity = evidencePathState(temporaryRoot);
    throwIfAborted(signal);
    const preparedPackageRoot = await prepareConsumer({
      archives,
      target,
      temporaryRoot,
      commandRunner,
      environment: childEnvironment,
      signal,
      stdio,
      maxBuffer,
    });
    throwIfAborted(signal);
    assertTemporaryOwned();
    assertRealPathBelow(temporaryRoot, preparedPackageRoot, 'installed package root');
    const packageSource = resolveNdarxPackageRoot(preparedPackageRoot, { requireWasm: true });
    if (packageSource.packageMetadata.name !== archives.rootPackage.name
        || packageSource.packageMetadata.version !== archives.rootPackage.version) {
      throw new Error('installed package identity does not match the retained root archive');
    }
    const packageRoot = packageSource.root;

    const provenancePath = join(packageRoot, 'benchmark-release-provenance.json');
    await write(provenancePath, `${JSON.stringify({
      schemaVersion: 1,
      packageRoot,
      packageIdentity: {
        name: archives.rootPackage.name,
        version: archives.rootPackage.version,
      },
      manifestSha256,
      archives: [
        {
          name: archives.manifest.root.name,
          file: archives.manifest.root.file,
          sha256: archives.manifest.root.sha256,
        },
        {
          name: platformEntry.name,
          file: platformEntry.file,
          sha256: platformEntry.sha256,
        },
      ],
    }, null, 2)}\n`, 'utf8');

    const common = ['--package-root', packageRoot, '--release-provenance', provenancePath];
    const profile = {
      comparison: { file: 'comparison-report.mjs', timeout: 20 * 60 * 1000, exposeGc: true },
      wasm: { file: 'wasm-report.mjs', timeout: 10 * 60 * 1000, exposeGc: false },
      memory: { file: 'memory-check.mjs', timeout: 5 * 60 * 1000, exposeGc: true },
      workflow: { file: 'workflow-diagnostics.mjs', timeout: 90 * 60 * 1000, exposeGc: true },
    }[suite];
    const entrypoint = join(benchmarkRoot, 'benchmarks', profile.file);
    const args = [...(profile.exposeGc ? ['--expose-gc'] : []), entrypoint, ...common, ...passthrough];
    throwIfAborted(signal);
    assertTemporaryOwned();
    const commandResult = await commandRunner(process.execPath, [...args], {
      cwd: benchmarkRoot, env: childEnvironment, timeout: profile.timeout, signal, stdio, maxBuffer,
    });
    assertSuccessfulCommandResult(commandResult);
    receipt = {
      schemaVersion: 1,
      suite,
      target,
      packageIdentity: { name: archives.rootPackage.name, version: archives.rootPackage.version },
      archiveManifestSha256: manifestSha256,
      packageRoot,
      producer: {
        command: process.execPath,
        entrypoint,
        args,
        // Legacy injected runners may return nothing. Protected collectors must
        // reject absent receipts; this is never filled from report declarations.
        execution: commandResult?.execution ?? null,
        stdout: commandResult?.stdout ?? '',
        stderr: commandResult?.stderr ?? '',
      },
    };
    throwIfAborted(signal);
    assertTemporaryOwned();
    if (afterProducer) {
      // Let collectors bind the completed report to installed artifact bytes
      // while the disposable consumer still exists. This is injection-only:
      // hook completion never bypasses cancellation or consumer cleanup.
      await afterProducer({
        suite, packageRoot, archives, buildIdentity, manifestSha256, target,
        producer: { command: process.execPath, entrypoint, args: [...args], result: commandResult },
        signal,
      });
      throwIfAborted(signal);
    }
  } catch (error) {
    failure = asError(error);
  }
  if (failure?.cleanupComplete === false) {
    failure.consumerCleanupComplete = false;
    failure.message += `; retained consumer preserved at ${temporaryRoot}`;
  } else {
    try {
      // Never recursively remove a replacement that appeared while an awaited
      // installer, producer or inspection hook owned this temporary pathname.
      assertTemporaryOwned();
      await remove(temporaryRoot, { recursive: true, force: true });
      consumerCleanupComplete = true;
    } catch (error) {
      const cleanupError = asError(error);
      if (failure) {
        failure.cleanupError = cleanupError;
        failure.message += `; retained consumer cleanup failed: ${cleanupError.message}`;
      } else failure = cleanupError;
      failure.consumerCleanupComplete = false;
      failure.message += `; retained consumer preserved at ${temporaryRoot}`;
    }
  }
  if (!failure) {
    // An abort during asynchronous consumer removal must not produce success.
    try { throwIfAborted(signal); } catch (error) { failure = asError(error); }
  }
  if (failure) {
    failure.consumerCleanupComplete = consumerCleanupComplete;
    if (!Object.hasOwn(failure, 'execution') && receipt?.producer.execution) {
      failure.execution = receipt.producer.execution;
    }
    throw failure;
  }
  return { ...receipt, consumerCleanupComplete: true };
}

export async function runRetainedBenchmarkCli(args, {
  runBenchmark = runRetainedBenchmark,
  signals = process,
  writeHelp = (text) => process.stdout.write(text),
} = {}) {
  const options = parseRetainedBenchmarkArgs(args);
  if (options.help) {
    writeHelp(usage());
    return;
  }
  // Keep cancellation active between archive/installation/producer/cleanup
  // phases, not only while runBoundedCommand owns a live child process.
  const controller = new AbortController();
  const cancel = (code) => {
    const reason = Object.assign(new Error(`retained benchmark interrupted by ${code}`), { code });
    controller.abort(reason);
  };
  const interrupt = () => cancel('SIGINT');
  const terminate = () => cancel('SIGTERM');
  signals.on('SIGINT', interrupt);
  signals.on('SIGTERM', terminate);
  try {
    const result = await runBenchmark(options, { signal: controller.signal });
    throwIfAborted(controller.signal);
    return result;
  } catch (error) {
    const failure = asError(error);
    if (failure.code === 'ABORT_ERR' && controller.signal.aborted) {
      failure.code = controller.signal.reason.code;
      failure.message = `${controller.signal.reason.message}; ${failure.message}`;
    }
    throw failure;
  } finally {
    signals.removeListener('SIGINT', interrupt);
    signals.removeListener('SIGTERM', terminate);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runRetainedBenchmarkCli(process.argv.slice(2)).catch((error) => {
    console.error(`Retained-package benchmark failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
