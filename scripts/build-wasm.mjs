#!/usr/bin/env node

import { spawnSync } from 'child_process';

const mode = process.argv[2] ?? 'default';
const env = { ...process.env };

if (mode === 'simd') {
  env.RUSTFLAGS = '-C target-feature=+simd128';
} else if (mode === 'relaxed-simd') {
  env.RUSTFLAGS = '-C target-feature=+simd128,+relaxed-simd';
} else if (mode !== 'default') {
  console.error(`Unknown wasm build mode: ${mode}`);
  process.exit(2);
}

const args = [
  'build',
  'crates/wasm',
  '--target',
  'nodejs',
  '--out-dir',
  '../../wasm-dist',
  '--out-name',
  'ndarx_wasm',
];

const result = spawnSync('wasm-pack', args, {
  env,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);
