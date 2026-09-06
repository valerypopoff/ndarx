#!/usr/bin/env node
/** Three retained observations for the reviewed flavor; no release or host authority is established. */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectProtectedEvidence, runProtectedCollectionCli } from './collect-protected-evidence.mjs';
import { WASM_FLAVOR_COLLECTION } from './protected-collection-profiles.mjs';
export { parseProtectedEvidenceArgs as parseProtectedWasmEvidenceArgs } from './collect-protected-evidence.mjs';

export const collectProtectedWasmEvidence = (options, dependencies) =>
  collectProtectedEvidence(WASM_FLAVOR_COLLECTION, options, dependencies);
export const main = (argv) => runProtectedCollectionCli(WASM_FLAVOR_COLLECTION, argv);
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
