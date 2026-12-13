// Standalone companion to the retained Windows ZIP. No checkout imports or uploads.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { release } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const revision = '6f8c108ca83ceb7346e502b91f6f0d14b3205e5a';
const zip = 'ndarx-win32-x64-6f8c108.zip';
const zipHash = 'e6296bdd1ca678bcbde7a078b28bbba4eb1cd269f65a19840a0f627fbc4bb428';
const nativeHash = '105b45bb70128f8aec373c3bc77ff14012bb695ebfba7ae5b73e6a57220ba139';
const hash = data => createHash('sha256').update(data).digest('hex');
const fileHash = path => hash(readFileSync(path));
const kit = dirname(fileURLToPath(import.meta.url));
const npm = join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');

export function consumerLock() {
  const lock = JSON.parse(readFileSync(join(kit, 'consumer-lock.json'), 'utf8'));
  assert.equal(hash(JSON.stringify(lock)), 'a04d28e230ad9ca7188a9cb4c2e135ccae5a2e8a02d9eccbfc282559ecd1d0dc',
    'Unexpected consumer dependency lock');
  return lock;
}

export function verifyArchives(folder, consumer) {
  const bytes = readFileSync(join(folder, 'local-preview.json'));
  const manifestSha256 = hash(bytes);
  assert.equal(manifestSha256, '69e49117705245bd8f0902dc2ff87e614d4066ae51d83add281b33280d610386',
    'Unexpected manifest');
  const { files, verifiedRevision, target } = JSON.parse(bytes);
  assert.equal(verifiedRevision, revision);
  assert.equal(target, 'win32-x64-msvc');
  assert.equal(Object.keys(files).length, 16);
  for (const [name, digest] of Object.entries(files)) {
    assert.equal(fileHash(join(folder, name)), digest, 'File mismatch: ' + name);
    if (consumer && name.startsWith('examples/')) {
      assert.equal(fileHash(join(consumer, name.slice('examples/'.length))), digest, name);
    }
  }
  return { revision, zipSha256: zipHash, manifestSha256,
    archives: Object.fromEntries(Object.entries(files).filter(([name]) => name.endsWith('.tgz'))) };
}

export function checkHost({ platform, arch, node, windows, cpu }) {
  assert.equal(platform, 'win32');
  assert.equal(arch, 'x64');
  assert.match(node, /^v(?:22|24)\.\d+\.\d+$/);
  assert.match(windows, /^10\.0\.\d+$/);
  assert.ok(Number(windows.split('.')[2]) >= 26100, 'Requires Windows build 26100 or newer');
  assert.ok(cpu.architectures.length && cpu.architectures.every(value => value === 9), 'Requires native x64');
  assert.equal(cpu.sse3, true, 'Requires SSE3');
  assert.equal(cpu.cmpxchg16b, true, 'Requires CMPXCHG16B');
}

function powershell(script, env = {}) {
  const exe = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  return run(process.cwd(), ['-NoProfile', '-NonInteractive', '-Command',
    "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; " + script], exe, env);
}

function run(cwd, args, exe = process.execPath, env = {}) {
  const result = spawnSync(exe, args, {
    cwd, encoding: 'utf8', windowsHide: true, timeout: 310_000, maxBuffer: 8 * 1024 ** 2,
    env: { ...process.env, ...env },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Exit ${result.status ?? result.signal}\n${result.stderr}\n${result.stdout}`);
  return result.stdout;
}

function preflight() {
  assert.ok(!process.env.NODE_OPTIONS && !process.env.NODE_PATH && !process.env.NDARX_FORCE_WASM &&
    !process.execArgv.length, 'Use plain node without NODE_OPTIONS, NODE_PATH or NDARX_FORCE_WASM');
  assert.equal(process.platform, 'win32', 'Requires Windows x64');
  // Windows SDK winnt.h feature IDs, matching the isolated Rust target features.
  const cpu = JSON.parse(powershell(`
    Add-Type -Name Cpu -Namespace Preview -MemberDefinition '[System.Runtime.InteropServices.DllImport("kernel32.dll")] public static extern bool IsProcessorFeaturePresent(uint feature);'
    [ordered]@{
      architectures=@((Get-CimInstance Win32_Processor).Architecture)
      sse3=[Preview.Cpu]::IsProcessorFeaturePresent(13)
      cmpxchg16b=[Preview.Cpu]::IsProcessorFeaturePresent(14)
    } | ConvertTo-Json -Compress`));
  const host = { platform: process.platform, arch: process.arch, node: process.version, windows: release(), cpu };
  checkHost(host);
  const version = run(kit, [npm, '--version']).trim();
  assert.match(version, /^\d+\.\d+\.\d+$/);
  return { ...host, npm: version };
}

export function checkExamples(tap) {
  for (const [key, count] of Object.entries({ tests: 74, pass: 74, fail: 0, skipped: 0, cancelled: 0, todo: 0 })) {
    assert.match(tap, new RegExp('^# ' + key + ' ' + count + '$', 'm'));
  }
  return { passed: 74, skipped: 0 };
}

export function summarizeCsv(result, dtype, consumer) {
  const { runtime, runs, mainThread } = result;
  assert.equal(fileURLToPath(runtime.packageEntry), join(consumer, 'node_modules/ndarx/dist/index.js'));
  assert.equal(runtime.node, process.version);
  assert.equal(runtime.buildIdentity, revision);
  assert.equal(runtime.tier, 'native');
  assert.equal(runtime.wasmFlavor, null);
  assert.equal(runtime.explicitGc, false);
  assert.equal(result.dtype, dtype);
  assert.equal(result.rows, 250000);
  assert.equal(result.columns.length, 8);
  assert.equal(runs.length, 3);
  const maximumBudgetFraction = Math.max(...runs.map(r => r.maximumBudgetFraction));
  assert.equal(result.maximumBudgetFraction, maximumBudgetFraction);
  assert.ok(runs.every(r => Number.isFinite(r.maximumBudgetFraction) && r.maximumBudgetFraction >= 0 && r.maximumBudgetFraction < 1));
  const { maximumError } = result;
  assert.ok(Number.isFinite(maximumError) && maximumError >= 0);
  assert.equal(result.statistics.length, 8);
  assert.equal(result.correlationMatrix.length, 8);
  assert.ok(result.correlationMatrix.every(row => row.length === 8 && row.every(Number.isFinite)));
  const peakRss = mainThread.maximumSampledRss;
  assert.ok(Number.isSafeInteger(peakRss) && peakRss > 0 && peakRss < 1024 ** 3);
  assert.ok(Number.isFinite(mainThread.elapsedMs) && mainThread.elapsedMs > 0);
  return { dtype, tier: runtime.tier, rows: result.rows, columns: 8, iterations: runs.length,
    maximumError, maximumBudgetFraction, peakRss, elapsedMs: mainThread.elapsedMs };
}

export function summarizeBatch(result, dtype) {
  assert.equal(result.passed, true);
  assert.equal(result.node, process.version);
  assert.equal(result.dtype, dtype);
  assert.equal(result.backend.tier, 'native');
  assert.equal(result.backend.wasmFlavor, null);
  assert.equal(result.forcedGc, false);
  assert.equal(result.workerGeneration, 1);
  assert.equal(result.fullValueChecks, 176655360);
  assert.equal(result.summaryValueChecks, 1600);
  assert.equal(result.jobs.length, 100);
  const { peakRss, warmGrowth, elapsedMs, transferBytes } = result;
  assert.equal(transferBytes, 176656960 * (dtype === 'float32' ? 4 : 8));
  assert.ok(Number.isSafeInteger(peakRss) && peakRss > 0 && peakRss < 1024 ** 3);
  assert.ok(Number.isSafeInteger(warmGrowth) && warmGrowth < 128 * 1024 ** 2);
  assert.ok(Number.isFinite(elapsedMs) && elapsedMs > 0);
  return { dtype, tier: result.backend.tier, jobs: result.jobs.length, peakRss, warmGrowth, elapsedMs, transferBytes };
}

function probe(consumer) {
  const binary = join(consumer, 'node_modules/ndarx-win32-x64-msvc/ndarx.win32-x64-msvc.node');
  assert.equal(fileHash(binary), nativeHash, 'Unexpected installed binding');
  const runtime = JSON.parse(run(consumer, ['--input-type=module', '-e', `
    import { createRequire } from 'node:module';
    import { showRuntime } from 'ndarx';
    import assert from 'node:assert/strict';
    const require = createRequire(import.meta.url);
    assert.equal(require.resolve('ndarx'), process.argv[1]);
    assert.deepEqual(require('ndarx').showRuntime(), showRuntime());
    console.log(JSON.stringify(showRuntime()));
  `, join(consumer, 'node_modules/ndarx/dist/index.js')]));
  assert.equal(runtime.package.buildIdentity, revision);
  assert.equal(runtime.package.version, '0.1.0-alpha.1');
  assert.equal(runtime.platform.target, 'win32-x64-msvc');
  assert.equal(runtime.backend.tier, 'native', 'Expected native installation, stopping before workloads');
  assert.equal(runtime.backend.wasmFlavor, null);
  assert.equal(runtime.runtime.node, process.version);
  return runtime;
}

function exercise(output, offline, soak) {
  mkdirSync(output); // Never reuse a project or replace a previous report.
  const archives = join(output, 'archives');
  const consumer = join(output, 'consumer');
  const report = { exercise: 'Windows preview supplied examples', offline, soak,
    expectedRevision: revision, runnerSha256: fileHash(fileURLToPath(import.meta.url)),
    status: 'failed', stage: 'preflight', csv: [], batch: [] };
  const start = stage => {
    report.stage = stage;
    console.log(stage);
  };
  try {
    report.environment = preflight();
    start('verify-zip');
    const lock = consumerLock();
    const input = join(output, zip);
    copyFileSync(join(kit, zip), input);
    assert.equal(fileHash(input), zipHash, 'Unexpected ZIP');
    powershell('Add-Type -AssemblyName System.IO.Compression.FileSystem; ' +
      '[IO.Compression.ZipFile]::ExtractToDirectory($env:PREVIEW_ZIP, $env:PREVIEW_FOLDER)',
      { PREVIEW_ZIP: input, PREVIEW_FOLDER: archives });
    report.source = verifyArchives(archives);
    start('install');
    cpSync(join(archives, 'examples'), consumer, { recursive: true });
    const pkg = { ...lock.packages[''], private: true };
    writeFileSync(join(consumer, 'package.json'), JSON.stringify(pkg));
    writeFileSync(join(consumer, 'package-lock.json'), JSON.stringify(lock));
    run(consumer, [npm, 'ci', '--ignore-scripts', '--omit=optional', '--no-audit', '--no-fund',
      '--workspaces=false', ...(offline ? ['--offline'] : [])]);
    start('native-imports');
    report.runtime = probe(consumer);
    start('example-tests');
    report.examples = checkExamples(run(consumer, ['--test', '--test-reporter=tap',
      'analyze.test.mjs', 'batch-preprocessing/client.test.mjs']));
    start('generate');
    run(consumer, ['generate-csv.mjs', 'telemetry.csv', '250000']);
    for (const dtype of ['float64', 'float32']) {
      start('csv-' + dtype);
      const args = ['run-worker.mjs', 'telemetry.csv', '3', 'native'];
      if (dtype === 'float32') args.push('--dtype', dtype);
      report.csv.push(summarizeCsv(JSON.parse(run(consumer, args)), dtype, consumer));
    }
    if (soak) for (const dtype of ['float64', 'float32']) {
      start('batch-' + dtype);
      report.batch.push(summarizeBatch(JSON.parse(run(consumer, ['batch-preprocessing/soak.mjs', dtype])), dtype));
    }
    start('verify-files');
    assert.deepEqual(verifyArchives(archives, consumer), report.source);
    assert.deepEqual(probe(consumer), report.runtime);
    report.stage = 'complete';
    report.status = 'passed';
  } catch (error) {
    process.exitCode = 1;
    console.error('Stopped at ' + report.stage + '. Inspect private-error.txt locally.');
    writeFileSync(join(output, 'private-error.txt'), String(error.stack ?? error), { flag: 'wx' });
  } finally {
    writeFileSync(join(output, 'feedback.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    console.log('Review feedback.json. Record your own task separately. Nothing was submitted.');
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [command, output, ...flags] = process.argv.slice(2);
  if (command === 'preflight' && output === undefined) {
    console.log(JSON.stringify(preflight(), null, 2));
  } else if (command === 'run' && output && !output.startsWith('-') &&
      flags.every(flag => ['--offline', '--soak'].includes(flag)) && new Set(flags).size === flags.length) {
    exercise(resolve(output), flags.includes('--offline'), flags.includes('--soak'));
  } else {
    console.error('Usage: node run.mjs preflight | run <new-directory> [--offline] [--soak]');
    process.exitCode = 1;
  }
}
