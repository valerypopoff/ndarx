"use strict";
/**
 * Indexing tests for ndarx.
 *
 * Tests the JS-side index parsing and slice resolution.
 * Native indexing tests will be added once Phase 3 is implemented.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const indexing_js_1 = require("../../js/indexing.js");
(0, vitest_1.describe)('Index string parsing', () => {
    (0, vitest_1.it)('should parse simple integer index', () => {
        const result = (0, indexing_js_1.parseIndexString)('2');
        (0, vitest_1.expect)(result).toEqual([2]);
    });
    (0, vitest_1.it)('should parse negative integer index', () => {
        const result = (0, indexing_js_1.parseIndexString)('-1');
        (0, vitest_1.expect)(result).toEqual([-1]);
    });
    (0, vitest_1.it)('should parse basic slice', () => {
        const result = (0, indexing_js_1.parseIndexString)('1:3');
        (0, vitest_1.expect)(result).toEqual([{ start: 1, stop: 3, step: undefined }]);
    });
    (0, vitest_1.it)('should parse slice with step', () => {
        const result = (0, indexing_js_1.parseIndexString)('::2');
        (0, vitest_1.expect)(result).toEqual([{ start: undefined, stop: undefined, step: 2 }]);
    });
    (0, vitest_1.it)('should parse reverse slice', () => {
        const result = (0, indexing_js_1.parseIndexString)('::-1');
        (0, vitest_1.expect)(result).toEqual([{ start: undefined, stop: undefined, step: -1 }]);
    });
    (0, vitest_1.it)('should parse full slice', () => {
        const result = (0, indexing_js_1.parseIndexString)(':');
        (0, vitest_1.expect)(result).toEqual([{ start: undefined, stop: undefined, step: undefined }]);
    });
    (0, vitest_1.it)('should parse multi-dim index', () => {
        const result = (0, indexing_js_1.parseIndexString)('1:3, :, ::2');
        (0, vitest_1.expect)(result).toHaveLength(3);
        (0, vitest_1.expect)(result[0]).toEqual({ start: 1, stop: 3, step: undefined });
        (0, vitest_1.expect)(result[1]).toEqual({ start: undefined, stop: undefined, step: undefined });
        (0, vitest_1.expect)(result[2]).toEqual({ start: undefined, stop: undefined, step: 2 });
    });
    (0, vitest_1.it)('should parse ellipsis', () => {
        const result = (0, indexing_js_1.parseIndexString)('...');
        (0, vitest_1.expect)(result).toEqual([indexing_js_1.ellipsis]);
    });
    (0, vitest_1.it)('should throw on invalid index', () => {
        (0, vitest_1.expect)(() => (0, indexing_js_1.parseIndexString)('abc')).toThrow();
    });
    (0, vitest_1.it)('should reject non-integer numeric index tokens', () => {
        (0, vitest_1.expect)(() => (0, indexing_js_1.parseIndexString)('1.5')).toThrow();
        (0, vitest_1.expect)(() => (0, indexing_js_1.parseIndexString)('Infinity')).toThrow();
    });
    (0, vitest_1.it)('should reject partially numeric tokens', () => {
        (0, vitest_1.expect)(() => (0, indexing_js_1.parseIndexString)('1abc')).toThrow();
    });
    (0, vitest_1.it)('should reject empty index components', () => {
        (0, vitest_1.expect)(() => (0, indexing_js_1.parseIndexString)('1,')).toThrow();
        (0, vitest_1.expect)(() => (0, indexing_js_1.parseIndexString)(',1')).toThrow();
    });
});
(0, vitest_1.describe)('Template literal slice tag', () => {
    (0, vitest_1.it)('should parse via template literal', () => {
        const result = (0, indexing_js_1.s) `1:3, ::2`;
        (0, vitest_1.expect)(result).toHaveLength(2);
    });
    (0, vitest_1.it)('should handle interpolated values', () => {
        const start = 1;
        const stop = 5;
        const result = (0, indexing_js_1.s) `${start}:${stop}`;
        (0, vitest_1.expect)(result).toEqual([{ start: 1, stop: 5, step: undefined }]);
    });
    (0, vitest_1.it)('should handle mixed interpolation and static parts', () => {
        const step = 2;
        const result = (0, indexing_js_1.s) `0:10:${step}`;
        (0, vitest_1.expect)(result).toEqual([{ start: 0, stop: 10, step: 2 }]);
    });
});
(0, vitest_1.describe)('Slice parsing edge cases', () => {
    (0, vitest_1.it)('should reject float slice components', () => {
        (0, vitest_1.expect)(() => (0, indexing_js_1.parseIndexString)('1.5:3')).toThrow('must be an integer');
        (0, vitest_1.expect)(() => (0, indexing_js_1.parseIndexString)('0:2.5')).toThrow('must be an integer');
        (0, vitest_1.expect)(() => (0, indexing_js_1.parseIndexString)('::0.5')).toThrow('must be an integer');
    });
    (0, vitest_1.it)('should reject NaN slice components', () => {
        (0, vitest_1.expect)(() => (0, indexing_js_1.parseIndexString)('NaN:3')).toThrow();
    });
    (0, vitest_1.it)('should reject Infinity slice components', () => {
        (0, vitest_1.expect)(() => (0, indexing_js_1.parseIndexString)('Infinity:3')).toThrow();
    });
    (0, vitest_1.it)('"1:3" and "1:3:" should both have step=undefined', () => {
        const a = (0, indexing_js_1.parseIndexString)('1:3');
        const b = (0, indexing_js_1.parseIndexString)('1:3:');
        (0, vitest_1.expect)(a).toEqual([{ start: 1, stop: 3, step: undefined }]);
        (0, vitest_1.expect)(b).toEqual([{ start: 1, stop: 3, step: undefined }]);
    });
    (0, vitest_1.it)('":" should produce full slice with all undefined', () => {
        const result = (0, indexing_js_1.parseIndexString)(':');
        (0, vitest_1.expect)(result).toEqual([{ start: undefined, stop: undefined, step: undefined }]);
    });
    (0, vitest_1.it)('"::" should produce full slice with step undefined', () => {
        const result = (0, indexing_js_1.parseIndexString)('::');
        (0, vitest_1.expect)(result).toEqual([{ start: undefined, stop: undefined, step: undefined }]);
    });
    (0, vitest_1.it)('negative start and stop', () => {
        const result = (0, indexing_js_1.parseIndexString)('-3:-1');
        (0, vitest_1.expect)(result).toEqual([{ start: -3, stop: -1, step: undefined }]);
    });
    (0, vitest_1.it)('negative step with explicit bounds', () => {
        const result = (0, indexing_js_1.parseIndexString)('4:1:-1');
        (0, vitest_1.expect)(result).toEqual([{ start: 4, stop: 1, step: -1 }]);
    });
    (0, vitest_1.it)('should reject step=0', () => {
        (0, vitest_1.expect)(() => (0, indexing_js_1.parseIndexString)('0:5:0')).toThrow('slice step cannot be zero');
        (0, vitest_1.expect)(() => (0, indexing_js_1.parseIndexString)('::0')).toThrow('slice step cannot be zero');
    });
    (0, vitest_1.it)('should reject too many colons', () => {
        (0, vitest_1.expect)(() => (0, indexing_js_1.parseIndexString)('1:2:3:4')).toThrow();
    });
});
(0, vitest_1.describe)('Multi-dim index parsing', () => {
    (0, vitest_1.it)('should parse ellipsis with slices', () => {
        const result = (0, indexing_js_1.parseIndexString)('..., 1:3');
        (0, vitest_1.expect)(result).toHaveLength(2);
        (0, vitest_1.expect)(result[0]).toBe(indexing_js_1.ellipsis);
        (0, vitest_1.expect)(result[1]).toEqual({ start: 1, stop: 3, step: undefined });
    });
    (0, vitest_1.it)('should parse multiple integer indices', () => {
        const result = (0, indexing_js_1.parseIndexString)('0, 1, 2');
        (0, vitest_1.expect)(result).toEqual([0, 1, 2]);
    });
    (0, vitest_1.it)('should parse mixed integers and slices', () => {
        const result = (0, indexing_js_1.parseIndexString)('0, :, 2');
        (0, vitest_1.expect)(result).toHaveLength(3);
        (0, vitest_1.expect)(result[0]).toBe(0);
        (0, vitest_1.expect)(result[1]).toEqual({ start: undefined, stop: undefined, step: undefined });
        (0, vitest_1.expect)(result[2]).toBe(2);
    });
});
//# sourceMappingURL=indexing.test.js.map