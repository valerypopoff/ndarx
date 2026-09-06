/** Pure composition of the required native timing and memory evidence gates. */
import {
  PROTECTED_BASELINE_SCOPE, evaluateProtectedEvidence, verifyProtectedEvidenceBytes,
} from './protected-baseline-schema.mjs';
import {
  PROTECTED_MEMORY_SCOPE, evaluateProtectedMemoryEvidence, verifyProtectedMemoryEvidenceBytes,
} from './protected-memory-schema.mjs';
import { fields, requireValue, same } from './protected-evidence-common.mjs';

export const PROTECTED_REQUIRED_NATIVE_SCOPE = 'ndarx-protected-required-native-scopes-v1';
export const REQUIRED_PROTECTED_NATIVE_SCOPES = Object.freeze([PROTECTED_BASELINE_SCOPE, PROTECTED_MEMORY_SCOPE]);

const evaluators = new Map([
  [PROTECTED_BASELINE_SCOPE, evaluateProtectedEvidence],
  [PROTECTED_MEMORY_SCOPE, evaluateProtectedMemoryEvidence],
]);
const BUILD_FIELDS = ['sourceRevision', 'packageIdentity', 'releaseManifestSha256', 'nativeArtifactSha256', 'archives'];
const ENVIRONMENT_FIELDS = ['platform', 'arch', 'os', 'cpuModel', 'logicalCpuCount', 'totalMemoryBytes',
  'node', 'v8', 'napi', 'rustc', 'rustHost', 'rustFlags', 'targetFeatures'];

/**
 * Check prospective shared native execution conditions after owning scope byte
 * verification. This does not compare build/review identities or observations,
 * so separately reviewed baseline builds may use it without invented candidates.
 */
export function validateRequiredNativeConditions(comparison, memory) {
  same(comparison.host.procedure, memory.host.procedure, 'required candidate host procedure');
  for (const key of ENVIRONMENT_FIELDS) same(comparison.host.environment[key], memory.host.environment[key],
    `required candidate host environment ${key}`);
  same(comparison.host.environment.ndarxTier, memory.host.environment.tier, 'required candidate native tier');
  for (const key of ['threadMode', 'threadEnvironment']) same(comparison.policy.measurement[key], memory.policy.measurement[key],
    `required candidate ${key}`);
}

function bindCandidateScopes(comparison, memory) {
  // Each verifier has already bound every report to its envelope and reviewed
  // host/policy. Stable memory and stable+experimental comparison closures are
  // intentionally different; their shared retained archives bind the package.
  for (const key of BUILD_FIELDS) same(comparison.envelope.build[key], memory.envelope.build[key], `required candidate ${key}`);
  validateRequiredNativeConditions(comparison, memory);
  const memoryArtifacts = memory.reports[0].artifactProvenance;
  const relativeKey = comparison.host.environment.platform === 'win32' ? (value) => value.toLowerCase() : (value) => value;
  const sharedFiles = new Map(memoryArtifacts.loadedJavaScriptArtifacts.map((artifact) => [relativeKey(artifact.relativePath), artifact]));
  for (const report of comparison.reports) {
    same(report.source.nativeArtifact.sizeBytes, memoryArtifacts.nativeArtifact.sizeBytes, 'required candidate native artifact size');
    const seen = new Set();
    for (const artifact of report.source.loadedJavaScriptArtifacts) {
      const key = relativeKey(artifact.relativePath);
      requireValue(!seen.has(key), 'required candidate comparison JavaScript paths alias on this platform');
      seen.add(key);
      const other = sharedFiles.get(key);
      if (other) for (const field of ['sha256', 'sizeBytes']) same(artifact[field], other[field],
        `required candidate shared JavaScript ${key} ${field}`);
    }
  }
}

function bindObservations(byScope) {
  const baselineIds = new Set();
  for (const role of ['baseline', 'candidate']) {
    const seen = new Set();
    const observations = REQUIRED_PROTECTED_NATIVE_SCOPES.flatMap((scope) => byScope.get(scope)[role].envelope.observations);
    for (const observation of observations) {
      const id = observation.id.toLowerCase();
      requireValue(!seen.has(id), `required ${role} scopes must use distinct observation UUIDs`);
      seen.add(id);
      if (role === 'baseline') baselineIds.add(id);
      else requireValue(!baselineIds.has(id), 'required candidate observation UUID must not reuse any baseline scope observation');
    }
    observations.sort((left, right) => Date.parse(left.startedAt) - Date.parse(right.startedAt));
    for (let index = 1; index < observations.length; index += 1) requireValue(
      Date.parse(observations[index].startedAt) > Date.parse(observations[index - 1].completedAt),
      `required ${role} scopes must use non-overlapping observation intervals`);
  }
}

/**
 * Entries must contain exactly one {scope, baseline, candidate} per required
 * scope. Both sides supply {envelope, files: Map<relativeFile, Uint8Array>}.
 * Saved verdicts are not inputs. Original bytes are reverified and each scope
 * is reevaluated; filesystem containment and execution authority are caller-owned.
 */
export function evaluateProtectedRequiredScopes(entries) {
  const verdict = { schemaVersion: 1, scope: PROTECTED_REQUIRED_NATIVE_SCOPE,
    requiredScopes: [...REQUIRED_PROTECTED_NATIVE_SCOPES], status: 'invalid', exitCode: 2,
    acceptanceEstablished: false, reasons: [], scopes: [],
    limitations: ['Passing both native scopes does not establish release acceptance or satisfy other required backend gates.',
      'Shared host, compiler and process conditions are verified declarations, not authenticated execution or host identity.',
      'Distinct observation UUIDs and non-overlapping intervals are declarations, not authenticated process receipts.',
      'Native memory uses the stable JavaScript closure; comparison also loads experimental exports.',
      'Each scope retains its separately reviewed baseline; baseline source revisions need not match across scopes.'] };
  try {
    requireValue(Array.isArray(entries), 'required scope entries must be an array');
    requireValue(entries.length === REQUIRED_PROTECTED_NATIVE_SCOPES.length, 'exactly both required native scopes must be supplied');
    const byScope = new Map();
    for (const entry of entries) {
      fields(entry, ['scope', 'baseline', 'candidate'], 'required scope entry');
      requireValue(evaluators.has(entry.scope), `unknown required scope: ${String(entry.scope)}`);
      requireValue(!byScope.has(entry.scope), `duplicate required scope: ${entry.scope}`);
      byScope.set(entry.scope, entry);
    }
    for (const scope of REQUIRED_PROTECTED_NATIVE_SCOPES) {
      requireValue(byScope.has(scope), `missing required scope: ${scope}`);
      const { baseline, candidate } = byScope.get(scope);
      const result = evaluators.get(scope)(baseline, candidate);
      verdict.scopes.push(result);
      verdict.reasons.push(...result.reasons.map((reason) => `${scope}: ${reason}`));
    }
    // Invalid evidence already dominates. Cross-binding only uses candidates
    // whose owning evaluator has verified both their structure and raw bytes.
    if (verdict.scopes.some((result) => result.exitCode === 2)) return verdict;
    bindObservations(byScope);
    const comparison = byScope.get(PROTECTED_BASELINE_SCOPE).candidate;
    const memory = byScope.get(PROTECTED_MEMORY_SCOPE).candidate;
    bindCandidateScopes(verifyProtectedEvidenceBytes(comparison.envelope, comparison.files),
      verifyProtectedMemoryEvidenceBytes(memory.envelope, memory.files));
    verdict.exitCode = verdict.scopes.some((result) => result.exitCode === 1) ? 1 : 0;
    verdict.status = verdict.exitCode === 1 ? 'regression' : 'pass';
  } catch (error) { verdict.reasons.push(error.message); }
  return verdict;
}
