// Promotion consumes a separate, reviewed Git blob. Never check out its
// branch, evaluate its contents as code or substitute a worktree file.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBoundedFile } from './bounded-evidence-file.mjs';
import { readCheckoutGitState } from './artifact-provenance.mjs';
import { verifyCandidateRecord } from './candidate-record.mjs';
import { installs, isBlindHost, planFor, sha, verifyApplications } from './application-evidence.mjs';

const limit = 32 * 1024 ** 2;
const decode = bytes => JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
const encode = value => Buffer.from(JSON.stringify(value) + '\n');
const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args],
  { maxBuffer: limit, windowsHide: true, timeout: 30000 });
const decimal = value => {
  assert.match(value, /^[1-9]\d*$/);
  assert.ok(Number.isSafeInteger(Number(value)));
  return Number(value);
};

export async function loadCandidate(expected = {}, root = process.cwd()) {
  const base = join(root, 'candidate-evidence');
  const bytes = await readBoundedFile(root, join(base, 'candidate-record.json'), 1024 ** 2);
  const verified = await verifyCandidateRecord({ root, expected, record: decode(bytes),
    releaseDirectory: join(base, 'release-packages'), observationsDirectory: join(base, 'observations') });
  return { ...verified, recordSha256: sha(bytes) };
}

export function checkCandidateSource(revision) {
  assert.deepEqual(readCheckoutGitState(process.cwd(), { statusPathspec: ['.', ':(exclude)candidate-evidence'] }),
    { gitRevision: revision, worktreeDirty: false }, 'require clean candidate checkout');
}

export function readApprovedBlob(oid, digest, readGit = git) {
  assert.match(oid, /^[a-f0-9]{40}$/, 'missing or invalid approved A5 Git blob');
  assert.match(digest, /^[a-f0-9]{64}$/, 'missing or invalid A5 digest');
  assert.equal(readGit('cat-file', '-t', oid).toString().trim(), 'blob');
  const length = decimal(readGit('cat-file', '-s', oid).toString().trim());
  assert.ok(length <= limit, 'oversized A5 evidence');
  const bytes = readGit('cat-file', 'blob', oid);
  assert.equal(bytes.length, length);
  assert.equal(sha(bytes), digest, 'approved A5 digest mismatch');
  const report = decode(bytes);
  assert.ok(encode(report).equals(bytes), 'noncanonical or duplicate JSON fields');
  return report;
}

export function assertUnexpired(expiresAt, now = Date.now()) {
  assert.ok(now < Date.parse(expiresAt), 'candidate expired before registry write');
}

export async function verifyPromotion(releaseDirectory, env = process.env) {
  const report = readApprovedBlob(env.NDARX_APPROVED_A5_BLOB, env.NDARX_APPROVED_A5_SHA256);
  const repository = env.GITHUB_REPOSITORY;
  assert.ok(repository);
  assert.match(env.NDARX_APPROVED_MANIFEST_SHA256, /^[a-f0-9]{64}$/);
  const sourceRevision = git('rev-parse', '--verify', 'HEAD').toString().trim();
  assert.equal(sourceRevision, env.NDARX_CANDIDATE_REVISION, 'promotion checkout changed');
  const candidate = await loadCandidate({ repository, sourceRevision,
    runId: decimal(env.NDARX_CANDIDATE_RUN_ID), runAttempt: decimal(env.NDARX_CANDIDATE_RUN_ATTEMPT),
    manifestSha256: env.NDARX_APPROVED_MANIFEST_SHA256 });
  assert.equal(resolve(releaseDirectory), candidate.stagingDirectory);
  assert.equal(env.NDARX_RELEASE_TAG, 'v' + candidate.record.package.version);
  const results = verifyApplications(report, candidate);
  console.log('Verified A5', env.NDARX_APPROVED_A5_SHA256, 'for', sourceRevision,
    results.length, 'installations and', results.reduce((n,r) => n + r.controls, 0), 'ordinary controls');
  return candidate.record.expiresAt;
}

async function main([mode, dir, ...extra]) {
  assert.equal(extra.length, 0);
  if (mode === 'verify' && !dir) return verifyPromotion('candidate-evidence/release-packages');
  assert.ok(dir && ['prepare', 'seal'].includes(mode), 'expected prepare <dir>, seal <dir> or verify');
  const candidate = await loadCandidate();
  checkCandidateSource(candidate.record.sourceRevision);
  const base = resolve(dir);
  const save = (name, value) => {
    const bytes = encode(value);
    assert.ok(bytes.length <= limit);
    writeFileSync(join(base, name), bytes, { flag: 'wx' });
    console.log(name, sha(bytes));
  };
  if (mode === 'prepare') {
    const seeds = { native: randomBytes(4).readUInt32LE(), wasm: randomBytes(4).readUInt32LE() };
    return save('plan.json', planFor(candidate, new Date().toISOString(), seeds));
  }
  const read = async name => decode(await readBoundedFile(base, join(base, name), limit));
  const plan = await read('plan.json');
  const groups = [];
  for (const spec of installs) {
    const name = spec.id.replaceAll('/', '-');
    const group = await read(name + '.json');
    assert.ok(!Object.hasOwn(group, 'blind'), 'blind sessions must be supplied separately');
    if (isBlindHost(spec)) {
      group.blind = await read('blind-' + spec.tier + '.json');
    }
    groups.push(group);
  }
  const report = { plan, groups, review: await read('review.json') };
  verifyApplications(report, candidate);
  save('application-evidence.json', report);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    // No untrusted output or assertion payloads in a privileged Actions log.
    const detail = process.argv[2] === 'verify' ? error.code || error.name : error.message.slice(0, 800);
    console.error('Application evidence check failed:', detail);
    process.exitCode = 1;
  });
}
