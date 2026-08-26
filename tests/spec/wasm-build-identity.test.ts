import { describe, expect, it } from 'vitest';

import {
  assertMatchingWasmBuildIdentities,
  normalizeWasmBuildIdentity,
} from '../../scripts/wasm-build-identity.mjs';

const SHA = 'A'.repeat(40);

describe('Wasm build identity aggregation', () => {
  it('normalizes a diagnostic function and accepts matching extant flavors', () => {
    expect(normalizeWasmBuildIdentity('ndarx_wasm', {
      __ndarxBuildIdentity() { return SHA; },
    })).toBe(SHA.toLowerCase());
    expect(assertMatchingWasmBuildIdentities({
      wasmDist: '/virtual/wasm-dist',
      exists: (path) => path.endsWith('ndarx_wasm.js') || path.endsWith('ndarx_wasm_simd.js'),
      loadBinding: () => ({ __ndarxBuildIdentity: SHA }),
    })).toEqual([
      { name: 'ndarx_wasm', identity: SHA.toLowerCase() },
      { name: 'ndarx_wasm_simd', identity: SHA.toLowerCase() },
    ]);
  });

  it('fails closed for invalid diagnostics, mixed flavors, or no emitted flavor', () => {
    expect(() => normalizeWasmBuildIdentity('ndarx_wasm', { __ndarxBuildIdentity: 'short' }))
      .toThrow(/invalid __ndarxBuildIdentity/);
    expect(() => assertMatchingWasmBuildIdentities({
      wasmDist: '/virtual/wasm-dist',
      exists: () => true,
      loadBinding: (path) => ({
        __ndarxBuildIdentity: path.endsWith('ndarx_wasm.js') ? SHA : null,
      }),
    })).toThrow(/identities disagree/);
    expect(() => assertMatchingWasmBuildIdentities({
      wasmDist: '/virtual/wasm-dist',
      exists: () => false,
      loadBinding: () => ({}),
    })).toThrow(/did not leave any shipped flavor module/);
  });
});
