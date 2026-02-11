"use strict";
/**
 * Phase 5 API tests — free functions, _like helpers, tolist, toString,
 * where_, clip, arrayNested, options-object reductions.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const index_js_1 = require("../../js/index.js");
/** Helper: read all elements as flat f64 array */
function items(a) {
    return a.toF64Array();
}
// =========================================================================
// Free function reductions with options objects
// =========================================================================
(0, vitest_1.describe)('Free function reductions', () => {
    (0, vitest_1.describe)('sum', () => {
        (0, vitest_1.it)('full reduction returns number', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            (0, vitest_1.expect)((0, index_js_1.sum)(a)).toBe(21);
        });
        (0, vitest_1.it)('axis reduction returns NdArray', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            const r = (0, index_js_1.sum)(a, { axis: 0 });
            (0, vitest_1.expect)(r.shape).toEqual([3]);
            (0, vitest_1.expect)(items(r)).toEqual([5, 7, 9]);
        });
        (0, vitest_1.it)('axis reduction with keepdims', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            const r = (0, index_js_1.sum)(a, { axis: 1, keepdims: true });
            (0, vitest_1.expect)(r.shape).toEqual([2, 1]);
            (0, vitest_1.expect)(items(r)).toEqual([6, 15]);
        });
        (0, vitest_1.it)('full reduction on 0-d', () => {
            const a = (0, index_js_1.array)([42], []);
            (0, vitest_1.expect)((0, index_js_1.sum)(a)).toBe(42);
        });
    });
    (0, vitest_1.describe)('mean', () => {
        (0, vitest_1.it)('full reduction', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [4]);
            (0, vitest_1.expect)((0, index_js_1.mean)(a)).toBe(2.5);
        });
        (0, vitest_1.it)('axis reduction', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
            const r = (0, index_js_1.mean)(a, { axis: 0 });
            (0, vitest_1.expect)(r.shape).toEqual([3]);
            (0, vitest_1.expect)(items(r)).toEqual([2.5, 3.5, 4.5]);
        });
    });
    (0, vitest_1.describe)('min / max', () => {
        (0, vitest_1.it)('min full reduction', () => {
            const a = (0, index_js_1.array)([3, 1, 4, 1, 5], [5]);
            (0, vitest_1.expect)((0, index_js_1.min)(a)).toBe(1);
        });
        (0, vitest_1.it)('max full reduction', () => {
            const a = (0, index_js_1.array)([3, 1, 4, 1, 5], [5]);
            (0, vitest_1.expect)((0, index_js_1.max)(a)).toBe(5);
        });
        (0, vitest_1.it)('min axis', () => {
            const a = (0, index_js_1.array)([3, 1, 4, 2], [2, 2]);
            const r = (0, index_js_1.min)(a, { axis: 1 });
            (0, vitest_1.expect)(items(r)).toEqual([1, 2]);
        });
        (0, vitest_1.it)('max axis', () => {
            const a = (0, index_js_1.array)([3, 1, 4, 2], [2, 2]);
            const r = (0, index_js_1.max)(a, { axis: 1 });
            (0, vitest_1.expect)(items(r)).toEqual([3, 4]);
        });
    });
    (0, vitest_1.describe)('prod', () => {
        (0, vitest_1.it)('full reduction', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [4]);
            (0, vitest_1.expect)((0, index_js_1.prod)(a)).toBe(24);
        });
        (0, vitest_1.it)('axis reduction', () => {
            const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
            const r = (0, index_js_1.prod)(a, { axis: 0 });
            (0, vitest_1.expect)(items(r)).toEqual([3, 8]);
        });
    });
    (0, vitest_1.describe)('argmin / argmax', () => {
        (0, vitest_1.it)('argmin full', () => {
            const a = (0, index_js_1.array)([3, 1, 4, 1, 5], [5]);
            (0, vitest_1.expect)((0, index_js_1.argmin)(a)).toBe(1);
        });
        (0, vitest_1.it)('argmax full', () => {
            const a = (0, index_js_1.array)([3, 1, 4, 1, 5], [5]);
            (0, vitest_1.expect)((0, index_js_1.argmax)(a)).toBe(4);
        });
        (0, vitest_1.it)('argmin axis', () => {
            const a = (0, index_js_1.array)([3, 1, 4, 2], [2, 2]);
            const r = (0, index_js_1.argmin)(a, { axis: 1 });
            (0, vitest_1.expect)(items(r)).toEqual([1, 1]);
        });
        (0, vitest_1.it)('argmax axis', () => {
            const a = (0, index_js_1.array)([3, 1, 4, 2], [2, 2]);
            const r = (0, index_js_1.argmax)(a, { axis: 1 });
            (0, vitest_1.expect)(items(r)).toEqual([0, 0]);
        });
    });
    (0, vitest_1.describe)('NaN-aware reductions', () => {
        (0, vitest_1.it)('nansum skips NaN', () => {
            const a = (0, index_js_1.array)([1, NaN, 3], [3]);
            (0, vitest_1.expect)((0, index_js_1.nansum)(a)).toBe(4);
        });
        (0, vitest_1.it)('nanmean skips NaN', () => {
            const a = (0, index_js_1.array)([1, NaN, 3], [3]);
            (0, vitest_1.expect)((0, index_js_1.nanmean)(a)).toBe(2);
        });
        (0, vitest_1.it)('nanmin skips NaN', () => {
            const a = (0, index_js_1.array)([NaN, 5, 2], [3]);
            (0, vitest_1.expect)((0, index_js_1.nanmin)(a)).toBe(2);
        });
        (0, vitest_1.it)('nanmax skips NaN', () => {
            const a = (0, index_js_1.array)([NaN, 5, 2], [3]);
            (0, vitest_1.expect)((0, index_js_1.nanmax)(a)).toBe(5);
        });
        (0, vitest_1.it)('nansum axis', () => {
            const a = (0, index_js_1.array)([1, NaN, 3, 4], [2, 2]);
            const r = (0, index_js_1.nansum)(a, { axis: 1 });
            (0, vitest_1.expect)(items(r)).toEqual([1, 7]);
        });
    });
});
// =========================================================================
// _like creation helpers
// =========================================================================
(0, vitest_1.describe)('Creation helpers (_like)', () => {
    (0, vitest_1.it)('zerosLike preserves shape and dtype', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3], 'int32');
        const z = (0, index_js_1.zerosLike)(a);
        (0, vitest_1.expect)(z.shape).toEqual([2, 3]);
        (0, vitest_1.expect)(z.dtype).toBe('int32');
        (0, vitest_1.expect)(items(z)).toEqual([0, 0, 0, 0, 0, 0]);
    });
    (0, vitest_1.it)('zerosLike with dtype override', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3], 'int32');
        const z = (0, index_js_1.zerosLike)(a, 'float64');
        (0, vitest_1.expect)(z.dtype).toBe('float64');
        (0, vitest_1.expect)(z.shape).toEqual([3]);
    });
    (0, vitest_1.it)('onesLike', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const o = (0, index_js_1.onesLike)(a);
        (0, vitest_1.expect)(o.shape).toEqual([3]);
        (0, vitest_1.expect)(items(o)).toEqual([1, 1, 1]);
    });
    (0, vitest_1.it)('emptyLike produces zero-filled array', () => {
        const a = (0, index_js_1.array)([1, 2], [2]);
        const e = (0, index_js_1.emptyLike)(a);
        (0, vitest_1.expect)(e.shape).toEqual([2]);
        (0, vitest_1.expect)(items(e)).toEqual([0, 0]);
    });
    (0, vitest_1.it)('fullLike', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3], 'int32');
        const f = (0, index_js_1.fullLike)(a, 42);
        (0, vitest_1.expect)(f.shape).toEqual([3]);
        (0, vitest_1.expect)(f.dtype).toBe('int32');
        (0, vitest_1.expect)(items(f)).toEqual([42, 42, 42]);
    });
    (0, vitest_1.it)('zerosLike on 0-d array', () => {
        const a = (0, index_js_1.array)([5], []);
        const z = (0, index_js_1.zerosLike)(a);
        (0, vitest_1.expect)(z.shape).toEqual([]);
        (0, vitest_1.expect)(z.ndim).toBe(0);
    });
    (0, vitest_1.it)('onesLike with dtype override', () => {
        const a = (0, index_js_1.array)([1, 2], [2], 'float32');
        const o = (0, index_js_1.onesLike)(a, 'int32');
        (0, vitest_1.expect)(o.dtype).toBe('int32');
    });
});
// =========================================================================
// tolist
// =========================================================================
(0, vitest_1.describe)('tolist', () => {
    (0, vitest_1.it)('0-d returns number', () => {
        const a = (0, index_js_1.array)([42], []);
        (0, vitest_1.expect)((0, index_js_1.tolist)(a)).toBe(42);
    });
    (0, vitest_1.it)('1-d returns flat array', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        (0, vitest_1.expect)((0, index_js_1.tolist)(a)).toEqual([1, 2, 3]);
    });
    (0, vitest_1.it)('2-d returns nested array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        (0, vitest_1.expect)((0, index_js_1.tolist)(a)).toEqual([[1, 2, 3], [4, 5, 6]]);
    });
    (0, vitest_1.it)('3-d returns deeply nested', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8], [2, 2, 2]);
        (0, vitest_1.expect)((0, index_js_1.tolist)(a)).toEqual([[[1, 2], [3, 4]], [[5, 6], [7, 8]]]);
    });
    (0, vitest_1.it)('empty array', () => {
        const a = (0, index_js_1.zeros)([0]);
        (0, vitest_1.expect)((0, index_js_1.tolist)(a)).toEqual([]);
    });
    (0, vitest_1.it)('int32 values decoded to numbers', () => {
        const a = (0, index_js_1.array)([10, 20, 30], [3], 'int32');
        (0, vitest_1.expect)((0, index_js_1.tolist)(a)).toEqual([10, 20, 30]);
    });
    (0, vitest_1.it)('transposed 2-d', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const t = a.T; // shape [3, 2]
        const result = (0, index_js_1.tolist)(t);
        (0, vitest_1.expect)(result).toEqual([[1, 4], [2, 5], [3, 6]]);
    });
});
// =========================================================================
// toString (NumPy-style repr)
// =========================================================================
(0, vitest_1.describe)('toString (NumPy-style)', () => {
    (0, vitest_1.it)('0-d array', () => {
        const a = (0, index_js_1.array)([42], []);
        const s = a.toString();
        (0, vitest_1.expect)(s).toContain('array(');
        (0, vitest_1.expect)(s).toContain('42');
    });
    (0, vitest_1.it)('1-d array', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const s = a.toString();
        (0, vitest_1.expect)(s).toContain('array(');
        (0, vitest_1.expect)(s).toContain('[');
        (0, vitest_1.expect)(s).toContain('1');
        (0, vitest_1.expect)(s).toContain('3');
    });
    (0, vitest_1.it)('2-d array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
        const s = a.toString();
        (0, vitest_1.expect)(s).toContain('array(');
        (0, vitest_1.expect)(s).toContain('[[');
    });
    (0, vitest_1.it)('non-default dtype shown in repr', () => {
        const a = (0, index_js_1.array)([1, 2], [2], 'int32');
        const s = a.toString();
        (0, vitest_1.expect)(s).toContain("dtype='int32'");
    });
    (0, vitest_1.it)('float64 default dtype not shown', () => {
        const a = (0, index_js_1.array)([1, 2], [2]);
        const s = a.toString();
        (0, vitest_1.expect)(s).not.toContain('dtype');
    });
    (0, vitest_1.it)('empty array', () => {
        const a = (0, index_js_1.zeros)([0]);
        const s = a.toString();
        (0, vitest_1.expect)(s).toContain('array(');
        (0, vitest_1.expect)(s).toContain('[]');
    });
});
// =========================================================================
// where_
// =========================================================================
(0, vitest_1.describe)('where_', () => {
    (0, vitest_1.it)('basic ternary selection', () => {
        const cond = (0, index_js_1.array)([1, 0, 1, 0], [4], 'bool');
        const x = (0, index_js_1.array)([10, 20, 30, 40], [4]);
        const y = (0, index_js_1.array)([1, 2, 3, 4], [4]);
        const r = (0, index_js_1.where_)(cond, x, y);
        (0, vitest_1.expect)(items(r)).toEqual([10, 2, 30, 4]);
    });
    (0, vitest_1.it)('with broadcasting', () => {
        const cond = (0, index_js_1.array)([1, 0, 1], [3], 'bool');
        const x = (0, index_js_1.array)([10, 20, 30], [3]);
        const y = (0, index_js_1.array)([0], [1]);
        const r = (0, index_js_1.where_)(cond, x, y);
        (0, vitest_1.expect)(items(r)).toEqual([10, 0, 30]);
    });
    (0, vitest_1.it)('2-d condition with broadcast x/y', () => {
        const cond = (0, index_js_1.array)([1, 0, 0, 1], [2, 2], 'bool');
        const x = (0, index_js_1.array)([99], [1]);
        const y = (0, index_js_1.array)([0], [1]);
        const r = (0, index_js_1.where_)(cond, x, y);
        (0, vitest_1.expect)(r.shape).toEqual([2, 2]);
        (0, vitest_1.expect)(items(r)).toEqual([99, 0, 0, 99]);
    });
    (0, vitest_1.it)('0-d condition', () => {
        const cond = (0, index_js_1.array)([1], [], 'bool');
        const x = (0, index_js_1.array)([42], []);
        const y = (0, index_js_1.array)([0], []);
        const r = (0, index_js_1.where_)(cond, x, y);
        (0, vitest_1.expect)(r.ndim).toBe(0);
        (0, vitest_1.expect)(items(r)).toEqual([42]);
    });
    (0, vitest_1.it)('dtype promotion', () => {
        const cond = (0, index_js_1.array)([1, 0], [2], 'bool');
        const x = (0, index_js_1.array)([1, 2], [2], 'int32');
        const y = (0, index_js_1.array)([0.5, 1.5], [2]);
        const r = (0, index_js_1.where_)(cond, x, y);
        (0, vitest_1.expect)(r.dtype).toBe('float64');
        (0, vitest_1.expect)(items(r)).toEqual([1, 1.5]);
    });
    (0, vitest_1.it)('combined with comparison ufunc', () => {
        const a = (0, index_js_1.array)([1, 5, 3, 7, 2], [5]);
        const threshold = (0, index_js_1.array)([3, 3, 3, 3, 3], [5]);
        const cond = (0, index_js_1.greater)(a, threshold);
        const z = (0, index_js_1.zeros)([5]);
        const r = (0, index_js_1.where_)(cond, a, z);
        (0, vitest_1.expect)(items(r)).toEqual([0, 5, 0, 7, 0]);
    });
});
// =========================================================================
// clip (method + free function)
// =========================================================================
(0, vitest_1.describe)('clip', () => {
    (0, vitest_1.it)('method: both bounds', () => {
        const a = (0, index_js_1.array)([1, 5, 10, -3, 7], [5]);
        const r = a.clip(0, 8);
        (0, vitest_1.expect)(items(r)).toEqual([1, 5, 8, 0, 7]);
    });
    (0, vitest_1.it)('method: min only', () => {
        const a = (0, index_js_1.array)([-5, 0, 5], [3]);
        const r = a.clip(0, null);
        (0, vitest_1.expect)(items(r)).toEqual([0, 0, 5]);
    });
    (0, vitest_1.it)('method: max only', () => {
        const a = (0, index_js_1.array)([-5, 0, 5], [3]);
        const r = a.clip(null, 0);
        (0, vitest_1.expect)(items(r)).toEqual([-5, 0, 0]);
    });
    (0, vitest_1.it)('free function clipArray', () => {
        const a = (0, index_js_1.array)([1, 5, 10], [3]);
        const r = (0, index_js_1.clipArray)(a, 2, 8);
        (0, vitest_1.expect)(items(r)).toEqual([2, 5, 8]);
    });
    (0, vitest_1.it)('preserves dtype', () => {
        const a = (0, index_js_1.array)([1, 100, 200], [3], 'int32');
        const r = a.clip(0, 150);
        (0, vitest_1.expect)(r.dtype).toBe('int32');
        (0, vitest_1.expect)(items(r)).toEqual([1, 100, 150]);
    });
    (0, vitest_1.it)('0-d array', () => {
        const a = (0, index_js_1.array)([5], []);
        const r = a.clip(0, 3);
        (0, vitest_1.expect)(r.ndim).toBe(0);
        (0, vitest_1.expect)(items(r)).toEqual([3]);
    });
    (0, vitest_1.it)('NaN passes through', () => {
        const a = (0, index_js_1.array)([NaN, 1, 5], [3]);
        const r = a.clip(0, 3);
        const vals = items(r);
        (0, vitest_1.expect)(vals[0]).toBeNaN();
        (0, vitest_1.expect)(vals[1]).toBe(1);
        (0, vitest_1.expect)(vals[2]).toBe(3);
    });
    (0, vitest_1.it)('no bounds throws', () => {
        const a = (0, index_js_1.array)([1], [1]);
        (0, vitest_1.expect)(() => a.clip(null, null)).toThrow();
    });
});
// =========================================================================
// arrayNested + inferShapeAndFlatten
// =========================================================================
(0, vitest_1.describe)('arrayNested', () => {
    (0, vitest_1.it)('1-d from flat array', () => {
        const a = (0, index_js_1.arrayNested)([1, 2, 3]);
        (0, vitest_1.expect)(a.shape).toEqual([3]);
        (0, vitest_1.expect)(items(a)).toEqual([1, 2, 3]);
    });
    (0, vitest_1.it)('2-d from nested array', () => {
        const a = (0, index_js_1.arrayNested)([[1, 2, 3], [4, 5, 6]]);
        (0, vitest_1.expect)(a.shape).toEqual([2, 3]);
        (0, vitest_1.expect)(items(a)).toEqual([1, 2, 3, 4, 5, 6]);
    });
    (0, vitest_1.it)('3-d from deeply nested', () => {
        const a = (0, index_js_1.arrayNested)([[[1, 2], [3, 4]], [[5, 6], [7, 8]]]);
        (0, vitest_1.expect)(a.shape).toEqual([2, 2, 2]);
        (0, vitest_1.expect)(items(a)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    });
    (0, vitest_1.it)('0-d from scalar', () => {
        const a = (0, index_js_1.arrayNested)(42);
        (0, vitest_1.expect)(a.shape).toEqual([]);
        (0, vitest_1.expect)(a.ndim).toBe(0);
        (0, vitest_1.expect)(a.item([])).toBe(42);
    });
    (0, vitest_1.it)('with dtype', () => {
        const a = (0, index_js_1.arrayNested)([1, 2, 3], 'int32');
        (0, vitest_1.expect)(a.dtype).toBe('int32');
    });
    (0, vitest_1.it)('empty array', () => {
        const a = (0, index_js_1.arrayNested)([]);
        (0, vitest_1.expect)(a.shape).toEqual([0]);
        (0, vitest_1.expect)(a.size).toBe(0);
    });
});
(0, vitest_1.describe)('inferShapeAndFlatten', () => {
    (0, vitest_1.it)('scalar', () => {
        const { flat, shape } = (0, index_js_1.inferShapeAndFlatten)(42);
        (0, vitest_1.expect)(flat).toEqual([42]);
        (0, vitest_1.expect)(shape).toEqual([]);
    });
    (0, vitest_1.it)('1-d', () => {
        const { flat, shape } = (0, index_js_1.inferShapeAndFlatten)([1, 2, 3]);
        (0, vitest_1.expect)(flat).toEqual([1, 2, 3]);
        (0, vitest_1.expect)(shape).toEqual([3]);
    });
    (0, vitest_1.it)('2-d', () => {
        const { flat, shape } = (0, index_js_1.inferShapeAndFlatten)([[1, 2], [3, 4]]);
        (0, vitest_1.expect)(flat).toEqual([1, 2, 3, 4]);
        (0, vitest_1.expect)(shape).toEqual([2, 2]);
    });
    (0, vitest_1.it)('ragged array throws', () => {
        (0, vitest_1.expect)(() => (0, index_js_1.inferShapeAndFlatten)([[1, 2], [3]])).toThrow();
    });
    (0, vitest_1.it)('non-number leaf throws', () => {
        (0, vitest_1.expect)(() => (0, index_js_1.inferShapeAndFlatten)([['a', 'b']])).toThrow();
    });
});
// =========================================================================
// Free function utilities: reshape, transpose, flatten
// =========================================================================
(0, vitest_1.describe)('Free function utilities', () => {
    (0, vitest_1.it)('reshape returns correct shape', () => {
        const a = (0, index_js_1.arange)(6);
        const r = (0, index_js_1.reshape)(a, [2, 3]);
        (0, vitest_1.expect)(r.shape).toEqual([2, 3]);
        (0, vitest_1.expect)(items(r)).toEqual([0, 1, 2, 3, 4, 5]);
    });
    (0, vitest_1.it)('transpose reverses axes', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const t = (0, index_js_1.transpose)(a);
        (0, vitest_1.expect)(t.shape).toEqual([3, 2]);
    });
    (0, vitest_1.it)('flatten returns 1-D copy', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const f = (0, index_js_1.flatten)(a);
        (0, vitest_1.expect)(f.shape).toEqual([6]);
        (0, vitest_1.expect)(items(f)).toEqual([1, 2, 3, 4, 5, 6]);
    });
});
// =========================================================================
// Edge cases & integration
// =========================================================================
(0, vitest_1.describe)('Integration / chaining', () => {
    (0, vitest_1.it)('arrayNested → tolist round-trip', () => {
        const data = [[1, 2, 3], [4, 5, 6]];
        const a = (0, index_js_1.arrayNested)(data);
        (0, vitest_1.expect)((0, index_js_1.tolist)(a)).toEqual(data);
    });
    (0, vitest_1.it)('3-d arrayNested → tolist round-trip', () => {
        const data = [[[1, 2], [3, 4]], [[5, 6], [7, 8]]];
        const a = (0, index_js_1.arrayNested)(data);
        (0, vitest_1.expect)((0, index_js_1.tolist)(a)).toEqual(data);
    });
    (0, vitest_1.it)('where_ + zerosLike pattern', () => {
        const a = (0, index_js_1.arrayNested)([1, 5, 3, 7, 2]);
        const thresh = (0, index_js_1.arrayNested)([3, 3, 3, 3, 3]);
        const cond = (0, index_js_1.greater)(a, thresh);
        const r = (0, index_js_1.where_)(cond, a, (0, index_js_1.zerosLike)(a));
        (0, vitest_1.expect)(items(r)).toEqual([0, 5, 0, 7, 0]);
    });
    (0, vitest_1.it)('sum with axis on reshaped array', () => {
        const a = (0, index_js_1.reshape)((0, index_js_1.arange)(12), [3, 4]);
        const s = (0, index_js_1.sum)(a, { axis: 1 });
        (0, vitest_1.expect)(s.shape).toEqual([3]);
        (0, vitest_1.expect)(items(s)).toEqual([6, 22, 38]);
    });
    (0, vitest_1.it)('clip then sum', () => {
        const a = (0, index_js_1.arrayNested)([1, 10, 20, -5, 3]);
        const clipped = a.clip(0, 10);
        (0, vitest_1.expect)((0, index_js_1.sum)(clipped)).toBe(24); // 1 + 10 + 10 + 0 + 3
    });
    (0, vitest_1.it)('flatten then tolist', () => {
        const a = (0, index_js_1.arrayNested)([[1, 2], [3, 4]]);
        const f = (0, index_js_1.flatten)(a);
        (0, vitest_1.expect)((0, index_js_1.tolist)(f)).toEqual([1, 2, 3, 4]);
    });
    (0, vitest_1.it)('transpose then tolist', () => {
        const a = (0, index_js_1.arrayNested)([[1, 2, 3], [4, 5, 6]]);
        const t = (0, index_js_1.transpose)(a);
        (0, vitest_1.expect)((0, index_js_1.tolist)(t)).toEqual([[1, 4], [2, 5], [3, 6]]);
    });
});
// =========================================================================
// Additional edge case coverage
// =========================================================================
(0, vitest_1.describe)('Reduction free functions — edge cases', () => {
    (0, vitest_1.it)('sum on empty array returns 0', () => {
        const a = (0, index_js_1.zeros)([0]);
        (0, vitest_1.expect)((0, index_js_1.sum)(a)).toBe(0);
    });
    (0, vitest_1.it)('prod on empty array returns 1', () => {
        const a = (0, index_js_1.zeros)([0]);
        (0, vitest_1.expect)((0, index_js_1.prod)(a)).toBe(1);
    });
    (0, vitest_1.it)('sum on transposed array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const t = a.T; // shape [3, 2]
        (0, vitest_1.expect)((0, index_js_1.sum)(t)).toBe(21);
    });
    (0, vitest_1.it)('mean on 0-d', () => {
        const a = (0, index_js_1.array)([7], []);
        (0, vitest_1.expect)((0, index_js_1.mean)(a)).toBe(7);
    });
    (0, vitest_1.it)('min on 0-d', () => {
        const a = (0, index_js_1.array)([42], []);
        (0, vitest_1.expect)((0, index_js_1.min)(a)).toBe(42);
    });
    (0, vitest_1.it)('max on 0-d', () => {
        const a = (0, index_js_1.array)([42], []);
        (0, vitest_1.expect)((0, index_js_1.max)(a)).toBe(42);
    });
    (0, vitest_1.it)('argmin on 0-d returns 0', () => {
        const a = (0, index_js_1.array)([99], []);
        (0, vitest_1.expect)((0, index_js_1.argmin)(a)).toBe(0);
    });
    (0, vitest_1.it)('argmax on 0-d returns 0', () => {
        const a = (0, index_js_1.array)([99], []);
        (0, vitest_1.expect)((0, index_js_1.argmax)(a)).toBe(0);
    });
    (0, vitest_1.it)('nansum all-NaN returns 0', () => {
        const a = (0, index_js_1.array)([NaN, NaN], [2]);
        (0, vitest_1.expect)((0, index_js_1.nansum)(a)).toBe(0);
    });
    (0, vitest_1.it)('nanmean all-NaN returns NaN', () => {
        const a = (0, index_js_1.array)([NaN, NaN], [2]);
        (0, vitest_1.expect)((0, index_js_1.nanmean)(a)).toBeNaN();
    });
    (0, vitest_1.it)('sum axis with negative axis', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = (0, index_js_1.sum)(a, { axis: -1 }); // last axis
        (0, vitest_1.expect)(r.shape).toEqual([2]);
        (0, vitest_1.expect)(items(r)).toEqual([6, 15]);
    });
});
(0, vitest_1.describe)('where_ — edge cases', () => {
    (0, vitest_1.it)('where_ on transposed arrays', () => {
        const cond = (0, index_js_1.array)([1, 0, 0, 1], [2, 2], 'bool');
        const x = (0, index_js_1.array)([10, 20, 30, 40], [2, 2]);
        const y = (0, index_js_1.zeros)([2, 2]);
        // Use transposed x and y
        const r = (0, index_js_1.where_)(cond, x.T, y.T);
        // cond = [[1,0],[0,1]], x.T = [[10,30],[20,40]], y.T = [[0,0],[0,0]]
        (0, vitest_1.expect)(items(r)).toEqual([10, 0, 0, 40]);
    });
    (0, vitest_1.it)('where_ empty arrays', () => {
        const cond = (0, index_js_1.array)([], [0], 'bool');
        const x = (0, index_js_1.zeros)([0]);
        const y = (0, index_js_1.zeros)([0]);
        const r = (0, index_js_1.where_)(cond, x, y);
        (0, vitest_1.expect)(r.shape).toEqual([0]);
        (0, vitest_1.expect)(r.size).toBe(0);
    });
    (0, vitest_1.it)('where_ NaN in x/y passes through', () => {
        const cond = (0, index_js_1.array)([1, 0], [2], 'bool');
        const x = (0, index_js_1.array)([NaN, 2], [2]);
        const y = (0, index_js_1.array)([3, NaN], [2]);
        const r = (0, index_js_1.where_)(cond, x, y);
        const vals = items(r);
        (0, vitest_1.expect)(vals[0]).toBeNaN();
        (0, vitest_1.expect)(vals[1]).toBeNaN();
    });
});
(0, vitest_1.describe)('clip — edge cases', () => {
    (0, vitest_1.it)('clip on transposed 2D', () => {
        const a = (0, index_js_1.array)([1, 10, 5, -3], [2, 2]);
        const t = a.T; // [[1, 5], [10, -3]]
        const r = t.clip(0, 8);
        (0, vitest_1.expect)(r.shape).toEqual([2, 2]);
        (0, vitest_1.expect)(items(r)).toEqual([1, 5, 8, 0]);
    });
    (0, vitest_1.it)('clipArray on sliced array', () => {
        const a = (0, index_js_1.arange)(10);
        const s = a.sliceAxis(0, 2, 7); // [2, 3, 4, 5, 6]
        const r = (0, index_js_1.clipArray)(s, 3, 5);
        (0, vitest_1.expect)(items(r)).toEqual([3, 3, 4, 5, 5]);
    });
    (0, vitest_1.it)('clip empty array', () => {
        const a = (0, index_js_1.zeros)([0]);
        const r = a.clip(0, 1);
        (0, vitest_1.expect)(r.shape).toEqual([0]);
        (0, vitest_1.expect)(r.size).toBe(0);
    });
});
(0, vitest_1.describe)('tolist — edge cases', () => {
    (0, vitest_1.it)('tolist on sliced array', () => {
        const a = (0, index_js_1.arange)(6);
        const s = a.sliceAxis(0, 1, 4); // [1, 2, 3]
        (0, vitest_1.expect)((0, index_js_1.tolist)(s)).toEqual([1, 2, 3]);
    });
    (0, vitest_1.it)('tolist on 2D sliced', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
        const s = a.sliceAxis(0, 0, 2); // first 2 rows
        (0, vitest_1.expect)((0, index_js_1.tolist)(s)).toEqual([[1, 2, 3], [4, 5, 6]]);
    });
    (0, vitest_1.it)('tolist on zero-size 2D', () => {
        const a = (0, index_js_1.zeros)([0, 3]);
        (0, vitest_1.expect)((0, index_js_1.tolist)(a)).toEqual([]);
    });
});
(0, vitest_1.describe)('arrayNested — edge cases', () => {
    (0, vitest_1.it)('non-array non-number throws', () => {
        (0, vitest_1.expect)(() => (0, index_js_1.arrayNested)('hello')).toThrow();
    });
    (0, vitest_1.it)('deeply nested 4D', () => {
        const data = [[[[1, 2], [3, 4]], [[5, 6], [7, 8]]]];
        const a = (0, index_js_1.arrayNested)(data);
        (0, vitest_1.expect)(a.shape).toEqual([1, 2, 2, 2]);
        (0, vitest_1.expect)(items(a)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    });
    (0, vitest_1.it)('single-element nested', () => {
        const a = (0, index_js_1.arrayNested)([[1]]);
        (0, vitest_1.expect)(a.shape).toEqual([1, 1]);
        (0, vitest_1.expect)(items(a)).toEqual([1]);
    });
});
(0, vitest_1.describe)('toString — edge cases', () => {
    (0, vitest_1.it)('float values show decimal', () => {
        const a = (0, index_js_1.array)([1.5, 2.5], [2]);
        const s = a.toString();
        (0, vitest_1.expect)(s).toContain('1.5');
        (0, vitest_1.expect)(s).toContain('2.5');
    });
    (0, vitest_1.it)('NaN and Infinity in toString', () => {
        const a = (0, index_js_1.array)([NaN, Infinity, -Infinity], [3]);
        const s = a.toString();
        (0, vitest_1.expect)(s).toContain('nan');
        (0, vitest_1.expect)(s).toContain('inf');
        (0, vitest_1.expect)(s).toContain('-inf');
    });
    (0, vitest_1.it)('toString on transposed array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
        const t = a.T;
        const s = t.toString();
        (0, vitest_1.expect)(s).toContain('array(');
        // Transposed: [[1,3],[2,4]]
        (0, vitest_1.expect)(s).toContain('1');
        (0, vitest_1.expect)(s).toContain('3');
    });
});
(0, vitest_1.describe)('Creation helpers — edge cases', () => {
    (0, vitest_1.it)('fullLike with dtype override', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3], 'int32');
        const f = (0, index_js_1.fullLike)(a, 99, 'float64');
        (0, vitest_1.expect)(f.dtype).toBe('float64');
        (0, vitest_1.expect)(f.shape).toEqual([3]);
    });
    (0, vitest_1.it)('emptyLike with dtype override', () => {
        const a = (0, index_js_1.array)([1, 2], [2], 'int32');
        const e = (0, index_js_1.emptyLike)(a, 'float32');
        (0, vitest_1.expect)(e.dtype).toBe('float32');
        (0, vitest_1.expect)(e.shape).toEqual([2]);
    });
    (0, vitest_1.it)('zerosLike on transposed array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const z = (0, index_js_1.zerosLike)(a.T);
        (0, vitest_1.expect)(z.shape).toEqual([3, 2]);
        (0, vitest_1.expect)(z.dtype).toBe('float64');
        (0, vitest_1.expect)(items(z)).toEqual([0, 0, 0, 0, 0, 0]);
    });
});
// =========================================================================
// Phase 5 audit — additional coverage
// =========================================================================
(0, vitest_1.describe)('Reduction free functions — negative axis for all ops', () => {
    (0, vitest_1.it)('mean axis -1', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = (0, index_js_1.mean)(a, { axis: -1 });
        (0, vitest_1.expect)(r.shape).toEqual([2]);
        (0, vitest_1.expect)(items(r)).toEqual([2, 5]);
    });
    (0, vitest_1.it)('min axis -1', () => {
        const a = (0, index_js_1.array)([3, 1, 4, 2, 7, 5], [2, 3]);
        const r = (0, index_js_1.min)(a, { axis: -1 });
        (0, vitest_1.expect)(items(r)).toEqual([1, 2]);
    });
    (0, vitest_1.it)('max axis -1', () => {
        const a = (0, index_js_1.array)([3, 1, 4, 2, 7, 5], [2, 3]);
        const r = (0, index_js_1.max)(a, { axis: -1 });
        (0, vitest_1.expect)(items(r)).toEqual([4, 7]);
    });
    (0, vitest_1.it)('prod axis -1', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
        const r = (0, index_js_1.prod)(a, { axis: -1 });
        (0, vitest_1.expect)(items(r)).toEqual([2, 12]);
    });
    (0, vitest_1.it)('argmin axis -1', () => {
        const a = (0, index_js_1.array)([3, 1, 4, 2], [2, 2]);
        const r = (0, index_js_1.argmin)(a, { axis: -1 });
        // row 0: [3,1] → min at index 1; row 1: [4,2] → min at index 1
        (0, vitest_1.expect)(items(r)).toEqual([1, 1]);
    });
    (0, vitest_1.it)('argmax axis -1', () => {
        const a = (0, index_js_1.array)([3, 1, 4, 2], [2, 2]);
        const r = (0, index_js_1.argmax)(a, { axis: -1 });
        (0, vitest_1.expect)(items(r)).toEqual([0, 0]);
    });
});
(0, vitest_1.describe)('NaN-aware reductions — axis + keepdims', () => {
    (0, vitest_1.it)('nansum axis with keepdims', () => {
        const a = (0, index_js_1.array)([1, NaN, 3, 4, NaN, 6], [2, 3]);
        const r = (0, index_js_1.nansum)(a, { axis: 1, keepdims: true });
        (0, vitest_1.expect)(r.shape).toEqual([2, 1]);
        (0, vitest_1.expect)(items(r)).toEqual([4, 10]);
    });
    (0, vitest_1.it)('nanmean axis', () => {
        const a = (0, index_js_1.array)([1, NaN, 3, 4, NaN, 6], [2, 3]);
        const r = (0, index_js_1.nanmean)(a, { axis: 1 });
        (0, vitest_1.expect)(r.shape).toEqual([2]);
        (0, vitest_1.expect)(items(r)).toEqual([2, 5]);
    });
    (0, vitest_1.it)('nanmin axis', () => {
        const a = (0, index_js_1.array)([NaN, 5, 2, 3, NaN, 1], [2, 3]);
        const r = (0, index_js_1.nanmin)(a, { axis: 1 });
        (0, vitest_1.expect)(items(r)).toEqual([2, 1]);
    });
    (0, vitest_1.it)('nanmax axis', () => {
        const a = (0, index_js_1.array)([NaN, 5, 2, 3, NaN, 8], [2, 3]);
        const r = (0, index_js_1.nanmax)(a, { axis: 1 });
        (0, vitest_1.expect)(items(r)).toEqual([5, 8]);
    });
    (0, vitest_1.it)('nansum negative axis', () => {
        const a = (0, index_js_1.array)([1, NaN, 3, 4], [2, 2]);
        const r = (0, index_js_1.nansum)(a, { axis: -1 });
        (0, vitest_1.expect)(items(r)).toEqual([1, 7]);
    });
});
(0, vitest_1.describe)('Creation helpers — value verification', () => {
    (0, vitest_1.it)('onesLike values are all 1', () => {
        const a = (0, index_js_1.array)([5, 6, 7], [3]);
        const o = (0, index_js_1.onesLike)(a);
        (0, vitest_1.expect)(items(o)).toEqual([1, 1, 1]);
    });
    (0, vitest_1.it)('fullLike with dtype override verifies values', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3], 'int32');
        const f = (0, index_js_1.fullLike)(a, 99, 'float64');
        (0, vitest_1.expect)(items(f)).toEqual([99, 99, 99]);
    });
    (0, vitest_1.it)('emptyLike values are all 0', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3], 'float32');
        const e = (0, index_js_1.emptyLike)(a);
        (0, vitest_1.expect)(items(e)).toEqual([0, 0, 0]);
    });
    (0, vitest_1.it)('onesLike on 0-d', () => {
        const a = (0, index_js_1.array)([5], []);
        const o = (0, index_js_1.onesLike)(a);
        (0, vitest_1.expect)(o.shape).toEqual([]);
        (0, vitest_1.expect)(o.item([])).toBe(1);
    });
    (0, vitest_1.it)('fullLike on 0-d', () => {
        const a = (0, index_js_1.array)([5], []);
        const f = (0, index_js_1.fullLike)(a, 42);
        (0, vitest_1.expect)(f.shape).toEqual([]);
        (0, vitest_1.expect)(f.item([])).toBe(42);
    });
});
(0, vitest_1.describe)('tolist — additional edge cases', () => {
    (0, vitest_1.it)('tolist on zero-inner-dim 2D ([2,0])', () => {
        const a = (0, index_js_1.zeros)([2, 0]);
        (0, vitest_1.expect)((0, index_js_1.tolist)(a)).toEqual([[], []]);
    });
    (0, vitest_1.it)('tolist on float32 array', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3], 'float32');
        const result = (0, index_js_1.tolist)(a);
        (0, vitest_1.expect)(result).toEqual([1, 2, 3]);
    });
    (0, vitest_1.it)('tolist on single-element array', () => {
        const a = (0, index_js_1.array)([99], [1]);
        (0, vitest_1.expect)((0, index_js_1.tolist)(a)).toEqual([99]);
    });
    (0, vitest_1.it)('tolist on reshaped array', () => {
        const a = (0, index_js_1.reshape)((0, index_js_1.arange)(6), [2, 3]);
        (0, vitest_1.expect)((0, index_js_1.tolist)(a)).toEqual([[0, 1, 2], [3, 4, 5]]);
    });
});
(0, vitest_1.describe)('toString — bool dtype (True/False)', () => {
    (0, vitest_1.it)('1-d bool array shows True/False', () => {
        const a = (0, index_js_1.array)([1, 0, 1], [3], 'bool');
        const s = a.toString();
        (0, vitest_1.expect)(s).toContain('True');
        (0, vitest_1.expect)(s).toContain('False');
        (0, vitest_1.expect)(s).toContain("dtype='bool'");
    });
    (0, vitest_1.it)('2-d bool array shows True/False', () => {
        const a = (0, index_js_1.array)([1, 0, 0, 1], [2, 2], 'bool');
        const s = a.toString();
        (0, vitest_1.expect)(s).toContain('True');
        (0, vitest_1.expect)(s).toContain('False');
    });
    (0, vitest_1.it)('0-d bool shows True', () => {
        const a = (0, index_js_1.array)([1], [], 'bool');
        const s = a.toString();
        (0, vitest_1.expect)(s).toContain('True');
    });
    (0, vitest_1.it)('0-d bool shows False', () => {
        const a = (0, index_js_1.array)([0], [], 'bool');
        const s = a.toString();
        (0, vitest_1.expect)(s).toContain('False');
    });
});
(0, vitest_1.describe)('clipArray — null bounds', () => {
    (0, vitest_1.it)('clipArray with min only', () => {
        const a = (0, index_js_1.array)([-5, 0, 5], [3]);
        const r = (0, index_js_1.clipArray)(a, 0, null);
        (0, vitest_1.expect)(items(r)).toEqual([0, 0, 5]);
    });
    (0, vitest_1.it)('clipArray with max only', () => {
        const a = (0, index_js_1.array)([-5, 0, 5], [3]);
        const r = (0, index_js_1.clipArray)(a, null, 0);
        (0, vitest_1.expect)(items(r)).toEqual([-5, 0, 0]);
    });
    (0, vitest_1.it)('clipArray no bounds throws', () => {
        const a = (0, index_js_1.array)([1], [1]);
        (0, vitest_1.expect)(() => (0, index_js_1.clipArray)(a, null, null)).toThrow();
    });
});
(0, vitest_1.describe)('Free function utilities — edge cases', () => {
    (0, vitest_1.it)('transpose on 1-D is no-op', () => {
        const a = (0, index_js_1.arange)(5);
        const t = (0, index_js_1.transpose)(a);
        (0, vitest_1.expect)(t.shape).toEqual([5]);
    });
    (0, vitest_1.it)('transpose on 0-D', () => {
        const a = (0, index_js_1.array)([42], []);
        const t = (0, index_js_1.transpose)(a);
        (0, vitest_1.expect)(t.shape).toEqual([]);
        (0, vitest_1.expect)(t.item([])).toBe(42);
    });
    (0, vitest_1.it)('flatten on 0-D', () => {
        const a = (0, index_js_1.array)([42], []);
        const f = (0, index_js_1.flatten)(a);
        (0, vitest_1.expect)(f.shape).toEqual([1]);
        (0, vitest_1.expect)(items(f)).toEqual([42]);
    });
    (0, vitest_1.it)('reshape with -1', () => {
        const a = (0, index_js_1.arange)(6);
        const r = (0, index_js_1.reshape)(a, [2, -1]);
        (0, vitest_1.expect)(r.shape).toEqual([2, 3]);
    });
    (0, vitest_1.it)('flatten on transposed array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const f = (0, index_js_1.flatten)(a.T);
        (0, vitest_1.expect)(f.shape).toEqual([6]);
        (0, vitest_1.expect)(items(f)).toEqual([1, 4, 2, 5, 3, 6]);
    });
});
(0, vitest_1.describe)('inferShapeAndFlatten — additional edge cases', () => {
    (0, vitest_1.it)('empty nested [[]] gives shape [1, 0]', () => {
        const { flat, shape } = (0, index_js_1.inferShapeAndFlatten)([[]]);
        (0, vitest_1.expect)(flat).toEqual([]);
        (0, vitest_1.expect)(shape).toEqual([1, 0]);
    });
    (0, vitest_1.it)('deeply empty [[[]]] gives shape [1, 1, 0]', () => {
        const { flat, shape } = (0, index_js_1.inferShapeAndFlatten)([[[]]]);
        (0, vitest_1.expect)(flat).toEqual([]);
        (0, vitest_1.expect)(shape).toEqual([1, 1, 0]);
    });
    (0, vitest_1.it)('single number nested [[42]] gives shape [1, 1]', () => {
        const { flat, shape } = (0, index_js_1.inferShapeAndFlatten)([[42]]);
        (0, vitest_1.expect)(flat).toEqual([42]);
        (0, vitest_1.expect)(shape).toEqual([1, 1]);
    });
});
(0, vitest_1.describe)('arrayNested — additional edge cases', () => {
    (0, vitest_1.it)('nested empty [[]] gives shape [1, 0]', () => {
        const a = (0, index_js_1.arrayNested)([[]]);
        (0, vitest_1.expect)(a.shape).toEqual([1, 0]);
        (0, vitest_1.expect)(a.size).toBe(0);
    });
    (0, vitest_1.it)('single number gives 0-d', () => {
        const a = (0, index_js_1.arrayNested)(0);
        (0, vitest_1.expect)(a.shape).toEqual([]);
        (0, vitest_1.expect)(a.ndim).toBe(0);
        (0, vitest_1.expect)(a.item([])).toBe(0);
    });
    (0, vitest_1.it)('negative values', () => {
        const a = (0, index_js_1.arrayNested)([-1, -2, -3]);
        (0, vitest_1.expect)(items(a)).toEqual([-1, -2, -3]);
    });
    (0, vitest_1.it)('float values', () => {
        const a = (0, index_js_1.arrayNested)([1.5, 2.5, 3.5]);
        (0, vitest_1.expect)(items(a)).toEqual([1.5, 2.5, 3.5]);
    });
});
(0, vitest_1.describe)('Integration — Phase 5 patterns', () => {
    (0, vitest_1.it)('arrayNested → clip → tolist', () => {
        const a = (0, index_js_1.arrayNested)([[-3, 0, 5], [10, -1, 3]]);
        const clipped = a.clip(0, 5);
        (0, vitest_1.expect)((0, index_js_1.tolist)(clipped)).toEqual([[0, 0, 5], [5, 0, 3]]);
    });
    (0, vitest_1.it)('arrayNested → sum axis → tolist', () => {
        const a = (0, index_js_1.arrayNested)([[1, 2], [3, 4], [5, 6]]);
        const s = (0, index_js_1.sum)(a, { axis: 0 });
        (0, vitest_1.expect)((0, index_js_1.tolist)(s)).toEqual([9, 12]);
    });
    (0, vitest_1.it)('where_ + onesLike pattern', () => {
        const a = (0, index_js_1.arrayNested)([1, 5, 3, 7, 2]);
        const thresh = (0, index_js_1.arrayNested)([3, 3, 3, 3, 3]);
        const cond = (0, index_js_1.greater)(a, thresh);
        const r = (0, index_js_1.where_)(cond, a, (0, index_js_1.onesLike)(a));
        (0, vitest_1.expect)(items(r)).toEqual([1, 5, 1, 7, 1]);
    });
    (0, vitest_1.it)('reshape → mean axis → item', () => {
        const a = (0, index_js_1.reshape)((0, index_js_1.arange)(12), [3, 4]);
        const m = (0, index_js_1.mean)(a, { axis: 1 });
        (0, vitest_1.expect)(m.shape).toEqual([3]);
        (0, vitest_1.expect)(m.item([0])).toBe(1.5);
        (0, vitest_1.expect)(m.item([1])).toBe(5.5);
        (0, vitest_1.expect)(m.item([2])).toBe(9.5);
    });
    (0, vitest_1.it)('nanmean on mixed NaN → tolist', () => {
        const a = (0, index_js_1.arrayNested)([1, NaN, 3, NaN]);
        (0, vitest_1.expect)((0, index_js_1.nanmean)(a)).toBe(2);
        (0, vitest_1.expect)((0, index_js_1.nansum)(a)).toBe(4);
    });
    (0, vitest_1.it)('tolist free function matches arrayNested round-trip for 3D', () => {
        const data = [[[1, 2], [3, 4]], [[5, 6], [7, 8]]];
        const a = (0, index_js_1.arrayNested)(data);
        const result = (0, index_js_1.tolist)(a);
        (0, vitest_1.expect)(result).toEqual(data);
    });
});
// =========================================================================
// Phase 6 — Loader, tier, and API surface completeness
// =========================================================================
(0, vitest_1.describe)('Phase 6 — Loader & tier', () => {
    (0, vitest_1.it)('tier matches the active binding', () => {
        // In dev/CI native jobs tier is 'native'; in CI test-wasm job tier is 'wasm'.
        // Both are valid — this test verifies the loader resolved to one of them.
        (0, vitest_1.expect)(['native', 'wasm']).toContain(index_js_1.tier);
    });
    (0, vitest_1.it)('tier is a string', () => {
        (0, vitest_1.expect)(typeof index_js_1.tier).toBe('string');
        (0, vitest_1.expect)(['native', 'wasm']).toContain(index_js_1.tier);
    });
});
(0, vitest_1.describe)('Phase 6 — Loader re-exports are all defined', () => {
    (0, vitest_1.it)('NdArray class is defined', () => {
        (0, vitest_1.expect)(index_js_1.NdArray).toBeDefined();
        (0, vitest_1.expect)(typeof index_js_1.NdArray).toBe('function');
    });
    (0, vitest_1.it)('creation functions are all defined', () => {
        (0, vitest_1.expect)(typeof index_js_1.zeros).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.ones).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.empty).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.full).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.array).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.arange).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.linspace).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.fromFloat64Array).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.fromInt32Array).toBe('function');
    });
    (0, vitest_1.it)('binary ufuncs are all defined', () => {
        (0, vitest_1.expect)(typeof index_js_1.add).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.addScalar).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.subtract).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.subtractScalar).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.multiply).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.multiplyScalar).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.divide).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.divideScalar).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.power).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.powerScalar).toBe('function');
    });
    (0, vitest_1.it)('unary ufuncs are all defined', () => {
        (0, vitest_1.expect)(typeof index_js_1.negative).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.abs).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.sqrt).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.exp).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.log).toBe('function');
    });
    (0, vitest_1.it)('comparison ufuncs are all defined', () => {
        (0, vitest_1.expect)(typeof index_js_1.equal).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.notEqual).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.less).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.lessEqual).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.greater).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.greaterEqual).toBe('function');
    });
    (0, vitest_1.it)('linear algebra functions are all defined', () => {
        (0, vitest_1.expect)(typeof index_js_1.dot).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.matmul).toBe('function');
    });
    (0, vitest_1.it)('conditional & clipping are all defined', () => {
        (0, vitest_1.expect)(typeof index_js_1.where_).toBe('function');
        (0, vitest_1.expect)(typeof index_js_1.clipArray).toBe('function');
    });
    (0, vitest_1.it)('NdArray instance has all expected methods', () => {
        const a = (0, index_js_1.arange)(6).reshape([2, 3]);
        // Properties
        (0, vitest_1.expect)(a.shape).toEqual([2, 3]);
        (0, vitest_1.expect)(a.ndim).toBe(2);
        (0, vitest_1.expect)(typeof a.size).toBe('number');
        (0, vitest_1.expect)(typeof a.nbytes).toBe('number');
        (0, vitest_1.expect)(typeof a.dtype).toBe('string');
        (0, vitest_1.expect)(typeof a.isView).toBe('boolean');
        (0, vitest_1.expect)(typeof a.isCContiguous).toBe('boolean');
        (0, vitest_1.expect)(typeof a.isFContiguous).toBe('boolean');
        // Methods
        (0, vitest_1.expect)(typeof a.reshape).toBe('function');
        (0, vitest_1.expect)(typeof a.copy).toBe('function');
        (0, vitest_1.expect)(typeof a.item).toBe('function');
        (0, vitest_1.expect)(typeof a.toString).toBe('function');
        (0, vitest_1.expect)(typeof a.tolistFlat).toBe('function');
        (0, vitest_1.expect)(typeof a.clip).toBe('function');
        (0, vitest_1.expect)(typeof a.astype).toBe('function');
        (0, vitest_1.expect)(typeof a.sliceAxis).toBe('function');
        (0, vitest_1.expect)(typeof a.indexAxis).toBe('function');
        (0, vitest_1.expect)(typeof a.flatten).toBe('function');
        (0, vitest_1.expect)(typeof a.toF64Array).toBe('function');
        // Indexing methods
        (0, vitest_1.expect)(typeof a.getItem).toBe('function');
        (0, vitest_1.expect)(typeof a.getItemSpecs).toBe('function');
        (0, vitest_1.expect)(typeof a.booleanMask).toBe('function');
        (0, vitest_1.expect)(typeof a.take).toBe('function');
        (0, vitest_1.expect)(typeof a.setItemScalar).toBe('function');
        (0, vitest_1.expect)(typeof a.setSliceScalar).toBe('function');
        (0, vitest_1.expect)(typeof a.setSliceArray).toBe('function');
        (0, vitest_1.expect)(typeof a.setBooleanMaskScalar).toBe('function');
        // Reduction methods
        (0, vitest_1.expect)(typeof a.sumAll).toBe('function');
        (0, vitest_1.expect)(typeof a.sumAxis).toBe('function');
        (0, vitest_1.expect)(typeof a.meanAll).toBe('function');
        (0, vitest_1.expect)(typeof a.meanAxis).toBe('function');
        (0, vitest_1.expect)(typeof a.minAll).toBe('function');
        (0, vitest_1.expect)(typeof a.minAxis).toBe('function');
        (0, vitest_1.expect)(typeof a.maxAll).toBe('function');
        (0, vitest_1.expect)(typeof a.maxAxis).toBe('function');
        (0, vitest_1.expect)(typeof a.argminAll).toBe('function');
        (0, vitest_1.expect)(typeof a.argminAxis).toBe('function');
        (0, vitest_1.expect)(typeof a.argmaxAll).toBe('function');
        (0, vitest_1.expect)(typeof a.argmaxAxis).toBe('function');
        (0, vitest_1.expect)(typeof a.prodAll).toBe('function');
        (0, vitest_1.expect)(typeof a.prodAxis).toBe('function');
        // NaN-aware reductions
        (0, vitest_1.expect)(typeof a.nansumAll).toBe('function');
        (0, vitest_1.expect)(typeof a.nansumAxis).toBe('function');
        (0, vitest_1.expect)(typeof a.nanmeanAll).toBe('function');
        (0, vitest_1.expect)(typeof a.nanmeanAxis).toBe('function');
        (0, vitest_1.expect)(typeof a.nanminAll).toBe('function');
        (0, vitest_1.expect)(typeof a.nanminAxis).toBe('function');
        (0, vitest_1.expect)(typeof a.nanmaxAll).toBe('function');
        (0, vitest_1.expect)(typeof a.nanmaxAxis).toBe('function');
        // View properties
        (0, vitest_1.expect)(typeof a.sharesMemory).toBe('function');
        (0, vitest_1.expect)(typeof a.bufferPtr).toBe('function');
        (0, vitest_1.expect)(typeof a.shapeStr).toBe('function');
    });
    (0, vitest_1.it)('shape returns a regular Array (not TypedArray)', () => {
        const a = (0, index_js_1.arange)(6).reshape([2, 3]);
        (0, vitest_1.expect)(Array.isArray(a.shape)).toBe(true);
    });
    (0, vitest_1.it)('strides returns a regular Array (not TypedArray)', () => {
        const a = (0, index_js_1.arange)(6).reshape([2, 3]);
        (0, vitest_1.expect)(Array.isArray(a.strides)).toBe(true);
    });
    (0, vitest_1.it)('toF64Array returns a regular Array (not TypedArray)', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const result = a.toF64Array();
        (0, vitest_1.expect)(Array.isArray(result)).toBe(true);
    });
    (0, vitest_1.it)('tolistFlat returns a regular Array (not TypedArray)', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const result = a.tolistFlat();
        (0, vitest_1.expect)(Array.isArray(result)).toBe(true);
    });
    (0, vitest_1.it)('all loader exports produce correct results (smoke test)', () => {
        const a = (0, index_js_1.arange)(4);
        const b = (0, index_js_1.ones)([4]);
        // Binary ufuncs
        (0, vitest_1.expect)(items((0, index_js_1.add)(a, b))).toEqual([1, 2, 3, 4]);
        (0, vitest_1.expect)(items((0, index_js_1.subtract)(a, b))).toEqual([-1, 0, 1, 2]);
        (0, vitest_1.expect)(items((0, index_js_1.multiply)(a, b))).toEqual([0, 1, 2, 3]);
        // Scalar variants
        (0, vitest_1.expect)(items((0, index_js_1.addScalar)(a, 10))).toEqual([10, 11, 12, 13]);
        (0, vitest_1.expect)(items((0, index_js_1.subtractScalar)(a, 1))).toEqual([-1, 0, 1, 2]);
        (0, vitest_1.expect)(items((0, index_js_1.multiplyScalar)(a, 2))).toEqual([0, 2, 4, 6]);
        (0, vitest_1.expect)(items((0, index_js_1.divideScalar)(a, 2))).toEqual([0, 0.5, 1, 1.5]);
        (0, vitest_1.expect)(items((0, index_js_1.powerScalar)(a, 2))).toEqual([0, 1, 4, 9]);
        // Unary
        (0, vitest_1.expect)(items((0, index_js_1.negative)(b))).toEqual([-1, -1, -1, -1]);
        (0, vitest_1.expect)(items((0, index_js_1.abs)((0, index_js_1.negative)(b)))).toEqual([1, 1, 1, 1]);
        (0, vitest_1.expect)(items((0, index_js_1.sqrt)((0, index_js_1.array)([0, 1, 4, 9], [4])))).toEqual([0, 1, 2, 3]);
        // Comparisons
        (0, vitest_1.expect)(items((0, index_js_1.less)(a, b))).toEqual([1, 0, 0, 0]);
        (0, vitest_1.expect)(items((0, index_js_1.lessEqual)(a, b))).toEqual([1, 1, 0, 0]);
        (0, vitest_1.expect)(items((0, index_js_1.notEqual)(a, b))).toEqual([1, 0, 1, 1]);
        (0, vitest_1.expect)(items((0, index_js_1.greaterEqual)(a, b))).toEqual([0, 1, 1, 1]);
        // Linear algebra
        const d = (0, index_js_1.dot)(a, b);
        (0, vitest_1.expect)(d.item([])).toBe(6); // 0+1+2+3
        // Creation
        (0, vitest_1.expect)((0, index_js_1.empty)([2]).shape).toEqual([2]);
        (0, vitest_1.expect)(items((0, index_js_1.linspace)(0, 1, 3))).toEqual([0, 0.5, 1]);
        (0, vitest_1.expect)(items((0, index_js_1.fromFloat64Array)(new Float64Array([1, 2]), [2]))).toEqual([1, 2]);
        (0, vitest_1.expect)(items((0, index_js_1.fromInt32Array)(new Int32Array([10, 20]), [2]))).toEqual([10, 20]);
    });
});
// =========================================================================
// Phase 6 Audit v7 — cross-tier return type contracts
// =========================================================================
(0, vitest_1.describe)('Phase 6 — Return type contracts (cross-tier safety)', () => {
    (0, vitest_1.it)('shape elements are plain numbers', () => {
        const a = (0, index_js_1.zeros)([3, 4, 5]);
        for (const dim of a.shape) {
            (0, vitest_1.expect)(typeof dim).toBe('number');
        }
    });
    (0, vitest_1.it)('strides elements are plain numbers', () => {
        const a = (0, index_js_1.arange)(24).reshape([2, 3, 4]);
        for (const s of a.strides) {
            (0, vitest_1.expect)(typeof s).toBe('number');
        }
    });
    (0, vitest_1.it)('tolistFlat elements are plain numbers', () => {
        const a = (0, index_js_1.array)([1.5, 2.5, 3.5], [3]);
        const flat = a.tolistFlat();
        (0, vitest_1.expect)(flat.length).toBe(3);
        for (const v of flat) {
            (0, vitest_1.expect)(typeof v).toBe('number');
        }
    });
    (0, vitest_1.it)('toF64Array elements are plain numbers', () => {
        const a = (0, index_js_1.array)([10, 20, 30], [3], 'int32');
        const arr = a.toF64Array();
        (0, vitest_1.expect)(arr.length).toBe(3);
        for (const v of arr) {
            (0, vitest_1.expect)(typeof v).toBe('number');
        }
    });
    (0, vitest_1.it)('size returns a plain number', () => {
        const a = (0, index_js_1.zeros)([10, 20]);
        (0, vitest_1.expect)(typeof a.size).toBe('number');
        (0, vitest_1.expect)(a.size).toBe(200);
    });
    (0, vitest_1.it)('nbytes returns a plain number', () => {
        const a = (0, index_js_1.zeros)([10], 'float64');
        (0, vitest_1.expect)(typeof a.nbytes).toBe('number');
        (0, vitest_1.expect)(a.nbytes).toBe(80);
    });
    (0, vitest_1.it)('item returns a plain number', () => {
        const a = (0, index_js_1.array)([42], []);
        const v = a.item([]);
        (0, vitest_1.expect)(typeof v).toBe('number');
        (0, vitest_1.expect)(v).toBe(42);
    });
    (0, vitest_1.it)('sumAll returns a plain number', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const v = a.sumAll();
        (0, vitest_1.expect)(typeof v).toBe('number');
        (0, vitest_1.expect)(v).toBe(6);
    });
    (0, vitest_1.it)('fromFloat64Array accepts TypedArray input', () => {
        const typed = new Float64Array([1, 2, 3, 4]);
        const a = (0, index_js_1.fromFloat64Array)(typed, [2, 2]);
        (0, vitest_1.expect)(a.shape).toEqual([2, 2]);
        (0, vitest_1.expect)(items(a)).toEqual([1, 2, 3, 4]);
    });
    (0, vitest_1.it)('fromInt32Array accepts TypedArray input', () => {
        const typed = new Int32Array([10, 20, 30]);
        const a = (0, index_js_1.fromInt32Array)(typed, [3]);
        (0, vitest_1.expect)(a.shape).toEqual([3]);
        (0, vitest_1.expect)(a.dtype).toBe('int32');
        (0, vitest_1.expect)(items(a)).toEqual([10, 20, 30]);
    });
});
//# sourceMappingURL=api.test.js.map