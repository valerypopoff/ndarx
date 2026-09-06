/** Pure native-memory evidence decisions, not authenticated execution or baseline acceptance.
 * Nine complete fresh-process declarations form three chronological groups of three.
 * Group stability is not within-process stability; RSS is sampled, not a high-water mark.
 */
import { posix, win32 } from 'node:path';
import {
  assessArtifactClaimProvenance, javascriptClosureMetadata,
} from '../scripts/artifact-provenance.mjs';
import { PLATFORM_PACKAGES, nativeBinaryName, platformPackageName } from '../scripts/package-contract.mjs';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';
import { MAX_MEMORY_NATIVE_ARTIFACT_BYTES } from './memory-provenance.mjs';
import {
  MEMORY_REPORT_SUITE, MEMORY_WORKLOAD, MEMORY_MEASUREMENT_POLICY, MEMORY_LIMITS_BYTES,
  validateMemoryEvidenceReport,
} from './memory-schema.mjs';
import {
  requireValue, same, fields, nonempty, timestamp, reference,
  protectedEvidenceDigest, readJson, validateProtectedEnvelope,
} from './protected-evidence-common.mjs';

export const PROTECTED_MEMORY_SCOPE = 'ndarx-protected-native-memory-v1';
export const PROTECTED_MEMORY_POLICY = 'native-memory-110pct-mad5-v1';
const DIGEST = /^[a-f0-9]{64}$/;
const HOST_FIELDS = ['platform', 'arch', 'os', 'cpuModel', 'logicalCpuCount', 'totalMemoryBytes',
  'node', 'v8', 'napi', 'tier', 'rustc', 'rustHost', 'rustFlags', 'targetFeatures', 'compilerMetadata'];
const DECLARATIONS = ['CARGO_ENCODED_RUSTFLAGS', 'RUSTFLAGS', 'NDARX_BENCH_TARGET_FEATURES'];
const positiveInteger = (value, label) => requireValue(Number.isSafeInteger(value) && value > 0,
  `${label} must be a positive safe integer`);
const expectedWorkload = () => ({ schemaVersion: 1, suite: MEMORY_REPORT_SUITE,
  workload: MEMORY_WORKLOAD, measurementPolicy: MEMORY_MEASUREMENT_POLICY, limitsBytes: MEMORY_LIMITS_BYTES });

export function validateProtectedMemoryEnvelope(envelope) {
  const errors = validateProtectedEnvelope(envelope, {
    scope: PROTECTED_MEMORY_SCOPE, suite: MEMORY_REPORT_SUITE, flavor: 'native', contractField: 'workload',
    scopeError: 'unsupported scope/suite/flavor; this schema covers native memory only',
  });
  if (errors.length === 0 && envelope.observations.length !== 9) errors.push('protected memory requires exactly nine observations');
  return errors;
}

/** Portable identities; installation paths deliberately do not identify a build. */
export function protectedMemoryBuild(report) {
  const provenance = report.artifactProvenance;
  return {
    sourceRevision: report.source.gitRevision, packageIdentity: report.packageIdentity,
    releaseManifestSha256: provenance.releaseProvenance.manifestSha256,
    nativeArtifactSha256: provenance.nativeArtifact.sha256,
    javascriptClosureSha256: provenance.loadedJavaScriptClosure.sha256,
    archives: [...provenance.releaseProvenance.archives].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Condition projection, not provenance verification or evidence of observed thread pools. */
export function protectedMemoryConditions(report, threadMode) {
  requireValue(['1', 'inherited'].includes(threadMode), 'memory condition projection requires the policy-owned thread mode');
  const threadEnvironment = report.environment.threadEnvironment;
  return {
    environment: Object.fromEntries(HOST_FIELDS.map((key) => [key, report.environment[key]])),
    measurement: { threadMode, threadEnvironment },
  };
}

function validatePolicy(policy) {
  fields(policy, ['schemaVersion', 'id', 'scope', 'observations', 'groupSize', 'maximumWithinGroupMadPercent',
    'maximumAcrossGroupMadPercent', 'maximumGrowthRatio', 'budgets', 'measurement'], 'memory policy');
  requireValue(policy.schemaVersion === 1 && policy.id === PROTECTED_MEMORY_POLICY && policy.scope === PROTECTED_MEMORY_SCOPE,
    'unsupported memory policy identity');
  requireValue(policy.observations === 9 && policy.groupSize === 3 && policy.maximumWithinGroupMadPercent === 5
    && policy.maximumAcrossGroupMadPercent === 5 && policy.maximumGrowthRatio === 1.1,
  'memory policy requires nine observations, groups of three, 5% MAD and fixed 110% ceiling');
  fields(policy.budgets, ['maxSampledPeakRssBytes', 'maxAfterGcRssBytes'], 'memory budgets');
  Object.entries(policy.budgets).forEach(([key, value]) => positiveInteger(value, `memory budgets.${key}`));
  fields(policy.measurement, ['threadMode', 'threadEnvironment'], 'memory measurement');
  requireValue(['1', 'inherited'].includes(policy.measurement.threadMode), 'memory thread mode must be 1 or inherited');
  fields(policy.measurement.threadEnvironment, BENCHMARK_THREAD_ENV_KEYS, 'memory thread environment');
  Object.values(policy.measurement.threadEnvironment).forEach((value) => requireValue(typeof value === 'string',
    'memory thread environment values must preserve strings (missing values are recorded as unset)'));
  if (policy.measurement.threadMode === '1') requireValue(Object.values(policy.measurement.threadEnvironment)
    .every((value) => value === '1'), 'fixed-one-thread memory policy must pin every numeric thread variable');
}

function validateHost(host) {
  fields(host, ['schemaVersion', 'id', 'reviewedBy', 'reviewedAt', 'procedure', 'environment'], 'memory host profile');
  requireValue(host.schemaVersion === 1, 'unsupported memory host profile schema');
  for (const key of ['id', 'reviewedBy']) nonempty(host[key], `host.${key}`);
  timestamp(host.reviewedAt, 'host.reviewedAt');
  fields(host.procedure, ['power', 'thermal', 'backgroundLoad', 'cpuAffinity'], 'host.procedure');
  Object.entries(host.procedure).forEach(([key, value]) => nonempty(value, `host.procedure.${key}`));
  fields(host.environment, HOST_FIELDS, 'memory host environment');
  for (const key of HOST_FIELDS.filter((key) => !['logicalCpuCount', 'totalMemoryBytes', 'compilerMetadata'].includes(key))) {
    nonempty(host.environment[key], `host.environment.${key}`);
  }
  for (const key of ['logicalCpuCount', 'totalMemoryBytes']) positiveInteger(host.environment[key], `host.environment.${key}`);
  requireValue(host.environment.tier === 'native', 'memory host must record native tier');
  const compiler = host.environment.compilerMetadata;
  fields(compiler, ['scope', 'artifactBuild', 'declarations'], 'host compiler metadata');
  requireValue(compiler.scope === 'collector-process-v1' && compiler.artifactBuild === 'not-observed',
    'memory host requires scoped collector compiler declarations');
  fields(compiler.declarations, DECLARATIONS, 'host compiler declarations');
  Object.values(compiler.declarations).forEach((value) => requireValue(value === null || typeof value === 'string',
    'compiler declarations must preserve strings or null'));
  same(host.environment.rustFlags, `collector-process-v1: ${JSON.stringify({
    CARGO_ENCODED_RUSTFLAGS: compiler.declarations.CARGO_ENCODED_RUSTFLAGS, RUSTFLAGS: compiler.declarations.RUSTFLAGS,
  })}`, 'scoped collector Rust flags');
  same(host.environment.targetFeatures,
    `collector-process-v1: NDARX_BENCH_TARGET_FEATURES=${JSON.stringify(compiler.declarations.NDARX_BENCH_TARGET_FEATURES)}; artifact features not observed`,
    'scoped collector target features');
}

export function verifyProtectedMemoryReportIdentity(report, build) {
  const provenance = report.artifactProvenance;
  requireValue(provenance?.packageMode === 'retained-package' && report.backend === 'native'
    && report.source?.worktreeDirty === false, 'native retained-package memory provenance is required');
  same(report.source.gitRevision, build.sourceRevision, 'memory source revision');
  same(provenance.bindingBuildIdentity, build.sourceRevision, 'native binding build identity');
  same(provenance.javascriptBuildIdentity, build.sourceRevision, 'JavaScript build identity');
  same(provenance.javascriptIdentityReason, null, 'JavaScript identity reason');
  same(provenance.javascriptClosureKind, 'stable', 'memory JavaScript closure kind');
  const paths = report.environment.platform === 'win32' ? win32 : posix;
  nonempty(provenance.packageRoot, 'memory installed package root');
  requireValue(!provenance.packageRoot.includes('\0') && paths.isAbsolute(provenance.packageRoot)
    && paths.normalize(provenance.packageRoot) === provenance.packageRoot,
  'memory package root must be an absolute normalized path without NUL bytes');
  const native = provenance.nativeArtifact;
  fields(native, ['path', 'sha256', 'sizeBytes'], 'memory native artifact');
  requireValue(DIGEST.test(native.sha256), 'memory native artifact digest is invalid');
  positiveInteger(native.sizeBytes, 'memory native artifact byte size');
  requireValue(native.sizeBytes <= MAX_MEMORY_NATIVE_ARTIFACT_BYTES, 'memory native artifact exceeds the producer byte limit');
  const platform = PLATFORM_PACKAGES.find(({ target }) => build.archives.some((archive) => archive.name === platformPackageName('ndarx', target)));
  requireValue(platform && platform.os === report.environment.platform && platform.arch === report.environment.arch,
    'memory native platform archive must match the observed host');
  same(native.path, paths.join(provenance.packageRoot, nativeBinaryName(platform.target)), 'memory native artifact path');
  same(provenance.loadedNativeArtifacts, [native.path], 'exactly one loaded native artifact');
  const artifacts = provenance.loadedJavaScriptArtifacts;
  requireValue(Array.isArray(artifacts) && artifacts.length > 0, 'complete loaded JavaScript artifacts are required');
  const names = [];
  let totalSize = 0;
  for (const artifact of artifacts) {
    fields(artifact, ['path', 'relativePath', 'sha256', 'sizeBytes'], 'memory JavaScript artifact');
    reference({ file: artifact.relativePath, sha256: artifact.sha256, sizeBytes: artifact.sizeBytes }, 'memory JavaScript artifact');
    requireValue(artifact.relativePath.endsWith('.js'), 'memory JavaScript artifacts must be emitted .js files');
    same(artifact.path, paths.join(provenance.packageRoot, 'dist', ...artifact.relativePath.split('/')), 'memory JavaScript artifact path');
    names.push(artifact.relativePath);
    totalSize += artifact.sizeBytes;
    requireValue(Number.isSafeInteger(totalSize), 'memory JavaScript closure byte size overflow');
  }
  requireValue(new Set(names.map((name) => name.toLowerCase())).size === names.length && names.includes('index.js'),
    'memory JavaScript closure must have unique paths and the stable entry point');
  const loadedPaths = artifacts.map((artifact) => artifact.path);
  // The memory producer orders loaded absolute paths before normalizing relative names.
  same(loadedPaths, [...loadedPaths].sort(), 'ordered loaded JavaScript closure');
  same(provenance.loadedJavaScriptClosure, javascriptClosureMetadata('', artifacts), 'recomputed loaded JavaScript closure');
  const release = provenance.releaseProvenance;
  fields(release, ['path', 'sha256', 'manifestSha256', 'archives'], 'memory release provenance');
  requireValue(DIGEST.test(release.sha256), 'memory release provenance digest is invalid');
  same(release.path, paths.join(provenance.packageRoot, 'benchmark-release-provenance.json'), 'memory release provenance path');
  same(protectedMemoryBuild(report), build, 'single retained memory build identity');
  const assessed = assessArtifactClaimProvenance({
    packageMode: provenance.packageMode, sourceRevision: report.source.gitRevision,
    worktreeDirty: report.source.worktreeDirty, releaseProvenance: release,
    nativeBuildIdentity: provenance.bindingBuildIdentity, bindingMatchesJavaScript: true,
    javascriptIdentity: { sidecar: { sourceRevision: provenance.javascriptBuildIdentity },
      reason: null, established: true, closureKind: 'stable' },
  });
  same(provenance.sourceArtifactMatch, assessed.sourceArtifactMatch, 'memory source/artifact assessment');
  same(provenance.sourceArtifactMatchComponents, assessed.sourceArtifactMatchComponents, 'memory provenance components');
  same(report.claimEligibility, assessed.claimEligibility, 'memory claim eligibility');
  requireValue(report.claimEligibility.eligible === true && report.claimEligibility.reasons.length === 0,
    'memory claim eligibility must be established');
  return report.environment.platform === 'win32' ? provenance.packageRoot.toLowerCase() : provenance.packageRoot;
}

export function verifyProtectedMemoryEvidenceBytes(envelope, files) {
  const errors = validateProtectedMemoryEnvelope(envelope);
  requireValue(errors.length === 0, errors.join('; '));
  requireValue(files instanceof Map, 'files must be a Map of original bytes');
  const refs = [envelope.workload, envelope.policy, envelope.hostProfile, envelope.baselineReview,
    ...envelope.observations.map((observation) => observation.report)];
  same([...files.keys()].sort(), refs.map((ref) => ref.file).sort(), 'complete memory evidence inventory');
  const workload = readJson(files, envelope.workload, 'memory workload');
  same(workload, expectedWorkload(), 'complete current alpha memory workload');
  const policy = readJson(files, envelope.policy, 'memory policy');
  validatePolicy(policy);
  const host = readJson(files, envelope.hostProfile, 'memory host');
  validateHost(host);
  const review = readJson(files, envelope.baselineReview, 'memory baseline review');
  fields(review, ['schemaVersion', 'id', 'reviewer', 'reviewedAt', 'evidenceSha256'], 'memory baseline review');
  requireValue(review.schemaVersion === 1 && DIGEST.test(review.evidenceSha256), 'invalid memory baseline review schema/subject');
  nonempty(review.id, 'review.id'); nonempty(review.reviewer, 'review.reviewer');
  const reviewTime = timestamp(review.reviewedAt, 'review.reviewedAt');
  if (envelope.role === 'baseline') {
    same(review.evidenceSha256, protectedEvidenceDigest(envelope), 'reviewed memory baseline evidence');
    requireValue(reviewTime >= timestamp(envelope.observations.at(-1).completedAt, 'last observation'),
      'memory baseline review predates its evidence');
  }
  const packageRoots = new Set();
  let artifactDetails;
  const reports = envelope.observations.map((observation, index) => {
    const report = readJson(files, observation.report, `memory report ${index + 1}`);
    const reportErrors = validateMemoryEvidenceReport(report);
    requireValue(reportErrors.length === 0, `memory report ${index + 1}: ${reportErrors.join('; ')}`);
    const root = verifyProtectedMemoryReportIdentity(report, envelope.build);
    const provenance = report.artifactProvenance;
    const details = {
      nativeArtifact: { sha256: provenance.nativeArtifact.sha256, sizeBytes: provenance.nativeArtifact.sizeBytes },
      javascriptArtifacts: provenance.loadedJavaScriptArtifacts.map(({ path, ...artifact }) => artifact),
      javascriptClosure: provenance.loadedJavaScriptClosure,
    };
    if (index === 0) artifactDetails = details;
    else same(details, artifactDetails, 'single retained memory artifact details');
    requireValue(!packageRoots.has(root), 'memory observations must declare distinct fresh installed consumers');
    packageRoots.add(root);
    const conditions = protectedMemoryConditions(report, policy.measurement.threadMode);
    same(conditions.environment, host.environment, 'memory host/runtime environment');
    // An inherited environment can happen to contain all ones. Intent is policy-owned,
    // while the observed values must still match exactly.
    same(conditions.measurement, policy.measurement, 'memory thread environment');
    const generated = timestamp(report.generatedAt, 'memory report generatedAt');
    const start = timestamp(observation.startedAt, 'memory observation startedAt');
    requireValue(generated >= start && generated <= timestamp(observation.completedAt, 'memory observation completedAt'),
      'memory report timestamp lies outside its observation');
    requireValue(timestamp(host.reviewedAt, 'host reviewedAt') <= start, 'memory observation predates host review');
    if (envelope.role === 'candidate') requireValue(start >= reviewTime, 'memory candidate observation predates baseline review');
    return report;
  });
  return { envelope, workload, policy, host, review, reports, packageRoots, evidenceSha256: protectedEvidenceDigest(envelope) };
}

const median3 = (values) => [...values].sort((a, b) => a - b)[1];
const mad3 = (values) => { const median = median3(values); return median3(values.map((value) => Math.abs(value - median))) / median * 100; };
const stable3 = (values) => {
  const median = median3(values);
  const deviation = median3(values.map((value) => Math.abs(value - median)));
  return BigInt(deviation) * 100n <= BigInt(median) * 5n;
};
export function summarizeProtectedMemoryReports(reports, metric) {
  requireValue(Array.isArray(reports) && reports.length === 9 && ['peak', 'afterGc'].includes(metric),
    'memory statistics require exactly nine reports and a decision metric');
  for (const report of reports) positiveInteger(report?.rssBytes?.[metric], 'memory decision RSS');
  const valuesBytes = reports.map((report) => report.rssBytes[metric]);
  const groups = [0, 3, 6].map((start) => valuesBytes.slice(start, start + 3));
  const groupMediansBytes = groups.map(median3);
  return { valuesBytes, groupMediansBytes, medianBytes: median3(groupMediansBytes),
    withinGroupMadPercent: groups.map(mad3), acrossGroupMadPercent: mad3(groupMediansBytes),
    stable: groups.every(stable3) && stable3(groupMediansBytes),
    minimumBytes: Math.min(...valuesBytes), maximumBytes: Math.max(...valuesBytes) };
}

export function evaluateProtectedMemoryEvidence(baselineInput, candidateInput) {
  const verdict = { schemaVersion: 1, scope: PROTECTED_MEMORY_SCOPE, status: 'invalid', exitCode: 2,
    acceptanceEstablished: false, reasons: [], rows: [],
    limitations: ['Process identities and artifact digests are declarations, not authenticated execution or archive inspection.',
      'MAD describes groups of fresh-process declarations, not variability within one process.',
      'Peak RSS is sampled; afterGc is a separate post-GC snapshot, not a process high-water mark.'] };
  try {
    const baseline = verifyProtectedMemoryEvidenceBytes(baselineInput.envelope, baselineInput.files);
    const candidate = verifyProtectedMemoryEvidenceBytes(candidateInput.envelope, candidateInput.files);
    requireValue(baseline.envelope.role === 'baseline' && candidate.envelope.role === 'candidate', 'memory baseline/candidate roles must match');
    for (const key of ['scope', 'suite', 'flavor']) same(baseline.envelope[key], candidate.envelope[key], `memory ${key}`);
    for (const key of ['workload', 'policy', 'hostProfile', 'baselineReview']) {
      same(baseline.envelope[key].sha256, candidate.envelope[key].sha256, `memory ${key} identity`);
    }
    same(candidate.review.evidenceSha256, baseline.evidenceSha256, 'memory candidate baseline review subject');
    const ids = new Set(baseline.envelope.observations.map((observation) => observation.id.toLowerCase()));
    const digests = new Set(baseline.envelope.observations.map((observation) => observation.report.sha256));
    requireValue(candidate.envelope.observations.every((observation) => !ids.has(observation.id.toLowerCase())
      && !digests.has(observation.report.sha256)), 'memory baseline and candidate must use distinct observations');
    requireValue([...candidate.packageRoots].every((root) => !baseline.packageRoots.has(root)),
      'memory baseline and candidate must declare distinct installed consumers');
    verdict.inputs = { baseline: baseline.evidenceSha256, candidate: candidate.evidenceSha256,
      workload: baseline.envelope.workload.sha256, policy: baseline.envelope.policy.sha256,
      hostProfile: baseline.envelope.hostProfile.sha256, baselineReview: baseline.envelope.baselineReview.sha256 };
    verdict.policy = baseline.policy;
    for (const [metric, budgetKey] of [['peak', 'maxSampledPeakRssBytes'], ['afterGc', 'maxAfterGcRssBytes']]) {
      const left = summarizeProtectedMemoryReports(baseline.reports, metric);
      const right = summarizeProtectedMemoryReports(candidate.reports, metric);
      const budgetBytes = baseline.policy.budgets[budgetKey];
      const baselineBudgetExceeded = left.valuesBytes.some((value) => value > budgetBytes);
      const candidateBudgetExceeded = right.valuesBytes.some((value) => value > budgetBytes);
      const stable = left.stable && right.stable;
      const ratioExceeded = BigInt(right.medianBytes) * 10n > BigInt(left.medianBytes) * 11n;
      const ratio = right.medianBytes / left.medianBytes;
      const changePercent = (ratio - 1) * 100;
      requireValue(Number.isFinite(ratio) && ratio > 0 && Number.isFinite(changePercent), 'memory RSS ratio must be finite and positive');
      verdict.rows.push({ metric, decision: true, baseline: left, candidate: right, budgetBytes,
        baselineBudgetExceeded, candidateBudgetExceeded, medianGrowthExceeded: ratioExceeded,
        rssRatio: ratio, rssChangePercent: changePercent,
        candidateObservationAbove110Percent: right.valuesBytes.map((value, index) =>
          BigInt(value) * 10n > BigInt(left.medianBytes) * 11n ? index + 1 : null).filter((value) => value !== null),
        status: baselineBudgetExceeded ? 'invalid-baseline' : !stable ? 'unstable'
          : candidateBudgetExceeded || ratioExceeded ? 'regression' : 'pass' });
      if (baselineBudgetExceeded) verdict.reasons.push(`${metric}: baseline observation exceeds reviewed absolute RSS budget`);
      if (candidateBudgetExceeded) verdict.reasons.push(`${metric}: candidate observation exceeds reviewed absolute RSS budget`);
      if (ratioExceeded) verdict.reasons.push(`${metric}: candidate median exceeds the fixed 110% baseline ceiling`);
      if (!stable) verdict.reasons.push(`${metric}: memory observations exceed within-group or across-group 5% MAD`);
    }
    verdict.diagnostics = Object.fromEntries([['baseline', baseline], ['candidate', candidate]].map(([role, input]) => [role,
      input.reports.map((report) => ({ baselineBytes: report.rssBytes.baseline,
        peakGrowthBytes: report.rssBytes.peakGrowth, steadyGrowthBytes: report.rssBytes.steadyGrowth }))]));
    if (verdict.rows.some((row) => ['invalid-baseline', 'unstable'].includes(row.status))) return verdict;
    verdict.exitCode = verdict.rows.some((row) => row.status === 'regression') ? 1 : 0;
    verdict.status = verdict.exitCode === 1 ? 'regression' : 'pass';
  } catch (error) { verdict.reasons.push(error.message); }
  return verdict;
}
