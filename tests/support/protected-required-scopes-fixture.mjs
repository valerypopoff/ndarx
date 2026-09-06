/** Synthetic full-profile declarations only; no fixture is release acceptance evidence. */
import { fixture, encode, put, bindReview } from './protected-evidence-fixture.mjs';
import { memoryFixture, bindMemoryReview, encodeMemory, putMemoryFile } from './protected-memory-fixture.mjs';
import { javascriptClosureMetadata } from '../../scripts/artifact-provenance.mjs';
import {
  PROTECTED_BASELINE_SCOPE, protectedComparisonBuild, protectedComparisonConditions,
} from '../../benchmarks/protected-baseline-schema.mjs';
import { PROTECTED_MEMORY_SCOPE } from '../../benchmarks/protected-memory-schema.mjs';
import { buildPairwiseComparisons } from '../../benchmarks/comparison-schema.mjs';

const document = (input, ref) => JSON.parse(Buffer.from(input.files.get(ref.file)).toString('utf8'));
const roles = ['baseline', 'candidate'];
const sharedEnvironment = ['platform', 'arch', 'os', 'cpuModel', 'logicalCpuCount', 'totalMemoryBytes',
  'node', 'v8', 'napi', 'rustc', 'rustHost', 'rustFlags', 'targetFeatures'];

export function rewriteComparison(pair, selectedRoles, edit) {
  for (const role of selectedRoles) {
    const input = pair[role];
    for (const [index, observation] of input.envelope.observations.entries()) {
      const report = document(input, observation.report);
      edit(report, role, index);
      for (const row of report.cases) for (const measurement of row.measurements) {
        if (measurement.library === 'ndarx') measurement.libraryVersion = report.source.packageIdentity.version;
        if (measurement.library === 'Float64Array') measurement.libraryVersion = `V8 ${report.environment.v8}`;
      }
      report.comparisons = buildPairwiseComparisons(report.cases);
      Object.assign(report.source.loadedJavaScriptClosure,
        javascriptClosureMetadata('', report.source.loadedJavaScriptArtifacts));
      observation.report = put(input, observation.report.file, encode(report));
    }
    const report = document(input, input.envelope.observations[0].report);
    input.envelope.build = protectedComparisonBuild(report);
    const conditions = protectedComparisonConditions(report);
    const host = document(input, input.envelope.hostProfile);
    Object.assign(host, { environment: conditions.environment, numpy: conditions.numpy });
    input.envelope.hostProfile = put(input, input.envelope.hostProfile.file, encode(host));
    const policy = document(input, input.envelope.policy);
    policy.measurement = conditions.measurement;
    input.envelope.policy = put(input, input.envelope.policy.file, encode(policy));
  }
  bindReview(pair);
}

// Reuse both owning fixtures, retaining their real policies, schemas, raw
// statistics and review binding. Shared files agree but complete closures differ.
export function requiredFixture({ timing = [100, 100, 100], memoryOptions } = {}) {
  const comparison = fixture(undefined, timing);
  const memory = memoryFixture(memoryOptions);
  for (const role of roles) {
    const input = memory[role];
    for (const [index, observation] of input.envelope.observations.entries()) {
      const later = (value) => new Date(Date.parse(value) + 3_600_000).toISOString();
      const report = document(input, observation.report);
      report.generatedAt = later(report.generatedAt);
      observation.startedAt = later(observation.startedAt);
      observation.completedAt = later(observation.completedAt);
      observation.id = `00000000-0000-4000-8000-${String(1000 + index + (role === 'baseline' ? 1 : 10)).padStart(12, '0')}`;
      observation.report = putMemoryFile(input, observation.report.file, encodeMemory(report));
    }
  }
  bindMemoryReview(memory);
  rewriteComparison(comparison, roles, (report, role) => {
    const other = document(memory[role], memory[role].envelope.observations[0].report);
    for (const key of sharedEnvironment) report.environment[key] = other.environment[key];
    const provenance = other.artifactProvenance;
    report.source.nativeArtifact.sha256 = provenance.nativeArtifact.sha256;
    report.source.nativeArtifact.sizeBytes = provenance.nativeArtifact.sizeBytes;
    report.source.releaseProvenance.archives = provenance.releaseProvenance.archives;
    for (const artifact of report.source.loadedJavaScriptArtifacts) {
      const shared = provenance.loadedJavaScriptArtifacts.find((entry) => entry.relativePath === artifact.relativePath);
      if (shared) Object.assign(artifact, { sha256: shared.sha256, sizeBytes: shared.sizeBytes });
    }
  });
  for (const role of roles) {
    const input = comparison[role];
    const host = document(input, input.envelope.hostProfile);
    host.procedure = document(memory[role], memory[role].envelope.hostProfile).procedure;
    input.envelope.hostProfile = put(input, input.envelope.hostProfile.file, encode(host));
  }
  bindReview(comparison);
  return { comparison, memory, entries: [
    { scope: PROTECTED_BASELINE_SCOPE, ...comparison },
    { scope: PROTECTED_MEMORY_SCOPE, ...memory },
  ] };
}
