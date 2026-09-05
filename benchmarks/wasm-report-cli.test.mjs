import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { parseArgs, wasmWorkerArgs } from './wasm-report.mjs';
import {
  WASM_BENCHMARK_CASES,
  executeWasmCases,
  parseWasmWorkerArgs,
  wasmSelection,
} from './wasm-report-worker.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const worker = join(HERE, 'wasm-report-worker.mjs');

test('parent and worker list cases without loading an installed runtime', () => {
  for (const entry of ['wasm-report.mjs', 'wasm-report-worker.mjs']) {
    const result = spawnSync(process.execPath, [join(HERE, entry), '--list-cases', '--package-root', 'missing-package'], {
      encoding: 'utf8', windowsHide: true, timeout: 15_000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), WASM_BENCHMARK_CASES);
  }
});

test('selection preserves canonical order and gives diagnostics separate output defaults', () => {
  const options = parseArgs(['--case', 'sum_all_1M', '--case', 'add_100K', '--case', 'add_100K', '--target-ms', '20']);
  assert.deepEqual(wasmSelection(options), {
    caseSet: 'subset', selectedCaseIds: ['add_100K', 'sum_all_1M'],
    timingMode: 'custom', targetMilliseconds: 20, warmupMilliseconds: 20,
  });
  assert.match(options.jsonPath, /wasm-slowdown\.diagnostic\.json$/);
  assert.match(options.outPath, /wasm-slowdown\.diagnostic\.md$/);
  assert.match(parseArgs([]).jsonPath, /wasm-slowdown\.json$/);
  assert.throws(() => parseArgs(['--case', 'add_100K', '--json', 'benchmarks/reports/wasm-slowdown.json']), /separate/);
  assert.throws(() => parseArgs(['--case', 'add_100K', '--json', join(HERE, 'reports', 'wasm-slowdown.json')]), /separate/);
  assert.throws(() => parseArgs(['--case', 'add_100K', '--out', 'benchmarks/reports/wasm-slowdown.diagnostic.json']), /different paths/);
});

test('rejects unknown cases and invalid timing before worker runtime resolution', () => {
  for (const args of [
    ['--case', 'unknown'], ['--case'], ['--target-ms'],
    ...['0', '-1', 'NaN', 'Infinity', '1.5', '10001'].map((value) => ['--target-ms', value]),
  ]) {
    assert.throws(() => parseArgs(args));
    assert.throws(() => parseWasmWorkerArgs(['native', ...args]));
  }
  const result = spawnSync(process.execPath, [worker, 'native', '--case', 'unknown', '--package-root', 'missing-package'], {
    encoding: 'utf8', windowsHide: true, timeout: 15_000,
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unknown --case/);
  assert.doesNotMatch(result.stderr, /package root does not exist/);
});

test('only selected fixtures are allocated and correctness runs before timing', () => {
  const calls = [];
  const api = {
    ones(shape) { calls.push(['ones', shape]); return { shape }; },
    add(left) { calls.push(['add']); return { shape: left.shape, item: () => 2 }; },
  };
  const results = executeWasmCases(api, { caseIds: ['add_100K'], targetMs: 5 }, {
    benchmark(run, policy) {
      assert.deepEqual(calls, [['ones', [100_000]], ['ones', [100_000]], ['add']]);
      assert.deepEqual(policy, { minTimeMs: 5, warmupMs: 5 });
      run();
      return { opsPerSec: 100, meanMs: 10, iterations: 1 };
    },
  });
  assert.deepEqual(Object.keys(results), ['add_100K']);
  assert.throws(() => executeWasmCases({ ...api, add: () => ({ shape: [100_000], item: () => 0 }) }, {
    caseIds: ['add_100K'],
  }, { benchmark() { assert.fail('invalid results must not be timed'); } }), /expected 2/);
});

test('actual worker accepts parent-selected arguments and executes a lightweight package', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ndarx-wasm-worker-cli-'));
  try {
    await mkdir(join(root, 'dist'));
    await mkdir(join(root, 'wasm-dist'));
    await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'ndarx', version: '0.1.0-alpha.1', type: 'commonjs' }));
    await writeFile(join(root, 'index.js'), 'module.exports = {};\n');
    await writeFile(join(root, 'dist', 'experimental.js'), 'module.exports = {};\n');
    await writeFile(join(root, 'dist', 'index.js'), `
exports.tier = 'native';
exports.showRuntime = () => ({ package: { name: 'ndarx', version: '0.1.0-alpha.1', buildIdentity: null }, backend: { tier: 'native' } });
exports.ones = (shape) => {
  if (shape.join(',') !== '100000') throw new Error('unselected fixture was allocated');
  return { shape };
};
exports.add = (left) => ({ shape: left.shape, item: () => 2 });
`);
    const options = parseArgs(['--case', 'add_100K', '--target-ms', '2']);
    const args = wasmWorkerArgs('native', root, true, options);
    const parsed = parseWasmWorkerArgs(args.slice(1));
    assert.equal(parsed.packageRoot, root);
    assert.deepEqual(parsed.caseIds, ['add_100K']);
    const result = spawnSync(process.execPath, args, { encoding: 'utf8', windowsHide: true, timeout: 15_000 });
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.deepEqual(report.selection, wasmSelection(options));
    assert.deepEqual(Object.keys(report.results), ['add_100K']);
    assert.equal(report.correctness.status, 'pass');
    assert.ok(report.results.add_100K.iterations > 0);
    assert.ok(report.results.add_100K.meanMs > 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
