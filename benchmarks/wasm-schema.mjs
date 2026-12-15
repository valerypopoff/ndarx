/** Pure schema-4 native/Wasm evidence checks; no runtime loading or archive authority. */
import { posix, win32 } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { assessArtifactClaimProvenance, isFullGitSha, javascriptClosureMetadata } from '../scripts/artifact-provenance.mjs';
import { nativeBinaryName, PLATFORM_PACKAGES, platformPackageName } from '../scripts/package-contract.mjs';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';
import { WASM_BENCHMARK_CASES, wasmSelection } from './wasm-report-worker.mjs';
import { wasmFlavorFiles } from './wasm-flavor-package.mjs';
import { MAX_WASM_NATIVE_ARTIFACT_BYTES, MAX_WASM_BINARY_ARTIFACT_BYTES,
  MAX_WASM_JAVASCRIPT_ARTIFACT_BYTES } from './wasm-provenance.mjs';

export const WASM_REPORT_SCHEMA = 4;
export const WASM_MAX_NATIVE_ARTIFACT_BYTES = MAX_WASM_NATIVE_ARTIFACT_BYTES;
export const WASM_MAX_BINARY_BYTES = MAX_WASM_BINARY_ARTIFACT_BYTES;
export const WASM_MAX_JAVASCRIPT_BYTES = MAX_WASM_JAVASCRIPT_ARTIFACT_BYTES;
export const WASM_HOST_FIELDS = Object.freeze(['platform', 'arch', 'os', 'cpuModel', 'logicalCpuCount', 'totalMemoryBytes',
  'node', 'v8', 'napi', 'rustc', 'rustHost', 'rustFlags', 'targetFeatures', 'compilerMetadata']);
const COMPILER_KEYS = ['CARGO_ENCODED_RUSTFLAGS', 'RUSTFLAGS', 'NDARX_BENCH_TARGET_FEATURES'];
const SHA256 = /^[a-f0-9]{64}$/;
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const check = (condition, message) => { if (!condition) throw new Error(message); };
const same = (actual, expected, label) => check(isDeepStrictEqual(actual, expected), `${label} mismatch`);
const fields = (value, names, label) => {
  check(record(value), `${label} must be an object`);
  same(Object.keys(value).sort(), [...names].sort(), `${label} fields`);
};
const text = (value, label) => check(typeof value === 'string' && value.trim().length > 0 && !value.includes('\0'), `${label} must be recorded`);
const positive = (value) => Number.isFinite(value) && value > 0;
const integer = (value) => Number.isSafeInteger(value) && value > 0;
const close = (actual, expected) => Number.isFinite(actual) && Number.isFinite(expected)
  && Math.abs(actual - expected) <= Math.abs(expected) * 1e-9;
const stamp = (value, label) => {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  check(Number.isFinite(time) && new Date(time).toISOString() === value, `${label} must be a canonical ISO timestamp`);
  return time;
};
const projectHost = (environment) => Object.fromEntries(WASM_HOST_FIELDS.map((key) => [key, environment?.[key]]));
const errorsOf = (validate) => { try { validate(); return []; } catch (error) { return [String(error?.message ?? error)]; } };
const validRevision = (value) => value === null || isFullGitSha(value);

/** Host projection is shared with protected scopes; artifact compiler flags are not inferred. */
export function validateWasmHostEnvironment(environment, { requireAvailable = false } = {}) {
  return errorsOf(() => {
    fields(environment, WASM_HOST_FIELDS, 'Wasm host environment');
    for (const key of WASM_HOST_FIELDS.filter((key) => !['logicalCpuCount', 'totalMemoryBytes', 'compilerMetadata'].includes(key))) {
      text(environment[key], `environment.${key}`);
      if (requireAvailable) check(environment[key] !== 'unavailable', `environment.${key} must be available`);
    }
    for (const key of ['logicalCpuCount', 'totalMemoryBytes']) check(integer(environment[key]), `environment.${key} must be a positive safe integer`);
    const metadata = environment.compilerMetadata;
    fields(metadata, ['scope', 'artifactBuild', 'declarations'], 'compilerMetadata');
    check(metadata.scope === 'collector-process-v1' && metadata.artifactBuild === 'not-observed', 'compiler metadata scope must remain collector-process-v1');
    fields(metadata.declarations, COMPILER_KEYS, 'compiler declarations');
    for (const key of COMPILER_KEYS) check(metadata.declarations[key] === null || typeof metadata.declarations[key] === 'string', `compiler declaration ${key} is invalid`);
    same(environment.rustFlags, `collector-process-v1: ${JSON.stringify({
      CARGO_ENCODED_RUSTFLAGS: metadata.declarations.CARGO_ENCODED_RUSTFLAGS, RUSTFLAGS: metadata.declarations.RUSTFLAGS,
    })}`, 'collector Rust flags');
    same(environment.targetFeatures, `collector-process-v1: NDARX_BENCH_TARGET_FEATURES=${JSON.stringify(metadata.declarations.NDARX_BENCH_TARGET_FEATURES)}; artifact features not observed`, 'collector target features');
  });
}

function validateSelection(selection) {
  check(record(selection), 'selection must record complete cases and timing');
  same(selection, wasmSelection({
    caseIds: selection.caseSet === 'full' ? [] : selection.selectedCaseIds,
    targetMs: selection.timingMode === 'default' ? null : selection.targetMilliseconds,
    wasmFlavor: Object.hasOwn(selection, 'wasmFlavor') ? selection.wasmFlavor : null,
  }), 'canonical case selection and timing');
  return selection;
}

function portable(value, label) {
  check(typeof value === 'string' && value.length <= 240 && value.split('/').every((part) =>
    /^[A-Za-z0-9_.-]+$/.test(part) && !['.', '..'].includes(part) && !part.endsWith('.')
      && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)), `${label} must be a portable literal relative path`);
}
function absolute(value, paths, label) {
  text(value, label);
  check(paths.isAbsolute(value) && paths.normalize(value) === value, `${label} must be a normalized absolute path`);
}
function descriptor(value, { root, paths, maximum, relative = false, label }) {
  fields(value, ['path', ...(relative ? ['relativePath'] : []), 'sha256', 'sizeBytes'], label);
  absolute(value.path, paths, `${label}.path`);
  check(SHA256.test(value.sha256), `${label}.sha256 must be a lowercase SHA-256 digest`);
  check(integer(value.sizeBytes) && value.sizeBytes <= maximum, `${label}.sizeBytes is out of bounds`);
  if (relative) {
    portable(value.relativePath, `${label}.relativePath`);
    same(value.path, paths.join(root, ...value.relativePath.split('/')), `${label} resolved path`);
  }
}
function javascript(provenance, root, paths) {
  const artifacts = provenance.loadedJavaScriptArtifacts;
  check(Array.isArray(artifacts) && artifacts.length > 0, 'loaded JavaScript inventory must be nonempty');
  const seen = new Set();
  for (const artifact of artifacts) {
    descriptor(artifact, { root: paths.join(root, 'dist'), paths, maximum: WASM_MAX_JAVASCRIPT_BYTES, relative: true, label: 'JavaScript artifact' });
    check(artifact.relativePath.endsWith('.js'), 'loaded JavaScript artifacts must be .js modules');
    const key = artifact.relativePath.toLowerCase();
    check(!seen.has(key), 'loaded JavaScript inventory contains aliased paths');
    seen.add(key);
  }
  same(artifacts.map((artifact) => artifact.relativePath), artifacts.map((artifact) => artifact.relativePath).sort((a, b) => a.localeCompare(b)), 'JavaScript inventory order');
  check(artifacts.some((artifact) => artifact.relativePath === 'index.js'), 'loaded JavaScript inventory must include stable index.js');
  same(provenance.loadedJavaScriptClosure, javascriptClosureMetadata('', artifacts), 'complete stable JavaScript closure');
}

function validatePolicy(policy) {
  fields(policy, ['samples', 'threadMode', 'threadPolicy', 'threadEnvironment'], 'Wasm policy');
  check(integer(policy.samples) && policy.samples >= 2 && policy.samples % 2 === 0, 'Wasm policy requires an even safe sample count of at least two');
  fields(policy.threadEnvironment, BENCHMARK_THREAD_ENV_KEYS, 'Wasm thread environment');
  for (const value of Object.values(policy.threadEnvironment)) check(typeof value === 'string', 'thread environment values must be strings');
  if (policy.threadMode === 'inherited') {
    same(policy.threadPolicy, `inherited:${BENCHMARK_THREAD_ENV_KEYS.map((key) => `${key}=${policy.threadEnvironment[key]}`).join(';')}`, 'inherited thread policy');
  } else {
    check(typeof policy.threadMode === 'string' && /^[1-9]\d*$/.test(policy.threadMode) && integer(Number(policy.threadMode)), 'fixed thread mode must be a positive safe decimal integer');
    same(policy.threadPolicy, `fixed:${policy.threadMode}`, 'fixed thread policy');
    check(Object.values(policy.threadEnvironment).every((value) => value === policy.threadMode), 'fixed numeric thread environment must be recorded');
  }
}

function worker(run, { selection, tier }) {
  check(record(run) && ['native', 'wasm'].includes(tier), 'worker and expected tier must be recorded');
  same(run.selection, validateSelection(selection), `${tier} worker selection`);
  check(run.requestedTier === tier && run.loadedTier === tier && run.correctness?.status === 'pass', `${tier} worker correctness/tier is invalid`);
  const environment = run.environment;
  const environmentErrors = validateWasmHostEnvironment(projectHost(environment));
  check(environmentErrors.length === 0, environmentErrors.join('; '));
  check(environment.suite === 'native-wasm-slowdown-worker' && environment.tier === tier, `${tier} worker environment suite/tier is invalid`);
  fields(environment.threadEnvironment, BENCHMARK_THREAD_ENV_KEYS, 'worker thread environment');
  check(Object.values(environment.threadEnvironment).every((value) => typeof value === 'string'), 'worker thread environment values must be strings');
  same(environment.policy, { warmupMilliseconds: selection.warmupMilliseconds,
    timing: 'one timed window per case; parent aggregates counterbalanced samples', resultRetention: 'process-global last-result sink' }, 'worker timing and result-lifetime policy');
  const paths = environment.platform === 'win32' ? win32 : posix;
  const provenance = run.artifactProvenance;
  fields(provenance, ['packageMode', 'packageRoot', 'packageIdentity', 'bindingBuildIdentity', 'javascriptBuildIdentity',
    'javascriptIdentityReason', 'javascriptClosureKind', 'loadedJavaScriptArtifacts', 'loadedJavaScriptClosure',
    'nativeArtifact', 'loadedNativeArtifacts', 'loadedWasmArtifacts'], 'worker artifact provenance');
  check(['checkout', 'package-root'].includes(provenance.packageMode), 'worker package mode must truthfully identify checkout or package-root');
  absolute(provenance.packageRoot, paths, 'worker package root');
  fields(provenance.packageIdentity, ['name', 'version'], 'worker package identity');
  check(provenance.packageIdentity.name === 'ndarx', 'worker package must be ndarx');
  text(provenance.packageIdentity.version, 'worker package version');
  check(validRevision(provenance.bindingBuildIdentity) && validRevision(provenance.javascriptBuildIdentity), 'worker build identities must be full source revisions or null');
  check(provenance.javascriptIdentityReason === null || typeof provenance.javascriptIdentityReason === 'string', 'worker JavaScript identity reason must be recorded');
  check(provenance.javascriptClosureKind === 'stable', 'worker must identify the stable JavaScript closure');
  javascript(provenance, provenance.packageRoot, paths);
  const runtime = run.runtime;
  fields(runtime, ['package', 'backend', 'platform', 'runtime'], 'worker runtime');
  same(runtime.package, { ...provenance.packageIdentity, buildIdentity: provenance.bindingBuildIdentity }, 'worker runtime package identity');
  const target = PLATFORM_PACKAGES.find((entry) => entry.target === runtime.platform?.target);
  check(target && target.os === environment.platform && target.arch === environment.arch, 'worker native platform target is invalid');
  same(runtime.platform, { target: target.target, package: tier === 'native' ? platformPackageName('ndarx', target.target) : null,
    os: environment.platform, arch: environment.arch }, 'worker runtime platform');
  fields(runtime.runtime, ['engine', 'node', 'v8', 'napi', 'modules'], 'worker engine');
  check(runtime.runtime.engine === 'node' && runtime.runtime.node === environment.node && runtime.runtime.v8 === environment.v8
    && (runtime.runtime.napi ?? 'unavailable') === environment.napi, 'worker runtime/environment engine mismatch');
  check(runtime.runtime.modules === null || typeof runtime.runtime.modules === 'string', 'worker Node ABI must be recorded');
  if (tier === 'native') {
    same(runtime.backend, { tier, wasmFlavor: null, nativeFallbackReason: null }, 'native runtime backend');
    descriptor(provenance.nativeArtifact, { root: provenance.packageRoot, paths, maximum: WASM_MAX_NATIVE_ARTIFACT_BYTES, label: 'native artifact' });
    same(provenance.nativeArtifact.path, paths.join(provenance.packageRoot, nativeBinaryName(target.target)), 'native artifact target path');
    same(provenance.loadedNativeArtifacts, [provenance.nativeArtifact.path], 'loaded native artifact inventory');
    same(provenance.loadedWasmArtifacts, [], 'native worker Wasm inventory');
  } else {
    const flavor = runtime.backend?.wasmFlavor;
    const selectedPaths = wasmFlavorFiles(flavor);
    if (Object.hasOwn(selection, 'wasmFlavor')) same(flavor, selection.wasmFlavor, 'requested and loaded Wasm flavor');
    same(runtime.backend, { tier, wasmFlavor: flavor, nativeFallbackReason: 'forced-wasm' }, 'Wasm runtime backend');
    same(provenance.nativeArtifact, null, 'Wasm worker native descriptor');
    same(provenance.loadedNativeArtifacts, [], 'Wasm worker native inventory');
    check(Array.isArray(provenance.loadedWasmArtifacts) && provenance.loadedWasmArtifacts.length === 2, 'selected Wasm module and binary artifacts must be recorded');
    for (const [index, artifact] of provenance.loadedWasmArtifacts.entries()) {
      descriptor(artifact, { root: provenance.packageRoot, paths, maximum: index === 0 ? WASM_MAX_JAVASCRIPT_BYTES : WASM_MAX_BINARY_BYTES, relative: true, label: 'selected Wasm artifact' });
      same(artifact.relativePath, selectedPaths[index], 'selected Wasm module/binary path order');
    }
  }
  const execution = run.execution;
  fields(execution, ['pid', 'startedAt', 'completedAt', 'status', 'signal'], 'worker execution');
  check(integer(execution.pid) && execution.status === 0 && execution.signal === null, 'worker execution must describe a successful owned process');
  const start = stamp(execution.startedAt, 'worker execution start');
  const end = stamp(execution.completedAt, 'worker execution completion');
  check(end > start, 'worker execution interval must be positive');
  const generated = stamp(run.timestamp, 'worker timestamp');
  check(generated >= start && generated <= end, 'worker timestamp lies outside its execution');
  fields(run.results, selection.selectedCaseIds, 'worker case inventory');
  same(Object.keys(run.results), selection.selectedCaseIds, 'worker case execution order');
  let elapsedTotal = 0;
  for (const name of selection.selectedCaseIds) {
    const result = run.results[name];
    fields(result, ['size', 'opsPerSec', 'meanMs', 'iterations'], `${name} worker result`);
    const expected = WASM_BENCHMARK_CASES.find((entry) => entry.name === name);
    check(result.size === expected.size && positive(result.opsPerSec) && positive(result.meanMs) && integer(result.iterations), `${name} worker timing is invalid`);
    check(close(result.opsPerSec, 1000 / result.meanMs), `${name} throughput/latency must be reciprocal`);
    const elapsed = result.iterations * result.meanMs;
    const minimum = selection.targetMilliseconds ?? expected.minTimeMs;
    check(positive(elapsed) && elapsed + Math.max(1e-9, minimum * 1e-12) >= minimum, `${name} timed window is shorter than its declared policy`);
    elapsedTotal += elapsed;
  }
  check(Number.isFinite(elapsedTotal) && elapsedTotal <= end - start + 1, 'timed windows exceed the worker execution interval');
  return { paths, root: provenance.packageRoot, start, end };
}

/** A parent may reject a malformed completed worker before starting another one. */
export function validateWasmWorkerEvidence(run, { selection = run?.selection, tier = run?.requestedTier } = {}) {
  return errorsOf(() => worker(run, { selection, tier }));
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : sorted[middle - 1] / 2 + sorted[middle] / 2;
};
const mad = (values) => { const mid = median(values); return median(values.map((value) => Math.abs(value - mid))) / mid * 100; };

function isolation(raw, selection, paths) {
  const flavor = selection.wasmFlavor;
  if (flavor === undefined) {
    check(!Object.hasOwn(raw, 'flavorIsolation'), 'automatic flavor evidence must not contain isolation');
    return raw.packageRoot;
  }
  const value = raw.flavorIsolation;
  fields(value, ['schemaVersion', 'mode', 'requestedFlavor', 'sourcePackageRoot', 'packageRoot', 'copiedArtifacts'], 'flavor isolation');
  check(value.schemaVersion === 1 && value.mode === 'disposable-package-flavor-isolation' && value.requestedFlavor === flavor, 'flavor isolation contract mismatch');
  same(value.packageRoot, raw.packageRoot, 'isolated worker package root');
  absolute(value.sourcePackageRoot, paths, 'flavor source package root');
  const key = (path) => paths === win32 ? path.toLowerCase() : path;
  check(key(value.sourcePackageRoot) !== key(value.packageRoot), 'explicit flavor must use a separate isolated package');
  check(Array.isArray(value.copiedArtifacts) && value.copiedArtifacts.length > 0, 'copied artifact inventory is required');
  const copied = new Map();
  const selectedFiles = wasmFlavorFiles(flavor);
  const selectedBase = selectedFiles[0].slice(0, -3);
  const allowedWasm = new Set([...selectedFiles, 'wasm-dist/package.json', `${selectedBase}.d.ts`, `${selectedBase}_bg.wasm.d.ts`]);
  for (const artifact of value.copiedArtifacts) {
    fields(artifact, ['relativePath', 'sha256', 'sizeBytes'], 'copied artifact');
    portable(artifact.relativePath, 'copied artifact path');
    check(SHA256.test(artifact.sha256) && Number.isSafeInteger(artifact.sizeBytes) && artifact.sizeBytes >= 0
      && artifact.sizeBytes <= WASM_MAX_NATIVE_ARTIFACT_BYTES, 'copied artifact bytes are invalid');
    check(!copied.has(artifact.relativePath.toLowerCase()), 'copied artifact inventory contains aliased paths');
    copied.set(artifact.relativePath.toLowerCase(), artifact);
    if (artifact.relativePath.startsWith('wasm-dist/')) check(allowedWasm.has(artifact.relativePath), 'isolated copy contains an unselected Wasm flavor');
  }
  same(value.copiedArtifacts.map((artifact) => artifact.relativePath), value.copiedArtifacts.map((artifact) => artifact.relativePath).sort((a, b) => a.localeCompare(b)), 'copied artifact inventory order');
  check(copied.has('package.json') && copied.has('index.js'), 'isolated copy requires package metadata and root entry');
  const expected = [
    { relativePath: paths.basename(raw.nativeArtifact.path), sha256: raw.nativeArtifact.sha256, sizeBytes: raw.nativeArtifact.sizeBytes },
    ...raw.loadedJavaScriptArtifacts.map((artifact) => ({ relativePath: `dist/${artifact.relativePath}`, sha256: artifact.sha256, sizeBytes: artifact.sizeBytes })),
    ...raw.wasmArtifacts.map(({ path, ...artifact }) => artifact),
  ];
  for (const artifact of expected) same(copied.get(artifact.relativePath.toLowerCase()), artifact, 'isolated copied artifact descriptor');
  return value.sourcePackageRoot;
}

/** Current diagnostic schema permits honest unknown provenance and explicit/subset timing. */
export function validateWasmEvidenceReport(report) {
  return errorsOf(() => {
    check(record(report) && report.schemaVersion === WASM_REPORT_SCHEMA && report.suite === 'ndarx-native-wasm-slowdown', 'Wasm report schema or suite is invalid');
    const selection = validateSelection(report.selection);
    validatePolicy(report.policy);
    const hostErrors = validateWasmHostEnvironment(projectHost(report.environment));
    check(hostErrors.length === 0, hostErrors.join('; '));
    const parent = report.environment;
    check(parent.suite === report.suite && parent.tier === 'native-versus-wasm diagnostic', 'parent environment suite/tier mismatch');
    same(parent.threadEnvironment, report.policy.threadEnvironment, 'parent thread environment');
    same(parent.policy, { ...report.policy, sampleOrder: 'alternating native->wasm and wasm->native worker pairs',
      statistic: 'median with median absolute deviation percentage' }, 'parent measurement policy');
    check(Array.isArray(report.samples) && report.samples.length === report.policy.samples, 'raw sample count must match policy');
    const raw = report.artifactProvenance;
    check(record(raw) && ['checkout', 'package-root', 'retained-package'].includes(raw.packageMode), 'parent package mode is invalid');
    const receiptIds = new Set();
    let previousEnd = -Infinity;
    for (const [index, sample] of report.samples.entries()) {
      const order = index % 2 === 0 ? ['native', 'wasm'] : ['wasm', 'native'];
      fields(sample, ['sample', 'order', 'native', 'wasm'], 'raw sample');
      check(sample.sample === index + 1 && sample.order === order.join('->'), 'sample order must contain two pairs in each counterbalanced direction per four samples and alternate canonically');
      check(typeof sample.native?.artifactProvenance?.packageRoot === 'string' && sample.native.artifactProvenance.packageRoot.length > 0
        && sample.native.artifactProvenance.packageRoot === sample.wasm?.artifactProvenance?.packageRoot,
        'tiers must load one installed package root');
      for (const tier of order) {
        const run = sample[tier];
        const inspected = worker(run, { selection, tier });
        check(inspected.start >= previousEnd, 'worker execution intervals overlap or violate raw pair order');
        previousEnd = inspected.end;
        const receipt = `${run.execution.pid}/${run.execution.startedAt}/${run.execution.completedAt}`;
        check(!receiptIds.has(receipt), 'worker execution receipt is reused'); receiptIds.add(receipt);
        same(run.environment.threadEnvironment, report.policy.threadEnvironment, 'worker/parent thread environment');
        const differences = WASM_HOST_FIELDS.filter((key) => !isDeepStrictEqual(run.environment[key], parent[key]));
        check(differences.length === 0,
          `worker/parent host conditions mismatch (sample ${sample.sample}, ${tier}): ${differences.join(', ')}`);
        same(run.runtime, report.samples[0][tier].runtime, `${tier} runtime across samples`);
        const provenance = run.artifactProvenance;
        same(provenance.packageMode, raw.packageMode === 'checkout' && !Object.hasOwn(selection, 'wasmFlavor')
          ? 'checkout' : 'package-root', 'honest worker package mode');
        same(provenance.packageRoot, raw.packageRoot, 'parent/worker package root');
        same(provenance.packageIdentity, raw.packageIdentity, 'parent/worker package identity');
        for (const name of ['javascriptBuildIdentity', 'javascriptIdentityReason', 'loadedJavaScriptArtifacts', 'loadedJavaScriptClosure']) {
          same(provenance[name], raw[name], `parent/worker ${name}`);
        }
        same(provenance.bindingBuildIdentity, tier === 'native' ? raw.nativeBuildIdentity : raw.wasmBuildIdentity, 'parent/worker binding identity');
        same(tier === 'native' ? provenance.nativeArtifact : provenance.loadedWasmArtifacts,
          tier === 'native' ? raw.nativeArtifact : raw.wasmArtifacts, `${tier} artifact descriptors across samples`);
      }
    }
    check(stamp(report.generatedAt, 'report generatedAt') >= previousEnd, 'report timestamp predates the final worker');
    same(report.runtime, { native: report.samples[0].native.runtime, wasm: report.samples[0].wasm.runtime }, 'parent runtime mirrors');
    same(report.runtime.native.runtime, report.runtime.wasm.runtime, 'native/Wasm shared Node runtime and ABI');
    same(report.runtime.native.platform.target, report.runtime.wasm.platform.target, 'native/Wasm shared platform target');
    check(record(report.source) && validRevision(report.source.gitRevision) && typeof report.source.worktreeDirty === 'boolean', 'report source identity is invalid');
    check(validRevision(raw.nativeBuildIdentity) && validRevision(raw.wasmBuildIdentity), 'parent binding identity is invalid');
    same(raw.nativeBuildIdentity, raw.wasmBuildIdentity, 'native/Wasm binding identity');
    same(raw.bindingIdentityMatches, isFullGitSha(raw.nativeBuildIdentity) && raw.nativeBuildIdentity === raw.wasmBuildIdentity, 'binding identity match declaration');
    const paths = parent.platform === 'win32' ? win32 : posix;
    const sourceRoot = isolation(raw, selection, paths);
    const release = raw.releaseProvenance;
    if (release !== null) {
      fields(release, ['path', 'sha256', 'manifestSha256', 'archives'], 'release provenance');
      same(release.path, paths.join(sourceRoot, 'benchmark-release-provenance.json'), 'release provenance source path');
      check(SHA256.test(release.sha256) && SHA256.test(release.manifestSha256), 'release provenance digests are invalid');
      check(Array.isArray(release.archives) && release.archives.length === 2, 'release provenance must bind root and native platform archives');
      const target = report.runtime.native.platform.target;
      const names = ['ndarx', platformPackageName('ndarx', target)];
      same(release.archives.map((entry) => entry.name).sort(), names.sort(), 'retained archive names');
      const archivePaths = new Set();
      for (const archive of release.archives) {
        fields(archive, ['name', 'file', 'sha256'], 'release archive'); portable(archive.file, 'release archive file');
        check(SHA256.test(archive.sha256) && !archivePaths.has(archive.file.toLowerCase()), 'release archive descriptor is invalid');
        archivePaths.add(archive.file.toLowerCase());
      }
    }
    check((raw.packageMode === 'retained-package') === (release !== null), 'release provenance and parent package mode disagree');
    const javascriptIdentity = { established: raw.javascriptIdentityReason === null && isFullGitSha(raw.javascriptBuildIdentity),
      reason: raw.javascriptIdentityReason, closureKind: 'stable', sidecar: { sourceRevision: raw.javascriptBuildIdentity } };
    const assessment = assessArtifactClaimProvenance({ packageMode: raw.packageMode, sourceRevision: report.source.gitRevision,
      worktreeDirty: report.source.worktreeDirty, releaseProvenance: release, nativeBuildIdentity: raw.nativeBuildIdentity,
      wasmBuildIdentity: raw.wasmBuildIdentity, javascriptIdentity,
      bindingMatchesJavaScript: isFullGitSha(raw.javascriptBuildIdentity) && raw.nativeBuildIdentity === raw.javascriptBuildIdentity && raw.wasmBuildIdentity === raw.javascriptBuildIdentity });
    same(raw.sourceArtifactMatch, assessment.sourceArtifactMatch, 'derived source/artifact match');
    same(raw.sourceArtifactMatchComponents, assessment.sourceArtifactMatchComponents, 'derived source/artifact components');
    same(report.claimEligibility, { eligible: assessment.claimEligibility.eligible && selection.caseSet === 'full'
      && selection.timingMode === 'default' && !Object.hasOwn(selection, 'wasmFlavor'), reasons: [
      ...assessment.claimEligibility.reasons, ...(selection.caseSet !== 'full' ? ['subset-case-selection'] : []),
      ...(selection.timingMode !== 'default' ? ['custom-timing-policy'] : []),
      ...(Object.hasOwn(selection, 'wasmFlavor') ? ['explicit-wasm-flavor-selection'] : []),
    ] }, 'derived diagnostic claim eligibility');
    same(report.artifacts, [raw.nativeArtifact, raw.loadedJavaScriptArtifacts.find((artifact) => artifact.relativePath === 'index.js'), ...raw.wasmArtifacts]
      .map((artifact) => ({ ...artifact, status: 'present' })), 'top-level physical artifact mirrors');
    const names = [...selection.selectedCaseIds].sort();
    check(Array.isArray(report.rows) && isDeepStrictEqual(report.rows.map((row) => row?.name), names), 'rows must exactly match the declared worker case inventory');
    for (const row of report.rows) {
      fields(row, ['name', 'size', 'native', 'wasm', 'wasmSlowdown', 'wasmSlowdownMadPercent'], 'summary row');
      same(row.size, WASM_BENCHMARK_CASES.find((entry) => entry.name === row.name).size, 'summary row size');
      for (const tier of ['native', 'wasm']) {
        const ops = report.samples.map((sample) => sample[tier].results[row.name].opsPerSec);
        const means = report.samples.map((sample) => sample[tier].results[row.name].meanMs);
        fields(row[tier], ['opsPerSec', 'meanMs', 'madPercent'], 'summary statistics');
        check(positive(row[tier].opsPerSec) && positive(row[tier].meanMs)
          && Number.isFinite(row[tier].madPercent) && row[tier].madPercent >= 0, 'summary timing and MAD must remain in their numeric domain');
        for (const [key, expected] of [['opsPerSec', median(ops)], ['meanMs', median(means)], ['madPercent', mad(ops)]])
          check(close(row[tier][key], expected), `${row.name} ${tier} ${key} does not match raw samples`);
      }
      const ratios = report.samples.map((sample) => sample.wasm.results[row.name].meanMs / sample.native.results[row.name].meanMs);
      check(positive(row.wasmSlowdown) && Number.isFinite(row.wasmSlowdownMadPercent) && row.wasmSlowdownMadPercent >= 0,
        'summary slowdown and MAD must remain in their numeric domain');
      check(ratios.every(positive) && close(row.wasmSlowdown, median(ratios)) && close(row.wasmSlowdownMadPercent, mad(ratios)), `${row.name} slowdown does not match raw samples`);
    }
  });
}

/** Alpha calls flavor:null; protected explicit scopes must name one exact flavor. */
export function validateRetainedWasmEvidenceReport(report, context, { flavor = null } = {}) {
  const errors = validateWasmEvidenceReport(report);
  errors.push(...errorsOf(() => {
    const expectedSelection = wasmSelection({ wasmFlavor: flavor });
    check(isDeepStrictEqual(report?.selection, expectedSelection), 'selection must include every case with the default timing policy and expected flavor');
    check(report.policy?.samples === 4 && report.policy.threadMode === '1' && report.policy.threadPolicy === 'fixed:1', 'policy must be four counterbalanced fixed-one-thread pairs');
    check(fixedThreadEnvironment(report.policy.threadEnvironment), 'fixed numeric thread environment must be recorded');
    for (const [index, sample] of (report.samples ?? []).entries()) for (const tier of ['native', 'wasm']) check(
      isDeepStrictEqual(sample?.[tier]?.selection, expectedSelection), `sample ${index + 1} ${tier} must use the full default selection`);
    check(isFullGitSha(context?.sourceRevision) && report.source?.gitRevision === context.sourceRevision && report.source.worktreeDirty === false,
      'source identity is not the candidate revision');
    const raw = report.artifactProvenance;
    check(raw?.packageMode === 'retained-package' && raw.sourceArtifactMatch === 'established', 'retained artifact provenance must be established');
    same(raw.packageIdentity, context.packageIdentity, 'candidate package identity');
    same(raw.releaseProvenance?.manifestSha256, context.manifestSha256, 'candidate release manifest');
    for (const key of ['nativeBuildIdentity', 'wasmBuildIdentity', 'javascriptBuildIdentity']) same(raw[key], context.sourceRevision, 'binding/JavaScript build identity');
    same(raw.loadedJavaScriptClosure, context.buildIdentity?.javascriptClosures?.stable, 'stable closure against retained candidate identity');
    check(raw.javascriptIdentityReason === null, 'retained JavaScript identity must be established');
    same(report.claimEligibility, { eligible: flavor === null, reasons: flavor === null ? [] : ['explicit-wasm-flavor-selection'] }, 'retained scope claim eligibility');
  }));
  return errors;
}

const fixedThreadEnvironment = (environment) => record(environment)
  && isDeepStrictEqual(Object.keys(environment).sort(), [...BENCHMARK_THREAD_ENV_KEYS].sort())
  && Object.values(environment).every((value) => value === '1');
