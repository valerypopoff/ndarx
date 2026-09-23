#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  copyFile,
  lstat,
  mkdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import {
  dirname,
  join,
  relative,
  resolve,
} from 'node:path';
import process from 'node:process';
import {
  assertArchivedFileSnapshot,
  assertCheckoutMatchesBuildIdentity,
  assertCleanCompiledJavaScriptBuildIdentity,
  snapshotRegularFiles,
} from './artifact-provenance.mjs';
import { inspectNpmArchive } from './npm-archive.mjs';
import { loadReleaseArchives } from './release-archives.mjs';
import {
  PLATFORM_PACKAGES,
  PLATFORM_LEGAL_FILES,
  nativeBinaryName,
  platformPackageName,
} from './package-contract.mjs';
import { generateSupplyChainArtifacts } from './generate-supply-chain.mjs';

const root = process.cwd();
const rootPackage = JSON.parse(
  await readFile(join(root, 'package.json'), 'utf8'),
);
const requestedDirectory = process.argv[2] ?? 'release-packages';
const stagingDirectory = resolve(root, requestedDirectory);
const stagingRelative = relative(root, stagingDirectory);
const expectedStagingDirectory = resolve(root, 'release-packages');

if (stagingDirectory !== expectedStagingDirectory) {
  throw new Error(
    `Release staging must be ${expectedStagingDirectory}, got ${stagingDirectory}`,
  );
}

const stagingStats = await lstat(stagingDirectory).catch((error) => {
  if (error.code === 'ENOENT') return null;
  throw error;
});
if (stagingStats) {
  if (!stagingStats.isDirectory() || stagingStats.isSymbolicLink()) {
    throw new Error(
      `Refusing to replace linked or non-directory release staging: ${stagingDirectory}`,
    );
  }
  const existingRealPath = await realpath(stagingDirectory);
  const expectedRealPath = join(await realpath(root), 'release-packages');
  const normalizeForComparison = (path) =>
    process.platform === 'win32' ? path.toLowerCase() : path;
  if (
    normalizeForComparison(existingRealPath) !==
    normalizeForComparison(expectedRealPath)
  ) {
    throw new Error(
      `Refusing to replace release staging redirected to ${existingRealPath}`,
    );
  }
}

const resolveNpmCli = () => {
  const executableDirectory = dirname(process.execPath);
  const candidates = [
    process.env.npm_execpath,
    join(executableDirectory, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    resolve(
      executableDirectory,
      '..',
      'lib',
      'node_modules',
      'npm',
      'bin',
      'npm-cli.js',
    ),
  ];
  const npmCli = candidates.find(
    (candidate) => candidate && existsSync(candidate),
  );
  if (!npmCli) {
    throw new Error(
      'Could not locate npm-cli.js. Run this command through npm run release:pack.',
    );
  }
  return npmCli;
};

const npmCli = resolveNpmCli();

const pack = (cwd, { dryRun = false } = {}) => {
  const result = spawnSync(
    process.execPath,
    [
      npmCli,
      'pack',
      '--json',
      '--ignore-scripts',
      ...(dryRun ? ['--dry-run'] : ['--pack-destination', stagingDirectory]),
    ],
    {
      cwd,
      env: process.env,
      encoding: 'utf8',
      stdio: 'pipe',
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.stdout.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
    throw new Error(`npm pack failed in ${cwd} with status ${result.status}`);
  }
  let reports;
  try {
    reports = JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`npm pack did not return valid JSON in ${cwd}: ${error.message}`);
  }
  if (!Array.isArray(reports) || reports.length !== 1) {
    throw new Error(`npm pack returned an unexpected report count in ${cwd}`);
  }
  return reports[0];
};

const checksum = async (path) =>
  createHash('sha256').update(await readFile(path)).digest('hex');

const packedFiles = (report) => {
  if (!Array.isArray(report.files)) {
    throw new Error('npm pack report is missing its archived file inventory');
  }
  const files = report.files.map((file) => typeof file?.path === 'string'
    ? file.path.replaceAll('\\', '/') : null);
  if (files.some((path) => typeof path !== 'string' || path.includes('\0')
      || path.split('/').some((segment) => !segment || segment === '.' || segment === '..'))) {
    throw new Error('npm pack report contains an invalid archived file path');
  }
  if (new Set(files).size !== files.length) {
    throw new Error('npm pack report contains duplicate archived file paths');
  }
  return new Set(files);
};

const validateRootFiles = (report) => {
  const files = packedFiles(report);
  const required = [
    'LICENSE',
    'README.md',
    'package.json',
    'index.js',
    'dist/index.js',
    'dist/index.d.ts',
    'dist/experimental.js',
    'dist/experimental.d.ts',
    'dist/release-metadata/THIRD_PARTY_NOTICES.md',
    'dist/release-metadata/sbom.spdx.json',
    'dist/release-metadata/build-identity.json',
    'wasm-dist/ndarx_wasm.js',
    'wasm-dist/ndarx_wasm_bg.wasm',
    'wasm-dist/ndarx_wasm.d.ts',
  ];
  const allowedTopLevel = new Set([
    'LICENSE',
    'README.md',
    'package.json',
    'index.js',
    'dist',
    'wasm-dist',
  ]);
  const forbiddenPrefixes = [
    'dist/tests/',
    'dist/benchmarks/',
    'dist/js/',
    'js/',
    'tests/',
    'benchmarks/',
  ];
  for (const path of required) {
    if (!files.has(path)) throw new Error(`Root archive is missing ${path}`);
  }
  for (const path of files) {
    if (!allowedTopLevel.has(path.split('/')[0])) {
      throw new Error(`Root archive contains unexpected entry ${path}`);
    }
    if (path.endsWith('.node')) {
      throw new Error(`Root archive contains native binary ${path}`);
    }
    if (path.endsWith('.ts') && !path.endsWith('.d.ts')) {
      throw new Error(`Root archive contains TypeScript source ${path}`);
    }
    if (forbiddenPrefixes.some((prefix) => path.startsWith(prefix))) {
      throw new Error(`Root archive contains development artifact ${path}`);
    }
  }
  for (const flavor of ['simd', 'relaxed_simd']) {
    const module = `wasm-dist/ndarx_wasm_${flavor}.js`;
    const binary = `wasm-dist/ndarx_wasm_${flavor}_bg.wasm`;
    if (files.has(module) !== files.has(binary)) {
      throw new Error(`Root archive contains an incomplete Wasm ${flavor} pair`);
    }
  }
};

const validatePlatformFiles = (report, target) => {
  const files = packedFiles(report);
  const expected = new Set([
    'LICENSE',
    'package.json',
    nativeBinaryName(target),
    ...PLATFORM_LEGAL_FILES,
  ]);
  for (const path of expected) {
    if (!files.has(path)) {
      throw new Error(`${target} archive is missing ${path}`);
    }
  }
  for (const path of files) {
    if (!expected.has(path)) {
      throw new Error(`${target} archive contains unexpected entry ${path}`);
    }
  }
};

const packAndRecord = async ({ cwd, expectedName, target = null }) => {
  const report = pack(cwd);
  if (report.name !== expectedName) {
    throw new Error(
      `Packed name ${report.name} does not match expected ${expectedName}`,
    );
  }
  if (report.version !== rootPackage.version) {
    throw new Error(
      `${expectedName} packed version ${report.version} does not match ${rootPackage.version}`,
    );
  }
  if (
    typeof report.filename !== 'string' ||
    report.filename.includes('/') ||
    report.filename.includes('\\') ||
    !report.filename.endsWith('.tgz')
  ) {
    throw new Error(`${expectedName} produced an invalid archive filename`);
  }
  if (target) validatePlatformFiles(report, target);
  else validateRootFiles(report);
  const tarballPath = join(stagingDirectory, report.filename);
  return {
    ...(target ? { target } : {}),
    name: report.name,
    version: report.version,
    file: report.filename,
    sha256: await checksum(tarballPath),
  };
};

// Validate this before replacing any retained archive directory. A release
// candidate must contain the exact generated JavaScript closure that its
// sidecar attributes to a clean source revision.
const buildIdentity = assertCleanCompiledJavaScriptBuildIdentity(root);
assertCheckoutMatchesBuildIdentity(root, buildIdentity.sourceRevision);

const supplyChain = await generateSupplyChainArtifacts({ root });
for (const { target } of PLATFORM_PACKAGES) {
  for (const file of PLATFORM_LEGAL_FILES) {
    await copyFile(
      join(supplyChain.outputDirectory, file),
      join(root, 'npm', target, file),
    );
  }
}

const rootDryRun = pack(root, { dryRun: true });
validateRootFiles(rootDryRun);
const rootSnapshot = snapshotRegularFiles(root, packedFiles(rootDryRun));
const platformSnapshots = new Map(PLATFORM_PACKAGES.map(({ target }) => {
  const files = new Set(['LICENSE', 'package.json', nativeBinaryName(target), ...PLATFORM_LEGAL_FILES]);
  return [target, snapshotRegularFiles(join(root, 'npm', target), files)];
}));

await rm(stagingDirectory, { recursive: true, force: true });
await mkdir(stagingDirectory, { recursive: true });
const platforms = [];
for (const { target } of PLATFORM_PACKAGES) {
  const entry = await packAndRecord({
    cwd: join(root, 'npm', target),
    expectedName: platformPackageName(rootPackage.name, target),
    target,
  });
  const archived = await inspectNpmArchive(join(stagingDirectory, entry.file), {
    digestFiles: [...platformSnapshots.get(target).keys()],
  });
  assertArchivedFileSnapshot(archived.fileDigests, platformSnapshots.get(target));
  platforms.push(entry);
}

const rootArchive = await packAndRecord({
  cwd: root,
  expectedName: rootPackage.name,
});
const archivedRoot = await inspectNpmArchive(join(stagingDirectory, rootArchive.file), {
  includeRuntimeArtifacts: true,
  digestFiles: ['README.md', 'LICENSE'],
});
assertArchivedFileSnapshot(
  new Map([...archivedRoot.runtimeArtifacts, ...archivedRoot.fileDigests]),
  rootSnapshot,
);
// A source edit or commit during the eight pack operations must not seal a
// manifest for archives assembled under different checkout states or output.
assertCleanCompiledJavaScriptBuildIdentity(root);
assertCheckoutMatchesBuildIdentity(root, buildIdentity.sourceRevision);
const manifest = {
  schemaVersion: 1,
  packageVersion: rootPackage.version,
  root: rootArchive,
  platforms,
};
await writeFile(
  join(stagingDirectory, 'manifest.json'),
  `${JSON.stringify(manifest, null, 2)}\n`,
  'utf8',
);
await loadReleaseArchives(stagingDirectory, { root });

console.log(
  `Packed and inspected ${platforms.length + 1} retained release archives in ${stagingRelative} for ${buildIdentity.sourceRevision}.`,
);
