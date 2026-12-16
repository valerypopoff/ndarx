"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.matmul = exports.dot = exports.std = exports.variance = exports.nanmax = exports.nanmin = exports.nanmean = exports.nansum = exports.argmax = exports.argmin = exports.prod = exports.max = exports.min = exports.mean = exports.sum = exports.greaterEqual = exports.greater = exports.lessEqual = exports.less = exports.notEqual = exports.equal = exports.log = exports.exp = exports.sqrt = exports.abs = exports.negative = exports.power = exports.divide = exports.multiply = exports.subtract = exports.add = exports.NdArray = exports.wasmTierFlavor = exports.tier = void 0;
exports.array = array;
exports.arrayFromFlat = arrayFromFlat;
exports.zeros = zeros;
exports.ones = ones;
exports.full = full;
exports.arange = arange;
exports.linspace = linspace;
exports.fromFloat64Array = fromFloat64Array;
exports.fromInt32Array = fromInt32Array;
exports.fromFloat32Array = fromFloat32Array;
exports.frombuffer = frombuffer;
exports.toTypedArray = toTypedArray;
exports.toBuffer = toBuffer;
exports.ascontiguousarray = ascontiguousarray;
exports.take = take;
exports.broadcastTo = broadcastTo;
exports.concatenate = concatenate;
exports.stack = stack;
exports.vstack = vstack;
exports.hstack = hstack;
exports.tolist = tolist;
const api_js_1 = require("./api.js");
const loader_js_1 = require("./loader.js");
const interop_js_1 = require("./interop.js");
const errors_js_1 = require("./errors.js");
const supported_facade_internal_js_1 = require("./supported-facade-internal.js");
const allocation_guards_js_1 = require("./allocation-guards.js");
exports.tier = loader_js_1.tier;
exports.wasmTierFlavor = loader_js_1.wasmTierFlavor;
const FLOAT64_ONLY = ['float64'];
const FLOAT_DTYPES = ['float32', 'float64'];
const BOOL_ONLY = ['bool'];
const CONSTRUCTION_DTYPES = ['bool', 'int32', 'float32', 'float64'];
const RANGE_DTYPES = ['int32', 'uint32', 'float64'];
const FROMBUFFER_DTYPES = ['uint8', 'float64'];
const TYPED_ARRAY_DTYPES = ['int32', 'float32', 'float64'];
const CAST_DTYPES = ['bool', 'int32', 'uint32', 'float32', 'float64'];
const RECORDED_CAST_TARGETS = new Map([
    ['bool', 'int32'],
    ['int32', 'float64'],
    ['uint32', 'float32'],
    ['float64', 'int32'],
]);
const SUPPORTED_DTYPES = ['bool', 'int32', 'uint8', 'uint32', 'float32', 'float64'];
const SUPPORTED_ARRAY_PROPERTIES = [
    'T',
    'dtype',
    'isCContiguous',
    'isFContiguous',
    'isView',
    'itemSize',
    'nbytes',
    'ndim',
    'shape',
    'size',
    'strides',
];
const SUPPORTED_ARRAY_METHODS = [
    'astype',
    'booleanMask',
    'copy',
    'flatten',
    'getItem',
    'item',
    'mayShareMemory',
    'reshape',
    'sharesMemory',
    'take',
    'toF64Array',
    'tolist',
];
const supportedArrayPropertyNames = new Set(SUPPORTED_ARRAY_PROPERTIES);
const supportedArrayMethodNames = new Set(SUPPORTED_ARRAY_METHODS);
const supportedArrayMemberNames = [
    ...SUPPORTED_ARRAY_PROPERTIES,
    ...SUPPORTED_ARRAY_METHODS,
].sort();
const stableProxyByInternal = new WeakMap();
const stateByStableProxy = new WeakMap();
const readStableArrayMetadata = (array) => {
    // Metadata belongs to the facade's existing ownership record. A separate
    // raw-array WeakMap adds an ephemeron table to every large-buffer lifetime;
    // under incremental GC, the composed workflow retained entire old batches.
    // Trusted experimental arrays without a facade simply read fresh metadata.
    const proxy = stableProxyByInternal.get(array);
    const state = proxy === undefined ? undefined : stateByStableProxy.get(proxy);
    const cached = state?.metadata;
    if (cached !== undefined)
        return cached;
    const raw = (0, loader_js_1.invokeStableBackendMethod)(array, 'metadata');
    const metadata = Object.freeze({
        shape: Object.freeze(Array.from(raw.shape)),
        strides: Object.freeze(Array.from(raw.strides)),
        dtype: raw.dtype,
        ndim: raw.ndim,
        size: raw.size,
        nbytes: raw.nbytes,
        itemSize: raw.itemSize,
        isView: raw.isView,
        isCContiguous: raw.isCContiguous,
        isFContiguous: raw.isFContiguous,
    });
    if (state !== undefined)
        state.metadata = metadata;
    return metadata;
};
const StableNdArrayFacade = function NdArray() {
    throw new errors_js_1.NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] NdArray cannot be constructed directly; use a supported factory');
};
Object.defineProperty(StableNdArrayFacade, Symbol.hasInstance, {
    configurable: false,
    value: (value) => value !== null
        && typeof value === 'object'
        && stateByStableProxy.has(value),
});
exports.NdArray = StableNdArrayFacade;
const formatDtypes = (dtypes) => dtypes.length === 1
    ? dtypes[0]
    : dtypes.length === 2
        ? `${dtypes[0]} or ${dtypes[1]}`
        : `${dtypes.slice(0, -1).join(', ')}, or ${dtypes[dtypes.length - 1]}`;
const dtypeFailure = (operation, received, supported) => {
    let rendered;
    try {
        rendered = typeof received === 'string' ? received : String(received);
    }
    catch {
        rendered = '<unprintable>';
    }
    throw new errors_js_1.NdarxError('NDARX_E_DTYPE', `[NDARX_E_DTYPE] ${operation} supports ${formatDtypes(supported)}; received ${rendered}`);
};
const requireRequestedDtype = (operation, requested, supported, defaultDtype) => {
    const dtype = requested === undefined ? defaultDtype : requested;
    if (typeof dtype !== 'string' || !supported.includes(dtype)) {
        dtypeFailure(operation, dtype, supported);
    }
};
function requireArrayDtype(operation, array, supported) {
    if (array === null || typeof array !== 'object') {
        throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] ${operation} expects an ndarx array`);
    }
    const internal = stateByStableProxy.get(array)?.array;
    if (internal === undefined && !(0, loader_js_1.isTrustedNdArray)(array)) {
        throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] ${operation} expects an ndarx array`);
    }
    const dtype = readStableArrayMetadata((internal ?? array)).dtype;
    if (typeof dtype !== 'string' || !supported.includes(dtype)) {
        dtypeFailure(operation, dtype, supported);
    }
}
const requireSameFloatDtype = (operation, left, right) => {
    requireArrayDtype(operation, left, FLOAT_DTYPES);
    requireArrayDtype(operation, right, FLOAT_DTYPES);
    const dtype = readStableArrayMetadata(toInternal(left)).dtype;
    if (dtype !== readStableArrayMetadata(toInternal(right)).dtype) {
        throw new errors_js_1.NdarxError('NDARX_E_DTYPE', `[NDARX_E_DTYPE] ${operation} requires matching floating dtypes`);
    }
    return dtype;
};
const getArrayShape = (array) => readStableArrayMetadata(toInternal(array)).shape;
const getArrayStrides = (array) => readStableArrayMetadata(toInternal(array)).strides;
const requireRankAtMost = (operation, array, maximum) => {
    const rank = getArrayShape(array).length;
    if (rank > maximum) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} supports arrays with rank at most ${maximum}; received rank ${rank}`);
    }
};
const requireRankExactly = (operation, array, expected) => {
    const rank = getArrayShape(array).length;
    if (rank !== expected) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} supports rank-${expected} arrays; received rank ${rank}`);
    }
};
const isContiguousBroadcastView = (shape, strides) => {
    if (shape.length !== strides.length || !strides.some((stride) => stride === 0))
        return false;
    let expectedStride = 1;
    for (let axis = shape.length - 1; axis >= 0; axis -= 1) {
        const dimension = shape[axis] ?? 0;
        const stride = strides[axis];
        if (stride === 0 || dimension <= 1)
            continue;
        if (stride !== expectedStride)
            return false;
        expectedStride *= dimension;
    }
    return true;
};
const requireCContiguous = (operation, array, allowBroadcastView = false) => {
    const contiguous = readStableArrayMetadata(toInternal(array)).isCContiguous;
    const broadcastView = allowBroadcastView
        && isContiguousBroadcastView(getArrayShape(array), getArrayStrides(array));
    if (!contiguous && !broadcastView) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} supports C-contiguous${allowBroadcastView ? ' or zero-stride broadcast' : ''} input`);
    }
};
const requireCOrFContiguous = (operation, array) => {
    const metadata = readStableArrayMetadata(toInternal(array));
    if (!metadata.isCContiguous && !metadata.isFContiguous) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} supports contiguous arrays or transpose views`);
    }
};
const shapesEqual = (left, right) => left.length === right.length
    && left.every((dimension, index) => dimension === right[index]);
const requireSameShape = (operation, left, right) => {
    if (!shapesEqual(getArrayShape(left), getArrayShape(right))) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} supports equal-shape operands in the alpha contract`);
    }
};
const requireRecordedBinaryShapes = (operation, left, right, outputItemSize = 8) => {
    const leftShape = getArrayShape(left);
    const rightShape = getArrayShape(right);
    // Preserve the previously accepted equal-shape ranks through the global
    // bound; only newly promoted unequal-shape broadcasting is rank-0..3.
    if (shapesEqual(leftShape, rightShape))
        return;
    const rank = Math.max(leftShape.length, rightShape.length);
    if (rank > 3) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} operand shapes are outside the recorded alpha broadcasting cases`);
    }
    const output = new Array(rank);
    for (let axis = 0; axis < rank; axis++) {
        const leftDimension = leftShape[axis - (rank - leftShape.length)] ?? 1;
        const rightDimension = rightShape[axis - (rank - rightShape.length)] ?? 1;
        if (leftDimension !== rightDimension && leftDimension !== 1 && rightDimension !== 1) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} operand shapes cannot broadcast`);
        }
        output[axis] = leftDimension === 1 ? rightDimension : leftDimension;
    }
    (0, allocation_guards_js_1.checkedArrayByteSize)(output, outputItemSize, `${operation} broadcast output`);
};
function requireIntegerIndices(operation, indices) {
    if (!Array.isArray(indices)) {
        throw new errors_js_1.NdarxError('NDARX_E_INDEX', `[NDARX_E_INDEX] ${operation} expects a list of safe-integer indices`);
    }
}
const snapshotIntegerIndices = (operation, indices) => {
    requireIntegerIndices(operation, indices);
    const length = indices.length;
    if (!Number.isSafeInteger(length) || length < 0
        || length > allocation_guards_js_1.MAX_JS_NUMBER_STAGING_ELEMENTS) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} index list exceeds the temporary staging limit`);
    }
    const snapshot = new Array(length);
    for (let index = 0; index < length; index += 1) {
        if (!Object.hasOwn(indices, index)) {
            throw new errors_js_1.NdarxError('NDARX_E_INDEX', `[NDARX_E_INDEX] ${operation} expects a dense list of safe-integer indices`);
        }
        const value = indices[index];
        if (!Number.isSafeInteger(value)) {
            throw new errors_js_1.NdarxError('NDARX_E_INDEX', `[NDARX_E_INDEX] ${operation} expects a list of safe-integer indices`);
        }
        snapshot[index] = value;
    }
    return snapshot;
};
function requireSafeIntegerAxis(operation, axis) {
    if (!Number.isSafeInteger(axis)) {
        throw new errors_js_1.NdarxError('NDARX_E_AXIS', `[NDARX_E_AXIS] ${operation} expects one safe-integer axis`);
    }
}
const snapshotOptions = (operation, options, supportedKeys) => {
    if (options === undefined)
        return undefined;
    if (options === null || typeof options !== 'object' || Array.isArray(options)) {
        throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] ${operation} options must be an object`);
    }
    const ownKeys = Reflect.ownKeys(options);
    const unsupported = ownKeys.find((key) => typeof key !== 'string' || !supportedKeys.includes(key));
    if (unsupported !== undefined) {
        const rendered = typeof unsupported === 'symbol'
            ? unsupported.toString()
            : unsupported;
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} option ${rendered} is available only from ndarx/experimental`);
    }
    const snapshot = {};
    const ownStringKeys = new Set(ownKeys.filter((key) => typeof key === 'string'));
    for (const key of supportedKeys) {
        if (!ownStringKeys.has(key))
            continue;
        const value = Reflect.get(options, key);
        if (value !== undefined)
            snapshot[key] = value;
    }
    return snapshot;
};
const requireCallArity = (operation, actual, minimum, maximum = minimum) => {
    if (actual < minimum || actual > maximum) {
        const expected = minimum === maximum ? String(minimum) : `${minimum}-${maximum}`;
        throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] ${operation} expects ${expected} positional argument${maximum === 1 ? '' : 's'}; received ${actual}`);
    }
};
const toInternal = (array) => {
    if (array !== null && typeof array === 'object') {
        const internal = stateByStableProxy.get(array)?.array;
        if (internal !== undefined)
            return internal;
    }
    return array;
};
const invokeInternalMethod = (array, name, args = []) => (0, loader_js_1.invokeStableBackendMethod)(array, name, args);
const buildSupportedList = (flat, shape, depth, offset) => {
    const dimension = shape[depth];
    if (depth === shape.length - 1)
        return flat.slice(offset, offset + dimension);
    const innerSize = shape.slice(depth + 1).reduce((product, size) => product * size, 1);
    const nested = new Array(dimension);
    for (let index = 0; index < dimension; index += 1) {
        nested[index] = buildSupportedList(flat, shape, depth + 1, offset + index * innerSize);
    }
    return nested;
};
const stableTolist = (array) => {
    const shape = getArrayShape(array);
    const values = invokeInternalMethod(array, 'toF64Array');
    const flat = Array.isArray(values) ? values : Array.from(values);
    if (shape.length === 0)
        return flat[0] ?? 0;
    return buildSupportedList(flat, shape, 0, 0);
};
const SUPPORTED_METHOD_ARITY = {
    astype: 1,
    booleanMask: 1,
    copy: 0,
    flatten: 0,
    getItem: 1,
    item: 1,
    mayShareMemory: 1,
    reshape: 1,
    sharesMemory: 1,
    take: 2,
    toF64Array: 0,
    tolist: 0,
};
const requireMethodArity = (name, args) => {
    const expected = SUPPORTED_METHOD_ARITY[name];
    if (args.length !== expected) {
        throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] NdArray.${name} expects ${expected} argument${expected === 1 ? '' : 's'}; received ${args.length}`);
    }
};
const normalizeSupportedIndex = (index, rank) => {
    if (typeof index === 'number') {
        if (!Number.isSafeInteger(index)) {
            throw new errors_js_1.NdarxError('NDARX_E_INDEX', '[NDARX_E_INDEX] NdArray.getItem numeric indices must be safe integers');
        }
        return String(index);
    }
    if (typeof index !== 'string') {
        throw new errors_js_1.NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] NdArray.getItem expects an integer or an index string');
    }
    const tokens = index.split(',').map((token) => token.trim());
    const integer = /^-?\d+$/;
    const slice = /^(?:-?\d+)?:(?:-?\d+)?(?::(?:-?\d+)?)?$/;
    if (tokens.length === 0
        || tokens.some((token) => token.length === 0
            || (token !== '...' && !integer.test(token) && !slice.test(token)))
        || tokens.filter((token) => token === '...').length > 1) {
        throw new errors_js_1.NdarxError('NDARX_E_INDEX', `[NDARX_E_INDEX] NdArray.getItem index ${JSON.stringify(index)} is outside the alpha integer/slice/ellipsis grammar`);
    }
    if (tokens.filter((token) => token !== '...').length > rank) {
        throw new errors_js_1.NdarxError('NDARX_E_INDEX', `[NDARX_E_INDEX] NdArray.getItem received too many indices for a rank-${rank} array`);
    }
    if (tokens.some((token) => {
        const parts = token.split(':');
        return parts.length === 3 && parts[2] !== '' && Number(parts[2]) === 0;
    })) {
        throw new errors_js_1.NdarxError('NDARX_E_INDEX', '[NDARX_E_INDEX] NdArray.getItem slice step cannot be zero');
    }
    return index;
};
const callSupportedArrayMethod = (array, name, args) => (0, errors_js_1.invokeSupported)(() => {
    requireMethodArity(name, args);
    switch (name) {
        case 'astype': {
            requireArrayDtype('NdArray.astype', array, CAST_DTYPES);
            requireCContiguous('NdArray.astype', array);
            if (args[0] === undefined)
                dtypeFailure('NdArray.astype', args[0], CAST_DTYPES);
            requireRequestedDtype('NdArray.astype', args[0], CAST_DTYPES, 'float64');
            const arrayDtype = readStableArrayMetadata(array).dtype;
            if (RECORDED_CAST_TARGETS.get(arrayDtype) !== args[0]) {
                throw new errors_js_1.NdarxError('NDARX_E_DTYPE', `[NDARX_E_DTYPE] NdArray.astype does not support ${arrayDtype} -> ${String(args[0])} in the alpha contract`);
            }
            if (arrayDtype === 'float64' && args[0] === 'int32') {
                const values = invokeInternalMethod(array, 'toF64Array');
                // toF64Array is already a detached traversal snapshot. Scan it in
                // place so the value-domain guard does not allocate a second full-size
                // JavaScript copy before allocating the cast result.
                for (const value of values) {
                    if (!Number.isSafeInteger(value)
                        || value < -2_147_483_648
                        || value > 2_147_483_647) {
                        throw new errors_js_1.NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] NdArray.astype float64 -> int32 requires safe-integer in-range values');
                    }
                }
            }
            return toSupported(invokeInternalMethod(array, 'astype', args));
        }
        case 'booleanMask': {
            requireArrayDtype('NdArray.booleanMask', array, FLOAT64_ONLY);
            requireArrayDtype('NdArray.booleanMask mask', args[0], BOOL_ONLY);
            requireCContiguous('NdArray.booleanMask', array);
            requireCContiguous('NdArray.booleanMask mask', args[0]);
            requireRankAtMost('NdArray.booleanMask', array, 2);
            requireRankAtMost('NdArray.booleanMask mask', args[0], 2);
            requireSameShape('NdArray.booleanMask', array, args[0]);
            const [mask, ...rest] = args;
            return toSupported(invokeInternalMethod(array, 'booleanMask', [
                toInternal(mask),
                ...rest,
            ]));
        }
        case 'getItem':
            requireArrayDtype(`NdArray.${name}`, array, FLOAT_DTYPES);
            requireCContiguous(`NdArray.${name}`, array);
            return toSupported(invokeInternalMethod(array, 'getItem', [
                normalizeSupportedIndex(args[0], getArrayShape(array).length),
            ]));
        case 'reshape':
            requireArrayDtype('NdArray.reshape', array, FLOAT_DTYPES);
            requireCContiguous('NdArray.reshape', array);
            requireRankAtMost('NdArray.reshape input', array, 3);
            return toSupported(invokeInternalMethod(array, 'reshape', [
                normalizeReshapeShape(args[0]),
            ]));
        case 'copy':
        case 'flatten':
            requireArrayDtype(`NdArray.${name}`, array, FLOAT_DTYPES);
            return toSupported(invokeInternalMethod(array, name, args));
        case 'take':
            requireArrayDtype('NdArray.take', array, FLOAT64_ONLY);
            requireCContiguous('NdArray.take', array);
            args[0] = snapshotIntegerIndices('NdArray.take', args[0]);
            requireSafeIntegerAxis('NdArray.take', args[1]);
            return toSupported(invokeInternalMethod(array, 'take', args));
        case 'tolist':
            requireArrayDtype('NdArray.tolist', array, FLOAT_DTYPES);
            requireCContiguous('NdArray.tolist', array);
            requireRankAtMost('NdArray.tolist', array, 3);
            return stableTolist(array);
        case 'item':
            requireArrayDtype('NdArray.item', array, SUPPORTED_DTYPES);
            if (!Array.isArray(args[0])) {
                throw new errors_js_1.NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] NdArray.item expects an explicit index array');
            }
            const itemIndices = snapshotIntegerIndices('NdArray.item', args[0]);
            args[0] = itemIndices;
            if (itemIndices.length !== getArrayShape(array).length) {
                throw new errors_js_1.NdarxError('NDARX_E_INDEX', `[NDARX_E_INDEX] NdArray.item expects ${getArrayShape(array).length} safe-integer indices`);
            }
            return invokeInternalMethod(array, 'item', args);
        case 'toF64Array':
            requireArrayDtype(`NdArray.${name}`, array, SUPPORTED_DTYPES);
            return invokeInternalMethod(array, 'toF64Array', args);
        case 'mayShareMemory':
        case 'sharesMemory': {
            requireArrayDtype(`NdArray.${name}`, array, SUPPORTED_DTYPES);
            requireArrayDtype(`NdArray.${name} other`, args[0], SUPPORTED_DTYPES);
            const [other, ...rest] = args;
            return invokeInternalMethod(array, name, [
                toInternal(other),
                ...rest,
            ]);
        }
    }
});
const getSupportedArrayProperty = (array, name) => (0, errors_js_1.invokeSupported)(() => {
    if (name === 'T') {
        requireArrayDtype('NdArray.T', array, FLOAT_DTYPES);
        requireCOrFContiguous('NdArray.T', array);
        requireRankAtMost('NdArray.T', array, 3);
        return toSupported((0, loader_js_1.readStableBackendProperty)(array, name));
    }
    return readStableArrayMetadata(array)[name];
});
const getStableReceiver = (receiver, member) => {
    if (receiver === null || typeof receiver !== 'object') {
        throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] NdArray.${member} requires a supported ndarx array receiver`);
    }
    const array = stateByStableProxy.get(receiver)?.array;
    if (array === undefined) {
        throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] NdArray.${member} requires a supported ndarx array receiver`);
    }
    return array;
};
// A dedicated, null-rooted facade prototype keeps the complete observable
// prototype chain aligned with the contracted member snapshot. The exported
// constructor token uses Symbol.hasInstance, so this does not expose or mutate
// the shared native/Wasm prototype used by the experimental entry point.
const supportedArrayPrototype = Object.create(null);
for (const name of SUPPORTED_ARRAY_PROPERTIES) {
    Object.defineProperty(supportedArrayPrototype, name, {
        configurable: false,
        enumerable: false,
        get() {
            return getSupportedArrayProperty(getStableReceiver(this, name), name);
        },
    });
}
for (const name of SUPPORTED_ARRAY_METHODS) {
    Object.defineProperty(supportedArrayPrototype, name, {
        configurable: false,
        enumerable: false,
        writable: false,
        value: function supportedArrayMethod(...args) {
            return callSupportedArrayMethod(getStableReceiver(this, name), name, args);
        },
    });
}
Object.defineProperty(StableNdArrayFacade, 'prototype', {
    configurable: false,
    value: supportedArrayPrototype,
    writable: false,
});
Object.preventExtensions(supportedArrayPrototype);
const toSupported = (array) => {
    if (array === null || typeof array !== 'object') {
        throw new errors_js_1.NdarxError('NDARX_E_INTERNAL', '[NDARX_E_INTERNAL] selected backend returned a non-array result');
    }
    if (stateByStableProxy.has(array)) {
        return array;
    }
    if (!(0, loader_js_1.isTrustedNdArray)(array)) {
        throw new errors_js_1.NdarxError('NDARX_E_INTERNAL', '[NDARX_E_INTERNAL] selected backend returned an untrusted array result');
    }
    const existing = stableProxyByInternal.get(array);
    if (existing !== undefined)
        return existing;
    let proxy;
    const target = Object.create(null);
    const handler = {
        get(_target, property, receiver) {
            if (property === supported_facade_internal_js_1.SUPPORTED_ARRAY_RAW)
                return array;
            if (typeof property !== 'string')
                return undefined;
            if (supportedArrayPropertyNames.has(property) || supportedArrayMethodNames.has(property)) {
                return Reflect.get(supportedArrayPrototype, property, receiver);
            }
            return undefined;
        },
        has(_target, property) {
            return typeof property === 'string'
                && (supportedArrayPropertyNames.has(property) || supportedArrayMethodNames.has(property));
        },
        getPrototypeOf() {
            return supportedArrayPrototype;
        },
        ownKeys() {
            return supportedArrayMemberNames;
        },
        getOwnPropertyDescriptor(_target, property) {
            if (typeof property !== 'string')
                return undefined;
            if (!supportedArrayPropertyNames.has(property) && !supportedArrayMethodNames.has(property)) {
                return undefined;
            }
            const descriptor = Reflect.getOwnPropertyDescriptor(supportedArrayPrototype, property);
            return descriptor === undefined ? undefined : { ...descriptor, configurable: true };
        },
        set() {
            return false;
        },
        defineProperty() {
            return false;
        },
        deleteProperty() {
            return false;
        },
        setPrototypeOf() {
            return false;
        },
        preventExtensions() {
            return false;
        },
    };
    proxy = new Proxy(target, handler);
    stableProxyByInternal.set(array, proxy);
    stateByStableProxy.set(proxy, { array });
    return proxy;
};
const createInternalArray = api_js_1.array;
const snapshotNumericArrayInput = (data, maximumRank, depth = 0) => {
    if (typeof data === 'number')
        return data;
    if (!Array.isArray(data)) {
        throw new errors_js_1.NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] array expects a numeric scalar or a rectangular numeric array');
    }
    if (depth >= maximumRank) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] array supports nested input with rank at most ${maximumRank}`);
    }
    const length = data.length;
    if (!Number.isSafeInteger(length) || length < 0
        || length > allocation_guards_js_1.MAX_JS_NUMBER_STAGING_ELEMENTS) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] array input exceeds the temporary staging limit');
    }
    const snapshot = new Array(length);
    for (let index = 0; index < length; index += 1) {
        if (!Object.hasOwn(data, index)) {
            throw new errors_js_1.NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] array expects a dense rectangular numeric array');
        }
        snapshot[index] = snapshotNumericArrayInput(data[index], maximumRank, depth + 1);
    }
    return snapshot;
};
const normalizeShapeRankAtMost = (operation, shape, maximum) => {
    const normalized = (0, allocation_guards_js_1.validateShapeVector)(shape, `${operation} shape`);
    if (normalized.length > maximum) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} supports shapes with rank at most ${maximum}; received rank ${normalized.length}`);
    }
    return normalized;
};
const normalizeReshapeShape = (shape) => {
    if (!Array.isArray(shape)) {
        throw new errors_js_1.NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] NdArray.reshape expects a shape array');
    }
    const length = shape.length;
    if (length > 3) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] NdArray.reshape output supports shapes with rank at most 3; received rank ${length}`);
    }
    let inferredDimensions = 0;
    const normalized = new Array(length);
    for (let axis = 0; axis < length; axis += 1) {
        if (!Object.hasOwn(shape, axis)) {
            throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] NdArray.reshape expects a numeric dimension at axis ${axis}`);
        }
        const dimension = shape[axis];
        if (typeof dimension !== 'number') {
            throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] NdArray.reshape expects a numeric dimension at axis ${axis}`);
        }
        if (!Number.isSafeInteger(dimension)
            || dimension < -1
            || dimension > allocation_guards_js_1.INT32_MAX) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] NdArray.reshape dimension ${String(dimension)} at axis ${axis} must be -1 or a non-negative safe integer no larger than ${allocation_guards_js_1.INT32_MAX}`);
        }
        if (dimension === -1 && ++inferredDimensions > 1) {
            throw new errors_js_1.NdarxError('NDARX_E_RESHAPE', '[NDARX_E_RESHAPE] NdArray.reshape permits at most one inferred dimension');
        }
        normalized[axis] = dimension;
    }
    return normalized;
};
function array(data, shapeOrDtype, dtype) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('array', arguments.length, 1, 3);
        if (arguments.length === 3 && !Array.isArray(shapeOrDtype)) {
            throw new errors_js_1.NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] array three-argument form requires a shape array as its second argument');
        }
        if (arguments.length === 2
            && !Array.isArray(shapeOrDtype)
            && typeof shapeOrDtype !== 'string') {
            throw new errors_js_1.NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] array second argument must be a shape array or supported dtype string');
        }
        const explicitShape = Array.isArray(shapeOrDtype)
            ? normalizeShapeRankAtMost('array', shapeOrDtype, 3)
            : undefined;
        const snapshot = snapshotNumericArrayInput(data, explicitShape === undefined ? 2 : 1);
        if (explicitShape !== undefined) {
            if (!Array.isArray(snapshot)) {
                throw new errors_js_1.NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] array explicit-shape form requires a flat numeric array');
            }
            const expectedSize = (0, allocation_guards_js_1.checkedShapeProduct)(explicitShape, 'array shape');
            if (snapshot.length !== expectedSize) {
                throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] array data length ${snapshot.length} does not match shape size ${expectedSize}`);
            }
        }
        requireRequestedDtype('array', Array.isArray(shapeOrDtype)
            ? dtype
            : dtype !== undefined
                ? dtype
                : shapeOrDtype, FLOAT64_ONLY, 'float64');
        const result = createInternalArray(snapshot, explicitShape ?? shapeOrDtype, dtype);
        requireRankAtMost('array', result, explicitShape === undefined ? 2 : 3);
        return toSupported(result);
    });
}
function arrayFromFlat(data, shape, dtype) {
    requireCallArity('arrayFromFlat', arguments.length, 2, 3);
    return array(data, shape, dtype);
}
function zeros(shape, dtype) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('zeros', arguments.length, 1, 2);
        const normalizedShape = normalizeShapeRankAtMost('zeros', shape, 3);
        requireRequestedDtype('zeros', dtype, CONSTRUCTION_DTYPES, 'float64');
        return toSupported((0, loader_js_1.zeros)(normalizedShape, dtype));
    });
}
function ones(shape, dtype) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('ones', arguments.length, 1, 2);
        const normalizedShape = normalizeShapeRankAtMost('ones', shape, 2);
        requireRequestedDtype('ones', dtype, CONSTRUCTION_DTYPES, 'float64');
        return toSupported((0, loader_js_1.ones)(normalizedShape, dtype));
    });
}
function full(shape, fillValue, dtype) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('full', arguments.length, 2, 3);
        const normalizedShape = normalizeShapeRankAtMost('full', shape, 2);
        requireRequestedDtype('full', dtype, CONSTRUCTION_DTYPES, 'float64');
        if (typeof fillValue !== 'number') {
            throw new errors_js_1.NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] full expects a numeric fill value');
        }
        const outputDtype = dtype ?? 'float64';
        if (!Number.isFinite(fillValue)) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] full supports finite fill values in the alpha contract');
        }
        if (outputDtype === 'bool' && fillValue !== 0 && fillValue !== 1) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] full bool fill values must be 0 or 1 in the alpha contract');
        }
        if (outputDtype === 'int32'
            && (!Number.isSafeInteger(fillValue)
                || fillValue < -2_147_483_648
                || fillValue > 2_147_483_647)) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] full int32 fill values must be representable safe integers');
        }
        if (outputDtype === 'float32' && !Number.isFinite(Math.fround(fillValue))) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] full float32 fill values must remain finite after conversion');
        }
        return toSupported((0, loader_js_1.full)(normalizedShape, fillValue, dtype));
    });
}
function arange(start, stop, step, dtype) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('arange', arguments.length, 1, 4);
        requireRequestedDtype('arange', dtype, RANGE_DTYPES, 'float64');
        for (const [label, value, optional] of [
            ['start', start, false],
            ['stop', stop, true],
            ['step', step, true],
        ]) {
            if (optional && (value === undefined || value === null))
                continue;
            if (typeof value !== 'number') {
                throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] arange ${label} must be a number`);
            }
            if (!Number.isFinite(value)) {
                throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] arange ${label} must be finite`);
            }
        }
        if (step === 0) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] arange step must not be zero');
        }
        if (dtype === 'int32' || dtype === 'uint32') {
            const rangeStart = stop === undefined || stop === null ? 0 : start;
            const rangeStop = stop === undefined || stop === null ? start : stop;
            const rangeStep = step === undefined || step === null ? 1 : step;
            if (![rangeStart, rangeStop, rangeStep].every(Number.isSafeInteger)) {
                throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] arange ${dtype} ranges require safe-integer start, stop, and step`);
            }
            const minimum = dtype === 'uint32' ? 0 : -2_147_483_648;
            const maximum = dtype === 'uint32' ? 4_294_967_295 : 2_147_483_647;
            if (rangeStart < minimum || rangeStart > maximum
                || rangeStop < minimum || rangeStop > maximum) {
                throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] arange ${dtype} start and stop must stay within ${minimum}..${maximum}`);
            }
        }
        return toSupported((0, loader_js_1.arange)(start, stop, step, dtype));
    });
}
function linspace(start, stop, num) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('linspace', arguments.length, 3);
        for (const [label, value] of [['start', start], ['stop', stop]]) {
            if (typeof value !== 'number') {
                throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] linspace ${label} must be a number`);
            }
            if (!Number.isFinite(value)) {
                throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] linspace ${label} must be finite`);
            }
        }
        if (typeof num !== 'number') {
            throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] linspace sample count must be a number; received ${String(num)}`);
        }
        if (!Number.isSafeInteger(num) || num < 0) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] linspace expects a non-negative safe-integer sample count; received ${String(num)}`);
        }
        return toSupported((0, loader_js_1.linspace)(start, stop, num));
    });
}
function fromFloat64Array(data, shape) {
    requireCallArity('fromFloat64Array', arguments.length, 2);
    return (0, errors_js_1.invokeSupported)(() => toSupported((0, loader_js_1.fromFloat64Array)(data, normalizeShapeRankAtMost('fromFloat64Array', shape, allocation_guards_js_1.MAX_ARRAY_RANK))));
}
function fromInt32Array(data, shape) {
    requireCallArity('fromInt32Array', arguments.length, 2);
    return (0, errors_js_1.invokeSupported)(() => toSupported((0, loader_js_1.fromInt32Array)(data, normalizeShapeRankAtMost('fromInt32Array', shape, allocation_guards_js_1.MAX_ARRAY_RANK))));
}
function fromFloat32Array(data, shape) {
    requireCallArity('fromFloat32Array', arguments.length, 2);
    return (0, errors_js_1.invokeSupported)(() => toSupported((0, loader_js_1.fromFloat32Array)(data, normalizeShapeRankAtMost('fromFloat32Array', shape, allocation_guards_js_1.MAX_ARRAY_RANK))));
}
function frombuffer(buffer, options) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('frombuffer', arguments.length, 1, 2);
        if (!Buffer.isBuffer(buffer)) {
            throw new errors_js_1.NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] frombuffer expects a Node.js Buffer');
        }
        const normalizedOptions = snapshotOptions('frombuffer', options, ['dtype', 'count', 'offset']);
        requireRequestedDtype('frombuffer', normalizedOptions?.dtype, FROMBUFFER_DTYPES, 'float64');
        const requestedDtype = normalizedOptions?.dtype ?? 'float64';
        if (normalizedOptions?.count !== undefined) {
            if (typeof normalizedOptions.count !== 'number') {
                throw new errors_js_1.NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] frombuffer count must be a number');
            }
            if (!Number.isSafeInteger(normalizedOptions.count) || normalizedOptions.count < -1) {
                throw new errors_js_1.NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] frombuffer count must be -1 or a non-negative safe integer');
            }
        }
        if (normalizedOptions?.offset !== undefined) {
            if (typeof normalizedOptions.offset !== 'number') {
                throw new errors_js_1.NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] frombuffer offset must be a number');
            }
            if (!Number.isSafeInteger(normalizedOptions.offset) || normalizedOptions.offset < 0) {
                throw new errors_js_1.NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] frombuffer offset must be a non-negative safe integer');
            }
        }
        const offset = normalizedOptions?.offset ?? 0;
        const count = normalizedOptions?.count ?? -1;
        const itemSize = requestedDtype === 'uint8' ? 1 : 8;
        const availableBytes = buffer.byteLength - offset;
        if (availableBytes < 0) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] frombuffer offset exceeds the buffer length');
        }
        if (count === -1 && availableBytes % itemSize !== 0) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] frombuffer byte length after offset must be divisible by ${itemSize}`);
        }
        if (count >= 0 && count > Math.floor(availableBytes / itemSize)) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] frombuffer count exceeds the available buffer elements');
        }
        return toSupported((0, interop_js_1.frombuffer)(buffer, normalizedOptions));
    });
}
function toTypedArray(array) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('toTypedArray', arguments.length, 1);
        requireArrayDtype('toTypedArray', array, TYPED_ARRAY_DTYPES);
        const internal = toInternal(array);
        const dtype = readStableArrayMetadata(internal).dtype;
        if (dtype === 'float32')
            return invokeInternalMethod(internal, 'toF32TypedArray');
        if (dtype === 'int32')
            requireCContiguous('toTypedArray', internal);
        const values = invokeInternalMethod(internal, 'toF64TypedArray');
        return dtype === 'int32' ? new Int32Array(values) : values;
    });
}
function toBuffer(array) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('toBuffer', arguments.length, 1);
        requireArrayDtype('toBuffer', array, FLOAT64_ONLY);
        const typed = toTypedArray(array);
        return Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    });
}
function ascontiguousarray(array) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('ascontiguousarray', arguments.length, 1);
        requireArrayDtype('ascontiguousarray', array, FLOAT_DTYPES);
        const internal = toInternal(array);
        return readStableArrayMetadata(internal).isCContiguous
            ? toSupported(internal)
            : toSupported(invokeInternalMethod(internal, 'copy'));
    });
}
function take(array, indices, axis) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('take', arguments.length, 3);
        requireArrayDtype('take', array, FLOAT64_ONLY);
        requireCContiguous('take', array);
        const normalizedIndices = snapshotIntegerIndices('take', indices);
        requireSafeIntegerAxis('take', axis);
        return toSupported(invokeInternalMethod(toInternal(array), 'take', [normalizedIndices, axis]));
    });
}
function broadcastTo(array, shape) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('broadcastTo', arguments.length, 2);
        requireArrayDtype('broadcastTo', array, FLOAT_DTYPES);
        requireCContiguous('broadcastTo', array);
        const normalizedShape = normalizeShapeRankAtMost('broadcastTo', shape, allocation_guards_js_1.MAX_ARRAY_RANK);
        return toSupported(invokeInternalMethod(toInternal(array), 'broadcastTo', [normalizedShape]));
    });
}
const binaryUfunc = (operation, left, right) => (0, errors_js_1.invokeSupported)(() => {
    if (typeof left === 'number' || typeof right === 'number') {
        if (typeof left === 'number' && typeof right === 'number') {
            throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] ${operation} requires at least one floating array operand`);
        }
        if (typeof left === 'number') {
            requireArrayDtype(operation, right, FLOAT_DTYPES);
            return toSupported((0, loader_js_1.invokeStableScalarBinaryKernel)(operation, left, toInternal(right), true));
        }
        requireArrayDtype(operation, left, FLOAT_DTYPES);
        return toSupported((0, loader_js_1.invokeStableScalarBinaryKernel)(operation, right, toInternal(left), false));
    }
    requireSameFloatDtype(operation, left, right);
    requireRecordedBinaryShapes(operation, left, right);
    return toSupported((0, loader_js_1.invokeStableBinaryKernel)(operation, toInternal(left), toInternal(right)));
});
const makeBinaryUfunc = (operation) => ((...args) => {
    requireCallArity(operation, args.length, 2);
    const [left, right] = args;
    return binaryUfunc(operation, left, right);
});
exports.add = makeBinaryUfunc('add');
exports.subtract = makeBinaryUfunc('subtract');
exports.multiply = makeBinaryUfunc('multiply');
exports.divide = makeBinaryUfunc('divide');
exports.power = makeBinaryUfunc('power');
const unaryUfunc = (name, operation, array) => (0, errors_js_1.invokeSupported)(() => {
    requireArrayDtype(name, array, FLOAT_DTYPES);
    return toSupported(operation(toInternal(array)));
});
const makeUnaryUfunc = (name, operation) => ((...args) => {
    requireCallArity(name, args.length, 1);
    return unaryUfunc(name, operation, args[0]);
});
exports.negative = makeUnaryUfunc('negative', loader_js_1.negative);
exports.abs = makeUnaryUfunc('abs', loader_js_1.abs);
exports.sqrt = makeUnaryUfunc('sqrt', loader_js_1.sqrt);
exports.exp = makeUnaryUfunc('exp', loader_js_1.exp);
exports.log = makeUnaryUfunc('log', loader_js_1.log);
const comparison = (name, operation, left, right) => (0, errors_js_1.invokeSupported)(() => {
    requireArrayDtype(name, left, FLOAT64_ONLY);
    requireArrayDtype(name, right, FLOAT64_ONLY);
    const allowsRecordedBroadcastView = name === 'lessEqual' || name === 'greater';
    requireCContiguous(`${name} left operand`, left, allowsRecordedBroadcastView);
    requireCContiguous(`${name} right operand`, right, allowsRecordedBroadcastView);
    requireRecordedBinaryShapes(name, left, right, 1);
    return toSupported((0, loader_js_1.invokeStableBinaryKernel)(operation, toInternal(left), toInternal(right)));
});
const makeComparison = (name, operation) => ((...args) => {
    requireCallArity(name, args.length, 2);
    const [left, right] = args;
    return comparison(name, operation, left, right);
});
exports.equal = makeComparison('equal', 'equal');
exports.notEqual = makeComparison('notEqual', 'notEqual');
exports.less = makeComparison('less', 'less');
exports.lessEqual = makeComparison('lessEqual', 'lessEqual');
exports.greater = makeComparison('greater', 'greater');
exports.greaterEqual = makeComparison('greaterEqual', 'greaterEqual');
const REDUCTION_BACKEND_METHODS = {
    sum: { all: 'sumAll', axis: 'sumAxis' },
    mean: { all: 'meanAll', axis: 'meanAxis' },
    min: { all: 'minAll', axis: 'minAxis' },
    max: { all: 'maxAll', axis: 'maxAxis' },
    prod: { all: 'prodAll', axis: 'prodAxis' },
    argmin: { all: 'argminAll', axis: 'argminAxis' },
    argmax: { all: 'argmaxAll', axis: 'argmaxAxis' },
    nansum: { all: 'nansumAll', axis: 'nansumAxis' },
    nanmean: { all: 'nanmeanAll', axis: 'nanmeanAxis' },
    nanmin: { all: 'nanminAll', axis: 'nanminAxis' },
    nanmax: { all: 'nanmaxAll', axis: 'nanmaxAxis' },
};
const reduction = (name, array, options) => (0, errors_js_1.invokeSupported)(() => {
    requireArrayDtype(name, array, name === 'argmin' || name === 'argmax' ? FLOAT64_ONLY : FLOAT_DTYPES);
    const normalizedOptions = snapshotOptions(name, options, ['axis', 'keepdims', 'ddof']);
    if (normalizedOptions?.ddof !== undefined) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${name} does not support ddof in the alpha contract`);
    }
    if (normalizedOptions?.axis !== undefined
        && (!Number.isInteger(normalizedOptions.axis)
            || !Number.isSafeInteger(normalizedOptions.axis))) {
        throw new errors_js_1.NdarxError('NDARX_E_AXIS', `[NDARX_E_AXIS] ${name} supports one safe-integer axis`);
    }
    const keepdims = normalizedOptions !== undefined
        ? normalizedOptions.keepdims
        : undefined;
    if (keepdims !== undefined && typeof keepdims !== 'boolean') {
        throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] ${name} keepdims must be boolean`);
    }
    if (keepdims !== undefined
        && normalizedOptions?.axis === undefined) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${name} does not support this keepdims option in the alpha contract`);
    }
    const reductionShape = getArrayShape(array);
    const reductionAxis = normalizedOptions?.axis;
    const normalizedReductionAxis = reductionAxis === undefined
        ? undefined
        : reductionAxis < 0
            ? reductionAxis + reductionShape.length
            : reductionAxis;
    const reducesEmptyDomain = reductionAxis === undefined
        ? readStableArrayMetadata(toInternal(array)).size === 0
        : normalizedReductionAxis !== undefined
            && normalizedReductionAxis >= 0
            && normalizedReductionAxis < reductionShape.length
            && reductionShape[normalizedReductionAxis] === 0;
    if ((name === 'min' || name === 'max' || name === 'nanmin' || name === 'nanmax')
        && reducesEmptyDomain) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${name} cannot reduce an empty array`);
    }
    const internal = toInternal(array);
    const methods = REDUCTION_BACKEND_METHODS[name];
    const result = normalizedOptions?.axis === undefined
        ? invokeInternalMethod(internal, methods.all)
        : invokeInternalMethod(internal, methods.axis, [
            normalizedOptions.axis,
            keepdims ?? false,
        ]);
    return typeof result === 'number'
        ? result
        : toSupported(result);
});
const makeReduction = (name) => ((...args) => {
    requireCallArity(name, args.length, 1, 2);
    return reduction(name, args[0], args[1]);
});
const makeScalarReduction = (name) => ((...args) => (0, errors_js_1.invokeSupported)(() => {
    requireCallArity(name, args.length, 1);
    const result = reduction(name, args[0], undefined);
    if (typeof result !== 'number') {
        throw new errors_js_1.NdarxError('NDARX_E_INTERNAL', `[NDARX_E_INTERNAL] ${name} scalar reduction returned an array`);
    }
    return result;
}));
exports.sum = makeReduction('sum');
exports.mean = makeReduction('mean');
exports.min = makeReduction('min');
exports.max = makeReduction('max');
exports.prod = makeReduction('prod');
exports.argmin = makeScalarReduction('argmin');
exports.argmax = makeScalarReduction('argmax');
exports.nansum = makeReduction('nansum');
exports.nanmean = makeReduction('nanmean');
exports.nanmin = makeReduction('nanmin');
exports.nanmax = makeReduction('nanmax');
const makeStatistic = (name, methods) => ((...args) => (0, errors_js_1.invokeSupported)(() => {
    requireCallArity(name, args.length, 1, 2);
    const array = args[0];
    const options = args[1];
    requireArrayDtype(name, array, FLOAT_DTYPES);
    const normalizedOptions = snapshotOptions(name, options, ['axis', 'ddof', 'keepdims']);
    if (normalizedOptions?.axis !== undefined
        && (!Number.isInteger(normalizedOptions.axis)
            || !Number.isSafeInteger(normalizedOptions.axis))) {
        throw new errors_js_1.NdarxError('NDARX_E_AXIS', `[NDARX_E_AXIS] ${name} supports one safe-integer axis`);
    }
    if (normalizedOptions?.ddof !== undefined) {
        if (typeof normalizedOptions.ddof !== 'number') {
            throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] ${name} ddof must be a number`);
        }
        if (normalizedOptions.ddof !== 0 && normalizedOptions.ddof !== 1) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${name} supports ddof=0 or ddof=1`);
        }
    }
    const keepdims = normalizedOptions?.keepdims;
    if (keepdims !== undefined && typeof keepdims !== 'boolean') {
        throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] ${name} keepdims must be boolean`);
    }
    if (keepdims !== undefined && normalizedOptions?.axis === undefined) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${name} keepdims requires an axis`);
    }
    const internal = toInternal(array);
    const ddof = normalizedOptions?.ddof ?? 0;
    const result = normalizedOptions?.axis === undefined
        ? invokeInternalMethod(internal, methods.all, [ddof])
        : invokeInternalMethod(internal, methods.axis, [
            normalizedOptions.axis,
            ddof,
            keepdims ?? false,
        ]);
    return typeof result === 'number'
        ? result
        : toSupported(result);
}));
exports.variance = makeStatistic('variance', { all: 'varAll', axis: 'varAxis' });
exports.std = makeStatistic('std', { all: 'stdAll', axis: 'stdAxis' });
const snapshotArrayList = (operation, arrays) => {
    if (!Array.isArray(arrays)) {
        throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] ${operation} expects an array of Float64 arrays`);
    }
    // Read a potentially proxied list length exactly once before checking it or
    // allocating the snapshot. Re-reading could turn a small accepted list into
    // an oversized allocation request after validation.
    const length = arrays.length;
    if (length === 0) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} requires at least one array`);
    }
    if (!Number.isSafeInteger(length) || length > allocation_guards_js_1.MAX_JS_NUMBER_STAGING_ELEMENTS) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} input list exceeds the temporary staging limit`);
    }
    const snapshot = new Array(length);
    for (let index = 0; index < length; index += 1) {
        if (!Object.hasOwn(arrays, index)) {
            throw new errors_js_1.NdarxError('NDARX_E_TYPE', `[NDARX_E_TYPE] ${operation} expects a dense array of Float64 arrays`);
        }
        snapshot[index] = arrays[index];
    }
    return snapshot;
};
const requireJoinInputs = (operation, arrays, minimumRank, maximumRank) => arrays.map((array) => {
    requireArrayDtype(operation, array, FLOAT64_ONLY);
    const shape = getArrayShape(array);
    if (shape.length < minimumRank || shape.length > maximumRank) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} supports Float64 inputs with rank ${minimumRank} through ${maximumRank}; received rank ${shape.length}`);
    }
    return shape;
});
const requireJoinAxis = (operation, options, rank, insertionAxis) => {
    const normalizedOptions = snapshotOptions(operation, options, ['axis']);
    const requestedAxis = normalizedOptions?.axis;
    const requested = requestedAxis === undefined ? 0 : requestedAxis;
    requireSafeIntegerAxis(operation, requested);
    const axisCount = rank + (insertionAxis ? 1 : 0);
    const axis = requested < 0 ? requested + axisCount : requested;
    if (axis < 0 || axis >= axisCount) {
        const allowed = `${-axisCount}..${axisCount - 1}`;
        throw new errors_js_1.NdarxError('NDARX_E_AXIS', `[NDARX_E_AXIS] ${operation} axis ${requested} is outside the supported range ${allowed}`);
    }
    return axis;
};
const requireSameJoinShape = (operation, shapes) => {
    const reference = shapes[0];
    for (let index = 1; index < shapes.length; index += 1) {
        const candidate = shapes[index];
        if (candidate.length !== reference.length
            || candidate.some((dimension, axis) => dimension !== reference[axis])) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} requires all input shapes to match; input ${index} has shape [${candidate.join(', ')}] and input 0 has shape [${reference.join(', ')}]`);
        }
    }
};
const reshapeJoinInput = (array, shape) => invokeInternalMethod(toInternal(array), 'reshape', [shape]);
function concatenate(arrays, options) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('concatenate', arguments.length, 1, 2);
        const inputs = snapshotArrayList('concatenate', arrays);
        const shapes = requireJoinInputs('concatenate', inputs, 1, 3);
        const rank = shapes[0].length;
        if (shapes.some((shape) => shape.length !== rank)) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] concatenate requires every input to have the same rank');
        }
        const axis = requireJoinAxis('concatenate', options, rank, false);
        for (let index = 1; index < shapes.length; index += 1) {
            for (let dimension = 0; dimension < rank; dimension += 1) {
                if (dimension !== axis && shapes[index][dimension] !== shapes[0][dimension]) {
                    throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] concatenate input ${index} does not match input 0 outside axis ${axis}`);
                }
            }
        }
        return toSupported((0, api_js_1.concatenate)(inputs.map(toInternal), { axis }));
    });
}
function stack(arrays, options) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('stack', arguments.length, 1, 2);
        const inputs = snapshotArrayList('stack', arrays);
        const shapes = requireJoinInputs('stack', inputs, 0, 2);
        const axis = requireJoinAxis('stack', options, shapes[0].length, true);
        requireSameJoinShape('stack', shapes);
        return toSupported((0, api_js_1.stack)(inputs.map(toInternal), { axis }));
    });
}
function vstack(arrays) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('vstack', arguments.length, 1);
        const inputs = snapshotArrayList('vstack', arrays);
        const shapes = requireJoinInputs('vstack', inputs, 0, 3);
        const promoted = inputs.map((array, index) => {
            const shape = shapes[index];
            if (shape.length === 0)
                return reshapeJoinInput(array, [1, 1]);
            if (shape.length === 1)
                return reshapeJoinInput(array, [1, shape[0]]);
            return toInternal(array);
        });
        return toSupported((0, api_js_1.concatenate)(promoted, { axis: 0 }));
    });
}
function hstack(arrays) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('hstack', arguments.length, 1);
        const inputs = snapshotArrayList('hstack', arrays);
        const shapes = requireJoinInputs('hstack', inputs, 0, 3);
        const useVectorAxis = shapes.every((shape) => shape.length <= 1);
        if (!useVectorAxis && shapes.some((shape) => shape.length < 2)) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] hstack cannot mix scalar or vector inputs with rank-2 or rank-3 inputs');
        }
        const promoted = inputs.map((array, index) => (shapes[index].length === 0 ? reshapeJoinInput(array, [1]) : toInternal(array)));
        return toSupported((0, api_js_1.concatenate)(promoted, { axis: useVectorAxis ? 0 : 1 }));
    });
}
const requireContractedAxesMatch = (operation, leftShape, rightShape) => {
    if (leftShape.length === 0 || rightShape.length === 0)
        return;
    const leftDimension = leftShape[leftShape.length - 1];
    const rightDimension = rightShape.length === 1
        ? rightShape[0]
        : rightShape[rightShape.length - 2];
    if (leftDimension !== rightDimension) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] ${operation} contracted dimensions must match; received ${leftDimension} and ${rightDimension}`);
    }
};
exports.dot = ((...args) => {
    requireCallArity('dot', args.length, 2);
    const [a, b] = args;
    return (0, errors_js_1.invokeSupported)(() => {
        requireArrayDtype('dot', a, FLOAT64_ONLY);
        requireArrayDtype('dot', b, FLOAT64_ONLY);
        requireCContiguous('dot left operand', a);
        requireCContiguous('dot right operand', b);
        requireRankAtMost('dot left operand', a, 2);
        requireRankAtMost('dot right operand', b, 2);
        requireContractedAxesMatch('dot', getArrayShape(a), getArrayShape(b));
        return toSupported((0, loader_js_1.invokeStableBinaryKernel)('dot', toInternal(a), toInternal(b)));
    });
});
const requireSupportedMatmulShapes = (leftShape, rightShape) => {
    const rankAtMostTwo = leftShape.length >= 1
        && rightShape.length >= 1
        && leftShape.length <= 2
        && rightShape.length <= 2;
    if (rankAtMostTwo)
        return;
    const bothRankThree = leftShape.length === 3 && rightShape.length === 3;
    if (!bothRankThree) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] matmul supports 1-D/2-D pairs or two rank-3 [B,M,K] @ [B,K,N] operands');
    }
    if (leftShape[0] !== rightShape[0]) {
        throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] matmul rank-3 operands require equal batch dimensions; received ${leftShape[0]} and ${rightShape[0]}`);
    }
};
exports.matmul = ((...args) => {
    requireCallArity('matmul', args.length, 2);
    const [a, b] = args;
    return (0, errors_js_1.invokeSupported)(() => {
        const dtype = requireSameFloatDtype('matmul', a, b);
        const leftShape = getArrayShape(a);
        const rightShape = getArrayShape(b);
        if (dtype === 'float32' && (leftShape.length !== 2 || rightShape.length !== 2)) {
            throw new errors_js_1.NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] Float32 matmul supports rank-2 pairs only');
        }
        if (leftShape.length === 2 && rightShape.length === 2) {
            for (const [name, operand] of [['left', a], ['right', b]]) {
                const metadata = readStableArrayMetadata(toInternal(operand));
                if (!metadata.isCContiguous && !metadata.isFContiguous) {
                    throw new errors_js_1.NdarxError('NDARX_E_VALUE', `[NDARX_E_VALUE] matmul ${name} operand requires a C- or F-contiguous rank-2 array`);
                }
            }
        }
        else {
            requireCContiguous('matmul left operand', a);
            requireCContiguous('matmul right operand', b);
        }
        requireSupportedMatmulShapes(leftShape, rightShape);
        requireContractedAxesMatch('matmul', leftShape, rightShape);
        return toSupported((0, loader_js_1.invokeStableBinaryKernel)('matmul', toInternal(a), toInternal(b)));
    });
});
function tolist(array) {
    return (0, errors_js_1.invokeSupported)(() => {
        requireCallArity('tolist', arguments.length, 1);
        requireArrayDtype('tolist', array, FLOAT_DTYPES);
        requireCContiguous('tolist', array);
        requireRankAtMost('tolist', array, 3);
        return stableTolist(toInternal(array));
    });
}
//# sourceMappingURL=stable-api.js.map