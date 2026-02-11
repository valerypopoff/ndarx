"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * Benchmarks: Indexing and advanced indexing operations.
 *
 * Covers: getItem (string-based), booleanMask, take
 */
const vitest_1 = require("vitest");
const index_js_1 = require("../js/index.js");
const arr1d = (0, index_js_1.arange)(100000);
const arr2d = (0, index_js_1.arange)(10000).reshape([100, 100]);
(0, vitest_1.describe)('Indexing — getItem string (basic slice)', () => {
    (0, vitest_1.bench)('1D[::2] on 100K', () => {
        arr1d.getItem('::2');
    });
    (0, vitest_1.bench)('2D[10:50, 20:80] on 100×100', () => {
        arr2d.getItem('10:50, 20:80');
    });
    (0, vitest_1.bench)('2D[..., 0] on 100×100', () => {
        arr2d.getItem('..., 0');
    });
});
(0, vitest_1.describe)('Indexing — booleanMask', () => {
    // Create a bool mask (every other element)
    const mask1k = (0, index_js_1.array)(Array.from({ length: 1000 }, (_, i) => (i % 2 === 0 ? 1 : 0)), [1000], 'bool');
    const src1k = (0, index_js_1.arange)(1000);
    const mask10k = (0, index_js_1.array)(Array.from({ length: 10000 }, (_, i) => (i % 3 === 0 ? 1 : 0)), [10000], 'bool');
    const src10k = (0, index_js_1.arange)(10000);
    (0, vitest_1.bench)('1K elements, 50% true', () => {
        src1k.booleanMask(mask1k);
    });
    (0, vitest_1.bench)('10K elements, 33% true', () => {
        src10k.booleanMask(mask10k);
    });
});
(0, vitest_1.describe)('Indexing — take', () => {
    const indices100 = Array.from({ length: 100 }, (_, i) => i * 10);
    const indices1k = Array.from({ length: 1000 }, (_, i) => i);
    (0, vitest_1.bench)('take 100 from 100K', () => {
        arr1d.take(indices100, 0);
    });
    (0, vitest_1.bench)('take 1K from 100K', () => {
        arr1d.take(indices1k, 0);
    });
});
//# sourceMappingURL=indexing.bench.js.map