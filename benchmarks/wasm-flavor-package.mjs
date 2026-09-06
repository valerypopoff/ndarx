/** Disposable package isolation for explicit Wasm-flavor diagnostics. */
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { assertRealPathBelow, resolveNdarxPackageRoot } from '../scripts/artifact-provenance.mjs';
import { assertDirectoryChain, readBoundedFile } from '../scripts/bounded-evidence-file.mjs';
import { evidencePathState, sameEvidenceFile, sameEvidenceIdentity } from '../scripts/evidence-file-identity.mjs';
import { getPhysicalTemporaryDirectory } from '../scripts/physical-temporary-directory.mjs';

export const MAX_WASM_NATIVE_ARTIFACT_BYTES = 512 * 1024 * 1024;
export const MAX_WASM_BINARY_ARTIFACT_BYTES = 256 * 1024 * 1024;
export const MAX_WASM_JAVASCRIPT_ARTIFACT_BYTES = 32 * 1024 * 1024;

export const WASM_FLAVOR_BASE_NAMES = Object.freeze({
  scalar: 'ndarx_wasm', simd: 'ndarx_wasm_simd', 'relaxed-simd': 'ndarx_wasm_relaxed_simd',
});

export function wasmFlavorFiles(flavor) {
  if (!Object.hasOwn(WASM_FLAVOR_BASE_NAMES, flavor)) {
    throw new Error('--wasm-flavor must be scalar, simd, or relaxed-simd');
  }
  const base = `wasm-dist/${WASM_FLAVOR_BASE_NAMES[flavor]}`;
  return [`${base}.js`, `${base}_bg.wasm`];
}

async function snapshot(root, relativePath) {
  const path = assertRealPathBelow(root, join(root, relativePath), 'package artifact');
  assertDirectoryChain(dirname(path));
  const before = evidencePathState(path);
  if (!before.isFile() || before.isSymbolicLink()) throw new Error(`package artifact must be a regular file: ${path}`);
  let bytes;
  if (before.size === 0n) {
    // Empty auxiliary files are valid package members. They have no payload to
    // read or allocate; preserve their exact empty snapshot with identity checks.
    try {
      evidencePathState(`${path}.in-progress.json`);
      throw new Error(`package artifact has an unfinished attempt marker: ${path}`);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    bytes = Buffer.alloc(0);
    if (!sameEvidenceFile(before, evidencePathState(path))) throw new Error(`package artifact changed during snapshot: ${path}`);
  } else bytes = await readBoundedFile(root, path, relativePath.endsWith('.node') ? MAX_WASM_NATIVE_ARTIFACT_BYTES
    : relativePath.endsWith('.wasm') ? MAX_WASM_BINARY_ARTIFACT_BYTES : MAX_WASM_JAVASCRIPT_ARTIFACT_BYTES);
  return { bytes, descriptor: { relativePath, sha256: createHash('sha256').update(bytes).digest('hex'), sizeBytes: bytes.length } };
}

/** Bind declared copied bytes back to a still-owned physical package, including empty auxiliary files. */
export async function verifyWasmFlavorSourceArtifacts(root, artifacts, { signal } = {}) {
  for (const expected of artifacts) {
    signal?.throwIfAborted();
    const { descriptor: current } = await snapshot(root, expected.relativePath);
    if (current.sha256 !== expected.sha256 || current.sizeBytes !== expected.sizeBytes) {
      throw new Error(`package artifact changed during Wasm diagnostic: ${expected.relativePath}`);
    }
  }
  signal?.throwIfAborted();
}

/** Copy runtime bytes only; omit every unselected flavor, never rename source files. */
export async function createWasmFlavorPackage(sourceRoot, flavor) {
  const requiredFiles = wasmFlavorFiles(flavor);
  const source = assertDirectoryChain(resolveNdarxPackageRoot(sourceRoot, { requireWasm: true }).root);
  for (const relativePath of requiredFiles) {
    const captured = await snapshot(source, relativePath);
    if (captured.descriptor.sizeBytes === 0) throw new Error(`requested Wasm artifact must not be empty: ${relativePath}`);
  }
  const temporaryParent = getPhysicalTemporaryDirectory();
  const temporaryRoot = mkdtempSync(join(temporaryParent, 'ndarx-wasm-flavor-'));
  const temporaryIdentity = evidencePathState(temporaryRoot);
  const packageRoot = join(temporaryRoot, 'package');
  const artifacts = [];
  let disposed = false;
  let packageIdentity;
  const assertOwned = () => {
    assertDirectoryChain(temporaryRoot);
    if (!sameEvidenceIdentity(temporaryIdentity, evidencePathState(temporaryRoot))) {
      throw new Error(`disposable Wasm directory identity changed; replacement must remain untouched: ${temporaryRoot}`);
    }
    assertRealPathBelow(temporaryParent, temporaryRoot, 'disposable Wasm package root');
    if (packageIdentity) {
      assertDirectoryChain(packageRoot);
      if (!sameEvidenceIdentity(packageIdentity, evidencePathState(packageRoot))) {
        throw new Error(`isolated Wasm package identity changed; replacement must remain untouched: ${packageRoot}`);
      }
    }
  };
  const dispose = () => {
    if (disposed) return;
    assertOwned();
    rmSync(temporaryRoot, { recursive: true, force: true });
    disposed = true;
  };
  try {
    mkdirSync(packageRoot);
    packageIdentity = evidencePathState(packageRoot);
    const copy = async (relativePath) => {
      assertOwned();
      const from = join(source, relativePath);
      const details = lstatSync(from);
      if (details.isSymbolicLink() || (!details.isDirectory() && !details.isFile())) {
        throw new Error(`package runtime path must not be a link or special file: ${from}`);
      }
      assertRealPathBelow(source, from, 'source package runtime');
      const to = join(packageRoot, relativePath);
      if (details.isDirectory()) {
        // Runtime inventory records files. Create parents lazily so legitimate
        // empty source directories cannot appear as unrecorded copied entries.
        for (const name of readdirSync(from).sort()) await copy(`${relativePath}/${name}`);
      } else {
        const { bytes, descriptor: expected } = await snapshot(source, relativePath);
        assertOwned();
        mkdirSync(dirname(to), { recursive: true });
        assertDirectoryChain(dirname(to));
        await writeFile(to, bytes, { flag: 'wx' });
        const { descriptor: actual } = await snapshot(packageRoot, relativePath);
        if (expected.sha256 !== actual.sha256 || expected.sizeBytes !== actual.sizeBytes) {
          throw new Error(`copied package artifact differs from source: ${relativePath}`);
        }
        artifacts.push(expected);
      }
    };
    for (const path of ['package.json', 'index.js', 'dist']) await copy(path);
    for (const name of readdirSync(source).filter((name) => name.endsWith('.node')).sort()) await copy(name);
    for (const path of requiredFiles) await copy(path);
    // Preserve the generated package boundary (for example its CommonJS type).
    if (existsSync(join(source, 'wasm-dist', 'package.json'))) await copy('wasm-dist/package.json');
    // Declarations are unnecessary at runtime but retain available selected
    // flavor companions, matching the existing packed-flavor smoke layout.
    for (const path of [`wasm-dist/${WASM_FLAVOR_BASE_NAMES[flavor]}.d.ts`, `wasm-dist/${WASM_FLAVOR_BASE_NAMES[flavor]}_bg.wasm.d.ts`]) {
      if (existsSync(join(source, path))) await copy(path);
    }
    const metadata = Object.freeze({
      schemaVersion: 1,
      mode: 'disposable-package-flavor-isolation',
      requestedFlavor: flavor,
      sourcePackageRoot: source,
      packageRoot,
      copiedArtifacts: Object.freeze(artifacts.sort((left, right) => left.relativePath.localeCompare(right.relativePath)).map(Object.freeze)),
    });
    return {
      packageRoot,
      metadata,
      async assertUnchanged() {
        assertOwned();
        const inventory = new Set(artifacts.flatMap(({ relativePath }) => {
          const segments = relativePath.split('/');
          return segments.map((_, index) => segments.slice(0, index + 1).join('/'));
        }));
        const inspectInventory = (relativePath = '') => {
          for (const name of readdirSync(join(packageRoot, relativePath))) {
            const entry = relativePath ? `${relativePath}/${name}` : name;
            const state = lstatSync(join(packageRoot, entry));
            if (!inventory.delete(entry) || state.isSymbolicLink() || (!state.isFile() && !state.isDirectory())) {
              throw new Error(`isolated Wasm package inventory changed: ${entry}`);
            }
            if (state.isDirectory()) inspectInventory(entry);
          }
        };
        inspectInventory();
        if (inventory.size) throw new Error('isolated Wasm package inventory changed: missing copied entries');
        await verifyWasmFlavorSourceArtifacts(source, artifacts);
        await verifyWasmFlavorSourceArtifacts(packageRoot, artifacts);
        assertOwned();
      },
      assertSelectedArtifacts(loaded) {
        const selected = requiredFiles.map((path) => artifacts.find((entry) => entry.relativePath === path));
        if (!Array.isArray(loaded) || loaded.length !== selected.length) throw new Error('selected Wasm artifacts were not recorded');
        for (const expected of selected) {
          const actual = loaded.find((entry) => entry.relativePath === expected.relativePath);
          if (!actual || actual.sha256 !== expected.sha256 || actual.sizeBytes !== expected.sizeBytes
              || resolve(actual.path) !== resolve(packageRoot, expected.relativePath)) {
            throw new Error(`loaded Wasm artifact does not match isolated source bytes: ${expected.relativePath}`);
          }
        }
      },
      dispose,
    };
  } catch (error) {
    try { dispose(); } catch (cleanupError) {
      error.cleanupError = cleanupError;
      error.cleanupComplete = false;
      error.message += `; isolated Wasm cleanup failed: ${cleanupError.message}`;
    }
    throw error;
  }
}
