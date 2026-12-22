// Offline decision rules only. There is deliberately no npm transport here.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadReleaseArchives } from './release-archives.mjs';
import { checkBeta, checkReports } from './beta-policy.mjs';
import { beta, snapshot } from './beta-lifecycle.mjs';
import { PLATFORM_PACKAGES } from './package-contract.mjs';

export const candidate = Object.freeze({
  scope: 'offline-only', version: beta, tag: 'next', owner: 'valerypopoff',
  source: '690956664f38c9fe81a90d8aee1d7a212d612041',
  manifest: 'a8136cd8571632e4763facc15e61e02e60bba29a775c43dea072597ae9fce5b5',
  evidence: '09e7fd19e47753e1d2c7753ce87267a32543a8ca6598827fdc6ba73b0bd42fd9',
});
export const names = Object.freeze([...PLATFORM_PACKAGES.map(p => 'ndarx-' + p.target), 'ndarx']);
export const digest = data => createHash('sha256').update(data).digest('hex');

export async function qualify(root, directory, reports, summary) {
  checkBeta(root);
  const raw = readFileSync(summary);
  assert.equal(digest(raw), candidate.evidence, 'wrong P1 receipt');
  const receipt = JSON.parse(raw);
  assert.equal(receipt.source, candidate.source);
  assert.equal(receipt.manifest, candidate.manifest);
  const rows = readdirSync(reports).sort().map(f => JSON.parse(readFileSync(join(reports, f))));
  checkReports(rows, candidate.source, candidate.manifest);
  assert.deepEqual(rows.map(({ target, node, npm, extraOnRestore, applications }) => ({
    target, node, npm, extraOnRestore,
    applications: applications.map(({ tier, counts, recipes, observed }) => ({
      tier, tests: counts.reduce((a, b) => a + b), recipes, observed,
    })),
  })), receipt.runs, 'runtime reports differ from P1');
  const bundle = await loadReleaseArchives(directory, { root });
  assert.equal(bundle.manifestSha256, candidate.manifest);
  assert.equal(bundle.rootBuildIdentity.sourceRevision, candidate.source);
  assert.equal(bundle.rootPackage.version, beta);
  const files = [...bundle.manifest.platforms, bundle.manifest.root];
  assert.deepEqual([bundle.manifest.root, ...bundle.manifest.platforms], receipt.files);
  assert.deepEqual(files.map(e => e.name), names);
  return files.map(e => {
    const path = e.target ? bundle.platformTarballs.get(e.target) : bundle.rootTarball;
    const { bytes, integrity } = snapshot(path, e);
    return { name: e.name, sha256: e.sha256, integrity, bytes };
  });
}

// Model the outputs a trusted registry and provenance verifier would provide.
// A local match is never a signature or an authorization to publish.
export function expected(entry) {
  return { name: entry.name, owners: [candidate.owner], versions: [beta],
    sha256: entry.sha256, integrity: entry.integrity, deprecated: false,
    provenance: { source: candidate.source, manifest: candidate.manifest, subject: entry.sha256 },
    tags: { next: beta } };
}

// Only a contiguous prefix of fully verified packages may precede the next
// action. A missing tag is repairable only inside the pending upload.
export function reconcile(entries, registry, journal) {
  assert.deepEqual(entries.map(e => e.name), names);
  assert.deepEqual(Object.keys(registry).sort(), [...names].sort());
  assert.deepEqual(journal.candidate, candidate);
  assert.deepEqual(Object.keys(journal).sort(), ['candidate', 'confirmed', 'pending']);
  assert.deepEqual(journal.confirmed, names.slice(0, journal.confirmed.length));
  const index = journal.confirmed.length;
  const intent = journal.pending;
  if (intent !== null) {
    assert.ok(index < names.length);
    assert.deepEqual(intent, { name: names[index], sha256: entries[index].sha256 });
  }
  let action = 'complete';
  for (const [i, entry] of entries.entries()) {
    const state = registry[entry.name];
    if (i < index) {
      assert.deepEqual(state, expected(entry), 'confirmed package changed: ' + entry.name);
    } else if (state === null) {
      if (i === index) action = intent ? 'resolve-absence' : 'upload';
    } else {
      assert.ok(i === index && intent, 'unexpected existing name or premature root: ' + entry.name);
      const tagged = Object.hasOwn(state.tags, 'next');
      const match = expected(entry);
      if (!tagged) match.tags = {};
      assert.deepEqual(state, match, 'conflicting pending package: ' + entry.name);
      action = tagged ? 'acknowledge' : 'resolve-tag';
    }
  }
  return { action, name: names[index] ?? null, state: digest(JSON.stringify({ registry, journal })) };
}

// Review is a synthetic one-use capability scoped to exactly one observed
// state and action. A mismatch burns the review even if the caller retries.
export function mockReviewer() {
  const issued = new Map();
  return {
    review(decision, now) {
      assert.ok(['upload', 'restore-next'].includes(decision.action), 'decision is not writable');
      const approval = { ...decision, ...candidate, id: randomUUID(), issued: now, expires: now + 20 * 60_000 };
      issued.set(approval.id, structuredClone(approval));
      return approval;
    },
    consume(approval, decision, now) {
      const original = issued.get(approval.id);
      assert.ok(original, 'unknown or consumed review');
      issued.delete(approval.id);
      assert.deepEqual(approval, original);
      assert.ok(now >= approval.issued && now < approval.expires, 'invalid review window');
      assert.deepEqual(approval, { ...candidate, ...decision, id: approval.id,
        issued: approval.issued, expires: approval.expires });
    },
  };
}
