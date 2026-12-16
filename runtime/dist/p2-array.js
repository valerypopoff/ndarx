"use strict";
/**
 * Experimental construction and grid helpers.
 *
 * This module owns the construction-oriented slice of the experimental API;
 * p2-core re-exports it as a compatibility barrel for existing deep imports.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.asarray = asarray;
exports.asanyarray = asanyarray;
exports.asarray_chkfinite = asarray_chkfinite;
exports.ascontiguousarray = ascontiguousarray;
exports.asfortranarray = asfortranarray;
exports.requireArray = requireArray;
exports.atleast_1d = atleast_1d;
exports.atleast_2d = atleast_2d;
exports.atleast_3d = atleast_3d;
exports.logspace = logspace;
exports.geomspace = geomspace;
exports.indices = indices;
exports.ix_ = ix_;
exports.ogrid = ogrid;
exports.mgrid = mgrid;
exports.vander = vander;
const allocation_guards_js_1 = require("./allocation-guards.js");
const p2_internal_js_1 = require("./p2-internal.js");
const p2_indexing_js_1 = require("./p2-indexing.js");
function assertFinite(value, name) {
    if (!Number.isFinite(value))
        throw new Error(`${name} must be finite, got ${value}`);
}
function asarray(a, dtype) {
    return (0, p2_internal_js_1.asNdArray)(a, dtype);
}
function asanyarray(a, dtype) {
    return (0, p2_internal_js_1.asNdArray)(a, dtype);
}
function asarray_chkfinite(a, dtype) {
    const arr = (0, p2_internal_js_1.asNdArray)(a, dtype);
    const data = (0, p2_internal_js_1.flatData)(arr);
    for (let i = 0; i < data.length; i++) {
        if (!Number.isFinite(data[i])) {
            throw new Error('array must not contain infs or NaNs');
        }
    }
    return arr;
}
function ascontiguousarray(a, dtype) {
    const arr = (0, p2_internal_js_1.asNdArray)(a, dtype);
    return arr.isCContiguous ? arr : arr.copy();
}
function asfortranarray(a, dtype) {
    const arr = (0, p2_internal_js_1.asNdArray)(a, dtype);
    if (arr.ndim <= 1)
        return arr;
    if (arr.isFContiguous)
        return arr;
    const axes = Array.from({ length: arr.ndim }, (_, i) => arr.ndim - 1 - i);
    return (0, p2_internal_js_1.transposeWithAxes)((0, p2_internal_js_1.transposeWithAxes)(arr, axes).copy(), axes);
}
function requireArray(a, opts = {}) {
    const req = new Set(opts.requirements ?? []);
    if (req.has('F'))
        return asfortranarray(a, opts.dtype);
    return ascontiguousarray(a, opts.dtype);
}
function atleastNd(inputs, ndim) {
    return inputs.map((value) => {
        const arr = (0, p2_internal_js_1.asNdArray)(value);
        if (arr.ndim >= ndim)
            return arr;
        if (ndim === 1)
            return arr.reshape([1]);
        if (ndim === 2) {
            if (arr.ndim === 0)
                return arr.reshape([1, 1]);
            if (arr.ndim === 1)
                return arr.reshape([1, arr.shape[0]]);
            return arr;
        }
        // ndim === 3
        if (arr.ndim === 0)
            return arr.reshape([1, 1, 1]);
        if (arr.ndim === 1)
            return arr.reshape([1, arr.shape[0], 1]);
        if (arr.ndim === 2)
            return arr.reshape([arr.shape[0], arr.shape[1], 1]);
        return arr;
    });
}
function atleast_1d(...arys) {
    const out = atleastNd(arys, 1);
    return out.length === 1 ? out[0] : out;
}
function atleast_2d(...arys) {
    const out = atleastNd(arys, 2);
    return out.length === 1 ? out[0] : out;
}
function atleast_3d(...arys) {
    const out = atleastNd(arys, 3);
    return out.length === 1 ? out[0] : out;
}
function logspace(start, stop, num = 50, endpoint = true, base = 10, dtype = 'float64') {
    assertFinite(start, 'start');
    assertFinite(stop, 'stop');
    assertFinite(base, 'base');
    if (!Number.isInteger(num) || num < 0)
        throw new Error(`num must be a non-negative integer, got ${num}`);
    (0, allocation_guards_js_1.checkedJsNumberStagingSize)([num], 'logspace output');
    const n = endpoint ? num : Math.max(0, num + 1);
    const out = new Array(num);
    if (num === 0)
        return (0, p2_internal_js_1.makeArray)([], [0], dtype);
    if (num === 1)
        return (0, p2_internal_js_1.makeArray)([Math.pow(base, start)], [1], dtype);
    for (let i = 0; i < num; i++) {
        const t = i / (n - 1);
        const e = start + (stop - start) * t;
        out[i] = Math.pow(base, e);
    }
    return (0, p2_internal_js_1.makeArray)(out, [num], dtype);
}
function geomspace(start, stop, num = 50, endpoint = true, dtype = 'float64') {
    assertFinite(start, 'start');
    assertFinite(stop, 'stop');
    if (start === 0 || stop === 0)
        throw new Error('geomspace start and stop must be non-zero');
    if ((start < 0) !== (stop < 0)) {
        throw new Error('geomspace requires start and stop to have the same sign');
    }
    const sign = start < 0 ? -1 : 1;
    const out = logspace(Math.log10(Math.abs(start)), Math.log10(Math.abs(stop)), num, endpoint, 10, dtype);
    if (sign > 0)
        return out;
    return (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.flatData)(out).map((v) => -v), Array.from(out.shape), dtype);
}
function indices(dimensions, dtype = 'int32', sparse = false) {
    for (let i = 0; i < dimensions.length; i++) {
        const d = dimensions[i];
        if (!Number.isInteger(d) || d < 0)
            throw new Error(`dimensions[${i}] must be a non-negative integer`);
    }
    if (sparse) {
        return dimensions.map((d, axis) => {
            (0, allocation_guards_js_1.checkedJsNumberStagingSize)([d], `indices sparse axis ${axis}`);
            const vals = Array.from({ length: d }, (_, i) => i);
            const shape = new Array(dimensions.length).fill(1);
            shape[axis] = d;
            return (0, p2_internal_js_1.makeArray)(vals, [d], dtype).reshape(shape);
        });
    }
    const outShape = [dimensions.length, ...dimensions];
    const gridSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(outShape, 'indices output');
    const grid = new Array(gridSize).fill(0);
    const total = (0, allocation_guards_js_1.checkedShapeProduct)(dimensions, 'indices dimensions');
    for (let flat = 0; flat < total; flat++) {
        const idx = (0, p2_internal_js_1.unflattenIndex)(flat, dimensions);
        for (let axis = 0; axis < dimensions.length; axis++) {
            const outFlat = axis * total + flat;
            grid[outFlat] = idx[axis];
        }
    }
    return (0, p2_internal_js_1.makeArray)(grid, outShape, dtype);
}
function ix_(...args) {
    if (args.length === 0)
        return [];
    return args.map((arg, axis) => {
        const arr = Array.isArray(arg) ? (0, p2_internal_js_1.makeArray)(arg, [arg.length], 'int32') : arg;
        if (arr.ndim !== 1)
            throw new Error(`ix_ inputs must be 1-D, got ${arr.ndim}-D at argument ${axis}`);
        const shape = new Array(args.length).fill(1);
        shape[axis] = arr.shape[0];
        return arr.reshape(shape);
    });
}
function parseGridSlice(spec) {
    if (Array.isArray(spec)) {
        const [start, stop, step = 1] = spec;
        if (!Number.isFinite(start) || !Number.isFinite(stop) || !Number.isFinite(step) || step === 0) {
            throw new Error('grid slice tuple expects finite (start, stop, step!=0)');
        }
        return [start, stop, step];
    }
    const parts = spec.split(':').map((s) => s.trim());
    if (parts.length < 2 || parts.length > 3)
        throw new Error(`invalid slice spec '${spec}'`);
    const start = Number(parts[0]);
    const stop = Number(parts[1]);
    const step = parts.length === 3 && parts[2].length > 0 ? Number(parts[2]) : 1;
    if (!Number.isFinite(start) || !Number.isFinite(stop) || !Number.isFinite(step) || step === 0) {
        throw new Error(`invalid numeric slice spec '${spec}'`);
    }
    return [start, stop, step];
}
function buildGridVector(start, stop, step) {
    const rawLength = (stop - start) / step;
    const length = rawLength > 0 ? Math.ceil(rawLength) : 0;
    const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)([length], 'grid vector output');
    const out = new Array(size);
    for (let i = 0; i < size; i++)
        out[i] = start + i * step;
    return out;
}
function ogrid(...specs) {
    const vectors = specs.map((s) => {
        const [start, stop, step] = parseGridSlice(s);
        return buildGridVector(start, stop, step);
    });
    return ix_(...vectors);
}
function mgrid(...specs) {
    const vectors = specs.map((s) => {
        const [start, stop, step] = parseGridSlice(s);
        const values = buildGridVector(start, stop, step);
        return (0, p2_internal_js_1.makeArray)(values, [values.length], 'float64');
    });
    return meshgridIJ(...vectors);
}
function meshgridIJ(...xi) {
    if (xi.length === 0)
        return [];
    const vectors = xi.map((a) => (0, p2_internal_js_1.flatData)(a));
    const outShape = vectors.map((v) => v.length);
    const outSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(outShape, 'mgrid output');
    const results = [];
    for (let dim = 0; dim < xi.length; dim++) {
        const data = new Array(outSize);
        for (let flat = 0; flat < outSize; flat++) {
            const idx = (0, p2_internal_js_1.unflattenIndex)(flat, outShape);
            data[flat] = vectors[dim][idx[dim]];
        }
        results.push((0, p2_internal_js_1.makeArray)(data, outShape, 'float64'));
    }
    return results;
}
function vander(x, N, increasing = false) {
    const vals = (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)(x));
    const cols = N ?? vals.length;
    if (!Number.isInteger(cols) || cols < 0)
        throw new Error(`N must be a non-negative integer, got ${cols}`);
    const outSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)([vals.length, cols], 'vander output');
    const out = new Array(outSize);
    for (let r = 0; r < vals.length; r++) {
        for (let c = 0; c < cols; c++) {
            const p = increasing ? c : (cols - 1 - c);
            out[r * cols + c] = Math.pow(vals[r], p);
        }
    }
    return (0, p2_internal_js_1.makeArray)(out, [vals.length, cols], x.dtype);
}
//# sourceMappingURL=p2-array.js.map