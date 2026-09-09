/** In-process ownership of the cooperating protected-collector host lock. */
import { randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { assertDirectoryChain } from './bounded-evidence-file.mjs';
import { evidencePathState, sameEvidenceIdentity, sameEvidenceFile } from './evidence-file-identity.mjs';
import { getPhysicalTemporaryDirectory } from './physical-temporary-directory.mjs';

const leases = new WeakMap();
const borrowers = new WeakMap();
const check = (condition, message) => { if (!condition) throw new Error(message); };
const keyFor = (path) => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);

export const defaultHostMeasurementLockDirectory = () =>
  join(getPhysicalTemporaryDirectory(), 'ndarx-protected-native-measurement.lock');

function stateFor(lease) {
  const state = leases.get(lease);
  check(state, 'an original in-process protected measurement lease is required');
  return state;
}

function assertDirectoryOwned(state) {
  assertDirectoryChain(state.path);
  check(sameEvidenceIdentity(state.directoryIdentity, evidencePathState(state.path)),
    `measurement lock directory identity changed; replacement must remain untouched: ${state.path}`);
}

function assertFilesOwned(state) {
  assertDirectoryOwned(state);
  check(state.ownerIdentity && sameEvidenceFile(state.ownerIdentity, evidencePathState(join(state.path, 'owner.json'))),
    'measurement lock owner identity changed');
}

/** Serialized state is diagnostic only and cannot be used as a lease. */
export function getProtectedMeasurementLeaseState(lease) {
  const state = stateFor(lease);
  return { preserved: state.preserved, reason: state.reason, borrowed: state.borrower !== null, released: state.released };
}

/** A preserved lease is deliberately not reusable, even if its original files remain. */
export function assertProtectedMeasurementLeaseOwned(lease, { hostLockDirectory } = {}) {
  const state = stateFor(lease);
  check(!state.released, 'protected measurement lease has already been released');
  check(!state.preserved, `protected measurement lease is preserved: ${state.reason}`);
  if (hostLockDirectory !== undefined) check(keyFor(hostLockDirectory) === keyFor(state.path),
    'protected measurement lease host-lock path mismatch');
  assertFilesOwned(state);
}

export function preserveProtectedMeasurementLease(lease, reason) {
  const state = stateFor(lease);
  check(!state.released, 'cannot preserve a released protected measurement lease');
  check(typeof reason === 'string' && reason.trim() !== '', 'measurement lease preservation requires a reason');
  state.preserved = true;
  state.reason ??= reason.slice(0, 4096);
  return getProtectedMeasurementLeaseState(lease);
}

/** No stale-lock removal or identity adoption is performed on acquisition failure. */
export async function acquireProtectedMeasurementLease({
  hostLockDirectory = defaultHostMeasurementLockDirectory(), owner = {},
} = {}) {
  check(typeof hostLockDirectory === 'string' && hostLockDirectory.trim() !== '', 'measurement lock requires a path');
  check(owner && typeof owner === 'object' && !Array.isArray(owner), 'measurement lock owner must be an object');
  const bytes = Buffer.from(`${JSON.stringify({ attemptId: randomUUID(), startedAt: new Date().toISOString(), ...owner,
    pid: process.pid, scope: 'cooperating collectors on this runner account; physical host exclusivity is not established' }, null, 2)}\n`);
  check(bytes.length <= 16 * 1024, 'measurement lock owner metadata exceeds 16 KiB');
  const path = resolve(hostLockDirectory);
  assertDirectoryChain(dirname(path), { create: true });
  mkdirSync(path);
  const lease = Object.freeze({});
  const state = { path, directoryIdentity: null, ownerIdentity: null,
    preserved: false, reason: null, released: false, borrower: null };
  leases.set(lease, state);
  try {
    state.directoryIdentity = evidencePathState(path);
    assertDirectoryOwned(state);
    const temporary = join(path, `.owner.json.${randomUUID()}.tmp`);
    await writeFile(temporary, bytes, { flag: 'wx' });
    assertDirectoryOwned(state);
    linkSync(temporary, join(path, 'owner.json'));
    unlinkSync(temporary);
    state.ownerIdentity = evidencePathState(join(path, 'owner.json'));
    assertProtectedMeasurementLeaseOwned(lease);
    return lease;
  } catch (error) {
    preserveProtectedMeasurementLease(lease, `measurement lock acquisition did not finish: ${error.message}`);
    error.measurementLockPreserved = true;
    throw error;
  }
}

/** Only one nested collector may hold a borrow, including validation/cleanup. */
export function borrowProtectedMeasurementLease(lease, { hostLockDirectory } = {}) {
  assertProtectedMeasurementLeaseOwned(lease, { hostLockDirectory });
  const state = stateFor(lease);
  check(state.borrower === null, 'protected measurement lease already has an active borrower');
  const borrow = Object.freeze({});
  state.borrower = borrow;
  borrowers.set(borrow, { lease, finished: false });
  return borrow;
}

/** Returning a borrow never releases or removes the caller-owned host lock. */
export function finishProtectedMeasurementBorrow(borrow) {
  const ownership = borrowers.get(borrow);
  check(ownership && !ownership.finished, 'an active original measurement-lease borrow is required');
  const state = stateFor(ownership.lease);
  check(state.borrower === borrow, 'measurement-lease borrower identity changed');
  state.borrower = null;
  ownership.finished = true;
  return getProtectedMeasurementLeaseState(ownership.lease);
}

/** Preserve uncertainty without masking the original failure during cleanup. */
export function releaseProtectedMeasurementLease(lease) {
  const state = stateFor(lease);
  if (state.preserved || state.released) return getProtectedMeasurementLeaseState(lease);
  check(state.borrower === null, 'cannot release a protected measurement lease with an active borrower');
  try {
    assertProtectedMeasurementLeaseOwned(lease);
    check(readdirSync(state.path).length === 1, 'measurement lock has unexpected entries; preserving original owner');
    assertFilesOwned(state);
    unlinkSync(join(state.path, 'owner.json'));
    rmdirSync(state.path);
    state.released = true;
    return getProtectedMeasurementLeaseState(lease);
  } catch (error) {
    preserveProtectedMeasurementLease(lease, `measurement lock release is uncertain: ${error.message}`);
    throw error;
  }
}
