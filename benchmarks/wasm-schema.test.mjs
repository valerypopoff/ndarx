import assert from 'node:assert/strict';
import test from 'node:test';
import { assessArtifactClaimProvenance } from '../scripts/artifact-provenance.mjs';
import { FIXTURE_SOURCE_REVISION, fixtureBuildIdentity, wasmEvidenceFixture } from '../tests/support/candidate-observation-fixture.mjs';
import { wasmSelection } from './wasm-report-worker.mjs';
import { summarizeWasmSamples } from './wasm-report.mjs';
import { WASM_HOST_FIELDS, WASM_REPORT_SCHEMA, validateRetainedWasmEvidenceReport,
  validateWasmEvidenceReport, validateWasmHostEnvironment, validateWasmWorkerEvidence } from './wasm-schema.mjs';

const context = { sourceRevision: FIXTURE_SOURCE_REVISION, packageIdentity: { name: 'ndarx', version: '0.1.0-alpha.2' },
  manifestSha256: 'b'.repeat(64), buildIdentity: fixtureBuildIdentity() };
const fixture = (options = {}) => structuredClone(wasmEvidenceFixture({ ...context, ...options }));
const runs = (report) => report.samples.flatMap((sample) => sample.order.split('->').map((tier) => sample[tier]));
const invalid = (mutate, pattern, options) => {
  const report = fixture(options);
  mutate(report);
  assert.match(validateWasmEvidenceReport(report).join('; '), pattern);
};
const deriveClaims = (report) => {
  const raw = report.artifactProvenance;
  const assessment = assessArtifactClaimProvenance({ packageMode: raw.packageMode,
    sourceRevision: report.source.gitRevision, worktreeDirty: report.source.worktreeDirty,
    releaseProvenance: raw.releaseProvenance, nativeBuildIdentity: raw.nativeBuildIdentity, wasmBuildIdentity: raw.wasmBuildIdentity,
    javascriptIdentity: { established: raw.javascriptIdentityReason === null && raw.javascriptBuildIdentity !== null,
      reason: raw.javascriptIdentityReason, closureKind: 'stable', sidecar: { sourceRevision: raw.javascriptBuildIdentity } },
    bindingMatchesJavaScript: raw.javascriptBuildIdentity !== null
      && raw.nativeBuildIdentity === raw.javascriptBuildIdentity && raw.wasmBuildIdentity === raw.javascriptBuildIdentity,
  });
  raw.sourceArtifactMatch = assessment.sourceArtifactMatch;
  raw.sourceArtifactMatchComponents = assessment.sourceArtifactMatchComponents;
  const reasons = [...assessment.claimEligibility.reasons,
    ...(report.selection.caseSet === 'full' ? [] : ['subset-case-selection']),
    ...(report.selection.timingMode === 'default' ? [] : ['custom-timing-policy']),
    ...(Object.hasOwn(report.selection, 'wasmFlavor') ? ['explicit-wasm-flavor-selection'] : [])];
  report.claimEligibility = { eligible: reasons.length === 0, reasons };
};

test('schema 4 accepts the automatic profile and each explicitly isolated flavor', () => {
  assert.equal(WASM_REPORT_SCHEMA, 4);
  for (const flavor of [null, 'scalar', 'simd', 'relaxed-simd']) {
    const report = fixture({ flavor });
    assert.deepEqual(validateWasmEvidenceReport(report), [], flavor);
    assert.deepEqual(validateRetainedWasmEvidenceReport(report, context, { flavor }), [], flavor);
    for (const run of runs(report)) assert.deepEqual(validateWasmWorkerEvidence(run), []);
  }
});

test('alpha automatic selection and exact protected flavor are distinct immutable retained profiles', () => {
  const automatic = fixture();
  const scalar = fixture({ flavor: 'scalar' });
  assert.match(validateRetainedWasmEvidenceReport(scalar, context).join(';'), /expected flavor/);
  assert.match(validateRetainedWasmEvidenceReport(automatic, context, { flavor: 'scalar' }).join(';'), /expected flavor/);
  assert.match(validateRetainedWasmEvidenceReport(scalar, context, { flavor: 'simd' }).join(';'), /expected flavor/);
  assert.match(validateRetainedWasmEvidenceReport(automatic, { ...context, sourceRevision: 'c'.repeat(40) }).join(';'), /candidate revision/);
  assert.match(validateRetainedWasmEvidenceReport(automatic, { ...context, manifestSha256: 'c'.repeat(64) }).join(';'), /candidate release manifest/);
  const stableOnly = { ...context, buildIdentity: { javascriptClosures: { stable: context.buildIdentity.javascriptClosures.stable } } };
  assert.deepEqual(validateRetainedWasmEvidenceReport(automatic, stableOnly), []);
  stableOnly.buildIdentity.javascriptClosures.stable = { ...stableOnly.buildIdentity.javascriptClosures.stable, fileCount: 2 };
  assert.match(validateRetainedWasmEvidenceReport(automatic, stableOnly).join(';'), /stable closure/);
});

test('old schema and missing mandatory provenance cannot masquerade as current evidence', () => {
  invalid((report) => { report.schemaVersion = 3; }, /schema/);
  for (const key of ['nativeArtifact', 'loadedJavaScriptArtifacts', 'loadedJavaScriptClosure']) {
    invalid((report) => { delete report.samples[0].native.artifactProvenance[key]; }, /provenance.*fields/);
  }
  invalid((report) => { delete report.samples[0].native.execution; }, /execution/);
  invalid((report) => { report.samples[0].native.artifactProvenance.packageMode = 'retained-package'; }, /package mode/);
});

test('generic diagnostics preserve subset/custom/two-pair behavior without alpha eligibility', () => {
  const report = fixture();
  report.selection = wasmSelection({ caseIds: ['sum_all_1M', 'add_100K'], targetMs: 20 });
  report.samples = report.samples.slice(0, 2);
  report.policy.samples = 2;
  report.environment.policy.samples = 2;
  for (const run of runs(report)) {
    run.selection = structuredClone(report.selection);
    run.environment.policy.warmupMilliseconds = 20;
    run.results = Object.fromEntries(report.selection.selectedCaseIds.map((name) => [name, { ...run.results[name], iterations: 2 }]));
  }
  report.rows = summarizeWasmSamples(report.samples);
  deriveClaims(report);
  assert.deepEqual(validateWasmEvidenceReport(report), []);
  assert.match(validateRetainedWasmEvidenceReport(report, context).join(';'), /every case with the default timing/);
  report.claimEligibility = { eligible: true, reasons: [] };
  assert.match(validateWasmEvidenceReport(report).join(';'), /derived diagnostic claim eligibility/);
});

test('generic checkout diagnostics permit honest unknown build provenance', () => {
  const report = fixture();
  report.source = { gitRevision: null, worktreeDirty: true };
  Object.assign(report.artifactProvenance, { packageMode: 'checkout', releaseProvenance: null,
    nativeBuildIdentity: null, wasmBuildIdentity: null, bindingIdentityMatches: false,
    javascriptBuildIdentity: null, javascriptIdentityReason: 'javascript-build-identity-missing' });
  for (const run of runs(report)) {
    Object.assign(run.artifactProvenance, { packageMode: 'checkout', bindingBuildIdentity: null,
      javascriptBuildIdentity: null, javascriptIdentityReason: 'javascript-build-identity-missing' });
    run.runtime.package.buildIdentity = null;
  }
  report.runtime = { native: structuredClone(report.samples[0].native.runtime), wasm: structuredClone(report.samples[0].wasm.runtime) };
  deriveClaims(report);
  assert.deepEqual(validateWasmEvidenceReport(report), []);
  assert.equal(report.claimEligibility.eligible, false);
  assert.match(validateRetainedWasmEvidenceReport(report, context).join(';'), /candidate revision/);
});

test('explicit checkout diagnostics truthfully use package-root workers and allow empty auxiliary copies', () => {
  const report = fixture({ flavor: 'simd' });
  Object.assign(report.artifactProvenance, { packageMode: 'checkout', releaseProvenance: null });
  report.artifactProvenance.flavorIsolation.copiedArtifacts.push({ relativePath: 'README.md', sha256: 'c'.repeat(64), sizeBytes: 0 });
  report.artifactProvenance.flavorIsolation.copiedArtifacts.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  deriveClaims(report);
  assert.deepEqual(validateWasmEvidenceReport(report), []);
  assert.ok(runs(report).every((run) => run.artifactProvenance.packageMode === 'package-root'));
  report.samples[0].native.artifactProvenance.nativeArtifact.sizeBytes = 0;
  assert.match(validateWasmEvidenceReport(report).join(';'), /sizeBytes is out of bounds/);
});

test('worker rates must be reciprocal and satisfy each complete declared timed window', () => {
  invalid((report) => { report.samples[0].native.results.add_100K.opsPerSec *= 2; }, /reciprocal/);
  invalid((report) => { report.samples[0].native.results.add_100K.iterations = 64; }, /shorter than/);
  for (const value of [0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    invalid((report) => { report.samples[0].native.results.add_100K.iterations = value; }, /timing is invalid/);
  }
  invalid((report) => { report.samples[0].native.results.add_100K.iterations = Number.MAX_SAFE_INTEGER; }, /timed windows exceed/);
  invalid((report) => {
    const run = report.samples[0].native;
    run.execution.completedAt = new Date(Date.parse(run.execution.startedAt) + 1).toISOString();
    run.timestamp = run.execution.completedAt;
  }, /timed windows exceed/);
});

test('tiny valid rates do not permit a large relative reciprocal discrepancy', () => {
  const run = fixture().samples[0].native;
  run.execution.startedAt = '0001-01-01T00:00:00.000Z';
  run.execution.completedAt = '4000-01-01T00:00:00.000Z';
  for (const result of Object.values(run.results)) Object.assign(result, { meanMs: 1e13, opsPerSec: 1e-10, iterations: 1 });
  assert.deepEqual(validateWasmWorkerEvidence(run), []);
  run.results.add_100K.opsPerSec = 9.95e-11;
  assert.match(validateWasmWorkerEvidence(run).join(';'), /reciprocal/);
});

test('all summary statistics are recomputed from raw samples', () => {
  invalid((report) => { report.rows[0].native.madPercent = 1e-13; }, /does not match raw samples/);
  for (const tier of ['native', 'wasm']) invalid((report) => { report.rows[0][tier].madPercent = -1e-13; }, /numeric domain/);
  invalid((report) => { report.rows[0].wasmSlowdownMadPercent = -1e-13; }, /numeric domain/);
  for (const key of ['opsPerSec', 'meanMs', 'madPercent']) {
    for (const tier of ['native', 'wasm']) invalid((report) => { report.rows[0][tier][key] += 1; }, /does not match raw samples/);
  }
  for (const key of ['wasmSlowdown', 'wasmSlowdownMadPercent']) invalid((report) => { report.rows[0][key] += 1; }, /slowdown does not match/);
  invalid((report) => { report.rows.reverse(); }, /case inventory/);
  invalid((report) => { report.rows[1] = report.rows[0]; }, /case inventory/);
});

test('canonical pair ordering, successful receipts, and nonoverlapping worker intervals are required', () => {
  invalid((report) => { report.samples[1].order = 'native->wasm'; }, /counterbalanced direction/);
  invalid((report) => { report.samples[0].wasm.execution.startedAt = report.samples[0].native.execution.startedAt; }, /overlap/);
  invalid((report) => { report.samples[0].native.execution.status = 1; }, /successful owned process/);
  invalid((report) => { report.samples[0].native.execution.signal = 'SIGTERM'; }, /successful owned process/);
  invalid((report) => { report.samples[0].native.execution.pid = 0; }, /successful owned process/);
  invalid((report) => { report.samples[0].native.execution.startedAt = '2026-08-26'; }, /canonical ISO timestamp/);
  invalid((report) => { report.samples[0].native.timestamp = report.generatedAt; }, /outside its execution/);
  invalid((report) => { report.generatedAt = report.samples[0].native.timestamp; }, /predates the final worker/);
  const report = fixture();
  for (const run of runs(report)) run.execution.pid = 2000;
  assert.deepEqual(validateWasmEvidenceReport(report), [], 'PID reuse in distinct touching intervals remains legal');
});

test('raw worker case inventories and declared selection must agree in canonical execution order', () => {
  invalid((report) => { delete report.samples[0].native.results.add_100K; }, /case inventory/);
  invalid((report) => { report.samples[0].native.results = Object.fromEntries(Object.entries(report.samples[0].native.results).reverse()); }, /execution order/);
  invalid((report) => { report.samples[0].native.selection = wasmSelection({ caseIds: ['add_100K'] }); }, /worker selection/);
  invalid((report) => { report.selection.timingMode = 'custom'; }, /canonical case selection/);
});

test('physical artifacts and recomputed JavaScript closure bind every sample and tier', () => {
  invalid((report) => { report.samples[3].native.artifactProvenance.nativeArtifact.sha256 = 'd'.repeat(64); }, /descriptors across samples/);
  invalid((report) => { report.samples[3].wasm.artifactProvenance.loadedWasmArtifacts[1].sizeBytes += 1; }, /descriptors across samples/);
  invalid((report) => { report.samples[0].native.artifactProvenance.loadedJavaScriptArtifacts[0].sha256 = 'd'.repeat(64); }, /complete stable JavaScript closure/);
  invalid((report) => { report.samples[0].native.artifactProvenance.loadedJavaScriptClosure.fileCount = 2; }, /complete stable JavaScript closure/);
  invalid((report) => { report.artifacts[0].sha256 = 'd'.repeat(64); }, /physical artifact mirrors/);
  invalid((report) => { report.samples[0].wasm.artifactProvenance.loadedNativeArtifacts = ['/temporary/stray.node']; }, /native inventory/);
});

test('artifact paths cannot alias, escape, swap flavors, or target another native platform', () => {
  invalid((report) => {
    const artifact = report.samples[0].native.artifactProvenance.loadedJavaScriptArtifacts[0];
    artifact.relativePath = 'index.json'; artifact.path += 'on';
  }, /must be .js modules/);
  for (const relativePath of ['../index.js', 'a//index.js', './index.js', 'a/../index.js', 'index.js\0', 'CON.js', 'C:index.js']) {
    invalid((report) => { report.samples[0].native.artifactProvenance.loadedJavaScriptArtifacts[0].relativePath = relativePath; }, /portable literal relative path/);
  }
  invalid((report) => { report.samples[0].native.artifactProvenance.nativeArtifact.path = '/temporary/package/ndarx.darwin-x64.node'; }, /native artifact target path/);
  invalid((report) => { report.samples[0].wasm.artifactProvenance.loadedWasmArtifacts.reverse(); }, /module\/binary path order/);
  invalid((report) => { report.samples[0].wasm.runtime.backend.wasmFlavor = 'simd'; }, /requested and loaded Wasm flavor/, { flavor: 'scalar' });
  invalid((report) => { report.samples[0].wasm.artifactProvenance.loadedWasmArtifacts[0].path = '/temporary/elsewhere.js'; }, /resolved path/);
});

test('runtime, host, compiler declarations, and thread metadata must mirror the owning process', () => {
  invalid((report) => { report.samples[0].native.runtime.package.version = '9.9.9'; }, /runtime package identity/);
  invalid((report) => { report.samples[0].native.runtime.runtime.node = 'v22.0.0'; }, /engine mismatch/);
  invalid((report) => { report.samples[0].native.environment.cpuModel = 'different CPU'; }, /host conditions mismatch \(sample 1, native\): cpuModel$/);
  invalid((report) => {
    report.environment.rustc = 'unavailable';
    report.environment.rustHost = 'unavailable';
  }, /host conditions mismatch \(sample 1, native\): rustc, rustHost$/);
  invalid((report) => { report.samples[1].wasm.environment.rustc = '1.94.0'; },
    /host conditions mismatch \(sample 2, wasm\): rustc$/);
  invalid((report) => { report.samples[3].wasm.runtime.runtime.modules = 'other ABI'; }, /runtime across samples/);
  invalid((report) => {
    for (const sample of report.samples) sample.wasm.runtime.runtime.modules = 'other ABI';
    report.runtime.wasm.runtime.modules = 'other ABI';
  }, /shared Node runtime and ABI/);
  invalid((report) => {
    for (const sample of report.samples) sample.wasm.runtime.platform.target = 'linux-x64-musl';
    report.runtime.wasm.platform.target = 'linux-x64-musl';
  }, /shared platform target/);
  invalid((report) => { report.samples[0].native.environment.compilerMetadata.declarations.RUSTFLAGS = '-C opt-level=0'; }, /collector Rust flags/);
  invalid((report) => { report.samples[0].native.environment.threadEnvironment.OMP_NUM_THREADS = '2'; }, /thread environment/);
  invalid((report) => { report.policy.threadMode = '01'; }, /positive safe decimal integer/);
  invalid((report) => { report.environment.policy.samples = 2; }, /parent measurement policy/);
  const host = Object.fromEntries(WASM_HOST_FIELDS.map((key) => [key, fixture().environment[key]]));
  assert.deepEqual(validateWasmHostEnvironment(host, { requireAvailable: true }), []);
  host.rustc = 'unavailable';
  assert.deepEqual(validateWasmHostEnvironment(host), []);
  assert.match(validateWasmHostEnvironment(host, { requireAvailable: true }).join(';'), /must be available/);
});

test('explicit flavor isolation binds source provenance and exact copied loaded bytes', () => {
  const options = { flavor: 'relaxed-simd' };
  invalid((report) => { delete report.artifactProvenance.flavorIsolation; }, /flavor isolation/, options);
  invalid((report) => { report.artifactProvenance.flavorIsolation.sourcePackageRoot = report.artifactProvenance.packageRoot; }, /separate isolated package/, options);
  invalid((report) => { report.artifactProvenance.releaseProvenance.path = `${report.artifactProvenance.packageRoot}/benchmark-release-provenance.json`; }, /source path/, options);
  invalid((report) => { report.artifactProvenance.flavorIsolation.copiedArtifacts.find((entry) => entry.relativePath === 'dist/index.js').sha256 = 'd'.repeat(64); }, /copied artifact descriptor/, options);
  invalid((report) => { report.artifactProvenance.flavorIsolation.copiedArtifacts.push({ relativePath: 'wasm-dist/ndarx_wasm.js', sha256: 'c'.repeat(64), sizeBytes: 1 }); }, /unselected Wasm flavor/, options);
  invalid((report) => { const entries = report.artifactProvenance.flavorIsolation.copiedArtifacts; entries.push({ ...entries[0], relativePath: entries[0].relativePath.toUpperCase() }); }, /aliased paths/, options);
  invalid((report) => { report.artifactProvenance.flavorIsolation = fixture(options).artifactProvenance.flavorIsolation; }, /automatic flavor evidence/);
});

test('retained archive identity and derived source claims cannot be independently forged', () => {
  invalid((report) => { report.artifactProvenance.releaseProvenance.archives[1].name = 'ndarx-darwin-x64'; }, /retained archive names/);
  invalid((report) => { report.artifactProvenance.releaseProvenance.manifestSha256 = 'invalid'; }, /digests/);
  invalid((report) => { report.artifactProvenance.sourceArtifactMatchComponents.worktreeClean = false; }, /source\/artifact components/);
  invalid((report) => { report.source.worktreeDirty = true; }, /derived diagnostic claim eligibility/);
  invalid((report) => { report.claimEligibility.eligible = false; }, /derived diagnostic claim eligibility/);
});
