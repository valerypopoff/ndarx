"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.wasmLoadCandidates = exports.parseForceWasm = void 0;
const path_1 = require("path");
const WASM_CANDIDATES = [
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
];
const parseForceWasm = (env) => {
    const raw = env.NDARX_FORCE_WASM;
    if (raw === undefined)
        return false;
    const normalized = raw.trim().toLowerCase();
    return normalized === '1' || normalized === 'true';
};
exports.parseForceWasm = parseForceWasm;
const wasmLoadCandidates = (projectRoot) => WASM_CANDIDATES.map((candidate) => ({
    binaryPath: (0, path_1.join)(projectRoot, 'wasm-dist', candidate.binaryFileName),
    flavor: candidate.flavor,
    modulePath: (0, path_1.join)(projectRoot, 'wasm-dist', candidate.fileName),
}));
exports.wasmLoadCandidates = wasmLoadCandidates;
//# sourceMappingURL=loader-strategy.js.map