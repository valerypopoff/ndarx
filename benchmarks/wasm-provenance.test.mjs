/** Synthetic byte fixtures only; no backend loading or timing. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, open, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  captureWasmSelectedArtifacts, captureWasmWorkerArtifacts, verifyWasmWorkerArtifacts,
  MAX_WASM_NATIVE_ARTIFACT_BYTES, MAX_WASM_BINARY_ARTIFACT_BYTES, MAX_WASM_JAVASCRIPT_ARTIFACT_BYTES,
} from './wasm-provenance.mjs';
import { wasmFlavorFiles } from './wasm-flavor-package.mjs';
import { javascriptClosureMetadata } from '../scripts/artifact-provenance.mjs';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
async function fixture(t, tier = 'native') {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-wasm-provenance-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const packageRoot = join(root, 'package');
  await mkdir(join(packageRoot, 'dist', 'nested'), { recursive: true });
  await mkdir(join(packageRoot, 'wasm-dist'));
  const nativePath = join(packageRoot, 'ndarx.fixture.node');
  await writeFile(nativePath, Buffer.from([0, 1, 128, 255]));
  const loadedJavaScriptPaths = ['nested/runtime.js', 'index.js', 'foo0.js'].map((path) => join(packageRoot, 'dist', path));
  for (const path of loadedJavaScriptPaths) await writeFile(path, 'exports.synthetic = true;\n');
  for (const flavor of ['scalar', 'simd', 'relaxed-simd']) {
    const paths = wasmFlavorFiles(flavor).map((path) => join(packageRoot, path));
    await writeFile(paths[0], 'exports.synthetic = true;\n');
    await writeFile(paths[1], Buffer.from([0, 97, 115, 109, 255]));
  }
  const options = { packageRoot, tier, loadedNativePaths: tier === 'native' ? [nativePath] : [],
    loadedJavaScriptPaths, loadedWasmPaths: tier === 'wasm' ? wasmFlavorFiles('scalar').map((path) => join(packageRoot, path)) : [],
    wasmFlavor: tier === 'wasm' ? 'scalar' : null };
  const run = async () => ({ requestedTier: tier, loadedTier: tier, runtime: { backend: { wasmFlavor: options.wasmFlavor } },
    artifactProvenance: { packageRoot, javascriptClosureKind: 'stable', ...await captureWasmWorkerArtifacts(options) } });
  return { root, packageRoot, nativePath, options, run };
}

test('captures exact native/stable bytes, canonical closure and metadata only', async (t) => {
  const { packageRoot, nativePath, options, run } = await fixture(t);
  const captured = await captureWasmWorkerArtifacts(options);
  assert.deepEqual(captured.nativeArtifact, { path: nativePath, sha256: hash(Buffer.from([0, 1, 128, 255])), sizeBytes: 4 });
  assert.deepEqual(captured.loadedNativeArtifacts, [nativePath]);
  assert.deepEqual(captured.loadedWasmArtifacts, []);
  assert.deepEqual(captured.loadedJavaScriptArtifacts.map(({ relativePath }) => relativePath), ['foo0.js', 'index.js', 'nested/runtime.js']);
  for (const descriptor of captured.loadedJavaScriptArtifacts) {
    assert.deepEqual(Object.keys(descriptor).sort(), ['path', 'relativePath', 'sha256', 'sizeBytes']);
    assert.equal(descriptor.sha256, hash('exports.synthetic = true;\n'));
  }
  assert.deepEqual(captured.loadedJavaScriptClosure, javascriptClosureMetadata('', captured.loadedJavaScriptArtifacts));
  assert.deepEqual(await verifyWasmWorkerArtifacts(await run(), { packageRoot }), captured);
});

test('captures only the exact selected Wasm pair and no native artifact for each flavor', async (t) => {
  const { packageRoot, options } = await fixture(t, 'wasm');
  for (const wasmFlavor of ['scalar', 'simd', 'relaxed-simd']) {
    const loadedWasmPaths = wasmFlavorFiles(wasmFlavor).map((path) => join(packageRoot, path));
    const captured = await captureWasmWorkerArtifacts({ ...options, wasmFlavor, loadedWasmPaths });
    assert.equal(captured.nativeArtifact, null);
    assert.deepEqual(captured.loadedNativeArtifacts, []);
    assert.deepEqual(captured.loadedWasmArtifacts.map(({ relativePath }) => relativePath), wasmFlavorFiles(wasmFlavor));
    assert.equal(captured.loadedWasmArtifacts[1].sha256, hash(Buffer.from([0, 97, 115, 109, 255])));
    assert.deepEqual(await captureWasmSelectedArtifacts({ packageRoot, wasmFlavor, loadedWasmPaths }), captured.loadedWasmArtifacts);
  }
});

test('rejects missing/multiple native artifacts, cross-tier leakage, malformed paths and duplicate closure entries', async (t) => {
  const { nativePath, options, packageRoot } = await fixture(t);
  for (const overrides of [
    { tier: 'other' }, { loadedNativePaths: [] }, { loadedNativePaths: [nativePath, nativePath] },
    { tier: 'wasm' }, { loadedNativePaths: ['relative.node'] }, { loadedNativePaths: [null] },
    { loadedJavaScriptPaths: [] }, { loadedJavaScriptPaths: [options.loadedJavaScriptPaths[0], options.loadedJavaScriptPaths[0]] },
    { loadedJavaScriptPaths: [join(packageRoot, 'index.js')] }, { loadedJavaScriptPaths: ['relative.js'] },
    { loadedJavaScriptPaths: [join(packageRoot, 'dist', '..', 'outside.js')] },
    { loadedWasmPaths: [join(packageRoot, wasmFlavorFiles('scalar')[0])] },
  ]) await assert.rejects(captureWasmWorkerArtifacts({ ...options, ...overrides }));
});

test('rejects wrong, partial, repeated or reordered selected Wasm members', async (t) => {
  const { packageRoot, options } = await fixture(t, 'wasm');
  for (const loadedWasmPaths of [[], options.loadedWasmPaths.slice(0, 1), [...options.loadedWasmPaths].reverse(),
    [options.loadedWasmPaths[0], options.loadedWasmPaths[0]], wasmFlavorFiles('simd').map((path) => join(packageRoot, path))]) {
    await assert.rejects(captureWasmWorkerArtifacts({ ...options, loadedWasmPaths }), /selected Wasm module\/binary paths/);
  }
});

test('post-child verification rejects descriptor, closure, root and tier discrepancies', async (t) => {
  const { packageRoot, run } = await fixture(t);
  for (const mutate of [
    (report) => { report.artifactProvenance.nativeArtifact.sha256 = 'a'.repeat(64); },
    (report) => { report.artifactProvenance.nativeArtifact.sizeBytes += 1; },
    (report) => { report.artifactProvenance.loadedJavaScriptArtifacts[0].relativePath = '../foo0.js'; },
    (report) => { report.artifactProvenance.loadedJavaScriptArtifacts.reverse(); },
    (report) => { report.artifactProvenance.loadedJavaScriptClosure.totalSizeBytes += 1; },
    (report) => { report.artifactProvenance.javascriptClosureKind = 'experimental'; },
    (report) => { report.artifactProvenance.packageRoot = `${packageRoot}-other`; },
    (report) => { report.requestedTier = 'wasm'; },
  ]) {
    const report = await run();
    mutate(report);
    await assert.rejects(verifyWasmWorkerArtifacts(report, { packageRoot }), /mismatch/);
  }
});

for (const kind of ['native', 'javascript', 'wasm']) {
  test(`post-child verification rejects changed ${kind} bytes`, async (t) => {
    const { packageRoot, nativePath, options, run } = await fixture(t, kind === 'wasm' ? 'wasm' : 'native');
    const report = await run();
    const path = kind === 'native' ? nativePath : kind === 'javascript' ? options.loadedJavaScriptPaths[0] : options.loadedWasmPaths[1];
    await writeFile(path, 'changed synthetic bytes');
    await assert.rejects(verifyWasmWorkerArtifacts(report, { packageRoot }), /inspected worker .* mismatch/);
  });
  test(`rejects oversized sparse ${kind} files before allocating their payload`, async (t) => {
    const { nativePath, options } = await fixture(t, kind === 'wasm' ? 'wasm' : 'native');
    const path = kind === 'native' ? nativePath : kind === 'javascript' ? options.loadedJavaScriptPaths[0] : options.loadedWasmPaths[1];
    const maximum = { native: MAX_WASM_NATIVE_ARTIFACT_BYTES, javascript: MAX_WASM_JAVASCRIPT_ARTIFACT_BYTES, wasm: MAX_WASM_BINARY_ARTIFACT_BYTES }[kind];
    const handle = await open(path, 'w');
    try { await handle.truncate(maximum + 1); } finally { await handle.close(); }
    await assert.rejects(captureWasmWorkerArtifacts(options), /byte size is out of bounds/);
  });
}

test('rejects directory, marked, empty and linked runtime artifacts', async (t) => {
  const { root, packageRoot, nativePath, options } = await fixture(t);
  await writeFile(`${nativePath}.in-progress.json`, '{}');
  await assert.rejects(captureWasmWorkerArtifacts(options), /attempt marker/);
  await rm(`${nativePath}.in-progress.json`);
  await writeFile(nativePath, '');
  await assert.rejects(captureWasmWorkerArtifacts(options), /byte size is out of bounds/);
  await rm(nativePath);
  await mkdir(nativePath);
  await assert.rejects(captureWasmWorkerArtifacts(options), /regular file/);
  const alias = join(root, 'package-alias');
  await symlink(packageRoot, alias, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(captureWasmWorkerArtifacts({ ...options, packageRoot: alias }), /physical.*symlink\/junction/);
});

test('rejects a regular artifact file symlink even when its target is contained', { skip: process.platform === 'win32' }, async (t) => {
  const { packageRoot, nativePath, options } = await fixture(t);
  const alias = join(packageRoot, 'alias.node');
  await symlink(nativePath, alias);
  await assert.rejects(captureWasmWorkerArtifacts({ ...options, loadedNativePaths: [alias] }), /regular file.*symlink/);
});
