// Local P4.3 rehearsal only. P4.5 promotion is a separate trust boundary.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertCleanCompiledJavaScriptBuildIdentity, sha256File, snapshotRegularFiles } from '../../scripts/artifact-provenance.mjs';
import { consumerSources, resolveNpmCli, run, runRetainedPreviewSuites } from '../../scripts/packed-consumer.mjs';
import { consumerLock, revision, verifyArchives } from '../../scripts/preview-feedback/run.mjs';
import { readInstalledRuntime, snapshotLoadedRuntime } from '../../examples/preview-consumer/prepare-local.mjs';
import { digest, fixtures, key, profile } from './application-cases.mjs';
import { grade } from './application-reference.mjs';
import { runRecorded } from './application-process.mjs';

const root = resolve(import.meta.dirname, '../..');
const runner = fileURLToPath(import.meta.url);
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const save = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
  !/^(NODE_PATH|NODE_OPTIONS|NDARX_FORCE_WASM|npm_execpath|NODE_TEST_CONTEXT)$/i.test(k)));
const nativeName = 'ndarx-win32-x64-msvc';
// The 14 retained files stay byte-identical. Record new finance sources
// separately so this rehearsal cannot be mistaken for a successor freeze.
const finance = Object.entries(consumerSources).filter(([name]) => name.startsWith('financial-time-series/'));
const harness = [
  ...finance.map(([, source]) => source),
  'tests/support/application-matrix.mjs', 'tests/support/application-process.mjs',
  'tests/support/application-exercise.mjs', 'tests/support/application-cases.mjs',
  'tests/support/application-reference.mjs', 'examples/preview-consumer/analyze.mjs',
  'examples/preview-consumer/condition-columns.mjs', 'examples/condition-columns.mjs',
  'examples/preview-consumer/prepare-local.mjs', 'scripts/artifact-provenance.mjs',
  'scripts/packed-consumer.mjs', 'scripts/preview-feedback/run.mjs', 'scripts/preview-feedback/consumer-lock.json',
];

function identity(archives) {
  return { source: verifyArchives(archives), profile, harness: Object.fromEntries(snapshotRegularFiles(root, harness)) };
}

function lockFor(tier) {
  const lock = consumerLock();
  if (tier === 'wasm') {
    delete lock.packages[''].dependencies[nativeName];
    delete lock.packages['node_modules/' + nativeName];
    // npm 11 requires the same optional stub as the six other absent platforms.
    lock.packages['node_modules/ndarx/node_modules/' + nativeName] = { optional: true };
  }
  return lock;
}

function install(archives, dir, tier) {
  const cwd = join(dir, 'consumer');
  const lock = lockFor(tier);
  mkdirSync(join(dir, 'archives'));
  for (const location of Object.values(lock.packages[''].dependencies)) {
    const filename = location.split('/').at(-1);
    copyFileSync(join(archives, filename), join(dir, 'archives', filename));
  }
  // Copy only the manifest members. Never import adjacent project configuration.
  const { files } = json(join(archives, 'local-preview.json'));
  for (const name of Object.keys(files).filter(name => name.startsWith('examples/'))) {
    const dest = join(cwd, name.slice('examples/'.length));
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(archives, name), dest);
  }
  verifyArchives(archives, cwd);
  mkdirSync(join(cwd, 'financial-time-series'));
  for (const [name, source] of finance) copyFileSync(join(root, source), join(cwd, name));
  save(join(cwd, 'package.json'), { ...lock.packages[''], private: true });
  save(join(cwd, 'package-lock.json'), lock);
  const npm = resolveNpmCli();
  const options = { cwd, env, capture: true };
  const version = run(process.execPath, [npm, '--version'], options).trim();
  const output = run(process.execPath, [npm, 'ci', '--offline', '--ignore-scripts', '--omit=optional',
    '--no-audit', '--no-fund', '--workspaces=false'], options);
  writeFileSync(join(dir, 'install.log'), output, { flag: 'wx' });
  runRetainedPreviewSuites(cwd, env, (name, text) => writeFileSync(join(dir, name), text, { flag: 'wx' }));
  return version;
}

function inspect(cwd, tier) {
  const { runtime, loaded } = readInstalledRuntime(cwd, env);
  assert.equal(runtime.backend.tier, tier);
  assert.equal(runtime.package.buildIdentity, revision);
  assert.equal(runtime.runtime.node, process.version);
  const path = join(cwd, 'node_modules', nativeName, 'ndarx.win32-x64-msvc.node');
  return { runtime, runtimeFiles: snapshotLoadedRuntime(cwd, loaded, runtime, tier === 'native' ? { path } : undefined) };
}

function collect(archives, output, tier) {
  assert.ok(profile.tiers.includes(tier));
  const id = identity(archives);
  const dir = join(output, process.versions.node.split('.')[0] + '-' + tier);
  mkdirSync(dir);
  const npm = install(archives, dir, tier);
  const cwd = join(dir, 'consumer');
  const installation = inspect(cwd, tier);
  const rows = [];
  const binding = digest({ id, installation, npm, node: process.execPath });
  for (const spec of profile.tasks) {
    const label = key(spec);
    const payload = fixtures(spec.task);
    const input = join(dir, label + '.input.json');
    save(input, payload);
    const args = [join(import.meta.dirname, 'application-exercise.mjs'), spec.task, spec.dtype, tier, input];
    const report = runRecorded(label, args, { cwd, env, output: dir, timeout: profile.deadlineMs });
    const stats = grade(report, { ...spec, tier, consumer: cwd, revision,
      node: process.version, flavor: installation.runtime.backend.wasmFlavor });
    const path = join(dir, label);
    rows.push({ label, binding, input: sha256File(input), result: sha256File(path + '.json'),
      stderr: sha256File(path + '.stderr'), exit: sha256File(path + '.exit.json') });
    console.log(process.version, tier, label, stats.checked, 'checks');
  }
  assert.deepEqual(inspect(cwd, tier), installation);
  assert.deepEqual(identity(archives), id);
  save(join(dir, 'receipt.json'), { binding, installation, npm, node: process.execPath, rows });
}

export function checkRows(rows, binding) {
  assert.deepEqual(rows.map(row => row.label), profile.tasks.map(key), 'incomplete or duplicate application matrix');
  for (const row of rows) assert.equal(row.binding, binding, 'mixed application identity');
}

function verifyInstall(archives, dir, tier, major, id) {
  const cwd = join(dir, 'consumer');
  const { installation, binding, rows, npm, node } = json(join(dir, 'receipt.json'));
  assert.equal(binding, digest({ id, installation, npm, node }));
  assert.match(npm, /^\d+\.\d+\.\d+$/);
  checkRows(rows, binding);
  const { runtime, runtimeFiles } = installation;
  assert.equal(runtime.package.buildIdentity, revision);
  assert.equal(runtime.backend.tier, tier);
  assert.equal(runtime.runtime.node.split('.')[0], 'v' + major);
  const pkg = join(cwd, 'node_modules/ndarx');
  assert.equal(assertCleanCompiledJavaScriptBuildIdentity(pkg).sourceRevision, revision);
  assert.equal(existsSync(join(cwd, 'node_modules', nativeName)), tier === 'native');
  assert.ok(runtimeFiles['node_modules/ndarx/dist/index.js']);
  const binaries = Object.keys(runtimeFiles).filter(p => /\.(node|wasm)$/.test(p));
  if (tier === 'native') {
    assert.equal(runtime.backend.wasmFlavor, null);
    assert.deepEqual(binaries, ['node_modules/' + nativeName + '/ndarx.win32-x64-msvc.node']);
  } else {
    const flavor = runtime.backend.wasmFlavor;
    assert.ok(['scalar', 'simd', 'relaxed-simd'].includes(flavor));
    const suffix = flavor === 'scalar' ? '' : '_' + flavor.replace('-', '_');
    assert.deepEqual(binaries, ['node_modules/ndarx/wasm-dist/ndarx_wasm' + suffix + '_bg.wasm']);
  }
  assert.deepEqual(Object.fromEntries(snapshotRegularFiles(cwd, Object.keys(runtimeFiles))), runtimeFiles);
  verifyArchives(archives, cwd);
  for (const [name, source] of finance) assert.equal(sha256File(join(cwd, name)), id.harness[source].sha256);
  for (const [log, count] of [['example-tests.log', 30], ['batch-tests.log', 44], ['financial-tests.log', 5]]) {
    const text = readFileSync(join(dir, log), 'utf8');
    assert.match(text, new RegExp('^# pass ' + count + '$', 'm'));
    assert.match(text, /^# skipped 0$/m);
    assert.match(text, /^# fail 0$/m);
  }
  assert.deepEqual(json(join(cwd, 'package-lock.json')), lockFor(tier));
  for (const location of Object.values(lockFor(tier).packages[''].dependencies)) {
    const name = location.split('/').at(-1);
    assert.equal(sha256File(join(dir, 'archives', name)), id.source.archives[name]);
  }
  return profile.tasks.map((spec, i) => {
    const label = key(spec);
    const path = join(dir, label);
    const exit = json(path + '.exit.json');
    assert.equal(sha256File(path + '.exit.json'), rows[i].exit);
    assert.equal(exit.exit, 0);
    assert.equal(exit.signal, null);
    assert.equal(exit.error, undefined);
    assert.equal(sha256File(path + '.stderr'), rows[i].stderr);
    assert.equal(exit.node, node);
    assert.deepEqual(exit.args, [join(import.meta.dirname, 'application-exercise.mjs'),
      spec.task, spec.dtype, tier, path + '.input.json']);
    assert.equal(rows[i].input, sha256File(path + '.input.json'));
    const inputs = fixtures(spec.task);
    assert.deepEqual(json(path + '.input.json'), inputs);
    if (spec.task !== 'B') {
      for (const [name, data] of Object.entries(inputs)) {
        const csv = (spec.task === 'T' ? spec.dtype : 'F') + '-' + name + '.csv';
        assert.equal(readFileSync(join(cwd, csv), 'utf8'), data.csv ?? data);
      }
    }
    assert.equal(rows[i].result, sha256File(path + '.json'));
    const report = json(path + '.json');
    const context = { ...spec, tier, consumer: cwd, revision,
      node: runtime.runtime.node, flavor: runtime.backend.wasmFlavor };
    const stats = grade(report, context);
    // Exercise the actual oracle, bypassing only the prior file hash check.
    const wrong = structuredClone(report);
    const result = wrong.iterations[1].result;
    if (spec.task === 'T') result.series.statistics[0].mean += 1;
    if (spec.task === 'B') result[3].mean[0] += 1;
    if (spec.task === 'F') result.series.windows[1].covariance += 1;
    assert.throws(() => grade(wrong, context), /numerical mismatch/);
    return { ...context, npm, ...rows[i], ...stats, rejectedWrongAnswer: true };
  });
}

function verify(archives, output) {
  const id = identity(archives);
  assert.deepEqual(json(join(output, 'inputs.json')), id);
  const rows = profile.majors.flatMap(major => profile.tiers.flatMap(tier =>
    verifyInstall(archives, join(output, major + '-' + tier), tier, major, id)));
  console.log(rows.length, 'installed rows verified,', rows.reduce((total, row) => total + row.checked, 0), 'values');
  return { evidence: 'local application rehearsal only', identity: digest(id), rows };
}

function main([mode, source, destination, other, ...extra]) {
  assert.ok(source && destination && extra.length === 0,
    'Usage: node application-matrix.mjs run <archives> <new-folder> <other-node> | verify <archives> <folder>');
  const archives = realpathSync(source);
  const output = resolve(destination);
  if (mode === 'collect') return collect(archives, output, other);
  if (mode === 'verify' && !other) {
    const summary = verify(archives, output);
    // Grading duration varies on replay. Require every observed result to match.
    const stable = data => JSON.stringify(data, (k, v) => k === 'verificationMs' ? undefined : v);
    assert.equal(stable(summary), stable(json(join(output, 'summary.json'))), 'summary differs from raw evidence');
    return;
  }
  assert.ok(mode === 'run' && other && isAbsolute(other));
  const rel = relative(realpathSync(root), realpathSync(dirname(output)));
  assert.ok(isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep), 'install outside the checkout');
  const nodes = [process.execPath, other];
  const options = { env, cwd: root, capture: true };
  const majors = nodes.map(exe => Number(run(exe, ['-p', "process.versions.node.split('.')[0]"], options)));
  assert.deepEqual(majors.sort(), profile.majors);
  const id = identity(archives);
  mkdirSync(output);
  save(join(output, 'inputs.json'), id);
  for (const exe of nodes) for (const tier of profile.tiers) {
    run(exe, [runner, 'collect', archives, output, tier], { cwd: root, env, timeout: 600_000 });
  }
  save(join(output, 'summary.json'), verify(archives, output));
}

if (process.argv[1] && resolve(process.argv[1]) === runner) main(process.argv.slice(2));
