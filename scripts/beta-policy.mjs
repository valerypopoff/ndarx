import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { alternateLibcPackage, beta } from './beta-lifecycle.mjs';
import { DIRECT_PUBLISH_GUARD, NODE_ENGINE_RANGE, PLATFORM_PACKAGES,
  SUPPORTED_NODE_MAJORS, assertNoInstallLifecycleScripts, platformOptionalDependencies } from './package-contract.mjs';
import { npmTagForReleaseVersion, publishAuthorityForVersion, assertReleaseDocumentation } from './release-policy.mjs';

export const steps = ['native-clean-ci-app-uninstall','wasm-clean-ci-app-uninstall','upgrade-via-next',
  'withdraw-next-and-restore-prior-lock','reject-damaged-root-and-recover','missing-native-fallback-and-recovery',
  'restore-next-reinstall-uninstall'];

export function checkBeta(root) {
  const text = f => readFileSync(join(root,f),'utf8').replaceAll('\r\n','\n');
  const json = f => JSON.parse(text(f));
  const pkg = json('package.json');
  assert.equal(pkg.name,'ndarx');
  const contract = json('docs/public-api-contract.json');
  assert.equal(contract.contractVersion, beta);
  assert.equal(json('package-lock.json').packages[''].version, beta);
  assert.deepEqual(pkg.optionalDependencies, platformOptionalDependencies('ndarx',beta));
  for (const p of [pkg, ...PLATFORM_PACKAGES.map(p => json('npm/'+p.target+'/package.json'))]) {
    assert.equal(p.version,beta);
    assert.equal(p.engines.node,NODE_ENGINE_RANGE);
    assertNoInstallLifecycleScripts(p);
    assert.equal(p.scripts.prepublishOnly,DIRECT_PUBLISH_GUARD);
  }
  const readme = text('README.md');
  const [intro, checkout] = readme.split('## Try it from this checkout');
  assert.match(intro,/Unpublished beta candidate/);
  assert.match(intro,/feedback\.mjs verify native/);
  const [local, future] = checkout.split('## Install and run');
  assert.match(local,/npm run recipes -- rank/);
  assert.doesNotMatch(intro + local,/npm install --save-exact ndarx@/);
  assert.ok(future.includes('npm install --save-exact ndarx@'+beta));
  assert.match(future,/Only after publication/);
  assertReleaseDocumentation({version:beta,changelog:text('CHANGELOG.md'),limitations:text('docs/beta.md')});
  // The alpha path and its OIDC successor must never accept this rehearsal.
  assert.throws(() => publishAuthorityForVersion(beta), /No publication authority/);
  assert.throws(() => npmTagForReleaseVersion(beta, beta), /Refusing publication/);
}

// CSV, batch, array applications and finance, in runConsumerSuites order.
// The frozen source predates the camera and embedding recipes and six alert/forecast tests.
export function applicationExpectations(source) {
  return source === '690956664f38c9fe81a90d8aee1d7a212d612041'
    ? { recipes: 7, counts: [33, 68, 67, 5] }
    : { recipes: 9, counts: [33, 68, 73, 5] };
}

export function checkReports(reports, source, manifest) {
  const expected = applicationExpectations(source);
  assert.match(source,/^[0-9a-f]{40}$/);
  assert.match(manifest,/^[0-9a-f]{64}$/);
  const pending = new Set(PLATFORM_PACKAGES.flatMap(({target}) =>
    SUPPORTED_NODE_MAJORS.map(major => target + '/' + major)));
  for (const r of reports) {
    assert.equal(r.schema,1);
    assert.equal(r.source,source);
    assert.equal(r.manifest,manifest);
    assert.equal(r.version,beta);
    assert.equal(r.registryWrites,0);
    assert.match(r.node,/^v\d+\.\d+\.\d+$/);
    assert.match(r.npm,/^\d+\.\d+\.\d+$/);
    assert.ok(pending.delete(r.target+'/'+r.node.slice(1).split('.')[0]),'unexpected or duplicate runtime');
    if (r.extraOnRestore !== null) {
      assert.equal(r.extraOnRestore, alternateLibcPackage(r.target, r.npm));
    }
    assert.deepEqual(r.steps,steps);
    assert.deepEqual(r.applications.map(app => app.tier),['native','wasm']);
    for (const a of r.applications) {
      assert.deepEqual(a.examples,['esm','commonjs','typescript']);
      assert.equal(a.recipes, expected.recipes);
      assert.deepEqual(a.counts, expected.counts);
      const score = a.observed.match(/^Observed worker regression, 40 held-out predictions, RMSE \(ms\) ([\d.]+)$/);
      assert.ok(score && Math.abs(Number(score[1])-2.421273321837531) < 1e-9, 'held-out regression');
    }
  }
  assert.equal(pending.size,0,'missing runtime checks: ' + [...pending].join(', '));
}
