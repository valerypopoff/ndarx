"use strict";
/**
 * Private map helpers shared by the experimental ufunc owner and the
 * compatibility barrel's remaining long-tail functions.
 *
 * This module is intentionally domain-local: it may depend on indexing's
 * broadcast implementation, but it must not depend on p2-core or a public
 * entry point.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.unaryMap = unaryMap;
exports.binaryMap = binaryMap;
const p2_internal_js_1 = require("./p2-internal.js");
const p2_indexing_js_1 = require("./p2-indexing.js");
function unaryMap(a, fn, dtype = a.dtype) {
    return (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.flatData)(a).map(fn), a.shape, dtype);
}
function binaryMap(a, b, fn, dtype = a.dtype) {
    // Keep the no-broadcast path in the caller's representation. Besides
    // avoiding an unnecessary promote/broadcast round-trip, this preserves
    // IEEE-754 sign bits that a JS-owned NdArrayLite can still carry (notably
    // for copysign/signbit's signed-NaN handling).
    const sameShape = a.ndim === b.ndim && a.shape.every((dim, i) => dim === b.shape[i]);
    if (sameShape) {
        const leftData = (0, p2_internal_js_1.flatData)(a);
        const rightData = (0, p2_internal_js_1.flatData)(b);
        const out = new Array(leftData.length);
        for (let i = 0; i < leftData.length; i++)
            out[i] = fn(leftData[i], rightData[i]);
        return (0, p2_internal_js_1.makeArray)(out, a.shape, dtype);
    }
    const [left, right] = (0, p2_indexing_js_1.broadcastArrays)(a, b);
    const leftData = (0, p2_internal_js_1.flatData)(left);
    const rightData = (0, p2_internal_js_1.flatData)(right);
    const out = new Array(leftData.length);
    for (let i = 0; i < leftData.length; i++)
        out[i] = fn(leftData[i], rightData[i]);
    return (0, p2_internal_js_1.makeArray)(out, left.shape, dtype);
}
//# sourceMappingURL=p2-ufunc-internal.js.map