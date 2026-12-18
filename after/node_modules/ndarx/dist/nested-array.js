"use strict";
/**
 * Checked nested-number input normalization.
 *
 * This is deliberately lower-level than either the broad experimental API or
 * the p2 domain modules. Both can use it without making p2-internal depend on
 * the experimental API implementation.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.inferShapeAndFlatten = inferShapeAndFlatten;
const allocation_guards_js_1 = require("./allocation-guards.js");
/** Infer a checked nested-array shape and flatten its numeric leaves. */
function inferShapeAndFlatten(data) {
    if (typeof data === 'number') {
        return { flat: [data], shape: [] };
    }
    if (!Array.isArray(data)) {
        throw new Error('array(): data must be a number or nested array of numbers');
    }
    const shape = [];
    let current = data;
    // Walk down the first element to infer shape.
    while (Array.isArray(current)) {
        if (shape.length === allocation_guards_js_1.MAX_ARRAY_RANK) {
            throw new Error(`array input rank exceeds the cross-backend limit of ${allocation_guards_js_1.MAX_ARRAY_RANK}`);
        }
        const length = current.length;
        shape.push(length);
        if (length === 0)
            break;
        current = current[0];
    }
    // Validate metadata and allocation before recursively traversing the input.
    const totalSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shape, 'array input');
    const flat = new Array(totalSize);
    flattenRecursiveInto(data, shape, 0, flat, { idx: 0 });
    return { flat, shape };
}
function flattenRecursiveInto(data, shape, depth, out, ref) {
    if (depth === shape.length) {
        if (typeof data !== 'number') {
            throw new Error(`array(): expected number at depth ${depth}, got ${typeof data}`);
        }
        out[ref.idx++] = data;
        return;
    }
    if (!Array.isArray(data)) {
        throw new Error(`array(): expected array at depth ${depth}, got ${typeof data}`);
    }
    const actualLength = data.length;
    if (actualLength !== shape[depth]) {
        throw new Error(`array(): inconsistent array size at depth ${depth}: expected ${shape[depth]}, got ${actualLength}`);
    }
    for (let index = 0; index < shape[depth]; index++) {
        flattenRecursiveInto(data[index], shape, depth + 1, out, ref);
    }
}
//# sourceMappingURL=nested-array.js.map