"use strict";
/**
 * Ufunc (elementwise operation) tests for ndarx.
 *
 * Tests binary ops (add, subtract, multiply, divide, power),
 * unary ops (negative, abs, sqrt, exp, log),
 * comparison ops (equal, notEqual, less, lessEqual, greater, greaterEqual),
 * and scalar variants — all with broadcasting and dtype promotion.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const index_js_1 = require("../../index.js");
/** Helper: read all elements as flat f64 array */
function items(a) {
    return a.toF64Array();
}
(0, vitest_1.describe)('Binary ufuncs', () => {
    (0, vitest_1.describe)('add', () => {
        (0, vitest_1.it)('should add two 1D arrays element-wise', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3]);
            const b = (0, index_js_1.array)([4, 5, 6], [3]);
            const c = (0, index_js_1.add)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([3]);
            (0, vitest_1.expect)(items(c)).toEqual([5, 7, 9]);
        });
        (0, vitest_1.it)('should add 2D arrays', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            const b = (0, index_js_1.array)([10, 20, 30, 40, 50, 60], [2, 3]);
            const c = (0, index_js_1.add)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 3]);
            (0, vitest_1.expect)(items(c)).toEqual([11, 22, 33, 44, 55, 66]);
        });
        (0, vitest_1.it)('should broadcast (2,3) + (3,)', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            const b = (0, index_js_1.array)([10, 20, 30], [3]);
            const c = (0, index_js_1.add)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 3]);
            (0, vitest_1.expect)(items(c)).toEqual([11, 22, 33, 14, 25, 36]);
        });
        (0, vitest_1.it)('should broadcast (3,1) + (1,3)', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3, 1]);
            const b = (0, index_js_1.array)([10, 20, 30], [1, 3]);
            const c = (0, index_js_1.add)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([3, 3]);
            (0, vitest_1.expect)(items(c)).toEqual([11, 21, 31, 12, 22, 32, 13, 23, 33]);
        });
        (0, vitest_1.it)('should handle 0-d arrays', () => {
            const a = (0, index_js_1.array)([5], []);
            const b = (0, index_js_1.array)([3], []);
            const c = (0, index_js_1.add)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([]);
            (0, vitest_1.expect)(c.item([])).toBe(8);
        });
        (0, vitest_1.it)('should handle empty arrays', () => {
            const a = (0, index_js_1.zeros)([0]);
            const b = (0, index_js_1.zeros)([0]);
            const c = (0, index_js_1.add)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([0]);
            (0, vitest_1.expect)(c.size).toBe(0);
        });
        (0, vitest_1.it)('should promote dtypes (int32 + float64 -> float64)', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3], 'int32');
            const b = (0, index_js_1.array)([0.5, 1.5, 2.5], [3]);
            const c = (0, index_js_1.add)(a, b);
            (0, vitest_1.expect)(c.dtype).toBe('float64');
        });
    });
    (0, vitest_1.describe)('addScalar', () => {
        (0, vitest_1.it)('should add a scalar to each element', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3]);
            const c = (0, index_js_1.addScalar)(a, 10);
            (0, vitest_1.expect)(items(c)).toEqual([11, 12, 13]);
        });
        (0, vitest_1.it)('should preserve int dtype for integer-like scalar', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3], 'int32');
            const c = (0, index_js_1.addScalar)(a, 10);
            (0, vitest_1.expect)(c.dtype).toBe('int32');
        });
        (0, vitest_1.it)('should promote to float64 for fractional scalar', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3], 'int32');
            const c = (0, index_js_1.addScalar)(a, 0.5);
            (0, vitest_1.expect)(c.dtype).toBe('float64');
        });
    });
    (0, vitest_1.describe)('subtract', () => {
        (0, vitest_1.it)('should subtract element-wise', () => {
            const a = (0, index_js_1.array)([10, 20, 30], [3]);
            const b = (0, index_js_1.array)([1, 2, 3], [3]);
            const c = (0, index_js_1.subtract)(a, b);
            (0, vitest_1.expect)(items(c)).toEqual([9, 18, 27]);
        });
    });
    (0, vitest_1.describe)('multiply', () => {
        (0, vitest_1.it)('should multiply element-wise', () => {
            const a = (0, index_js_1.array)([2, 3, 4], [3]);
            const b = (0, index_js_1.array)([5, 6, 7], [3]);
            const c = (0, index_js_1.multiply)(a, b);
            (0, vitest_1.expect)(items(c)).toEqual([10, 18, 28]);
        });
        (0, vitest_1.it)('should multiply with scalar', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3]);
            const c = (0, index_js_1.multiplyScalar)(a, 3);
            (0, vitest_1.expect)(items(c)).toEqual([3, 6, 9]);
        });
    });
    (0, vitest_1.describe)('divide', () => {
        (0, vitest_1.it)('should divide element-wise', () => {
            const a = (0, index_js_1.array)([10, 20, 30], [3]);
            const b = (0, index_js_1.array)([2, 5, 6], [3]);
            const c = (0, index_js_1.divide)(a, b);
            (0, vitest_1.expect)(items(c)).toEqual([5, 4, 5]);
        });
        (0, vitest_1.it)('should handle division by zero (Infinity)', () => {
            const a = (0, index_js_1.array)([1, 0, -1], [3]);
            const b = (0, index_js_1.array)([0, 0, 0], [3]);
            const c = (0, index_js_1.divide)(a, b);
            const vals = items(c);
            (0, vitest_1.expect)(vals[0]).toBe(Infinity);
            (0, vitest_1.expect)(vals[2]).toBe(-Infinity);
        });
        (0, vitest_1.it)('should divide by scalar', () => {
            const a = (0, index_js_1.array)([10, 20, 30], [3]);
            const c = (0, index_js_1.divideScalar)(a, 10);
            (0, vitest_1.expect)(items(c)).toEqual([1, 2, 3]);
        });
    });
    (0, vitest_1.describe)('power', () => {
        (0, vitest_1.it)('should compute element-wise power', () => {
            const a = (0, index_js_1.array)([2, 3, 4], [3]);
            const b = (0, index_js_1.array)([3, 2, 0.5], [3]);
            const c = (0, index_js_1.power)(a, b);
            const vals = items(c);
            (0, vitest_1.expect)(vals[0]).toBeCloseTo(8, 10);
            (0, vitest_1.expect)(vals[1]).toBeCloseTo(9, 10);
            (0, vitest_1.expect)(vals[2]).toBeCloseTo(2, 10);
        });
        (0, vitest_1.it)('should compute power with scalar', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [4]);
            const c = (0, index_js_1.powerScalar)(a, 2);
            (0, vitest_1.expect)(items(c)).toEqual([1, 4, 9, 16]);
        });
    });
});
(0, vitest_1.describe)('Unary ufuncs', () => {
    (0, vitest_1.describe)('negative', () => {
        (0, vitest_1.it)('should negate element-wise', () => {
            const a = (0, index_js_1.array)([1, -2, 3, 0], [4]);
            const c = (0, index_js_1.negative)(a);
            (0, vitest_1.expect)(items(c)).toEqual([-1, 2, -3, -0]);
        });
        (0, vitest_1.it)('should preserve dtype', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3], 'int32');
            const c = (0, index_js_1.negative)(a);
            (0, vitest_1.expect)(c.dtype).toBe('int32');
        });
        (0, vitest_1.it)('should handle 0-d', () => {
            const a = (0, index_js_1.array)([5], []);
            const c = (0, index_js_1.negative)(a);
            (0, vitest_1.expect)(c.item([])).toBe(-5);
        });
    });
    (0, vitest_1.describe)('abs', () => {
        (0, vitest_1.it)('should compute absolute value', () => {
            const a = (0, index_js_1.array)([-3, -1, 0, 2, 5], [5]);
            const c = (0, index_js_1.abs)(a);
            (0, vitest_1.expect)(items(c)).toEqual([3, 1, 0, 2, 5]);
        });
    });
    (0, vitest_1.describe)('sqrt', () => {
        (0, vitest_1.it)('should compute square root', () => {
            const a = (0, index_js_1.array)([0, 1, 4, 9, 16], [5]);
            const c = (0, index_js_1.sqrt)(a);
            (0, vitest_1.expect)(items(c)).toEqual([0, 1, 2, 3, 4]);
        });
        (0, vitest_1.it)('should promote int to float64', () => {
            const a = (0, index_js_1.array)([4, 9], [2], 'int32');
            const c = (0, index_js_1.sqrt)(a);
            (0, vitest_1.expect)(c.dtype).toBe('float64');
        });
    });
    (0, vitest_1.describe)('exp and log', () => {
        (0, vitest_1.it)('should round-trip exp(log(x)) ≈ x', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5], [5]);
            const e = (0, index_js_1.exp)(a);
            const l = (0, index_js_1.log)(e);
            const vals = items(l);
            for (let i = 0; i < 5; i++) {
                (0, vitest_1.expect)(vals[i]).toBeCloseTo(i + 1, 10);
            }
        });
        (0, vitest_1.it)('exp(0) = 1', () => {
            const a = (0, index_js_1.array)([0], [1]);
            const c = (0, index_js_1.exp)(a);
            (0, vitest_1.expect)(items(c)[0]).toBeCloseTo(1, 10);
        });
        (0, vitest_1.it)('log(1) = 0', () => {
            const a = (0, index_js_1.array)([1], [1]);
            const c = (0, index_js_1.log)(a);
            (0, vitest_1.expect)(items(c)[0]).toBeCloseTo(0, 10);
        });
    });
});
(0, vitest_1.describe)('NaN handling in ufuncs', () => {
    (0, vitest_1.it)('add should propagate NaN', () => {
        const a = (0, index_js_1.array)([1, NaN, 3], [3]);
        const b = (0, index_js_1.array)([4, 5, 6], [3]);
        const c = (0, index_js_1.add)(a, b);
        const vals = items(c);
        (0, vitest_1.expect)(vals[0]).toBe(5);
        (0, vitest_1.expect)(vals[1]).toBeNaN();
        (0, vitest_1.expect)(vals[2]).toBe(9);
    });
    (0, vitest_1.it)('multiply NaN * 0 should be NaN', () => {
        const a = (0, index_js_1.array)([NaN], [1]);
        const b = (0, index_js_1.array)([0], [1]);
        const c = (0, index_js_1.multiply)(a, b);
        (0, vitest_1.expect)(items(c)[0]).toBeNaN();
    });
    (0, vitest_1.it)('0/0 should be NaN', () => {
        const a = (0, index_js_1.array)([0], [1]);
        const b = (0, index_js_1.array)([0], [1]);
        const c = (0, index_js_1.divide)(a, b);
        (0, vitest_1.expect)(items(c)[0]).toBeNaN();
    });
    (0, vitest_1.it)('sqrt(-1) should be NaN', () => {
        const a = (0, index_js_1.array)([-1, 4], [2]);
        const c = (0, index_js_1.sqrt)(a);
        const vals = items(c);
        (0, vitest_1.expect)(vals[0]).toBeNaN();
        (0, vitest_1.expect)(vals[1]).toBe(2);
    });
    (0, vitest_1.it)('log(0) should be -Infinity', () => {
        const a = (0, index_js_1.array)([0], [1]);
        const c = (0, index_js_1.log)(a);
        (0, vitest_1.expect)(items(c)[0]).toBe(-Infinity);
    });
    (0, vitest_1.it)('log(-1) should be NaN', () => {
        const a = (0, index_js_1.array)([-1], [1]);
        const c = (0, index_js_1.log)(a);
        (0, vitest_1.expect)(items(c)[0]).toBeNaN();
    });
});
(0, vitest_1.describe)('Ufuncs on non-contiguous arrays', () => {
    (0, vitest_1.it)('add on transposed arrays', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const t = a.T; // shape (3,2)
        const b = (0, index_js_1.array)([10, 20, 30, 40, 50, 60], [3, 2]);
        const c = (0, index_js_1.add)(t, b);
        (0, vitest_1.expect)(c.shape).toEqual([3, 2]);
        // t = [[1,4],[2,5],[3,6]], b = [[10,20],[30,40],[50,60]]
        (0, vitest_1.expect)(items(c)).toEqual([11, 24, 32, 45, 53, 66]);
    });
    (0, vitest_1.it)('negative on transposed array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
        const t = a.T; // [[1,3],[2,4]]
        const c = (0, index_js_1.negative)(t);
        (0, vitest_1.expect)(items(c)).toEqual([-1, -3, -2, -4]);
    });
    (0, vitest_1.it)('add on sliced array', () => {
        const a = (0, index_js_1.array)([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [10]);
        const s = a.sliceAxis(0, 0, 5); // [0,1,2,3,4]
        const b = (0, index_js_1.array)([10, 20, 30, 40, 50], [5]);
        const c = (0, index_js_1.add)(s, b);
        (0, vitest_1.expect)(items(c)).toEqual([10, 21, 32, 43, 54]);
    });
});
(0, vitest_1.describe)('Comparison ufuncs', () => {
    (0, vitest_1.describe)('equal', () => {
        (0, vitest_1.it)('should return bool array', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3]);
            const b = (0, index_js_1.array)([1, 0, 3], [3]);
            const c = (0, index_js_1.equal)(a, b);
            (0, vitest_1.expect)(c.dtype).toBe('bool');
            (0, vitest_1.expect)(items(c)).toEqual([1, 0, 1]);
        });
    });
    (0, vitest_1.describe)('notEqual', () => {
        (0, vitest_1.it)('should detect inequality', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3]);
            const b = (0, index_js_1.array)([1, 0, 3], [3]);
            const c = (0, index_js_1.notEqual)(a, b);
            (0, vitest_1.expect)(items(c)).toEqual([0, 1, 0]);
        });
    });
    (0, vitest_1.describe)('less', () => {
        (0, vitest_1.it)('should compare element-wise', () => {
            const a = (0, index_js_1.array)([1, 5, 3], [3]);
            const b = (0, index_js_1.array)([2, 3, 3], [3]);
            const c = (0, index_js_1.less)(a, b);
            (0, vitest_1.expect)(items(c)).toEqual([1, 0, 0]);
        });
    });
    (0, vitest_1.describe)('lessEqual', () => {
        (0, vitest_1.it)('should compare element-wise', () => {
            const a = (0, index_js_1.array)([1, 5, 3], [3]);
            const b = (0, index_js_1.array)([2, 3, 3], [3]);
            const c = (0, index_js_1.lessEqual)(a, b);
            (0, vitest_1.expect)(items(c)).toEqual([1, 0, 1]);
        });
    });
    (0, vitest_1.describe)('greater', () => {
        (0, vitest_1.it)('should compare element-wise', () => {
            const a = (0, index_js_1.array)([1, 5, 3], [3]);
            const b = (0, index_js_1.array)([2, 3, 3], [3]);
            const c = (0, index_js_1.greater)(a, b);
            (0, vitest_1.expect)(items(c)).toEqual([0, 1, 0]);
        });
        (0, vitest_1.it)('should broadcast comparisons', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            const b = (0, index_js_1.array)([2, 2, 2], [3]);
            const c = (0, index_js_1.greater)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 3]);
            (0, vitest_1.expect)(items(c)).toEqual([0, 0, 1, 1, 1, 1]);
        });
    });
    (0, vitest_1.describe)('greaterEqual', () => {
        (0, vitest_1.it)('should compare element-wise', () => {
            const a = (0, index_js_1.array)([1, 5, 3], [3]);
            const b = (0, index_js_1.array)([2, 3, 3], [3]);
            const c = (0, index_js_1.greaterEqual)(a, b);
            (0, vitest_1.expect)(items(c)).toEqual([0, 1, 1]);
        });
    });
    (0, vitest_1.describe)('NaN comparisons', () => {
        (0, vitest_1.it)('NaN == NaN should be false', () => {
            const a = (0, index_js_1.array)([NaN, 1], [2]);
            const b = (0, index_js_1.array)([NaN, 1], [2]);
            const c = (0, index_js_1.equal)(a, b);
            (0, vitest_1.expect)(items(c)).toEqual([0, 1]);
        });
        (0, vitest_1.it)('NaN < x should be false', () => {
            const a = (0, index_js_1.array)([NaN], [1]);
            const b = (0, index_js_1.array)([5], [1]);
            const c = (0, index_js_1.less)(a, b);
            (0, vitest_1.expect)(items(c)).toEqual([0]);
        });
        (0, vitest_1.it)('NaN > x should be false', () => {
            const a = (0, index_js_1.array)([NaN], [1]);
            const b = (0, index_js_1.array)([5], [1]);
            const c = (0, index_js_1.greater)(a, b);
            (0, vitest_1.expect)(items(c)).toEqual([0]);
        });
    });
    (0, vitest_1.describe)('Empty array ufuncs', () => {
        (0, vitest_1.it)('add on empty arrays', () => {
            const a = (0, index_js_1.zeros)([0]);
            const b = (0, index_js_1.zeros)([0]);
            const c = (0, index_js_1.add)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([0]);
            (0, vitest_1.expect)(c.size).toBe(0);
        });
        (0, vitest_1.it)('negative on empty array', () => {
            const a = (0, index_js_1.zeros)([0]);
            const c = (0, index_js_1.negative)(a);
            (0, vitest_1.expect)(c.shape).toEqual([0]);
            (0, vitest_1.expect)(c.size).toBe(0);
        });
        (0, vitest_1.it)('addScalar on empty array', () => {
            const a = (0, index_js_1.zeros)([0]);
            const c = (0, index_js_1.addScalar)(a, 5);
            (0, vitest_1.expect)(c.shape).toEqual([0]);
            (0, vitest_1.expect)(c.size).toBe(0);
        });
        (0, vitest_1.it)('equal on empty arrays', () => {
            const a = (0, index_js_1.zeros)([0]);
            const b = (0, index_js_1.zeros)([0]);
            const c = (0, index_js_1.equal)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([0]);
            (0, vitest_1.expect)(c.dtype).toBe('bool');
        });
    });
    (0, vitest_1.describe)('Comparison ufuncs on 0-d arrays', () => {
        (0, vitest_1.it)('equal on 0-d arrays', () => {
            const a = (0, index_js_1.array)([5], []);
            const b = (0, index_js_1.array)([5], []);
            const c = (0, index_js_1.equal)(a, b);
            (0, vitest_1.expect)(c.item([])).toBe(1);
        });
        (0, vitest_1.it)('less on 0-d arrays', () => {
            const a = (0, index_js_1.array)([3], []);
            const b = (0, index_js_1.array)([5], []);
            const c = (0, index_js_1.less)(a, b);
            (0, vitest_1.expect)(c.item([])).toBe(1);
        });
    });
    (0, vitest_1.describe)('Comparison ufuncs on transposed arrays', () => {
        (0, vitest_1.it)('equal on transposed 2D array', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
            const t = a.T;
            const b = (0, index_js_1.array)([1, 3, 2, 4], [2, 2]);
            const c = (0, index_js_1.equal)(t, b);
            (0, vitest_1.expect)(items(c)).toEqual([1, 1, 1, 1]);
        });
        (0, vitest_1.it)('less on transposed vs normal', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
            const t = a.T; // [[1,3],[2,4]]
            const b = (0, index_js_1.array)([2, 2, 2, 2], [2, 2]);
            const c = (0, index_js_1.less)(t, b);
            // t = [[1,3],[2,4]], b = [[2,2],[2,2]]
            // 1<2=true, 3<2=false, 2<2=false, 4<2=false
            (0, vitest_1.expect)(items(c)).toEqual([1, 0, 0, 0]);
        });
    });
    (0, vitest_1.describe)('Scalar ufunc variants', () => {
        (0, vitest_1.it)('subtractScalar basic', () => {
            const a = (0, index_js_1.array)([10, 20, 30], [3]);
            const c = (0, index_js_1.subtractScalar)(a, 5);
            (0, vitest_1.expect)(items(c)).toEqual([5, 15, 25]);
        });
        (0, vitest_1.it)('multiplyScalar basic', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3]);
            const c = (0, index_js_1.multiplyScalar)(a, 10);
            (0, vitest_1.expect)(items(c)).toEqual([10, 20, 30]);
        });
        (0, vitest_1.it)('divideScalar basic', () => {
            const a = (0, index_js_1.array)([10, 20, 30], [3]);
            const c = (0, index_js_1.divideScalar)(a, 10);
            (0, vitest_1.expect)(items(c)).toEqual([1, 2, 3]);
        });
        (0, vitest_1.it)('powerScalar basic', () => {
            const a = (0, index_js_1.array)([2, 3, 4], [3]);
            const c = (0, index_js_1.powerScalar)(a, 2);
            (0, vitest_1.expect)(items(c)).toEqual([4, 9, 16]);
        });
        (0, vitest_1.it)('addScalar with float promotes int32', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3], 'int32');
            const c = (0, index_js_1.addScalar)(a, 0.5);
            (0, vitest_1.expect)(c.dtype).toBe('float64');
        });
        (0, vitest_1.it)('addScalar with integer preserves int32', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3], 'int32');
            const c = (0, index_js_1.addScalar)(a, 1);
            (0, vitest_1.expect)(c.dtype).toBe('int32');
        });
    });
});
(0, vitest_1.describe)('Bug fix: negative on bool promotes to int8', () => {
    (0, vitest_1.it)('negative of bool array should produce int8', () => {
        const a = (0, index_js_1.array)([1, 0, 1], [3], 'bool');
        const c = (0, index_js_1.negative)(a);
        (0, vitest_1.expect)(c.dtype).toBe('int8');
        (0, vitest_1.expect)(items(c)).toEqual([-1, 0, -1]);
    });
    (0, vitest_1.it)('negative of int32 should preserve dtype', () => {
        const a = (0, index_js_1.array)([1, -2, 3], [3], 'int32');
        const c = (0, index_js_1.negative)(a);
        (0, vitest_1.expect)(c.dtype).toBe('int32');
        (0, vitest_1.expect)(items(c)).toEqual([-1, 2, -3]);
    });
    (0, vitest_1.it)('abs of bool should preserve bool', () => {
        const a = (0, index_js_1.array)([1, 0], [2], 'bool');
        const c = (0, index_js_1.abs)(a);
        (0, vitest_1.expect)(c.dtype).toBe('bool');
        (0, vitest_1.expect)(items(c)).toEqual([1, 0]);
    });
});
(0, vitest_1.describe)('Bug fix: divide on integers produces float64', () => {
    (0, vitest_1.it)('divide int32 / int32 should produce float64', () => {
        const a = (0, index_js_1.array)([10, 7], [2], 'int32');
        const b = (0, index_js_1.array)([3, 2], [2], 'int32');
        const c = (0, index_js_1.divide)(a, b);
        (0, vitest_1.expect)(c.dtype).toBe('float64');
        const vals = items(c);
        (0, vitest_1.expect)(vals[0]).toBeCloseTo(10 / 3, 10);
        (0, vitest_1.expect)(vals[1]).toBe(3.5);
    });
    (0, vitest_1.it)('divide uint8 / uint8 should produce float64', () => {
        const a = (0, index_js_1.array)([10], [1], 'uint8');
        const b = (0, index_js_1.array)([4], [1], 'uint8');
        const c = (0, index_js_1.divide)(a, b);
        (0, vitest_1.expect)(c.dtype).toBe('float64');
        (0, vitest_1.expect)(items(c)).toEqual([2.5]);
    });
    (0, vitest_1.it)('divideScalar on int32 should produce float64', () => {
        const a = (0, index_js_1.array)([10, 7], [2], 'int32');
        const c = (0, index_js_1.divideScalar)(a, 3);
        (0, vitest_1.expect)(c.dtype).toBe('float64');
        (0, vitest_1.expect)(items(c)[0]).toBeCloseTo(10 / 3, 10);
    });
    (0, vitest_1.it)('divide float32 / float32 stays float32', () => {
        const a = (0, index_js_1.array)([10, 7], [2], 'float32');
        const b = (0, index_js_1.array)([3, 2], [2], 'float32');
        const c = (0, index_js_1.divide)(a, b);
        (0, vitest_1.expect)(c.dtype).toBe('float32');
    });
    (0, vitest_1.it)('add int32 + int32 stays int32 (unaffected)', () => {
        const a = (0, index_js_1.array)([1, 2], [2], 'int32');
        const b = (0, index_js_1.array)([3, 4], [2], 'int32');
        const c = (0, index_js_1.add)(a, b);
        (0, vitest_1.expect)(c.dtype).toBe('int32');
    });
    (0, vitest_1.it)('multiply int32 * int32 stays int32 (unaffected)', () => {
        const a = (0, index_js_1.array)([2, 3], [2], 'int32');
        const b = (0, index_js_1.array)([4, 5], [2], 'int32');
        const c = (0, index_js_1.multiply)(a, b);
        (0, vitest_1.expect)(c.dtype).toBe('int32');
    });
});
(0, vitest_1.describe)('Ufuncs on sliced arrays', () => {
    (0, vitest_1.it)('power on sliced array', () => {
        const a = (0, index_js_1.arange)(1, 5, 1); // [1, 2, 3, 4]
        const s = a.sliceAxis(0, 0, 3); // [1, 2, 3]
        const b = (0, index_js_1.array)([2, 2, 2], [3]);
        const c = (0, index_js_1.power)(s, b);
        (0, vitest_1.expect)(items(c)).toEqual([1, 4, 9]);
    });
    (0, vitest_1.it)('subtractScalar on transposed array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
        const t = a.T; // [[1,3],[2,4]]
        const c = (0, index_js_1.subtractScalar)(t, 1);
        (0, vitest_1.expect)(c.shape).toEqual([2, 2]);
        (0, vitest_1.expect)(items(c)).toEqual([0, 2, 1, 3]);
    });
    (0, vitest_1.it)('comparison on sliced array', () => {
        const a = (0, index_js_1.arange)(0, 5, 1); // [0, 1, 2, 3, 4]
        const s = a.sliceAxis(0, 1, 4); // [1, 2, 3]
        const b = (0, index_js_1.array)([2, 2, 2], [3]);
        const c = (0, index_js_1.less)(s, b);
        (0, vitest_1.expect)(c.dtype).toBe('bool');
        (0, vitest_1.expect)(items(c)).toEqual([1, 0, 0]);
    });
    (0, vitest_1.it)('powerScalar on int32 array', () => {
        const a = (0, index_js_1.array)([2, 3, 4], [3], 'int32');
        const c = (0, index_js_1.powerScalar)(a, 2);
        (0, vitest_1.expect)(items(c)).toEqual([4, 9, 16]);
        (0, vitest_1.expect)(c.dtype).toBe('int32');
    });
});
//# sourceMappingURL=ufuncs.test.js.map