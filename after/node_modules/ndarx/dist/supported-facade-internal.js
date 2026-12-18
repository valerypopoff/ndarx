"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SUPPORTED_ARRAY_RAW = void 0;
exports.unwrapSupportedArray = unwrapSupportedArray;
/**
 * Private handshake between the supported facade and broad implementation
 * modules. This symbol is intentionally absent from both package entrypoints.
 */
exports.SUPPORTED_ARRAY_RAW = Symbol('ndarx.supported-array.raw');
/** Unwrap a supported facade proxy before passing it to a backend receiver. */
function unwrapSupportedArray(value) {
    if (value === null || typeof value !== 'object')
        return value;
    const raw = Reflect.get(value, exports.SUPPORTED_ARRAY_RAW);
    return raw === undefined ? value : raw;
}
//# sourceMappingURL=supported-facade-internal.js.map