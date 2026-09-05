import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { affectedOperations, collectChangedPaths, localRunPlan, parseLocalArgs, selectLocalCases } from './local-comparison.mjs';

const manifest = JSON.parse(readFileSync(new URL('./comparison-cases.json', import.meta.url)));
const select = (args, paths = []) => selectLocalCases(manifest, parseLocalArgs(args), paths).cases;

test('family/allocation selection preserves all size boundaries and optional preservation canaries', () => {
  const cases = select(['--operation', 'add', '--allocation', 'allocate']);
  assert.deepEqual(cases.map((entry) => entry.shape), [[1000], [100000], [1000000]]);
  assert.equal(select(['--canaries']).length, 4);
  assert.equal(select(['--canaries', '--list']).length, 4);
  const withCanaries = select(['--operation', 'matmul', '--canaries']);
  assert.equal(withCanaries.length, 7);
  assert.equal(new Set(withCanaries.map((entry) => entry.id)).size, withCanaries.length);
});

test('source change selection conservatively expands shared/unknown code and ignores docs/tests', () => {
  assert.deepEqual(select(['--changed'], ['crates/core/src/blas.rs']).map((entry) => entry.operation), ['matmul', 'matmul', 'matmul']);
  assert.equal(select(['--changed'], ['js/stable-api.ts']).length, manifest.cases.length);
  for (const path of ['.cargo/config.toml', 'index.js', 'tsconfig.json']) {
    assert.equal(select(['--changed'], ['crates/core/src/blas.rs', path]).length, manifest.cases.length);
  }
  assert.equal(select(['--changed'], ['crates/core/src/new-kernel.rs']).length, manifest.cases.length);
  assert.throws(() => select(['--changed'], ['docs/benchmarking.md', 'tests/spec/foo.test.ts']), /no benchmark cases/);
  assert.deepEqual(affectedOperations(['crates\\core\\src\\ufunc.rs'], ['add', 'sum']).operations, ['add']);
});

test('changed-code collection retains both owners of a staged rename', () => {
  const root = mkdtempSync(join(tmpdir(), 'ndarx-local-selection-'));
  const git = (args) => {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.error?.message || result.stderr);
    return result.stdout;
  };
  try {
    git(['init', '--quiet']);
    git(['config', 'user.name', 'ndarx test']);
    git(['config', 'user.email', 'ndarx-test@example.invalid']);
    git(['config', 'core.hooksPath', join(root, 'no-hooks')]);
    git(['config', 'diff.renames', 'true']);
    mkdirSync(join(root, 'crates', 'core', 'src'), { recursive: true });
    mkdirSync(join(root, 'tests'));
    writeFileSync(join(root, 'crates', 'core', 'src', 'ufunc.rs'), 'fn allocating_add() {}\n');
    git(['add', '.']);
    git(['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'selection fixture']);
    renameSync(join(root, 'crates', 'core', 'src', 'ufunc.rs'), join(root, 'tests', 'old-ufunc.rs'));
    git(['add', '-A']);
    assert.deepEqual(git(['diff', '--name-only', '-z', 'HEAD', '--']).split('\0').filter(Boolean), ['tests/old-ufunc.rs']);
    const paths = collectChangedPaths(parseLocalArgs(['--changed']), git);
    assert.deepEqual(paths, ['crates/core/src/ufunc.rs', 'tests/old-ufunc.rs']);
    assert.ok(select(['--changed'], paths).every((entry) => entry.operation === 'add'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('unknown, incompatible or empty selectors fail before loading numerical runtimes', () => {
  for (const args of [[], ['--operation', 'unknown'], ['--case', 'missing'], ['--allocation', 'invalid'], ['--operation', 'sum', '--allocation', 'allocate']]) {
    assert.throws(() => select(args));
  }
  assert.throws(() => parseLocalArgs(['--all', '--operation', 'add']), /narrowing/);
  for (const value of ['0', '1e2', '-1', 'Infinity', '99999999999999999999']) assert.throws(() => parseLocalArgs(['--threads', value]));
  assert.equal(select(['--list']).length, manifest.cases.length);
});

test('package root is a single non-empty path and preserves literal spaces', () => {
  const path = join('package snapshots', 'baseline root');
  assert.equal(parseLocalArgs(['--package-root', path]).packageRoot, path);
  for (const args of [
    ['--package-root'], ['--package-root', '--all'],
    ['--package-root', ''], ['--package-root', '   '],
  ]) assert.throws(() => parseLocalArgs(args), /--package-root requires/);
  for (const second of [path, 'different-root']) {
    assert.throws(() => parseLocalArgs(['--package-root', path, '--package-root', second]), /only once/);
  }
});

test('package root forwards as one absolute argument without changing checkout case selection or timing', () => {
  const args = ['--changed', '--mode', 'full', '--output', 'local-report.json'];
  const changedPaths = ['crates/core/src/ufunc.rs'];
  const checkout = localRunPlan(manifest, parseLocalArgs(args), changedPaths);
  const path = join('package snapshots', 'baseline root');
  const snapshot = localRunPlan(manifest, parseLocalArgs([...args, '--package-root', path]), changedPaths);
  const index = snapshot.args.indexOf('--package-root');
  assert.equal(snapshot.args.filter((arg) => arg === '--package-root').length, 1);
  assert.equal(snapshot.args[index + 1], resolve(path));
  assert.deepEqual(snapshot.args.toSpliced(index, 2), checkout.args);
  assert.deepEqual(snapshot.cases, checkout.cases);
  assert.ok(snapshot.cases.every((entry) => entry.operation === 'add'));
  assert.deepEqual(snapshot.reasons, checkout.reasons);
  assert.equal(snapshot.scheduledTimingSeconds, checkout.scheduledTimingSeconds);
  assert.equal(snapshot.args[1], fileURLToPath(new URL('./comparison-report.mjs', import.meta.url)));
});

test('quick timing runs complete minimal counterbalance cycles and full keeps at least twelve rounds', () => {
  const add = localRunPlan(manifest, parseLocalArgs(['--operation', 'add', '--allocation', 'allocate']));
  const matmul = localRunPlan(manifest, parseLocalArgs(['--operation', 'matmul']));
  const mixed = localRunPlan(manifest, parseLocalArgs(['--all']));
  assert.equal(add.rounds, 6);
  assert.equal(matmul.rounds, 2);
  assert.equal(mixed.rounds, 12);
  assert.ok(!mixed.args.includes('--case'), 'full inventory must retain full-manifest schema semantics');
  assert.ok(!localRunPlan(manifest, parseLocalArgs(['--changed']), ['js/stable-api.ts']).args.includes('--case'));
  assert.equal(add.scheduledTimingSeconds, 1.08);
  assert.equal(localRunPlan(manifest, parseLocalArgs(['--operation', 'matmul', '--mode', 'full'])).rounds, 12);
  assert.ok(add.args.includes('--quick'));
  assert.ok(add.args.includes('--case'));
  assert.equal(add.args.filter((arg) => arg === '--case').length, 3);
  assert.notEqual(add.output, localRunPlan(manifest, parseLocalArgs(['--operation', 'add'])).output);
});

test('real CLI lists and dry-runs without GC, Python or numerical dependencies', () => {
  const runner = fileURLToPath(new URL('./local-comparison.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [runner, '--operation', 'matmul', '--dry-run', '--python-bin', 'missing-python'], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /3\/23 cases; 2 rounds/);
  assert.match(result.stdout, /missing-python/);
  const invalid = spawnSync(process.execPath, [runner, '--case', 'missing'], { encoding: 'utf8', windowsHide: true });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /unknown --case/);
});

test('package-root CLI dry-run resolves caller-relative paths without loading the package or writing output', () => {
  const root = mkdtempSync(join(tmpdir(), 'ndarx-local-package-root-'));
  const runner = fileURLToPath(new URL('./local-comparison.mjs', import.meta.url));
  const packagePath = join('missing package snapshots', 'baseline root');
  const output = join(root, 'missing reports', 'before.json');
  try {
    for (const mode of ['--dry-run', '--list']) {
      const result = spawnSync(process.execPath, [
        runner, '--case', 'add/float64/allocate/100K', mode,
        '--package-root', packagePath, '--python-bin', 'missing-python', '--output', output,
      ], { cwd: root, encoding: 'utf8', windowsHide: true });
      assert.equal(result.status, 0, result.error?.message || result.stderr);
      assert.match(result.stdout, /1\/23 cases; 6 rounds/);
      if (mode === '--dry-run') {
        const command = JSON.parse(result.stdout.slice(result.stdout.indexOf('{')));
        assert.equal(command.command, process.execPath);
        assert.equal(command.args[command.args.indexOf('--package-root') + 1], join(root, packagePath));
        assert.equal(command.args[1], fileURLToPath(new URL('./comparison-report.mjs', import.meta.url)));
        assert.equal(command.args[command.args.indexOf('--python-bin') + 1], 'missing-python');
        assert.equal(command.args[command.args.indexOf('--output') + 1], output);
      }
    }
    assert.equal(existsSync(join(root, packagePath)), false);
    assert.equal(existsSync(join(root, 'missing reports')), false);
    assert.equal(existsSync(output), false);
    assert.equal(existsSync(`${output}.in-progress.json`), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
