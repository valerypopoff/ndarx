/** Pure per-flavor native/Wasm decisions; not authenticated execution or release acceptance. */
import { posix, win32 } from 'node:path';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';
import { WASM_BENCHMARK_CASES, wasmSelection } from './wasm-report-worker.mjs';
import { wasmFlavorFiles, WASM_FLAVOR_BASE_NAMES } from './wasm-flavor-package.mjs';
import {
  WASM_HOST_FIELDS, WASM_MAX_BINARY_BYTES, WASM_MAX_JAVASCRIPT_BYTES,
  validateRetainedWasmEvidenceReport, validateWasmHostEnvironment,
} from './wasm-schema.mjs';
import {
  fields, nonempty, protectedEvidenceDigest, readJson, reference, requireValue, same, timestamp,
  validateBuild, validateProtectedEnvelope,
} from './protected-evidence-common.mjs';

export const PROTECTED_WASM_SCOPE = 'ndarx-protected-wasm-flavor-v1';
export const PROTECTED_WASM_POLICY = 'wasm-flavor-90pct-mad5-v1';
const SUITE = 'ndarx-native-wasm-slowdown';
const DIGEST = /^[a-f0-9]{64}$/;
const TIERS = ['native', 'wasm'];
const orderedArtifacts = (artifacts) => artifacts.map(({ relativePath, sha256, sizeBytes }) =>
  ({ relativePath, sha256, sizeBytes })).sort((left, right) => left.relativePath < right.relativePath ? -1
  : left.relativePath > right.relativePath ? 1 : 0);
const workloadFor = (flavor) => ({ schemaVersion: 1, cases: WASM_BENCHMARK_CASES,
  selection: wasmSelection({ wasmFlavor: flavor }) });

function validateWasmBuild(build, flavor) {
  const { wasmArtifacts, ...base } = build;
  validateBuild(base);
  requireValue(Array.isArray(wasmArtifacts) && wasmArtifacts.length === 2, 'build must bind exactly two selected Wasm artifacts');
  same(wasmArtifacts.map((artifact) => artifact.relativePath), wasmFlavorFiles(flavor).sort(), 'selected Wasm build files');
  for (const artifact of wasmArtifacts) {
    fields(artifact, ['relativePath', 'sha256', 'sizeBytes'], 'Wasm build artifact');
    reference({ file: artifact.relativePath, sha256: artifact.sha256, sizeBytes: artifact.sizeBytes }, 'Wasm build artifact',
      artifact.relativePath.endsWith('.wasm') ? WASM_MAX_BINARY_BYTES : WASM_MAX_JAVASCRIPT_BYTES);
  }
}

export function validateProtectedWasmEnvelope(envelope) {
  if (typeof envelope?.flavor !== 'string' || !Object.hasOwn(WASM_FLAVOR_BASE_NAMES, envelope.flavor)) {
    return ['protected Wasm requires an explicit scalar, simd or relaxed-simd flavor'];
  }
  const errors = validateProtectedEnvelope(envelope, {
    scope: PROTECTED_WASM_SCOPE, suite: SUITE, flavor: envelope.flavor, contractField: 'workload',
    scopeError: 'unsupported scope/suite/flavor; this schema covers one explicit Wasm flavor',
    buildValidator: (build) => validateWasmBuild(build, envelope.flavor),
  });
  if (errors.length === 0 && envelope.observations.length !== 3) errors.push('protected Wasm requires exactly three independent reports');
  return errors;
}

/** Portable retained identity, including the selected Wasm module and binary. */
export function protectedWasmBuild(report) {
  const provenance = report.artifactProvenance;
  return {
    sourceRevision: report.source.gitRevision, packageIdentity: provenance.packageIdentity,
    releaseManifestSha256: provenance.releaseProvenance.manifestSha256,
    nativeArtifactSha256: provenance.nativeArtifact.sha256,
    javascriptClosureSha256: provenance.loadedJavaScriptClosure.sha256,
    archives: [...provenance.releaseProvenance.archives].sort((left, right) => left.name.localeCompare(right.name)),
    wasmArtifacts: orderedArtifacts(provenance.wasmArtifacts),
  };
}

export function protectedWasmConditions(report) {
  return { environment: Object.fromEntries(WASM_HOST_FIELDS.map((key) => [key, report.environment[key]])),
    measurement: report.policy };
}

function validatePolicy(policy) {
  fields(policy, ['schemaVersion', 'id', 'scope', 'observations', 'pairsPerObservation',
    'maximumWithinObservationMadPercent', 'maximumAcrossObservationMadPercent', 'throughputFloor', 'measurement'], 'Wasm policy');
  requireValue(policy.schemaVersion === 1 && policy.id === PROTECTED_WASM_POLICY && policy.scope === PROTECTED_WASM_SCOPE,
    'unsupported Wasm policy identity');
  requireValue(policy.observations === 3 && policy.pairsPerObservation === 4
    && policy.maximumWithinObservationMadPercent === 5 && policy.maximumAcrossObservationMadPercent === 5
    && policy.throughputFloor === 0.9, 'Wasm policy requires three reports, four pairs, 5% MAD and a fixed 90% throughput floor');
  fields(policy.measurement, ['samples', 'threadMode', 'threadPolicy', 'threadEnvironment'], 'Wasm measurement');
  requireValue(policy.measurement.samples === 4 && policy.measurement.threadMode === '1'
    && policy.measurement.threadPolicy === 'fixed:1', 'protected Wasm requires four fixed-one-thread pairs');
  fields(policy.measurement.threadEnvironment, BENCHMARK_THREAD_ENV_KEYS, 'Wasm thread environment');
  requireValue(Object.values(policy.measurement.threadEnvironment).every((value) => value === '1'),
    'protected Wasm must pin every numeric thread variable to one');
}

function validateHost(host) {
  fields(host, ['schemaVersion', 'id', 'reviewedBy', 'reviewedAt', 'procedure', 'environment'], 'Wasm host profile');
  requireValue(host.schemaVersion === 1, 'unsupported Wasm host profile schema');
  for (const key of ['id', 'reviewedBy']) nonempty(host[key], `host.${key}`);
  timestamp(host.reviewedAt, 'host.reviewedAt');
  fields(host.procedure, ['power', 'thermal', 'backgroundLoad', 'cpuAffinity'], 'host.procedure');
  Object.entries(host.procedure).forEach(([key, value]) => nonempty(value, `host.procedure.${key}`));
  fields(host.environment, WASM_HOST_FIELDS, 'Wasm host environment');
  const errors = validateWasmHostEnvironment(host.environment, { requireAvailable: true });
  requireValue(errors.length === 0, `invalid reviewed Wasm host: ${errors.join('; ')}`);
}

function consumerRoots(report) {
  const provenance = report.artifactProvenance;
  const paths = report.environment.platform === 'win32' ? win32 : posix;
  const roots = [provenance.flavorIsolation?.sourcePackageRoot, provenance.packageRoot];
  for (const root of roots) {
    requireValue(typeof root === 'string' && !root.includes('\0') && paths.isAbsolute(root) && paths.normalize(root) === root,
      'Wasm consumer roots must be absolute normalized paths without NUL bytes');
  }
  const key = (value) => report.environment.platform === 'win32' ? value.toLowerCase() : value;
  const contains = (parent, child) => {
    const relative = paths.relative(key(parent), key(child));
    return relative === '' || (!paths.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${paths.sep}`));
  };
  requireValue(!contains(roots[0], roots[1]) && !contains(roots[1], roots[0]),
    'retained source and isolated Wasm consumer roots must be distinct and disjoint');
  return roots.map(key);
}

function artifactDetails(report) {
  const provenance = report.artifactProvenance;
  return {
    nativeArtifact: { sha256: provenance.nativeArtifact.sha256, sizeBytes: provenance.nativeArtifact.sizeBytes },
    javascriptArtifacts: provenance.loadedJavaScriptArtifacts.map(({ path, ...artifact }) => artifact),
    javascriptClosure: provenance.loadedJavaScriptClosure,
    wasmArtifacts: orderedArtifacts(provenance.wasmArtifacts),
  };
}

/** Verify unchanged raw report bytes, preserving pair order and every worker execution declaration. */
export function verifyProtectedWasmEvidenceBytes(envelope, files) {
  const errors = validateProtectedWasmEnvelope(envelope);
  requireValue(errors.length === 0, errors.join('; '));
  requireValue(files instanceof Map, 'files must be a Map of original bytes');
  const refs = [envelope.workload, envelope.policy, envelope.hostProfile, envelope.baselineReview,
    ...envelope.observations.map((observation) => observation.report)];
  same([...files.keys()].sort(), refs.map((ref) => ref.file).sort(), 'complete Wasm evidence inventory');
  const workload = readJson(files, envelope.workload, 'Wasm workload');
  same(workload, workloadFor(envelope.flavor), 'complete selected-flavor workload and timing');
  const policy = readJson(files, envelope.policy, 'Wasm policy');
  validatePolicy(policy);
  const host = readJson(files, envelope.hostProfile, 'Wasm host');
  validateHost(host);
  const review = readJson(files, envelope.baselineReview, 'Wasm baseline review');
  fields(review, ['schemaVersion', 'id', 'reviewer', 'reviewedAt', 'evidenceSha256'], 'Wasm baseline review');
  requireValue(review.schemaVersion === 1 && DIGEST.test(review.evidenceSha256), 'invalid Wasm baseline review schema/subject');
  nonempty(review.id, 'review.id'); nonempty(review.reviewer, 'review.reviewer');
  const reviewTime = timestamp(review.reviewedAt, 'review.reviewedAt');
  if (envelope.role === 'baseline') {
    same(review.evidenceSha256, protectedEvidenceDigest(envelope), 'reviewed Wasm baseline evidence');
    requireValue(reviewTime >= timestamp(envelope.observations.at(-1).completedAt, 'last observation'),
      'Wasm baseline review predates its evidence');
  }
  const packageRoots = new Set();
  const executionIdentities = new Set();
  let details;
  let nodeRuntime;
  const reports = envelope.observations.map((observation, index) => {
    const report = readJson(files, observation.report, `Wasm report ${index + 1}`);
    const context = { sourceRevision: envelope.build.sourceRevision, packageIdentity: envelope.build.packageIdentity,
      manifestSha256: envelope.build.releaseManifestSha256,
      buildIdentity: { sourceRevision: envelope.build.sourceRevision,
        javascriptClosures: { stable: report.artifactProvenance?.loadedJavaScriptClosure } } };
    const reportErrors = validateRetainedWasmEvidenceReport(report, context, { flavor: envelope.flavor });
    requireValue(reportErrors.length === 0, `Wasm report ${index + 1}: ${reportErrors.join('; ')}`);
    same(protectedWasmBuild(report), envelope.build, 'single retained Wasm build identity');
    const currentDetails = artifactDetails(report);
    if (index === 0) {
      details = currentDetails;
      nodeRuntime = report.runtime.native.runtime;
    } else {
      same(currentDetails, details, 'single retained Wasm artifact details');
      same(report.runtime.native.runtime, nodeRuntime, 'shared Node runtime and ABI across Wasm observations');
    }
    for (const root of consumerRoots(report)) {
      requireValue(!packageRoots.has(root), 'Wasm observations must use distinct fresh retained and isolated consumers');
      packageRoots.add(root);
    }
    const conditions = protectedWasmConditions(report);
    same(conditions.environment, host.environment, 'Wasm host/runtime environment');
    same(conditions.measurement, policy.measurement, 'Wasm measurement policy');
    const start = timestamp(observation.startedAt, 'Wasm observation startedAt');
    const end = timestamp(observation.completedAt, 'Wasm observation completedAt');
    const generated = timestamp(report.generatedAt, 'Wasm report generatedAt');
    requireValue(generated >= start && generated <= end, 'Wasm report timestamp lies outside its observation');
    requireValue(timestamp(host.reviewedAt, 'host reviewedAt') <= start, 'Wasm observation predates host review');
    if (envelope.role === 'candidate') requireValue(start >= reviewTime, 'Wasm candidate observation predates baseline review');
    let previousEnd = start;
    for (const sample of report.samples) for (const tier of sample.order.split('->')) {
      const run = sample[tier];
      same(Object.fromEntries(WASM_HOST_FIELDS.map((key) => [key, run.environment[key]])), host.environment,
        'Wasm worker host/runtime environment');
      const execution = run.execution;
      const workerStart = timestamp(execution.startedAt, 'Wasm worker startedAt');
      const workerEnd = timestamp(execution.completedAt, 'Wasm worker completedAt');
      requireValue(workerStart >= previousEnd && workerEnd > workerStart && workerEnd <= generated,
        'Wasm worker executions must be sequential inside their report observation');
      previousEnd = workerEnd;
      const identity = `${execution.pid}:${execution.startedAt}:${execution.completedAt}`;
      requireValue(!executionIdentities.has(identity), 'Wasm worker execution declarations must be distinct');
      executionIdentities.add(identity);
    }
    return report;
  });
  return { envelope, workload, policy, host, review, reports, packageRoots, executionIdentities, nodeRuntime,
    evidenceSha256: protectedEvidenceDigest(envelope) };
}

// Decisions use exact rational arithmetic over the recorded finite Number's
// canonical decimal value. Rounded summaries and tolerance checks cannot move
// an observation over the 90% or 5% boundary; raw pairs remain unchanged.
function fraction(value) {
  requireValue(Number.isFinite(value) && value > 0, 'Wasm throughput must be finite and positive');
  const [coefficient, exponent = '0'] = value.toString().split('e');
  const [integer, decimals = ''] = coefficient.split('.');
  const power = Number(exponent) - decimals.length;
  const numerator = BigInt(`${integer}${decimals}`);
  return power >= 0 ? { n: numerator * 10n ** BigInt(power), d: 1n }
    : { n: numerator, d: 10n ** BigInt(-power) };
}
const compare = (left, right) => left.n * right.d < right.n * left.d ? -1
  : left.n * right.d > right.n * left.d ? 1 : 0;
const mean = (left, right) => ({ n: left.n * right.d + right.n * left.d, d: 2n * left.d * right.d });
const exactMedian = (values) => {
  const sorted = [...values].sort(compare);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : mean(sorted[middle - 1], sorted[middle]);
};
const deviation = (value, median) => {
  const difference = value.n * median.d - median.n * value.d;
  return { n: difference < 0n ? -difference : difference, d: value.d * median.d };
};
const exactStable = (values) => {
  const median = exactMedian(values);
  const mad = exactMedian(values.map((value) => deviation(value, median)));
  return mad.n * median.d * 100n <= median.n * mad.d * 5n;
};
const median = (values) => {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2) return sorted[middle];
  const left = sorted[middle - 1];
  const right = sorted[middle];
  return left > Number.MAX_VALUE - right ? left / 2 + right / 2 : (left + right) / 2;
};
const madPercent = (values) => { const middle = median(values); return median(values.map((value) => Math.abs(value - middle))) / middle * 100; };

function statistics(reports, caseId, tier) {
  requireValue(Array.isArray(reports) && reports.length === 3 && TIERS.includes(tier)
    && WASM_BENCHMARK_CASES.some((entry) => entry.name === caseId), 'Wasm statistics require three reports and a known case/tier');
  const observations = reports.map((report) => {
    requireValue(Array.isArray(report?.samples) && report.samples.length === 4, 'Wasm statistics require four raw pairs per report');
    return report.samples.map((sample) => sample?.[tier]?.results?.[caseId]?.opsPerSec);
  });
  const exactObservations = observations.map((values) => values.map(fraction));
  const exactMedians = exactObservations.map(exactMedian);
  const observationMedianOpsPerSec = observations.map(median);
  return { exactMedian: exactMedian(exactMedians), summary: {
    rawOpsPerSec: observations, observationMedianOpsPerSec,
    medianOpsPerSec: median(observationMedianOpsPerSec),
    withinObservationMadPercent: observations.map(madPercent), acrossObservationMadPercent: madPercent(observationMedianOpsPerSec),
    stable: exactObservations.every(exactStable) && exactStable(exactMedians),
  } };
}

export const summarizeProtectedWasmReports = (reports, caseId, tier) => statistics(reports, caseId, tier).summary;

export function evaluateProtectedWasmEvidence(baselineInput, candidateInput) {
  const verdict = { schemaVersion: 1, scope: PROTECTED_WASM_SCOPE, status: 'invalid', exitCode: 2,
    acceptanceEstablished: false, reasons: [], rows: [],
    limitations: ['Source, process and artifact identities are declarations, not authenticated execution or archive inspection.',
      'Within-observation MAD compares four fresh worker pairs, not variability within a timed worker.',
      'Each native and selected-Wasm throughput row must pass independently; relative slowdown is diagnostic only.',
      'This verdict covers one explicit flavor; it does not establish other flavors or release acceptance.'] };
  try {
    const baseline = verifyProtectedWasmEvidenceBytes(baselineInput.envelope, baselineInput.files);
    const candidate = verifyProtectedWasmEvidenceBytes(candidateInput.envelope, candidateInput.files);
    requireValue(baseline.envelope.role === 'baseline' && candidate.envelope.role === 'candidate', 'Wasm baseline/candidate roles must match');
    for (const key of ['scope', 'suite', 'flavor']) same(baseline.envelope[key], candidate.envelope[key], `Wasm ${key}`);
    for (const key of ['workload', 'policy', 'hostProfile', 'baselineReview']) {
      same(baseline.envelope[key].sha256, candidate.envelope[key].sha256, `Wasm ${key} identity`);
    }
    same(candidate.review.evidenceSha256, baseline.evidenceSha256, 'Wasm candidate baseline review subject');
    same(candidate.nodeRuntime, baseline.nodeRuntime, 'shared Node runtime and ABI across Wasm baseline/candidate');
    const ids = new Set(baseline.envelope.observations.map((observation) => observation.id.toLowerCase()));
    const digests = new Set(baseline.envelope.observations.map((observation) => observation.report.sha256));
    requireValue(candidate.envelope.observations.every((observation) => !ids.has(observation.id.toLowerCase())
      && !digests.has(observation.report.sha256)), 'Wasm baseline and candidate must use distinct observations');
    requireValue([...candidate.packageRoots].every((root) => !baseline.packageRoots.has(root)),
      'Wasm baseline and candidate must use distinct consumers');
    requireValue([...candidate.executionIdentities].every((execution) => !baseline.executionIdentities.has(execution)),
      'Wasm baseline and candidate must use distinct worker executions');
    verdict.flavor = baseline.envelope.flavor;
    verdict.inputs = { baseline: baseline.evidenceSha256, candidate: candidate.evidenceSha256,
      workload: baseline.envelope.workload.sha256, policy: baseline.envelope.policy.sha256,
      hostProfile: baseline.envelope.hostProfile.sha256, baselineReview: baseline.envelope.baselineReview.sha256 };
    verdict.policy = baseline.policy;
    for (const { name: caseId } of WASM_BENCHMARK_CASES) for (const tier of TIERS) {
      const left = statistics(baseline.reports, caseId, tier);
      const right = statistics(candidate.reports, caseId, tier);
      const stable = left.summary.stable && right.summary.stable;
      const regression = right.exactMedian.n * left.exactMedian.d * 10n < left.exactMedian.n * right.exactMedian.d * 9n;
      const ratio = right.summary.medianOpsPerSec / left.summary.medianOpsPerSec;
      const changePercent = (ratio - 1) * 100;
      requireValue(Number.isFinite(ratio) && ratio > 0 && Number.isFinite(changePercent), 'Wasm throughput ratio must be finite and positive');
      verdict.rows.push({ caseId, tier, decision: true, baseline: left.summary, candidate: right.summary,
        throughputRatio: ratio, throughputChangePercent: changePercent,
        status: !stable ? 'unstable' : regression ? 'regression' : 'pass' });
    }
    verdict.diagnostics = Object.fromEntries([['baseline', baseline], ['candidate', candidate]].map(([role, input]) => [role,
      input.reports.map((report) => report.rows.map(({ name, wasmSlowdown, wasmSlowdownMadPercent }) =>
        ({ caseId: name, wasmSlowdown, wasmSlowdownMadPercent })))]));
    if (verdict.rows.some((row) => row.status === 'unstable')) {
      verdict.reasons.push('baseline or candidate throughput exceeds within-observation or across-observation 5% MAD');
    } else if (verdict.rows.some((row) => row.status === 'regression')) {
      verdict.status = 'regression'; verdict.exitCode = 1;
      verdict.reasons.push('at least one native or selected-Wasm decision row falls below the fixed 90% throughput floor');
    } else { verdict.status = 'pass'; verdict.exitCode = 0; }
  } catch (error) { verdict.reasons.push(error.message); }
  return verdict;
}
