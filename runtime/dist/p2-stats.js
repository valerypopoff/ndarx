"use strict";
/**
 * Experimental statistics, reduction, histogram, and sorting helpers.
 *
 * This module owns the statistics domain. p2-core keeps compatibility
 * re-exports so historical deep imports retain their identity.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.unique = unique;
exports.uniqueWithIndices = uniqueWithIndices;
exports.quantile = quantile;
exports.percentile = percentile;
exports.nanquantile = nanquantile;
exports.nanpercentile = nanpercentile;
exports.nanmedian = nanmedian;
exports.nanvar = nanvar;
exports.nanstd = nanstd;
exports.nanprod = nanprod;
exports.nancumsum = nancumsum;
exports.nancumprod = nancumprod;
exports.histogram = histogram;
exports.histogram_bin_edges = histogram_bin_edges;
exports.cov = cov;
exports.corrcoef = corrcoef;
exports.any = any;
exports.all = all;
exports.countNonzero = countNonzero;
exports.ptp = ptp;
exports.nanargmin = nanargmin;
exports.nanargmax = nanargmax;
exports.average = average;
exports.anyWithAxis = anyWithAxis;
exports.allWithAxis = allWithAxis;
exports.countNonzeroWithAxis = countNonzeroWithAxis;
exports.ptpWithAxis = ptpWithAxis;
exports.nanargminWithAxis = nanargminWithAxis;
exports.nanargmaxWithAxis = nanargmaxWithAxis;
exports.averageWithAxis = averageWithAxis;
exports.bincount = bincount;
exports.digitize = digitize;
exports.histogram2d = histogram2d;
exports.histogramdd = histogramdd;
exports.partition = partition;
exports.argpartition = argpartition;
exports.lexsort = lexsort;
exports.sortComplex = sortComplex;
const p2_internal_js_1 = require("./p2-internal.js");
const allocation_guards_js_1 = require("./allocation-guards.js");
const loader_js_1 = require("./loader.js");
const p2_indexing_js_1 = require("./p2-indexing.js");
const p2_stats_internal_js_1 = require("./p2-stats-internal.js");
function totalCmp(a, b) {
    const aNan = Number.isNaN(a);
    const bNan = Number.isNaN(b);
    if (aNan && bNan)
        return 0;
    if (aNan)
        return 1;
    if (bNan)
        return -1;
    if (Object.is(a, -0) && Object.is(b, 0))
        return -1;
    if (Object.is(a, 0) && Object.is(b, -0))
        return 1;
    return a < b ? -1 : a > b ? 1 : 0;
}
function numKey(v) {
    if (Number.isNaN(v))
        return 'NaN';
    if (v === 0)
        return '0';
    return String(v);
}
function validateFiniteRange(range, context) {
    if (!range || range.length !== 2 || !Number.isFinite(range[0]) || !Number.isFinite(range[1])) {
        throw new Error(`${context} must contain exactly two finite bounds`);
    }
}
function uniqueAxis(a, axis) {
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, a.ndim);
    const moved = (0, p2_indexing_js_1.moveaxis)(a, ax, 0);
    const sliceCount = moved.shape[0];
    const tailShape = Array.from(moved.shape.slice(1));
    const sliceSize = (0, p2_internal_js_1.product)(tailShape);
    const src = (0, p2_internal_js_1.flatData)(moved);
    const first = new Map();
    const rank = new Map();
    const order = [];
    const inverse = new Array(sliceCount);
    for (let i = 0; i < sliceCount; i++) {
        const row = src.slice(i * sliceSize, (i + 1) * sliceSize);
        const key = JSON.stringify(row.map((v) => (Number.isNaN(v) ? 'NaN' : v)));
        const cur = first.get(key);
        if (!cur) {
            first.set(key, { index: i, count: 1, value: row });
            const nextRank = order.length;
            order.push(key);
            rank.set(key, nextRank);
            inverse[i] = nextRank;
        }
        else {
            cur.count += 1;
            inverse[i] = rank.get(key);
        }
    }
    const valuesFlat = [];
    const indices = [];
    const counts = [];
    for (const key of order) {
        const cur = first.get(key);
        valuesFlat.push(...cur.value);
        indices.push(cur.index);
        counts.push(cur.count);
    }
    const valuesMoved = (0, p2_internal_js_1.makeArray)(valuesFlat, [order.length, ...tailShape], a.dtype);
    return {
        values: (0, p2_indexing_js_1.moveaxis)(valuesMoved, 0, ax),
        indices: (0, p2_internal_js_1.makeArray)(indices, [indices.length], 'int32'),
        inverse: (0, p2_internal_js_1.makeArray)(inverse, [inverse.length], 'int32'),
        counts: (0, p2_internal_js_1.makeArray)(counts, [counts.length], 'int32'),
    };
}
function unique(a, opts = {}) {
    const full = opts.axis === undefined
        ? uniqueWithIndices(a)
        : uniqueAxis(a, opts.axis);
    const anyFlags = opts.return_index || opts.return_inverse || opts.return_counts;
    if (!anyFlags)
        return full.values;
    return {
        values: full.values,
        ...(opts.return_index ? { indices: full.indices } : {}),
        ...(opts.return_inverse ? { inverse: full.inverse } : {}),
        ...(opts.return_counts ? { counts: full.counts } : {}),
    };
}
function uniqueWithIndices(a) {
    const src = (0, p2_internal_js_1.flatData)(a);
    const first = new Map();
    for (let i = 0; i < src.length; i++) {
        const v = src[i];
        const k = numKey(v);
        const cur = first.get(k);
        if (!cur)
            first.set(k, { value: v, first: i, count: 1 });
        else
            cur.count += 1;
    }
    const entries = Array.from(first.values()).sort((x, y) => totalCmp(x.value, y.value));
    const rank = new Map();
    entries.forEach((e, i) => rank.set(numKey(e.value), i));
    const values = entries.map((e) => e.value);
    const indices = entries.map((e) => e.first);
    const counts = entries.map((e) => e.count);
    const inverse = src.map((v) => rank.get(numKey(v)) ?? 0);
    return {
        values: (0, p2_internal_js_1.makeArray)(values, [values.length], a.dtype),
        indices: (0, p2_internal_js_1.makeArray)(indices, [indices.length], 'int32'),
        inverse: (0, p2_internal_js_1.makeArray)(inverse, [inverse.length], 'int32'),
        counts: (0, p2_internal_js_1.makeArray)(counts, [counts.length], 'int32'),
    };
}
// ---------------------------------------------------------------------------
// Statistics completeness
// ---------------------------------------------------------------------------
function quantile1d(values, q) {
    validateQuantile(q);
    if (values.length === 0)
        return Number.NaN;
    if (values.some((value) => Number.isNaN(value)))
        return Number.NaN;
    const sorted = Array.from(values).sort(totalCmp);
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    if (lo === hi)
        return sorted[lo];
    const t = pos - lo;
    return sorted[lo] * (1 - t) + sorted[hi] * t;
}
function validateQuantiles(qVals) {
    for (const q of qVals)
        validateQuantile(q);
}
function validateQuantile(q) {
    if (!Number.isFinite(q) || q < 0 || q > 1) {
        throw new Error(`quantile q must be in [0, 1], got ${q}`);
    }
}
function quantileAxis(a, qVals, axis) {
    const hasNaN = (0, p2_internal_js_1.flatData)(a).some((value) => Number.isNaN(value));
    if (!hasNaN && typeof loader_js_1.kernelQuantileAxis === 'function') {
        const nativeOut = (0, loader_js_1.kernelQuantileAxis)((0, p2_internal_js_1.toActiveBackend)(a), Array.from(qVals), axis, false);
        if (qVals.length === 1) {
            const ax = (0, p2_internal_js_1.normalizeAxis)(axis, a.ndim);
            const shape = Array.from(a.shape);
            const outShape = shape.slice(0, ax).concat(shape.slice(ax + 1));
            return nativeOut.reshape(outShape);
        }
        return nativeOut;
    }
    const shape = Array.from(a.shape);
    const ndim = shape.length;
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, ndim);
    const axisLen = shape[ax];
    const outerShape = shape.slice(0, ax).concat(shape.slice(ax + 1));
    const outerSize = (0, p2_internal_js_1.product)(outerShape);
    const qCount = qVals.length;
    const outShape = qCount === 1 ? outerShape : [qCount, ...outerShape];
    const outData = new Array((0, p2_internal_js_1.product)(outShape));
    const src = (0, p2_internal_js_1.flatData)(a);
    for (let outerFlat = 0; outerFlat < outerSize; outerFlat++) {
        const outerIdx = (0, p2_internal_js_1.unflattenIndex)(outerFlat, outerShape);
        const vals = new Array(axisLen);
        for (let k = 0; k < axisLen; k++) {
            const full = new Array(ndim);
            let oi = 0;
            for (let d = 0; d < ndim; d++) {
                if (d === ax)
                    full[d] = k;
                else
                    full[d] = outerIdx[oi++];
            }
            vals[k] = src[(0, p2_internal_js_1.flatIndex)(full, shape)];
        }
        for (let qi = 0; qi < qCount; qi++) {
            const val = quantile1d(vals, qVals[qi]);
            if (qCount === 1)
                outData[outerFlat] = val;
            else
                outData[qi * outerSize + outerFlat] = val;
        }
    }
    return (0, p2_internal_js_1.makeArray)(outData, outShape, 'float64');
}
function quantile(a, q, axis) {
    const qVals = Array.isArray(q) ? q.slice() : [q];
    validateQuantiles(qVals);
    const hasNaN = (0, p2_internal_js_1.flatData)(a).some((value) => Number.isNaN(value));
    if (!hasNaN && typeof loader_js_1.kernelQuantileAll === 'function' && axis === undefined) {
        const nativeOut = (0, loader_js_1.kernelQuantileAll)((0, p2_internal_js_1.toActiveBackend)(a), qVals, false);
        if (Array.isArray(q))
            return nativeOut;
        return nativeOut.item([0]);
    }
    if (axis === undefined) {
        const src = (0, p2_internal_js_1.flatData)(a);
        const out = qVals.map((qq) => quantile1d(src, qq));
        if (Array.isArray(q))
            return (0, p2_internal_js_1.makeArray)(out, [out.length], 'float64');
        return out[0];
    }
    return quantileAxis(a, qVals, axis);
}
function percentile(a, q, axis) {
    if (Array.isArray(q))
        return quantile(a, q.map((v) => v / 100), axis);
    return quantile(a, q / 100, axis);
}
function nanFiltered(values) {
    return values.filter((v) => !Number.isNaN(v));
}
function nanQuantile1d(values, q) {
    return quantile1d(nanFiltered(values), q);
}
function normalizeAxes(axis, ndim) {
    if (axis === undefined)
        return [];
    const list = Array.isArray(axis) ? axis : [axis];
    const normalized = list.map((ax) => (0, p2_internal_js_1.normalizeAxis)(ax, ndim));
    const unique = new Set(normalized);
    if (unique.size !== normalized.length)
        throw new Error('axis entries must be unique');
    return normalized.sort((a0, b0) => a0 - b0);
}
function reduceNaNAlongAxes(a, axes, keepdims, reducer) {
    const shape = Array.from(a.shape);
    const reduceSet = new Set(axes);
    const keptAxes = Array.from({ length: shape.length }, (_, i) => i).filter((i) => !reduceSet.has(i));
    const keptShape = keptAxes.map((i) => shape[i]);
    const outShape = keepdims
        ? shape.map((d, i) => (reduceSet.has(i) ? 1 : d))
        : keptShape;
    const outData = new Array((0, p2_internal_js_1.product)(outShape));
    const src = (0, p2_internal_js_1.flatData)(a);
    const reduceShape = axes.map((i) => shape[i]);
    // `product([])` is one for a scalar, while any explicit zero-length axis
    // stays zero. Do not manufacture a phantom element for either case.
    const reduceSize = (0, p2_internal_js_1.product)(reduceShape);
    const keptSize = (0, p2_internal_js_1.product)(keptShape);
    for (let keptFlat = 0; keptFlat < keptSize; keptFlat++) {
        const keptIdx = keptShape.length > 0 ? (0, p2_internal_js_1.unflattenIndex)(keptFlat, keptShape) : [];
        const slice = new Array(reduceSize);
        for (let rFlat = 0; rFlat < reduceSize; rFlat++) {
            const rIdx = reduceShape.length > 0 ? (0, p2_internal_js_1.unflattenIndex)(rFlat, reduceShape) : [];
            const full = new Array(shape.length);
            let kPtr = 0;
            let rPtr = 0;
            for (let d = 0; d < shape.length; d++) {
                full[d] = reduceSet.has(d) ? rIdx[rPtr++] : keptIdx[kPtr++];
            }
            slice[rFlat] = src[(0, p2_internal_js_1.flatIndex)(full, shape)];
        }
        outData[keptFlat] = reducer(slice);
    }
    return (0, p2_internal_js_1.makeArray)(outData, outShape, 'float64');
}
function nanVar1d(values, ddof) {
    const filtered = nanFiltered(values);
    const n = filtered.length;
    if (n === 0)
        return Number.NaN;
    const denom = n - ddof;
    if (!(denom > 0))
        return Number.NaN;
    const mean = filtered.reduce((acc, v) => acc + v, 0) / n;
    let acc = 0;
    for (const v of filtered) {
        const d = v - mean;
        acc += d * d;
    }
    return acc / denom;
}
function nanVarSingleton(value, ddof) {
    if (Number.isNaN(value))
        return Number.NaN;
    if (!(1 - ddof > 0) || !Number.isFinite(value))
        return Number.NaN;
    return 0;
}
function nanquantile(a, q, axis) {
    const qVals = Array.isArray(q) ? q.slice() : [q];
    validateQuantiles(qVals);
    // An empty q is valid and must retain a leading zero-length quantile axis.
    // Handle it before optional native dispatch so native and Wasm/JS agree.
    if (qVals.length === 0) {
        if (axis === undefined)
            return (0, p2_internal_js_1.makeArray)([], [0], 'float64');
        const ax = (0, p2_internal_js_1.normalizeAxis)(axis, a.ndim);
        const shape = Array.from(a.shape);
        return (0, p2_internal_js_1.makeArray)([], [0, ...shape.slice(0, ax), ...shape.slice(ax + 1)], 'float64');
    }
    if (typeof loader_js_1.kernelQuantileAll === 'function' && axis === undefined) {
        const nativeOut = (0, loader_js_1.kernelQuantileAll)((0, p2_internal_js_1.toActiveBackend)(a), qVals, true);
        if (Array.isArray(q))
            return nativeOut;
        return nativeOut.item([0]);
    }
    if (typeof loader_js_1.kernelQuantileAxis === 'function' && axis !== undefined) {
        const nativeOut = (0, loader_js_1.kernelQuantileAxis)((0, p2_internal_js_1.toActiveBackend)(a), qVals, axis, true);
        if (qVals.length === 1) {
            const ax = (0, p2_internal_js_1.normalizeAxis)(axis, a.ndim);
            const shape = Array.from(a.shape);
            const outShape = shape.slice(0, ax).concat(shape.slice(ax + 1));
            return nativeOut.reshape(outShape);
        }
        return nativeOut;
    }
    if (axis === undefined) {
        const src = (0, p2_internal_js_1.flatData)(a);
        const out = qVals.map((qq) => nanQuantile1d(src, qq));
        if (Array.isArray(q))
            return (0, p2_internal_js_1.makeArray)(out, [out.length], 'float64');
        return out[0];
    }
    const qCount = qVals.length;
    if (qCount === 1) {
        return reduceNaNAlongAxes(a, [(0, p2_internal_js_1.normalizeAxis)(axis, a.ndim)], false, (slice) => (nanQuantile1d(slice, qVals[0])));
    }
    const shape = Array.from(a.shape);
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, shape.length);
    const outShape = shape.slice(0, ax).concat(shape.slice(ax + 1));
    const outerSize = (0, p2_internal_js_1.product)(outShape);
    const out = new Array(qCount * outerSize);
    const src = (0, p2_internal_js_1.flatData)(a);
    for (let outer = 0; outer < outerSize; outer++) {
        const outerIdx = outShape.length > 0 ? (0, p2_internal_js_1.unflattenIndex)(outer, outShape) : [];
        const vals = new Array(shape[ax]);
        for (let i = 0; i < shape[ax]; i++) {
            const full = new Array(shape.length);
            let o = 0;
            for (let d = 0; d < shape.length; d++) {
                full[d] = d === ax ? i : outerIdx[o++];
            }
            vals[i] = src[(0, p2_internal_js_1.flatIndex)(full, shape)];
        }
        for (let qi = 0; qi < qCount; qi++) {
            out[qi * outerSize + outer] = nanQuantile1d(vals, qVals[qi]);
        }
    }
    return (0, p2_internal_js_1.makeArray)(out, [qCount, ...outShape], 'float64');
}
function nanpercentile(a, q, axis) {
    if (Array.isArray(q))
        return nanquantile(a, q.map((v) => v / 100), axis);
    return nanquantile(a, q / 100, axis);
}
function nanmedian(a, axis) {
    return nanquantile(a, 0.5, axis);
}
function nanvar(a, opts = {}) {
    const ddof = opts.ddof ?? 0;
    if (!Number.isFinite(ddof))
        throw new Error(`ddof must be finite, got ${ddof}`);
    const axes = normalizeAxes(opts.axis, a.ndim);
    if (opts.axis === undefined)
        return nanVar1d((0, p2_internal_js_1.flatData)(a), ddof);
    if (axes.length === 0) {
        const result = (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.flatData)(a).map((value) => nanVarSingleton(value, ddof)), Array.from(a.shape), 'float64');
        if (!opts.out)
            return result;
        (0, p2_indexing_js_1.copyto)(opts.out, result, { casting: 'unsafe' });
        return opts.out;
    }
    const reduced = reduceNaNAlongAxes(a, axes, opts.keepdims ?? false, (slice) => nanVar1d(slice, ddof));
    if (!opts.out)
        return reduced;
    (0, p2_indexing_js_1.copyto)(opts.out, reduced, { casting: 'unsafe' });
    return opts.out;
}
function nanstd(a, opts = {}) {
    const v = nanvar(a, opts);
    if (typeof v === 'number')
        return Math.sqrt(v);
    const data = (0, p2_internal_js_1.flatData)(v).map((x) => Math.sqrt(x));
    const result = (0, p2_internal_js_1.makeArray)(data, Array.from(v.shape), 'float64');
    if (!opts.out)
        return result;
    (0, p2_indexing_js_1.copyto)(opts.out, result, { casting: 'unsafe' });
    return opts.out;
}
function nanprod(a, opts = {}) {
    const axes = normalizeAxes(opts.axis, a.ndim);
    const reducer = (slice) => {
        let acc = 1;
        for (const v of slice)
            acc *= Number.isNaN(v) ? 1 : v;
        return acc;
    };
    if (opts.axis === undefined) {
        if (opts.out) {
            throw new Error('nanprod(..., { out }) requires an axis reduction (array result)');
        }
        return reducer((0, p2_internal_js_1.flatData)(a));
    }
    if (axes.length === 0) {
        const result = (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.flatData)(a).map((value) => Number.isNaN(value) ? 1 : value), Array.from(a.shape), 'float64');
        if (!opts.out)
            return result;
        (0, p2_indexing_js_1.copyto)(opts.out, result, { casting: 'unsafe' });
        return opts.out;
    }
    const reduced = reduceNaNAlongAxes(a, axes, opts.keepdims ?? false, reducer);
    if (!opts.out)
        return reduced;
    (0, p2_indexing_js_1.copyto)(opts.out, reduced, { casting: 'unsafe' });
    return opts.out;
}
function nanCumCore(a, axis, op) {
    const shape = Array.from(a.shape);
    const src = (0, p2_internal_js_1.flatData)(a);
    if (axis === null || axis === undefined) {
        const out = new Array(src.length);
        let acc = op === 'sum' ? 0 : 1;
        for (let i = 0; i < src.length; i++) {
            const v = src[i];
            if (op === 'sum')
                acc += Number.isNaN(v) ? 0 : v;
            else
                acc *= Number.isNaN(v) ? 1 : v;
            out[i] = acc;
        }
        return (0, p2_internal_js_1.makeArray)(out, shape, 'float64');
    }
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, shape.length);
    const axisLen = shape[ax];
    const out = new Array(src.length);
    const outerShape = [...shape.slice(0, ax), ...shape.slice(ax + 1)];
    const outerSize = (0, p2_internal_js_1.product)(outerShape);
    for (let outer = 0; outer < outerSize; outer++) {
        const outerIdx = outerShape.length > 0 ? (0, p2_internal_js_1.unflattenIndex)(outer, outerShape) : [];
        let acc = op === 'sum' ? 0 : 1;
        for (let k = 0; k < axisLen; k++) {
            const full = [...outerIdx.slice(0, ax), k, ...outerIdx.slice(ax)];
            const fi = (0, p2_internal_js_1.flatIndex)(full, shape);
            const v = src[fi];
            if (op === 'sum')
                acc += Number.isNaN(v) ? 0 : v;
            else
                acc *= Number.isNaN(v) ? 1 : v;
            out[fi] = acc;
        }
    }
    return (0, p2_internal_js_1.makeArray)(out, shape, 'float64');
}
function nancumsum(a, opts = {}) {
    const result = nanCumCore(a, opts.axis ?? null, 'sum');
    if (!opts.out)
        return result;
    (0, p2_indexing_js_1.copyto)(opts.out, result, { casting: 'unsafe' });
    return opts.out;
}
function nancumprod(a, opts = {}) {
    const result = nanCumCore(a, opts.axis ?? null, 'prod');
    if (!opts.out)
        return result;
    (0, p2_indexing_js_1.copyto)(opts.out, result, { casting: 'unsafe' });
    return opts.out;
}
function histogram(a, bins = 10, range) {
    if (range !== undefined)
        validateFiniteRange(range, 'histogram range');
    let numericEdgeCount;
    if (typeof bins === 'number') {
        if (!Number.isSafeInteger(bins) || bins <= 0) {
            throw new Error(`bins must be a positive safe integer, got ${bins}`);
        }
        numericEdgeCount = (0, allocation_guards_js_1.checkedJsNumberStagingSize)([bins + 1], 'histogram edges');
    }
    else {
        if (bins.length < 2)
            throw new Error('bins array must have at least two edges');
        (0, allocation_guards_js_1.checkedJsNumberStagingSize)([bins.length], 'histogram edges');
        for (let i = 0; i < bins.length; i++) {
            if (!Number.isFinite(bins[i])) {
                throw new Error(`bins must contain finite edges, got bins[${i}]=${bins[i]}`);
            }
            if (i > 0 && bins[i] <= bins[i - 1]) {
                throw new Error('bins must increase monotonically');
            }
        }
    }
    const src = (0, p2_internal_js_1.flatData)(a).filter((v) => Number.isFinite(v));
    let edges;
    if (typeof bins === 'number') {
        const [dataMin, dataMax] = (0, p2_stats_internal_js_1.minMaxNumbers)(src, 0, 1);
        const [lo, hi] = range ?? [dataMin, dataMax];
        if (!(hi > lo))
            throw new Error(`histogram range must satisfy max > min, got [${lo}, ${hi}]`);
        edges = new Array(numericEdgeCount);
        const step = (hi - lo) / bins;
        for (let i = 0; i <= bins; i++)
            edges[i] = lo + i * step;
    }
    else {
        edges = bins.slice();
    }
    if (typeof loader_js_1.kernelHistogramFromEdges === 'function') {
        return {
            hist: (0, loader_js_1.kernelHistogramFromEdges)((0, p2_internal_js_1.toActiveBackend)(a), edges.slice()),
            edges: (0, p2_internal_js_1.makeArray)(edges, [edges.length], 'float64'),
        };
    }
    const counts = new Array(edges.length - 1).fill(0);
    for (const v of src) {
        if (v < edges[0] || v > edges[edges.length - 1])
            continue;
        if (v === edges[edges.length - 1]) {
            counts[counts.length - 1] += 1;
            continue;
        }
        let loIdx = 0;
        let hiIdx = edges.length - 1;
        while (loIdx + 1 < hiIdx) {
            const mid = (loIdx + hiIdx) >> 1;
            if (v >= edges[mid])
                loIdx = mid;
            else
                hiIdx = mid;
        }
        counts[loIdx] += 1;
    }
    return {
        hist: (0, p2_internal_js_1.makeArray)(counts, [counts.length], 'int32'),
        edges: (0, p2_internal_js_1.makeArray)(edges, [edges.length], 'float64'),
    };
}
function stdUnbiased(values) {
    if (values.length <= 1)
        return 0;
    const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
    let varAcc = 0;
    for (const v of values) {
        const d = v - mean;
        varAcc += d * d;
    }
    return Math.sqrt(varAcc / (values.length - 1));
}
function histogram_bin_edges(a, bins = 10, range) {
    if (range !== undefined)
        validateFiniteRange(range, 'histogram_bin_edges range');
    const data = (0, p2_internal_js_1.flatData)(a).filter((v) => Number.isFinite(v));
    const [dataMin, dataMax] = (0, p2_stats_internal_js_1.minMaxNumbers)(data, 0, 1);
    const [lo, hi] = range ?? [dataMin, dataMax];
    if (!(hi >= lo))
        throw new Error(`histogram_bin_edges range must satisfy max >= min, got [${lo}, ${hi}]`);
    if (Array.isArray(bins)) {
        if (bins.length < 2)
            throw new Error('bins array must have at least two edges');
        for (let i = 1; i < bins.length; i++) {
            if (bins[i] < bins[i - 1])
                throw new Error('bins must increase monotonically');
        }
        return (0, p2_internal_js_1.makeArray)(bins.slice(), [bins.length], 'float64');
    }
    const n = data.length;
    let nbins;
    if (typeof bins === 'number') {
        if (!Number.isInteger(bins) || bins <= 0)
            throw new Error(`bins must be a positive integer, got ${bins}`);
        nbins = bins;
    }
    else {
        if (n <= 1 || hi === lo)
            nbins = 1;
        else if (bins === 'sturges')
            nbins = Math.ceil(Math.log2(n)) + 1;
        else if (bins === 'sqrt')
            nbins = Math.ceil(Math.sqrt(n));
        else if (bins === 'rice')
            nbins = Math.ceil(2 * Math.cbrt(n));
        else if (bins === 'scott') {
            const w = 3.5 * stdUnbiased(data) / Math.cbrt(n);
            nbins = w > 0 ? Math.ceil((hi - lo) / w) : 1;
        }
        else if (bins === 'fd' || bins === 'auto') {
            const q = quantile1d(data, 0.75) - quantile1d(data, 0.25);
            const w = q > 0 ? (2 * q) / Math.cbrt(n) : 0;
            const fdBins = w > 0 ? Math.ceil((hi - lo) / w) : 1;
            if (bins === 'fd')
                nbins = fdBins;
            else {
                const sturges = Math.ceil(Math.log2(n)) + 1;
                nbins = Math.max(fdBins, sturges);
            }
        }
        else {
            throw new Error(`unsupported bins strategy '${bins}'`);
        }
    }
    nbins = Math.max(1, nbins);
    const edgeCount = (0, allocation_guards_js_1.checkedJsNumberStagingSize)([nbins + 1], 'histogram_bin_edges output');
    const edges = new Array(edgeCount);
    const step = nbins > 0 ? (hi - lo) / nbins : 0;
    for (let i = 0; i <= nbins; i++)
        edges[i] = lo + i * step;
    if (edges.length > 0)
        edges[edges.length - 1] = hi;
    return (0, p2_internal_js_1.makeArray)(edges, [edges.length], 'float64');
}
function toVariables(m, rowvar) {
    if (m.ndim === 1)
        return [(0, p2_internal_js_1.flatData)(m)];
    if (m.ndim !== 2)
        throw new Error(`expected 1-D or 2-D array, got ${m.ndim}-D`);
    const [rows, cols] = m.shape;
    const src = (0, p2_internal_js_1.flatData)(m);
    const out = [];
    if (rowvar) {
        for (let r = 0; r < rows; r++) {
            const row = new Array(cols);
            for (let c = 0; c < cols; c++)
                row[c] = src[r * cols + c];
            out.push(row);
        }
    }
    else {
        for (let c = 0; c < cols; c++) {
            const col = new Array(rows);
            for (let r = 0; r < rows; r++)
                col[r] = src[r * cols + c];
            out.push(col);
        }
    }
    return out;
}
function cov(m, y, rowvar = true, ddof = 1) {
    const vars = toVariables(m, rowvar);
    if (y)
        vars.push(...toVariables(y, rowvar));
    if (vars.length === 0)
        return (0, p2_internal_js_1.makeArray)([], [0, 0], 'float64');
    const nObs = vars[0].length;
    for (const v of vars) {
        if (v.length !== nObs)
            throw new Error('all variables must have the same number of observations');
    }
    const denom = nObs - ddof;
    const means = vars.map((v) => v.reduce((acc, x) => acc + x, 0) / nObs);
    const out = new Array(vars.length * vars.length);
    for (let i = 0; i < vars.length; i++) {
        for (let j = 0; j < vars.length; j++) {
            let s = 0;
            for (let k = 0; k < nObs; k++)
                s += (vars[i][k] - means[i]) * (vars[j][k] - means[j]);
            out[i * vars.length + j] = denom > 0 ? s / denom : Number.NaN;
        }
    }
    return (0, p2_internal_js_1.makeArray)(out, [vars.length, vars.length], 'float64');
}
function corrcoef(x, y) {
    const c = cov(x, y, true, 1);
    const n = c.shape[0];
    const src = (0, p2_internal_js_1.flatData)(c);
    const out = new Array(src.length);
    const std = new Array(n);
    for (let i = 0; i < n; i++) {
        const v = src[i * n + i];
        std[i] = v > 0 ? Math.sqrt(v) : Number.NaN;
    }
    for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
            const d = std[i] * std[j];
            out[i * n + j] = d === 0 || Number.isNaN(d) ? Number.NaN : src[i * n + j] / d;
        }
    }
    return (0, p2_internal_js_1.makeArray)(out, [n, n], 'float64');
}
function any(a) {
    const src = (0, p2_internal_js_1.flatData)(a);
    return src.some((v) => v !== 0);
}
function all(a) {
    const src = (0, p2_internal_js_1.flatData)(a);
    return src.every((v) => v !== 0);
}
function countNonzero(a) {
    return (0, p2_internal_js_1.flatData)(a).reduce((acc, v) => acc + (v !== 0 ? 1 : 0), 0);
}
function ptp(a) {
    const src = (0, p2_internal_js_1.flatData)(a);
    if (src.length === 0)
        return Number.NaN;
    if (src.some((value) => Number.isNaN(value)))
        return Number.NaN;
    let lo = src[0];
    let hi = src[0];
    for (let i = 1; i < src.length; i++) {
        if (src[i] < lo)
            lo = src[i];
        if (src[i] > hi)
            hi = src[i];
    }
    return hi - lo;
}
function nanargmin(a) {
    const src = (0, p2_internal_js_1.flatData)(a);
    let best = -1;
    for (let i = 0; i < src.length; i++) {
        if (Number.isNaN(src[i]))
            continue;
        if (best < 0 || src[i] < src[best])
            best = i;
    }
    if (best < 0)
        throw new Error('All-NaN slice encountered');
    return best;
}
function nanargmax(a) {
    const src = (0, p2_internal_js_1.flatData)(a);
    let best = -1;
    for (let i = 0; i < src.length; i++) {
        if (Number.isNaN(src[i]))
            continue;
        if (best < 0 || src[i] > src[best])
            best = i;
    }
    if (best < 0)
        throw new Error('All-NaN slice encountered');
    return best;
}
function average(a, weights) {
    const data = (0, p2_internal_js_1.flatData)(a);
    if (!weights)
        return data.reduce((s, v) => s + v, 0) / data.length;
    const w = (0, p2_internal_js_1.flatData)(weights);
    if (w.length !== data.length)
        throw new Error('weights length must match array length');
    let sumW = 0;
    let sumWV = 0;
    for (let i = 0; i < data.length; i++) {
        sumW += w[i];
        sumWV += data[i] * w[i];
    }
    if (sumW === 0)
        throw new Error('sum of weights is zero');
    return sumWV / sumW;
}
// Axis reductions, counting helpers, multidimensional histograms, and sort_complex.
function reduceAlongAxis(a, axis, keepdims, reduceFn, outDtype = 'float64') {
    const shape = Array.from(a.shape);
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, shape.length);
    const axisLen = shape[ax];
    const outerShape = [...shape.slice(0, ax), ...shape.slice(ax + 1)];
    const outerSize = (0, p2_internal_js_1.product)(outerShape);
    const src = (0, p2_internal_js_1.flatData)(a);
    const outData = new Array(outerSize);
    for (let outer = 0; outer < outerSize; outer++) {
        const outerIdx = (0, p2_internal_js_1.unflattenIndex)(outer, outerShape);
        const vals = new Array(axisLen);
        for (let k = 0; k < axisLen; k++) {
            const full = [...outerIdx.slice(0, ax), k, ...outerIdx.slice(ax)];
            vals[k] = src[(0, p2_internal_js_1.flatIndex)(full, shape)];
        }
        outData[outer] = reduceFn(vals);
    }
    if (keepdims) {
        const kdShape = [...shape.slice(0, ax), 1, ...shape.slice(ax + 1)];
        return (0, p2_internal_js_1.makeArray)(outData, kdShape, outDtype);
    }
    return (0, p2_internal_js_1.makeArray)(outData, outerShape, outDtype);
}
function anyWithAxis(a, opts) {
    if (opts?.axis === undefined)
        return any(a);
    return reduceAlongAxis(a, opts.axis, opts.keepdims ?? false, (vals) => vals.some((v) => v !== 0) ? 1 : 0, 'bool');
}
function allWithAxis(a, opts) {
    if (opts?.axis === undefined)
        return all(a);
    return reduceAlongAxis(a, opts.axis, opts.keepdims ?? false, (vals) => vals.every((v) => v !== 0) ? 1 : 0, 'bool');
}
function countNonzeroWithAxis(a, opts) {
    if (opts?.axis === undefined)
        return countNonzero(a);
    return reduceAlongAxis(a, opts.axis, opts.keepdims ?? false, (vals) => vals.reduce((acc, v) => acc + (v !== 0 ? 1 : 0), 0), 'int32');
}
function ptpWithAxis(a, opts) {
    if (opts?.axis === undefined)
        return ptp(a);
    return reduceAlongAxis(a, opts.axis, opts.keepdims ?? false, (vals) => {
        if (vals.length === 0)
            return Number.NaN;
        if (vals.some((value) => Number.isNaN(value)))
            return Number.NaN;
        let lo = vals[0], hi = vals[0];
        for (let i = 1; i < vals.length; i++) {
            if (vals[i] < lo)
                lo = vals[i];
            if (vals[i] > hi)
                hi = vals[i];
        }
        return hi - lo;
    });
}
function nanargminWithAxis(a, opts) {
    if (opts?.axis === undefined)
        return nanargmin(a);
    return reduceAlongAxis(a, opts.axis, opts.keepdims ?? false, (vals) => {
        let best = -1;
        for (let i = 0; i < vals.length; i++) {
            if (Number.isNaN(vals[i]))
                continue;
            if (best < 0 || vals[i] < vals[best])
                best = i;
        }
        if (best < 0)
            throw new Error('All-NaN slice encountered');
        return best;
    }, 'int32');
}
function nanargmaxWithAxis(a, opts) {
    if (opts?.axis === undefined)
        return nanargmax(a);
    return reduceAlongAxis(a, opts.axis, opts.keepdims ?? false, (vals) => {
        let best = -1;
        for (let i = 0; i < vals.length; i++) {
            if (Number.isNaN(vals[i]))
                continue;
            if (best < 0 || vals[i] > vals[best])
                best = i;
        }
        if (best < 0)
            throw new Error('All-NaN slice encountered');
        return best;
    }, 'int32');
}
function averageWithAxis(a, weights, axis) {
    if (axis === undefined)
        return average(a, weights);
    if (!weights) {
        return reduceAlongAxis(a, axis, false, (vals) => vals.reduce((s, v) => s + v, 0) / vals.length);
    }
    const wData = (0, p2_internal_js_1.flatData)(weights);
    const shape = Array.from(a.shape);
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, shape.length);
    const axisLen = shape[ax];
    if (wData.length !== axisLen)
        throw new Error('weights length must match axis length');
    return reduceAlongAxis(a, axis, false, (vals) => {
        let sumW = 0, sumWV = 0;
        for (let i = 0; i < vals.length; i++) {
            sumW += wData[i];
            sumWV += vals[i] * wData[i];
        }
        if (sumW === 0)
            throw new Error('sum of weights is zero');
        return sumWV / sumW;
    });
}
// ---------------------------------------------------------------------------
// Phase H: Counting helpers вЂ” bincount, digitize, histogram2d, histogramdd
// ---------------------------------------------------------------------------
function bincount(x, weights, minlength = 0) {
    const data = (0, p2_internal_js_1.flatData)(x);
    const w = weights ? (0, p2_internal_js_1.flatData)(weights) : undefined;
    if (w && w.length !== data.length)
        throw new Error('weights must have the same length as x');
    for (let i = 0; i < data.length; i++) {
        if (!Number.isInteger(data[i]) || data[i] < 0) {
            throw new Error(`bincount: x must contain non-negative integers, got ${data[i]} at index ${i}`);
        }
    }
    const [, maxVal] = (0, p2_stats_internal_js_1.minMaxNumbers)(data, -1, -1);
    const n = Math.max(maxVal + 1, minlength);
    const countSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)([n], 'bincount output');
    const counts = new Array(countSize).fill(0);
    for (let i = 0; i < data.length; i++) {
        counts[data[i]] += w ? w[i] : 1;
    }
    return (0, p2_internal_js_1.makeArray)(counts, [n], w ? 'float64' : 'int32');
}
function digitize(x, bins, right = false) {
    const xData = (0, p2_internal_js_1.flatData)(x);
    const binsData = (0, p2_internal_js_1.flatData)(bins);
    let increasing = true;
    let decreasing = true;
    for (let i = 1; i < binsData.length; i++) {
        if (binsData[i] < binsData[i - 1])
            increasing = false;
        if (binsData[i] > binsData[i - 1])
            decreasing = false;
    }
    if (!increasing && !decreasing) {
        throw new Error('digitize: bins must be monotonically increasing or decreasing');
    }
    const out = new Array(xData.length);
    for (let i = 0; i < xData.length; i++) {
        const v = xData[i];
        if (Number.isNaN(v)) {
            out[i] = increasing ? binsData.length : 0;
            continue;
        }
        let lo = 0;
        let hi = binsData.length;
        if (increasing) {
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (right ? binsData[mid] < v : binsData[mid] <= v)
                    lo = mid + 1;
                else
                    hi = mid;
            }
        }
        else {
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (right ? binsData[mid] >= v : binsData[mid] > v)
                    lo = mid + 1;
                else
                    hi = mid;
            }
        }
        out[i] = lo;
    }
    return (0, p2_internal_js_1.makeArray)(out, Array.from(x.shape), 'int32');
}
function histogram2d(x, y, bins = 10, range) {
    const xRaw = (0, p2_internal_js_1.flatData)(x);
    const yRaw = (0, p2_internal_js_1.flatData)(y);
    if (xRaw.length !== yRaw.length)
        throw new Error('x and y must have the same length');
    const xData = [];
    const yData = [];
    for (let i = 0; i < xRaw.length; i++) {
        const xv = xRaw[i];
        const yv = yRaw[i];
        if (!Number.isFinite(xv) || !Number.isFinite(yv))
            continue;
        xData.push(xv);
        yData.push(yv);
    }
    const [binsX, binsY] = Array.isArray(bins) ? bins : [bins, bins];
    if (!Number.isSafeInteger(binsX) || binsX <= 0 || !Number.isSafeInteger(binsY) || binsY <= 0) {
        throw new Error('histogram2d bins must be positive safe integers');
    }
    const [observedXMin, observedXMax] = (0, p2_stats_internal_js_1.minMaxNumbers)(xData, 0, 1);
    const [observedYMin, observedYMax] = (0, p2_stats_internal_js_1.minMaxNumbers)(yData, 0, 1);
    const xMin = range?.[0]?.[0] ?? observedXMin;
    const xMax = range?.[0]?.[1] ?? observedXMax;
    const yMin = range?.[1]?.[0] ?? observedYMin;
    const yMax = range?.[1]?.[1] ?? observedYMax;
    if (range !== undefined) {
        if (range.length !== 2)
            throw new Error('histogram2d range must contain one pair per dimension');
        validateFiniteRange(range[0], 'histogram2d x range');
        validateFiniteRange(range[1], 'histogram2d y range');
    }
    if (!(xMax > xMin))
        throw new Error('histogram2d: x range must satisfy max > min');
    if (!(yMax > yMin))
        throw new Error('histogram2d: y range must satisfy max > min');
    const xEdgeCount = (0, allocation_guards_js_1.checkedJsNumberStagingSize)([binsX + 1], 'histogram2d x edges');
    const yEdgeCount = (0, allocation_guards_js_1.checkedJsNumberStagingSize)([binsY + 1], 'histogram2d y edges');
    const xEdges = new Array(xEdgeCount);
    const yEdges = new Array(yEdgeCount);
    const xStep = (xMax - xMin) / binsX;
    const yStep = (yMax - yMin) / binsY;
    for (let i = 0; i <= binsX; i++)
        xEdges[i] = xMin + i * xStep;
    for (let i = 0; i <= binsY; i++)
        yEdges[i] = yMin + i * yStep;
    const countsSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)([binsX, binsY], 'histogram2d output');
    const counts = new Array(countsSize).fill(0);
    for (let i = 0; i < xData.length; i++) {
        const xi = xData[i], yi = yData[i];
        if (xi < xEdges[0] || xi > xEdges[binsX] || yi < yEdges[0] || yi > yEdges[binsY])
            continue;
        let bx = Math.floor((xi - xMin) / xStep);
        let by = Math.floor((yi - yMin) / yStep);
        if (bx >= binsX)
            bx = binsX - 1;
        if (by >= binsY)
            by = binsY - 1;
        if (bx < 0)
            bx = 0;
        if (by < 0)
            by = 0;
        counts[bx * binsY + by] += 1;
    }
    return {
        hist: (0, p2_internal_js_1.makeArray)(counts, [binsX, binsY], 'int32'),
        xedges: (0, p2_internal_js_1.makeArray)(xEdges, [binsX + 1], 'float64'),
        yedges: (0, p2_internal_js_1.makeArray)(yEdges, [binsY + 1], 'float64'),
    };
}
function histogramdd(sample, bins = 10, range) {
    if (sample.ndim !== 2)
        throw new Error('histogramdd: sample must be 2-D (N, D)');
    const [N, D] = sample.shape;
    const src = (0, p2_internal_js_1.flatData)(sample);
    const binsArr = Array.isArray(bins) ? bins.slice() : new Array(D).fill(bins);
    if (binsArr.length !== D)
        throw new Error('histogramdd: bins length must match number of dimensions');
    for (let d = 0; d < D; d++) {
        if (!Number.isSafeInteger(binsArr[d]) || binsArr[d] <= 0) {
            throw new Error(`histogramdd: bins[${d}] must be a positive safe integer`);
        }
        (0, allocation_guards_js_1.checkedJsNumberStagingSize)([binsArr[d] + 1], `histogramdd dim ${d} edges`);
    }
    const histShape = binsArr.slice();
    const histSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(histShape, 'histogramdd output');
    if (range !== undefined) {
        if (range.length !== D) {
            throw new Error(`histogramdd: range must have one [min, max] pair per dimension (got ${range.length} for ${D})`);
        }
        for (let d = 0; d < D; d++) {
            const bounds = range[d];
            if (!bounds || bounds.length !== 2) {
                throw new Error(`histogramdd: range[${d}] must contain exactly [min, max]`);
            }
            const [min, max] = bounds;
            if (!Number.isFinite(min) || !Number.isFinite(max) || !(max > min)) {
                throw new Error(`histogramdd: range for dim ${d} must contain finite bounds with max > min`);
            }
        }
    }
    const mins = new Array(D);
    const maxs = new Array(D);
    for (let d = 0; d < D; d++) {
        if (range !== undefined) {
            mins[d] = range[d][0];
            maxs[d] = range[d][1];
        }
        else {
            let lo = Infinity, hi = -Infinity;
            for (let i = 0; i < N; i++) {
                const v = src[i * D + d];
                if (Number.isFinite(v)) {
                    if (v < lo)
                        lo = v;
                    if (v > hi)
                        hi = v;
                }
            }
            mins[d] = lo === Infinity ? 0 : lo;
            maxs[d] = hi === -Infinity ? 1 : hi;
        }
        if (!(maxs[d] > mins[d]))
            throw new Error(`histogramdd: range for dim ${d} must satisfy max > min`);
    }
    const edgesArr = [];
    const steps = new Array(D);
    for (let d = 0; d < D; d++) {
        const nb = binsArr[d];
        steps[d] = (maxs[d] - mins[d]) / nb;
        const edges = new Array(nb + 1);
        for (let i = 0; i <= nb; i++)
            edges[i] = mins[d] + i * steps[d];
        edgesArr.push((0, p2_internal_js_1.makeArray)(edges, [nb + 1], 'float64'));
    }
    const counts = new Array(histSize).fill(0);
    for (let i = 0; i < N; i++) {
        const binIdx = new Array(D);
        let valid = true;
        for (let d = 0; d < D; d++) {
            const v = src[i * D + d];
            if (!Number.isFinite(v) || v < mins[d] || v > maxs[d]) {
                valid = false;
                break;
            }
            let b = Math.floor((v - mins[d]) / steps[d]);
            if (b >= binsArr[d])
                b = binsArr[d] - 1;
            if (b < 0)
                b = 0;
            binIdx[d] = b;
        }
        if (valid)
            counts[(0, p2_internal_js_1.flatIndex)(binIdx, histShape)] += 1;
    }
    return {
        hist: (0, p2_internal_js_1.makeArray)(counts, histShape, 'int32'),
        edges: edgesArr,
    };
}
// ---------------------------------------------------------------------------
// Experimental sorting helpers
// ---------------------------------------------------------------------------
function partitionPivot(data, kth) {
    const requested = (0, p2_internal_js_1.parseInteger)(kth, 'kth');
    const index = requested < 0 ? requested + data.length : requested;
    if (index < 0 || index >= data.length)
        throw new Error(`kth(=${kth}) out of bounds`);
    return data.slice().sort(totalCmp)[index];
}
/**
 * Experimental flattened-data partition. Preserve this long-standing
 * one-dimensional result contract while the broader NumPy axis API remains
 * outside the supported root.
 */
function partition(a, kth) {
    const data = (0, p2_internal_js_1.flatData)(a);
    const pivot = partitionPivot(data, kth);
    const left = [];
    const mid = [];
    const right = [];
    for (const value of data) {
        const comparison = totalCmp(value, pivot);
        if (comparison < 0)
            left.push(value);
        else if (comparison > 0)
            right.push(value);
        else
            mid.push(value);
    }
    return (0, p2_internal_js_1.makeArray)([...left, ...mid, ...right], [data.length], a.dtype);
}
/** Experimental flattened-data counterpart that returns source indices. */
function argpartition(a, kth) {
    const data = (0, p2_internal_js_1.flatData)(a);
    const pivot = partitionPivot(data, kth);
    const indices = Array.from({ length: data.length }, (_, i) => i);
    const before = [];
    const equal = [];
    const after = [];
    for (const index of indices) {
        const comparison = totalCmp(data[index], pivot);
        if (comparison < 0)
            before.push(index);
        else if (comparison > 0)
            after.push(index);
        else
            equal.push(index);
    }
    return (0, p2_internal_js_1.makeArray)([...before, ...equal, ...after], [data.length], 'int32');
}
/** Experimental lexicographic indirect sort with the last key as primary. */
function lexsort(keys) {
    if (keys.length === 0)
        return (0, p2_internal_js_1.makeArray)([], [0], 'int32');
    const n = (0, p2_internal_js_1.flatData)(keys[0]).length;
    const keyData = keys.map(p2_internal_js_1.flatData);
    for (const key of keyData) {
        if (key.length !== n)
            throw new Error('all keys must have the same length');
    }
    const indices = Array.from({ length: n }, (_, i) => i);
    // NumPy lexsort: last key is primary.
    indices.sort((left, right) => {
        for (let keyIndex = keyData.length - 1; keyIndex >= 0; keyIndex--) {
            const comparison = totalCmp(keyData[keyIndex][left], keyData[keyIndex][right]);
            if (comparison !== 0)
                return comparison;
        }
        return 0;
    });
    return (0, p2_internal_js_1.makeArray)(indices, [n], 'int32');
}
function sortComplex(a) {
    const data = (0, p2_internal_js_1.flatData)(a);
    const sorted = data.slice().sort(totalCmp);
    return (0, p2_internal_js_1.makeArray)(sorted, [sorted.length], a.dtype);
}
//# sourceMappingURL=p2-stats.js.map