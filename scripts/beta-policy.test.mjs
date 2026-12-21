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
    tier, recipes: 7, examples: ['esm','commonjs','typescript'], counts: [33,68,67,5],
    observed: 'Observed worker regression, 40 held-out predictions, RMSE (ms) 2.421273321837531',
  })),
})));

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
    r => r.applications[0].counts[1]--, r => r.applications[1].observed += 'x',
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
  assert.match(workflow, /on:\n  push:\n    branches: \[codex\/beta1-rehearsal\]\n\npermissions:\n  contents: read\n\n/);
  assert.doesNotMatch(workflow, /: write\b|secrets\.|id-token:|npm publish|npm dist-tag|environment:|git push/);
  assert.equal(workflow.match(/npm run release:pack /g)?.length, 1);
  assert.match(workflow, /node scripts\/check-beta\.mjs results "\$GITHUB_SHA" "\$DIGEST"/);
});
