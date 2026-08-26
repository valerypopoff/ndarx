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

import {
  currentPlatformTarget,
  nativeBinaryName,
  platformPackageName,
} from './package-contract.mjs';
import { loadReleaseArchives } from './release-archives.mjs';

const root = process.cwd();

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

function parseArgs(args) {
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

function run(command, args, { cwd = root, env = process.env } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} exited with ${result.status}`);
}

const sha256 = async (path) =>
  createHash('sha256').update(await readFile(path)).digest('hex');

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return;
  }
  const archives = await loadReleaseArchives(options.releaseDirectory, { root });
  const target = currentPlatformTarget();
  const platformTarball = archives.platformTarballs.get(target);
  if (!platformTarball) throw new Error(`retained archives do not contain ${target}`);
  const platformEntry = archives.manifest.platforms.find((entry) => entry.target === target);
  if (!platformEntry) throw new Error(`retained manifest does not describe ${target}`);

  const npmCli = resolveNpmCli();
  const temporaryRoot = await mkdtemp(join(tmpdir(), 'ndarx-retained-benchmark-'));
  try {
    const consumer = join(temporaryRoot, 'consumer');
    await mkdir(consumer);
    await writeFile(
      join(consumer, 'package.json'),
      `${JSON.stringify({ private: true, type: 'commonjs' }, null, 2)}\n`,
      'utf8',
    );
    run(process.execPath, [
      npmCli,
      'install',
      '--ignore-scripts',
      '--omit=optional',
      '--no-audit',
      '--no-fund',
      '--no-package-lock',
      archives.rootTarball,
      platformTarball,
    ], { cwd: consumer });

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

    const provenancePath = join(packageRoot, 'benchmark-release-provenance.json');
    await writeFile(provenancePath, `${JSON.stringify({
      schemaVersion: 1,
      packageRoot,
      packageIdentity: {
        name: archives.rootPackage.name,
        version: archives.rootPackage.version,
      },
      manifestSha256: await sha256(join(archives.stagingDirectory, 'manifest.json')),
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

    const common = ['--package-root', packageRoot];
    if (options.suite === 'comparison') {
      run(process.execPath, [
        '--expose-gc',
        join(root, 'benchmarks', 'comparison-report.mjs'),
        ...common,
        '--release-provenance', provenancePath,
        ...options.passthrough,
      ]);
    } else if (options.suite === 'wasm') {
      run(process.execPath, [
        join(root, 'benchmarks', 'wasm-report.mjs'),
        ...common,
        ...options.passthrough,
      ]);
    } else {
      run(process.execPath, [
        '--expose-gc',
        join(root, 'benchmarks', 'memory-check.mjs'),
        ...common,
        ...options.passthrough,
      ]);
    }
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`Retained-package benchmark failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
