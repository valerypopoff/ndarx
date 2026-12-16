"use strict";
/**
 * Experimental array-composition helpers.
 *
 * These APIs combine existing backend concatenate/stack/split primitives while
 * retaining the historical Phase 2 compatibility behavior. They deliberately
 * own only the experimental composition surface; supported `concatenate` and
 * `stack` remain outside this module.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.block = block;
exports.dstack = dstack;
exports.columnStack = columnStack;
exports.rowStack = rowStack;
exports.vsplit = vsplit;
exports.hsplit = hsplit;
exports.dsplit = dsplit;
exports.unstack = unstack;
const p2_internal_js_1 = require("./p2-internal.js");
const loader_js_1 = require("./loader.js");
const p2_indexing_js_1 = require("./p2-indexing.js");
function toActiveArray(a) {
    return (0, p2_internal_js_1.toActiveBackend)(a);
}
function toActiveArrays(arrays) {
    return (0, p2_internal_js_1.toActiveBackendAll)(arrays);
}
/** Recursively assemble nested arrays using the historical depth-to-axis rule. */
function block(arrays) {
    function processBlock(input, depth) {
        if ((0, p2_internal_js_1.isNdArrayLike)(input))
            return input;
        if (!Array.isArray(input))
            throw new Error('block input must be arrays or nested lists of arrays');
        if (input.length === 0)
            throw new Error('block requires non-empty arrays');
        const processed = input.map((item) => processBlock(item, depth + 1));
        return (0, loader_js_1.concatenate)(toActiveArrays(processed), depth);
    }
    return processBlock(arrays, 0);
}
function atLeast3d(a) {
    if (a.ndim === 0)
        return a.reshape([1, 1, 1]);
    if (a.ndim === 1)
        return a.reshape([1, a.shape[0], 1]);
    if (a.ndim === 2)
        return a.reshape([a.shape[0], a.shape[1], 1]);
    return a;
}
function dstack(arrays) {
    if (arrays.length === 0)
        throw new Error('need at least one array to dstack');
    const prepared = arrays.map(atLeast3d);
    return (0, loader_js_1.concatenate)(toActiveArrays(prepared), 2);
}
function columnStack(arrays) {
    if (arrays.length === 0)
        throw new Error('need at least one array to columnStack');
    const prepared = arrays.map((a) => {
        if (a.ndim === 1)
            return a.reshape([a.shape[0], 1]);
        if (a.ndim === 2)
            return a;
        throw new Error(`columnStack expects 1-D or 2-D inputs, got ${a.ndim}-D`);
    });
    return (0, loader_js_1.hstack)(toActiveArrays(prepared));
}
function rowStack(arrays) {
    return (0, loader_js_1.vstack)(toActiveArrays(arrays));
}
function splitOnAxis(a, indicesOrSections, axis) {
    const active = toActiveArray(a);
    if (typeof indicesOrSections === 'number') {
        return (0, loader_js_1.splitEqual)(active, indicesOrSections, axis);
    }
    return (0, loader_js_1.split)(active, indicesOrSections, axis);
}
function vsplit(a, indicesOrSections) {
    if (a.ndim < 2)
        throw new Error('vsplit only works on arrays of 2 or more dimensions');
    return splitOnAxis(a, indicesOrSections, 0);
}
function hsplit(a, indicesOrSections) {
    const axis = a.ndim === 1 ? 0 : 1;
    return splitOnAxis(a, indicesOrSections, axis);
}
function dsplit(a, indicesOrSections) {
    if (a.ndim < 3)
        throw new Error('dsplit only works on arrays of 3 or more dimensions');
    return splitOnAxis(a, indicesOrSections, 2);
}
function unstack(a, axis = 0) {
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, a.ndim);
    const out = [];
    for (let i = 0; i < a.shape[ax]; i++) {
        if (typeof a.indexAxis === 'function') {
            out.push(a.indexAxis(ax, i));
            continue;
        }
        const picked = a.take([i], ax);
        out.push((0, p2_indexing_js_1.squeeze)(picked, ax));
    }
    return out;
}
//# sourceMappingURL=p2-stack.js.map