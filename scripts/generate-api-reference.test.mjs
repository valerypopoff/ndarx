import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import recipes from '../examples/recipes/run.cjs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

import { runBoundedCommand } from './run-bounded-command.mjs';

const repositoryRoot = resolve(import.meta.dirname, '..');

test('recipe links and API names match the runnable TypeScript sources', async () => {
  const dir = join(repositoryRoot, 'examples/recipes');
  const files = (await readdir(dir)).filter(name => name.endsWith('.ts'));
  assert.deepEqual(files.sort(), Object.keys(recipes).map(name => name + '.ts').sort());
  const readme = await readFile(join(repositoryRoot, 'README.md'), 'utf8');
  const reference = await readFile(join(repositoryRoot, 'docs/api-reference.md'), 'utf8');
  assert.ok(readme.includes('https://github.com/valerypopoff/ndarx/blob/690956664f38c9fe81a90d8aee1d7a212d612041/docs/getting-started.md#install-the-beta'));
  for (const [name, { api, builds, kitUrl }] of Object.entries(recipes)) {
    const pinned = 'https://github.com/valerypopoff/ndarx/blob/690956664f38c9fe81a90d8aee1d7a212d612041/';
    const expected = ['camera', 'embeddings'].includes(name) ? null : pinned + `examples/recipes/${name}.ts`;
    assert.equal(kitUrl, expected);
    const candidate = 'https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/';
    assert.ok(readme.includes(`(${candidate}examples/recipes/${name}.ts)`), name);
    const row = reference.split('\n').find(line => line.includes(`(../examples/recipes/${name}.ts)`));
    assert.ok(row.includes(builds) && row.includes(expected ?? '| None |'), name);
    const source = await readFile(join(dir, name + '.ts'), 'utf8');
    for (const method of api) assert.match(source, new RegExp(`\\b${method}\\s*\\(`), name);
  }
});

test('a checkout without build products can find recipes and explain setup', async t => {
  const root = await createFixture(t);
  const run = (...args) => spawnSync(process.execPath, ['examples/recipes/run.cjs', ...args], {
    cwd: root, encoding: 'utf8', timeout: 5000,
  });
  for (const [query, expected] of [
    ['missing values', ['repair', 'align', 'clean']],
    ['Float32 labels', ['align']],
    ['depth camera', ['camera']],
    ['embedding worker', ['embeddings']],
    ['cosine similarity', ['embeddings']],
    ['selectFloat32Rows', ['camera']],
    ['relative centering', ['project']],
    ['sparse spike', ['project']],
    ['clock forecast', ['fit']],
    ['backup readings', ['clean']],
    ['np.argsort', ['rank']],
    ['sensor energy', ['project']],
    ['Float32 projection', ['project']],
    ['np.nanpercentile', ['repair']],
    ['calibration', ['repair']],
    ['shifted sensors', ['fit']],
    ['FFT', ['filter']],
    ['remove DC', ['filter']],
    ['notch', ['filter']],
    ['np.interp', ['filter']],
    ['np.linalg.lstsq', ['fit']],
    ['least squares', ['fit']],
    ['intercept', ['fit']],
    ['conditionNumber', ['fit']],
    ['conditioning', ['fit']],
    ['ndarx.filterFiniteFloat64()', ['clean']],
    ['raw finite packet', ['clean']],
    ['top-k', ['rank']],
    ['slice', ['clean']],
    ['posinfCount', ['repair']],
  ]) {
    const result = run('--find', ...query.split(' '));
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual([...result.stdout.matchAll(/npm run recipes -- (\w+)/g)].map(m => m[1]), expected, query);
  }
  for (const [query, hint] of [
    ['np.std', 'ddof'], ['np.corrcoef', 'rowvar=False'], ['np.load', 'loadNpy(bytes)'],
    ['transpose', 'x.T'], ['dot', 'dot(a, b)'], ['np.eye', 'eye(rows'],
    ['np.var', 'variance'], ['np.sin()', 'sin'], ['getItem', 'paired'], ['np.matmul', '[5,11]'],
  ]) {
    const result = run('--find', query);
    assert.equal(result.status, 0, query);
    assert.ok(result.stdout.includes(hint), query);
  }
  for (const query of ['normalization', 'normalize rows', 'standardize']) {
    assert.match(run('--find', query).stdout, /npm run example:normalize/);
  }
  for (const query of ['np.expand_dims', 'expandDims', 'np.sort', 'argwhere', 'np.quantile', 'toJSON']) {
    assert.match(run('--find', query).stdout, /Checkout extension/, query);
  }
  const list = run('--list');
  assert.equal(list.status, 0);
  assert.equal(list.stdout.match(/Checkout \+ 1074a92 \+ frozen kit/g)?.length, 3);
  assert.equal(list.stdout.match(/Checkout \+ 1074a92 \(kit lacks/g)?.length, 6);
  assert.match(run('--find', 'conditioning').stdout, /Checkout \+ 1074a92 \+ frozen kit[\s\S]*6909566\w+\/examples\/recipes\/fit\.ts/);
  assert.match(run('--find', 'filterFiniteFloat64').stdout, /Checkout \+ 1074a92 \(kit lacks[\s\S]*\/examples\/recipes\/clean\.ts/);
  assert.match(run('--find', 'camera').stdout, /No frozen example/);
  assert.match(run('rank').stderr, /npm ci.*npm run build:debug/);
  assert.equal(run('--find', 'nonexistent').status, 1);
  assert.equal(run('../rank').status, 1);
});
const fixtureFiles = [
  'examples/recipes/run.cjs',
  'scripts/generate-api-reference.mjs',
  'examples/recipes/api-help.cjs',
  'docs/api-reference.md',
  'docs/public-api-contract.json',
  'docs/tier1-compatibility.json',
];

async function createFixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'ndarx-api-reference-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await Promise.all(fixtureFiles.map(async (relativePath) => {
    const destination = join(root, relativePath);
    await mkdir(dirname(destination), { recursive: true });
    await cp(join(repositoryRoot, relativePath), destination, { recursive: false });
  }));
  return root;
}

async function checkReference(root, t) {
  return runBoundedCommand(process.execPath, [
    join(root, 'scripts', 'generate-api-reference.mjs'),
    '--check',
  ], {
    cwd: root,
    signal: t.signal,
    timeout: 10_000,
    stdio: 'pipe',
    maxBuffer: 128 * 1024,
  });
}

test('a stale Float32 exclusion cannot override the tested matmul scope', async t => {
  const root = await createFixture(t);
  const path = join(root, 'docs/public-api-contract.json');
  const contract = JSON.parse(await readFile(path, 'utf8'));
  contract.runtimeExports.find(r => r.name === 'matmul').scope = 'Float32 vectors are excluded.';
  await writeFile(path, JSON.stringify(contract));
  await assert.rejects(checkReference(root, t), { code: 'COMMAND_FAILED', status: 1, stderr: /Duplicate scope for matmul/ });
});

test('API-reference freshness accepts CRLF-only drift but rejects semantic drift', { timeout: 45_000 }, async (t) => {
  const root = await createFixture(t);
  const referencePath = join(root, 'docs', 'api-reference.md');
  const canonical = (await readFile(referencePath, 'utf8')).replace(/\r\n?/g, '\n');

  await writeFile(referencePath, canonical.replace(/\n/g, '\r\n'), 'utf8');
  const current = await checkReference(root, t);
  assert.equal(current.status, 0);
  assert.match(current.stdout, /Generated API reference is current/);

  await writeFile(referencePath, `${canonical}unexpected semantic content\n`, 'utf8');
  await assert.rejects(checkReference(root, t), (error) => {
    assert.equal(error.code, 'COMMAND_FAILED');
    assert.equal(error.status, 1);
    assert.match(error.stderr, /docs\/api-reference\.md is stale/);
    return true;
  });
});
