#!/usr/bin/env node
/** Three fixed full native comparisons; no baseline or host authority is established. */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectProtectedEvidence, runProtectedCollectionCli } from './collect-protected-evidence.mjs';
import { NATIVE_COMPARISON_COLLECTION } from './protected-collection-profiles.mjs';
export { parseProtectedEvidenceArgs as parseProtectedNativeEvidenceArgs,
  verifyProtectedCollectorCheckout } from './collect-protected-evidence.mjs';

export const collectProtectedNativeEvidence = (options, dependencies) =>
  collectProtectedEvidence(NATIVE_COMPARISON_COLLECTION, options, dependencies);
export const main = (argv) => runProtectedCollectionCli(NATIVE_COMPARISON_COLLECTION, argv);
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
