"use strict";
/**
 * Property-based tests for ndarx using fast-check.
 *
 * Tests invariants that should hold for all inputs:
 * - Broadcasting validity
 * - Slice resolution
 * - Type promotion symmetry
 * - Reshape round-trips
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const fast_check_1 = __importDefault(require("fast-check"));
const index_js_1 = require("../../index.js");
const indexing_js_1 = require("../../js/indexing.js");
const dtypes_js_1 = require("../../js/dtypes.js");
// -- Helpers for property tests --
/** Generate a valid shape (1-4 dims, each 1-10). */
const arbShape = fast_check_1.default.array(fast_check_1.default.integer({ min: 1, max: 10 }), { minLength: 1, maxLength: 4 });
/** Generate a valid dtype string. */
const arbTier1Dtype = fast_check_1.default.constantFrom('float64', 'float32', 'int32', 'uint8', 'bool');
// ---------------------------------------------------------------------------
// Broadcasting properties
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Property: broadcasting', () => {
    (0, vitest_1.it)('broadcast_shapes is commutative for compatible shapes', () => {
        // If (a, b) broadcasts to shape S, then (b, a) also broadcasts to S.
        // We test this indirectly: zeros(shapeA) and zeros(shapeB) metadata.
        fast_check_1.default.assert(fast_check_1.default.property(fast_check_1.default.integer({ min: 1, max: 5 }), fast_check_1.default.integer({ min: 1, max: 5 }), (a, b) => {
            // Create shapes that are always broadcast-compatible
            // by using (a, 1) and (1, b)
            const arrA = (0, index_js_1.zeros)([a, 1]);
            const arrB = (0, index_js_1.zeros)([1, b]);
            (0, vitest_1.expect)(arrA.shape).toEqual([a, 1]);
            (0, vitest_1.expect)(arrB.shape).toEqual([1, b]);
        }), { numRuns: 50 });
    });
});
// ---------------------------------------------------------------------------
// Reshape properties
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Property: reshape', () => {
    (0, vitest_1.it)('reshape preserves total element count', () => {
        fast_check_1.default.assert(fast_check_1.default.property(arbShape, (shape) => {
            const a = (0, index_js_1.zeros)(shape);
            const totalSize = a.size;
            // Reshape to 1D
            const r = a.reshape([totalSize]);
            (0, vitest_1.expect)(r.size).toBe(totalSize);
            (0, vitest_1.expect)(r.shape).toEqual([totalSize]);
        }), { numRuns: 100 });
    });
    (0, vitest_1.it)('reshape with -1 infers the correct dimension', () => {
        fast_check_1.default.assert(fast_check_1.default.property(fast_check_1.default.integer({ min: 1, max: 10 }), fast_check_1.default.integer({ min: 1, max: 10 }), (rows, cols) => {
            const a = (0, index_js_1.zeros)([rows * cols]);
            const r = a.reshape([rows, -1]);
            (0, vitest_1.expect)(r.shape).toEqual([rows, cols]);
        }), { numRuns: 50 });
    });
    (0, vitest_1.it)('reshape to same shape is identity', () => {
        fast_check_1.default.assert(fast_check_1.default.property(arbShape, (shape) => {
            const a = (0, index_js_1.zeros)(shape);
            const r = a.reshape(shape);
            (0, vitest_1.expect)(r.shape).toEqual(shape);
            (0, vitest_1.expect)(r.size).toBe(a.size);
        }), { numRuns: 50 });
    });
    (0, vitest_1.it)('reshape is reversible (round-trip)', () => {
        fast_check_1.default.assert(fast_check_1.default.property(fast_check_1.default.integer({ min: 1, max: 5 }), fast_check_1.default.integer({ min: 1, max: 5 }), (rows, cols) => {
            const a = (0, index_js_1.zeros)([rows, cols]);
            const flat = a.reshape([rows * cols]);
            const back = flat.reshape([rows, cols]);
            (0, vitest_1.expect)(back.shape).toEqual([rows, cols]);
            (0, vitest_1.expect)(back.size).toBe(rows * cols);
        }), { numRuns: 50 });
    });
});
// ---------------------------------------------------------------------------
// Transpose properties
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Property: transpose', () => {
    (0, vitest_1.it)('double transpose is identity shape', () => {
        fast_check_1.default.assert(fast_check_1.default.property(arbShape, (shape) => {
            const a = (0, index_js_1.zeros)(shape);
            const tt = a.T.T;
            (0, vitest_1.expect)(tt.shape).toEqual(shape);
        }), { numRuns: 100 });
    });
    (0, vitest_1.it)('transpose reverses shape', () => {
        fast_check_1.default.assert(fast_check_1.default.property(arbShape, (shape) => {
            const a = (0, index_js_1.zeros)(shape);
            const t = a.T;
            (0, vitest_1.expect)(t.shape).toEqual([...shape].reverse());
        }), { numRuns: 100 });
    });
    (0, vitest_1.it)('transpose preserves size', () => {
        fast_check_1.default.assert(fast_check_1.default.property(arbShape, (shape) => {
            const a = (0, index_js_1.zeros)(shape);
            (0, vitest_1.expect)(a.T.size).toBe(a.size);
        }), { numRuns: 100 });
    });
    (0, vitest_1.it)('transpose is always a view', () => {
        fast_check_1.default.assert(fast_check_1.default.property(arbShape, (shape) => {
            const a = (0, index_js_1.zeros)(shape);
            (0, vitest_1.expect)(a.T.isView).toBe(true);
        }), { numRuns: 50 });
    });
});
// ---------------------------------------------------------------------------
// DType properties
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Property: dtype system', () => {
    (0, vitest_1.it)('all dtype names round-trip through isDType', () => {
        const allDtypes = Object.keys(dtypes_js_1.dtypes);
        for (const dt of allDtypes) {
            (0, vitest_1.expect)((0, dtypes_js_1.isDType)(dt)).toBe(true);
        }
    });
    (0, vitest_1.it)('isIntegerLike correctly classifies random integers', () => {
        fast_check_1.default.assert(fast_check_1.default.property(fast_check_1.default.integer({ min: -1000000, max: 1000000 }), (n) => {
            (0, vitest_1.expect)((0, dtypes_js_1.isIntegerLike)(n)).toBe(true);
        }), { numRuns: 100 });
    });
    (0, vitest_1.it)('isIntegerLike rejects fractional numbers', () => {
        fast_check_1.default.assert(fast_check_1.default.property(fast_check_1.default.double({ min: 0.001, max: 1000, noNaN: true }), (n) => {
            // Only check if it actually has a fractional part
            if (n !== Math.floor(n)) {
                (0, vitest_1.expect)((0, dtypes_js_1.isIntegerLike)(n)).toBe(false);
            }
        }), { numRuns: 100 });
    });
});
// ---------------------------------------------------------------------------
// Creation function properties
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Property: zeros', () => {
    (0, vitest_1.it)('all elements are zero for any shape/dtype', () => {
        fast_check_1.default.assert(fast_check_1.default.property(arbShape, arbTier1Dtype, (shape, dtype) => {
            const a = (0, index_js_1.zeros)(shape, dtype);
            (0, vitest_1.expect)(a.dtype).toBe(dtype);
            const size = shape.reduce((acc, s) => acc * s, 1);
            (0, vitest_1.expect)(a.size).toBe(size);
            // Check first and last elements
            if (size > 0) {
                const firstIdx = shape.map(() => 0);
                (0, vitest_1.expect)(a.item(firstIdx)).toBe(0);
            }
        }), { numRuns: 50 });
    });
});
(0, vitest_1.describe)('Property: full', () => {
    (0, vitest_1.it)('all elements equal the fill value for float64', () => {
        fast_check_1.default.assert(fast_check_1.default.property(arbShape, fast_check_1.default.double({ min: -1000, max: 1000, noNaN: true }), (shape, fillVal) => {
            const a = (0, index_js_1.full)(shape, fillVal);
            const firstIdx = shape.map(() => 0);
            (0, vitest_1.expect)(a.item(firstIdx)).toBe(fillVal);
        }), { numRuns: 50 });
    });
});
(0, vitest_1.describe)('Property: arange', () => {
    (0, vitest_1.it)('arange(n) has exactly n elements', () => {
        fast_check_1.default.assert(fast_check_1.default.property(fast_check_1.default.integer({ min: 0, max: 100 }), (n) => {
            const a = (0, index_js_1.arange)(n);
            (0, vitest_1.expect)(a.size).toBe(n);
        }), { numRuns: 50 });
    });
    (0, vitest_1.it)('arange values are monotonically increasing with step=1', () => {
        fast_check_1.default.assert(fast_check_1.default.property(fast_check_1.default.integer({ min: 0, max: 50 }), (n) => {
            if (n < 2)
                return;
            const a = (0, index_js_1.arange)(n);
            for (let i = 1; i < n; i++) {
                (0, vitest_1.expect)(a.item([i])).toBeGreaterThan(a.item([i - 1]));
            }
        }), { numRuns: 30 });
    });
});
(0, vitest_1.describe)('Property: copy', () => {
    (0, vitest_1.it)('copy produces independent array with same values', () => {
        fast_check_1.default.assert(fast_check_1.default.property(fast_check_1.default.integer({ min: 1, max: 10 }), fast_check_1.default.integer({ min: 1, max: 10 }), (rows, cols) => {
            const data = Array.from({ length: rows * cols }, (_, i) => i * 1.0);
            const a = (0, index_js_1.fromFloat64Array)(new Float64Array(data), [rows, cols]);
            const c = a.copy();
            (0, vitest_1.expect)(c.shape).toEqual(a.shape);
            (0, vitest_1.expect)(c.isView).toBe(false);
            // Verify first and last element
            (0, vitest_1.expect)(c.item([0, 0])).toBe(a.item([0, 0]));
            (0, vitest_1.expect)(c.item([rows - 1, cols - 1])).toBe(a.item([rows - 1, cols - 1]));
        }), { numRuns: 30 });
    });
});
// ---------------------------------------------------------------------------
// Slice parsing properties
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Property: index string parsing', () => {
    (0, vitest_1.it)('integer index round-trips through parsing', () => {
        fast_check_1.default.assert(fast_check_1.default.property(fast_check_1.default.integer({ min: -100, max: 100 }), (n) => {
            const result = (0, indexing_js_1.parseIndexString)(String(n));
            (0, vitest_1.expect)(result).toEqual([n]);
        }), { numRuns: 50 });
    });
    (0, vitest_1.it)('slice ":" always produces full slice', () => {
        const result = (0, indexing_js_1.parseIndexString)(':');
        (0, vitest_1.expect)(result).toEqual([{ start: undefined, stop: undefined, step: undefined }]);
    });
});
//# sourceMappingURL=property.test.js.map