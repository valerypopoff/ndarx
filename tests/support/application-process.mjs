import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Preserve raw output and failure diagnostics even when the process times out.
export function runRecorded(label, args, { cwd, env, output, timeout = 320000 }) {
  const started = new Date().toISOString();
  const child = spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8', timeout,
    windowsHide: true, maxBuffer: 16 * 1024 ** 2 });
  writeFileSync(join(output, label + '.exit.json'), JSON.stringify({
    started, finished: new Date().toISOString(), args, exit: child.status, signal: child.signal,
    error: child.error?.message, node: process.execPath,
  }), { flag: 'wx' });
  writeFileSync(join(output, label + '.json'), child.stdout ?? '', { flag: 'wx' });
  writeFileSync(join(output, label + '.stderr'), child.stderr ?? '', { flag: 'wx' });
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr || child.stdout.slice(-500));
  return JSON.parse(child.stdout);
}
