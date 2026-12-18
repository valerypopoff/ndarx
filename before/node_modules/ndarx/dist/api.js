"use strict";
/**
 * NumPy-like free function API for ndarx.
 *
 * Provides unified free functions that dispatch to the native NdArray methods
 * with options-object pattern matching NumPy's keyword arguments.
 *
 * Usage:
 *   import { sum, mean, zerosLike, where_, clip, arrayNested } from 'ndarx';
 *
 *   sum(a);                          // full reduction → number
 *   sum(a, { axis: 0 });             // axis reduction → NdArray
 *   sum(a, { axis: 0, keepdims: true });
 *
 *   zerosLike(a);                    // same shape/dtype as a
 *   where_(greater(a, 3), a, zerosLike(a));
 *   clip(a, 0, 255);
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.linalg = exports.inferShapeAndFlatten = void 0;
exports.sum = sum;
exports.mean = mean;
exports.min = min;
exports.max = max;
exports.prod = prod;
exports.argmin = argmin;
exports.argmax = argmax;
exports.nansum = nansum;
exports.nanmean = nanmean;
exports.nanmin = nanmin;
exports.nanmax = nanmax;
exports.zerosLike = zerosLike;
exports.onesLike = onesLike;
exports.emptyLike = emptyLike;
exports.fullLike = fullLike;
exports.arrayFromFlat = arrayFromFlat;
exports.array = array;
exports.tolist = tolist;
exports.reshape = reshape;
exports.transpose = transpose;
exports.flatten = flatten;
exports.copy = copy;
exports.astype = astype;
exports.arrayNested = arrayNested;
exports.variance = variance;
exports.std = std;
exports.cumsum = cumsum;
exports.cumprod = cumprod;
exports.median = median;
exports.sort = sort;
exports.argsort = argsort;
exports.searchsorted = searchsorted;
exports.concatenate = concatenate;
exports.stack = stack;
exports.vstack = vstack;
exports.hstack = hstack;
exports.split = split;
exports.splitEqual = splitEqual;
exports.eye = eye;
const ndarray_lite_js_1 = require("./ndarray-lite.js");
const allocation_guards_js_1 = require("./allocation-guards.js");
var nested_array_js_1 = require("./nested-array.js");
Object.defineProperty(exports, "inferShapeAndFlatten", { enumerable: true, get: function () { return nested_array_js_1.inferShapeAndFlatten; } });
const nested_array_js_2 = require("./nested-array.js");
// Import creation functions from the binding loader (native or Wasm).
// This import targets js/loader.ts, NOT js/index.ts, so there is no
// circular dependency.
const loader_js_1 = require("./loader.js");
function reduceA(a, opts, axisMethod, liteAll, nativeAll) {
    if (opts?.axis !== undefined) {
        return (0, ndarray_lite_js_1.promote)(a)[axisMethod](opts.axis, opts.keepdims ?? false);
    }
    if ((0, ndarray_lite_js_1.isNdArrayLite)(a))
        return liteAll(a);
    return nativeAll((0, ndarray_lite_js_1.promote)(a));
}
function reduceB(a, opts, axisMethod, allMethod) {
    if (opts?.axis !== undefined) {
        return (0, ndarray_lite_js_1.promote)(a)[axisMethod](opts.axis, opts.keepdims ?? false);
    }
    return (0, ndarray_lite_js_1.promote)(a)[allMethod]();
}
function sum(a, opts) {
    return reduceA(a, opts, 'sumAxis', (lite) => lite.sumAll(), loader_js_1.sumAllScalar);
}
function mean(a, opts) {
    return reduceA(a, opts, 'meanAxis', (lite) => lite.meanAll(), loader_js_1.meanAllScalar);
}
function min(a, opts) {
    return reduceA(a, opts, 'minAxis', (lite) => lite.minAll(), loader_js_1.minAllScalar);
}
function max(a, opts) {
    return reduceA(a, opts, 'maxAxis', (lite) => lite.maxAll(), loader_js_1.maxAllScalar);
}
function prod(a, opts) {
    return reduceB(a, opts, 'prodAxis', 'prodAll');
}
function argmin(a, opts) {
    return reduceB(a, opts, 'argminAxis', 'argminAll');
}
function argmax(a, opts) {
    return reduceB(a, opts, 'argmaxAxis', 'argmaxAll');
}
function nansum(a, opts) {
    return reduceB(a, opts, 'nansumAxis', 'nansumAll');
}
function nanmean(a, opts) {
    return reduceB(a, opts, 'nanmeanAxis', 'nanmeanAll');
}
function nanmin(a, opts) {
    return reduceB(a, opts, 'nanminAxis', 'nanminAll');
}
function nanmax(a, opts) {
    return reduceB(a, opts, 'nanmaxAxis', 'nanmaxAll');
}
// ---------------------------------------------------------------------------
// Creation helpers: *_like functions
// ---------------------------------------------------------------------------
/** Create a zeros array with the same shape and dtype as the given array. */
function zerosLike(a, dtype) {
    return (0, loader_js_1.zeros)(a.shape, dtype ?? a.dtype);
}
/** Create a ones array with the same shape and dtype as the given array. */
function onesLike(a, dtype) {
    return (0, loader_js_1.ones)(a.shape, dtype ?? a.dtype);
}
/** Create an empty (zero-filled) array with the same shape and dtype. */
function emptyLike(a, dtype) {
    return (0, loader_js_1.empty)(a.shape, dtype ?? a.dtype);
}
/** Create a filled array with the same shape and dtype. */
function fullLike(a, fillValue, dtype) {
    return (0, loader_js_1.full)(a.shape, fillValue, dtype ?? a.dtype);
}
// ---------------------------------------------------------------------------
// array / arrayFromFlat
// ---------------------------------------------------------------------------
function copyValidatedNumberArray(data, length) {
    const out = new Array(length);
    for (let i = 0; i < length; i++) {
        if (!(i in data)) {
            throw new Error('arrayFromFlat(): data must be a flat number[]');
        }
        const value = data[i];
        if (typeof value !== 'number') {
            throw new Error('arrayFromFlat(): data must be a flat number[]');
        }
        out[i] = value;
    }
    return out;
}
function validatedNumberArrayToFloat64Array(data, length) {
    const values = copyValidatedNumberArray(data, length);
    const out = new Float64Array(length);
    for (let i = 0; i < length; i++)
        out[i] = values[i];
    return out;
}
/**
 * Low-level flat constructor with explicit shape.
 *
 * This mirrors the native binding directly:
 * `arrayFromFlat(data, shape, dtype?)`.
 */
function arrayFromFlat(data, shape, dtype) {
    if (!Array.isArray(data)) {
        throw new Error('arrayFromFlat(): data must be a flat number[]');
    }
    const dataLength = data.length;
    const normalizedShape = (0, allocation_guards_js_1.validateShapeVector)(shape, 'arrayFromFlat shape');
    const shapeProduct = (0, allocation_guards_js_1.checkedShapeProduct)(normalizedShape, 'arrayFromFlat shape');
    (0, allocation_guards_js_1.checkedJsNumberStagingSize)([dataLength], 'arrayFromFlat data');
    if (dataLength !== shapeProduct) {
        throw new Error(`data length (${dataLength}) does not match shape product (${shapeProduct})`);
    }
    // Public factories always cross the active backend boundary so result identity is stable.
    if (!dtype || dtype === 'float64') {
        const typed = validatedNumberArrayToFloat64Array(data, dataLength);
        return (0, loader_js_1.fromFloat64Array)(typed, normalizedShape);
    }
    return (0, loader_js_1.array)(copyValidatedNumberArray(data, dataLength), normalizedShape, dtype);
}
function array(data, shapeOrDtype, dtype) {
    if (Array.isArray(shapeOrDtype)) {
        return arrayFromFlat(data, shapeOrDtype, dtype);
    }
    if (dtype !== undefined) {
        throw new Error('array(): invalid signature. Use array(data, dtype?) or array(flatData, shape, dtype?)');
    }
    const { flat, shape } = (0, nested_array_js_2.inferShapeAndFlatten)(data);
    if (!shapeOrDtype || shapeOrDtype === 'float64') {
        const typed = validatedNumberArrayToFloat64Array(flat, flat.length);
        return (0, loader_js_1.fromFloat64Array)(typed, shape);
    }
    return (0, loader_js_1.array)(flat, shape, shapeOrDtype);
}
// ---------------------------------------------------------------------------
// tolist — build nested JS arrays from flat data + shape
// ---------------------------------------------------------------------------
/**
 * Convert an NdArray to nested JS arrays (like NumPy's ndarray.tolist()).
 *
 * - 0-d → number
 * - 1-d → number[]
 * - 2-d → number[][]
 * - N-d → recursively nested
 */
function tolist(a) {
    if (typeof a.tolist === 'function') {
        return a.tolist();
    }
    const flat = Array.from(a.toF64Array());
    const shape = a.shape;
    if (shape.length === 0) {
        // 0-d scalar
        return flat.length > 0 ? flat[0] : 0;
    }
    return buildNested(flat, shape, 0, 0);
}
function buildNested(flat, shape, depth, offset) {
    const dimSize = shape[depth];
    if (depth === shape.length - 1) {
        // Innermost dimension — return a plain number[]
        return flat.slice(offset, offset + dimSize);
    }
    // Outer dimension — recurse
    const innerSize = shape.slice(depth + 1).reduce((a, b) => a * b, 1);
    const result = [];
    for (let i = 0; i < dimSize; i++) {
        result.push(buildNested(flat, shape, depth + 1, offset + i * innerSize));
    }
    return result;
}
// ---------------------------------------------------------------------------
// Reshape / transpose / flatten free functions
// ---------------------------------------------------------------------------
/** Reshape array (free function). Returns a view if possible. */
function reshape(a, shape) {
    return (0, ndarray_lite_js_1.promote)(a).reshape(shape);
}
/** Transpose array (free function). Returns a view. */
function transpose(a, axes) {
    const active = (0, ndarray_lite_js_1.promote)(a);
    if (axes === undefined)
        return active.T;
    return active.transposeAxes(axes);
}
/** Flatten array to 1-D (free function). Always returns a copy. */
function flatten(a) {
    return (0, ndarray_lite_js_1.promote)(a).flatten();
}
/** Copy array (free function). Returns a contiguous copy. */
function copy(a) {
    // Promotion keeps deep-imported Lite inputs usable without leaking Lite results.
    return (0, ndarray_lite_js_1.promote)(a).copy();
}
/** Type cast (free function). Returns an array owned by the active backend. */
function astype(a, dtype) {
    return (0, ndarray_lite_js_1.promote)(a).astype(dtype);
}
/**
 * Create an NdArray from a nested JS array.
 *
 * ```ts
 * arrayNested([[1, 2, 3], [4, 5, 6]]);           // shape [2, 3], float64
 * arrayNested([[1, 2], [3, 4]], 'int32');         // shape [2, 2], int32
 * ```
 */
function arrayNested(data, dtype) {
    return array(data, dtype);
}
function variance(a, opts) {
    if (opts?.axis !== undefined)
        return a.varAxis(opts.axis, opts.ddof ?? 0, opts.keepdims ?? false);
    return a.varAll(opts?.ddof ?? 0);
}
function std(a, opts) {
    if (opts?.axis !== undefined)
        return a.stdAxis(opts.axis, opts.ddof ?? 0, opts.keepdims ?? false);
    return a.stdAll(opts?.ddof ?? 0);
}
function sameShape(a, b) {
    if (a.length !== b.length)
        return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i])
            return false;
    }
    return true;
}
function cumulativeOp(a, opts, nativeMethod) {
    const axis = opts?.axis;
    if (opts?.out) {
        const expectedShape = axis === undefined || axis === null ? [a.size] : Array.from(a.shape);
        if (!sameShape(opts.out.shape, expectedShape)) {
            throw new Error(`${nativeMethod}: out shape mismatch, expected [${expectedShape.join(', ')}], got [${Array.from(opts.out.shape).join(', ')}]`);
        }
    }
    // `pooled` remains a compatibility hint. While the Lite tier is quarantined,
    // cumulative operations use the active backend and prioritize stable public
    // identity over JS-owned pooled buffers.
    const backendArray = (0, ndarray_lite_js_1.promote)(a);
    if (opts?.out && !(0, ndarray_lite_js_1.isNdArrayLite)(opts.out)) {
        const backendOut = (0, ndarray_lite_js_1.promote)(opts.out);
        const directMethod = nativeMethod === 'cumsum'
            ? backendArray.cumsumInto
            : backendArray.cumprodInto;
        // Facade and Lite outputs must keep their own identity and storage. Only
        // use the direct writer when promotion leaves the output object unchanged.
        if (backendOut === opts.out && typeof directMethod === 'function') {
            const wroteDirectly = axis === undefined || axis === null
                ? directMethod.call(backendArray, backendOut)
                : directMethod.call(backendArray, backendOut, axis);
            if (wroteDirectly)
                return opts.out;
        }
    }
    const computed = axis === undefined || axis === null
        ? backendArray[nativeMethod]()
        : backendArray[nativeMethod](axis);
    if (!opts?.out)
        return computed;
    opts.out.setSliceArray('...', computed);
    return opts.out;
}
/** Cumulative sum (flattened or along an axis). */
function cumsum(a, opts) {
    return cumulativeOp(a, opts, 'cumsum');
}
/** Cumulative product (flattened or along an axis). */
function cumprod(a, opts) {
    return cumulativeOp(a, opts, 'cumprod');
}
/** Median of all array elements. */
function median(a) {
    return a.medianAll();
}
function resolveAxisArg(axisOrOpts) {
    if (axisOrOpts === undefined || axisOrOpts === null)
        return null;
    if (typeof axisOrOpts === 'number')
        return axisOrOpts;
    return axisOrOpts.axis ?? null;
}
// ---------------------------------------------------------------------------
// Sorting and searching free functions (P2-B)
// ---------------------------------------------------------------------------
/** Sort an array along an axis (or flattened). Returns a new sorted array. */
function sort(a, axisOrOpts) {
    const axis = resolveAxisArg(axisOrOpts);
    // Always delegate to Rust pdqsort — it outperforms JS TimSort at all sizes,
    // especially for shuffled data at small sizes (1K+).
    return (0, loader_js_1.sort)((0, ndarray_lite_js_1.promote)(a), axis ?? null);
}
/** Return the indices that would sort an array. */
function argsort(a, axisOrOpts) {
    return (0, loader_js_1.argsort)((0, ndarray_lite_js_1.promote)(a), resolveAxisArg(axisOrOpts));
}
/** Binary search in a sorted 1-D array. */
function searchsorted(a, v, side, sorter) {
    if (sorter === undefined || sorter === null) {
        return (0, loader_js_1.searchsorted)((0, ndarray_lite_js_1.promote)(a), (0, ndarray_lite_js_1.promote)(v), side ?? 'left');
    }
    const sorted = a.take(sorter, 0);
    return (0, loader_js_1.searchsorted)((0, ndarray_lite_js_1.promote)(sorted), (0, ndarray_lite_js_1.promote)(v), side ?? 'left');
}
// ---------------------------------------------------------------------------
// Concatenation and stacking free functions (P2-E)
// ---------------------------------------------------------------------------
/** Concatenate arrays along an existing axis. */
function concatenate(arrays, opts) {
    const axis = opts?.axis ?? 0;
    return (0, loader_js_1.concatenate)((0, ndarray_lite_js_1.promoteAll)(arrays), axis);
}
/** Stack arrays along a new axis. */
function stack(arrays, opts) {
    return (0, loader_js_1.stack)((0, ndarray_lite_js_1.promoteAll)(arrays), opts?.axis ?? 0);
}
/** Vertical stack (row-wise). */
function vstack(arrays) {
    return (0, loader_js_1.vstack)((0, ndarray_lite_js_1.promoteAll)(arrays));
}
/** Horizontal stack (column-wise). */
function hstack(arrays) {
    return (0, loader_js_1.hstack)((0, ndarray_lite_js_1.promoteAll)(arrays));
}
/** Split an array into sub-arrays at given indices. */
function split(a, indices, opts) {
    return (0, loader_js_1.split)((0, ndarray_lite_js_1.promote)(a), indices, opts?.axis ?? 0);
}
/** Split an array into equal sections. */
function splitEqual(a, sections, opts) {
    return (0, loader_js_1.splitEqual)((0, ndarray_lite_js_1.promote)(a), sections, opts?.axis ?? 0);
}
// ---------------------------------------------------------------------------
// Creation free functions (P2-D)
// ---------------------------------------------------------------------------
/** Create a 2-D identity/diagonal matrix. */
function eye(n, m, k, dtype) {
    return (0, loader_js_1.eye)(n, m ?? null, k ?? 0, dtype);
}
// ---------------------------------------------------------------------------
// Linear algebra free functions (P2-A) — np.linalg namespace
// ---------------------------------------------------------------------------
exports.linalg = {
    /** Solve a linear system Ax = b. */
    solve(a, b) {
        return (0, loader_js_1.linalgSolve)(a, b);
    },
    /** Compute the matrix inverse. */
    inv(a) {
        return (0, loader_js_1.linalgInv)(a);
    },
    /** Compute the determinant. */
    det(a) {
        return (0, loader_js_1.linalgDet)(a);
    },
    /** Compute the matrix or vector norm. */
    norm(a, ord) {
        return (0, loader_js_1.linalgNorm)(a, ord ?? null);
    },
    /** Singular Value Decomposition. Returns [u, s, vh]. */
    svd(a) {
        return (0, loader_js_1.linalgSvd)(a);
    },
    /** QR decomposition. Returns [q, r]. */
    qr(a) {
        return (0, loader_js_1.linalgQr)(a);
    },
    /** Cholesky decomposition. Returns lower-triangular L. */
    cholesky(a) {
        return (0, loader_js_1.linalgCholesky)(a);
    },
    /** Least-squares solution to Ax = b. */
    lstsq(a, b) {
        return (0, loader_js_1.linalgLstsq)(a, b);
    },
    /** Compute the numerical rank of a matrix. */
    matrix_rank(a, tol) {
        return (0, loader_js_1.linalgMatrixRank)(a, tol ?? null);
    },
    /** Moore-Penrose pseudoinverse. */
    pinv(a) {
        return (0, loader_js_1.linalgPinv)(a);
    },
};
//# sourceMappingURL=api.js.map