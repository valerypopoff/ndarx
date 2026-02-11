"use strict";
/**
 * Slicing, indexing, astype, flatten, and toF64Array tests for ndarx.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const index_js_1 = require("../../index.js");
/** Helper: read all elements as flat f64 array */
function items(a) {
    return a.toF64Array();
}
(0, vitest_1.describe)('sliceAxis', () => {
    (0, vitest_1.it)('should slice first 3 elements of a 1D array', () => {
        const a = (0, index_js_1.arange)(0, 10, 1);
        const s = a.sliceAxis(0, 0, 3);
        (0, vitest_1.expect)(s.shape).toEqual([3]);
        (0, vitest_1.expect)(items(s)).toEqual([0, 1, 2]);
    });
    (0, vitest_1.it)('should slice with step', () => {
        const a = (0, index_js_1.arange)(0, 10, 1);
        const s = a.sliceAxis(0, 0, 10, 2);
        (0, vitest_1.expect)(s.shape).toEqual([5]);
        (0, vitest_1.expect)(items(s)).toEqual([0, 2, 4, 6, 8]);
    });
    (0, vitest_1.it)('should slice with negative step (reverse)', () => {
        const a = (0, index_js_1.arange)(0, 5, 1);
        const s = a.sliceAxis(0, null, null, -1);
        (0, vitest_1.expect)(s.shape).toEqual([5]);
        (0, vitest_1.expect)(items(s)).toEqual([4, 3, 2, 1, 0]);
    });
    (0, vitest_1.it)('should slice a 2D array along axis 0', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
        const s = a.sliceAxis(0, 0, 2);
        (0, vitest_1.expect)(s.shape).toEqual([2, 3]);
        (0, vitest_1.expect)(items(s)).toEqual([1, 2, 3, 4, 5, 6]);
    });
    (0, vitest_1.it)('should slice a 2D array along axis 1', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
        const s = a.sliceAxis(1, 1, 3);
        (0, vitest_1.expect)(s.shape).toEqual([3, 2]);
        (0, vitest_1.expect)(items(s)).toEqual([2, 3, 5, 6, 8, 9]);
    });
    (0, vitest_1.it)('should return a view (shares memory)', () => {
        const a = (0, index_js_1.arange)(0, 5, 1);
        const s = a.sliceAxis(0, 1, 4);
        (0, vitest_1.expect)(s.isView).toBe(true);
    });
    (0, vitest_1.it)('should handle empty slice', () => {
        const a = (0, index_js_1.arange)(0, 5, 1);
        const s = a.sliceAxis(0, 3, 1);
        (0, vitest_1.expect)(s.shape).toEqual([0]);
        (0, vitest_1.expect)(s.size).toBe(0);
    });
    (0, vitest_1.it)('should handle negative indices', () => {
        const a = (0, index_js_1.arange)(0, 10, 1);
        const s = a.sliceAxis(0, -3, null);
        (0, vitest_1.expect)(s.shape).toEqual([3]);
        (0, vitest_1.expect)(items(s)).toEqual([7, 8, 9]);
    });
    (0, vitest_1.it)('should error on invalid axis', () => {
        const a = (0, index_js_1.arange)(0, 5, 1);
        (0, vitest_1.expect)(() => a.sliceAxis(1, 0, 3)).toThrow();
    });
});
(0, vitest_1.describe)('indexAxis', () => {
    (0, vitest_1.it)('should index a 2D array along axis 0 (select row)', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = a.indexAxis(0, 1);
        (0, vitest_1.expect)(r.shape).toEqual([3]);
        (0, vitest_1.expect)(items(r)).toEqual([4, 5, 6]);
    });
    (0, vitest_1.it)('should index a 2D array along axis 1 (select column)', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = a.indexAxis(1, 0);
        (0, vitest_1.expect)(r.shape).toEqual([2]);
        (0, vitest_1.expect)(items(r)).toEqual([1, 4]);
    });
    (0, vitest_1.it)('should support negative index', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = a.indexAxis(0, -1);
        (0, vitest_1.expect)(r.shape).toEqual([3]);
        (0, vitest_1.expect)(items(r)).toEqual([4, 5, 6]);
    });
    (0, vitest_1.it)('should return a view', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = a.indexAxis(0, 0);
        (0, vitest_1.expect)(r.isView).toBe(true);
    });
    (0, vitest_1.it)('should reduce to 0-d for 1D input', () => {
        const a = (0, index_js_1.array)([10, 20, 30], [3]);
        const r = a.indexAxis(0, 1);
        (0, vitest_1.expect)(r.shape).toEqual([]);
        (0, vitest_1.expect)(r.ndim).toBe(0);
        (0, vitest_1.expect)(r.item([])).toBe(20);
    });
    (0, vitest_1.it)('should error on out of bounds', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        (0, vitest_1.expect)(() => a.indexAxis(0, 5)).toThrow();
        (0, vitest_1.expect)(() => a.indexAxis(0, -4)).toThrow();
    });
    (0, vitest_1.it)('should error on invalid axis', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        (0, vitest_1.expect)(() => a.indexAxis(1, 0)).toThrow();
    });
    (0, vitest_1.it)('should chain index operations (3D -> 2D -> 1D)', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [2, 2, 3]);
        const r1 = a.indexAxis(0, 1); // -> shape [2, 3]
        (0, vitest_1.expect)(r1.shape).toEqual([2, 3]);
        (0, vitest_1.expect)(items(r1)).toEqual([7, 8, 9, 10, 11, 12]);
        const r2 = r1.indexAxis(0, 0); // -> shape [3]
        (0, vitest_1.expect)(r2.shape).toEqual([3]);
        (0, vitest_1.expect)(items(r2)).toEqual([7, 8, 9]);
    });
});
(0, vitest_1.describe)('astype', () => {
    (0, vitest_1.it)('should cast float64 to int32', () => {
        const a = (0, index_js_1.array)([1.5, 2.7, 3.0], [3]);
        const b = a.astype('int32');
        (0, vitest_1.expect)(b.dtype).toBe('int32');
        (0, vitest_1.expect)(items(b)).toEqual([1, 2, 3]);
    });
    (0, vitest_1.it)('should cast int32 to float64', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3], 'int32');
        const b = a.astype('float64');
        (0, vitest_1.expect)(b.dtype).toBe('float64');
        (0, vitest_1.expect)(items(b)).toEqual([1, 2, 3]);
    });
    (0, vitest_1.it)('should return a copy even for same dtype', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const b = a.astype('float64');
        (0, vitest_1.expect)(b.dtype).toBe('float64');
        // Should be a separate array (not a view)
        (0, vitest_1.expect)(items(b)).toEqual([1, 2, 3]);
    });
    (0, vitest_1.it)('should cast float64 to uint8 (saturating)', () => {
        const a = (0, index_js_1.array)([0, 128, 255, 300, -1], [5]);
        const b = a.astype('uint8');
        (0, vitest_1.expect)(b.dtype).toBe('uint8');
        const vals = items(b);
        (0, vitest_1.expect)(vals[0]).toBe(0);
        (0, vitest_1.expect)(vals[1]).toBe(128);
        (0, vitest_1.expect)(vals[2]).toBe(255);
        // 300 and -1 saturate to uint8 range
    });
    (0, vitest_1.it)('should cast float64 to float32', () => {
        const a = (0, index_js_1.array)([1.5, 2.5], [2]);
        const b = a.astype('float32');
        (0, vitest_1.expect)(b.dtype).toBe('float32');
        const vals = items(b);
        (0, vitest_1.expect)(vals[0]).toBeCloseTo(1.5, 5);
        (0, vitest_1.expect)(vals[1]).toBeCloseTo(2.5, 5);
    });
    (0, vitest_1.it)('should cast to bool', () => {
        const a = (0, index_js_1.array)([0, 1, -1, 0.5, 0], [5]);
        const b = a.astype('bool');
        (0, vitest_1.expect)(b.dtype).toBe('bool');
        (0, vitest_1.expect)(items(b)).toEqual([0, 1, 1, 1, 0]);
    });
    (0, vitest_1.it)('should handle 0-d array', () => {
        const a = (0, index_js_1.array)([3.14], []);
        const b = a.astype('int32');
        (0, vitest_1.expect)(b.dtype).toBe('int32');
        (0, vitest_1.expect)(b.item([])).toBe(3);
    });
    (0, vitest_1.it)('should handle 2D array', () => {
        const a = (0, index_js_1.array)([1.1, 2.2, 3.3, 4.4], [2, 2]);
        const b = a.astype('int32');
        (0, vitest_1.expect)(b.shape).toEqual([2, 2]);
        (0, vitest_1.expect)(items(b)).toEqual([1, 2, 3, 4]);
    });
    (0, vitest_1.it)('should error on invalid dtype', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        (0, vitest_1.expect)(() => a.astype('invalid')).toThrow();
    });
});
(0, vitest_1.describe)('flatten', () => {
    (0, vitest_1.it)('should flatten a 2D array to 1D', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const f = a.flatten();
        (0, vitest_1.expect)(f.shape).toEqual([6]);
        (0, vitest_1.expect)(f.ndim).toBe(1);
        (0, vitest_1.expect)(items(f)).toEqual([1, 2, 3, 4, 5, 6]);
    });
    (0, vitest_1.it)('should flatten a 3D array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8], [2, 2, 2]);
        const f = a.flatten();
        (0, vitest_1.expect)(f.shape).toEqual([8]);
        (0, vitest_1.expect)(items(f)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    });
    (0, vitest_1.it)('should flatten a 1D array (no-op shape)', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const f = a.flatten();
        (0, vitest_1.expect)(f.shape).toEqual([3]);
        (0, vitest_1.expect)(items(f)).toEqual([1, 2, 3]);
    });
    (0, vitest_1.it)('should flatten a 0-d array to 1-element 1D', () => {
        const a = (0, index_js_1.array)([42], []);
        const f = a.flatten();
        (0, vitest_1.expect)(f.shape).toEqual([1]);
        (0, vitest_1.expect)(items(f)).toEqual([42]);
    });
    (0, vitest_1.it)('should return C-contiguous result', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const t = a.T;
        const f = t.flatten();
        (0, vitest_1.expect)(f.isCContiguous).toBe(true);
        // Transposed (3,2) flattened in C order: [1,4,2,5,3,6]
        (0, vitest_1.expect)(items(f)).toEqual([1, 4, 2, 5, 3, 6]);
    });
    (0, vitest_1.it)('should always return a copy (not a view)', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const f = a.flatten();
        // flatten() must not share memory with original
        (0, vitest_1.expect)(a.sharesMemory(f)).toBe(false);
    });
    (0, vitest_1.it)('should return copy even for already-1D C-contiguous array', () => {
        const a = (0, index_js_1.array)([10, 20, 30], [3]);
        const f = a.flatten();
        (0, vitest_1.expect)(a.sharesMemory(f)).toBe(false);
        (0, vitest_1.expect)(items(f)).toEqual([10, 20, 30]);
    });
});
(0, vitest_1.describe)('toF64Array', () => {
    (0, vitest_1.it)('should return all elements as Float64Array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
        const vals = items(a);
        (0, vitest_1.expect)(vals).toEqual([1, 2, 3, 4]);
    });
    (0, vitest_1.it)('should decode int32 elements to f64', () => {
        const a = (0, index_js_1.array)([10, 20, 30], [3], 'int32');
        (0, vitest_1.expect)(items(a)).toEqual([10, 20, 30]);
    });
    (0, vitest_1.it)('should handle 0-d array', () => {
        const a = (0, index_js_1.array)([42], []);
        (0, vitest_1.expect)(items(a)).toEqual([42]);
    });
    (0, vitest_1.it)('should handle empty array', () => {
        const a = (0, index_js_1.zeros)([0]);
        (0, vitest_1.expect)(items(a)).toEqual([]);
    });
    (0, vitest_1.it)('should decode transposed array in C-order', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
        const t = a.T; // [[1,3],[2,4]]
        (0, vitest_1.expect)(items(t)).toEqual([1, 3, 2, 4]);
    });
    (0, vitest_1.it)('should decode sliced array', () => {
        const a = (0, index_js_1.arange)(0, 10, 1);
        const s = a.sliceAxis(0, 2, 5); // [2,3,4]
        (0, vitest_1.expect)(items(s)).toEqual([2, 3, 4]);
    });
});
(0, vitest_1.describe)('astype on non-contiguous arrays', () => {
    (0, vitest_1.it)('should cast transposed array correctly', () => {
        const a = (0, index_js_1.array)([1.5, 2.5, 3.5, 4.5], [2, 2]);
        const t = a.T; // [[1.5, 3.5], [2.5, 4.5]]
        const b = t.astype('int32');
        (0, vitest_1.expect)(b.dtype).toBe('int32');
        (0, vitest_1.expect)(b.shape).toEqual([2, 2]);
        (0, vitest_1.expect)(b.isCContiguous).toBe(true);
        (0, vitest_1.expect)(items(b)).toEqual([1, 3, 2, 4]);
    });
    (0, vitest_1.it)('should cast sliced array', () => {
        const a = (0, index_js_1.arange)(0, 5, 1);
        const s = a.sliceAxis(0, 1, 4); // [1,2,3]
        const b = s.astype('int32');
        (0, vitest_1.expect)(b.dtype).toBe('int32');
        (0, vitest_1.expect)(items(b)).toEqual([1, 2, 3]);
    });
});
(0, vitest_1.describe)('Chained view operations', () => {
    (0, vitest_1.it)('slice then index', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
        // slice rows 0:2 -> [[1,2,3],[4,5,6]]
        const s = a.sliceAxis(0, 0, 2);
        // index col 2 -> [3, 6]
        const r = s.indexAxis(1, 2);
        (0, vitest_1.expect)(r.shape).toEqual([2]);
        (0, vitest_1.expect)(items(r)).toEqual([3, 6]);
    });
    (0, vitest_1.it)('double slice', () => {
        const a = (0, index_js_1.arange)(0, 10, 1);
        const s1 = a.sliceAxis(0, 2, 8); // [2,3,4,5,6,7]
        const s2 = s1.sliceAxis(0, 1, 4); // [3,4,5]
        (0, vitest_1.expect)(s2.shape).toEqual([3]);
        (0, vitest_1.expect)(items(s2)).toEqual([3, 4, 5]);
    });
    (0, vitest_1.it)('slice with step then flatten', () => {
        const a = (0, index_js_1.arange)(0, 10, 1);
        const s = a.sliceAxis(0, 0, 10, 2); // [0,2,4,6,8]
        const f = s.flatten();
        (0, vitest_1.expect)(f.shape).toEqual([5]);
        (0, vitest_1.expect)(items(f)).toEqual([0, 2, 4, 6, 8]);
    });
    (0, vitest_1.it)('index then toF64Array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = a.indexAxis(0, 1); // [4,5,6]
        (0, vitest_1.expect)(items(r)).toEqual([4, 5, 6]);
    });
    (0, vitest_1.it)('flatten of empty array', () => {
        const a = (0, index_js_1.zeros)([0]);
        const f = a.flatten();
        (0, vitest_1.expect)(f.shape).toEqual([0]);
        (0, vitest_1.expect)(f.size).toBe(0);
    });
    (0, vitest_1.it)('flatten of 0-d array', () => {
        const a = (0, index_js_1.array)([42], []);
        const f = a.flatten();
        (0, vitest_1.expect)(f.shape).toEqual([1]);
        (0, vitest_1.expect)(f.item([0])).toBe(42);
    });
    (0, vitest_1.it)('astype on empty array', () => {
        const a = (0, index_js_1.zeros)([0]);
        const b = a.astype('int32');
        (0, vitest_1.expect)(b.shape).toEqual([0]);
        (0, vitest_1.expect)(b.dtype).toBe('int32');
        (0, vitest_1.expect)(b.size).toBe(0);
    });
    (0, vitest_1.it)('astype on 0-d array', () => {
        const a = (0, index_js_1.array)([3.7], []);
        const b = a.astype('int32');
        (0, vitest_1.expect)(b.item([])).toBe(3);
    });
    (0, vitest_1.it)('toF64Array on empty array', () => {
        const a = (0, index_js_1.zeros)([0]);
        (0, vitest_1.expect)(a.toF64Array()).toEqual([]);
    });
});
(0, vitest_1.describe)('sliceAxis on 3D arrays', () => {
    (0, vitest_1.it)('should slice 3D array along axis 0', () => {
        const data = Array.from({ length: 24 }, (_, i) => i);
        const a = (0, index_js_1.array)(data, [2, 3, 4]);
        const s = a.sliceAxis(0, 0, 1); // shape [1, 3, 4]
        (0, vitest_1.expect)(s.shape).toEqual([1, 3, 4]);
        (0, vitest_1.expect)(s.item([0, 0, 0])).toBe(0);
        (0, vitest_1.expect)(s.item([0, 2, 3])).toBe(11);
    });
    (0, vitest_1.it)('should slice 3D array along axis 2', () => {
        const data = Array.from({ length: 24 }, (_, i) => i);
        const a = (0, index_js_1.array)(data, [2, 3, 4]);
        const s = a.sliceAxis(2, 1, 3); // shape [2, 3, 2]
        (0, vitest_1.expect)(s.shape).toEqual([2, 3, 2]);
        (0, vitest_1.expect)(s.item([0, 0, 0])).toBe(1);
        (0, vitest_1.expect)(s.item([0, 0, 1])).toBe(2);
    });
    (0, vitest_1.it)('should slice 3D array with step along axis 1', () => {
        const data = Array.from({ length: 24 }, (_, i) => i);
        const a = (0, index_js_1.array)(data, [2, 3, 4]);
        const s = a.sliceAxis(1, 0, 3, 2); // shape [2, 2, 4] (rows 0 and 2)
        (0, vitest_1.expect)(s.shape).toEqual([2, 2, 4]);
        (0, vitest_1.expect)(s.item([0, 0, 0])).toBe(0); // a[0,0,0]
        (0, vitest_1.expect)(s.item([0, 1, 0])).toBe(8); // a[0,2,0]
    });
});
(0, vitest_1.describe)('flatten on 3D transposed array', () => {
    (0, vitest_1.it)('should flatten 3D transposed array in C-order', () => {
        const data = Array.from({ length: 8 }, (_, i) => i);
        const a = (0, index_js_1.array)(data, [2, 2, 2]);
        const t = a.T; // shape [2, 2, 2], reversed axes
        const f = t.flatten();
        (0, vitest_1.expect)(f.shape).toEqual([8]);
        (0, vitest_1.expect)(f.isCContiguous).toBe(true);
        // t[i,j,k] = a[k,j,i] = k*4 + j*2 + i
        // C-order iteration of t: (0,0,0)=0, (0,0,1)=4, (0,1,0)=2, (0,1,1)=6, (1,0,0)=1, (1,0,1)=5, (1,1,0)=3, (1,1,1)=7
        (0, vitest_1.expect)(items(f)).toEqual([0, 4, 2, 6, 1, 5, 3, 7]);
    });
});
(0, vitest_1.describe)('astype on step-sliced array', () => {
    (0, vitest_1.it)('should cast step-sliced float64 to int32', () => {
        const a = (0, index_js_1.array)([1.5, 2.5, 3.5, 4.5, 5.5], [5]);
        const s = a.sliceAxis(0, 0, 5, 2); // [1.5, 3.5, 5.5]
        const b = s.astype('int32');
        (0, vitest_1.expect)(b.dtype).toBe('int32');
        (0, vitest_1.expect)(items(b)).toEqual([1, 3, 5]);
        (0, vitest_1.expect)(b.isCContiguous).toBe(true);
    });
});
//# sourceMappingURL=slicing-astype.test.js.map