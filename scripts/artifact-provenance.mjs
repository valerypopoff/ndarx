import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

export const BUILD_IDENTITY_SCHEMA = 2;
export const JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM =
  'sha256(relativePath-null-sha256-null-v1)';
export const JAVASCRIPT_BUILD_IDENTITY_SIDECAR =
  'dist/release-metadata/build-identity.json';

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const FULL_GIT_SHA_PATTERN = /^[a-f0-9]{40}$/;

const isRegularFile = (path) => {
  try {
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
};

const isRealDirectory = (path) => {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
};

const normalizedPath = (path) => {
  const value = resolve(path);
  return process.platform === 'win32' ? value.toLowerCase() : value;
};

export const isFullGitSha = (value) =>
  typeof value === 'string' && FULL_GIT_SHA_PATTERN.test(value);

export const sha256File = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');

export function assertPathBelow(root, candidate, label = 'path') {
  const normalizedRoot = normalizedPath(root);
  const normalizedCandidate = normalizedPath(candidate);
  if (normalizedCandidate !== normalizedRoot
      && !normalizedCandidate.startsWith(`${normalizedRoot}${sep}`)) {
    throw new Error(`${label} must remain below ${resolve(root)}`);
  }
  return resolve(candidate);
}

export function assertRealPathBelow(root, candidate, label = 'path') {
  const resolvedCandidate = assertPathBelow(root, candidate, label);
  let realRoot;
  let realCandidate;
  try {
    realRoot = realpathSync.native(root);
    realCandidate = realpathSync.native(resolvedCandidate);
  } catch {
    throw new Error(`${label} must resolve below ${resolve(root)}`);
  }
  const normalizedRoot = normalizedPath(realRoot);
  const normalizedCandidate = normalizedPath(realCandidate);
  if (normalizedCandidate !== normalizedRoot
      && !normalizedCandidate.startsWith(`${normalizedRoot}${sep}`)) {
    throw new Error(`${label} must resolve below ${resolve(root)}`);
  }
  return resolvedCandidate;
}

const relativeRequire = /\brequire\(\s*['"](\.[^'"]+)['"]\s*\)/g;

function resolveRelativeJavaScriptModule(root, importer, specifier) {
  const candidate = resolve(dirname(importer), specifier);
  let base;
  try {
    base = assertPathBelow(root, candidate, 'compiled JavaScript import');
  } catch {
    // The emitted facade may preserve package-root reads such as
    // `require('../index.js')` or `require('../package.json')`. They are not
    // compiled `dist` modules; retained-package archive provenance separately
    // binds those package-root artifacts. Never let them enlarge this closure.
    return null;
  }
  const candidates = base.endsWith('.js')
    ? [base]
    : [`${base}.js`, join(base, 'index.js')];
  const resolved = candidates.find((candidate) => isRegularFile(candidate));
  if (!resolved) {
    throw new Error(`compiled JavaScript import ${specifier} from ${importer} does not resolve below dist`);
  }
  return assertRealPathBelow(root, resolved, 'compiled JavaScript import');
}

function staticJavaScriptClosure(distRoot, entries) {
  const pending = entries.map((entry) => assertPathBelow(distRoot, entry, 'compiled JavaScript entry'));
  const visited = new Set();
  while (pending.length > 0) {
    const path = pending.pop();
    if (visited.has(path)) continue;
    if (!isRegularFile(path)) {
      throw new Error(`compiled JavaScript entry does not exist: ${path}`);
    }
    assertRealPathBelow(distRoot, path, 'compiled JavaScript entry');
    visited.add(path);
    const source = readFileSync(path, 'utf8');
    relativeRequire.lastIndex = 0;
    for (let match = relativeRequire.exec(source); match; match = relativeRequire.exec(source)) {
      const dependency = resolveRelativeJavaScriptModule(distRoot, path, match[1]);
      if (dependency) pending.push(dependency);
    }
  }
  return [...visited];
}

export function collectCompiledJavaScriptArtifacts(distRoot, {
  entries = ['index.js', 'experimental.js'],
} = {}) {
  const resolvedRoot = resolve(distRoot);
  if (!isRealDirectory(resolvedRoot)) {
    throw new Error(`compiled JavaScript directory does not exist: ${resolvedRoot}`);
  }
  const absoluteEntries = entries.map((entry) => assertPathBelow(resolvedRoot, join(resolvedRoot, entry), 'compiled JavaScript entry'));
  return staticJavaScriptClosure(resolvedRoot, absoluteEntries)
    .sort((left, right) => relative(resolvedRoot, left).localeCompare(relative(resolvedRoot, right)))
    .map((path) => {
      const details = statSync(path);
      return {
        path: resolve(path),
        relativePath: relative(resolvedRoot, path).replaceAll(sep, '/'),
        sha256: sha256File(path),
        sizeBytes: details.size,
      };
    });
}

export function javascriptClosureDigest(artifacts) {
  const hash = createHash('sha256');
  for (const artifact of artifacts || []) {
    hash.update(String(artifact?.relativePath || ''), 'utf8');
    hash.update('\0', 'utf8');
    hash.update(String(artifact?.sha256 || ''), 'utf8');
    hash.update('\0', 'utf8');
  }
  return hash.digest('hex');
}

export function javascriptClosureMetadata(distRoot, artifacts = collectCompiledJavaScriptArtifacts(distRoot)) {
  return {
    algorithm: JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM,
    fileCount: artifacts.length,
    totalSizeBytes: artifacts.reduce((total, artifact) => total + artifact.sizeBytes, 0),
    sha256: javascriptClosureDigest(artifacts),
  };
}

function validSidecarClosure(value) {
  return value && typeof value === 'object'
    && value.algorithm === JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM
    && Number.isSafeInteger(value.fileCount) && value.fileCount > 0
    && Number.isSafeInteger(value.totalSizeBytes) && value.totalSizeBytes > 0
    && SHA256_PATTERN.test(value.sha256 || '');
}

export function readJavaScriptBuildIdentity(packageRoot) {
  const root = resolve(packageRoot);
  const path = assertPathBelow(root, join(root, JAVASCRIPT_BUILD_IDENTITY_SIDECAR), 'build identity sidecar');
  if (!existsSync(path)) return { status: 'missing', path };
  if (!isRegularFile(path)) return { status: 'invalid', path, reason: 'not-regular-file' };
  try {
    assertRealPathBelow(root, path, 'build identity sidecar');
  } catch {
    return { status: 'invalid', path, reason: 'outside-package-root' };
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { status: 'invalid', path, reason: 'invalid-json' };
  }
  if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== BUILD_IDENTITY_SCHEMA) {
    return { status: 'invalid', path, reason: 'schema-version' };
  }
  if (parsed.sourceRevision !== null && !isFullGitSha(parsed.sourceRevision)) {
    return { status: 'invalid', path, reason: 'source-revision' };
  }
  const closureNames = ['stable', 'experimental', 'comparison'];
  if (!parsed.javascriptClosures || typeof parsed.javascriptClosures !== 'object'
      || closureNames.some((name) => !validSidecarClosure(parsed.javascriptClosures[name]))) {
    return { status: 'invalid', path, reason: 'javascript-closures' };
  }
  return {
    status: 'valid',
    path,
    sourceRevision: parsed.sourceRevision,
    javascriptClosures: Object.freeze(parsed.javascriptClosures),
  };
}

export function resolveNdarxPackageRoot(packageRoot, { requireWasm = true } = {}) {
  const root = resolve(packageRoot);
  let details;
  try {
    details = lstatSync(root);
  } catch {
    throw new Error(`package root does not exist: ${root}`);
  }
  if (!details.isDirectory() || details.isSymbolicLink()) {
    throw new Error(`package root must be a real directory: ${root}`);
  }
  assertRealPathBelow(root, root, 'package root');
  const packageJsonPath = assertPathBelow(root, join(root, 'package.json'), 'package metadata');
  const distRoot = assertPathBelow(root, join(root, 'dist'), 'compiled JavaScript root');
  const wasmRoot = assertPathBelow(root, join(root, 'wasm-dist'), 'Wasm artifact root');
  for (const path of [
    packageJsonPath,
    join(root, 'index.js'),
    join(distRoot, 'index.js'),
    join(distRoot, 'experimental.js'),
  ]) {
    if (!isRegularFile(path)) {
      throw new Error(`incomplete package root: missing ${path}`);
    }
    assertRealPathBelow(root, path, 'package runtime file');
  }
  if (!isRealDirectory(distRoot)) {
    throw new Error(`incomplete package root: missing ${distRoot}`);
  }
  assertRealPathBelow(root, distRoot, 'compiled JavaScript root');
  if (requireWasm && !isRealDirectory(wasmRoot)) {
    throw new Error(`incomplete package root: missing ${wasmRoot}`);
  }
  if (requireWasm) assertRealPathBelow(root, wasmRoot, 'Wasm artifact root');
  let packageMetadata;
  try {
    packageMetadata = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
  } catch {
    throw new Error(`invalid package metadata: ${packageJsonPath}`);
  }
  if (packageMetadata?.name !== 'ndarx' || typeof packageMetadata.version !== 'string') {
    throw new Error(`package root must contain the ndarx package metadata: ${packageJsonPath}`);
  }
  return Object.freeze({
    root,
    packageMetadata: Object.freeze({ name: packageMetadata.name, version: packageMetadata.version }),
    packageJsonPath,
    distRoot,
    wasmRoot,
  });
}

export function verifyJavaScriptBuildIdentity(packageRoot, observedArtifacts, {
  closureKind = 'comparison',
} = {}) {
  const sidecar = readJavaScriptBuildIdentity(packageRoot);
  if (sidecar.status !== 'valid') {
    return {
      established: false,
      reason: sidecar.status === 'missing'
        ? 'javascript-build-identity-missing'
        : 'javascript-build-identity-invalid',
      sidecar,
      observedClosure: javascriptClosureMetadata(join(packageRoot, 'dist'), observedArtifacts),
    };
  }
  const observedClosure = javascriptClosureMetadata(join(packageRoot, 'dist'), observedArtifacts);
  const expectedClosure = sidecar.javascriptClosures[closureKind];
  if (!validSidecarClosure(expectedClosure)) {
    return {
      established: false,
      reason: 'javascript-build-identity-invalid',
      sidecar,
      observedClosure,
      closureKind,
    };
  }
  const matches = expectedClosure.algorithm === observedClosure.algorithm
    && expectedClosure.fileCount === observedClosure.fileCount
    && expectedClosure.totalSizeBytes === observedClosure.totalSizeBytes
    && expectedClosure.sha256 === observedClosure.sha256;
  return {
    established: matches && isFullGitSha(sidecar.sourceRevision),
    reason: matches
      ? (sidecar.sourceRevision ? null : 'javascript-build-identity-unavailable')
      : 'javascript-closure-digest-mismatch',
    sidecar,
    observedClosure,
    closureKind,
  };
}

/**
 * Require the compiled JavaScript being packaged to be bound to one clean
 * source revision. Diagnostic consumers can report incomplete identity, but a
 * release archive must not preserve it as releasable provenance.
 */
export function assertCleanCompiledJavaScriptBuildIdentity(packageRoot) {
  const root = resolve(packageRoot);
  const sidecar = readJavaScriptBuildIdentity(root);
  if (sidecar.status !== 'valid') {
    throw new Error(
      sidecar.status === 'missing'
        ? `release build identity sidecar is missing: ${sidecar.path}`
        : `release build identity sidecar is invalid (${sidecar.reason}): ${sidecar.path}`,
    );
  }
  if (!isFullGitSha(sidecar.sourceRevision)) {
    throw new Error(`release build identity must name a clean full source revision: ${sidecar.path}`);
  }

  const distRoot = join(root, 'dist');
  const closures = [
    ['stable', ['index.js']],
    ['experimental', ['experimental.js']],
    ['comparison', ['index.js', 'experimental.js']],
  ];
  for (const [closureKind, entries] of closures) {
    const observedArtifacts = collectCompiledJavaScriptArtifacts(distRoot, { entries });
    const verification = verifyJavaScriptBuildIdentity(root, observedArtifacts, { closureKind });
    if (!verification.established) {
      throw new Error(
        `release build identity does not match the ${closureKind} JavaScript closure (${verification.reason})`,
      );
    }
  }

  return Object.freeze({
    sourceRevision: sidecar.sourceRevision,
    path: sidecar.path,
  });
}
