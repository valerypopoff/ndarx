import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  open,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DIRECT_PUBLISH_GUARD,
  PLATFORM_LEGAL_FILES,
  PLATFORM_PACKAGES,
  nativeBinaryName,
  platformPackageName,
} from '../../scripts/package-contract.mjs';
import {
  inspectNpmArchive,
  inspectNpmArchiveBytes,
  MAX_ARCHIVE_MANIFEST_BYTES,
  MAX_COMPRESSED_ARCHIVE_BYTES,
  MAX_ARCHIVE_WASM_MODULE_BYTES,
  MAX_ARCHIVE_WASM_BINARY_BYTES,
  MAX_ARCHIVE_RUNTIME_FILE_BYTES,
} from '../../scripts/npm-archive.mjs';
import { MAX_WASM_JAVASCRIPT_ARTIFACT_BYTES, MAX_WASM_BINARY_ARTIFACT_BYTES } from '../../benchmarks/wasm-flavor-package.mjs';
import * as boundedEvidence from '../../scripts/bounded-evidence-file.mjs';
import { loadReleaseArchives } from '../../scripts/release-archives.mjs';
import { assertPublicationArchive, stagePublicationArchives } from '../../scripts/publish-archive-snapshot.mjs';

const temporaryDirectories: string[] = [];
const TAR_BLOCK_SIZE = 512;
const BUILD_IDENTITY_PATH = 'dist/release-metadata/build-identity.json';
const ROOT_BUILD_IDENTITY = { schemaVersion: 1, fixture: 'retained-root-build-identity' };
const ROOT_LEGAL_CONTENTS: Record<string, string> = {
  LICENSE: 'MIT',
  'dist/release-metadata/THIRD_PARTY_NOTICES.md': '# Third-party notices',
  'dist/release-metadata/sbom.spdx.json': '{}',
};
const ROOT_REQUIRED_FILES = [
  'LICENSE',
  'README.md',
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
] as const;
type PlatformDescriptor = (typeof PLATFORM_PACKAGES)[number];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporaryDirectories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true })));
});

const octal = (value: number, length: number): string =>
  value.toString(8).padStart(length - 1, '0') + '\0';

const tarEntry = (path: string, data: Buffer, type = '0'): Buffer => {
  const header = Buffer.alloc(TAR_BLOCK_SIZE);
  header.write(path, 0, 100, 'utf8');
  header.write(octal(0o644, 8), 100, 8, 'ascii');
  header.write(octal(0, 8), 108, 8, 'ascii');
  header.write(octal(0, 8), 116, 8, 'ascii');
  header.write(octal(data.length, 12), 124, 12, 'ascii');
  header.write(octal(0, 12), 136, 12, 'ascii');
  header.fill(32, 148, 156);
  header.write(type, 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.write(checksum.toString(8).padStart(6, '0'), 148, 6, 'ascii');
  header[154] = 0;
  header[155] = 32;
  const padding = Buffer.alloc(
    Math.ceil(data.length / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE - data.length,
  );
  return Buffer.concat([header, data, padding]);
};

const npmArchive = (entries: Array<{
  path: string;
  data?: Buffer | string;
  type?: string;
}>): Buffer => gzipSync(Buffer.concat([
  ...entries.map((entry) => tarEntry(
    entry.path,
    Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data ?? ''),
    entry.type,
  )),
  Buffer.alloc(TAR_BLOCK_SIZE * 2),
]));

const paxRecord = (key: string, value: string): Buffer => {
  const body = `${key}=${value}\n`;
  let length = Buffer.byteLength(body) + 3;
  while (true) {
    const record = `${length} ${body}`;
    const actualLength = Buffer.byteLength(record);
    if (actualLength === length) return Buffer.from(record);
    length = actualLength;
  }
};

const archiveEntry = async (
  staging: string,
  file: string,
  bytes: Buffer,
  fields: Record<string, unknown>,
) => {
  await writeFile(join(staging, file), bytes);
  return {
    ...fields,
    file,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
};

const rootArchiveBytes = (
  packageManifest: Record<string, unknown>,
  overrides: Record<string, unknown> = {},
  fileOverrides: Record<string, string | Buffer> = {},
): Buffer => npmArchive([
  {
    path: 'package/package.json',
    data: JSON.stringify({ ...packageManifest, ...overrides }),
  },
  ...ROOT_REQUIRED_FILES.map((path) => ({
    path: `package/${path}`,
    data: fileOverrides[path] ?? ROOT_LEGAL_CONTENTS[path]
      ?? (path === BUILD_IDENTITY_PATH ? JSON.stringify(ROOT_BUILD_IDENTITY) : ''),
  })),
  ...Object.entries(fileOverrides).filter(([path]) => !(ROOT_REQUIRED_FILES as readonly string[]).includes(path))
    .map(([path, data]) => ({ path: `package/${path}`, data })),
]);

const platformPackageManifest = (
  packageManifest: Record<string, unknown>,
  descriptor: PlatformDescriptor,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => {
  const { target } = descriptor;
  const binary = nativeBinaryName(target);
  const name = platformPackageName(String(packageManifest.name), target);
  const platformManifest: Record<string, unknown> = {
    name,
    version: packageManifest.version,
    main: binary,
    files: [binary, 'LICENSE', ...PLATFORM_LEGAL_FILES],
    license: 'MIT',
    os: [descriptor.os],
    cpu: [descriptor.arch],
    scripts: { prepublishOnly: DIRECT_PUBLISH_GUARD },
  };
  if (descriptor.os === 'linux') platformManifest.libc = [descriptor.libc];
  Object.assign(platformManifest, overrides);
  return platformManifest;
};

const platformArchiveBytes = (
  packageManifest: Record<string, unknown>,
  descriptor: PlatformDescriptor,
  overrides: Record<string, unknown> = {},
  fileOverrides: Record<string, string | Buffer> = {},
): Buffer => {
  const { target } = descriptor;
  const binary = nativeBinaryName(target);
  const platformManifest = platformPackageManifest(
    packageManifest,
    descriptor,
    overrides,
  );
  return npmArchive([
    { path: 'package/package.json', data: JSON.stringify(platformManifest) },
    { path: 'package/LICENSE', data: fileOverrides.LICENSE ?? 'MIT' },
    { path: `package/${binary}`, data: 'native-binary-probe' },
    ...PLATFORM_LEGAL_FILES.map((file) => ({
      path: `package/${file}`,
      data: fileOverrides[file] ?? (file.endsWith('.json') ? '{}' : '# Third-party notices'),
    })),
  ]);
};

const replaceRetainedArchive = async (
  release: Awaited<ReturnType<typeof createValidRelease>>,
  entry: { file: string; sha256: string },
  bytes: Buffer,
): Promise<void> => {
  await writeFile(join(release.staging, entry.file), bytes);
  entry.sha256 = createHash('sha256').update(bytes).digest('hex');
  await writeFile(
    join(release.staging, 'manifest.json'),
    `${JSON.stringify(release.manifest)}\n`,
  );
};

const createValidRelease = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-release-archives-')));
  temporaryDirectories.push(root);
  const staging = join(root, 'release-packages');
  await mkdir(staging);
  const packageManifest = JSON.parse(
    await readFile(resolve('package.json'), 'utf8'),
  ) as Record<string, unknown>;
  await writeFile(join(root, 'package.json'), JSON.stringify(packageManifest));

  const rootArchive = rootArchiveBytes(packageManifest);
  const rootEntry = await archiveEntry(
    staging,
    'ndarx-0.0.1.tgz',
    rootArchive,
    { name: packageManifest.name, version: packageManifest.version },
  );

  const platforms = [];
  for (const descriptor of PLATFORM_PACKAGES) {
    const { target } = descriptor;
    const name = platformPackageName(String(packageManifest.name), target);
    const expectedPlatformManifest = platformPackageManifest(
      packageManifest,
      descriptor,
    );
    const packageDirectory = join(root, 'npm', target);
    await mkdir(packageDirectory, { recursive: true });
    await writeFile(
      join(packageDirectory, 'package.json'),
      JSON.stringify(expectedPlatformManifest),
    );
    const bytes = platformArchiveBytes(packageManifest, descriptor);
    platforms.push(await archiveEntry(
      staging,
      `${name}-0.0.1.tgz`,
      bytes,
      { target, name, version: packageManifest.version },
    ));
  }
  const manifest = {
    schemaVersion: 1,
    packageVersion: packageManifest.version,
    root: rootEntry,
    platforms,
  };
  await writeFile(join(staging, 'manifest.json'), `${JSON.stringify(manifest)}\n`);
  return { root, staging, manifest, packageManifest };
};

describe('retained release archive validation', () => {
  it('publishes only private snapshots that still match retained archive digests', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-publish-snapshot-')));
    temporaryDirectories.push(root);
    const retained = join(root, 'retained');
    const privateDirectory = join(root, 'private');
    await mkdir(retained);
    await mkdir(privateDirectory);
    const entries = [
      { name: 'ndarx-platform', file: 'platform.tgz', bytes: Buffer.from('platform archive') },
      { name: 'ndarx', file: 'root.tgz', bytes: Buffer.from('root archive') },
    ];
    for (const entry of entries) await writeFile(join(retained, entry.file), entry.bytes);
    const references = entries.map(({ name, file, bytes }) => ({
      name, tarball: join(retained, file), sha256: createHash('sha256').update(bytes).digest('hex'),
    }));
    const staged = await stagePublicationArchives(references, retained, privateDirectory);
    expect(staged.map(({ tarball }) => tarball)).toEqual(entries.map(({ file }) => join(privateDirectory, file)));
    expect(staged[0].integrity).toBe(`sha512-${createHash('sha512').update(entries[0].bytes).digest('base64')}`);
    await writeFile(references[0].tarball, 'changed original');
    expect(await assertPublicationArchive(staged[0], privateDirectory)).toEqual(entries[0].bytes);
    await writeFile(staged[1].tarball, 'changed private copy');
    await expect(assertPublicationArchive(staged[1], privateDirectory))
      .rejects.toThrow(/Publication archive changed after validation: ndarx/);
    await mkdir(join(root, 'another-private'));
    await expect(stagePublicationArchives(references, retained, join(root, 'another-private')))
      .rejects.toThrow(/Publication archive changed after validation: ndarx-platform/);
  });

  it('rejects platform legal bytes that drift from the retained root despite valid archive hashes', async () => {
    for (const file of ['LICENSE', ...PLATFORM_LEGAL_FILES]) {
      const release = await createValidRelease();
      const descriptor = PLATFORM_PACKAGES[0];
      const bytes = platformArchiveBytes(release.packageManifest, descriptor, {}, { [file]: 'tampered' });
      await replaceRetainedArchive(release, release.manifest.platforms[0], bytes);
      await expect(loadReleaseArchives('release-packages', { root: release.root }))
        .rejects.toThrow(`${descriptor.target} archived ${file} differs from the retained root legal metadata`);
    }
  });

  it('accepts one exact root plus seven-platform archive set', async () => {
    const release = await createValidRelease();
    const loaded = await loadReleaseArchives('release-packages', { root: release.root });
    expect(loaded.platformTarballs.size).toBe(7);
    expect(loaded.platformNativeArtifacts.size).toBe(7);
    for (const { target } of PLATFORM_PACKAGES) {
      const inspected = inspectNpmArchiveBytes(await readFile(loaded.platformTarballs.get(target)!), {
        digestFiles: [nativeBinaryName(target)],
      });
      expect(loaded.platformNativeArtifacts.get(target)).toEqual(inspected.fileDigests!.get(nativeBinaryName(target)));
    }
    expect(loaded.rootTarball).toBe(join(release.staging, release.manifest.root.file));
    expect(loaded.rootBuildIdentity).toEqual(ROOT_BUILD_IDENTITY);
    expect([...loaded.rootWasmArtifacts.keys()].sort()).toEqual(['wasm-dist/ndarx_wasm.js', 'wasm-dist/ndarx_wasm_bg.wasm']);
    // Inventory may describe empty fixture members; collectors must reject an
    // absent or empty selected artifact rather than inventing a descriptor.
    expect(loaded.rootWasmArtifacts.get('wasm-dist/ndarx_wasm_bg.wasm')).toEqual({
      sha256: createHash('sha256').update('').digest('hex'), sizeBytes: 0,
    });
    expect(loaded.rootWasmArtifacts.has('wasm-dist/ndarx_wasm_simd_bg.wasm')).toBe(false);
    expect(loaded.manifestSha256).toBe(createHash('sha256')
      .update(await readFile(join(release.staging, 'manifest.json'))).digest('hex'));
  });

  it('binds parsed manifest, checksum, contents, and build identity to one snapshot each', async () => {
    const release = await createValidRelease();
    const manifestPath = join(release.staging, 'manifest.json');
    const archivePath = join(release.staging, release.manifest.root.file);
    const platformPath = join(release.staging, release.manifest.platforms[0].file);
    const binary = nativeBinaryName(PLATFORM_PACKAGES[0].target);
    const originalNative = inspectNpmArchiveBytes(await readFile(platformPath), { digestFiles: [binary] }).fileDigests!.get(binary);
    const originalRoot = inspectNpmArchiveBytes(await readFile(archivePath), {
      includeWasmArtifacts: true, includeRuntimeArtifacts: true,
    });
    const manifestBytes = await readFile(manifestPath);
    const originalRead = boundedEvidence.readBoundedFile;
    const reads = new Map<string, number>();
    vi.spyOn(boundedEvidence, 'readBoundedFile').mockImplementation(async (...args) => {
      const bytes = await originalRead(...args);
      const file = String(args[1]);
      reads.set(file, (reads.get(file) ?? 0) + 1);
      // Replace only disposable fixture paths after the reader has returned a
      // valid snapshot. A second path read would either fail or change identity.
      if (file === manifestPath) await writeFile(file, '{"schemaVersion":0}');
      if (file === archivePath || file === platformPath) await writeFile(file, 'not a gzip archive');
      return bytes;
    });

    const loaded = await loadReleaseArchives('release-packages', { root: release.root });
    expect(loaded.manifest).toEqual(release.manifest);
    expect(loaded.manifestSha256).toBe(createHash('sha256').update(manifestBytes).digest('hex'));
    expect(loaded.rootBuildIdentity).toEqual(ROOT_BUILD_IDENTITY);
    expect(reads.get(manifestPath)).toBe(1);
    expect(reads.get(archivePath)).toBe(1);
    expect(reads.get(platformPath)).toBe(1);
    expect(loaded.platformNativeArtifacts.get(PLATFORM_PACKAGES[0].target)).toEqual(originalNative);
    expect(loaded.rootWasmArtifacts).toEqual(originalRoot.wasmArtifacts);
    expect(loaded.rootRuntimeArtifacts).toEqual(originalRoot.runtimeArtifacts);
  });

  it('returns exact metadata-only root Wasm snapshots for every compiled flavor', async () => {
    const release = await createValidRelease();
    const payloads = Object.fromEntries(['ndarx_wasm', 'ndarx_wasm_simd', 'ndarx_wasm_relaxed_simd']
      .flatMap((base, index) => [
        [`wasm-dist/${base}.js`, Buffer.from(`// synthetic module ${index}\n`)],
        [`wasm-dist/${base}_bg.wasm`, Buffer.from([0, 97, 115, 109, index, 255])],
      ])) as Record<string, Buffer>;
    const bytes = rootArchiveBytes(release.packageManifest, {}, { ...payloads,
      'wasm-dist/unrelated.js': 'not a contracted flavor', 'wasm-dist/ndarx_wasm_simd.d.ts': 'export {};\n' });
    await replaceRetainedArchive(release, release.manifest.root, bytes);
    const inspected = inspectNpmArchiveBytes(bytes, { includeWasmArtifacts: true });
    const expected = new Map(Object.entries(payloads).map(([path, payload]) => [path, {
      sha256: createHash('sha256').update(payload).digest('hex'), sizeBytes: payload.length,
    }]));
    expect(inspected.wasmArtifacts).toEqual(expected);
    expect(Object.keys(inspected).sort()).toEqual(['files', 'packageManifest', 'wasmArtifacts']);
    expect(inspectNpmArchiveBytes(bytes)).not.toHaveProperty('wasmArtifacts');
    const loaded = await loadReleaseArchives('release-packages', { root: release.root });
    expect(loaded.rootWasmArtifacts).toEqual(expected);
    for (const descriptor of loaded.rootWasmArtifacts.values()) {
      expect(Object.keys(descriptor).sort()).toEqual(['sha256', 'sizeBytes']);
      expect(Buffer.isBuffer(descriptor)).toBe(false);
    }
    const scalar = 'wasm-dist/ndarx_wasm.js';
    const combined = inspectNpmArchiveBytes(bytes, { includeWasmArtifacts: true, digestFiles: [scalar] });
    expect(combined.fileDigests!.get(scalar)).toEqual(expected.get(scalar));
  });

  it('keeps missing optional flavors explicit and rejects incomplete root flavor pairs', async () => {
    expect(inspectNpmArchiveBytes(npmArchive([{ path: 'package/package.json', data: '{}' }]), {
      includeWasmArtifacts: true,
    }).wasmArtifacts).toEqual(new Map());
    for (const flavor of ['simd', 'relaxed_simd']) {
      const release = await createValidRelease();
      await replaceRetainedArchive(release, release.manifest.root, rootArchiveBytes(release.packageManifest, {}, {
        [`wasm-dist/ndarx_wasm_${flavor}.js`]: 'synthetic module with missing binary',
      }));
      await expect(loadReleaseArchives('release-packages', { root: release.root })).rejects.toThrow(/incomplete Wasm .* pair/);
    }
    for (const includeWasmArtifacts of [null, 'true', 1, {}, []]) {
      expect(() => inspectNpmArchiveBytes(Buffer.alloc(0), { includeWasmArtifacts })).toThrow(/must be a boolean/);
    }
  });

  it('binds the complete copied runtime inventory, including root loader and auxiliary bytes', async () => {
    const release = await createValidRelease();
    const payloads = {
      'index.js': 'synthetic root loader bytes', 'dist/index.js': 'synthetic stable entry',
      'dist/auxiliary/empty.txt': '', 'dist/auxiliary/metadata.json': '{"synthetic":true}',
      'wasm-dist/package.json': '{"type":"commonjs"}', 'wasm-dist/ndarx_wasm.d.ts': 'export {};',
      'wasm-dist/unselected.txt': 'captured metadata; not selected for runtime isolation',
      'README.md': 'not a copied runtime member',
    };
    const bytes = rootArchiveBytes(release.packageManifest, {}, payloads);
    await replaceRetainedArchive(release, release.manifest.root, bytes);
    const loaded = await loadReleaseArchives('release-packages', { root: release.root });
    const inspected = inspectNpmArchiveBytes(bytes, { includeRuntimeArtifacts: true });
    const expectedPaths = ['package.json', ...ROOT_REQUIRED_FILES, ...Object.keys(payloads)]
      .filter((path) => path === 'package.json' || path === 'index.js' || path.startsWith('dist/') || path.startsWith('wasm-dist/'));
    expect([...loaded.rootRuntimeArtifacts.keys()].sort()).toEqual([...new Set(expectedPaths)].sort());
    expect(loaded.rootRuntimeArtifacts).toEqual(inspected.runtimeArtifacts);
    expect(inspectNpmArchiveBytes(bytes)).not.toHaveProperty('runtimeArtifacts');
    const selectedLegal = inspectNpmArchiveBytes(bytes, {
      includeRuntimeArtifacts: true, digestFiles: ['README.md', 'LICENSE'],
    });
    expect(selectedLegal.runtimeArtifacts!.get('index.js')).toEqual(loaded.rootRuntimeArtifacts.get('index.js'));
    expect(selectedLegal.fileDigests!.get('README.md')).toEqual({
      sha256: createHash('sha256').update(payloads['README.md']).digest('hex'),
      sizeBytes: Buffer.byteLength(payloads['README.md']),
    });
    expect(selectedLegal.fileDigests!.get('LICENSE')).toEqual({
      sha256: createHash('sha256').update(ROOT_LEGAL_CONTENTS.LICENSE).digest('hex'),
      sizeBytes: Buffer.byteLength(ROOT_LEGAL_CONTENTS.LICENSE),
    });
    for (const [path, content] of Object.entries(payloads)) {
      if (path === 'README.md') continue;
      expect(loaded.rootRuntimeArtifacts.get(path)).toEqual({
        sha256: createHash('sha256').update(content).digest('hex'), sizeBytes: Buffer.byteLength(content),
      });
    }
    for (const descriptor of loaded.rootRuntimeArtifacts.values()) expect(Object.keys(descriptor).sort()).toEqual(['sha256', 'sizeBytes']);
    expect(loaded.rootRuntimeArtifacts.get('wasm-dist/ndarx_wasm_bg.wasm'))
      .toEqual(loaded.rootWasmArtifacts.get('wasm-dist/ndarx_wasm_bg.wasm'));
    for (const includeRuntimeArtifacts of [null, 'true', 1, {}, []]) {
      expect(() => inspectNpmArchiveBytes(Buffer.alloc(0), { includeRuntimeArtifacts })).toThrow(/must be a boolean/);
    }
    const changed = inspectNpmArchiveBytes(rootArchiveBytes(release.packageManifest, {}, {
      ...payloads, 'index.js': `${payloads['index.js']} changed`,
    }), { includeRuntimeArtifacts: true });
    expect(changed.runtimeArtifacts!.get('index.js')).not.toEqual(loaded.rootRuntimeArtifacts.get('index.js'));
  });

  it('enforces root Wasm member bounds before hashing, including PAX paths', () => {
    expect(MAX_ARCHIVE_WASM_MODULE_BYTES).toBe(MAX_WASM_JAVASCRIPT_ARTIFACT_BYTES);
    expect(MAX_ARCHIVE_WASM_BINARY_BYTES).toBe(MAX_WASM_BINARY_ARTIFACT_BYTES);
    for (const base of ['ndarx_wasm', 'ndarx_wasm_simd', 'ndarx_wasm_relaxed_simd']) {
      for (const [extension, maximum] of [['.js', MAX_ARCHIVE_WASM_MODULE_BYTES], ['_bg.wasm', MAX_ARCHIVE_WASM_BINARY_BYTES]] as const) {
        for (const pax of [false, true]) {
          const path = `package/wasm-dist/${base}${extension}`;
          const header = tarEntry(pax ? 'package/placeholder' : path, Buffer.alloc(0));
          header.write(octal(maximum + 1, 12), 124, 12, 'ascii');
          header.fill(32, 148, 156);
          header.write(header.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0'), 148, 6, 'ascii');
          header[154] = 0;
          header[155] = 32;
          // Deliberately truncated declared-oversize members exercise the header
          // guard without allocating hundreds of MiB of synthetic payload.
          const bytes = gzipSync(Buffer.concat([
            tarEntry('package/package.json', Buffer.from('{}')),
            ...(pax ? [tarEntry('package/PaxHeader', paxRecord('path', path), 'x')] : []),
            header, Buffer.alloc(TAR_BLOCK_SIZE * 2),
          ]));
          expect(() => inspectNpmArchiveBytes(bytes, { includeWasmArtifacts: true }))
            .toThrow(`exceeds its ${maximum} byte size limit`);
          expect(() => inspectNpmArchiveBytes(bytes)).toThrow(/archive bounds/);
        }
      }
    }
  });

  it('bounds root loader and auxiliary runtime members as well as selected Wasm members', () => {
    expect(MAX_ARCHIVE_RUNTIME_FILE_BYTES).toBe(MAX_WASM_JAVASCRIPT_ARTIFACT_BYTES);
    for (const path of ['index.js', 'dist/index.js', 'dist/auxiliary.txt', 'wasm-dist/package.json']) {
      const header = tarEntry(`package/${path}`, Buffer.alloc(0));
      header.write(octal(MAX_ARCHIVE_RUNTIME_FILE_BYTES + 1, 12), 124, 12, 'ascii');
      header.fill(32, 148, 156);
      header.write(header.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0'), 148, 6, 'ascii');
      header[154] = 0; header[155] = 32;
      const bytes = gzipSync(Buffer.concat([tarEntry('package/package.json', Buffer.from('{}')),
        header, Buffer.alloc(TAR_BLOCK_SIZE * 2)]));
      expect(() => inspectNpmArchiveBytes(bytes, { includeRuntimeArtifacts: true }))
        .toThrow(`exceeds its ${MAX_ARCHIVE_RUNTIME_FILE_BYTES} byte size limit`);
    }
  });

  it('returns only selected regular member digest/size metadata without changing default inspection', () => {
    const native = Buffer.from([0, 1, 127, 128, 255]);
    const archive = npmArchive([
      { path: 'package/package.json', data: '{}' },
      { path: 'package/native.node', data: native },
      { path: 'package/dist/index.js', data: 'exports.test = true;' },
    ]);
    const plain = inspectNpmArchiveBytes(archive);
    expect(Object.keys(plain).sort()).toEqual(['files', 'packageManifest']);
    expect(inspectNpmArchiveBytes(archive, { digestFiles: [] }).fileDigests).toEqual(new Map());
    expect(inspectNpmArchiveBytes(archive, { digestFiles: ['native.node'] })).toEqual({ ...plain,
      fileDigests: new Map([['native.node', {
        sha256: createHash('sha256').update(native).digest('hex'), sizeBytes: native.length,
      }]]),
    });
    expect(() => inspectNpmArchiveBytes(archive, { digestFiles: ['missing.node'] }))
      .toThrow(/missing requested regular digest member/);
  });

  it('rejects malformed, repeated, and non-regular digest selectors', () => {
    const archive = npmArchive([
      { path: 'package/package.json', data: '{}' },
      { path: 'package/dist/', type: '5' },
      { path: 'package/dist/index.js', data: '' },
    ]);
    for (const digestFiles of [
      null, 'dist/index.js', {}, [null], [1], Array(1), [''], ['../x'], ['/x'], ['dist//x'],
      ['dist/./x'], ['dist/../x'], ['dist\\x'], ['dist\0x'], ['dist/index.js', 'dist/index.js'],
    ]) expect(() => inspectNpmArchiveBytes(archive, { digestFiles })).toThrow();
    expect(() => inspectNpmArchiveBytes(archive, { digestFiles: ['dist'] }))
      .toThrow(/missing requested regular digest member/);
  });

  it('rejects oversized compressed archives before reading sparse payloads', async () => {
    const release = await createValidRelease();
    const archivePath = join(release.staging, release.manifest.root.file);
    const handle = await open(archivePath, 'w');
    try {
      await handle.truncate(MAX_COMPRESSED_ARCHIVE_BYTES + 1);
    } finally {
      await handle.close();
    }
    await expect(inspectNpmArchive(archivePath)).rejects.toThrow(/size|limit|large|maximum/i);
    await expect(loadReleaseArchives('release-packages', { root: release.root }))
      .rejects.toThrow(/size|limit|large|maximum/i);
  });

  it('rejects oversized checkout, release, and archived package metadata', async () => {
    for (const relativePath of [
      ['package.json'],
      ['release-packages', 'manifest.json'],
      ['npm', PLATFORM_PACKAGES[0].target, 'package.json'],
    ]) {
      const release = await createValidRelease();
      await writeFile(join(release.root, ...relativePath), Buffer.alloc(MAX_ARCHIVE_MANIFEST_BYTES + 1, 32));
      await expect(loadReleaseArchives('release-packages', { root: release.root }))
        .rejects.toThrow(/size|limit|large|maximum/i);
    }
    expect(() => inspectNpmArchiveBytes(npmArchive([{
      path: 'package/package.json', data: Buffer.alloc(MAX_ARCHIVE_MANIFEST_BYTES + 1, 32),
    }]))).toThrow(/package.json exceeds the 1 MiB metadata limit/);
    expect(() => inspectNpmArchiveBytes(npmArchive([
      { path: 'package/package.json', data: '{}' },
      { path: `package/${BUILD_IDENTITY_PATH}`, data: Buffer.alloc(64 * 1024 + 1, 32) },
    ]), { includeBuildIdentity: true })).toThrow(/build identity exceeds the 64 KiB metadata limit/);
  });

  it('rejects malformed UTF-8 in every parsed manifest and packaged build identity', async () => {
    const malformedJson = Buffer.concat([Buffer.from('{"probe":"'), Buffer.from([0xff]), Buffer.from('"}')]);
    for (const relativePath of [
      ['package.json'],
      ['release-packages', 'manifest.json'],
      ['npm', PLATFORM_PACKAGES[0].target, 'package.json'],
    ]) {
      const release = await createValidRelease();
      await writeFile(join(release.root, ...relativePath), malformedJson);
      await expect(loadReleaseArchives('release-packages', { root: release.root }))
        .rejects.toThrow(/encoded data|encoding|UTF-8/i);
    }
    expect(() => inspectNpmArchiveBytes(npmArchive([
      { path: 'package/package.json', data: malformedJson },
    ]))).toThrow(/Invalid archived package.json/);
    expect(() => inspectNpmArchiveBytes(npmArchive([
      { path: 'package/package.json', data: '{}' },
      { path: `package/${BUILD_IDENTITY_PATH}`, data: malformedJson },
    ]), { includeBuildIdentity: true })).toThrow(/Invalid archived build identity/);
  });

  it('rejects non-regular archives and metadata and symlinked staging directories', async () => {
    for (const relativePath of [
      ['package.json'],
      ['release-packages', 'manifest.json'],
      ['npm', PLATFORM_PACKAGES[0].target, 'package.json'],
    ]) {
      const release = await createValidRelease();
      const path = join(release.root, ...relativePath);
      await rm(path);
      await mkdir(path);
      await expect(loadReleaseArchives('release-packages', { root: release.root }))
        .rejects.toThrow(/regular|file|staging entry/i);
    }
    const directoryRelease = await createValidRelease();
    const archivePath = join(directoryRelease.staging, directoryRelease.manifest.root.file);
    await rm(archivePath);
    await mkdir(archivePath);
    await expect(inspectNpmArchive(archivePath)).rejects.toThrow(/regular|file/i);
    await expect(loadReleaseArchives('release-packages', { root: directoryRelease.root }))
      .rejects.toThrow(/Unexpected release staging entry/);

    const linkedRelease = await createValidRelease();
    const physicalStaging = join(linkedRelease.root, 'physical-release-packages');
    await rename(linkedRelease.staging, physicalStaging);
    await symlink(physicalStaging, linkedRelease.staging, process.platform === 'win32' ? 'junction' : 'dir');
    await expect(loadReleaseArchives('release-packages', { root: linkedRelease.root }))
      .rejects.toThrow(/physical|symlink|symbolic/i);
    await expect(inspectNpmArchive(join(linkedRelease.staging, linkedRelease.manifest.root.file)))
      .rejects.toThrow(/physical|symlink|symbolic/i);
  });

  it('rejects unsafe paths, archive links, and duplicate entries', async () => {
    const directory = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-malicious-archive-')));
    temporaryDirectories.push(directory);
    for (const [name, bytes, message] of [
      [
        'traversal.tgz',
        npmArchive([{ path: 'package/../escape', data: 'bad' }]),
        /unsafe path/,
      ],
      [
        'link.tgz',
        npmArchive([{ path: 'package/link', type: '2' }]),
        /Unsupported tar entry type/,
      ],
      [
        'duplicate.tgz',
        npmArchive([
          { path: 'package/package.json', data: '{}' },
          { path: 'package/package.json', data: '{}' },
        ]),
        /Duplicate tar entry/,
      ],
      [
        'file-parent-conflict.tgz',
        npmArchive([
          { path: 'package/package.json', data: '{}' },
          { path: 'package/dist', data: 'not-a-directory' },
          { path: 'package/dist/index.js', data: 'nested-file' },
        ]),
        /regular file is also used as a parent directory/,
      ],
    ] as const) {
      const path = join(directory, name);
      await writeFile(path, bytes);
      await expect(inspectNpmArchive(path)).rejects.toThrow(message);
    }
  });

  it('contains extended paths to one entry and rejects hidden trailing data', async () => {
    const directory = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-hostile-pax-')));
    temporaryDirectories.push(directory);
    const leakedPaxPath = gzipSync(Buffer.concat([
      tarEntry(
        'PaxHeaders/directory',
        paxRecord('path', 'package/package.json'),
        'x',
      ),
      tarEntry('package/metadata/', Buffer.alloc(0), '5'),
      tarEntry('package/../escape', Buffer.from('{}')),
      Buffer.alloc(TAR_BLOCK_SIZE * 2),
    ]));
    const hiddenAfterTerminator = gzipSync(Buffer.concat([
      tarEntry('package/package.json', Buffer.from('{}')),
      Buffer.alloc(TAR_BLOCK_SIZE * 2),
      tarEntry('package/../escape', Buffer.from('bad')),
      Buffer.alloc(TAR_BLOCK_SIZE * 2),
    ]));
    const paxSizeOverride = gzipSync(Buffer.concat([
      tarEntry('PaxHeaders/package.json', paxRecord('size', '0'), 'x'),
      tarEntry('package/package.json', Buffer.from('{}')),
      Buffer.alloc(TAR_BLOCK_SIZE * 2),
    ]));
    const sparseOverride = gzipSync(Buffer.concat([
      tarEntry(
        'PaxHeaders/package.json',
        paxRecord('GNU.sparse.realsize', '4096'),
        'x',
      ),
      tarEntry('package/package.json', Buffer.from('{}')),
      Buffer.alloc(TAR_BLOCK_SIZE * 2),
    ]));
    const unexpectedDirectory = npmArchive([
      { path: 'package/package.json', data: '{}' },
      { path: 'package/unexpected-empty/', type: '5' },
    ]);
    const danglingMetadataPax = gzipSync(Buffer.concat([
      tarEntry('PaxHeaders/package.json', paxRecord('comment', 'metadata'), 'x'),
      Buffer.alloc(TAR_BLOCK_SIZE * 2),
    ]));
    const stackedLocalExtensions = gzipSync(Buffer.concat([
      tarEntry('PaxHeaders/first', paxRecord('comment', 'metadata'), 'x'),
      tarEntry(
        'PaxHeaders/second',
        paxRecord('path', 'package/package.json'),
        'x',
      ),
      tarEntry('package/package.json', Buffer.from('{}')),
      Buffer.alloc(TAR_BLOCK_SIZE * 2),
    ]));
    const interruptedLocalExtension = gzipSync(Buffer.concat([
      tarEntry('PaxHeaders/local', paxRecord('comment', 'metadata'), 'x'),
      tarEntry('PaxHeaders/global', paxRecord('comment', 'global metadata'), 'g'),
      tarEntry('package/package.json', Buffer.from('{}')),
      Buffer.alloc(TAR_BLOCK_SIZE * 2),
    ]));

    for (const [name, bytes, message] of [
      ['pax-path-leak.tgz', leakedPaxPath, /unsafe path/],
      ['trailing-data.tgz', hiddenAfterTerminator, /data after.*terminator/],
      ['pax-size.tgz', paxSizeOverride, /PAX field "size" is not allowed/],
      ['gnu-sparse.tgz', sparseOverride, /PAX field "GNU\.sparse\.realsize" is not allowed/],
      ['empty-directory.tgz', unexpectedDirectory, /Unexpected empty tar directory/],
      ['dangling-pax.tgz', danglingMetadataPax, /dangling local extended header/],
      ['stacked-pax.tgz', stackedLocalExtensions, /stacked local extended headers/],
      ['interrupted-pax.tgz', interruptedLocalExtension, /must apply to the next entry/],
    ] as const) {
      const path = join(directory, name);
      await writeFile(path, bytes);
      await expect(inspectNpmArchive(path)).rejects.toThrow(message);
    }
  });

  it('fails closed on checksum changes, duplicate filenames, and extra staging entries', async () => {
    const checksumRelease = await createValidRelease();
    checksumRelease.manifest.root.sha256 = '0'.repeat(64);
    await writeFile(
      join(checksumRelease.staging, 'manifest.json'),
      JSON.stringify(checksumRelease.manifest),
    );
    await expect(loadReleaseArchives('release-packages', { root: checksumRelease.root }))
      .rejects.toThrow(/checksum mismatch/);

    const duplicateRelease = await createValidRelease();
    duplicateRelease.manifest.platforms[0].file = duplicateRelease.manifest.root.file;
    await writeFile(
      join(duplicateRelease.staging, 'manifest.json'),
      JSON.stringify(duplicateRelease.manifest),
    );
    await expect(loadReleaseArchives('release-packages', { root: duplicateRelease.root }))
      .rejects.toThrow(/filenames must be unique/);

    const extraRelease = await createValidRelease();
    await mkdir(join(extraRelease.staging, 'unexpected-directory'));
    await expect(loadReleaseArchives('release-packages', { root: extraRelease.root }))
      .rejects.toThrow(/Unexpected release staging entry/);
  });

  it('rejects root/platform identity and selector mutations with matching digests', async () => {
    const rootIdentityRelease = await createValidRelease();
    await replaceRetainedArchive(
      rootIdentityRelease,
      rootIdentityRelease.manifest.root,
      rootArchiveBytes(rootIdentityRelease.packageManifest, { name: 'ndarx-shadow' }),
    );
    await expect(loadReleaseArchives('release-packages', {
      root: rootIdentityRelease.root,
    })).rejects.toThrow(/Archived root package identity does not match/);

    const platformIdentityRelease = await createValidRelease();
    const platformDescriptor = PLATFORM_PACKAGES[0];
    const platformEntry = platformIdentityRelease.manifest.platforms.find(
      (entry) => entry.target === platformDescriptor.target,
    )!;
    await replaceRetainedArchive(
      platformIdentityRelease,
      platformEntry,
      platformArchiveBytes(
        platformIdentityRelease.packageManifest,
        platformDescriptor,
        { name: 'ndarx-shadow-platform' },
      ),
    );
    await expect(loadReleaseArchives('release-packages', {
      root: platformIdentityRelease.root,
    })).rejects.toThrow(/archived package identity does not match/);

    const selectorRelease = await createValidRelease();
    const linuxDescriptor = PLATFORM_PACKAGES.find(
      (entry) => entry.target === 'linux-x64-gnu',
    )!;
    const linuxEntry = selectorRelease.manifest.platforms.find(
      (entry) => entry.target === linuxDescriptor.target,
    )!;
    await replaceRetainedArchive(
      selectorRelease,
      linuxEntry,
      platformArchiveBytes(
        selectorRelease.packageManifest,
        linuxDescriptor,
        { libc: ['musl'] },
      ),
    );
    await expect(loadReleaseArchives('release-packages', {
      root: selectorRelease.root,
    })).rejects.toThrow(/archived selectors do not match/);
  });

  it('rejects exact-manifest backdoors and install lifecycle scripts with matching digests', async () => {
    for (const overrides of [
      { main: 'dist/shadow.js' },
      { exports: { '.': './dist/shadow.js' } },
    ]) {
      const release = await createValidRelease();
      await replaceRetainedArchive(
        release,
        release.manifest.root,
        rootArchiveBytes(release.packageManifest, overrides),
      );
      await expect(loadReleaseArchives('release-packages', { root: release.root }))
        .rejects.toThrow(/manifest does not exactly match the checkout/);
    }

    const lifecycleRelease = await createValidRelease();
    const rootScripts = lifecycleRelease.packageManifest.scripts as Record<string, string>;
    await replaceRetainedArchive(
      lifecycleRelease,
      lifecycleRelease.manifest.root,
      rootArchiveBytes(lifecycleRelease.packageManifest, {
        scripts: { ...rootScripts, install: 'node dist/shadow.js' },
      }),
    );
    await expect(loadReleaseArchives('release-packages', {
      root: lifecycleRelease.root,
    })).rejects.toThrow(/must not define install lifecycle scripts: install/);

    const platformRelease = await createValidRelease();
    const descriptor = PLATFORM_PACKAGES[0];
    const platformEntry = platformRelease.manifest.platforms.find(
      (entry) => entry.target === descriptor.target,
    )!;
    await replaceRetainedArchive(
      platformRelease,
      platformEntry,
      platformArchiveBytes(platformRelease.packageManifest, descriptor, {
        scripts: {
          prepublishOnly: DIRECT_PUBLISH_GUARD,
          postinstall: 'node shadow.js',
        },
      }),
    );
    await expect(loadReleaseArchives('release-packages', {
      root: platformRelease.root,
    })).rejects.toThrow(/must not define install lifecycle scripts: postinstall/);
  });

  it('requires an explicit checked-out promotion tag before inspecting archives or npm', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-publish-tag-')));
    temporaryDirectories.push(root);
    await writeFile(join(root, 'package.json'), JSON.stringify({
      name: 'ndarx',
      version: '0.1.0-alpha.1',
    }));
    const marker = join(root, 'npm-was-invoked');
    const npmProbe = join(root, 'npm-probe.mjs');
    await writeFile(npmProbe, `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'called');`);

    const result = spawnSync(
      process.execPath,
      [resolve('scripts/publish-release.mjs')],
      {
        cwd: root,
        encoding: 'utf8',
        env: {
          ...process.env,
          // The ambient workflow-dispatch ref must never authorize a promotion.
          GITHUB_REF_NAME: 'v0.1.0-alpha.1',
          npm_execpath: npmProbe,
        },
      },
    );
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}\n${result.stderr}`).toMatch(/NDARX_RELEASE_TAG must be v0\.1\.0-alpha\.1/);
    await expect(readFile(marker)).rejects.toThrow();
  });

  it('requires A5 before reading release archives or invoking npm, even with bootstrap authority', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-publish-order-')));
    temporaryDirectories.push(root);
    const staging = join(root, 'release-packages');
    await mkdir(staging);
    await writeFile(join(root, 'package.json'), JSON.stringify({
      name: 'ndarx',
      version: '0.1.0-alpha.1',
    }));
    await writeFile(join(staging, 'manifest.json'), JSON.stringify({ schemaVersion: 0 }));
    // Establish that reaching the archive reader would produce a different failure.
    await expect(loadReleaseArchives(staging, { root })).rejects.toThrow(/schemaVersion must equal 1/);
    const marker = join(root, 'npm-was-invoked');
    const npmProbe = join(root, 'npm-probe.mjs');
    await writeFile(npmProbe, `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'called');`);

    const result = spawnSync(
      process.execPath,
      [resolve('scripts/publish-release.mjs'), 'release-packages'],
      {
        cwd: root,
        encoding: 'utf8',
        env: {
          ...process.env,
          NDARX_RELEASE_CONFIRMED: '1',
          NDARX_RELEASE_TAG: 'v0.1.0-alpha.1',
          NDARX_APPROVED_A5_BLOB: undefined,
          NDARX_APPROVED_A5_SHA256: undefined,
          NDARX_PUBLISH_AUTH_MODE: 'bootstrap',
          NDARX_BOOTSTRAP_SESSION: 'start',
          NDARX_PROVENANCE_MODE: 'private',
          NODE_AUTH_TOKEN: 'test-only-bootstrap-token',
          npm_execpath: npmProbe,
        },
      },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('missing or invalid approved A5 Git blob');
    await expect(readFile(marker)).rejects.toThrow();
  });
});
