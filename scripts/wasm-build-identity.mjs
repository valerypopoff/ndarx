import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const WASM_FLAVOR_NAMES = Object.freeze([
  'ndarx_wasm',
  'ndarx_wasm_simd',
  'ndarx_wasm_relaxed_simd',
]);

const FULL_GIT_SHA = /^[a-f0-9]{40}$/i;

export function normalizeWasmBuildIdentity(flavor, binding) {
  const candidate = binding?.__ndarxBuildIdentity;
  const identity = typeof candidate === 'function' ? candidate.call(binding) : candidate;
  if (identity !== null && identity !== undefined
      && (typeof identity !== 'string' || !FULL_GIT_SHA.test(identity))) {
    throw new Error(`${flavor} exported an invalid __ndarxBuildIdentity value`);
  }
  return typeof identity === 'string' ? identity.toLowerCase() : null;
}

export function assertMatchingWasmBuildIdentities({
  wasmDist,
  flavorNames = WASM_FLAVOR_NAMES,
  bindingPath = name => join(wasmDist, `${name}.js`),
  exists = existsSync,
  loadBinding,
}) {
  if (typeof loadBinding !== 'function') throw new Error('loadBinding must be a function');
  const identities = flavorNames
    .filter((name) => exists(bindingPath(name)))
    .map((name) => ({
      name,
      identity: normalizeWasmBuildIdentity(name, loadBinding(bindingPath(name))),
    }));
  if (identities.length === 0) throw new Error('Wasm build did not leave any shipped flavor module');
  if (new Set(identities.map(({ identity }) => identity)).size > 1) {
    throw new Error(
      `Wasm build identities disagree across shipped flavors: ${identities
        .map(({ name, identity }) => `${name}=${identity ?? 'null'}`)
        .join(', ')}`,
    );
  }
  return Object.freeze(identities.map((entry) => Object.freeze(entry)));
}
