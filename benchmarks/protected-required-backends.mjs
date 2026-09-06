/** Original-byte composition for an explicitly declared native + Wasm backend policy. */
import { createHash } from 'node:crypto';
import { posix, win32 } from 'node:path';
import { PLATFORM_PACKAGES, nativeBinaryName, platformPackageName } from '../scripts/package-contract.mjs';
import { fields, requireValue, same } from './protected-evidence-common.mjs';
import { PROTECTED_BASELINE_SCOPE, verifyProtectedEvidenceBytes } from './protected-baseline-schema.mjs';
import { PROTECTED_MEMORY_SCOPE, verifyProtectedMemoryEvidenceBytes } from './protected-memory-schema.mjs';
import { PROTECTED_WASM_SCOPE, evaluateProtectedWasmEvidence, verifyProtectedWasmEvidenceBytes } from './protected-wasm-schema.mjs';
import { WASM_HOST_FIELDS } from './wasm-schema.mjs';
import { REQUIRED_PROTECTED_NATIVE_SCOPES, evaluateProtectedRequiredScopes,
  validateRequiredNativeConditions } from './protected-required-scopes.mjs';

export const PROTECTED_REQUIRED_BACKENDS_SCOPE = 'ndarx-protected-required-backends-v1';
export const PROTECTED_REQUIRED_BACKENDS_POLICY = 'native-and-explicit-wasm-v1';
export const PROTECTED_BACKEND_FLAVORS = Object.freeze(['scalar', 'simd', 'relaxed-simd']);
export const MAX_REQUIRED_BACKEND_POLICY_BYTES = 1024 * 1024;
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const BUILD_FIELDS = ['sourceRevision', 'packageIdentity', 'releaseManifestSha256', 'nativeArtifactSha256', 'archives'];
const portableArtifact = ({ relativePath, sha256, sizeBytes }) => ({ relativePath, sha256, sizeBytes });

/** The expected digest is supplied by the caller, not read from a saved verdict. */
export function readProtectedRequiredBackendPolicy(bytes, expectedSha256) {
  requireValue(bytes instanceof Uint8Array && bytes.byteLength > 0
    && bytes.byteLength <= MAX_REQUIRED_BACKEND_POLICY_BYTES, 'original bounded required-backend policy bytes are required');
  requireValue(typeof expectedSha256 === 'string' && /^[a-f0-9]{64}$/.test(expectedSha256), 'required-backend policy digest must be lowercase SHA-256');
  same(digest(bytes), expectedSha256, 'required-backend policy digest');
  let policy;
  try { policy = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)); }
  catch { throw new Error('required-backend policy must contain valid UTF-8 JSON'); }
  fields(policy, ['schemaVersion', 'id', 'scope', 'requiredNativeScopes', 'requiredWasmFlavors'], 'required-backend policy');
  requireValue(policy.schemaVersion === 1 && policy.id === PROTECTED_REQUIRED_BACKENDS_POLICY
    && policy.scope === PROTECTED_REQUIRED_BACKENDS_SCOPE, 'unsupported required-backend policy identity');
  same(policy.requiredNativeScopes, [...REQUIRED_PROTECTED_NATIVE_SCOPES], 'required native scope inventory');
  requireValue(Array.isArray(policy.requiredWasmFlavors) && policy.requiredWasmFlavors.length > 0,
    'required Wasm flavors must be an explicit nonempty list');
  same(policy.requiredWasmFlavors, PROTECTED_BACKEND_FLAVORS.filter((flavor) => policy.requiredWasmFlavors.includes(flavor)),
    'required Wasm flavors must be supported, unique and in canonical scalar/simd/relaxed-simd order');
  return policy;
}

function validateRecordedComparisonConditions(comparison, memory, engine) {
  // The older comparison contract may omit engine metadata. Bind fields that
  // actually exist; do not manufacture a Node ABI for memory or legacy inputs.
  for (const report of comparison.reports) {
    if (Object.hasOwn(report.environment, 'compilerMetadata')) same(report.environment.compilerMetadata,
      memory.host.environment.compilerMetadata, 'required backend recorded comparison compiler metadata');
    const observed = report.source.runtimeIdentity?.runtime;
    if (observed !== undefined) {
      requireValue(observed !== null && typeof observed === 'object' && !Array.isArray(observed), 'recorded comparison engine must be an object');
      for (const key of ['engine', 'node', 'v8', 'napi', 'modules']) if (Object.hasOwn(observed, key)) {
        same(observed[key], engine[key], `required backend candidate comparison engine ${key}`);
      }
    }
  }
}

/**
 * Prospective shared candidate execution conditions from already scope-verified
 * evidence. May also preflight independently reviewed baselines; build/artifact,
 * review, flavor-inventory and observation-identity checks remain caller-owned.
 */
export function validateRequiredBackendConditions({ comparison, memory, flavors }) {
  requireValue(Array.isArray(flavors) && flavors.length > 0, 'verified required Wasm flavors are required for condition checks');
  validateRequiredNativeConditions(comparison, memory);
  const engine = flavors[0].nodeRuntime;
  for (const flavor of flavors) {
    same(flavor.host.procedure, memory.host.procedure, 'required backend candidate host procedure');
    for (const key of WASM_HOST_FIELDS) same(flavor.host.environment[key], memory.host.environment[key],
      `required backend candidate host environment ${key}`);
    for (const key of ['threadMode', 'threadEnvironment']) same(flavor.policy.measurement[key], memory.policy.measurement[key],
      `required backend candidate ${key}`);
    // The owning Wasm verifier already binds every worker/report on this side.
    same(flavor.nodeRuntime, engine, 'required backend candidate Node engine/ABI');
  }
  validateRecordedComparisonConditions(comparison, memory, engine);
}

function bindCandidate(comparisons, memory, flavors) {
  validateRequiredBackendConditions({ comparison: comparisons[1], memory, flavors });
  // Preserve checks for optional engine/compiler declarations on the older
  // comparison baseline as well as on the candidate.
  validateRecordedComparisonConditions(comparisons[0], memory, flavors[0].nodeRuntime);
  const memoryArtifacts = memory.reports[0].artifactProvenance;
  const stable = memoryArtifacts.loadedJavaScriptArtifacts.map(portableArtifact);
  const wasmArtifacts = new Map();
  for (const flavor of flavors) {
    for (const key of BUILD_FIELDS) same(flavor.envelope.build[key], memory.envelope.build[key], `required backend candidate ${key}`);
    same(flavor.envelope.build.javascriptClosureSha256, memory.envelope.build.javascriptClosureSha256,
      'required backend candidate stable closure');
    for (const report of flavor.reports) {
      const provenance = report.artifactProvenance;
      same(provenance.nativeArtifact.sizeBytes, memoryArtifacts.nativeArtifact.sizeBytes, 'required backend candidate native artifact size');
      same(provenance.loadedJavaScriptArtifacts.map(portableArtifact), stable, 'required backend candidate stable JavaScript descriptors');
      for (const artifact of provenance.wasmArtifacts) {
        const descriptor = portableArtifact(artifact);
        const previous = wasmArtifacts.get(descriptor.relativePath);
        if (previous) same(descriptor, previous, 'required backend candidate shared Wasm bytes');
        wasmArtifacts.set(descriptor.relativePath, descriptor);
      }
    }
  }
}

function comparisonConsumer(report) {
  const source = report.source;
  const paths = report.environment.platform === 'win32' ? win32 : posix;
  const absolute = (value) => typeof value === 'string' && !value.includes('\0')
    && paths.isAbsolute(value) && paths.normalize(value) === value;
  requireValue(absolute(source.stableEntry), 'required backend comparison must record an absolute normalized stable entry without NUL');
  const root = paths.dirname(paths.dirname(source.stableEntry));
  same(source.stableEntry, paths.join(root, 'dist', 'index.js'), 'required backend comparison stable entry path');
  same(source.experimentalEntry, paths.join(root, 'dist', 'experimental.js'), 'required backend comparison experimental entry path');
  same(source.loadedJavaScriptClosure.root, paths.join(root, 'dist'), 'required backend comparison closure root');
  same(source.releaseProvenance.path, paths.join(root, 'benchmark-release-provenance.json'), 'required backend comparison release path');
  const target = PLATFORM_PACKAGES.find((entry) => entry.os === report.environment.platform && entry.arch === report.environment.arch
    && source.releaseProvenance.archives.some((archive) => archive.name === platformPackageName('ndarx', entry.target)));
  requireValue(target, 'required backend comparison archive must bind its detected platform');
  same(source.nativeArtifact.path, paths.join(root, nativeBinaryName(target.target)), 'required backend comparison native path');
  if (source.runtimeIdentity.platform !== undefined) {
    same(source.runtimeIdentity.platform, { target: target.target, package: platformPackageName('ndarx', target.target),
      os: report.environment.platform, arch: report.environment.arch }, 'required backend comparison runtime platform');
  }
  for (const artifact of source.loadedJavaScriptArtifacts) {
    same(artifact.path, paths.join(root, 'dist', ...artifact.relativePath.split('/')), 'required backend comparison JavaScript path');
  }
  return root;
}

/**
 * Check one or more already scope-verified sides without inventing a candidate.
 * A side is { comparison, memory, flavors }; scope/flavor inventory and original
 * byte verification remain caller-owned. Both roles must be supplied together
 * for final composition so cross-role identities and intervals remain bound.
 */
export function validateRequiredBackendObservations(sides) {
  requireValue(Array.isArray(sides) && sides.length > 0, 'verified required backend sides are required for observation checks');
  const ids = new Set();
  const hashes = new Set();
  const observations = [];
  for (const side of sides) for (const scope of [side.comparison, side.memory, ...side.flavors]) {
    for (const observation of scope.envelope.observations) {
      const id = observation.id.toLowerCase();
      requireValue(!ids.has(id), 'required backends must use globally distinct observation UUIDs');
      requireValue(!hashes.has(observation.report.sha256), 'required backends must use distinct original reports');
      ids.add(id); hashes.add(observation.report.sha256); observations.push(observation);
    }
  }
  observations.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  for (let index = 1; index < observations.length; index += 1) requireValue(
    Date.parse(observations[index].startedAt) > Date.parse(observations[index - 1].completedAt),
    'required backend observation intervals must not overlap or touch');
  const roots = new Set();
  const addRoot = (root, platform) => {
    const key = platform === 'win32' ? root.toLowerCase() : root;
    requireValue(!roots.has(key), 'required backends must declare distinct installed consumers');
    roots.add(key);
  };
  const receipts = new Set();
  for (const { comparison, memory, flavors } of sides) {
    for (const report of comparison.reports) addRoot(comparisonConsumer(report), comparison.host.environment.platform);
    for (const report of memory.reports) addRoot(report.artifactProvenance.packageRoot, memory.host.environment.platform);
    for (const flavor of flavors) {
      for (const root of flavor.packageRoots) addRoot(root, flavor.host.environment.platform);
      for (const receipt of flavor.executionIdentities) {
        requireValue(!receipts.has(receipt), 'required backends must declare distinct worker executions');
        receipts.add(receipt);
      }
    }
  }
}

/** Entries are native {scope,baseline,candidate} or Wasm {scope,flavor,baseline,candidate}. */
export function evaluateProtectedRequiredBackends(input = {}) {
  const verdict = { schemaVersion: 1, scope: PROTECTED_REQUIRED_BACKENDS_SCOPE, status: 'invalid', exitCode: 2,
    acceptanceEstablished: false, reasons: [], scopes: [],
    limitations: ['A pass covers exactly the declared required flavors, not undeclared flavors or release acceptance.',
      'Policy digests, review declarations, byte identities and execution intervals are not authenticated host or archive authority.',
      'Scopes retain separately reviewed baselines and intentionally different comparison/stable closures.'] };
  try {
    const { policyBytes, policySha256, entries } = input;
    const policy = readProtectedRequiredBackendPolicy(policyBytes, policySha256);
    verdict.policy = { sha256: policySha256, sizeBytes: policyBytes.byteLength };
    verdict.requiredNativeScopes = [...policy.requiredNativeScopes];
    verdict.requiredWasmFlavors = [...policy.requiredWasmFlavors];
    requireValue(Array.isArray(entries) && entries.length === 2 + policy.requiredWasmFlavors.length,
      'exactly the required native scopes and declared Wasm flavors must be supplied');
    const native = [];
    const wasm = new Map();
    for (const entry of entries) {
      fields(entry, ['scope', ...(entry?.scope === PROTECTED_WASM_SCOPE ? ['flavor'] : []), 'baseline', 'candidate'], 'required backend entry');
      if (REQUIRED_PROTECTED_NATIVE_SCOPES.includes(entry.scope)) native.push(entry);
      else {
        requireValue(entry.scope === PROTECTED_WASM_SCOPE && policy.requiredWasmFlavors.includes(entry.flavor), 'unsupported or undeclared required backend flavor/scope');
        requireValue(!wasm.has(entry.flavor), 'duplicate required backend flavor');
        same(entry.baseline?.envelope?.flavor, entry.flavor, 'required baseline flavor');
        same(entry.candidate?.envelope?.flavor, entry.flavor, 'required candidate flavor');
        wasm.set(entry.flavor, entry);
      }
    }
    requireValue(native.length === 2 && wasm.size === policy.requiredWasmFlavors.length, 'missing required backend evidence');
    const nativeVerdict = evaluateProtectedRequiredScopes(native);
    verdict.scopes.push(...nativeVerdict.scopes);
    verdict.reasons.push(...nativeVerdict.reasons);
    for (const flavor of policy.requiredWasmFlavors) {
      const entry = wasm.get(flavor);
      const result = evaluateProtectedWasmEvidence(entry.baseline, entry.candidate);
      verdict.scopes.push(result);
      verdict.reasons.push(...result.reasons.map((reason) => `${flavor}: ${reason}`));
    }
    if (nativeVerdict.exitCode === 2 || verdict.scopes.some((result) => result.exitCode === 2)) return verdict;
    const byScope = new Map(native.map((entry) => [entry.scope, entry]));
    const comparisonEntry = byScope.get(PROTECTED_BASELINE_SCOPE);
    const comparisons = ['baseline', 'candidate'].map((role) => verifyProtectedEvidenceBytes(comparisonEntry[role].envelope, comparisonEntry[role].files));
    const memoryEntry = byScope.get(PROTECTED_MEMORY_SCOPE);
    const memory = ['baseline', 'candidate'].map((role) => verifyProtectedMemoryEvidenceBytes(memoryEntry[role].envelope, memoryEntry[role].files));
    const flavors = policy.requiredWasmFlavors.map((flavor) => ['baseline', 'candidate'].map((role) => {
      const input = wasm.get(flavor)[role];
      return verifyProtectedWasmEvidenceBytes(input.envelope, input.files);
    }));
    validateRequiredBackendObservations([0, 1].map((index) => ({
      comparison: comparisons[index], memory: memory[index], flavors: flavors.map((pair) => pair[index]),
    })));
    bindCandidate(comparisons, memory[1], flavors.map((pair) => pair[1]));
    verdict.exitCode = verdict.scopes.some((result) => result.exitCode === 1) ? 1 : 0;
    verdict.status = verdict.exitCode === 1 ? 'regression' : 'pass';
  } catch (error) { verdict.reasons.push(error.message); }
  return verdict;
}
