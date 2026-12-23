import { spawnSync } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveNpmCli, run } from '../../scripts/packed-consumer.mjs';
import { inspectNpmArchive } from '../../scripts/npm-archive.mjs';

import {
  assessArtifactClaimProvenance,
  assertArchivedFileSnapshot,
  assertCheckoutMatchesBuildIdentity,
  assertCleanCompiledJavaScriptBuildIdentity,
  collectCompiledJavaScriptArtifacts,
  readCheckoutGitState,
  readJavaScriptBuildIdentity,
  reportSourceRevision,
  resolveNdarxPackageRoot,
  snapshotRegularFiles,
  verifyJavaScriptBuildIdentity,
} from '../../scripts/artifact-provenance.mjs';
import {
  cleanGitBuildIdentity,
  finalizeCompiledBuildIdentity,
  writeGeneratedBuildIdentity,
} from '../../scripts/write-build-identity.mjs';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  // Git/Windows scanners can briefly retain handles after the child exits.
  // Retry only deletion of our mkdtemp fixtures; persistent failures still fail.
  await Promise.all(temporaryDirectories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })));
});

const runGit = (root: string, args: string[]): string => {
  const result = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr || result.stdout}`);
  }
  return String(result.stdout || '').trim();
};

const cleanRepository = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), 'ndarx-build-identity-'));
  temporaryDirectories.push(root);
  await mkdir(join(root, 'js'));
  await writeFile(join(root, '.gitignore'), 'dist/\njs/build-identity.ts\n');
  await writeFile(join(root, 'tracked.txt'), 'tracked\n');
  runGit(root, ['init', '--quiet']);
  runGit(root, ['config', 'user.email', 'tests@example.invalid']);
  runGit(root, ['config', 'user.name', 'ndarx test']);
  runGit(root, ['add', '.']);
  runGit(root, ['commit', '--quiet', '-m', 'initial']);
  return root;
};

describe('build identity generation', () => {
  it('rejects changed, missing, or added archived files across root and platform payloads', () => {
    const artifacts = [
      { path: 'dist/index.js', sha256: 'a'.repeat(64), sizeBytes: 12 },
      { path: 'dist/release-metadata/build-identity.json', sha256: 'b'.repeat(64), sizeBytes: 34 },
      { path: 'index.js', sha256: 'c'.repeat(64), sizeBytes: 56 },
      { path: 'README.md', sha256: 'd'.repeat(64), sizeBytes: 78 },
      { path: 'LICENSE', sha256: 'e'.repeat(64), sizeBytes: 90 },
      { path: 'wasm-dist/ndarx_wasm_bg.wasm', sha256: '1'.repeat(64), sizeBytes: 123 },
      { path: 'dist/index.d.ts', sha256: '2'.repeat(64), sizeBytes: 45 },
      { path: 'dist/release-metadata/sbom.spdx.json', sha256: '3'.repeat(64), sizeBytes: 67 },
      { path: 'ndarx.win32-x64-msvc.node', sha256: '4'.repeat(64), sizeBytes: 89 },
    ];
    const expected = new Map(artifacts.map(({ path, sha256, sizeBytes }) => [path, { sha256, sizeBytes }]));
    const archived = new Map(expected);
    expect(() => assertArchivedFileSnapshot(archived, expected)).not.toThrow();
    for (const { path, sha256, sizeBytes } of artifacts) {
      archived.set(path, { sha256: 'f'.repeat(64), sizeBytes });
      expect(() => assertArchivedFileSnapshot(archived, expected))
        .toThrow(`release archive snapshot does not match ${path}`);
      archived.set(path, { sha256, sizeBytes: sizeBytes + 1 });
      expect(() => assertArchivedFileSnapshot(archived, expected))
        .toThrow(`release archive snapshot does not match ${path}`);
      archived.delete(path);
      expect(() => assertArchivedFileSnapshot(archived, expected))
        .toThrow(`release archive snapshot does not match ${path}`);
      archived.set(path, { sha256, sizeBytes });
    }
    archived.set('dist/late.js', { sha256: '9'.repeat(64), sizeBytes: 1 });
    expect(() => assertArchivedFileSnapshot(archived, expected))
      .toThrow('release archive contains an unsnapshotted file dist/late.js');
  });

  it('snapshots regular files before packing and rejects missing or escaping sources', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ndarx-release-snapshot-'));
    temporaryDirectories.push(root);
    await mkdir(join(root, 'wasm-dist'));
    await writeFile(join(root, 'wasm-dist', 'ndarx_wasm_bg.wasm'), 'original bytes');
    const snapshot = snapshotRegularFiles(root, ['wasm-dist/ndarx_wasm_bg.wasm']);
    expect(snapshot.get('wasm-dist/ndarx_wasm_bg.wasm')?.sizeBytes).toBe(14);
    await writeFile(join(root, 'wasm-dist', 'ndarx_wasm_bg.wasm'), 'changed bytes');
    const changed = snapshotRegularFiles(root, ['wasm-dist/ndarx_wasm_bg.wasm']);
    expect(() => assertArchivedFileSnapshot(changed, snapshot))
      .toThrow(/snapshot does not match wasm-dist\/ndarx_wasm_bg.wasm/);
    expect(() => snapshotRegularFiles(root, ['missing.wasm'])).toThrow(/requires a regular file/);
    expect(() => snapshotRegularFiles(root, ['../outside.wasm'])).toThrow(/must remain below/);
  });

  it('matches the complete npm dry-run inventory to packed bytes, including Wasm', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx pack snapshot ')));
    temporaryDirectories.push(root);
    await mkdir(join(root, 'dist'));
    await mkdir(join(root, 'wasm-dist'));
    await mkdir(join(root, 'packed'));
    await writeFile(join(root, 'package.json'), JSON.stringify({
      name: 'ndarx-snapshot-fixture', version: '0.0.0',
      files: ['index.js', 'dist', 'wasm-dist'],
    }));
    await writeFile(join(root, 'index.js'), 'module.exports = 1;\n');
    await writeFile(join(root, 'README.md'), '# fixture\n');
    await writeFile(join(root, 'LICENSE'), 'MIT fixture\n');
    await writeFile(join(root, 'dist', 'index.d.ts'), 'export declare const value: number;\n');
    await writeFile(join(root, 'wasm-dist', 'ndarx_wasm_bg.wasm'), 'original Wasm bytes');
    const npmPack = (...args: string[]) => {
      const output = run(process.execPath, [resolveNpmCli(), 'pack', '--json', '--ignore-scripts', ...args], {
        cwd: root, capture: true, env: { ...process.env, npm_config_cache: join(root, 'npm-cache') },
      });
      return JSON.parse(output)[0];
    };
    const dryRun = npmPack('--dry-run');
    const snapshot = snapshotRegularFiles(root, dryRun.files.map(({ path }: { path: string }) => path));
    const packed = npmPack('--pack-destination', join(root, 'packed'));
    const archive = await inspectNpmArchive(join(root, 'packed', packed.filename), {
      includeRuntimeArtifacts: true, digestFiles: ['LICENSE', 'README.md'],
    });
    const archived = new Map([...archive.runtimeArtifacts!, ...archive.fileDigests!]);
    expect(() => assertArchivedFileSnapshot(archived, snapshot)).not.toThrow();
    await writeFile(join(root, 'wasm-dist', 'ndarx_wasm_bg.wasm'), 'changed Wasm bytes');
    const changed = npmPack('--pack-destination', join(root, 'packed'));
    const changedArchive = await inspectNpmArchive(join(root, 'packed', changed.filename), {
      includeRuntimeArtifacts: true, digestFiles: ['LICENSE', 'README.md'],
    });
    expect(() => assertArchivedFileSnapshot(
      new Map([...changedArchive.runtimeArtifacts!, ...changedArchive.fileDigests!]), snapshot,
    )).toThrow(/snapshot does not match wasm-dist\/ndarx_wasm_bg.wasm/);
  }, 15_000);

  it('does not allow release packing from dirty source or a stale compiled revision', async () => {
    const root = await cleanRepository();
    const revision = runGit(root, ['rev-parse', 'HEAD']);
    expect(assertCheckoutMatchesBuildIdentity(root, revision)).toBe(revision);
    expect(() => assertCheckoutMatchesBuildIdentity(root, 'a'.repeat(40)))
      .toThrow(/clean checkout matching the emitted build identity/);

    await writeFile(join(root, 'tracked.txt'), 'edited after build\n');
    expect(() => assertCheckoutMatchesBuildIdentity(root, revision))
      .toThrow(/clean checkout matching the emitted build identity/);
    runGit(root, ['add', 'tracked.txt']);
    runGit(root, ['commit', '--quiet', '-m', 'change source after build']);
    expect(() => assertCheckoutMatchesBuildIdentity(root, revision))
      .toThrow(/clean checkout matching the emitted build identity/);
    const nextRevision = runGit(root, ['rev-parse', 'HEAD']);
    expect(assertCheckoutMatchesBuildIdentity(root, nextRevision)).toBe(nextRevision);
  });

  it('attributes checkout reports to the checkout, not a stale build sidecar', () => {
    const checkoutRevision = 'a'.repeat(40);
    const artifactRevision = 'b'.repeat(40);
    expect(reportSourceRevision(
      { gitRevision: checkoutRevision, worktreeDirty: false }, artifactRevision,
    )).toBe(checkoutRevision);
    expect(reportSourceRevision(
      { gitRevision: null, worktreeDirty: true }, artifactRevision,
    )).toBeNull();
    expect(reportSourceRevision(null, artifactRevision)).toBe(artifactRevision);
    expect(reportSourceRevision(null, 'not-a-revision')).toBeNull();
  });

  it('only returns a full revision for a clean Git worktree', async () => {
    const root = await cleanRepository();
    const revision = runGit(root, ['rev-parse', 'HEAD']);
    expect(cleanGitBuildIdentity(root)).toBe(revision);

    await writeFile(join(root, 'untracked.txt'), 'dirty\n');
    expect(cleanGitBuildIdentity(root)).toBeNull();
    await rm(join(root, 'untracked.txt'));
    expect(cleanGitBuildIdentity(root)).toBe(revision);
  });

  it('allows a scoped status exclusion without hiding other dirty source', async () => {
    const root = await cleanRepository();
    await mkdir(join(root, 'benchmarks', 'baselines'), { recursive: true });
    await writeFile(join(root, 'benchmarks', 'baselines', 'README.md'), 'tracked\n');
    runGit(root, ['add', 'benchmarks/baselines/README.md']);
    runGit(root, ['commit', '--quiet', '-m', 'track baseline documentation']);
    const currentRevision = runGit(root, ['rev-parse', 'HEAD']);
    await writeFile(join(root, 'benchmarks', 'baselines', 'report.json'), '{}\n');
    const statusPathspec = ['.', ':(exclude,glob)benchmarks/baselines/*.json'];
    expect(readCheckoutGitState(root)).toEqual({ gitRevision: currentRevision, worktreeDirty: true });
    expect(readCheckoutGitState(root, { statusPathspec }))
      .toEqual({ gitRevision: currentRevision, worktreeDirty: false });
    await writeFile(join(root, 'benchmarks', 'baselines', 'README.md'), 'edited\n');
    expect(readCheckoutGitState(root, { statusPathspec }))
      .toEqual({ gitRevision: currentRevision, worktreeDirty: true });
  });

  it('keeps tracked JSON and unrelated source visible alongside an excluded report', async () => {
    const root = await cleanRepository();
    const statusPathspec = ['.', ':(exclude,glob)benchmarks/baselines/*.json'];
    await mkdir(join(root, 'benchmarks', 'baselines'), { recursive: true });
    await writeFile(join(root, 'benchmarks', 'baselines', 'report.json'), '{}\n');
    await writeFile(join(root, 'benchmarks', 'baselines', 'tracked.json'), '{}\n');
    runGit(root, ['add', 'benchmarks/baselines/tracked.json']);
    runGit(root, ['commit', '--quiet', '-m', 'track baseline JSON']);
    const trackedRevision = runGit(root, ['rev-parse', 'HEAD']);
    await writeFile(join(root, 'benchmarks', 'baselines', 'tracked.json'), '{"edited":true}\n');
    expect(readCheckoutGitState(root, { statusPathspec }))
      .toEqual({ gitRevision: trackedRevision, worktreeDirty: true });
    await writeFile(join(root, 'benchmarks', 'baselines', 'tracked.json'), '{}\n');
    await writeFile(join(root, 'untracked-source.txt'), 'dirty\n');
    expect(readCheckoutGitState(root, { statusPathspec }))
      .toEqual({ gitRevision: trackedRevision, worktreeDirty: true });
    await rm(join(root, 'untracked-source.txt'));
    await writeFile(join(root, 'benchmarks', 'baselines', 'tracked.json'), '{"staged":true}\n');
    runGit(root, ['add', 'benchmarks/baselines/tracked.json']);
    expect(readCheckoutGitState(root, { statusPathspec }))
      .toEqual({ gitRevision: trackedRevision, worktreeDirty: true });
    expect(readCheckoutGitState(root, { statusPathspec: [] }))
      .toEqual({ gitRevision: null, worktreeDirty: true });
  });

  it.each([
    ['--assume-unchanged', '--no-assume-unchanged'],
    ['--skip-worktree', '--no-skip-worktree'],
  ])('rejects %s when it conceals tracked changes from Git status', async (set, clear) => {
    const root = await cleanRepository();
    const revision = runGit(root, ['rev-parse', 'HEAD']);
    runGit(root, ['update-index', set, 'tracked.txt']);
    expect(readCheckoutGitState(root))
      .toEqual({ gitRevision: revision, worktreeDirty: true });
    await writeFile(join(root, 'tracked.txt'), 'hidden edit\n');
    expect(runGit(root, ['status', '--porcelain=v1'])).toBe('');
    expect(cleanGitBuildIdentity(root)).toBeNull();
    runGit(root, ['update-index', clear, 'tracked.txt']);
    await writeFile(join(root, 'tracked.txt'), 'tracked\n');
    expect(cleanGitBuildIdentity(root)).toBe(revision);
  });

  it('ignores redirected Git environment and rejects a nested source root', async () => {
    const root = await cleanRepository();
    const revision = runGit(root, ['rev-parse', 'HEAD']);
    const decoy = await cleanRepository();
    await writeFile(join(decoy, 'decoy.txt'), 'different revision\n');
    runGit(decoy, ['add', 'decoy.txt']);
    runGit(decoy, ['commit', '--quiet', '-m', 'decoy']);
    expect(runGit(decoy, ['rev-parse', 'HEAD'])).not.toBe(revision);

    const nested = join(root, 'dist', 'nested-source');
    await mkdir(nested, { recursive: true });
    expect(readCheckoutGitState(nested)).toEqual({ gitRevision: null, worktreeDirty: true });
    expect(cleanGitBuildIdentity(nested)).toBeNull();

    const originalGitDir = process.env.GIT_DIR;
    const originalGitWorkTree = process.env.GIT_WORK_TREE;
    try {
      process.env.GIT_DIR = join(decoy, '.git');
      process.env.GIT_WORK_TREE = decoy;
      expect(readCheckoutGitState(root)).toEqual({ gitRevision: revision, worktreeDirty: false });
      expect(cleanGitBuildIdentity(root)).toBe(revision);
      await writeFile(join(root, 'untracked.txt'), 'dirty source\n');
      expect(cleanGitBuildIdentity(root)).toBeNull();
    } finally {
      if (originalGitDir === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = originalGitDir;
      if (originalGitWorkTree === undefined) delete process.env.GIT_WORK_TREE;
      else process.env.GIT_WORK_TREE = originalGitWorkTree;
    }
  }, 20_000); // Git process startup can be slow on a saturated hosted Windows runner.

  it('writes an explicit no-identity value outside Git instead of guessing', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ndarx-build-identity-no-git-'));
    temporaryDirectories.push(root);
    await mkdir(join(root, 'js'));
    expect(cleanGitBuildIdentity(root)).toBeNull();
    const generated = await writeGeneratedBuildIdentity({ root });
    expect(generated.sourceRevision).toBeNull();
    expect(await readFile(generated.output, 'utf8')).toContain('sourceRevision: null');
  });

  it('rewrites the generated source identity and rejects a stale compiled closure', async () => {
    const root = await cleanRepository();
    const revision = runGit(root, ['rev-parse', 'HEAD']);
    const generated = await writeGeneratedBuildIdentity({ root });
    expect(generated.sourceRevision).toBe(revision);
    expect(await readFile(generated.output, 'utf8')).toContain(JSON.stringify(revision));

    await mkdir(join(root, 'dist'), { recursive: true });
    await writeFile(join(root, 'dist', 'index.js'), "require('./loader.js');\n");
    await writeFile(join(root, 'dist', 'loader.js'), "module.exports = {};\n");
    await writeFile(join(root, 'dist', 'experimental.js'), "require('./loader.js');\n");
    const finalized = await finalizeCompiledBuildIdentity({ root });
    expect(finalized.sourceRevision).toBe(revision);

    const artifacts = collectCompiledJavaScriptArtifacts(join(root, 'dist'));
    const identity = readJavaScriptBuildIdentity(root);
    expect(identity.status).toBe('valid');
    expect(verifyJavaScriptBuildIdentity(root, artifacts)).toMatchObject({
      established: true,
      reason: null,
    });
    expect(verifyJavaScriptBuildIdentity(
      root,
      collectCompiledJavaScriptArtifacts(join(root, 'dist'), { entries: ['index.js'] }),
      { closureKind: 'stable' },
    )).toMatchObject({
      established: true,
      reason: null,
    });
    expect(assertCleanCompiledJavaScriptBuildIdentity(root)).toMatchObject({
      sourceRevision: revision,
    });

    await writeFile(join(root, 'dist', 'loader.js'), "module.exports = { changed: true };\n");
    expect(verifyJavaScriptBuildIdentity(root, collectCompiledJavaScriptArtifacts(join(root, 'dist'))))
      .toMatchObject({
        established: false,
        reason: 'javascript-closure-digest-mismatch',
      });
    expect(() => assertCleanCompiledJavaScriptBuildIdentity(root))
      .toThrow(/does not match the stable JavaScript closure/);
  });

  it('fails closed for incomplete package roots and forged sidecars', async () => {
    const root = await cleanRepository();
    await expect(Promise.resolve().then(() => resolveNdarxPackageRoot(root))).rejects
      .toThrow(/incomplete package root/);

    await mkdir(join(root, 'dist', 'release-metadata'), { recursive: true });
    await mkdir(join(root, 'wasm-dist'));
    await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'ndarx', version: '0.0.1' }));
    await writeFile(join(root, 'index.js'), 'module.exports = {};\n');
    await writeFile(join(root, 'dist', 'index.js'), 'module.exports = {};\n');
    await writeFile(join(root, 'dist', 'experimental.js'), 'module.exports = {};\n');
    await writeFile(join(root, 'dist', 'release-metadata', 'build-identity.json'), '{"schemaVersion":1}');
    expect(readJavaScriptBuildIdentity(root)).toMatchObject({ status: 'invalid' });
    expect(resolveNdarxPackageRoot(root)).toMatchObject({ root });
  });

  it.each([
    ['missing', 'comparison'], ['invalid', 'comparison'],
    ['missing', 'stable'], ['invalid', 'stable'],
  ] as const)('preserves %s identity diagnostics for the %s closure without granting eligibility', async (status, closureKind) => {
    const root = await mkdtemp(join(tmpdir(), 'ndarx-build-identity-diagnostic-'));
    temporaryDirectories.push(root);
    await mkdir(join(root, 'dist', 'release-metadata'), { recursive: true });
    await writeFile(join(root, 'dist', 'index.js'), 'module.exports = {};\n');
    await writeFile(join(root, 'dist', 'experimental.js'), 'module.exports = {};\n');
    if (status === 'invalid') {
      await writeFile(join(root, 'dist', 'release-metadata', 'build-identity.json'), '{"schemaVersion":1}');
    }
    const artifacts = collectCompiledJavaScriptArtifacts(join(root, 'dist'), {
      entries: closureKind === 'stable' ? ['index.js'] : ['index.js', 'experimental.js'],
    });
    const identity = closureKind === 'comparison'
      ? verifyJavaScriptBuildIdentity(root, artifacts)
      : verifyJavaScriptBuildIdentity(root, artifacts, { closureKind });
    const reason = `javascript-build-identity-${status}`;
    expect(identity).toMatchObject({ established: false, reason, closureKind, sidecar: { status } });
    const assessment = assessArtifactClaimProvenance({ packageMode: 'checkout', javascriptIdentity: identity });
    expect(assessment.sourceArtifactMatchComponents).toMatchObject({
      javascriptClosureKind: closureKind,
      javascriptIdentityReason: reason,
      javascriptSourceMatch: 'not-established',
    });
    expect(assessment.claimEligibility.eligible).toBe(false);
    expect(assessment.claimEligibility.reasons).toContain(reason);
    expect(() => assertCleanCompiledJavaScriptBuildIdentity(root)).toThrow(`sidecar is ${status}`);
  });

  it('rejects a package runtime tree redirected through a filesystem link', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ndarx-package-root-link-'));
    const outside = await mkdtemp(join(tmpdir(), 'ndarx-package-root-outside-'));
    temporaryDirectories.push(root, outside);
    await mkdir(join(outside, 'dist'), { recursive: true });
    await mkdir(join(root, 'wasm-dist'));
    await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'ndarx', version: '0.0.1' }));
    await writeFile(join(root, 'index.js'), 'module.exports = {};\n');
    await writeFile(join(outside, 'dist', 'index.js'), 'module.exports = {};\n');
    await writeFile(join(outside, 'dist', 'experimental.js'), 'module.exports = {};\n');
    await symlink(join(outside, 'dist'), join(root, 'dist'), 'junction');

    expect(() => resolveNdarxPackageRoot(root)).toThrow(/must resolve below/);
  });
});
