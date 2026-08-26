#!/usr/bin/env node

import { spawnSync } from 'child_process';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { assertMatchingWasmBuildIdentities, WASM_FLAVOR_NAMES } from './wasm-build-identity.mjs';

const require = createRequire(import.meta.url);

const mode = process.argv[2] ?? 'default';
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
for (const name of namesToClean) {
  for (const suffix of generatedSuffixes) {
    rmSync(join(wasmDist, `${name}${suffix}`), { force: true });
  }
}
if (mode === 'default') {
  rmSync(join(wasmDist, 'package.json'), { force: true });
  rmSync(join(wasmDist, '.gitignore'), { force: true });
  rmSync(join(wasmDist, '.npmignore'), { force: true });
}

const temporaryName = `.build-${outName}-${process.pid}`;
const temporaryDirectory = join(wasmDist, temporaryName);
rmSync(temporaryDirectory, { recursive: true, force: true });

const args = [
  'build',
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
