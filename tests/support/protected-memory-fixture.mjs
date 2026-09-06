/** Synthetic native-memory evidence only; no fixture budget or identity is an accepted baseline. */
import { createHash } from 'node:crypto';
import { assessArtifactClaimProvenance, javascriptClosureMetadata } from '../../scripts/artifact-provenance.mjs';
import { BENCHMARK_THREAD_ENV_KEYS } from '../../benchmarks/environment.mjs';
import {
  MEMORY_REPORT_SCHEMA, MEMORY_REPORT_SUITE, MEMORY_WORKLOAD, MEMORY_MEASUREMENT_POLICY,
  MEMORY_LIMITS_BYTES, deriveMemoryHealth,
} from '../../benchmarks/memory-schema.mjs';
import {
  PROTECTED_MEMORY_SCOPE, PROTECTED_MEMORY_POLICY, protectedMemoryBuild, protectedMemoryConditions,
} from '../../benchmarks/protected-memory-schema.mjs';
import { protectedEvidenceDigest } from '../../benchmarks/protected-evidence-common.mjs';

export const encodeMemory = (value) => Buffer.from(`${JSON.stringify(value)}\n`);
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
export function putMemoryFile(input, file, bytes) {
  input.files.set(file, bytes);
  return { file, sha256: digest(bytes), sizeBytes: bytes.length };
}
const at = (value, index) => Array.isArray(value) ? value[index] : value;

function reportsFor(role, peak, afterGc, initial, threadEnvironment) {
  return Array.from({ length: 9 }, (_, index) => {
    const sourceRevision = (role === 'baseline' ? 'a' : 'c').repeat(40);
    const packageIdentity = { name: 'ndarx', version: role === 'baseline' ? '0.1.0-alpha.1' : '0.1.0-alpha.2' };
    const packageRoot = `/temporary/${role}-${index}/node_modules/ndarx`;
    const loadedJavaScriptArtifacts = [
      { path: `${packageRoot}/dist/index.js`, relativePath: 'index.js', sha256: '1'.repeat(64), sizeBytes: 10 },
      { path: `${packageRoot}/dist/internal/runtime.js`, relativePath: 'internal/runtime.js', sha256: '2'.repeat(64), sizeBytes: 20 },
    ];
    const releaseProvenance = {
      path: `${packageRoot}/benchmark-release-provenance.json`, sha256: '3'.repeat(64),
      manifestSha256: (role === 'baseline' ? 'b' : 'd').repeat(64),
      archives: [
        { name: 'ndarx', file: `ndarx-${packageIdentity.version}.tgz`, sha256: (role === 'baseline' ? '4' : '5').repeat(64) },
        { name: 'ndarx-linux-x64-gnu', file: `ndarx-linux-x64-gnu-${packageIdentity.version}.tgz`, sha256: (role === 'baseline' ? '6' : '7').repeat(64) },
      ],
    };
    const assessment = assessArtifactClaimProvenance({
      packageMode: 'retained-package', sourceRevision, worktreeDirty: false, releaseProvenance,
      nativeBuildIdentity: sourceRevision, bindingMatchesJavaScript: true,
      javascriptIdentity: { sidecar: { sourceRevision }, reason: null, established: true, closureKind: 'stable' },
    });
    const baseline = at(initial, index) ?? Math.min(at(peak, index), at(afterGc, index));
    const rssBytes = { baseline, peak: at(peak, index), afterGc: at(afterGc, index),
      peakGrowth: at(peak, index) - baseline, steadyGrowth: at(afterGc, index) - baseline };
    return {
      schemaVersion: MEMORY_REPORT_SCHEMA, suite: MEMORY_REPORT_SUITE,
      generatedAt: `2026-09-0${role === 'baseline' ? 3 : 5}T10:0${index}:30.000Z`,
      packageVersion: packageIdentity.version, packageIdentity, backend: 'native', node: 'v24.18.0',
      source: { gitRevision: sourceRevision, worktreeDirty: false }, workload: MEMORY_WORKLOAD,
      environment: {
        suite: MEMORY_REPORT_SUITE, platform: 'linux', arch: 'x64', os: 'fixture Linux', cpuModel: 'fixture CPU',
        logicalCpuCount: 8, totalMemoryBytes: 16 * 1024 ** 3, node: 'v24.18.0', v8: '13.6', napi: '10', tier: 'native',
        rustc: '1.95.0', rustHost: 'x86_64-unknown-linux-gnu',
        rustFlags: 'collector-process-v1: {"CARGO_ENCODED_RUSTFLAGS":null,"RUSTFLAGS":null}',
        targetFeatures: 'collector-process-v1: NDARX_BENCH_TARGET_FEATURES=null; artifact features not observed',
        compilerMetadata: { scope: 'collector-process-v1', artifactBuild: 'not-observed',
          declarations: { CARGO_ENCODED_RUSTFLAGS: null, RUSTFLAGS: null, NDARX_BENCH_TARGET_FEATURES: null } },
        threadEnvironment, policy: { ...MEMORY_MEASUREMENT_POLICY, threadEnvironment },
      },
      rssBytes, limitsBytes: MEMORY_LIMITS_BYTES, allocationFailureCode: 'NDARX_E_VALUE',
      health: deriveMemoryHealth(rssBytes), claimEligibility: assessment.claimEligibility,
      artifactProvenance: {
        packageMode: 'retained-package', packageRoot, packageIdentity, bindingBuildIdentity: sourceRevision,
        javascriptBuildIdentity: sourceRevision, javascriptIdentityReason: null, javascriptClosureKind: 'stable',
        loadedJavaScriptArtifacts, loadedJavaScriptClosure: javascriptClosureMetadata('', loadedJavaScriptArtifacts),
        nativeArtifact: { path: `${packageRoot}/ndarx.linux-x64-gnu.node`, sha256: (role === 'baseline' ? '8' : '9').repeat(64), sizeBytes: 1000 },
        loadedNativeArtifacts: [`${packageRoot}/ndarx.linux-x64-gnu.node`], releaseProvenance,
        sourceArtifactMatch: assessment.sourceArtifactMatch, sourceArtifactMatchComponents: assessment.sourceArtifactMatchComponents,
      },
    };
  });
}

function inputFor(role, reports, { budgets, threadMode }) {
  const input = { files: new Map(), envelope: {} };
  const conditions = protectedMemoryConditions(reports[0], threadMode);
  const workload = { schemaVersion: 1, suite: MEMORY_REPORT_SUITE, workload: MEMORY_WORKLOAD,
    measurementPolicy: MEMORY_MEASUREMENT_POLICY, limitsBytes: MEMORY_LIMITS_BYTES };
  const policy = { schemaVersion: 1, id: PROTECTED_MEMORY_POLICY, scope: PROTECTED_MEMORY_SCOPE,
    observations: 9, groupSize: 3, maximumWithinGroupMadPercent: 5, maximumAcrossGroupMadPercent: 5,
    maximumGrowthRatio: 1.1, budgets, measurement: conditions.measurement };
  const host = { schemaVersion: 1, id: 'synthetic-memory-host', reviewedBy: 'fixture-reviewer',
    reviewedAt: '2026-09-01T00:00:00.000Z',
    procedure: { power: 'fixture fixed power', thermal: 'fixture temperature', backgroundLoad: 'fixture isolation', cpuAffinity: 'fixture cores' },
    environment: conditions.environment };
  input.envelope = {
    schemaVersion: 1, scope: PROTECTED_MEMORY_SCOPE, role, suite: MEMORY_REPORT_SUITE, flavor: 'native',
    workload: putMemoryFile(input, 'memory-workload.json', encodeMemory(workload)),
    policy: putMemoryFile(input, 'policy.json', encodeMemory(policy)),
    hostProfile: putMemoryFile(input, 'host.json', encodeMemory(host)), baselineReview: null,
    build: protectedMemoryBuild(reports[0]),
    observations: reports.map((report, index) => ({
      id: `00000000-0000-4000-8000-${String(index + (role === 'baseline' ? 1 : 10)).padStart(12, '0')}`,
      startedAt: report.generatedAt.replace(':30.000Z', ':00.000Z'),
      completedAt: report.generatedAt.replace(':30.000Z', ':59.000Z'),
      report: putMemoryFile(input, `reports/${index + 1}.json`, encodeMemory(report)),
    })),
  };
  return input;
}

export function bindMemoryReview(pair) {
  const review = { schemaVersion: 1, id: 'synthetic-memory-review', reviewer: 'fixture-reviewer',
    reviewedAt: '2026-09-04T00:00:00.000Z', evidenceSha256: protectedEvidenceDigest(pair.baseline.envelope) };
  for (const input of Object.values(pair)) input.envelope.baselineReview = putMemoryFile(input, 'review.json', encodeMemory(review));
  return pair;
}

export function memoryFixture({ baselinePeak = 100, candidatePeak = 100, baselineAfterGc = 100, candidateAfterGc = 100,
  baselineInitial, candidateInitial,
  budgets = { maxSampledPeakRssBytes: 1000, maxAfterGcRssBytes: 1000 },
  threadMode = '1', threadEnvironment = Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, '1'])),
} = {}) {
  return bindMemoryReview({
    baseline: inputFor('baseline', reportsFor('baseline', baselinePeak, baselineAfterGc, baselineInitial, threadEnvironment), { budgets, threadMode }),
    candidate: inputFor('candidate', reportsFor('candidate', candidatePeak, candidateAfterGc, candidateInitial, threadEnvironment), { budgets, threadMode }),
  });
}

export function mutateMemoryReport(pair, role, index, mutate) {
  const input = pair[role];
  const observation = input.envelope.observations[index];
  const report = JSON.parse(input.files.get(observation.report.file));
  mutate(report);
  observation.report = putMemoryFile(input, observation.report.file, encodeMemory(report));
  if (role === 'baseline') bindMemoryReview(pair);
}

export function mutateMemoryJson(pair, role, key, mutate) {
  const input = pair[role];
  const ref = input.envelope[key];
  const document = JSON.parse(input.files.get(ref.file));
  mutate(document);
  input.envelope[key] = putMemoryFile(input, ref.file, encodeMemory(document));
  if (role === 'baseline') bindMemoryReview(pair);
}
