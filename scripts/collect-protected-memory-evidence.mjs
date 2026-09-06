#!/usr/bin/env node
/** Nine retained native memory observations; no baseline or host authority is established. */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectProtectedEvidence, runProtectedCollectionCli } from './collect-protected-evidence.mjs';
import { NATIVE_MEMORY_COLLECTION } from './protected-collection-profiles.mjs';
export { parseProtectedEvidenceArgs as parseProtectedMemoryEvidenceArgs } from './collect-protected-evidence.mjs';

export const collectProtectedMemoryEvidence = (options, dependencies) =>
  collectProtectedEvidence(NATIVE_MEMORY_COLLECTION, options, dependencies);
export const main = (argv) => runProtectedCollectionCli(NATIVE_MEMORY_COLLECTION, argv);
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
