import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import recipes from '../examples/recipes/run.cjs';
import { checkBundles } from './check-bundles.mjs';
import { applicationExpectations } from './beta-policy.mjs';
import { copyConsumerExamples, resolveNpmCli, run, runConsumerSuites } from './packed-consumer.mjs';

const root = resolve(import.meta.dirname, '..');
const tier = /^(1|true)$/i.test(process.env.NDARX_FORCE_WASM?.trim() ?? '') ? 'wasm' : 'native';

test('standalone recipe survives relocation and a clean install', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ndarx-app-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const app = join(dir, 'first project');
  const copy = join(dir, 'second project');
  const npm = (cwd, args) => run(process.execPath, [resolveNpmCli(), ...args], { cwd, capture: true });
  const recipe = tier === 'wasm' ? 'clean' : 'rank';
  const args = ['run', 'create:app', '--', app, recipe, ...(tier === 'wasm' ? ['--wasm'] : [])];
  const output = npm(root, args);
  assert.ok(output.includes('ndarx backend: ' + tier));
  assert.ok(output.includes(recipe + ' |'));
  const { packages } = JSON.parse(await readFile(join(app, 'package-lock.json'), 'utf8'));
  const installed = Object.keys(packages['node_modules/ndarx'].optionalDependencies);
  for (const name of installed) {
    const entry = packages['node_modules/' + name] ?? packages['node_modules/ndarx/node_modules/' + name];
    assert.ok(entry?.optional || entry?.resolved?.startsWith('file:vendor/'), name);
  }
  const before = await readFile(join(app, 'main.ts'), 'utf8');
  assert.throws(() => npm(root, args), /exited with 1/);
  assert.equal(await readFile(join(app, 'main.ts'), 'utf8'), before);

  await mkdir(copy);
  for (const file of ['main.ts', 'package.json', 'package-lock.json', 'tsconfig.json', 'vendor']) {
    await cp(join(app, file), join(copy, file), { recursive: true });
  }
  npm(copy, ['ci', '--offline', '--ignore-scripts', '--omit=optional', '--no-audit', '--no-fund']);
  const loaded = run(process.execPath, ['-p', 'JSON.stringify([require.resolve("ndarx"),require("ndarx").tier])'],
    { cwd: copy, capture: true, env: { ...process.env, NODE_PATH: '', NDARX_FORCE_WASM: '' } });
  // A Windows child can preserve the 8.3 spelling of TEMP. Canonicalize
  // the loaded file, but still require it to be inside this relocated copy.
  const [entry, backend] = JSON.parse(loaded);
  assert.equal(await realpath(entry), join(await realpath(copy), 'node_modules', 'ndarx', 'dist', 'index.js'));
  assert.equal(backend, tier);
  assert.ok(npm(copy, ['start']).includes(recipe + ' |'));

  // Compile all recipes as external ESM consumers with the app's own compiler.
  const sources = Object.keys(recipes).map(name => name + '.ts');
  const expected = applicationExpectations();
  assert.equal(sources.length, expected.recipes);
  for (const file of sources) await cp(join(root, 'examples/recipes', file), join(copy, file));
  const env = { ...process.env, NODE_PATH: '', NDARX_FORCE_WASM: '', NDARX_EXPECT_TIER: tier };
  await cp(join(root, 'examples/recipes/api-help.cjs'), join(copy, 'api-help.cjs'));
  run(process.execPath, ['-e', `
    const n = require('ndarx'), assert = require('node:assert/strict');
    assert.equal(n.tier, process.env.NDARX_EXPECT_TIER);
    for (const example of require('./api-help.cjs').examples) {
      assert.ok(example.expression);
      assert.deepEqual(example.run(n), example.expected, example.signature);
    }
  `], { cwd: copy, env });
  t.diagnostic(tier + ' installed API examples passed');
  for (const [file, hints] of [
    ['stable-api', ['expandDims(weights', 'sum(frames', 'std(train', 'argwhere(isnan', 'quantile(samples']],
    ['supported-array', ['ids.booleanMask', "nonFinite: 'null'", 'n.std(x']],
  ]) {
    const types = await readFile(join(copy, 'node_modules/ndarx/dist', file + '.d.ts'), 'utf8');
    for (const hint of hints) assert.ok(types.includes('@example') && types.includes(hint), hint);
  }
  await cp(join(root, 'examples/deployment/handler.ts'), join(copy, 'handler.ts'));
  await cp(join(root, 'examples/preprocessing/normalize.ts'), join(copy, 'normalize.ts'));
  await mkdir(join(copy, 'bundles'));
  checkBundles(join(copy, 'bundles'), tier, env);
  t.diagnostic(tier + ' externalized CommonJS and ESM bundles passed');
  run(process.execPath, ['node_modules/typescript/bin/tsc', '--strict', '--target', 'ES2022',
    '--module', 'NodeNext', '--outDir', 'dist', 'handler.ts', 'normalize.ts', ...sources], { cwd: copy, env });
  const normalized = run(process.execPath, ['dist/normalize.js'], { cwd: copy, env, capture: true });
  assert.ok(normalized.includes('normalize | ' + tier));
  for (const name of Object.keys(recipes)) {
    const result = run(process.execPath, ['dist/' + name + '.js'], { cwd: copy, env, capture: true });
    assert.ok(result.includes(name + ' |'), name);
  }
  t.diagnostic(tier + ' installed recipes: ' + sources.length);
  copyConsumerExamples(root, copy);
  const counts = [];
  runConsumerSuites(copy, env, (log, output) => {
    const passed = Number(output.match(/^# pass (\d+)$/m)?.[1]);
    counts.push(passed);
    t.diagnostic(log + ' # pass ' + passed);
  });
  assert.deepEqual(counts, expected.counts);
  run(process.execPath, ['tests/support/check-observed-regression.mjs', copy], { cwd: root, env });
});
