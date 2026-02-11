"use strict";
/**
 * Array creation tests for ndarx.
 *
 * These tests verify that zeros/ones/empty/fromFloat64Array/fromInt32Array
 * produce arrays with correct shape, dtype, strides, size, nbytes, and values.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const index_js_1 = require("../../index.js");
(0, vitest_1.describe)('Array creation', () => {
    (0, vitest_1.describe)('zeros', () => {
        (0, vitest_1.it)('should create a 1D float64 array of zeros', () => {
            const a = (0, index_js_1.zeros)([5]);
            (0, vitest_1.expect)(a.shape).toEqual([5]);
            (0, vitest_1.expect)(a.ndim).toBe(1);
            (0, vitest_1.expect)(a.size).toBe(5);
            (0, vitest_1.expect)(a.nbytes).toBe(40);
            (0, vitest_1.expect)(a.dtype).toBe('float64');
            (0, vitest_1.expect)(a.strides).toEqual([1]);
        });
        (0, vitest_1.it)('should create a 2D float64 array of zeros', () => {
            const a = (0, index_js_1.zeros)([3, 4]);
            (0, vitest_1.expect)(a.shape).toEqual([3, 4]);
            (0, vitest_1.expect)(a.ndim).toBe(2);
            (0, vitest_1.expect)(a.size).toBe(12);
            (0, vitest_1.expect)(a.nbytes).toBe(96);
            (0, vitest_1.expect)(a.dtype).toBe('float64');
            (0, vitest_1.expect)(a.strides).toEqual([4, 1]);
        });
        (0, vitest_1.it)('should create a 0-d array of zeros', () => {
            const a = (0, index_js_1.zeros)([]);
            (0, vitest_1.expect)(a.shape).toEqual([]);
            (0, vitest_1.expect)(a.ndim).toBe(0);
            (0, vitest_1.expect)(a.size).toBe(1);
            (0, vitest_1.expect)(a.nbytes).toBe(8);
        });
        (0, vitest_1.it)('should create a float32 array when dtype specified', () => {
            const a = (0, index_js_1.zeros)([3, 4], 'float32');
            (0, vitest_1.expect)(a.dtype).toBe('float32');
            (0, vitest_1.expect)(a.nbytes).toBe(48); // 12 * 4
            (0, vitest_1.expect)(a.strides).toEqual([4, 1]);
        });
        (0, vitest_1.it)('should handle empty dimensions (shape with 0)', () => {
            const a = (0, index_js_1.zeros)([0, 4]);
            (0, vitest_1.expect)(a.shape).toEqual([0, 4]);
            (0, vitest_1.expect)(a.size).toBe(0);
            (0, vitest_1.expect)(a.nbytes).toBe(0);
        });
        (0, vitest_1.it)('should reject invalid dtype', () => {
            (0, vitest_1.expect)(() => (0, index_js_1.zeros)([3], 'garbage')).toThrow();
        });
    });
    (0, vitest_1.describe)('ones', () => {
        (0, vitest_1.it)('should create a 1D float64 array of ones', () => {
            const a = (0, index_js_1.ones)([5]);
            (0, vitest_1.expect)(a.shape).toEqual([5]);
            (0, vitest_1.expect)(a.dtype).toBe('float64');
            (0, vitest_1.expect)(a.size).toBe(5);
        });
        (0, vitest_1.it)('should create an int32 array of ones', () => {
            const a = (0, index_js_1.ones)([3, 4], 'int32');
            (0, vitest_1.expect)(a.dtype).toBe('int32');
            (0, vitest_1.expect)(a.shape).toEqual([3, 4]);
            (0, vitest_1.expect)(a.nbytes).toBe(48); // 12 * 4
        });
        (0, vitest_1.it)('should handle 0-d arrays', () => {
            const a = (0, index_js_1.ones)([]);
            (0, vitest_1.expect)(a.ndim).toBe(0);
            (0, vitest_1.expect)(a.size).toBe(1);
        });
    });
    (0, vitest_1.describe)('empty', () => {
        (0, vitest_1.it)('should create an array with correct shape and dtype', () => {
            const a = (0, index_js_1.empty)([2, 3], 'float32');
            (0, vitest_1.expect)(a.shape).toEqual([2, 3]);
            (0, vitest_1.expect)(a.dtype).toBe('float32');
            (0, vitest_1.expect)(a.size).toBe(6);
        });
    });
    (0, vitest_1.describe)('fromFloat64Array', () => {
        (0, vitest_1.it)('should create array from Float64Array with shape', () => {
            const data = new Float64Array([1, 2, 3, 4, 5, 6]);
            const a = (0, index_js_1.fromFloat64Array)(data, [2, 3]);
            (0, vitest_1.expect)(a.shape).toEqual([2, 3]);
            (0, vitest_1.expect)(a.dtype).toBe('float64');
            (0, vitest_1.expect)(a.size).toBe(6);
            (0, vitest_1.expect)(a.strides).toEqual([3, 1]);
        });
        (0, vitest_1.it)('should reject mismatched data length and shape', () => {
            const data = new Float64Array([1, 2, 3]);
            (0, vitest_1.expect)(() => (0, index_js_1.fromFloat64Array)(data, [2, 3])).toThrow();
        });
        (0, vitest_1.it)('should handle 1D arrays', () => {
            const data = new Float64Array([10, 20, 30]);
            const a = (0, index_js_1.fromFloat64Array)(data, [3]);
            (0, vitest_1.expect)(a.shape).toEqual([3]);
            (0, vitest_1.expect)(a.size).toBe(3);
        });
    });
    (0, vitest_1.describe)('fromInt32Array', () => {
        (0, vitest_1.it)('should create array from Int32Array with shape', () => {
            const data = new Int32Array([1, 2, 3, 4]);
            const a = (0, index_js_1.fromInt32Array)(data, [2, 2]);
            (0, vitest_1.expect)(a.shape).toEqual([2, 2]);
            (0, vitest_1.expect)(a.dtype).toBe('int32');
            (0, vitest_1.expect)(a.size).toBe(4);
            (0, vitest_1.expect)(a.nbytes).toBe(16);
        });
        (0, vitest_1.it)('should reject mismatched data length', () => {
            const data = new Int32Array([1, 2]);
            (0, vitest_1.expect)(() => (0, index_js_1.fromInt32Array)(data, [3, 3])).toThrow();
        });
    });
    (0, vitest_1.describe)('3D arrays', () => {
        (0, vitest_1.it)('should create a 3D float64 array of zeros', () => {
            const a = (0, index_js_1.zeros)([2, 3, 4]);
            (0, vitest_1.expect)(a.shape).toEqual([2, 3, 4]);
            (0, vitest_1.expect)(a.ndim).toBe(3);
            (0, vitest_1.expect)(a.size).toBe(24);
            (0, vitest_1.expect)(a.nbytes).toBe(192);
            (0, vitest_1.expect)(a.strides).toEqual([12, 4, 1]);
        });
        (0, vitest_1.it)('should create a 3D int32 array of ones', () => {
            const a = (0, index_js_1.ones)([2, 3, 4], 'int32');
            (0, vitest_1.expect)(a.shape).toEqual([2, 3, 4]);
            (0, vitest_1.expect)(a.dtype).toBe('int32');
            (0, vitest_1.expect)(a.nbytes).toBe(96); // 24 * 4
            (0, vitest_1.expect)(a.strides).toEqual([12, 4, 1]);
        });
    });
    (0, vitest_1.describe)('dtype-specific strides', () => {
        (0, vitest_1.it)('int8 array should have element strides matching shape', () => {
            const a = (0, index_js_1.zeros)([3, 4], 'int8');
            (0, vitest_1.expect)(a.strides).toEqual([4, 1]);
            (0, vitest_1.expect)(a.nbytes).toBe(12); // 12 * 1
        });
        (0, vitest_1.it)('int16 array should have correct nbytes', () => {
            const a = (0, index_js_1.zeros)([3, 4], 'int16');
            (0, vitest_1.expect)(a.strides).toEqual([4, 1]);
            (0, vitest_1.expect)(a.nbytes).toBe(24); // 12 * 2
        });
        (0, vitest_1.it)('uint8 array should have correct properties', () => {
            const a = (0, index_js_1.zeros)([5], 'uint8');
            (0, vitest_1.expect)(a.dtype).toBe('uint8');
            (0, vitest_1.expect)(a.nbytes).toBe(5);
            (0, vitest_1.expect)(a.strides).toEqual([1]);
        });
        (0, vitest_1.it)('int64 array should have correct nbytes', () => {
            const a = (0, index_js_1.zeros)([3], 'int64');
            (0, vitest_1.expect)(a.dtype).toBe('int64');
            (0, vitest_1.expect)(a.nbytes).toBe(24); // 3 * 8
        });
    });
    (0, vitest_1.describe)('NdArray methods', () => {
        (0, vitest_1.it)('transpose should return a view with reversed shape', () => {
            const a = (0, index_js_1.zeros)([3, 4]);
            const t = a.T;
            (0, vitest_1.expect)(t.shape).toEqual([4, 3]);
            (0, vitest_1.expect)(t.isView).toBe(true);
        });
        (0, vitest_1.it)('transpose of 1D should be identity shape', () => {
            const a = (0, index_js_1.zeros)([5]);
            const t = a.T;
            (0, vitest_1.expect)(t.shape).toEqual([5]);
            (0, vitest_1.expect)(t.isView).toBe(true);
        });
        (0, vitest_1.it)('transpose of 0D should be 0D', () => {
            const a = (0, index_js_1.zeros)([]);
            const t = a.T;
            (0, vitest_1.expect)(t.shape).toEqual([]);
            (0, vitest_1.expect)(t.ndim).toBe(0);
        });
        (0, vitest_1.it)('transpose of 3D should reverse all axes', () => {
            const a = (0, index_js_1.zeros)([2, 3, 4]);
            const t = a.T;
            (0, vitest_1.expect)(t.shape).toEqual([4, 3, 2]);
            (0, vitest_1.expect)(t.isView).toBe(true);
        });
        (0, vitest_1.it)('reshape should return array with new shape', () => {
            const a = (0, index_js_1.zeros)([3, 4]);
            const r = a.reshape([12]);
            (0, vitest_1.expect)(r.shape).toEqual([12]);
            (0, vitest_1.expect)(r.size).toBe(12);
        });
        (0, vitest_1.it)('reshape should reject incompatible shapes', () => {
            const a = (0, index_js_1.zeros)([3, 4]);
            (0, vitest_1.expect)(() => a.reshape([5])).toThrow();
        });
        (0, vitest_1.it)('reshape 2D to 3D', () => {
            const a = (0, index_js_1.zeros)([2, 6]);
            const r = a.reshape([2, 3, 2]);
            (0, vitest_1.expect)(r.shape).toEqual([2, 3, 2]);
            (0, vitest_1.expect)(r.size).toBe(12);
        });
        (0, vitest_1.it)('reshape scalar to 1D', () => {
            const a = (0, index_js_1.zeros)([]);
            const r = a.reshape([1]);
            (0, vitest_1.expect)(r.shape).toEqual([1]);
            (0, vitest_1.expect)(r.size).toBe(1);
        });
        (0, vitest_1.it)('reshape 1D to scalar', () => {
            const a = (0, index_js_1.zeros)([1]);
            const r = a.reshape([]);
            (0, vitest_1.expect)(r.shape).toEqual([]);
            (0, vitest_1.expect)(r.ndim).toBe(0);
            (0, vitest_1.expect)(r.size).toBe(1);
        });
        (0, vitest_1.it)('reshape with -1 should infer dimension', () => {
            const a = (0, index_js_1.zeros)([3, 4]);
            const r = a.reshape([-1]);
            (0, vitest_1.expect)(r.shape).toEqual([12]);
            (0, vitest_1.expect)(r.size).toBe(12);
        });
        (0, vitest_1.it)('reshape with -1 in multi-dim', () => {
            const a = (0, index_js_1.zeros)([3, 4]);
            const r = a.reshape([6, -1]);
            (0, vitest_1.expect)(r.shape).toEqual([6, 2]);
        });
        (0, vitest_1.it)('reshape with -1 in 3D', () => {
            const a = (0, index_js_1.zeros)([2, 6]);
            const r = a.reshape([2, -1, 3]);
            (0, vitest_1.expect)(r.shape).toEqual([2, 2, 3]);
        });
        (0, vitest_1.it)('reshape with multiple -1 should fail', () => {
            const a = (0, index_js_1.zeros)([12]);
            (0, vitest_1.expect)(() => a.reshape([-1, -1])).toThrow();
        });
        (0, vitest_1.it)('reshape with -1 indivisible should fail', () => {
            const a = (0, index_js_1.zeros)([12]);
            (0, vitest_1.expect)(() => a.reshape([5, -1])).toThrow();
        });
        (0, vitest_1.it)('reshape with -2 should fail', () => {
            const a = (0, index_js_1.zeros)([12]);
            (0, vitest_1.expect)(() => a.reshape([-2, 3])).toThrow();
        });
        (0, vitest_1.it)('copy should create an independent non-view array', () => {
            const a = (0, index_js_1.zeros)([3, 4]);
            const c = a.copy();
            (0, vitest_1.expect)(c.shape).toEqual([3, 4]);
            (0, vitest_1.expect)(c.dtype).toBe('float64');
            (0, vitest_1.expect)(c.isView).toBe(false);
            (0, vitest_1.expect)(c.size).toBe(12);
        });
        (0, vitest_1.it)('copy of transpose should produce owned C-contiguous array', () => {
            const a = (0, index_js_1.zeros)([3, 4]);
            const t = a.T;
            (0, vitest_1.expect)(t.isView).toBe(true);
            const c = t.copy();
            (0, vitest_1.expect)(c.shape).toEqual([4, 3]);
            (0, vitest_1.expect)(c.isView).toBe(false);
        });
        (0, vitest_1.it)('toString should produce a NumPy-style repr', () => {
            const a = (0, index_js_1.zeros)([3, 4]);
            const str = a.toString();
            (0, vitest_1.expect)(str).toContain('array(');
            (0, vitest_1.expect)(str).toContain('[');
            // float64 is the default, so no dtype suffix
        });
        (0, vitest_1.it)('toString should include dtype for int32', () => {
            const a = (0, index_js_1.zeros)([2], 'int32');
            const str = a.toString();
            (0, vitest_1.expect)(str).toContain('array(');
            (0, vitest_1.expect)(str).toContain("dtype='int32'");
        });
        (0, vitest_1.it)('shapeStr should format shape', () => {
            const a = (0, index_js_1.zeros)([3, 4]);
            (0, vitest_1.expect)(a.shapeStr()).toBe('(3, 4)');
        });
        (0, vitest_1.it)('shapeStr should have trailing comma for 1-d', () => {
            const a = (0, index_js_1.zeros)([5]);
            (0, vitest_1.expect)(a.shapeStr()).toBe('(5,)');
        });
        (0, vitest_1.it)('shapeStr for 0-d should be "()"', () => {
            const a = (0, index_js_1.zeros)([]);
            (0, vitest_1.expect)(a.shapeStr()).toBe('()');
        });
        (0, vitest_1.it)('shapeStr for 3-d', () => {
            const a = (0, index_js_1.zeros)([2, 3, 4]);
            (0, vitest_1.expect)(a.shapeStr()).toBe('(2, 3, 4)');
        });
    });
    (0, vitest_1.describe)('zero-size arrays', () => {
        (0, vitest_1.it)('zeros with zero-size dim should have size 0', () => {
            const a = (0, index_js_1.zeros)([0, 4]);
            (0, vitest_1.expect)(a.shape).toEqual([0, 4]);
            (0, vitest_1.expect)(a.size).toBe(0);
            (0, vitest_1.expect)(a.nbytes).toBe(0);
        });
        (0, vitest_1.it)('ones with zero-size dim', () => {
            const a = (0, index_js_1.ones)([0, 3]);
            (0, vitest_1.expect)(a.size).toBe(0);
            (0, vitest_1.expect)(a.nbytes).toBe(0);
        });
        (0, vitest_1.it)('empty with zero-size dim', () => {
            const a = (0, index_js_1.empty)([3, 0]);
            (0, vitest_1.expect)(a.size).toBe(0);
        });
    });
    (0, vitest_1.describe)('fromFloat64Array edge cases', () => {
        (0, vitest_1.it)('should handle scalar-like (1-element) array', () => {
            const data = new Float64Array([42.0]);
            const a = (0, index_js_1.fromFloat64Array)(data, [1]);
            (0, vitest_1.expect)(a.shape).toEqual([1]);
            (0, vitest_1.expect)(a.size).toBe(1);
            (0, vitest_1.expect)(a.dtype).toBe('float64');
        });
        (0, vitest_1.it)('should handle 3D shape', () => {
            const data = new Float64Array(24);
            const a = (0, index_js_1.fromFloat64Array)(data, [2, 3, 4]);
            (0, vitest_1.expect)(a.shape).toEqual([2, 3, 4]);
            (0, vitest_1.expect)(a.size).toBe(24);
            (0, vitest_1.expect)(a.strides).toEqual([12, 4, 1]);
        });
    });
    (0, vitest_1.describe)('fromInt32Array edge cases', () => {
        (0, vitest_1.it)('should handle 1-element array', () => {
            const data = new Int32Array([99]);
            const a = (0, index_js_1.fromInt32Array)(data, [1]);
            (0, vitest_1.expect)(a.shape).toEqual([1]);
            (0, vitest_1.expect)(a.dtype).toBe('int32');
        });
        (0, vitest_1.it)('should handle 3D shape', () => {
            const data = new Int32Array(12);
            const a = (0, index_js_1.fromInt32Array)(data, [2, 3, 2]);
            (0, vitest_1.expect)(a.shape).toEqual([2, 3, 2]);
            (0, vitest_1.expect)(a.size).toBe(12);
        });
    });
    (0, vitest_1.describe)('all supported dtypes via zeros', () => {
        const dtypeList = [
            'bool', 'int8', 'int16', 'int32', 'int64',
            'uint8', 'uint16', 'uint32', 'uint64',
            'float16', 'float32', 'float64',
            'complex64', 'complex128',
        ];
        for (const dt of dtypeList) {
            (0, vitest_1.it)(`should create zeros with dtype=${dt}`, () => {
                const a = (0, index_js_1.zeros)([3], dt);
                (0, vitest_1.expect)(a.dtype).toBe(dt);
                (0, vitest_1.expect)(a.size).toBe(3);
            });
        }
    });
});
//# sourceMappingURL=creation.test.js.map