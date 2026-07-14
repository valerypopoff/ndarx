import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import process from 'node:process';
import {
  PLATFORM_PACKAGES,
  platformPackageName,
} from './package-contract.mjs';
import {
  assertPlatformArchiveContents,
  assertRootArchiveContents,
  inspectNpmArchive,
} from './npm-archive.mjs';

const isRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const validateArchiveEntry = async ({
  entry,
  expectedName,
  expectedVersion,
  stagingDirectory,
  label,
  rootPackage,
  expectedPackageManifest,
  target = null,
}) => {
  if (!isRecord(entry)) throw new Error(`${label} archive entry is missing`);
  if (entry.name !== expectedName) {
    throw new Error(`${label} archive name ${entry.name} does not match ${expectedName}`);
  }
  if (entry.version !== expectedVersion) {
    throw new Error(
      `${label} archive version ${entry.version} does not match ${expectedVersion}`,
    );
  }
  if (
    typeof entry.file !== 'string' ||
    basename(entry.file) !== entry.file ||
    !entry.file.endsWith('.tgz')
  ) {
    throw new Error(`${label} archive file must be one .tgz basename`);
  }
  if (typeof entry.sha256 !== 'string' || !/^[a-f\d]{64}$/.test(entry.sha256)) {
    throw new Error(`${label} archive must declare a lowercase SHA-256 digest`);
  }

  const path = join(stagingDirectory, entry.file);
  const actualDigest = createHash('sha256')
    .update(await readFile(path))
    .digest('hex');
  if (actualDigest !== entry.sha256) {
    throw new Error(
      `${label} archive checksum mismatch: expected ${entry.sha256}, got ${actualDigest}`,
    );
  }
  let contents;
  try {
    contents = await inspectNpmArchive(path);
    if (target) {
      assertPlatformArchiveContents(
        contents,
        rootPackage,
        target,
        expectedPackageManifest,
      );
    } else {
      assertRootArchiveContents(contents, rootPackage);
    }
  } catch (error) {
    throw new Error(`${label} archive content validation failed: ${error.message}`, {
      cause: error,
    });
  }
  return path;
};

export const loadReleaseArchives = async (
  directory,
  { root = process.cwd() } = {},
) => {
  const stagingDirectory = resolve(root, directory);
  const rootPackage = JSON.parse(
    await readFile(join(root, 'package.json'), 'utf8'),
  );
  const manifest = JSON.parse(
    await readFile(join(stagingDirectory, 'manifest.json'), 'utf8'),
  );
  if (!isRecord(manifest) || manifest.schemaVersion !== 1) {
    throw new Error('Release archive manifest schemaVersion must equal 1');
  }
  if (manifest.packageVersion !== rootPackage.version) {
    throw new Error(
      `Release archive version ${manifest.packageVersion} does not match ${rootPackage.version}`,
    );
  }
  if (!Array.isArray(manifest.platforms)) {
    throw new Error('Release archive manifest platforms must be an array');
  }
  const archiveFiles = [
    manifest.root?.file,
    ...manifest.platforms.map((entry) => entry?.file),
  ];
  if (new Set(archiveFiles).size !== archiveFiles.length) {
    throw new Error('Release archive filenames must be unique');
  }
  const expectedStagingFiles = new Set(['manifest.json', ...archiveFiles]);
  const stagingEntries = await readdir(stagingDirectory, { withFileTypes: true });
  for (const entry of stagingEntries) {
    if (!entry.isFile() || !expectedStagingFiles.has(entry.name)) {
      throw new Error(`Unexpected release staging entry ${entry.name}`);
    }
  }
  if (stagingEntries.length !== expectedStagingFiles.size) {
    throw new Error('Release staging directory does not exactly match its manifest');
  }

  const rootTarball = await validateArchiveEntry({
    entry: manifest.root,
    expectedName: rootPackage.name,
    expectedVersion: rootPackage.version,
    stagingDirectory,
    label: 'root',
    rootPackage,
  });
  const entriesByTarget = new Map();
  for (const entry of manifest.platforms) {
    if (!isRecord(entry) || typeof entry.target !== 'string') {
      throw new Error('Every platform archive must declare a target');
    }
    if (entriesByTarget.has(entry.target)) {
      throw new Error(`Duplicate platform archive target ${entry.target}`);
    }
    entriesByTarget.set(entry.target, entry);
  }
  if (entriesByTarget.size !== PLATFORM_PACKAGES.length) {
    throw new Error(
      `Expected ${PLATFORM_PACKAGES.length} platform archives, found ${entriesByTarget.size}`,
    );
  }

  const platformTarballs = new Map();
  for (const { target } of PLATFORM_PACKAGES) {
    const entry = entriesByTarget.get(target);
    if (!entry) throw new Error(`Missing platform archive for ${target}`);
    const expectedPackageManifest = JSON.parse(
      await readFile(join(root, 'npm', target, 'package.json'), 'utf8'),
    );
    const path = await validateArchiveEntry({
      entry,
      expectedName: platformPackageName(rootPackage.name, target),
      expectedVersion: rootPackage.version,
      stagingDirectory,
      label: target,
      rootPackage,
      expectedPackageManifest,
      target,
    });
    platformTarballs.set(target, path);
  }

  return {
    manifest,
    rootPackage,
    rootTarball,
    platformTarballs,
    stagingDirectory,
  };
};
