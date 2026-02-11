"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * Benchmarks: Elementwise operations at various array sizes.
 *
 * Covers: add, multiply, power, sqrt, abs, negative
 * Sizes: 1K, 100K, 10M elements
 */
const vitest_1 = require("vitest");
const index_js_1 = require("../js/index.js");
// Pre-allocate arrays at each size tier
const sizes = [1_000, 100_000, 10_000_000];
const labels = ['1K', '100K', '10M'];
const arrays = sizes.map((n) => ({
    a: (0, index_js_1.arange)(n),
    b: (0, index_js_1.ones)([n]),
}));
(0, vitest_1.describe)('Elementwise — add (array + array)', () => {
    for (let i = 0; i < sizes.length; i++) {
        (0, vitest_1.bench)(labels[i], () => {
            (0, index_js_1.add)(arrays[i].a, arrays[i].b);
        });
    }
});
(0, vitest_1.describe)('Elementwise — addScalar (array + scalar)', () => {
    for (let i = 0; i < sizes.length; i++) {
        (0, vitest_1.bench)(labels[i], () => {
            (0, index_js_1.addScalar)(arrays[i].a, 1.0);
        });
    }
});
(0, vitest_1.describe)('Elementwise — multiply (array × array)', () => {
    for (let i = 0; i < sizes.length; i++) {
        (0, vitest_1.bench)(labels[i], () => {
            (0, index_js_1.multiply)(arrays[i].a, arrays[i].b);
        });
    }
});
(0, vitest_1.describe)('Elementwise — power (array ** scalar)', () => {
    for (let i = 0; i < sizes.length; i++) {
        (0, vitest_1.bench)(labels[i], () => {
            (0, index_js_1.powerScalar)(arrays[i].a, 2);
        });
    }
});
(0, vitest_1.describe)('Elementwise — sqrt', () => {
    for (let i = 0; i < sizes.length; i++) {
        (0, vitest_1.bench)(labels[i], () => {
            (0, index_js_1.sqrt)(arrays[i].a);
        });
    }
});
(0, vitest_1.describe)('Elementwise — abs', () => {
    for (let i = 0; i < sizes.length; i++) {
        (0, vitest_1.bench)(labels[i], () => {
            (0, index_js_1.abs)(arrays[i].a);
        });
    }
});
(0, vitest_1.describe)('Elementwise — negative', () => {
    for (let i = 0; i < sizes.length; i++) {
        (0, vitest_1.bench)(labels[i], () => {
            (0, index_js_1.negative)(arrays[i].a);
        });
    }
});
//# sourceMappingURL=elementwise.bench.js.map