import { spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const DEFAULT_MAX_BUFFER = 16 * 1024 * 1024;
const CLEANUP_TIMEOUT = 10_000;

function commandError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

// A group signal can outlive the group leader's close event. Signal 0 alone
// cannot distinguish a live member from a zombie awaiting its parent's wait().
// This internal helper only observes the group. Never re-signal a recycled PID.
export async function waitForLinuxGroupExit(pid, signal, {
  probe = process.kill, list = readdir, read = readFile,
} = {}) {
  for (;;) {
    signal.throwIfAborted();
    try {
      probe(-pid, 0);
    } catch (error) {
      if (error.code === 'ESRCH') return;
      throw error;
    }
    let alive = false;
    for (const entry of await list('/proc')) {
      if (!/^\d+$/.test(entry)) continue;
      signal.throwIfAborted();
      let stat;
      try {
        stat = await read(`/proc/${entry}/stat`, 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ESRCH') continue;
        throw error;
      }
      // The command name is parenthesized and can contain spaces and ')'.
      const end = stat.lastIndexOf(')');
      const [state, , group] = stat.slice(end + 2).split(' ', 3);
      if (end < 0 || !state || !/^\d+$/.test(group)) throw new Error('invalid Linux process stat');
      if (Number(group) === pid && state !== 'Z') {
        alive = true;
        break;
      }
    }
    if (!alive) return;
    await delay(10, undefined, { signal });
  }
}

function waitForClose(closed, pid) {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error('process tree did not stop before the cleanup deadline'));
    }, CLEANUP_TIMEOUT);
    closed.then(() => {
      if (process.platform === 'linux') return waitForLinuxGroupExit(pid, controller.signal);
    }).then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

async function terminateOwnedTree(pid) {
  if (process.platform !== 'win32') {
    try {
      // Every command starts a new session/process group on POSIX. Never send
      // a group signal to the caller's inherited process group.
      process.kill(-pid, 'SIGKILL');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
    return;
  }
  await new Promise((resolve, reject) => {
    const killer = spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
      timeout: CLEANUP_TIMEOUT,
    });
    let diagnostic = '';
    killer.stderr.on('data', (chunk) => {
      diagnostic = (diagnostic + chunk.toString('utf8')).slice(-4096);
    });
    killer.once('error', reject);
    killer.once('close', (status, signal) => {
      if (status === 0) resolve();
      else reject(new Error(`taskkill failed (${signal || status}): ${diagnostic.trim()}`));
    });
  });
}

/**
 * Run one command, cleaning up its owned process tree before rejecting a timeout,
 * abort, or output overflow. Sync command-runner injections remain compatible
 * with callers that await this function. A cleanupComplete=false error means
 * callers must preserve directories that a surviving process might still use.
 * Execution timestamps are parent-observed spawn/close bounds, not OS process
 * start times or authenticated evidence of physical host isolation.
 */
export async function runBoundedCommand(command, args, {
  cwd = process.cwd(),
  env = process.env,
  timeout,
  stdio = 'inherit',
  maxBuffer = DEFAULT_MAX_BUFFER,
  signal,
} = {}) {
  if (timeout !== undefined && (!Number.isSafeInteger(timeout) || timeout <= 0 || timeout > 2_147_483_647)) {
    throw new Error('command timeout must be an integer from 1 to 2147483647 milliseconds');
  }
  if (!['inherit', 'pipe'].includes(stdio)) throw new Error('command stdio must be inherit or pipe');
  if (!Number.isSafeInteger(maxBuffer) || maxBuffer <= 0) throw new Error('command maxBuffer must be a positive integer');
  if (signal !== undefined && (typeof signal?.aborted !== 'boolean'
      || typeof signal?.addEventListener !== 'function'
      || typeof signal?.removeEventListener !== 'function')) {
    throw new Error('command signal must be an AbortSignal');
  }
  if (signal?.aborted) throw commandError('command cancelled before starting', 'ABORT_ERR');

  return new Promise((resolve, reject) => {
    const startedAt = new Date().toISOString();
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: stdio === 'pipe' ? ['ignore', 'pipe', 'pipe'] : 'inherit',
      windowsHide: true,
      detached: process.platform !== 'win32',
    });
    const stdout = [];
    const stderr = [];
    let outputBytes = 0;
    let spawnError;
    let closeResult;
    let completedAt = null;
    let stopReason;
    let settled = false;
    let timer;
    let closeResolve;
    const closed = new Promise((resolveClose) => { closeResolve = resolveClose; });
    const abort = () => stop(commandError('command cancelled', 'ABORT_ERR'));
    const interrupt = () => stop(commandError('command cancelled by SIGINT', 'SIGINT'));
    const terminate = () => stop(commandError('command cancelled by SIGTERM', 'SIGTERM'));

    function finish(error, result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      process.removeListener('SIGINT', interrupt);
      process.removeListener('SIGTERM', terminate);
      const output = {
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
      };
      const execution = Number.isSafeInteger(child.pid) && child.pid > 0 ? {
        pid: child.pid,
        startedAt,
        completedAt,
        status: closeResult?.status ?? null,
        signal: closeResult?.signal ?? null,
      } : null;
      if (error) {
        if (closeResult) {
          error.status ??= closeResult.status;
          error.signal ??= closeResult.signal;
        }
        Object.assign(error, output, { execution });
        reject(error);
      } else resolve({ ...result, ...output, execution });
    }

    function stop(error) {
      if (stopReason || closeResult || settled) return;
      stopReason = error;
      clearTimeout(timer);
      // A missing pid means spawn failed; its close event owns completion.
      if (!child.pid) return;
      terminateOwnedTree(child.pid)
        .then(() => waitForClose(closed, child.pid))
        .then(() => finish(error))
        .catch((cleanupError) => {
          error.cleanupComplete = false;
          error.message += `; process-tree cleanup could not be confirmed: ${cleanupError.message}`;
          // Preserve the failed cleanup status without keeping the orchestrator
          // itself alive indefinitely on a child it could not terminate.
          child.unref();
          child.stdout?.destroy();
          child.stderr?.destroy();
          finish(error);
        });
    }

    function capture(chunks, chunk) {
      const remaining = maxBuffer - outputBytes;
      if (remaining > 0) chunks.push(chunk.subarray(0, remaining));
      outputBytes += chunk.length;
      if (outputBytes > maxBuffer) {
        stop(commandError(`command output exceeded ${maxBuffer} bytes`, 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'));
      }
    }
    child.stdout?.on('data', (chunk) => capture(stdout, chunk));
    child.stderr?.on('data', (chunk) => capture(stderr, chunk));
    child.once('error', (error) => { spawnError = error; });
    child.once('close', (status, exitSignal) => {
      completedAt = new Date().toISOString();
      closeResult = { status, signal: exitSignal };
      closeResolve(closeResult);
      if (stopReason && child.pid) return;
      const error = spawnError || stopReason
        || (exitSignal && commandError(`${command} ended with signal ${exitSignal}`, exitSignal))
        || (status !== 0 && commandError(`${command} exited with ${status}`, 'COMMAND_FAILED'));
      if (error) error.status = status;
      finish(error, closeResult);
    });
    signal?.addEventListener('abort', abort, { once: true });
    process.on('SIGINT', interrupt);
    process.on('SIGTERM', terminate);
    if (timeout !== undefined) {
      timer = setTimeout(() => stop(commandError(`${command} timed out after ${timeout} ms`, 'ETIMEDOUT')), timeout);
    }
    // An abort can happen between the initial check and listener registration.
    if (signal?.aborted) abort();
  });
}
