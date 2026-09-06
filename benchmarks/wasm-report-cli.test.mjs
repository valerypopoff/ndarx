import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { lstat, mkdtemp, mkdir, open, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { commitWasmReport, parseArgs, wasmWorkerArgs } from './wasm-report.mjs';
import { createWasmFlavorPackage, MAX_WASM_BINARY_ARTIFACT_BYTES, WASM_FLAVOR_BASE_NAMES, wasmFlavorFiles } from './wasm-flavor-package.mjs';
import { beginComparisonOutputAttempt, failComparisonOutputAttempt } from './comparison-output.mjs';
import { collectCompiledJavaScriptArtifacts, javascriptClosureMetadata } from '../scripts/artifact-provenance.mjs';
import { currentPlatformTarget, nativeBinaryName, platformPackageName } from '../scripts/package-contract.mjs';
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
    const result = spawnSync(process.execPath, [join(HERE, entry), '--list-cases', '--wasm-flavor', 'scalar', '--package-root', 'missing-package'], {
      encoding: 'utf8', windowsHide: true, timeout: 15_000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), WASM_BENCHMARK_CASES);
  }
  for (const entry of ['wasm-report.mjs', 'wasm-report-worker.mjs']) {
    const result = spawnSync(process.execPath, [join(HERE, entry), '--help', '--wasm-flavor', 'simd', '--package-root', 'missing-package'], {
      encoding: 'utf8', windowsHide: true, timeout: 15_000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /--wasm-flavor/);
  }
});

test('JSON-only help and preflight do not resolve a runtime or touch the requested destination', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-json-only-preflight-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const json = join(root, 'missing-parent', 'report.json');
  for (const flag of ['--help', '--list-cases']) {
    const result = spawnSync(process.execPath, [join(HERE, 'wasm-report.mjs'), '--json-only', '--json', json,
      '--wasm-flavor', 'scalar', '--package-root', 'missing-package', flag],
    { encoding: 'utf8', windowsHide: true, timeout: 15_000 });
    assert.equal(result.status, 0, result.stderr);
    if (flag === '--help') assert.match(result.stdout, /--json-only/);
    else assert.deepEqual(JSON.parse(result.stdout), WASM_BENCHMARK_CASES);
  }
  const markdown = join(root, 'preserve.md');
  await writeFile(markdown, 'preserve existing Markdown');
  const result = spawnSync(process.execPath, [join(HERE, 'wasm-report.mjs'), '--json-only', '--json', json,
    '--out', markdown, '--package-root', 'missing-package'], { encoding: 'utf8', windowsHide: true, timeout: 15_000 });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /forbids --out/);
  assert.doesNotMatch(result.stderr, /package root does not exist/);
  assert.equal(await readFile(markdown, 'utf8'), 'preserve existing Markdown');
  assert.deepEqual(await readdir(root), ['preserve.md']);
});

test('JSON-only preserves occupied reports and markers before runtime resolution', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-json-only-occupied-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [index, kind] of ['report', 'report-directory', 'marker', 'marker-directory', 'dangling-link'].entries()) {
    const json = join(root, `${index}.json`);
    const occupied = kind.startsWith('marker') ? `${json}.in-progress.json` : json;
    if (kind.endsWith('directory')) await mkdir(occupied);
    else if (kind === 'dangling-link') await symlink(join(root, 'missing-directory'), occupied, 'junction');
    else await writeFile(occupied, 'preserve occupied evidence');
    const before = (await readdir(root)).sort();
    const result = spawnSync(process.execPath, [join(HERE, 'wasm-report.mjs'), '--json-only', '--json', json,
      '--package-root', 'missing-package'], { encoding: 'utf8', windowsHide: true, timeout: 15_000 });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /output or attempt marker already exists/);
    assert.doesNotMatch(result.stderr, /package root does not exist/);
    assert.deepEqual((await readdir(root)).sort(), before);
    if (kind.endsWith('directory')) assert.equal((await lstat(occupied)).isDirectory(), true);
    else if (kind === 'dangling-link') assert.equal((await lstat(occupied)).isSymbolicLink(), true);
    else assert.equal(await readFile(occupied, 'utf8'), 'preserve occupied evidence');
  }
});

test('JSON-only rejects symlinked output ancestry and non-directory parents without following them', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-json-only-physical-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const physical = join(root, 'physical');
  const alias = join(root, 'alias');
  await mkdir(physical);
  await symlink(physical, alias, 'junction');
  const file = join(root, 'file');
  await writeFile(file, 'not a directory');
  for (const parent of [alias, file]) {
    const result = spawnSync(process.execPath, [join(HERE, 'wasm-report.mjs'), '--json-only', '--json', join(parent, 'report.json'),
      '--package-root', 'missing-package'], { encoding: 'utf8', windowsHide: true, timeout: 15_000 });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /directory must be physical/);
  }
  assert.deepEqual(await readdir(physical), []);
  assert.equal(await readFile(file, 'utf8'), 'not a directory');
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
  assert.equal(Object.hasOwn(wasmSelection(), 'wasmFlavor'), false, 'auto selection preserves the alpha report contract');
  const explicitFlavor = parseArgs(['--wasm-flavor', 'scalar']);
  assert.equal(wasmSelection(explicitFlavor).wasmFlavor, 'scalar');
  assert.match(explicitFlavor.jsonPath, /wasm-slowdown\.diagnostic\.json$/);
  assert.throws(() => parseArgs(['--wasm-flavor', 'scalar', '--json', join(HERE, 'reports', 'wasm-slowdown.json')]), /separate/);
  assert.throws(() => parseArgs(['--case', 'add_100K', '--json', 'benchmarks/reports/wasm-slowdown.json']), /separate/);
  assert.throws(() => parseArgs(['--case', 'add_100K', '--json', join(HERE, 'reports', 'wasm-slowdown.json')]), /separate/);
  assert.throws(() => parseArgs(['--case', 'add_100K', '--out', 'benchmarks/reports/wasm-slowdown.diagnostic.json']), /different paths/);
});

test('rejects unknown cases and invalid timing before worker runtime resolution', () => {
  for (const value of ['0', '1', '2.5', 'Infinity', '9007199254740992']) {
    assert.throws(() => parseArgs(['--samples', value]), /even safe integer/);
  }
  for (const value of ['0', '01', '1e2', 'Infinity', '9007199254740992']) {
    assert.throws(() => parseArgs(['--threads', value]), /positive safe integer/);
  }
  for (const args of [
    ['--case', 'unknown'], ['--case'], ['--target-ms'],
    ['--wasm-flavor'], ['--wasm-flavor', 'auto'], ['--wasm-flavor', 'missing'],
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

async function createFlavorFixture(root, { runtimeFlavor, moduleIdentity = null, runtimeIdentity = moduleIdentity } = {}) {
  await mkdir(join(root, 'dist'));
  await mkdir(join(root, 'wasm-dist'));
  await writeFile(join(root, 'wasm-dist', 'package.json'), '{"type":"commonjs"}\n');
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'ndarx', version: '0.1.0-alpha.1', type: 'commonjs' }));
  await writeFile(join(root, 'index.js'), 'module.exports = {};\n');
  await writeFile(join(root, 'dist', 'experimental.js'), 'module.exports = {};\n');
  await writeFile(join(root, 'dist', 'lazy.js'), 'exports.loadedByOperation = true;\n');
  const target = currentPlatformTarget();
  const nativeName = nativeBinaryName(target);
  await writeFile(join(root, nativeName), 'SYNTHETIC non-executable native artifact; fixture only\n');
  await writeFile(join(root, 'dist', 'loader-strategy.js'), `
const { join } = require('node:path');
const names = ${JSON.stringify(WASM_FLAVOR_BASE_NAMES)};
exports.wasmLoadCandidates = (root) => ['relaxed-simd', 'simd', 'scalar'].map((flavor) => ({
  flavor, modulePath: join(root, 'wasm-dist', names[flavor] + '.js'), binaryPath: join(root, 'wasm-dist', names[flavor] + '_bg.wasm')
}));
`);
  await writeFile(join(root, 'dist', 'index.js'), `
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const candidates = require('./loader-strategy.js').wasmLoadCandidates(join(__dirname, '..'));
const tier = process.env.NDARX_FORCE_WASM === '1' ? 'wasm' : 'native';
const selected = candidates.find((entry) => existsSync(entry.modulePath));
if (tier === 'wasm') require(selected.modulePath);
else {
  // No native code is loaded: record the real fixture file used by this facade.
  const path = join(__dirname, '..', ${JSON.stringify(nativeName)});
  require.cache[path] = { id: path, filename: path, loaded: true, exports: { syntheticNonExecutableArtifact: true } };
}
const flavor = ${JSON.stringify(runtimeFlavor ?? null)} || selected.flavor;
exports.tier = tier;
exports.wasmTierFlavor = tier === 'wasm' ? flavor : null;
exports.showRuntime = () => ({
  package: { name: 'ndarx', version: '0.1.0-alpha.1', buildIdentity: ${JSON.stringify(runtimeIdentity)} },
  backend: { tier, wasmFlavor: tier === 'wasm' ? flavor : null, nativeFallbackReason: tier === 'wasm' ? 'forced-wasm' : null },
  platform: { target: ${JSON.stringify(target)}, package: tier === 'native' ? ${JSON.stringify(platformPackageName('ndarx', target))} : null,
    os: process.platform, arch: process.arch },
  runtime: { engine: 'node', node: process.version, v8: process.versions.v8, napi: process.versions.napi, modules: process.versions.modules },
});
exports.ones = (shape) => {
  if (process.env.NDARX_FIXTURE_REJECT_TIMING === '1') throw new Error('fixture reached timing setup');
  require('./lazy.js');
  if (shape.join(',') !== '100000') throw new Error('unselected fixture was allocated');
  return { shape };
};
exports.add = (left) => ({ shape: left.shape, item: () => 2 });
`);
  for (const base of Object.values(WASM_FLAVOR_BASE_NAMES)) {
    await writeFile(join(root, 'wasm-dist', `${base}.js`), `exports.__ndarxBuildIdentity = () => ${JSON.stringify(moduleIdentity)};\n`);
    await writeFile(join(root, 'wasm-dist', `${base}_bg.wasm`), `synthetic ${base} Wasm bytes\n`);
  }
}

test('explicit flavor isolation copies only selected unchanged bytes and rejects absent or changed artifacts', async () => {
  const source = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-flavor-isolation-test-')));
  try {
    await createFlavorFixture(source);
    const originalFiles = await readdir(join(source, 'wasm-dist'));
    for (const flavor of Object.keys(WASM_FLAVOR_BASE_NAMES)) {
      const isolated = await createWasmFlavorPackage(source, flavor);
      try {
        assert.notEqual(isolated.packageRoot, source);
        assert.deepEqual((await readdir(join(isolated.packageRoot, 'wasm-dist'))).sort(), [
          ...wasmFlavorFiles(flavor).map((path) => path.split('/').at(-1)), 'package.json',
        ].sort());
        await isolated.assertUnchanged();
        const artifacts = isolated.metadata.copiedArtifacts.filter((entry) => wasmFlavorFiles(flavor).includes(entry.relativePath))
          .map((entry) => ({ ...entry, path: join(isolated.packageRoot, entry.relativePath) }));
        isolated.assertSelectedArtifacts(artifacts);
        assert.throws(() => isolated.assertSelectedArtifacts(artifacts.map((entry) => ({ ...entry, sha256: '0'.repeat(64) }))), /does not match/);
        await writeFile(join(isolated.packageRoot, wasmFlavorFiles(flavor)[1]), 'changed copy');
        await assert.rejects(isolated.assertUnchanged(), /changed during/);
      } finally { isolated.dispose(); }
      assert.equal(existsSync(isolated.packageRoot), false);
    }
    assert.deepEqual(await readdir(join(source, 'wasm-dist')), originalFiles);
    await rm(join(source, wasmFlavorFiles('scalar')[1]));
    await assert.rejects(createWasmFlavorPackage(source, 'scalar'), /ENOENT|package artifact must resolve/);
  } finally { await rm(source, { recursive: true, force: true }); }
});

test('flavor isolation preserves empty auxiliary files and rejects unexpected copied inventory', async () => {
  const source = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-flavor-copy-bounds-')));
  let isolated;
  try {
    await createFlavorFixture(source);
    await writeFile(join(source, 'dist', 'empty.d.ts'), '');
    await mkdir(join(source, 'dist', 'empty-directory'));
    isolated = await createWasmFlavorPackage(source, 'scalar');
    assert.equal((await readFile(join(isolated.packageRoot, 'dist', 'empty.d.ts'))).length, 0);
    assert.equal(existsSync(join(isolated.packageRoot, 'dist', 'empty-directory')), false);
    assert.equal((await lstat(join(source, 'dist', 'empty-directory'))).isDirectory(), true);
    await isolated.assertUnchanged();
    await mkdir(join(isolated.packageRoot, 'unexpected-empty-directory'));
    await assert.rejects(isolated.assertUnchanged(), /inventory changed/);
    await rm(join(isolated.packageRoot, 'unexpected-empty-directory'), { recursive: true });
    await writeFile(join(source, 'dist', 'empty.d.ts'), 'changed original');
    await assert.rejects(isolated.assertUnchanged(), /changed during/);
  } finally { isolated?.dispose(); await rm(source, { recursive: true, force: true }); }
});

test('flavor isolation rejects oversized sparse source files and source aliases', async () => {
  const source = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-flavor-source-bounds-')));
  try {
    await createFlavorFixture(source);
    const alias = join(source, 'alias');
    await symlink(source, alias, process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(createWasmFlavorPackage(alias, 'scalar'), /real directory|physical|symlink|junction/);
    const path = join(source, wasmFlavorFiles('scalar')[1]);
    const handle = await open(path, 'w');
    try { await handle.truncate(MAX_WASM_BINARY_ARTIFACT_BYTES + 1); } finally { await handle.close(); }
    await assert.rejects(createWasmFlavorPackage(source, 'scalar'), /byte size is out of bounds/);
  } finally { await rm(source, { recursive: true, force: true }); }
});

for (const replacement of ['temporary-directory', 'package-directory']) {
  test(`flavor cleanup preserves a replaced ${replacement}`, async () => {
    const source = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-flavor-owner-')));
    let temporaryRoot;
    let backup;
    try {
      await createFlavorFixture(source);
      const isolated = await createWasmFlavorPackage(source, 'scalar');
      temporaryRoot = dirname(isolated.packageRoot);
      assert.equal(await realpath(temporaryRoot), temporaryRoot);
      const replaced = replacement === 'temporary-directory' ? temporaryRoot : isolated.packageRoot;
      backup = `${replaced}.original`;
      await rename(replaced, backup);
      await mkdir(replaced);
      await writeFile(join(replaced, 'preserve.txt'), 'replacement is not owned');
      assert.throws(() => isolated.dispose(), /identity changed.*replacement must remain untouched/);
      assert.equal(await readFile(join(replaced, 'preserve.txt'), 'utf8'), 'replacement is not owned');
      assert.equal(existsSync(backup), true);
    } finally {
      // Both replacement and original directories contain only this test's fixtures.
      if (temporaryRoot) await rm(temporaryRoot, { recursive: true, force: true });
      if (backup) await rm(backup, { recursive: true, force: true });
      await rm(source, { recursive: true, force: true });
    }
  });
}

test('explicit flavor workers reject fallback or mismatched module identity before timing', async () => {
  for (const variant of [
    { runtimeFlavor: 'simd', expected: /requested Wasm flavor scalar/ },
    { moduleIdentity: 'a'.repeat(40), runtimeIdentity: null, expected: /module and runtime build identities disagree/ },
  ]) {
    const source = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-flavor-identity-test-')));
    let isolated;
    try {
      await createFlavorFixture(source, variant);
      isolated = await createWasmFlavorPackage(source, 'scalar');
      const options = parseArgs(['--wasm-flavor', 'scalar', '--case', 'add_100K', '--target-ms', '1']);
      const result = spawnSync(process.execPath, wasmWorkerArgs('wasm', isolated.packageRoot, true, options), {
        env: { ...process.env, NDARX_FIXTURE_REJECT_TIMING: '1' }, encoding: 'utf8', windowsHide: true, timeout: 15_000,
      });
      assert.equal(result.status, 2);
      assert.match(result.stderr, variant.expected);
      assert.doesNotMatch(result.stderr, /fixture reached timing setup/);
    } finally { isolated?.dispose(); await rm(source, { recursive: true, force: true }); }
  }
});

test('actual parent reports each explicit flavor as diagnostic and removes its disposable package', async () => {
  const source = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-flavor-report-test-')));
  try {
    await createFlavorFixture(source);
    const originalFiles = await readdir(join(source, 'wasm-dist'));
    const originalBytes = await Promise.all(originalFiles.map((file) => readFile(join(source, 'wasm-dist', file), 'utf8')));
    const expectedClosure = javascriptClosureMetadata(join(source, 'dist'),
      collectCompiledJavaScriptArtifacts(join(source, 'dist'), { entries: ['index.js'] }));
    for (const flavor of Object.keys(WASM_FLAVOR_BASE_NAMES)) {
      const json = join(source, `${flavor}.json`);
      const result = spawnSync(process.execPath, [join(HERE, 'wasm-report.mjs'),
        '--package-root', source, '--wasm-flavor', flavor,
        '--case', 'add_100K', '--target-ms', '1', '--samples', '2',
        '--json', json, '--out', join(source, `${flavor}.md`),
      ], { encoding: 'utf8', windowsHide: true, timeout: 30_000 });
      assert.equal(result.status, 0, result.stderr);
      const report = JSON.parse(await readFile(json, 'utf8'));
      assert.equal(report.selection.wasmFlavor, flavor);
      assert.equal(report.runtime.wasm.backend.wasmFlavor, flavor);
      assert.equal(report.claimEligibility.eligible, false);
      assert.ok(report.claimEligibility.reasons.includes('explicit-wasm-flavor-selection'));
      assert.equal(report.artifactProvenance.flavorIsolation.sourcePackageRoot, source);
      assert.equal(existsSync(report.artifactProvenance.flavorIsolation.packageRoot), false);
      for (const sample of report.samples) {
        assert.equal(sample.wasm.selection.wasmFlavor, flavor);
        assert.deepEqual(sample.wasm.artifactProvenance.loadedWasmArtifacts.map(({ relativePath }) => relativePath), wasmFlavorFiles(flavor));
        for (const tier of ['native', 'wasm']) {
          const provenance = sample[tier].artifactProvenance;
          assert.equal(provenance.loadedNativeArtifacts.length, tier === 'native' ? 1 : 0);
          assert.equal(provenance.nativeArtifact === null, tier === 'wasm');
          assert.ok(provenance.loadedJavaScriptArtifacts.some(({ relativePath }) => relativePath === 'lazy.js'));
          assert.deepEqual(sample[tier].artifactProvenance.loadedJavaScriptClosure, expectedClosure,
            'provenance must include modules lazily loaded by benchmark operations');
        }
      }
      if (flavor === 'scalar') {
        const blockedMarkdown = join(source, 'cleanup-failed.md');
        const blockedJson = join(source, 'cleanup-failed.json');
        const markdownAttempt = beginComparisonOutputAttempt(blockedMarkdown);
        const jsonAttempt = beginComparisonOutputAttempt(blockedJson);
        assert.throws(() => commitWasmReport(report, markdownAttempt, jsonAttempt, {
          dispose() { throw new Error('synthetic cleanup failure'); },
        }), /synthetic cleanup failure/);
        assert.equal(existsSync(blockedMarkdown), false);
        assert.equal(existsSync(blockedJson), false);
        assert.equal(existsSync(`${blockedJson}.in-progress.json`), true);

        const partialMarkdown = join(source, 'partial-publication.md');
        const partialJson = join(source, 'partial-publication.json');
        const partialMarkdownAttempt = beginComparisonOutputAttempt(partialMarkdown);
        const partialJsonAttempt = beginComparisonOutputAttempt(partialJson);
        // A directory at the JSON destination forces an actual atomic-rename
        // failure after the Markdown write has already succeeded.
        await mkdir(partialJson);
        assert.throws(() => commitWasmReport(report, partialMarkdownAttempt, partialJsonAttempt));
        assert.equal(partialMarkdownAttempt.finished, false);
        assert.equal(partialJsonAttempt.finished, false);
        assert.equal(existsSync(partialMarkdown), true);
        for (const attempt of [partialMarkdownAttempt, partialJsonAttempt]) {
          failComparisonOutputAttempt(attempt, { error: 'synthetic paired publication failure' });
          assert.equal(existsSync(attempt.outputPath), false);
          const marker = JSON.parse(await readFile(attempt.markerPath, 'utf8'));
          assert.equal(marker.state, 'failed');
          assert.equal(existsSync(marker.archivedOutput), true);
        }
      }
    }
    assert.deepEqual(await readdir(join(source, 'wasm-dist')), originalFiles);
    assert.deepEqual(await Promise.all(originalFiles.map((file) => readFile(join(source, 'wasm-dist', file), 'utf8'))), originalBytes);
  } finally { await rm(source, { recursive: true, force: true }); }
});

test('actual JSON-only parent publishes each explicit flavor without any Markdown output and preserves failures', async (t) => {
  const source = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-json-only-flavor-')));
  t.after(() => rm(source, { recursive: true, force: true }));
  await createFlavorFixture(source);
  const originalEntries = (await readdir(source)).sort();
  for (const flavor of Object.keys(WASM_FLAVOR_BASE_NAMES)) {
    const json = join(source, 'reports', `${flavor}.json`);
    const args = [join(HERE, 'wasm-report.mjs'), '--package-root', source, '--wasm-flavor', flavor,
      '--case', 'add_100K', '--target-ms', '1', '--samples', '2', '--json-only', '--json', json];
    const result = spawnSync(process.execPath, args, { encoding: 'utf8', windowsHide: true, timeout: 30_000 });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Raw JSON written/);
    assert.doesNotMatch(result.stdout, /Wasm slowdown report written/);
    const report = JSON.parse(await readFile(json, 'utf8'));
    assert.equal(report.selection.wasmFlavor, flavor);
    assert.equal(report.claimEligibility.eligible, false);
    assert.equal(existsSync(report.artifactProvenance.flavorIsolation.packageRoot), false);
    assert.equal(existsSync(`${json}.in-progress.json`), false);
    const failedJson = join(source, 'reports', `${flavor}-failed.json`);
    const failed = spawnSync(process.execPath, [...args.slice(0, -1), failedJson], {
      env: { ...process.env, NDARX_FIXTURE_REJECT_TIMING: '1' }, encoding: 'utf8', windowsHide: true, timeout: 30_000,
    });
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /fixture reached timing setup/);
    assert.equal(existsSync(failedJson), false);
    assert.equal(JSON.parse(await readFile(`${failedJson}.in-progress.json`, 'utf8')).state, 'failed');
  }
  assert.deepEqual((await readdir(source)).sort(), [...originalEntries, 'reports'].sort());
  assert.deepEqual((await readdir(join(source, 'reports'))).sort(), Object.keys(WASM_FLAVOR_BASE_NAMES)
    .flatMap((flavor) => [`${flavor}.json`, `${flavor}-failed.json.in-progress.json`]).sort());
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
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-wasm-worker-cli-')));
  try {
    await createFlavorFixture(root);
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
