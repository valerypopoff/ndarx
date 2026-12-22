import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

import {
  BUILD_IDENTITY_SCHEMA,
  collectCompiledJavaScriptArtifacts,
  javascriptClosureMetadata,
} from '../../scripts/artifact-provenance.mjs';
import {
  PLATFORM_LEGAL_FILES,
  PLATFORM_PACKAGES,
  currentPlatformTarget,
  nativeBinaryName,
  platformPackageName,
  platformOptionalDependencies,
} from '../../scripts/package-contract.mjs';

const TAR_BLOCK_SIZE = 512;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const octal = (value, length) => value.toString(8).padStart(length - 1, '0') + '\0';

// The existing candidate-record fixture's small ustar writer, without another
// archive parser. Production loadReleaseArchives owns all archive validation.
function tarEntry(path, data) {
  const header = Buffer.alloc(TAR_BLOCK_SIZE);
  header.write(path, 0, 100, 'utf8');
  header.write(octal(0o644, 8), 100, 8, 'ascii');
  header.write(octal(0, 8), 108, 8, 'ascii');
  header.write(octal(0, 8), 116, 8, 'ascii');
  header.write(octal(data.length, 12), 124, 12, 'ascii');
  header.write(octal(0, 12), 136, 12, 'ascii');
  header.fill(32, 148, 156);
  header.write('0', 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.write(checksum.toString(8).padStart(6, '0'), 148, 6, 'ascii');
  header[154] = 0;
  header[155] = 32;
  const padding = Buffer.alloc(Math.ceil(data.length / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE - data.length);
  return Buffer.concat([header, data, padding]);
}

const npmArchive = (files) => gzipSync(Buffer.concat([
  ...Object.entries(files).map(([path, data]) => tarEntry(
    `package/${path}`,
    Buffer.isBuffer(data) ? data : Buffer.from(data),
  )),
  Buffer.alloc(TAR_BLOCK_SIZE * 2),
]));

async function writeFiles(directory, files) {
  for (const [path, data] of Object.entries(files)) {
    const destination = join(directory, path);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, data);
  }
}

async function artifactsWithTimes(distRoot, entries) {
  return Promise.all(collectCompiledJavaScriptArtifacts(distRoot, { entries }).map(async (artifact) => ({
    ...artifact,
    modifiedAt: (await stat(artifact.path)).mtime.toISOString(),
  })));
}

/**
 * An installable synthetic package for tiny retained-producer integration
 * tests, never native performance or release evidence. The .node files are
 * labeled non-executable bytes registered in require.cache by a JavaScript
 * facade; no native binding is compiled or loaded. Callers own cleanup and
 * should set npm_config_offline=true when exercising the real installer.
 */
export async function writeRetainedArchiveFixture({
  root,
  repository = 'fixture/ndarx',
  sourceRevision = 'c'.repeat(40),
  runId = 123,
  runAttempt = 2,
  wasmFlavors = ['scalar'],
}) {
  root = resolve(root);
  const target = currentPlatformTarget();
  if (!PLATFORM_PACKAGES.some((entry) => entry.target === target)) {
    throw new Error(`unsupported synthetic retained fixture platform ${target}`);
  }
  const releaseDirectory = join(root, 'release-packages');
  await mkdir(releaseDirectory, { recursive: true });
  const rootManifest = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'));
  // These synthetic archives exercise the alpha-only candidate recorder, even on a beta checkout.
  rootManifest.version = '0.1.0-alpha.1';
  rootManifest.dependencies = {};
  delete rootManifest.devDependencies;
  rootManifest.optionalDependencies = platformOptionalDependencies(
    rootManifest.name,
    rootManifest.version,
  );
  const packageIdentity = { name: rootManifest.name, version: rootManifest.version };
  const loader = `// SYNTHETIC test fixture: no native module is executed.
exports.loaderArtifactProvenance = {
  bindingBuildIdentity: ${JSON.stringify(sourceRevision)},
  bindingMatchesJavaScript: true,
};
`;
  const index = `// SYNTHETIC integration fixture, not a native implementation.
require('./loader.js');
const nativePath = require('node:path').join(__dirname, '..', ${JSON.stringify(nativeBinaryName(target))});
require.cache[nativePath] = {
  id: nativePath, filename: nativePath, loaded: true,
  exports: { syntheticNonExecutableArtifact: true },
};
class SyntheticArray {
  constructor(values) {
    this.values = values;
    this.dtype = 'float64';
    this.shape = [values.length];
  }
  sharesMemory(other) { return this.values.buffer === other.values.buffer; }
  toF64TypedArray() { return this.values.slice(); }
}
exports.arange = (length) => new SyntheticArray(Float64Array.from({ length }, (_, index) => index));
exports.add = (left, right) => {
  const values = new Float64Array(left.values.length);
  for (let index = 0; index < values.length; index += 1) values[index] = left.values[index] + right.values[index];
  return new SyntheticArray(values);
};
exports.toTypedArray = (array) => array.values;
exports.sharesMemory = (left, right) => left.sharesMemory(right);
exports.showRuntime = () => ({
  package: ${JSON.stringify({ ...packageIdentity, buildIdentity: sourceRevision })},
  syntheticNonExecutableArtifact: true,
});
exports.tier = 'native';
exports.linalgBackendConfig = () => ({ matmul: 'matrixmultiply', decomposition: 'nalgebra' });
`;
  const notices = '# SYNTHETIC test fixture notices\n';
  const sbom = json({ syntheticTestFixture: true });
  const rootFiles = {
    'package.json': json(rootManifest),
    LICENSE: 'MIT\n',
    'README.md': '# SYNTHETIC ndarx integration fixture\nNot performance or release evidence.\n',
    'index.js': '// SYNTHETIC package-root stub.\nmodule.exports = {};\n',
    'dist/index.js': index,
    'dist/index.d.ts': 'export {};\n',
    'dist/experimental.js': "module.exports = require('./index.js');\n",
    'dist/experimental.d.ts': 'export {};\n',
    'dist/loader.js': loader,
    'dist/release-metadata/THIRD_PARTY_NOTICES.md': notices,
    'dist/release-metadata/sbom.spdx.json': sbom,
    'wasm-dist/ndarx_wasm.js': '// SYNTHETIC non-executable Wasm fixture.\n',
    'wasm-dist/ndarx_wasm_bg.wasm': 'SYNTHETIC non-executable Wasm fixture\n',
    'wasm-dist/ndarx_wasm.d.ts': 'export {};\n',
  };
  for (const flavor of wasmFlavors) {
    const base = { scalar: 'ndarx_wasm', simd: 'ndarx_wasm_simd', 'relaxed-simd': 'ndarx_wasm_relaxed_simd' }[flavor];
    if (!base) throw new Error(`unsupported synthetic retained Wasm flavor ${flavor}`);
    if (flavor === 'scalar') continue;
    rootFiles[`wasm-dist/${base}.js`] = `// SYNTHETIC non-executable ${flavor} Wasm fixture.\n`;
    rootFiles[`wasm-dist/${base}_bg.wasm`] = `SYNTHETIC non-executable ${flavor} Wasm fixture\n`;
    rootFiles[`wasm-dist/${base}.d.ts`] = 'export {};\n';
  }
  await writeFiles(root, rootFiles);
  const distRoot = join(root, 'dist');
  const stableArtifacts = await artifactsWithTimes(distRoot, ['index.js']);
  const experimentalArtifacts = await artifactsWithTimes(distRoot, ['experimental.js']);
  const comparisonArtifacts = await artifactsWithTimes(distRoot, ['index.js', 'experimental.js']);
  const buildIdentity = {
    schemaVersion: BUILD_IDENTITY_SCHEMA,
    sourceRevision,
    javascriptClosures: {
      stable: javascriptClosureMetadata(distRoot, stableArtifacts),
      experimental: javascriptClosureMetadata(distRoot, experimentalArtifacts),
      comparison: javascriptClosureMetadata(distRoot, comparisonArtifacts),
    },
  };
  const identityPath = 'dist/release-metadata/build-identity.json';
  rootFiles[identityPath] = json(buildIdentity);
  await writeFile(join(root, identityPath), rootFiles[identityPath]);

  async function writeArchive(files, identity) {
    const file = `${identity.name}-${identity.version}.tgz`;
    const bytes = npmArchive(files);
    const path = join(releaseDirectory, file);
    await writeFile(path, bytes);
    return { ...identity, file, sha256: sha256(bytes) };
  }

  const rootEntry = await writeArchive(rootFiles, packageIdentity);
  const platforms = [];
  const platformTarballs = new Map();
  let nativeArtifact;
  for (const { target: platform } of PLATFORM_PACKAGES) {
    const manifest = JSON.parse(await readFile(new URL(`../../npm/${platform}/package.json`, import.meta.url), 'utf8'));
    manifest.version = packageIdentity.version;
    const binary = nativeBinaryName(platform);
    const binaryBytes = Buffer.from(`SYNTHETIC non-executable native artifact: ${platform}\n`);
    const files = {
      'package.json': json(manifest),
      LICENSE: 'MIT\n',
      [binary]: binaryBytes,
      ...Object.fromEntries(PLATFORM_LEGAL_FILES.map((file) => [file, file.endsWith('.json') ? sbom : notices])),
    };
    const platformDirectory = join(root, 'npm', platform);
    await writeFiles(platformDirectory, files);
    const entry = await writeArchive(files, { target: platform, name: manifest.name, version: manifest.version });
    platforms.push(entry);
    platformTarballs.set(platform, join(releaseDirectory, entry.file));
    const path = join(platformDirectory, binary);
    if (platform === target) nativeArtifact = {
      path,
      relativePath: binary,
      sha256: sha256(binaryBytes),
      sizeBytes: binaryBytes.length,
      modifiedAt: (await stat(path)).mtime.toISOString(),
    };
  }
  const manifest = { schemaVersion: 1, packageVersion: packageIdentity.version, root: rootEntry, platforms };
  const manifestPath = join(releaseDirectory, 'manifest.json');
  const manifestBytes = json(manifest);
  await writeFile(manifestPath, manifestBytes);
  return {
    root,
    releaseDirectory,
    packageIdentity,
    buildIdentity,
    manifest,
    manifestSha256: sha256(manifestBytes),
    rootTarball: join(releaseDirectory, rootEntry.file),
    platformTarballs,
    target,
    nativeArtifact,
    comparisonArtifacts,
    repository,
    sourceRevision,
    runId,
    runAttempt,
  };
}
