/** Bounded worker artifact snapshots; metadata only, never retained payload Buffers. */
import { createHash } from 'node:crypto';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { javascriptClosureMetadata } from '../scripts/artifact-provenance.mjs';
import { assertDirectoryChain, readBoundedFile } from '../scripts/bounded-evidence-file.mjs';
import {
  wasmFlavorFiles, MAX_WASM_NATIVE_ARTIFACT_BYTES, MAX_WASM_BINARY_ARTIFACT_BYTES, MAX_WASM_JAVASCRIPT_ARTIFACT_BYTES,
} from './wasm-flavor-package.mjs';
export { MAX_WASM_NATIVE_ARTIFACT_BYTES, MAX_WASM_BINARY_ARTIFACT_BYTES, MAX_WASM_JAVASCRIPT_ARTIFACT_BYTES };
const check = (condition, message) => { if (!condition) throw new Error(message); };
const same = (actual, expected, label) => check(isDeepStrictEqual(actual, expected), `${label} mismatch`);
const pathKey = (path) => process.platform === 'win32' ? path.toLowerCase() : path;

function physicalRoot(packageRoot) {
  check(typeof packageRoot === 'string' && !packageRoot.includes('\0') && isAbsolute(packageRoot)
    && resolve(packageRoot) === packageRoot, 'Wasm worker package root must be a canonical absolute path');
  return assertDirectoryChain(packageRoot);
}

function pathsWithin(root, paths, suffix, label) {
  check(Array.isArray(paths), `${label} must be an array`);
  const seen = new Set();
  for (const path of paths) {
    check(typeof path === 'string' && !path.includes('\0') && isAbsolute(path) && resolve(path) === path
      && path.endsWith(suffix), `${label} require canonical absolute ${suffix} paths`);
    const relativePath = relative(root, path);
    check(relativePath && !isAbsolute(relativePath)
      && !relativePath.split(sep).some((segment) => segment === '..' || segment === '.' || segment === ''),
    `${label} must remain below ${root}`);
    check(!seen.has(pathKey(path)), `${label} must not repeat an artifact`);
    seen.add(pathKey(path));
  }
  return [...paths];
}

async function descriptor(root, path, maximum, relativeRoot) {
  const bytes = await readBoundedFile(root, path, maximum);
  return { path, ...(relativeRoot ? { relativePath: relative(relativeRoot, path).split(sep).join('/') } : {}),
    sha256: createHash('sha256').update(bytes).digest('hex'), sizeBytes: bytes.length };
}

/** Used before any work to bind the explicitly resolved module/binary pair. */
export async function captureWasmSelectedArtifacts({ packageRoot, loadedWasmPaths, wasmFlavor }) {
  const root = physicalRoot(packageRoot);
  const expectedPaths = wasmFlavorFiles(wasmFlavor).map((path) => join(root, path));
  same(loadedWasmPaths, expectedPaths, 'selected Wasm module/binary paths');
  return [
    await descriptor(root, expectedPaths[0], MAX_WASM_JAVASCRIPT_ARTIFACT_BYTES, root),
    await descriptor(root, expectedPaths[1], MAX_WASM_BINARY_ARTIFACT_BYTES, root),
  ];
}

export async function captureWasmWorkerArtifacts({
  packageRoot, tier, loadedNativePaths, loadedJavaScriptPaths, loadedWasmPaths, wasmFlavor,
}) {
  const root = physicalRoot(packageRoot);
  check(tier === 'native' || tier === 'wasm', 'Wasm worker artifact tier must be native or wasm');
  const nativePaths = pathsWithin(root, loadedNativePaths, '.node', 'loaded native artifacts');
  check(nativePaths.length === (tier === 'native' ? 1 : 0),
    `${tier} worker requires ${tier === 'native' ? 'exactly one' : 'zero'} loaded native artifacts`);
  const dist = join(root, 'dist');
  const javascriptPaths = pathsWithin(dist, loadedJavaScriptPaths, '.js', 'loaded JavaScript artifacts')
    .sort((left, right) => relative(dist, left).localeCompare(relative(dist, right)));
  check(javascriptPaths.length > 0, 'Wasm worker must record the complete loaded JavaScript closure');
  const loadedJavaScriptArtifacts = [];
  for (const path of javascriptPaths) {
    loadedJavaScriptArtifacts.push(await descriptor(root, path, MAX_WASM_JAVASCRIPT_ARTIFACT_BYTES, dist));
  }
  let loadedWasmArtifacts;
  if (tier === 'wasm') loadedWasmArtifacts = await captureWasmSelectedArtifacts({ packageRoot: root, loadedWasmPaths, wasmFlavor });
  else {
    same(loadedWasmPaths, [], 'native worker loaded Wasm artifacts');
    loadedWasmArtifacts = [];
  }
  return {
    nativeArtifact: tier === 'native' ? await descriptor(root, nativePaths[0], MAX_WASM_NATIVE_ARTIFACT_BYTES) : null,
    loadedNativeArtifacts: nativePaths,
    loadedJavaScriptArtifacts,
    loadedJavaScriptClosure: javascriptClosureMetadata(dist, loadedJavaScriptArtifacts),
    loadedWasmArtifacts,
  };
}

/** Reopen the original worker package while it is still owned, before another child starts. */
export async function verifyWasmWorkerArtifacts(run, { packageRoot }) {
  const root = physicalRoot(packageRoot);
  const provenance = run?.artifactProvenance;
  check(provenance && typeof provenance === 'object', 'Wasm worker artifact provenance is required');
  same(provenance.packageRoot, root, 'Wasm worker installed package root');
  same(run.requestedTier, run.loadedTier, 'Wasm worker requested and loaded tier');
  check(Array.isArray(provenance.loadedJavaScriptArtifacts) && Array.isArray(provenance.loadedWasmArtifacts),
    'Wasm worker must record JavaScript and Wasm artifact descriptors');
  const captured = await captureWasmWorkerArtifacts({ packageRoot: root, tier: run.loadedTier,
    loadedNativePaths: provenance.loadedNativeArtifacts,
    loadedJavaScriptPaths: provenance.loadedJavaScriptArtifacts.map((entry) => entry?.path),
    loadedWasmPaths: provenance.loadedWasmArtifacts.map((entry) => entry?.path),
    wasmFlavor: run.runtime?.backend?.wasmFlavor });
  for (const field of Object.keys(captured)) same(provenance[field], captured[field], `inspected worker ${field}`);
  same(provenance.javascriptClosureKind, 'stable', 'Wasm worker JavaScript closure kind');
  return captured;
}
