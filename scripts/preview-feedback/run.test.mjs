import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import {
  checkExamples, checkHost, consumerLock, revision, summarizeBatch, summarizeCsv, verifyArchives,
} from './run.mjs';

const temporary = t => {
  const dir = mkdtempSync(join(tmpdir(), 'preview test '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('preflight requires native Windows x64, the runtime floor and both CPU features', () => {
  const cpu = { architectures: [9], sse3: true, cmpxchg16b: true };
  const host = { platform: 'win32', arch: 'x64', node: 'v22.22.3', windows: '10.0.26100', cpu };
  checkHost(host);
  checkHost({ ...host, node: 'v24.15.0' });
  for (const patch of [
    { node: 'v23.0.0' }, { node: 'v24.0.0-rc.1' }, { windows: '10.0.26099' }, { platform: 'linux' },
    { arch: 'arm64' }, { cpu: { ...cpu, architectures: [] } }, { cpu: { ...cpu, architectures: [12] } },
    { cpu: { ...cpu, cmpxchg16b: false } }, { cpu: { ...cpu, sse3: false } },
  ]) assert.throws(() => checkHost({ ...host, ...patch }));
});

test('lock pins local archives and registry dependencies, reject a replacement manifest before reading its files', t => {
  const { packages } = consumerLock();
  for (const name of ['ndarx', 'ndarx-win32-x64-msvc']) {
    const source = 'file:../archives/' + name + '-0.1.0-alpha.1.tgz';
    assert.equal(packages[''].dependencies[name], source);
    assert.equal(packages['node_modules/' + name].resolved, source);
  }
  for (const item of Object.values(packages).filter(item => item.resolved)) assert.match(item.integrity, /^sha512-/);
  const dir = temporary(t);
  writeFileSync(join(dir, 'local-preview.json'), JSON.stringify({ verifiedRevision: revision, files: {} }));
  assert.throws(() => verifyArchives(dir), /Unexpected manifest/);
});

test('no existing output is reused and private failure details stay out of the report', t => {
  const dir = join(temporary(t), 'new');
  const run = (...args) => spawnSync(process.execPath, [join(import.meta.dirname, 'run.mjs'), 'run', dir, ...args],
    { encoding: 'utf8', env: { ...process.env, NDARX_FORCE_WASM: '1' } });
  assert.equal(run('--misspelled').status, 1);
  assert.equal(existsSync(dir), false);
  assert.equal(run().status, 1);
  const file = join(dir, 'feedback.json');
  const text = readFileSync(file, 'utf8');
  const report = JSON.parse(text);
  assert.equal(report.status, 'failed');
  assert.equal(report.stage, 'preflight');
  assert.equal(report.source, undefined);
  assert.doesNotMatch(text, /NDARX_FORCE_WASM|run\.mjs|preview test|node_modules/);
  assert.match(readFileSync(join(dir, 'private-error.txt'), 'utf8'), /NDARX_FORCE_WASM/);
  assert.equal(run().status, 1);
  assert.equal(readFileSync(file, 'utf8'), text);
});

test('an exit-zero TAP run cannot hide skipped or missing installed tests', () => {
  const tap = '# tests 74\n# pass 74\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n';
  checkExamples(tap.replaceAll('\n', '\r\n'));
  for (const key of ['skipped 0', 'pass 74', 'todo 0', 'tests 74', 'fail 0', 'cancelled 0']) {
    assert.throws(() => checkExamples(tap.replace(key, key + '1')));
  }
});

test('CSV requires the local worker, qualified identity, requested dtype and all three numerical checks', () => {
  const consumer = resolve('private-csv');
  const runtime = { node: process.version, tier: 'native', wasmFlavor: null, explicitGc: false,
    packageEntry: pathToFileURL(join(consumer, 'node_modules/ndarx/dist/index.js')).href, buildIdentity: revision };
  const result = { runtime, dtype: 'float32', rows: 250000, columns: Array(8).fill('private'),
    statistics: Array(8).fill({}), correlationMatrix: Array(8).fill(Array(8).fill(0)),
    runs: Array(3).fill({ maximumBudgetFraction: 0.25 }), maximumBudgetFraction: 0.25, maximumError: 1e-7,
    mainThread: { elapsedMs: 600, maximumSampledRss: 1024 } };
  const check = patch => summarizeCsv({ ...result, ...patch }, 'float32', consumer);
  assert.doesNotMatch(JSON.stringify(check({})), /private|node_modules|file:/);
  for (const patch of [
    { dtype: 'float64' }, { runs: result.runs.slice(1) }, { maximumBudgetFraction: 0 },
    { runs: Array(3).fill({ maximumBudgetFraction: 1 }), maximumBudgetFraction: 1 },
    { mainThread: { elapsedMs: 500, maximumSampledRss: 1024 ** 3 } },
    { correlationMatrix: [] }, { maximumError: Infinity },
  ]) assert.throws(() => check(patch));
  for (const patch of [{ tier: 'wasm' }, { explicitGc: true }, { buildIdentity: null },
    { packageEntry: pathToFileURL(resolve('elsewhere')).href }]) {
    assert.throws(() => check({ runtime: { ...runtime, ...patch } }));
  }
});

test('optional batch controls require all jobs, value counts, native tier and unchanged RSS limits', () => {
  const result = { node: process.version, dtype: 'float64', passed: true, backend: { tier: 'native', wasmFlavor: null },
    forcedGc: false, workerGeneration: 1, fullValueChecks: 176655360, summaryValueChecks: 1600,
    jobs: Array(100), peakRss: 800 * 2 ** 20, warmGrowth: -50, elapsedMs: 9, transferBytes: 1413255680 };
  const check = patch => summarizeBatch({ ...result, ...patch }, 'float64');
  assert.equal(check({}).jobs, 100);
  for (const patch of [{ passed: false }, { jobs: [] }, { backend: { tier: 'wasm' } }, { workerGeneration: 2 },
    { fullValueChecks: 0 }, { summaryValueChecks: 0 }, { peakRss: 1024 ** 3 }, { warmGrowth: 128 * 2 ** 20 },
    { forcedGc: true }, { transferBytes: 706627840 }]) assert.throws(() => check(patch));
});
