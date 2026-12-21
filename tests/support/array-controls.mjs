// Local development controls only. Keep the frozen release matrix separate.
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { snapshotRegularFiles, sha256File } from '../../scripts/artifact-provenance.mjs';
import { resolveNpmCli, run } from '../../scripts/packed-consumer.mjs';
import { currentPlatformTarget, nativeBinaryName } from '../../scripts/package-contract.mjs';
import { readInstalledRuntime, snapshotLoadedRuntime } from '../../examples/preview-consumer/prepare-local.mjs';
import { runRecorded } from './application-process.mjs';

export function collect(archiveDirectory, destination, ...extra) {
  assert.ok(archiveDirectory && destination && !extra.length,
    'Usage: node tests/support/application-controls.mjs --array-apps <local archives> <new directory>');
  const output = resolve(destination);
  const root = resolve(import.meta.dirname, '../..');
  const target = currentPlatformTarget();
  const dir = resolve(archiveDirectory);
  const { files, target: platform } = JSON.parse(readFileSync(join(dir, 'local-preview.json')));
  assert.equal(platform, target);
  const { version } = JSON.parse(readFileSync(join(root, 'package.json')));
  const archives = [`ndarx-${version}.tgz`, `ndarx-${target}-${version}.tgz`];
  const tasks = ['signal', 'image', 'regression'];
  const clients = [...tasks, 'arrays', 'samples', 'run'].map(name => 'array-apps/' + name + '.mjs');
  const sources = clients.map(name => 'examples/' + name).concat([
    'tests/support/array-controls.mjs', 'tests/support/array-probe.mjs', 'tests/support/array-reference.mjs',
    'tests/support/array-apps.test.mjs', 'tests/support/application-process.mjs', 'tests/support/application-controls.mjs',
    'examples/preview-consumer/prepare-local.mjs', 'scripts/artifact-provenance.mjs', 'scripts/packed-consumer.mjs',
    'scripts/package-contract.mjs',
  ]);
  const snapshot = () => {
    for (const file of archives) assert.equal(sha256File(join(dir, file)), files[file]);
    return Object.fromEntries(snapshotRegularFiles(root, sources));
  };
  const hashes = snapshot();
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(NODE_OPTIONS|NODE_PATH|NDARX_FORCE_WASM|NODE_TEST_CONTEXT|npm_execpath)$/i.test(key)));
  mkdirSync(output);
  const records = [];
  for (const tier of ['native', 'wasm']) {
    const cwd = join(output, tier);
    mkdirSync(cwd);
    mkdirSync(join(cwd, 'array-apps'));
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
    for (const name of clients) copyFileSync(join(root, 'examples', name), join(cwd, name));
    const selected = tier === 'native' ? archives : archives.slice(0, 1);
    run(process.execPath, [resolveNpmCli(), 'install', '--offline', '--ignore-scripts', '--omit=optional',
      '--no-audit', '--no-fund', '--workspaces=false',
      ...selected.map(name => join(dir, name))], { cwd, env });
    function inspect() {
      for (const name of clients) assert.equal(sha256File(join(cwd, name)), hashes['examples/' + name].sha256);
      const { runtime, loaded } = readInstalledRuntime(cwd, env);
      assert.equal(runtime.backend.tier, tier);
      const path = join(cwd, 'node_modules', 'ndarx-' + target, nativeBinaryName(target));
      return snapshotLoadedRuntime(cwd, loaded, runtime, tier === 'native' ? { path } : undefined);
    }
    const runtimeFiles = inspect();
    const options = { cwd, env, output, timeout: 60000 };
    run(process.execPath, ['--test', join(import.meta.dirname, 'array-apps.test.mjs')],
      { ...options, env: { ...env, NDARX_ARRAY_CONSUMER: cwd } });
    for (const task of tasks) {
      const label = tier + '-' + task;
      const cli = runRecorded(label + '-cli', ['array-apps/run.mjs', task, '3',
        ...(task === 'image' ? ['corrected.ppm'] : [])], options);
      assert.equal(cli.tier, tier);
      assert.equal(cli.task, task);
      assert.equal(cli.iterations, 3);
      const report = runRecorded(label, [join(import.meta.dirname, 'array-probe.mjs'), task], options);
      assert.equal(report.task, task);
      assert.equal(report.runs.length, 3);
      if (task === 'image') {
        const ppm = readFileSync(join(cwd, 'corrected.ppm'));
        const header = Buffer.from('P6\n160 90\n255\n');
        assert.deepEqual(ppm.subarray(0, header.length), header);
        assert.equal(ppm.length, header.length + 43200);
        assert.deepEqual(Array.from(ppm.subarray(header.length, header.length + 3)), cli.firstRGB);
      }
      const previous = records.find(row => row.task === task);
      if (previous) assert.deepEqual(report.original, previous.original);
      records.push({ tier, task, original: report.original, peak: report.peak, growth: report.growth });
    }
    assert.deepEqual(inspect(), runtimeFiles);
    writeFileSync(join(output, tier + '-runtime.json'), JSON.stringify(runtimeFiles));
  }
  assert.deepEqual(snapshot(), hashes);
  writeFileSync(join(output, 'summary.json'), JSON.stringify({ node: process.version, target, hashes,
    archives: Object.fromEntries(archives.map(file => [file, files[file]])), records }, null, 2));
}
