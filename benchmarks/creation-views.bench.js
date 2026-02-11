"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * Benchmarks: Array creation, slicing, transpose, reshape, and FFI overhead.
 *
 * Covers:
 * - Creation functions (zeros, ones, arange, linspace, array)
 * - View operations (transpose, reshape, sliceAxis)
 * - Small-array FFI overhead (critical: shows where native < pure JS)
 * - Copy operations (copy, flatten, astype)
 */
const vitest_1 = require("vitest");
const index_js_1 = require("../js/index.js");
// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Creation — zeros', () => {
    (0, vitest_1.bench)('10 elements', () => {
        (0, index_js_1.zeros)([10]);
    });
    (0, vitest_1.bench)('1K elements', () => {
        (0, index_js_1.zeros)([1000]);
    });
    (0, vitest_1.bench)('1M elements', () => {
        (0, index_js_1.zeros)([1_000_000]);
    });
});
(0, vitest_1.describe)('Creation — arange', () => {
    (0, vitest_1.bench)('10 elements', () => {
        (0, index_js_1.arange)(10);
    });
    (0, vitest_1.bench)('1K elements', () => {
        (0, index_js_1.arange)(1000);
    });
    (0, vitest_1.bench)('1M elements', () => {
        (0, index_js_1.arange)(1_000_000);
    });
});
(0, vitest_1.describe)('Creation — linspace', () => {
    (0, vitest_1.bench)('10 elements', () => {
        (0, index_js_1.linspace)(0, 1, 10);
    });
    (0, vitest_1.bench)('1K elements', () => {
        (0, index_js_1.linspace)(0, 1, 1000);
    });
    (0, vitest_1.bench)('1M elements', () => {
        (0, index_js_1.linspace)(0, 1, 1_000_000);
    });
});
(0, vitest_1.describe)('Creation — array (from JS data)', () => {
    const data10 = Array.from({ length: 10 }, (_, i) => i);
    const data1k = Array.from({ length: 1000 }, (_, i) => i);
    const data100k = Array.from({ length: 100_000 }, (_, i) => i);
    (0, vitest_1.bench)('10 elements', () => {
        (0, index_js_1.array)(data10, [10]);
    });
    (0, vitest_1.bench)('1K elements', () => {
        (0, index_js_1.array)(data1k, [1000]);
    });
    (0, vitest_1.bench)('100K elements', () => {
        (0, index_js_1.array)(data100k, [100_000]);
    });
});
// ---------------------------------------------------------------------------
// Small-array FFI overhead (the "honesty" benchmark)
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('FFI overhead — tiny arrays', () => {
    (0, vitest_1.bench)('zeros([1])', () => {
        (0, index_js_1.zeros)([1]);
    });
    (0, vitest_1.bench)('zeros([])', () => {
        (0, index_js_1.zeros)([]);
    });
    (0, vitest_1.bench)('arange(1)', () => {
        (0, index_js_1.arange)(1);
    });
    (0, vitest_1.bench)('full([], 42)', () => {
        (0, index_js_1.full)([], 42);
    });
});
(0, vitest_1.describe)('FFI overhead — property access on small array', () => {
    const small = (0, index_js_1.arange)(10);
    (0, vitest_1.bench)('shape getter', () => {
        void small.shape;
    });
    (0, vitest_1.bench)('dtype getter', () => {
        void small.dtype;
    });
    (0, vitest_1.bench)('size getter', () => {
        void small.size;
    });
    (0, vitest_1.bench)('item([0])', () => {
        small.item([0]);
    });
});
// ---------------------------------------------------------------------------
// View operations (zero-copy)
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('View — transpose', () => {
    const mat = (0, index_js_1.arange)(10000).reshape([100, 100]);
    (0, vitest_1.bench)('100×100', () => {
        void mat.T;
    });
});
(0, vitest_1.describe)('View — reshape', () => {
    const arr = (0, index_js_1.arange)(10000);
    (0, vitest_1.bench)('10K → 100×100', () => {
        arr.reshape([100, 100]);
    });
    (0, vitest_1.bench)('10K → 10×10×100', () => {
        arr.reshape([10, 10, 100]);
    });
});
(0, vitest_1.describe)('View — sliceAxis', () => {
    const arr = (0, index_js_1.arange)(100000);
    (0, vitest_1.bench)('100K[::2]', () => {
        arr.sliceAxis(0, null, null, 2);
    });
    (0, vitest_1.bench)('100K[1000:2000]', () => {
        arr.sliceAxis(0, 1000, 2000);
    });
});
// ---------------------------------------------------------------------------
// Copy operations
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Copy — copy()', () => {
    const arr1k = (0, index_js_1.arange)(1000);
    const arr1m = (0, index_js_1.arange)(1_000_000);
    (0, vitest_1.bench)('1K', () => {
        arr1k.copy();
    });
    (0, vitest_1.bench)('1M', () => {
        arr1m.copy();
    });
});
(0, vitest_1.describe)('Copy — flatten()', () => {
    const mat = (0, index_js_1.arange)(10000).reshape([100, 100]).T;
    (0, vitest_1.bench)('100×100 transposed', () => {
        mat.flatten();
    });
});
(0, vitest_1.describe)('Copy — astype float64→int32', () => {
    const arr = (0, index_js_1.arange)(10000);
    (0, vitest_1.bench)('10K', () => {
        arr.astype('int32');
    });
});
//# sourceMappingURL=creation-views.bench.js.map