"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isin = isin;
exports.in1d = in1d;
exports.intersect1d = intersect1d;
exports.union1d = union1d;
exports.setdiff1d = setdiff1d;
exports.setxor1d = setxor1d;
const p2_internal_js_1 = require("./p2-internal.js");
function membershipValues(element, testElements) {
    const set = new Set((0, p2_internal_js_1.flatData)(testElements));
    return (0, p2_internal_js_1.flatData)(element).map((value) => (set.has(value) ? 1 : 0));
}
/** Return a boolean array indicating whether each element occurs in the test set. */
function isin(element, testElements) {
    const values = membershipValues(element, testElements);
    return (0, p2_internal_js_1.makeArray)(values, element.shape, 'bool');
}
/** One-dimensional membership test, matching NumPy's flattened result shape. */
function in1d(ar1, ar2) {
    const values = membershipValues(ar1, ar2);
    return (0, p2_internal_js_1.makeArray)(values, [values.length], 'bool');
}
function intersect1d(ar1, ar2) {
    const other = new Set((0, p2_internal_js_1.flatData)(ar2));
    const values = [...new Set((0, p2_internal_js_1.flatData)(ar1).filter((value) => other.has(value)))].sort((a, b) => a - b);
    return (0, p2_internal_js_1.makeArray)(values, [values.length], ar1.dtype);
}
function union1d(ar1, ar2) {
    const values = [...new Set([...(0, p2_internal_js_1.flatData)(ar1), ...(0, p2_internal_js_1.flatData)(ar2)])].sort((a, b) => a - b);
    return (0, p2_internal_js_1.makeArray)(values, [values.length], ar1.dtype);
}
function setdiff1d(ar1, ar2) {
    const other = new Set((0, p2_internal_js_1.flatData)(ar2));
    const values = [...new Set((0, p2_internal_js_1.flatData)(ar1).filter((value) => !other.has(value)))].sort((a, b) => a - b);
    return (0, p2_internal_js_1.makeArray)(values, [values.length], ar1.dtype);
}
function setxor1d(ar1, ar2) {
    const a = (0, p2_internal_js_1.flatData)(ar1);
    const b = (0, p2_internal_js_1.flatData)(ar2);
    const setA = new Set(a);
    const setB = new Set(b);
    const values = [...new Set([
            ...a.filter((value) => !setB.has(value)),
            ...b.filter((value) => !setA.has(value)),
        ])].sort((left, right) => left - right);
    return (0, p2_internal_js_1.makeArray)(values, [values.length], ar1.dtype);
}
//# sourceMappingURL=p2-setops.js.map