/** Synthetic per-flavor evidence only; no fixture represents accepted performance or execution. */
import { createHash } from 'node:crypto';
import { wasmEvidenceFixture } from './candidate-observation-fixture.mjs';
import { WASM_BENCHMARK_CASES, wasmSelection } from '../../benchmarks/wasm-report-worker.mjs';
import { summarizeWasmSamples } from '../../benchmarks/wasm-report.mjs';
import {
  PROTECTED_WASM_SCOPE, PROTECTED_WASM_POLICY, protectedWasmBuild, protectedWasmConditions,
} from '../../benchmarks/protected-wasm-schema.mjs';
import { protectedEvidenceDigest } from '../../benchmarks/protected-evidence-common.mjs';

export const encodeWasm = (value) => Buffer.from(`${JSON.stringify(value)}\n`);
export function putWasmFile(input, file, bytes) {
  input.files.set(file, bytes);
  return { file, sha256: createHash('sha256').update(bytes).digest('hex'), sizeBytes: bytes.length };
}

function rate(value, reportIndex, pairIndex) {
  const observation = Array.isArray(value) ? value[reportIndex] : value;
  return Array.isArray(observation) ? observation[pairIndex] : observation;
}

function reportsFor(role, flavor, nativeHz, wasmHz) {
  return Array.from({ length: 3 }, (_, index) => {
    const generatedAt = new Date(Date.parse(`2026-09-0${role === 'baseline' ? 2 : 5}T12:02:00.000Z`) + index * 180_000).toISOString();
    const report = wasmEvidenceFixture({ flavor, generatedAt,
      sourceRevision: (role === 'baseline' ? 'a' : 'c').repeat(40),
      packageIdentity: { name: 'ndarx', version: role === 'baseline' ? '0.1.0-alpha.1' : '0.1.0-alpha.2' },
      manifestSha256: (role === 'baseline' ? 'b' : 'd').repeat(64),
      packageRoot: `/temporary/${role}-isolated-${index + 1}/package`,
      sourcePackageRoot: `/temporary/${role}-retained-${index + 1}/node_modules/ndarx`,
    });
    for (const [pairIndex, sample] of report.samples.entries()) for (const tier of ['native', 'wasm']) {
      const opsPerSec = rate(tier === 'native' ? nativeHz : wasmHz, index, pairIndex);
      const meanMs = 1000 / opsPerSec;
      for (const { name, minTimeMs } of WASM_BENCHMARK_CASES) Object.assign(sample[tier].results[name],
        { opsPerSec, meanMs, iterations: Math.max(1, Math.ceil(minTimeMs / meanMs)) });
    }
    report.rows = summarizeWasmSamples(report.samples);
    return report;
  });
}

function inputFor(role, flavor, reports) {
  const input = { files: new Map(), envelope: {} };
  const conditions = protectedWasmConditions(reports[0]);
  const workload = { schemaVersion: 1, cases: WASM_BENCHMARK_CASES, selection: wasmSelection({ wasmFlavor: flavor }) };
  const policy = { schemaVersion: 1, id: PROTECTED_WASM_POLICY, scope: PROTECTED_WASM_SCOPE,
    observations: 3, pairsPerObservation: 4, maximumWithinObservationMadPercent: 5,
    maximumAcrossObservationMadPercent: 5, throughputFloor: 0.9, measurement: conditions.measurement };
  const host = { schemaVersion: 1, id: 'synthetic-wasm-host', reviewedBy: 'fixture-reviewer',
    reviewedAt: '2026-09-01T00:00:00.000Z', procedure: {
      power: 'fixture fixed power', thermal: 'fixture temperature', backgroundLoad: 'fixture isolation', cpuAffinity: 'fixture cores',
    }, environment: conditions.environment };
  input.envelope = { schemaVersion: 1, scope: PROTECTED_WASM_SCOPE, role, suite: 'ndarx-native-wasm-slowdown', flavor,
    workload: putWasmFile(input, 'wasm-workload.json', encodeWasm(workload)),
    policy: putWasmFile(input, 'policy.json', encodeWasm(policy)),
    hostProfile: putWasmFile(input, 'host.json', encodeWasm(host)), baselineReview: null,
    build: protectedWasmBuild(reports[0]), observations: reports.map((report, index) => ({
      id: `00000000-0000-4000-8000-${String(index + (role === 'baseline' ? 1 : 10)).padStart(12, '0')}`,
      startedAt: new Date(Date.parse(report.samples[0].native.execution.startedAt) - 1000).toISOString(),
      completedAt: new Date(Date.parse(report.generatedAt) + 1000).toISOString(),
      report: putWasmFile(input, `reports/${index + 1}.json`, encodeWasm(report)),
    })) };
  return input;
}

export function bindWasmReview(pair) {
  const review = { schemaVersion: 1, id: 'synthetic-wasm-review', reviewer: 'fixture-reviewer',
    reviewedAt: '2026-09-04T00:00:00.000Z', evidenceSha256: protectedEvidenceDigest(pair.baseline.envelope) };
  for (const input of [pair.baseline, pair.candidate]) {
    input.envelope.baselineReview = putWasmFile(input, 'review.json', encodeWasm(review));
  }
  return pair;
}

/** Rates may be scalar, three report values, or three arrays of four pair values. */
export function wasmFixture({ flavor = 'scalar', baselineHz = 100, candidateHz = 100,
  baselineNativeHz = baselineHz, baselineWasmHz = baselineHz,
  candidateNativeHz = candidateHz, candidateWasmHz = candidateHz } = {}) {
  return bindWasmReview({ baseline: inputFor('baseline', flavor, reportsFor('baseline', flavor, baselineNativeHz, baselineWasmHz)),
    candidate: inputFor('candidate', flavor, reportsFor('candidate', flavor, candidateNativeHz, candidateWasmHz)) });
}

export function rewriteWasmReport(input, index, change) {
  const observation = input.envelope.observations[index];
  const report = JSON.parse(input.files.get(observation.report.file));
  change(report);
  observation.report = putWasmFile(input, observation.report.file, encodeWasm(report));
  return report;
}

export function rewriteWasmJson(input, field, change) {
  const ref = input.envelope[field];
  const document = JSON.parse(input.files.get(ref.file));
  change(document);
  input.envelope[field] = putWasmFile(input, ref.file, encodeWasm(document));
  return document;
}
