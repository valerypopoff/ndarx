import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const forceWasm = args.includes('--force-wasm');
const passthrough = args.filter((arg) => arg !== '--force-wasm');
const hasVitestOption = (name) => passthrough.some((arg) => arg === `--${name}` || arg.startsWith(`--${name}=`));
// Full source validation includes fresh-process package/native contracts and
// exhaustive million-element layout scans. Running an unconstrained number of
// Vitest forks can close a child IPC channel before a contract reports its own
// result on high-core Windows hosts. Keep the canonical launcher deterministic;
// maintainers can still opt into a measured worker count explicitly.
const callerControlsWorkers = hasVitestOption('maxWorkers') || hasVitestOption('minWorkers');
const workerBounds = callerControlsWorkers ? [] : ['--maxWorkers=1', '--minWorkers=1'];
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

// The exhaustive native layout scan can run for over a minute on hosted
// Windows. Isolate it from the rest of the full suite so a long-lived worker
// cannot lose its IPC channel after accumulating earlier test allocations.
// Filtered and forced-Wasm requests keep their exact caller selection.
const selections = !forceWasm && passthrough.length === 0
  ? [['--exclude', 'tests/spec/layout-diagnostic-fixtures.test.ts'],
    ['tests/spec/layout-diagnostic-fixtures.test.ts']]
  : [passthrough];

for (const selection of selections) {
  const result = spawnSync(process.execPath, [vitestCli, 'run', ...workerBounds, ...selection], {
    stdio: 'inherit',
    env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
