import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as physicalTemporaryDirectory from '../../scripts/physical-temporary-directory.mjs';
import { readBoundedFile } from '../../scripts/bounded-evidence-file.mjs';
import { evaluateCurrentAlphaPerformanceFloor } from '../../benchmarks/alpha-performance-floor.mjs';
import { comparisonReport } from '../support/candidate-observation-fixture.mjs';

import {
  BUILD_IDENTITY_SCHEMA,
  JAVASCRIPT_BUILD_IDENTITY_SIDECAR,
  assessArtifactClaimProvenance,
  javascriptClosureMetadata,
  readRetainedReleaseProvenance,
} from '../../scripts/artifact-provenance.mjs';
import {
  parseRetainedBenchmarkArgs,
  runRetainedBenchmark,
  runRetainedBenchmarkCli,
} from '../../scripts/benchmark-retained-package.mjs';

const SHA = 'a'.repeat(40);
const DIGEST = 'b'.repeat(64);
const SCORECARD_RUNTIME_IDENTITY = {
  package: { name: 'ndarx', version: '0.1.0-alpha.1', buildIdentity: SHA },
  backend: { tier: 'native', wasmFlavor: null, nativeFallbackReason: null },
  platform: { target: 'win32-x64-msvc', package: 'ndarx-win32-x64-msvc', os: 'win32', arch: 'x64' },
  runtime: { engine: 'node', node: 'v24.18.0', v8: '13.6', napi: '10', modules: '137' },
};
const temporaryRoots: string[] = [];

async function createPackageRoot(): Promise<string> {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-retained-provenance-')));
  temporaryRoots.push(root);
  return writePackageRoot(root);
}

async function writePackageRoot(root: string): Promise<string> {
  await mkdir(join(root, 'dist'), { recursive: true });
  await writeFile(join(root, 'package.json'), '{"name":"ndarx","version":"0.0.1"}\n', 'utf8');
  await writeFile(join(root, 'index.js'), 'module.exports = {};\n', 'utf8');
  await writeFile(join(root, 'dist', 'index.js'), 'exports.index = true;\n', 'utf8');
  await writeFile(join(root, 'dist', 'experimental.js'), 'exports.experimental = true;\n', 'utf8');
  return root;
}

async function createRunnerFixture() {
  const root = await createPackageRoot();
  await mkdir(join(root, 'wasm-dist'));
  const archives = {
    manifestSha256: DIGEST,
    stagingDirectory: root,
    rootTarball: join(root, 'ndarx.tgz'),
    platformTarballs: new Map([['win32-x64-msvc', join(root, 'platform.tgz')]]),
    rootPackage: { name: 'ndarx', version: '0.0.1' },
    rootBuildIdentity: { schemaVersion: BUILD_IDENTITY_SCHEMA, sourceRevision: SHA },
    manifest: {
      root: { name: 'ndarx', file: 'ndarx.tgz', sha256: DIGEST },
      platforms: [{ target: 'win32-x64-msvc', name: 'ndarx-win32-x64-msvc', file: 'platform.tgz', sha256: DIGEST }],
    },
  };
  const options = { releaseDirectory: 'release-packages', suite: 'comparison', passthrough: ['--threads', '1'] };
  const execution = {
    pid: 12345, startedAt: '2026-01-01T00:00:00.000Z', completedAt: '2026-01-01T00:00:01.000Z',
    status: 0, signal: null,
  };
  const commandResult = { status: 0, signal: null, stdout: 'producer output', stderr: 'producer diagnostic', execution };
  return {
    root, options, execution, commandResult,
    dependencies: {
      root,
      loadArchives: async () => archives,
      targetForHost: () => 'win32-x64-msvc',
      createTemporaryRoot: async () => root,
      prepareConsumer: async () => root,
      commandRunner: async () => commandResult,
      remove: async () => {},
    },
  };
}

async function writeProvenance(root: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const path = join(root, 'benchmark-release-provenance.json');
  await writeFile(path, `${JSON.stringify({
    schemaVersion: 1,
    packageRoot: root,
    packageIdentity: { name: 'ndarx', version: '0.0.1' },
    manifestSha256: DIGEST,
    archives: [
      { name: 'ndarx', file: 'ndarx.tgz', sha256: DIGEST },
      { name: 'ndarx-win32-x64-msvc', file: 'ndarx-win32-x64-msvc.tgz', sha256: DIGEST },
    ],
    ...overrides,
  }, null, 2)}\n`, 'utf8');
  return path;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { force: true, recursive: true })));
});

describe('retained benchmark provenance', () => {
  async function comparisonFixture() {
    const packageRoot = await createPackageRoot();
    const version = '99.0.0-alpha.fixture';
    await mkdir(join(packageRoot, 'wasm-dist'));
    await writeFile(join(packageRoot, 'package.json'), JSON.stringify({ name: 'ndarx', version, type: 'commonjs' }));
    await writeFile(join(packageRoot, 'fixture.node'), 'synthetic native artifact for producer integration test\n');
    // Exercise package selection, both API surfaces and complete report output
    // with a lightweight fixture, without requiring or loading a native build.
    await writeFile(join(packageRoot, 'dist', 'index.js'), `
const Module = require('node:module');
const load = Module._load;
Module._load = function(request, ...args) {
  if (request === 'ndarray' || request === 'ndarray-ops') throw new Error('unselected benchmark dependency loaded');
  return Reflect.apply(load, this, [request, ...args]);
};
const nativePath = require.resolve('../fixture.node');
require.cache[nativePath] = { filename: nativePath, loaded: true, exports: {} };
const wrap = (values) => ({
  values, dtype: 'float64', shape: [values.length],
  getItem(spec) {
    const [start, end] = spec.split(':').map(Number);
    return wrap(this.values.subarray(start, end));
  },
  toF64TypedArray() {
    if (values.length > 1_000_000) throw new Error('unbounded checksum copy');
    return values.slice();
  },
  sharesMemory(other) { return this.values.buffer === other.values.buffer; }
});
exports.arange = (size) => wrap(Float64Array.from({ length: size }, (_, index) => index));
exports.add = (left, right) => wrap(left.values.map((value, index) => value + right.values[index]));
exports.toTypedArray = (array) => array.values;
exports.showRuntime = () => ({ package: { name: 'ndarx', version: ${JSON.stringify(version)}, buildIdentity: null } });
exports.linalgBackendConfig = () => ({ matmul: 'matrixmultiply', decomposition: 'nalgebra' });
exports.tier = 'native';
`);
    await writeFile(join(packageRoot, 'dist', 'experimental.js'), "module.exports = require('./index.js');\n");
    await writeFile(join(packageRoot, 'dist', 'loader.js'), 'exports.loaderArtifactProvenance = {};\n');
    const closure = javascriptClosureMetadata(join(packageRoot, 'dist'));
    await mkdir(join(packageRoot, 'dist', 'release-metadata'));
    await writeFile(join(packageRoot, JAVASCRIPT_BUILD_IDENTITY_SIDECAR), JSON.stringify({
      schemaVersion: BUILD_IDENTITY_SCHEMA,
      sourceRevision: null,
      javascriptClosures: { stable: closure, experimental: closure, comparison: closure },
    }));
    const provenance = await writeProvenance(packageRoot, { packageIdentity: { name: 'ndarx', version } });
    const output = join(packageRoot, 'report.json');
    const runner = fileURLToPath(new URL('../../benchmarks/comparison-report.mjs', import.meta.url));
    const run = (...extra: string[]) => spawnSync(process.execPath, [
      '--expose-gc', runner,
      '--package-root', packageRoot, '--release-provenance', provenance,
      '--skip-python', '--quick', '--allocation-budget-mib', '1', ...extra,
      '--rounds', '6', '--target-ms', '0.1', '--warmup', '0',
      '--output', output,
    ], { encoding: 'utf8', windowsHide: true, timeout: 10_000 });
    return { packageRoot, version, output, run };
  }

  it('binds isolated cases to the retained package and hashes every input block including the tail', async () => {
    const { packageRoot, version, output, run } = await comparisonFixture();
    const manifest = JSON.parse(await readFile(new URL('../../benchmarks/comparison-cases.json', import.meta.url), 'utf8'));
    const length = 1_000_003;
    const tailId = 'add/float64/allocate/tail';
    manifest.cases = [manifest.cases[0], { ...manifest.cases[0], id: tailId, label: 'tail', shape: [length] }];
    const path = join(packageRoot, 'cases.json');
    await writeFile(path, JSON.stringify(manifest));
    const result = run('--manifest', path);
    expect(result.error?.message || result.stderr).toBe('');
    expect(result.status).toBe(0);
    const report = JSON.parse(await readFile(output, 'utf8'));
    expect(report.source.packageMode).toBe('retained-package');
    expect(report.source.packageIdentity.version).toBe(version);
    expect(report.claimEligibility.eligible).toBe(false);
    expect(report.cases).toHaveLength(2);
    expect(report.memory.cases.map(({ id }: { id: string }) => id)).toEqual([
      'add/float64/allocate/1K', tailId,
    ]);
    const largest = Math.max(...report.memory.cases.map((sample: { maximumObservedRssBytes: number }) => sample.maximumObservedRssBytes));
    expect(report.memory.maximumObservedRssBytes).toBe(report.memory.coordinatorMaximumRssBytes + largest);
    expect(report.memory.maximumObservedRssGrowthBytes).toBe(report.memory.maximumObservedRssBytes - report.memory.initialRssBytes);
    const full = Buffer.alloc(length * 8);
    for (let i = 0; i < length; i++) full.writeDoubleLE(i, 8 * i);
    expect(report.cases[1].inputChecksum).toMatchObject({
      length, exactSha256: createHash('sha256').update(full).digest('hex'),
      sampleValues: [0, Math.floor(length / 3), Math.floor(length * 2 / 3), length - 1],
    });
    const measurements = report.cases[0].measurements.filter((entry: { library: string }) => entry.library === 'ndarx');
    expect(measurements).toMatchObject([
      { apiSurface: 'stable', libraryVersion: version },
      { apiSurface: 'experimental', libraryVersion: version },
    ]);
  }, 15_000);

  it('preserves the failed case ID and leaves no successful output if a later child fails', async () => {
    const { output, run } = await comparisonFixture();
    // This synthetic package implements add but deliberately lacks reshape.
    const failingId = 'matmul/float64/allocate/64';
    const result = run('--case', 'add/float64/allocate/1K', '--case', failingId);
    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    await expect(readFile(output)).rejects.toMatchObject({ code: 'ENOENT' });
    const marker = JSON.parse(await readFile(`${output}.in-progress.json`, 'utf8'));
    expect(marker.state).toBe('failed');
    expect(marker.error).toContain(failingId);
    expect(marker.error).toContain('reshape');
  }, 15_000);

  it('requires a regular in-package release record bound to the installed identity', async () => {
    const packageRoot = await createPackageRoot();
    const recordPath = await writeProvenance(packageRoot);

    const record = readRetainedReleaseProvenance(packageRoot, recordPath);
    expect(record.path).toBe(recordPath);
    expect(record.manifestSha256).toBe(DIGEST);
    expect(record.archives[0]).toMatchObject({ name: 'ndarx', sha256: DIGEST });

    const outsidePath = join(tmpdir(), 'ndarx-outside-provenance.json');
    await writeFile(outsidePath, await readFile(recordPath, 'utf8'), 'utf8');
    await expect(() => readRetainedReleaseProvenance(packageRoot, outsidePath))
      .toThrow(/release provenance must remain below/);
    await rm(outsidePath, { force: true });

    const wrongIdentity = await writeProvenance(packageRoot, {
      packageIdentity: { name: 'ndarx', version: '9.9.9' },
    });
    expect(() => readRetainedReleaseProvenance(packageRoot, wrongIdentity))
      .toThrow(/package identity does not match/);

    const missingRootArchive = await writeProvenance(packageRoot, {
      archives: [
        { name: 'ndarx-win32-x64-msvc', file: 'a.tgz', sha256: DIGEST },
        { name: 'ndarx-linux-x64-gnu', file: 'b.tgz', sha256: DIGEST },
      ],
    });
    expect(() => readRetainedReleaseProvenance(packageRoot, missingRootArchive))
      .toThrow(/one root archive and one distinct platform archive/);
  });

  it('uses one shared fail-closed eligibility policy for retained and diagnostic reports', () => {
    const javascriptIdentity = {
      established: true,
      reason: null,
      closureKind: 'stable',
      sidecar: { sourceRevision: SHA },
    };
    const retained = assessArtifactClaimProvenance({
      packageMode: 'retained-package',
      sourceRevision: SHA,
      releaseProvenance: { path: 'record' },
      nativeBuildIdentity: SHA,
      wasmBuildIdentity: SHA,
      javascriptIdentity,
      bindingMatchesJavaScript: true,
    });
    expect(retained.sourceArtifactMatch).toBe('established');
    expect(retained.claimEligibility).toMatchObject({ eligible: true, reasons: [] });

    const missingRecord = assessArtifactClaimProvenance({
      packageMode: 'retained-package',
      sourceRevision: SHA,
      nativeBuildIdentity: SHA,
      javascriptIdentity,
      bindingMatchesJavaScript: true,
    });
    expect(missingRecord.claimEligibility.reasons).toContain('release-provenance-missing');
    expect(missingRecord.claimEligibility.reasons).toContain('complete-source-artifact-match-not-established');

    const flavorMismatch = assessArtifactClaimProvenance({
      packageMode: 'retained-package',
      sourceRevision: SHA,
      releaseProvenance: { path: 'record' },
      nativeBuildIdentity: SHA,
      wasmBuildIdentity: 'c'.repeat(40),
      javascriptIdentity,
      bindingMatchesJavaScript: true,
    });
    expect(flavorMismatch.claimEligibility.reasons).toContain('native-wasm-build-identity-mismatch');

    const missingBindingIdentity = assessArtifactClaimProvenance({
      packageMode: 'retained-package',
      sourceRevision: SHA,
      releaseProvenance: { path: 'record' },
      nativeBuildIdentity: null,
      wasmBuildIdentity: null,
      javascriptIdentity,
      bindingMatchesJavaScript: false,
    });
    expect(missingBindingIdentity.sourceArtifactMatchComponents.bindingIdentitiesMatch).toBeNull();
    expect(missingBindingIdentity.claimEligibility.reasons)
      .not.toContain('native-wasm-build-identity-mismatch');
  });

  it('passes the same retained package root and record to every report entrypoint', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-retained-runner-')));
    temporaryRoots.push(root);
    const packageRoot = join(root, 'consumer', 'node_modules', 'ndarx');
    await mkdir(join(packageRoot, 'dist'), { recursive: true });
    await mkdir(join(packageRoot, 'wasm-dist'), { recursive: true });
    await writeFile(join(packageRoot, 'package.json'), '{"name":"ndarx","version":"0.0.1"}\n', 'utf8');
    await writeFile(join(packageRoot, 'index.js'), 'module.exports = {};\n', 'utf8');
    await writeFile(join(packageRoot, 'dist', 'index.js'), 'exports.index = true;\n', 'utf8');
    await writeFile(join(packageRoot, 'dist', 'experimental.js'), 'exports.experimental = true;\n', 'utf8');
    const stagingDirectory = join(root, 'release-packages');
    await mkdir(stagingDirectory, { recursive: true });
    await writeFile(join(stagingDirectory, 'manifest.json'), '{"schemaVersion":1}\n', 'utf8');
    await writeFile(join(stagingDirectory, 'ndarx.tgz'), 'root archive bytes\n', 'utf8');
    await writeFile(join(stagingDirectory, 'ndarx-win32-x64-msvc.tgz'), 'platform archive bytes\n', 'utf8');
    const archiveBytesBefore = await Promise.all([
      readFile(join(stagingDirectory, 'ndarx.tgz'), 'utf8'),
      readFile(join(stagingDirectory, 'ndarx-win32-x64-msvc.tgz'), 'utf8'),
    ]);
    const archives = {
      manifestSha256: DIGEST,
      stagingDirectory,
      rootTarball: join(stagingDirectory, 'ndarx.tgz'),
      platformTarballs: new Map([['win32-x64-msvc', join(stagingDirectory, 'ndarx-win32-x64-msvc.tgz')]]),
      rootPackage: { name: 'ndarx', version: '0.0.1' },
      manifest: {
        root: { name: 'ndarx', file: 'ndarx.tgz', sha256: DIGEST },
        platforms: [{ target: 'win32-x64-msvc', name: 'ndarx-win32-x64-msvc', file: 'ndarx-win32-x64-msvc.tgz', sha256: DIGEST }],
      },
    };
    const invocations: Array<{ command: string; args: string[] }> = [];
    const removals: string[] = [];
    const events: string[] = [];
    const suiteArguments = {
      comparison: ['--case', 'add/float64/allocate/1K'],
      wasm: ['--samples', '2'],
      memory: ['--json', join(root, 'memory.json')],
      workflow: ['--profile', 'full', '--output', join(root, 'workflow.json')],
    };
    for (const suite of ['comparison', 'wasm', 'memory', 'workflow'] as const) {
      await runRetainedBenchmark({ releaseDirectory: 'release-packages', suite, passthrough: suiteArguments[suite] }, {
        root,
        loadArchives: async () => archives,
        targetForHost: () => 'win32-x64-msvc',
        createTemporaryRoot: async () => root,
        prepareConsumer: async () => packageRoot,
        commandRunner: async (command, args) => {
          invocations.push({ command, args });
          await Promise.resolve();
          events.push(`${suite} completed`);
        },
        remove: async (path) => { removals.push(path); events.push(`${suite} removed`); },
      });
    }
    const provenancePath = join(packageRoot, 'benchmark-release-provenance.json');
    const provenance = JSON.parse(await readFile(provenancePath, 'utf8')) as { packageRoot: string; manifestSha256: string };
    expect(provenance.packageRoot).toBe(packageRoot);
    expect(provenance.manifestSha256).toBe(DIGEST);
    expect(removals).toEqual([root, root, root, root]);
    expect(events).toEqual([
      'comparison completed', 'comparison removed',
      'wasm completed', 'wasm removed',
      'memory completed', 'memory removed',
      'workflow completed', 'workflow removed',
    ]);
    expect(await Promise.all([
      readFile(join(stagingDirectory, 'ndarx.tgz'), 'utf8'),
      readFile(join(stagingDirectory, 'ndarx-win32-x64-msvc.tgz'), 'utf8'),
    ])).toEqual(archiveBytesBefore);
    expect(invocations).toHaveLength(4);
    for (const invocation of invocations) {
      expect(invocation.args).toContain('--package-root');
      expect(invocation.args[invocation.args.indexOf('--package-root') + 1]).toBe(packageRoot);
      expect(invocation.args).toContain('--release-provenance');
      expect(invocation.args[invocation.args.indexOf('--release-provenance') + 1]).toBe(provenancePath);
      expect(invocation.args).not.toContain(join(root, 'dist'));
    }
    expect(invocations[0].args.slice(-2)).toEqual(suiteArguments.comparison);
    expect(invocations[1].args.slice(-2)).toEqual(suiteArguments.wasm);
    expect(invocations[2].args.slice(-2)).toEqual(suiteArguments.memory);
    expect(invocations[3].args.slice(-4)).toEqual(suiteArguments.workflow);
    expect(invocations[3].args.some((arg) => arg.endsWith('workflow-diagnostics.mjs'))).toBe(true);
  });

  it('composes scorecard reports from three distinct retained installations of one archive set', async () => {
    const stagingRoot = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-scorecard-archives-')));
    temporaryRoots.push(stagingRoot);
    const releaseDirectory = join(stagingRoot, 'release-packages');
    await mkdir(releaseDirectory, { recursive: true });
    const rootArchive = join(releaseDirectory, 'ndarx.tgz');
    const platformArchive = join(releaseDirectory, 'ndarx-win32-x64-msvc.tgz');
    await writeFile(rootArchive, 'immutable root archive bytes\n', 'utf8');
    await writeFile(platformArchive, 'immutable platform archive bytes\n', 'utf8');
    const archiveBytes = await Promise.all([readFile(rootArchive, 'utf8'), readFile(platformArchive, 'utf8')]);
    const packageIdentity = { name: 'ndarx', version: '0.1.0-alpha.1' };
    const archives = {
      manifestSha256: DIGEST,
      stagingDirectory: releaseDirectory,
      rootTarball: rootArchive,
      platformTarballs: new Map([['win32-x64-msvc', platformArchive]]),
      rootPackage: packageIdentity,
      rootBuildIdentity: { schemaVersion: BUILD_IDENTITY_SCHEMA, sourceRevision: SHA },
      manifest: {
        root: { name: 'ndarx', file: 'ndarx.tgz', sha256: DIGEST },
        platforms: [{ target: 'win32-x64-msvc', name: 'ndarx-win32-x64-msvc', file: 'ndarx-win32-x64-msvc.tgz', sha256: DIGEST }],
      },
    };
    const reports: Array<Record<string, unknown>> = [];
    const observedRoots: string[] = [];
    const observedReceiptDigests: string[] = [];
    const events: string[] = [];

    for (const ordinal of [0, 1, 2]) {
      const temporaryRoot = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-scorecard-install-')));
      temporaryRoots.push(temporaryRoot);
      await runRetainedBenchmark({
        releaseDirectory: 'release-packages', suite: 'comparison', passthrough: ['--threads', '1'],
      }, {
        root: stagingRoot,
        loadArchives: async () => archives,
        targetForHost: () => 'win32-x64-msvc',
        createTemporaryRoot: async () => temporaryRoot,
        prepareConsumer: async ({ temporaryRoot: consumerRoot }) => {
          const packageRoot = join(consumerRoot, 'consumer', 'node_modules', 'ndarx');
          await writePackageRoot(packageRoot);
          await mkdir(join(packageRoot, 'wasm-dist'));
          await writeFile(join(packageRoot, 'package.json'), `${JSON.stringify(packageIdentity)}\n`, 'utf8');
          return packageRoot;
        },
        commandRunner: async () => ({
          status: 0,
          signal: null,
          stdout: 'synthetic producer completed',
          stderr: '',
          execution: {
            pid: 20_000 + ordinal,
            startedAt: `2026-09-12T12:0${ordinal}:00.000Z`,
            completedAt: `2026-09-12T12:0${ordinal}:01.000Z`,
            status: 0,
            signal: null,
          },
        }),
        afterProducer: async ({ packageRoot, producer }) => {
          events.push(`producer-${ordinal}`);
          const provenanceArgument = producer.args[producer.args.indexOf('--release-provenance') + 1];
          const provenance = readRetainedReleaseProvenance(packageRoot, provenanceArgument);
          observedRoots.push(packageRoot);
          observedReceiptDigests.push(provenance.sha256);
          const report = structuredClone(comparisonReport({
            packageIdentity,
            sourceRevision: SHA,
            manifestSha256: DIGEST,
            threadMode: '1',
            policy: 'current-alpha',
          }));
          report.generatedAt = `2026-09-12T12:0${ordinal}:02.000Z`;
          report.source.runtimeIdentity = structuredClone(SCORECARD_RUNTIME_IDENTITY);
          report.source.releaseProvenance = provenance;
          reports.push(report);
        },
        remove: async (path, options) => {
          events.push(`cleanup-${ordinal}`);
          return rm(path, options);
        },
      });
    }

    assert.equal(new Set(observedRoots).size, 3);
    assert.equal(new Set(observedReceiptDigests).size, 3);
    assert.deepEqual(events, [
      'producer-0', 'cleanup-0', 'producer-1', 'cleanup-1', 'producer-2', 'cleanup-2',
    ]);
    assert.deepEqual(await Promise.all([readFile(rootArchive, 'utf8'), readFile(platformArchive, 'utf8')]), archiveBytes);

    const verdict = evaluateCurrentAlphaPerformanceFloor(reports);
    expect(verdict).toMatchObject({ schemaVersion: 2, status: 'pass' });
    expect(verdict.observations.map((observation) => observation.releaseProvenanceReceiptSha256))
      .toEqual(observedReceiptDigests);

    const changedArchive = structuredClone(reports);
    changedArchive[2].source.releaseProvenance.archives[1].sha256 = 'c'.repeat(64);
    expect(() => evaluateCurrentAlphaPerformanceFloor(changedArchive))
      .toThrow(/exact retained source\/artifact identity/);
  });

  it('keeps benchmark arguments explicitly separated from the runner options', () => {
    expect(parseRetainedBenchmarkArgs(['--suite', 'wasm', '--', '--samples', '2'])).toEqual({
      releaseDirectory: 'release-packages',
      suite: 'wasm',
      passthrough: ['--samples', '2'],
    });
    expect(() => parseRetainedBenchmarkArgs(['--samples', '2'])).toThrow(/put benchmark options after --/);
  });

  it('rejects missing or invalid manifest snapshots before temporary output or installation', async () => {
    const fixture = await createRunnerFixture();
    const archives = await fixture.dependencies.loadArchives();
    const events: string[] = [];
    for (const digest of [undefined, null, '', 'B'.repeat(64), 'b'.repeat(63), 'g'.repeat(64), 123, {}]) {
      await expect(runRetainedBenchmark(fixture.options, {
        ...fixture.dependencies,
        loadArchives: async () => ({ ...archives, manifestSha256: digest }),
        createTemporaryRoot: async () => { events.push('created'); return fixture.root; },
        prepareConsumer: async () => { events.push('installed'); return fixture.root; },
        write: async () => { events.push('wrote'); },
        commandRunner: async () => { events.push('ran'); return fixture.commandResult; },
        remove: async () => { events.push('removed'); },
      })).rejects.toThrow(/lowercase manifest SHA-256 snapshot/);
    }
    expect(events).toEqual([]);
  });

  it('keeps the validated manifest digest when its path changes during installation', async () => {
    const fixture = await createRunnerFixture();
    const archives = await fixture.dependencies.loadArchives();
    const originalBytes = JSON.stringify(archives.manifest);
    const originalDigest = createHash('sha256').update(originalBytes).digest('hex');
    archives.manifestSha256 = originalDigest;
    const manifestPath = join(fixture.root, 'manifest.json');
    await writeFile(manifestPath, originalBytes);

    const receipt = await runRetainedBenchmark(fixture.options, {
      ...fixture.dependencies,
      prepareConsumer: async () => {
        await writeFile(manifestPath, '{"replacedDuringInstallation":true}');
        archives.manifestSha256 = 'c'.repeat(64);
        return fixture.root;
      },
    });
    const provenance = JSON.parse(await readFile(
      join(fixture.root, 'benchmark-release-provenance.json'), 'utf8',
    ));
    expect(provenance.manifestSha256).toBe(originalDigest);
    expect(receipt.archiveManifestSha256).toBe(originalDigest);
    expect(createHash('sha256').update(await readFile(manifestPath)).digest('hex')).not.toBe(originalDigest);
  });

  it('rejects duplicate owned options, ambiguous help and malformed direct arguments before archive access', async () => {
    for (const flag of ['--release-directory', '--suite']) {
      const values = flag === '--suite' ? ['comparison', 'memory'] : ['one', 'two'];
      for (const second of values) {
        expect(() => parseRetainedBenchmarkArgs([flag, values[0], flag, second])).toThrow(/duplicate/);
      }
    }
    for (const args of [
      ['--help', '--suite', 'comparison'], ['--suite', 'comparison', '-h'], ['--help', '--'],
      ['-h', '--help'], ['--release-directory', ' '], ['--release-directory', '-h'],
    ]) expect(() => parseRetainedBenchmarkArgs(args)).toThrow();
    expect(parseRetainedBenchmarkArgs(['--help']).help).toBe(true);
    expect(parseRetainedBenchmarkArgs(['-h']).help).toBe(true);
    let archiveReads = 0;
    const valid = { releaseDirectory: 'release-packages', suite: 'comparison', passthrough: [] };
    for (const options of [
      null, [], { ...valid, releaseDirectory: undefined }, { ...valid, releaseDirectory: ' ' },
      { ...valid, releaseDirectory: 'bad\0path' }, { ...valid, suite: 'other' },
      { ...valid, passthrough: null }, { ...valid, passthrough: [3] },
      { ...valid, passthrough: ['bad\0argument'] }, { ...valid, help: true },
    ]) {
      await expect(runRetainedBenchmark(options, {
        loadArchives: async () => { archiveReads += 1; throw new Error('unexpected archive read'); },
      })).rejects.toThrow();
    }
    expect(archiveReads).toBe(0);
  });

  it.each(['--package-root', '--release-provenance'])('rejects every spelling of owned %s passthrough before preparation', async (flag) => {
    for (const passthrough of [[flag, 'other'], [`${flag}=other`]]) {
      expect(() => parseRetainedBenchmarkArgs(['--', ...passthrough])).toThrow(/owned by/);
      await expect(runRetainedBenchmark({
        releaseDirectory: 'release-packages', suite: 'comparison', passthrough,
      }, { loadArchives: async () => { throw new Error('unexpected archive read'); } })).rejects.toThrow(/owned by/);
    }
  });

  it('rejects the workflow internal worker mode before archive validation', async () => {
    for (const passthrough of [['--worker', 'e30'], ['--worker=e30']]) {
      expect(() => parseRetainedBenchmarkArgs(['--suite', 'workflow', '--', ...passthrough])).toThrow(/owned by/);
      await expect(runRetainedBenchmark({
        releaseDirectory: 'release-packages', suite: 'workflow', passthrough,
      }, { loadArchives: async () => { throw new Error('unexpected archive read'); } })).rejects.toThrow(/owned by/);
    }
  });

  it('returns producer receipts only after consumer cleanup and forwards bounded capture to both phases', async () => {
    const fixture = await createRunnerFixture();
    const events: string[] = [];
    const receipt = await runRetainedBenchmark(fixture.options, {
      ...fixture.dependencies,
      stdio: 'pipe', maxBuffer: 1024,
      prepareConsumer: async (options) => {
        expect(options.stdio).toBe('pipe');
        expect(options.maxBuffer).toBe(1024);
        events.push('prepared');
        return fixture.root;
      },
      commandRunner: async (_command, _args, options) => {
        expect(options.stdio).toBe('pipe');
        expect(options.maxBuffer).toBe(1024);
        events.push('producer closed');
        return fixture.commandResult;
      },
      remove: async () => { await Promise.resolve(); events.push('consumer removed'); },
    });
    events.push('resolved');
    expect(events).toEqual(['prepared', 'producer closed', 'consumer removed', 'resolved']);
    expect(receipt).toEqual({
      schemaVersion: 1, suite: 'comparison', target: 'win32-x64-msvc',
      packageIdentity: { name: 'ndarx', version: '0.0.1' },
      archiveManifestSha256: DIGEST, packageRoot: fixture.root, consumerCleanupComplete: true,
      producer: {
        command: process.execPath,
        entrypoint: join(fixture.root, 'benchmarks', 'comparison-report.mjs'),
        args: [
          '--expose-gc', join(fixture.root, 'benchmarks', 'comparison-report.mjs'),
          '--package-root', fixture.root, '--release-provenance',
          join(fixture.root, 'benchmark-release-provenance.json'), '--threads', '1',
        ],
        execution: fixture.execution, stdout: 'producer output', stderr: 'producer diagnostic',
      },
    });
  });

  it('does not invent execution receipts for legacy void-returning fixture runners', async () => {
    const fixture = await createRunnerFixture();
    const result = await runRetainedBenchmark(fixture.options, {
      ...fixture.dependencies, commandRunner: async () => {},
    });
    expect(result.producer.execution).toBeNull();
    expect(result.consumerCleanupComplete).toBe(true);
  });

  it('canonicalizes the trusted temporary parent before creating a consumer and removes only its owned physical leaf', async () => {
    const fixture = await createRunnerFixture();
    const physicalParent = join(fixture.root, 'physical-tmp');
    const alias = join(fixture.root, 'temporary-alias');
    await mkdir(physicalParent);
    await symlink(physicalParent, alias, process.platform === 'win32' ? 'junction' : 'dir');
    const sentinel = join(physicalParent, 'preserve.txt');
    await writeFile(sentinel, 'outside the owned temporary leaf');
    const original = physicalTemporaryDirectory.getPhysicalTemporaryDirectory;
    expect(original(alias)).toBe(physicalParent);
    vi.spyOn(physicalTemporaryDirectory, 'getPhysicalTemporaryDirectory').mockImplementation(() => original(alias));
    let temporaryRoot = '';
    let removed = '';
    const receipt = await runRetainedBenchmark(fixture.options, {
      ...fixture.dependencies, createTemporaryRoot: undefined,
      prepareConsumer: async (context) => {
        temporaryRoot = context.temporaryRoot;
        expect(dirname(temporaryRoot)).toBe(physicalParent);
        expect(await realpath(temporaryRoot)).toBe(temporaryRoot);
        const packageRoot = await writePackageRoot(join(temporaryRoot, 'consumer', 'node_modules', 'ndarx'));
        await mkdir(join(packageRoot, 'wasm-dist'));
        return packageRoot;
      },
      afterProducer: async ({ packageRoot }) => {
        expect(await realpath(packageRoot)).toBe(packageRoot);
        expect(JSON.parse(await readBoundedFile(packageRoot, join(packageRoot, 'package.json'), 1024))).toEqual({ name: 'ndarx', version: '0.0.1' });
        const linkedRoot = join(alias, basename(temporaryRoot), relative(temporaryRoot, packageRoot));
        await expect(readBoundedFile(linkedRoot, join(linkedRoot, 'package.json'), 1024))
          .rejects.toThrow(/physical|symlink|junction/);
      },
      remove: async (path, options) => {
        expect(path).toBe(temporaryRoot);
        expect(dirname(path)).toBe(physicalParent);
        await rm(path, options);
        removed = path;
      },
    });
    expect(removed).toBe(temporaryRoot);
    expect(receipt.consumerCleanupComplete).toBe(true);
    await expect(realpath(temporaryRoot)).rejects.toHaveProperty('code', 'ENOENT');
    expect(await realpath(alias)).toBe(physicalParent);
    expect(await readFile(sentinel, 'utf8')).toBe('outside the owned temporary leaf');
  });

  it.each(['comparison', 'wasm', 'memory'])('awaits the %s artifact-binding hook before removing the installed consumer', async (suite) => {
    const fixture = await createRunnerFixture();
    const archives = await fixture.dependencies.loadArchives();
    const buildIdentity = archives.rootBuildIdentity;
    const controller = new AbortController();
    const events: string[] = [];
    const receipt = await runRetainedBenchmark({ ...fixture.options, suite }, {
      ...fixture.dependencies, signal: controller.signal,
      commandRunner: async () => { events.push('producer closed'); return fixture.commandResult; },
      afterProducer: async (context) => {
        events.push('hook started');
        expect(context).toEqual({
          suite, packageRoot: fixture.root, archives, buildIdentity, manifestSha256: DIGEST,
          target: 'win32-x64-msvc', signal: controller.signal,
          producer: {
            command: process.execPath,
            entrypoint: join(fixture.root, 'benchmarks', {
              comparison: 'comparison-report.mjs', wasm: 'wasm-report.mjs', memory: 'memory-check.mjs',
            }[suite]),
            args: expect.any(Array), result: fixture.commandResult,
          },
        });
        expect(context.archives).toBe(archives);
        expect(context.buildIdentity).toBe(buildIdentity);
        expect(context.producer.result).toBe(fixture.commandResult);
        expect(context.producer.args).toContain(fixture.root);
        expect(JSON.parse(await readFile(join(context.packageRoot, 'benchmark-release-provenance.json'), 'utf8'))
          .manifestSha256).toBe(DIGEST);
        context.producer.args.push('hook-local argument');
        events.push('hook completed');
        return { ignored: true };
      },
      remove: async (path, options) => {
        expect(events).toEqual(['producer closed', 'hook started', 'hook completed']);
        await rm(path, options);
        events.push('consumer removed');
      },
    });
    events.push('resolved');
    expect(events).toEqual(['producer closed', 'hook started', 'hook completed', 'consumer removed', 'resolved']);
    expect(receipt.consumerCleanupComplete).toBe(true);
    expect(receipt.producer.args).not.toContain('hook-local argument');
    expect(receipt).not.toHaveProperty('ignored');
    await expect(readFile(join(fixture.root, 'package.json'))).rejects.toHaveProperty('code', 'ENOENT');
  });

  it.each(['preparation', 'provenance', 'producer', 'hook'])('preserves a replaced outer temporary directory after %s', async (phase) => {
    const fixture = await createRunnerFixture();
    const originalRoot = `${fixture.root}-original`;
    temporaryRoots.push(originalRoot);
    let producerCalls = 0;
    let hookCalls = 0;
    const remove = vi.fn(async (path, options) => rm(path, options));
    const replace = async () => {
      await rename(fixture.root, originalRoot);
      await mkdir(fixture.root);
      await writeFile(join(fixture.root, 'preserve.txt'), 'replacement is not owned by the runner');
    };
    const error = await runRetainedBenchmark(fixture.options, {
      ...fixture.dependencies, remove,
      prepareConsumer: async () => {
        if (phase === 'preparation') await replace();
        return fixture.root;
      },
      write: async (path, data, options) => {
        await writeFile(path, data, options);
        if (phase === 'provenance') await replace();
      },
      commandRunner: async () => {
        producerCalls += 1;
        if (phase === 'producer') await replace();
        return fixture.commandResult;
      },
      afterProducer: async () => {
        hookCalls += 1;
        if (phase === 'hook') await replace();
      },
    }).catch((error) => error);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toMatch(/temporary directory identity changed/);
    expect(error.consumerCleanupComplete).toBe(false);
    expect(error.message).toContain(`retained consumer preserved at ${fixture.root}`);
    expect(remove).not.toHaveBeenCalled();
    expect(producerCalls).toBe(['preparation', 'provenance'].includes(phase) ? 0 : 1);
    expect(hookCalls).toBe(phase === 'hook' ? 1 : 0);
    if (producerCalls) expect(error.execution).toEqual(fixture.execution);
    expect(await readFile(join(fixture.root, 'preserve.txt'), 'utf8')).toBe('replacement is not owned by the runner');
    expect(JSON.parse(await readFile(join(originalRoot, 'package.json'), 'utf8')).name).toBe('ndarx');
  });

  it.each(['preparation', 'hook'])('preserves the primary %s failure and refuses cleanup of a replacement', async (phase) => {
    const fixture = await createRunnerFixture();
    const originalRoot = `${fixture.root}-original`;
    temporaryRoots.push(originalRoot);
    const primary = Object.assign(new Error(`primary ${phase} failure`), { code: 'FIXTURE_PRIMARY_FAILURE' });
    const replaceAndFail = async () => {
      await rename(fixture.root, originalRoot);
      await mkdir(fixture.root);
      await writeFile(join(fixture.root, 'preserve.txt'), 'foreign replacement');
      throw primary;
    };
    const remove = vi.fn(async (path, options) => rm(path, options));
    const error = await runRetainedBenchmark(fixture.options, {
      ...fixture.dependencies, remove,
      ...(phase === 'preparation' ? { prepareConsumer: replaceAndFail } : { afterProducer: replaceAndFail }),
    }).catch((error) => error);
    expect(error).toBe(primary);
    expect(error.code).toBe('FIXTURE_PRIMARY_FAILURE');
    expect(error.consumerCleanupComplete).toBe(false);
    expect(error.cleanupError.message).toMatch(/temporary directory identity changed/);
    expect(remove).not.toHaveBeenCalled();
    expect(await readFile(join(fixture.root, 'preserve.txt'), 'utf8')).toBe('foreign replacement');
  });

  it('preserves a linked replacement and its target after the artifact-binding hook', async () => {
    const fixture = await createRunnerFixture();
    const foreign = await createPackageRoot();
    const originalRoot = `${fixture.root}-original`;
    temporaryRoots.push(originalRoot);
    await writeFile(join(foreign, 'preserve.txt'), 'not owned by the retained runner');
    const remove = vi.fn(async (path, options) => rm(path, options));
    const error = await runRetainedBenchmark(fixture.options, {
      ...fixture.dependencies, remove,
      afterProducer: async () => {
        await rename(fixture.root, originalRoot);
        await symlink(foreign, fixture.root, process.platform === 'win32' ? 'junction' : 'dir');
      },
    }).catch((error) => error);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toMatch(/physical|symlink|junction/);
    expect(error.consumerCleanupComplete).toBe(false);
    expect(remove).not.toHaveBeenCalled();
    expect(await realpath(fixture.root)).toBe(foreign);
    expect(await readFile(join(foreign, 'preserve.txt'), 'utf8')).toBe('not owned by the retained runner');
    expect(JSON.parse(await readFile(join(originalRoot, 'package.json'), 'utf8')).name).toBe('ndarx');
  });

  it('passes the original retained identity and digest snapshots to the artifact-binding hook', async () => {
    const fixture = await createRunnerFixture();
    const archives = await fixture.dependencies.loadArchives();
    const buildIdentity = archives.rootBuildIdentity;
    let hookCalls = 0;
    await runRetainedBenchmark(fixture.options, {
      ...fixture.dependencies,
      prepareConsumer: async () => {
        archives.manifestSha256 = 'c'.repeat(64);
        archives.rootBuildIdentity = { ...buildIdentity, sourceRevision: 'd'.repeat(40) };
        return fixture.root;
      },
      afterProducer: async (context) => {
        hookCalls += 1;
        expect(context.manifestSha256).toBe(DIGEST);
        expect(context.buildIdentity).toBe(buildIdentity);
      },
    });
    expect(hookCalls).toBe(1);
  });

  it.each([false, true])('preserves artifact-binding failure when consumer cleanup also fails=%s', async (cleanupFails) => {
    const fixture = await createRunnerFixture();
    const primary = Object.assign(new Error('installed artifact digest differs'), { code: 'ARTIFACT_MISMATCH' });
    const cleanup = new Error('consumer is locked');
    let removed = false;
    const error = await runRetainedBenchmark(fixture.options, {
      ...fixture.dependencies,
      afterProducer: async () => { await Promise.resolve(); throw primary; },
      remove: async () => { removed = true; if (cleanupFails) throw cleanup; },
    }).catch((error) => error);
    expect(error).toBe(primary);
    expect(error.code).toBe('ARTIFACT_MISMATCH');
    expect(error.execution).toEqual(fixture.execution);
    expect(error.consumerCleanupComplete).toBe(!cleanupFails);
    expect(removed).toBe(true);
    if (cleanupFails) expect(error.cleanupError).toBe(cleanup);
    else expect(error).not.toHaveProperty('cleanupError');
  });

  it('freezes validated arguments and child environment before asynchronous preparation', async () => {
    const fixture = await createRunnerFixture();
    const environment = { RAYON_NUM_THREADS: '1' };
    const receipt = await runRetainedBenchmark(fixture.options, {
      ...fixture.dependencies, environment,
      loadArchives: async () => {
        fixture.options.suite = 'memory';
        fixture.options.passthrough.push('--package-root', 'unvalidated root');
        environment.RAYON_NUM_THREADS = '99';
        return fixture.dependencies.loadArchives();
      },
      commandRunner: async (_command, args, options) => {
        expect(args).not.toContain('unvalidated root');
        expect(options.env.RAYON_NUM_THREADS).toBe('1');
        return fixture.commandResult;
      },
    });
    expect(receipt.suite).toBe('comparison');
    expect(receipt.producer.args.slice(-2)).toEqual(['--threads', '1']);
  });

  it('preserves the primary command failure when consumer cleanup also fails', async () => {
    const fixture = await createRunnerFixture();
    const primary = Object.assign(new Error('producer timed out'), { code: 'ETIMEDOUT', status: null, cleanupComplete: true });
    const cleanup = Object.assign(new Error('consumer is locked'), { code: 'EACCES' });
    const error = await runRetainedBenchmark(fixture.options, {
      ...fixture.dependencies,
      commandRunner: async () => { throw primary; },
      remove: async () => { throw cleanup; },
    }).catch((error) => error);
    expect(error).toBe(primary);
    expect(error.code).toBe('ETIMEDOUT');
    expect(error.status).toBeNull();
    expect(error.cleanupComplete).toBe(true);
    expect(error.consumerCleanupComplete).toBe(false);
    expect(error.cleanupError).toBe(cleanup);
    expect(error.message).toContain('producer timed out');
    expect(error.message).toContain(`retained consumer preserved at ${fixture.root}`);
  });

  it.each(['preparation', 'producer', 'hook', 'cleanup'])('rejects cancellation during %s without leaving a successful receipt', async (phase) => {
    const fixture = await createRunnerFixture();
    const controller = new AbortController();
    let removed = false;
    let producerCalls = 0;
    let hookCalls = 0;
    const error = await runRetainedBenchmark(fixture.options, {
      ...fixture.dependencies, signal: controller.signal,
      prepareConsumer: async () => {
        if (phase === 'preparation') controller.abort();
        return fixture.root;
      },
      commandRunner: async () => {
        producerCalls += 1;
        if (phase === 'producer') controller.abort();
        return fixture.commandResult;
      },
      afterProducer: async ({ signal }) => {
        hookCalls += 1;
        expect(signal).toBe(controller.signal);
        await Promise.resolve();
        if (phase === 'hook') controller.abort();
      },
      remove: async () => {
        if (phase === 'cleanup') controller.abort();
        removed = true;
      },
    }).catch((error) => error);
    expect(error.code).toBe('ABORT_ERR');
    expect(error.consumerCleanupComplete).toBe(true);
    expect(removed).toBe(true);
    expect(producerCalls).toBe(phase === 'preparation' ? 0 : 1);
    expect(hookCalls).toBe(['preparation', 'producer'].includes(phase) ? 0 : 1);
    if (phase !== 'preparation') expect(error.execution).toEqual(fixture.execution);
  });

  it.each(['SIGINT', 'SIGTERM'])('keeps CLI %s cancellation active between child phases and removes handlers', async (signalName) => {
    for (const phase of ['preparation', 'cleanup']) {
      const fixture = await createRunnerFixture();
      const signals = new EventEmitter();
      let removed = false;
      const error = await runRetainedBenchmarkCli([], {
        signals,
        runBenchmark: async (options, { signal }) => runRetainedBenchmark(options, {
          ...fixture.dependencies, signal,
          prepareConsumer: async () => {
            await Promise.resolve();
            if (phase === 'preparation') signals.emit(signalName);
            return fixture.root;
          },
          remove: async () => {
            await Promise.resolve();
            if (phase === 'cleanup') signals.emit(signalName);
            removed = true;
          },
        }),
      }).catch((error) => error);
      expect(error.code).toBe(signalName);
      expect(error.consumerCleanupComplete).toBe(true);
      expect(removed).toBe(true);
      expect(signals.listenerCount('SIGINT')).toBe(0);
      expect(signals.listenerCount('SIGTERM')).toBe(0);
    }
  });

  it('keeps CLI help side-effect-free and removes signal handlers on ordinary failure', async () => {
    const signals = new EventEmitter();
    let calls = 0;
    let help = '';
    const primary = new Error('fixture failed before launch');
    const runBenchmark = async () => { calls += 1; throw primary; };
    await runRetainedBenchmarkCli(['--help'], { signals, runBenchmark, writeHelp: (text) => { help = text; } });
    expect(help).toMatch(/^Usage:/);
    expect(calls).toBe(0);
    expect(signals.eventNames()).toEqual([]);
    await expect(runRetainedBenchmarkCli([], { signals, runBenchmark })).rejects.toBe(primary);
    expect(calls).toBe(1);
    expect(signals.eventNames()).toEqual([]);
  });

  it('rejects pre-start cancellation and invalid capture options before archive reads', async () => {
    const controller = new AbortController();
    controller.abort();
    const options = { releaseDirectory: 'release-packages', suite: 'comparison', passthrough: [] };
    let reads = 0;
    const loadArchives = async () => { reads += 1; throw new Error('unexpected archive read'); };
    await expect(runRetainedBenchmark(options, { loadArchives, signal: controller.signal })).rejects.toHaveProperty('code', 'ABORT_ERR');
    for (const invalid of [
      { stdio: 'ignore' }, { maxBuffer: 0 }, { maxBuffer: Infinity }, { signal: {} },
      { afterProducer: null }, { afterProducer: true }, { afterProducer: {} },
    ]) {
      await expect(runRetainedBenchmark(options, { loadArchives, ...invalid })).rejects.toThrow();
    }
    expect(reads).toBe(0);
  });

  it.each([
    { status: 7, signal: null }, { status: null, signal: 'SIGTERM' },
    { status: 0, signal: null, execution: { status: 7, signal: null } },
  ])('rejects unsuccessful or inconsistent resolved producer results %#', async (result) => {
    const fixture = await createRunnerFixture();
    let removed = false;
    let hookCalls = 0;
    const error = await runRetainedBenchmark(fixture.options, {
      ...fixture.dependencies,
      commandRunner: async () => result,
      afterProducer: async () => { hookCalls += 1; },
      remove: async () => { removed = true; },
    }).catch((error) => error);
    expect(error).toBeInstanceOf(Error);
    expect(removed).toBe(true);
    expect(error.consumerCleanupComplete).toBe(true);
    expect(hookCalls).toBe(0);
  });

  it.each([true, false])('waits for installation failure and removes the consumer only when cleanupComplete=%s', async (cleanupComplete) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-retained-cleanup-')));
    temporaryRoots.push(root);
    const events: string[] = [];
    const error = Object.assign(new Error('installer timed out'), { cleanupComplete });
    await expect(runRetainedBenchmark({
      releaseDirectory: 'release-packages', suite: 'comparison', passthrough: [],
    }, {
      loadArchives: async () => ({
        manifestSha256: DIGEST,
        platformTarballs: new Map([['win32-x64-msvc', 'platform.tgz']]),
        manifest: { platforms: [{ target: 'win32-x64-msvc' }] },
      }),
      targetForHost: () => 'win32-x64-msvc',
      createTemporaryRoot: async () => root,
      prepareConsumer: async () => {
        await Promise.resolve();
        events.push('installation stopped');
        throw error;
      },
      remove: async () => { events.push('consumer removed'); },
    })).rejects.toThrow(cleanupComplete ? 'installer timed out' : `retained consumer preserved at ${root}`);
    expect(events).toEqual(cleanupComplete
      ? ['installation stopped', 'consumer removed']
      : ['installation stopped']);
  });

  it('rejects attempts to override the runner-owned package provenance arguments', async () => {
    await expect(runRetainedBenchmark({
      releaseDirectory: 'release-packages',
      suite: 'memory',
      passthrough: ['--package-root', 'somewhere-else'],
    })).rejects.toThrow(/owned by the retained-package runner/);
  });

  it('rejects an installer result outside the disposable consumer root', async () => {
    const temporaryRoot = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-retained-runner-root-')));
    const outsidePackageRoot = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-retained-runner-outside-')));
    temporaryRoots.push(temporaryRoot, outsidePackageRoot);
    await expect(runRetainedBenchmark({
      releaseDirectory: 'release-packages',
      suite: 'comparison',
      passthrough: [],
    }, {
      loadArchives: async () => ({
        manifestSha256: DIGEST,
        platformTarballs: new Map([['win32-x64-msvc', 'platform.tgz']]),
        manifest: { platforms: [{ target: 'win32-x64-msvc' }] },
      }),
      targetForHost: () => 'win32-x64-msvc',
      createTemporaryRoot: async () => temporaryRoot,
      prepareConsumer: async () => outsidePackageRoot,
      remove: async () => {},
    })).rejects.toThrow(/installed package root must (remain|resolve) below/);
  });
});
