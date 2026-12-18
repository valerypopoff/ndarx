"use strict";
/**
 * DType constants and supported-dtype helpers for ndarx.
 *
 * Matches NumPy 2.x dtype system with NEP 50 promotion rules.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.supportedDtypes = exports.dtypes = void 0;
exports.isDType = isDType;
exports.isSupportedDType = isSupportedDType;
exports.isIntegerLike = isIntegerLike;
/** Full implementation dtype registry, including experimental labels. */
exports.dtypes = {
    bool: { name: 'bool', itemsize: 1, char: '?', kind: 'bool' },
    int8: { name: 'int8', itemsize: 1, char: 'b', kind: 'int' },
    int16: { name: 'int16', itemsize: 2, char: 'h', kind: 'int' },
    int32: { name: 'int32', itemsize: 4, char: 'i', kind: 'int' },
    int64: { name: 'int64', itemsize: 8, char: 'l', kind: 'int' },
    uint8: { name: 'uint8', itemsize: 1, char: 'B', kind: 'uint' },
    uint16: { name: 'uint16', itemsize: 2, char: 'H', kind: 'uint' },
    uint32: { name: 'uint32', itemsize: 4, char: 'I', kind: 'uint' },
    uint64: { name: 'uint64', itemsize: 8, char: 'L', kind: 'uint' },
    float16: { name: 'float16', itemsize: 2, char: 'e', kind: 'float' },
    float32: { name: 'float32', itemsize: 4, char: 'f', kind: 'float' },
    float64: { name: 'float64', itemsize: 8, char: 'd', kind: 'float' },
    complex64: { name: 'complex64', itemsize: 8, char: 'F', kind: 'complex' },
    complex128: { name: 'complex128', itemsize: 16, char: 'D', kind: 'complex' },
};
const SUPPORTED_DTYPE_NAMES = [
    'bool',
    'int32',
    'uint8',
    'uint32',
    'float32',
    'float64',
];
/** Metadata for dtype labels that have at least one supported alpha role. */
exports.supportedDtypes = Object.freeze(Object.fromEntries(SUPPORTED_DTYPE_NAMES.map((name) => [name, Object.freeze({ ...exports.dtypes[name] })])));
/** Check if a string is a valid dtype name. */
function isDType(s) {
    return Object.hasOwn(exports.dtypes, s);
}
/** Check whether a string is part of the supported alpha dtype inventory. */
function isSupportedDType(s) {
    return Object.hasOwn(exports.supportedDtypes, s);
}
/**
 * Determine if a JS number should be treated as an integer scalar
 * for NEP 50 "weak scalar" promotion.
 *
 * A number is integer-like if it has no fractional part and is within
 * safe integer range.
 */
function isIntegerLike(n) {
    return Number.isSafeInteger(n);
}
//# sourceMappingURL=dtypes.js.map