import { spawnSync } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  assessArtifactClaimProvenance,
  assertArchivedJavaScriptBuildSnapshot,
  assertCheckoutMatchesBuildIdentity,
  assertCleanCompiledJavaScriptBuildIdentity,
  collectCompiledJavaScriptArtifacts,
  readCheckoutGitState,
  readJavaScriptBuildIdentity,
  reportSourceRevision,
  resolveNdarxPackageRoot,
  verifyJavaScriptBuildIdentity,
} from '../../scripts/artifact-provenance.mjs';
import {
  cleanGitBuildIdentity,
  finalizeCompiledBuildIdentity,
  writeGeneratedBuildIdentity,
} from '../../scripts/write-build-identity.mjs';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true })));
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
  it('rejects a root archive whose JavaScript differs from the pre-pack snapshot', () => {
    const artifacts = [{ relativePath: 'index.js', sha256: 'a'.repeat(64), sizeBytes: 12 }];
    const sidecar = { sha256: 'b'.repeat(64), sizeBytes: 34 };
    const archived = new Map([
      ['dist/index.js', { sha256: artifacts[0].sha256, sizeBytes: 12 }],
      ['dist/release-metadata/build-identity.json', sidecar],
    ]);
    expect(() => assertArchivedJavaScriptBuildSnapshot(archived, artifacts, sidecar)).not.toThrow();
    archived.set('dist/index.js', { sha256: 'c'.repeat(64), sizeBytes: 12 });
    expect(() => assertArchivedJavaScriptBuildSnapshot(archived, artifacts, sidecar))
      .toThrow(/JavaScript build snapshot does not match dist\/index.js/);
    archived.delete('dist/index.js');
    expect(() => assertArchivedJavaScriptBuildSnapshot(archived, artifacts, sidecar))
      .toThrow(/JavaScript build snapshot does not match dist\/index.js/);
    archived.set('dist/index.js', { sha256: artifacts[0].sha256, sizeBytes: 12 });
    archived.set('dist/release-metadata/build-identity.json', { ...sidecar, sizeBytes: 35 });
    expect(() => assertArchivedJavaScriptBuildSnapshot(archived, artifacts, sidecar))
      .toThrow(/JavaScript build snapshot does not match dist\/release-metadata\/build-identity.json/);
    archived.set('dist/release-metadata/build-identity.json', { ...sidecar, sha256: 'd'.repeat(64) });
    expect(() => assertArchivedJavaScriptBuildSnapshot(archived, artifacts, sidecar))
      .toThrow(/JavaScript build snapshot does not match dist\/release-metadata\/build-identity.json/);
  });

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
    await writeFile(join(root, 'benchmarks', 'baselines', 'README.md'), 'tracked\n');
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

  it('rejects index flags that conceal tracked changes from Git status', async () => {
    const root = await cleanRepository();
    const revision = runGit(root, ['rev-parse', 'HEAD']);
    for (const [set, clear] of [
      ['--assume-unchanged', '--no-assume-unchanged'],
      ['--skip-worktree', '--no-skip-worktree'],
    ]) {
      runGit(root, ['update-index', set, 'tracked.txt']);
      expect(readCheckoutGitState(root))
        .toEqual({ gitRevision: revision, worktreeDirty: true });
      await writeFile(join(root, 'tracked.txt'), 'hidden edit\n');
      expect(runGit(root, ['status', '--porcelain=v1'])).toBe('');
      expect(cleanGitBuildIdentity(root)).toBeNull();
      runGit(root, ['update-index', clear, 'tracked.txt']);
      await writeFile(join(root, 'tracked.txt'), 'tracked\n');
      expect(cleanGitBuildIdentity(root)).toBe(revision);
    }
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
  });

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
