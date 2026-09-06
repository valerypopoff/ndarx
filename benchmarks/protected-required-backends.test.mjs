import assert from 'node:assert/strict';
import test from 'node:test';
import { javascriptClosureMetadata } from '../scripts/artifact-provenance.mjs';
import { requiredBackendsFixture, rewriteBackendWasm, backendPolicyBytes, backendPolicyDigest, bindBackendComparisonConsumers } from '../tests/support/protected-required-backends-fixture.mjs';
import { put, encode, bindReview } from '../tests/support/protected-evidence-fixture.mjs';
import { rewriteComparison } from '../tests/support/protected-required-scopes-fixture.mjs';
import { bindWasmReview } from '../tests/support/protected-wasm-fixture.mjs';
import { evaluateProtectedWasmEvidence, verifyProtectedWasmEvidenceBytes } from './protected-wasm-schema.mjs';
import { verifyProtectedEvidenceBytes } from './protected-baseline-schema.mjs';
import { verifyProtectedMemoryEvidenceBytes } from './protected-memory-schema.mjs';
import { evaluateProtectedRequiredBackends, readProtectedRequiredBackendPolicy, PROTECTED_REQUIRED_BACKENDS_SCOPE,
  validateRequiredBackendConditions, validateRequiredBackendObservations } from './protected-required-backends.mjs';

function invalid(input, pattern) {
  const result = evaluateProtectedRequiredBackends(input);
  assert.equal(result.exitCode, 2, result.reasons.join('; '));
  assert.equal(result.status, 'invalid');
  assert.equal(result.acceptanceEstablished, false);
  assert.match(result.reasons.join('; '), pattern);
  return result;
}
function changePolicy(input, edit) {
  edit(input.policy);
  input.policyBytes = backendPolicyBytes(input.policy);
  input.policySha256 = backendPolicyDigest(input.policyBytes);
}
function assertWasmPass(pair) {
  const result = evaluateProtectedWasmEvidence(pair.baseline, pair.candidate);
  assert.equal(result.exitCode, 0, result.reasons.join('; '));
}
function verifiedSide(input, role = 'baseline') {
  return {
    comparison: verifyProtectedEvidenceBytes(input.comparison[role].envelope, input.comparison[role].files),
    memory: verifyProtectedMemoryEvidenceBytes(input.memory[role].envelope, input.memory[role].files),
    flavors: [...input.wasm.values()].map((pair) => verifyProtectedWasmEvidenceBytes(pair[role].envelope, pair[role].files)),
  };
}

test('explicit nonempty flavor subsets compose original native and flavor evidence without implying undeclared coverage', () => {
  for (const flavors of [['scalar'], ['simd'], ['relaxed-simd'], ['scalar', 'relaxed-simd'], ['scalar', 'simd', 'relaxed-simd']]) {
    const input = requiredBackendsFixture({ flavors });
    const before = structuredClone(input.entries);
    const result = evaluateProtectedRequiredBackends(input);
    assert.equal(result.exitCode, 0, result.reasons.join('; '));
    assert.equal(result.scope, PROTECTED_REQUIRED_BACKENDS_SCOPE);
    assert.equal(result.scopes.length, 2 + flavors.length);
    assert.deepEqual(result.requiredWasmFlavors, flavors);
    assert.equal(result.acceptanceEstablished, false);
    assert.deepEqual(result.policy, { sha256: input.policySha256, sizeBytes: input.policyBytes.length });
    assert.deepEqual(structuredClone(input.entries), before);
    assert.deepEqual(evaluateProtectedRequiredBackends({ ...input, entries: [...input.entries].reverse() }), result);
  }
});

test('policy must be original bounded UTF-8 bytes bound to an explicit digest', () => {
  const input = requiredBackendsFixture();
  for (const malformed of [undefined, null, [], 1, 'verdict']) assert.equal(evaluateProtectedRequiredBackends(malformed).exitCode, 2);
  for (const bytes of [null, {}, [], '', Buffer.alloc(0), Buffer.alloc(1024 * 1024 + 1)]) {
    invalid({ ...input, policyBytes: bytes }, /original bounded/);
  }
  for (const hash of [null, '', 'F'.repeat(64), 'f'.repeat(63)]) invalid({ ...input, policySha256: hash }, /digest must/);
  invalid({ ...input, policySha256: 'f'.repeat(64) }, /digest mismatch/);
  for (const bytes of [Buffer.from('{'), Buffer.from([0xff]),
    Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), input.policyBytes])]) {
    invalid({ ...input, policyBytes: bytes, policySha256: backendPolicyDigest(bytes) }, /valid UTF-8 JSON/);
  }
});

test('policy rejects optional native scopes, undeclared defaults, duplicate/unsupported/noncanonical flavors and extra fields', () => {
  for (const edit of [
    (p) => { p.requiredWasmFlavors = []; }, (p) => { delete p.requiredWasmFlavors; },
    (p) => { p.requiredWasmFlavors = ['scalar', 'scalar']; }, (p) => { p.requiredWasmFlavors = ['auto']; },
    (p) => { p.requiredWasmFlavors = ['simd', 'scalar']; }, (p) => { p.requiredNativeScopes.pop(); },
    (p) => { p.schemaVersion = 2; }, (p) => { p.optional = true; },
  ]) {
    const input = requiredBackendsFixture(); changePolicy(input, edit);
    invalid(input, /required|unsupported/);
  }
  const input = requiredBackendsFixture();
  const policy = readProtectedRequiredBackendPolicy(input.policyBytes, input.policySha256);
  policy.requiredWasmFlavors.push('auto');
  assert.equal(evaluateProtectedRequiredBackends(input).exitCode, 0, 'returned policy must not mutate its original bytes');
});

test('every exact scope/flavor is mandatory and saved passing verdicts are never inputs', () => {
  const input = requiredBackendsFixture({ flavors: ['scalar', 'simd'] });
  for (const entries of [null, [], input.entries.slice(0, -1), [...input.entries, input.entries[0]]]) invalid({ ...input, entries }, /exactly the required/);
  invalid({ ...input, entries: [...input.entries.slice(0, -1), input.entries[2]] }, /duplicate required backend flavor/);
  const extra = structuredClone(input.entries); extra[3].flavor = 'relaxed-simd';
  invalid({ ...input, entries: extra }, /undeclared/);
  const mislabeled = structuredClone(input.entries); mislabeled[2].flavor = 'simd';
  invalid({ ...input, entries: mislabeled }, /baseline flavor mismatch/);
  const missing = structuredClone(input.entries); delete missing[2].candidate.files;
  missing[2].candidate.verdict = { exitCode: 0, acceptanceEstablished: true };
  invalid({ ...input, entries: missing }, /files must be a Map/);
});

test('all original decisions are reevaluated and invalidity dominates regressions across any backend', () => {
  for (const options of [
    { timing: [89, 89, 89] }, { memoryOptions: { candidatePeak: 111 } },
    { wasmOptions: { scalar: { candidateNativeHz: 89 } } }, { wasmOptions: { simd: { candidateWasmHz: 89 } } },
  ]) {
    const result = evaluateProtectedRequiredBackends(requiredBackendsFixture({ flavors: ['scalar', 'simd'], ...options }));
    assert.equal(result.exitCode, 1, result.reasons.join('; '));
    assert.equal(result.status, 'regression'); assert.equal(result.scopes.length, 4);
  }
  const input = requiredBackendsFixture({ flavors: ['scalar', 'simd'], timing: [89, 89, 89],
    wasmOptions: { simd: { candidateHz: [80, 100, 120] } } });
  const result = invalid(input, /MAD|unstable/);
  assert.deepEqual(result.scopes.map((scope) => scope.exitCode), [1, 0, 0, 2]);
});

test('all selected candidate flavors must share the native build/archive identity and byte size', () => {
  for (const [edit, pattern] of [
    [(r) => { r.artifactProvenance.nativeArtifact.sha256 = 'e'.repeat(64); }, /nativeArtifactSha256 mismatch/],
    [(r) => { r.artifactProvenance.nativeArtifact.sizeBytes += 1; }, /native artifact size mismatch/],
    [(r) => { r.artifactProvenance.releaseProvenance.manifestSha256 = 'e'.repeat(64); }, /releaseManifestSha256 mismatch/],
    [(r) => { r.artifactProvenance.releaseProvenance.archives[0].sha256 = 'e'.repeat(64); }, /archives mismatch/],
  ]) {
    const input = requiredBackendsFixture({ flavors: ['scalar', 'simd'] });
    rewriteBackendWasm(input.wasm.get('simd'), ['candidate'], edit);
    assertWasmPass(input.wasm.get('simd'));
    invalid(input, pattern);
  }
});

test('required scopes retain separately reviewed baseline builds and per-flavor module bytes', () => {
  const input = requiredBackendsFixture({ flavors: ['scalar', 'simd'] });
  rewriteBackendWasm(input.wasm.get('simd'), ['baseline'], (report) => {
    report.artifactProvenance.nativeArtifact.sha256 = 'e'.repeat(64);
    report.artifactProvenance.nativeArtifact.sizeBytes = 2000;
    report.artifactProvenance.releaseProvenance.archives[1].sha256 = 'e'.repeat(64);
    report.artifactProvenance.wasmArtifacts[1].sha256 = 'e'.repeat(64);
  });
  const result = evaluateProtectedRequiredBackends(input);
  assert.equal(result.exitCode, 0, result.reasons.join('; '));
  assert.notEqual(input.wasm.get('simd').baseline.envelope.baselineReview.sha256,
    input.wasm.get('scalar').baseline.envelope.baselineReview.sha256);
  rewriteBackendWasm(input.wasm.get('simd'), ['baseline'], (report) => {
    const raw = report.artifactProvenance;
    raw.loadedJavaScriptArtifacts[0].sha256 = 'f'.repeat(64);
    raw.loadedJavaScriptClosure = javascriptClosureMetadata('', raw.loadedJavaScriptArtifacts);
  });
  const verified = verifiedSide(input);
  const before = structuredClone(verified);
  assert.notEqual(verified.flavors[0].envelope.build.javascriptClosureSha256,
    verified.flavors[1].envelope.build.javascriptClosureSha256);
  assert.equal(validateRequiredBackendConditions(verified), undefined);
  assert.equal(validateRequiredBackendObservations([verified]), undefined);
  assert.deepEqual(verified, before, 'baseline preflight must not mutate verified inputs');
});

test('baseline-only shared condition checks reject incompatible host, thread, compiler and recorded engine declarations', () => {
  const host = requiredBackendsFixture();
  rewriteBackendWasm(host.wasm.get('scalar'), ['baseline'], (report) => {
    report.environment.cpuModel += '-other';
    for (const sample of report.samples) for (const tier of ['native', 'wasm']) sample[tier].environment.cpuModel = report.environment.cpuModel;
  });
  assert.throws(() => validateRequiredBackendConditions(verifiedSide(host)), /host environment cpuModel mismatch/);
  const threads = requiredBackendsFixture({ memoryOptions: { threadMode: 'inherited' } });
  assert.throws(() => validateRequiredBackendConditions(verifiedSide(threads)), /threadMode mismatch/);
  const abi = requiredBackendsFixture({ flavors: ['scalar', 'simd'] });
  rewriteBackendWasm(abi.wasm.get('simd'), ['baseline'], (report) => {
    for (const sample of report.samples) for (const tier of ['native', 'wasm']) sample[tier].runtime.runtime.modules = '138';
  });
  assert.throws(() => validateRequiredBackendConditions(verifiedSide(abi)), /Node engine\/ABI mismatch/);
  for (const [edit, pattern] of [
    [(report) => { report.source.runtimeIdentity.runtime = { modules: '138' }; }, /comparison engine modules mismatch/],
    [(report) => { report.environment.compilerMetadata = { artifactBuild: 'different' }; }, /recorded comparison compiler metadata mismatch/],
  ]) {
    const input = requiredBackendsFixture();
    rewriteComparison(input.comparison, ['baseline'], edit);
    bindBackendComparisonConsumers(input.comparison);
    assert.throws(() => validateRequiredBackendConditions(verifiedSide(input)), pattern);
  }
});

test('shared condition checks retain separate host profile reviews but require the same host procedure', () => {
  const input = requiredBackendsFixture();
  const side = input.wasm.get('scalar').baseline;
  const host = JSON.parse(side.files.get(side.envelope.hostProfile.file));
  host.id = 'another-reviewed-baseline-host-profile';
  host.reviewedBy = 'another-baseline-reviewer';
  side.envelope.hostProfile = put(side, side.envelope.hostProfile.file, encode(host));
  bindWasmReview(input.wasm.get('scalar'));
  assert.equal(validateRequiredBackendConditions(verifiedSide(input)), undefined);
  host.procedure.power += '-other';
  side.envelope.hostProfile = put(side, side.envelope.hostProfile.file, encode(host));
  bindWasmReview(input.wasm.get('scalar'));
  assert.throws(() => validateRequiredBackendConditions(verifiedSide(input)), /host procedure mismatch/);
});

test('baseline-only observation preflight rejects cross-scope reused identities, intervals and consumers', () => {
  const base = verifiedSide(requiredBackendsFixture({ flavors: ['scalar', 'simd'] }));
  // These are unit mutations of verified projections; the owning byte verifiers
  // remain mandatory before this helper and are exercised by verifiedSide.
  for (const [edit, pattern] of [
    [(side) => { side.flavors[0].envelope.observations[0].id = side.memory.envelope.observations[0].id; }, /globally distinct observation UUIDs/],
    [(side) => { side.flavors[0].envelope.observations[0].report.sha256 = side.memory.envelope.observations[0].report.sha256; }, /distinct original reports/],
    [(side) => { side.flavors[0].envelope.observations[0].startedAt = side.memory.envelope.observations[0].completedAt; }, /intervals must not overlap or touch/],
    [(side) => { side.flavors[0].packageRoots.add(side.memory.reports[0].artifactProvenance.packageRoot); }, /distinct installed consumers/],
    [(side) => { side.flavors[1].executionIdentities.add([...side.flavors[0].executionIdentities][0]); }, /distinct worker executions/],
  ]) {
    const side = structuredClone(base); edit(side);
    assert.throws(() => validateRequiredBackendObservations([side]), pattern);
  }
  assert.throws(() => validateRequiredBackendObservations([]), /verified required backend sides/);
  assert.throws(() => validateRequiredBackendConditions({ ...base, flavors: [] }), /verified required Wasm flavors/);
  const input = requiredBackendsFixture();
  assert.equal(validateRequiredBackendObservations([verifiedSide(input), verifiedSide(input, 'candidate')]), undefined);
  assert.throws(() => validateRequiredBackendObservations([base, base]), /globally distinct observation UUIDs/);
});

test('stable closure and individual stable file sizes must agree while comparison closure remains separate', () => {
  for (const mutate of [
    (files) => { files[0].sha256 = 'e'.repeat(64); },
    (files) => { files[0].sizeBytes += 1; files[1].sizeBytes -= 1; },
  ]) {
    const input = requiredBackendsFixture();
    rewriteBackendWasm(input.wasm.get('scalar'), ['candidate'], (report) => {
      const raw = report.artifactProvenance;
      mutate(raw.loadedJavaScriptArtifacts);
      raw.loadedJavaScriptClosure = javascriptClosureMetadata('', raw.loadedJavaScriptArtifacts);
    });
    assertWasmPass(input.wasm.get('scalar'));
    invalid(input, /stable closure mismatch|stable JavaScript descriptors mismatch/);
  }
});

test('separately passing flavor hosts and declared Node ABI cannot disagree across required candidates', () => {
  const host = requiredBackendsFixture();
  rewriteBackendWasm(host.wasm.get('scalar'), ['baseline', 'candidate'], (report) => {
    report.environment.cpuModel += '-other';
    for (const sample of report.samples) for (const tier of ['native', 'wasm']) sample[tier].environment.cpuModel = report.environment.cpuModel;
  });
  assertWasmPass(host.wasm.get('scalar'));
  invalid(host, /host environment cpuModel mismatch/);
  const abi = requiredBackendsFixture({ flavors: ['scalar', 'simd'] });
  rewriteBackendWasm(abi.wasm.get('simd'), ['baseline', 'candidate'], (report) => {
    for (const sample of report.samples) for (const tier of ['native', 'wasm']) sample[tier].runtime.runtime.modules = '138';
  });
  assertWasmPass(abi.wasm.get('simd'));
  invalid(abi, /Node engine\/ABI mismatch/);
  for (const role of ['baseline', 'candidate']) {
    const comparison = requiredBackendsFixture();
    rewriteComparison(comparison.comparison, [role], (report) => { report.source.runtimeIdentity.runtime = { modules: '138' }; });
    bindBackendComparisonConsumers(comparison.comparison);
    invalid(comparison, /comparison engine modules mismatch/);
  }
  const compiler = requiredBackendsFixture();
  rewriteComparison(compiler.comparison, ['candidate'], (report) => { report.environment.compilerMetadata = { artifactBuild: 'fabricated' }; });
  bindBackendComparisonConsumers(compiler.comparison);
  invalid(compiler, /recorded comparison compiler metadata mismatch/);
});

test('new backend composition requires actual-shaped comparison consumers and binds all absolute artifact paths', () => {
  for (const [edit, pattern] of [
    [(r) => { r.source.stableEntry = 'dist/index.js'; r.source.loadedJavaScriptArtifacts.find((a) => a.relativePath === 'index.js').path = 'dist/index.js'; }, /absolute normalized stable entry/],
    [(r) => { r.source.loadedJavaScriptClosure.root = 'dist'; }, /comparison closure root/],
    [(r) => { r.source.nativeArtifact.path = '/outside/ndarx.linux-x64-gnu.node'; }, /comparison native path/],
    [(r) => { r.source.releaseProvenance.path = '/outside/benchmark-release-provenance.json'; }, /comparison release path/],
    [(r) => { r.source.loadedJavaScriptArtifacts[0].path = '/outside/experimental.js'; r.source.experimentalEntry = '/outside/experimental.js'; }, /comparison experimental entry path/],
  ]) {
    const input = requiredBackendsFixture();
    const side = input.comparison.candidate;
    const observation = side.envelope.observations[0];
    const report = JSON.parse(side.files.get(observation.report.file)); edit(report);
    observation.report = put(side, observation.report.file, encode(report));
    invalid(input, pattern);
  }
  for (const role of ['baseline', 'candidate']) {
    const input = requiredBackendsFixture();
    const side = input.comparison[role]; const observation = side.envelope.observations[0];
    const report = JSON.parse(side.files.get(observation.report.file));
    const before = report.source.stableEntry.slice(0, -'/dist/index.js'.length);
    const memory = JSON.parse(input.memory[role].files.get(input.memory[role].envelope.observations[0].report.file));
    const after = memory.artifactProvenance.packageRoot;
    observation.report = put(side, observation.report.file, encode(JSON.parse(JSON.stringify(report).replaceAll(before, after))));
    bindReview(input.comparison);
    invalid(input, /distinct installed consumers/);
  }
});

test('observation identities and intervals cannot be reused by an otherwise independent flavor scope', () => {
  for (const role of ['baseline', 'candidate']) {
    const input = requiredBackendsFixture();
    const pair = input.wasm.get('scalar');
    pair[role].envelope.observations[0].id = input.memory[role].envelope.observations[0].id;
    bindWasmReview(pair); assertWasmPass(pair);
    invalid(input, /globally distinct observation UUIDs/);
  }
  const input = requiredBackendsFixture({ flavors: ['scalar', 'simd'] });
  const pair = input.wasm.get('simd');
  const shift = (value) => new Date(Date.parse(value) - 3_600_000).toISOString();
  for (const observation of pair.candidate.envelope.observations) {
    observation.startedAt = shift(observation.startedAt); observation.completedAt = shift(observation.completedAt);
  }
  rewriteBackendWasm(pair, ['candidate'], (report) => {
    report.generatedAt = shift(report.generatedAt);
    for (const sample of report.samples) for (const tier of ['native', 'wasm']) {
      sample[tier].timestamp = shift(sample[tier].timestamp);
      for (const key of ['startedAt', 'completedAt']) sample[tier].execution[key] = shift(sample[tier].execution[key]);
    }
  });
  assertWasmPass(pair); invalid(input, /intervals must not overlap or touch/);
});

test('tampered raw flavor bytes remain invalid even alongside stable native regressions', () => {
  const input = requiredBackendsFixture({ timing: [89, 89, 89] });
  const candidate = input.wasm.get('scalar').candidate;
  const ref = candidate.envelope.observations[2].report;
  candidate.files.set(ref.file, Buffer.concat([candidate.files.get(ref.file), Buffer.from(' ')]));
  const result = invalid(input, /size mismatch/);
  assert.deepEqual(result.scopes.map((scope) => scope.exitCode), [1, 0, 2]);
});
