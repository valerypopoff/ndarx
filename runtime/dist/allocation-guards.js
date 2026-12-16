"use strict";
/** Cross-backend allocation and metadata limits shared by the JS facade. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.INT32_MAX = exports.MAX_JS_NUMBER_STAGING_ELEMENTS = exports.JS_NUMBER_STAGING_BYTES_PER_ELEMENT = exports.MAX_ARRAY_RANK = exports.MAX_ARRAY_BYTES = void 0;
exports.intrinsicTypedArrayLength = intrinsicTypedArrayLength;
exports.intrinsicTypedArrayBuffer = intrinsicTypedArrayBuffer;
exports.intrinsicTypedArrayName = intrinsicTypedArrayName;
exports.isSharedArrayBuffer = isSharedArrayBuffer;
exports.validateMetadataVectorLength = validateMetadataVectorLength;
exports.snapshotNumberVector = snapshotNumberVector;
exports.validateShapeVector = validateShapeVector;
exports.checkedShapeProduct = checkedShapeProduct;
exports.checkedJsNumberStagingSize = checkedJsNumberStagingSize;
exports.checkedArrayByteSize = checkedArrayByteSize;
exports.MAX_ARRAY_BYTES = 1024 * 1024 * 1024;
exports.MAX_ARRAY_RANK = 64;
exports.JS_NUMBER_STAGING_BYTES_PER_ELEMENT = 8;
exports.MAX_JS_NUMBER_STAGING_ELEMENTS = Math.floor(exports.MAX_ARRAY_BYTES / exports.JS_NUMBER_STAGING_BYTES_PER_ELEMENT);
exports.INT32_MAX = 0x7fff_ffff;
const TYPED_ARRAY_PROTOTYPE = Object.getPrototypeOf(Uint8Array.prototype);
const TYPED_ARRAY_LENGTH_GETTER = Object.getOwnPropertyDescriptor(TYPED_ARRAY_PROTOTYPE, 'length')?.get;
const TYPED_ARRAY_BUFFER_GETTER = Object.getOwnPropertyDescriptor(TYPED_ARRAY_PROTOTYPE, 'buffer')?.get;
const TYPED_ARRAY_NAME_GETTER = Object.getOwnPropertyDescriptor(TYPED_ARRAY_PROTOTYPE, Symbol.toStringTag)?.get;
const SHARED_ARRAY_BUFFER_BYTE_LENGTH_GETTER = typeof SharedArrayBuffer === 'undefined'
    ? undefined
    : Object.getOwnPropertyDescriptor(SharedArrayBuffer.prototype, 'byteLength')?.get;
function intrinsicTypedArrayLength(value) {
    if (!TYPED_ARRAY_LENGTH_GETTER)
        throw new Error('TypedArray length getter is unavailable');
    try {
        return Number(TYPED_ARRAY_LENGTH_GETTER.call(value));
    }
    catch {
        throw new TypeError('expected a genuine TypedArray');
    }
}
function intrinsicTypedArrayBuffer(value) {
    if (!TYPED_ARRAY_BUFFER_GETTER)
        throw new Error('TypedArray buffer getter is unavailable');
    try {
        return TYPED_ARRAY_BUFFER_GETTER.call(value);
    }
    catch {
        throw new TypeError('expected a genuine TypedArray');
    }
}
function intrinsicTypedArrayName(value) {
    if (!TYPED_ARRAY_NAME_GETTER)
        throw new Error('TypedArray name getter is unavailable');
    try {
        const name = TYPED_ARRAY_NAME_GETTER.call(value);
        if (typeof name !== 'string')
            throw new TypeError();
        return name;
    }
    catch {
        throw new TypeError('expected a genuine TypedArray');
    }
}
function isSharedArrayBuffer(value) {
    if (!SHARED_ARRAY_BUFFER_BYTE_LENGTH_GETTER)
        return false;
    try {
        SHARED_ARRAY_BUFFER_BYTE_LENGTH_GETTER.call(value);
        return true;
    }
    catch {
        return false;
    }
}
function validateMetadataVectorLength(value, context, maxLength = exports.MAX_ARRAY_RANK) {
    const { length } = value;
    if (!Number.isSafeInteger(length) || length < 0 || length > maxLength) {
        throw new Error(`${context}: metadata length ${length} exceeds the limit of ${maxLength}`);
    }
    return length;
}
function snapshotNumberVector(value, context, maxLength = exports.MAX_ARRAY_RANK) {
    const length = validateMetadataVectorLength(value, context, maxLength);
    const snapshot = new Array(length);
    for (let i = 0; i < length; i++) {
        const item = value[i];
        if (typeof item !== 'number') {
            throw new TypeError(`${context}: expected a numeric value at index ${i}`);
        }
        snapshot[i] = item;
    }
    return snapshot;
}
function validateShapeVector(shape, context) {
    if (!Array.isArray(shape)) {
        throw new TypeError(`${context}: expected a shape array`);
    }
    const length = validateMetadataVectorLength(shape, context);
    const out = new Array(length);
    for (let i = 0; i < out.length; i++) {
        const dimension = shape[i];
        if (typeof dimension !== 'number') {
            throw new TypeError(`${context}: expected a numeric shape dimension at axis ${i}`);
        }
        if (!Number.isSafeInteger(dimension) || dimension < 0 || dimension > exports.INT32_MAX) {
            throw new Error(`${context}: invalid shape dimension ${dimension} at axis ${i}; `
                + `expected non-negative integers; each must be a safe integer within the cross-backend limit of ${exports.INT32_MAX}`);
        }
        out[i] = dimension;
    }
    return out;
}
function checkedShapeProduct(shape, context) {
    const normalized = validateShapeVector(shape, context);
    if (normalized.length === 0)
        return 1;
    if (normalized.includes(0))
        return 0;
    let size = 1;
    for (const dimension of normalized) {
        if (size > Math.floor(Number.MAX_SAFE_INTEGER / dimension)) {
            throw new Error(`${context}: shape product overflow for shape [${normalized.join(', ')}]`);
        }
        size *= dimension;
    }
    return size;
}
function checkedJsNumberStagingSize(shape, context) {
    return checkedArrayByteSize(shape, exports.JS_NUMBER_STAGING_BYTES_PER_ELEMENT, context);
}
function checkedArrayByteSize(shape, bytesPerElement, context) {
    if (!Number.isSafeInteger(bytesPerElement) || bytesPerElement <= 0) {
        throw new Error(`${context}: invalid element size ${bytesPerElement}`);
    }
    const size = checkedShapeProduct(shape, context);
    const maxElements = Math.floor(exports.MAX_ARRAY_BYTES / bytesPerElement);
    if (size > maxElements) {
        throw new Error(`${context}: array byte size ${size * bytesPerElement} exceeds `
            + `ndarx's temporary per-array limit of ${exports.MAX_ARRAY_BYTES} bytes`);
    }
    return size;
}
//# sourceMappingURL=allocation-guards.js.map