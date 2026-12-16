"use strict";
/**
 * Shared implementation seams for the experimental Phase 2 surface.
 *
 * Domain modules may depend on this file, loader bindings, and other low-level
 * utilities, but this module must not depend on a domain module. Keeping these
 * helpers here makes the eventual p2-core compatibility barrel a mechanical
 * re-export instead of another owner of array conversion semantics.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.isNdArrayLike = isNdArrayLike;
exports.toActiveBackend = toActiveBackend;
exports.toActiveBackendAll = toActiveBackendAll;
exports.asNumberArray = asNumberArray;
exports.asDenseF64Data = asDenseF64Data;
exports.flatData = flatData;
exports.makeArray = makeArray;
exports.makeF64Array = makeF64Array;
exports.asNdArray = asNdArray;
exports.product = product;
exports.computeBroadcastShape = computeBroadcastShape;
exports.transposeWithAxes = transposeWithAxes;
exports.parseInteger = parseInteger;
exports.checkedNonnegativeIntegerSum = checkedNonnegativeIntegerSum;
exports.checkedIntegerSum = checkedIntegerSum;
exports.canCast = canCast;
exports.normalizeAxis = normalizeAxis;
exports.normalizeInsertAxis = normalizeInsertAxis;
exports.cStrides = cStrides;
exports.unflattenIndex = unflattenIndex;
exports.flatIndex = flatIndex;
const allocation_guards_js_1 = require("./allocation-guards.js");
const experimental_dtype_policy_js_1 = require("./experimental-dtype-policy.js");
const ndarray_lite_js_1 = require("./ndarray-lite.js");
const loader_js_1 = require("./loader.js");
const nested_array_js_1 = require("./nested-array.js");
function isNdArrayLike(value) {
    if (value instanceof loader_js_1.NdArray)
        return true;
    if ((0, ndarray_lite_js_1.isNdArrayLite)(value))
        return true;
    return false;
}
/** Promote an experimental array to whichever adapter is currently active. */
function toActiveBackend(a) {
    return (0, ndarray_lite_js_1.promote)(a);
}
/** Promote an experimental array collection to the currently active adapter. */
function toActiveBackendAll(arrays) {
    return (0, ndarray_lite_js_1.promoteAll)(arrays);
}
function asNumberArray(v) {
    return Array.isArray(v) ? v : Array.from(v);
}
function asDenseF64Data(a) {
    if ((0, ndarray_lite_js_1.isNdArrayLite)(a)) {
        return a.toF64TypedArray();
    }
    if (typeof a.toF64View === 'function') {
        const view = a.toF64View();
        if (view instanceof Float64Array && view.length === a.size)
            return view;
    }
    return a.toF64Array();
}
function flatData(a) {
    return asNumberArray(a.toF64Array());
}
function makeArray(data, shape, dtype) {
    return (0, loader_js_1.array)(Array.from(data), Array.from(shape), dtype ?? null);
}
/** Create an active-backend array from Float64Array data. */
function makeF64Array(data, shape) {
    return (0, loader_js_1.array)(Array.from(data), Array.from(shape), 'float64');
}
function asNdArray(input, dtype) {
    if (isNdArrayLike(input)) {
        const active = toActiveBackend(input);
        if (dtype === undefined || String(active.dtype) === String(dtype))
            return active;
        return active.astype(String(dtype));
    }
    const { flat, shape } = (0, nested_array_js_1.inferShapeAndFlatten)(input);
    return makeArray(flat, shape, dtype ?? 'float64');
}
function product(shape) {
    return (0, allocation_guards_js_1.checkedShapeProduct)(shape, 'shape product');
}
function computeBroadcastShape(shapeA, shapeB) {
    (0, allocation_guards_js_1.validateShapeVector)(shapeA, 'shape');
    (0, allocation_guards_js_1.validateShapeVector)(shapeB, 'shape');
    const ndim = Math.max(shapeA.length, shapeB.length);
    const out = new Array(ndim);
    for (let i = 0; i < ndim; i++) {
        const a = i < ndim - shapeA.length ? 1 : shapeA[i - (ndim - shapeA.length)];
        const b = i < ndim - shapeB.length ? 1 : shapeB[i - (ndim - shapeB.length)];
        if (a === b)
            out[i] = a;
        else if (a === 1)
            out[i] = b;
        else if (b === 1)
            out[i] = a;
        else
            throw new Error(`shapes [${shapeA}] and [${shapeB}] cannot be broadcast together`);
    }
    return out;
}
function transposeWithAxes(a, axes) {
    const shape = Array.from(a.shape);
    if (axes.length !== shape.length) {
        throw new Error(`transpose axes length ${axes.length} must match ndim ${shape.length}`);
    }
    const seen = new Set();
    for (const axRaw of axes) {
        const ax = normalizeAxis(axRaw, shape.length);
        if (seen.has(ax))
            throw new Error('transpose axes must be a permutation');
        seen.add(ax);
    }
    const normalized = axes.map((axRaw) => normalizeAxis(axRaw, shape.length));
    if (typeof a.transposeAxes === 'function') {
        return a.transposeAxes(normalized);
    }
    const outShape = normalized.map((ax) => shape[ax]);
    const outSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(outShape, 'transpose output');
    const src = flatData(a);
    const out = new Array(outSize);
    for (let flat = 0; flat < outSize; flat++) {
        const outIdx = unflattenIndex(flat, outShape);
        const srcIdx = new Array(shape.length);
        for (let i = 0; i < normalized.length; i++)
            srcIdx[normalized[i]] = outIdx[i];
        out[flat] = src[flatIndex(srcIdx, shape)] ?? 0;
    }
    return makeArray(out, outShape, a.dtype);
}
function parseInteger(value, name) {
    if (!Number.isSafeInteger(value)) {
        throw new Error(`${name} must be a safe integer, got ${value}`);
    }
    return value;
}
function checkedNonnegativeIntegerSum(values, context) {
    let total = 0;
    for (const value of values) {
        if (!Number.isSafeInteger(value) || value < 0) {
            throw new Error(`${context}: counts must be non-negative safe integers`);
        }
        if (total > Number.MAX_SAFE_INTEGER - value) {
            throw new Error(`${context}: count sum exceeds Number.MAX_SAFE_INTEGER`);
        }
        total += value;
    }
    (0, allocation_guards_js_1.checkedJsNumberStagingSize)([total], context);
    return total;
}
function checkedIntegerSum(values, context) {
    let total = 0;
    for (let i = 0; i < values.length; i++) {
        const value = parseInteger(values[i], `${context}[${i}]`);
        const next = total + value;
        if (!Number.isSafeInteger(next)) {
            throw new Error(`${context} sum exceeds the safe-integer range`);
        }
        total = next;
    }
    return total;
}
const DTYPE_RANK = {
    bool: 0,
    int8: 1, uint8: 2,
    int16: 3, uint16: 4,
    int32: 5, uint32: 6,
    int64: 7, uint64: 8,
    float16: 9, float32: 10, float64: 11,
    complex64: 12, complex128: 13,
};
const DTYPE_KIND = {
    bool: 'b',
    int8: 'i', int16: 'i', int32: 'i', int64: 'i',
    uint8: 'u', uint16: 'u', uint32: 'u', uint64: 'u',
    float16: 'f', float32: 'f', float64: 'f',
    complex64: 'c', complex128: 'c',
};
function dtypeKindOrd(kind) {
    switch (kind) {
        case 'b': return 0;
        case 'u': return 1;
        case 'i': return 2;
        case 'f': return 3;
        case 'c': return 4;
        default: return -1;
    }
}
function canCast(from, to, casting = 'safe') {
    if (!(from in DTYPE_RANK) || !(to in DTYPE_RANK))
        return false;
    if (casting === 'unsafe')
        return true;
    if (casting === 'no' || casting === 'equiv')
        return from === to;
    if (casting === 'same_kind') {
        if (from === to)
            return true;
        const kf = dtypeKindOrd(DTYPE_KIND[from]);
        const kt = dtypeKindOrd(DTYPE_KIND[to]);
        return kt >= kf && DTYPE_RANK[to] >= DTYPE_RANK[from];
    }
    if (from === to)
        return true;
    return (0, experimental_dtype_policy_js_1.promoteTypes)(from, to) === to;
}
function normalizeAxis(axis, ndim) {
    if (!Number.isSafeInteger(axis)) {
        throw new Error(`axis must be a safe integer, got ${axis}`);
    }
    const n = axis < 0 ? axis + ndim : axis;
    if (n < 0 || n >= ndim) {
        throw new Error(`axis ${axis} is out of bounds for array of dimension ${ndim}`);
    }
    return n;
}
function normalizeInsertAxis(axis, ndimPlusOne) {
    if (!Number.isSafeInteger(axis)) {
        throw new Error(`axis must be a safe integer, got ${axis}`);
    }
    const n = axis < 0 ? axis + ndimPlusOne : axis;
    if (n < 0 || n > ndimPlusOne - 1) {
        throw new Error(`axis ${axis} is out of bounds for array insertion of dimension ${ndimPlusOne}`);
    }
    return n;
}
function cStrides(shape) {
    const length = (0, allocation_guards_js_1.validateMetadataVectorLength)(shape, 'shape strides');
    if (length === 0)
        return [];
    const strides = new Array(length);
    let stride = 1;
    for (let i = length - 1; i >= 0; i--) {
        const dimension = shape[i];
        if (!Number.isSafeInteger(dimension) || dimension < 0 || dimension > allocation_guards_js_1.INT32_MAX) {
            throw new Error(`shape strides: invalid shape dimension ${dimension} at axis ${i}`);
        }
        strides[i] = stride;
        if (dimension === 0) {
            stride = 0;
            continue;
        }
        if (stride > Math.floor(Number.MAX_SAFE_INTEGER / dimension)) {
            throw new Error(`shape strides: shape product overflow for shape [${shape.join(', ')}]`);
        }
        stride *= dimension;
    }
    return strides;
}
function unflattenIndex(flat, shape) {
    if (shape.length === 0)
        return [];
    const out = new Array(shape.length);
    let rem = flat;
    for (let i = shape.length - 1; i >= 0; i--) {
        const dim = shape[i];
        out[i] = dim === 0 ? 0 : rem % dim;
        rem = dim === 0 ? 0 : Math.floor(rem / dim);
    }
    return out;
}
function flatIndex(indices, shape) {
    const strides = cStrides(shape);
    let out = 0;
    for (let i = 0; i < shape.length; i++)
        out += indices[i] * strides[i];
    return out;
}
//# sourceMappingURL=p2-internal.js.map