#!/usr/bin/env node

import { spawnSync } from 'child_process';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { assertMatchingWasmBuildIdentities, WASM_FLAVOR_NAMES } from './wasm-build-identity.mjs';

const require = createRequire(import.meta.url);

const options = process.argv.slice(2);
const noInstall = options.includes('--no-install');
const modes = options.filter(option => option !== '--no-install');
if (modes.length > 1 || options.filter(option => option === '--no-install').length > 1) {
  console.error('Usage: node scripts/build-wasm.mjs [default|simd|relaxed-simd] [--no-install]');
  process.exit(2);
}
const mode = modes[0] ?? 'default';
const env = { ...process.env };
let outName = 'ndarx_wasm';
const wasmDist = join(process.cwd(), 'wasm-dist');

if (mode === 'simd') {
  env.RUSTFLAGS = '-C target-feature=+simd128';
  outName = 'ndarx_wasm_simd';
} else if (mode === 'relaxed-simd') {
  env.RUSTFLAGS = '-C target-feature=+simd128,+relaxed-simd';
  outName = 'ndarx_wasm_relaxed_simd';
} else if (mode !== 'default') {
  console.error(`Unknown wasm build mode: ${mode}`);
  process.exit(2);
}

const flavorNames = WASM_FLAVOR_NAMES;
const generatedSuffixes = ['.js', '.d.ts', '_bg.wasm', '_bg.wasm.d.ts'];
const namesToClean = mode === 'default' ? flavorNames : [outName];
mkdirSync(wasmDist, { recursive: true });

const temporaryName = `.build-${outName}-${process.pid}`;
const temporaryDirectory = join(wasmDist, temporaryName);
rmSync(temporaryDirectory, { recursive: true, force: true });

const args = [
  'build',
  ...(noInstall ? ['--mode', 'no-install'] : []),
  'crates/wasm',
  '--target',
  'nodejs',
  '--out-dir',
  `../../wasm-dist/${temporaryName}`,
  '--out-name',
  outName,
  '--locked',
];

const result = spawnSync('wasm-pack', args, {
  env,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

if (result.error) {
  rmSync(temporaryDirectory, { recursive: true, force: true });
  console.error(result.error.message);
  process.exit(1);
}

if (result.status !== 0) {
  rmSync(temporaryDirectory, { recursive: true, force: true });
  process.exit(result.status ?? 1);
}

const completedArtifacts = generatedSuffixes.map((suffix) => {
  const filename = `${outName}${suffix}`;
  return { filename, source: join(temporaryDirectory, filename) };
});
const missingArtifact = completedArtifacts.find(({ source }) => !existsSync(source));
if (missingArtifact) {
  rmSync(temporaryDirectory, { recursive: true, force: true });
  console.error(`wasm-pack did not produce expected artifact: ${missingArtifact.filename}`);
  process.exit(1);
}
// Failed compilation/tool installation must not destroy the last usable build.
// Clear stale flavors only after a complete replacement has been staged.
for (const name of namesToClean) {
  for (const suffix of generatedSuffixes) {
    rmSync(join(wasmDist, `${name}${suffix}`), { force: true });
  }
}
if (mode === 'default') {
  for (const filename of ['package.json', '.gitignore', '.npmignore']) {
    rmSync(join(wasmDist, filename), { force: true });
  }
}
for (const { filename, source } of completedArtifacts) {
  renameSync(source, join(wasmDist, filename));
}
if (mode === 'default') {
  for (const filename of ['package.json', '.gitignore']) {
    const source = join(temporaryDirectory, filename);
    if (existsSync(source)) renameSync(source, join(wasmDist, filename));
  }
  // wasm-pack's generated .gitignore excludes this directory. npm gives an
  // adjacent .npmignore precedence, so keep it intentionally empty and make
  // the root package's `files` allowlist authoritative.
  writeFileSync(
    join(wasmDist, '.npmignore'),
    '# Build artifacts in this directory are intentionally included by package.json.\n',
  );
}
rmSync(temporaryDirectory, { recursive: true, force: true });

assertMatchingWasmBuildIdentities({ wasmDist, loadBinding: require });

process.exit(0);
