import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { probePackedWasmFlavors } from '../../scripts/alpha-workflow-smoke.mjs';
import { parseLocalConsumerArgs, prepareLocalConsumer, snapshotLoadedRuntime } from './prepare-local.mjs';

test('local preparation chooses exactly one archive source and defaults offline', () => {
  const parsed = parseLocalConsumerArgs(['--pack', '--destination', 'fresh']);
  assert.equal(parsed.pack, true);
  assert.equal(parsed.online, false);
  assert.throws(() => parseLocalConsumerArgs(['--pack']), /destination/);
  assert.throws(() => parseLocalConsumerArgs(['--destination', 'fresh']), /choose/);
  assert.throws(() => parseLocalConsumerArgs(['--pack', '--root-archive', 'x', '--destination', 'fresh']), /choose/);
  assert.throws(() => parseLocalConsumerArgs(['--pack', '--native-archive', 'x', '--destination', 'fresh']), /current platform/);
  assert.throws(() => parseLocalConsumerArgs(['--root-archive', 'x', '--benchmark-layout', '--destination', 'fresh']), /native archive/);
  assert.equal(parseLocalConsumerArgs(['--root-archive', 'x', '--destination', 'fresh', '--online']).online, true);
  assert.throws(() => parseLocalConsumerArgs(['--pack', '--destination', 'fresh', '--unknown']), /Unknown option/);
});

test('local preparation preserves an existing destination before installing or packing', async () => {
  await assert.rejects(prepareLocalConsumer({ destination: import.meta.dirname, pack: true }), /already exists/);
});

test('strict preparation requires the full clean revision before creating the destination', async () => {
  const args = ['--pack', '--destination', 'fresh', '--expected-revision'];
  for (const invalid of ['', 'HEAD', 'abc1234', 'A'.repeat(40), 'a'.repeat(41)]) {
    assert.throws(() => parseLocalConsumerArgs([...args, invalid]), /full lowercase Git SHA/);
  }
  const options = parseLocalConsumerArgs([...args, '0'.repeat(40)]);
  await assert.rejects(prepareLocalConsumer(options), /clean checkout matching/);
});

function fixture(t) {
  const consumer = mkdtempSync(join(tmpdir(), 'ndarx-install-'));
  t.after(() => rmSync(consumer, { recursive: true, force: true }));
  const root = join(consumer, 'node_modules/ndarx');
  const entry = join(root, 'dist/index.js');
  const wasm = join(root, 'wasm-dist');
  mkdirSync(join(root, 'dist'), { recursive: true });
  mkdirSync(wasm);
  writeFileSync(entry, 'entry');
  return { consumer, root, entry, wasm };
}

test('runtime inventory requires the installed entry and the exact selected binary', t => {
  const { consumer, root, entry, wasm } = fixture(t);
  const binary = join(root, 'addon.node');
  writeFileSync(binary, 'binding');
  const native = { path: binary };
  assert.throws(() => snapshotLoadedRuntime(consumer, [binary], {}, native), /unexpected ndarx/);
  assert.throws(() => snapshotLoadedRuntime(consumer, [entry, binary], {}, { path: 'other' }), /unexpected native/);
  const before = snapshotLoadedRuntime(consumer, [entry, binary], {}, native);
  writeFileSync(binary, 'changed');
  assert.notDeepEqual(snapshotLoadedRuntime(consumer, [entry, binary], {}, native), before);
  const glue = join(wasm, 'ndarx_wasm.js');
  writeFileSync(glue, 'glue');
  const capture = wasmFlavor => snapshotLoadedRuntime(consumer, [entry, glue], { backend: { wasmFlavor } });
  assert.throws(() => capture('simd'), /unexpected Wasm/);
  assert.throws(() => capture('scalar'), /regular file/);
  writeFileSync(join(wasm, 'ndarx_wasm_bg.wasm'), 'module');
  assert.equal(Object.keys(capture('scalar')).length, 3);
});

test('flavor probes check priority, restore after failures and reject missing required flavors', async t => {
  const { root, wasm } = fixture(t);
  const paths = ['_relaxed_simd', '_simd', ''].map(suffix => join(wasm, 'ndarx_wasm' + suffix + '.js'));
  for (const path of paths) writeFileSync(path, 'glue');
  const visited = [];
  await assert.rejects(probePackedWasmFlavors(root, flavor => {
    visited.push(flavor);
    assert.equal(paths.filter(existsSync).length, 4 - visited.length);
    if (flavor === 'scalar') throw new Error('probe failed');
  }), /probe failed/);
  assert.deepEqual(visited, ['relaxed-simd', 'simd', 'scalar']);
  assert.ok(paths.every(existsSync));
  rmSync(paths[1]);
  await assert.rejects(probePackedWasmFlavors(root, () => {}, { requireAll: true }), /Missing packed Wasm flavor: simd/);
  assert.deepEqual(await probePackedWasmFlavors(root, () => {}), ['relaxed-simd', 'scalar']);
});
