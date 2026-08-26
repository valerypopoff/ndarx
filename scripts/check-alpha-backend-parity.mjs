#!/usr/bin/env node

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

import {
  compareAlphaFixtureObservations,
  compareRandomizedAlphaFixtureObservations,
  validateAlphaContract,
} from '../tests/crossval/alpha-fixture-runner.ts';
import { validateTier1ManifestData } from './validate-tier1-compatibility.mjs';

const root = process.cwd();
const worker = join(root, 'scripts', 'alpha-backend-snapshot.mjs');
const manifestPath = join(root, 'docs', 'tier1-compatibility.json');
const args = process.argv.slice(2);
let requestedCaseId = null;
if (args.length > 0) {
  if (args.length !== 2 || args[0] !== '--case' || args[1].trim() === '') {
    throw new Error('Usage: node scripts/check-alpha-backend-parity.mjs [--case <randomized-id>]');
  }
  requestedCaseId = args[1];
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const manifestReport = validateTier1ManifestData(manifest, { root });
if (manifestReport.errors.length > 0) {
  throw new Error(
    `Tier-1 compatibility manifest validation failed:\n${manifestReport.errors.join('\n')}`,
  );
}

const snapshot = (forceWasm) => {
  const backend = forceWasm ? 'Wasm' : 'native';
  const workerArgs = requestedCaseId === null ? [worker] : [worker, '--case', requestedCaseId];
  const result = spawnSync(process.execPath, workerArgs, {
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
  wasm.directFixtures.numpyVersion,
  native.directFixtures.numpyVersion,
  'native and Wasm snapshots used different NumPy fixture versions',
);
assert.deepEqual(
  wasm.directFixtures.ids,
  native.directFixtures.ids,
  'native and Wasm snapshots selected different fixture IDs',
);
for (const [backend, snapshotValue] of [['native', native], ['Wasm', wasm]]) {
  assert.deepEqual(
    Object.keys(snapshotValue.directFixtures.cases).sort(),
    [...snapshotValue.directFixtures.ids].sort(),
    `${backend} snapshot returned a fixture set different from its selected IDs`,
  );
}
for (const id of native.directFixtures.ids) {
  assert.ok(
    Object.hasOwn(wasm.directFixtures.cases, id),
    `${id}: Wasm snapshot did not return the selected fixture`,
  );
  const errors = compareAlphaFixtureObservations(
    native.directFixtures.cases[id],
    wasm.directFixtures.cases[id],
  );
  assert.deepEqual(
    errors,
    [],
    `${id}: native and Wasm fixture values, metadata, or facade invariants differ`,
  );
}
assert.equal(
  wasm.randomizedFixtures.schemaVersion,
  native.randomizedFixtures.schemaVersion,
  'native and Wasm snapshots used different randomized schema versions',
);
assert.equal(
  wasm.randomizedFixtures.numpyVersion,
  native.randomizedFixtures.numpyVersion,
  'native and Wasm snapshots used different randomized NumPy versions',
);
assert.equal(
  wasm.randomizedFixtures.seedSet,
  native.randomizedFixtures.seedSet,
  'native and Wasm snapshots used different randomized seed sets',
);
assert.deepEqual(
  wasm.randomizedFixtures.ids,
  native.randomizedFixtures.ids,
  'native and Wasm snapshots selected different randomized fixture IDs',
);
const randomizedCorpus = JSON.parse(
  readFileSync(join(root, manifest.randomizedReference.fixtureFile), 'utf8'),
);
const randomizedCases = randomizedCorpus.cases;
const randomizedById = new Map(randomizedCases.map((fixtureCase) => [fixtureCase.id, fixtureCase]));
const expectedRandomizedIds = requestedCaseId === null
  ? randomizedCases.map((fixtureCase) => fixtureCase.id)
  : [requestedCaseId];
const expectedFamilyCounts = {};
for (const id of expectedRandomizedIds) {
  const fixtureCase = randomizedById.get(id);
  assert.ok(fixtureCase, `${id}: randomized fixture metadata is missing`);
  expectedFamilyCounts[fixtureCase.family] = (expectedFamilyCounts[fixtureCase.family] ?? 0) + 1;
}
for (const [backend, snapshotValue] of [['native', native], ['Wasm', wasm]]) {
  assert.equal(
    snapshotValue.randomizedFixtures.schemaVersion,
    randomizedCorpus.schema_version,
    `${backend} snapshot used a randomized schema version different from the corpus`,
  );
  assert.equal(
    snapshotValue.randomizedFixtures.numpyVersion,
    randomizedCorpus.numpy_version,
    `${backend} snapshot used a randomized NumPy version different from the corpus`,
  );
  assert.equal(
    snapshotValue.randomizedFixtures.seedSet,
    randomizedCorpus.seed_set,
    `${backend} snapshot used a randomized seed set different from the corpus`,
  );
  assert.deepEqual(
    snapshotValue.randomizedFixtures.ids,
    expectedRandomizedIds,
    `${backend} snapshot selected randomized IDs different from the corpus`,
  );
  assert.deepEqual(
    Object.keys(snapshotValue.randomizedFixtures.cases).sort(),
    [...snapshotValue.randomizedFixtures.ids].sort(),
    `${backend} snapshot returned a randomized set different from its selected IDs`,
  );
  assert.deepEqual(
    snapshotValue.randomizedFixtures.familyCounts,
    expectedFamilyCounts,
    `${backend} snapshot executed randomized family counts different from the corpus`,
  );
}
for (const id of native.randomizedFixtures.ids) {
  const fixtureCase = randomizedById.get(id);
  assert.ok(fixtureCase, `${id}: randomized fixture metadata is missing`);
  assert.ok(
    Object.hasOwn(wasm.randomizedFixtures.cases, id),
    `${id}: Wasm snapshot did not return the randomized fixture`,
  );
  const errors = compareRandomizedAlphaFixtureObservations(
    fixtureCase,
    native.randomizedFixtures.cases[id],
    wasm.randomizedFixtures.cases[id],
  );
  assert.deepEqual(
    errors,
    [],
    `${id}: native and Wasm randomized logical observations differ`,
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
  `Alpha backend parity passed for ${native.directFixtures.ids.length} direct NumPy fixtures, `
    + `${native.randomizedFixtures.ids.length} randomized NumPy fixtures, `
    + `${Object.keys(native.contract.aliasing).length} ownership observations, and `
    + `${Object.keys(native.contract.errors).length} normalized error cases `
    + `(Wasm flavor: ${wasm.contract.backend.wasmFlavor}).`,
);
