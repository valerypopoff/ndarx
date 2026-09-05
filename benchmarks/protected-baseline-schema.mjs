/**
 * Portable, pure validation for the first protected-evidence scope.
 *
 * This scope covers full native comparison reports only. It cannot represent
 * Wasm or memory acceptance, and passing it does not establish trusted review,
 * physical host control, independent process execution, or archive authenticity.
 * The gate's I/O boundary must establish those facts before enforcing a verdict.
 * Original report bytes remain the evidence; no schema-2 conversion is supported.
 */
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  COMPARISON_REPORT_SCHEMA,
  summarizeComparisonRounds,
  validateComparisonEvidenceReport,
  validateComparisonManifest,
} from './comparison-schema.mjs';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';
import { isFullGitSha } from '../scripts/artifact-provenance.mjs';

export const PROTECTED_BASELINE_SCHEMA = 1;
export const PROTECTED_BASELINE_SCOPE = 'ndarx-protected-native-comparison-v1';
export const PROTECTED_BASELINE_POLICY = 'native-comparison-90pct-mad5-v1';
export const MAX_PROTECTED_REPORT_BYTES = 32 * 1024 * 1024;
export const MAX_PROTECTED_EVIDENCE_BYTES = 256 * 1024 * 1024;
const SUITE = 'ndarx-operation-aligned-comparison';
const DIGEST = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (message) => { throw new Error(`protected evidence: ${message}`); };
const requireValue = (condition, message) => { if (!condition) fail(message); };
const same = (left, right, label) => requireValue(isDeepStrictEqual(left, right), `${label} mismatch`);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fields = (value, keys, label) => {
  requireValue(record(value), `${label} must be an object`);
  same(Object.keys(value).sort(), [...keys].sort(), `${label} fields`);
};
const nonempty = (value, label) => requireValue(typeof value === 'string' && value.trim().length > 0
  && value !== 'unavailable', `${label} must be recorded`);
const timestamp = (value, label) => {
  const milliseconds = typeof value === 'string' ? Date.parse(value) : NaN;
  requireValue(Number.isFinite(milliseconds) && new Date(milliseconds).toISOString() === value,
    `${label} must be a canonical ISO timestamp`);
  return milliseconds;
};
const canonical = (value) => {
  if (Array.isArray(value)) return value.map(canonical);
  if (record(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  return value;
};

// Review binds the entire baseline inventory and identities, without a circular
// reference to its own file. Changing whitespace in a report changes its digest.
export function protectedEvidenceDigest(envelope) {
  const { baselineReview, role, ...subject } = envelope;
  return hash(JSON.stringify(canonical(subject)));
}

function reference(value, label, maxBytes = MAX_PROTECTED_REPORT_BYTES) {
  fields(value, ['file', 'sha256', 'sizeBytes'], label);
  requireValue(typeof value.file === 'string' && value.file.length <= 240
    && value.file.split('/').every((part) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(part)
      && !part.endsWith('.') && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)),
  `${label}.file must be a portable literal relative path`);
  requireValue(DIGEST.test(value.sha256), `${label}.sha256 must be a lowercase SHA-256 digest`);
  requireValue(Number.isSafeInteger(value.sizeBytes) && value.sizeBytes > 0 && value.sizeBytes <= maxBytes,
    `${label}.sizeBytes is out of bounds`);
}

/** Structural checks only; use verifyProtectedEvidenceBytes before evaluation. */
export function validateProtectedBaselineEnvelope(envelope) {
  try {
    fields(envelope, ['schemaVersion', 'scope', 'role', 'suite', 'flavor', 'caseManifest', 'policy',
      'hostProfile', 'baselineReview', 'build', 'observations'], 'envelope');
    requireValue(envelope.schemaVersion === PROTECTED_BASELINE_SCHEMA, 'unsupported envelope schemaVersion');
    requireValue(envelope.scope === PROTECTED_BASELINE_SCOPE && envelope.suite === SUITE
      && envelope.flavor === 'native', 'unsupported scope/suite/flavor; this schema covers native comparisons only');
    requireValue(['baseline', 'candidate'].includes(envelope.role), 'role must be baseline or candidate');
    for (const key of ['caseManifest', 'policy', 'hostProfile', 'baselineReview']) {
      reference(envelope[key], key, 1024 * 1024);
    }
    validateBuild(envelope.build);
    requireValue(Array.isArray(envelope.observations) && envelope.observations.length >= 3
      && envelope.observations.length <= 64, 'between three and 64 observations are required');
    const ids = new Set();
    const digests = new Set();
    const files = new Set();
    const refs = ['caseManifest', 'policy', 'hostProfile', 'baselineReview'].map((key) => envelope[key]);
    let previousEnd = -Infinity;
    for (const [index, observation] of envelope.observations.entries()) {
      const at = `observations[${index}]`;
      fields(observation, ['id', 'startedAt', 'completedAt', 'report'], at);
      requireValue(typeof observation.id === 'string' && UUID.test(observation.id), `${at}.id must be a UUID`);
      const id = observation.id.toLowerCase();
      requireValue(!ids.has(id), `${at}: duplicate observation identity`);
      ids.add(id);
      const start = timestamp(observation.startedAt, `${at}.startedAt`);
      const end = timestamp(observation.completedAt, `${at}.completedAt`);
      requireValue(end > start && start > previousEnd, `${at}: observations must be ordered, non-overlapping intervals`);
      previousEnd = end;
      reference(observation.report, `${at}.report`);
      requireValue(!digests.has(observation.report.sha256), `${at}: duplicate original report digest`);
      digests.add(observation.report.sha256);
      refs.push(observation.report);
    }
    let totalSize = 0;
    for (const ref of refs) {
      const file = ref.file.toLowerCase();
      requireValue(!files.has(file), `duplicate or case-colliding evidence path ${ref.file}`);
      files.add(file);
      totalSize += ref.sizeBytes;
    }
    requireValue(totalSize <= MAX_PROTECTED_EVIDENCE_BYTES, 'total evidence exceeds byte limit');
    return [];
  } catch (error) { return [error.message]; }
}

function validateBuild(build) {
  fields(build, ['sourceRevision', 'packageIdentity', 'releaseManifestSha256', 'nativeArtifactSha256',
    'javascriptClosureSha256', 'archives'], 'build');
  requireValue(isFullGitSha(build.sourceRevision), 'build.sourceRevision must be a full Git SHA');
  fields(build.packageIdentity, ['name', 'version'], 'build.packageIdentity');
  requireValue(build.packageIdentity.name === 'ndarx', 'build package must be ndarx');
  nonempty(build.packageIdentity.version, 'build package version');
  for (const key of ['releaseManifestSha256', 'nativeArtifactSha256', 'javascriptClosureSha256']) {
    requireValue(DIGEST.test(build[key]), `build.${key} must be a SHA-256 digest`);
  }
  requireValue(Array.isArray(build.archives) && build.archives.length === 2,
    'build must contain exactly the retained root and native-platform archive identities');
  const names = new Set();
  const paths = new Set();
  for (const archive of build.archives) {
    fields(archive, ['name', 'file', 'sha256'], 'build archive');
    nonempty(archive.name, 'archive.name');
    reference({ file: archive.file, sha256: archive.sha256, sizeBytes: 1 }, 'archive');
    requireValue(!names.has(archive.name) && !paths.has(archive.file.toLowerCase()), 'duplicate archive identity');
    names.add(archive.name);
    paths.add(archive.file.toLowerCase());
  }
  requireValue(names.has('ndarx') && [...names].some((name) => /^ndarx-(linux|darwin|win32)-/.test(name)),
    'build archives must identify ndarx and its native platform package');
}

/** Portable build identity; temporary installation paths are deliberately excluded. */
export function protectedComparisonBuild(report) {
  return {
    sourceRevision: report.source.gitRevision,
    packageIdentity: report.source.packageIdentity,
    releaseManifestSha256: report.source.releaseProvenance.manifestSha256,
    nativeArtifactSha256: report.source.nativeArtifact.sha256,
    javascriptClosureSha256: report.source.loadedJavaScriptClosure.sha256,
    archives: [...report.source.releaseProvenance.archives].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

const HOST_FIELDS = ['platform', 'arch', 'os', 'cpuModel', 'logicalCpuCount', 'totalMemoryBytes',
  'node', 'v8', 'napi', 'rustc', 'rustHost', 'rustFlags', 'targetFeatures', 'ndarxTier',
  'ndarxLinalgBackends', 'dependencies'];
const NUMPY_FIELDS = ['python', 'pythonImplementation', 'platform', 'machine', 'processor', 'numpy',
  'threadpoolctl', 'numpyConfig'];

/** Condition projection shared by record creators and verification; not an eligibility check. */
export function protectedComparisonConditions(report) {
  const environment = Object.fromEntries(HOST_FIELDS.map((key) => [key, report.environment[key]]));
  const numpy = Object.fromEntries(NUMPY_FIELDS.map((key) => [key, report.numpyEnvironment[key]]));
  numpy.threadPools = report.numpyEnvironment.threadPools.map(({ filepath, ...pool }) => pool);
  return {
    environment, numpy,
    measurement: {
      threadMode: report.environment.threadMode,
      threadPolicy: report.environment.threadPolicy,
      threadEnvironment: report.environment.threadEnvironment,
      methodology: report.methodology,
      numpyPolicy: report.numpyPolicy,
    },
  };
}

function validatePolicy(policy) {
  fields(policy, ['schemaVersion', 'id', 'scope', 'minimumObservations', 'maximumWithinRunMadPercent',
    'maximumAcrossRunMadPercent', 'throughputFloor', 'measurement'], 'policy');
  requireValue(policy.schemaVersion === 1 && policy.id === PROTECTED_BASELINE_POLICY
    && policy.scope === PROTECTED_BASELINE_SCOPE, 'unsupported policy identity');
  requireValue(policy.minimumObservations === 3 && policy.maximumWithinRunMadPercent === 5
    && policy.maximumAcrossRunMadPercent === 5 && policy.throughputFloor === 0.9,
  'policy must preserve three observations, 5% MAD limits and the fixed 90% throughput floor');
  const measurement = policy.measurement;
  fields(measurement, ['threadMode', 'threadPolicy', 'threadEnvironment', 'methodology', 'numpyPolicy'], 'policy.measurement');
  requireValue(['1', 'inherited'].includes(measurement.threadMode), 'policy thread mode must be 1 or inherited');
  fields(measurement.threadEnvironment, BENCHMARK_THREAD_ENV_KEYS, 'policy thread environment');
  for (const value of Object.values(measurement.threadEnvironment)) nonempty(value, 'thread environment value');
  const expectedPolicy = measurement.threadMode === '1' ? 'fixed:1'
    : `inherited:${BENCHMARK_THREAD_ENV_KEYS.map((key) => `${key}=${measurement.threadEnvironment[key]}`).join(';')}`;
  same(measurement.threadPolicy, expectedPolicy, 'policy thread policy');
  if (measurement.threadMode === '1') requireValue(Object.values(measurement.threadEnvironment).every((value) => value === '1'),
    'fixed-one-thread policy must pin every numeric thread variable');
  same(measurement.methodology?.timing, { targetMillisecondsPerRound: 150, rounds: 12, warmupCalls: 3 },
    'full canonical timing policy');
  requireValue(measurement.methodology?.lifecycle?.id === 'bounded-output-134217728-bytes-v2'
    && measurement.methodology.lifecycle.allocationIterationBudgetBytes === 134217728,
  'full canonical allocation/lifecycle policy required');
}

function validateHost(host) {
  fields(host, ['schemaVersion', 'id', 'reviewedBy', 'reviewedAt', 'procedure', 'environment', 'numpy'], 'host profile');
  requireValue(host.schemaVersion === 1, 'unsupported host profile schema');
  for (const key of ['id', 'reviewedBy']) nonempty(host[key], `host.${key}`);
  timestamp(host.reviewedAt, 'host.reviewedAt');
  fields(host.procedure, ['power', 'thermal', 'backgroundLoad', 'cpuAffinity'], 'host.procedure');
  Object.entries(host.procedure).forEach(([key, value]) => nonempty(value, `host.procedure.${key}`));
  fields(host.environment, HOST_FIELDS, 'host.environment');
  for (const key of HOST_FIELDS.filter((field) => !['logicalCpuCount', 'totalMemoryBytes', 'ndarxLinalgBackends', 'dependencies'].includes(field))) {
    nonempty(host.environment[key], `host.environment.${key}`);
  }
  for (const key of ['logicalCpuCount', 'totalMemoryBytes']) requireValue(Number.isSafeInteger(host.environment[key])
    && host.environment[key] > 0, `host.environment.${key} must be positive`);
  requireValue(host.environment.ndarxTier === 'native', 'host must record the native tier');
  fields(host.environment.dependencies, ['ndarray', 'ndarray-ops'], 'host dependencies');
  Object.values(host.environment.dependencies).forEach((value) => nonempty(value, 'dependency version'));
  fields(host.numpy, [...NUMPY_FIELDS, 'threadPools'], 'host.numpy');
  requireValue(Array.isArray(host.numpy.threadPools) && host.numpy.threadPools.length > 0, 'host must record observed NumPy pools');
}

function readJson(files, ref, label) {
  const bytes = files.get(ref.file);
  requireValue(bytes instanceof Uint8Array, `${label}: original bytes are required`);
  requireValue(bytes.byteLength === ref.sizeBytes, `${label}: byte size mismatch`);
  requireValue(hash(bytes) === ref.sha256, `${label}: digest mismatch`);
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { fail(`${label}: invalid UTF-8 JSON`); }
}

/**
 * Verify an envelope against an exact Map<relativeFile, Uint8Array> inventory.
 * No filesystem access occurs; callers must enforce regular-file/realpath rules.
 */
export function verifyProtectedEvidenceBytes(envelope, files) {
  const errors = validateProtectedBaselineEnvelope(envelope);
  requireValue(errors.length === 0, errors.join('; '));
  requireValue(files instanceof Map, 'files must be a Map of original bytes');
  const refs = [envelope.caseManifest, envelope.policy, envelope.hostProfile, envelope.baselineReview,
    ...envelope.observations.map((observation) => observation.report)];
  same([...files.keys()].sort(), refs.map((ref) => ref.file).sort(), 'complete evidence file inventory');
  const manifest = readJson(files, envelope.caseManifest, 'case manifest');
  requireValue(validateComparisonManifest(manifest).length === 0, 'invalid canonical comparison manifest');
  const policy = readJson(files, envelope.policy, 'policy');
  validatePolicy(policy);
  const host = readJson(files, envelope.hostProfile, 'host profile');
  validateHost(host);
  const review = readJson(files, envelope.baselineReview, 'baseline review');
  fields(review, ['schemaVersion', 'id', 'reviewer', 'reviewedAt', 'evidenceSha256'], 'baseline review');
  requireValue(review.schemaVersion === 1 && DIGEST.test(review.evidenceSha256), 'invalid baseline review schema/subject');
  nonempty(review.id, 'review.id');
  nonempty(review.reviewer, 'review.reviewer');
  const reviewTime = timestamp(review.reviewedAt, 'review.reviewedAt');
  if (envelope.role === 'baseline') {
    same(review.evidenceSha256, protectedEvidenceDigest(envelope), 'reviewed baseline evidence');
    requireValue(reviewTime >= timestamp(envelope.observations.at(-1).completedAt, 'last observation'),
      'baseline review predates its evidence');
  }
  const reports = envelope.observations.map((observation, index) => {
    const report = readJson(files, observation.report, `report ${index + 1}`);
    let reportErrors;
    try { reportErrors = validateComparisonEvidenceReport(report, { requireCurrentLifecycle: true }); }
    catch { fail(`report ${index + 1}: malformed comparison structure`); }
    requireValue(reportErrors.length === 0, `report ${index + 1}: ${reportErrors.join('; ')}`);
    requireValue(report.schemaVersion === COMPARISON_REPORT_SCHEMA && report.suite === SUITE,
      'only current comparison report schema/suite is accepted');
    requireValue(report.source.packageMode === 'retained-package' && report.source.sourceArtifactMatch === 'established'
      && report.source.worktreeDirty === false && report.claimEligibility.eligible === true,
    'full retained-package provenance is required');
    const selection = report.selection;
    requireValue(selection.manifestKind === 'canonical' && selection.caseSet === 'full'
      && selection.runMode === 'full' && selection.numpyIncluded === true, 'full canonical NumPy reports are required');
    same(selection.manifestSha256, envelope.caseManifest.sha256, 'case manifest digest');
    same(selection.selectedCaseIds, manifest.cases.map((entry) => entry.id), 'complete canonical case order');
    same(selection.manifestCaseCount, manifest.cases.length, 'manifest case count');
    for (const [caseIndex, contract] of manifest.cases.entries()) {
      for (const [key, value] of Object.entries(contract)) same(report.cases[caseIndex][key], value,
        `${contract.id} canonical ${key}`);
      for (const measurement of report.cases[caseIndex].measurements) {
        const expectedVersion = {
          ndarx: report.source.packageIdentity.version,
          NumPy: report.numpyEnvironment.numpy,
          Float64Array: `V8 ${report.environment.v8}`,
          'ndarray-ops': report.environment.dependencies?.['ndarray-ops'],
        }[measurement.library];
        nonempty(expectedVersion, `${measurement.library} runtime version`);
        same(measurement.libraryVersion, expectedVersion, `${contract.id}/${measurement.library} measured library version`);
      }
    }
    same(protectedComparisonBuild(report), envelope.build, 'single retained build identity');
    const conditions = protectedComparisonConditions(report);
    same(conditions.environment, host.environment, 'reviewed host/runtime environment');
    same(conditions.numpy, host.numpy, 'reviewed NumPy/backend environment');
    same(conditions.measurement, policy.measurement, 'measurement policy');
    same(report.numpyEnvironment.threadEnvironment, report.environment.threadEnvironment, 'Node/NumPy thread environment');
    const generated = timestamp(report.generatedAt, `report ${index + 1}.generatedAt`);
    const started = timestamp(observation.startedAt, 'observation.startedAt');
    requireValue(generated >= started && generated <= timestamp(observation.completedAt, 'observation.completedAt'),
      'report timestamp lies outside its observation');
    requireValue(timestamp(host.reviewedAt, 'host.reviewedAt') <= started, 'observation predates host profile review');
    if (envelope.role === 'candidate') requireValue(started >= reviewTime, 'candidate observation predates baseline review');
    return report;
  });
  return { envelope, policy, host, review, reports, evidenceSha256: protectedEvidenceDigest(envelope) };
}

function rowStatistics(reports, caseIndex, measurementIndex) {
  const within = reports.map((report) => summarizeComparisonRounds(report.cases[caseIndex].measurements[measurementIndex].statistics.roundHz));
  const across = summarizeComparisonRounds(within.map((statistics) => statistics.medianHz));
  return { medianHz: across.medianHz, medianNs: across.medianNs,
    withinRunMadPercent: within.map((statistics) => statistics.madPercent), acrossRunMadPercent: across.madPercent,
    observationMedianHz: within.map((statistics) => statistics.medianHz) };
}

function executionContracts(report) {
  return report.cases.map((entry) => ({
    id: entry.id, iterationCap: entry.iterationCap, outputBytesPerCall: entry.outputBytesPerCall,
    scheduleCycleLength: entry.scheduleCycleLength, inputChecksum: entry.inputChecksum,
    measurements: entry.measurements.map((measurement) => ({
      library: measurement.library, apiSurface: measurement.apiSurface,
      libraryVersion: measurement.library === 'ndarx' ? null : measurement.libraryVersion,
      correctness: measurement.correctness,
    })),
  }));
}

/** Pure multi-observation decision. Invalid or unstable evidence has exitCode 2. */
export function evaluateProtectedEvidence(baselineInput, candidateInput) {
  const verdict = { schemaVersion: 1, scope: PROTECTED_BASELINE_SCOPE, status: 'invalid', exitCode: 2,
    acceptanceEstablished: false, reasons: [], rows: [] };
  try {
    const baseline = verifyProtectedEvidenceBytes(baselineInput.envelope, baselineInput.files);
    const candidate = verifyProtectedEvidenceBytes(candidateInput.envelope, candidateInput.files);
    requireValue(baseline.envelope.role === 'baseline' && candidate.envelope.role === 'candidate', 'baseline/candidate roles must match');
    for (const key of ['scope', 'suite', 'flavor']) same(baseline.envelope[key], candidate.envelope[key], key);
    for (const key of ['caseManifest', 'policy', 'hostProfile', 'baselineReview']) {
      same(baseline.envelope[key].sha256, candidate.envelope[key].sha256, `${key} identity`);
    }
    same(candidate.review.evidenceSha256, baseline.evidenceSha256, 'candidate baseline review subject');
    const contracts = executionContracts(baseline.reports[0]);
    for (const report of [...baseline.reports, ...candidate.reports]) {
      same(executionContracts(report), contracts, 'operation inputs, allocation, schedule and peer versions');
    }
    const baselineIds = new Set(baseline.envelope.observations.map((entry) => entry.id.toLowerCase()));
    const baselineDigests = new Set(baseline.envelope.observations.map((entry) => entry.report.sha256));
    requireValue(candidate.envelope.observations.every((entry) => !baselineIds.has(entry.id.toLowerCase())
      && !baselineDigests.has(entry.report.sha256)), 'baseline and candidate must use distinct observations');
    verdict.inputs = { baseline: baseline.evidenceSha256, candidate: candidate.evidenceSha256,
      policy: baseline.envelope.policy.sha256, hostProfile: baseline.envelope.hostProfile.sha256,
      baselineReview: baseline.envelope.baselineReview.sha256 };
    verdict.policy = { maximumWithinRunMadPercent: 5, maximumAcrossRunMadPercent: 5, throughputFloor: 0.9 };
    for (const [caseIndex, benchmarkCase] of baseline.reports[0].cases.entries()) {
      for (const [measurementIndex, measurement] of benchmarkCase.measurements.entries()) {
        const left = rowStatistics(baseline.reports, caseIndex, measurementIndex);
        const right = rowStatistics(candidate.reports, caseIndex, measurementIndex);
        const implementation = `${measurement.library}/${measurement.apiSurface}`;
        const decision = measurement.library === 'ndarx';
        const stable = [left, right].every((side) => side.acrossRunMadPercent <= 5
          && side.withinRunMadPercent.every((value) => value <= 5));
        const ratio = right.medianHz / left.medianHz;
        requireValue(Number.isFinite(ratio) && ratio > 0, `${benchmarkCase.id}/${implementation} ratio is not finite and positive`);
        const changePercent = (ratio - 1) * 100;
        requireValue(Number.isFinite(changePercent), `${benchmarkCase.id}/${implementation} percentage change is not finite`);
        const status = !stable ? 'unstable' : ratio < 0.9 ? 'regression' : ratio > 1.1 ? 'improvement' : 'unchanged';
        verdict.rows.push({ caseId: benchmarkCase.id, implementation, decision, baseline: left, candidate: right,
          throughputRatio: ratio, throughputChangePercent: changePercent, status });
      }
    }
    const decisions = verdict.rows.filter((row) => row.decision);
    requireValue(decisions.length > 0, 'no ndarx decision rows');
    if (decisions.some((row) => row.status === 'unstable')) {
      verdict.reasons.push('candidate or baseline decision measurements exceed within-run or across-run 5% MAD');
    } else if (decisions.some((row) => row.status === 'regression')) {
      verdict.status = 'regression';
      verdict.exitCode = 1;
      verdict.reasons.push('at least one ndarx decision row falls below the fixed 90% throughput floor');
    } else {
      verdict.status = 'pass';
      verdict.exitCode = 0;
    }
  } catch (error) { verdict.reasons.push(error.message); }
  return verdict;
}
