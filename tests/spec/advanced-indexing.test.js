"use strict";
/**
 * Phase 3 — Advanced indexing tests.
 *
 * Tests for: getItem (multi-dim basic indexing with string + spec objects),
 * booleanMask, take (fancy indexing), setItemScalar, setSliceScalar,
 * setSliceArray, setBooleanMaskScalar, ellipsis, newaxis.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const index_js_1 = require("../../js/index.js");
/** Helper: read all elements as flat f64 array */
function items(a) {
    return a.toF64Array();
}
// ---------------------------------------------------------------------------
// getItem — string-based multi-dimensional indexing
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('getItem (string-based multi-dim indexing)', () => {
    (0, vitest_1.it)('should slice both axes of a 2D array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
        const r = a.getItem('0:2, 1:3');
        (0, vitest_1.expect)(r.shape).toEqual([2, 2]);
        (0, vitest_1.expect)(items(r)).toEqual([2, 3, 5, 6]);
    });
    (0, vitest_1.it)('should index with integer to reduce dimension', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = a.getItem('0');
        (0, vitest_1.expect)(r.shape).toEqual([3]);
        (0, vitest_1.expect)(items(r)).toEqual([1, 2, 3]);
    });
    (0, vitest_1.it)('should index two integers to get scalar', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = a.getItem('1, 2');
        (0, vitest_1.expect)(r.ndim).toBe(0);
        (0, vitest_1.expect)(r.item([])).toBe(6);
    });
    (0, vitest_1.it)('should support negative indices', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = a.getItem('-1, -1');
        (0, vitest_1.expect)(r.ndim).toBe(0);
        (0, vitest_1.expect)(r.item([])).toBe(6);
    });
    (0, vitest_1.it)('should mix slice and integer index', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = a.getItem('0, 1:3');
        (0, vitest_1.expect)(r.shape).toEqual([2]);
        (0, vitest_1.expect)(items(r)).toEqual([2, 3]);
    });
    (0, vitest_1.it)('should support step slicing', () => {
        const a = (0, index_js_1.arange)(0, 10, 1);
        const r = a.getItem('::2');
        (0, vitest_1.expect)(r.shape).toEqual([5]);
        (0, vitest_1.expect)(items(r)).toEqual([0, 2, 4, 6, 8]);
    });
    (0, vitest_1.it)('should support negative step', () => {
        const a = (0, index_js_1.arange)(0, 5, 1);
        const r = a.getItem('::-1');
        (0, vitest_1.expect)(r.shape).toEqual([5]);
        (0, vitest_1.expect)(items(r)).toEqual([4, 3, 2, 1, 0]);
    });
    (0, vitest_1.it)('should return empty for out-of-range negative-step start', () => {
        // NumPy: np.arange(5)[-10::-1] -> []
        const a = (0, index_js_1.arange)(0, 5, 1);
        const r = a.getItem('-10::-1');
        (0, vitest_1.expect)(r.shape).toEqual([0]);
        (0, vitest_1.expect)(items(r)).toEqual([]);
    });
    (0, vitest_1.it)('should return a view (shares buffer)', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
        const r = a.getItem('0:1');
        (0, vitest_1.expect)(r.isView).toBe(true);
        (0, vitest_1.expect)(r.sharesMemory(a)).toBe(true);
    });
    (0, vitest_1.it)('should handle 3D mixed indexing', () => {
        const data = Array.from({ length: 24 }, (_, i) => i);
        const a = (0, index_js_1.array)(data, [2, 3, 4]);
        const r = a.getItem('1, :, 0:2');
        (0, vitest_1.expect)(r.shape).toEqual([3, 2]);
        (0, vitest_1.expect)(items(r)).toEqual([12, 13, 16, 17, 20, 21]);
    });
    (0, vitest_1.it)('should throw on too many indices', () => {
        const a = (0, index_js_1.zeros)([3]);
        (0, vitest_1.expect)(() => a.getItem('0, 0')).toThrow();
    });
});
// ---------------------------------------------------------------------------
// getItem — ellipsis
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('getItem — ellipsis', () => {
    (0, vitest_1.it)('should expand ellipsis in 2D', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = a.getItem('..., 0');
        (0, vitest_1.expect)(r.shape).toEqual([2]);
        (0, vitest_1.expect)(items(r)).toEqual([1, 4]);
    });
    (0, vitest_1.it)('should expand ellipsis in 3D', () => {
        const data = Array.from({ length: 12 }, (_, i) => i + 1);
        const a = (0, index_js_1.array)(data, [2, 2, 3]);
        const r = a.getItem('..., 0');
        (0, vitest_1.expect)(r.shape).toEqual([2, 2]);
        (0, vitest_1.expect)(items(r)).toEqual([1, 4, 7, 10]);
    });
    (0, vitest_1.it)('should handle ellipsis-only as full view', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
        const r = a.getItem('...');
        (0, vitest_1.expect)(r.shape).toEqual([2, 2]);
        (0, vitest_1.expect)(r.isView).toBe(true);
    });
    (0, vitest_1.it)('should error on double ellipsis via specs', () => {
        const a = (0, index_js_1.zeros)([3, 4]);
        const specs = [
            { type: 'ellipsis' },
            { type: 'ellipsis' },
        ];
        (0, vitest_1.expect)(() => a.getItemSpecs(specs)).toThrow();
    });
});
// ---------------------------------------------------------------------------
// getItem — newaxis
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('getItem — newaxis', () => {
    (0, vitest_1.it)('should insert leading dimension via specs', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const specs = [{ type: 'newaxis' }];
        const r = a.getItemSpecs(specs);
        (0, vitest_1.expect)(r.shape).toEqual([1, 3]);
        (0, vitest_1.expect)(items(r)).toEqual([1, 2, 3]);
    });
    (0, vitest_1.it)('should insert trailing dimension via specs', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const specs = [
            { type: 'slice' },
            { type: 'newaxis' },
        ];
        const r = a.getItemSpecs(specs);
        (0, vitest_1.expect)(r.shape).toEqual([3, 1]);
        (0, vitest_1.expect)(items(r)).toEqual([1, 2, 3]);
    });
    (0, vitest_1.it)('should support multiple newaxis via specs', () => {
        const a = (0, index_js_1.array)([1, 2], [2]);
        const specs = [
            { type: 'newaxis' },
            { type: 'ellipsis' },
            { type: 'newaxis' },
        ];
        const r = a.getItemSpecs(specs);
        (0, vitest_1.expect)(r.shape).toEqual([1, 2, 1]);
    });
    (0, vitest_1.it)('should parse newaxis from string', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const r = a.getItem('newaxis, :');
        (0, vitest_1.expect)(r.shape).toEqual([1, 3]);
    });
});
// ---------------------------------------------------------------------------
// getItemSpecs — structured spec objects
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('getItemSpecs (structured specs)', () => {
    (0, vitest_1.it)('should handle index spec', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const specs = [{ type: 'index', value: 1 }];
        const r = a.getItemSpecs(specs);
        (0, vitest_1.expect)(r.shape).toEqual([3]);
        (0, vitest_1.expect)(items(r)).toEqual([4, 5, 6]);
    });
    (0, vitest_1.it)('should handle slice spec', () => {
        const a = (0, index_js_1.arange)(0, 10, 1);
        const specs = [{ type: 'slice', start: 2, stop: 5 }];
        const r = a.getItemSpecs(specs);
        (0, vitest_1.expect)(r.shape).toEqual([3]);
        (0, vitest_1.expect)(items(r)).toEqual([2, 3, 4]);
    });
    (0, vitest_1.it)('should handle mixed specs', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const specs = [
            { type: 'index', value: 0 },
            { type: 'slice', start: 1, stop: 3 },
        ];
        const r = a.getItemSpecs(specs);
        (0, vitest_1.expect)(r.shape).toEqual([2]);
        (0, vitest_1.expect)(items(r)).toEqual([2, 3]);
    });
    (0, vitest_1.it)('should reject non-integer index values', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
        const specs = [{ type: 'index', value: 1.5 }];
        (0, vitest_1.expect)(() => a.getItemSpecs(specs)).toThrow();
    });
    (0, vitest_1.it)('should reject non-integer slice components', () => {
        const a = (0, index_js_1.arange)(0, 10, 1);
        const specs = [{ type: 'slice', start: 0.5, stop: 5 }];
        (0, vitest_1.expect)(() => a.getItemSpecs(specs)).toThrow();
    });
});
// ---------------------------------------------------------------------------
// toSpecObjects helper
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('toSpecObjects', () => {
    (0, vitest_1.it)('should convert number to index spec', () => {
        const specs = (0, index_js_1.toSpecObjects)([0]);
        (0, vitest_1.expect)(specs).toEqual([{ type: 'index', value: 0 }]);
    });
    (0, vitest_1.it)('should convert ellipsis symbol', () => {
        const specs = (0, index_js_1.toSpecObjects)([index_js_1.ellipsis]);
        (0, vitest_1.expect)(specs).toEqual([{ type: 'ellipsis' }]);
    });
    (0, vitest_1.it)('should convert newaxis symbol', () => {
        const specs = (0, index_js_1.toSpecObjects)([index_js_1.newaxis]);
        (0, vitest_1.expect)(specs).toEqual([{ type: 'newaxis' }]);
    });
    (0, vitest_1.it)('should convert slice object', () => {
        const specs = (0, index_js_1.toSpecObjects)([{ start: 1, stop: 3, step: 2 }]);
        (0, vitest_1.expect)(specs).toEqual([{ type: 'slice', start: 1, stop: 3, step: 2 }]);
    });
    (0, vitest_1.it)('should convert mixed keys', () => {
        const specs = (0, index_js_1.toSpecObjects)([index_js_1.ellipsis, 0, { start: 1, stop: 3 }]);
        (0, vitest_1.expect)(specs.length).toBe(3);
        (0, vitest_1.expect)(specs[0].type).toBe('ellipsis');
        (0, vitest_1.expect)(specs[1]).toEqual({ type: 'index', value: 0 });
        (0, vitest_1.expect)(specs[2].type).toBe('slice');
    });
    (0, vitest_1.it)('should throw on boolean[]', () => {
        (0, vitest_1.expect)(() => (0, index_js_1.toSpecObjects)([[true, false]])).toThrow();
    });
});
// ---------------------------------------------------------------------------
// parseIndexString — newaxis support
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('parseIndexString — newaxis', () => {
    (0, vitest_1.it)('should parse newaxis', () => {
        const keys = (0, index_js_1.parseIndexString)('newaxis, :');
        (0, vitest_1.expect)(keys[0]).toBe(index_js_1.newaxis);
    });
    (0, vitest_1.it)('should parse None as newaxis', () => {
        const keys = (0, index_js_1.parseIndexString)('None, :');
        (0, vitest_1.expect)(keys[0]).toBe(index_js_1.newaxis);
    });
});
// ---------------------------------------------------------------------------
// booleanMask
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('booleanMask', () => {
    (0, vitest_1.it)('should select elements where mask is true (1D)', () => {
        const a = (0, index_js_1.array)([10, 20, 30, 40, 50], [5]);
        const mask = (0, index_js_1.array)([1, 0, 1, 0, 1], [5], 'bool');
        const r = a.booleanMask(mask);
        (0, vitest_1.expect)(r.shape).toEqual([3]);
        (0, vitest_1.expect)(items(r)).toEqual([10, 30, 50]);
    });
    (0, vitest_1.it)('should work on 2D arrays (flattened selection)', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
        const mask = (0, index_js_1.array)([1, 0, 0, 1], [2, 2], 'bool');
        const r = a.booleanMask(mask);
        (0, vitest_1.expect)(r.shape).toEqual([2]);
        (0, vitest_1.expect)(items(r)).toEqual([1, 4]);
    });
    (0, vitest_1.it)('should return empty array when all false', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const mask = (0, index_js_1.array)([0, 0, 0], [3], 'bool');
        const r = a.booleanMask(mask);
        (0, vitest_1.expect)(r.shape).toEqual([0]);
        (0, vitest_1.expect)(r.size).toBe(0);
    });
    (0, vitest_1.it)('should return copy of all elements when all true', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const mask = (0, index_js_1.array)([1, 1, 1], [3], 'bool');
        const r = a.booleanMask(mask);
        (0, vitest_1.expect)(r.shape).toEqual([3]);
        (0, vitest_1.expect)(items(r)).toEqual([1, 2, 3]);
        (0, vitest_1.expect)(r.sharesMemory(a)).toBe(false);
    });
    (0, vitest_1.it)('should preserve source dtype', () => {
        const a = (0, index_js_1.array)([10, 20, 30], [3], 'int32');
        const mask = (0, index_js_1.array)([0, 1, 1], [3], 'bool');
        const r = a.booleanMask(mask);
        (0, vitest_1.expect)(r.dtype).toBe('int32');
        (0, vitest_1.expect)(items(r)).toEqual([20, 30]);
    });
    (0, vitest_1.it)('should throw on non-bool mask', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const mask = (0, index_js_1.array)([1, 0, 1], [3], 'int32');
        (0, vitest_1.expect)(() => a.booleanMask(mask)).toThrow();
    });
    (0, vitest_1.it)('should throw on shape mismatch', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const mask = (0, index_js_1.array)([1, 0], [2], 'bool');
        (0, vitest_1.expect)(() => a.booleanMask(mask)).toThrow();
    });
    (0, vitest_1.it)('should handle 0-d true', () => {
        const a = (0, index_js_1.fromFloat64Array)(new Float64Array([42]), []);
        const mask = (0, index_js_1.array)([1], [], 'bool');
        const r = a.booleanMask(mask);
        (0, vitest_1.expect)(r.shape).toEqual([1]);
        (0, vitest_1.expect)(items(r)).toEqual([42]);
    });
    (0, vitest_1.it)('should handle 0-d false', () => {
        const a = (0, index_js_1.fromFloat64Array)(new Float64Array([42]), []);
        const mask = (0, index_js_1.array)([0], [], 'bool');
        const r = a.booleanMask(mask);
        (0, vitest_1.expect)(r.shape).toEqual([0]);
    });
});
// ---------------------------------------------------------------------------
// take (fancy indexing)
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('take (fancy indexing)', () => {
    (0, vitest_1.it)('should take elements from 1D array', () => {
        const a = (0, index_js_1.array)([10, 20, 30, 40, 50], [5]);
        const r = a.take([0, 2, 4], 0);
        (0, vitest_1.expect)(r.shape).toEqual([3]);
        (0, vitest_1.expect)(items(r)).toEqual([10, 30, 50]);
    });
    (0, vitest_1.it)('should take rows from 2D array (axis 0)', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
        const r = a.take([2, 0], 0);
        (0, vitest_1.expect)(r.shape).toEqual([2, 3]);
        (0, vitest_1.expect)(items(r)).toEqual([7, 8, 9, 1, 2, 3]);
    });
    (0, vitest_1.it)('should take columns from 2D array (axis 1)', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = a.take([2, 0], 1);
        (0, vitest_1.expect)(r.shape).toEqual([2, 2]);
        (0, vitest_1.expect)(items(r)).toEqual([3, 1, 6, 4]);
    });
    (0, vitest_1.it)('should support negative axis', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = a.take([2, 0], -1);
        (0, vitest_1.expect)(r.shape).toEqual([2, 2]);
        (0, vitest_1.expect)(items(r)).toEqual([3, 1, 6, 4]);
    });
    (0, vitest_1.it)('should support negative indices', () => {
        const a = (0, index_js_1.array)([10, 20, 30], [3]);
        const r = a.take([-1, -3], 0);
        (0, vitest_1.expect)(items(r)).toEqual([30, 10]);
    });
    (0, vitest_1.it)('should support duplicate indices', () => {
        const a = (0, index_js_1.array)([10, 20, 30], [3]);
        const r = a.take([1, 1, 1], 0);
        (0, vitest_1.expect)(items(r)).toEqual([20, 20, 20]);
    });
    (0, vitest_1.it)('should return a copy', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const r = a.take([0, 1], 0);
        (0, vitest_1.expect)(r.sharesMemory(a)).toBe(false);
    });
    (0, vitest_1.it)('should throw on out-of-bounds index', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        (0, vitest_1.expect)(() => a.take([3], 0)).toThrow();
        (0, vitest_1.expect)(() => a.take([-4], 0)).toThrow();
    });
    (0, vitest_1.it)('should throw on invalid axis', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        (0, vitest_1.expect)(() => a.take([0], 1)).toThrow();
    });
    (0, vitest_1.it)('should reject non-integer indices and axis', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        (0, vitest_1.expect)(() => a.take([0.5], 0)).toThrow();
        (0, vitest_1.expect)(() => a.take([0], 0.5)).toThrow();
    });
    (0, vitest_1.it)('should handle empty indices', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const r = a.take([], 0);
        (0, vitest_1.expect)(r.shape).toEqual([0]);
        (0, vitest_1.expect)(r.size).toBe(0);
    });
});
// ---------------------------------------------------------------------------
// setItemScalar
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('setItemScalar', () => {
    (0, vitest_1.it)('should set a single element in 2D array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
        a.setItemScalar([0, 1], 99);
        (0, vitest_1.expect)(a.item([0, 1])).toBe(99);
        (0, vitest_1.expect)(a.item([0, 0])).toBe(1); // unchanged
    });
    (0, vitest_1.it)('should set element in 1D array', () => {
        const a = (0, index_js_1.array)([10, 20, 30], [3]);
        a.setItemScalar([1], 99);
        (0, vitest_1.expect)(items(a)).toEqual([10, 99, 30]);
    });
    (0, vitest_1.it)('should support negative indices', () => {
        const a = (0, index_js_1.array)([10, 20, 30], [3]);
        a.setItemScalar([-1], 77);
        (0, vitest_1.expect)(items(a)).toEqual([10, 20, 77]);
    });
    (0, vitest_1.it)('should reject non-integer indices', () => {
        const a = (0, index_js_1.array)([10, 20, 30], [3]);
        (0, vitest_1.expect)(() => a.setItemScalar([1.2], 5)).toThrow();
    });
});
// ---------------------------------------------------------------------------
// setSliceScalar
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('setSliceScalar', () => {
    (0, vitest_1.it)('should fill a row with scalar', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        a.setSliceScalar('0', 99);
        (0, vitest_1.expect)(items(a)).toEqual([99, 99, 99, 4, 5, 6]);
    });
    (0, vitest_1.it)('should fill a column with scalar', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        a.setSliceScalar(':, 1', 0);
        (0, vitest_1.expect)(items(a)).toEqual([1, 0, 3, 4, 0, 6]);
    });
    (0, vitest_1.it)('should fill a subarray with scalar', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
        a.setSliceScalar('0:2, 0:2', 0);
        (0, vitest_1.expect)(items(a)).toEqual([0, 0, 3, 0, 0, 6, 7, 8, 9]);
    });
    (0, vitest_1.it)('should fill with step slice', () => {
        const a = (0, index_js_1.arange)(0, 10, 1);
        a.setSliceScalar('::2', -1);
        (0, vitest_1.expect)(items(a)).toEqual([-1, 1, -1, 3, -1, 5, -1, 7, -1, 9]);
    });
});
// ---------------------------------------------------------------------------
// setSliceArray
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('setSliceArray', () => {
    (0, vitest_1.it)('should assign array to a row', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const val = (0, index_js_1.array)([10, 20, 30], [3]);
        a.setSliceArray('1', val);
        (0, vitest_1.expect)(items(a)).toEqual([1, 2, 3, 10, 20, 30]);
    });
    (0, vitest_1.it)('should assign broadcasted scalar array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const val = (0, index_js_1.fromFloat64Array)(new Float64Array([0]), []);
        a.setSliceArray('0', val);
        (0, vitest_1.expect)(items(a)).toEqual([0, 0, 0, 4, 5, 6]);
    });
    (0, vitest_1.it)('should handle overlapping self-assignment like NumPy', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [4]);
        const src = a.getItem('0:3');
        a.setSliceArray('1:4', src);
        (0, vitest_1.expect)(items(a)).toEqual([1, 1, 2, 3]);
    });
});
// ---------------------------------------------------------------------------
// setBooleanMaskScalar
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('setBooleanMaskScalar', () => {
    (0, vitest_1.it)('should set masked elements to scalar', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5], [5]);
        const mask = (0, index_js_1.array)([1, 0, 1, 0, 1], [5], 'bool');
        a.setBooleanMaskScalar(mask, 0);
        (0, vitest_1.expect)(items(a)).toEqual([0, 2, 0, 4, 0]);
    });
    (0, vitest_1.it)('should work on 2D arrays', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
        const mask = (0, index_js_1.array)([1, 0, 0, 1], [2, 2], 'bool');
        a.setBooleanMaskScalar(mask, -1);
        (0, vitest_1.expect)(items(a)).toEqual([-1, 2, 3, -1]);
    });
    (0, vitest_1.it)('should throw on non-bool mask', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const mask = (0, index_js_1.array)([1, 0, 1], [3], 'int32');
        (0, vitest_1.expect)(() => a.setBooleanMaskScalar(mask, 0)).toThrow();
    });
});
// ---------------------------------------------------------------------------
// s template tag — integration with toSpecObjects
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('s template tag integration', () => {
    (0, vitest_1.it)('should parse and use with toSpecObjects', () => {
        const keys = (0, index_js_1.s) `1:3, ::2`;
        const specs = (0, index_js_1.toSpecObjects)(keys);
        (0, vitest_1.expect)(specs.length).toBe(2);
        (0, vitest_1.expect)(specs[0].type).toBe('slice');
        (0, vitest_1.expect)(specs[1].type).toBe('slice');
    });
});
// ---------------------------------------------------------------------------
// Phase 3 audit — additional edge case tests
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('getItem — 0-d edge cases', () => {
    (0, vitest_1.it)('should return 0-d view with ellipsis on 0-d', () => {
        const a = (0, index_js_1.fromFloat64Array)(new Float64Array([42]), []);
        const r = a.getItem('...');
        (0, vitest_1.expect)(r.ndim).toBe(0);
        (0, vitest_1.expect)(r.item([])).toBe(42);
        (0, vitest_1.expect)(r.isView).toBe(true);
    });
    (0, vitest_1.it)('should insert newaxis on 0-d via string', () => {
        const a = (0, index_js_1.fromFloat64Array)(new Float64Array([5]), []);
        const r = a.getItem('newaxis');
        (0, vitest_1.expect)(r.shape).toEqual([1]);
        (0, vitest_1.expect)(r.item([0])).toBe(5);
    });
    (0, vitest_1.it)('should insert multiple newaxis on 0-d via specs', () => {
        const a = (0, index_js_1.fromFloat64Array)(new Float64Array([7]), []);
        const specs = [
            { type: 'newaxis' },
            { type: 'ellipsis' },
            { type: 'newaxis' },
        ];
        const r = a.getItemSpecs(specs);
        (0, vitest_1.expect)(r.shape).toEqual([1, 1]);
        (0, vitest_1.expect)(r.item([0, 0])).toBe(7);
    });
});
(0, vitest_1.describe)('booleanMask — non-contiguous and empty', () => {
    (0, vitest_1.it)('should work on transposed (non-contiguous) array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4], [2, 2]);
        const t = a.T; // [[1,3],[2,4]]
        const mask = (0, index_js_1.array)([1, 0, 0, 1], [2, 2], 'bool');
        const r = t.booleanMask(mask);
        (0, vitest_1.expect)(r.shape).toEqual([2]);
        (0, vitest_1.expect)(items(r)).toEqual([1, 4]);
    });
    (0, vitest_1.it)('should handle empty (size-0) array', () => {
        const a = (0, index_js_1.zeros)([0]);
        const mask = (0, index_js_1.array)([], [0], 'bool');
        const r = a.booleanMask(mask);
        (0, vitest_1.expect)(r.shape).toEqual([0]);
        (0, vitest_1.expect)(r.size).toBe(0);
    });
});
(0, vitest_1.describe)('take — non-contiguous and 2D empty', () => {
    (0, vitest_1.it)('should work on transposed array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const t = a.T; // shape [3, 2]: [[1,4],[2,5],[3,6]]
        const r = t.take([2, 0], 0);
        (0, vitest_1.expect)(r.shape).toEqual([2, 2]);
        (0, vitest_1.expect)(items(r)).toEqual([3, 6, 1, 4]);
    });
    (0, vitest_1.it)('should return shape [0, cols] for empty take axis 0 on 2D', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = a.take([], 0);
        (0, vitest_1.expect)(r.shape).toEqual([0, 3]);
        (0, vitest_1.expect)(r.size).toBe(0);
    });
    (0, vitest_1.it)('should return shape [rows, 0] for empty take axis 1 on 2D', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = a.take([], 1);
        (0, vitest_1.expect)(r.shape).toEqual([2, 0]);
        (0, vitest_1.expect)(r.size).toBe(0);
    });
});
(0, vitest_1.describe)('setItemScalar — 0-d', () => {
    (0, vitest_1.it)('should set value on 0-d array', () => {
        const a = (0, index_js_1.fromFloat64Array)(new Float64Array([10]), []);
        a.setItemScalar([], 99);
        (0, vitest_1.expect)(a.item([])).toBe(99);
    });
});
(0, vitest_1.describe)('setSliceScalar — empty slice no-op', () => {
    (0, vitest_1.it)('should not modify array for empty slice', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        a.setSliceScalar('2:0', 99);
        (0, vitest_1.expect)(items(a)).toEqual([1, 2, 3]);
    });
});
(0, vitest_1.describe)('setSliceArray — dtype cast and broadcast', () => {
    (0, vitest_1.it)('should assign broadcasted 0-d scalar array', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const scalar = (0, index_js_1.fromFloat64Array)(new Float64Array([0]), []);
        a.setSliceArray('0', scalar);
        (0, vitest_1.expect)(items(a)).toEqual([0, 0, 0, 4, 5, 6]);
    });
});
(0, vitest_1.describe)('getItem — step + newaxis combined', () => {
    (0, vitest_1.it)('should handle step slice with trailing newaxis', () => {
        const a = (0, index_js_1.arange)(0, 6, 1);
        const specs = [
            { type: 'slice', step: 2 },
            { type: 'newaxis' },
        ];
        const r = a.getItemSpecs(specs);
        (0, vitest_1.expect)(r.shape).toEqual([3, 1]);
        (0, vitest_1.expect)(r.item([0, 0])).toBe(0);
        (0, vitest_1.expect)(r.item([1, 0])).toBe(2);
        (0, vitest_1.expect)(r.item([2, 0])).toBe(4);
    });
});
// ---------------------------------------------------------------------------
// Phase 3 audit v2 — additional edge case tests
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('toSpecObjects — empty Slice bug fix', () => {
    (0, vitest_1.it)('should convert bare {} as full slice', () => {
        const specs = (0, index_js_1.toSpecObjects)([{}]);
        (0, vitest_1.expect)(specs).toEqual([{ type: 'slice' }]);
    });
    (0, vitest_1.it)('should use bare {} slice with getItemSpecs', () => {
        const a = (0, index_js_1.array)([1, 2, 3], [3]);
        const r = a.getItemSpecs((0, index_js_1.toSpecObjects)([{}]));
        (0, vitest_1.expect)(r.shape).toEqual([3]);
        (0, vitest_1.expect)(items(r)).toEqual([1, 2, 3]);
    });
});
(0, vitest_1.describe)('setBooleanMaskScalar — 0-d', () => {
    (0, vitest_1.it)('should set value on 0-d array when mask is true', () => {
        const a = (0, index_js_1.fromFloat64Array)(new Float64Array([10]), []);
        const mask = (0, index_js_1.array)([1], [], 'bool');
        a.setBooleanMaskScalar(mask, 99);
        (0, vitest_1.expect)(a.item([])).toBe(99);
    });
    (0, vitest_1.it)('should not modify 0-d array when mask is false', () => {
        const a = (0, index_js_1.fromFloat64Array)(new Float64Array([10]), []);
        const mask = (0, index_js_1.array)([0], [], 'bool');
        a.setBooleanMaskScalar(mask, 99);
        (0, vitest_1.expect)(a.item([])).toBe(10);
    });
});
(0, vitest_1.describe)('getItem — chained indexing on views with offset', () => {
    (0, vitest_1.it)('should chain getItem on a view with non-zero offset', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const row1 = a.getItem('1');
        (0, vitest_1.expect)(row1.shape).toEqual([3]);
        const sub = row1.getItem('0:2');
        (0, vitest_1.expect)(sub.shape).toEqual([2]);
        (0, vitest_1.expect)(items(sub)).toEqual([4, 5]);
    });
});
(0, vitest_1.describe)('getItem — 2D reverse both axes', () => {
    (0, vitest_1.it)('should reverse 2D array with ::-1, ::-1', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const r = a.getItem('::-1, ::-1');
        (0, vitest_1.expect)(r.shape).toEqual([2, 3]);
        (0, vitest_1.expect)(items(r)).toEqual([6, 5, 4, 3, 2, 1]);
    });
});
(0, vitest_1.describe)('setSliceScalar — step slice', () => {
    (0, vitest_1.it)('should fill with step slice on 2D', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
        a.setSliceScalar(':, ::2', 0);
        // Columns 0, 2 set to 0
        (0, vitest_1.expect)(items(a)).toEqual([0, 2, 0, 0, 5, 0, 0, 8, 0]);
    });
});
(0, vitest_1.describe)('setSliceArray — shape mismatch error', () => {
    (0, vitest_1.it)('should throw on incompatible source shape', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const val = (0, index_js_1.array)([10, 20, 30, 40], [4]);
        (0, vitest_1.expect)(() => a.setSliceArray('0', val)).toThrow();
    });
});
(0, vitest_1.describe)('take — dtype preservation', () => {
    (0, vitest_1.it)('should preserve int32 dtype', () => {
        const a = (0, index_js_1.array)([10, 20, 30], [3], 'int32');
        const r = a.take([2, 0], 0);
        (0, vitest_1.expect)(r.dtype).toBe('int32');
        (0, vitest_1.expect)(items(r)).toEqual([30, 10]);
    });
});
(0, vitest_1.describe)('booleanMask — dtype preservation', () => {
    (0, vitest_1.it)('should preserve uint8 dtype', () => {
        const a = (0, index_js_1.array)([10, 20, 30], [3], 'uint8');
        const mask = (0, index_js_1.array)([1, 0, 1], [3], 'bool');
        const r = a.booleanMask(mask);
        (0, vitest_1.expect)(r.dtype).toBe('uint8');
        (0, vitest_1.expect)(items(r)).toEqual([10, 30]);
    });
});
(0, vitest_1.describe)('getItem — 3D ellipsis in middle position', () => {
    (0, vitest_1.it)('should handle a[0, ..., 0] on 3D array', () => {
        const data = Array.from({ length: 24 }, (_, i) => i);
        const a = (0, index_js_1.array)(data, [2, 3, 4]);
        const specs = [
            { type: 'index', value: 0 },
            { type: 'ellipsis' },
            { type: 'index', value: 0 },
        ];
        const r = a.getItemSpecs(specs);
        (0, vitest_1.expect)(r.shape).toEqual([3]);
        (0, vitest_1.expect)(r.item([0])).toBe(0); // a[0,0,0]
        (0, vitest_1.expect)(r.item([1])).toBe(4); // a[0,1,0]
        (0, vitest_1.expect)(r.item([2])).toBe(8); // a[0,2,0]
    });
});
(0, vitest_1.describe)('setSliceArray — broadcast row to 2D', () => {
    (0, vitest_1.it)('should broadcast 1D row to fill all rows', () => {
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        const row = (0, index_js_1.array)([10, 20, 30], [3]);
        a.setSliceArray(':', row);
        (0, vitest_1.expect)(items(a)).toEqual([10, 20, 30, 10, 20, 30]);
    });
});
(0, vitest_1.describe)('setItemScalar — int32 truncation', () => {
    (0, vitest_1.it)('should truncate float value when setting on int32 array', () => {
        const a = (0, index_js_1.array)([0, 0, 0], [3], 'int32');
        a.setItemScalar([1], 42.7);
        (0, vitest_1.expect)(a.item([1])).toBe(42);
    });
});
//# sourceMappingURL=advanced-indexing.test.js.map