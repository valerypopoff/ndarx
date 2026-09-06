import assert from 'node:assert/strict';
import { appendFileSync, constants, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readBoundedFile } from './bounded-evidence-file.mjs';

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'ndarx-bounded-evidence-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, 'report.json');
  writeFileSync(file, '1234');
  return { root, file };
}

function instrument({ beforeOpen, beforeRead, stat, read } = {}) {
  const state = { opens: 0, closes: 0, reads: [] };
  return {
    state,
    openFile: async (file, flags) => {
      state.opens += 1;
      await beforeOpen?.(file, flags);
      const handle = await open(file, flags);
      let firstRead = true;
      return {
        stat: (options) => stat ? stat(handle, options) : handle.stat(options),
        read: async (buffer, offset, length, position) => {
          state.reads.push({ allocation: buffer.length, offset, length, position });
          if (firstRead) { firstRead = false; await beforeRead?.(file); }
          return read ? read(handle, buffer, offset, length, position)
            : handle.read(buffer, offset, length, position);
        },
        close: async () => { state.closes += 1; await handle.close(); },
      };
    },
  };
}

test('reads exact bytes through partial descriptor reads with one bounded sentinel byte', async (t) => {
  const { root, file } = fixture(t);
  const io = instrument({ read: (handle, buffer, offset, length, position) =>
    handle.read(buffer, offset, Math.min(2, length), position) });
  assert.deepEqual(await readBoundedFile(root, file, 8, 4, io), Buffer.from('1234'));
  assert.equal(io.state.opens, 1);
  assert.equal(io.state.closes, 1);
  assert.equal(io.state.reads.length, 3);
  for (const call of io.state.reads) {
    assert.equal(call.allocation, 5);
    assert.equal(call.offset, call.position);
    assert.ok(call.offset + call.length <= 5);
  }
});

for (const [label, maximum, expectedSize] of [
  ['zero maximum', 0], ['fractional maximum', 4.5], ['unsafe maximum', Number.MAX_SAFE_INTEGER],
  ['oversize', 3], ['zero expected size', 8, 0], ['fractional expected size', 8, 3.5],
  ['expected size above maximum', 8, 9], ['mismatched expected size', 8, 3],
]) {
  test(`rejects ${label} before opening or allocating`, async (t) => {
    const { root, file } = fixture(t);
    const io = instrument();
    await assert.rejects(readBoundedFile(root, file, maximum, expectedSize, io), /byte size/);
    assert.equal(io.state.opens, 0);
  });
}

for (const [label, prepare, pattern] of [
  ['empty file', (file) => truncateSync(file, 0), /byte size/],
  ['directory', (file) => { rmSync(file); mkdirSync(file); }, /regular file/],
  ['unfinished marker', (file) => writeFileSync(`${file}.in-progress.json`, '{}'), /attempt marker/],
]) {
  test(`rejects ${label} before opening`, async (t) => {
    const { root, file } = fixture(t);
    prepare(file);
    const io = instrument();
    await assert.rejects(readBoundedFile(root, file, 8, undefined, io), pattern);
    assert.equal(io.state.opens, 0);
  });
}

test('rejects a same-size replacement between lstat and open and closes its descriptor', async (t) => {
  const { root, file } = fixture(t);
  const io = instrument({ beforeOpen: () => {
    renameSync(file, `${file}.old`);
    writeFileSync(file, '5678');
  } });
  await assert.rejects(readBoundedFile(root, file, 8, undefined, io), /changed while opening/);
  assert.equal(io.state.closes, 1);
  assert.equal(io.state.reads.length, 0);
});

test('opens with nonblocking and no-follow flags where supported', async (t) => {
  const { root, file } = fixture(t);
  const io = instrument({ beforeOpen: (_file, flags) => {
    assert.equal(flags & (constants.O_NONBLOCK || 0), constants.O_NONBLOCK || 0);
    assert.equal(flags & (constants.O_NOFOLLOW || 0), constants.O_NOFOLLOW || 0);
  } });
  await readBoundedFile(root, file, 8, undefined, io);
  assert.equal(io.state.closes, 1);
});

test('rejects a FIFO replacement without waiting for a writer', { skip: process.platform === 'win32' }, async (t) => {
  const { root, file } = fixture(t);
  // Bound the entire probe: removing O_NONBLOCK must fail a test, not hang CI.
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { renameSync } from 'node:fs';
    import { open } from 'node:fs/promises';
    import { execFileSync } from 'node:child_process';
    import { readBoundedFile } from ${JSON.stringify(new URL('./bounded-evidence-file.mjs', import.meta.url).href)};
    const [root, file] = process.argv.slice(1);
    let closed = false;
    await assert.rejects(readBoundedFile(root, file, 8, undefined, { openFile: async (path, flags) => {
      renameSync(path, path + '.old');
      execFileSync('mkfifo', [path], { timeout: 2000 });
      const handle = await open(path, flags);
      return { stat: (options) => handle.stat(options), close: async () => { closed = true; await handle.close(); } };
    } }), /changed while opening/);
    assert.equal(closed, true);
  `, root, file], { timeout: 5000, stdio: 'pipe' });
});

for (const [label, mutate, pattern] of [
  ['growth', (file) => appendFileSync(file, '567890'), /changed size/],
  ['truncation', (file) => truncateSync(file, 2), /changed size/],
  ['same-size mutation', (file) => { writeFileSync(file, '5678'); utimesSync(file, 1, 1); }, /changed while reading/],
  ['path replacement after open', (file) => { renameSync(file, `${file}.old`); writeFileSync(file, '5678'); }, /changed while reading/],
  ['marker created during read', (file) => writeFileSync(`${file}.in-progress.json`, '{}'), /attempt marker/],
]) {
  test(`rejects ${label} during a read without an unbounded allocation`, async (t) => {
    const { root, file } = fixture(t);
    const io = instrument({ beforeRead: mutate });
    await assert.rejects(readBoundedFile(root, file, 8, undefined, io), pattern);
    assert.equal(io.state.closes, 1);
    assert.ok(io.state.reads.every((call) => call.allocation === 5 && call.offset + call.length <= 5));
  });
}

for (const phase of ['stat', 'read']) {
  test(`closes its descriptor on ${phase} failure`, async (t) => {
    const { root, file } = fixture(t);
    const failure = new Error(`${phase} failed`);
    const io = instrument({ [phase]: () => { throw failure; } });
    await assert.rejects(readBoundedFile(root, file, 8, undefined, io), (error) => error === failure);
    assert.equal(io.state.closes, 1);
  });
}

test('rejects invalid injected read lengths and closes the descriptor', async (t) => {
  const { root, file } = fixture(t);
  const io = instrument({ read: async () => ({ bytesRead: 6 }) });
  await assert.rejects(readBoundedFile(root, file, 8, undefined, io), /invalid evidence read length/);
  assert.equal(io.state.closes, 1);
});
