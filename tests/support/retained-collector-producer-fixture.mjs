/**
 * TEST ONLY: real installed-package facts, synthetic full-profile measurements.
 * This subprocess fixture is never a release or performance evidence producer.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import {
  assessArtifactClaimProvenance, javascriptClosureMetadata, readRetainedReleaseProvenance,
  sha256File, verifyJavaScriptBuildIdentity,
} from '../../scripts/artifact-provenance.mjs';
import { currentPlatformTarget, nativeBinaryName } from '../../scripts/package-contract.mjs';
import { buildPairwiseComparisons, validateComparisonEvidenceReport } from '../../benchmarks/comparison-schema.mjs';
import { beginComparisonOutputAttempt, commitComparisonOutput } from '../../benchmarks/comparison-output.mjs';

const require = createRequire(import.meta.url);
export const SYNTHETIC_EVIDENCE_LABEL = 'TEST ONLY: synthetic native artifact and measurement rows; not performance or release evidence';

/** Host/software declarations below remain a fixture; only the Node/platform fields are live. */
export function normalizeFixtureEnvironment(report) {
  Object.assign(report.environment, { platform: process.platform, arch: process.arch,
    node: process.version, v8: process.versions.v8, napi: process.versions.napi });
  for (const entry of report.cases) for (const measurement of entry.measurements) {
    if (measurement.library === 'ndarx') measurement.libraryVersion = report.source.packageIdentity.version;
    if (measurement.library === 'Float64Array') measurement.libraryVersion = `V8 ${process.versions.v8}`;
  }
  report.comparisons = buildPairwiseComparisons(report.cases);
  report.testFixture = SYNTHETIC_EVIDENCE_LABEL;
  return report;
}

export function runRetainedCollectorFixtureProducer(templatePath) {
  const args = process.argv.slice(2);
  assert.equal(args.length, 8, 'fixture must consume the exact retained-runner argument tuple');
  assert.deepEqual(args.filter((_, index) => index % 2 === 0),
    ['--package-root', '--release-provenance', '--threads', '--output']);
  assert.equal(args[5], '1');
  assert.ok(process.execArgv.includes('--expose-gc'));
  const packageRoot = resolve(args[1]);
  const provenancePath = resolve(args[3]);
  const output = resolve(args[7]);
  const packageIdentity = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
  const stableEntry = join(packageRoot, 'dist', 'index.js');
  const experimentalEntry = join(packageRoot, 'dist', 'experimental.js');
  const stable = require(stableEntry);
  const experimental = require(experimentalEntry);
  // Tiny functional arithmetic is not a timing measurement. It proves npm
  // installed executable fixture exports, not just files with expected names.
  const values = stable.arange(3);
  assert.deepEqual(Array.from(stable.toTypedArray(experimental.add(values, values))), [0, 2, 4]);
  const dist = join(packageRoot, 'dist');
  const artifacts = Object.keys(require.cache)
    .filter((path) => path.startsWith(`${dist}${sep}`) && path.endsWith('.js'))
    .sort((left, right) => relative(dist, left).localeCompare(relative(dist, right)))
    .map((path) => ({ path, relativePath: relative(dist, path).split(sep).join('/'),
      sha256: sha256File(path), sizeBytes: statSync(path).size, modifiedAt: statSync(path).mtime.toISOString() }));
  const identity = verifyJavaScriptBuildIdentity(packageRoot, artifacts);
  assert.equal(identity.established, true, 'the installed JavaScript bytes must match the archived build identity');
  const releaseProvenance = readRetainedReleaseProvenance(packageRoot, provenancePath);
  const runtimeIdentity = stable.showRuntime();
  const loader = require(join(dist, 'loader.js')).loaderArtifactProvenance;
  const provenance = assessArtifactClaimProvenance({ packageMode: 'retained-package',
    sourceRevision: identity.sidecar.sourceRevision, worktreeDirty: false, releaseProvenance,
    nativeBuildIdentity: loader.bindingBuildIdentity, javascriptIdentity: identity,
    bindingMatchesJavaScript: loader.bindingMatchesJavaScript });
  assert.equal(provenance.sourceArtifactMatch, 'established');
  const nativePath = join(packageRoot, nativeBinaryName(currentPlatformTarget()));
  assert.ok(require.cache[nativePath], 'synthetic native identity must come from the installed fixture module');
  const nativeState = statSync(nativePath);
  const report = JSON.parse(readFileSync(templatePath, 'utf8'));
  report.generatedAt = new Date().toISOString();
  Object.assign(report.source, {
    gitRevision: identity.sidecar.sourceRevision,
    packageIdentity: { name: packageIdentity.name, version: packageIdentity.version },
    runtimeIdentity, nativeArtifact: { path: nativePath, sha256: sha256File(nativePath),
      sizeBytes: nativeState.size, modifiedAt: nativeState.mtime.toISOString() },
    stableEntry, experimentalEntry, loadedJavaScriptArtifacts: artifacts,
    loadedJavaScriptClosure: { root: dist, ...javascriptClosureMetadata(dist, artifacts) },
    releaseProvenance, sourceArtifactMatch: provenance.sourceArtifactMatch,
    sourceArtifactMatchComponents: provenance.sourceArtifactMatchComponents,
  });
  normalizeFixtureEnvironment(report);
  assert.deepEqual(validateComparisonEvidenceReport(report, { requireCurrentLifecycle: true }), []);
  const attempt = beginComparisonOutputAttempt(output, { suite: report.suite });
  commitComparisonOutput(attempt, `${JSON.stringify(report, null, 2)}\n`);
  console.log(SYNTHETIC_EVIDENCE_LABEL);
}
