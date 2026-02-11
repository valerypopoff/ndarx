"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * Benchmarks: Broadcasting operations.
 *
 * Covers various broadcast shape combos for binary ufuncs.
 */
const vitest_1 = require("vitest");
const index_js_1 = require("../js/index.js");
// (N,) + scalar-like (1,)
const vec10k = (0, index_js_1.arange)(10000);
const scalar = (0, index_js_1.ones)([1]);
// (M, N) + (N,) — row broadcast
const mat100x100 = (0, index_js_1.arange)(10000).reshape([100, 100]);
const row100 = (0, index_js_1.arange)(100);
// (M, N) + (M, 1) — column broadcast
const col100 = (0, index_js_1.arange)(100).reshape([100, 1]);
// (M, 1, P) + (1, N, 1) — 3D broadcast
const a3d = (0, index_js_1.arange)(1000).reshape([10, 1, 100]);
const b3d = (0, index_js_1.ones)([1, 10, 1]);
(0, vitest_1.describe)('Broadcasting — add (N,) + (1,)', () => {
    (0, vitest_1.bench)('10K + scalar', () => {
        (0, index_js_1.add)(vec10k, scalar);
    });
});
(0, vitest_1.describe)('Broadcasting — add (M,N) + (N,)', () => {
    (0, vitest_1.bench)('100×100 + (100,)', () => {
        (0, index_js_1.add)(mat100x100, row100);
    });
});
(0, vitest_1.describe)('Broadcasting — add (M,N) + (M,1)', () => {
    (0, vitest_1.bench)('100×100 + (100,1)', () => {
        (0, index_js_1.add)(mat100x100, col100);
    });
});
(0, vitest_1.describe)('Broadcasting — multiply 3D', () => {
    (0, vitest_1.bench)('(10,1,100) × (1,10,1)', () => {
        (0, index_js_1.multiply)(a3d, b3d);
    });
});
//# sourceMappingURL=broadcasting.bench.js.map