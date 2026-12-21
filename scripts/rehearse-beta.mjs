import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { currentPlatformTarget, nodeVersionSatisfiesContract } from './package-contract.mjs';
import { loadReleaseArchives } from './release-archives.mjs';
import { beta, lifecycle, snapshot } from './beta-lifecycle.mjs';
import { installedApplication } from './beta-application.mjs';

const [directory, manifest, output, ...extra] = process.argv.slice(2);
assert.ok(directory && output && !extra.length && /^[a-f0-9]{64}$/.test(manifest),
  'Usage: npm run beta:rehearse -- <release-packages> <manifest-sha256> <new-report.json>');
assert.ok(nodeVersionSatisfiesContract(process.version));
const root = resolve(import.meta.dirname, '..');
const source = execFileSync('git', ['rev-parse','HEAD'], { cwd:root, encoding:'utf8' }).trim();
const target = currentPlatformTarget();
if (process.env.EXPECTED_TARGET) assert.equal(target, process.env.EXPECTED_TARGET);
if (process.env.EXPECTED_NODE) assert.equal(process.versions.node.split('.')[0], process.env.EXPECTED_NODE);
const archives = await loadReleaseArchives(resolve(directory), { root });
assert.equal(archives.manifestSha256, manifest);
assert.equal(archives.rootPackage.version, beta);
assert.equal(archives.rootBuildIdentity?.sourceRevision, source);
const packages = [snapshot(archives.rootTarball, archives.manifest.root),
  ...archives.manifest.platforms.map(entry => snapshot(archives.platformTarballs.get(entry.target),entry))];
const applications = [];
const results = await lifecycle(packages, source, (cwd, env, tier) => {
  const result = installedApplication(cwd, env, tier, source);
  applications.push(result);
  console.log('Installed application passed', JSON.stringify(result));
});
const report = { schema:1, source, manifest, version:beta, node:process.version, target, applications, ...results };
writeFileSync(output, JSON.stringify(report,null,2)+'\n', {flag:'wx'});
console.log('Beta lifecycle passed', JSON.stringify(report));
