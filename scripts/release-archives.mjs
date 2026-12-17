import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import process from 'node:process';
import { isDeepStrictEqual } from 'node:util';
import { readBoundedFile } from './bounded-evidence-file.mjs';
import {
  PLATFORM_LEGAL_FILES,
  PLATFORM_PACKAGES,
  nativeBinaryName,
  platformPackageName,
} from './package-contract.mjs';
import {
  assertPlatformArchiveContents,
  assertRootArchiveContents,
  inspectNpmArchiveBytes,
  MAX_ARCHIVE_MANIFEST_BYTES,
  MAX_COMPRESSED_ARCHIVE_BYTES,
} from './npm-archive.mjs';

const strictUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const parseManifest = (bytes, label) => {
  try {
    return JSON.parse(strictUtf8.decode(bytes));
  } catch (error) {
    throw new Error(`Invalid ${label}: ${error.message}`, { cause: error });
  }
};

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
  const compressed = await readBoundedFile(
    stagingDirectory, path, MAX_COMPRESSED_ARCHIVE_BYTES,
  );
  const actualDigest = createHash('sha256')
    .update(compressed)
    .digest('hex');
  if (actualDigest !== entry.sha256) {
    throw new Error(
      `${label} archive checksum mismatch: expected ${entry.sha256}, got ${actualDigest}`,
    );
  }
  let contents;
  try {
    contents = inspectNpmArchiveBytes(compressed, {
      includeBuildIdentity: target === null,
      includeWasmArtifacts: target === null,
      includeRuntimeArtifacts: target === null,
      digestFiles: target
        ? [nativeBinaryName(target), 'LICENSE', ...PLATFORM_LEGAL_FILES]
        : ['LICENSE'],
    });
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
  return { path, contents };
};

/** Validate snapshots, not future path reads: returned metadata is bound to the
 * bytes checked here; consumers reopening tarball paths must protect that use.
 */
export const loadReleaseArchives = async (
  directory,
  { root = process.cwd() } = {},
) => {
  const stagingDirectory = resolve(root, directory);
  const normalizedRoot = resolve(root);
  const rootPackage = parseManifest(
    await readBoundedFile(
      normalizedRoot, join(normalizedRoot, 'package.json'), MAX_ARCHIVE_MANIFEST_BYTES,
    ),
    'checkout root package.json',
  );
  const manifestBytes = await readBoundedFile(
    stagingDirectory, join(stagingDirectory, 'manifest.json'), MAX_ARCHIVE_MANIFEST_BYTES,
  );
  const manifest = parseManifest(manifestBytes, 'release archive manifest');
  const manifestSha256 = createHash('sha256').update(manifestBytes).digest('hex');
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

  const rootArchive = await validateArchiveEntry({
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
  const platformNativeArtifacts = new Map();
  const rootLegalArtifacts = new Map([
    ['LICENSE', rootArchive.contents.fileDigests.get('LICENSE')],
    ...PLATFORM_LEGAL_FILES.map((file) => [
      file, rootArchive.contents.runtimeArtifacts.get(`dist/release-metadata/${file}`),
    ]),
  ]);
  for (const { target } of PLATFORM_PACKAGES) {
    const entry = entriesByTarget.get(target);
    if (!entry) throw new Error(`Missing platform archive for ${target}`);
    const expectedPackageManifest = parseManifest(
      await readBoundedFile(
        normalizedRoot, join(normalizedRoot, 'npm', target, 'package.json'), MAX_ARCHIVE_MANIFEST_BYTES,
      ),
      `${target} checkout package.json`,
    );
    const archive = await validateArchiveEntry({
      entry,
      expectedName: platformPackageName(rootPackage.name, target),
      expectedVersion: rootPackage.version,
      stagingDirectory,
      label: target,
      rootPackage,
      expectedPackageManifest,
      target,
    });
    for (const [file, rootArtifact] of rootLegalArtifacts) {
      if (!isDeepStrictEqual(archive.contents.fileDigests.get(file), rootArtifact)) {
        throw new Error(`${target} archived ${file} differs from the retained root legal metadata`);
      }
    }
    platformTarballs.set(target, archive.path);
    platformNativeArtifacts.set(target, archive.contents.fileDigests.get(nativeBinaryName(target)));
  }

  return {
    manifest,
    manifestSha256,
    rootPackage,
    rootTarball: rootArchive.path,
    rootBuildIdentity: rootArchive.contents.buildIdentity,
    rootWasmArtifacts: rootArchive.contents.wasmArtifacts,
    rootRuntimeArtifacts: rootArchive.contents.runtimeArtifacts,
    platformTarballs,
    platformNativeArtifacts,
    stagingDirectory,
  };
};
