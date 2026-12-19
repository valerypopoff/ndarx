/** Native-byte identity captured before the warmed RSS measurement window. */
import { createHash } from 'node:crypto';
import { isAbsolute, resolve } from 'node:path';
import { readBoundedFile } from '../scripts/bounded-evidence-file.mjs';

export const MAX_MEMORY_NATIVE_ARTIFACT_BYTES = 512 * 1024 * 1024;

export async function captureMemoryNativeArtifact(packageRoot, loadedNativeArtifacts) {
  if (!Array.isArray(loadedNativeArtifacts) || loadedNativeArtifacts.length !== 1) {
    throw new Error('native memory provenance requires exactly one loaded native artifact');
  }
  const [path] = loadedNativeArtifacts;
  if (typeof path !== 'string' || !isAbsolute(path) || !path.endsWith('.node')) {
    throw new Error('native memory artifact must be an absolute .node path');
  }
  const bytes = await readBoundedFile(resolve(packageRoot), path, MAX_MEMORY_NATIVE_ARTIFACT_BYTES);
  // Only metadata escapes this helper. The caller warms and settles GC after
  // capture, so the artifact-read Buffer is not retained through sampled RSS.
  return { path, sha256: createHash('sha256').update(bytes).digest('hex'), sizeBytes: bytes.length };
}
