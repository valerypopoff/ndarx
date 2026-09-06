/** Synthetic measurements/authority only; installed byte reads and flavor isolation are real. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fixtureBuildIdentity } from './candidate-observation-fixture.mjs';
import { bindWasmReview, encodeWasm, rewriteWasmJson, rewriteWasmReport, wasmFixture } from './protected-wasm-fixture.mjs';
import { JAVASCRIPT_BUILD_IDENTITY_SIDECAR, javascriptClosureMetadata } from '../../scripts/artifact-provenance.mjs';
import { currentPlatformTarget, nativeBinaryName, platformPackageName } from '../../scripts/package-contract.mjs';
import { captureBenchmarkThreadEnvironment } from '../../benchmarks/environment.mjs';
import { createWasmFlavorPackage, WASM_FLAVOR_BASE_NAMES, wasmFlavorFiles } from '../../benchmarks/wasm-flavor-package.mjs';
import { protectedWasmBuild, protectedWasmConditions, verifyProtectedWasmEvidenceBytes } from '../../benchmarks/protected-wasm-schema.mjs';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const bytesDescriptor = (bytes) => ({ sha256: hash(bytes), sizeBytes: bytes.length });
const portableDescriptor = ({ relativePath, sha256, sizeBytes }) => ({ relativePath, sha256, sizeBytes });
const target = currentPlatformTarget();

/**
 * Rebind synthetic declarations, never real source files. Explicit retained
 * provenance keeps its original hash/archives and returns null; otherwise the
 * returned Buffer is the synthetic source release record the unit fixture writes.
 */
export function bindWasmCollectorReport(report, { packageRoot, sourcePackageRoot, nativeDescriptor,
  javascriptArtifacts, wasmArtifacts, copiedArtifacts, generatedAt, releaseProvenance }) {
  const provenance = report.artifactProvenance;
  nativeDescriptor ??= provenance.nativeArtifact;
  javascriptArtifacts ??= provenance.loadedJavaScriptArtifacts;
  wasmArtifacts ??= provenance.wasmArtifacts;
  copiedArtifacts ??= provenance.flavorIsolation.copiedArtifacts.map((entry) => ({ ...entry,
    relativePath: entry.relativePath === nativeBinaryName(report.runtime.native.platform.target)
      ? nativeBinaryName(target) : entry.relativePath }));
  const flavor = report.selection.wasmFlavor;
  const javascript = javascriptArtifacts.map((entry) => ({ path: join(packageRoot, 'dist', entry.relativePath), ...portableDescriptor(entry) }))
    .sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  const wasm = wasmFlavorFiles(flavor).map((relativePath) => {
    const entry = wasmArtifacts.find((artifact) => artifact.relativePath === relativePath);
    assert.ok(entry, `missing synthetic selected artifact ${relativePath}`);
    return { path: join(packageRoot, relativePath), ...portableDescriptor(entry) };
  });
  const native = { path: join(packageRoot, nativeBinaryName(target)), sha256: nativeDescriptor.sha256, sizeBytes: nativeDescriptor.sizeBytes };
  Object.assign(provenance, { packageRoot, nativeArtifact: native, loadedJavaScriptArtifacts: javascript,
    loadedJavaScriptClosure: javascriptClosureMetadata('', javascript), wasmArtifacts: wasm,
    flavorIsolation: { schemaVersion: 1, mode: 'disposable-package-flavor-isolation', requestedFlavor: flavor,
      sourcePackageRoot, packageRoot, copiedArtifacts: copiedArtifacts.map(portableDescriptor)
        .sort((left, right) => left.relativePath.localeCompare(right.relativePath)) } });
  let releaseBytes = null;
  if (releaseProvenance) provenance.releaseProvenance = structuredClone(releaseProvenance);
  else {
    const archives = structuredClone(provenance.releaseProvenance.archives);
    const platform = archives.find((entry) => entry.name !== 'ndarx');
    platform.name = platformPackageName('ndarx', target);
    platform.file = `${platform.name}-${provenance.packageIdentity.version}.tgz`;
    const release = { schemaVersion: 1, packageRoot: sourcePackageRoot, packageIdentity: provenance.packageIdentity,
      manifestSha256: provenance.releaseProvenance.manifestSha256, archives };
    releaseBytes = encodeWasm(release);
    provenance.releaseProvenance = { path: join(sourcePackageRoot, 'benchmark-release-provenance.json'),
      sha256: hash(releaseBytes), manifestSha256: release.manifestSha256, archives };
  }
  const engine = { engine: 'node', node: process.version, v8: process.versions.v8,
    napi: process.versions.napi ?? null, modules: process.versions.modules ?? null };
  const host = { platform: process.platform, arch: process.arch, node: engine.node, v8: engine.v8, napi: engine.napi ?? 'unavailable' };
  Object.assign(report.environment, host);
  const delta = generatedAt === undefined ? 0 : Date.parse(generatedAt) - Date.parse(report.generatedAt);
  for (const sample of report.samples) for (const tier of ['native', 'wasm']) {
    const run = sample[tier];
    Object.assign(run.environment, host);
    run.runtime.platform = { target, package: tier === 'native' ? platformPackageName('ndarx', target) : null,
      os: process.platform, arch: process.arch };
    run.runtime.runtime = { ...engine };
    Object.assign(run.artifactProvenance, { packageRoot, loadedJavaScriptArtifacts: structuredClone(javascript),
      loadedJavaScriptClosure: structuredClone(provenance.loadedJavaScriptClosure),
      nativeArtifact: tier === 'native' ? structuredClone(native) : null,
      loadedNativeArtifacts: tier === 'native' ? [native.path] : [], loadedWasmArtifacts: tier === 'wasm' ? structuredClone(wasm) : [] });
    if (generatedAt !== undefined) {
      for (const key of ['startedAt', 'completedAt']) run.execution[key] = new Date(Date.parse(run.execution[key]) + delta).toISOString();
      run.timestamp = new Date(Date.parse(run.timestamp) + delta).toISOString();
    }
  }
  if (generatedAt !== undefined) report.generatedAt = generatedAt;
  report.runtime = { native: structuredClone(report.samples[0].native.runtime), wasm: structuredClone(report.samples[0].wasm.runtime) };
  report.artifacts = [native, javascript.find((entry) => entry.relativePath === 'index.js'), ...wasm]
    .map((entry) => ({ ...entry, status: 'present' }));
  return releaseBytes;
}

async function writeBundle(directory, input) {
  await mkdir(directory, { recursive: true });
  for (const [file, bytes] of input.files) {
    const path = join(directory, file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
  const path = join(directory, 'envelope.json');
  await writeFile(path, encodeWasm(input.envelope));
  return path;
}

/** Every process/measurement clock here is injected; no native/Wasm code is run. */
export async function setupProtectedWasmCollector(t, configuration = {}) {
  const pair = wasmFixture(configuration);
  const flavor = pair.baseline.envelope.flavor;
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-protected-wasm-unit-')));
  // Even incomplete-cleanup tests own only inert fixture files, never live children.
  t.after(() => rm(root, { recursive: true, force: true }));
  const nativeBytes = Buffer.from('SYNTHETIC non-executable native collector fixture');
  const javascriptBytes = new Map([
    ['index.js', Buffer.from('exports.fixture = require("./internal/runtime.js");\n')],
    ['internal/runtime.js', Buffer.from('module.exports = "synthetic Wasm evidence only";\n')],
  ]);
  const wasmBytes = new Map(Object.keys(WASM_FLAVOR_BASE_NAMES).flatMap((value) => wasmFlavorFiles(value)
    .map((relativePath) => [relativePath, Buffer.from(`SYNTHETIC non-executable ${relativePath}\n`)])));
  const nativeDescriptor = bytesDescriptor(nativeBytes);
  const javascriptArtifacts = [...javascriptBytes].map(([relativePath, bytes]) => ({ relativePath, ...bytesDescriptor(bytes) }));
  const wasmArtifacts = [...wasmBytes].map(([relativePath, bytes]) => ({ relativePath, ...bytesDescriptor(bytes) }));
  const rootEntryBytes = Buffer.from('module.exports = {};\n');
  const experimentalBytes = Buffer.from('module.exports = require("./index.js");\n');
  const auxiliaryBytes = new Map([
    ['dist/experimental.js', experimentalBytes], ['dist/empty.d.ts', Buffer.alloc(0)],
    ['wasm-dist/package.json', Buffer.from('{"type":"commonjs"}\n')],
    ...Object.values(WASM_FLAVOR_BASE_NAMES).flatMap((base) => [
      [`wasm-dist/${base}.d.ts`, Buffer.from('// synthetic declaration\n')],
      [`wasm-dist/${base}_bg.wasm.d.ts`, Buffer.from('// synthetic binary declaration\n')],
    ]),
  ]);
  const artifactInputs = { nativeDescriptor, javascriptArtifacts, wasmArtifacts };
  const buildFor = (revision) => {
    const build = structuredClone(fixtureBuildIdentity(revision));
    build.javascriptClosures.stable = javascriptClosureMetadata('', javascriptArtifacts);
    build.javascriptClosures.experimental = javascriptClosureMetadata('', [...javascriptArtifacts,
      { relativePath: 'experimental.js', ...bytesDescriptor(experimentalBytes) }]);
    build.javascriptClosures.comparison = build.javascriptClosures.experimental;
    return build;
  };
  const copiesFor = (report) => [
    { relativePath: 'package.json', ...bytesDescriptor(encodeWasm(report.artifactProvenance.packageIdentity)) },
    { relativePath: 'index.js', ...bytesDescriptor(rootEntryBytes) },
    { relativePath: nativeBinaryName(target), ...nativeDescriptor },
    ...javascriptArtifacts.map((entry) => ({ ...entry, relativePath: `dist/${entry.relativePath}` })),
    ...wasmArtifacts.filter((entry) => wasmFlavorFiles(flavor).includes(entry.relativePath)),
    ...[...auxiliaryBytes].filter(([relativePath]) => !relativePath.startsWith('wasm-dist/')
      || relativePath === 'wasm-dist/package.json' || relativePath === `wasm-dist/${WASM_FLAVOR_BASE_NAMES[flavor]}.d.ts`
      || relativePath === `wasm-dist/${WASM_FLAVOR_BASE_NAMES[flavor]}_bg.wasm.d.ts`)
      .map(([relativePath, bytes]) => ({ relativePath, ...bytesDescriptor(bytes) })),
    { relativePath: JAVASCRIPT_BUILD_IDENTITY_SIDECAR, ...bytesDescriptor(encodeWasm(buildFor(report.source.gitRevision))) },
  ];
  for (const role of ['baseline', 'candidate']) {
    for (let index = 0; index < 3; index += 1) rewriteWasmReport(pair[role], index, (report) => bindWasmCollectorReport(report, {
      ...artifactInputs, packageRoot: join(root, `template-${role}-isolated-${index}`, 'package'),
      sourcePackageRoot: join(root, `template-${role}-source-${index}`, 'node_modules', 'ndarx'), copiedArtifacts: copiesFor(report),
    }));
    const report = JSON.parse(pair[role].files.get('reports/1.json'));
    pair[role].envelope.build = protectedWasmBuild(report);
    rewriteWasmJson(pair[role], 'hostProfile', (host) => { host.environment = protectedWasmConditions(report).environment; });
  }
  bindWasmReview(pair);
  for (const role of ['baseline', 'candidate']) verifyProtectedWasmEvidenceBytes(pair[role].envelope, pair[role].files);
  const buildIdentity = buildFor('c'.repeat(40));
  const record = { repository: 'fixture/ndarx', sourceRevision: 'c'.repeat(40),
    package: { name: 'ndarx', version: '0.1.0-alpha.2' }, workflow: { runId: 123, runAttempt: 2 },
    manifest: { file: 'manifest.json', sha256: 'd'.repeat(64) },
    observations: { manifest: { file: 'manifest.json', sha256: 'e'.repeat(64) } },
    buildIdentity, archives: pair.candidate.envelope.build.archives };
  const options = { baselineEnvelope: await writeBundle(join(root, 'baseline'), pair.baseline),
    candidateRecord: join(root, 'candidate-record.json'), releaseDirectory: join(root, 'release'),
    observationsDirectory: join(root, 'alpha-observations'), outputDirectory: join(root, 'protected'),
    repository: record.repository, sourceRevision: record.sourceRevision, runId: record.workflow.runId,
    runAttempt: record.workflow.runAttempt, manifestSha256: record.manifest.sha256, observationsSha256: record.observations.manifest.sha256 };
  await writeFile(options.candidateRecord, encodeWasm(record));
  await mkdir(options.releaseDirectory);
  await mkdir(options.observationsDirectory);
  const retainedPath = join(options.releaseDirectory, 'immutable-archive.fixture');
  const retainedBytes = Buffer.from('SYNTHETIC immutable archive authority fixture');
  await writeFile(retainedPath, retainedBytes);
  // Freeze the authoritative byte snapshot once, before any injected mutation.
  const sourceFiles = new Map([
    ['package.json', encodeWasm(record.package)], ['index.js', rootEntryBytes],
    [nativeBinaryName(target), nativeBytes], [JAVASCRIPT_BUILD_IDENTITY_SIDECAR, encodeWasm(buildIdentity)],
    ...[...javascriptBytes].map(([relativePath, bytes]) => [`dist/${relativePath}`, bytes]), ...wasmBytes, ...auxiliaryBytes,
  ]);
  const archives = { rootPackage: record.package, rootBuildIdentity: buildIdentity, manifestSha256: record.manifest.sha256,
    manifest: { root: record.archives.find((entry) => entry.name === 'ndarx'),
      platforms: [{ ...record.archives.find((entry) => entry.name !== 'ndarx'), target }] },
    platformNativeArtifacts: new Map([[target, nativeDescriptor]]),
    rootWasmArtifacts: new Map(wasmArtifacts.map(({ relativePath, ...descriptor }) => [relativePath, descriptor])),
    rootRuntimeArtifacts: new Map([...sourceFiles].filter(([relativePath]) => !relativePath.endsWith('.node'))
      .map(([relativePath, bytes]) => [relativePath, bytesDescriptor(bytes)])) };
  const control = {};
  const calls = [];
  const events = [];
  const originalReports = [];
  let active = 0;
  let verifierCalls = 0;
  let clock = Date.parse('2026-09-06T12:00:00.000Z');
  const now = () => new Date(clock += 1000).toISOString();
  const policy = JSON.parse(pair.baseline.files.get(pair.baseline.envelope.policy.file));
  let firstIsolatedRoot;
  const dependencies = {
    root, hostLockDirectory: join(root, 'host.lock'), now,
    environment: { ...policy.measurement.threadEnvironment, NDARX_FORCE_WASM: '1' },
    verifyCheckout: async ({ root: actualRoot, sourceRevision }) => {
      assert.equal(actualRoot, root); assert.equal(sourceRevision, record.sourceRevision);
      return { root, sourceRevision, worktreeDirty: false };
    },
    verifyCandidate: async (input) => {
      verifierCalls += 1;
      assert.equal(input.root, root);
      assert.equal(input.releaseDirectory, options.releaseDirectory);
      assert.equal(input.observationsDirectory, options.observationsDirectory);
      assert.deepEqual(input.record, record);
      assert.deepEqual(input.expected, { repository: options.repository, sourceRevision: options.sourceRevision,
        runId: options.runId, runAttempt: options.runAttempt, manifestSha256: options.manifestSha256,
        observationsSha256: options.observationsSha256 });
      assert.deepEqual(await readFile(retainedPath), retainedBytes, 'retained archive authority bytes changed');
      return { record, stagingDirectory: options.releaseDirectory, manifestSha256: record.manifest.sha256,
        observationsSha256: record.observations.manifest.sha256 };
    },
    runRetained: async (input, context) => {
      assert.equal(++active, 1, 'injected Wasm producers must not overlap');
      const index = calls.length;
      calls.push({ input, context }); events.push(`start:${index}`);
      const consumer = join(root, `consumer-${control.consumerIndex ?? index + 1}`);
      const sourcePackageRoot = join(consumer, 'node_modules', 'ndarx');
      let isolation;
      try {
        const output = join(options.outputDirectory, 'candidate', 'reports', `${index + 1}.json`);
        assert.equal(input.suite, 'wasm'); assert.equal(input.releaseDirectory, options.releaseDirectory);
        assert.deepEqual(input.passthrough, ['--samples', '4', '--threads', '1', '--wasm-flavor', flavor, '--json-only', '--json', output]);
        assert.equal(context.root, root); assert.ok(context.signal instanceof AbortSignal);
        assert.equal(typeof context.afterProducer, 'function'); assert.equal(context.stdio, 'pipe'); assert.equal(context.maxBuffer, 1024 * 1024);
        assert.deepEqual(captureBenchmarkThreadEnvironment(context.environment), policy.measurement.threadEnvironment);
        assert.equal(context.environment.NDARX_FORCE_WASM, undefined);
        for (const [relativePath, bytes] of sourceFiles) {
          const path = join(sourcePackageRoot, relativePath);
          await mkdir(dirname(path), { recursive: true }); await writeFile(path, bytes);
        }
        const startedAt = now();
        isolation = await createWasmFlavorPackage(sourcePackageRoot, flavor);
        firstIsolatedRoot ??= isolation.packageRoot;
        const packageRoot = control.reuseIsolatedRoot ? firstIsolatedRoot : isolation.packageRoot;
        const report = JSON.parse(pair.candidate.files.get(`reports/${index + 1}.json`));
        const generatedAt = new Date(clock += 100_000).toISOString();
        const releaseBytes = bindWasmCollectorReport(report, { ...artifactInputs, packageRoot, sourcePackageRoot,
          copiedArtifacts: isolation.metadata.copiedArtifacts, generatedAt });
        await writeFile(report.artifactProvenance.releaseProvenance.path, releaseBytes);
        const details = { index, input, context, output, report, packageRoot, sourcePackageRoot, isolation };
        await control.beforeDispose?.(details);
        await isolation.assertUnchanged();
        isolation.dispose();
        events.push(`isolated-cleaned:${index}`);
        const bytes = encodeWasm(report); originalReports.push(bytes); await writeFile(output, bytes);
        const completedAt = now();
        const entrypoint = join(root, 'benchmarks', 'wasm-report.mjs');
        const execution = { pid: 123 + index, startedAt, completedAt, status: 0, signal: null };
        const producer = { command: process.execPath, entrypoint,
          args: [entrypoint, '--package-root', sourcePackageRoot,
            '--release-provenance', join(sourcePackageRoot, 'benchmark-release-provenance.json'), ...input.passthrough],
          result: { status: 0, signal: null, stdout: '', stderr: '', execution } };
        const hook = { suite: 'wasm', packageRoot: sourcePackageRoot, target, archives, buildIdentity,
          manifestSha256: record.manifest.sha256, producer, signal: context.signal };
        Object.assign(details, { hook });
        await control.beforeHook?.(details);
        context.signal.throwIfAborted();
        if (!control.skipHook) {
          await context.afterProducer(hook); events.push(`inspected:${index}`);
          if (control.repeatHook) await context.afterProducer(hook);
        }
        await control.afterHook?.(details);
        context.signal.throwIfAborted();
        const receipt = { schemaVersion: 1, suite: 'wasm', target, packageIdentity: record.package,
          archiveManifestSha256: record.manifest.sha256, packageRoot: sourcePackageRoot,
          producer: { command: producer.command, entrypoint, args: [...producer.args], execution: structuredClone(execution), stdout: '', stderr: '' },
          consumerCleanupComplete: control.cleanupComplete !== false };
        await control.mutateReceipt?.(receipt, details);
        return receipt;
      } finally {
        isolation?.dispose();
        if (control.cleanupComplete !== false) {
          await rm(consumer, { recursive: true, force: true }); events.push(`cleaned:${index}`);
        }
        events.push(`end:${index}`); active -= 1;
      }
    },
  };
  return { root, pair, record, options, dependencies, archives, control, calls, events, originalReports, retainedPath,
    artifactInputs, nativeBytes, javascriptBytes, wasmBytes, target, verifierCalls: () => verifierCalls };
}
