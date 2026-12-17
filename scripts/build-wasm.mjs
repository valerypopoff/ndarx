#!/usr/bin/env node

import { spawnSync } from 'child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';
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

const temporaryDirectory = mkdtempSync(join(wasmDist, `.build-${outName}-`));

const args = [
  'build',
  ...(noInstall ? ['--mode', 'no-install'] : []),
  'crates/wasm',
  '--target',
  'nodejs',
  '--out-dir',
  `../../wasm-dist/${basename(temporaryDirectory)}`,
  '--out-name',
  outName,
  '--locked',
];

function build() {
  const result = spawnSync('wasm-pack', args, {
    env, stdio: 'inherit', windowsHide: true, shell: process.platform === 'win32',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) return result.status ?? 1;

  const filenames = generatedSuffixes.map(suffix => outName + suffix);
  for (const filename of filenames) {
    if (!existsSync(join(temporaryDirectory, filename))) {
      throw new Error(`wasm-pack did not produce expected artifact: ${filename}`);
    }
  }
  // Load staged glue beside its own binary and validate the final set
  // before removing any previously usable flavor.
  assertMatchingWasmBuildIdentities({
    flavorNames: mode === 'default' ? [outName] : flavorNames,
    bindingPath: name => join(name === outName ? temporaryDirectory : wasmDist, name + '.js'),
    loadBinding: require,
  });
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
  for (const filename of filenames) {
    renameSync(join(temporaryDirectory, filename), join(wasmDist, filename));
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
  return 0;
}

try {
  process.exitCode = build();
} finally {
  rmSync(temporaryDirectory, { recursive: true, force: true });
}
