/** Disposable package isolation for explicit Wasm-flavor diagnostics. */
import { createHash } from 'node:crypto';
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { assertRealPathBelow, resolveNdarxPackageRoot } from '../scripts/artifact-provenance.mjs';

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

function fingerprint(path, relativePath) {
  if (!lstatSync(path).isFile()) throw new Error(`package artifact must be a regular file: ${path}`);
  const bytes = readFileSync(path);
  return { relativePath, sha256: createHash('sha256').update(bytes).digest('hex'), sizeBytes: bytes.length };
}

/** Copy runtime bytes only; omit every unselected flavor, never rename source files. */
export function createWasmFlavorPackage(sourceRoot, flavor) {
  const requiredFiles = wasmFlavorFiles(flavor);
  const source = resolveNdarxPackageRoot(sourceRoot, { requireWasm: true }).root;
  for (const relativePath of requiredFiles) {
    const path = assertRealPathBelow(source, join(source, relativePath), 'requested Wasm artifact');
    fingerprint(path, relativePath);
  }
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'ndarx-wasm-flavor-'));
  const packageRoot = join(temporaryRoot, 'package');
  const artifacts = [];
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    assertRealPathBelow(tmpdir(), temporaryRoot, 'disposable Wasm package root');
    rmSync(temporaryRoot, { recursive: true, force: true });
    disposed = true;
  };
  try {
    mkdirSync(packageRoot);
    const copy = (relativePath) => {
      const from = join(source, relativePath);
      const details = lstatSync(from);
      if (details.isSymbolicLink() || (!details.isDirectory() && !details.isFile())) {
        throw new Error(`package runtime path must not be a link or special file: ${from}`);
      }
      assertRealPathBelow(source, from, 'source package runtime');
      const to = join(packageRoot, relativePath);
      if (details.isDirectory()) {
        mkdirSync(to, { recursive: true });
        for (const name of readdirSync(from).sort()) copy(`${relativePath}/${name}`);
      } else {
        const expected = fingerprint(from, relativePath);
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(from, to, constants.COPYFILE_EXCL);
        const actual = fingerprint(to, relativePath);
        if (expected.sha256 !== actual.sha256 || expected.sizeBytes !== actual.sizeBytes) {
          throw new Error(`copied package artifact differs from source: ${relativePath}`);
        }
        artifacts.push(expected);
      }
    };
    for (const path of ['package.json', 'index.js', 'dist']) copy(path);
    for (const name of readdirSync(source).filter((name) => name.endsWith('.node')).sort()) copy(name);
    for (const path of requiredFiles) copy(path);
    // Preserve the generated package boundary (for example its CommonJS type).
    if (existsSync(join(source, 'wasm-dist', 'package.json'))) copy('wasm-dist/package.json');
    // Declarations are unnecessary at runtime but retain available selected
    // flavor companions, matching the existing packed-flavor smoke layout.
    for (const path of [`wasm-dist/${WASM_FLAVOR_BASE_NAMES[flavor]}.d.ts`, `wasm-dist/${WASM_FLAVOR_BASE_NAMES[flavor]}_bg.wasm.d.ts`]) {
      if (existsSync(join(source, path))) copy(path);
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
      assertUnchanged() {
        for (const expected of artifacts) {
          for (const root of [source, packageRoot]) {
            const path = assertRealPathBelow(root, join(root, expected.relativePath), 'verified package artifact');
            const current = fingerprint(path, expected.relativePath);
            if (current.sha256 !== expected.sha256 || current.sizeBytes !== expected.sizeBytes) {
              throw new Error(`package artifact changed during Wasm diagnostic: ${expected.relativePath}`);
            }
          }
        }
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
    dispose();
    throw error;
  }
}
