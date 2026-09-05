import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('memory JSON output leaves a failed atomic marker when package resolution fails', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ndarx-memory-output-'));
  const output = join(directory, 'memory.json');
  const runner = fileURLToPath(new URL('./memory-check.mjs', import.meta.url));
  try {
    const result = spawnSync(process.execPath, [
      '--expose-gc',
      runner,
      '--package-root', join(directory, 'missing-package'),
      '--json', output,
    ], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(output), false);
    const marker = JSON.parse(readFileSync(`${output}.in-progress.json`, 'utf8'));
    assert.equal(marker.state, 'failed');
    assert.match(marker.error, /package root|package/i);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('memory JSON output leaves a failed atomic marker when GC is unavailable', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ndarx-memory-output-'));
  const output = join(directory, 'memory.json');
  const runner = fileURLToPath(new URL('./memory-check.mjs', import.meta.url));
  try {
    const result = spawnSync(process.execPath, [runner, '--json', output], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(output), false);
    const marker = JSON.parse(readFileSync(`${output}.in-progress.json`, 'utf8'));
    assert.equal(marker.state, 'failed');
    assert.match(marker.error, /--expose-gc/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
