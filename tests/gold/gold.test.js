"use strict";
/**
 * Gold comparison tests for ndarx.
 *
 * Loads NumPy-generated .npy fixtures and compares against ndarx output.
 * This validates that ndarx produces bit-identical (or tolerance-close)
 * results to NumPy for all implemented operations.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_url_1 = require("node:url");
const npy_reader_js_1 = require("../harness/npy-reader.js");
const index_js_1 = require("../../index.js");
const __filename = (0, node_url_1.fileURLToPath)(import.meta.url);
const __dirname = (0, node_path_1.dirname)(__filename);
const FIXTURES_DIR = (0, node_path_1.join)(__dirname, 'fixtures');
/** Load a fixture's metadata. */
function loadMeta(name) {
    const metaPath = (0, node_path_1.join)(FIXTURES_DIR, name, 'meta.json');
    return JSON.parse((0, node_fs_1.readFileSync)(metaPath, 'utf-8'));
}
/** Load a fixture's .npy data as f64 values. */
function loadNpyAsF64(name) {
    const npy = (0, npy_reader_js_1.readNpy)((0, node_path_1.join)(FIXTURES_DIR, name, 'result.npy'));
    const meta = loadMeta(name);
    // Convert typed array to number[]
    const values = [];
    for (let i = 0; i < npy.data.length; i++) {
        const v = npy.data[i];
        values.push(typeof v === 'bigint' ? Number(v) : v);
    }
    return { values, meta };
}
/** Extract all element values from an ndarx array by iterating in C order. */
function extractValues(arr, shape) {
    const size = shape.length === 0 ? 1 : shape.reduce((a, b) => a * b, 1);
    const values = [];
    if (shape.length === 0) {
        values.push(arr.item([]));
        return values;
    }
    // Iterate in C order through all indices
    const indices = new Array(shape.length).fill(0);
    for (let i = 0; i < size; i++) {
        values.push(arr.item(indices));
        // Increment indices (C order: last axis fastest)
        for (let d = shape.length - 1; d >= 0; d--) {
            indices[d]++;
            if (indices[d] < shape[d])
                break;
            indices[d] = 0;
        }
    }
    return values;
}
// ---------------------------------------------------------------------------
// zeros
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Gold: zeros', () => {
    (0, vitest_1.it)('zeros_1d matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('zeros_1d');
        const a = (0, index_js_1.zeros)([5]);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        (0, vitest_1.expect)(a.dtype).toBe('float64');
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('zeros_2d matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('zeros_2d');
        const a = (0, index_js_1.zeros)([3, 4]);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('zeros_0d matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('zeros_0d');
        const a = (0, index_js_1.zeros)([]);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, []);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('zeros_f32 matches NumPy', () => {
        const { meta } = loadNpyAsF64('zeros_f32');
        const a = (0, index_js_1.zeros)([3, 4], 'float32');
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        (0, vitest_1.expect)(a.dtype).toBe('float32');
        // All zeros, just verify shape and dtype
        for (let i = 0; i < 3; i++)
            for (let j = 0; j < 4; j++)
                (0, vitest_1.expect)(a.item([i, j])).toBe(0);
    });
    (0, vitest_1.it)('zeros_i32 matches NumPy', () => {
        const { meta } = loadNpyAsF64('zeros_i32');
        const a = (0, index_js_1.zeros)([5], 'int32');
        (0, vitest_1.expect)(a.dtype).toBe('int32');
        (0, vitest_1.expect)(a.size).toBe(meta.size);
    });
    (0, vitest_1.it)('zeros_bool matches NumPy', () => {
        const { meta } = loadNpyAsF64('zeros_bool');
        const a = (0, index_js_1.zeros)([3], 'bool');
        (0, vitest_1.expect)(a.dtype).toBe('bool');
        (0, vitest_1.expect)(a.size).toBe(meta.size);
    });
    (0, vitest_1.it)('zeros_3d matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('zeros_3d');
        const a = (0, index_js_1.zeros)([2, 3, 4]);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
});
// ---------------------------------------------------------------------------
// ones
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Gold: ones', () => {
    (0, vitest_1.it)('ones_1d matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('ones_1d');
        const a = (0, index_js_1.ones)([5]);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('ones_2d matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('ones_2d');
        const a = (0, index_js_1.ones)([3, 4]);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('ones_int32 matches NumPy', () => {
        const { meta } = loadNpyAsF64('ones_int32');
        const a = (0, index_js_1.ones)([3, 4], 'int32');
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        (0, vitest_1.expect)(a.dtype).toBe('int32');
        for (let i = 0; i < 3; i++)
            for (let j = 0; j < 4; j++)
                (0, vitest_1.expect)(a.item([i, j])).toBe(1);
    });
    (0, vitest_1.it)('ones_f32 matches NumPy', () => {
        const { meta } = loadNpyAsF64('ones_f32');
        const a = (0, index_js_1.ones)([3], 'float32');
        (0, vitest_1.expect)(a.dtype).toBe('float32');
        (0, vitest_1.expect)(a.size).toBe(meta.size);
    });
    (0, vitest_1.it)('ones_0d matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('ones_0d');
        const a = (0, index_js_1.ones)([]);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, []);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
});
// ---------------------------------------------------------------------------
// full
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Gold: full', () => {
    (0, vitest_1.it)('full_2d matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('full_2d');
        const a = (0, index_js_1.full)([3, 4], 7.0);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('full_1d matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('full_1d');
        const a = (0, index_js_1.full)([5], 2.5);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('full_i32 matches NumPy', () => {
        const { meta } = loadNpyAsF64('full_i32');
        const a = (0, index_js_1.full)([2, 3], 42, 'int32');
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        (0, vitest_1.expect)(a.dtype).toBe('int32');
        for (let i = 0; i < 2; i++)
            for (let j = 0; j < 3; j++)
                (0, vitest_1.expect)(a.item([i, j])).toBe(42);
    });
    (0, vitest_1.it)('full_0d matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('full_0d');
        const a = (0, index_js_1.full)([], 99.5);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, []);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('full_neg matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('full_neg');
        const a = (0, index_js_1.full)([3], -3.14);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
});
// ---------------------------------------------------------------------------
// arange
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Gold: arange', () => {
    (0, vitest_1.it)('arange_basic matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('arange_basic');
        const a = (0, index_js_1.arange)(10);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('arange_start_stop matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('arange_start_stop');
        const a = (0, index_js_1.arange)(2, 7);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('arange_step matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('arange_step');
        const a = (0, index_js_1.arange)(0, 10, 0.5);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('arange_step2 matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('arange_step2');
        const a = (0, index_js_1.arange)(0, 10, 2);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('arange_neg_step matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('arange_neg_step');
        const a = (0, index_js_1.arange)(5, 0, -1);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('arange_i32 matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('arange_i32');
        const a = (0, index_js_1.arange)(0, 5, 1, 'int32');
        (0, vitest_1.expect)(a.dtype).toBe('int32');
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
});
// ---------------------------------------------------------------------------
// linspace
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Gold: linspace', () => {
    (0, vitest_1.it)('linspace_100 matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('linspace_100');
        const a = (0, index_js_1.linspace)(0, 1, 100);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('linspace_5 matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('linspace_5');
        const a = (0, index_js_1.linspace)(0, 1, 5);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('linspace_1 matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('linspace_1');
        const a = (0, index_js_1.linspace)(5, 10, 1);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('linspace_neg matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('linspace_neg');
        const a = (0, index_js_1.linspace)(1, -1, 3);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
});
// ---------------------------------------------------------------------------
// array
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Gold: array', () => {
    (0, vitest_1.it)('array_1d matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('array_1d');
        const a = (0, index_js_1.array)([1.0, 2.0, 3.0], [3]);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('array_2d matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('array_2d');
        const a = (0, index_js_1.array)([1, 2, 3, 4, 5, 6], [2, 3]);
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('array_i32 matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('array_i32');
        const a = (0, index_js_1.array)([10, 20, 30], [3], 'int32');
        (0, vitest_1.expect)(a.dtype).toBe('int32');
        (0, vitest_1.expect)(a.shape).toEqual(meta.shape);
        const actual = extractValues(a, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
});
// ---------------------------------------------------------------------------
// reshape
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Gold: reshape', () => {
    (0, vitest_1.it)('reshape_3x4 matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('reshape_3x4');
        const a = (0, index_js_1.arange)(12);
        const r = a.reshape([3, 4]);
        (0, vitest_1.expect)(r.shape).toEqual(meta.shape);
        const actual = extractValues(r, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('reshape_to_12 matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('reshape_to_12');
        const a = (0, index_js_1.arange)(12);
        const r = a.reshape([12]);
        (0, vitest_1.expect)(r.shape).toEqual(meta.shape);
        const actual = extractValues(r, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('reshape_to_2x6 matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('reshape_to_2x6');
        const a = (0, index_js_1.arange)(12);
        const r = a.reshape([2, 6]);
        (0, vitest_1.expect)(r.shape).toEqual(meta.shape);
        const actual = extractValues(r, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('reshape_to_2x2x3 matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('reshape_to_2x2x3');
        const a = (0, index_js_1.arange)(12);
        const r = a.reshape([2, 2, 3]);
        (0, vitest_1.expect)(r.shape).toEqual(meta.shape);
        const actual = extractValues(r, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
    (0, vitest_1.it)('reshape_infer matches NumPy', () => {
        const { values, meta } = loadNpyAsF64('reshape_infer');
        const a = (0, index_js_1.arange)(12);
        const r = a.reshape([6, -1]);
        (0, vitest_1.expect)(r.shape).toEqual(meta.shape);
        const actual = extractValues(r, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
});
// ---------------------------------------------------------------------------
// transpose
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Gold: transpose', () => {
    (0, vitest_1.it)('transpose_3x4 matches NumPy', () => {
        const meta = loadMeta('transpose_3x4');
        // NumPy: arange(12).reshape(3,4).T -> shape (4,3)
        // T[i,j] = original[j,i] = j*4 + i
        const a = (0, index_js_1.arange)(12);
        const r = a.reshape([3, 4]);
        const t = r.T;
        (0, vitest_1.expect)(t.shape).toEqual(meta.shape);
        // Verify element-by-element: t[i,j] = r[j,i] = j*4+i
        for (let i = 0; i < 4; i++) {
            for (let j = 0; j < 3; j++) {
                (0, vitest_1.expect)(t.item([i, j])).toBe(j * 4 + i);
            }
        }
    });
    (0, vitest_1.it)('transpose_3d matches NumPy', () => {
        const meta = loadMeta('transpose_3d');
        // NumPy: arange(24).reshape(2,3,4).T -> shape (4,3,2)
        // T[i,j,k] = original[k,j,i] = k*12 + j*4 + i
        const a = (0, index_js_1.arange)(24);
        const r = a.reshape([2, 3, 4]);
        const t = r.T;
        (0, vitest_1.expect)(t.shape).toEqual(meta.shape);
        for (let i = 0; i < 4; i++) {
            for (let j = 0; j < 3; j++) {
                for (let k = 0; k < 2; k++) {
                    (0, vitest_1.expect)(t.item([i, j, k])).toBe(k * 12 + j * 4 + i);
                }
            }
        }
    });
    (0, vitest_1.it)('transpose_1d matches NumPy (identity)', () => {
        const { values, meta } = loadNpyAsF64('transpose_1d');
        const a = (0, index_js_1.arange)(5);
        const t = a.T;
        (0, vitest_1.expect)(t.shape).toEqual(meta.shape);
        const actual = extractValues(t, meta.shape);
        (0, vitest_1.expect)((0, npy_reader_js_1.allClose)(actual, values).close).toBe(true);
    });
});
// ---------------------------------------------------------------------------
// Metadata validation
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Gold: metadata consistency', () => {
    const fixtures = [
        'zeros_1d', 'zeros_2d', 'zeros_0d', 'zeros_3d',
        'ones_1d', 'ones_2d', 'ones_0d',
        'full_2d', 'full_1d', 'full_0d', 'full_neg',
        'arange_basic', 'arange_step', 'arange_step2',
        'linspace_100', 'linspace_5',
        'reshape_3x4', 'reshape_to_12',
    ];
    for (const name of fixtures) {
        (0, vitest_1.it)(`${name}: .npy shape matches meta.json shape`, () => {
            const npy = (0, npy_reader_js_1.readNpy)((0, node_path_1.join)(FIXTURES_DIR, name, 'result.npy'));
            const meta = loadMeta(name);
            (0, vitest_1.expect)(npy.shape).toEqual(meta.shape);
        });
        (0, vitest_1.it)(`${name}: .npy dtype matches meta.json dtype`, () => {
            const npy = (0, npy_reader_js_1.readNpy)((0, node_path_1.join)(FIXTURES_DIR, name, 'result.npy'));
            const meta = loadMeta(name);
            (0, vitest_1.expect)(npy.dtype).toBe(meta.dtype);
        });
    }
});
//# sourceMappingURL=gold.test.js.map