"use strict";
/**
 * Experimental indexing and axis-manipulation helpers.
 *
 * This module owns the indexing domain; p2-core re-exports it as a compatibility
 * barrel for existing deep imports.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.transpose = transpose;
exports.permute_dims = permute_dims;
exports.rollaxis = rollaxis;
exports.matrix_transpose = matrix_transpose;
exports.ravel = ravel;
exports.squeeze = squeeze;
exports.expandDims = expandDims;
exports.swapaxes = swapaxes;
exports.moveaxis = moveaxis;
exports.broadcastTo = broadcastTo;
exports.broadcastArrays = broadcastArrays;
exports.copyto = copyto;
exports.flip = flip;
exports.fliplr = fliplr;
exports.flipud = flipud;
exports.rot90 = rot90;
exports.roll = roll;
exports.takeAlongAxis = takeAlongAxis;
exports.putAlongAxis = putAlongAxis;
exports.take = take;
exports.nonzero = nonzero;
exports.argwhere = argwhere;
exports.flatnonzero = flatnonzero;
exports.extract = extract;
exports.compress = compress;
exports.ravel_multi_index = ravel_multi_index;
exports.unravel_index = unravel_index;
exports.diag_indices = diag_indices;
exports.diag_indices_from = diag_indices_from;
exports.tril_indices = tril_indices;
exports.tril_indices_from = tril_indices_from;
exports.triu_indices = triu_indices;
exports.triu_indices_from = triu_indices_from;
const ndarray_lite_js_1 = require("./ndarray-lite.js");
const p2_internal_js_1 = require("./p2-internal.js");
const allocation_guards_js_1 = require("./allocation-guards.js");
const loader_js_1 = require("./loader.js");
function normalizeIndexMode(mode) {
    const normalized = mode ?? 'raise';
    if (normalized !== 'raise' && normalized !== 'wrap' && normalized !== 'clip') {
        throw new Error(`mode must be 'raise', 'wrap', or 'clip', got '${String(normalized)}'`);
    }
    return normalized;
}
function normalizeIndexOrder(order) {
    if (order !== 'C' && order !== 'F') {
        throw new Error(`order must be 'C' or 'F', got '${String(order)}'`);
    }
    return order;
}
function transpose(a, axes) {
    const active = (0, ndarray_lite_js_1.promote)(a);
    if (axes === undefined) {
        return (0, p2_internal_js_1.transposeWithAxes)(active, Array.from({ length: active.ndim }, (_, i) => active.ndim - 1 - i));
    }
    return (0, p2_internal_js_1.transposeWithAxes)(active, axes);
}
function permute_dims(a, axes) {
    return transpose(a, axes);
}
function rollaxis(a, axis, start = 0) {
    const ndim = a.ndim;
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, ndim);
    let dst = start;
    if (dst < 0)
        dst += ndim;
    if (dst < 0 || dst > ndim)
        throw new Error(`start ${start} is out of bounds for array of dimension ${ndim}`);
    if (dst > ax)
        dst -= 1;
    return moveaxis(a, ax, dst);
}
function matrix_transpose(a) {
    if (a.ndim < 2)
        throw new Error(`matrix_transpose requires array with ndim >= 2, got ${a.ndim}`);
    return swapaxes(a, a.ndim - 1, a.ndim - 2);
}
function ravel(a) {
    const active = (0, ndarray_lite_js_1.promote)(a);
    return active.reshape([active.size]);
}
function squeeze(a, axis) {
    const active = (0, ndarray_lite_js_1.promote)(a);
    const shape = Array.from(active.shape);
    const ndim = shape.length;
    if (axis === undefined) {
        return active.reshape(shape.filter((d) => d !== 1));
    }
    const axesRaw = Array.isArray(axis) ? axis.slice() : [axis];
    const axes = axesRaw.map((ax) => (0, p2_internal_js_1.normalizeAxis)(ax, ndim)).sort((x, y) => x - y);
    for (let i = 1; i < axes.length; i++) {
        if (axes[i] === axes[i - 1])
            throw new Error('duplicate axis in squeeze');
    }
    for (const ax of axes) {
        if (shape[ax] !== 1)
            throw new Error(`cannot squeeze axis ${ax} with size ${shape[ax]}`);
    }
    const keep = shape.filter((_, idx) => !axes.includes(idx));
    return active.reshape(keep);
}
function expandDims(a, axis) {
    const active = (0, ndarray_lite_js_1.promote)(a);
    const srcShape = Array.from(active.shape);
    const axesRaw = Array.isArray(axis) ? axis.slice() : [axis];
    const outNdim = srcShape.length + axesRaw.length;
    const normalized = axesRaw.map((ax) => (0, p2_internal_js_1.normalizeInsertAxis)(ax, outNdim)).sort((x, y) => x - y);
    for (let i = 1; i < normalized.length; i++) {
        if (normalized[i] === normalized[i - 1])
            throw new Error('duplicate axis in expandDims');
    }
    const outShape = [];
    let si = 0;
    for (let oi = 0; oi < outNdim; oi++) {
        if (normalized.includes(oi))
            outShape.push(1);
        else
            outShape.push(srcShape[si++]);
    }
    return active.reshape(outShape);
}
function swapaxes(a, axis1, axis2) {
    const active = (0, ndarray_lite_js_1.promote)(a);
    const ndim = active.shape.length;
    const ax1 = (0, p2_internal_js_1.normalizeAxis)(axis1, ndim);
    const ax2 = (0, p2_internal_js_1.normalizeAxis)(axis2, ndim);
    if (typeof active.swapAxes === 'function') {
        return active.swapAxes(ax1, ax2);
    }
    const axes = Array.from({ length: ndim }, (_, i) => i);
    [axes[ax1], axes[ax2]] = [axes[ax2], axes[ax1]];
    return (0, p2_internal_js_1.transposeWithAxes)(active, axes);
}
function moveaxis(a, source, destination) {
    const active = (0, ndarray_lite_js_1.promote)(a);
    const ndim = active.shape.length;
    const src = (Array.isArray(source) ? source : [source]).map((x) => (0, p2_internal_js_1.normalizeAxis)(x, ndim));
    const dst = (Array.isArray(destination) ? destination : [destination]).map((x) => (0, p2_internal_js_1.normalizeAxis)(x, ndim));
    if (src.length !== dst.length) {
        throw new Error('source and destination must have the same number of axes');
    }
    if (new Set(src).size !== src.length) {
        throw new Error('source axes must be unique');
    }
    if (new Set(dst).size !== dst.length) {
        throw new Error('destination axes must be unique');
    }
    if (typeof active.moveAxis === 'function') {
        return active.moveAxis(src, dst);
    }
    const remaining = Array.from({ length: ndim }, (_, i) => i).filter((ax) => !src.includes(ax));
    const pairs = src.map((ax, i) => ({ ax, dst: dst[i] })).sort((a0, b0) => a0.dst - b0.dst);
    for (const pair of pairs)
        remaining.splice(pair.dst, 0, pair.ax);
    return (0, p2_internal_js_1.transposeWithAxes)(active, remaining);
}
function broadcastTo(a, shape) {
    const active = (0, ndarray_lite_js_1.promote)(a);
    const srcShape = Array.from(active.shape);
    const outShape = shape.slice();
    (0, allocation_guards_js_1.validateShapeVector)(outShape, 'broadcastTo shape');
    if (outShape.length < srcShape.length) {
        throw new Error(`cannot broadcast shape [${srcShape}] to [${outShape}]`);
    }
    const alignedSrc = new Array(outShape.length - srcShape.length).fill(1).concat(srcShape);
    for (let i = 0; i < outShape.length; i++) {
        if (alignedSrc[i] !== outShape[i] && alignedSrc[i] !== 1) {
            throw new Error(`cannot broadcast shape [${srcShape}] to [${outShape}]`);
        }
    }
    if (typeof active.broadcastTo === 'function') {
        return active.broadcastTo(outShape);
    }
    const outSize = (0, p2_internal_js_1.product)(outShape);
    const src = (0, p2_internal_js_1.flatData)(active);
    const out = new Array(outSize);
    for (let flat = 0; flat < outSize; flat++) {
        const outIdx = (0, p2_internal_js_1.unflattenIndex)(flat, outShape);
        const inIdx = outIdx.map((v, i) => (alignedSrc[i] === 1 ? 0 : v));
        out[flat] = src[(0, p2_internal_js_1.flatIndex)(inIdx, alignedSrc)] ?? 0;
    }
    return (0, p2_internal_js_1.makeArray)(out, outShape, active.dtype);
}
function broadcastArrays(...arrays) {
    if (arrays.length === 0)
        return [];
    let shape = Array.from(arrays[0].shape);
    for (let i = 1; i < arrays.length; i++) {
        shape = (0, p2_internal_js_1.computeBroadcastShape)(shape, arrays[i].shape);
    }
    return arrays.map((a) => broadcastTo(a, shape));
}
function copyto(dst, src, opts = {}) {
    const srcArr = (0, p2_internal_js_1.asNdArray)(src);
    const whereOpt = opts.where;
    const whereArr = whereOpt === undefined
        ? (0, p2_internal_js_1.makeArray)([1], [], 'bool')
        : (0, p2_internal_js_1.asNdArray)(whereOpt, 'bool');
    const outShape = (0, p2_internal_js_1.computeBroadcastShape)((0, p2_internal_js_1.computeBroadcastShape)(Array.from(dst.shape), Array.from(srcArr.shape)), Array.from(whereArr.shape));
    const dstShape = Array.from(dst.shape);
    const dstMatches = outShape.length === dstShape.length && outShape.every((v, i) => v === dstShape[i]);
    if (!dstMatches) {
        throw new Error(`copyto destination shape [${dstShape}] is not broadcast-compatible with source/where shape [${outShape}]`);
    }
    const casting = opts.casting ?? 'same_kind';
    if (!(0, p2_internal_js_1.canCast)(String(srcArr.dtype), String(dst.dtype), casting)) {
        throw new Error(`Cannot cast from ${String(srcArr.dtype)} to ${String(dst.dtype)} according to casting rule '${casting}'`);
    }
    const bSrc = broadcastTo(srcArr, dstShape);
    const bWhere = broadcastTo(whereArr, dstShape);
    const srcData = (0, p2_internal_js_1.flatData)(bSrc);
    const whereData = (0, p2_internal_js_1.flatData)(bWhere);
    const size = (0, p2_internal_js_1.product)(dstShape);
    for (let flat = 0; flat < size; flat++) {
        if (whereData[flat] !== 0) {
            dst.setItemScalar((0, p2_internal_js_1.unflattenIndex)(flat, dstShape), srcData[flat]);
        }
    }
}
function flip(a, axis) {
    const shape = Array.from(a.shape);
    const ndim = shape.length;
    const axes = axis === undefined
        ? Array.from({ length: ndim }, (_, i) => i)
        : (Array.isArray(axis) ? axis : [axis]).map((ax) => (0, p2_internal_js_1.normalizeAxis)(ax, ndim));
    if (new Set(axes).size !== axes.length) {
        throw new Error('flip axis entries must be unique');
    }
    const outSize = (0, p2_internal_js_1.product)(shape);
    const src = (0, p2_internal_js_1.flatData)(a);
    const out = new Array(outSize);
    for (let flat = 0; flat < outSize; flat++) {
        const outIdx = (0, p2_internal_js_1.unflattenIndex)(flat, shape);
        const srcIdx = outIdx.slice();
        for (const ax of axes)
            srcIdx[ax] = shape[ax] - 1 - srcIdx[ax];
        out[flat] = src[(0, p2_internal_js_1.flatIndex)(srcIdx, shape)] ?? 0;
    }
    return (0, p2_internal_js_1.makeArray)(out, shape, a.dtype);
}
function fliplr(a) {
    if (a.ndim < 2)
        throw new Error('fliplr requires array of at least 2 dimensions');
    return flip(a, 1);
}
function flipud(a) {
    if (a.ndim < 1)
        throw new Error('flipud requires array of at least 1 dimension');
    return flip(a, 0);
}
function rot90(a, k = 1, axes = [0, 1]) {
    const active = (0, ndarray_lite_js_1.promote)(a);
    if (active.ndim < 2)
        throw new Error('rot90 requires array of at least 2 dimensions');
    const ndim = active.ndim;
    const ax0 = (0, p2_internal_js_1.normalizeAxis)(axes[0], ndim);
    const ax1 = (0, p2_internal_js_1.normalizeAxis)(axes[1], ndim);
    if (ax0 === ax1)
        throw new Error('rot90 axes must be different');
    const kk = (((0, p2_internal_js_1.parseInteger)(k, 'k') % 4) + 4) % 4;
    if (kk === 0)
        return active.copy();
    if (kk === 1) {
        return flip(swapaxes(active, ax0, ax1), ax0);
    }
    if (kk === 2) {
        return flip(flip(active, ax0), ax1);
    }
    return flip(swapaxes(active, ax0, ax1), ax1);
}
function roll(a, shift, axis) {
    const shape = Array.from(a.shape);
    const src = (0, p2_internal_js_1.flatData)(a);
    if (axis === undefined) {
        const size = src.length;
        if (size === 0)
            return (0, p2_internal_js_1.makeArray)([], [0], a.dtype);
        const shiftValues = Array.isArray(shift) ? shift : [shift];
        const s = (0, p2_internal_js_1.checkedIntegerSum)(shiftValues, 'shift');
        const mod = ((s % size) + size) % size;
        const out = new Array(size);
        for (let i = 0; i < size; i++) {
            out[(i + mod) % size] = src[i];
        }
        return (0, p2_internal_js_1.makeArray)(out, shape, a.dtype);
    }
    const axes = Array.isArray(axis) ? axis.map((x) => (0, p2_internal_js_1.normalizeAxis)(x, a.ndim)) : [(0, p2_internal_js_1.normalizeAxis)(axis, a.ndim)];
    const shifts = Array.isArray(shift) ? shift.slice() : new Array(axes.length).fill(shift);
    if (shifts.length !== axes.length)
        throw new Error('shift and axis must have the same size');
    for (let i = 0; i < shifts.length; i++)
        (0, p2_internal_js_1.parseInteger)(shifts[i], `shift[${i}]`);
    const outSize = (0, p2_internal_js_1.product)(shape);
    const out = new Array(outSize);
    for (let flat = 0; flat < outSize; flat++) {
        const outIdx = (0, p2_internal_js_1.unflattenIndex)(flat, shape);
        const srcIdx = outIdx.slice();
        for (let i = 0; i < axes.length; i++) {
            const ax = axes[i];
            const dim = shape[ax];
            if (dim === 0)
                continue;
            const s = ((shifts[i] % dim) + dim) % dim;
            srcIdx[ax] = (outIdx[ax] - s + dim) % dim;
        }
        out[flat] = src[(0, p2_internal_js_1.flatIndex)(srcIdx, shape)] ?? 0;
    }
    return (0, p2_internal_js_1.makeArray)(out, shape, a.dtype);
}
function takeAlongAxis(a, indices, axis) {
    const shape = Array.from(a.shape);
    const idxShape = Array.from(indices.shape);
    if (shape.length !== idxShape.length) {
        throw new Error('indices and array must have the same number of dimensions');
    }
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, shape.length);
    for (let d = 0; d < shape.length; d++) {
        if (d !== ax && shape[d] !== idxShape[d]) {
            throw new Error(`indices shape [${idxShape}] is incompatible with array shape [${shape}] for axis ${ax}`);
        }
    }
    const src = (0, p2_internal_js_1.flatData)(a);
    const idxData = (0, p2_internal_js_1.flatData)(indices);
    const outSize = (0, p2_internal_js_1.product)(idxShape);
    const out = new Array(outSize);
    for (let flat = 0; flat < outSize; flat++) {
        const outIdx = (0, p2_internal_js_1.unflattenIndex)(flat, idxShape);
        let pick = Math.trunc(idxData[flat] ?? 0);
        const axisLen = shape[ax];
        if (pick < 0)
            pick += axisLen;
        if (pick < 0 || pick >= axisLen) {
            throw new Error(`index ${pick} is out of bounds for axis ${ax} with size ${axisLen}`);
        }
        const srcIdx = outIdx.slice();
        srcIdx[ax] = pick;
        out[flat] = src[(0, p2_internal_js_1.flatIndex)(srcIdx, shape)] ?? 0;
    }
    return (0, p2_internal_js_1.makeArray)(out, idxShape, a.dtype);
}
function putAlongAxis(a, indices, values, axis) {
    const shape = Array.from(a.shape);
    const idxShape = Array.from(indices.shape);
    if (shape.length !== idxShape.length) {
        throw new Error('indices and array must have the same number of dimensions');
    }
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, shape.length);
    for (let d = 0; d < shape.length; d++) {
        if (d !== ax && shape[d] !== idxShape[d]) {
            throw new Error(`indices shape [${idxShape}] is incompatible with array shape [${shape}] for axis ${ax}`);
        }
    }
    const idxData = (0, p2_internal_js_1.flatData)(indices);
    const valData = typeof values === 'number' ? null : (0, p2_internal_js_1.flatData)(values);
    if (valData && (0, p2_internal_js_1.product)(idxShape) !== valData.length) {
        throw new Error('values must have the same number of elements as indices');
    }
    const total = (0, p2_internal_js_1.product)(idxShape);
    for (let flat = 0; flat < total; flat++) {
        const idx = (0, p2_internal_js_1.unflattenIndex)(flat, idxShape);
        let pick = Math.trunc(idxData[flat] ?? 0);
        const axisLen = shape[ax];
        if (pick < 0)
            pick += axisLen;
        if (pick < 0 || pick >= axisLen) {
            throw new Error(`index ${pick} is out of bounds for axis ${ax} with size ${axisLen}`);
        }
        idx[ax] = pick;
        const v = valData ? (valData[flat] ?? 0) : values;
        a.setItemScalar(idx, v);
    }
}
function take(a, indices, axis = 0) {
    const idx = Array.isArray(indices) ? indices : (0, p2_internal_js_1.flatData)(indices).map((v) => Math.trunc(v));
    return a.take(idx, axis);
}
function nonzero(a) {
    const shape = Array.from(a.shape);
    const src = (0, p2_internal_js_1.flatData)(a);
    const coords = shape.map(() => []);
    for (let flat = 0; flat < src.length; flat++) {
        if (src[flat] === 0)
            continue;
        const idx = (0, p2_internal_js_1.unflattenIndex)(flat, shape);
        for (let d = 0; d < shape.length; d++)
            coords[d].push(idx[d]);
    }
    return coords.map((c) => (0, p2_internal_js_1.makeArray)(c, [c.length], 'int32'));
}
function argwhere(a) {
    const nz = nonzero(a);
    if (nz.length === 0)
        return (0, p2_internal_js_1.makeArray)([], [0, 0], 'int32');
    const rows = nz[0].shape[0];
    const cols = nz.length;
    const out = new Array(rows * cols);
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++)
            out[r * cols + c] = nz[c].item([r]);
    }
    return (0, p2_internal_js_1.makeArray)(out, [rows, cols], 'int32');
}
function flatnonzero(a) {
    const src = (0, p2_internal_js_1.flatData)(a);
    const out = [];
    for (let i = 0; i < src.length; i++)
        if (src[i] !== 0)
            out.push(i);
    return (0, p2_internal_js_1.makeArray)(out, [out.length], 'int32');
}
function extract(condition, a) {
    const cond = (0, p2_internal_js_1.flatData)(ravel(condition));
    const src = (0, p2_internal_js_1.flatData)(ravel(a));
    if (cond.length !== src.length) {
        throw new Error(`condition size ${cond.length} does not match input size ${src.length}`);
    }
    const out = [];
    for (let i = 0; i < cond.length; i++)
        if (cond[i] !== 0)
            out.push(src[i]);
    return (0, p2_internal_js_1.makeArray)(out, [out.length], a.dtype);
}
function compress(condition, a, axis) {
    const cond = Array.isArray(condition)
        ? condition.map((v) => (typeof v === 'boolean' ? (v ? 1 : 0) : Number(v)))
        : (0, p2_internal_js_1.flatData)(condition);
    if (axis === undefined) {
        return extract((0, p2_internal_js_1.makeArray)(cond, [cond.length], 'bool'), ravel(a));
    }
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, a.ndim);
    const dim = a.shape[ax];
    if (cond.length > dim)
        throw new Error(`condition length ${cond.length} exceeds axis length ${dim}`);
    const picks = [];
    for (let i = 0; i < cond.length; i++)
        if (cond[i] !== 0)
            picks.push(i);
    return a.take(picks, ax);
}
function normalizeRavelIndex(v, dim, mode) {
    if (mode === 'wrap')
        return ((v % dim) + dim) % dim;
    if (mode === 'clip')
        return Math.max(0, Math.min(dim - 1, v));
    if (v < 0 || v >= dim)
        throw new Error(`invalid entry in coordinates array (${v})`);
    return v;
}
function ravel_multi_index(multi_index, dims, mode = 'raise', order = 'C') {
    const normalizedDims = (0, allocation_guards_js_1.validateShapeVector)(dims, 'dims');
    if (normalizedDims.some((dimension) => dimension === 0)) {
        throw new Error('dims entries must be positive for ravel_multi_index');
    }
    (0, allocation_guards_js_1.checkedShapeProduct)(normalizedDims, 'ravel_multi_index dimensions');
    const normalizedMode = normalizeIndexMode(mode);
    const normalizedOrder = normalizeIndexOrder(order);
    const coords = multi_index.map((idx) => (Array.isArray(idx) ? idx.slice() : (0, p2_internal_js_1.flatData)(idx)));
    for (let d = 0; d < coords.length; d++) {
        for (let i = 0; i < coords[d].length; i++)
            (0, p2_internal_js_1.parseInteger)(coords[d][i], `coordinates[${d}][${i}]`);
    }
    if (multi_index.length !== normalizedDims.length) {
        throw new Error('parameter multi_index must provide one index array per dimension');
    }
    const n = coords[0]?.length ?? 0;
    for (let i = 0; i < coords.length; i++) {
        if (coords[i].length !== n)
            throw new Error('all coordinate arrays must have the same length');
    }
    if (typeof loader_js_1.kernelRavelMultiIndex === 'function') {
        return (0, loader_js_1.kernelRavelMultiIndex)(coords, normalizedDims, normalizedMode, normalizedOrder);
    }
    const strides = normalizedOrder === 'C'
        ? (0, p2_internal_js_1.cStrides)(normalizedDims)
        : normalizedDims.map((_, i) => (i === 0 ? 1 : (0, allocation_guards_js_1.checkedShapeProduct)(normalizedDims.slice(0, i), 'ravel_multi_index F strides')));
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
        let flat = 0;
        for (let d = 0; d < normalizedDims.length; d++) {
            const dim = normalizedDims[d];
            const coord = normalizeRavelIndex(coords[d][i], dim, normalizedMode);
            flat += coord * strides[d];
        }
        out[i] = flat;
    }
    return (0, p2_internal_js_1.makeArray)(out, [out.length], 'int32');
}
function unravel_index(indices, dims, order = 'C') {
    const normalizedDims = (0, allocation_guards_js_1.validateShapeVector)(dims, 'dims');
    const normalizedOrder = normalizeIndexOrder(order);
    const idxs = typeof indices === 'number'
        ? [indices]
        : Array.isArray(indices) ? indices.slice() : (0, p2_internal_js_1.flatData)(indices);
    for (let i = 0; i < idxs.length; i++)
        (0, p2_internal_js_1.parseInteger)(idxs[i], `indices[${i}]`);
    if (typeof loader_js_1.kernelUnravelIndex === 'function') {
        return (0, loader_js_1.kernelUnravelIndex)(idxs, normalizedDims, normalizedOrder);
    }
    const total = (0, allocation_guards_js_1.checkedShapeProduct)(normalizedDims, 'unravel_index dimensions');
    (0, allocation_guards_js_1.checkedJsNumberStagingSize)([normalizedDims.length, idxs.length], 'unravel_index output');
    const coords = normalizedDims.map(() => new Array(idxs.length).fill(0));
    for (let i = 0; i < idxs.length; i++) {
        let v = idxs[i];
        if (v < 0 || v >= total)
            throw new Error(`index ${v} is out of bounds for array with size ${total}`);
        if (normalizedOrder === 'C') {
            for (let d = normalizedDims.length - 1; d >= 0; d--) {
                coords[d][i] = v % normalizedDims[d];
                v = Math.floor(v / normalizedDims[d]);
            }
        }
        else {
            for (let d = 0; d < normalizedDims.length; d++) {
                coords[d][i] = v % normalizedDims[d];
                v = Math.floor(v / normalizedDims[d]);
            }
        }
    }
    return coords.map((c) => (0, p2_internal_js_1.makeArray)(c, [c.length], 'int32'));
}
function diag_indices(n, ndim = 2) {
    if (!Number.isSafeInteger(n) || n < 0)
        throw new Error(`n must be a non-negative integer, got ${n}`);
    if (!Number.isSafeInteger(ndim) || ndim < 1)
        throw new Error(`ndim must be a positive integer, got ${ndim}`);
    const resultElements = (0, allocation_guards_js_1.checkedShapeProduct)([n, ndim], 'diag_indices result arrays');
    (0, p2_internal_js_1.checkedNonnegativeIntegerSum)([n, ndim, resultElements], 'diag_indices aggregate output');
    const idx = Array.from({ length: n }, (_, i) => i);
    return Array.from({ length: ndim }, () => (0, p2_internal_js_1.makeArray)(idx, [n], 'int32'));
}
function diag_indices_from(arr) {
    if (arr.ndim < 2)
        throw new Error('diag_indices_from requires array with ndim >= 2');
    const first = arr.shape[0];
    for (let i = 1; i < arr.ndim; i++) {
        if (arr.shape[i] !== first)
            throw new Error('All dimensions of input must be of equal length');
    }
    return diag_indices(first, arr.ndim);
}
function triangleIndices(n, m, k, upper) {
    if (!Number.isSafeInteger(n) || n < 0 || !Number.isSafeInteger(m) || m < 0) {
        throw new Error('triangle index dimensions must be non-negative safe integers');
    }
    (0, p2_internal_js_1.parseInteger)(k, 'k');
    (0, allocation_guards_js_1.checkedJsNumberStagingSize)([n, m], 'triangle indices traversal');
    const rows = [];
    const cols = [];
    for (let i = 0; i < n; i++) {
        for (let j = 0; j < m; j++) {
            const keep = upper ? (j - i >= k) : (j - i <= k);
            if (keep) {
                rows.push(i);
                cols.push(j);
            }
        }
    }
    return [(0, p2_internal_js_1.makeArray)(rows, [rows.length], 'int32'), (0, p2_internal_js_1.makeArray)(cols, [cols.length], 'int32')];
}
function tril_indices(n, k = 0, m) {
    const cols = m ?? n;
    return triangleIndices(n, cols, k, false);
}
function tril_indices_from(arr, k = 0) {
    if (arr.ndim !== 2)
        throw new Error('tril_indices_from requires a 2-D array');
    return tril_indices(arr.shape[0], k, arr.shape[1]);
}
function triu_indices(n, k = 0, m) {
    const cols = m ?? n;
    return triangleIndices(n, cols, k, true);
}
function triu_indices_from(arr, k = 0) {
    if (arr.ndim !== 2)
        throw new Error('triu_indices_from requires a 2-D array');
    return triu_indices(arr.shape[0], k, arr.shape[1]);
}
//# sourceMappingURL=p2-indexing.js.map