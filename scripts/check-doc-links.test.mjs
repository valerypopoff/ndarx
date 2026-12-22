import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { runBoundedCommand } from './run-bounded-command.mjs';

async function fixture(t, files) {
  const root = await mkdtemp(join(tmpdir(), 'ndarx-doc-links-'));
  let preserve = false;
  let childPending = false;
  t.after(async () => {
    if (preserve || childPending) {
      t.diagnostic(`Preserving documentation-link fixture after unconfirmed child cleanup: ${root}`);
      return;
    }
    await rm(root, { recursive: true, force: true });
  });
  const checker = join(root, 'scripts', 'check-doc-links.mjs');
  await mkdir(dirname(checker), { recursive: true });
  await copyFile(new URL('./check-doc-links.mjs', import.meta.url), checker);
  for (const [path, content] of Object.entries(files)) {
    const destination = join(root, path);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, content);
  }
  return async () => {
    childPending = true;
    try {
      return await runBoundedCommand(process.execPath, [checker], {
        cwd: root, signal: t.signal, timeout: 10000, stdio: 'pipe', maxBuffer: 128 * 1024,
      });
    } catch (error) {
      preserve ||= error.cleanupComplete === false;
      throw error;
    } finally {
      childPending = false;
    }
  };
}

const snapshot = {
  'benchmarks/reports/local/old-source/README.md': '# Historical snapshot\n[stale](missing-snapshot-file.md)\n',
  'benchmarks/reports/local/old-source/docs/development.md': '[stale](../../../../../../missing-historical-file.md)\n',
};

test('documentation scanning excludes historical local benchmark snapshots only', { timeout: 45000 }, async (t) => {
  const run = await fixture(t, {
    ...snapshot,
    'README.md': '[guide](docs/guide.md#usage)\n[report](benchmarks/reports/README.md#summary)\n',
    'docs/guide.md': '# Usage\n',
    'benchmarks/reports/README.md': '# Summary\n',
  });
  const result = await run();
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /2 local links across 3 Markdown files/);
});

test('the packaged README must link to real repository files and anchors', { timeout: 45000 }, async t => {
  const base = 'https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/';
  const kit = 'https://github.com/valerypopoff/ndarx/blob/690956664f38c9fe81a90d8aee1d7a212d612041/';
  const run = await fixture(t, {
    'README.md': `[guide](${base}docs/guide.md#missing)\n[recipe](${kit}examples/gone.ts)\n`,
    'docs/guide.md': '# Usage\n',
  });
  await assert.rejects(run(), error => {
    assert.equal(error.status, 1);
    assert.match(error.stderr, /missing Markdown anchor #missing/);
    assert.match(error.stderr, /missing or case-mismatched target .*examples\/gone\.ts/);
    return true;
  });
});

test('ordinary docs, report docs and other local-named directories remain checked', { timeout: 45000 }, async (t) => {
  const sources = [
    'docs/guide.md',
    'benchmarks/reports/README.md',
    'local/README.md',
    'docs/local/README.md',
    'docs/benchmarks/reports/local/README.md',
    'benchmarks/reports/locality/README.md',
    'benchmarks/reports/local.md',
  ];
  const run = await fixture(t, { ...snapshot,
    ...Object.fromEntries(sources.map((path) => [path, '[broken](missing-current-file.md)\n'])),
  });
  await assert.rejects(run(), (error) => {
    assert.equal(error.code, 'COMMAND_FAILED');
    assert.equal(error.status, 1);
    assert.equal(error.signal, null);
    assert.match(error.stderr, /Documentation link check failed \(7 problems\)/);
    for (const source of sources) assert.ok(error.stderr.includes(`${source}:1:`), `omitted ${source}`);
    assert.doesNotMatch(error.stderr, /missing-snapshot-file|missing-historical-file/);
    return true;
  });
});

test('links from checked docs into the excluded tree still validate their targets', { timeout: 45000 }, async (t) => {
  const run = await fixture(t, { ...snapshot,
    'README.md': '[missing evidence](benchmarks/reports/local/missing-report.md)\n',
  });
  await assert.rejects(run(), (error) => {
    assert.equal(error.code, 'COMMAND_FAILED');
    assert.equal(error.status, 1);
    assert.match(error.stderr, /Documentation link check failed \(1 problem\)/);
    assert.match(error.stderr, /README\.md:1: missing or case-mismatched target benchmarks\/reports\/local\/missing-report\.md/);
    assert.doesNotMatch(error.stderr, /missing-snapshot-file|missing-historical-file/);
    return true;
  });
});
