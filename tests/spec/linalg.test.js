"use strict";
/**
 * Linear algebra tests for ndarx — dot and matmul.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const index_js_1 = require("../../index.js");
/** Helper: read all elements as flat f64 array */
function items(a) {
    return a.toF64Array();
}
function approxEqual(a, b, tol = 1e-10) {
    return Math.abs(a - b) < tol;
}
(0, vitest_1.describe)('dot', () => {
    (0, vitest_1.describe)('1D × 1D (inner product)', () => {
        (0, vitest_1.it)('should compute inner product', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3]);
            const b = (0, index_js_1.array)([4, 5, 6], [3]);
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([]);
            (0, vitest_1.expect)(c.ndim).toBe(0);
            (0, vitest_1.expect)(c.item([])).toBe(32); // 1*4 + 2*5 + 3*6
        });
        (0, vitest_1.it)('should handle single-element vectors', () => {
            const a = (0, index_js_1.array)([3], [1]);
            const b = (0, index_js_1.array)([7], [1]);
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.item([])).toBe(21);
        });
        (0, vitest_1.it)('should reject mismatched shapes', () => {
            const a = (0, index_js_1.array)([1, 2], [2]);
            const b = (0, index_js_1.array)([1, 2, 3], [3]);
            (0, vitest_1.expect)(() => (0, index_js_1.dot)(a, b)).toThrow();
        });
    });
    (0, vitest_1.describe)('2D × 1D (matrix-vector)', () => {
        (0, vitest_1.it)('should compute matrix-vector product', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            const b = (0, index_js_1.array)([1, 2, 3], [3]);
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2]);
            const vals = items(c);
            (0, vitest_1.expect)(vals[0]).toBe(14); // 1+4+9
            (0, vitest_1.expect)(vals[1]).toBe(32); // 4+10+18
        });
        (0, vitest_1.it)('should reject mismatched inner dims', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
            const b = (0, index_js_1.array)([1, 2, 3], [3]);
            (0, vitest_1.expect)(() => (0, index_js_1.dot)(a, b)).toThrow();
        });
    });
    (0, vitest_1.describe)('1D × 2D (vector-matrix)', () => {
        (0, vitest_1.it)('should compute vector-matrix product', () => {
            const a = (0, index_js_1.array)([1, 2], [2]);
            const b = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2]);
            const vals = items(c);
            (0, vitest_1.expect)(vals[0]).toBe(7); // 1*1 + 2*3
            (0, vitest_1.expect)(vals[1]).toBe(10); // 1*2 + 2*4
        });
    });
    (0, vitest_1.describe)('2D × 2D (matrix multiply)', () => {
        (0, vitest_1.it)('should compute matrix multiply', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
            const b = (0, index_js_1.array)([5, 6, 7, 8], [2, 2]);
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 2]);
            const vals = items(c);
            (0, vitest_1.expect)(vals[0]).toBe(19); // 1*5+2*7
            (0, vitest_1.expect)(vals[1]).toBe(22); // 1*6+2*8
            (0, vitest_1.expect)(vals[2]).toBe(43); // 3*5+4*7
            (0, vitest_1.expect)(vals[3]).toBe(50); // 3*6+4*8
        });
        (0, vitest_1.it)('should handle non-square matrices', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            const b = (0, index_js_1.array)([7, 8, 9, 10, 11, 12], [3, 2]);
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 2]);
            const vals = items(c);
            (0, vitest_1.expect)(vals[0]).toBe(58);
            (0, vitest_1.expect)(vals[1]).toBe(64);
            (0, vitest_1.expect)(vals[2]).toBe(139);
            (0, vitest_1.expect)(vals[3]).toBe(154);
        });
        (0, vitest_1.it)('should reject mismatched inner dimensions', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
            const b = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [3, 2]);
            (0, vitest_1.expect)(() => (0, index_js_1.dot)(a, b)).toThrow();
        });
    });
    (0, vitest_1.describe)('0-d (scalar multiply)', () => {
        (0, vitest_1.it)('should multiply scalar by array', () => {
            const a = (0, index_js_1.array)([3], []);
            const b = (0, index_js_1.array)([1, 2, 3], [3]);
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([3]);
            const vals = items(c);
            (0, vitest_1.expect)(vals[0]).toBe(3);
            (0, vitest_1.expect)(vals[1]).toBe(6);
            (0, vitest_1.expect)(vals[2]).toBe(9);
        });
        (0, vitest_1.it)('should wrap int32 overflow for scalar * array', () => {
            const a = (0, index_js_1.array)([50000], [], 'int32');
            const b = (0, index_js_1.array)([50000, 1], [2], 'int32');
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.dtype).toBe('int32');
            (0, vitest_1.expect)(c.shape).toEqual([2]);
            (0, vitest_1.expect)(items(c)).toEqual([-1794967296, 50000]);
        });
    });
    (0, vitest_1.describe)('integer dtypes', () => {
        (0, vitest_1.it)('should preserve promoted integer dtype', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3], 'int32');
            const b = (0, index_js_1.array)([4, 5, 6], [3], 'int32');
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.dtype).toBe('int32');
            (0, vitest_1.expect)(c.item([])).toBe(32);
        });
        (0, vitest_1.it)('should wrap int32 overflow like NumPy', () => {
            const a = (0, index_js_1.array)([50000, 50000], [2], 'int32');
            const b = (0, index_js_1.array)([50000, 50000], [2], 'int32');
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.dtype).toBe('int32');
            (0, vitest_1.expect)(c.item([])).toBe(705032704);
        });
        (0, vitest_1.it)('should preserve bool dtype', () => {
            const a = (0, index_js_1.array)([1, 0, 1], [3], 'bool');
            const b = (0, index_js_1.array)([1, 1, 0], [3], 'bool');
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.dtype).toBe('bool');
            (0, vitest_1.expect)(c.item([])).toBe(1);
        });
    });
    (0, vitest_1.describe)('transposed arrays', () => {
        (0, vitest_1.it)('should handle transposed input', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
            const at = a.T;
            const b = (0, index_js_1.array)([1, 2], [2]);
            const c = (0, index_js_1.dot)(at, b);
            (0, vitest_1.expect)(c.shape).toEqual([2]);
            const vals = items(c);
            (0, vitest_1.expect)(vals[0]).toBe(7); // 1*1 + 3*2
            (0, vitest_1.expect)(vals[1]).toBe(10); // 2*1 + 4*2
        });
    });
    (0, vitest_1.describe)('N-D dot semantics', () => {
        (0, vitest_1.it)('should compute (2,3,4) · (4,5) -> (2,3,5)', () => {
            const a = (0, index_js_1.array)(Array(2 * 3 * 4).fill(1), [2, 3, 4]);
            const b = (0, index_js_1.array)(Array(4 * 5).fill(1), [4, 5]);
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 3, 5]);
            for (const v of items(c)) {
                (0, vitest_1.expect)(v).toBe(4);
            }
        });
        (0, vitest_1.it)('should compute (2,3) · (4,3,5) -> (2,4,5)', () => {
            const a = (0, index_js_1.array)(Array(2 * 3).fill(1), [2, 3]);
            const b = (0, index_js_1.array)(Array(4 * 3 * 5).fill(1), [4, 3, 5]);
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 4, 5]);
            for (const v of items(c)) {
                (0, vitest_1.expect)(v).toBe(3);
            }
        });
        (0, vitest_1.it)('should compute (2,3,4) · (4,) -> (2,3)', () => {
            const a = (0, index_js_1.array)(Array(2 * 3 * 4).fill(1), [2, 3, 4]);
            const b = (0, index_js_1.array)(Array(4).fill(1), [4]);
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 3]);
            for (const v of items(c)) {
                (0, vitest_1.expect)(v).toBe(4);
            }
        });
        (0, vitest_1.it)('should compute (4,) · (2,4,3) -> (2,3)', () => {
            const a = (0, index_js_1.array)(Array(4).fill(1), [4]);
            const b = (0, index_js_1.array)(Array(2 * 4 * 3).fill(1), [2, 4, 3]);
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 3]);
            for (const v of items(c)) {
                (0, vitest_1.expect)(v).toBe(4);
            }
        });
        (0, vitest_1.it)('should reject mismatched contraction dimensions', () => {
            const a = (0, index_js_1.array)(Array(2 * 3 * 4).fill(1), [2, 3, 4]);
            const b = (0, index_js_1.array)(Array(2 * 5).fill(1), [2, 5]);
            (0, vitest_1.expect)(() => (0, index_js_1.dot)(a, b)).toThrow();
        });
        (0, vitest_1.it)('should handle empty contraction dim: (2,3,0) · (0,4) -> zeros', () => {
            const a = (0, index_js_1.zeros)([2, 3, 0]);
            const b = (0, index_js_1.zeros)([0, 4]);
            const c = (0, index_js_1.dot)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 3, 4]);
            for (const v of items(c)) {
                (0, vitest_1.expect)(v).toBe(0);
            }
        });
    });
});
(0, vitest_1.describe)('matmul', () => {
    (0, vitest_1.describe)('rejects 0-d arrays', () => {
        (0, vitest_1.it)('should throw for scalar inputs', () => {
            const a = (0, index_js_1.array)([3], []);
            const b = (0, index_js_1.array)([1, 2], [2]);
            (0, vitest_1.expect)(() => (0, index_js_1.matmul)(a, b)).toThrow();
        });
    });
    (0, vitest_1.describe)('1D × 1D', () => {
        (0, vitest_1.it)('should compute inner product', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3]);
            const b = (0, index_js_1.array)([4, 5, 6], [3]);
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([]);
            (0, vitest_1.expect)(c.item([])).toBe(32);
        });
    });
    (0, vitest_1.describe)('2D × 2D', () => {
        (0, vitest_1.it)('should compute identity multiply', () => {
            const eye = (0, index_js_1.array)([1, 0, 0, 1], [2, 2]);
            const b = (0, index_js_1.array)([5, 6, 7, 8], [2, 2]);
            const c = (0, index_js_1.matmul)(eye, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 2]);
            const vals = items(c);
            (0, vitest_1.expect)(vals[0]).toBe(5);
            (0, vitest_1.expect)(vals[1]).toBe(6);
            (0, vitest_1.expect)(vals[2]).toBe(7);
            (0, vitest_1.expect)(vals[3]).toBe(8);
        });
    });
    (0, vitest_1.describe)('2D × 1D', () => {
        (0, vitest_1.it)('should compute matrix-vector', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            const b = (0, index_js_1.array)([1, 2, 3], [3]);
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2]);
            const vals = items(c);
            (0, vitest_1.expect)(vals[0]).toBe(14);
            (0, vitest_1.expect)(vals[1]).toBe(32);
        });
    });
    (0, vitest_1.describe)('1D × 2D', () => {
        (0, vitest_1.it)('should compute vector-matrix', () => {
            const a = (0, index_js_1.array)([1, 2], [2]);
            const b = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2]);
            const vals = items(c);
            (0, vitest_1.expect)(vals[0]).toBe(7);
            (0, vitest_1.expect)(vals[1]).toBe(10);
        });
    });
    (0, vitest_1.describe)('batched matmul (3D)', () => {
        (0, vitest_1.it)('should batch matmul (2,2,3) × (2,3,2) → (2,2,2)', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [2, 2, 3]);
            const b = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [2, 3, 2]);
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 2, 2]);
            const vals = items(c);
            // Batch 0: [[1,2,3],[4,5,6]] @ [[1,2],[3,4],[5,6]]
            (0, vitest_1.expect)(vals[0]).toBe(22);
            (0, vitest_1.expect)(vals[1]).toBe(28);
            (0, vitest_1.expect)(vals[2]).toBe(49);
            (0, vitest_1.expect)(vals[3]).toBe(64);
        });
        (0, vitest_1.it)('should broadcast batch dims (1,2,3) × (2,3,2) → (2,2,2)', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [1, 2, 3]);
            const b = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [2, 3, 2]);
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 2, 2]);
        });
        (0, vitest_1.it)('should handle 3D × 1D → 2D', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [2, 2, 3]);
            const b = (0, index_js_1.array)([1, 2, 3], [3]);
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 2]);
            const vals = items(c);
            (0, vitest_1.expect)(vals[0]).toBe(14);
            (0, vitest_1.expect)(vals[1]).toBe(32);
            (0, vitest_1.expect)(vals[2]).toBe(50);
            (0, vitest_1.expect)(vals[3]).toBe(68);
        });
        (0, vitest_1.it)('should handle 1D × 3D → 2D', () => {
            const a = (0, index_js_1.array)([1, 2, 3], [3]);
            const b = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [2, 3, 2]);
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 2]);
            const vals = items(c);
            (0, vitest_1.expect)(vals[0]).toBe(22);
            (0, vitest_1.expect)(vals[1]).toBe(28);
        });
    });
    (0, vitest_1.describe)('empty dimensions', () => {
        (0, vitest_1.it)('should handle (2,0) × (0,3) → (2,3) zeros', () => {
            const a = (0, index_js_1.zeros)([2, 0]);
            const b = (0, index_js_1.zeros)([0, 3]);
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 3]);
            const vals = items(c);
            for (const v of vals) {
                (0, vitest_1.expect)(v).toBe(0);
            }
        });
        (0, vitest_1.it)('should handle zero batch dims without crashing: (0,2,3) × (0,3,4) → (0,2,4)', () => {
            const a = (0, index_js_1.zeros)([0, 2, 3]);
            const b = (0, index_js_1.zeros)([0, 3, 4]);
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([0, 2, 4]);
            (0, vitest_1.expect)(c.size).toBe(0);
            (0, vitest_1.expect)(items(c)).toEqual([]);
        });
        (0, vitest_1.it)('should handle broadcast with zero batch dims: (1,2,3) × (0,3,4) → (0,2,4)', () => {
            const a = (0, index_js_1.zeros)([1, 2, 3]);
            const b = (0, index_js_1.zeros)([0, 3, 4]);
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([0, 2, 4]);
            (0, vitest_1.expect)(c.size).toBe(0);
            (0, vitest_1.expect)(items(c)).toEqual([]);
        });
        (0, vitest_1.it)('should handle zero rows: (0,3) × (3,2) → (0,2)', () => {
            const a = (0, index_js_1.zeros)([0, 3]);
            const b = (0, index_js_1.zeros)([3, 2]);
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([0, 2]);
            (0, vitest_1.expect)(c.size).toBe(0);
            (0, vitest_1.expect)(items(c)).toEqual([]);
        });
        (0, vitest_1.it)('should handle zero columns: (2,3) × (3,0) → (2,0)', () => {
            const a = (0, index_js_1.zeros)([2, 3]);
            const b = (0, index_js_1.zeros)([3, 0]);
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.shape).toEqual([2, 0]);
            (0, vitest_1.expect)(c.size).toBe(0);
            (0, vitest_1.expect)(items(c)).toEqual([]);
        });
    });
    (0, vitest_1.describe)('mixed dtypes', () => {
        (0, vitest_1.it)('should handle float32 × float64', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2], 'float32');
            const b = (0, index_js_1.array)([5, 6, 7, 8], [2, 2], 'float64');
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.dtype).toBe('float64');
            (0, vitest_1.expect)(c.shape).toEqual([2, 2]);
        });
    });
    (0, vitest_1.describe)('integer and bool dtypes', () => {
        (0, vitest_1.it)('should preserve int32 dtype for int32 @ int32', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2], 'int32');
            const b = (0, index_js_1.array)([5, 6, 7, 8], [2, 2], 'int32');
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.dtype).toBe('int32');
            (0, vitest_1.expect)(items(c)).toEqual([19, 22, 43, 50]);
        });
        (0, vitest_1.it)('should wrap int32 overflow like NumPy', () => {
            const a = (0, index_js_1.array)([50000, 50000], [1, 2], 'int32');
            const b = (0, index_js_1.array)([50000, 50000], [2, 1], 'int32');
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.dtype).toBe('int32');
            (0, vitest_1.expect)(c.shape).toEqual([1, 1]);
            (0, vitest_1.expect)(c.item([0, 0])).toBe(705032704);
        });
        (0, vitest_1.it)('should preserve bool dtype for bool @ bool', () => {
            const a = (0, index_js_1.array)([1, 0, 1, 1], [2, 2], 'bool');
            const b = (0, index_js_1.array)([1, 1, 0, 1], [2, 2], 'bool');
            const c = (0, index_js_1.matmul)(a, b);
            (0, vitest_1.expect)(c.dtype).toBe('bool');
            (0, vitest_1.expect)(items(c)).toEqual([1, 1, 1, 1]);
        });
    });
    (0, vitest_1.describe)('matmul shape mismatch', () => {
        (0, vitest_1.it)('should reject incompatible inner dims', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
            const b = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [3, 2]);
            (0, vitest_1.expect)(() => (0, index_js_1.matmul)(a, b)).toThrow();
        });
    });
});
(0, vitest_1.describe)('dot NaN propagation', () => {
    (0, vitest_1.it)('should propagate NaN in 1D × 1D dot', () => {
        const a = (0, index_js_1.array)([1, NaN, 3], [3]);
        const b = (0, index_js_1.array)([4, 5, 6], [3]);
        const c = (0, index_js_1.dot)(a, b);
        (0, vitest_1.expect)(c.item([])).toBeNaN();
    });
    (0, vitest_1.it)('should propagate NaN in 2D × 2D dot', () => {
        const a = (0, index_js_1.array)([1, NaN, 3, 4], [2, 2]);
        const b = (0, index_js_1.array)([5, 6, 7, 8], [2, 2]);
        const c = (0, index_js_1.dot)(a, b);
        const vals = items(c);
        (0, vitest_1.expect)(vals[0]).toBeNaN();
        (0, vitest_1.expect)(vals[1]).toBeNaN();
        (0, vitest_1.expect)(vals[2]).toBe(43);
        (0, vitest_1.expect)(vals[3]).toBe(50);
    });
    (0, vitest_1.it)('should propagate NaN in matmul', () => {
        const a = (0, index_js_1.array)([NaN, 1, 2, 3], [2, 2]);
        const b = (0, index_js_1.array)([1, 0, 0, 1], [2, 2]);
        const c = (0, index_js_1.matmul)(a, b);
        // NaN*0=NaN in IEEE754, so entire row 0 is NaN
        (0, vitest_1.expect)(items(c)[0]).toBeNaN();
        (0, vitest_1.expect)(items(c)[1]).toBeNaN();
        (0, vitest_1.expect)(items(c)[2]).toBe(2);
        (0, vitest_1.expect)(items(c)[3]).toBe(3);
    });
});
(0, vitest_1.describe)('dot empty vectors', () => {
    (0, vitest_1.it)('should return 0 for empty 1D × 1D dot', () => {
        const a = (0, index_js_1.zeros)([0]);
        const b = (0, index_js_1.zeros)([0]);
        const c = (0, index_js_1.dot)(a, b);
        (0, vitest_1.expect)(c.shape).toEqual([]);
        (0, vitest_1.expect)(c.item([])).toBe(0);
    });
});
(0, vitest_1.describe)('matmul with 3D C-contiguous input', () => {
    (0, vitest_1.it)('should compute (2,2,3) × (2,3,4) with ones', () => {
        const a = (0, index_js_1.array)(Array(12).fill(1), [2, 2, 3]);
        const b = (0, index_js_1.array)(Array(24).fill(1), [2, 3, 4]);
        const c = (0, index_js_1.matmul)(a, b);
        (0, vitest_1.expect)(c.shape).toEqual([2, 2, 4]);
        for (const v of items(c)) {
            (0, vitest_1.expect)(v).toBe(3);
        }
    });
});
//# sourceMappingURL=linalg.test.js.map