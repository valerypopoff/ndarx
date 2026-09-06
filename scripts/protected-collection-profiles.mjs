/** Fixed measurement profiles; lifecycle, publication and process ownership stay shared. */
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { validateCandidateObservationReport } from './candidate-observations.mjs';
import { nativeBinaryName } from './package-contract.mjs';
import { readBoundedFile } from './bounded-evidence-file.mjs';
import { javascriptClosureMetadata } from './artifact-provenance.mjs';
import { BENCHMARK_THREAD_ENV_KEYS, captureBenchmarkThreadEnvironment } from '../benchmarks/environment.mjs';
import { summarizeComparisonRounds } from '../benchmarks/comparison-schema.mjs';
import { validateMemoryEvidenceReport } from '../benchmarks/memory-schema.mjs';
import { captureMemoryNativeArtifact } from '../benchmarks/memory-provenance.mjs';
import { createWasmFlavorCollectionProfile } from './protected-wasm-collection-profile.mjs';
import {
  evaluateProtectedEvidence, protectedComparisonBuild, protectedComparisonConditions,
  verifyProtectedEvidenceBytes,
} from '../benchmarks/protected-baseline-schema.mjs';
import {
  evaluateProtectedMemoryEvidence, protectedMemoryBuild, protectedMemoryConditions,
  verifyProtectedMemoryEvidenceBytes, verifyProtectedMemoryReportIdentity, summarizeProtectedMemoryReports,
} from '../benchmarks/protected-memory-schema.mjs';

const check = (condition, message) => { if (!condition) throw new Error(message); };
const same = (actual, expected, label) => check(isDeepStrictEqual(actual, expected), `${label} mismatch`);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fixedEnvironment = (environment) => ({ ...environment,
  ...Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((name) => [name, '1'])) });
const decode = (bytes) => JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
const OWNED_ENVIRONMENT_NAMES = new Set(['NODE_OPTIONS', 'NDARX_FORCE_WASM', ...BENCHMARK_THREAD_ENV_KEYS]);

/** Normalize only collector-owned environment keys, with Windows case semantics. */
export function normalizeProtectedCollectionEnvironment(environment, platform = process.platform) {
  const normalized = { ...environment };
  const owned = new Map();
  for (const [name, value] of Object.entries(environment)) {
    const canonical = platform === 'win32' ? name.toUpperCase() : name;
    if (!OWNED_ENVIRONMENT_NAMES.has(canonical)) continue;
    if (owned.has(canonical)) same(value, owned.get(canonical), `conflicting environment variants for ${canonical}`);
    owned.set(canonical, value);
    delete normalized[name];
  }
  const nodeOptions = owned.get('NODE_OPTIONS');
  check(nodeOptions === undefined || String(nodeOptions) === '', 'NODE_OPTIONS must be empty for protected collection');
  for (const [name, value] of owned) if (name !== 'NDARX_FORCE_WASM') normalized[name] = value;
  return normalized;
}

const nativeArtifactDetails = (provenance) => ({
  native: { sha256: provenance.nativeArtifact.sha256, sizeBytes: provenance.nativeArtifact.sizeBytes },
  javascript: provenance.loadedJavaScriptArtifacts.map(({ relativePath, sha256, sizeBytes }) => ({ relativePath, sha256, sizeBytes })),
});

/** Compare original report declarations with live installed bytes before their owned consumer is removed. */
async function inspectInstalledNativeArtifacts({ profile, report, context, expected, provenance, closureKind, nativePaths }) {
  const { packageRoot, target, archives, signal } = context;
  signal?.throwIfAborted();
  same(context.suite, profile.producerSuite, 'inspected retained suite');
  same(context.buildIdentity, expected.buildIdentity, 'inspected retained build identity');
  same(context.manifestSha256, expected.manifestSha256, 'inspected archive manifest');
  for (const [actual, wanted] of profile.artifactPaths(report, packageRoot, target)) {
    same(actual, wanted, 'inspected installed artifact path');
  }
  const native = await captureMemoryNativeArtifact(packageRoot, nativePaths);
  same(native, { path: provenance.nativeArtifact.path, sha256: provenance.nativeArtifact.sha256,
    sizeBytes: provenance.nativeArtifact.sizeBytes },
    'inspected native artifact bytes');
  same({ sha256: native.sha256, sizeBytes: native.sizeBytes }, archives.platformNativeArtifacts?.get(target),
    'installed native bytes against retained platform archive');
  const artifacts = [];
  for (const descriptor of provenance.loadedJavaScriptArtifacts) {
    signal?.throwIfAborted();
    const bytes = await readBoundedFile(packageRoot, descriptor.path, 32 * 1024 * 1024, descriptor.sizeBytes);
    const sha256 = hash(bytes);
    same(sha256, descriptor.sha256, 'inspected JavaScript artifact bytes');
    artifacts.push({ relativePath: descriptor.relativePath, sha256, sizeBytes: bytes.length });
  }
  same(javascriptClosureMetadata('', artifacts), expected.buildIdentity.javascriptClosures[closureKind],
    `inspected ${closureKind} JavaScript closure`);
  signal?.throwIfAborted();
  const releaseBytes = await readBoundedFile(packageRoot, provenance.releaseProvenance.path, 1024 * 1024);
  same(hash(releaseBytes), provenance.releaseProvenance.sha256, 'inspected release provenance bytes');
  const release = decode(releaseBytes);
  const archiveReferences = [archives.manifest.root, archives.manifest.platforms.find((entry) => entry.target === target)]
    .map((entry) => {
      check(entry, 'inspected archive snapshot must include the selected platform');
      const { name, file, sha256 } = entry;
      return { name, file, sha256 };
    });
  same(provenance.releaseProvenance.archives, archiveReferences, 'inspected retained archive references');
  same(release, { schemaVersion: 1, packageRoot, packageIdentity: expected.packageIdentity,
    manifestSha256: expected.manifestSha256, archives: archiveReferences }, 'inspected release provenance declarations');
  signal?.throwIfAborted();
}

export const WASM_FLAVOR_COLLECTION = createWasmFlavorCollectionProfile(normalizeProtectedCollectionEnvironment);

export const NATIVE_COMPARISON_COLLECTION = Object.freeze({
  suite: 'ndarx-protected-native-collection', producerSuite: 'comparison', observations: 3,
  cli: 'collect-protected-native-evidence.mjs', entrypoint: 'comparison-report.mjs',
  description: 'Three fixed full native comparisons from an exact clean retained candidate',
  contractField: 'caseManifest', contractFile: 'case-manifest.json',
  verify: verifyProtectedEvidenceBytes, evaluate: evaluateProtectedEvidence, build: protectedComparisonBuild,
  passthrough: (output) => ['--threads', '1', '--output', output],
  environment: (_baseline, environment) => fixedEnvironment(normalizeProtectedCollectionEnvironment(environment)),
  async validateBaseline(baseline, { root }) {
    check(baseline.policy.measurement.threadMode === '1', 'collector supports the fixed-one-thread baseline policy only');
    const canonical = await readBoundedFile(root, join(root, 'benchmarks', 'comparison-cases.json'), 1024 * 1024);
    same(hash(canonical), baseline.envelope.caseManifest.sha256, 'checkout canonical case manifest');
    for (const [index, row] of baseline.reports[0].cases.entries()) {
      for (const [measurementIndex, measurement] of row.measurements.entries()) {
        if (measurement.library !== 'ndarx') continue;
        const statistics = baseline.reports.map((report) => report.cases[index].measurements[measurementIndex].statistics);
        check(statistics.every((entry) => entry.madPercent <= 5)
          && summarizeComparisonRounds(statistics.map((entry) => entry.medianHz)).madPercent <= 5,
        'baseline decision measurements exceed within-run or across-run 5% MAD');
      }
    }
  },
  validateReport: (bytes, context) => validateCandidateObservationReport('comparison-fixed-1', bytes, context),
  validateConditions(report, baseline) {
    const conditions = protectedComparisonConditions(report);
    same(conditions.measurement, baseline.policy.measurement, 'baseline measurement policy');
    same(conditions.environment, baseline.host.environment, 'reviewed host/runtime environment');
    same(conditions.numpy, baseline.host.numpy, 'reviewed NumPy/backend environment');
  },
  artifactPaths(report, root, target) {
    const source = report.source;
    return [[source.stableEntry, join(root, 'dist', 'index.js')],
      [source.experimentalEntry, join(root, 'dist', 'experimental.js')],
      [source.nativeArtifact.path, join(root, nativeBinaryName(target))],
      [source.releaseProvenance.path, join(root, 'benchmark-release-provenance.json')],
      [source.loadedJavaScriptClosure.root, join(root, 'dist')],
      ...source.loadedJavaScriptArtifacts.map((entry) => [entry.path, join(root, 'dist', entry.relativePath)])];
  },
  artifactDetails: (report) => nativeArtifactDetails(report.source),
  inspectInstalled(report, context, expected) {
    return inspectInstalledNativeArtifacts({ profile: NATIVE_COMPARISON_COLLECTION, report, context, expected,
      provenance: report.source, closureKind: 'comparison', nativePaths: [report.source.nativeArtifact.path] });
  },
});

export const NATIVE_MEMORY_COLLECTION = Object.freeze({
  suite: 'ndarx-protected-native-memory-collection', producerSuite: 'memory', observations: 9,
  cli: 'collect-protected-memory-evidence.mjs', entrypoint: 'memory-check.mjs',
  description: 'Nine full native memory observations from an exact clean retained candidate',
  contractField: 'workload', contractFile: 'memory-workload.json',
  verify: verifyProtectedMemoryEvidenceBytes, evaluate: evaluateProtectedMemoryEvidence, build: protectedMemoryBuild,
  passthrough: (output) => ['--json', output],
  environment(baseline, environment) {
    const measurement = baseline.policy.measurement;
    const normalized = normalizeProtectedCollectionEnvironment(environment);
    const child = measurement.threadMode === '1' ? fixedEnvironment(normalized) : normalized;
    same(captureBenchmarkThreadEnvironment(child), measurement.threadEnvironment, 'reviewed memory thread environment');
    return child;
  },
  validateBaseline(baseline) {
    for (const [metric, budget] of [['peak', 'maxSampledPeakRssBytes'], ['afterGc', 'maxAfterGcRssBytes']]) {
      const statistics = summarizeProtectedMemoryReports(baseline.reports, metric);
      check(statistics.stable, 'baseline memory observations exceed within-group or across-group 5% MAD');
      check(statistics.maximumBytes <= baseline.policy.budgets[budget], 'baseline memory observation exceeds reviewed absolute RSS budget');
    }
  },
  validateReport(bytes, context) {
    const report = decode(bytes);
    const errors = validateMemoryEvidenceReport(report);
    check(errors.length === 0, `invalid protected memory report: ${errors.join('; ')}`);
    const build = { ...protectedMemoryBuild(report), sourceRevision: context.sourceRevision,
      packageIdentity: context.packageIdentity, releaseManifestSha256: context.manifestSha256 };
    verifyProtectedMemoryReportIdentity(report, build);
    same(report.artifactProvenance.loadedJavaScriptClosure, context.buildIdentity?.javascriptClosures?.stable,
      'memory stable closure against retained candidate identity');
    return report;
  },
  validateConditions(report, baseline) {
    const conditions = protectedMemoryConditions(report, baseline.policy.measurement.threadMode);
    same(conditions.measurement, baseline.policy.measurement, 'baseline memory measurement policy');
    same(conditions.environment, baseline.host.environment, 'reviewed memory host/runtime environment');
  },
  artifactPaths(report, root, target) {
    const provenance = report.artifactProvenance;
    return [[provenance.packageRoot, root],
      [provenance.nativeArtifact.path, join(root, nativeBinaryName(target))],
      [provenance.releaseProvenance.path, join(root, 'benchmark-release-provenance.json')],
      ...provenance.loadedJavaScriptArtifacts.map((entry) => [entry.path, join(root, 'dist', entry.relativePath)])];
  },
  artifactDetails: (report) => nativeArtifactDetails(report.artifactProvenance),
  inspectInstalled(report, context, expected) {
    return inspectInstalledNativeArtifacts({ profile: NATIVE_MEMORY_COLLECTION, report, context, expected,
      provenance: report.artifactProvenance, closureKind: 'stable', nativePaths: report.artifactProvenance.loadedNativeArtifacts });
  },
});
