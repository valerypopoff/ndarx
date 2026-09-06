#!/usr/bin/env node
/** Compile/list only: keep duplicated dependency-free Rust/JS fixture catalogs from drifting. */
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LAYOUT_CASES, LAYOUT_CONTRACT_VERSION, LAYOUT_FIXTURE_ID } from './layout-cases.mjs';
import { runBoundedCommand } from '../scripts/run-bounded-command.mjs';

export function validateCoreLayoutCatalog(text) {
  assert.equal(typeof text, 'string');
  assert.ok(Buffer.byteLength(text) <= 1024 * 1024, 'core layout catalog exceeds 1 MiB');
  assert.deepEqual(JSON.parse(text), { contractVersion: LAYOUT_CONTRACT_VERSION, fixtureId: LAYOUT_FIXTURE_ID, cases: LAYOUT_CASES });
  return LAYOUT_CASES.length;
}

export async function main(args = process.argv.slice(2), { run = runBoundedCommand } = {}) {
  assert.equal(args.length, 0, 'catalog check accepts no arguments and never runs measurement');
  const result = await run('cargo', ['run', '--quiet', '--locked', '-p', 'ndarx-core', '--example', 'layout_matmul', '--', '--list'],
    { cwd: resolve(dirname(fileURLToPath(import.meta.url)), '..'), env: { ...process.env }, timeout: 180000, stdio: 'pipe', maxBuffer: 1024 * 1024 });
  assert.equal(result.status, 0, 'core layout catalog child failed');
  assert.equal(result.signal, null, 'core layout catalog child interrupted');
  const count = validateCoreLayoutCatalog(result.stdout);
  console.log(`Core/JavaScript layout catalogs match: ${count} cases; no numerical timings.`);
  return count;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 2; });
}
