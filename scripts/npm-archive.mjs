import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import {
  DIRECT_PUBLISH_GUARD,
  PLATFORM_PACKAGES,
  nativeBinaryName,
  platformPackageName,
} from './package-contract.mjs';

const TAR_BLOCK_SIZE = 512;
const MAX_UNPACKED_ARCHIVE_BYTES = 512 * 1024 * 1024;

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
    const length = Number.parseInt(
      data.subarray(offset, separator).toString('ascii'),
      10,
    );
    if (!Number.isSafeInteger(length) || length <= 0 || offset + length > data.length) {
      throw new Error('Invalid PAX record bounds');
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

export const inspectNpmArchive = async (path) => {
  const compressed = await readFile(path);
  const tar = gunzipSync(compressed, {
    maxOutputLength: MAX_UNPACKED_ARCHIVE_BYTES,
  });
  const files = new Set();
  let packageManifest;
  let offset = 0;
  let pendingPath;

  while (offset + TAR_BLOCK_SIZE <= tar.length) {
    const header = tar.subarray(offset, offset + TAR_BLOCK_SIZE);
    if (header.every((byte) => byte === 0)) break;
    verifyHeaderChecksum(header);

    const size = readOctal(header, 124, 12, 'size');
    const dataStart = offset + TAR_BLOCK_SIZE;
    const dataEnd = dataStart + size;
    if (dataEnd > tar.length) throw new Error('Tar entry exceeds archive bounds');
    const data = tar.subarray(dataStart, dataEnd);
    const type = String.fromCharCode(header[156] || 48);
    const name = readString(header, 0, 100);
    const prefix = readString(header, 345, 155);
    const headerPath = prefix ? `${prefix}/${name}` : name;

    if (type === 'x') {
      pendingPath = parsePax(data).get('path') ?? pendingPath;
    } else if (type === 'L') {
      pendingPath = readString(data, 0, data.length);
    } else if (type === '0') {
      const packagePath = normalizePackagePath(pendingPath ?? headerPath);
      pendingPath = undefined;
      if (files.has(packagePath)) {
        throw new Error(`Duplicate tar entry ${packagePath}`);
      }
      files.add(packagePath);
      if (packagePath === 'package.json') {
        try {
          packageManifest = JSON.parse(data.toString('utf8'));
        } catch (error) {
          throw new Error(`Invalid archived package.json: ${error.message}`);
        }
      }
    } else if (type !== '5' && type !== 'g') {
      throw new Error(`Unsupported tar entry type ${JSON.stringify(type)}`);
    }

    offset =
      dataStart + Math.ceil(size / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;
  }

  if (!packageManifest) throw new Error('Archive is missing package/package.json');
  return { files, packageManifest };
};

export const assertRootArchiveContents = (
  { files, packageManifest },
  rootPackage,
) => {
  const required = [
    'LICENSE',
    'README.md',
    'package.json',
    'index.js',
    'dist/index.js',
    'dist/index.d.ts',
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
  const expectedOptionals = Object.fromEntries(
    PLATFORM_PACKAGES.map(({ target }) => [
      platformPackageName(rootPackage.name, target),
      rootPackage.version,
    ]),
  );
  if (
    JSON.stringify(packageManifest.optionalDependencies) !==
    JSON.stringify(expectedOptionals)
  ) {
    throw new Error('Archived root optionalDependencies do not match the package contract');
  }
};

export const assertPlatformArchiveContents = (
  { files, packageManifest },
  rootPackage,
  target,
) => {
  const descriptor = PLATFORM_PACKAGES.find((entry) => entry.target === target);
  if (!descriptor) throw new Error(`Unknown platform target ${target}`);
  const binary = nativeBinaryName(target);
  const expectedFiles = new Set(['LICENSE', 'package.json', binary]);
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
      JSON.stringify([binary, 'LICENSE'])
  ) {
    throw new Error(`${target} archived binary metadata does not match the contract`);
  }
  if (packageManifest.scripts?.prepublishOnly !== DIRECT_PUBLISH_GUARD) {
    throw new Error(`${target} archive is missing the direct-publish guard`);
  }
};
