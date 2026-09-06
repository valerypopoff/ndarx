/** Shared native-package identity and fresh output ownership for report-only local probes. */
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { closeSync, fstatSync, fsyncSync, ftruncateSync, linkSync, mkdirSync, openSync,
  readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { spawnSync } from 'node:child_process';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';
import { assertDirectoryChain, readBoundedFile } from '../scripts/bounded-evidence-file.mjs';
import { evidencePathState, sameEvidenceIdentity } from '../scripts/evidence-file-identity.mjs';
import { resolveNdarxPackageRoot } from '../scripts/artifact-provenance.mjs';
import { currentPlatformTarget, nativeBinaryName } from '../scripts/package-contract.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MIB = 1024 * 1024;
const check = (condition, message) => { if (!condition) throw new Error(message); };
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const present = (path) => {
  try { evidencePathState(path); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
};
const same = (left, right, message) => check(isDeepStrictEqual(left, right), message);

export const localDiagnosticGitEnvironment = (environment = process.env) =>
  Object.fromEntries(Object.entries(environment).filter(([name]) => !/^GIT_/i.test(name)));

function git(args) {
  // Checkout identity belongs to this probe owner, not an inherited GIT_DIR or
  // GIT_WORK_TREE from the invoking shell (including Windows key variants).
  const env = localDiagnosticGitEnvironment();
  const result = spawnSync('git', args, { cwd: ROOT, env, encoding: 'utf8', windowsHide: true, timeout: 15000 });
  return result.status === 0 ? result.stdout.trim() : null;
}

/** Conservative installed source inventory, not a claim that every file was executed. */
export async function snapshotLocalDiagnosticSource(packageSource, nativePaths, runtime, runnerPaths = []) {
  const root = packageSource.root;
  assertDirectoryChain(root);
  check(nativePaths.length === 1, 'local diagnostic requires exactly one loaded native artifact');
  const javascript = [];
  let entries = 0;
  const visit = (directory) => {
    check(relative(packageSource.distRoot, directory).split(sep).length <= 32, 'diagnostic package directory nesting exceeds 32 levels');
    assertDirectoryChain(directory);
    for (const name of readdirSync(directory).sort()) {
      check(++entries <= 4096, 'diagnostic package inventory exceeds 4096 entries');
      const path = join(directory, name);
      const state = evidencePathState(path);
      check(!state.isSymbolicLink(), 'diagnostic package inventory cannot contain links');
      if (state.isDirectory()) visit(path);
      else {
        check(state.isFile(), 'diagnostic package inventory must contain regular files');
        if (name.endsWith('.js')) javascript.push(path);
        check(javascript.length <= 1024, 'diagnostic JavaScript inventory exceeds 1024 files');
      }
    }
  };
  visit(packageSource.distRoot);
  check(javascript.length > 0, 'diagnostic package has no compiled JavaScript');
  const descriptor = async (base, path, limit) => {
    const bytes = await readBoundedFile(base, path, limit);
    if (base === root && path === join(root, 'package.json')) {
      const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
      same({ name: parsed.name, version: parsed.version }, packageSource.packageMetadata, 'diagnostic package metadata changed during resolution');
    }
    return { path, relativePath: relative(base, path).split(sep).join('/'), sha256: hash(bytes), sizeBytes: bytes.length };
  };
  const javascriptArtifacts = [];
  let total = 0;
  for (const path of javascript) {
    const artifact = await descriptor(root, path, 32 * MIB);
    total += artifact.sizeBytes;
    check(total <= 64 * MIB, 'diagnostic compiled JavaScript exceeds 64 MiB');
    javascriptArtifacts.push(artifact);
  }
  const packageArtifacts = [];
  for (const path of ['package.json', 'index.js', 'dist/release-metadata/build-identity.json']) {
    if (path.endsWith('build-identity.json') && !present(join(root, path))) continue;
    packageArtifacts.push(await descriptor(root, join(root, path), MIB));
  }
  const runnerArtifacts = [];
  for (const path of [...new Set([fileURLToPath(import.meta.url), ...runnerPaths])].sort()) {
    runnerArtifacts.push(await descriptor(ROOT, resolve(path), 4 * MIB));
  }
  const status = git(['status', '--porcelain']);
  return { packageRoot: root, packageIdentity: { name: packageSource.packageMetadata.name, version: packageSource.packageMetadata.version },
    inventoryKind: 'all-installed-dist-javascript-not-execution-coverage', javascriptArtifacts, packageArtifacts,
    nativeArtifact: await descriptor(root, nativePaths[0], 512 * MIB), runtime,
    benchmarkCheckout: { root: ROOT, revision: git(['rev-parse', 'HEAD']), dirty: status === null ? null : status !== '' },
    runnerArtifacts, runnerInventoryKind: 'explicit-probe-owner-files-not-a-complete-module-closure' };
}

async function loadNativeModules(packageSource) {
  const stable = await import(pathToFileURL(join(packageSource.distRoot, 'index.js')).href);
  const experimental = await import(pathToFileURL(join(packageSource.distRoot, 'experimental.js')).href);
  const loader = await import(pathToFileURL(join(packageSource.distRoot, 'loader.js')).href);
  const require = createRequire(join(packageSource.root, 'package.json'));
  const raw = require(join(packageSource.root, 'index.js'));
  return { stable, experimental, loader, raw };
}

export async function openLocalDiagnosticRuntime({ packageRoot = ROOT, runnerPaths = [] } = {}, {
  loadModules = loadNativeModules,
  loadedPaths = () => Object.keys(createRequire(import.meta.url).cache),
} = {}) {
  for (const key of BENCHMARK_THREAD_ENV_KEYS) process.env[key] = '1';
  const packageSource = resolveNdarxPackageRoot(packageRoot, { requireWasm: false });
  assertDirectoryChain(packageSource.root);
  const selectedPath = (path) => {
    const key = process.platform === 'win32' ? path.toLowerCase() : path;
    const root = process.platform === 'win32' ? packageSource.root.toLowerCase() : packageSource.root;
    return key === join(root, 'index.js') || key.startsWith(`${join(root, 'dist')}${sep}`);
  };
  check(!loadedPaths().some((path) => path.endsWith('.node') || selectedPath(path)),
    'local diagnostic requires a fresh process without cached package/native modules');
  // Selected local probes require a colocated built/retained native binary,
  // never an unobserved sibling-package fallback. Hash before importing code.
  const expectedNative = join(packageSource.root, nativeBinaryName(currentPlatformTarget()));
  const before = await snapshotLocalDiagnosticSource(packageSource, [expectedNative], null, runnerPaths);
  const { stable, experimental, loader, raw } = await loadModules(packageSource);
  check(stable.tier === 'native' && loader.tier === 'native', 'local diagnostic requires native backend');
  const snapshot = () => snapshotLocalDiagnosticSource(packageSource,
    loadedPaths().filter((path) => path.endsWith('.node')), stable.showRuntime(), runnerPaths);
  const loaded = await snapshot();
  same(loaded, { ...before, runtime: loaded.runtime }, 'local diagnostic package changed while loading');
  const captureSource = async () => {
    const current = await snapshot();
    same(current, loaded, 'local diagnostic source/runtime changed after loading');
    return current;
  };
  return { stable, experimental, loader, raw, packageSource, captureSource,
    verifySource: async (source) => same(await captureSource(), source, 'local diagnostic source/runtime changed during execution') };
}

/** No-overwrite publication; failed attempts remain visible and replacements remain untouched. */
export function createLocalDiagnosticOutput(path, suite) {
  const output = resolve(path);
  check(output.endsWith('.json'), 'diagnostic output must have a .json extension');
  const directory = assertDirectoryChain(dirname(output), { create: true });
  const parentIdentity = evidencePathState(directory);
  const lock = `${output}.lock`;
  const marker = `${output}.in-progress.json`;
  const stage = join(lock, 'report.json');
  const assertParent = () => {
    assertDirectoryChain(directory);
    check(sameEvidenceIdentity(parentIdentity, evidencePathState(directory)), 'diagnostic output parent was replaced');
  };
  check(!present(output) && !present(marker), 'diagnostic output or marker already exists; use a fresh path');
  mkdirSync(lock);
  const lockIdentity = evidencePathState(lock);
  let markerIdentity, stageIdentity, finished = false;
  const record = { schemaVersion: 1, suite, state: 'in-progress', attemptId: randomUUID(), output,
    startedAt: new Date().toISOString(), pid: process.pid, claimEligibility: { eligible: false } };
  const assertOwned = (ownedPath, identity) => {
    assertParent();
    const state = evidencePathState(ownedPath);
    check(!state.isSymbolicLink() && sameEvidenceIdentity(identity, state), 'diagnostic output ownership changed; replacement preserved');
  };
  const writeNew = (target, value) => {
    const serialized = JSON.stringify(value, null, 2);
    check(typeof serialized === 'string', 'diagnostic output must serialize to JSON');
    // Serialization can invoke user-defined toJSON/getters. Recheck ownership
    // after it finishes, before creating a file beneath the staging directory.
    assertOwned(lock, lockIdentity);
    if (markerIdentity) assertOwned(marker, markerIdentity);
    const text = `${serialized}\n`;
    const descriptor = openSync(target, 'wx');
    try {
      const identity = fstatSync(descriptor, { bigint: true });
      // Retain ownership even if writing/fsync fails, so failure cleanup can
      // remove an incomplete owned stage instead of mistaking it for a stranger.
      if (target === stage) stageIdentity = identity;
      else markerIdentity = identity;
      writeFileSync(descriptor, text);
      fsyncSync(descriptor);
      return identity;
    } finally { closeSync(descriptor); }
  };
  const cleanupLock = () => {
    assertOwned(lock, lockIdentity);
    if (stageIdentity) { assertOwned(stage, stageIdentity); unlinkSync(stage); stageIdentity = undefined; }
    rmdirSync(lock);
  };
  try {
    assertParent();
    check(!present(output), 'diagnostic output appeared before measurement');
    markerIdentity = writeNew(marker, record);
  } catch (error) {
    try { cleanupLock(); } catch (cleanupError) { error.cleanupError = cleanupError; }
    throw error;
  }
  return {
    publish(report) {
      check(!finished, 'diagnostic attempt is already finished');
      assertOwned(lock, lockIdentity); assertOwned(marker, markerIdentity);
      stageIdentity = writeNew(stage, report);
      assertOwned(stage, stageIdentity);
      linkSync(stage, output);
      const publishedIdentity = stageIdentity;
      try {
        cleanupLock();
        assertOwned(marker, markerIdentity); unlinkSync(marker);
        finished = true;
      } catch (error) {
        if (present(output)) {
          assertOwned(output, publishedIdentity); unlinkSync(output);
        }
        throw error;
      }
    },
    fail(error) {
      if (finished) return;
      finished = true;
      try {
        assertOwned(marker, markerIdentity);
        const descriptor = openSync(marker, 'r+');
        try {
          check(sameEvidenceIdentity(markerIdentity, fstatSync(descriptor, { bigint: true })), 'diagnostic failure marker changed');
          ftruncateSync(descriptor, 0);
          writeFileSync(descriptor, `${JSON.stringify({ ...record, state: 'failed', error: String(error?.message ?? error) })}\n`);
          fsyncSync(descriptor);
        } finally { closeSync(descriptor); }
      } finally { if (present(lock)) cleanupLock(); }
    },
  };
}
