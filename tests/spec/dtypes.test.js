"use strict";
/**
 * DType system tests.
 *
 * Tests the JS-side dtype utilities and promotion helpers.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const dtypes_js_1 = require("../../js/dtypes.js");
(0, vitest_1.describe)('DType utilities', () => {
    (0, vitest_1.it)('should have all expected dtypes', () => {
        const expected = [
            'bool', 'int8', 'int16', 'int32', 'int64',
            'uint8', 'uint16', 'uint32', 'uint64',
            'float16', 'float32', 'float64',
            'complex64', 'complex128',
        ];
        for (const dt of expected) {
            (0, vitest_1.expect)((0, dtypes_js_1.isDType)(dt)).toBe(true);
            (0, vitest_1.expect)(dtypes_js_1.dtypes[dt]).toBeDefined();
        }
    });
    (0, vitest_1.it)('should reject invalid dtype strings', () => {
        (0, vitest_1.expect)((0, dtypes_js_1.isDType)('float128')).toBe(false);
        (0, vitest_1.expect)((0, dtypes_js_1.isDType)('string')).toBe(false);
        (0, vitest_1.expect)((0, dtypes_js_1.isDType)('')).toBe(false);
    });
    (0, vitest_1.it)('should have correct itemsizes', () => {
        (0, vitest_1.expect)(dtypes_js_1.dtypes.bool.itemsize).toBe(1);
        (0, vitest_1.expect)(dtypes_js_1.dtypes.float32.itemsize).toBe(4);
        (0, vitest_1.expect)(dtypes_js_1.dtypes.float64.itemsize).toBe(8);
        (0, vitest_1.expect)(dtypes_js_1.dtypes.complex128.itemsize).toBe(16);
        (0, vitest_1.expect)(dtypes_js_1.dtypes.int64.itemsize).toBe(8);
    });
});
(0, vitest_1.describe)('isIntegerLike', () => {
    (0, vitest_1.it)('should return true for integer values', () => {
        (0, vitest_1.expect)((0, dtypes_js_1.isIntegerLike)(0)).toBe(true);
        (0, vitest_1.expect)((0, dtypes_js_1.isIntegerLike)(1)).toBe(true);
        (0, vitest_1.expect)((0, dtypes_js_1.isIntegerLike)(-5)).toBe(true);
        (0, vitest_1.expect)((0, dtypes_js_1.isIntegerLike)(1e10)).toBe(true);
    });
    (0, vitest_1.it)('should return false for non-integer values', () => {
        (0, vitest_1.expect)((0, dtypes_js_1.isIntegerLike)(1.5)).toBe(false);
        (0, vitest_1.expect)((0, dtypes_js_1.isIntegerLike)(0.1)).toBe(false);
        (0, vitest_1.expect)((0, dtypes_js_1.isIntegerLike)(NaN)).toBe(false);
        (0, vitest_1.expect)((0, dtypes_js_1.isIntegerLike)(Infinity)).toBe(false);
        (0, vitest_1.expect)((0, dtypes_js_1.isIntegerLike)(-Infinity)).toBe(false);
    });
    (0, vitest_1.it)('should handle edge cases', () => {
        (0, vitest_1.expect)((0, dtypes_js_1.isIntegerLike)(-0)).toBe(true);
        (0, vitest_1.expect)((0, dtypes_js_1.isIntegerLike)(Number.MAX_SAFE_INTEGER)).toBe(true);
        (0, vitest_1.expect)((0, dtypes_js_1.isIntegerLike)(Number.MIN_SAFE_INTEGER)).toBe(true);
    });
});
(0, vitest_1.describe)('DType metadata completeness', () => {
    (0, vitest_1.it)('all dtypes should have distinct char codes', () => {
        const chars = new Set();
        for (const [, info] of Object.entries(dtypes_js_1.dtypes)) {
            (0, vitest_1.expect)(chars.has(info.char)).toBe(false);
            chars.add(info.char);
        }
    });
    (0, vitest_1.it)('all dtypes should have a valid kind', () => {
        const validKinds = ['bool', 'int', 'uint', 'float', 'complex'];
        for (const [, info] of Object.entries(dtypes_js_1.dtypes)) {
            (0, vitest_1.expect)(validKinds).toContain(info.kind);
        }
    });
    (0, vitest_1.it)('integer dtypes should have kind int or uint', () => {
        const intDtypes = ['int8', 'int16', 'int32', 'int64'];
        const uintDtypes = ['uint8', 'uint16', 'uint32', 'uint64'];
        for (const dt of intDtypes) {
            (0, vitest_1.expect)(dtypes_js_1.dtypes[dt].kind).toBe('int');
        }
        for (const dt of uintDtypes) {
            (0, vitest_1.expect)(dtypes_js_1.dtypes[dt].kind).toBe('uint');
        }
    });
    (0, vitest_1.it)('float dtypes should have kind float', () => {
        const floatDtypes = ['float16', 'float32', 'float64'];
        for (const dt of floatDtypes) {
            (0, vitest_1.expect)(dtypes_js_1.dtypes[dt].kind).toBe('float');
        }
    });
    (0, vitest_1.it)('complex dtypes should have kind complex', () => {
        (0, vitest_1.expect)(dtypes_js_1.dtypes.complex64.kind).toBe('complex');
        (0, vitest_1.expect)(dtypes_js_1.dtypes.complex128.kind).toBe('complex');
    });
    (0, vitest_1.it)('itemsizes should be consistent with dtype names', () => {
        (0, vitest_1.expect)(dtypes_js_1.dtypes.int8.itemsize).toBe(1);
        (0, vitest_1.expect)(dtypes_js_1.dtypes.int16.itemsize).toBe(2);
        (0, vitest_1.expect)(dtypes_js_1.dtypes.int32.itemsize).toBe(4);
        (0, vitest_1.expect)(dtypes_js_1.dtypes.int64.itemsize).toBe(8);
        (0, vitest_1.expect)(dtypes_js_1.dtypes.uint8.itemsize).toBe(1);
        (0, vitest_1.expect)(dtypes_js_1.dtypes.uint16.itemsize).toBe(2);
        (0, vitest_1.expect)(dtypes_js_1.dtypes.uint32.itemsize).toBe(4);
        (0, vitest_1.expect)(dtypes_js_1.dtypes.uint64.itemsize).toBe(8);
        (0, vitest_1.expect)(dtypes_js_1.dtypes.float16.itemsize).toBe(2);
        (0, vitest_1.expect)(dtypes_js_1.dtypes.float32.itemsize).toBe(4);
        (0, vitest_1.expect)(dtypes_js_1.dtypes.complex64.itemsize).toBe(8);
    });
    (0, vitest_1.it)('should have exactly 14 dtypes', () => {
        (0, vitest_1.expect)(Object.keys(dtypes_js_1.dtypes)).toHaveLength(14);
    });
});
//# sourceMappingURL=dtypes.test.js.map