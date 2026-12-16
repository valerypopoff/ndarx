"use strict";
/**
 * Experimental NEP-50 dtype promotion policy.
 *
 * This module is intentionally imported only by the experimental compatibility
 * layer. The supported root still loads the lightweight dtype registry from
 * `dtypes.ts` without initializing the long-tail promotion matrix.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.promoteTypes = promoteTypes;
const PROMOTION_DTYPE_ORDER = [
    'bool',
    'int8',
    'int16',
    'int32',
    'int64',
    'uint8',
    'uint16',
    'uint32',
    'uint64',
    'float16',
    'float32',
    'float64',
    'complex64',
    'complex128',
];
const PROMOTION_DTYPE_INDEX = Object.freeze(Object.fromEntries(PROMOTION_DTYPE_ORDER.map((name, index) => [name, index])));
const PROMOTION_TABLE = Object.freeze([
    ['bool', 'int8', 'int16', 'int32', 'int64', 'uint8', 'uint16', 'uint32', 'uint64', 'float16', 'float32', 'float64', 'complex64', 'complex128'],
    ['int8', 'int8', 'int16', 'int32', 'int64', 'int16', 'int32', 'int64', 'float64', 'float16', 'float32', 'float64', 'complex64', 'complex128'],
    ['int16', 'int16', 'int16', 'int32', 'int64', 'int16', 'int32', 'int64', 'float64', 'float32', 'float32', 'float64', 'complex64', 'complex128'],
    ['int32', 'int32', 'int32', 'int32', 'int64', 'int32', 'int32', 'int64', 'float64', 'float64', 'float64', 'float64', 'complex128', 'complex128'],
    ['int64', 'int64', 'int64', 'int64', 'int64', 'int64', 'int64', 'int64', 'float64', 'float64', 'float64', 'float64', 'complex128', 'complex128'],
    ['uint8', 'int16', 'int16', 'int32', 'int64', 'uint8', 'uint16', 'uint32', 'uint64', 'float16', 'float32', 'float64', 'complex64', 'complex128'],
    ['uint16', 'int32', 'int32', 'int32', 'int64', 'uint16', 'uint16', 'uint32', 'uint64', 'float32', 'float32', 'float64', 'complex64', 'complex128'],
    ['uint32', 'int64', 'int64', 'int64', 'int64', 'uint32', 'uint32', 'uint32', 'uint64', 'float64', 'float64', 'float64', 'complex128', 'complex128'],
    ['uint64', 'float64', 'float64', 'float64', 'float64', 'uint64', 'uint64', 'uint64', 'uint64', 'float64', 'float64', 'float64', 'complex128', 'complex128'],
    ['float16', 'float16', 'float32', 'float64', 'float64', 'float16', 'float32', 'float64', 'float64', 'float16', 'float32', 'float64', 'complex64', 'complex128'],
    ['float32', 'float32', 'float32', 'float64', 'float64', 'float32', 'float32', 'float64', 'float64', 'float32', 'float32', 'float64', 'complex64', 'complex128'],
    ['float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'float64', 'complex128', 'complex128'],
    ['complex64', 'complex64', 'complex64', 'complex128', 'complex128', 'complex64', 'complex64', 'complex128', 'complex128', 'complex64', 'complex64', 'complex128', 'complex64', 'complex128'],
    ['complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128', 'complex128'],
]);
/** Return the NumPy-style promoted dtype for two experimental or stable labels. */
function promoteTypes(type1, type2) {
    const first = PROMOTION_DTYPE_INDEX[type1];
    if (first === undefined)
        throw new Error(`unknown dtype '${type1}'`);
    const second = PROMOTION_DTYPE_INDEX[type2];
    if (second === undefined)
        throw new Error(`unknown dtype '${type2}'`);
    return PROMOTION_TABLE[first][second];
}
//# sourceMappingURL=experimental-dtype-policy.js.map