#!/usr/bin/env node
/** One local retained required-backend attempt; trusted workflow/review authority is separate. */
import { randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, opendirSync, unlinkSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { assertPathBelow } from './artifact-provenance.mjs';
import { assertDirectoryChain, readBoundedFile } from './bounded-evidence-file.mjs';
import { evidencePathState, sameEvidenceFile, sameEvidenceIdentity } from './evidence-file-identity.mjs';
import { verifyCandidateRecord } from './candidate-record.mjs';
import { collectProtectedEvidence, validateProtectedEvidenceOptions, verifyProtectedCollectorCheckout } from './collect-protected-evidence.mjs';
import { readProtectedBaselineSet } from './protected-gate-inputs.mjs';
import { NATIVE_COMPARISON_COLLECTION, NATIVE_MEMORY_COLLECTION, WASM_FLAVOR_COLLECTION } from './protected-collection-profiles.mjs';
import { acquireProtectedMeasurementLease, assertProtectedMeasurementLeaseOwned,
  defaultHostMeasurementLockDirectory, getProtectedMeasurementLeaseState,
  preserveProtectedMeasurementLease, releaseProtectedMeasurementLease } from './protected-measurement-lease.mjs';
import { readProtectedEvidence } from '../benchmarks/evaluate-protected-evidence.mjs';
import { PROTECTED_BASELINE_SCOPE } from '../benchmarks/protected-baseline-schema.mjs';
import { PROTECTED_MEMORY_SCOPE } from '../benchmarks/protected-memory-schema.mjs';
import { PROTECTED_WASM_SCOPE } from '../benchmarks/protected-wasm-schema.mjs';
import { evaluateProtectedRequiredBackends } from '../benchmarks/protected-required-backends.mjs';
import { fields, hash, reference as validateReference, requireValue as check, same, timestamp,
  MAX_PROTECTED_EVIDENCE_BYTES, MAX_PROTECTED_REPORT_BYTES } from '../benchmarks/protected-evidence-common.mjs';

export const PROTECTED_GATE_ATTEMPT_SUITE = 'ndarx-protected-required-backend-attempt';
export const MAX_PROTECTED_ATTEMPT_MS = 90 * 60 * 1000;
export const MAX_PROTECTED_ATTEMPT_BYTES = MAX_PROTECTED_EVIDENCE_BYTES;
const FIELDS = Object.freeze({
  'baseline-set': 'baselineSet', 'baseline-set-sha256': 'baselineSetSha256',
  'candidate-record': 'candidateRecord', 'release-directory': 'releaseDirectory',
  'observations-directory': 'observationsDirectory', 'output-directory': 'outputDirectory',
  repository: 'repository', 'source-revision': 'sourceRevision', 'run-id': 'runId',
  'run-attempt': 'runAttempt', 'manifest-sha256': 'manifestSha256', 'observations-sha256': 'observationsSha256',
});
const authority = () => ({ workflowAuthenticated: false, baselineReviewAuthorized: false, physicalHostControlEstablished: false });
const encode = (value) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
const descriptor = (file, bytes) => ({ file, sha256: hash(bytes), sizeBytes: bytes.length });
const pathKey = (path) => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
const overlaps = (a, b) => pathKey(a) === pathKey(b) || pathKey(a).startsWith(`${pathKey(b)}${sep}`) || pathKey(b).startsWith(`${pathKey(a)}${sep}`);
const portable = (path) => path.split(sep).join('/');
const checkSignal = (signal) => {
  if (signal?.aborted) throw Object.assign(new Error('protected gate attempt cancelled or deadline exceeded'), { code: 'ABORT_ERR' });
};

function validateOptions(options) {
  fields(options, Object.values(FIELDS), 'protected gate options');
  validateProtectedEvidenceOptions({ ...options, baselineEnvelope: options.baselineSet });
  check(typeof options.baselineSetSha256 === 'string' && /^[a-f0-9]{64}$/.test(options.baselineSetSha256), 'baseline-set digest must be lowercase SHA-256');
  for (const key of ['baselineSet', 'candidateRecord', 'releaseDirectory', 'observationsDirectory', 'outputDirectory']) {
    check(!options[key].includes('\0'), `${key} cannot contain NUL`);
  }
}

export function parseProtectedGateArgs(argv) {
  if (argv.length === 1 && argv[0] === '--help') return { help: true };
  const options = {};
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index], key = flag?.startsWith('--') ? flag.slice(2) : '';
    check(Object.hasOwn(FIELDS, key), `unknown protected gate option: ${flag}`);
    const field = FIELDS[key], value = argv[index + 1];
    check(!Object.hasOwn(options, field), `duplicate protected gate option: ${flag}`);
    check(typeof value === 'string' && value.trim() && !value.startsWith('--') && !value.includes('\0'), `${flag} requires a value`);
    if (field === 'runId' || field === 'runAttempt') {
      check(/^[1-9]\d*$/.test(value), `${flag} requires a positive decimal integer`);
      options[field] = Number(value);
    } else options[field] = value;
  }
  validateOptions(options);
  return options;
}

function ownDirectory(path) {
  assertDirectoryChain(dirname(path), { create: true });
  mkdirSync(path);
  const identity = evidencePathState(path);
  return { path, assertOwned() {
    assertDirectoryChain(path);
    check(sameEvidenceIdentity(identity, evidencePathState(path)), 'gate attempt directory identity changed');
  } };
}

async function publish(directory, name, value) {
  directory.assertOwned();
  const bytes = encode(value), temporary = join(directory.path, `.${name}.${randomUUID()}.tmp`), path = join(directory.path, name);
  let temporaryIdentity, linked = false;
  try {
    await writeFile(temporary, bytes, { flag: 'wx' });
    temporaryIdentity = evidencePathState(temporary);
    check(temporaryIdentity.isFile() && !temporaryIdentity.isSymbolicLink(), 'gate staging file must remain regular');
    directory.assertOwned();
    linkSync(temporary, path);
    linked = true;
    const identity = evidencePathState(path);
    // Creating/removing a hard link changes ctime; the inode identity stays owned.
    check(sameEvidenceIdentity(temporaryIdentity, identity), 'gate publication identity changed');
    unlinkSync(temporary);
    return { path, identity: evidencePathState(path), bytes, reference: descriptor(name, bytes) };
  } catch (error) {
    if (linked) {
      try {
        directory.assertOwned();
        check(sameEvidenceIdentity(temporaryIdentity, evidencePathState(path)), 'gate partial publication was replaced');
        unlinkSync(path);
      } catch (cleanupError) {
        error.cleanupComplete = false;
        error.message += `; partial publication cleanup unconfirmed: ${cleanupError.message}`;
      }
    }
    throw error;
  }
}

/** Bounded physical inventory; no archive/runtime loading or unbounded diagnostic capture. */
async function snapshotTree(root, maximum, signal) {
  const files = [], directories = [];
  let totalBytes = 0, count = 0;
  const visit = async (path) => {
    checkSignal(signal);
    check(++count <= 1024, 'gate attempt inventory exceeds 1024 entries');
    assertDirectoryChain(path);
    directories.push({ path, identity: evidencePathState(path) });
    const directory = opendirSync(path), entries = [];
    try {
      for (let entry = directory.readSync(); entry; entry = directory.readSync()) {
        check(entries.length + count < 1024, 'gate attempt inventory exceeds 1024 entries');
        entries.push(entry.name);
      }
    }
    finally { directory.closeSync(); }
    for (const name of entries.sort()) {
      const file = join(path, name), state = evidencePathState(file);
      check(!state.isSymbolicLink(), 'gate attempt inventory cannot contain links');
      if (state.isDirectory()) await visit(file);
      else {
        check(++count <= 1024 && state.isFile(), 'gate attempt requires a bounded regular-file inventory');
        check(state.size > 0n && state.size <= BigInt(MAX_PROTECTED_REPORT_BYTES), 'gate attempt file exceeds its byte bound');
        totalBytes += Number(state.size);
        check(totalBytes <= maximum, 'gate attempt output exceeds its total byte budget');
        const bytes = await readBoundedFile(root, file, MAX_PROTECTED_REPORT_BYTES, Number(state.size));
        check(sameEvidenceFile(state, evidencePathState(file)), 'gate attempt file changed during inventory');
        files.push({ ...descriptor(portable(relative(root, file)), bytes), path: file, identity: state });
      }
    }
  };
  await visit(root);
  return { root, files, directories, totalBytes };
}

async function revalidateTree(snapshot, maximum, signal) {
  const fresh = await snapshotTree(snapshot.root, maximum, signal);
  same(fresh.files.map(({ file, sha256, sizeBytes }) => ({ file, sha256, sizeBytes })),
    snapshot.files.map(({ file, sha256, sizeBytes }) => ({ file, sha256, sizeBytes })), 'original completed scope inventory');
  same(fresh.directories.map(({ path }) => path), snapshot.directories.map(({ path }) => path), 'original scope directories');
  check(fresh.files.every((entry, index) => sameEvidenceFile(entry.identity, snapshot.files[index].identity)), 'completed scope file identity changed');
  check(fresh.directories.every((entry, index) => sameEvidenceIdentity(entry.identity, snapshot.directories[index].identity)), 'completed scope directory identity changed');
}

/** Read-only final-boundary assertion, exported for deterministic filesystem regression tests. */
export function assertTreeIdentities(snapshot) {
  const children = new Map(snapshot.directories.map(({ path }) => [path, new Set()]));
  for (const { path } of [...snapshot.directories.slice(1), ...snapshot.files]) children.get(dirname(path)).add(basename(path));
  for (const { path, identity } of snapshot.directories) {
    assertDirectoryChain(path);
    check(sameEvidenceIdentity(identity, evidencePathState(path)), 'completed scope directory identity changed');
    const directory = opendirSync(path), seen = new Set(), expected = children.get(path);
    try {
      for (let entry = directory.readSync(); entry; entry = directory.readSync()) {
        check(expected.has(entry.name), 'unexpected entry in completed scope directory');
        seen.add(entry.name);
      }
    } finally { directory.closeSync(); }
    same([...seen].sort(), [...expected].sort(), 'exact completed scope directory entries');
  }
  for (const { path, identity } of snapshot.files) check(sameEvidenceFile(identity, evidencePathState(path)), 'completed scope file identity changed');
}

/** Pin the FIRST scope snapshot too; a late-mutated receipt cannot become an adopted original. */
async function bindScopeSnapshot(result, profile, candidate, snapshot) {
  fields(result.summaryDocuments, ['collection', 'verdict'], 'original collection summary documents');
  const receipt = result.receipt;
  check(Array.isArray(receipt.processReports) && receipt.processReports.length === profile.observations
    && Array.isArray(receipt.observations) && receipt.observations.length === profile.observations,
  'collection requires exactly the original process receipts');
  const expected = [result.summaryDocuments.collection, result.summaryDocuments.verdict];
  same(expected.map(({ file }) => file), ['collection.json', 'verdict.json'], 'original collection summary paths');
  for (const [index, ref] of receipt.processReports.entries()) {
    same(ref.file, `processes/${index + 1}.json`, 'original sequential process receipt path');
    expected.push(ref);
  }
  for (const ref of expected) {
    validateReference(ref, 'original collected document', MAX_PROTECTED_REPORT_BYTES);
    const actual = snapshot.files.find(({ file }) => file === ref.file);
    check(actual && actual.sha256 === ref.sha256 && actual.sizeBytes === ref.sizeBytes, 'original collected document bytes changed');
  }
  same({ file: receipt.verdict.file, sha256: receipt.verdict.sha256, sizeBytes: receipt.verdict.sizeBytes }, result.summaryDocuments.verdict,
    'collection receipt original verdict descriptor');
  same({ status: receipt.verdict.status, exitCode: receipt.verdict.exitCode },
    { status: result.verdict.status, exitCode: result.verdict.exitCode }, 'collection receipt verdict result');
  const verdictBytes = await readBoundedFile(snapshot.root, join(snapshot.root, 'verdict.json'), MAX_PROTECTED_REPORT_BYTES, result.summaryDocuments.verdict.sizeBytes);
  same(hash(verdictBytes), result.summaryDocuments.verdict.sha256, 'original collected verdict bytes');
  same(JSON.parse(verdictBytes), result.verdict, 'returned original verdict');
  expected.push({ file: 'candidate/envelope.json', sha256: candidate.document.sha256, sizeBytes: candidate.document.sizeBytes });
  for (const [file, bytes] of candidate.files) expected.push(descriptor(`candidate/${file}`, bytes));
  same(snapshot.files.map(({ file, sha256, sizeBytes }) => ({ file, sha256, sizeBytes })).sort((a, b) => a.file.localeCompare(b.file)),
    expected.sort((a, b) => a.file.localeCompare(b.file)), 'exact original collected scope inventory');
  const directories = new Set(['']);
  for (const { file } of expected) {
    const pieces = file.split('/').slice(0, -1);
    for (; pieces.length; pieces.pop()) directories.add(pieces.join('/'));
  }
  same(snapshot.directories.map(({ path }) => portable(relative(snapshot.root, path))).sort(), [...directories].sort(), 'exact original collected directories');
  assertTreeIdentities(snapshot);
}

/** Test seams substitute archive/checkout/collection execution, never evidence policy or final evaluation. */
export async function runProtectedGate(options, {
  root = process.cwd(), verifyCandidate = verifyCandidateRecord, verifyCheckout = verifyProtectedCollectorCheckout,
  collect = collectProtectedEvidence, now = () => new Date().toISOString(), environment = process.env,
  hostLockDirectory = defaultHostMeasurementLockDirectory(), signal,
  attemptTimeoutMs = MAX_PROTECTED_ATTEMPT_MS, maxAttemptBytes = MAX_PROTECTED_ATTEMPT_BYTES,
  afterScope, beforeFinalize,
} = {}) {
  validateOptions(options);
  options = Object.freeze({ ...options });
  check(Number.isSafeInteger(attemptTimeoutMs) && attemptTimeoutMs > 0 && attemptTimeoutMs <= MAX_PROTECTED_ATTEMPT_MS, 'attempt timeout must be within 90 minutes');
  check(Number.isSafeInteger(maxAttemptBytes) && maxAttemptBytes > 0 && maxAttemptBytes <= MAX_PROTECTED_ATTEMPT_BYTES, 'attempt output budget must be within 256 MiB');
  root = assertDirectoryChain(resolve(root));
  if (verifyCheckout === verifyProtectedCollectorCheckout) same(pathKey(root), pathKey(fileURLToPath(new URL('../', import.meta.url))), 'gate implementation checkout');
  const paths = Object.fromEntries(['baselineSet', 'candidateRecord', 'releaseDirectory', 'observationsDirectory', 'outputDirectory']
    .map((key) => [key, assertPathBelow(root, resolve(root, options[key]), key)]));
  for (const input of [dirname(paths.baselineSet), paths.candidateRecord, paths.releaseDirectory, paths.observationsDirectory, hostLockDirectory]) {
    check(!overlaps(input, paths.outputDirectory), 'gate output must be separate from immutable inputs and measurement lock');
  }
  const attemptId = randomUUID(), startedAt = now();
  timestamp(startedAt, 'attempt start');
  const controller = new AbortController(), combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  const timer = setTimeout(() => controller.abort(), attemptTimeoutMs), monotonicStart = performance.now();
  const expected = Object.fromEntries(['repository', 'sourceRevision', 'runId', 'runAttempt', 'manifestSha256', 'observationsSha256'].map((key) => [key, options[key]]));
  let lease, output, marker, success = false;
  const scopes = [], published = [], retractScopes = [];
  const assertOwned = () => {
    checkSignal(combined);
    assertProtectedMeasurementLeaseOwned(lease, { hostLockDirectory });
    output.assertOwned();
    check(sameEvidenceFile(marker.identity, evidencePathState(marker.path)), 'gate attempt marker identity changed');
  };
  const assertRootInventory = (names, summaries = false) => {
    output.assertOwned();
    const expected = new Map([...names.map((name) => [name, 'directory']),
      ...['attempt.in-progress.json', ...(summaries ? ['attempt.json', 'verdict.json'] : [])].map((name) => [name, 'file'])]);
    const directory = opendirSync(output.path), seen = new Set();
    try {
      for (let entry = directory.readSync(); entry; entry = directory.readSync()) {
        const state = evidencePathState(join(output.path, entry.name));
        check(expected.has(entry.name) && !state.isSymbolicLink(), 'unexpected gate root entry or required-scope directory');
        check(expected.get(entry.name) === 'directory' ? state.isDirectory() : state.isFile(), 'gate root entry type changed');
        seen.add(entry.name);
      }
    } finally { directory.closeSync(); }
    same([...seen].sort(), [...expected.keys()].sort(), 'exact active gate root inventory');
  };
  const snapshotAttempt = async (names, summaries = false) => {
    assertRootInventory(names, summaries);
    const snapshot = await snapshotTree(output.path, maxAttemptBytes, combined);
    assertRootInventory(names, summaries);
    return snapshot;
  };
  const preserveLease = (reason) => {
    if (lease && !getProtectedMeasurementLeaseState(lease).released) preserveProtectedMeasurementLease(lease, reason);
  };
  try {
    checkSignal(combined);
    lease = await acquireProtectedMeasurementLease({ hostLockDirectory, owner: { attemptId, pid: process.pid, startedAt, outputDirectory: paths.outputDirectory,
      scope: 'cooperating collectors on this runner account; physical host exclusivity is not established' } });
    output = ownDirectory(paths.outputDirectory);
    marker = await publish(output, 'attempt.in-progress.json', { schemaVersion: 1, suite: PROTECTED_GATE_ATTEMPT_SUITE,
      attemptId, startedAt, acceptanceEstablished: false });
    assertOwned();
    await snapshotAttempt([]);
    // Every awaited input or verifier boundary is followed by an ownership and
    // cancellation check. A deadline that expires inside one verifier must not
    // allow the next, potentially expensive verifier to start.
    assertOwned();
    const candidateBytes = await readBoundedFile(root, paths.candidateRecord, 1024 * 1024);
    assertOwned();
    const record = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(candidateBytes));
    const verifyInputs = async () => {
      assertOwned();
      same(await readBoundedFile(root, paths.candidateRecord, 1024 * 1024, candidateBytes.length), candidateBytes, 'original gate candidate record bytes');
      assertOwned();
      await verifyCandidate({ record, root, releaseDirectory: paths.releaseDirectory, observationsDirectory: paths.observationsDirectory, expected });
      assertOwned();
      await verifyCheckout({ root, sourceRevision: options.sourceRevision, outputDirectory: paths.outputDirectory });
      assertOwned();
      same(await readBoundedFile(root, paths.candidateRecord, 1024 * 1024, candidateBytes.length), candidateBytes, 'original gate candidate record bytes');
      assertOwned();
    };
    await verifyInputs();
    let baseline = await readProtectedBaselineSet({ path: paths.baselineSet, sha256: options.baselineSetSha256, repository: options.repository });
    assertOwned();
    const scopeInventory = baseline.baselines.map(({ scope, flavor }) => ({ scope, ...(flavor ? { flavor } : {}) }));
    for (const [index, selected] of scopeInventory.entries()) {
      assertOwned();
      await snapshotAttempt(scopes.map(({ name }) => name));
      await verifyInputs();
      baseline = await baseline.revalidate();
      assertOwned();
      for (const scope of scopes) await revalidateTree(scope.snapshot, maxAttemptBytes, combined);
      const { scope, flavor } = selected;
      const name = scope === PROTECTED_BASELINE_SCOPE ? 'comparison' : scope === PROTECTED_MEMORY_SCOPE ? 'memory' : `wasm-${flavor}`;
      const profile = scope === PROTECTED_BASELINE_SCOPE ? NATIVE_COMPARISON_COLLECTION : scope === PROTECTED_MEMORY_SCOPE ? NATIVE_MEMORY_COLLECTION : WASM_FLAVOR_COLLECTION;
      check([PROTECTED_BASELINE_SCOPE, PROTECTED_MEMORY_SCOPE, PROTECTED_WASM_SCOPE].includes(scope), 'unsupported required collection scope');
      const scopeDirectory = join(output.path, name);
      const remaining = Math.floor(attemptTimeoutMs - (performance.now() - monotonicStart));
      check(remaining > 0, 'gate attempt deadline exceeded before collection');
      const { baselineSet, baselineSetSha256, ...common } = options;
      const result = await collect(profile, { ...common, baselineEnvelope: baseline.baselines[index].input.document.path, outputDirectory: scopeDirectory },
        { root, verifyCandidate, verifyCheckout, environment, now, signal: combined, hostLockDirectory,
          measurementLease: lease, collectionTimeoutMs: remaining,
          afterObservation: async () => { assertOwned(); await snapshotAttempt([...scopes.map(({ name }) => name), name]); } });
      check(typeof result.retractSummary === 'function', 'completed collection requires an owned summary retraction capability');
      retractScopes.push(result.retractSummary);
      assertOwned();
      const envelopePath = join(scopeDirectory, 'candidate', 'envelope.json');
      same(result.envelopePath, envelopePath, 'collected candidate envelope path');
      const candidate = await readProtectedEvidence(envelopePath);
      same(candidate.envelope.scope, scope, 'collected required scope');
      if (flavor) same(candidate.envelope.flavor, flavor, 'collected required Wasm flavor');
      const snapshot = await snapshotTree(scopeDirectory, maxAttemptBytes, combined);
      const receiptBytes = await readBoundedFile(scopeDirectory, join(scopeDirectory, 'collection.json'), MAX_PROTECTED_REPORT_BYTES);
      same(JSON.parse(receiptBytes), result.receipt, 'returned collection receipt bytes');
      await bindScopeSnapshot(result, profile, candidate, snapshot);
      same(result.receipt.candidate, expected, 'collected candidate identity');
      same(result.receipt.documents, { baseline: baseline.baselines[index].input.document, candidate: candidate.document }, 'collected evidence documents');
      check(result.receipt.acceptanceEstablished === false, 'local collection must not claim protected acceptance');
      same(result.receipt.authority, authority(), 'unestablished collection authority');
      check(result.verdict.exitCode === 0 || result.verdict.exitCode === 1, 'collection must finish with valid evidence');
      const scopeStart = timestamp(result.receipt.startedAt, 'scope start'), scopeEnd = timestamp(result.receipt.completedAt, 'scope completion');
      check(scopeStart >= timestamp(startedAt, 'attempt start') && scopeEnd >= scopeStart, 'scope lies outside parent attempt interval');
      scopes.push({ ...selected, name, directory: scopeDirectory, envelopePath, candidateDocument: candidate.document, snapshot, completedAt: scopeEnd });
      check(snapshot.files.some((entry) => entry.file === 'verdict.json'), 'completed scope is missing verdict.json');
      await snapshotAttempt(scopes.map(({ name }) => name));
      await afterScope?.({ index, scope, flavor, outputDirectory: output.path, scopeDirectory });
    }
    await beforeFinalize?.({ outputDirectory: output.path });
    assertOwned();
    await snapshotAttempt(scopes.map(({ name }) => name));
    await verifyInputs();
    baseline = await baseline.revalidate();
    assertOwned();
    const entries = [];
    for (const [index, scope] of scopes.entries()) {
      await revalidateTree(scope.snapshot, maxAttemptBytes, combined);
      assertOwned();
      const { sha256, sizeBytes } = scope.candidateDocument;
      const candidate = await readProtectedEvidence(scope.envelopePath, { sha256, sizeBytes });
      assertOwned();
      entries.push({ scope: scope.scope, ...(scope.flavor ? { flavor: scope.flavor } : {}), baseline: baseline.baselines[index].input, candidate });
    }
    const verdict = { ...evaluateProtectedRequiredBackends({ policyBytes: baseline.policyBytes,
      policySha256: baseline.record.backendPolicy.sha256, entries }), suite: PROTECTED_GATE_ATTEMPT_SUITE,
    attemptId, generatedAt: now(), baselineSet: baseline.document };
    check(verdict.exitCode !== 2, `required-backend attempt is invalid or unstable: ${verdict.reasons.join('; ')}`);
    assertOwned();
    const verdictFile = await publish(output, 'verdict.json', verdict);
    published.push({ ...verdictFile, directory: output.path });
    const receipt = { schemaVersion: 1, suite: PROTECTED_GATE_ATTEMPT_SUITE, attemptId, startedAt, completedAt: now(),
      candidate: expected, candidateRecord: descriptor(portable(relative(root, paths.candidateRecord)), candidateBytes),
      baselineSet: baseline.document, scopes: scopes.map((scope) => ({ scope: scope.scope, ...(scope.flavor ? { flavor: scope.flavor } : {}),
        directory: scope.name, candidate: scope.candidateDocument,
        files: scope.snapshot.files.map(({ file, sha256, sizeBytes }) => ({ file, sha256, sizeBytes })) })),
      verdict: { ...verdictFile.reference, status: verdict.status, exitCode: verdict.exitCode },
      acceptanceEstablished: false, authority: authority(), measurementLeaseScope: 'cooperating collectors on this runner account only' };
    check(timestamp(receipt.completedAt, 'attempt completion') >= Math.max(timestamp(startedAt, 'attempt start'), ...scopes.map(({ completedAt }) => completedAt)),
      'attempt completion predates a completed scope');
    const receiptFile = await publish(output, 'attempt.json', receipt);
    published.push({ ...receiptFile, directory: output.path });
    await snapshotAttempt(scopes.map(({ name }) => name), true);
    await verifyInputs();
    baseline = await baseline.revalidate();
    for (const scope of scopes) await revalidateTree(scope.snapshot, maxAttemptBytes, combined);
    for (const file of [verdictFile, receiptFile]) same(await readBoundedFile(output.path, file.path, MAX_PROTECTED_REPORT_BYTES, file.bytes.length), file.bytes, 'original gate summary bytes');
    assertOwned();
    assertRootInventory(scopes.map(({ name }) => name), true);
    for (const scope of scopes) assertTreeIdentities(scope.snapshot);
    for (const file of [verdictFile, receiptFile]) check(sameEvidenceFile(file.identity, evidencePathState(file.path)), 'gate summary identity changed before completion');
    releaseProtectedMeasurementLease(lease);
    const leaseState = getProtectedMeasurementLeaseState(lease);
    check(leaseState.released && !leaseState.preserved && !leaseState.borrowed, 'measurement lease could not be safely released');
    output.assertOwned();
    check(sameEvidenceFile(marker.identity, evidencePathState(marker.path)), 'gate marker changed before completion');
    unlinkSync(marker.path);
    success = true;
    return { receipt, verdict, outputDirectory: output.path };
  } catch (caught) {
    const error = caught instanceof Error ? caught : new Error(String(caught));
    if (error.cleanupComplete === false || error.consumerCleanupComplete === false) preserveLease('unconfirmed child or consumer cleanup');
    if (lease && !getProtectedMeasurementLeaseState(lease).released) {
      try { assertProtectedMeasurementLeaseOwned(lease, { hostLockDirectory }); }
      catch { preserveLease('measurement lease ownership or cleanup is uncertain'); }
    }
    for (const retract of retractScopes.reverse()) {
      try { await retract(); }
      catch (cleanupError) {
        preserveLease('unconfirmed completed-scope summary cleanup');
        error.message += `; scope summary cleanup unconfirmed: ${cleanupError.message}`;
      }
    }
    if (output) {
      for (const entry of published.reverse()) {
        try {
          output.assertOwned(); assertDirectoryChain(entry.directory);
          if (sameEvidenceFile(entry.identity, evidencePathState(entry.path))) unlinkSync(entry.path);
        } catch { /* Preserve replacements or inaccessible files, not an inferred ownership claim. */ }
      }
      // Record the settled outcome, not an intention to release later in finally.
      if (lease && !getProtectedMeasurementLeaseState(lease).released) {
        try { releaseProtectedMeasurementLease(lease); }
        catch (cleanupError) { error.message += `; measurement lease cleanup unconfirmed: ${cleanupError.message}`; }
      }
      try { await publish(output, 'attempt.failed.json', { schemaVersion: 1, suite: PROTECTED_GATE_ATTEMPT_SUITE,
        attemptId, startedAt, failedAt: now(), acceptanceEstablished: false, authority: authority(),
        error: error.message.slice(0, 4096), code: error.code ?? null,
        measurementLockPreserved: lease ? getProtectedMeasurementLeaseState(lease).preserved : false }); }
      catch (markerError) { error.message += `; attempt failure marker could not be written: ${markerError.message}`; }
    }
    throw error;
  } finally {
    clearTimeout(timer);
    if (!success && lease) {
      try { releaseProtectedMeasurementLease(lease); }
      catch { /* Replaced or unconfirmed locks remain evidence; never force cleanup. */ }
    }
  }
}

export async function main(argv = process.argv.slice(2), dependencies = {}) {
  const { log = console.log, error: logError = console.error } = dependencies;
  const controller = new AbortController(), interrupt = () => controller.abort();
  process.once('SIGINT', interrupt); process.once('SIGTERM', interrupt);
  try {
    const options = parseProtectedGateArgs(argv);
    if (options.help) {
      log(`Usage: node scripts/run-protected-gate.mjs ${Object.keys(FIELDS).map((flag) => `--${flag} <value>`).join(' ')}\nOne sequential retained required-backend attempt; no rebuild, schema-2 fallback, workflow authentication or baseline authorization. Exit 0: pass; 1: stable regression; 2: invalid, unstable or interrupted.`);
      return 0;
    }
    const signal = dependencies.signal ? AbortSignal.any([dependencies.signal, controller.signal]) : controller.signal;
    const { verdict } = await runProtectedGate(options, { ...dependencies, signal });
    log(`${verdict.status}; required-backend attempt complete, acceptanceEstablished: false`);
    return verdict.exitCode;
  } catch (error) { logError(error.message); return 2; }
  finally { process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', interrupt); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
