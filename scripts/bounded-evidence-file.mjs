/** Physical-file snapshots for retained evidence; not a filesystem authentication mechanism. */
import { constants, lstatSync, mkdirSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { constants as bufferConstants } from 'node:buffer';
import { dirname, join, parse, relative, resolve, sep } from 'node:path';
import { assertPathBelow, assertRealPathBelow } from './artifact-provenance.mjs';

const check = (condition, message) => { if (!condition) throw new Error(message); };
const exists = (path) => {
  try { lstatSync(path); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
};

export function assertDirectoryChain(directory, { create = false } = {}) {
  const absolute = resolve(directory);
  let current = parse(absolute).root;
  for (const component of relative(current, absolute).split(sep).filter(Boolean)) {
    current = join(current, component);
    if (create && !exists(current)) mkdirSync(current);
    const state = lstatSync(current);
    check(state.isDirectory() && !state.isSymbolicLink(),
      `directory must be physical and cannot be a symlink/junction: ${current}`);
  }
  return absolute;
}

function assertRegularEvidenceFile(root, file) {
  assertPathBelow(root, file, 'evidence file');
  assertDirectoryChain(dirname(file));
  const state = lstatSync(file, { bigint: true });
  check(state.isFile() && !state.isSymbolicLink(), `evidence must be a regular file, not a symlink: ${file}`);
  assertRealPathBelow(root, file, 'evidence file');
  check(!exists(`${file}.in-progress.json`), `evidence has an unfinished or failed attempt marker: ${file}`);
  return state;
}

// BigInt identities/timestamps avoid rounding distinct inode numbers or sub-ms changes.
const sameFile = (left, right) => ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs']
  .every((key) => left[key] === right[key]);

/** Read at most the initial size plus one sentinel byte through one descriptor.
 * `openFile` is an internal injection seam for deterministic filesystem-race tests.
 * Expected digests still belong to the caller; metadata checks do not freeze later consumers.
 */
export async function readBoundedFile(root, file, maximum, expectedSize, { openFile = open } = {}) {
  check(Number.isSafeInteger(maximum) && maximum > 0 && maximum < bufferConstants.MAX_LENGTH,
    'evidence maximum byte size must be a positive supported integer');
  if (expectedSize !== undefined) {
    check(Number.isSafeInteger(expectedSize) && expectedSize > 0 && expectedSize <= maximum,
      'evidence expected byte size must be a positive integer within the maximum');
  }
  const before = assertRegularEvidenceFile(root, file);
  check(before.size > 0n && before.size <= BigInt(maximum), `evidence byte size is out of bounds: ${file}`);
  if (expectedSize !== undefined) check(before.size === BigInt(expectedSize), `evidence byte size mismatch: ${file}`);
  // Nonblocking open prevents a regular-file-to-FIFO replacement from hanging
  // before fstat can reject it on POSIX. It does not change regular-file reads.
  const handle = await openFile(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
  try {
    const opened = await handle.stat({ bigint: true });
    check(opened.isFile() && sameFile(before, opened), `evidence changed while opening: ${file}`);
    const size = Number(opened.size);
    const bytes = Buffer.alloc(size + 1);
    let length = 0;
    while (length < bytes.length) {
      const remaining = bytes.length - length;
      const read = await handle.read(bytes, length, remaining, length);
      check(Number.isSafeInteger(read.bytesRead) && read.bytesRead >= 0 && read.bytesRead <= remaining,
        `invalid evidence read length: ${file}`);
      if (read.bytesRead === 0) break;
      length += read.bytesRead;
    }
    check(length === size, `evidence changed size while reading: ${file}`);
    check(sameFile(opened, await handle.stat({ bigint: true }))
      && sameFile(opened, assertRegularEvidenceFile(root, file)), `evidence changed while reading: ${file}`);
    return bytes.subarray(0, length);
  } finally { await handle.close(); }
}
