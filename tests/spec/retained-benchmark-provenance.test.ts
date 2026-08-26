import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  assessArtifactClaimProvenance,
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
    for (const suite of ['comparison', 'wasm', 'memory'] as const) {
      await runRetainedBenchmark({ releaseDirectory: 'release-packages', suite, passthrough: ['--samples', '2'] }, {
        root,
        loadArchives: async () => archives,
        targetForHost: () => 'win32-x64-msvc',
        createTemporaryRoot: async () => root,
        prepareConsumer: async () => packageRoot,
        commandRunner: (command, args) => invocations.push({ command, args }),
        remove: async (path) => { removals.push(path); },
      });
    }
    const provenancePath = join(packageRoot, 'benchmark-release-provenance.json');
    const provenance = JSON.parse(await readFile(provenancePath, 'utf8')) as { packageRoot: string };
    expect(provenance.packageRoot).toBe(packageRoot);
    expect(removals).toEqual([root, root, root]);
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
  });

  it('keeps benchmark arguments explicitly separated from the runner options', () => {
    expect(parseRetainedBenchmarkArgs(['--suite', 'wasm', '--', '--samples', '2'])).toEqual({
      releaseDirectory: 'release-packages',
      suite: 'wasm',
      passthrough: ['--samples', '2'],
    });
    expect(() => parseRetainedBenchmarkArgs(['--samples', '2'])).toThrow(/put benchmark options after --/);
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
