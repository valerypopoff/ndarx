"use strict";
/**
 * Data value verification tests for ndarx.
 *
 * These tests use the item() method to verify that array creation functions
 * actually produce correct element values, not just correct metadata.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const index_js_1 = require("../../index.js");
(0, vitest_1.describe)('zeros values', () => {
    (0, vitest_1.it)('float64 zeros should contain 0.0', () => {
        const a = (0, index_js_1.zeros)([3, 4]);
        for (let i = 0; i < 3; i++) {
            for (let j = 0; j < 4; j++) {
                (0, vitest_1.expect)(a.item([i, j])).toBe(0);
            }
        }
    });
    (0, vitest_1.it)('int32 zeros should contain 0', () => {
        const a = (0, index_js_1.zeros)([5], 'int32');
        for (let i = 0; i < 5; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(0);
        }
    });
    (0, vitest_1.it)('float32 zeros should contain 0.0', () => {
        const a = (0, index_js_1.zeros)([2, 3], 'float32');
        for (let i = 0; i < 2; i++) {
            for (let j = 0; j < 3; j++) {
                (0, vitest_1.expect)(a.item([i, j])).toBe(0);
            }
        }
    });
    (0, vitest_1.it)('bool zeros should contain 0', () => {
        const a = (0, index_js_1.zeros)([3], 'bool');
        for (let i = 0; i < 3; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(0);
        }
    });
    (0, vitest_1.it)('0-d zeros should contain 0', () => {
        const a = (0, index_js_1.zeros)([]);
        (0, vitest_1.expect)(a.item([])).toBe(0);
    });
});
(0, vitest_1.describe)('ones values', () => {
    (0, vitest_1.it)('float64 ones should contain 1.0', () => {
        const a = (0, index_js_1.ones)([3, 4]);
        for (let i = 0; i < 3; i++) {
            for (let j = 0; j < 4; j++) {
                (0, vitest_1.expect)(a.item([i, j])).toBe(1);
            }
        }
    });
    (0, vitest_1.it)('int32 ones should contain 1', () => {
        const a = (0, index_js_1.ones)([5], 'int32');
        for (let i = 0; i < 5; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(1);
        }
    });
    (0, vitest_1.it)('float32 ones should contain 1.0', () => {
        const a = (0, index_js_1.ones)([4], 'float32');
        for (let i = 0; i < 4; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(1);
        }
    });
    (0, vitest_1.it)('int8 ones should contain 1', () => {
        const a = (0, index_js_1.ones)([3], 'int8');
        for (let i = 0; i < 3; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(1);
        }
    });
    (0, vitest_1.it)('uint8 ones should contain 1', () => {
        const a = (0, index_js_1.ones)([3], 'uint8');
        for (let i = 0; i < 3; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(1);
        }
    });
    (0, vitest_1.it)('int64 ones should contain 1', () => {
        const a = (0, index_js_1.ones)([2], 'int64');
        for (let i = 0; i < 2; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(1);
        }
    });
    (0, vitest_1.it)('bool ones should contain 1', () => {
        const a = (0, index_js_1.ones)([3], 'bool');
        for (let i = 0; i < 3; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(1);
        }
    });
    (0, vitest_1.it)('0-d ones should contain 1', () => {
        const a = (0, index_js_1.ones)([]);
        (0, vitest_1.expect)(a.item([])).toBe(1);
    });
});
(0, vitest_1.describe)('fromFloat64Array values', () => {
    (0, vitest_1.it)('should preserve specific values in 1D', () => {
        const data = new Float64Array([10.5, 20.25, 30.75]);
        const a = (0, index_js_1.fromFloat64Array)(data, [3]);
        (0, vitest_1.expect)(a.item([0])).toBe(10.5);
        (0, vitest_1.expect)(a.item([1])).toBe(20.25);
        (0, vitest_1.expect)(a.item([2])).toBe(30.75);
    });
    (0, vitest_1.it)('should preserve values in 2D with correct indexing', () => {
        const data = new Float64Array([1, 2, 3, 4, 5, 6]);
        const a = (0, index_js_1.fromFloat64Array)(data, [2, 3]);
        // Row 0: 1, 2, 3
        (0, vitest_1.expect)(a.item([0, 0])).toBe(1);
        (0, vitest_1.expect)(a.item([0, 1])).toBe(2);
        (0, vitest_1.expect)(a.item([0, 2])).toBe(3);
        // Row 1: 4, 5, 6
        (0, vitest_1.expect)(a.item([1, 0])).toBe(4);
        (0, vitest_1.expect)(a.item([1, 1])).toBe(5);
        (0, vitest_1.expect)(a.item([1, 2])).toBe(6);
    });
    (0, vitest_1.it)('should preserve values in 3D', () => {
        // 2x2x2 array with values 0-7
        const data = new Float64Array([0, 1, 2, 3, 4, 5, 6, 7]);
        const a = (0, index_js_1.fromFloat64Array)(data, [2, 2, 2]);
        (0, vitest_1.expect)(a.item([0, 0, 0])).toBe(0);
        (0, vitest_1.expect)(a.item([0, 0, 1])).toBe(1);
        (0, vitest_1.expect)(a.item([0, 1, 0])).toBe(2);
        (0, vitest_1.expect)(a.item([0, 1, 1])).toBe(3);
        (0, vitest_1.expect)(a.item([1, 0, 0])).toBe(4);
        (0, vitest_1.expect)(a.item([1, 0, 1])).toBe(5);
        (0, vitest_1.expect)(a.item([1, 1, 0])).toBe(6);
        (0, vitest_1.expect)(a.item([1, 1, 1])).toBe(7);
    });
    (0, vitest_1.it)('should handle negative values and special floats', () => {
        const data = new Float64Array([-1.5, 0, 1e-10, 1e10]);
        const a = (0, index_js_1.fromFloat64Array)(data, [4]);
        (0, vitest_1.expect)(a.item([0])).toBe(-1.5);
        (0, vitest_1.expect)(a.item([1])).toBe(0);
        (0, vitest_1.expect)(a.item([2])).toBe(1e-10);
        (0, vitest_1.expect)(a.item([3])).toBe(1e10);
    });
});
(0, vitest_1.describe)('fromInt32Array values', () => {
    (0, vitest_1.it)('should preserve specific values', () => {
        const data = new Int32Array([10, -20, 30, -40]);
        const a = (0, index_js_1.fromInt32Array)(data, [2, 2]);
        (0, vitest_1.expect)(a.item([0, 0])).toBe(10);
        (0, vitest_1.expect)(a.item([0, 1])).toBe(-20);
        (0, vitest_1.expect)(a.item([1, 0])).toBe(30);
        (0, vitest_1.expect)(a.item([1, 1])).toBe(-40);
    });
    (0, vitest_1.it)('should handle large values', () => {
        const data = new Int32Array([2147483647, -2147483648, 0]);
        const a = (0, index_js_1.fromInt32Array)(data, [3]);
        (0, vitest_1.expect)(a.item([0])).toBe(2147483647);
        (0, vitest_1.expect)(a.item([1])).toBe(-2147483648);
        (0, vitest_1.expect)(a.item([2])).toBe(0);
    });
});
(0, vitest_1.describe)('copy preserves values', () => {
    (0, vitest_1.it)('copy of float64 array preserves all values', () => {
        const data = new Float64Array([1, 2, 3, 4, 5, 6]);
        const a = (0, index_js_1.fromFloat64Array)(data, [2, 3]);
        const c = a.copy();
        (0, vitest_1.expect)(c.isView).toBe(false);
        for (let i = 0; i < 2; i++) {
            for (let j = 0; j < 3; j++) {
                (0, vitest_1.expect)(c.item([i, j])).toBe(a.item([i, j]));
            }
        }
    });
    (0, vitest_1.it)('copy of transpose preserves transposed values', () => {
        const data = new Float64Array([1, 2, 3, 4, 5, 6]);
        const a = (0, index_js_1.fromFloat64Array)(data, [2, 3]);
        const t = a.T;
        const c = t.copy();
        (0, vitest_1.expect)(c.shape).toEqual([3, 2]);
        (0, vitest_1.expect)(c.isView).toBe(false);
        // c[i,j] should equal a[j,i]
        (0, vitest_1.expect)(c.item([0, 0])).toBe(1); // a[0,0]
        (0, vitest_1.expect)(c.item([0, 1])).toBe(4); // a[1,0]
        (0, vitest_1.expect)(c.item([1, 0])).toBe(2); // a[0,1]
        (0, vitest_1.expect)(c.item([1, 1])).toBe(5); // a[1,1]
        (0, vitest_1.expect)(c.item([2, 0])).toBe(3); // a[0,2]
        (0, vitest_1.expect)(c.item([2, 1])).toBe(6); // a[1,2]
    });
});
(0, vitest_1.describe)('transpose values', () => {
    (0, vitest_1.it)('transpose reverses element access order', () => {
        const data = new Float64Array([1, 2, 3, 4, 5, 6]);
        const a = (0, index_js_1.fromFloat64Array)(data, [2, 3]);
        const t = a.T;
        // t[i,j] = a[j,i]
        (0, vitest_1.expect)(t.item([0, 0])).toBe(1); // a[0,0]
        (0, vitest_1.expect)(t.item([1, 0])).toBe(2); // a[0,1]
        (0, vitest_1.expect)(t.item([2, 0])).toBe(3); // a[0,2]
        (0, vitest_1.expect)(t.item([0, 1])).toBe(4); // a[1,0]
        (0, vitest_1.expect)(t.item([1, 1])).toBe(5); // a[1,1]
        (0, vitest_1.expect)(t.item([2, 1])).toBe(6); // a[1,2]
    });
    (0, vitest_1.it)('double transpose returns original values', () => {
        const data = new Float64Array([10, 20, 30, 40, 50, 60]);
        const a = (0, index_js_1.fromFloat64Array)(data, [2, 3]);
        const tt = a.T.T;
        for (let i = 0; i < 2; i++) {
            for (let j = 0; j < 3; j++) {
                (0, vitest_1.expect)(tt.item([i, j])).toBe(a.item([i, j]));
            }
        }
    });
});
(0, vitest_1.describe)('reshape values', () => {
    (0, vitest_1.it)('reshape preserves element order', () => {
        const data = new Float64Array([1, 2, 3, 4, 5, 6]);
        const a = (0, index_js_1.fromFloat64Array)(data, [2, 3]);
        const r = a.reshape([6]);
        for (let i = 0; i < 6; i++) {
            (0, vitest_1.expect)(r.item([i])).toBe(i + 1);
        }
    });
    (0, vitest_1.it)('reshape 1D to 2D preserves values in C order', () => {
        const data = new Float64Array([1, 2, 3, 4, 5, 6]);
        const a = (0, index_js_1.fromFloat64Array)(data, [6]);
        const r = a.reshape([2, 3]);
        (0, vitest_1.expect)(r.item([0, 0])).toBe(1);
        (0, vitest_1.expect)(r.item([0, 1])).toBe(2);
        (0, vitest_1.expect)(r.item([0, 2])).toBe(3);
        (0, vitest_1.expect)(r.item([1, 0])).toBe(4);
        (0, vitest_1.expect)(r.item([1, 1])).toBe(5);
        (0, vitest_1.expect)(r.item([1, 2])).toBe(6);
    });
    (0, vitest_1.it)('reshape with -1 inferred dim preserves values', () => {
        const data = new Float64Array([1, 2, 3, 4, 5, 6]);
        const a = (0, index_js_1.fromFloat64Array)(data, [6]);
        const r = a.reshape([3, -1]);
        (0, vitest_1.expect)(r.shape).toEqual([3, 2]);
        (0, vitest_1.expect)(r.item([0, 0])).toBe(1);
        (0, vitest_1.expect)(r.item([0, 1])).toBe(2);
        (0, vitest_1.expect)(r.item([1, 0])).toBe(3);
        (0, vitest_1.expect)(r.item([1, 1])).toBe(4);
        (0, vitest_1.expect)(r.item([2, 0])).toBe(5);
        (0, vitest_1.expect)(r.item([2, 1])).toBe(6);
    });
});
(0, vitest_1.describe)('ones with all dtypes values', () => {
    const dtypeList = [
        'bool', 'int8', 'int16', 'int32', 'int64',
        'uint8', 'uint16', 'uint32', 'uint64',
        'float16', 'float32', 'float64',
        'complex64', 'complex128',
    ];
    for (const dt of dtypeList) {
        (0, vitest_1.it)(`ones with dtype=${dt} should contain 1`, () => {
            const a = (0, index_js_1.ones)([3], dt);
            (0, vitest_1.expect)(a.dtype).toBe(dt);
            (0, vitest_1.expect)(a.size).toBe(3);
            // item() returns real part for complex, which is 1.0
            for (let i = 0; i < 3; i++) {
                (0, vitest_1.expect)(a.item([i])).toBe(1);
            }
        });
    }
});
(0, vitest_1.describe)('zeros with all dtypes values', () => {
    const dtypeList = [
        'bool', 'int8', 'int16', 'int32', 'int64',
        'uint8', 'uint16', 'uint32', 'uint64',
        'float16', 'float32', 'float64',
        'complex64', 'complex128',
    ];
    for (const dt of dtypeList) {
        (0, vitest_1.it)(`zeros with dtype=${dt} should contain 0`, () => {
            const a = (0, index_js_1.zeros)([3], dt);
            for (let i = 0; i < 3; i++) {
                (0, vitest_1.expect)(a.item([i])).toBe(0);
            }
        });
    }
});
(0, vitest_1.describe)('view/copy memory relationship (Phase 1 item 12)', () => {
    (0, vitest_1.it)('transpose shares memory with original', () => {
        const a = (0, index_js_1.zeros)([3, 4]);
        const t = a.T;
        (0, vitest_1.expect)(t.sharesMemory(a)).toBe(true);
        (0, vitest_1.expect)(a.sharesMemory(t)).toBe(true);
    });
    (0, vitest_1.it)('reshape shares memory with original', () => {
        const a = (0, index_js_1.zeros)([3, 4]);
        const r = a.reshape([12]);
        (0, vitest_1.expect)(r.sharesMemory(a)).toBe(true);
    });
    (0, vitest_1.it)('copy does NOT share memory with original', () => {
        const a = (0, index_js_1.zeros)([3, 4]);
        const c = a.copy();
        (0, vitest_1.expect)(c.sharesMemory(a)).toBe(false);
    });
    (0, vitest_1.it)('copy of transpose does NOT share memory', () => {
        const a = (0, index_js_1.zeros)([3, 4]);
        const c = a.T.copy();
        (0, vitest_1.expect)(c.sharesMemory(a)).toBe(false);
    });
    (0, vitest_1.it)('bufferPtr matches for views, differs for copies', () => {
        const a = (0, index_js_1.zeros)([3, 4]);
        const t = a.T;
        const c = a.copy();
        (0, vitest_1.expect)(t.bufferPtr()).toBe(a.bufferPtr());
        (0, vitest_1.expect)(c.bufferPtr()).not.toBe(a.bufferPtr());
    });
    (0, vitest_1.it)('independent arrays do not share memory', () => {
        const a = (0, index_js_1.zeros)([3, 4]);
        const b = (0, index_js_1.zeros)([3, 4]);
        (0, vitest_1.expect)(a.sharesMemory(b)).toBe(false);
    });
});
(0, vitest_1.describe)('contiguity flags', () => {
    (0, vitest_1.it)('2D C-contiguous array', () => {
        const a = (0, index_js_1.zeros)([3, 4]);
        (0, vitest_1.expect)(a.isCContiguous).toBe(true);
        (0, vitest_1.expect)(a.isFContiguous).toBe(false);
    });
    (0, vitest_1.it)('1D array is both C and F contiguous', () => {
        const a = (0, index_js_1.zeros)([5]);
        (0, vitest_1.expect)(a.isCContiguous).toBe(true);
        (0, vitest_1.expect)(a.isFContiguous).toBe(true);
    });
    (0, vitest_1.it)('0-d array is both C and F contiguous', () => {
        const a = (0, index_js_1.zeros)([]);
        (0, vitest_1.expect)(a.isCContiguous).toBe(true);
        (0, vitest_1.expect)(a.isFContiguous).toBe(true);
    });
    (0, vitest_1.it)('transpose of 2D is F-contiguous, not C', () => {
        const a = (0, index_js_1.zeros)([3, 4]);
        const t = a.T;
        (0, vitest_1.expect)(t.isCContiguous).toBe(false);
        (0, vitest_1.expect)(t.isFContiguous).toBe(true);
    });
    (0, vitest_1.it)('transpose of 1D remains both contiguous', () => {
        const a = (0, index_js_1.zeros)([5]);
        const t = a.T;
        (0, vitest_1.expect)(t.isCContiguous).toBe(true);
        (0, vitest_1.expect)(t.isFContiguous).toBe(true);
    });
});
(0, vitest_1.describe)('float16 item() round-trip', () => {
    (0, vitest_1.it)('ones float16 should read back as 1', () => {
        const a = (0, index_js_1.ones)([3], 'float16');
        for (let i = 0; i < 3; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(1);
        }
    });
    (0, vitest_1.it)('zeros float16 should read back as 0', () => {
        const a = (0, index_js_1.zeros)([3], 'float16');
        for (let i = 0; i < 3; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(0);
        }
    });
    (0, vitest_1.it)('full float16 with small value', () => {
        const a = (0, index_js_1.full)([2], 0.5, 'float16');
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(0.5, 3);
        (0, vitest_1.expect)(a.item([1])).toBeCloseTo(0.5, 3);
    });
});
(0, vitest_1.describe)('fromFloat64Array 0-d edge case', () => {
    (0, vitest_1.it)('should create a 0-d scalar from single-element Float64Array', () => {
        const data = new Float64Array([42.0]);
        const a = (0, index_js_1.fromFloat64Array)(data, []);
        (0, vitest_1.expect)(a.ndim).toBe(0);
        (0, vitest_1.expect)(a.size).toBe(1);
        (0, vitest_1.expect)(a.item([])).toBe(42);
    });
});
(0, vitest_1.describe)('fromInt32Array 0-d edge case', () => {
    (0, vitest_1.it)('should create a 0-d scalar from single-element Int32Array', () => {
        const data = new Int32Array([99]);
        const a = (0, index_js_1.fromInt32Array)(data, []);
        (0, vitest_1.expect)(a.ndim).toBe(0);
        (0, vitest_1.expect)(a.size).toBe(1);
        (0, vitest_1.expect)(a.item([])).toBe(99);
    });
});
(0, vitest_1.describe)('full with complex dtypes', () => {
    (0, vitest_1.it)('full complex64 should have real part equal to fill value', () => {
        const a = (0, index_js_1.full)([2], 5.0, 'complex64');
        (0, vitest_1.expect)(a.dtype).toBe('complex64');
        (0, vitest_1.expect)(a.nbytes).toBe(16); // 2 * 8
        // item() returns real part
        (0, vitest_1.expect)(a.item([0])).toBe(5);
        (0, vitest_1.expect)(a.item([1])).toBe(5);
    });
    (0, vitest_1.it)('full complex128 should have real part equal to fill value', () => {
        const a = (0, index_js_1.full)([2], 3.14, 'complex128');
        (0, vitest_1.expect)(a.dtype).toBe('complex128');
        (0, vitest_1.expect)(a.nbytes).toBe(32); // 2 * 16
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(3.14, 10);
        (0, vitest_1.expect)(a.item([1])).toBeCloseTo(3.14, 10);
    });
});
(0, vitest_1.describe)('arange with non-default dtypes', () => {
    (0, vitest_1.it)('arange float32', () => {
        const a = (0, index_js_1.arange)(0, 3, 1, 'float32');
        (0, vitest_1.expect)(a.dtype).toBe('float32');
        (0, vitest_1.expect)(a.size).toBe(3);
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(0, 5);
        (0, vitest_1.expect)(a.item([2])).toBeCloseTo(2, 5);
    });
    (0, vitest_1.it)('arange uint8', () => {
        const a = (0, index_js_1.arange)(0, 5, 1, 'uint8');
        (0, vitest_1.expect)(a.dtype).toBe('uint8');
        (0, vitest_1.expect)(a.size).toBe(5);
        for (let i = 0; i < 5; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(i);
        }
    });
});
(0, vitest_1.describe)('linspace with non-default dtypes', () => {
    (0, vitest_1.it)('linspace int32', () => {
        const a = (0, index_js_1.linspace)(0, 4, 5, 'int32');
        (0, vitest_1.expect)(a.dtype).toBe('int32');
        (0, vitest_1.expect)(a.item([0])).toBe(0);
        (0, vitest_1.expect)(a.item([4])).toBe(4);
    });
});
(0, vitest_1.describe)('fromFloat64Array zero-size', () => {
    (0, vitest_1.it)('should handle zero-size 1D shape', () => {
        const data = new Float64Array([]);
        const a = (0, index_js_1.fromFloat64Array)(data, [0]);
        (0, vitest_1.expect)(a.shape).toEqual([0]);
        (0, vitest_1.expect)(a.size).toBe(0);
        (0, vitest_1.expect)(a.nbytes).toBe(0);
    });
    (0, vitest_1.it)('should handle zero-size 2D shape', () => {
        const data = new Float64Array([]);
        const a = (0, index_js_1.fromFloat64Array)(data, [0, 4]);
        (0, vitest_1.expect)(a.shape).toEqual([0, 4]);
        (0, vitest_1.expect)(a.size).toBe(0);
    });
});
(0, vitest_1.describe)('fromInt32Array zero-size', () => {
    (0, vitest_1.it)('should handle zero-size 1D shape', () => {
        const data = new Int32Array([]);
        const a = (0, index_js_1.fromInt32Array)(data, [0]);
        (0, vitest_1.expect)(a.shape).toEqual([0]);
        (0, vitest_1.expect)(a.size).toBe(0);
        (0, vitest_1.expect)(a.dtype).toBe('int32');
    });
});
(0, vitest_1.describe)('copy of zero-size array', () => {
    (0, vitest_1.it)('should copy zero-size array preserving shape', () => {
        const a = (0, index_js_1.zeros)([0, 4]);
        const c = a.copy();
        (0, vitest_1.expect)(c.shape).toEqual([0, 4]);
        (0, vitest_1.expect)(c.size).toBe(0);
        (0, vitest_1.expect)(c.isView).toBe(false);
    });
    (0, vitest_1.it)('should copy zero-size 3D array', () => {
        const a = (0, index_js_1.zeros)([3, 0, 4]);
        const c = a.copy();
        (0, vitest_1.expect)(c.shape).toEqual([3, 0, 4]);
        (0, vitest_1.expect)(c.size).toBe(0);
        (0, vitest_1.expect)(c.isView).toBe(false);
    });
});
(0, vitest_1.describe)('reshape zero-size with -1', () => {
    (0, vitest_1.it)('reshape [0] to [0, -1] should give [0, 1]', () => {
        const a = (0, index_js_1.zeros)([0]);
        const r = a.reshape([0, -1]);
        (0, vitest_1.expect)(r.shape).toEqual([0, 1]);
        (0, vitest_1.expect)(r.size).toBe(0);
    });
    (0, vitest_1.it)('reshape [0] to [-1, 3] should give [0, 3]', () => {
        const a = (0, index_js_1.zeros)([0]);
        const r = a.reshape([-1, 3]);
        (0, vitest_1.expect)(r.shape).toEqual([0, 3]);
        (0, vitest_1.expect)(r.size).toBe(0);
    });
    (0, vitest_1.it)('reshape zero-size to zero-size explicit', () => {
        const a = (0, index_js_1.zeros)([0, 4]);
        const r = a.reshape([0, 2, 2]);
        (0, vitest_1.expect)(r.shape).toEqual([0, 2, 2]);
        (0, vitest_1.expect)(r.size).toBe(0);
    });
});
(0, vitest_1.describe)('item error handling', () => {
    (0, vitest_1.it)('should throw for out-of-bounds index', () => {
        const a = (0, index_js_1.zeros)([3, 4]);
        (0, vitest_1.expect)(() => a.item([3, 0])).toThrow();
        (0, vitest_1.expect)(() => a.item([0, 4])).toThrow();
    });
    (0, vitest_1.it)('should throw for wrong number of dimensions', () => {
        const a = (0, index_js_1.zeros)([3, 4]);
        (0, vitest_1.expect)(() => a.item([0])).toThrow();
        (0, vitest_1.expect)(() => a.item([0, 0, 0])).toThrow();
    });
    (0, vitest_1.it)('should work for 0-d array with empty indices', () => {
        const a = (0, index_js_1.zeros)([]);
        (0, vitest_1.expect)(a.item([])).toBe(0);
    });
});
(0, vitest_1.describe)('copy contiguity guarantees', () => {
    (0, vitest_1.it)('copy always produces C-contiguous array', () => {
        const a = (0, index_js_1.zeros)([3, 4]);
        const t = a.T;
        (0, vitest_1.expect)(t.isCContiguous).toBe(false);
        const c = t.copy();
        (0, vitest_1.expect)(c.isCContiguous).toBe(true);
        (0, vitest_1.expect)(c.isView).toBe(false);
    });
    (0, vitest_1.it)('copy of reshaped array is C-contiguous', () => {
        const a = (0, index_js_1.zeros)([2, 6]);
        const r = a.reshape([3, 4]);
        const c = r.copy();
        (0, vitest_1.expect)(c.isCContiguous).toBe(true);
        (0, vitest_1.expect)(c.isView).toBe(false);
        (0, vitest_1.expect)(c.sharesMemory(r)).toBe(false);
    });
    (0, vitest_1.it)('copy of 1D is both C and F contiguous', () => {
        const a = (0, index_js_1.arange)(5);
        const c = a.copy();
        (0, vitest_1.expect)(c.isCContiguous).toBe(true);
        (0, vitest_1.expect)(c.isFContiguous).toBe(true);
        (0, vitest_1.expect)(c.isView).toBe(false);
    });
});
(0, vitest_1.describe)('item with negative signed-int values', () => {
    (0, vitest_1.it)('int8 negative value', () => {
        const a = (0, index_js_1.full)([1], -42, 'int8');
        (0, vitest_1.expect)(a.item([0])).toBe(-42);
    });
    (0, vitest_1.it)('int16 min value', () => {
        const a = (0, index_js_1.full)([1], -32768, 'int16');
        (0, vitest_1.expect)(a.item([0])).toBe(-32768);
    });
    (0, vitest_1.it)('int32 negative value', () => {
        const a = (0, index_js_1.full)([1], -100000, 'int32');
        (0, vitest_1.expect)(a.item([0])).toBe(-100000);
    });
    (0, vitest_1.it)('int64 negative value', () => {
        const a = (0, index_js_1.full)([1], -999, 'int64');
        (0, vitest_1.expect)(a.item([0])).toBe(-999);
    });
});
(0, vitest_1.describe)('full with negative fill for integer types', () => {
    (0, vitest_1.it)('negative fill with int32 preserves sign', () => {
        const a = (0, index_js_1.full)([3], -7, 'int32');
        for (let i = 0; i < 3; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(-7);
        }
    });
    (0, vitest_1.it)('negative fill with uint8 saturates to 0 (Rust semantics)', () => {
        const a = (0, index_js_1.full)([2], -5, 'uint8');
        for (let i = 0; i < 2; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(0);
        }
    });
    (0, vitest_1.it)('negative fill with uint16 saturates to 0', () => {
        const a = (0, index_js_1.full)([2], -1, 'uint16');
        for (let i = 0; i < 2; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(0);
        }
    });
    (0, vitest_1.it)('overflow fill with uint8 saturates to 255', () => {
        const a = (0, index_js_1.full)([2], 300, 'uint8');
        for (let i = 0; i < 2; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(255);
        }
    });
});
(0, vitest_1.describe)('arange with less common dtypes', () => {
    (0, vitest_1.it)('arange negative step with int32', () => {
        const a = (0, index_js_1.arange)(5, 0, -1, 'int32');
        (0, vitest_1.expect)(a.dtype).toBe('int32');
        (0, vitest_1.expect)(a.size).toBe(5);
        (0, vitest_1.expect)(a.item([0])).toBe(5);
        (0, vitest_1.expect)(a.item([4])).toBe(1);
    });
    (0, vitest_1.it)('arange with int8', () => {
        const a = (0, index_js_1.arange)(0, 5, 1, 'int8');
        (0, vitest_1.expect)(a.dtype).toBe('int8');
        (0, vitest_1.expect)(a.size).toBe(5);
        for (let i = 0; i < 5; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(i);
        }
    });
    (0, vitest_1.it)('arange with float16', () => {
        const a = (0, index_js_1.arange)(0, 3, 1, 'float16');
        (0, vitest_1.expect)(a.dtype).toBe('float16');
        (0, vitest_1.expect)(a.size).toBe(3);
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(0, 2);
        (0, vitest_1.expect)(a.item([2])).toBeCloseTo(2, 2);
    });
});
(0, vitest_1.describe)('linspace with less common dtypes', () => {
    (0, vitest_1.it)('linspace with float16', () => {
        const a = (0, index_js_1.linspace)(0, 1, 3, 'float16');
        (0, vitest_1.expect)(a.dtype).toBe('float16');
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(0, 2);
        (0, vitest_1.expect)(a.item([1])).toBeCloseTo(0.5, 2);
        (0, vitest_1.expect)(a.item([2])).toBeCloseTo(1, 2);
    });
    (0, vitest_1.it)('linspace with uint8', () => {
        const a = (0, index_js_1.linspace)(0, 10, 11, 'uint8');
        (0, vitest_1.expect)(a.dtype).toBe('uint8');
        (0, vitest_1.expect)(a.item([0])).toBe(0);
        (0, vitest_1.expect)(a.item([10])).toBe(10);
        (0, vitest_1.expect)(a.item([5])).toBe(5);
    });
    (0, vitest_1.it)('linspace with int8', () => {
        const a = (0, index_js_1.linspace)(0, 4, 5, 'int8');
        (0, vitest_1.expect)(a.dtype).toBe('int8');
        (0, vitest_1.expect)(a.item([0])).toBe(0);
        (0, vitest_1.expect)(a.item([4])).toBe(4);
    });
});
(0, vitest_1.describe)('transpose preserves view memory relationship', () => {
    (0, vitest_1.it)('reshape then transpose shares memory', () => {
        const a = (0, index_js_1.arange)(12);
        const r = a.reshape([3, 4]);
        const t = r.T;
        (0, vitest_1.expect)(t.sharesMemory(a)).toBe(true);
        (0, vitest_1.expect)(t.sharesMemory(r)).toBe(true);
    });
    (0, vitest_1.it)('double transpose shares memory with original', () => {
        const a = (0, index_js_1.zeros)([3, 4]);
        const tt = a.T.T;
        (0, vitest_1.expect)(tt.sharesMemory(a)).toBe(true);
    });
});
(0, vitest_1.describe)('NaN/Infinity → integer dtype encoding (Rust saturating cast)', () => {
    (0, vitest_1.it)('NaN stored as int32 gives 0', () => {
        const a = (0, index_js_1.array)([NaN], [1], 'int32');
        (0, vitest_1.expect)(a.item([0])).toBe(0);
    });
    (0, vitest_1.it)('NaN stored as uint8 gives 0', () => {
        const a = (0, index_js_1.array)([NaN], [1], 'uint8');
        (0, vitest_1.expect)(a.item([0])).toBe(0);
    });
    (0, vitest_1.it)('NaN stored as int8 gives 0', () => {
        const a = (0, index_js_1.array)([NaN], [1], 'int8');
        (0, vitest_1.expect)(a.item([0])).toBe(0);
    });
    (0, vitest_1.it)('NaN stored as int64 gives 0', () => {
        const a = (0, index_js_1.array)([NaN], [1], 'int64');
        (0, vitest_1.expect)(a.item([0])).toBe(0);
    });
    (0, vitest_1.it)('+Infinity stored as int32 gives MAX', () => {
        const a = (0, index_js_1.array)([Infinity], [1], 'int32');
        (0, vitest_1.expect)(a.item([0])).toBe(2147483647);
    });
    (0, vitest_1.it)('-Infinity stored as int32 gives MIN', () => {
        const a = (0, index_js_1.array)([-Infinity], [1], 'int32');
        (0, vitest_1.expect)(a.item([0])).toBe(-2147483648);
    });
    (0, vitest_1.it)('+Infinity stored as uint8 gives 255', () => {
        const a = (0, index_js_1.array)([Infinity], [1], 'uint8');
        (0, vitest_1.expect)(a.item([0])).toBe(255);
    });
    (0, vitest_1.it)('-Infinity stored as uint8 gives 0', () => {
        const a = (0, index_js_1.array)([-Infinity], [1], 'uint8');
        (0, vitest_1.expect)(a.item([0])).toBe(0);
    });
    (0, vitest_1.it)('NaN stored as bool gives 1 (NaN != 0)', () => {
        const a = (0, index_js_1.full)([1], NaN, 'bool');
        (0, vitest_1.expect)(a.item([0])).toBe(1);
    });
});
(0, vitest_1.describe)('NaN/Infinity preserved in float dtypes', () => {
    (0, vitest_1.it)('NaN stored as float64 gives NaN', () => {
        const a = (0, index_js_1.array)([NaN], [1]);
        (0, vitest_1.expect)(a.item([0])).toBeNaN();
    });
    (0, vitest_1.it)('NaN stored as float32 gives NaN', () => {
        const a = (0, index_js_1.array)([NaN], [1], 'float32');
        (0, vitest_1.expect)(a.item([0])).toBeNaN();
    });
    (0, vitest_1.it)('+Infinity stored as float64 gives Infinity', () => {
        const a = (0, index_js_1.array)([Infinity], [1]);
        (0, vitest_1.expect)(a.item([0])).toBe(Infinity);
    });
    (0, vitest_1.it)('-Infinity stored as float64 gives -Infinity', () => {
        const a = (0, index_js_1.array)([-Infinity], [1]);
        (0, vitest_1.expect)(a.item([0])).toBe(-Infinity);
    });
    (0, vitest_1.it)('+Infinity stored as float32 gives Infinity', () => {
        const a = (0, index_js_1.array)([Infinity], [1], 'float32');
        (0, vitest_1.expect)(a.item([0])).toBe(Infinity);
    });
});
(0, vitest_1.describe)('complex dtype arange/linspace', () => {
    (0, vitest_1.it)('arange with complex128 dtype', () => {
        const a = (0, index_js_1.arange)(0, 3, 1, 'complex128');
        (0, vitest_1.expect)(a.dtype).toBe('complex128');
        (0, vitest_1.expect)(a.size).toBe(3);
        (0, vitest_1.expect)(a.item([0])).toBe(0);
        (0, vitest_1.expect)(a.item([1])).toBe(1);
        (0, vitest_1.expect)(a.item([2])).toBe(2);
    });
    (0, vitest_1.it)('arange with complex64 dtype', () => {
        const a = (0, index_js_1.arange)(0, 3, 1, 'complex64');
        (0, vitest_1.expect)(a.dtype).toBe('complex64');
        (0, vitest_1.expect)(a.size).toBe(3);
        (0, vitest_1.expect)(a.item([0])).toBe(0);
        (0, vitest_1.expect)(a.item([1])).toBe(1);
        (0, vitest_1.expect)(a.item([2])).toBe(2);
    });
    (0, vitest_1.it)('linspace with complex128 dtype', () => {
        const a = (0, index_js_1.linspace)(0, 1, 3, 'complex128');
        (0, vitest_1.expect)(a.dtype).toBe('complex128');
        (0, vitest_1.expect)(a.size).toBe(3);
        (0, vitest_1.expect)(a.item([0])).toBe(0);
        (0, vitest_1.expect)(a.item([1])).toBeCloseTo(0.5, 10);
        (0, vitest_1.expect)(a.item([2])).toBeCloseTo(1.0, 10);
    });
    (0, vitest_1.it)('linspace with complex64 dtype', () => {
        const a = (0, index_js_1.linspace)(0, 1, 3, 'complex64');
        (0, vitest_1.expect)(a.dtype).toBe('complex64');
        (0, vitest_1.expect)(a.size).toBe(3);
        (0, vitest_1.expect)(a.item([0])).toBeCloseTo(0, 5);
        (0, vitest_1.expect)(a.item([1])).toBeCloseTo(0.5, 5);
        (0, vitest_1.expect)(a.item([2])).toBeCloseTo(1.0, 5);
    });
});
(0, vitest_1.describe)('linspace boundary cases', () => {
    (0, vitest_1.it)('linspace with exactly 2 points', () => {
        const a = (0, index_js_1.linspace)(0, 10, 2);
        (0, vitest_1.expect)(a.size).toBe(2);
        (0, vitest_1.expect)(a.item([0])).toBe(0);
        (0, vitest_1.expect)(a.item([1])).toBe(10);
    });
    (0, vitest_1.it)('linspace descending with 5 points', () => {
        const a = (0, index_js_1.linspace)(10, -10, 5);
        (0, vitest_1.expect)(a.item([0])).toBe(10);
        (0, vitest_1.expect)(a.item([1])).toBe(5);
        (0, vitest_1.expect)(a.item([2])).toBeCloseTo(0, 10);
        (0, vitest_1.expect)(a.item([3])).toBe(-5);
        (0, vitest_1.expect)(a.item([4])).toBe(-10);
    });
});
(0, vitest_1.describe)('copy of transpose preserves all element values', () => {
    (0, vitest_1.it)('3D transpose copy preserves values', () => {
        const data = Array.from({ length: 24 }, (_, i) => i);
        const a = (0, index_js_1.array)(data, [2, 3, 4]);
        const t = a.T; // shape [4, 3, 2]
        const c = t.copy();
        (0, vitest_1.expect)(c.shape).toEqual([4, 3, 2]);
        (0, vitest_1.expect)(c.isCContiguous).toBe(true);
        (0, vitest_1.expect)(c.isView).toBe(false);
        // t[i,j,k] = a[k,j,i] = k*12 + j*4 + i
        for (let i = 0; i < 4; i++) {
            for (let j = 0; j < 3; j++) {
                for (let k = 0; k < 2; k++) {
                    (0, vitest_1.expect)(c.item([i, j, k])).toBe(k * 12 + j * 4 + i);
                }
            }
        }
    });
});
(0, vitest_1.describe)('fromFloat64Array 0-d wrong data length', () => {
    (0, vitest_1.it)('should reject 2 elements for 0-d shape', () => {
        const data = new Float64Array([1, 2]);
        (0, vitest_1.expect)(() => (0, index_js_1.fromFloat64Array)(data, [])).toThrow();
    });
    (0, vitest_1.it)('should reject 0 elements for 0-d shape', () => {
        const data = new Float64Array([]);
        (0, vitest_1.expect)(() => (0, index_js_1.fromFloat64Array)(data, [])).toThrow();
    });
});
(0, vitest_1.describe)('fromInt32Array 0-d wrong data length', () => {
    (0, vitest_1.it)('should reject 2 elements for 0-d shape', () => {
        const data = new Int32Array([1, 2]);
        (0, vitest_1.expect)(() => (0, index_js_1.fromInt32Array)(data, [])).toThrow();
    });
    (0, vitest_1.it)('should reject 0 elements for 0-d shape', () => {
        const data = new Int32Array([]);
        (0, vitest_1.expect)(() => (0, index_js_1.fromInt32Array)(data, [])).toThrow();
    });
});
(0, vitest_1.describe)('array with bool dtype casting', () => {
    (0, vitest_1.it)('should cast 0 to false, nonzero to true', () => {
        const a = (0, index_js_1.array)([0, 1, 0.5, -1], [4], 'bool');
        (0, vitest_1.expect)(a.dtype).toBe('bool');
        (0, vitest_1.expect)(a.item([0])).toBe(0);
        (0, vitest_1.expect)(a.item([1])).toBe(1);
        (0, vitest_1.expect)(a.item([2])).toBe(1); // 0.5 != 0 → true
        (0, vitest_1.expect)(a.item([3])).toBe(1); // -1 != 0 → true
    });
});
(0, vitest_1.describe)('full with int64 value verification', () => {
    (0, vitest_1.it)('full int64 preserves value', () => {
        const a = (0, index_js_1.full)([3], 999, 'int64');
        (0, vitest_1.expect)(a.dtype).toBe('int64');
        for (let i = 0; i < 3; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(999);
        }
    });
    (0, vitest_1.it)('full uint64 preserves value', () => {
        const a = (0, index_js_1.full)([2], 42, 'uint64');
        (0, vitest_1.expect)(a.dtype).toBe('uint64');
        for (let i = 0; i < 2; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(42);
        }
    });
});
(0, vitest_1.describe)('linspace with int64 dtype', () => {
    (0, vitest_1.it)('linspace int64 endpoints', () => {
        const a = (0, index_js_1.linspace)(0, 10, 11, 'int64');
        (0, vitest_1.expect)(a.dtype).toBe('int64');
        (0, vitest_1.expect)(a.item([0])).toBe(0);
        (0, vitest_1.expect)(a.item([10])).toBe(10);
        (0, vitest_1.expect)(a.item([5])).toBe(5);
    });
});
(0, vitest_1.describe)('reshape zero-size with -1 and nonzero known product', () => {
    (0, vitest_1.it)('reshape [0,6] to [-1, 2, 3] gives [0, 2, 3]', () => {
        const a = (0, index_js_1.zeros)([0, 6]);
        const r = a.reshape([-1, 2, 3]);
        (0, vitest_1.expect)(r.shape).toEqual([0, 2, 3]);
        (0, vitest_1.expect)(r.size).toBe(0);
    });
    (0, vitest_1.it)('reshape [6] to [0, -1] should throw (nonzero elements, zero dim)', () => {
        const a = (0, index_js_1.arange)(6);
        (0, vitest_1.expect)(() => a.reshape([0, -1])).toThrow();
    });
});
(0, vitest_1.describe)('arange with uint16 dtype', () => {
    (0, vitest_1.it)('arange uint16 values', () => {
        const a = (0, index_js_1.arange)(0, 5, 1, 'uint16');
        (0, vitest_1.expect)(a.dtype).toBe('uint16');
        (0, vitest_1.expect)(a.size).toBe(5);
        for (let i = 0; i < 5; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(i);
        }
    });
});
(0, vitest_1.describe)('full with NaN/Infinity fill values', () => {
    (0, vitest_1.it)('full with NaN fill and int32 gives 0', () => {
        const a = (0, index_js_1.full)([3], NaN, 'int32');
        for (let i = 0; i < 3; i++) {
            (0, vitest_1.expect)(a.item([i])).toBe(0);
        }
    });
    (0, vitest_1.it)('full with Infinity fill and int32 gives MAX', () => {
        const a = (0, index_js_1.full)([2], Infinity, 'int32');
        (0, vitest_1.expect)(a.item([0])).toBe(2147483647);
        (0, vitest_1.expect)(a.item([1])).toBe(2147483647);
    });
    (0, vitest_1.it)('full with NaN fill and float64 gives NaN', () => {
        const a = (0, index_js_1.full)([2], NaN);
        (0, vitest_1.expect)(a.item([0])).toBeNaN();
        (0, vitest_1.expect)(a.item([1])).toBeNaN();
    });
    (0, vitest_1.it)('full with Infinity fill and float64 gives Infinity', () => {
        const a = (0, index_js_1.full)([2], Infinity);
        (0, vitest_1.expect)(a.item([0])).toBe(Infinity);
        (0, vitest_1.expect)(a.item([1])).toBe(Infinity);
    });
});
//# sourceMappingURL=values.test.js.map