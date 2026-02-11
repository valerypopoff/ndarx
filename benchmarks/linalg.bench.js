"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * Benchmarks: Linear algebra operations (dot, matmul).
 *
 * Covers: 1D dot, 2D matmul at various matrix sizes
 * Sizes: 10×10 to 1000×1000
 */
const vitest_1 = require("vitest");
const index_js_1 = require("../js/index.js");
// 1D vectors
const vec100 = (0, index_js_1.arange)(100);
const vec1000 = (0, index_js_1.arange)(1000);
const vec10000 = (0, index_js_1.arange)(10000);
// 2D matrices
const mat10 = (0, index_js_1.arange)(100).reshape([10, 10]);
const mat50 = (0, index_js_1.arange)(2500).reshape([50, 50]);
const mat100 = (0, index_js_1.arange)(10000).reshape([100, 100]);
const mat500 = (0, index_js_1.arange)(250000).reshape([500, 500]);
const mat1000 = (0, index_js_1.arange)(1000000).reshape([1000, 1000]);
(0, vitest_1.describe)('dot — 1D inner product', () => {
    (0, vitest_1.bench)('100', () => {
        (0, index_js_1.dot)(vec100, vec100);
    });
    (0, vitest_1.bench)('1K', () => {
        (0, index_js_1.dot)(vec1000, vec1000);
    });
    (0, vitest_1.bench)('10K', () => {
        (0, index_js_1.dot)(vec10000, vec10000);
    });
});
(0, vitest_1.describe)('matmul — 2D × 2D', () => {
    (0, vitest_1.bench)('10×10', () => {
        (0, index_js_1.matmul)(mat10, mat10);
    });
    (0, vitest_1.bench)('50×50', () => {
        (0, index_js_1.matmul)(mat50, mat50);
    });
    (0, vitest_1.bench)('100×100', () => {
        (0, index_js_1.matmul)(mat100, mat100);
    });
    (0, vitest_1.bench)('500×500', () => {
        (0, index_js_1.matmul)(mat500, mat500);
    });
});
(0, vitest_1.describe)('matmul — large (1000×1000)', () => {
    (0, vitest_1.bench)('1000×1000', () => {
        (0, index_js_1.matmul)(mat1000, mat1000);
    });
});
(0, vitest_1.describe)('dot — 2D × 1D (matrix-vector)', () => {
    (0, vitest_1.bench)('100×100 · 100', () => {
        (0, index_js_1.dot)(mat100, vec100);
    });
    (0, vitest_1.bench)('500×500 · 500', () => {
        const v = (0, index_js_1.arange)(500);
        (0, index_js_1.dot)(mat500, v);
    });
});
//# sourceMappingURL=linalg.bench.js.map