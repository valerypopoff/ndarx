import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { requiredBackendsFixture, backendPolicyBytes, backendPolicyDigest } from '../tests/support/protected-required-backends-fixture.mjs';
import { main } from './evaluate-protected-evidence.mjs';
import { PROTECTED_REQUIRED_BACKENDS_SCOPE } from './protected-required-backends.mjs';

const cli = fileURLToPath(new URL('./evaluate-protected-evidence.mjs', import.meta.url));
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
async function bundle(root, input) {
  await mkdir(root, { recursive: true });
  for (const [file, bytes] of input.files) {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), bytes);
  }
  const path = join(root, 'envelope.json');
  await writeFile(path, `${JSON.stringify(input.envelope)}\n`);
  return path;
}
async function setup(t, options) {
  const input = requiredBackendsFixture(options);
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-required-backends-cli-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const output = join(root, 'verdict.json');
  const policy = join(root, 'backend-policy.json');
  await writeFile(policy, input.policyBytes);
  const args = ['--required-backends', '--backend-policy', policy, '--backend-policy-sha256', input.policySha256];
  const paths = {};
  for (const name of ['comparison', 'memory']) for (const role of ['baseline', 'candidate']) {
    const key = `${role}-${name}`;
    paths[key] = await bundle(join(root, key), input[name][role]);
    args.push(`--${key}`, paths[key]);
  }
  for (const [flavor, pair] of input.wasm) for (const role of ['baseline', 'candidate']) {
    const key = `${role}-wasm-${flavor}`;
    paths[key] = await bundle(join(root, key), pair[role]);
    args.push(`--${key}`, paths[key]);
  }
  args.push('--output', output);
  return { root, input, policy, output, args, paths };
}
function run(args) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', windowsHide: true,
    timeout: 30_000, maxBuffer: 4 * 1024 * 1024 });
  assert.equal(result.error, undefined, result.error?.message); assert.equal(result.signal, null, result.stderr);
  return result;
}
function replace(args, flag, value) { const result = [...args]; result[result.indexOf(flag) + 1] = value; return result; }
async function failed(paths, pattern, args = paths.args) {
  const result = run(args);
  assert.equal(result.status, 2, result.stderr); assert.match(result.stderr, pattern);
  await assert.rejects(readFile(paths.output), { code: 'ENOENT' });
  const marker = await readJson(`${paths.output}.in-progress.json`);
  assert.equal(marker.state, 'failed'); assert.equal(marker.verdict.exitCode, 2);
  assert.equal(marker.verdict.acceptanceEstablished, false);
}

test('real offline backend CLI reevaluates exact declared flavor coverage and binds original policy bytes', async (t) => {
  for (const flavors of [['simd'], ['scalar', 'simd', 'relaxed-simd']]) {
    const paths = await setup(t, { flavors });
    const result = run(paths.args); assert.equal(result.status, 0, result.stderr);
    const verdict = await readJson(paths.output);
    assert.equal(verdict.scope, PROTECTED_REQUIRED_BACKENDS_SCOPE);
    assert.deepEqual(verdict.requiredWasmFlavors, flavors);
    assert.equal(verdict.scopes.length, 2 + flavors.length); assert.equal(verdict.acceptanceEstablished, false);
    assert.equal(verdict.documents.backendPolicy.sha256, paths.input.policySha256);
    assert.equal(verdict.documents.backendPolicy.sizeBytes, paths.input.policyBytes.length);
    assert.deepEqual(Object.keys(verdict.documents.wasm), flavors);
    await assert.rejects(readFile(`${paths.output}.in-progress.json`), { code: 'ENOENT' });
  }
});

test('backend CLI publishes stable regressions but invalid evidence retains a failed attempt', async (t) => {
  const regression = await setup(t, { wasmOptions: { scalar: { candidateWasmHz: 89 } } });
  assert.equal(run(regression.args).status, 1);
  assert.equal((await readJson(regression.output)).status, 'regression');
  const unstable = await setup(t, { timing: [89, 89, 89], wasmOptions: { scalar: { candidateHz: [80, 100, 120] } } });
  await failed(unstable, /MAD|unstable/);
});

test('digest mismatch, missing/extra flavors and wrong flavor scope cannot establish a backend pass', async (t) => {
  const digest = await setup(t); await failed(digest, /policy digest mismatch/, replace(digest.args, '--backend-policy-sha256', 'e'.repeat(64)));
  const missing = await setup(t); const args = [...missing.args]; args.splice(args.indexOf('--candidate-wasm-scalar'), 2);
  await failed(missing, /scalar evidence must be supplied/, args);
  const extra = await setup(t);
  await failed(extra, /simd evidence must be supplied/, [...extra.args,
    '--baseline-wasm-simd', join(extra.root, 'undeclared-baseline', 'envelope.json'),
    '--candidate-wasm-simd', join(extra.root, 'undeclared-candidate', 'envelope.json')]);
  const wrong = await setup(t);
  const other = await bundle(join(wrong.root, 'wrong-scope'), wrong.input.memory.candidate);
  await failed(wrong, /scalar inputs must select the Wasm-flavor scope/, replace(wrong.args, '--candidate-wasm-scalar', other));
});

test('the policy participates in bounded reads, unfinished markers and late original-byte revalidation', async (t) => {
  for (const mode of ['oversize', 'directory', 'marker']) {
    const paths = await setup(t);
    if (mode === 'oversize') await writeFile(paths.policy, Buffer.alloc(1024 * 1024 + 1));
    if (mode === 'directory') { await rm(paths.policy); await mkdir(paths.policy); }
    if (mode === 'marker') await writeFile(`${paths.policy}.in-progress.json`, '{}');
    await failed(paths, /size|regular|marker|unfinished|in-progress/);
  }
  const changed = await setup(t);
  assert.equal(await main(changed.args, { afterInputsRead: async () => {
    const policy = structuredClone(changed.input.policy); policy.id = 'native-and-explicit-wasm-v2';
    const bytes = backendPolicyBytes(policy); assert.equal(bytes.length, changed.input.policyBytes.length);
    await writeFile(changed.policy, bytes);
  } }), 2);
  await assert.rejects(readFile(changed.output), { code: 'ENOENT' });
  const marker = await readJson(`${changed.output}.in-progress.json`);
  assert.match(marker.error, /policy changed after validation/);
  assert.equal(marker.verdict.scope, PROTECTED_REQUIRED_BACKENDS_SCOPE);
});

test('every flavor original is revalidated and existing outputs remain untouched', async (t) => {
  const paths = await setup(t, { flavors: ['scalar', 'simd', 'relaxed-simd'] });
  assert.equal(await main(paths.args, { afterInputsRead: async () => {
    const report = join(dirname(paths.paths['candidate-wasm-relaxed-simd']), 'reports', '3.json');
    await writeFile(report, Buffer.concat([await readFile(report), Buffer.from(' ')]));
  } }), 2);
  await assert.rejects(readFile(paths.output), { code: 'ENOENT' });
  assert.match((await readJson(`${paths.output}.in-progress.json`)).error, /size mismatch/);
  const occupied = await setup(t); assert.equal(run(occupied.args).status, 0);
  const before = await readFile(occupied.output); assert.equal(run(occupied.args).status, 2);
  assert.deepEqual(await readFile(occupied.output), before);
});

test('CLI modes, duplicate options and policy/evidence/output collisions are rejected before publication', async (t) => {
  const paths = await setup(t);
  for (const [args, pattern] of [
    [[...paths.args, '--required-native-scopes'], /cannot be combined/],
    [[...paths.args, '--required-backends'], /duplicate option/],
    [[...paths.args, '--backend-policy', paths.policy], /duplicate option/],
    [[...paths.args, '--baseline-wasm-scalar', paths.paths['baseline-wasm-scalar']], /duplicate option/],
    [replace(paths.args, '--backend-policy-sha256', 'F'.repeat(64)), /lowercase SHA-256/],
    [replace(paths.args, '--backend-policy', paths.paths['baseline-memory']), /outside immutable evidence/],
    [replace(paths.args, '--output', paths.policy), /must not collide/],
    [replace(paths.args, '--output', join(dirname(paths.paths['candidate-wasm-scalar']), 'verdict.json')), /outside both immutable evidence/],
  ]) {
    const result = run(args); assert.equal(result.status, 2); assert.match(result.stderr, pattern);
    await assert.rejects(readFile(paths.output), { code: 'ENOENT' });
  }
  assert.deepEqual(await readFile(paths.policy), paths.input.policyBytes);
  assert.equal(backendPolicyDigest(await readFile(paths.policy)), paths.input.policySha256);
});
