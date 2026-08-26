import { describe, expect, it } from 'vitest';
import { parseForceWasm, wasmLoadCandidates } from '../../js/loader-strategy.js';

describe('loader strategy helpers', () => {
  describe('parseForceWasm', () => {
    it('defaults to false when env var is missing', () => {
      expect(parseForceWasm({})).toBe(false);
    });

    it('accepts canonical true values', () => {
      expect(parseForceWasm({ NDARX_FORCE_WASM: '1' })).toBe(true);
      expect(parseForceWasm({ NDARX_FORCE_WASM: 'true' })).toBe(true);
      expect(parseForceWasm({ NDARX_FORCE_WASM: ' TRUE ' })).toBe(true);
    });

    it('rejects non-true values', () => {
      expect(parseForceWasm({ NDARX_FORCE_WASM: '0' })).toBe(false);
      expect(parseForceWasm({ NDARX_FORCE_WASM: 'false' })).toBe(false);
      expect(parseForceWasm({ NDARX_FORCE_WASM: 'yes' })).toBe(false);
    });
  });

  describe('wasmLoadCandidates', () => {
    it('returns relaxed-simd -> simd -> scalar priority order', () => {
      const root = 'C:/repo';
      const candidates = wasmLoadCandidates(root);

      expect(candidates.map((c) => c.flavor)).toEqual([
        'relaxed-simd',
        'simd',
        'scalar',
      ]);
      expect(candidates[0].modulePath).toMatch(/wasm-dist[\\/]ndarx_wasm_relaxed_simd\.js$/);
      expect(candidates[0].binaryPath).toMatch(/wasm-dist[\\/]ndarx_wasm_relaxed_simd_bg\.wasm$/);
      expect(candidates[1].modulePath).toMatch(/wasm-dist[\\/]ndarx_wasm_simd\.js$/);
      expect(candidates[1].binaryPath).toMatch(/wasm-dist[\\/]ndarx_wasm_simd_bg\.wasm$/);
      expect(candidates[2].modulePath).toMatch(/wasm-dist[\\/]ndarx_wasm\.js$/);
      expect(candidates[2].binaryPath).toMatch(/wasm-dist[\\/]ndarx_wasm_bg\.wasm$/);
    });
  });
});
