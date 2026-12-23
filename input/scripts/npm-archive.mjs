import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { readBoundedFile } from './bounded-evidence-file.mjs';
import {
  DIRECT_PUBLISH_GUARD,
  PLATFORM_LEGAL_FILES,
  PLATFORM_PACKAGES,
  assertNoInstallLifecycleScripts,
  nativeBinaryName,
  platformPackageName,
  platformOptionalDependencies,
  platformOptionalDependenciesMatch,
} from './package-contract.mjs';

const TAR_BLOCK_SIZE = 512;
const MAX_UNPACKED_ARCHIVE_BYTES = 512 * 1024 * 1024;
export const MAX_COMPRESSED_ARCHIVE_BYTES = MAX_UNPACKED_ARCHIVE_BYTES;
export const MAX_ARCHIVE_MANIFEST_BYTES = 1024 * 1024;
export const MAX_ARCHIVE_RUNTIME_FILE_BYTES = 32 * 1024 * 1024;
export const MAX_ARCHIVE_WASM_MODULE_BYTES = MAX_ARCHIVE_RUNTIME_FILE_BYTES;
export const MAX_ARCHIVE_WASM_BINARY_BYTES = 256 * 1024 * 1024;
const ROOT_WASM_ARTIFACT_LIMITS = new Map(['ndarx_wasm', 'ndarx_wasm_simd', 'ndarx_wasm_relaxed_simd']
  .flatMap((base) => [
    [`wasm-dist/${base}.js`, MAX_ARCHIVE_WASM_MODULE_BYTES],
    [`wasm-dist/${base}_bg.wasm`, MAX_ARCHIVE_WASM_BINARY_BYTES],
  ]));
const MAX_BUILD_IDENTITY_BYTES = 64 * 1024;
const ROOT_BUILD_IDENTITY_PATH = 'dist/release-metadata/build-identity.json';
const strictUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

const readString = (buffer, start, length) => {
  const field = buffer.subarray(start, start + length);
  const end = field.indexOf(0);
  return field.subarray(0, end === -1 ? field.length : end).toString('utf8');
};

const readOctal = (buffer, start, length, label) => {
  const value = readString(buffer, start, length).trim();
  if (!/^[0-7]+$/.test(value)) {
    throw new Error(`Invalid tar ${label} field ${JSON.stringify(value)}`);
  }
  const parsed = Number.parseInt(value, 8);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`Unsafe tar ${label} value ${value}`);
  }
  return parsed;
};

const verifyHeaderChecksum = (header) => {
  const expected = readOctal(header, 148, 8, 'checksum');
  let actual = 0;
  for (let index = 0; index < header.length; index += 1) {
    actual += index >= 148 && index < 156 ? 32 : header[index];
  }
  if (actual !== expected) {
    throw new Error(`Tar header checksum mismatch: expected ${expected}, got ${actual}`);
  }
};

const parsePax = (data) => {
  const values = new Map();
  let offset = 0;
  while (offset < data.length) {
    const separator = data.indexOf(32, offset);
    if (separator === -1) throw new Error('Invalid PAX record length');
    const lengthText = data.subarray(offset, separator).toString('ascii');
    if (!/^[1-9]\d*$/.test(lengthText)) {
      throw new Error('Invalid PAX record length');
    }
    const length = Number.parseInt(lengthText, 10);
    if (!Number.isSafeInteger(length) || length <= 0 || offset + length > data.length) {
      throw new Error('Invalid PAX record bounds');
    }
    if (data[offset + length - 1] !== 10) {
      throw new Error('Invalid PAX record terminator');
    }
    const record = data
      .subarray(separator + 1, offset + length - 1)
      .toString('utf8');
    const equals = record.indexOf('=');
    if (equals === -1) throw new Error('Invalid PAX key/value record');
    values.set(record.slice(0, equals), record.slice(equals + 1));
    offset += length;
  }
  return values;
};

const SAFE_PAX_METADATA_KEYS = new Set([
  'atime',
  'charset',
  'comment',
  'ctime',
  'gid',
  'gname',
  'hdrcharset',
  'mtime',
  'uid',
  'uname',
]);

const validatedPaxPath = (pax, { global = false } = {}) => {
  for (const key of pax.keys()) {
    if (!global && key === 'path') continue;
    if (SAFE_PAX_METADATA_KEYS.has(key)) continue;
    throw new Error(
      `${global ? 'Global' : 'Local'} PAX field ${JSON.stringify(key)} is not allowed`,
    );
  }
  return global ? undefined : pax.get('path');
};

const normalizePackagePath = (path) => {
  if (!path.startsWith('package/') || path.includes('\\')) {
    throw new Error(`Tar entry is outside package/: ${path}`);
  }
  const relativePath = path.slice('package/'.length);
  const segments = relativePath.split('/');
  if (
    relativePath.length === 0 ||
    segments.some((segment) => segment === '' || segment === '.' || segment === '..')
  ) {
    throw new Error(`Tar entry has an unsafe path: ${path}`);
  }
  return relativePath;
};

/**
 * Inspect an npm tarball without extracting it. `includeBuildIdentity` is a
 * deliberately narrow metadata escape hatch for release evidence: callers may
 * read only the root package's packaged build-identity sidecar, never an
 * arbitrary archive path supplied by a workflow input. `digestFiles` exposes
 * only digest/size metadata for explicitly selected regular package members.
 * `includeWasmArtifacts` records only the six contracted root Wasm module/binary
 * members that are present. Root inventory validation owns required/optional
 * pairs; a collector must reject an absent or empty selected artifact.
 * `includeRuntimeArtifacts` additionally binds the complete copyable root/dist/
 * wasm-dist inventory, so a copied auxiliary member cannot evade archive binding.
 */
export const inspectNpmArchiveBytes = (compressed, {
  includeBuildIdentity = false, digestFiles, includeWasmArtifacts = false, includeRuntimeArtifacts = false,
} = {}) => {
  if (typeof includeWasmArtifacts !== 'boolean') throw new TypeError('Archive includeWasmArtifacts must be a boolean');
  if (typeof includeRuntimeArtifacts !== 'boolean') throw new TypeError('Archive includeRuntimeArtifacts must be a boolean');
  let selectedFiles;
  const fileDigests = new Map();
  const wasmArtifacts = new Map();
  const runtimeArtifacts = new Map();
  if (digestFiles !== undefined) {
    if (!Array.isArray(digestFiles)) throw new TypeError('Archive digestFiles must be an array of relative package paths');
    selectedFiles = new Set();
    for (const file of digestFiles) {
      if (typeof file !== 'string' || file.includes('\0')) {
        throw new TypeError('Archive digestFiles must contain relative package paths without NUL bytes');
      }
      normalizePackagePath(`package/${file}`);
      if (selectedFiles.has(file)) throw new Error(`Duplicate archive digest selector ${file}`);
      selectedFiles.add(file);
    }
  }
  if (!Buffer.isBuffer(compressed)) {
    throw new TypeError('Compressed npm archive must be a Buffer');
  }
  if (compressed.length > MAX_COMPRESSED_ARCHIVE_BYTES) {
    throw new Error('Compressed npm archive exceeds the 512 MiB archive limit');
  }
  const tar = gunzipSync(compressed, {
    maxOutputLength: MAX_UNPACKED_ARCHIVE_BYTES,
  });
  const files = new Set();
  let packageManifest;
  let offset = 0;
  let pendingExtension;
  let sawTerminator = false;
  const seenPaths = new Set();
  let buildIdentity;

  while (offset + TAR_BLOCK_SIZE <= tar.length) {
    const header = tar.subarray(offset, offset + TAR_BLOCK_SIZE);
    if (header.every((byte) => byte === 0)) {
      if (pendingExtension !== undefined) {
        throw new Error('Tar archive ends with a dangling local extended header');
      }
      const secondTerminator = tar.subarray(
        offset + TAR_BLOCK_SIZE,
        offset + TAR_BLOCK_SIZE * 2,
      );
      if (
        secondTerminator.length !== TAR_BLOCK_SIZE ||
        !secondTerminator.every((byte) => byte === 0)
      ) {
        throw new Error('Tar archive is missing its second zero terminator block');
      }
      if (!tar.subarray(offset).every((byte) => byte === 0)) {
        throw new Error('Tar archive contains data after its zero terminator');
      }
      sawTerminator = true;
      break;
    }
    verifyHeaderChecksum(header);

    const size = readOctal(header, 124, 12, 'size');
    const type = String.fromCharCode(header[156] || 48);
    const name = readString(header, 0, 100);
    const prefix = readString(header, 345, 155);
    const headerPath = prefix ? `${prefix}/${name}` : name;
    const artifactPath = (includeWasmArtifacts || includeRuntimeArtifacts) && type === '0'
      ? normalizePackagePath(pendingExtension?.path ?? headerPath) : null;
    const wasmMaximum = includeWasmArtifacts ? ROOT_WASM_ARTIFACT_LIMITS.get(artifactPath) : undefined;
    const runtimeMaximum = includeRuntimeArtifacts && artifactPath !== null
      && (artifactPath === 'package.json' || artifactPath === 'index.js'
        || artifactPath.startsWith('dist/') || artifactPath.startsWith('wasm-dist/'))
      ? (artifactPath.endsWith('.wasm') ? MAX_ARCHIVE_WASM_BINARY_BYTES : MAX_ARCHIVE_RUNTIME_FILE_BYTES) : undefined;
    const maximum = runtimeMaximum ?? wasmMaximum;
    if (maximum !== undefined && size > maximum) {
      throw new Error(`Archived ${wasmMaximum === undefined ? 'runtime' : 'Wasm'} artifact ${artifactPath} exceeds its ${maximum} byte size limit`);
    }
    const dataStart = offset + TAR_BLOCK_SIZE;
    const dataEnd = dataStart + size;
    if (dataEnd > tar.length) throw new Error('Tar entry exceeds archive bounds');
    const data = tar.subarray(dataStart, dataEnd);

    if (type === 'x' || type === 'L') {
      if (pendingExtension !== undefined) {
        throw new Error('Tar archive contains stacked local extended headers');
      }
      if (type === 'x') {
        const pax = parsePax(data);
        pendingExtension = {
          path: validatedPaxPath(pax),
        };
      } else {
        pendingExtension = {
          path: readString(data, 0, data.length),
        };
      }
    } else if (type === 'g') {
      if (pendingExtension !== undefined) {
        throw new Error('Tar archive local extended header must apply to the next entry');
      }
      const pax = parsePax(data);
      validatedPaxPath(pax, { global: true });
    } else if (type === '0' || type === '5') {
      const effectivePath = pendingExtension?.path ?? headerPath;
      pendingExtension = undefined;
      const normalizedPath = type === '5' && effectivePath.endsWith('/')
        ? effectivePath.slice(0, -1)
        : effectivePath;
      const packagePath = normalizePackagePath(normalizedPath);
      if (seenPaths.has(packagePath)) {
        throw new Error(`Duplicate tar entry ${packagePath}`);
      }
      seenPaths.add(packagePath);
      if (type === '0') files.add(packagePath);
      if (type === '0' && (selectedFiles?.has(packagePath) || wasmMaximum !== undefined || runtimeMaximum !== undefined)) {
        const descriptor = { sha256: createHash('sha256').update(data).digest('hex'), sizeBytes: data.length };
        if (selectedFiles?.has(packagePath)) fileDigests.set(packagePath, descriptor);
        if (wasmMaximum !== undefined) wasmArtifacts.set(packagePath, descriptor);
        if (runtimeMaximum !== undefined) runtimeArtifacts.set(packagePath, descriptor);
      }
      if (type === '0' && packagePath === 'package.json') {
        if (data.length > MAX_ARCHIVE_MANIFEST_BYTES) {
          throw new Error('Archived package.json exceeds the 1 MiB metadata limit');
        }
        try {
          packageManifest = JSON.parse(strictUtf8.decode(data));
        } catch (error) {
          throw new Error(`Invalid archived package.json: ${error.message}`);
        }
      }
      if (type === '0' && includeBuildIdentity && packagePath === ROOT_BUILD_IDENTITY_PATH) {
        if (data.length > MAX_BUILD_IDENTITY_BYTES) {
          throw new Error('Archived build identity exceeds the 64 KiB metadata limit');
        }
        try {
          buildIdentity = JSON.parse(strictUtf8.decode(data));
        } catch (error) {
          throw new Error(`Invalid archived build identity: ${error.message}`);
        }
      }
    } else {
      throw new Error(`Unsupported tar entry type ${JSON.stringify(type)}`);
    }

    offset =
      dataStart + Math.ceil(size / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;
  }

  if (!sawTerminator) {
    throw new Error('Tar archive is missing its zero terminator blocks');
  }
  if (!packageManifest) throw new Error('Archive is missing package/package.json');
  const impliedDirectories = new Set();
  for (const file of files) {
    const segments = file.split('/');
    for (let count = 1; count < segments.length; count += 1) {
      impliedDirectories.add(segments.slice(0, count).join('/'));
    }
  }
  for (const file of files) {
    if (impliedDirectories.has(file)) {
      throw new Error(
        `Tar regular file is also used as a parent directory: ${file}`,
      );
    }
  }
  for (const directory of seenPaths) {
    if (!files.has(directory) && !impliedDirectories.has(directory)) {
      throw new Error(`Unexpected empty tar directory ${directory}`);
    }
  }
  for (const file of selectedFiles ?? []) {
    if (!fileDigests.has(file)) throw new Error(`Archive is missing requested regular digest member ${file}`);
  }
  return { files, packageManifest, ...(includeBuildIdentity ? { buildIdentity } : {}),
    ...(selectedFiles ? { fileDigests } : {}), ...(includeWasmArtifacts ? { wasmArtifacts } : {}),
    ...(includeRuntimeArtifacts ? { runtimeArtifacts } : {}) };
};

/** Read one bounded, regular-file snapshot before inspecting its bytes. */
export const inspectNpmArchive = async (path, options) => {
  const absolutePath = resolve(path);
  const compressed = await readBoundedFile(
    dirname(absolutePath), absolutePath, MAX_COMPRESSED_ARCHIVE_BYTES,
  );
  return inspectNpmArchiveBytes(compressed, options);
};

/** Read only the root archive's packaged JavaScript build-identity sidecar. */
export const readRootArchiveBuildIdentity = async (path) => {
  const inspected = await inspectNpmArchive(path, { includeBuildIdentity: true });
  if (!inspected.files.has(ROOT_BUILD_IDENTITY_PATH) || inspected.buildIdentity === undefined) {
    throw new Error(`Root archive is missing ${ROOT_BUILD_IDENTITY_PATH}`);
  }
  return inspected.buildIdentity;
};

export const assertRootArchiveContents = (
  { files, packageManifest },
  rootPackage,
) => {
  assertNoInstallLifecycleScripts(rootPackage, 'Checkout root package manifest');
  assertNoInstallLifecycleScripts(packageManifest, 'Archived root package manifest');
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
  const forbiddenPrefixes = ['dist/tests/', 'dist/benchmarks/', 'dist/js/'];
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
  if (
    packageManifest.name !== rootPackage.name ||
    packageManifest.version !== rootPackage.version
  ) {
    throw new Error('Archived root package identity does not match the checkout');
  }
  if (packageManifest.scripts?.prepublishOnly !== DIRECT_PUBLISH_GUARD) {
    throw new Error('Archived root package is missing the direct-publish guard');
  }
  const expectedOptionals = platformOptionalDependencies(rootPackage.name, rootPackage.version);
  if (!platformOptionalDependenciesMatch(packageManifest.optionalDependencies, expectedOptionals)) {
    throw new Error('Archived root optionalDependencies do not match the package contract');
  }
  if (!isDeepStrictEqual(packageManifest, rootPackage)) {
    throw new Error('Archived root package manifest does not exactly match the checkout');
  }
};

export const assertPlatformArchiveContents = (
  { files, packageManifest },
  rootPackage,
  target,
  expectedPackageManifest,
) => {
  assertNoInstallLifecycleScripts(
    expectedPackageManifest,
    `${target} checkout package manifest`,
  );
  assertNoInstallLifecycleScripts(
    packageManifest,
    `${target} archived package manifest`,
  );
  const descriptor = PLATFORM_PACKAGES.find((entry) => entry.target === target);
  if (!descriptor) throw new Error(`Unknown platform target ${target}`);
  const binary = nativeBinaryName(target);
  const expectedFiles = new Set([
    'LICENSE',
    'package.json',
    binary,
    ...PLATFORM_LEGAL_FILES,
  ]);
  if (
    files.size !== expectedFiles.size ||
    [...expectedFiles].some((path) => !files.has(path))
  ) {
    throw new Error(`${target} archive file inventory does not match the contract`);
  }
  if (
    packageManifest.name !== platformPackageName(rootPackage.name, target) ||
    packageManifest.version !== rootPackage.version
  ) {
    throw new Error(`${target} archived package identity does not match the checkout`);
  }
  if (
    JSON.stringify(packageManifest.os) !== JSON.stringify([descriptor.os]) ||
    JSON.stringify(packageManifest.cpu) !== JSON.stringify([descriptor.arch]) ||
    (descriptor.os === 'linux'
      ? JSON.stringify(packageManifest.libc) !== JSON.stringify([descriptor.libc])
      : Object.hasOwn(packageManifest, 'libc'))
  ) {
    throw new Error(`${target} archived selectors do not match the package contract`);
  }
  if (
    packageManifest.main !== binary ||
    JSON.stringify(packageManifest.files) !==
      JSON.stringify([binary, 'LICENSE', ...PLATFORM_LEGAL_FILES])
  ) {
    throw new Error(`${target} archived binary metadata does not match the contract`);
  }
  if (packageManifest.scripts?.prepublishOnly !== DIRECT_PUBLISH_GUARD) {
    throw new Error(`${target} archive is missing the direct-publish guard`);
  }
  if (!isDeepStrictEqual(packageManifest, expectedPackageManifest)) {
    throw new Error(
      `${target} archived package manifest does not exactly match the checkout`,
    );
  }
};
