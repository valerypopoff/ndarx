import test from 'node:test';
import assert from 'node:assert/strict';
import { bindReview } from '../tests/support/protected-evidence-fixture.mjs';
import { mutateMemoryJson, bindMemoryReview, encodeMemory, putMemoryFile } from '../tests/support/protected-memory-fixture.mjs';
import { requiredFixture, rewriteComparison } from '../tests/support/protected-required-scopes-fixture.mjs';
import { PROTECTED_BASELINE_SCOPE, evaluateProtectedEvidence, verifyProtectedEvidenceBytes } from './protected-baseline-schema.mjs';
import { PROTECTED_MEMORY_SCOPE, evaluateProtectedMemoryEvidence, verifyProtectedMemoryEvidenceBytes } from './protected-memory-schema.mjs';
import {
  PROTECTED_REQUIRED_NATIVE_SCOPE, REQUIRED_PROTECTED_NATIVE_SCOPES, evaluateProtectedRequiredScopes,
  validateRequiredNativeConditions,
} from './protected-required-scopes.mjs';

const document = (input, ref) => JSON.parse(Buffer.from(input.files.get(ref.file)).toString('utf8'));
const roles = ['baseline', 'candidate'];
const sharedEnvironment = ['platform', 'arch', 'os', 'cpuModel', 'logicalCpuCount', 'totalMemoryBytes',
  'node', 'v8', 'napi', 'rustc', 'rustHost', 'rustFlags', 'targetFeatures'];

function assertInvalid(entries, pattern) {
  const result = evaluateProtectedRequiredScopes(entries);
  assert.equal(result.exitCode, 2, result.reasons.join('; '));
  assert.equal(result.status, 'invalid');
  assert.equal(result.acceptanceEstablished, false);
  assert.match(result.reasons.join('; '), pattern);
  return result;
}

function assertScopesPass(result) {
  assert.deepEqual(result.scopes.map((scope) => scope.exitCode), [0, 0], result.reasons.join('; '));
}

test('both original-byte profiles are required and passing scopes do not establish acceptance', () => {
  const { comparison, memory, entries } = requiredFixture();
  assert.notEqual(comparison.candidate.envelope.build.javascriptClosureSha256, memory.candidate.envelope.build.javascriptClosureSha256);
  assert.notEqual(comparison.baseline.envelope.baselineReview.sha256, memory.baseline.envelope.baselineReview.sha256);
  assert.notEqual(comparison.candidate.envelope.hostProfile.sha256, memory.candidate.envelope.hostProfile.sha256);
  const original = structuredClone(entries);
  const result = evaluateProtectedRequiredScopes(entries);
  assert.equal(result.exitCode, 0, result.reasons.join('; '));
  assert.equal(result.scope, PROTECTED_REQUIRED_NATIVE_SCOPE);
  assert.equal(result.status, 'pass');
  assert.equal(result.acceptanceEstablished, false);
  assert.deepEqual(result.requiredScopes, REQUIRED_PROTECTED_NATIVE_SCOPES);
  assertScopesPass(result);
  assert.deepEqual(result.scopes[0], evaluateProtectedEvidence(comparison.baseline, comparison.candidate));
  assert.deepEqual(result.scopes[1], evaluateProtectedMemoryEvidence(memory.baseline, memory.candidate));
  assert.deepEqual(structuredClone(entries), original, 'evaluation must not mutate original evidence');
  assert.deepEqual(evaluateProtectedRequiredScopes([...entries].reverse()), result, 'scope order is canonical');
  result.requiredScopes.pop();
  assert.equal(REQUIRED_PROTECTED_NATIVE_SCOPES.length, 2, 'returned inventories cannot alter the required contract');
  assert.equal(Object.isFrozen(REQUIRED_PROTECTED_NATIVE_SCOPES), true);
  assert.match(result.limitations.join('; '), /not authenticated execution/);
});

test('missing, unknown, duplicate, malformed and extra scope inputs fail closed', () => {
  const { entries } = requiredFixture();
  for (const value of [undefined, null, {}, 'comparison,memory']) assertInvalid(value, /must be an array/);
  for (const value of [[], [entries[0]], [entries[1]], [...entries, entries[0]]]) assertInvalid(value, /exactly both required/);
  assertInvalid([entries[0], { ...entries[1], scope: 'native-optional-memory' }], /unknown required scope/);
  assertInvalid([entries[0], entries[0]], /duplicate required scope/);
  for (const entry of [null, {}, { ...entries[0], optional: true }, { ...entries[0], verdict: { exitCode: 0 } }]) {
    assertInvalid([entry, entries[1]], /required scope entry/);
  }
  assertInvalid([{ ...entries[0], scope: PROTECTED_MEMORY_SCOPE }, { ...entries[1], scope: PROTECTED_BASELINE_SCOPE }],
    /envelope fields mismatch/);
});

test('invalid evidence dominates regression, which dominates pass in either required scope', () => {
  for (const timingCode of [0, 1, 2]) for (const memoryCode of [0, 1, 2]) {
    const { entries } = requiredFixture({
      timing: timingCode === 0 ? [100, 100, 100] : timingCode === 1 ? [89, 89, 89] : [80, 100, 120],
      memoryOptions: { candidatePeak: memoryCode === 0 ? 100 : memoryCode === 1 ? 111 : [80, 100, 120, 80, 100, 120, 80, 100, 120] },
    });
    const result = evaluateProtectedRequiredScopes(entries);
    const expected = Math.max(timingCode, memoryCode);
    assert.deepEqual(result.scopes.map((scope) => scope.exitCode), [timingCode, memoryCode], result.reasons.join('; '));
    assert.equal(result.exitCode, expected, `${timingCode}/${memoryCode}: ${result.reasons.join('; ')}`);
    assert.equal(result.status, ['pass', 'regression', 'invalid'][expected]);
    assert.equal(result.acceptanceEstablished, false);
  }
});

test('saved passing verdicts cannot replace original bytes or override recomputed failure', () => {
  const { entries } = requiredFixture({ memoryOptions: { candidatePeak: 111 } });
  for (const entry of entries) {
    entry.baseline.verdict = { status: 'pass', exitCode: 0, acceptanceEstablished: true };
    entry.candidate.verdict = entry.baseline.verdict;
  }
  assert.equal(evaluateProtectedRequiredScopes(entries).exitCode, 1);
  for (const entry of entries) {
    const original = entry.candidate;
    entry.candidate = { envelope: original.envelope, verdict: original.verdict };
    assertInvalid(entries, /files must be a Map/);
    entry.candidate = original;
    const report = original.envelope.observations[0].report;
    const bytes = original.files.get(report.file);
    original.files.set(report.file, Buffer.from(bytes.toString().replace('2026', '2027')));
    assertInvalid(entries, /digest mismatch/);
    original.files.set(report.file, bytes);
    const files = original.files;
    original.files = new Map([...files].map(([file, data]) => [file, JSON.parse(data)]));
    assertInvalid(entries, /original bytes are required/);
    original.files = files;
  }
});

function replaceSource(report, revision) {
  report.source.gitRevision = revision;
  report.source.runtimeIdentity.package.buildIdentity = revision;
  report.source.sourceArtifactMatchComponents.nativeBuildIdentity = revision;
  report.source.sourceArtifactMatchComponents.javascriptBuildIdentity = revision;
}

test('every shared candidate build field is bound even when each individual scope passes', () => {
  for (const [key, edit] of [
    ['sourceRevision', (report) => replaceSource(report, 'e'.repeat(40))],
    ['packageIdentity', (report) => {
      report.source.packageIdentity.version = '0.1.0-alpha.3';
      report.source.runtimeIdentity.package.version = report.source.packageIdentity.version;
    }],
    ['releaseManifestSha256', (report) => { report.source.releaseProvenance.manifestSha256 = 'e'.repeat(64); }],
    ['nativeArtifactSha256', (report) => { report.source.nativeArtifact.sha256 = 'e'.repeat(64); }],
    ['archives', (report) => { report.source.releaseProvenance.archives[0].sha256 = 'e'.repeat(64); }],
    ['archives', (report) => { report.source.releaseProvenance.archives[1].file = 'different-native-archive.tgz'; }],
  ]) {
    const { comparison, entries } = requiredFixture();
    rewriteComparison(comparison, ['candidate'], edit);
    assertScopesPass(assertInvalid(entries, new RegExp(`required candidate ${key} mismatch`)));
  }
});

test('a different separately reviewed baseline source is allowed across required scopes', () => {
  const { comparison, memory, entries } = requiredFixture();
  rewriteComparison(comparison, ['baseline'], (report) => replaceSource(report, 'e'.repeat(40)));
  assert.notEqual(comparison.baseline.envelope.build.sourceRevision, memory.baseline.envelope.build.sourceRevision);
  const result = evaluateProtectedRequiredScopes(entries);
  assert.equal(result.exitCode, 0, result.reasons.join('; '));
  assertScopesPass(result);
  const verifiedComparison = verifyProtectedEvidenceBytes(comparison.baseline.envelope, comparison.baseline.files);
  const verifiedMemory = verifyProtectedMemoryEvidenceBytes(memory.baseline.envelope, memory.baseline.files);
  const before = structuredClone([verifiedComparison, verifiedMemory]);
  assert.notEqual(verifiedComparison.envelope.baselineReview.sha256, verifiedMemory.envelope.baselineReview.sha256);
  assert.equal(validateRequiredNativeConditions(verifiedComparison, verifiedMemory), undefined);
  assert.deepEqual([verifiedComparison, verifiedMemory], before, 'conditions must not mutate verified inputs');
});

test('baseline-only condition preflight rejects incompatible native host and thread declarations', () => {
  const host = requiredFixture();
  rewriteComparison(host.comparison, ['baseline'], (report) => { report.environment.cpuModel += '-other'; });
  assert.throws(() => validateRequiredNativeConditions(
    verifyProtectedEvidenceBytes(host.comparison.baseline.envelope, host.comparison.baseline.files),
    verifyProtectedMemoryEvidenceBytes(host.memory.baseline.envelope, host.memory.baseline.files),
  ), /host environment cpuModel mismatch/);
  const threads = requiredFixture({ memoryOptions: { threadMode: 'inherited' } });
  assert.throws(() => validateRequiredNativeConditions(
    verifyProtectedEvidenceBytes(threads.comparison.baseline.envelope, threads.comparison.baseline.files),
    verifyProtectedMemoryEvidenceBytes(threads.memory.baseline.envelope, threads.memory.baseline.files),
  ), /threadMode mismatch/);
});

test('all shared host, runtime and compiler fields are bound across independently passing scopes', () => {
  for (const key of sharedEnvironment) {
    const { comparison, entries } = requiredFixture();
    rewriteComparison(comparison, roles, (report) => {
      report.environment[key] = typeof report.environment[key] === 'number'
        ? report.environment[key] + 1 : `${report.environment[key]}-other`;
    });
    assertScopesPass(assertInvalid(entries, new RegExp(`required candidate host environment ${key} mismatch`)));
  }
});

test('reviewed physical procedure must agree while scope-specific profile ids and reviews may differ', () => {
  for (const key of ['power', 'thermal', 'backgroundLoad', 'cpuAffinity']) {
    const { memory, entries } = requiredFixture();
    for (const role of roles) mutateMemoryJson(memory, role, 'hostProfile', (host) => { host.procedure[key] += '-other'; });
    bindMemoryReview(memory);
    assertScopesPass(assertInvalid(entries, /required candidate host procedure mismatch/));
  }
});

function setComparisonThreads(pair, mode, environment) {
  const policy = mode === '1' ? 'fixed:1'
    : `inherited:${Object.entries(environment).map(([key, value]) => `${key}=${value}`).join(';')}`;
  rewriteComparison(pair, roles, (report) => {
    Object.assign(report.environment, { threadMode: mode, threadPolicy: policy, threadEnvironment: environment });
    Object.assign(report.numpyEnvironment, { threadMode: mode, threadPolicy: policy, threadEnvironment: environment });
    report.numpyPolicy.threadPolicy = policy;
    for (const row of report.cases) row.threadPolicy = policy;
  });
}

test('thread intent and observed environment are independently bound, including inherited all-one values', () => {
  const { comparison, memory, entries } = requiredFixture({ memoryOptions: { threadMode: 'inherited' } });
  assertScopesPass(assertInvalid(entries, /required candidate threadMode mismatch/));
  const environment = document(memory.candidate, memory.candidate.envelope.policy).measurement.threadEnvironment;
  setComparisonThreads(comparison, 'inherited', environment);
  let result = evaluateProtectedRequiredScopes(entries);
  assert.equal(result.exitCode, 0, result.reasons.join('; '));
  setComparisonThreads(comparison, 'inherited', { ...environment, RAYON_NUM_THREADS: '2' });
  result = assertInvalid(entries, /required candidate threadEnvironment mismatch/);
  assertScopesPass(result);
});

test('a shared candidate mismatch remains invalid when a required scope regresses', () => {
  const { comparison, entries } = requiredFixture({ timing: [89, 89, 89] });
  rewriteComparison(comparison, ['candidate'], (report) => { report.source.nativeArtifact.sha256 = 'e'.repeat(64); });
  const result = assertInvalid(entries, /required candidate nativeArtifactSha256 mismatch/);
  assert.deepEqual(result.scopes.map((scope) => scope.exitCode), [1, 0]);
  assert.ok(result.reasons.some((reason) => reason.startsWith(`${PROTECTED_BASELINE_SCOPE}:`)));
});

test('the same native artifact digest cannot carry a different size in any comparison observation', () => {
  for (const changedIndex of [0, 2]) {
    const { comparison, entries } = requiredFixture();
    rewriteComparison(comparison, ['candidate'], (report, _role, index) => {
      if (index === changedIndex) report.source.nativeArtifact.sizeBytes += 1;
    });
    assertScopesPass(assertInvalid(entries, /required candidate native artifact size mismatch/));
  }
});

test('shared JavaScript files bind both digest and size without requiring identical complete closures', () => {
  for (const field of ['sha256', 'sizeBytes']) {
    const { comparison, entries } = requiredFixture();
    rewriteComparison(comparison, ['candidate'], (report) => {
      const artifact = report.source.loadedJavaScriptArtifacts.find((entry) => entry.relativePath === 'index.js');
      artifact[field] = field === 'sha256' ? 'e'.repeat(64) : artifact[field] + 1;
    });
    assertScopesPass(assertInvalid(entries, new RegExp(`required candidate shared JavaScript index.js ${field} mismatch`)));
  }
  const { comparison, entries } = requiredFixture();
  rewriteComparison(comparison, ['candidate'], (report, _role, index) => {
    if (index === 2) report.source.loadedJavaScriptArtifacts.find((entry) => entry.relativePath === 'index.js').sizeBytes += 1;
  });
  assertScopesPass(assertInvalid(entries, /required candidate shared JavaScript index.js sizeBytes mismatch/));
});

test('comparison file aliases cannot bypass cross-scope JavaScript consistency', () => {
  for (const alias of ['./index.js', 'internal//index.js', 'internal/./index.js', 'index.js/', 'index\0.js']) {
    const { comparison, entries } = requiredFixture();
    rewriteComparison(comparison, ['candidate'], (report) => {
      const artifact = report.source.loadedJavaScriptArtifacts.find((entry) => entry.relativePath === 'index.js');
      artifact.relativePath = alias;
      artifact.sha256 = 'e'.repeat(64);
      report.source.loadedJavaScriptArtifacts.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
    });
    const result = assertInvalid(entries, /relativePath must be a normalized path below dist/);
    assert.deepEqual(result.scopes.map((scope) => scope.exitCode), [2, 0]);
  }
});

test('observation UUIDs must be distinct across scopes on each side, including case-insensitive spellings', () => {
  for (const role of roles) {
    const { comparison, memory, entries } = requiredFixture();
    const id = 'abcdef00-0000-4000-8000-000000000001';
    comparison[role].envelope.observations[0].id = id;
    memory[role].envelope.observations[0].id = id.toUpperCase();
    if (role === 'baseline') { bindReview(comparison); bindMemoryReview(memory); }
    assertScopesPass(assertInvalid(entries, new RegExp(`required ${role} scopes must use distinct observation UUIDs`)));
  }
});

test('candidate UUIDs cannot reuse an observation from the other baseline scope', () => {
  for (const [candidateScope, baselineScope] of [['comparison', 'memory'], ['memory', 'comparison']]) {
    const packet = requiredFixture();
    packet[candidateScope].candidate.envelope.observations[0].id = packet[baselineScope].baseline.envelope.observations[0].id;
    assertScopesPass(assertInvalid(packet.entries, /required candidate observation UUID must not reuse any baseline scope/));
  }
});

function shiftMemoryObservations(pair, role, milliseconds) {
  const input = pair[role];
  const shift = (value) => new Date(Date.parse(value) + milliseconds).toISOString();
  for (const observation of input.envelope.observations) {
    const report = document(input, observation.report);
    report.generatedAt = shift(report.generatedAt);
    observation.startedAt = shift(observation.startedAt);
    observation.completedAt = shift(observation.completedAt);
    observation.report = putMemoryFile(input, observation.report.file, encodeMemory(report));
  }
  if (role === 'baseline') bindMemoryReview(pair);
}

test('cross-scope observation windows cannot overlap or touch on either side', () => {
  for (const role of roles) for (const delta of [-3_600_000, -3_421_000]) {
    const { memory, entries } = requiredFixture();
    // Default memory starts at11:00, comparison ends at10:02:59. The second
    // shift touches that end exactly; the first overlaps entire observations.
    shiftMemoryObservations(memory, role, delta);
    assertScopesPass(assertInvalid(entries, new RegExp(`required ${role} scopes must use non-overlapping observation intervals`)));
  }
});

test('non-overlapping scope windows may appear in either order without changing the fixed output order', () => {
  const { memory, entries } = requiredFixture();
  for (const role of roles) shiftMemoryObservations(memory, role, -7_200_000);
  const result = evaluateProtectedRequiredScopes(entries);
  assert.equal(result.exitCode, 0, result.reasons.join('; '));
  assertScopesPass(result);
  assert.deepEqual(result.scopes.map((scope) => scope.scope), REQUIRED_PROTECTED_NATIVE_SCOPES);
});
