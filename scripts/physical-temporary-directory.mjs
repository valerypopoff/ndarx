/** Canonicalize only the trusted OS temporary parent before creating owned leaves.
 * Never use this to resolve caller-supplied evidence or lock paths: those must
 * continue rejecting every symbolic-link/junction ancestor.
 */
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { assertDirectoryChain } from './bounded-evidence-file.mjs';

export const getPhysicalTemporaryDirectory = (parent = tmpdir()) =>
  assertDirectoryChain(realpathSync.native(parent));
