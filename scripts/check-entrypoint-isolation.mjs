#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');

const childSource = String.raw`
const assert = require('node:assert/strict');
const order = process.argv[1];

const forceWasm = ['1', 'true'].includes(
  String(process.env.NDARX_FORCE_WASM ?? '').trim().toLowerCase(),
);
const loadRawBinding = () => {
  if (!forceWasm) {
    try {
      return require('./index.js');
    } catch {}
  }
  for (const file of [
    'ndarx_wasm_relaxed_simd.js',
    'ndarx_wasm_simd.js',
    'ndarx_wasm.js',
  ]) {
    try {
      return require('./wasm-dist/' + file);
    } catch {}
  }
  throw new Error('could not load a raw ndarx binding for the isolation check');
};
const snapshotDescriptors = (target) => ({
  keys: Reflect.ownKeys(target),
  descriptors: Object.getOwnPropertyDescriptors(target),
});
const assertDescriptorsUnchanged = (target, before, label) => {
  assert.deepEqual(Reflect.ownKeys(target), before.keys, label + ' keys changed');
  for (const key of before.keys) {
    const previous = before.descriptors[key];
    const current = Object.getOwnPropertyDescriptor(target, key);
    assert.equal(current?.value, previous?.value, label + ' ' + String(key) + ' value changed');
    assert.equal(current?.get, previous?.get, label + ' ' + String(key) + ' getter changed');
    assert.equal(current?.set, previous?.set, label + ' ' + String(key) + ' setter changed');
    assert.equal(current?.writable, previous?.writable, label + ' ' + String(key) + ' writable changed');
    assert.equal(current?.enumerable, previous?.enumerable, label + ' ' + String(key) + ' enumerable changed');
    assert.equal(current?.configurable, previous?.configurable, label + ' ' + String(key) + ' configurable changed');
  }
};
const assertExperimentalPolicyNotLoaded = () => {
  assert.equal(
    Object.keys(require.cache).some((file) => file.endsWith('experimental-dtype-policy.js')),
    false,
    'stable root loaded the experimental dtype policy',
  );
};

if (order === 'root-first') {
  // Snapshot the binding before any module from the stable import graph loads.
  // Comparing against dist/loader.js here would miss mutations performed while
  // evaluating that very module.
  const raw = loadRawBinding();
  const rawExportsBefore = snapshotDescriptors(raw);
  const rawPrototype = raw.NdArray.prototype;
  const rawPrototypeBefore = snapshotDescriptors(rawPrototype);

  const root = require('./dist/index.js');
  assertExperimentalPolicyNotLoaded();
  const stable = root.array([1, 2, 3]);
  assertDescriptorsUnchanged(raw, rawExportsBefore, 'raw binding export');
  assertDescriptorsUnchanged(rawPrototype, rawPrototypeBefore, 'raw NdArray prototype');
  assert.ok(stable instanceof root.NdArray);
  assert.equal(Object.getPrototypeOf(Object.getPrototypeOf(stable)), null);
  assert.equal(stable.bufferPtr, undefined);
  assert.equal(stable.setItemScalar, undefined);

  const experimental = require('./dist/experimental.js');
  const broad = experimental.array([1, 2, 3]);
  assert.equal(typeof broad.bufferPtr, 'function');
  assert.equal(typeof broad.tofile, 'function');
  assert.equal(stable.bufferPtr, undefined);
  assert.deepEqual(experimental.tolist(experimental.add(stable, stable)), [2, 4, 6]);
} else if (order === 'experimental-first') {
  const raw = loadRawBinding();
  const experimental = require('./dist/experimental.js');
  const root = require('./dist/index.js');
  const broad = experimental.array([1, 2, 3]);
  const stable = root.array([4, 5, 6]);
  assert.equal(typeof broad.bufferPtr, 'function');
  assert.equal(stable.bufferPtr, undefined);
  assert.deepEqual(experimental.tolist(experimental.add(stable, stable)), [8, 10, 12]);
  assert.deepEqual(root.add(broad, broad).tolist(), [2, 4, 6]);
} else {
  throw new Error('unknown entrypoint order ' + order);
}
`;

for (const order of ['root-first', 'experimental-first']) {
  const child = spawnSync(process.execPath, ['-e', childSource, order], {
    cwd: ROOT,
    encoding: 'utf8',
    env: process.env,
  });
  if (child.status !== 0) {
    process.stderr.write(child.stdout);
    process.stderr.write(child.stderr);
    process.exit(child.status ?? 1);
  }
}

console.log(
  'Entrypoint isolation OK: direct raw-binding snapshot plus root-first and experimental-first fresh processes.',
);
