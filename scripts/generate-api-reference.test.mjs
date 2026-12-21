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
  for (const [name, { api }] of Object.entries(recipes)) {
    assert.ok(readme.includes(`(https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/examples/recipes/${name}.ts)`), name);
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
    ['backup readings', ['clean']],
    ['np.argsort', ['rank']],
    ['sensor energy', ['project']],
    ['FFT', ['filter']],
    ['np.linalg.lstsq', ['fit']],
    ['least squares', ['fit']],
    ['intercept', ['fit']],
    ['conditionNumber', ['fit']],
    ['slice', ['clean']],
    ['posinfCount', ['repair']],
  ]) {
    const result = run('--find', ...query.split(' '));
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual([...result.stdout.matchAll(/npm run recipes -- (\w+)/g)].map(m => m[1]), expected, query);
  }
  assert.equal(run('--list').status, 0);
  assert.match(run('rank').stderr, /npm ci.*npm run build:debug/);
  assert.equal(run('--find', 'nonexistent').status, 1);
  assert.equal(run('../rank').status, 1);
});
const fixtureFiles = [
  'examples/recipes/run.cjs',
  'scripts/generate-api-reference.mjs',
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
