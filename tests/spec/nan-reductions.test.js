"use strict";
/**
 * NaN-aware reduction tests for ndarx.
 *
 * Tests nansumAll/Axis, nanmeanAll/Axis, nanminAll/Axis, nanmaxAll/Axis.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const index_js_1 = require("../../index.js");
/** Helper: read all elements as flat f64 array */
function items(a) {
    return a.toF64Array();
}
(0, vitest_1.describe)('NaN-aware reductions', () => {
    (0, vitest_1.describe)('nansumAll', () => {
        (0, vitest_1.it)('should skip NaN values', () => {
            const a = (0, index_js_1.array)([1, NaN, 3], [3]);
            (0, vitest_1.expect)(a.nansumAll()).toBe(4);
        });
        (0, vitest_1.it)('should work with no NaN values', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3]);
            (0, vitest_1.expect)(a.nansumAll()).toBe(6);
        });
        (0, vitest_1.it)('should return 0 for all-NaN array', () => {
            const a = (0, index_js_1.array)([NaN, NaN], [2]);
            (0, vitest_1.expect)(a.nansumAll()).toBe(0);
        });
        (0, vitest_1.it)('should return 0 for empty array', () => {
            const a = (0, index_js_1.zeros)([0]);
            (0, vitest_1.expect)(a.nansumAll()).toBe(0);
        });
        (0, vitest_1.it)('should work on 2D array', () => {
            const a = (0, index_js_1.array)([1, NaN, 3, 4, NaN, 6], [2, 3]);
            (0, vitest_1.expect)(a.nansumAll()).toBe(14);
        });
        (0, vitest_1.it)('should return 0 for scalar NaN', () => {
            const a = (0, index_js_1.array)([NaN], []);
            (0, vitest_1.expect)(a.nansumAll()).toBe(0);
        });
    });
    (0, vitest_1.describe)('nansumAxis', () => {
        (0, vitest_1.it)('should skip NaN along axis', () => {
            const a = (0, index_js_1.array)([1, NaN, 3, NaN, 5, 6], [2, 3]);
            const r = a.nansumAxis(1);
            (0, vitest_1.expect)(r.shape).toEqual([2]);
            const vals = items(r);
            (0, vitest_1.expect)(vals[0]).toBe(4); // 1 + 3
            (0, vitest_1.expect)(vals[1]).toBe(11); // 5 + 6
        });
        (0, vitest_1.it)('should support keepdims', () => {
            const a = (0, index_js_1.array)([1, NaN, 3, 4, 5, 6], [2, 3]);
            const r = a.nansumAxis(1, true);
            (0, vitest_1.expect)(r.shape).toEqual([2, 1]);
        });
    });
    (0, vitest_1.describe)('nanmeanAll', () => {
        (0, vitest_1.it)('should compute mean ignoring NaN', () => {
            const a = (0, index_js_1.array)([1, NaN, 3], [3]);
            (0, vitest_1.expect)(a.nanmeanAll()).toBe(2); // (1+3)/2
        });
        (0, vitest_1.it)('should return NaN for all-NaN array', () => {
            const a = (0, index_js_1.array)([NaN, NaN], [2]);
            (0, vitest_1.expect)(a.nanmeanAll()).toBeNaN();
        });
        (0, vitest_1.it)('should work with no NaN values', () => {
            const a = (0, index_js_1.array)([2, 4, 6], [3]);
            (0, vitest_1.expect)(a.nanmeanAll()).toBe(4);
        });
        (0, vitest_1.it)('should return NaN on empty array', () => {
            const a = (0, index_js_1.zeros)([0]);
            (0, vitest_1.expect)(a.nanmeanAll()).toBeNaN();
        });
    });
    (0, vitest_1.describe)('nanmeanAxis', () => {
        (0, vitest_1.it)('should compute mean ignoring NaN along axis', () => {
            const a = (0, index_js_1.array)([1, NaN, 3, 4, 5, 6], [2, 3]);
            const r = a.nanmeanAxis(1);
            (0, vitest_1.expect)(r.shape).toEqual([2]);
            const vals = items(r);
            (0, vitest_1.expect)(vals[0]).toBe(2); // (1+3)/2
            (0, vitest_1.expect)(vals[1]).toBe(5); // (4+5+6)/3
        });
        (0, vitest_1.it)('should return NaN for empty slices', () => {
            const a = (0, index_js_1.zeros)([2, 0]);
            const r = a.nanmeanAxis(1);
            const vals = items(r);
            (0, vitest_1.expect)(vals[0]).toBeNaN();
            (0, vitest_1.expect)(vals[1]).toBeNaN();
        });
    });
    (0, vitest_1.describe)('nanminAll', () => {
        (0, vitest_1.it)('should find min ignoring NaN', () => {
            const a = (0, index_js_1.array)([3, NaN, 1], [3]);
            (0, vitest_1.expect)(a.nanminAll()).toBe(1);
        });
        (0, vitest_1.it)('should return NaN for all-NaN array', () => {
            const a = (0, index_js_1.array)([NaN, NaN], [2]);
            (0, vitest_1.expect)(a.nanminAll()).toBeNaN();
        });
        (0, vitest_1.it)('should work with no NaN values', () => {
            const a = (0, index_js_1.array)([3, 1, 4], [3]);
            (0, vitest_1.expect)(a.nanminAll()).toBe(1);
        });
        (0, vitest_1.it)('should error on empty array', () => {
            const a = (0, index_js_1.zeros)([0]);
            (0, vitest_1.expect)(() => a.nanminAll()).toThrow();
        });
    });
    (0, vitest_1.describe)('nanminAxis', () => {
        (0, vitest_1.it)('should find min ignoring NaN along axis', () => {
            const a = (0, index_js_1.array)([1, NaN, 3, 4, 5, 6], [2, 3]);
            const r = a.nanminAxis(1);
            (0, vitest_1.expect)(r.shape).toEqual([2]);
            const vals = items(r);
            (0, vitest_1.expect)(vals[0]).toBe(1);
            (0, vitest_1.expect)(vals[1]).toBe(4);
        });
        (0, vitest_1.it)('should return NaN for all-NaN row', () => {
            const a = (0, index_js_1.array)([NaN, NaN, NaN, 4, 5, 6], [2, 3]);
            const r = a.nanminAxis(1);
            const vals = items(r);
            (0, vitest_1.expect)(vals[0]).toBeNaN(); // all NaN row
            (0, vitest_1.expect)(vals[1]).toBe(4);
        });
    });
    (0, vitest_1.describe)('nanmaxAll', () => {
        (0, vitest_1.it)('should find max ignoring NaN', () => {
            const a = (0, index_js_1.array)([3, NaN, 1], [3]);
            (0, vitest_1.expect)(a.nanmaxAll()).toBe(3);
        });
        (0, vitest_1.it)('should return NaN for all-NaN array', () => {
            const a = (0, index_js_1.array)([NaN, NaN], [2]);
            (0, vitest_1.expect)(a.nanmaxAll()).toBeNaN();
        });
        (0, vitest_1.it)('should work with no NaN values', () => {
            const a = (0, index_js_1.array)([3, 1, 4], [3]);
            (0, vitest_1.expect)(a.nanmaxAll()).toBe(4);
        });
        (0, vitest_1.it)('should error on empty array', () => {
            const a = (0, index_js_1.zeros)([0]);
            (0, vitest_1.expect)(() => a.nanmaxAll()).toThrow();
        });
    });
    (0, vitest_1.describe)('nanmaxAxis', () => {
        (0, vitest_1.it)('should find max ignoring NaN along axis', () => {
            const a = (0, index_js_1.array)([1, NaN, 3, 4, 5, 6], [2, 3]);
            const r = a.nanmaxAxis(1);
            (0, vitest_1.expect)(r.shape).toEqual([2]);
            const vals = items(r);
            (0, vitest_1.expect)(vals[0]).toBe(3);
            (0, vitest_1.expect)(vals[1]).toBe(6);
        });
        (0, vitest_1.it)('should support keepdims', () => {
            const a = (0, index_js_1.array)([1, NaN, 3, 4, 5, 6], [2, 3]);
            const r = a.nanmaxAxis(1, true);
            (0, vitest_1.expect)(r.shape).toEqual([2, 1]);
        });
    });
    (0, vitest_1.describe)('NaN-aware reductions on transposed arrays', () => {
        (0, vitest_1.it)('nansum on transposed', () => {
            const a = (0, index_js_1.array)([1, NaN, 3, 4], [2, 2]);
            const t = a.T; // [[1,3],[NaN,4]]
            (0, vitest_1.expect)(t.nansumAll()).toBe(8);
        });
        (0, vitest_1.it)('nanmin on transposed', () => {
            const a = (0, index_js_1.array)([5, NaN, 1, 3], [2, 2]);
            const t = a.T;
            (0, vitest_1.expect)(t.nanminAll()).toBe(1);
        });
    });
    (0, vitest_1.describe)('NaN-aware reductions on sliced arrays', () => {
        (0, vitest_1.it)('nansum on sliced array', () => {
            const a = (0, index_js_1.array)([1, NaN, 3, 4, NaN], [5]);
            const s = a.sliceAxis(0, 0, 3);
            (0, vitest_1.expect)(s.nansumAll()).toBe(4); // 1 + 3
        });
    });
    (0, vitest_1.describe)('NaN-aware reductions with integer dtypes', () => {
        (0, vitest_1.it)('nansum on int32 (no NaN possible)', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3], 'int32');
            (0, vitest_1.expect)(a.nansumAll()).toBe(6);
        });
    });
    (0, vitest_1.describe)('NaN-aware reductions on 0-d arrays', () => {
        (0, vitest_1.it)('nanmaxAll on 0-d NaN returns NaN', () => {
            const a = (0, index_js_1.array)([NaN], []);
            (0, vitest_1.expect)(a.nanmaxAll()).toBeNaN();
        });
        (0, vitest_1.it)('nanmeanAll on 0-d NaN returns NaN', () => {
            const a = (0, index_js_1.array)([NaN], []);
            (0, vitest_1.expect)(a.nanmeanAll()).toBeNaN();
        });
        (0, vitest_1.it)('nanmaxAll on 0-d non-NaN returns value', () => {
            const a = (0, index_js_1.array)([7], []);
            (0, vitest_1.expect)(a.nanmaxAll()).toBe(7);
        });
        (0, vitest_1.it)('nanmeanAll on 0-d non-NaN returns value', () => {
            const a = (0, index_js_1.array)([5], []);
            (0, vitest_1.expect)(a.nanmeanAll()).toBe(5);
        });
        (0, vitest_1.it)('nanminAll on 0-d non-NaN returns value', () => {
            const a = (0, index_js_1.array)([3], []);
            (0, vitest_1.expect)(a.nanminAll()).toBe(3);
        });
    });
});
//# sourceMappingURL=nan-reductions.test.js.map