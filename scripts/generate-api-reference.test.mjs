import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

import { runBoundedCommand } from './run-bounded-command.mjs';

const repositoryRoot = resolve(import.meta.dirname, '..');
const fixtureFiles = [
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
