import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const forceWasm = args.includes('--force-wasm');
const passthrough = args.filter((arg) => arg !== '--force-wasm');
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const vitestCli = join(__dirname, '..', 'node_modules', 'vitest', 'vitest.mjs');

const env = { ...process.env };
if (forceWasm) {
  env.NDARX_FORCE_WASM = '1';
} else {
  delete env.NDARX_FORCE_WASM;
}

const identityWriter = join(__dirname, 'write-build-identity.mjs');
const identity = spawnSync(process.execPath, [identityWriter, '--source'], {
  stdio: 'inherit',
  env,
});
if (identity.error) throw identity.error;
if (identity.status !== 0) process.exit(identity.status ?? 1);

const result = spawnSync(process.execPath, [vitestCli, 'run', ...passthrough], {
  stdio: 'inherit',
  env,
});

if (result.error) {
  throw result.error;
}

process.exit(result.status ?? 1);
