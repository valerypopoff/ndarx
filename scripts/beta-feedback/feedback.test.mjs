import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkLock, select, verify } from './feedback.mjs';

const files = [{ name: 'ndarx', integrity: 'root' },
  { name: 'ndarx-linux-x64-gnu', target: 'linux-x64-gnu', integrity: 'native' }];
test('reject an untrusted manifest before reading filenames', t => {
  const dir = mkdtempSync(join(tmpdir(), 'feedback-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  writeFileSync(join(dir, 'manifest.json'), '{}');
  assert.throws(() => verify(dir), /Unexpected release manifest/);
});
test('select only the explicit supported tier and host', () => {
  assert.deepEqual(select(files, 'wasm', files[1].target), [files[0]]);
  assert.deepEqual(select(files, 'native', files[1].target), [files[1],files[0]]);
  assert.throws(() => select(files, 'native', 'linux-x64-musl'));
  assert.throws(() => select(files, 'auto', files[1].target));
});
test('both locked archives must match', () => {
  const lock = { packages: Object.fromEntries(files.map(({name,integrity}) =>
    ['node_modules/'+name, {version:'0.1.0-beta.1', integrity}])) };
  checkLock(lock, files);
  for (const item of files) {
    for (const patch of [{version:'0.1.0-beta.0'}, {integrity:'wrong'}, {link:true}]) {
      const copy = structuredClone(lock);
      Object.assign(copy.packages['node_modules/'+item.name], patch);
      assert.throws(() => checkLock(copy, files));
    }
  }
});
