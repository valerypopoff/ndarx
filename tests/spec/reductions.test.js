"use strict";
/**
 * Reduction operation tests for ndarx.
 *
 * Tests sum, mean, min, max, argmin, argmax, prod — both full reductions
 * and axis reductions with keepdims support.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const index_js_1 = require("../../index.js");
/** Helper: read all elements as flat f64 array */
function items(a) {
    return a.toF64Array();
}
(0, vitest_1.describe)('Full reductions (all axes)', () => {
    (0, vitest_1.describe)('sumAll', () => {
        (0, vitest_1.it)('should sum all elements of a 1D array', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [4]);
            (0, vitest_1.expect)(a.sumAll()).toBe(10);
        });
        (0, vitest_1.it)('should sum all elements of a 2D array', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            (0, vitest_1.expect)(a.sumAll()).toBe(21);
        });
        (0, vitest_1.it)('should sum a 0-d array', () => {
            const a = (0, index_js_1.array)([42], []);
            (0, vitest_1.expect)(a.sumAll()).toBe(42);
        });
        (0, vitest_1.it)('should return 0 for empty array', () => {
            const a = (0, index_js_1.zeros)([0]);
            (0, vitest_1.expect)(a.sumAll()).toBe(0);
        });
    });
    (0, vitest_1.describe)('meanAll', () => {
        (0, vitest_1.it)('should compute mean of 1D array', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [4]);
            (0, vitest_1.expect)(a.meanAll()).toBe(2.5);
        });
        (0, vitest_1.it)('should error on empty array', () => {
            const a = (0, index_js_1.zeros)([0]);
            (0, vitest_1.expect)(() => a.meanAll()).toThrow();
        });
    });
    (0, vitest_1.describe)('minAll', () => {
        (0, vitest_1.it)('should find minimum element', () => {
            const a = (0, index_js_1.array)([3, 1, 4, 1, 5], [5]);
            (0, vitest_1.expect)(a.minAll()).toBe(1);
        });
        (0, vitest_1.it)('should error on empty array', () => {
            const a = (0, index_js_1.zeros)([0]);
            (0, vitest_1.expect)(() => a.minAll()).toThrow();
        });
    });
    (0, vitest_1.describe)('maxAll', () => {
        (0, vitest_1.it)('should find maximum element', () => {
            const a = (0, index_js_1.array)([3, 1, 4, 1, 5], [5]);
            (0, vitest_1.expect)(a.maxAll()).toBe(5);
        });
    });
    (0, vitest_1.describe)('prodAll', () => {
        (0, vitest_1.it)('should compute product of all elements', () => {
            const a = (0, index_js_1.array)([2, 3, 4], [3]);
            (0, vitest_1.expect)(a.prodAll()).toBe(24);
        });
        (0, vitest_1.it)('should return 1 for empty array', () => {
            const a = (0, index_js_1.zeros)([0]);
            (0, vitest_1.expect)(a.prodAll()).toBe(1);
        });
    });
    (0, vitest_1.describe)('argminAll', () => {
        (0, vitest_1.it)('should return flat index of minimum', () => {
            const a = (0, index_js_1.array)([3, 1, 4, 2], [4]);
            (0, vitest_1.expect)(a.argminAll()).toBe(1);
        });
        (0, vitest_1.it)('should error on empty array', () => {
            const a = (0, index_js_1.zeros)([0]);
            (0, vitest_1.expect)(() => a.argminAll()).toThrow();
        });
    });
    (0, vitest_1.describe)('argmaxAll', () => {
        (0, vitest_1.it)('should return flat index of maximum', () => {
            const a = (0, index_js_1.array)([3, 1, 4, 2], [4]);
            (0, vitest_1.expect)(a.argmaxAll()).toBe(2);
        });
    });
});
(0, vitest_1.describe)('Axis reductions', () => {
    (0, vitest_1.describe)('sumAxis', () => {
        (0, vitest_1.it)('should sum along axis 0 of a 2D array', () => {
            // [[1, 2, 3], [4, 5, 6]] -> sum axis=0 -> [5, 7, 9]
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            const r = a.sumAxis(0);
            (0, vitest_1.expect)(r.shape).toEqual([3]);
            (0, vitest_1.expect)(items(r)).toEqual([5, 7, 9]);
        });
        (0, vitest_1.it)('should sum along axis 1 of a 2D array', () => {
            // [[1, 2, 3], [4, 5, 6]] -> sum axis=1 -> [6, 15]
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            const r = a.sumAxis(1);
            (0, vitest_1.expect)(r.shape).toEqual([2]);
            (0, vitest_1.expect)(items(r)).toEqual([6, 15]);
        });
        (0, vitest_1.it)('should preserve dims with keepdims=true', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            const r = a.sumAxis(0, true);
            (0, vitest_1.expect)(r.shape).toEqual([1, 3]);
            (0, vitest_1.expect)(items(r)).toEqual([5, 7, 9]);
        });
        (0, vitest_1.it)('should handle 3D array axis reduction', () => {
            // shape (2,2,3), sum axis=1 -> (2,3)
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [2, 2, 3]);
            const r = a.sumAxis(1);
            (0, vitest_1.expect)(r.shape).toEqual([2, 3]);
            (0, vitest_1.expect)(items(r)).toEqual([5, 7, 9, 17, 19, 21]);
        });
        (0, vitest_1.it)('should support negative axis', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            const r = a.sumAxis(-1);
            (0, vitest_1.expect)(r.shape).toEqual([2]);
            (0, vitest_1.expect)(items(r)).toEqual([6, 15]);
        });
    });
    (0, vitest_1.describe)('meanAxis', () => {
        (0, vitest_1.it)('should compute mean along axis 1', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            const r = a.meanAxis(1);
            (0, vitest_1.expect)(r.shape).toEqual([2]);
            (0, vitest_1.expect)(items(r)).toEqual([2, 5]);
        });
        (0, vitest_1.it)('should return float64 dtype', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2], 'int32');
            const r = a.meanAxis(0);
            (0, vitest_1.expect)(r.dtype).toBe('float64');
        });
    });
    (0, vitest_1.describe)('minAxis / maxAxis', () => {
        (0, vitest_1.it)('should find min along axis', () => {
            const a = (0, index_js_1.array)([3, 1, 2, 6, 5, 4], [2, 3]);
            const r = a.minAxis(1);
            (0, vitest_1.expect)(r.shape).toEqual([2]);
            (0, vitest_1.expect)(items(r)).toEqual([1, 4]);
        });
        (0, vitest_1.it)('should find max along axis', () => {
            const a = (0, index_js_1.array)([1, 5, 3, 4, 2, 6], [2, 3]);
            const r = a.maxAxis(0);
            (0, vitest_1.expect)(r.shape).toEqual([3]);
            (0, vitest_1.expect)(items(r)).toEqual([4, 5, 6]);
        });
    });
    (0, vitest_1.describe)('argminAxis / argmaxAxis', () => {
        (0, vitest_1.it)('should return argmin along axis 1', () => {
            // [[3, 1, 2], [6, 5, 4]] -> argmin axis=1 -> [1, 2]
            const a = (0, index_js_1.array)([3, 1, 2, 6, 5, 4], [2, 3]);
            const r = a.argminAxis(1);
            (0, vitest_1.expect)(r.shape).toEqual([2]);
            (0, vitest_1.expect)(items(r)).toEqual([1, 2]);
        });
        (0, vitest_1.it)('should return argmax along axis 0', () => {
            // [[1, 5], [3, 2]] -> argmax axis=0 -> [1, 0]
            const a = (0, index_js_1.array)([1, 5, 3, 2], [2, 2]);
            const r = a.argmaxAxis(0);
            (0, vitest_1.expect)(r.shape).toEqual([2]);
            (0, vitest_1.expect)(items(r)).toEqual([1, 0]);
        });
        (0, vitest_1.it)('should have int64 result dtype', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3]);
            const r = a.argminAxis(0);
            (0, vitest_1.expect)(r.dtype).toBe('int64');
        });
    });
    (0, vitest_1.describe)('prodAxis', () => {
        (0, vitest_1.it)('should compute product along axis', () => {
            // [[1, 2], [3, 4]] -> prod axis=0 -> [3, 8]
            const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
            const r = a.prodAxis(0);
            (0, vitest_1.expect)(r.shape).toEqual([2]);
            (0, vitest_1.expect)(items(r)).toEqual([3, 8]);
        });
    });
    (0, vitest_1.describe)('error cases', () => {
        (0, vitest_1.it)('should error on axis out of bounds', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3]);
            (0, vitest_1.expect)(() => a.sumAxis(1)).toThrow();
        });
        (0, vitest_1.it)('should error on negative axis out of bounds', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3]);
            (0, vitest_1.expect)(() => a.sumAxis(-2)).toThrow();
        });
    });
});
(0, vitest_1.describe)('NaN propagation in min/max', () => {
    (0, vitest_1.it)('minAll should propagate NaN', () => {
        const a = (0, index_js_1.array)([3, NaN, 1], [3]);
        (0, vitest_1.expect)(a.minAll()).toBeNaN();
    });
    (0, vitest_1.it)('maxAll should propagate NaN', () => {
        const a = (0, index_js_1.array)([3, NaN, 1], [3]);
        (0, vitest_1.expect)(a.maxAll()).toBeNaN();
    });
    (0, vitest_1.it)('minAll should propagate NaN when first element', () => {
        const a = (0, index_js_1.array)([NaN, 2, 1], [3]);
        (0, vitest_1.expect)(a.minAll()).toBeNaN();
    });
    (0, vitest_1.it)('maxAll should propagate NaN when first element', () => {
        const a = (0, index_js_1.array)([NaN, 2, 5], [3]);
        (0, vitest_1.expect)(a.maxAll()).toBeNaN();
    });
    (0, vitest_1.it)('minAxis should propagate NaN per row', () => {
        // [[1, NaN, 3], [4, 5, 6]] -> min axis=1 -> [NaN, 4]
        const a = (0, index_js_1.array)([1, NaN, 3, 4, 5, 6], [2, 3]);
        const r = a.minAxis(1);
        (0, vitest_1.expect)(r.shape).toEqual([2]);
        const vals = items(r);
        (0, vitest_1.expect)(vals[0]).toBeNaN();
        (0, vitest_1.expect)(vals[1]).toBe(4);
    });
    (0, vitest_1.it)('maxAxis should propagate NaN per row', () => {
        const a = (0, index_js_1.array)([1, NaN, 3, 4, 5, 6], [2, 3]);
        const r = a.maxAxis(1);
        const vals = items(r);
        (0, vitest_1.expect)(vals[0]).toBeNaN();
        (0, vitest_1.expect)(vals[1]).toBe(6);
    });
});
(0, vitest_1.describe)('Reductions on transposed arrays', () => {
    (0, vitest_1.it)('sumAll of transposed array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const t = a.T;
        (0, vitest_1.expect)(t.sumAll()).toBe(21);
    });
    (0, vitest_1.it)('sumAxis of transposed 2D array', () => {
        // a = [[1,2,3],[4,5,6]], t = [[1,4],[2,5],[3,6]] shape (3,2)
        // sum axis=0 of t -> [6, 15]
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const t = a.T;
        const r = t.sumAxis(0);
        (0, vitest_1.expect)(r.shape).toEqual([2]);
        (0, vitest_1.expect)(items(r)).toEqual([6, 15]);
    });
});
(0, vitest_1.describe)('Reduction dtype upcast', () => {
    (0, vitest_1.it)('sum of int32 should upcast to int64', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3], 'int32');
        const r = a.sumAxis(0);
        (0, vitest_1.expect)(r.dtype).toBe('int64');
    });
    (0, vitest_1.it)('sum of uint8 should upcast to uint64', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3], 'uint8');
        const r = a.sumAxis(0);
        (0, vitest_1.expect)(r.dtype).toBe('uint64');
    });
    (0, vitest_1.it)('sum of float32 stays float32', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3], 'float32');
        const r = a.sumAxis(0);
        (0, vitest_1.expect)(r.dtype).toBe('float32');
    });
    (0, vitest_1.it)('prod of int32 should upcast to int64', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3], 'int32');
        const r = a.prodAxis(0);
        (0, vitest_1.expect)(r.dtype).toBe('int64');
    });
    (0, vitest_1.it)('mean of int32 returns float64', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2], 'int32');
        const r = a.meanAxis(0);
        (0, vitest_1.expect)(r.dtype).toBe('float64');
    });
});
(0, vitest_1.describe)('argmin/argmax NaN handling', () => {
    (0, vitest_1.it)('argminAll returns index of first NaN (middle)', () => {
        const a = (0, index_js_1.array)([3, NaN, 1], [3]);
        (0, vitest_1.expect)(a.argminAll()).toBe(1);
    });
    (0, vitest_1.it)('argmaxAll returns index of first NaN (middle)', () => {
        const a = (0, index_js_1.array)([3, NaN, 1], [3]);
        (0, vitest_1.expect)(a.argmaxAll()).toBe(1);
    });
    (0, vitest_1.it)('argminAll returns 0 when NaN is first', () => {
        const a = (0, index_js_1.array)([NaN, 2, 1], [3]);
        (0, vitest_1.expect)(a.argminAll()).toBe(0);
    });
    (0, vitest_1.it)('argmaxAll returns 0 when NaN is first', () => {
        const a = (0, index_js_1.array)([NaN, 2, 5], [3]);
        (0, vitest_1.expect)(a.argmaxAll()).toBe(0);
    });
    (0, vitest_1.it)('argminAll returns last index when NaN is last', () => {
        const a = (0, index_js_1.array)([3, 1, NaN], [3]);
        (0, vitest_1.expect)(a.argminAll()).toBe(2);
    });
    (0, vitest_1.it)('argmaxAll returns last index when NaN is last', () => {
        const a = (0, index_js_1.array)([3, 5, NaN], [3]);
        (0, vitest_1.expect)(a.argmaxAll()).toBe(2);
    });
    (0, vitest_1.it)('argminAll with multiple NaNs returns first NaN index', () => {
        const a = (0, index_js_1.array)([3, NaN, 1, NaN], [4]);
        (0, vitest_1.expect)(a.argminAll()).toBe(1);
    });
    (0, vitest_1.it)('argminAxis propagates NaN', () => {
        // [[3, NaN, 2], [6, 5, 4]] -> argmin axis=1 -> [1, 2]
        const a = (0, index_js_1.array)([3, NaN, 2, 6, 5, 4], [2, 3]);
        const r = a.argminAxis(1);
        (0, vitest_1.expect)(items(r)).toEqual([1, 2]);
    });
    (0, vitest_1.it)('argmaxAxis propagates NaN', () => {
        // [[3, NaN, 2], [6, 5, 4]] -> argmax axis=1 -> [1, 0]
        const a = (0, index_js_1.array)([3, NaN, 2, 6, 5, 4], [2, 3]);
        const r = a.argmaxAxis(1);
        (0, vitest_1.expect)(items(r)).toEqual([1, 0]);
    });
});
(0, vitest_1.describe)('Reductions on sliced arrays', () => {
    (0, vitest_1.it)('sumAll on sliced array', () => {
        const a = (0, index_js_1.arange)(0, 10, 1);
        const s = a.sliceAxis(0, 2, 5); // [2, 3, 4]
        (0, vitest_1.expect)(s.sumAll()).toBe(9);
    });
    (0, vitest_1.it)('sumAxis on sliced 2D array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
        const s = a.sliceAxis(0, 0, 2); // [[1,2,3],[4,5,6]]
        const r = s.sumAxis(1);
        (0, vitest_1.expect)(items(r)).toEqual([6, 15]);
    });
    (0, vitest_1.it)('minAll on indexed array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const row = a.indexAxis(0, 1); // [4, 5, 6]
        (0, vitest_1.expect)(row.minAll()).toBe(4);
    });
});
(0, vitest_1.describe)('NaN propagation in sum/mean/prod', () => {
    (0, vitest_1.it)('sumAll should propagate NaN', () => {
        const a = (0, index_js_1.array)([1, NaN, 3], [3]);
        (0, vitest_1.expect)(a.sumAll()).toBeNaN();
    });
    (0, vitest_1.it)('meanAll should propagate NaN', () => {
        const a = (0, index_js_1.array)([1, NaN, 3], [3]);
        (0, vitest_1.expect)(a.meanAll()).toBeNaN();
    });
    (0, vitest_1.it)('prodAll should propagate NaN', () => {
        const a = (0, index_js_1.array)([2, NaN, 3], [3]);
        (0, vitest_1.expect)(a.prodAll()).toBeNaN();
    });
    (0, vitest_1.it)('sumAxis should propagate NaN per row', () => {
        const a = (0, index_js_1.array)([1, NaN, 3, 4, 5, 6], [2, 3]);
        const r = a.sumAxis(1);
        const vals = items(r);
        (0, vitest_1.expect)(vals[0]).toBeNaN();
        (0, vitest_1.expect)(vals[1]).toBe(15);
    });
    (0, vitest_1.it)('meanAxis should propagate NaN per row', () => {
        const a = (0, index_js_1.array)([1, NaN, 3, 4, 5, 6], [2, 3]);
        const r = a.meanAxis(1);
        const vals = items(r);
        (0, vitest_1.expect)(vals[0]).toBeNaN();
        (0, vitest_1.expect)(vals[1]).toBe(5);
    });
    (0, vitest_1.it)('prodAxis should propagate NaN per row', () => {
        const a = (0, index_js_1.array)([2, NaN, 3, 1, 2, 3], [2, 3]);
        const r = a.prodAxis(1);
        const vals = items(r);
        (0, vitest_1.expect)(vals[0]).toBeNaN();
        (0, vitest_1.expect)(vals[1]).toBe(6);
    });
});
(0, vitest_1.describe)('Reductions on bool arrays', () => {
    (0, vitest_1.it)('sumAll counts trues', () => {
        const a = (0, index_js_1.array)([1, 0, 1, 1, 0], [5], 'bool');
        (0, vitest_1.expect)(a.sumAll()).toBe(3);
    });
    (0, vitest_1.it)('prodAll on bool', () => {
        const a = (0, index_js_1.array)([1, 1, 1], [3], 'bool');
        (0, vitest_1.expect)(a.prodAll()).toBe(1);
        const b = (0, index_js_1.array)([1, 0, 1], [3], 'bool');
        (0, vitest_1.expect)(b.prodAll()).toBe(0);
    });
    (0, vitest_1.it)('meanAll on bool', () => {
        const a = (0, index_js_1.array)([1, 0, 1, 0], [4], 'bool');
        (0, vitest_1.expect)(a.meanAll()).toBe(0.5);
    });
    (0, vitest_1.it)('minAll / maxAll on bool', () => {
        const a = (0, index_js_1.array)([1, 0, 1], [3], 'bool');
        (0, vitest_1.expect)(a.minAll()).toBe(0);
        (0, vitest_1.expect)(a.maxAll()).toBe(1);
    });
});
(0, vitest_1.describe)('Reduction keepdims multi-axis', () => {
    (0, vitest_1.it)('sumAxis with keepdims on 3D', () => {
        const data = Array.from({ length: 24 }, (_, i) => i);
        const a = (0, index_js_1.array)(data, [2, 3, 4]);
        const r = a.sumAxis(1, true);
        (0, vitest_1.expect)(r.shape).toEqual([2, 1, 4]);
    });
});
(0, vitest_1.describe)('Reductions on 0-d arrays', () => {
    (0, vitest_1.it)('prodAll on 0-d array', () => {
        const a = (0, index_js_1.array)([42], []);
        (0, vitest_1.expect)(a.prodAll()).toBe(42);
    });
    (0, vitest_1.it)('meanAll on 0-d array', () => {
        const a = (0, index_js_1.array)([5], []);
        (0, vitest_1.expect)(a.meanAll()).toBe(5);
    });
    (0, vitest_1.it)('minAll on 0-d array', () => {
        const a = (0, index_js_1.array)([7], []);
        (0, vitest_1.expect)(a.minAll()).toBe(7);
    });
    (0, vitest_1.it)('maxAll on 0-d array', () => {
        const a = (0, index_js_1.array)([-3], []);
        (0, vitest_1.expect)(a.maxAll()).toBe(-3);
    });
    (0, vitest_1.it)('argminAll on 0-d array', () => {
        const a = (0, index_js_1.array)([99], []);
        (0, vitest_1.expect)(a.argminAll()).toBe(0);
    });
    (0, vitest_1.it)('argmaxAll on 0-d array', () => {
        const a = (0, index_js_1.array)([99], []);
        (0, vitest_1.expect)(a.argmaxAll()).toBe(0);
    });
});
(0, vitest_1.describe)('3D reductions', () => {
    (0, vitest_1.it)('sumAxis on 3D along middle axis', () => {
        // shape [2, 3, 2], values 0..11
        const data = Array.from({ length: 12 }, (_, i) => i);
        const a = (0, index_js_1.array)(data, [2, 3, 2]);
        const r = a.sumAxis(1);
        (0, vitest_1.expect)(r.shape).toEqual([2, 2]);
        // a[0,:,:] = [[0,1],[2,3],[4,5]] -> sum axis=0 -> [6, 9]
        (0, vitest_1.expect)(items(r)).toEqual([6, 9, 24, 27]);
    });
    (0, vitest_1.it)('maxAxis on 3D along last axis', () => {
        const data = Array.from({ length: 12 }, (_, i) => i);
        const a = (0, index_js_1.array)(data, [2, 3, 2]);
        const r = a.maxAxis(2);
        (0, vitest_1.expect)(r.shape).toEqual([2, 3]);
        // max of pairs: [1, 3, 5, 7, 9, 11]
        (0, vitest_1.expect)(items(r)).toEqual([1, 3, 5, 7, 9, 11]);
    });
});
//# sourceMappingURL=reductions.test.js.map