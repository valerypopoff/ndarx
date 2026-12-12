// Run under the same Node installation as a trusted local prepare-local receipt.
// Keep diagnostic timings separate from a calibrated performance comparison.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { constants, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readInstalledRuntime, snapshotConsumerFiles, snapshotLoadedRuntime } from '../../examples/preview-consumer/prepare-local.mjs';
import { sha256File, snapshotRegularFiles } from '../../scripts/artifact-provenance.mjs';

const [, , installation, csvPath, outputPath, option, ...extra] = process.argv;
const full = option === '--include-native-controls';
assert.ok(!extra.length && (option === undefined || full), 'unexpected control arguments');
assert.ok(installation && csvPath && outputPath, 'Usage: node application-controls.mjs <installation> <million.csv> <new-directory> [--include-native-controls]');
const input = resolve(csvPath);
const output = resolve(outputPath);
const root = resolve(installation);
const receipt = JSON.parse(readFileSync(join(root, 'local-consumer.json'), 'utf8'));
const cwd = join(root, 'consumer');
assert.equal(receipt.consumer, cwd);
assert.equal(receipt.node.version, process.version);
assert.equal(receipt.node.executable, process.execPath);
assert.equal(receipt.layout, 'normal-npm-install');
assert.equal(typeof globalThis.gc, 'undefined', 'ordinary controls require unmodified GC');
assert.equal(new Set(receipt.archives.map(item => item.path)).size, 2, 'require the root and native archives');
assert.equal(receipt.archives.length, 2);
assert.equal(receipt.runtime.backend.tier, 'native');
assert.equal(receipt.packageRoot, join(cwd, 'node_modules', 'ndarx'));
assert.equal(sha256File(input), '2113857c329ae4cd5cbad2781284f02d344ecf7c7d11af4b4bf121985adf638e');
const harness = [
  'tests/support/native-memory-child.mjs',
  'tests/support/native-memory-soak.mjs',
  'examples/preview-consumer/run-worker.mjs',
];
const checkout = resolve(import.meta.dirname, '../..');
const harnessFiles = {};
const verify = () => {
  for (const [path, hash] of Object.entries(harnessFiles)) {
    assert.equal(sha256File(join(receipt.packageRoot, path)), hash);
  }
  assert.deepEqual(Object.fromEntries(snapshotRegularFiles(cwd, Object.keys(receipt.runtimeFiles))), receipt.runtimeFiles);
  for (const file of [...receipt.archives, receipt.native]) assert.equal(sha256File(file.path), file.sha256);
  assert.deepEqual(snapshotConsumerFiles(cwd, receipt.sourceFiles), receipt.consumerFiles);
};
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(NODE_OPTIONS|NODE_PATH|NDARX_FORCE_WASM)$/i.test(key)));
verify();
// Probe the actual resolution once before measurement. A subset of the hash
// list or a newly colocated binding must not silently qualify the install.
const { runtime, loaded } = readInstalledRuntime(cwd, env);
assert.deepEqual(runtime, receipt.runtime);
assert.deepEqual(snapshotLoadedRuntime(cwd, loaded, runtime, receipt.native), receipt.runtimeFiles);
mkdirSync(output);
const runs = [];
// H's original child resolves dist relative to its own file. Use a fresh
// normal install for these controls and never overwrite a package file.
if (full) {
  for (const path of harness) {
    const source = join(checkout, path);
    const installed = join(receipt.packageRoot, path);
    const hash = sha256File(source);
    assert.equal(receipt.sourceFiles[path].sha256, hash);
    mkdirSync(dirname(installed), { recursive: true });
    copyFileSync(source, installed, constants.COPYFILE_EXCL);
    harnessFiles[path] = hash;
  }
  verify();
  writeFileSync(join(output, 'harness.json'), JSON.stringify(harnessFiles, null, 2), { flag: 'wx' });
}

function run(label, args) {
  const started = new Date().toISOString();
  const child = spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8', timeout: 320000,
    windowsHide: true, maxBuffer: 16 * 1024 ** 2 });
  writeFileSync(join(output, label + '.exit.json'), JSON.stringify({
    started, finished: new Date().toISOString(), args, exit: child.status, signal: child.signal,
    error: child.error?.message, node: process.execPath,
  }), { flag: 'wx' });
  writeFileSync(join(output, label + '.json'), child.stdout ?? '', { flag: 'wx' });
  writeFileSync(join(output, label + '.stderr'), child.stderr ?? '', { flag: 'wx' });
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr || child.stdout.slice(-500));
  verify();
  return JSON.parse(child.stdout);
}

function record(label, report, peak, growth) {
  assert.ok(peak > 0 && peak < 1024 ** 3, `${label}: sampled RSS ${peak} bytes must be below 1 GiB`);
  assert.ok(Number.isFinite(growth) && growth < 128 * 1024 ** 2,
    `${label}: warm RSS growth ${growth} bytes must be below 128 MiB, see ${label}.json`);
  const result = { label, elapsedMs: report.elapsedMs, peakMiB: peak / 2 ** 20, growthMiB: growth / 2 ** 20,
    inputBytes: report.inputBytes, transferBytes: report.transferBytes, maxFraction: report.maximumBudgetFraction };
  if (report.jobs) result.verifyMs = report.jobs.reduce((sum, job) => sum + job.verifyMs, 0);
  runs.push(result);
  console.log(JSON.stringify(result));
}

for (const task of ['csv', 'batch']) for (const dtype of ['float64', 'float32']) {
  const args = task === 'csv' ? ['run-worker.mjs', input, '10', 'native'] : ['batch-preprocessing/soak.mjs'];
  if (dtype === 'float32') args.push(...(task === 'csv' ? ['--dtype', dtype] : [dtype]));
  const label = `${task}-${dtype}`;
  const report = run(label, args);
  assert.equal(report.dtype, dtype);
  let peak, growth;
  if (task === 'csv') {
    assert.equal(fileURLToPath(report.runtime.packageEntry), join(receipt.packageRoot, 'dist/index.js'));
    assert.equal(report.runtime.tier, 'native');
    assert.equal(report.runtime.explicitGc, false);
    assert.equal(report.rows, 1_000_000);
    assert.equal(report.runs.length, 10);
    assert.equal(report.diagnosticWasm, false);
    assert.ok(report.runs.every(r => r.maximumBudgetFraction < 1 && Object.hasOwn(r.stagesMs, 'transposeCopy')));
    peak = report.mainThread.maximumSampledRss;
    growth = report.runs[9].memoryAfterYield.rss - report.runs[2].memoryAfterYield.rss;
  } else {
    assert.equal(report.backend.tier, 'native');
    assert.equal(report.forcedGc, false);
    assert.equal(report.workerGeneration, 1);
    assert.equal(report.passed, true);
    assert.equal(report.jobs.length, 100);
    for (const job of report.jobs) {
      for (const key of ['generateMs', 'submitMs', 'verifyMs', 'computeMs', 'importMs', 'transposeCopyMs', 'exportMs', 'endToEndMs']) {
        assert.ok(Number.isFinite(job[key]) && job[key] >= 0, 'invalid batch measurement ' + key);
      }
      if (dtype === 'float64') assert.equal(job.transposeCopyMs, 0);
    }
    assert.equal(report.fullValueChecks, 176655360);
    assert.equal(report.summaryValueChecks, 1600);
    assert.equal(report.transferBytes, 176656960 * (dtype === 'float32' ? 4 : 8));
    peak = report.peakRss;
    growth = report.warmGrowth;
  }
  record(label, report, peak, growth);
}
if (full) {
  const soak = run('installed-soak', [join(receipt.packageRoot, harness[0]), 'soak']);
  assert.equal(soak.runtime.packageEntry, join(receipt.packageRoot, 'dist/index.js'));
  assert.equal(soak.runtime.tier, 'native');
  assert.equal(soak.runtime.explicitGc, false);
  assert.equal(soak.acceptance.passes, true);
  assert.equal(soak.samples.length, 100);
  record('installed-soak', soak, soak.mainThread.maximumSampledRss, soak.acceptance.growthBytes);
  for (const variant of ['float32-c', 'float32-reverse', 'c', 'reverse']) {
    const label = 'export-' + variant;
    const report = run(label, [join(import.meta.dirname, 'native-export-soak.mjs'), receipt.packageRoot, variant]);
    assert.equal(report.runtime.backend.tier, 'native');
    assert.equal(report.identity.nativeSha256, receipt.native.sha256);
    assert.equal(report.explicitGc, false);
    assert.equal(report.acceptance.passes, true);
    assert.equal(report.samples.length, 100);
    assert.equal(report.dtype ?? 'float64', variant.startsWith('float32-') ? 'float32' : 'float64');
    assert.ok(report.samples.every(sample => sample.reverse === variant.endsWith('reverse')));
    record(label, report, report.maximumSampledRss, report.acceptance.growthBytes);
  }
}
writeFileSync(join(output, 'summary.json'), JSON.stringify({ node: process.version, installation: root, runs }, null, 2), { flag: 'wx' });
