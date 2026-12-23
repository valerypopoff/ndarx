import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

export const BUILD_IDENTITY_SCHEMA = 2;
export const RETAINED_RELEASE_PROVENANCE_SCHEMA = 1;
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

/** Git status omits edits hidden by these index flags. */
export function gitIndexFlagsAreSafe(output) {
  return typeof output === 'string' && output.split('\0').filter(Boolean).every((entry) =>
    entry[1] === ' ' && /^[A-Z]$/.test(entry[0]) && entry[0] !== 'S');
}

/** Git probes must identify their cwd checkout, never an inherited Git override. */
export function checkoutGitEnvironment(environment = process.env) {
  const env = Object.fromEntries(
    Object.entries(environment).filter(([name]) => !/^GIT_/i.test(name)),
  );
  env.GIT_OPTIONAL_LOCKS = '0';
  return env;
}

/** Read only this physical checkout; failed or redirected Git probes cannot prove cleanliness. */
export function readCheckoutGitState(root, { statusPathspec = null } = {}) {
  const env = checkoutGitEnvironment();
  const git = (args) => {
    const result = spawnSync('git', args, {
      cwd: root, env, encoding: 'utf8', windowsHide: true, timeout: 30_000,
    });
    return result.status === 0 ? String(result.stdout || '').trim() : null;
  };
  const unavailable = { gitRevision: null, worktreeDirty: true };
  const topLevel = git(['rev-parse', '--show-toplevel']);
  if (!topLevel) return unavailable;
  try {
    if (normalizedPath(realpathSync.native(root))
      !== normalizedPath(realpathSync.native(topLevel))) return unavailable;
  } catch {
    return unavailable;
  }
  const revision = git(['rev-parse', '--verify', 'HEAD']);
  const index = git(['ls-files', '-v', '-z']);
  const statusArgs = ['status', '--porcelain=v1', '--untracked-files=all'];
  if (statusPathspec !== null) {
    if (!Array.isArray(statusPathspec) || statusPathspec.length === 0
      || statusPathspec.some((pathspec) => typeof pathspec !== 'string' || !pathspec)) {
      return unavailable;
    }
    statusArgs.push('--', ...statusPathspec);
  }
  const status = git(statusArgs);
  // A scoped status may ignore generated, untracked reports, but must never
  // hide edits or staging of a tracked path matching that exclusion.
  const trackedChanges = statusPathspec === null ? [] : [
    git(['diff', '--name-only', '--']),
    git(['diff', '--cached', '--name-only', '--']),
  ];
  const gitRevision = isFullGitSha(revision) ? revision.toLowerCase() : null;
  return {
    gitRevision,
    worktreeDirty: gitRevision === null || status !== '' || !gitIndexFlagsAreSafe(index)
      || trackedChanges.some((change) => change !== ''),
  };
}

/** A checkout report names its checkout, never a stale artifact's source. */
export function reportSourceRevision(checkoutState, artifactRevision) {
  const revision = checkoutState === null
    ? artifactRevision
    : checkoutState?.gitRevision;
  return isFullGitSha(revision) ? revision : null;
}

/** Packing must not combine a valid old dist closure with a changed checkout. */
export function assertCheckoutMatchesBuildIdentity(root, sourceRevision) {
  const checkout = readCheckoutGitState(root);
  if (checkout.worktreeDirty || checkout.gitRevision !== sourceRevision) {
    throw new Error('release pack requires a clean checkout matching the emitted build identity');
  }
  return checkout.gitRevision;
}

/** Ensure npm packed exactly the staged file bytes, not a pack-time edit. */
export function assertArchivedFileSnapshot(archivedArtifacts, expectedArtifacts) {
  for (const [path, { sha256, sizeBytes }] of expectedArtifacts) {
    const archived = archivedArtifacts.get(path);
    if (archived?.sha256 !== sha256 || archived?.sizeBytes !== sizeBytes) {
      throw new Error(`release archive snapshot does not match ${path}`);
    }
  }
  for (const path of archivedArtifacts.keys()) {
    if (!expectedArtifacts.has(path)) {
      throw new Error(`release archive contains an unsnapshotted file ${path}`);
    }
  }
}

export function snapshotRegularFiles(root, paths) {
  const snapshot = new Map();
  for (const path of paths) {
    const source = assertPathBelow(root, join(root, path), 'release snapshot file');
    if (!isRegularFile(source)) {
      throw new Error(`Release snapshot requires a regular file: ${source}`);
    }
    assertRealPathBelow(root, source, 'release snapshot file');
    const bytes = readFileSync(source);
    snapshot.set(path, {
      sha256: createHash('sha256').update(bytes).digest('hex'),
      sizeBytes: bytes.length,
    });
  }
  return snapshot;
}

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

/**
 * Read the short-lived record the retained-package runner writes beside the
 * installed package. It is deliberately an input provenance record, not a
 * release manifest replacement: its digests bind the disposable consumer to
 * the already-validated immutable archive set.
 */
export function readRetainedReleaseProvenance(packageRoot, provenancePath, {
  packageMetadata,
} = {}) {
  if (!provenancePath) return null;
  const source = resolveNdarxPackageRoot(packageRoot, { requireWasm: false });
  const expectedPackage = packageMetadata ?? source.packageMetadata;
  const path = assertPathBelow(source.root, provenancePath, 'release provenance');
  if (!isRegularFile(path)) {
    throw new Error(`release provenance must be a regular file: ${path}`);
  }
  assertRealPathBelow(source.root, path, 'release provenance');

  let record;
  try {
    record = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Error(`release provenance must be valid JSON: ${path}`);
  }
  if (!record || typeof record !== 'object'
      || record.schemaVersion !== RETAINED_RELEASE_PROVENANCE_SCHEMA) {
    throw new Error(`release provenance schemaVersion must equal ${RETAINED_RELEASE_PROVENANCE_SCHEMA}`);
  }
  if (normalizedPath(record.packageRoot || '') !== normalizedPath(source.root)) {
    throw new Error('release provenance packageRoot does not match --package-root');
  }
  if (record.packageIdentity?.name !== expectedPackage.name
      || record.packageIdentity?.version !== expectedPackage.version) {
    throw new Error('release provenance package identity does not match --package-root');
  }
  if (!SHA256_PATTERN.test(record.manifestSha256 || '')) {
    throw new Error('release provenance must record a manifest SHA-256');
  }
  if (!Array.isArray(record.archives) || record.archives.length < 2
      || record.archives.some((archive) => typeof archive?.name !== 'string'
        || archive.name.length === 0
        || typeof archive.file !== 'string'
        || archive.file.length === 0
        || !SHA256_PATTERN.test(archive.sha256 || ''))) {
    throw new Error('release provenance must record validated root and platform archives');
  }
  const archiveNames = record.archives.map((archive) => archive.name);
  if (new Set(archiveNames).size !== archiveNames.length
      || archiveNames.filter((name) => name === expectedPackage.name).length !== 1
      || !archiveNames.some((name) => name !== expectedPackage.name)) {
    throw new Error('release provenance must name one root archive and one distinct platform archive');
  }
  return Object.freeze({
    path,
    sha256: sha256File(path),
    manifestSha256: record.manifestSha256,
    archives: Object.freeze(record.archives.map((archive) => Object.freeze({
      name: archive.name,
      file: archive.file,
      sha256: archive.sha256,
    }))),
  });
}

/**
 * Compute the common provenance prerequisite for any retained benchmark
 * report. Report-specific policy (case selection, NumPy availability, and
 * sample settings) belongs to the caller and is appended to `reasons` there.
 */
export function assessArtifactClaimProvenance({
  packageMode,
  sourceRevision,
  worktreeDirty = false,
  releaseProvenance = null,
  nativeBuildIdentity = null,
  wasmBuildIdentity = undefined,
  javascriptIdentity,
  bindingMatchesJavaScript = false,
} = {}) {
  const nativeBuildIdentityMatchesRevision = isFullGitSha(nativeBuildIdentity)
    && nativeBuildIdentity === sourceRevision;
  const hasWasmBinding = wasmBuildIdentity !== undefined;
  const wasmBuildIdentityMatchesRevision = hasWasmBinding
    ? isFullGitSha(wasmBuildIdentity) && wasmBuildIdentity === sourceRevision
    : null;
  const bindingIdentitiesMatch = !hasWasmBinding
    ? null
    : (!isFullGitSha(nativeBuildIdentity) || !isFullGitSha(wasmBuildIdentity))
      ? null
      : nativeBuildIdentity === wasmBuildIdentity;
  const javascriptBuildIdentity = javascriptIdentity?.sidecar?.sourceRevision ?? null;
  const javascriptIdentityReason = javascriptIdentity?.reason === undefined
    ? 'javascript-build-identity-missing'
    : javascriptIdentity.reason;
  const javascriptClosureMatchesSidecar = javascriptIdentity?.reason === null;
  const javascriptBuildIdentityMatchesRevision = javascriptIdentity?.established === true
    && javascriptBuildIdentity === sourceRevision;
  const javascriptSourceMatch = javascriptBuildIdentityMatchesRevision
    ? 'established'
    : 'not-established';
  const retainedReleaseProvenanceMatchesPackage = packageMode !== 'retained-package'
    ? null
    : releaseProvenance !== null;
  const sourceArtifactMatch = packageMode === 'retained-package'
    && retainedReleaseProvenanceMatchesPackage === true
    && nativeBuildIdentityMatchesRevision
    && (!hasWasmBinding || wasmBuildIdentityMatchesRevision === true)
    && (!hasWasmBinding || bindingIdentitiesMatch === true)
    && javascriptSourceMatch === 'established'
    && bindingMatchesJavaScript === true
    ? 'established'
    : 'not-established';
  const reasons = [];
  if (packageMode !== 'retained-package') reasons.push('not-retained-package');
  if (packageMode === 'retained-package' && retainedReleaseProvenanceMatchesPackage !== true) {
    reasons.push('release-provenance-missing');
  }
  if (!isFullGitSha(sourceRevision)) reasons.push('source-revision-unavailable');
  if (!isFullGitSha(nativeBuildIdentity)) reasons.push('native-build-identity-missing');
  else if (!nativeBuildIdentityMatchesRevision) reasons.push('native-build-identity-mismatch');
  if (hasWasmBinding) {
    if (!isFullGitSha(wasmBuildIdentity)) reasons.push('wasm-build-identity-missing');
    else if (!wasmBuildIdentityMatchesRevision) reasons.push('wasm-build-identity-mismatch');
    if (bindingIdentitiesMatch === false) reasons.push('native-wasm-build-identity-mismatch');
  }
  if (javascriptIdentityReason) reasons.push(javascriptIdentityReason);
  else if (!javascriptBuildIdentityMatchesRevision) reasons.push('javascript-build-identity-mismatch');
  if (!bindingMatchesJavaScript) reasons.push('binding-javascript-identity-mismatch');
  if (sourceArtifactMatch !== 'established') {
    reasons.push('complete-source-artifact-match-not-established');
  }
  if (worktreeDirty) reasons.push('worktree-dirty');
  return Object.freeze({
    sourceArtifactMatch,
    sourceArtifactMatchComponents: Object.freeze({
      nativeBuildIdentity: nativeBuildIdentity ?? null,
      nativeBuildIdentityMatchesRevision,
      wasmBuildIdentity: hasWasmBinding ? wasmBuildIdentity ?? null : null,
      wasmBuildIdentityMatchesRevision,
      bindingIdentitiesMatch,
      javascriptSourceMatch,
      javascriptBuildIdentity,
      javascriptBuildIdentityMatchesRevision,
      javascriptClosureMatchesSidecar,
      javascriptClosureKind: javascriptIdentity?.closureKind ?? null,
      bindingMatchesJavaScript,
      javascriptIdentityReason,
      retainedReleaseProvenanceMatchesPackage,
    }),
    claimEligibility: Object.freeze({
      eligible: reasons.length === 0,
      scope: 'source/artifact/report provenance prerequisite; not sufficient for controlled performance or release claims',
      reasons: Object.freeze(reasons),
    }),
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
      closureKind,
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
