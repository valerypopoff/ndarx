import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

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
} from '../../scripts/benchmark-retained-package.mjs';

const SHA = 'a'.repeat(40);
const DIGEST = 'b'.repeat(64);
const temporaryRoots: string[] = [];

async function createPackageRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'ndarx-retained-provenance-'));
  temporaryRoots.push(root);
  await mkdir(join(root, 'dist'), { recursive: true });
  await writeFile(join(root, 'package.json'), '{"name":"ndarx","version":"0.0.1"}\n', 'utf8');
  await writeFile(join(root, 'index.js'), 'module.exports = {};\n', 'utf8');
  await writeFile(join(root, 'dist', 'index.js'), 'exports.index = true;\n', 'utf8');
  await writeFile(join(root, 'dist', 'experimental.js'), 'exports.experimental = true;\n', 'utf8');
  return root;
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
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { force: true, recursive: true })));
});

describe('retained benchmark provenance', () => {
  it('labels real producer measurements with the retained package version, not the benchmark checkout', async () => {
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
    const result = spawnSync(process.execPath, [
      '--expose-gc', runner,
      '--package-root', packageRoot, '--release-provenance', provenance,
      '--skip-python', '--quick', '--case', 'add/float64/allocate/1K',
      '--rounds', '6', '--target-ms', '0.1', '--warmup', '0',
      '--output', output,
    ], { encoding: 'utf8', windowsHide: true, timeout: 10_000 });
    expect(result.error?.message || result.stderr).toBe('');
    expect(result.status).toBe(0);
    const report = JSON.parse(await readFile(output, 'utf8'));
    expect(report.source.packageMode).toBe('retained-package');
    expect(report.source.packageIdentity.version).toBe(version);
    expect(report.claimEligibility.eligible).toBe(false);
    expect(report.cases).toHaveLength(1);
    const measurements = report.cases[0].measurements.filter((entry: { library: string }) => entry.library === 'ndarx');
    expect(measurements).toMatchObject([
      { apiSurface: 'stable', libraryVersion: version },
      { apiSurface: 'experimental', libraryVersion: version },
    ]);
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
    const root = await mkdtemp(join(tmpdir(), 'ndarx-retained-runner-'));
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
    };
    for (const suite of ['comparison', 'wasm', 'memory'] as const) {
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
    const provenance = JSON.parse(await readFile(provenancePath, 'utf8')) as { packageRoot: string };
    expect(provenance.packageRoot).toBe(packageRoot);
    expect(removals).toEqual([root, root, root]);
    expect(events).toEqual([
      'comparison completed', 'comparison removed',
      'wasm completed', 'wasm removed',
      'memory completed', 'memory removed',
    ]);
    expect(await Promise.all([
      readFile(join(stagingDirectory, 'ndarx.tgz'), 'utf8'),
      readFile(join(stagingDirectory, 'ndarx-win32-x64-msvc.tgz'), 'utf8'),
    ])).toEqual(archiveBytesBefore);
    expect(invocations).toHaveLength(3);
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
  });

  it('keeps benchmark arguments explicitly separated from the runner options', () => {
    expect(parseRetainedBenchmarkArgs(['--suite', 'wasm', '--', '--samples', '2'])).toEqual({
      releaseDirectory: 'release-packages',
      suite: 'wasm',
      passthrough: ['--samples', '2'],
    });
    expect(() => parseRetainedBenchmarkArgs(['--samples', '2'])).toThrow(/put benchmark options after --/);
  });

  it.each([true, false])('waits for installation failure and removes the consumer only when cleanupComplete=%s', async (cleanupComplete) => {
    const root = await mkdtemp(join(tmpdir(), 'ndarx-retained-cleanup-'));
    temporaryRoots.push(root);
    const events: string[] = [];
    const error = Object.assign(new Error('installer timed out'), { cleanupComplete });
    await expect(runRetainedBenchmark({
      releaseDirectory: 'release-packages', suite: 'comparison', passthrough: [],
    }, {
      loadArchives: async () => ({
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
    const temporaryRoot = await mkdtemp(join(tmpdir(), 'ndarx-retained-runner-root-'));
    const outsidePackageRoot = await mkdtemp(join(tmpdir(), 'ndarx-retained-runner-outside-'));
    temporaryRoots.push(temporaryRoot, outsidePackageRoot);
    await expect(runRetainedBenchmark({
      releaseDirectory: 'release-packages',
      suite: 'comparison',
      passthrough: [],
    }, {
      loadArchives: async () => ({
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
