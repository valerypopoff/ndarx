import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getPhysicalTemporaryDirectory } from './physical-temporary-directory.mjs';
import { collectProtectedEvidence } from './collect-protected-evidence.mjs';
import { WASM_FLAVOR_COLLECTION } from './protected-collection-profiles.mjs';
import { setupProtectedWasmCollector } from '../tests/support/protected-wasm-collector-fixture.mjs';
import {
  acquireProtectedMeasurementLease, assertProtectedMeasurementLeaseOwned, borrowProtectedMeasurementLease,
  defaultHostMeasurementLockDirectory, finishProtectedMeasurementBorrow, getProtectedMeasurementLeaseState,
  preserveProtectedMeasurementLease, releaseProtectedMeasurementLease,
} from './protected-measurement-lease.mjs';

async function setup(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-measurement-lease-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const hostLockDirectory = join(root, 'host.lock');
  return { root, hostLockDirectory, ownerPath: join(hostLockDirectory, 'owner.json') };
}

test('default lease path is the shared physical temporary native-measurement lock', () => {
  assert.equal(defaultHostMeasurementLockDirectory(),
    join(getPhysicalTemporaryDirectory(), 'ndarx-protected-native-measurement.lock'));
});

test('owned lock acquisition and release retain the original owner metadata contract', async (t) => {
  const paths = await setup(t);
  const owner = { attemptId: 'attempt-fixture', startedAt: '2026-09-07T00:00:00.000Z', outputDirectory: join(paths.root, 'output') };
  const lease = await acquireProtectedMeasurementLease({ ...paths, owner });
  owner.attemptId = 'changed caller object';
  const written = JSON.parse(await readFile(paths.ownerPath, 'utf8'));
  assert.equal(written.attemptId, 'attempt-fixture');
  assert.equal(written.pid, process.pid);
  assert.match(written.scope, /physical host exclusivity is not established/);
  assert.equal(Object.isFrozen(lease), true);
  assertProtectedMeasurementLeaseOwned(lease, paths);
  assert.deepEqual(getProtectedMeasurementLeaseState(lease), { preserved: false, reason: null, borrowed: false, released: false });
  assert.equal(releaseProtectedMeasurementLease(lease).released, true);
  assert.equal(releaseProtectedMeasurementLease(lease).released, true);
  await assert.rejects(readdir(paths.hostLockDirectory), { code: 'ENOENT' });
  assert.throws(() => assertProtectedMeasurementLeaseOwned(lease), /released/);
  assert.throws(() => borrowProtectedMeasurementLease(lease), /released/);
});

test('serialized, copied, and lookalike objects cannot grant measurement authority', async (t) => {
  const paths = await setup(t);
  const lease = await acquireProtectedMeasurementLease(paths);
  try {
    for (const forged of [null, false, {}, { ...lease }, structuredClone(lease), getProtectedMeasurementLeaseState(lease),
      { path: paths.hostLockDirectory, assertOwned() {}, release() {} }]) {
      assert.throws(() => assertProtectedMeasurementLeaseOwned(forged), /original in-process/);
      assert.throws(() => releaseProtectedMeasurementLease(forged), /original in-process/);
      assert.throws(() => preserveProtectedMeasurementLease(forged, 'forged'), /original in-process/);
      assert.throws(() => borrowProtectedMeasurementLease(forged), /original in-process/);
    }
  } finally { releaseProtectedMeasurementLease(lease); }
});

test('one active borrower excludes overlaps and cannot release its caller-owned lease', async (t) => {
  const paths = await setup(t);
  const lease = await acquireProtectedMeasurementLease(paths);
  const borrow = borrowProtectedMeasurementLease(lease, paths);
  assert.throws(() => borrowProtectedMeasurementLease(lease, paths), /active borrower/);
  assert.throws(() => releaseProtectedMeasurementLease(lease), /active borrower/);
  assert.throws(() => releaseProtectedMeasurementLease(borrow), /original in-process/);
  assert.throws(() => finishProtectedMeasurementBorrow(lease), /active original/);
  assert.throws(() => finishProtectedMeasurementBorrow({ ...borrow }), /active original/);
  assert.equal(finishProtectedMeasurementBorrow(borrow).borrowed, false);
  assert.throws(() => finishProtectedMeasurementBorrow(borrow), /active original/);
  const next = borrowProtectedMeasurementLease(lease, paths);
  finishProtectedMeasurementBorrow(next);
  assertProtectedMeasurementLeaseOwned(lease, paths);
  releaseProtectedMeasurementLease(lease);
});

test('a lease cannot stand in for a different host-lock path', async (t) => {
  const paths = await setup(t);
  const lease = await acquireProtectedMeasurementLease(paths);
  try {
    const wrong = { hostLockDirectory: join(paths.root, 'different.lock') };
    assert.throws(() => assertProtectedMeasurementLeaseOwned(lease, wrong), /path mismatch/);
    assert.throws(() => borrowProtectedMeasurementLease(lease, wrong), /path mismatch/);
    assert.equal(getProtectedMeasurementLeaseState(lease).borrowed, false);
    assertProtectedMeasurementLeaseOwned(lease, paths);
  } finally { releaseProtectedMeasurementLease(lease); }
});

test('uncertain cleanup preserves the original lock and cannot be cleared or reused', async (t) => {
  const paths = await setup(t);
  const lease = await acquireProtectedMeasurementLease(paths);
  const before = await readFile(paths.ownerPath);
  const borrow = borrowProtectedMeasurementLease(lease, paths);
  assert.throws(() => preserveProtectedMeasurementLease(lease, ''), /requires a reason/);
  preserveProtectedMeasurementLease(lease, 'child cleanup not confirmed');
  preserveProtectedMeasurementLease(lease, 'later failure');
  assert.equal(releaseProtectedMeasurementLease(lease).preserved, true, 'cleanup must not mask the original failure');
  finishProtectedMeasurementBorrow(borrow);
  assert.deepEqual(getProtectedMeasurementLeaseState(lease), {
    preserved: true, reason: 'child cleanup not confirmed', borrowed: false, released: false,
  });
  assert.throws(() => assertProtectedMeasurementLeaseOwned(lease), /preserved/);
  assert.throws(() => borrowProtectedMeasurementLease(lease), /preserved/);
  assert.equal(releaseProtectedMeasurementLease(lease).released, false);
  assert.deepEqual(await readFile(paths.ownerPath), before);
});

test('existing lock ownership and oversized owner metadata are never overwritten', async (t) => {
  const paths = await setup(t);
  await assert.rejects(acquireProtectedMeasurementLease({ ...paths, owner: { oversized: 'x'.repeat(17 * 1024) } }), /16 KiB/);
  await assert.rejects(readdir(paths.hostLockDirectory), { code: 'ENOENT' });
  await mkdir(paths.hostLockDirectory);
  await writeFile(paths.ownerPath, 'original owner');
  await assert.rejects(acquireProtectedMeasurementLease(paths), /exist/i);
  assert.equal(await readFile(paths.ownerPath, 'utf8'), 'original owner');
});

test('modified and replacement owner files preserve both the lock and unexpected owner bytes', async (t) => {
  for (const replace of [false, true]) {
    const paths = await setup(t);
    const lease = await acquireProtectedMeasurementLease(paths);
    if (replace) await rename(paths.ownerPath, join(paths.root, 'original-owner.json'));
    await writeFile(paths.ownerPath, 'unexpected owner');
    assert.throws(() => assertProtectedMeasurementLeaseOwned(lease), /owner identity/);
    assert.throws(() => releaseProtectedMeasurementLease(lease), /owner identity/);
    assert.equal(getProtectedMeasurementLeaseState(lease).preserved, true);
    assert.equal(releaseProtectedMeasurementLease(lease).released, false);
    assert.equal(await readFile(paths.ownerPath, 'utf8'), 'unexpected owner');
  }
});

test('a replacement lock directory and unexpected entries are preserved without deleting owners', async (t) => {
  for (const replacement of [false, true]) {
    const paths = await setup(t);
    const lease = await acquireProtectedMeasurementLease(paths);
    if (replacement) {
      await rename(paths.hostLockDirectory, join(paths.root, 'original-lock'));
      await mkdir(paths.hostLockDirectory);
      await writeFile(paths.ownerPath, 'replacement owner');
    } else await writeFile(join(paths.hostLockDirectory, 'unexpected.txt'), 'retain me');
    const before = await readFile(paths.ownerPath);
    assert.throws(() => releaseProtectedMeasurementLease(lease), /identity|unexpected entries/);
    assert.equal(getProtectedMeasurementLeaseState(lease).preserved, true);
    assert.deepEqual(await readFile(paths.ownerPath), before);
  }
});

async function collectorFixture(t) {
  // Reuse the real three-observation profile and schema. This existing helper
  // injects all process/measurement clocks and never runs native or Wasm code.
  const paths = await setupProtectedWasmCollector(t);
  const hostLockDirectory = paths.dependencies.hostLockDirectory;
  return { ...paths, hostLockDirectory, ownerPath: join(hostLockDirectory, 'owner.json'), profile: WASM_FLAVOR_COLLECTION };
}

test('a completed nested collector returns its borrow but keeps the caller-owned lock', async (t) => {
  const paths = await collectorFixture(t);
  const lease = await acquireProtectedMeasurementLease(paths);
  const owner = await readFile(paths.ownerPath);
  const result = await collectProtectedEvidence(paths.profile, paths.options, { ...paths.dependencies, measurementLease: lease });
  assert.equal(result.verdict.exitCode, 0);
  assert.equal(paths.calls.length, 3);
  for (const [kind, name] of [['collection', 'collection.json'], ['verdict', 'verdict.json']]) {
    const bytes = await readFile(join(paths.options.outputDirectory, name));
    assert.deepEqual(result.summaryDocuments[kind], { file: name,
      sha256: createHash('sha256').update(bytes).digest('hex'), sizeBytes: bytes.length });
  }
  assert.deepEqual(getProtectedMeasurementLeaseState(lease), { preserved: false, reason: null, borrowed: false, released: false });
  assert.deepEqual(await readFile(paths.ownerPath), owner);
  assertProtectedMeasurementLeaseOwned(lease, paths);
  assert.equal(typeof result.retractSummary, 'function');
  const originalEnvelope = await readFile(result.envelopePath);
  const originalProcess = join(paths.options.outputDirectory, 'processes', 'retained-fixture.json');
  await writeFile(originalProcess, 'original process evidence');
  result.retractSummary();
  result.retractSummary();
  await assert.rejects(readFile(join(paths.options.outputDirectory, 'collection.json')), { code: 'ENOENT' });
  await assert.rejects(readFile(join(paths.options.outputDirectory, 'verdict.json')), { code: 'ENOENT' });
  assert.deepEqual(await readFile(result.envelopePath), originalEnvelope);
  assert.equal(await readFile(originalProcess, 'utf8'), 'original process evidence');
  releaseProtectedMeasurementLease(lease);
});

test('summary retraction preserves changed or replaced summary files while retracting other originals', async (t) => {
  for (const replace of [false, true]) {
    const paths = await collectorFixture(t);
    const result = await collectProtectedEvidence(paths.profile, paths.options, paths.dependencies);
    const verdict = join(paths.options.outputDirectory, 'verdict.json');
    if (replace) await rename(verdict, join(paths.root, 'original-verdict.json'));
    await writeFile(verdict, 'replacement verdict');
    assert.throws(() => result.retractSummary(), /summary identity changed/);
    assert.equal(await readFile(verdict, 'utf8'), 'replacement verdict');
    await assert.rejects(readFile(join(paths.options.outputDirectory, 'collection.json')), { code: 'ENOENT' });
    await readFile(result.envelopePath);
  }
});

test('summary retraction never adopts a replacement output directory', async (t) => {
  const paths = await collectorFixture(t);
  const result = await collectProtectedEvidence(paths.profile, paths.options, paths.dependencies);
  await rename(paths.options.outputDirectory, join(paths.root, 'original-output'));
  await mkdir(paths.options.outputDirectory);
  const replacement = join(paths.options.outputDirectory, 'collection.json');
  await writeFile(replacement, 'replacement collection');
  assert.throws(() => result.retractSummary(), /directory identity changed/);
  assert.equal(await readFile(replacement, 'utf8'), 'replacement collection');
  await readFile(join(paths.root, 'original-output', 'collection.json'));
  await readFile(join(paths.root, 'original-output', 'verdict.json'));
});

test('a rejected nested collector returns its borrow without releasing a healthy caller lease', async (t) => {
  const paths = await collectorFixture(t);
  const lease = await acquireProtectedMeasurementLease(paths);
  await assert.rejects(collectProtectedEvidence(paths.profile, paths.options, { ...paths.dependencies, measurementLease: lease,
    verifyCheckout: async () => { throw new Error('rejected checkout'); } }), /rejected checkout/);
  assert.equal(getProtectedMeasurementLeaseState(lease).borrowed, false);
  assertProtectedMeasurementLeaseOwned(lease, paths);
  releaseProtectedMeasurementLease(lease);
});

test('nested cleanup uncertainty marks the caller lease preserved and still returns the borrow', async (t) => {
  for (const field of ['cleanupComplete', 'consumerCleanupComplete']) {
    const paths = await collectorFixture(t);
    const lease = await acquireProtectedMeasurementLease(paths);
    if (field === 'consumerCleanupComplete') paths.control.cleanupComplete = false;
    else {
      const run = paths.dependencies.runRetained;
      paths.dependencies.runRetained = async (...args) => {
        await run(...args);
        throw Object.assign(new Error('uncertain process cleanup'), { cleanupComplete: false });
      };
    }
    await assert.rejects(collectProtectedEvidence(paths.profile, paths.options,
      { ...paths.dependencies, measurementLease: lease }), /cleanup/);
    assert.equal(paths.calls.length, 1);
    const failure = JSON.parse(await readFile(join(paths.options.outputDirectory, 'collection.failed.json'), 'utf8'));
    assert.equal(failure.measurementLockPreserved, true);
    const state = getProtectedMeasurementLeaseState(lease);
    assert.equal(state.borrowed, false);
    assert.equal(state.preserved, true);
    assert.equal(releaseProtectedMeasurementLease(lease).released, false);
    await readFile(paths.ownerPath);
  }
});

test('nested collection rejects a concurrent borrower before candidate or checkout verification', async (t) => {
  const paths = await collectorFixture(t);
  const lease = await acquireProtectedMeasurementLease(paths);
  const borrow = borrowProtectedMeasurementLease(lease, paths);
  let verifications = 0;
  try {
    await assert.rejects(collectProtectedEvidence(paths.profile, paths.options, { ...paths.dependencies, measurementLease: lease,
      verifyCheckout: async () => { verifications += 1; }, verifyCandidate: async () => { verifications += 1; } }), /active borrower/);
    assert.equal(verifications, 0);
    assert.equal(getProtectedMeasurementLeaseState(lease).borrowed, true);
    assert.equal(getProtectedMeasurementLeaseState(lease).preserved, false);
  } finally { finishProtectedMeasurementBorrow(borrow); releaseProtectedMeasurementLease(lease); }
});

test('a nested collector holds its exclusive borrow throughout asynchronous preflight', async (t) => {
  const paths = await collectorFixture(t);
  const lease = await acquireProtectedMeasurementLease(paths);
  let entered;
  let resume;
  const started = new Promise((resolve) => { entered = resolve; });
  const hold = new Promise((resolve) => { resume = resolve; });
  const first = assert.rejects(collectProtectedEvidence(paths.profile, paths.options, { ...paths.dependencies,
    measurementLease: lease, verifyCheckout: async () => { entered(); await hold; throw new Error('stop first collector'); } }), /stop first collector/);
  await Promise.race([started, first.then(() => assert.fail('collector stopped before entering preflight'))]);
  let checks = 0;
  try {
    await assert.rejects(collectProtectedEvidence(paths.profile, { ...paths.options, outputDirectory: join(paths.root, 'second-output') },
      { ...paths.dependencies, measurementLease: lease, verifyCheckout: async () => { checks += 1; },
        verifyCandidate: async () => { checks += 1; } }), /active borrower/);
    assert.equal(checks, 0);
    assert.equal(getProtectedMeasurementLeaseState(lease).borrowed, true);
  } finally { resume(); await first; }
  assert.equal(getProtectedMeasurementLeaseState(lease).borrowed, false);
  assertProtectedMeasurementLeaseOwned(lease, paths);
  releaseProtectedMeasurementLease(lease);
});

test('nested collection requires an original lease for the exact host-lock path', async (t) => {
  const paths = await collectorFixture(t);
  const lease = await acquireProtectedMeasurementLease(paths);
  try {
    for (const measurementLease of [true, { ...lease }]) await assert.rejects(
      collectProtectedEvidence(paths.profile, paths.options, { ...paths.dependencies, measurementLease }), /original in-process/);
    await assert.rejects(collectProtectedEvidence(paths.profile, paths.options, { ...paths.dependencies, measurementLease: lease,
      hostLockDirectory: join(paths.root, 'other.lock') }), /path mismatch/);
    assert.equal(getProtectedMeasurementLeaseState(lease).borrowed, false);
    assertProtectedMeasurementLeaseOwned(lease, paths);
  } finally { releaseProtectedMeasurementLease(lease); }
});
