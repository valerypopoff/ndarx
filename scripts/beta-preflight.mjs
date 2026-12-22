import { resolve } from 'node:path';
import { resolveNpmCli, run } from './packed-consumer.mjs';

const cwd = resolve(import.meta.dirname, '..');
const env = { ...process.env, npm_config_offline: 'true', npm_config_audit: 'false',
  npm_config_update_notifier: 'false', CARGO_NET_OFFLINE: 'true' };
delete env.NDARX_EXPECT_TIER;
delete env.NDARX_FORCE_WASM;
const npm = resolveNpmCli();
function check(script, overrides = {}) {
  run(process.execPath, [npm, 'run', script], { cwd, env: { ...env, ...overrides } });
}

for (const script of ['beta:check', 'compat:check', 'compat:drift', 'compat:validate',
  'docs:api:test', 'docs:claims', 'package:verify']) check(script);
run(process.execPath, ['scripts/generate-api-reference.mjs', '--check'], { cwd, env });
run(process.execPath, ['scripts/check-doc-links.mjs'], { cwd, env });
for (const value of ['0', '1']) check('test:app', { NDARX_FORCE_WASM: value });
