// Focused replay. Report every trial and fail the job even if a later trial passes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { currentPlatformTarget, nativeBinaryName } from './package-contract.mjs';

const kind = process.argv[2];
assert(['ordinary', 'ledger'].includes(kind) && process.argv.length === 3);
const ledger = kind === 'ledger';
const binary = resolve(nativeBinaryName(currentPlatformTarget()));
const raw = createRequire(import.meta.url)(binary);
assert.equal(typeof raw.__ndarxNativeMemorySnapshot, ledger ? 'function' : 'undefined');
console.log(JSON.stringify({ kind, sha: process.env.GITHUB_SHA, node: process.version,
  v8: process.versions.v8, target: currentPlatformTarget(),
  binarySha256: createHash('sha256').update(readFileSync(binary)).digest('hex') }));

const trials = [['copy-burst', true], ['composition', false], ['composition', true], ['composition-marking', true]];
for (const [mode, serial] of trials) {
  for (let trial = 1; trial <= (mode === 'copy-burst' ? 6 : 3); trial++) {
    const args = [...(serial ? ['--no-concurrent-marking'] : []),
      'tests/support/native-memory-child.mjs', mode, ...(ledger ? ['--ledger'] : [])];
    const env = { ...process.env, NDARX_FORCE_WASM: '' };
    delete env.NODE_OPTIONS;
    const child = spawnSync(process.execPath, args, { env, timeout: 60_000, encoding: 'utf8' });
    console.log(JSON.stringify({ kind, mode, serial, trial, exit: child.status, signal: child.signal }));
    if (child.error || child.status !== 0) {
      console.error(child.error?.message ?? '', child.stderr, child.stdout);
      process.exitCode = 1;
      continue;
    }
    const result = JSON.parse(child.stdout);
    assert.equal(result.mode, mode);
    assert.equal(result.samples.length, 10);
    for (const [i, s] of result.samples.entries()) {
      assert.equal(Object.hasOwn(s, 'ledger'), ledger);
      if (ledger && mode === 'copy-burst') {
        assert.equal(s.ledger.wrapperRegistrations, (i + 1) * 4);
        assert.equal(s.ledger.backingRegistrations, i + 1);
        assert.equal(s.ledger.bytesRegistered, (i + 1) * 57_600_000);
        assert.equal(s.ledger.liveBytes, s.ledger.liveBackings * 57_600_000);
      }
    }
    console.log(child.stdout.trim());
  }
}
