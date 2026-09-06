import test from 'node:test';
import assert from 'node:assert/strict';
import { WASM_BENCHMARK_CASES } from './wasm-report-worker.mjs';
import { summarizeWasmSamples } from './wasm-report.mjs';
import {
  PROTECTED_WASM_SCOPE, validateProtectedWasmEnvelope, verifyProtectedWasmEvidenceBytes,
  evaluateProtectedWasmEvidence, protectedWasmBuild, summarizeProtectedWasmReports,
} from './protected-wasm-schema.mjs';
import {
  wasmFixture, rewriteWasmReport, rewriteWasmJson, bindWasmReview, putWasmFile,
} from '../tests/support/protected-wasm-fixture.mjs';

const evaluate = (pair) => evaluateProtectedWasmEvidence(pair.baseline, pair.candidate);
const invalid = (pair, pattern) => {
  const result = evaluate(pair);
  assert.equal(result.status, 'invalid', JSON.stringify(result));
  assert.equal(result.exitCode, 2);
  assert.equal(result.acceptanceEstablished, false);
  if (pattern) assert.match(result.reasons.join('\n'), pattern);
  return result;
};
const reports = (input) => input.envelope.observations.map(({ report }) => JSON.parse(input.files.get(report.file)));

function setCaseRate(report, caseId, tier, opsPerSec) {
  const { minTimeMs } = WASM_BENCHMARK_CASES.find((entry) => entry.name === caseId);
  const meanMs = 1000 / opsPerSec;
  for (const sample of report.samples) Object.assign(sample[tier].results[caseId],
    { opsPerSec, meanMs, iterations: Math.max(1, Math.ceil(minTimeMs / meanMs)) });
  report.rows = summarizeWasmSamples(report.samples);
}

function visit(value, change) {
  if (!value || typeof value !== 'object') return;
  change(value);
  for (const child of Object.values(value)) visit(child, change);
}

function rebaseRoots(report, sourceRoot, packageRoot) {
  const old = [report.artifactProvenance.flavorIsolation.sourcePackageRoot, report.artifactProvenance.packageRoot];
  const replacements = [sourceRoot, packageRoot];
  visit(report, (object) => {
    for (const [key, value] of Object.entries(object)) {
      if (typeof value !== 'string') continue;
      const index = old.findIndex((prefix) => value === prefix || value.startsWith(`${prefix}/`));
      if (index !== -1) object[key] = replacements[index] + value.slice(old[index].length);
    }
  });
}

test('all three explicit flavors verify original bytes and independently decide every native/Wasm case', () => {
  for (const flavor of ['scalar', 'simd', 'relaxed-simd']) {
    const pair = wasmFixture({ flavor });
    const original = [...pair.candidate.files].map(([file, bytes]) => [file, Buffer.from(bytes)]);
    assert.deepEqual(validateProtectedWasmEnvelope(pair.baseline.envelope), []);
    const verified = verifyProtectedWasmEvidenceBytes(pair.candidate.envelope, pair.candidate.files);
    assert.equal(verified.reports.length, 3);
    assert.equal(verified.packageRoots.size, 6);
    assert.equal(verified.executionIdentities.size, 24);
    const result = evaluate(pair);
    assert.equal(result.status, 'pass', result.reasons.join('; '));
    assert.equal(result.exitCode, 0);
    assert.equal(result.scope, PROTECTED_WASM_SCOPE);
    assert.equal(result.flavor, flavor);
    assert.equal(result.acceptanceEstablished, false);
    assert.equal(result.rows.length, 14);
    assert.deepEqual(result.rows.map(({ caseId, tier }) => `${caseId}/${tier}`),
      WASM_BENCHMARK_CASES.flatMap(({ name }) => [`${name}/native`, `${name}/wasm`]));
    assert.ok(result.rows.every((row) => row.decision === true && row.status === 'pass'));
    assert.deepEqual([...pair.candidate.files], original, 'pure verification must not rewrite original evidence');
    assert.notDeepEqual(pair.baseline.envelope.build, pair.candidate.envelope.build, 'candidate builds may change');
  }
});

const setNodeAbi = (report, modules) => {
  for (const sample of report.samples) for (const tier of ['native', 'wasm']) sample[tier].runtime.runtime.modules = modules;
  for (const tier of ['native', 'wasm']) report.runtime[tier].runtime.modules = modules;
};

test('all three observations on either side must share the complete Node engine and ABI projection', () => {
  for (const role of ['baseline', 'candidate']) for (const index of [0, 1, 2]) {
    const pair = wasmFixture();
    rewriteWasmReport(pair[role], index, (report) => setNodeAbi(report, '108'));
    bindWasmReview(pair);
    assert.throws(() => verifyProtectedWasmEvidenceBytes(pair[role].envelope, pair[role].files),
      /shared Node runtime and ABI across Wasm observations/);
    invalid(pair, /shared Node runtime and ABI across Wasm observations/);
  }
});

test('internally consistent baseline and candidate still cannot use different Node ABIs', () => {
  for (const modules of ['108', null]) {
    const pair = wasmFixture();
    for (const index of [0, 1, 2]) rewriteWasmReport(pair.candidate, index, (report) => setNodeAbi(report, modules));
    assert.equal(verifyProtectedWasmEvidenceBytes(pair.candidate.envelope, pair.candidate.files).nodeRuntime.modules, modules);
    invalid(pair, /shared Node runtime and ABI across Wasm baseline\/candidate/);
  }
});

test('a shared recorded Node ABI is compared rather than hardcoded and build changes remain allowed', () => {
  const pair = wasmFixture();
  for (const role of ['baseline', 'candidate']) for (const index of [0, 1, 2]) {
    rewriteWasmReport(pair[role], index, (report) => setNodeAbi(report, '108'));
  }
  bindWasmReview(pair);
  assert.notDeepEqual(pair.baseline.envelope.build, pair.candidate.envelope.build);
  assert.equal(evaluate(pair).exitCode, 0);
});

test('automatic, unknown and mixed explicit flavors never share a protected baseline', () => {
  for (const flavor of [null, undefined, 'auto', 'other', '__proto__', { toString: null }]) {
    const pair = wasmFixture();
    pair.candidate.envelope.flavor = flavor;
    invalid(pair, /flavor/);
  }
  const baseline = wasmFixture({ flavor: 'scalar' }).baseline;
  const candidate = wasmFixture({ flavor: 'simd' }).candidate;
  invalid({ baseline, candidate }, /flavor/);
});

test('scope, schema and exact three-report cardinality fail closed', () => {
  for (const change of [
    (envelope) => { envelope.scope = 'ndarx-protected-native-comparison-v1'; },
    (envelope) => { envelope.schemaVersion = 2; },
    (envelope) => { envelope.observations.pop(); },
    (envelope) => { envelope.observations.push(structuredClone(envelope.observations[2])); },
    (envelope) => { envelope.extra = true; },
  ]) {
    const pair = wasmFixture();
    change(pair.candidate.envelope);
    invalid(pair);
  }
});

test('complete workload, fixed four pairs and one-thread policy cannot be weakened', () => {
  for (const [field, change] of [
    ['workload', (document) => { document.cases.pop(); }],
    ['workload', (document) => { document.selection.warmupMilliseconds = 1; }],
    ['policy', (document) => { document.observations = 4; }],
    ['policy', (document) => { document.pairsPerObservation = 2; }],
    ['policy', (document) => { document.maximumWithinObservationMadPercent = 6; }],
    ['policy', (document) => { document.maximumAcrossObservationMadPercent = 6; }],
    ['policy', (document) => { document.throughputFloor = 0.8; }],
    ['policy', (document) => { document.measurement.threadMode = 'inherited'; }],
    ['policy', (document) => { document.measurement.threadEnvironment.RAYON_NUM_THREADS = '8'; }],
  ]) {
    const pair = wasmFixture();
    rewriteWasmJson(pair.candidate, field, change);
    invalid(pair);
  }
});

test('original byte sizes, digests, inventory and UTF-8 are all authoritative', () => {
  for (const change of [
    (input) => { input.files.delete('reports/1.json'); },
    (input) => { input.files.set('unreferenced.json', Buffer.from('{}')); },
    (input) => { input.files.set('reports/1.json', Buffer.concat([input.files.get('reports/1.json'), Buffer.from(' ')])); },
    (input) => { input.envelope.observations[0].report.sha256 = 'f'.repeat(64); },
    (input) => { input.envelope.observations[0].report = putWasmFile(input, 'reports/1.json', Buffer.from([0xff])); },
  ]) {
    const pair = wasmFixture();
    change(pair.candidate);
    invalid(pair, /inventory|size|digest|UTF-8/);
  }
});

test('the exact 90 percent boundary passes, and the next lower representable throughput regresses', () => {
  for (const [candidateHz, exitCode] of [[90, 0], [89.99999999999999, 1], [91, 0]]) {
    const result = evaluate(wasmFixture({ candidateHz }));
    assert.equal(result.exitCode, exitCode, result.reasons.join('; '));
  }
});

test('even-pair median rounding cannot conceal a below-floor exact raw median', () => {
  const candidateHz = Array.from({ length: 3 }, () => [89.99999999999999, 89.99999999999999, 90, 90]);
  const result = evaluate(wasmFixture({ candidateHz }));
  assert.equal(result.rows[0].candidate.medianOpsPerSec, 90, 'the displayed floating-point median rounds to the floor');
  assert.equal(result.exitCode, 1, result.reasons.join('; '));
  assert.ok(result.rows.every((row) => row.status === 'regression'));
});

test('every native and Wasm decision row can independently fail without averaging away a regression', () => {
  for (const { name } of WASM_BENCHMARK_CASES) for (const tier of ['native', 'wasm']) {
    const pair = wasmFixture();
    for (let index = 0; index < 3; index += 1) rewriteWasmReport(pair.candidate, index, (report) => setCaseRate(report, name, tier, 89));
    const result = evaluate(pair);
    assert.equal(result.exitCode, 1, result.reasons.join('; '));
    assert.deepEqual(result.rows.filter((row) => row.status === 'regression').map((row) => `${row.caseId}/${row.tier}`), [`${name}/${tier}`]);
  }
});

test('unchanged slowdown cannot substitute for independently regressed native and Wasm throughput', () => {
  const result = evaluate(wasmFixture({ candidateHz: 50 }));
  assert.equal(result.exitCode, 1, result.reasons.join('; '));
  assert.ok(result.rows.every((row) => row.status === 'regression'));
  for (const role of ['baseline', 'candidate']) assert.ok(result.diagnostics[role].flat().every((row) => row.wasmSlowdown === 1));
});

test('within-observation MAD allows exactly five percent and rejects the next higher raw deviation', () => {
  const stable = Array.from({ length: 3 }, () => [95, 95, 105, 105]);
  assert.equal(evaluate(wasmFixture({ candidateHz: stable })).exitCode, 0);
  const unstable = Array.from({ length: 3 }, () => [94.99999999999999, 94.99999999999999, 105.00000000000001, 105.00000000000001]);
  const result = invalid(wasmFixture({ candidateHz: unstable }), /MAD/);
  assert.ok(result.rows.every((row) => row.status === 'unstable'));
});

test('across-observation MAD has the same exact five-percent boundary on either side', () => {
  assert.equal(evaluate(wasmFixture({ candidateHz: [95, 100, 105] })).exitCode, 0);
  for (const role of ['baseline', 'candidate']) invalid(wasmFixture({ [`${role}Hz`]: [94.99999999999999, 100, 105.00000000000001] }), /MAD/);
});

test('invalid noise dominates another row regression but retains every decision row', () => {
  const pair = wasmFixture({ candidateNativeHz: Array.from({ length: 3 }, () => [80, 90, 110, 120]), candidateWasmHz: 50 });
  const result = invalid(pair, /MAD/);
  assert.equal(result.rows.length, 14);
  assert.ok(result.rows.some((row) => row.status === 'regression'));
  assert.ok(result.rows.some((row) => row.status === 'unstable'));
});

test('raw pair cardinality, ordering, worker success and operation values are validated before statistics', () => {
  for (const change of [
    (report) => { report.schemaVersion = 3; },
    (report) => { report.samples.pop(); },
    (report) => { report.samples[1].order = 'native->wasm'; },
    (report) => { report.samples[0].sample = 2; },
    (report) => { report.samples[0].native.loadedTier = 'wasm'; },
    (report) => { report.samples[0].native.execution.status = 1; },
    (report) => { report.samples[0].wasm.execution.signal = 'SIGTERM'; },
    (report) => { delete report.samples[0].wasm.results.add_100K; },
    (report) => { report.samples[0].wasm.results.add_100K.opsPerSec = 0; },
    (report) => { report.samples[0].wasm.results.add_100K.meanMs = -1; },
    (report) => { report.samples[0].wasm.results.add_100K.iterations = 0; },
    (report) => { report.samples[0].wasm.results.add_100K.opsPerSec *= 2; },
    (report) => { report.samples[0].wasm.selection.targetMilliseconds = 1; },
    (report) => { report.rows[0].wasm.opsPerSec *= 2; },
  ]) {
    const pair = wasmFixture();
    rewriteWasmReport(pair.candidate, 0, change);
    invalid(pair);
  }
});

test('identity, selected module and complete stable closure must agree in every worker', () => {
  for (const change of [
    (report) => { report.samples[3].wasm.artifactProvenance.bindingBuildIdentity = 'f'.repeat(40); },
    (report) => { report.samples[2].native.artifactProvenance.nativeArtifact.sha256 = 'f'.repeat(64); },
    (report) => { report.samples[1].wasm.runtime.backend.wasmFlavor = 'simd'; },
    (report) => { report.samples[2].wasm.artifactProvenance.loadedWasmArtifacts[1].sha256 = 'f'.repeat(64); },
    (report) => { report.samples[3].native.artifactProvenance.loadedJavaScriptArtifacts = []; },
    (report) => { report.samples[0].wasm.artifactProvenance.loadedJavaScriptArtifacts[0].sizeBytes += 1; },
    (report) => { report.claimEligibility = { eligible: true, reasons: [] }; },
    (report) => { report.artifactProvenance.sourceArtifactMatch = 'not-established'; },
  ]) {
    const pair = wasmFixture();
    rewriteWasmReport(pair.candidate, 0, change);
    invalid(pair);
  }
});

test('portable build descriptors bind both selected Wasm files and their sizes without absolute paths', () => {
  for (const change of [
    (build) => { build.wasmArtifacts.pop(); },
    (build) => { build.wasmArtifacts[0].path = '/temporary/unsupported'; },
    (build) => { build.wasmArtifacts[0].relativePath = '../outside.js'; },
    (build) => { build.wasmArtifacts[0].sha256 = 'f'.repeat(64); },
    (build) => { build.wasmArtifacts[1].sizeBytes += 1; },
    (build) => { build.wasmArtifacts.reverse(); },
  ]) {
    const pair = wasmFixture();
    change(pair.candidate.envelope.build);
    invalid(pair);
  }
});

test('one candidate may change retained native and Wasm builds when all of its observations agree', () => {
  const pair = wasmFixture();
  for (let index = 0; index < 3; index += 1) rewriteWasmReport(pair.candidate, index, (report) => {
    visit(report, (object) => {
      if (object.sha256 === '1'.repeat(64)) object.sha256 = '6'.repeat(64);
      if (object.sha256 === '2'.repeat(64)) object.sha256 = '7'.repeat(64);
    });
  });
  pair.candidate.envelope.build = protectedWasmBuild(reports(pair.candidate)[0]);
  assert.equal(evaluate(pair).exitCode, 0);
  assert.notEqual(pair.candidate.envelope.build.nativeArtifactSha256, pair.baseline.envelope.build.nativeArtifactSha256);
});

test('one report cannot switch native byte size while declaring the same build digests', () => {
  const pair = wasmFixture();
  rewriteWasmReport(pair.candidate, 1, (report) => visit(report, (object) => {
    if (object.sha256 === '1'.repeat(64)) object.sizeBytes += 1;
  }));
  invalid(pair, /artifact details/);
});

test('parent and all worker host/thread declarations must match the separately reviewed host', () => {
  for (const change of [
    (report) => { report.environment.cpuModel = 'another CPU'; },
    (report) => { report.samples[2].native.environment.cpuModel = 'another CPU'; },
    (report) => { report.samples[2].wasm.environment.threadEnvironment.RAYON_NUM_THREADS = '8'; },
    (report) => { report.samples[1].wasm.environment.compilerMetadata.declarations.RUSTFLAGS = '-different'; },
  ]) {
    const pair = wasmFixture();
    rewriteWasmReport(pair.candidate, 0, change);
    invalid(pair, /host|environment|thread|Rust|compiler|policy/i);
  }
  const pair = wasmFixture();
  rewriteWasmJson(pair.candidate, 'hostProfile', (host) => { host.environment.rustc = 'unavailable'; });
  invalid(pair, /host|available|rustc/i);
});

test('native/Wasm worker paths cannot escape or disagree with the selected isolated consumer', () => {
  for (const change of [
    (report) => { report.samples[0].native.artifactProvenance.nativeArtifact.path = '/outside/native.node'; },
    (report) => { report.samples[3].wasm.artifactProvenance.loadedWasmArtifacts[0].path = '/outside/module.js'; },
    (report) => { report.samples[2].wasm.artifactProvenance.loadedJavaScriptArtifacts[0].path = '/outside/index.js'; },
    (report) => { report.artifactProvenance.flavorIsolation.sourcePackageRoot += '\0invalid'; },
    (report) => { rebaseRoots(report, report.artifactProvenance.packageRoot, report.artifactProvenance.packageRoot); },
    (report) => { rebaseRoots(report, '/temporary/ancestor', '/temporary/ancestor/isolated'); },
  ]) {
    const pair = wasmFixture();
    rewriteWasmReport(pair.candidate, 0, change);
    invalid(pair, /path|root|consumer|source|artifact|package/i);
  }
});

test('each report and both sides must use distinct original and isolated consumer declarations', () => {
  for (const reusedRole of ['candidate', 'baseline']) {
    const pair = wasmFixture();
    const original = reports(pair[reusedRole])[0].artifactProvenance;
    rewriteWasmReport(pair.candidate, reusedRole === 'candidate' ? 1 : 0, (report) =>
      rebaseRoots(report, original.flavorIsolation.sourcePackageRoot, original.packageRoot));
    invalid(pair, /distinct.*consumer/);
  }
});

test('touching worker intervals and later OS PID reuse remain valid distinct execution declarations', () => {
  const pair = wasmFixture();
  for (let index = 0; index < 3; index += 1) rewriteWasmReport(pair.candidate, index, (report) => {
    for (const sample of report.samples) for (const tier of ['native', 'wasm']) sample[tier].execution.pid = 123;
  });
  const result = evaluate(pair);
  assert.equal(result.exitCode, 0, result.reasons.join('; '));
});

test('worker execution declarations cannot overlap, escape the observation or finish after report generation', () => {
  for (const change of [
    (report) => { report.samples[0].wasm.execution.startedAt = report.samples[0].native.execution.startedAt; },
    (report) => { report.samples[0].native.execution.startedAt = '2026-09-04T00:00:00.000Z'; },
    (report) => { report.samples[3].native.execution.completedAt = new Date(Date.parse(report.generatedAt) + 1).toISOString(); },
    (report) => { report.samples[0].native.execution.completedAt = report.samples[0].native.execution.startedAt; },
  ]) {
    const pair = wasmFixture();
    rewriteWasmReport(pair.candidate, 0, change);
    invalid(pair, /execution|interval|timestamp|observation|duration/i);
  }
});

test('observation UUID, digest and interval ownership remains mandatory', () => {
  for (const change of [
    (pair) => { pair.candidate.envelope.observations[1].id = pair.candidate.envelope.observations[0].id; },
    (pair) => { pair.candidate.envelope.observations[0].id = pair.baseline.envelope.observations[0].id; },
    (pair) => { pair.candidate.envelope.observations[1].startedAt = pair.candidate.envelope.observations[0].completedAt; },
    (pair) => { pair.candidate.envelope.observations[1].report.sha256 = pair.candidate.envelope.observations[0].report.sha256; },
  ]) {
    const pair = wasmFixture();
    change(pair);
    invalid(pair, /distinct|duplicate|interval|observation/);
  }
});

test('reviewed inventory, chronology and shared policy identities cannot be substituted', () => {
  for (const [role, field, change] of [
    ['baseline', 'baselineReview', (review) => { review.evidenceSha256 = 'f'.repeat(64); }],
    ['baseline', 'baselineReview', (review) => { review.reviewedAt = '2026-09-01T00:00:00.000Z'; }],
    ['candidate', 'baselineReview', (review) => { review.id = 'another-review'; }],
    ['candidate', 'hostProfile', (host) => { host.reviewedAt = '2026-09-06T00:00:00.000Z'; }],
    ['candidate', 'hostProfile', (host) => { host.procedure.thermal = 'another accepted procedure'; }],
  ]) {
    const pair = wasmFixture();
    rewriteWasmJson(pair[role], field, change);
    invalid(pair, /review|predates|identity/);
  }
});

test('statistics helpers reject incomplete reports and invalid raw throughput instead of inventing zero noise', () => {
  const input = reports(wasmFixture().candidate);
  assert.equal(summarizeProtectedWasmReports(input, 'add_100K', 'wasm').stable, true);
  for (const args of [[input.slice(0, 2), 'add_100K', 'wasm'], [input, 'unknown', 'wasm'], [input, 'add_100K', 'other']]) {
    assert.throws(() => summarizeProtectedWasmReports(...args), /statistics/);
  }
  for (const value of [0, -1, NaN, Infinity, undefined, '100']) {
    const changed = structuredClone(input);
    changed[0].samples[0].native.results.add_100K.opsPerSec = value;
    assert.throws(() => summarizeProtectedWasmReports(changed, 'add_100K', 'native'), /finite and positive/);
  }
});

test('rehashing a modified baseline requires a fresh matching review subject', () => {
  const pair = wasmFixture();
  rewriteWasmReport(pair.baseline, 0, (report) => { report.testFixture = 'different original report bytes'; });
  invalid(pair, /reviewed Wasm baseline evidence/);
  bindWasmReview(pair);
  assert.equal(evaluate(pair).exitCode, 0);
});
