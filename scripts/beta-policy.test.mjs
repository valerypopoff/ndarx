import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { beta } from './beta-lifecycle.mjs';
import { checkReports, steps } from './beta-policy.mjs';
import { PLATFORM_PACKAGES, SUPPORTED_NODE_MAJORS } from './package-contract.mjs';

const source = 'a'.repeat(40);
const manifest = 'b'.repeat(64);
const reports = PLATFORM_PACKAGES.flatMap(({target}) => SUPPORTED_NODE_MAJORS.map(major => ({
  schema: 1, version: beta, source, manifest, target, node: 'v'+major+'.0.0', npm: '11.12.1',
  registryWrites: 0, extraOnRestore: null, steps,
  applications: ['native','wasm'].map(tier => ({
    tier, recipes: 9, examples: ['esm','commonjs','typescript'], counts: [33,68,73,5],
    observed: 'Observed worker regression, 40 held-out predictions, RMSE (ms) 2.421273321837531',
  })),
})));

test('the frozen beta still requires exactly its original seven recipes', () => {
  const old = structuredClone(reports);
  const revision = '690956664f38c9fe81a90d8aee1d7a212d612041';
  for (const report of old) {
    report.source = revision;
    for (const app of report.applications) {
      app.recipes = 7;
      app.counts = [33, 68, 67, 5];
    }
  }
  checkReports(old, revision, manifest);
  for (const [set, rev, otherCount] of [[old, revision, 73], [reports, source, 67]]) {
    for (const tier of [0, 1]) {
      const altered = structuredClone(set);
      altered[0].applications[tier].counts[2] = otherCount;
      assert.throws(() => checkReports(altered, rev, manifest));
    }
  }
  old[0].applications[0].recipes++;
  assert.throws(() => checkReports(old, revision, manifest));
});

test('require every target exactly once per supported runtime', () => {
  assert.equal(reports.length, 21);
  checkReports(reports, source, manifest);
  assert.throws(() => checkReports(reports.slice(1), source, manifest), /missing runtime/);
  assert.throws(() => checkReports([...reports, reports[0]], source, manifest), /duplicate/);
  for (const [sha, digest] of [['',manifest],[source,''],[source,'b'.repeat(63)]]) {
    assert.throws(() => checkReports(reports, sha, digest));
  }
});

test('reject mixed bundles, skipped checks, writes and inaccurate results', () => {
  for (const change of [
    r => r.source = 'c'.repeat(40), r => r.manifest = 'd'.repeat(64), r => r.version = '0.1.0-beta.0',
    r => r.target = 'unsupported', r => r.node = 'v25.0.0', r => r.registryWrites++,
    r => r.extraOnRestore = 'ndarx-linux-x64-gnu',
    r => r.steps = r.steps.slice(1), r => r.applications.pop(), r => r.applications[0].tier = 'wasm',
    r => r.applications[0].recipes--, r => r.applications[1].examples.pop(),
    r => r.applications[0].counts[1]--, r => r.applications[1].counts[2]--,
    r => r.applications[0].counts.pop(), r => r.applications[1].observed += 'x',
    r => r.applications[1].observed = r.applications[1].observed.replace('2.42','1.42'),
  ]) {
    const altered = structuredClone(reports);
    change(altered.at(-1));
    assert.throws(() => checkReports(altered, source, manifest), String(change));
  }
});

test('only npm 10 may retain a same-architecture alternate Linux libc on restore', () => {
  const copy = structuredClone(reports);
  const linux = copy.find(r => r.target === 'linux-arm64-musl');
  linux.npm = '10.9.8';
  linux.extraOnRestore = 'ndarx-linux-arm64-gnu';
  checkReports(copy, source, manifest);
  linux.extraOnRestore = 'ndarx-linux-x64-gnu';
  assert.throws(() => checkReports(copy, source, manifest));
  linux.extraOnRestore = 'ndarx-linux-arm64-gnu';
  linux.npm = '11.12.1';
  assert.throws(() => checkReports(copy, source, manifest));
});

test('beta rehearsal stays on a test branch without publishing authority', () => {
  const workflow = readFileSync(new URL('../.github/workflows/beta.yml', import.meta.url),'utf8').replaceAll('\r\n','\n');
  assert.match(workflow, /on:\n  push:\n    branches: \[codex\/beta-attest\]\n\npermissions:\n  contents: read\n\n/);
  const [build, protectedJobs, extra] = workflow.split('\n  attest:\n');
  assert.equal(extra, undefined);
  const [signing, verification] = protectedJobs.split('\n  verify-provenance:\n');
  assert.doesNotMatch(build + verification, /: write\b|id-token:|environment:/);
  assert.doesNotMatch(workflow, /secrets\.|npm (publish|dist-tag|stage|login)|git push|NODE_AUTH_TOKEN|NPM_TOKEN/i);
  assert.match(signing, /needs: \[assemble-packages, verify\]/);
  assert.match(signing, /environment: beta-attestation-rehearsal\n    permissions:\n      contents: read\n      id-token: write\n      attestations: write\n/);
  assert.doesNotMatch(signing, /checkout@|npm |node |uses: \.\//);
  // Pin all privileged steps, including subject validation, for explicit review.
  assert.equal(createHash('sha256').update(signing).digest('hex'), '3a500ce7032436500dc4bc3f0f7d6e06743dd80c261fd066353c0a78b07d810e');
  assert.equal(signing.match(/subject-name: 'pkg:npm\//g)?.length, 8);
  assert.match(verification, /gh attestation verify/);
  assert.ok(verification.includes('cp "$name.sigstore" "$name.json"'));
  assert.ok(verification.includes('--digest-alg sha512 --bundle "$name.json"'));
  assert.match(verification, /--source-digest "\$GITHUB_SHA" --source-ref "\$GITHUB_REF" --deny-self-hosted-runners/);
  assert.equal(workflow.match(/npm run release:pack /g)?.length, 1);
  assert.match(workflow, /node scripts\/check-beta\.mjs results "\$GITHUB_SHA" "\$DIGEST"/);
});
