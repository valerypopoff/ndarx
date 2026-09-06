import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { requiredFixture } from '../tests/support/protected-required-scopes-fixture.mjs';
import { main } from './evaluate-protected-evidence.mjs';
import { PROTECTED_REQUIRED_NATIVE_SCOPE } from './protected-required-scopes.mjs';

const cli = fileURLToPath(new URL('./evaluate-protected-evidence.mjs', import.meta.url));
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const run = (args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', windowsHide: true, timeout: 20_000 });

async function setup(t, fixture = requiredFixture()) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-required-scopes-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const args = ['--required-native-scopes'];
  const inputs = {};
  for (const scope of ['comparison', 'memory']) for (const role of ['baseline', 'candidate']) {
    const input = fixture[scope][role];
    const directory = join(root, `${role}-${scope}`);
    for (const [file, bytes] of input.files) {
      const path = join(directory, file);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes);
    }
    const path = join(directory, 'envelope.json');
    await writeFile(path, JSON.stringify(input.envelope));
    inputs[`${role}-${scope}`] = path;
    args.push(`--${role}-${scope}`, path);
  }
  const output = join(root, 'combined.json');
  args.push('--output', output);
  return { root, inputs, output, args };
}

test('combined real CLI reevaluates both original scopes and binds all four envelope documents', async (t) => {
  const paths = await setup(t);
  const result = run(paths.args);
  assert.equal(result.status, 0, result.stderr);
  const verdict = await json(paths.output);
  assert.equal(verdict.scope, PROTECTED_REQUIRED_NATIVE_SCOPE);
  assert.equal(verdict.acceptanceEstablished, false);
  assert.equal(verdict.scopes.length, 2);
  for (const scope of ['comparison', 'memory']) for (const role of ['baseline', 'candidate']) {
    assert.equal(verdict.documents[scope][role].sha256, digest(await readFile(paths.inputs[`${role}-${scope}`])));
  }
  await assert.rejects(readFile(`${paths.output}.in-progress.json`), { code: 'ENOENT' });
  await assert.rejects(readdir(`${paths.output}.lock`), { code: 'ENOENT' });
});

test('combined real CLI cannot hide either a memory regression or invalid noise behind timing success', async (t) => {
  for (const [candidatePeak, exitCode] of [[111, 1], [[80, 100, 120, 100, 100, 100, 100, 100, 100], 2]]) {
    const paths = await setup(t, requiredFixture({ memoryOptions: { candidatePeak } }));
    const result = run(paths.args);
    assert.equal(result.status, exitCode, result.stderr);
    const verdict = exitCode === 2 ? (await json(`${paths.output}.in-progress.json`)).verdict : await json(paths.output);
    assert.equal(verdict.exitCode, exitCode);
    assert.equal(verdict.scope, PROTECTED_REQUIRED_NATIVE_SCOPE);
    assert.equal(verdict.scopes.length, 2);
    if (exitCode === 2) await assert.rejects(readFile(paths.output), { code: 'ENOENT' });
  }
});

test('combined mode rejects missing, duplicate, mixed legacy and mislabelled required inputs', async (t) => {
  for (const mutate of [
    (paths) => paths.args.filter((_, index, args) => args[index] !== '--baseline-memory' && args[index - 1] !== '--baseline-memory'),
    (paths) => [...paths.args, '--required-native-scopes'],
    (paths) => [...paths.args, '--baseline', paths.inputs['baseline-comparison']],
    (paths) => paths.args.map((value) => value === paths.inputs['candidate-memory'] ? paths.inputs['candidate-comparison'] : value),
  ]) {
    const paths = await setup(t);
    assert.equal(run(mutate(paths)).status, 2);
    await assert.rejects(readFile(paths.output), { code: 'ENOENT' });
  }
  const paths = await setup(t);
  const swapped = paths.args.map((value) => value === paths.inputs['candidate-memory'] ? paths.inputs['candidate-comparison']
    : value === paths.inputs['candidate-comparison'] ? paths.inputs['candidate-memory'] : value);
  const result = run(swapped);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /required scope/);
});

test('late mutation of any required evidence tree prevents a combined passing publication', async (t) => {
  for (const key of ['baseline-comparison', 'candidate-comparison', 'baseline-memory', 'candidate-memory']) {
    const paths = await setup(t);
    const code = await main(paths.args, { afterInputsRead: async () => {
      const report = join(dirname(paths.inputs[key]), 'reports', '1.json');
      await writeFile(report, Buffer.concat([await readFile(report), Buffer.from(' ')]));
    } });
    assert.equal(code, 2);
    const marker = await json(`${paths.output}.in-progress.json`);
    assert.equal(marker.verdict.scope, PROTECTED_REQUIRED_NATIVE_SCOPE);
    assert.equal(marker.verdict.acceptanceEstablished, false);
    await assert.rejects(readFile(paths.output), { code: 'ENOENT' });
  }
});

test('combined publication preserves occupied outputs and never writes inside any input tree', async (t) => {
  const paths = await setup(t);
  assert.equal(run(paths.args).status, 0);
  const bytes = await readFile(paths.output);
  assert.equal(run(paths.args).status, 2);
  assert.deepEqual(await readFile(paths.output), bytes);
  for (const input of Object.values(paths.inputs)) {
    const nested = join(dirname(input), 'must-not-write.json');
    assert.equal(run(paths.args.map((value) => value === paths.output ? nested : value)).status, 2);
    await assert.rejects(readFile(nested), { code: 'ENOENT' });
  }
});
