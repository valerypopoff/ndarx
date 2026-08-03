#!/usr/bin/env node

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import process from 'node:process';

import {
  compareAlphaFixtureObservations,
  validateAlphaContract,
} from '../tests/crossval/alpha-fixture-runner.ts';
import { validateTier1Manifest } from './validate-tier1-compatibility.mjs';

const root = process.cwd();
const worker = join(root, 'scripts', 'alpha-backend-snapshot.mjs');
const manifestReport = validateTier1Manifest({
  root,
  manifestPath: join(root, 'docs', 'tier1-compatibility.json'),
});
if (manifestReport.errors.length > 0) {
  throw new Error(
    `Tier-1 compatibility manifest validation failed:\n${manifestReport.errors.join('\n')}`,
  );
}

const snapshot = (forceWasm) => {
  const backend = forceWasm ? 'Wasm' : 'native';
  const result = spawnSync(process.execPath, [worker], {
    cwd: root,
    env: {
      ...process.env,
      NDARX_FORCE_WASM: forceWasm ? '1' : '',
    },
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    stdio: 'pipe',
    timeout: 120_000,
  });
  if (result.error) {
    throw new Error(`${backend} alpha snapshot failed: ${result.error.message}`, {
      cause: result.error,
    });
  }
  if (result.status !== 0) {
    process.stdout.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
    throw new Error(
      `${backend} alpha snapshot exited with ${result.status}`,
    );
  }
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(
      `Could not parse ${backend} alpha snapshot: ${error.message}`,
      { cause: error },
    );
  }
};

const native = snapshot(false);
const wasm = snapshot(true);

assert.equal(
  native.contract.backend.tier,
  'native',
  'native snapshot must use the native addon',
);
assert.equal(wasm.contract.backend.tier, 'wasm', 'fallback snapshot must force Wasm');
assert.ok(
  ['relaxed-simd', 'simd', 'scalar'].includes(wasm.contract.backend.wasmFlavor),
  `unexpected Wasm flavor ${wasm.contract.backend.wasmFlavor}`,
);
assert.equal(native.contract.backend.wasmFlavor, null);
assert.equal(native.contract.backend.nativeFallbackReason, null);
assert.equal(wasm.contract.backend.nativeFallbackReason, 'forced-wasm');

assert.equal(
  wasm.fixtures.numpyVersion,
  native.fixtures.numpyVersion,
  'native and Wasm snapshots used different NumPy fixture versions',
);
assert.deepEqual(
  wasm.fixtures.ids,
  native.fixtures.ids,
  'native and Wasm snapshots selected different fixture IDs',
);
for (const [backend, snapshotValue] of [['native', native], ['Wasm', wasm]]) {
  assert.deepEqual(
    Object.keys(snapshotValue.fixtures.cases).sort(),
    [...snapshotValue.fixtures.ids].sort(),
    `${backend} snapshot returned a fixture set different from its selected IDs`,
  );
}
for (const id of native.fixtures.ids) {
  assert.ok(
    Object.hasOwn(wasm.fixtures.cases, id),
    `${id}: Wasm snapshot did not return the selected fixture`,
  );
  const errors = compareAlphaFixtureObservations(
    native.fixtures.cases[id],
    wasm.fixtures.cases[id],
  );
  assert.deepEqual(
    errors,
    [],
    `${id}: native and Wasm fixture values, metadata, or facade invariants differ`,
  );
}
assert.deepEqual(
  wasm.contract.aliasing,
  native.contract.aliasing,
  'native and Wasm aliasing/view behavior differs',
);
assert.deepEqual(
  wasm.contract.errors,
  native.contract.errors,
  'native and Wasm normalized errors differ',
);
assert.deepEqual(
  wasm.contract.surface,
  native.contract.surface,
  'native and Wasm facade surfaces differ',
);
assert.deepEqual(
  wasm.contract.diagnostics,
  native.contract.diagnostics,
  'native and Wasm diagnostic invariants differ',
);
assert.deepEqual(validateAlphaContract(native.contract), [], 'native alpha contract failed');
assert.deepEqual(validateAlphaContract(wasm.contract), [], 'Wasm alpha contract failed');

console.log(
  `Alpha backend parity passed for ${native.fixtures.ids.length} NumPy fixtures, `
    + `${Object.keys(native.contract.aliasing).length} ownership observations, and `
    + `${Object.keys(native.contract.errors).length} normalized error cases `
    + `(Wasm flavor: ${wasm.contract.backend.wasmFlavor}).`,
);
