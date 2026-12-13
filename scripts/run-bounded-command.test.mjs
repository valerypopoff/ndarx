import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';

import { runBoundedCommand, waitForLinuxGroupExit } from './run-bounded-command.mjs';

function assertExecutionBounds(execution, { before, after, status, signal }) {
  assert.ok(Number.isSafeInteger(execution?.pid) && execution.pid > 0);
  for (const value of [execution.startedAt, execution.completedAt]) {
    assert.equal(new Date(value).toISOString(), value);
  }
  assert.ok(Date.parse(execution.startedAt) >= before);
  assert.ok(Date.parse(execution.completedAt) >= Date.parse(execution.startedAt));
  assert.ok(Date.parse(execution.completedAt) <= after);
  assert.equal(execution.status, status);
  assert.equal(execution.signal, signal);
}

test('execution receipts identify the actual child and parent-observed lifetime', async () => {
  const before = Date.now();
  const result = await runBoundedCommand(process.execPath, ['-e', 'console.log(process.pid)'], {
    stdio: 'pipe', timeout: 5000,
  });
  assertExecutionBounds(result.execution, { before, after: Date.now(), status: 0, signal: null });
  assert.equal(result.execution.pid, Number(result.stdout.trim()));
  assert.notEqual(result.execution.pid, process.pid);
});

test('successful commands return captured output and nonzero exits retain diagnostics', async () => {
  const result = await runBoundedCommand(process.execPath, ['-e', 'console.log("ok"); console.error("diagnostic")'], {
    stdio: 'pipe', timeout: 5000,
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), 'ok');
  assert.equal(result.stderr.trim(), 'diagnostic');
  const beforeFailure = Date.now();
  await assert.rejects(
    runBoundedCommand(process.execPath, ['-e', 'console.error("failed"); process.exit(7)'], { stdio: 'pipe' }),
    (error) => {
      assert.equal(error.code, 'COMMAND_FAILED');
      assert.equal(error.status, 7);
      assert.equal(error.stderr.trim(), 'failed');
      assertExecutionBounds(error.execution, { before: beforeFailure, after: Date.now(), status: 7, signal: null });
      return true;
    },
  );
});

test('spawn errors and pre-start cancellation reject without leaking signal handlers', async () => {
  const before = ['SIGINT', 'SIGTERM'].map((signal) => process.listenerCount(signal));
  await assert.rejects(runBoundedCommand('ndarx-nonexistent-command-for-test', [], { stdio: 'pipe' }), (error) => {
    assert.equal(error.code, 'ENOENT');
    assert.equal(error.execution, null);
    return true;
  });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(runBoundedCommand(process.execPath, ['-e', 'process.exit(99)'], {
    signal: controller.signal,
  }), { code: 'ABORT_ERR' });
  assert.deepEqual(['SIGINT', 'SIGTERM'].map((signal) => process.listenerCount(signal)), before);
});

test('captured output is capped and overflow stops the command', async () => {
  await assert.rejects(runBoundedCommand(process.execPath, ['-e', 'setTimeout(() => process.exit(0), 5000); setInterval(() => process.stdout.write("x".repeat(65536)), 1)'], {
    stdio: 'pipe', maxBuffer: 1024, timeout: 5000,
  }), (error) => {
    assert.equal(error.code, 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER');
    assert.equal(Buffer.byteLength(error.stdout), 1024);
    assert.notEqual(error.cleanupComplete, false, error.message);
    return true;
  });
});

async function readReady(path) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    try { return JSON.parse(await readFile(path, 'utf8')); } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
    await delay(20);
  }
  throw new Error('grandchild did not start');
}

async function isRunning(pid, readStat = process.platform === 'linux' ? readFile : null) {
  try { process.kill(pid, 0); } catch (error) {
    if (error.code === 'ESRCH') return false;
    throw error;
  }
  // A killed orphan can briefly remain a zombie on Linux until its new parent
  // reaps it. It is stopped and holds no file handles despite kill(pid, 0).
  if (readStat) {
    try {
      const stat = await readStat(`/proc/${pid}/stat`, 'utf8');
      if (stat.slice(stat.lastIndexOf(')') + 2).startsWith('Z')) return false;
    } catch (error) {
      // Reaping before open gives ENOENT. Reaping after open can make
      // the read itself fail with ESRCH, even though signal 0 succeeded.
      if (error.code === 'ENOENT' || error.code === 'ESRCH') return false;
      throw error;
    }
  }
  return true;
}

test('Linux liveness probe handles exit between the signal check and the stat read', async () => {
  // Use our own live PID for signal 0. Control only the subsequent procfs read.
  const probe = (code) => isRunning(process.pid, async (path) => {
    assert.equal(path, `/proc/${process.pid}/stat`);
    throw Object.assign(new Error(code), { code });
  });
  assert.equal(await probe('ENOENT'), false);
  assert.equal(await probe('ESRCH'), false);
  await assert.rejects(probe('EACCES'), { code: 'EACCES' });
});

test('Linux liveness probe distinguishes running and zombie processes', async () => {
  for (const [state, running] of [['R', true], ['S', true], ['Z', false]]) {
    const stat = `${process.pid} (worker (child)) ${state} 1 2 3`;
    assert.equal(await isRunning(process.pid, async () => stat), running);
  }
});

test('Linux cleanup waits for the last live group member even after the leader closes', async () => {
  const states = ['R', 'S', 'Z'];
  const controller = new AbortController();
  await waitForLinuxGroupExit(41, controller.signal, {
    probe: (group, signal) => {
      assert.equal(group, -41);
      assert.equal(signal, 0);
    },
    list: async () => ['self', '2', '42'],
    read: async (path) => {
      if (path === '/proc/2/stat') return '2 (unrelated) R 1 2 2';
      assert.equal(path, '/proc/42/stat');
      assert.ok(states.length, 'zombies must not keep cleanup alive');
      return `42 (worker (child)) ${states.shift()} 1 41 41`;
    },
  });
  assert.deepEqual(states, []);
});

test('Linux group cleanup accepts disappearance but fails closed on other procfs errors', async () => {
  const failure = (code) => () => { throw Object.assign(new Error(code), { code }); };
  const check = (read, probe = () => {}) => waitForLinuxGroupExit(41, new AbortController().signal, {
    probe, list: async () => ['42'], read,
  });
  await check(failure('EIO'), failure('ESRCH'));
  await check(failure('ENOENT'));
  await check(failure('ESRCH'));
  await assert.rejects(check(failure('EIO'), failure('EPERM')), { code: 'EPERM' });
  await assert.rejects(check(failure('EACCES')), { code: 'EACCES' });
  await assert.rejects(check(async () => ''), /invalid Linux process stat/);
});

test('Linux cleanup stops waiting at the deadline without accepting a live member', async () => {
  const controller = new AbortController();
  await assert.rejects(waitForLinuxGroupExit(41, controller.signal, {
    probe: () => {},
    list: async () => ['42'],
    read: async () => {
      controller.abort();
      return '42 (worker) R 1 41 41';
    },
  }), { name: 'AbortError' });
});

for (const mode of ['timeout', 'abort', 'SIGINT', 'SIGTERM']) {
  test(`${mode} stops an owned child and grandchild before returning`, { timeout: 20_000 }, async () => {
    const root = await mkdtemp(join(tmpdir(), 'ndarx-process-tree-'));
    const ready = join(root, 'ready.json');
    const heartbeat = join(root, 'heartbeat.txt');
    const grandchildCode = [
      'const fs = require("node:fs");',
      `fs.writeFileSync(${JSON.stringify(ready)}, JSON.stringify({pid:process.pid, parentPid:process.ppid}));`,
      `setInterval(() => fs.writeFileSync(${JSON.stringify(heartbeat)}, String(Date.now())), 20);`,
      'process.on("SIGTERM", () => {});',
    ].join('\n');
    const childCode = [
      'const {spawn} = require("node:child_process");',
      `spawn(process.execPath, ["-e", ${JSON.stringify(grandchildCode)}], {stdio:"inherit", windowsHide:true});`,
      'process.on("SIGTERM", () => {});',
      'setInterval(() => {}, 1000);',
    ].join('\n');
    const controller = new AbortController();
    const before = Date.now();
    const outcome = runBoundedCommand(process.execPath, ['-e', childCode], {
      timeout: mode === 'timeout' ? 3000 : 10_000,
      signal: controller.signal,
      stdio: 'pipe',
    }).then(() => null, (error) => error);
    let processes;
    try {
      processes = await readReady(ready);
      if (mode === 'abort') controller.abort();
      else if (mode !== 'timeout') process.emit(mode);
      const error = await outcome;
      assert.equal(error?.code, mode === 'timeout' ? 'ETIMEDOUT' : mode === 'abort' ? 'ABORT_ERR' : mode);
      assert.notEqual(error.cleanupComplete, false, error.message);
      assertExecutionBounds(error.execution, {
        before, after: Date.now(), status: error.execution.status, signal: error.execution.signal,
      });
      assert.equal(error.execution.pid, processes.parentPid);
      assert.equal(await isRunning(processes.pid), false, 'grandchild survived command cleanup');
      assert.equal(await isRunning(processes.parentPid), false, 'child survived command cleanup');
      // Removing the consumer directory is safe as soon as the helper settles.
      await rm(root, { recursive: true, force: true });
      await delay(60);
    } finally {
      controller.abort();
      await outcome;
      for (const pid of [processes?.pid, processes?.parentPid].filter(Boolean)) {
        if (await isRunning(pid)) process.kill(pid, 'SIGKILL');
      }
      await rm(root, { recursive: true, force: true });
    }
  });
}
