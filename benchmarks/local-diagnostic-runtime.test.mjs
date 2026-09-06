import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createLocalDiagnosticOutput, snapshotLocalDiagnosticSource, openLocalDiagnosticRuntime,
  localDiagnosticGitEnvironment } from './local-diagnostic-runtime.mjs';
import { currentPlatformTarget, nativeBinaryName } from '../scripts/package-contract.mjs';

function setup(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'ndarx-local-diagnostic-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, output: join(root, 'report.json') };
}

test('fresh output publishes JSON without residual staging and cannot be reused', (t) => {
  const { root, output } = setup(t);
  const state = createLocalDiagnosticOutput(output, 'fixture');
  state.publish({ diagnostic: true });
  assert.deepEqual(readdirSync(root), ['report.json']);
  assert.deepEqual(JSON.parse(readFileSync(output)), { diagnostic: true });
  assert.throws(() => createLocalDiagnosticOutput(output, 'fixture'), /fresh/);
  assert.throws(() => state.publish({}), /finished/);
  state.fail(new Error('already published'));
  assert.deepEqual(JSON.parse(readFileSync(output)), { diagnostic: true });
});

test('a diagnostic failure preserves its marker and releases only owned staging', (t) => {
  const { root, output } = setup(t);
  const state = createLocalDiagnosticOutput(output, 'fixture');
  state.fail(new Error('fixture failed'));
  const marker = JSON.parse(readFileSync(`${output}.in-progress.json`));
  assert.equal(marker.state, 'failed'); assert.equal(marker.error, 'fixture failed');
  assert.deepEqual(readdirSync(root), ['report.json.in-progress.json']);
  assert.throws(() => createLocalDiagnosticOutput(output, 'fixture'), /fresh/);
});

test('concurrent final output and replaced marker/staging are never overwritten', (t) => {
  for (const mode of ['output', 'marker', 'lock']) {
    const { root, output } = setup(t);
    const state = createLocalDiagnosticOutput(output, 'fixture');
    const foreign = 'foreign bytes';
    if (mode === 'output') writeFileSync(output, foreign);
    if (mode === 'marker') {
      renameSync(`${output}.in-progress.json`, join(root, 'old-marker'));
      writeFileSync(`${output}.in-progress.json`, foreign);
    }
    if (mode === 'lock') {
      renameSync(`${output}.lock`, join(root, 'old-lock'));
      mkdirSync(`${output}.lock`); writeFileSync(join(`${output}.lock`, 'preserve.txt'), foreign);
    }
    assert.throws(() => state.publish({}), /EEXIST|ownership/);
    try { state.fail(new Error('publication failed')); } catch (error) { assert.match(error.message, /ownership/); }
    const path = mode === 'output' ? output : mode === 'marker' ? `${output}.in-progress.json` : join(`${output}.lock`, 'preserve.txt');
    assert.equal(readFileSync(path, 'utf8'), foreign);
  }
});

test('invalid serialization cannot leave a successful output', (t) => {
  const { root, output } = setup(t);
  const state = createLocalDiagnosticOutput(output, 'fixture');
  const circular = {}; circular.self = circular;
  assert.throws(() => state.publish(circular), /circular/i);
  state.fail(new Error('unserializable'));
  assert.deepEqual(readdirSync(root), ['report.json.in-progress.json']);
  for (const invalid of [undefined, () => {}, Symbol('not JSON'), { toJSON: () => undefined }]) {
    const next = setup(t), attempt = createLocalDiagnosticOutput(next.output, 'fixture');
    assert.throws(() => attempt.publish(invalid), /must serialize to JSON/);
    attempt.fail(new Error('not JSON'));
    assert.equal(existsSync(next.output), false);
    assert.deepEqual(readdirSync(next.root), ['report.json.in-progress.json']);
  }
});

test('serialization cannot write through replaced staging, marker or output parent ownership', (t) => {
  for (const mode of ['lock', 'marker', 'parent']) {
    const { root } = setup(t), parent = join(root, 'reports'), output = join(parent, 'report.json');
    const state = createLocalDiagnosticOutput(output, 'fixture');
    const report = { toJSON() {
      if (mode === 'lock') {
        renameSync(`${output}.lock`, join(parent, 'old-lock'));
        mkdirSync(`${output}.lock`);
      } else if (mode === 'marker') {
        renameSync(`${output}.in-progress.json`, join(parent, 'old-marker'));
        writeFileSync(`${output}.in-progress.json`, 'foreign marker');
      } else {
        renameSync(parent, join(root, 'old-parent'));
        mkdirSync(parent);
      }
      return { fixture: true };
    } };
    assert.throws(() => state.publish(report), /ownership|parent was replaced/);
    try { state.fail(new Error('serialization replaced owner')); } catch (error) {
      assert.match(error.message, /ownership|parent was replaced/);
    }
    assert.equal(existsSync(output), false);
    if (mode === 'lock') assert.deepEqual(readdirSync(`${output}.lock`), []);
    if (mode === 'marker') assert.equal(readFileSync(`${output}.in-progress.json`, 'utf8'), 'foreign marker');
    if (mode === 'parent') assert.deepEqual(readdirSync(parent), []);
  }
});

test('late cleanup failure rolls back a published report and preserves unexpected staging contents', (t) => {
  const { output } = setup(t), state = createLocalDiagnosticOutput(output, 'fixture');
  const extra = join(`${output}.lock`, 'foreign.txt');
  assert.throws(() => state.publish({ toJSON() {
    writeFileSync(extra, 'preserve me');
    return { fixture: true };
  } }), /ENOTEMPTY|EEXIST/);
  assert.equal(existsSync(output), false);
  assert.throws(() => state.fail(new Error('late cleanup failed')), /ENOTEMPTY|EEXIST/);
  assert.equal(JSON.parse(readFileSync(`${output}.in-progress.json`)).state, 'failed');
  assert.equal(readFileSync(extra, 'utf8'), 'preserve me');
});

test('source snapshots bind full installed JavaScript and exact native bytes without claiming execution coverage', async (t) => {
  const { root } = setup(t);
  mkdirSync(join(root, 'dist', 'release-metadata'), { recursive: true });
  writeFileSync(join(root, 'package.json'), '{"name":"ndarx","version":"fixture"}');
  writeFileSync(join(root, 'index.js'), 'module.exports = {};');
  writeFileSync(join(root, 'dist', 'index.js'), 'exports.add = () => {};');
  writeFileSync(join(root, 'dist', 'unused.js'), 'exports.unused = true;');
  writeFileSync(join(root, 'dist', 'release-metadata', 'build-identity.json'), '{}');
  const native = join(root, 'fixture.node'); writeFileSync(native, 'inert native bytes');
  const packageSource = { root, distRoot: join(root, 'dist'), packageMetadata: { name: 'ndarx', version: 'fixture' } };
  const first = await snapshotLocalDiagnosticSource(packageSource, [native], { fixture: true });
  assert.equal(first.javascriptArtifacts.length, 2);
  assert.equal(first.inventoryKind, 'all-installed-dist-javascript-not-execution-coverage');
  assert.equal(first.packageArtifacts.length, 3);
  assert.equal(first.nativeArtifact.sizeBytes, 18);
  assert.equal(first.runnerArtifacts.length, 1);
  assert.deepEqual(await snapshotLocalDiagnosticSource(packageSource, [native], { fixture: true }), first);
  writeFileSync(join(root, 'dist', 'unused.js'), 'exports.unused = false;');
  const changed = await snapshotLocalDiagnosticSource(packageSource, [native], { fixture: true });
  assert.notDeepEqual(changed.javascriptArtifacts, first.javascriptArtifacts);
  await assert.rejects(snapshotLocalDiagnosticSource(packageSource, [], {}), /exactly one/);
  await assert.rejects(snapshotLocalDiagnosticSource(packageSource, [join(root, '..', 'foreign.node')], {}), /below|outside/);
});

test('loading brackets original disk bytes and rejects already-cached or coherently replaced code', async (t) => {
  for (const mode of ['clean', 'cached', 'during-load', 'after-load']) {
    const { root } = setup(t);
    mkdirSync(join(root, 'dist'));
    writeFileSync(join(root, 'package.json'), '{"name":"ndarx","version":"fixture"}');
    writeFileSync(join(root, 'index.js'), 'module.exports = {};');
    for (const name of ['index', 'experimental', 'loader']) writeFileSync(join(root, 'dist', `${name}.js`), 'exports.fixture = true;');
    const native = join(root, nativeBinaryName(currentPlatformTarget())); writeFileSync(native, 'inert native bytes');
    const paths = mode === 'cached' ? [join(root, 'dist', 'index.js')] : [];
    const run = openLocalDiagnosticRuntime({ packageRoot: root }, {
      loadedPaths: () => paths,
      loadModules: async () => {
        paths.push(native);
        if (mode === 'during-load') writeFileSync(join(root, 'dist', 'index.js'), 'exports.fixture = false;');
        return { stable: { tier: 'native', showRuntime: () => ({ fixture: true }) }, loader: { tier: 'native' }, experimental: {}, raw: {} };
      },
    });
    if (mode === 'cached') { await assert.rejects(run, /fresh process/); continue; }
    if (mode === 'during-load') { await assert.rejects(run, /changed while loading/); continue; }
    const runtime = await run;
    const source = await runtime.captureSource();
    if (mode === 'after-load') {
      writeFileSync(join(root, 'index.js'), 'module.exports = { changed: true };');
      await assert.rejects(runtime.captureSource(), /changed after loading/);
    } else await runtime.verifySource(source);
  }
});

test('source checkout identity ignores inherited Git directory/worktree overrides', async (t) => {
  const environment = { PATH: 'kept', GITHUB_ACTIONS: 'kept', GIT_DIR: 'ignored',
    Git_Work_Tree: 'ignored', GIT_CONFIG_COUNT: 'ignored' };
  assert.deepEqual(localDiagnosticGitEnvironment(environment), { PATH: 'kept', GITHUB_ACTIONS: 'kept' });
  assert.equal(environment.GIT_DIR, 'ignored');
  const { root } = setup(t);
  mkdirSync(join(root, 'dist'));
  writeFileSync(join(root, 'package.json'), '{"name":"ndarx","version":"fixture"}');
  writeFileSync(join(root, 'index.js'), 'module.exports = {};');
  writeFileSync(join(root, 'dist', 'index.js'), 'exports.fixture = true;');
  const native = join(root, 'fixture.node'); writeFileSync(native, 'inert');
  const packageSource = { root, distRoot: join(root, 'dist'), packageMetadata: { name: 'ndarx', version: 'fixture' } };
  const previous = { GIT_DIR: process.env.GIT_DIR, GIT_WORK_TREE: process.env.GIT_WORK_TREE };
  const first = await snapshotLocalDiagnosticSource(packageSource, [native], {});
  // Git may be absent/unavailable in installed test archives; null stays an
  // honest unknown rather than turning fixture coverage into an authority claim.
  try {
    process.env.GIT_DIR = join(root, 'not-a-git-directory'); process.env.GIT_WORK_TREE = root;
    const current = await snapshotLocalDiagnosticSource(packageSource, [native], {});
    assert.deepEqual(current.benchmarkCheckout, first.benchmarkCheckout);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
