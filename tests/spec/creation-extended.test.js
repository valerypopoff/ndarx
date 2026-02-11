"use strict";
/**
 * Extended array creation tests for ndarx.
 *
 * Tests array, arange, linspace, and full creation functions.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const index_js_1 = require("../../index.js");
(0, vitest_1.describe)('array', () => {
    (0, vitest_1.it)('should create a 1D float64 array from data', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        (0, vitest_1.expect)(a.shape).toEqual([3]);
        (0, vitest_1.expect)(a.dtype).toBe('float64');
        (0, vitest_1.expect)(a.size).toBe(3);
        (0, vitest_1.expect)(a.item([0])).toBe(1);
        (0, vitest_1.expect)(a.item([1])).toBe(2);
        (0, vitest_1.expect)(a.item([2])).toBe(3);
    });
    (0, vitest_1.it)('should create a 2D array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        (0, vitest_1.expect)(a.shape).toEqual([2, 3]);
        (0, vitest_1.expect)(a.item([0, 0])).toBe(1);
        (0, vitest_1.expect)(a.item([0, 2])).toBe(3);
        (0, vitest_1.expect)(a.item([1, 0])).toBe(4);
        (0, vitest_1.expect)(a.item([1, 2])).toBe(6);
    });
    (0, vitest_1.it)('should create an int32 array', () => {
        const a = (0, index_js_1.array)([10, 20, 30], [3], 'int32');
        (0, vitest_1.expect)(a.dtype).toBe('int32');
        (0, vitest_1.expect)(a.item([0])).toBe(10);
        (0, vitest_1.expect)(a.item([1])).toBe(20);
        (0, vitest_1.expect)(a.item([2])).toBe(30);
    });
    (0, vitest_1.it)('should create a float32 array', () => {
        const a = (0, index_js_1.array)([1.5, 2.5], [2], 'float32');
        (0, vitest_1.expect)(a.dtype).toBe('float32');
        (0, vitest_1.expect)(a.size).toBe(2);
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(1.5, 5);
        (0, vitest_1.expect)(a.item([1])).toBeCloseTo(2.5, 5);
    });
    (0, vitest_1.it)('should reject mismatched data and shape', () => {
        (0, vitest_1.expect)(() => (0, index_js_1.array)([1, 2, 3], [2, 3])).toThrow();
    });
    (0, vitest_1.it)('should handle 3D shape', () => {
        const data = Array.from({ length: 24 }, (_, i) => i);
        const a = (0, index_js_1.array)(data, [2, 3, 4]);
        (0, vitest_1.expect)(a.shape).toEqual([2, 3, 4]);
        (0, vitest_1.expect)(a.size).toBe(24);
        (0, vitest_1.expect)(a.item([0, 0, 0])).toBe(0);
        (0, vitest_1.expect)(a.item([1, 2, 3])).toBe(23);
    });
    (0, vitest_1.it)('should handle 0-d (scalar) array', () => {
        const a = (0, index_js_1.array)([42], []);
        (0, vitest_1.expect)(a.ndim).toBe(0);
        (0, vitest_1.expect)(a.size).toBe(1);
        (0, vitest_1.expect)(a.item([])).toBe(42);
    });
    (0, vitest_1.it)('should cast float to int32', () => {
        const a = (0, index_js_1.array)([1.9, 2.1, 3.7], [3], 'int32');
        (0, vitest_1.expect)(a.item([0])).toBe(1);
        (0, vitest_1.expect)(a.item([1])).toBe(2);
        (0, vitest_1.expect)(a.item([2])).toBe(3);
    });
    (0, vitest_1.it)('should handle negative values with uint8', () => {
        // Rust saturating cast: -1.0 as u8 -> 0, values clamp to [0, 255]
        const a = (0, index_js_1.array)([-1, 0, 255], [3], 'uint8');
        (0, vitest_1.expect)(a.item([0])).toBe(0); // saturates to 0
        (0, vitest_1.expect)(a.item([1])).toBe(0);
        (0, vitest_1.expect)(a.item([2])).toBe(255);
    });
});
(0, vitest_1.describe)('arange', () => {
    (0, vitest_1.it)('should create range with single stop argument', () => {
        const a = (0, index_js_1.arange)(5);
        (0, vitest_1.expect)(a.shape).toEqual([5]);
        (0, vitest_1.expect)(a.dtype).toBe('float64');
        for (let i = 0; i < 5; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(i);
        }
    });
    (0, vitest_1.it)('should create range with start and stop', () => {
        const a = (0, index_js_1.arange)(2, 7);
        (0, vitest_1.expect)(a.shape).toEqual([5]);
        (0, vitest_1.expect)(a.item([0])).toBe(2);
        (0, vitest_1.expect)(a.item([4])).toBe(6);
    });
    (0, vitest_1.it)('should create range with start, stop, step', () => {
        const a = (0, index_js_1.arange)(0, 10, 2);
        (0, vitest_1.expect)(a.shape).toEqual([5]);
        (0, vitest_1.expect)(a.item([0])).toBe(0);
        (0, vitest_1.expect)(a.item([1])).toBe(2);
        (0, vitest_1.expect)(a.item([2])).toBe(4);
        (0, vitest_1.expect)(a.item([3])).toBe(6);
        (0, vitest_1.expect)(a.item([4])).toBe(8);
    });
    (0, vitest_1.it)('should handle fractional step', () => {
        const a = (0, index_js_1.arange)(0, 1, 0.25);
        (0, vitest_1.expect)(a.shape).toEqual([4]);
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(0.0, 10);
        (0, vitest_1.expect)(a.item([1])).toBeCloseTo(0.25, 10);
        (0, vitest_1.expect)(a.item([2])).toBeCloseTo(0.5, 10);
        (0, vitest_1.expect)(a.item([3])).toBeCloseTo(0.75, 10);
    });
    (0, vitest_1.it)('should create int32 range', () => {
        const a = (0, index_js_1.arange)(0, 5, 1, 'int32');
        (0, vitest_1.expect)(a.dtype).toBe('int32');
        (0, vitest_1.expect)(a.shape).toEqual([5]);
        for (let i = 0; i < 5; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(i);
        }
    });
    (0, vitest_1.it)('should return empty for start >= stop with positive step', () => {
        const a = (0, index_js_1.arange)(5, 5);
        (0, vitest_1.expect)(a.size).toBe(0);
        const b = (0, index_js_1.arange)(10, 5);
        (0, vitest_1.expect)(b.size).toBe(0);
    });
    (0, vitest_1.it)('should handle negative step', () => {
        const a = (0, index_js_1.arange)(5, 0, -1);
        (0, vitest_1.expect)(a.shape).toEqual([5]);
        (0, vitest_1.expect)(a.item([0])).toBe(5);
        (0, vitest_1.expect)(a.item([4])).toBe(1);
    });
    (0, vitest_1.it)('should reject step=0', () => {
        (0, vitest_1.expect)(() => (0, index_js_1.arange)(0, 10, 0)).toThrow();
    });
    (0, vitest_1.it)('should reject NaN arguments', () => {
        (0, vitest_1.expect)(() => (0, index_js_1.arange)(NaN)).toThrow();
        (0, vitest_1.expect)(() => (0, index_js_1.arange)(0, NaN)).toThrow();
        (0, vitest_1.expect)(() => (0, index_js_1.arange)(0, 10, NaN)).toThrow();
    });
    (0, vitest_1.it)('should reject Infinity arguments', () => {
        (0, vitest_1.expect)(() => (0, index_js_1.arange)(Infinity)).toThrow();
        (0, vitest_1.expect)(() => (0, index_js_1.arange)(0, Infinity)).toThrow();
        (0, vitest_1.expect)(() => (0, index_js_1.arange)(0, 10, Infinity)).toThrow();
        (0, vitest_1.expect)(() => (0, index_js_1.arange)(-Infinity, 0)).toThrow();
    });
    (0, vitest_1.it)('should create arange(10) matching NumPy', () => {
        const a = (0, index_js_1.arange)(10);
        (0, vitest_1.expect)(a.shape).toEqual([10]);
        for (let i = 0; i < 10; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(i);
        }
    });
});
(0, vitest_1.describe)('linspace', () => {
    (0, vitest_1.it)('should create 50 points by default', () => {
        const a = (0, index_js_1.linspace)(0, 1);
        (0, vitest_1.expect)(a.shape).toEqual([50]);
        (0, vitest_1.expect)(a.dtype).toBe('float64');
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(0.0, 10);
        (0, vitest_1.expect)(a.item([49])).toBeCloseTo(1.0, 10);
    });
    (0, vitest_1.it)('should create specified number of points', () => {
        const a = (0, index_js_1.linspace)(0, 1, 5);
        (0, vitest_1.expect)(a.shape).toEqual([5]);
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(0.0, 10);
        (0, vitest_1.expect)(a.item([1])).toBeCloseTo(0.25, 10);
        (0, vitest_1.expect)(a.item([2])).toBeCloseTo(0.5, 10);
        (0, vitest_1.expect)(a.item([3])).toBeCloseTo(0.75, 10);
        (0, vitest_1.expect)(a.item([4])).toBeCloseTo(1.0, 10);
    });
    (0, vitest_1.it)('should handle num=1', () => {
        const a = (0, index_js_1.linspace)(5, 10, 1);
        (0, vitest_1.expect)(a.shape).toEqual([1]);
        (0, vitest_1.expect)(a.item([0])).toBe(5);
    });
    (0, vitest_1.it)('should handle num=0', () => {
        const a = (0, index_js_1.linspace)(0, 1, 0);
        (0, vitest_1.expect)(a.size).toBe(0);
    });
    (0, vitest_1.it)('should reject NaN arguments', () => {
        (0, vitest_1.expect)(() => (0, index_js_1.linspace)(NaN, 1, 5)).toThrow();
        (0, vitest_1.expect)(() => (0, index_js_1.linspace)(0, NaN, 5)).toThrow();
    });
    (0, vitest_1.it)('should reject Infinity arguments', () => {
        (0, vitest_1.expect)(() => (0, index_js_1.linspace)(Infinity, 1, 5)).toThrow();
        (0, vitest_1.expect)(() => (0, index_js_1.linspace)(0, -Infinity, 5)).toThrow();
    });
    (0, vitest_1.it)('should handle negative range', () => {
        const a = (0, index_js_1.linspace)(1, -1, 3);
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(1.0, 10);
        (0, vitest_1.expect)(a.item([1])).toBeCloseTo(0.0, 10);
        (0, vitest_1.expect)(a.item([2])).toBeCloseTo(-1.0, 10);
    });
    (0, vitest_1.it)('should create float32 linspace', () => {
        const a = (0, index_js_1.linspace)(0, 1, 5, 'float32');
        (0, vitest_1.expect)(a.dtype).toBe('float32');
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(0.0, 5);
        (0, vitest_1.expect)(a.item([4])).toBeCloseTo(1.0, 5);
    });
    (0, vitest_1.it)('100 points from 0 to 1 matching NumPy', () => {
        const a = (0, index_js_1.linspace)(0, 1, 100);
        (0, vitest_1.expect)(a.shape).toEqual([100]);
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(0.0, 14);
        (0, vitest_1.expect)(a.item([99])).toBeCloseTo(1.0, 14);
        // Midpoint
        (0, vitest_1.expect)(a.item([50])).toBeCloseTo(50 / 99, 10);
    });
});
(0, vitest_1.describe)('full', () => {
    (0, vitest_1.it)('should create float64 array filled with value', () => {
        const a = (0, index_js_1.full)([3, 4], 7.0);
        (0, vitest_1.expect)(a.shape).toEqual([3, 4]);
        (0, vitest_1.expect)(a.dtype).toBe('float64');
        for (let i = 0; i < 3; i++) {
            for (let j = 0; j < 4; j++) {
                (0, vitest_1.expect)(a.item([i, j])).toBe(7.0);
            }
        }
    });
    (0, vitest_1.it)('should create int32 array filled with value', () => {
        const a = (0, index_js_1.full)([2, 2], 42, 'int32');
        (0, vitest_1.expect)(a.dtype).toBe('int32');
        (0, vitest_1.expect)(a.item([0, 0])).toBe(42);
        (0, vitest_1.expect)(a.item([1, 1])).toBe(42);
    });
    (0, vitest_1.it)('should handle 0-d array', () => {
        const a = (0, index_js_1.full)([], 99.5);
        (0, vitest_1.expect)(a.ndim).toBe(0);
        (0, vitest_1.expect)(a.size).toBe(1);
        (0, vitest_1.expect)(a.item([])).toBe(99.5);
    });
    (0, vitest_1.it)('should handle zero-size dimension', () => {
        const a = (0, index_js_1.full)([0, 3], 5.0);
        (0, vitest_1.expect)(a.size).toBe(0);
    });
    (0, vitest_1.it)('should handle bool dtype', () => {
        const a = (0, index_js_1.full)([3], 1, 'bool');
        (0, vitest_1.expect)(a.dtype).toBe('bool');
        for (let i = 0; i < 3; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(1);
        }
    });
    (0, vitest_1.it)('should handle negative fill value', () => {
        const a = (0, index_js_1.full)([2], -3.14);
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(-3.14, 10);
        (0, vitest_1.expect)(a.item([1])).toBeCloseTo(-3.14, 10);
    });
    (0, vitest_1.it)('should create 1D array', () => {
        const a = (0, index_js_1.full)([5], 2.5);
        (0, vitest_1.expect)(a.shape).toEqual([5]);
        for (let i = 0; i < 5; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(2.5);
        }
    });
    (0, vitest_1.it)('should handle uint16 dtype', () => {
        const a = (0, index_js_1.full)([3], 1000, 'uint16');
        (0, vitest_1.expect)(a.dtype).toBe('uint16');
        for (let i = 0; i < 3; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(1000);
        }
    });
    (0, vitest_1.it)('should handle float16 dtype', () => {
        const a = (0, index_js_1.full)([2], 0.5, 'float16');
        (0, vitest_1.expect)(a.dtype).toBe('float16');
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(0.5, 3);
    });
    (0, vitest_1.it)('should handle complex64 dtype', () => {
        const a = (0, index_js_1.full)([2], 5.0, 'complex64');
        (0, vitest_1.expect)(a.dtype).toBe('complex64');
        (0, vitest_1.expect)(a.nbytes).toBe(16);
        (0, vitest_1.expect)(a.item([0])).toBe(5);
        (0, vitest_1.expect)(a.item([1])).toBe(5);
    });
    (0, vitest_1.it)('should handle complex128 dtype', () => {
        const a = (0, index_js_1.full)([2], 3.14, 'complex128');
        (0, vitest_1.expect)(a.dtype).toBe('complex128');
        (0, vitest_1.expect)(a.nbytes).toBe(32);
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(3.14, 10);
    });
});
(0, vitest_1.describe)('array zero-size', () => {
    (0, vitest_1.it)('should handle zero-size 1D shape', () => {
        const a = (0, index_js_1.array)([], [0]);
        (0, vitest_1.expect)(a.shape).toEqual([0]);
        (0, vitest_1.expect)(a.size).toBe(0);
        (0, vitest_1.expect)(a.nbytes).toBe(0);
    });
    (0, vitest_1.it)('should handle zero-size 2D shape', () => {
        const a = (0, index_js_1.array)([], [0, 4]);
        (0, vitest_1.expect)(a.shape).toEqual([0, 4]);
        (0, vitest_1.expect)(a.size).toBe(0);
    });
    (0, vitest_1.it)('should handle zero-size int32', () => {
        const a = (0, index_js_1.array)([], [0], 'int32');
        (0, vitest_1.expect)(a.dtype).toBe('int32');
        (0, vitest_1.expect)(a.size).toBe(0);
    });
});
(0, vitest_1.describe)('arange edge cases', () => {
    (0, vitest_1.it)('should handle fractional step with non-obvious count', () => {
        const a = (0, index_js_1.arange)(0, 1, 0.3);
        (0, vitest_1.expect)(a.size).toBe(4); // 0, 0.3, 0.6, 0.9
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(0.0, 10);
        (0, vitest_1.expect)(a.item([3])).toBeCloseTo(0.9, 10);
    });
    (0, vitest_1.it)('should handle step 0.5', () => {
        const a = (0, index_js_1.arange)(0, 2.5, 0.5);
        (0, vitest_1.expect)(a.size).toBe(5);
        (0, vitest_1.expect)(a.item([0])).toBe(0);
        (0, vitest_1.expect)(a.item([4])).toBeCloseTo(2.0, 10);
    });
    (0, vitest_1.it)('should handle step 0.25 exactly', () => {
        const a = (0, index_js_1.arange)(0, 1, 0.25);
        (0, vitest_1.expect)(a.size).toBe(4);
    });
});
(0, vitest_1.describe)('linspace edge cases', () => {
    (0, vitest_1.it)('should handle start == stop', () => {
        const a = (0, index_js_1.linspace)(5, 5, 10);
        (0, vitest_1.expect)(a.size).toBe(10);
        for (let i = 0; i < 10; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(5);
        }
    });
    (0, vitest_1.it)('should handle start == stop with 1 point', () => {
        const a = (0, index_js_1.linspace)(3, 3, 1);
        (0, vitest_1.expect)(a.size).toBe(1);
        (0, vitest_1.expect)(a.item([0])).toBe(3);
    });
    (0, vitest_1.it)('should produce int32 linspace', () => {
        const a = (0, index_js_1.linspace)(0, 10, 11, 'int32');
        (0, vitest_1.expect)(a.dtype).toBe('int32');
        (0, vitest_1.expect)(a.item([0])).toBe(0);
        (0, vitest_1.expect)(a.item([10])).toBe(10);
        (0, vitest_1.expect)(a.item([5])).toBe(5);
    });
});
//# sourceMappingURL=creation-extended.test.js.map