import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { comparisonReport } from './candidate-observation-fixture.mjs';
import { buildPairwiseComparisons, summarizeComparisonRounds } from '../../benchmarks/comparison-schema.mjs';
import { BENCHMARK_THREAD_ENV_KEYS } from '../../benchmarks/environment.mjs';
import {
  PROTECTED_BASELINE_SCOPE, PROTECTED_BASELINE_POLICY,
  protectedComparisonBuild, protectedComparisonConditions, protectedEvidenceDigest,
} from '../../benchmarks/protected-baseline-schema.mjs';

const manifestBytes = readFileSync(new URL('../../benchmarks/comparison-cases.json', import.meta.url));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const encode = (value) => Buffer.from(`${JSON.stringify(value)}\n`);
export function put(input, file, bytes) {
  input.files.set(file, bytes);
  return { file, sha256: digest(bytes), sizeBytes: bytes.length };
}
function reportsFor(role, medians = [100, 100, 100]) {
  return medians.map((hz, index) => {
    const report = comparisonReport({ packageIdentity: { name: 'ndarx', version: role === 'baseline' ? '0.1.0-alpha.1' : '0.1.0-alpha.2' },
      sourceRevision: (role === 'baseline' ? 'a' : 'c').repeat(40),
      manifestSha256: (role === 'baseline' ? 'b' : 'd').repeat(64), threadMode: '1' });
    Object.assign(report.environment, { logicalCpuCount: 8, totalMemoryBytes: 16 * 1024 ** 3,
      v8: '13.6', napi: '10', rustc: '1.90.0', rustHost: 'x86_64-unknown-linux-gnu', rustFlags: 'none',
      targetFeatures: 'default compiler target features (no override declared)', ndarxTier: 'native',
      dependencies: { ndarray: '1.0.19', 'ndarray-ops': '1.2.2' },
      threadEnvironment: Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, '1'])) });
    report.generatedAt = `2026-09-0${role === 'baseline' ? 3 : 5}T10:0${index}:30.000Z`;
    for (const row of report.cases) for (const measurement of row.measurements) {
      measurement.libraryVersion = { ndarx: report.source.packageIdentity.version, NumPy: '2.2.6',
        Float64Array: `V8 ${report.environment.v8}`, 'ndarray-ops': '1.2.2' }[measurement.library];
      measurement.statistics = { ...measurement.statistics,
        roundHz: Array(12).fill(measurement.library === 'ndarx' ? hz : 100),
        ...summarizeComparisonRounds(Array(12).fill(measurement.library === 'ndarx' ? hz : 100)) };
    }
    report.comparisons = buildPairwiseComparisons(report.cases);
    return report;
  });
}
function inputFor(role, reports) {
  const input = { files: new Map(), envelope: {} };
  const conditions = protectedComparisonConditions(reports[0]);
  const policy = { schemaVersion: 1, id: PROTECTED_BASELINE_POLICY, scope: PROTECTED_BASELINE_SCOPE,
    minimumObservations: 3, maximumWithinRunMadPercent: 5, maximumAcrossRunMadPercent: 5,
    throughputFloor: 0.9, measurement: conditions.measurement };
  const host = { schemaVersion: 1, id: 'fixture-host', reviewedBy: 'fixture-reviewer', reviewedAt: '2026-09-01T00:00:00.000Z',
    procedure: { power: 'fixture fixed power', thermal: 'fixture stable temperature', backgroundLoad: 'fixture isolated', cpuAffinity: 'fixture dedicated cores' },
    environment: conditions.environment, numpy: conditions.numpy };
  input.envelope = { schemaVersion: 1, scope: PROTECTED_BASELINE_SCOPE, role,
    suite: 'ndarx-operation-aligned-comparison', flavor: 'native',
    caseManifest: put(input, 'comparison-cases.json', manifestBytes),
    policy: put(input, 'policy.json', encode(policy)), hostProfile: put(input, 'host.json', encode(host)),
    baselineReview: null, build: protectedComparisonBuild(reports[0]),
    observations: reports.map((report, index) => ({
      id: `00000000-0000-4000-8000-00000000000${index + (role === 'baseline' ? 1 : 4)}`,
      startedAt: report.generatedAt.replace(':30.000Z', ':00.000Z'),
      completedAt: report.generatedAt.replace(':30.000Z', ':59.000Z'),
      report: put(input, `reports/${index + 1}.json`, encode(report)),
    })) };
  return input;
}
export function bindReview(pair) {
  const review = { schemaVersion: 1, id: 'fixture-review', reviewer: 'fixture-reviewer',
    reviewedAt: '2026-09-04T00:00:00.000Z', evidenceSha256: protectedEvidenceDigest(pair.baseline.envelope) };
  for (const input of Object.values(pair)) input.envelope.baselineReview = put(input, 'review.json', encode(review));
  return pair;
}
export const fixture = (baseline = [100, 100, 100], candidate = [100, 100, 100]) => bindReview({
  baseline: inputFor('baseline', reportsFor('baseline', baseline)),
  candidate: inputFor('candidate', reportsFor('candidate', candidate)),
});
export function mutateReport(pair, role, index, mutate) {
  const input = pair[role];
  const observation = input.envelope.observations[index];
  const report = JSON.parse(input.files.get(observation.report.file));
  mutate(report);
  observation.report = put(input, observation.report.file, encode(report));
  if (role === 'baseline') bindReview(pair);
}
export function mutateJson(pair, role, key, mutate) {
  const input = pair[role];
  const ref = input.envelope[key];
  const document = JSON.parse(input.files.get(ref.file));
  mutate(document);
  input.envelope[key] = put(input, ref.file, encode(document));
  if (role === 'baseline') bindReview(pair);
}
