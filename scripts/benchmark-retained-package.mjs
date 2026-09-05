#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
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

function usage() {
  return `Usage: node scripts/benchmark-retained-package.mjs [options] [-- benchmark options]

Options:
  --release-directory <path>  Retained archive directory (default: release-packages)
  --suite <comparison|wasm|memory>  Evidence runner (default: comparison)
  --help                      Show this message

The archive set is validated before npm runs. The selected root and native
platform archive are installed into a disposable consumer; reports receive its
installed ndarx directory through --package-root and cannot load checkout dist.
`;
}

export function parseRetainedBenchmarkArgs(args) {
  const options = {
    releaseDirectory: 'release-packages',
    suite: 'comparison',
    passthrough: [],
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--') {
      options.passthrough = args.slice(index + 1);
      break;
    }
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--release-directory') {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) throw new Error('--release-directory requires a path');
      options.releaseDirectory = value;
      index += 1;
    } else if (arg === '--suite') {
      const value = args[index + 1];
      if (!['comparison', 'wasm', 'memory'].includes(value)) {
        throw new Error('--suite must be comparison, wasm, or memory');
      }
      options.suite = value;
      index += 1;
    } else {
      throw new Error(`unknown option ${arg}; put benchmark options after --`);
    }
  }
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

function run(command, args, {
  cwd = process.cwd(),
  env = process.env,
  timeout = undefined,
} = {}) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    stdio: 'inherit',
    windowsHide: true,
    timeout,
  });
  if (result.error) throw result.error;
  if (result.signal) throw new Error(`${command} ${args.join(' ')} ended with signal ${result.signal}`);
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} exited with ${result.status}`);
}

const sha256 = async (path) =>
  createHash('sha256').update(await readFile(path)).digest('hex');

function validateRetainedBenchmarkOptions(options) {
  if (!options || !['comparison', 'wasm', 'memory'].includes(options.suite)) {
    throw new Error('retained benchmark suite must be comparison, wasm, or memory');
  }
  if (!Array.isArray(options.passthrough)) {
    throw new Error('retained benchmark passthrough arguments must be an array');
  }
  for (const argument of options.passthrough) {
    if (argument === '--package-root' || argument === '--release-provenance') {
      throw new Error(`${argument} is owned by the retained-package runner and cannot be passed after --`);
    }
  }
}

async function prepareInstalledConsumer({
  archives,
  target,
  temporaryRoot,
  commandRunner = run,
  npmCli = resolveNpmCli(),
  environment = process.env,
}) {
  const consumer = join(temporaryRoot, 'consumer');
  await mkdir(consumer);
  await writeFile(
    join(consumer, 'package.json'),
    `${JSON.stringify({ private: true, type: 'commonjs' }, null, 2)}\n`,
    'utf8',
  );
  const platformTarball = archives.platformTarballs.get(target);
  commandRunner(process.execPath, [
    npmCli,
    'install',
    '--ignore-scripts',
    '--omit=optional',
    '--no-audit',
    '--no-fund',
    '--no-package-lock',
    archives.rootTarball,
    platformTarball,
  ], { cwd: consumer, env: environment, timeout: 5 * 60 * 1000 });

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
  commandRunner = run,
  hashFile = sha256,
  remove = rm,
  write = writeFile,
  environment = process.env,
} = {}) {
  validateRetainedBenchmarkOptions(options);
  const archives = await loadArchives(options.releaseDirectory, { root });
  const target = targetForHost();
  const platformTarball = archives.platformTarballs.get(target);
  if (!platformTarball) throw new Error(`retained archives do not contain ${target}`);
  const platformEntry = archives.manifest.platforms.find((entry) => entry.target === target);
  if (!platformEntry) throw new Error(`retained manifest does not describe ${target}`);

  const temporaryRoot = await createTemporaryRoot(join(tmpdir(), 'ndarx-retained-benchmark-'));
  try {
    const preparedPackageRoot = await prepareConsumer({
      archives,
      target,
      temporaryRoot,
      commandRunner,
      environment,
    });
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
      manifestSha256: await hashFile(join(archives.stagingDirectory, 'manifest.json')),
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
    if (options.suite === 'comparison') {
      commandRunner(process.execPath, [
        '--expose-gc',
        join(root, 'benchmarks', 'comparison-report.mjs'),
        ...common,
        ...options.passthrough,
      ], { env: environment, timeout: 20 * 60 * 1000 });
    } else if (options.suite === 'wasm') {
      commandRunner(process.execPath, [
        join(root, 'benchmarks', 'wasm-report.mjs'),
        ...common,
        ...options.passthrough,
      ], { env: environment, timeout: 10 * 60 * 1000 });
    } else {
      commandRunner(process.execPath, [
        '--expose-gc',
        join(root, 'benchmarks', 'memory-check.mjs'),
        ...common,
        ...options.passthrough,
      ], { env: environment, timeout: 5 * 60 * 1000 });
    }
  } finally {
    await remove(temporaryRoot, { recursive: true, force: true });
  }
}

async function main() {
  const options = parseRetainedBenchmarkArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return;
  }
  await runRetainedBenchmark(options);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Retained-package benchmark failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
