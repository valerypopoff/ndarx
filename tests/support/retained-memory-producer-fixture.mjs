/** TEST ONLY: synthetic RSS declarations, real installed-package byte identities; no memory measurements. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import {
  assessArtifactClaimProvenance, javascriptClosureMetadata, readRetainedReleaseProvenance,
  sha256File, verifyJavaScriptBuildIdentity,
} from '../../scripts/artifact-provenance.mjs';
import { currentPlatformTarget, nativeBinaryName } from '../../scripts/package-contract.mjs';
import { captureMemoryNativeArtifact } from '../../benchmarks/memory-provenance.mjs';
import { validateMemoryEvidenceReport } from '../../benchmarks/memory-schema.mjs';
import { beginComparisonOutputAttempt, commitComparisonOutput } from '../../benchmarks/comparison-output.mjs';
import { SYNTHETIC_EVIDENCE_LABEL } from './retained-collector-producer-fixture.mjs';

/** The physical host/software declarations remain synthetic except these live runtime fields. */
export function normalizeMemoryFixtureEnvironment(report) {
  Object.assign(report.environment, { platform: process.platform, arch: process.arch,
    node: process.version, v8: process.versions.v8, napi: process.versions.napi });
  report.node = process.version;
  report.testFixture = SYNTHETIC_EVIDENCE_LABEL;
  return report;
}

export async function runRetainedMemoryFixtureProducer(templatePath) {
  const args = process.argv.slice(2);
  assert.equal(args.length, 6, 'fixture must consume the exact retained memory argument tuple');
  assert.deepEqual(args.filter((_, index) => index % 2 === 0), ['--package-root', '--release-provenance', '--json']);
  assert.ok(process.execArgv.includes('--expose-gc'));
  const packageRoot = resolve(args[1]);
  const output = resolve(args[5]);
  const require = createRequire(join(packageRoot, 'dist', 'index.js'));
  const stable = require(join(packageRoot, 'dist', 'index.js'));
  const values = stable.arange(3);
  assert.deepEqual(Array.from(stable.toTypedArray(stable.add(values, values))), [0, 2, 4]);
  assert.equal(stable.showRuntime().syntheticNonExecutableArtifact, true);
  const packageIdentity = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
  const dist = join(packageRoot, 'dist');
  const artifacts = Object.keys(require.cache)
    .filter((path) => path.startsWith(`${dist}${sep}`) && path.endsWith('.js')).sort()
    .map((path) => ({ path, relativePath: relative(dist, path).split(sep).join('/'),
      sha256: sha256File(path), sizeBytes: statSync(path).size }));
  const identity = verifyJavaScriptBuildIdentity(packageRoot, artifacts, { closureKind: 'stable' });
  assert.equal(identity.established, true);
  const releaseProvenance = readRetainedReleaseProvenance(packageRoot, resolve(args[3]));
  const nativePath = join(packageRoot, nativeBinaryName(currentPlatformTarget()));
  assert.ok(require.cache[nativePath], 'the synthetic native artifact must come from the installed facade');
  const nativeArtifact = await captureMemoryNativeArtifact(packageRoot, [nativePath]);
  const loader = require(join(dist, 'loader.js')).loaderArtifactProvenance;
  const assessment = assessArtifactClaimProvenance({ packageMode: 'retained-package',
    sourceRevision: identity.sidecar.sourceRevision, worktreeDirty: false, releaseProvenance,
    nativeBuildIdentity: loader.bindingBuildIdentity, javascriptIdentity: identity,
    bindingMatchesJavaScript: loader.bindingMatchesJavaScript });
  assert.equal(assessment.sourceArtifactMatch, 'established');
  const report = normalizeMemoryFixtureEnvironment(JSON.parse(readFileSync(templatePath, 'utf8')));
  report.generatedAt = new Date().toISOString();
  report.packageVersion = packageIdentity.version;
  report.packageIdentity = { name: packageIdentity.name, version: packageIdentity.version };
  report.source = { gitRevision: identity.sidecar.sourceRevision, worktreeDirty: false };
  report.claimEligibility = assessment.claimEligibility;
  Object.assign(report.artifactProvenance, {
    packageMode: 'retained-package', packageRoot, packageIdentity: report.packageIdentity,
    bindingBuildIdentity: loader.bindingBuildIdentity, javascriptBuildIdentity: identity.sidecar.sourceRevision,
    javascriptIdentityReason: null, javascriptClosureKind: 'stable',
    loadedJavaScriptArtifacts: artifacts, loadedJavaScriptClosure: javascriptClosureMetadata('', artifacts),
    nativeArtifact, loadedNativeArtifacts: [nativePath], releaseProvenance,
    sourceArtifactMatch: assessment.sourceArtifactMatch, sourceArtifactMatchComponents: assessment.sourceArtifactMatchComponents,
  });
  assert.deepEqual(validateMemoryEvidenceReport(report), []);
  const attempt = beginComparisonOutputAttempt(output, { suite: report.suite });
  commitComparisonOutput(attempt, `${JSON.stringify(report, null, 2)}\n`);
  console.log(SYNTHETIC_EVIDENCE_LABEL);
}
