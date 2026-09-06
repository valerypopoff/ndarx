/**
 * TEST ONLY: actual installed/copy byte inspection and owned reporting process.
 * All numerical values, native/Wasm execution and worker lifetimes are synthetic.
 * This does not load a native binding, execute Wasm, or time numerical work.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve, sep } from 'node:path';
import { createWasmFlavorPackage, wasmFlavorFiles } from '../../benchmarks/wasm-flavor-package.mjs';
import { captureWasmWorkerArtifacts, verifyWasmWorkerArtifacts } from '../../benchmarks/wasm-provenance.mjs';
import { commitWasmReport } from '../../benchmarks/wasm-report.mjs';
import { validateRetainedWasmEvidenceReport } from '../../benchmarks/wasm-schema.mjs';
import { beginComparisonOutputAttempt, failComparisonOutputAttempt } from '../../benchmarks/comparison-output.mjs';
import { readRetainedReleaseProvenance } from '../../scripts/artifact-provenance.mjs';
import { currentPlatformTarget, nativeBinaryName } from '../../scripts/package-contract.mjs';
import { wasmEvidenceFixture } from './candidate-observation-fixture.mjs';
import { bindWasmCollectorReport } from './protected-wasm-collector-fixture.mjs';
import { SYNTHETIC_EVIDENCE_LABEL } from './retained-collector-producer-fixture.mjs';

export async function runRetainedWasmFixtureProducer(configurationPath) {
  const configuration = JSON.parse(await readFile(configurationPath, 'utf8'));
  const args = process.argv.slice(2);
  assert.equal(args.length, 13, 'fixture consumes the exact retained Wasm argument tuple');
  assert.deepEqual(args.filter((_, index) => [0, 2, 4, 6, 8, 10, 11].includes(index)),
    ['--package-root', '--release-provenance', '--samples', '--threads', '--wasm-flavor', '--json-only', '--json']);
  assert.equal(args[5], '4');
  assert.equal(args[7], '1');
  assert.equal(args[9], configuration.flavor);
  assert.equal(process.execArgv.includes('--expose-gc'), false);
  const sourcePackageRoot = resolve(args[1]);
  const output = resolve(args[12]);
  const releaseProvenance = readRetainedReleaseProvenance(sourcePackageRoot, resolve(args[3]));
  const buildIdentity = JSON.parse(await readFile(join(sourcePackageRoot, 'dist', 'release-metadata', 'build-identity.json'), 'utf8'));
  const metadata = JSON.parse(await readFile(join(sourcePackageRoot, 'package.json'), 'utf8'));
  const packageIdentity = { name: metadata.name, version: metadata.version };
  const attempt = beginComparisonOutputAttempt(output, { suite: 'ndarx-native-wasm-slowdown' });
  let isolation;
  try {
    isolation = await createWasmFlavorPackage(sourcePackageRoot, configuration.flavor);
    const packageRoot = isolation.packageRoot;
    await writeFile(configuration.statePath, JSON.stringify({ sourcePackageRoot, packageRoot, pid: process.pid }));
    const require = createRequire(join(packageRoot, 'dist', 'index.js'));
    const stable = require(join(packageRoot, 'dist', 'index.js'));
    assert.equal(stable.showRuntime().syntheticNonExecutableArtifact, true);
    const nativePath = join(packageRoot, nativeBinaryName(currentPlatformTarget()));
    assert.ok(require.cache[nativePath], 'synthetic facade must honestly register its nonexecutable native member');
    const loadedJavaScriptPaths = Object.keys(require.cache).filter((path) =>
      path.startsWith(`${join(packageRoot, 'dist')}${sep}`) && path.endsWith('.js'));
    const native = await captureWasmWorkerArtifacts({ packageRoot, tier: 'native',
      loadedNativePaths: [nativePath], loadedJavaScriptPaths, loadedWasmPaths: [], wasmFlavor: configuration.flavor });
    // These are byte declarations for simulated workers, not claims that this
    // one reporting process loaded the nonexecutable Wasm fixture.
    const wasm = await captureWasmWorkerArtifacts({ packageRoot, tier: 'wasm',
      loadedNativePaths: [], loadedJavaScriptPaths,
      loadedWasmPaths: wasmFlavorFiles(configuration.flavor).map((path) => join(packageRoot, path)),
      wasmFlavor: configuration.flavor });
    const report = wasmEvidenceFixture({ packageIdentity, sourceRevision: buildIdentity.sourceRevision,
      manifestSha256: releaseProvenance.manifestSha256, flavor: configuration.flavor,
      generatedAt: configuration.generatedAt, packageRoot, sourcePackageRoot });
    bindWasmCollectorReport(report, { packageRoot, sourcePackageRoot,
      nativeDescriptor: native.nativeArtifact, javascriptArtifacts: native.loadedJavaScriptArtifacts,
      wasmArtifacts: wasm.loadedWasmArtifacts, copiedArtifacts: isolation.metadata.copiedArtifacts,
      generatedAt: configuration.generatedAt, releaseProvenance });
    let ordinal = 0;
    for (const pair of report.samples) for (const tier of pair.order.split('->')) {
      pair[tier].execution.pid = process.pid + 1_000_000 + ordinal++;
    }
    report.testFixture = SYNTHETIC_EVIDENCE_LABEL;
    report.syntheticExecution = 'TEST ONLY: all worker intervals and full-policy measurements are fabricated; real parent lifecycle is recorded separately by the integration harness';
    if (configuration.mutation === 'isolated-copy') {
      await appendFile(join(packageRoot, wasmFlavorFiles(configuration.flavor)[1]), '\n');
    }
    for (const pair of report.samples) for (const tier of pair.order.split('->')) {
      await verifyWasmWorkerArtifacts(pair[tier], { packageRoot });
    }
    isolation.assertSelectedArtifacts(wasm.loadedWasmArtifacts);
    await isolation.assertUnchanged();
    assert.deepEqual(validateRetainedWasmEvidenceReport(report, { packageIdentity,
      sourceRevision: buildIdentity.sourceRevision, manifestSha256: releaseProvenance.manifestSha256,
      buildIdentity }, { flavor: configuration.flavor }), []);
    commitWasmReport(report, null, attempt, isolation);
    assert.equal(existsSync(packageRoot), false, 'selected isolation is removed before report publication returns');
    console.log(SYNTHETIC_EVIDENCE_LABEL);
  } catch (error) {
    failComparisonOutputAttempt(attempt, error);
    throw error;
  } finally { isolation?.dispose(); }
}
