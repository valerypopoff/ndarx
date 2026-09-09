import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { protectedGateFixture, gateBytes, readGateJson } from '../tests/support/protected-gate-fixture.mjs';
import { rewriteBackendWasm } from '../tests/support/protected-required-backends-fixture.mjs';
import { evaluateProtectedRequiredBackends } from '../benchmarks/protected-required-backends.mjs';
import { PROTECTED_MEMORY_SCOPE } from '../benchmarks/protected-memory-schema.mjs';
import { assertTreeIdentities, main, parseProtectedGateArgs, runProtectedGate } from './run-protected-gate.mjs';
import { evidencePathState } from './evidence-file-identity.mjs';

const CLI_FIELDS = [
  ['baseline-set', 'baselineSet'], ['baseline-set-sha256', 'baselineSetSha256'],
  ['candidate-record', 'candidateRecord'], ['release-directory', 'releaseDirectory'],
  ['observations-directory', 'observationsDirectory'], ['output-directory', 'outputDirectory'],
  ['repository', 'repository'], ['source-revision', 'sourceRevision'], ['run-id', 'runId'],
  ['run-attempt', 'runAttempt'], ['manifest-sha256', 'manifestSha256'], ['observations-sha256', 'observationsSha256'],
];
const cliArgs = (options) => CLI_FIELDS.flatMap(([flag, key]) => [`--${flag}`, String(options[key])]);
const cliPath = fileURLToPath(new URL('./run-protected-gate.mjs', import.meta.url));
const missing = async (path) => assert.rejects(readFile(path), { code: 'ENOENT' });

async function assertFailure(paths, completedScopes = [], preservedSummaries = []) {
  const marker = await readGateJson(join(paths.options.outputDirectory, 'attempt.failed.json'));
  assert.equal(marker.acceptanceEstablished, false);
  assert.equal(marker.authority.workflowAuthenticated, false);
  await missing(join(paths.options.outputDirectory, 'attempt.json'));
  await missing(join(paths.options.outputDirectory, 'verdict.json'));
  for (const scope of completedScopes) {
    const directory = join(paths.options.outputDirectory, scope);
    for (const name of ['collection.json', 'verdict.json']) {
      if (preservedSummaries.includes(`${scope}/${name}`)) assert.ok((await readFile(join(directory, name))).length > 0);
      else await missing(join(directory, name));
    }
    assert.ok((await readFile(join(directory, 'candidate', 'reports', '1.json'))).length > 0);
    assert.ok((await readFile(join(directory, 'processes', '1.json'))).length > 0);
  }
  return marker;
}

test('CLI requires one exact full candidate and baseline-set identity with no scope/timing overrides', async (t) => {
  const paths = await protectedGateFixture(t);
  const argv = cliArgs(paths.options);
  assert.deepEqual(parseProtectedGateArgs(argv), paths.options);
  assert.deepEqual(parseProtectedGateArgs(['--help']), { help: true });
  for (const [flag] of CLI_FIELDS) {
    assert.throws(() => parseProtectedGateArgs([...argv, `--${flag}`, 'duplicate']));
    assert.throws(() => parseProtectedGateArgs(argv.filter((_, index) => Math.floor(index / 2) !== CLI_FIELDS.findIndex(([name]) => name === flag))));
  }
  for (const suffix of [['--help'], ['--scope', 'comparison'], ['--wasm-flavor', 'scalar'], ['--quick', 'true'],
    ['--baseline-envelope', 'old.json'], ['--attempt-timeout-ms', '1000']]) {
    assert.throws(() => parseProtectedGateArgs([...argv, ...suffix]));
  }
  for (const [key, values] of [
    ['baselineSetSha256', ['', 'F'.repeat(64), 'f'.repeat(63)]],
    ['sourceRevision', ['HEAD', 'C'.repeat(40)]], ['repository', ['ndarx', 'owner/ndarx/extra']],
    ['runId', ['0', '01', '1.5', '9007199254740992']], ['runAttempt', ['-1', 'NaN']],
    ['manifestSha256', ['not-a-digest']], ['observationsSha256', ['F'.repeat(64)]],
    ['outputDirectory', [' ', 'bad\0path']],
  ]) for (const value of values) assert.throws(() => parseProtectedGateArgs(cliArgs({ ...paths.options, [key]: value })));
  assert.throws(() => parseProtectedGateArgs(argv.slice(0, -1)));
  await assert.rejects(runProtectedGate({ ...paths.options, scope: 'comparison' }, paths.dependencies));
  assert.equal(paths.state.verifyCandidateCalls, 0);
  assert.equal(existsSync(paths.options.outputDirectory), false);
});

test('real CLI help and malformed arguments do not preflight or start numerical work', () => {
  for (const [args, status, pattern] of [[['--help'], 0, /baseline-set-sha256/], [['--scope', 'comparison'], 2, /unknown protected gate option/]]) {
    const result = spawnSync(process.execPath, [cliPath, ...args], { encoding: 'utf8', windowsHide: true, timeout: 10000 });
    assert.equal(result.error, undefined);
    assert.equal(result.status, status, result.stderr);
    assert.match(result.stdout + result.stderr, pattern);
  }
});

test('one attempt composes original evidence in exact sequential native and declared-flavor order', async (t) => {
  const paths = await protectedGateFixture(t, { flavors: ['scalar', 'simd', 'relaxed-simd'] });
  const expected = evaluateProtectedRequiredBackends(paths.input);
  assert.equal(expected.exitCode, 0, expected.reasons.join('; '));
  const result = await runProtectedGate(paths.options, paths.dependencies);
  assert.equal(result.verdict.exitCode, expected.exitCode);
  assert.equal(result.verdict.status, 'pass');
  assert.deepEqual(result.verdict.scopes, expected.scopes);
  assert.deepEqual(result.verdict.requiredWasmFlavors, ['scalar', 'simd', 'relaxed-simd']);
  assert.deepEqual(paths.state.calls.map(({ index }) => index), [0, 1, 2, 3, 4]);
  assert.deepEqual(result.receipt.scopes.map(({ directory }) => directory), ['comparison', 'memory', 'wasm-scalar', 'wasm-simd', 'wasm-relaxed-simd']);
  assert.equal(paths.state.activeCollections, 0);
  assert.deepEqual(paths.state.retractions, []);
  assert.ok(paths.state.verifyCandidateCalls > 1 && paths.state.verifyCheckoutCalls > 1);
  assert.ok(paths.state.calls.every(({ context }) => context.measurementLease && context.collectionTimeoutMs > 0
    && context.collectionTimeoutMs <= 90 * 60 * 1000));
  assert.equal(result.receipt.acceptanceEstablished, false);
  assert.deepEqual(result.receipt.authority, { workflowAuthenticated: false, baselineReviewAuthorized: false, physicalHostControlEstablished: false });
  assert.deepEqual(await readGateJson(join(paths.options.outputDirectory, 'attempt.json')), result.receipt);
  assert.deepEqual(await readGateJson(join(paths.options.outputDirectory, 'verdict.json')), result.verdict);
  await missing(join(paths.options.outputDirectory, 'attempt.in-progress.json'));
  assert.equal(existsSync(paths.dependencies.hostLockDirectory), false);
});

for (const [status, timing, code] of [['pass', [100, 100, 100], 0], ['regression', [80, 80, 80], 1]]) {
  test(`main publishes a complete ${status} attempt with exit ${code}, without acceptance authority`, async (t) => {
    const paths = await protectedGateFixture(t, { timing });
    const logs = [], errors = [];
    const before = [process.listenerCount('SIGINT'), process.listenerCount('SIGTERM')];
    const result = await main(cliArgs(paths.options), { ...paths.dependencies, log: (value) => logs.push(value), error: (value) => errors.push(value) });
    assert.equal(result, code);
    assert.equal(errors.length, 0);
    assert.match(logs.join('\n'), new RegExp(`${status}.*acceptanceEstablished: false`));
    assert.equal((await readGateJson(join(paths.options.outputDirectory, 'verdict.json'))).exitCode, code);
    assert.deepEqual([process.listenerCount('SIGINT'), process.listenerCount('SIGTERM')], before);
  });
}

test('main returns 2 and retracts all scope claims when final real cross-backend binding fails', async (t) => {
  const paths = await protectedGateFixture(t, { changeInput(input) {
    rewriteBackendWasm(input.wasm.get('scalar'), ['candidate'], (report) => { report.artifactProvenance.nativeArtifact.sha256 = '8'.repeat(64); });
  } });
  const logs = [], errors = [];
  assert.equal(await main(cliArgs(paths.options), { ...paths.dependencies, log: (message) => logs.push(message), error: (message) => errors.push(message) }), 2);
  assert.equal(logs.length, 0);
  assert.match(errors.join('\n'), /invalid|mismatch|candidate/i);
  assert.equal(paths.state.calls.length, 3, 'the final evaluator must inspect all real scope evidence');
  await assertFailure(paths, ['comparison', 'memory', 'wasm-scalar']);
});

for (const [name, change] of [
  ['missing declared flavor', (record) => record.baselines.pop()],
  ['extra declared flavor evidence', (record) => record.baselines.push(structuredClone(record.baselines.at(-1)))],
  ['wrong scope', (record) => { record.baselines[0].scope = 'unrecognized-scope'; }],
  ['wrong declared flavor', (record) => { record.baselines.at(-1).flavor = 'relaxed-simd'; }],
]) test(`baseline preflight rejects ${name} before any collector`, async (t) => {
  const paths = await protectedGateFixture(t, { changeBaselineSet: change });
  await assert.rejects(runProtectedGate(paths.options, paths.dependencies));
  assert.equal(paths.state.calls.length, 0);
  await assertFailure(paths);
});

for (const [name, mutate, preserved = []] of [
  ['returned receipt', async (_call, result) => { result.receipt = { ...result.receipt, acceptanceEstablished: true }; }],
  ['saved receipt', async (call) => { await writeFile(join(call.outputDirectory, 'collection.json'), '{}\n'); }, ['comparison/collection.json']],
  ['saved verdict', async (call) => {
    const path = join(call.outputDirectory, 'verdict.json');
    await writeFile(path, Buffer.concat([await readFile(path), Buffer.from('\n')]));
  }, ['comparison/verdict.json']],
  ['saved process receipt', async (call) => {
    const path = join(call.outputDirectory, 'processes', '1.json');
    await writeFile(path, Buffer.concat([await readFile(path), Buffer.from('\n')]));
  }],
  ['unexpected failed marker', async (call) => { await writeFile(join(call.outputDirectory, 'collection.failed.json'), '{}\n'); }],
  ['returned envelope scope', async (_call, result) => {
    const envelope = await readGateJson(result.envelopePath);
    await writeFile(result.envelopePath, gateBytes({ ...envelope, scope: PROTECTED_MEMORY_SCOPE }));
  }],
]) test(`post-return ${name} failure retracts the current scope before it can become a parent success`, async (t) => {
  const paths = await protectedGateFixture(t);
  paths.controls.afterCollect = mutate;
  await assert.rejects(runProtectedGate(paths.options, paths.dependencies));
  assert.deepEqual(paths.state.retractions, [0]);
  await assertFailure(paths, ['comparison'], preserved);
});

for (const [name, mutate, scopes] of [
  ['original baseline envelope', async (paths) => { await writeFile(paths.baselinePaths[1], Buffer.concat([await readFile(paths.baselinePaths[1]), Buffer.from('\n')])); }, ['comparison']],
  ['completed comparison report', async (paths) => {
    const path = join(paths.options.outputDirectory, 'comparison', 'candidate', 'reports', '1.json');
    await writeFile(path, Buffer.concat([await readFile(path), Buffer.from('\n')]));
  }, ['comparison']],
  ['completed process receipt', async (paths) => {
    const path = join(paths.options.outputDirectory, 'comparison', 'processes', '1.json');
    await writeFile(path, Buffer.concat([await readFile(path), Buffer.from('\n')]));
  }, ['comparison']],
]) test(`mutation of ${name} between scopes invalidates the attempt without deleting observations`, async (t) => {
  const paths = await protectedGateFixture(t);
  await assert.rejects(runProtectedGate(paths.options, { ...paths.dependencies, afterScope: async ({ index }) => {
    if (index === 0) await mutate(paths);
  } }));
  assert.equal(paths.state.calls.length, 1);
  await assertFailure(paths, scopes);
});

test('late candidate-record mutation retracts every completed scope and all parent summaries', async (t) => {
  const paths = await protectedGateFixture(t);
  await assert.rejects(runProtectedGate(paths.options, { ...paths.dependencies, beforeFinalize: async () => {
    await writeFile(paths.options.candidateRecord, Buffer.concat([await readFile(paths.options.candidateRecord), Buffer.from('\n')]));
  } }), /candidate record|size|bytes/i);
  await assertFailure(paths, ['comparison', 'memory', 'wasm-scalar']);
});

test('post-publication revalidation failure retracts parent and scope summaries but not original evidence', async (t) => {
  const paths = await protectedGateFixture(t);
  let sawPublished = false;
  paths.controls.verifyCandidate = async () => {
    if (!existsSync(join(paths.options.outputDirectory, 'attempt.json'))) return;
    sawPublished = true;
    assert.equal((await readGateJson(join(paths.options.outputDirectory, 'verdict.json'))).exitCode, 0);
    assert.equal((await readGateJson(join(paths.options.outputDirectory, 'attempt.json'))).acceptanceEstablished, false);
    throw new Error('injected post-publication verification failure');
  };
  await assert.rejects(runProtectedGate(paths.options, paths.dependencies), /post-publication verification failure/);
  assert.equal(sawPublished, true);
  await assertFailure(paths, ['comparison', 'memory', 'wasm-scalar']);
});

test('a late extra root file added during the final verification cannot inherit published pass summaries', async (t) => {
  const paths = await protectedGateFixture(t);
  let injected = false;
  paths.controls.verifyCandidate = async () => {
    if (injected || !existsSync(join(paths.options.outputDirectory, 'attempt.json'))) return;
    injected = true;
    await writeFile(join(paths.options.outputDirectory, 'unexpected-root.json'), '{"unowned":true}\n', { flag: 'wx' });
  };
  await assert.rejects(runProtectedGate(paths.options, paths.dependencies), /inventory|unexpected|root/i);
  assert.equal(injected, true);
  await assertFailure(paths, ['comparison', 'memory', 'wasm-scalar']);
  assert.equal(await readFile(join(paths.options.outputDirectory, 'unexpected-root.json'), 'utf8'), '{"unowned":true}\n');
});

test('an undeclared flavor directory cannot hide beside the required final scopes', async (t) => {
  const paths = await protectedGateFixture(t);
  await assert.rejects(runProtectedGate(paths.options, { ...paths.dependencies, beforeFinalize: async ({ outputDirectory }) => {
    await mkdir(join(outputDirectory, 'wasm-simd'));
    await writeFile(join(outputDirectory, 'wasm-simd', 'unowned.json'), '{}\n');
  } }), /inventory|unexpected|scope|directory/i);
  await assertFailure(paths, ['comparison', 'memory', 'wasm-scalar']);
  assert.equal(await readFile(join(paths.options.outputDirectory, 'wasm-simd', 'unowned.json'), 'utf8'), '{}\n');
});

test('cancelled attempts stop before preflight or before the next scope and preserve raw evidence', async (t) => {
  const before = await protectedGateFixture(t);
  const preAborted = new AbortController(); preAborted.abort();
  await assert.rejects(runProtectedGate(before.options, { ...before.dependencies, signal: preAborted.signal }), /cancel|abort/i);
  assert.equal(before.state.verifyCandidateCalls, 0);
  assert.equal(before.state.calls.length, 0);
  assert.equal(existsSync(before.options.outputDirectory), false);
  const paths = await protectedGateFixture(t);
  const controller = new AbortController();
  await assert.rejects(runProtectedGate(paths.options, { ...paths.dependencies, signal: controller.signal,
    afterScope: () => controller.abort() }), /cancel|abort/i);
  assert.equal(paths.state.calls.length, 1);
  await assertFailure(paths, ['comparison']);
});

test('failure records the final preserved-lock state when an unexpected lock entry prevents release', async (t) => {
  const paths = await protectedGateFixture(t);
  const unexpected = join(paths.dependencies.hostLockDirectory, 'unexpected.fixture');
  await assert.rejects(runProtectedGate(paths.options, { ...paths.dependencies, afterScope: async () => {
    await writeFile(unexpected, 'unowned lock entry', { flag: 'wx' });
    throw new Error('injected scope stop');
  } }), /scope stop/);
  const marker = await assertFailure(paths, ['comparison']);
  assert.equal(marker.measurementLockPreserved, true);
  assert.equal(await readFile(unexpected, 'utf8'), 'unowned lock entry');
  assert.equal(existsSync(join(paths.dependencies.hostLockDirectory, 'owner.json')), true);
});

test('host concurrency is rejected before expensive archive and checkout preflight', async (t) => {
  const paths = await protectedGateFixture(t);
  let enter, release;
  const entered = new Promise((resolve) => { enter = resolve; });
  const held = new Promise((resolve) => { release = resolve; });
  let first = true;
  paths.controls.verifyCandidate = async () => {
    if (!first) return;
    first = false; enter(); await held;
  };
  const running = runProtectedGate(paths.options, paths.dependencies);
  try {
    await Promise.race([entered, delay(2000).then(() => { throw new Error('first attempt never acquired the lease'); })]);
    let competingPreflight = 0;
    await assert.rejects(runProtectedGate({ ...paths.options, outputDirectory: join(paths.root, 'competing') }, {
      ...paths.dependencies,
      verifyCandidate() { competingPreflight += 1; }, verifyCheckout() { competingPreflight += 1; },
    }), /EEXIST|lock|lease|exist/i);
    assert.equal(competingPreflight, 0);
    assert.equal(existsSync(join(paths.root, 'competing')), false);
  } finally {
    release();
    await running;
  }
});

test('collisions do not overwrite evidence, and retries use distinct attempt directories', async (t) => {
  const paths = await protectedGateFixture(t);
  await assert.rejects(runProtectedGate(paths.options, { ...paths.dependencies, afterScope() { throw new Error('injected failure'); } }));
  const markerPath = join(paths.options.outputDirectory, 'attempt.failed.json');
  const original = await readFile(markerPath);
  const rawPath = join(paths.options.outputDirectory, 'comparison', 'candidate', 'reports', '1.json');
  const raw = await readFile(rawPath);
  const calls = paths.state.calls.length;
  await assert.rejects(runProtectedGate(paths.options, paths.dependencies), /EEXIST|exist/i);
  assert.equal(paths.state.calls.length, calls);
  assert.deepEqual(await readFile(markerPath), original);
  const fresh = join(paths.root, 'attempt-two');
  const result = await runProtectedGate({ ...paths.options, outputDirectory: fresh }, paths.dependencies);
  assert.equal(result.verdict.exitCode, 0);
  assert.deepEqual(await readFile(markerPath), original);
  assert.deepEqual(await readFile(rawPath), raw);
  assert.equal(existsSync(join(fresh, 'attempt.json')), true);
});

test('dependency deadlines and byte budgets are bounded and cannot publish a truncated pass', async (t) => {
  const paths = await protectedGateFixture(t);
  for (const overrides of [{ attemptTimeoutMs: 0 }, { attemptTimeoutMs: 90 * 60 * 1000 + 1 },
    { maxAttemptBytes: 0 }, { maxAttemptBytes: 256 * 1024 * 1024 + 1 }]) {
    await assert.rejects(runProtectedGate(paths.options, { ...paths.dependencies, ...overrides }));
  }
  assert.equal(paths.state.verifyCandidateCalls, 0);
  paths.controls.verifyCandidate = async () => delay(40);
  await assert.rejects(runProtectedGate(paths.options, { ...paths.dependencies, attemptTimeoutMs: 10 }), /deadline|cancel|abort/i);
  assert.equal(paths.state.calls.length, 0);
  assert.equal(paths.state.verifyCheckoutCalls, 0, 'no later expensive preflight may start after cancellation');
  await assertFailure(paths);
  const limited = await protectedGateFixture(t);
  await assert.rejects(runProtectedGate(limited.options, { ...limited.dependencies, maxAttemptBytes: 4096 }), /byte|budget/i);
  assert.equal(limited.state.calls.length, 1);
  await assertFailure(limited);
  assert.equal(existsSync(join(limited.options.outputDirectory, 'comparison', 'candidate', 'reports', '1.json')), true);
});

test('directory replacement is preserved instead of deleting replacement summaries by path', async (t) => {
  const paths = await protectedGateFixture(t);
  let moved;
  await assert.rejects(runProtectedGate(paths.options, { ...paths.dependencies, afterScope: async ({ index, scopeDirectory }) => {
    if (index !== 0) return;
    moved = `${scopeDirectory}-original`;
    await rename(scopeDirectory, moved);
    await mkdir(scopeDirectory);
    await writeFile(join(scopeDirectory, 'collection.json'), 'replacement-owned-by-another-writer');
  } }));
  assert.equal(await readFile(join(paths.options.outputDirectory, 'comparison', 'collection.json'), 'utf8'), 'replacement-owned-by-another-writer');
  assert.ok((await readdir(join(moved, 'candidate', 'reports'))).length > 0);
  await missing(join(paths.options.outputDirectory, 'attempt.json'));
});

test('final synchronous scope verification rejects an extra nested file after the last async snapshot', async (t) => {
  const paths = await protectedGateFixture(t);
  const scope = join(paths.root, 'snapshot-scope');
  const candidate = join(scope, 'candidate');
  const reports = join(candidate, 'reports');
  await mkdir(reports, { recursive: true });
  const report = join(reports, '1.json');
  await writeFile(report, '{"original":true}\n', { flag: 'wx' });
  const snapshot = {
    root: scope,
    directories: [scope, candidate, reports].map((path) => ({ path, identity: evidencePathState(path) })),
    files: [{ path: report, identity: evidencePathState(report) }],
  };
  assert.doesNotThrow(() => assertTreeIdentities(snapshot));
  const extra = join(reports, 'unexpected.json');
  await writeFile(extra, '{"unowned":true}\n', { flag: 'wx' });
  assert.throws(() => assertTreeIdentities(snapshot), /unexpected entry|directory entries/i);
  assert.equal(await readFile(extra, 'utf8'), '{"unowned":true}\n');
  assert.equal(await readFile(report, 'utf8'), '{"original":true}\n');
});
