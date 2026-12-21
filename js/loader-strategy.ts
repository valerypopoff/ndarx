import { join } from 'path';

export type WasmTierFlavor = 'relaxed-simd' | 'simd' | 'scalar';

export type WasmCandidate = {
  readonly binaryFileName: string;
  readonly fileName: string;
  readonly flavor: WasmTierFlavor;
};

const WASM_CANDIDATES: readonly WasmCandidate[] = [
  {
    binaryFileName: 'ndarx_wasm_relaxed_simd_bg.wasm',
    fileName: 'ndarx_wasm_relaxed_simd.js',
    flavor: 'relaxed-simd',
  },
  {
    binaryFileName: 'ndarx_wasm_simd_bg.wasm',
    fileName: 'ndarx_wasm_simd.js',
    flavor: 'simd',
  },
  {
    binaryFileName: 'ndarx_wasm_bg.wasm',
    fileName: 'ndarx_wasm.js',
    flavor: 'scalar',
  },
] as const;

export const parseForceWasm = (env: NodeJS.ProcessEnv): boolean => {
  const raw = env.NDARX_FORCE_WASM;
  if (raw === undefined) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === '1' || normalized === 'true';
};

export const wasmLoadCandidates = (projectRoot: string): readonly {
  readonly binaryPath: string;
  readonly flavor: WasmTierFlavor;
  readonly modulePath: string;
}[] => WASM_CANDIDATES.map((candidate) => ({
  binaryPath: join(projectRoot, 'wasm-dist', candidate.binaryFileName),
  flavor: candidate.flavor,
  modulePath: join(projectRoot, 'wasm-dist', candidate.fileName),
}));
