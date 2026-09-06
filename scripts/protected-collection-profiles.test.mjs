import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { javascriptClosureMetadata } from './artifact-provenance.mjs';
import { nativeBinaryName } from './package-contract.mjs';
import { BENCHMARK_THREAD_ENV_KEYS, captureBenchmarkThreadEnvironment } from '../benchmarks/environment.mjs';
import {
  NATIVE_COMPARISON_COLLECTION, NATIVE_MEMORY_COLLECTION, normalizeProtectedCollectionEnvironment,
} from './protected-collection-profiles.mjs';

const oneThread = Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((name) => [name, '1']));
const baseline = (threadMode, threadEnvironment) => ({ policy: { measurement: { threadMode, threadEnvironment } } });

test('Windows coalesces matching owned variants without mutating source or unrelated variables', () => {
  const source = { Path: 'fixture-path', Custom: 'one', CUSTOM: 'two', node_options: '', NODE_OPTIONS: '',
    ndarx_force_wasm: '1', NDARX_FORCE_WASM: '1', rayon_num_threads: '8', RAYON_NUM_THREADS: '8',
    Omp_Num_Threads: '', OPENBLAS_NUM_THREADS: ' ', MKL_NUM_THREADS: undefined };
  const original = structuredClone(source);
  assert.deepEqual(normalizeProtectedCollectionEnvironment(source, 'win32'), {
    Path: 'fixture-path', Custom: 'one', CUSTOM: 'two', NODE_OPTIONS: '', RAYON_NUM_THREADS: '8',
    OMP_NUM_THREADS: '', OPENBLAS_NUM_THREADS: ' ', MKL_NUM_THREADS: undefined,
  });
  assert.deepEqual(source, original);
});

test('Windows rejects conflicting variants of every owned key before overriding or deleting them', () => {
  for (const name of ['NODE_OPTIONS', 'NDARX_FORCE_WASM', ...BENCHMARK_THREAD_ENV_KEYS]) {
    const source = { [name]: '1', [name.toLowerCase()]: '2' };
    assert.throws(() => normalizeProtectedCollectionEnvironment(source, 'win32'),
      new RegExp(`conflicting environment variants for ${name}`));
    assert.deepEqual(source, { [name]: '1', [name.toLowerCase()]: '2' });
  }
  assert.deepEqual(normalizeProtectedCollectionEnvironment({ node_options: undefined, NODE_OPTIONS: undefined }, 'win32'),
    { NODE_OPTIONS: undefined });
});

test('effective nonempty Node options are rejected, including whitespace and coercible non-string values', () => {
  for (const platform of ['win32', 'linux']) for (const value of ['--require fixture.cjs', ' ', '\t', 0, false, null]) {
    const name = platform === 'win32' ? 'Node_Options' : 'NODE_OPTIONS';
    assert.throws(() => normalizeProtectedCollectionEnvironment({ [name]: value }, platform), /NODE_OPTIONS must be empty/);
  }
  for (const value of ['', undefined]) {
    assert.deepEqual(normalizeProtectedCollectionEnvironment({ NODE_OPTIONS: value }, 'linux'), { NODE_OPTIONS: value });
  }
});

test('POSIX treats noncanonical casing as unrelated variables and removes only the actual forced-Wasm key', () => {
  const source = { NODE_OPTIONS: '', node_options: '--require not-an-owned-variable.cjs',
    NDARX_FORCE_WASM: '1', ndarx_force_wasm: 'lowercase-unrelated',
    RAYON_NUM_THREADS: '1', rayon_num_threads: '8', Path: 'preserved' };
  assert.deepEqual(normalizeProtectedCollectionEnvironment(source, 'linux'), {
    NODE_OPTIONS: '', node_options: '--require not-an-owned-variable.cjs', ndarx_force_wasm: 'lowercase-unrelated',
    RAYON_NUM_THREADS: '1', rayon_num_threads: '8', Path: 'preserved',
  });
  const platformDefault = { NdArX_Force_Wasm: '1', Custom: 'preserved' };
  assert.deepEqual(normalizeProtectedCollectionEnvironment(platformDefault),
    normalizeProtectedCollectionEnvironment(platformDefault, process.platform));
});

test('both fixed profiles normalize before forcing all owned thread values to one', () => {
  const variant = (name) => process.platform === 'win32' ? name.toLowerCase() : name;
  const source = { Custom: 'preserved', [variant('NDARX_FORCE_WASM')]: '1', [variant('NODE_OPTIONS')]: '',
    ...Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((name) => [variant(name), '8'])) };
  const original = structuredClone(source);
  for (const profile of [NATIVE_COMPARISON_COLLECTION, NATIVE_MEMORY_COLLECTION]) {
    const child = profile.environment(baseline('1', oneThread), source);
    assert.deepEqual(captureBenchmarkThreadEnvironment(child), oneThread);
    assert.equal(child.Custom, 'preserved');
    assert.equal(child.NODE_OPTIONS, '');
    assert.equal(Object.keys(child).some((name) => name.toUpperCase() === 'NDARX_FORCE_WASM'), false);
    assert.deepEqual(source, original);
    assert.throws(() => profile.environment(baseline('1', oneThread), { [variant('NODE_OPTIONS')]: '--require fixture.cjs' }),
      /NODE_OPTIONS must be empty/);
  }
});

test('inherited memory policy preserves empty, whitespace, unset and explicit thread values exactly', () => {
  const variant = (name) => process.platform === 'win32' ? name.toLowerCase() : name;
  const source = { Custom: 'preserved', [variant('NDARX_FORCE_WASM')]: '1',
    [variant('RAYON_NUM_THREADS')]: '', [variant('OMP_NUM_THREADS')]: ' ',
    [variant('MKL_NUM_THREADS')]: undefined, [variant('OPENBLAS_NUM_THREADS')]: '8' };
  const original = structuredClone(source);
  const expected = { ...Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((name) => [name, 'unset'])),
    RAYON_NUM_THREADS: '', OMP_NUM_THREADS: ' ', OPENBLAS_NUM_THREADS: '8' };
  const child = NATIVE_MEMORY_COLLECTION.environment(baseline('inherited', expected), source);
  assert.deepEqual(captureBenchmarkThreadEnvironment(child), expected);
  assert.equal(child.MKL_NUM_THREADS, undefined);
  assert.equal(Object.hasOwn(child, 'NUMEXPR_NUM_THREADS'), false);
  assert.equal(child.Custom, 'preserved');
  assert.deepEqual(source, original);
  assert.throws(() => NATIVE_MEMORY_COLLECTION.environment(baseline('inherited', oneThread), source),
    /reviewed memory thread environment mismatch/);
});

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const encode = (value) => Buffer.from(`${JSON.stringify(value)}\n`);

async function installedComparison(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-comparison-profile-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const packageRoot = join(root, 'package');
  await mkdir(join(packageRoot, 'dist'), { recursive: true });
  const target = 'linux-x64-gnu';
  const nativeBytes = Buffer.from('TEST ONLY: synthetic native comparison bytes');
  const nativeArtifact = { path: join(packageRoot, nativeBinaryName(target)),
    sha256: digest(nativeBytes), sizeBytes: nativeBytes.length, modifiedAt: '2026-09-06T00:00:00.000Z' };
  await writeFile(nativeArtifact.path, nativeBytes);
  const loadedJavaScriptArtifacts = [];
  for (const relativePath of ['experimental.js', 'index.js']) {
    const bytes = Buffer.from(`/* TEST ONLY: ${relativePath} */\n`);
    const path = join(packageRoot, 'dist', relativePath);
    await writeFile(path, bytes);
    loadedJavaScriptArtifacts.push({ path, relativePath, sha256: digest(bytes), sizeBytes: bytes.length,
      modifiedAt: nativeArtifact.modifiedAt });
  }
  const closure = javascriptClosureMetadata('', loadedJavaScriptArtifacts);
  const buildIdentity = { sourceRevision: 'a'.repeat(40), javascriptClosures: { comparison: closure } };
  const manifestSha256 = 'b'.repeat(64);
  const packageIdentity = { name: 'ndarx', version: '0.1.0-alpha.2' };
  const archiveReferences = [{ name: 'ndarx', file: 'ndarx.tgz', sha256: 'c'.repeat(64) },
    { name: 'ndarx-linux-x64-gnu', file: 'native.tgz', sha256: 'd'.repeat(64) }];
  const release = { schemaVersion: 1, packageRoot, packageIdentity, manifestSha256, archives: archiveReferences };
  const releaseBytes = encode(release);
  const releaseProvenance = { path: join(packageRoot, 'benchmark-release-provenance.json'),
    sha256: digest(releaseBytes), manifestSha256, archives: structuredClone(archiveReferences) };
  await writeFile(releaseProvenance.path, releaseBytes);
  const report = { source: { nativeArtifact, loadedJavaScriptArtifacts, releaseProvenance,
    loadedJavaScriptClosure: { root: join(packageRoot, 'dist'), ...closure },
    stableEntry: join(packageRoot, 'dist', 'index.js'), experimentalEntry: join(packageRoot, 'dist', 'experimental.js') } };
  const archives = { manifest: { root: archiveReferences[0], platforms: [{ ...archiveReferences[1], target }] },
    platformNativeArtifacts: new Map([[target, { sha256: nativeArtifact.sha256, sizeBytes: nativeArtifact.sizeBytes }]]) };
  const context = { suite: 'comparison', packageRoot, target, archives, buildIdentity, manifestSha256 };
  const expected = { packageIdentity: structuredClone(packageIdentity), buildIdentity: structuredClone(buildIdentity), manifestSha256 };
  return { root, report, context, expected, release };
}

test('comparison inspection binds exact installed native, full comparison closure and original archive references', async (t) => {
  const input = await installedComparison(t);
  const original = structuredClone(input.report);
  await NATIVE_COMPARISON_COLLECTION.inspectInstalled(input.report, input.context, input.expected);
  assert.deepEqual(input.report, original, 'physical verification must never rewrite the original report');
  const details = NATIVE_COMPARISON_COLLECTION.artifactDetails(input.report);
  assert.deepEqual(Object.keys(details.native), ['sha256', 'sizeBytes']);
  assert.deepEqual(Object.keys(details.javascript[0]), ['relativePath', 'sha256', 'sizeBytes']);
  input.report.source.nativeArtifact.modifiedAt = '2026-09-07T00:00:00.000Z';
  input.report.source.loadedJavaScriptArtifacts[0].modifiedAt = '2026-09-07T00:00:00.000Z';
  assert.deepEqual(NATIVE_COMPARISON_COLLECTION.artifactDetails(input.report), details,
    'installation paths and timestamps are not cross-consumer byte identities');
});

test('comparison inspection rejects changed native bytes even when the producer updates its claimed digest', async (t) => {
  for (const coherent of [false, true]) {
    const input = await installedComparison(t);
    const bytes = Buffer.from('TEST ONLY: replacement native bytes');
    await writeFile(input.report.source.nativeArtifact.path, bytes);
    if (coherent) Object.assign(input.report.source.nativeArtifact, { sha256: digest(bytes), sizeBytes: bytes.length });
    await assert.rejects(NATIVE_COMPARISON_COLLECTION.inspectInstalled(input.report, input.context, input.expected),
      coherent ? /retained platform archive/ : /native artifact bytes/);
  }
  const input = await installedComparison(t);
  input.context.archives.platformNativeArtifacts.clear();
  await assert.rejects(NATIVE_COMPARISON_COLLECTION.inspectInstalled(input.report, input.context, input.expected), /retained platform archive/);
});

test('comparison inspection binds both JavaScript files to the retained comparison closure, not producer assertions', async (t) => {
  for (const coherent of [false, true]) {
    const input = await installedComparison(t);
    const artifact = input.report.source.loadedJavaScriptArtifacts[0];
    const bytes = await readFile(artifact.path);
    bytes[0] ^= 1;
    await writeFile(artifact.path, bytes);
    if (coherent) {
      artifact.sha256 = digest(bytes);
      Object.assign(input.report.source.loadedJavaScriptClosure, javascriptClosureMetadata('', input.report.source.loadedJavaScriptArtifacts));
    }
    await assert.rejects(NATIVE_COMPARISON_COLLECTION.inspectInstalled(input.report, input.context, input.expected),
      coherent ? /comparison JavaScript closure/ : /JavaScript artifact bytes/);
  }
});

test('comparison inspection rejects coherent release provenance changes and wrong retained contexts', async (t) => {
  for (const mutate of [
    (input) => { input.release.packageIdentity.version = '0.1.0-alpha.999'; },
    (input) => { input.release.archives[1].sha256 = '9'.repeat(64);
      input.report.source.releaseProvenance.archives[1].sha256 = '9'.repeat(64); },
    (input) => { input.context.suite = 'memory'; },
    (input) => { input.context.manifestSha256 = 'f'.repeat(64); },
    (input) => { input.context.buildIdentity.sourceRevision = 'f'.repeat(40); },
  ]) {
    const input = await installedComparison(t);
    mutate(input);
    const bytes = encode(input.release);
    await writeFile(input.report.source.releaseProvenance.path, bytes);
    input.report.source.releaseProvenance.sha256 = digest(bytes);
    await assert.rejects(NATIVE_COMPARISON_COLLECTION.inspectInstalled(input.report, input.context, input.expected),
      /inspected/);
  }
});

test('comparison physical checks reject directories, linked parents, wrong consumer paths and oversized JavaScript before allocation', async (t) => {
  for (const variant of ['directory', 'linked-parent', 'wrong-consumer', 'oversized']) {
    const input = await installedComparison(t);
    const source = input.report.source;
    if (variant === 'directory') {
      await rm(source.nativeArtifact.path);
      await mkdir(source.nativeArtifact.path);
    } else if (variant === 'linked-parent') {
      const dist = dirname(source.stableEntry), replacement = join(input.root, 'other-dist');
      await rename(dist, replacement);
      await symlink(replacement, dist, process.platform === 'win32' ? 'junction' : 'dir');
    } else if (variant === 'wrong-consumer') source.nativeArtifact.path = join(input.root, 'other.node');
    else {
      const artifact = source.loadedJavaScriptArtifacts[0];
      artifact.sizeBytes = 32 * 1024 * 1024 + 1;
      await truncate(artifact.path, artifact.sizeBytes);
    }
    await assert.rejects(NATIVE_COMPARISON_COLLECTION.inspectInstalled(input.report, input.context, input.expected),
      /regular|symbolic|symlink|physical|path|bound|size|limit|maximum/i, variant);
  }
});

test('comparison inspection honors cancellation before reading artifacts', async (t) => {
  const input = await installedComparison(t);
  const controller = new AbortController();
  controller.abort(new Error('cancel before artifact inspection'));
  input.context.signal = controller.signal;
  await rm(input.report.source.nativeArtifact.path);
  await assert.rejects(NATIVE_COMPARISON_COLLECTION.inspectInstalled(input.report, input.context, input.expected),
    /cancel before artifact inspection/);
});
