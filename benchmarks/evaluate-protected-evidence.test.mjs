import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encode, fixture } from '../tests/support/protected-evidence-fixture.mjs';
import { memoryFixture } from '../tests/support/protected-memory-fixture.mjs';
import { PROTECTED_MEMORY_SCOPE } from './protected-memory-schema.mjs';
import { main, MAX_PROTECTED_ENVELOPE_BYTES, readProtectedEvidence } from './evaluate-protected-evidence.mjs';

const cliUrl = new URL('./evaluate-protected-evidence.mjs', import.meta.url);
const cli = fileURLToPath(cliUrl);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));

async function writeBundle(root, input) {
  await mkdir(root, { recursive: true });
  for (const [file, bytes] of input.files) {
    const path = join(root, file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
  const path = join(root, 'envelope.json');
  await writeFile(path, encode(input.envelope));
  return path;
}
async function filesFor(t, pair = fixture()) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-protected-cli-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const baseline = await writeBundle(join(root, 'baseline'), pair.baseline);
  const candidate = await writeBundle(join(root, 'candidate'), pair.candidate);
  const output = join(root, 'verdict.json');
  return { root, baseline, candidate, output,
    args: ['--baseline', baseline, '--candidate', candidate, '--output', output] };
}
function run(args) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', windowsHide: true,
    timeout: 15_000, maxBuffer: 4 * 1024 * 1024 });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.signal, null, result.stderr);
  return result;
}
async function expectFailed(paths, pattern) {
  const result = run(paths.args);
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, pattern);
  await assert.rejects(readFile(paths.output), { code: 'ENOENT' });
  const marker = await readJson(`${paths.output}.in-progress.json`);
  assert.equal(marker.state, 'failed');
  assert.equal(marker.verdict.status, 'invalid');
  assert.equal(marker.verdict.acceptanceEstablished, false);
  assert.equal(marker.verdict.exitCode, 2);
  assert.equal(marker.attemptId, marker.verdict.attemptId);
  assert.equal(marker.outputPath, paths.output);
  return marker;
}

test('real CLI returns 0/1 for stable pass/regression and binds original envelope bytes', async (t) => {
  for (const [hz, expected] of [[100, 0], [89, 1]]) {
    const paths = await filesFor(t, fixture(undefined, [hz, hz, hz]));
    const result = run(paths.args);
    assert.equal(result.status, expected, result.stderr);
    const verdict = await readJson(paths.output);
    assert.equal(verdict.exitCode, expected);
    assert.equal(verdict.status, expected ? 'regression' : 'pass');
    assert.equal(verdict.acceptanceEstablished, false);
    assert.equal(verdict.documents.baseline.sha256, hash(await readFile(paths.baseline)));
    assert.equal(verdict.documents.candidate.sha256, hash(await readFile(paths.candidate)));
    assert.ok(verdict.rows.length > 60);
    await assert.rejects(readFile(`${paths.output}.in-progress.json`), { code: 'ENOENT' });
    await assert.rejects(readdir(`${paths.output}.lock`), { code: 'ENOENT' });
  }
});

test('an optional original envelope pin rejects digest/size changes before inspecting report payloads', async (t) => {
  const paths = await filesFor(t);
  const original = await readFile(paths.baseline);
  const pin = { sha256: hash(original), sizeBytes: original.length };
  const mutablePin = { ...pin };
  const pending = readProtectedEvidence(paths.baseline, mutablePin);
  mutablePin.sha256 = 'f'.repeat(64); mutablePin.sizeBytes = 1;
  const pinned = await pending;
  assert.equal(pinned.document.sha256, pin.sha256);
  assert.equal(pinned.document.sizeBytes, pin.sizeBytes);
  // If envelope pinning were late, the absent report would fail inventory/read first.
  const report = JSON.parse(original).observations[0].report.file;
  await rm(join(dirname(paths.baseline), report));
  for (const invalid of [
    { ...pin, sha256: 'f'.repeat(64) }, { ...pin, sizeBytes: pin.sizeBytes + 1 },
  ]) await assert.rejects(readProtectedEvidence(paths.baseline, invalid), /expected envelope digest mismatch|evidence byte size mismatch/);
  for (const invalid of [null, {}, { ...pin, extra: true }, { ...pin, sha256: pin.sha256.toUpperCase() },
    { ...pin, sizeBytes: undefined }, { ...pin, sizeBytes: null }, { ...pin, sizeBytes: NaN },
    { ...pin, sizeBytes: 0 }, { ...pin, sizeBytes: MAX_PROTECTED_ENVELOPE_BYTES + 1 }]) {
    await assert.rejects(readProtectedEvidence(paths.baseline, invalid), /expected envelope|evidence expected byte size/);
  }
});

test('real CLI exits 2 for unstable valid reports with the full structured failed verdict', async (t) => {
  const paths = await filesFor(t, fixture(undefined, [80, 100, 120]));
  const marker = await expectFailed(paths, /5% MAD/);
  assert.ok(marker.verdict.rows.some((row) => row.status === 'unstable'));
  assert.equal(marker.verdict.documents.candidate.sha256, hash(await readFile(paths.candidate)));
});

test('memory CLI dispatch preserves the exact 110% boundary and scope-specific original-byte verdicts', async (t) => {
  for (const [candidatePeak, expected] of [[110, 0], [111, 1]]) {
    const paths = await filesFor(t, memoryFixture({ candidatePeak }));
    const result = run(paths.args);
    assert.equal(result.status, expected, result.stderr);
    const verdict = await readJson(paths.output);
    assert.equal(verdict.scope, PROTECTED_MEMORY_SCOPE);
    assert.equal(verdict.exitCode, expected);
    assert.equal(verdict.rows.length, 2);
    assert.equal(verdict.acceptanceEstablished, false);
    assert.equal(verdict.documents.baseline.sha256, hash(await readFile(paths.baseline)));
    assert.equal(verdict.documents.candidate.sha256, hash(await readFile(paths.candidate)));
    await assert.rejects(readFile(`${paths.output}.in-progress.json`), { code: 'ENOENT' });
    await assert.rejects(readdir(`${paths.output}.lock`), { code: 'ENOENT' });
  }
});

test('memory CLI fails independently on group noise and across-group noise with the complete verdict', async (t) => {
  for (const candidatePeak of [
    [80, 100, 120, 80, 100, 120, 80, 100, 120],
    [80, 80, 80, 100, 100, 100, 120, 120, 120],
  ]) {
    const paths = await filesFor(t, memoryFixture({ candidatePeak }));
    const marker = await expectFailed(paths, /5% MAD/);
    assert.equal(marker.verdict.scope, PROTECTED_MEMORY_SCOPE);
    assert.equal(marker.verdict.rows.length, 2);
    assert.equal(marker.verdict.rows.find((row) => row.metric === 'peak').status, 'unstable');
  }
});

test('a memory excursion hidden by the median still fails the absolute budget at the real CLI', async (t) => {
  const paths = await filesFor(t, memoryFixture({ candidatePeak: [100, 100, 1001, 100, 100, 100, 100, 100, 100] }));
  const result = run(paths.args);
  assert.equal(result.status, 1, result.stderr);
  const verdict = await readJson(paths.output);
  const peak = verdict.rows.find((row) => row.metric === 'peak');
  assert.equal(peak.candidate.medianBytes, 100);
  assert.equal(peak.candidateBudgetExceeded, true);
  assert.equal(peak.status, 'regression');
});

test('native comparison and memory scopes cannot be mixed or silently selected by fallback', async (t) => {
  for (const reverse of [false, true]) {
    const native = fixture();
    const memory = memoryFixture();
    const paths = await filesFor(t, reverse
      ? { baseline: memory.baseline, candidate: native.candidate }
      : { baseline: native.baseline, candidate: memory.candidate });
    await expectFailed(paths, /scopes must match/);
  }
  const unknown = memoryFixture();
  unknown.baseline.envelope.scope = 'future-scope';
  const marker = await expectFailed(await filesFor(t, unknown), /unsupported protected evidence scope/);
  assert.equal(marker.verdict.scope, null);
});

test('memory evidence reuses stale-input revalidation and never publishes a stale pass', async (t) => {
  const paths = await filesFor(t, memoryFixture());
  assert.equal(await main(paths.args, { afterInputsRead: async () => {
    const reportPath = join(dirname(paths.candidate), 'reports/1.json');
    await writeFile(reportPath, Buffer.concat([await readFile(reportPath), Buffer.from(' ')]));
  } }), 2);
  await assert.rejects(readFile(paths.output), { code: 'ENOENT' });
  const marker = await readJson(`${paths.output}.in-progress.json`);
  assert.equal(marker.verdict.scope, PROTECTED_MEMORY_SCOPE);
  assert.equal(marker.verdict.acceptanceEstablished, false);
  assert.match(marker.error, /byte size mismatch/);
});

test('memory evidence publication preserves an occupied output unchanged', async (t) => {
  const paths = await filesFor(t, memoryFixture());
  assert.equal(run(paths.args).status, 0);
  const bytes = await readFile(paths.output);
  const repeated = run(paths.args);
  assert.equal(repeated.status, 2);
  assert.match(repeated.stderr, /already exists/);
  assert.deepEqual(await readFile(paths.output), bytes);
});

test('literal traversal, unsupported schema, digest mutation and invalid UTF-8 fail before publication', async (t) => {
  for (const change of [
    async (paths) => {
      const value = await readJson(paths.candidate);
      value.observations[0].report.file = '../outside.json';
      await writeFile(paths.candidate, encode(value));
    },
    async (paths) => {
      const value = await readJson(paths.candidate);
      value.schemaVersion = 999;
      await writeFile(paths.candidate, encode(value));
    },
    async (paths) => {
      const path = join(dirname(paths.candidate), 'reports/1.json');
      const bytes = await readFile(path);
      const index = bytes.indexOf(Buffer.from('fixture CPU'));
      bytes[index] = 'F'.charCodeAt(0);
      await writeFile(path, bytes);
    },
    async (paths) => { await writeFile(paths.candidate, Buffer.from([0xff, 0xfe])); },
  ]) {
    const paths = await filesFor(t);
    await change(paths);
    await expectFailed(paths, /literal relative path|schemaVersion|digest mismatch|UTF-8/);
  }
});

test('oversized envelopes and growing report bytes fail bounded reads', async (t) => {
  const envelope = await filesFor(t);
  await truncate(envelope.candidate, MAX_PROTECTED_ENVELOPE_BYTES + 1);
  await expectFailed(envelope, /byte size is out of bounds/);
  const report = await filesFor(t);
  await truncate(join(dirname(report.candidate), 'reports/1.json'), 33 * 1024 * 1024);
  await expectFailed(report, /byte size is out of bounds/);
  const declared = await filesFor(t);
  const invalid = await readJson(declared.candidate);
  invalid.observations[0].report.sizeBytes = 33 * 1024 * 1024;
  await writeFile(declared.candidate, encode(invalid));
  await expectFailed(declared, /sizeBytes is out of bounds/);
});

test('dedicated evidence trees reject undeclared files, stale markers, directories and missing reports', async (t) => {
  for (const change of [
    (root) => writeFile(join(root, 'extra.json'), '{}'),
    (root) => writeFile(join(root, 'reports/1.json.in-progress.json'), '{}'),
    (root) => mkdir(join(root, 'unexpected-directory')),
    (root) => rm(join(root, 'reports/1.json')),
    async (root) => { await rm(join(root, 'reports/1.json')); await mkdir(join(root, 'reports/1.json')); },
  ]) {
    const paths = await filesFor(t);
    await change(dirname(paths.candidate));
    await expectFailed(paths, /unexpected evidence|missing a referenced file/);
  }
  const paths = await filesFor(t);
  await writeFile(`${paths.candidate}.in-progress.json`, '{}');
  await expectFailed(paths, /unfinished or failed attempt marker/);
});

test('linked evidence directories and output parents cannot redirect I/O', async (t) => {
  const paths = await filesFor(t);
  const reports = join(dirname(paths.candidate), 'reports');
  const outside = join(paths.root, 'outside');
  await mkdir(outside);
  for (const name of ['1.json', '2.json', '3.json']) await writeFile(join(outside, name), await readFile(join(reports, name)));
  await rm(reports, { recursive: true });
  await symlink(outside, reports, 'junction');
  await expectFailed(paths, /symlink\/junction/);
  const redirectedOutput = join(paths.root, 'redirected-output');
  await symlink(outside, redirectedOutput, 'junction');
  const result = run([...paths.args.slice(0, -1), join(redirectedOutput, 'result.json')]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /physical.*symlink\/junction/);
  await assert.rejects(readFile(join(outside, 'result.json.in-progress.json')), { code: 'ENOENT' });
});

test('a linked envelope file is rejected even when its target has valid bytes', async (t) => {
  const paths = await filesFor(t);
  const original = join(paths.root, 'linked-envelope-target.json');
  await writeFile(original, await readFile(paths.candidate));
  await rm(paths.candidate);
  try { await symlink(original, paths.candidate, 'file'); }
  catch (error) {
    if (error.code === 'EPERM') { t.skip('host does not grant file symlink creation'); return; }
    throw error;
  }
  await expectFailed(paths, /regular file.*symlink/);
});

test('fresh output, failed markers, literal arguments and evidence/output separation cannot be bypassed', async (t) => {
  const paths = await filesFor(t);
  await writeFile(paths.output, 'preserve existing verdict');
  const result = run(paths.args);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /already exists/);
  assert.equal(await readFile(paths.output, 'utf8'), 'preserve existing verdict');
  assert.equal((await readdir(paths.root)).some((name) => name.includes('last-successful')), false);
  await rm(paths.output);
  await writeFile(`${paths.output}.in-progress.json`, 'preserve failed marker');
  assert.equal(run(paths.args).status, 2);
  assert.equal(await readFile(`${paths.output}.in-progress.json`, 'utf8'), 'preserve failed marker');
  for (const args of [[], ['--help', '--output', paths.output], ['--baseline'],
    [...paths.args, '--candidate', paths.candidate], [...paths.args, '--unknown', 'x'],
    [...paths.args.slice(0, -1), join(dirname(paths.baseline), 'verdict.json')],
    ['--baseline', paths.baseline, '--candidate', paths.baseline, '--output', paths.output]]) {
    assert.equal(run(args).status, 2);
  }
  assert.equal(run(['--help']).status, 0);
});

test('post-read changes invalidate the attempt and a competing output is never overwritten', async (t) => {
  const changed = await filesFor(t);
  const status = await main(changed.args, { afterInputsRead: async () => {
    const path = join(dirname(changed.candidate), 'reports/1.json');
    await writeFile(path, Buffer.concat([await readFile(path), Buffer.from(' ')]));
  } });
  assert.equal(status, 2);
  assert.equal((await readJson(`${changed.output}.in-progress.json`)).state, 'failed');
  await assert.rejects(readFile(changed.output), { code: 'ENOENT' });
  const raced = await filesFor(t);
  assert.equal(await main(raced.args, { afterInputsRead: () => writeFile(raced.output, 'concurrent writer') }), 2);
  assert.equal(await readFile(raced.output, 'utf8'), 'concurrent writer');
  assert.equal((await readJson(`${raced.output}.in-progress.json`)).state, 'failed');
});

test('replacing the active output lock with a junction cannot redirect staging or cleanup', async (t) => {
  const paths = await filesFor(t);
  const outside = join(paths.root, 'unrelated-output');
  await mkdir(outside);
  const preserved = join(outside, 'verdict.json');
  await writeFile(preserved, 'preserve unrelated verdict');
  const code = await main(paths.args, { afterInputsRead: async () => {
    await rm(`${paths.output}.lock`, { recursive: true });
    await symlink(outside, `${paths.output}.lock`, 'junction');
  } });
  assert.equal(await readFile(preserved, 'utf8'), 'preserve unrelated verdict');
  assert.deepEqual(await readdir(outside), ['verdict.json']);
  assert.equal(code, 2);
  const marker = await readJson(`${paths.output}.in-progress.json`);
  assert.equal(marker.state, 'failed');
  assert.match(marker.verdict.reasons.join('; '), /output lock identity/);
  await assert.rejects(readFile(paths.output), { code: 'ENOENT' });
});

test('cleanup failure cannot leave a marker-free passing verdict or remove unrelated lock contents', async (t) => {
  const paths = await filesFor(t);
  const unrelated = join(`${paths.output}.lock`, 'unrelated.txt');
  const code = await main(paths.args, { afterInputsRead: () => writeFile(unrelated, 'preserve unrelated bytes') });
  assert.equal(code, 2);
  await assert.rejects(readFile(paths.output), { code: 'ENOENT' });
  const marker = await readJson(`${paths.output}.in-progress.json`);
  assert.equal(marker.state, 'failed');
  assert.equal(marker.verdict.status, 'invalid');
  assert.match(marker.verdict.reasons.join('; '), /ENOTEMPTY|directory not empty/);
  assert.equal(await readFile(unrelated, 'utf8'), 'preserve unrelated bytes');
});

async function heldProcess(t, paths) {
  const source = `import { main } from ${JSON.stringify(cliUrl.href)};
    const code = await main(process.argv.slice(1), { afterAttemptStarted: () => new Promise((resolve) => {
      process.send({ ready: true });
      process.on('message', (message) => {
        if (message === 'release') resolve();
        if (message === 'terminate') process.emit('SIGTERM');
      });
    }) }); process.exit(code);`;
  const child = spawn(process.execPath, ['--input-type=module', '--eval', source, '--', ...paths.args],
    { stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  child.stdout.resume();
  const exited = once(child, 'exit');
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  const [message] = await once(child, 'message');
  assert.deepEqual(message, { ready: true }, stderr);
  return { child, exited, stderr: () => stderr };
}

test('one active output owner is enforced and graceful interruption records terminal failure', { timeout: 20_000 }, async (t) => {
  const paths = await filesFor(t);
  const running = await heldProcess(t, paths);
  const originalMarker = await readFile(`${paths.output}.in-progress.json`);
  assert.equal(run(paths.args).status, 2);
  assert.deepEqual(await readFile(`${paths.output}.in-progress.json`), originalMarker);
  running.child.send('terminate');
  const [code] = await running.exited;
  assert.equal(code, 143, running.stderr());
  const marker = await readJson(`${paths.output}.in-progress.json`);
  assert.equal(marker.state, 'failed');
  assert.equal(marker.signal, 'SIGTERM');
  assert.equal(marker.verdict.status, 'invalid');
  assert.equal(marker.verdict.acceptanceEstablished, false);
  await assert.rejects(readFile(paths.output), { code: 'ENOENT' });
  await assert.rejects(readdir(`${paths.output}.lock`), { code: 'ENOENT' });
});

test('hard interruption preserves the unfinished marker and fresh-output policy prevents accidental reuse', { timeout: 20_000 }, async (t) => {
  const paths = await filesFor(t);
  const running = await heldProcess(t, paths);
  running.child.kill('SIGKILL');
  await running.exited;
  const marker = await readJson(`${paths.output}.in-progress.json`);
  assert.equal(marker.state, 'in-progress');
  await assert.rejects(readFile(paths.output), { code: 'ENOENT' });
  assert.equal(run(paths.args).status, 2);
  assert.deepEqual(await readJson(`${paths.output}.in-progress.json`), marker);
});

test('filesystem reader returns original bytes without mutating either input tree', async (t) => {
  const paths = await filesFor(t);
  const before = await readFile(paths.baseline);
  const input = await readProtectedEvidence(paths.baseline);
  assert.deepEqual(await readFile(paths.baseline), before);
  assert.equal(input.document.sha256, hash(before));
  assert.equal(input.files.size, 7);
  assert.equal(input.envelope.role, 'baseline');
});
