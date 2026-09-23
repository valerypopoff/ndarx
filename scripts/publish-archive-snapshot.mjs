import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { readBoundedFile } from './bounded-evidence-file.mjs';
import { MAX_COMPRESSED_ARCHIVE_BYTES } from './npm-archive.mjs';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export async function assertPublicationArchive(entry, directory) {
  const bytes = await readBoundedFile(directory, entry.tarball, MAX_COMPRESSED_ARCHIVE_BYTES);
  if (sha256(bytes) !== entry.sha256) {
    throw new Error(`Publication archive changed after validation: ${entry.name}`);
  }
  return bytes;
}

/** Keep npm's later path reads off the mutable retained evidence directory. */
export async function stagePublicationArchives(entries, stagingDirectory, privateDirectory) {
  const staged = [];
  const filenames = new Set();
  for (const entry of entries) {
    const filename = basename(entry.tarball);
    if (filenames.has(filename)) throw new Error(`Duplicate publication archive filename ${filename}`);
    filenames.add(filename);
    const bytes = await assertPublicationArchive(entry, stagingDirectory);
    const tarball = join(privateDirectory, filename);
    await writeFile(tarball, bytes, { flag: 'wx' });
    const copy = { ...entry, tarball,
      integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}` };
    await assertPublicationArchive(copy, privateDirectory);
    staged.push(copy);
  }
  return staged;
}
