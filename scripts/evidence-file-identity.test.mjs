import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { evidencePathState, sameEvidenceIdentity, sameEvidenceFile } from './evidence-file-identity.mjs';

test('filesystem ownership snapshots preserve BigInt identifiers, byte sizes and nanosecond times', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ndarx-evidence-identity-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'file');
  await writeFile(path, 'bytes');
  const state = evidencePathState(path);
  assert.ok(state.isFile());
  for (const key of ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs']) assert.equal(typeof state[key], 'bigint');
  assert.ok(sameEvidenceIdentity(state, evidencePathState(path)));
  assert.ok(sameEvidenceFile(state, evidencePathState(path)));
});

test('ownership distinguishes adjacent large inode IDs and sub-millisecond metadata changes', () => {
  const before = { dev: 1n, ino: 2n ** 60n, size: 5n, mtimeNs: 1_000_000n, ctimeNs: 1_000_000n };
  assert.equal(Number(before.ino), Number(before.ino + 1n), 'a numeric inode comparison would round away the difference');
  for (const key of ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs']) {
    const after = { ...before, [key]: before[key] + 1n };
    assert.equal(sameEvidenceFile(before, after), false, key);
    assert.equal(sameEvidenceIdentity(before, after), !['dev', 'ino'].includes(key), key);
  }
  assert.ok(sameEvidenceFile(before, { ...before }));
  for (const invalid of [null, {}, { ...before, ino: Number(before.ino) }]) {
    assert.equal(sameEvidenceIdentity(before, invalid), false);
    assert.equal(sameEvidenceFile(before, invalid), false);
  }
});
