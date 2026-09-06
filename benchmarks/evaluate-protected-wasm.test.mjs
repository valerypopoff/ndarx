import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { wasmFixture } from '../tests/support/protected-wasm-fixture.mjs';
import { memoryFixture } from '../tests/support/protected-memory-fixture.mjs';
import { PROTECTED_WASM_SCOPE } from './protected-wasm-schema.mjs';
import { main } from './evaluate-protected-evidence.mjs';

const cli = fileURLToPath(new URL('./evaluate-protected-evidence.mjs', import.meta.url));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
async function writeBundle(root, input) {
  await mkdir(root, { recursive: true });
  for (const [file, bytes] of input.files) {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), bytes);
  }
  const path = join(root, 'envelope.json');
  await writeFile(path, `${JSON.stringify(input.envelope)}\n`);
  return path;
}
async function setup(t, pair) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-wasm-evidence-cli-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const baseline = await writeBundle(join(root, 'baseline'), pair.baseline);
  const candidate = await writeBundle(join(root, 'candidate'), pair.candidate);
  const output = join(root, 'verdict.json');
  return { root, baseline, candidate, output,
    args: ['--baseline', baseline, '--candidate', candidate, '--output', output] };
}
function run(args) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8', windowsHide: true, timeout: 15_000, maxBuffer: 4 * 1024 * 1024,
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.signal, null, result.stderr);
  return result;
}
async function failed(paths, pattern) {
  const result = run(paths.args);
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, pattern);
  await assert.rejects(readFile(paths.output), { code: 'ENOENT' });
  const marker = await readJson(`${paths.output}.in-progress.json`);
  assert.equal(marker.state, 'failed');
  assert.equal(marker.verdict.exitCode, 2);
  assert.equal(marker.verdict.acceptanceEstablished, false);
  return marker;
}

test('offline CLI evaluates each explicit flavor from original reports without claiming other backend coverage', async (t) => {
  for (const flavor of ['scalar', 'simd', 'relaxed-simd']) {
    const paths = await setup(t, wasmFixture({ flavor }));
    const result = run(paths.args);
    assert.equal(result.status, 0, result.stderr);
    const verdict = await readJson(paths.output);
    assert.equal(verdict.scope, PROTECTED_WASM_SCOPE);
    assert.equal(verdict.flavor, flavor);
    assert.equal(verdict.rows.length, 14);
    assert.equal(verdict.acceptanceEstablished, false);
    assert.equal(verdict.documents.baseline.sha256, hash(await readFile(paths.baseline)));
    assert.equal(verdict.documents.candidate.sha256, hash(await readFile(paths.candidate)));
    await assert.rejects(readFile(`${paths.output}.in-progress.json`), { code: 'ENOENT' });
  }
});

test('offline flavor CLI preserves the 90% floor and publishes stable regressions', async (t) => {
  for (const [candidateHz, expected] of [[90, 0], [89, 1]]) {
    const paths = await setup(t, wasmFixture({ candidateHz }));
    const result = run(paths.args);
    assert.equal(result.status, expected, result.stderr);
    const verdict = await readJson(paths.output);
    assert.equal(verdict.exitCode, expected);
    assert.equal(verdict.status, expected ? 'regression' : 'pass');
  }
});

test('flavors and native-only scopes cannot substitute for one another at the offline boundary', async (t) => {
  const scalar = wasmFixture({ flavor: 'scalar' });
  const simd = wasmFixture({ flavor: 'simd' });
  await failed(await setup(t, { baseline: scalar.baseline, candidate: simd.candidate }), /flavor.*mismatch/);
  await failed(await setup(t, { baseline: scalar.baseline, candidate: memoryFixture().candidate }), /scopes must match/);
  const malformed = wasmFixture();
  malformed.candidate.envelope.flavor = 'auto';
  await failed(await setup(t, malformed), /explicit scalar, simd or relaxed-simd/);
});

test('late Wasm input mutation cannot publish a stale pass and an occupied verdict is preserved', async (t) => {
  const changed = await setup(t, wasmFixture());
  assert.equal(await main(changed.args, { afterInputsRead: async () => {
    const path = join(dirname(changed.candidate), 'reports', '1.json');
    await writeFile(path, Buffer.concat([await readFile(path), Buffer.from(' ')]));
  } }), 2);
  await assert.rejects(readFile(changed.output), { code: 'ENOENT' });
  const marker = await readJson(`${changed.output}.in-progress.json`);
  assert.equal(marker.verdict.scope, PROTECTED_WASM_SCOPE);
  assert.equal(marker.verdict.acceptanceEstablished, false);
  assert.match(marker.error, /size mismatch/);

  const occupied = await setup(t, wasmFixture());
  assert.equal(run(occupied.args).status, 0);
  const original = await readFile(occupied.output);
  assert.equal(run(occupied.args).status, 2);
  assert.deepEqual(await readFile(occupied.output), original);
});
