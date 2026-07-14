#!/usr/bin/env node

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import process from 'node:process';

const root = process.cwd();
const worker = join(root, 'scripts', 'alpha-backend-snapshot.mjs');

const snapshot = (forceWasm) => {
  const result = spawnSync(process.execPath, [worker], {
    cwd: root,
    env: {
      ...process.env,
      NDARX_FORCE_WASM: forceWasm ? '1' : '',
    },
    encoding: 'utf8',
    stdio: 'pipe',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.stdout.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
    throw new Error(
      `${forceWasm ? 'Wasm' : 'native'} alpha snapshot exited with ${result.status}`,
    );
  }
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(
      `Could not parse ${forceWasm ? 'Wasm' : 'native'} alpha snapshot: ${error.message}`,
      { cause: error },
    );
  }
};

const native = snapshot(false);
const wasm = snapshot(true);

assert.equal(native.backend.tier, 'native', 'native snapshot must use the native addon');
assert.equal(wasm.backend.tier, 'wasm', 'fallback snapshot must force Wasm');
assert.ok(
  ['relaxed-simd', 'simd', 'scalar'].includes(wasm.backend.wasmFlavor),
  `unexpected Wasm flavor ${wasm.backend.wasmFlavor}`,
);

assert.deepEqual(wasm.cases, native.cases, 'native and Wasm values/metadata differ');
assert.deepEqual(wasm.aliasing, native.aliasing, 'native and Wasm aliasing differ');
assert.deepEqual(wasm.errors, native.errors, 'native and Wasm error categories differ');
assert.deepEqual(wasm.surface, native.surface, 'native and Wasm facade surfaces differ');
assert.ok(
  Object.values(native.surface).every(Boolean),
  `native alpha facade invariant failed: ${JSON.stringify(native.surface)}`,
);

console.log(
  `Alpha backend parity passed for ${Object.keys(native.cases).length} value cases, `
    + `${Object.keys(native.aliasing).length} alias cases, and `
    + `${Object.keys(native.errors).length} error cases `
    + `(Wasm flavor: ${wasm.backend.wasmFlavor}).`,
);
