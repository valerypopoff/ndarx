#!/usr/bin/env node
// Repository-side local handoff helper. This is not a release publisher.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  assertCheckoutMatchesBuildIdentity, assertCleanCompiledJavaScriptBuildIdentity,
  checkoutGitEnvironment, isFullGitSha, readCheckoutGitState, sha256File, snapshotRegularFiles,
} from '../../scripts/artifact-provenance.mjs';
import { WASM_FLAVOR_NAMES } from '../../scripts/wasm-build-identity.mjs';
import { currentPlatformTarget, nativeBinaryName, PLATFORM_LEGAL_FILES } from '../../scripts/package-contract.mjs';
import { generateSupplyChainArtifacts } from '../../scripts/generate-supply-chain.mjs';
import { batchConsumerFiles, csvConsumerFiles, alphaWorkflowSmokeSource, probePackedWasmFlavors } from '../../scripts/alpha-workflow-smoke.mjs';

const ROOT = resolve(import.meta.dirname, '../..');

export function parseLocalConsumerArgs(args) {
  const { values } = parseArgs({ args, options: {
    destination: { type: 'string' }, pack: { type: 'boolean', default: false },
    'root-archive': { type: 'string' }, 'native-archive': { type: 'string' },
    'benchmark-layout': { type: 'boolean', default: false },
    'expected-revision': { type: 'string' },
    online: { type: 'boolean', default: false },
  } });
  assert.ok(values.destination, '--destination must name a new directory');
  assert.ok(values.pack !== Boolean(values['root-archive']),
    'choose --pack or --root-archive, not both');
  assert.ok(!values.pack || !values['native-archive'], '--pack chooses the current platform archive');
  assert.ok(!values['benchmark-layout'] || values.pack || values['native-archive'],
    'benchmark layout requires a native archive');
  if (values['expected-revision'] !== undefined) {
    assert.ok(isFullGitSha(values['expected-revision']), '--expected-revision requires a full lowercase Git SHA');
  }
  return values;
}

// Check the actual loaded modules, including the platform sibling or the
// colocated benchmark copy. A matching tier alone cannot identify those bytes.
export function snapshotLoadedRuntime(consumer, loaded, runtime, native) {
  const root = join(consumer, 'node_modules/ndarx');
  assert.ok(loaded.includes(join(root, 'dist/index.js')), 'unexpected ndarx entry');
  if (native) {
    assert.deepEqual(loaded.filter(path => path.endsWith('.node')), [native.benchmarkPath ?? native.path],
      'unexpected native binding');
  } else {
    const glue = loaded.filter(path => path.endsWith('.js') && dirname(path) === join(root, 'wasm-dist'));
    const flavor = runtime.backend.wasmFlavor;
    assert.ok(['scalar', 'simd', 'relaxed-simd'].includes(flavor));
    const stem = join(root, 'wasm-dist', flavor === 'scalar' ? 'ndarx_wasm' : 'ndarx_wasm_' + flavor.replace('-', '_'));
    assert.deepEqual(glue, [stem + '.js'], 'unexpected Wasm glue');
    loaded = [...loaded, stem + '_bg.wasm'];
  }
  const paths = loaded.map(path => relative(consumer, path).replaceAll('\\', '/')).sort();
  return Object.fromEntries(snapshotRegularFiles(consumer, paths));
}

export async function prepareLocalConsumer(options) {
  const destination = resolve(options.destination);
  assert.equal(existsSync(destination), false, 'destination already exists; preserve it and choose a new path');
  const npmCli = [process.env.npm_execpath, join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')]
    .find(path => path && existsSync(path));
  assert.ok(npmCli, 'select a Node installation with npm-cli.js or set npm_execpath');
  const environment = { ...checkoutGitEnvironment(), npm_config_cache: join(ROOT, 'target/npm-cache') };
  delete environment.NODE_OPTIONS;
  delete environment.NODE_PATH;
  delete environment.NDARX_FORCE_WASM;
  const run = (executable, args, cwd = ROOT, env = environment) => {
    const result = spawnSync(executable, args, { cwd, env, encoding: 'utf8',
      windowsHide: true, timeout: 300_000, maxBuffer: 16 * 1024 ** 2 });
    assert.equal(result.error, undefined, result.error?.message);
    assert.equal(result.status, 0, `${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
    return result.stdout;
  };
  const npm = (args, cwd) => run(process.execPath, [npmCli, ...args], cwd);
  const target = currentPlatformTarget();
  const binary = nativeBinaryName(target);
  const expected = options['expected-revision'];
  const checkout = readCheckoutGitState(ROOT);
  if (expected !== undefined) {
    assert.ok(isFullGitSha(expected), 'invalid expected revision');
    assertCheckoutMatchesBuildIdentity(ROOT, expected);
    if (options.pack) assert.equal(assertCleanCompiledJavaScriptBuildIdentity(ROOT).sourceRevision, expected);
  }
  const snapshotSource = () => {
    const paths = run('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'])
      .split('\0').filter(Boolean);
    return Object.fromEntries(snapshotRegularFiles(ROOT, [...new Set(paths)].sort()));
  };
  const sourceFiles = snapshotSource();
  mkdirSync(dirname(destination), { recursive: true });
  mkdirSync(destination);
  let rootArchive = options['root-archive'] && resolve(options['root-archive']);
  let nativeArchive = options['native-archive'] && resolve(options['native-archive']);
  if (options.pack) {
    const archives = join(destination, 'archives');
    const platform = join(destination, 'platform');
    mkdirSync(archives); mkdirSync(platform);
    copyFileSync(join(ROOT, 'npm', target, 'package.json'), join(platform, 'package.json'));
    copyFileSync(join(ROOT, binary), join(platform, binary));
    copyFileSync(join(ROOT, 'LICENSE'), join(platform, 'LICENSE'));
    const legal = await generateSupplyChainArtifacts({ root: ROOT });
    for (const name of PLATFORM_LEGAL_FILES) copyFileSync(join(legal.outputDirectory, name), join(platform, name));
    const pack = cwd => join(archives, JSON.parse(npm(['pack', '--json', '--ignore-scripts', '--pack-destination', archives], cwd))[0].filename);
    nativeArchive = pack(platform);
    rootArchive = pack(ROOT);
  }
  const archives = [rootArchive, nativeArchive].filter(Boolean).map(path => ({ path, sha256: sha256File(path) }));
  const consumer = join(destination, 'consumer');
  mkdirSync(consumer);
  const consumerFiles = [];
  for (const name of csvConsumerFiles) {
    copyFileSync(join(ROOT, 'examples/preview-consumer', name), join(consumer, name));
    consumerFiles.push({ name, sha256: sha256File(join(consumer, name)) });
  }
  mkdirSync(join(consumer, 'batch-preprocessing'));
  for (const name of batchConsumerFiles) {
    const relative = `batch-preprocessing/${name}`;
    copyFileSync(join(ROOT, 'examples', relative), join(consumer, relative));
    consumerFiles.push({ name: relative, sha256: sha256File(join(consumer, relative)) });
  }
  writeFileSync(join(consumer, 'package.json'), JSON.stringify({ private: true, type: 'module' }), { flag: 'wx' });
  npm(['install', ...options.online ? [] : ['--offline'], '--ignore-scripts', '--omit=optional', '--no-audit', '--no-fund', ...archives.map(item => item.path)], consumer);
  const packageRoot = join(consumer, 'node_modules/ndarx');
  const metadata = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
  let native;
  if (nativeArchive) {
    const path = join(consumer, 'node_modules', `${metadata.name}-${target}`, binary);
    native = { path, sha256: sha256File(path) };
    if (options['benchmark-layout']) {
      const colocated = join(packageRoot, binary);
      copyFileSync(path, colocated);
      assert.equal(sha256File(colocated), native.sha256);
      native.benchmarkPath = colocated;
    }
  }
  const { runtime, loaded } = JSON.parse(run(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { createRequire } from 'node:module';
    import * as np from 'ndarx';
    const require = createRequire(import.meta.url);
    const runtime = np.showRuntime();
    assert.deepEqual(require('ndarx').showRuntime(), runtime);
    assert.equal(np.wasmTierFlavor, runtime.backend.wasmFlavor);
    console.log(JSON.stringify({ runtime, loaded: Object.keys(require.cache) }));
  `], consumer));
  assert.equal(runtime.backend.tier, nativeArchive ? 'native' : 'wasm');
  assert.equal(runtime.platform.target, target);
  if (expected !== undefined) {
    assert.equal(runtime.package.buildIdentity, expected, 'installed binding revision mismatch');
    assert.equal(assertCleanCompiledJavaScriptBuildIdentity(packageRoot).sourceRevision, expected,
      'installed JavaScript revision mismatch');
  }
  const runtimeFiles = snapshotLoadedRuntime(consumer, loaded, runtime, native);
  writeFileSync(join(destination, 'workflow-smoke.log'), run(process.execPath,
    ['-e', alphaWorkflowSmokeSource({ expectedTier: nativeArchive ? 'native' : 'wasm', expectedWasmFlavor: runtime.backend.wasmFlavor, expectedBuildIdentity: expected ?? null })], consumer), { flag: 'wx' });
  const forced = { ...environment, NDARX_FORCE_WASM: '1' };
  const suite = (log, test, env = environment) => {
    const output = run(process.execPath, ['--test', '--test-reporter=tap', test], consumer, env);
    writeFileSync(join(destination, log), output, { flag: 'wx' });
    assert.match(output, /^# pass [1-9]\d*$/m);
    assert.match(output, /^# skipped 0$/m, 'installed tests must run without skips');
  };
  suite('example-tests.log', 'analyze.test.mjs');
  suite('batch-tests.log', 'batch-preprocessing/client.test.mjs');
  const wasmFiles = expected === undefined ? null : Object.fromEntries(snapshotRegularFiles(packageRoot,
    WASM_FLAVOR_NAMES.flatMap(stem => ['.js', '_bg.wasm'].map(suffix => 'wasm-dist/' + stem + suffix))));
  if (expected !== undefined && nativeArchive && !options['benchmark-layout']) {
    const source = alphaWorkflowSmokeSource({ expectedTier: 'wasm', expectedBuildIdentity: expected });
    const output = run(process.execPath, ['-e', source + '\nconsole.log(np.wasmTierFlavor);'], consumer, forced);
    writeFileSync(join(destination, 'forced-wasm.log'), output, { flag: 'wx' });
    suite('forced-example-tests.log', 'analyze.test.mjs', forced);
    suite('forced-batch-tests.log', 'batch-preprocessing/client.test.mjs', forced);
  }
  let flavorChecks = [];
  if (expected !== undefined && !nativeArchive) {
    const probe = join(destination, 'flavor-probe');
    cpSync(join(consumer, 'node_modules'), join(probe, 'node_modules'), { recursive: true });
    const probeRoot = join(probe, 'node_modules/ndarx');
    assert.deepEqual(Object.fromEntries(snapshotRegularFiles(probeRoot, Object.keys(wasmFiles))), wasmFiles);
    flavorChecks = await probePackedWasmFlavors(probeRoot, flavor => {
      const source = alphaWorkflowSmokeSource({ expectedTier: 'wasm', expectedWasmFlavor: flavor,
        expectedBuildIdentity: expected });
      const output = run(process.execPath, ['-e', source + '\nconsole.log(np.wasmTierFlavor);'], probe, forced);
      writeFileSync(join(probe, flavor + '.log'), output, { flag: 'wx' });
    }, { requireAll: true });
  }
  run(process.execPath, [join(ROOT, 'node_modules/typescript/bin/tsc'), '--strict', '--noEmit', '--target', 'ES2022', '--module', 'NodeNext', '--moduleResolution', 'NodeNext', 'typecheck.mts'], consumer);
  if (expected !== undefined) {
    assert.deepEqual(Object.fromEntries(snapshotRegularFiles(packageRoot, Object.keys(wasmFiles))), wasmFiles);
    assertCheckoutMatchesBuildIdentity(ROOT, expected);
    assert.equal(assertCleanCompiledJavaScriptBuildIdentity(packageRoot).sourceRevision, expected);
  }
  assert.deepEqual(snapshotLoadedRuntime(consumer, loaded, runtime, native), runtimeFiles, 'installed runtime changed');
  assert.deepEqual(snapshotSource(), sourceFiles,
    'production source changed while preparing the local consumer');
  for (const item of archives) assert.equal(sha256File(item.path), item.sha256, 'archive changed during install');
  for (const item of consumerFiles) assert.equal(sha256File(join(consumer, item.name)), item.sha256,
    'consumer source changed during validation');
  if (options.pack) {
    const folder = join(destination, 'archives');
    const files = Object.fromEntries(archives.map(item => [basename(item.path), item.sha256]));
    for (const { name, sha256 } of consumerFiles) {
      const path = join(folder, 'examples', name);
      mkdirSync(dirname(path), { recursive: true });
      copyFileSync(join(consumer, name), path);
      assert.equal(sha256File(path), sha256);
      files['examples/' + name] = sha256;
    }
    const manifest = { verifiedRevision: expected ?? null, target, files };
    writeFileSync(join(folder, 'local-preview.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  }
  const receipt = { evidenceClass: 'local engineering consumer; not A3/A4 or publication',
    preparedAt: new Date().toISOString(), checkout, sourceFiles, verifiedRevision: expected ?? null, runtimeFiles, wasmFiles, flavorChecks,
    sourceApplicability: expected ? 'verified checkout, installed JavaScript and loaded binding revisions; build inputs recorded separately'
      : options.pack ? 'current checkout bytes; build commands recorded separately' : 'archives only; source applicability not inferred',
    node: { executable: process.execPath, version: process.version }, consumer, consumerFiles, packageRoot, archives, native,
    layout: options['benchmark-layout'] ? 'adapted-colocated-native-diagnostic' : 'normal-npm-install', runtime,
    checks: ['CJS/ESM root import', 'installed Float64/Float32 numerical workflow and owned interop smoke', 'installed Float64/Float32 CSV worker tests', 'installed Float64/Float32 persistent batch tests', 'strict installed public declarations'] };
  writeFileSync(join(destination, 'local-consumer.json'), `${JSON.stringify(receipt, null, 2)}\n`, { flag: 'wx' });
  return receipt;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepareLocalConsumer(parseLocalConsumerArgs(process.argv.slice(2)))
    .then(receipt => console.log(JSON.stringify({
      receipt: join(dirname(receipt.consumer), 'local-consumer.json'),
      consumer: receipt.consumer, node: receipt.node, layout: receipt.layout,
      backend: receipt.runtime.backend, archives: receipt.archives, checks: receipt.checks,
    }, null, 2)))
    .catch(error => { console.error(error); process.exitCode = 1; });
}
