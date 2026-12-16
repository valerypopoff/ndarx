"use strict";
/**
 * Binding loader with native-first, Wasm-fallback strategy.
 *
 * Tier 1: Try to load the native .node addon (fastest — BLAS, SIMD, threading)
 * Tier 2: Fall back to the WebAssembly build (portable — ~2-5x slower)
 *
 * This module is the single point of entry for all binding access.
 * It re-exports everything the native or wasm binding provides so that
 * downstream modules (js/index.ts, js/api.ts) can import from here
 * instead of directly from '../index.js'.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.hstack = exports.vstack = exports.stack = exports.concatenate = exports.searchsortedBinding = exports.argsortBinding = exports.sortBinding = exports.linalgBackendConfig = exports.logInto = exports.expInto = exports.sqrtIntoBinding = exports.absIntoBinding = exports.negativeIntoBinding = exports.logBinding = exports.expBinding = exports.sqrt = exports.abs = exports.negative = exports.powerScalarBinding = exports.divideScalarBinding = exports.divideBinding = exports.multiplyScalarBinding = exports.multiplyBinding = exports.subtractScalarBinding = exports.subtractBinding = exports.addScalarBinding = exports.addBinding = exports.triuBinding = exports.trilBinding = exports.diagBinding = exports.eyeBinding = exports.fullBinding = exports.arangeBinding = exports.onesBinding = exports.zerosBinding = exports.linspace = exports.array = exports.fromInt32Array = exports.fromFloat32Array = exports.fromFloat64Array = exports.empty = exports.NdArray = exports.loaderRuntimeMetadata = exports.loaderArtifactProvenance = exports.wasmTierFlavor = exports.tier = exports.installExperimentalPrototypeExtensions = exports.invokeStableBackendMethod = exports.readStableBackendProperty = exports.isTrustedNdArray = void 0;
exports.kernelLog10 = exports.kernelLog2 = exports.kernelExp2 = exports.kernelAtanh = exports.kernelAcosh = exports.kernelAsinh = exports.kernelTanh = exports.kernelCosh = exports.kernelSinh = exports.kernelAtan = exports.kernelAcos = exports.kernelAsin = exports.kernelTan = exports.kernelCos = exports.kernelSin = exports.kernelIrfft = exports.kernelRfftInto = exports.kernelRfft = exports.kernelIfftInto = exports.kernelIfft = exports.kernelFftRealInto = exports.kernelFftInto = exports.kernelFft = exports.kernelRandomMultivariateNormal = exports.kernelRandomStandardT = exports.kernelRandomExponential = exports.kernelRandomRandint = exports.kernelRandomRandn = exports.kernelRandomRand = exports.kernelFma = exports.kernelVecdot = exports.kernelVdot = exports.kernelUnravelIndex = exports.kernelRavelMultiIndex = exports.kernelHistogramFromEdges = exports.kernelQuantileAxis = exports.kernelQuantileAll = exports.linalgEigvalsComplexBinding = exports.linalgPinvBinding = exports.linalgMatrixRankBinding = exports.linalgLstsqBinding = exports.linalgCholeskyBinding = exports.linalgQrBinding = exports.linalgSvdBinding = exports.linalgNormBinding = exports.linalgDetBinding = exports.linalgInvBinding = exports.linalgSolveBinding = exports.splitEqualBinding = exports.splitBinding = void 0;
exports.less = exports.notEqual = exports.equal = exports.power = exports.clipArray = exports.where_ = exports.linalgEigvalsComplex = exports.linalgPinv = exports.linalgMatrixRank = exports.linalgLstsq = exports.linalgCholesky = exports.linalgQr = exports.linalgSvd = exports.linalgNorm = exports.linalgDet = exports.linalgInv = exports.linalgSolve = exports.splitEqual = exports.split = exports.searchsorted = exports.argsort = exports.sort = exports.sqrtInto = exports.absInto = exports.negativeInto = exports.powerScalar = exports.divideScalar = exports.multiplyScalar = exports.subtractScalar = exports.addScalar = exports.triu = exports.tril = exports.diag = exports.eye = exports.maxAllScalarBinding = exports.minAllScalarBinding = exports.meanAllScalarBinding = exports.sumAllScalarBinding = exports.clipArrayBinding = exports.whereBinding = exports.kernelCbrt = exports.kernelReciprocal = exports.kernelSquare = exports.kernelSign = exports.kernelTrunc = exports.kernelRound = exports.kernelCeil = exports.kernelFloor = exports.kernelExpm1 = exports.kernelLog1p = void 0;
exports.__rawMeanAllScalar = exports.__rawSumAllScalar = exports.__rawBinaryUfuncDispatch = exports.__rawKernelRfftInto = exports.__rawKernelFftRealInto = exports.__rawKernelFftInto = exports.__rawKernelFma = exports.__rawLogInto = exports.__rawExpInto = exports.__rawSqrtInto = exports.__rawAbsInto = exports.__rawNegativeInto = exports.__rawLog = exports.__rawExp = exports.__rawSqrt = exports.__rawAbs = exports.__rawNegative = exports.__rawDivideInto = exports.__rawMultiplyInto = exports.__rawSubtractInto = exports.__rawAddInto = exports.__rawFromFloat64Array = exports.__rawZeros = exports.__rawDivide = exports.__rawMultiply = exports.__rawSubtract = exports.__rawAdd = exports.maxAllScalar = exports.minAllScalar = exports.meanAllScalar = exports.sumAllScalar = exports.divide = exports.multiply = exports.subtract = exports.add = exports.full = exports.ones = exports.zeros = exports.arange = exports.divideInto = exports.multiplyInto = exports.subtractInto = exports.addInto = exports.invokeStableScalarBinaryKernel = exports.invokeStableBinaryKernel = exports.matmul = exports.dot = exports.greaterEqual = exports.greater = exports.lessEqual = void 0;
exports.clip = exports.log = exports.exp = exports.__rawMaxAllScalar = exports.__rawMinAllScalar = void 0;
const path_1 = require("path");
const build_identity_js_1 = require("./build-identity.js");
const errors_js_1 = require("./errors.js");
const arena_js_1 = require("./arena.js");
const ndarray_lite_js_1 = require("./ndarray-lite.js");
const allocation_guards_js_1 = require("./allocation-guards.js");
const loader_strategy_js_1 = require("./loader-strategy.js");
// Resolve project root: works from both js/ (vitest source) and dist/ (compiled)
// __dirname is always available in Node.js CJS modules.
const _projectRoot = (0, path_1.join)(__dirname, '..');
let binding = null;
let bindingTier = null;
let bindingWasmFlavor = null;
let loadError = null;
let nativeLoadError = null;
const forceWasm = (0, loader_strategy_js_1.parseForceWasm)(process.env);
// --- Tier 1: Native addon ---
if (!forceWasm) {
    try {
        // The napi-rs auto-generated index.js handles platform detection
        // and loads the correct .node binary.
        binding = require((0, path_1.join)(_projectRoot, 'index.js'));
        bindingTier = 'native';
    }
    catch (e) {
        loadError = e instanceof Error ? e : new Error(String(e));
        nativeLoadError = loadError;
    }
}
// --- Tier 2: Wasm fallback ---
if (!binding) {
    const wasmErrors = [];
    for (const candidate of (0, loader_strategy_js_1.wasmLoadCandidates)(_projectRoot)) {
        try {
            // wasm-pack output with --target nodejs produces CJS modules.
            // We probe relaxed-simd/simd/scalar artifacts in this order.
            binding = require(candidate.modulePath);
            bindingTier = 'wasm';
            bindingWasmFlavor = candidate.flavor;
            loadError = null;
            break;
        }
        catch (wasmError) {
            wasmErrors.push(wasmError instanceof Error ? wasmError : new Error(String(wasmError)));
        }
    }
    // Both tiers failed — keep the original native error as primary.
    if (!binding && !loadError && wasmErrors.length > 0) {
        loadError = wasmErrors[0];
    }
}
if (!binding) {
    const failureSummary = forceWasm
        ? 'The WebAssembly binding could not be loaded (native loading was skipped).'
        : 'Neither the native addon nor the WebAssembly fallback could be loaded.';
    const primaryErrorLabel = forceWasm ? 'Wasm error:' : 'Native error:';
    const msg = [
        'Failed to load ndarx binding.',
        '',
        failureSummary,
        ...(forceWasm
            ? ['', 'NDARX_FORCE_WASM is enabled; native loading was skipped.']
            : []),
        '',
        primaryErrorLabel,
        loadError?.message ?? 'unknown',
        '',
        'To fix this:',
        '  1. Run `npm run build:rs:debug` to build the native addon, or',
        '  2. Run `npm run build:wasm` to build the Wasm fallback, or',
        '  3. Install a prebuilt binary: `npm install` (on a supported platform)',
    ].join('\n');
    throw new Error(msg);
}
(0, arena_js_1.__setNativeArenaHooks)(typeof binding.arenaEnter === 'function' ? binding.arenaEnter.bind(binding) : null, typeof binding.arenaExit === 'function' ? binding.arenaExit.bind(binding) : null);
// ---------------------------------------------------------------------------
// P3-B: Arena-aware auto-tracking
//
// When an Arena scope is active, register newly-created NdArray instances so
// the user can release intermediate references via `arena.free()`.
// ---------------------------------------------------------------------------
const NdArrayClass = binding.NdArray;
const isNdArrayInstance = (value) => {
    if (!NdArrayClass || value === null || value === undefined)
        return false;
    return value instanceof NdArrayClass;
};
// `instanceof` alone is not a brand check: a Proxy can spoof a backend
// prototype. Record only arrays returned by trusted binding calls/methods and
// use this unforgeable identity at the supported-facade boundary.
const trustedNdArrays = new WeakSet();
const trustNdArrayResults = (value) => {
    if (isNdArrayInstance(value)) {
        trustedNdArrays.add(value);
    }
    else if (Array.isArray(value)) {
        for (const item of value) {
            if (isNdArrayInstance(item))
                trustedNdArrays.add(item);
        }
    }
    return value;
};
const isTrustedNdArray = (value) => value !== null && typeof value === 'object' && trustedNdArrays.has(value);
exports.isTrustedNdArray = isTrustedNdArray;
const STABLE_BACKEND_PROPERTIES = [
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
const STABLE_BACKEND_METHODS = [
    'argmaxAll',
    'argmaxAxis',
    'argminAll',
    'argminAxis',
    'astype',
    'booleanMask',
    'broadcastTo',
    'copy',
    'flatten',
    'getItem',
    'item',
    'maxAll',
    'maxAxis',
    'mayShareMemory',
    'meanAll',
    'meanAxis',
    'metadata',
    'minAll',
    'minAxis',
    'nanmaxAll',
    'nanmaxAxis',
    'nanmeanAll',
    'nanmeanAxis',
    'nanminAll',
    'nanminAxis',
    'nansumAll',
    'nansumAxis',
    'prodAll',
    'prodAxis',
    'reshape',
    'sharesMemory',
    'stdAll',
    'stdAxis',
    'sumAll',
    'sumAxis',
    'take',
    'toF32TypedArray',
    'toF64Array',
    'toF64TypedArray',
    'varAll',
    'varAxis',
];
const findPrototypeDescriptor = (name) => {
    let prototype = NdArrayClass?.prototype;
    while (prototype !== null
        && prototype !== undefined
        && prototype !== Object.prototype) {
        const descriptor = Reflect.getOwnPropertyDescriptor(prototype, name);
        if (descriptor !== undefined)
            return descriptor;
        prototype = Reflect.getPrototypeOf(prototype);
    }
    return undefined;
};
// Capture the backend's original accessors and methods before the experimental
// entry point can install or callers can mutate compatibility descriptors.
// The WeakSet receiver check is the unforgeable part of this boundary;
// `instanceof` is deliberately insufficient here.
const stableBackendGetters = new Map();
for (const name of STABLE_BACKEND_PROPERTIES) {
    const getter = findPrototypeDescriptor(name)?.get;
    if (typeof getter === 'function')
        stableBackendGetters.set(name, getter);
}
const stableBackendMethods = new Map();
for (const name of STABLE_BACKEND_METHODS) {
    const method = findPrototypeDescriptor(name)?.value;
    if (typeof method === 'function') {
        stableBackendMethods.set(name, method);
    }
}
const intrinsicApply = Reflect.apply;
const requireTrustedBackendReceiver = (receiver) => {
    if (!(0, exports.isTrustedNdArray)(receiver)) {
        throw new TypeError('expected a trusted backend NdArray receiver');
    }
    return receiver;
};
/** @internal Read a captured backend property from an unforgeably branded receiver. */
const readStableBackendProperty = (receiver, name) => {
    const target = requireTrustedBackendReceiver(receiver);
    const getter = stableBackendGetters.get(name);
    if (getter === undefined)
        throw new Error(`backend NdArray property ${name} is unavailable`);
    return trustNdArrayResults(intrinsicApply(getter, target, []));
};
exports.readStableBackendProperty = readStableBackendProperty;
/** @internal Invoke a captured backend method and brand only that verified result. */
const invokeStableBackendMethod = (receiver, name, args = []) => {
    const target = requireTrustedBackendReceiver(receiver);
    const method = stableBackendMethods.get(name);
    if (method === undefined)
        throw new Error(`backend NdArray method ${name} is unavailable`);
    return trustNdArrayResults(intrinsicApply(method, target, args));
};
exports.invokeStableBackendMethod = invokeStableBackendMethod;
const trackArenaResultIn = (value, arena) => {
    if (!arena)
        return value;
    if (isNdArrayInstance(value)) {
        arena.track(value);
        return value;
    }
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
            const item = value[i];
            if (isNdArrayInstance(item))
                arena.track(item);
        }
    }
    return value;
};
const isNumberArray = (value) => Array.isArray(value) && value.every((v) => typeof v === 'number' && Number.isFinite(v));
const normalizeFancyIndex = (index, size) => {
    if (!Number.isInteger(index)) {
        throw new Error(`fancy index must be an integer, got ${index}`);
    }
    const idx = index < 0 ? index + size : index;
    if (idx < 0 || idx >= size) {
        throw new Error(`index ${index} is out of bounds for axis with size ${size}`);
    }
    return idx;
};
const asNumberArray = (v) => Array.isArray(v) ? v : Array.from(v);
const FLOAT_OUTPUT_DTYPES = new Set(['float16', 'float32', 'float64']);
const unaryOutputDType = (dtype) => FLOAT_OUTPUT_DTYPES.has(dtype) ? dtype : 'float64';
const isWasmUnreachableTrap = (error) => bindingTier === 'wasm'
    && error instanceof Error
    && /unreachable/i.test(error.message);
const unaryFallbackCompute = (input, op) => {
    const src = asNumberArray(input.toF64Array());
    const out = src.map((x) => (op === 'exp' ? Math.exp(x) : Math.log(x)));
    const result = trustNdArrayResults(binding.array(out, Array.from(input.shape), unaryOutputDType(String(input.dtype))));
    if (arena_js_1.activeArenaDepth === 0)
        return result;
    return trackArenaResultIn(result, (0, arena_js_1.currentArena)());
};
const promoteNdArrayLiteArgs = (args) => {
    let promoted;
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        let next = a;
        if (Array.isArray(a)) {
            let nextArray;
            for (let j = 0; j < a.length; j++) {
                const item = (0, ndarray_lite_js_1.promote)(a[j]);
                if (item !== a[j]) {
                    nextArray ??= a.slice();
                    nextArray[j] = item;
                }
            }
            if (nextArray !== undefined)
                next = nextArray;
        }
        else {
            next = (0, ndarray_lite_js_1.promote)(a);
        }
        if (next !== a) {
            promoted ??= Array.from(args);
            promoted[i] = next;
        }
    }
    return promoted ?? args;
};
const wrapPrototypeMethod = (name, promoteLiteArguments = true) => {
    if (!NdArrayClass)
        return;
    const proto = NdArrayClass.prototype;
    const fn = proto[name];
    if (typeof fn !== 'function')
        return;
    if (fn.__ndarxArenaWrapped)
        return;
    const wrapped = function wrappedMethod() {
        try {
            preflightPrototypeVectorArguments(name, this, arguments);
            const args = promoteLiteArguments ? promoteNdArrayLiteArgs(arguments) : arguments;
            const result = trustNdArrayResults(fn.apply(this, args));
            if (arena_js_1.activeArenaDepth === 0)
                return result;
            return trackArenaResultIn(result, (0, arena_js_1.currentArena)());
        }
        catch (error) {
            throw (0, errors_js_1.normalizeNdarxError)(error);
        }
    };
    Object.defineProperty(wrapped, '__ndarxArenaWrapped', { value: true });
    proto[name] = wrapped;
};
const AXIS_VECTOR_METHODS = new Set([
    'sumAxis', 'meanAxis', 'minAxis', 'maxAxis', 'argminAxis', 'argmaxAxis', 'prodAxis',
    'nansumAxis', 'nanmeanAxis', 'nanminAxis', 'nanmaxAxis', 'varAxis', 'stdAxis',
]);
const preflightPrototypeVectorArguments = (name, receiver, args) => {
    const ndim = Number(receiver?.ndim);
    const rankLimit = Number.isSafeInteger(ndim) && ndim >= 0
        ? Math.min(ndim, allocation_guards_js_1.MAX_ARRAY_RANK)
        : allocation_guards_js_1.MAX_ARRAY_RANK;
    if (AXIS_VECTOR_METHODS.has(name) && Array.isArray(args[0])) {
        args[0] = (0, allocation_guards_js_1.snapshotNumberVector)(args[0], `${name} axis`, rankLimit);
    }
    else if (name === 'moveAxis') {
        if (Array.isArray(args[0])) {
            args[0] = (0, allocation_guards_js_1.snapshotNumberVector)(args[0], 'moveAxis source', rankLimit);
        }
        if (Array.isArray(args[1])) {
            args[1] = (0, allocation_guards_js_1.snapshotNumberVector)(args[1], 'moveAxis destination', rankLimit);
        }
    }
    else if (name === 'reshape' || name === 'broadcastTo') {
        if (Array.isArray(args[0])) {
            args[0] = (0, allocation_guards_js_1.snapshotNumberVector)(args[0], `${name} shape`);
        }
    }
    else if (name === 'transposeAxes' || name === 'item' || name === 'setItemScalar') {
        if (Array.isArray(args[0])) {
            args[0] = (0, allocation_guards_js_1.snapshotNumberVector)(args[0], `${name} metadata`, rankLimit);
        }
    }
    else if (name === 'take' && Array.isArray(args[0])) {
        args[0] = (0, allocation_guards_js_1.snapshotNumberVector)(args[0], 'take indices', allocation_guards_js_1.MAX_JS_NUMBER_STAGING_ELEMENTS);
    }
};
const wrapPrototypeGetter = (name) => {
    if (!NdArrayClass)
        return;
    const proto = NdArrayClass.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, name);
    if (!desc?.get)
        return;
    if (desc.get.__ndarxArenaWrapped)
        return;
    const origGet = desc.get;
    const wrappedGet = function () {
        try {
            const result = trustNdArrayResults(origGet.call(this));
            if (arena_js_1.activeArenaDepth === 0)
                return result;
            return trackArenaResultIn(result, (0, arena_js_1.currentArena)());
        }
        catch (error) {
            throw (0, errors_js_1.normalizeNdarxError)(error);
        }
    };
    Object.defineProperty(wrappedGet, '__ndarxArenaWrapped', { value: true });
    Object.defineProperty(proto, name, {
        get: wrappedGet,
        set: desc.set,
        enumerable: desc.enumerable,
        configurable: true,
    });
};
// ---------------------------------------------------------------------------
// Extract raw (unwrapped) bindings BEFORE arena wrapping mutates binding[name].
// These are used by ufunc.ts and other hot paths that handle promotion
// themselves (e.g. ensureNativeUfunc before calling these).
// ---------------------------------------------------------------------------
const _rawAddBinding = binding.add;
const _rawSubtractBinding = binding.subtract;
const _rawMultiplyBinding = binding.multiply;
const _rawDivideBinding = binding.divide;
const _rawZerosBinding = binding.zeros;
const _rawFromFloat64Array = binding.fromFloat64Array;
const _rawAddInto = binding.addInto;
const _rawSubtractInto = binding.subtractInto;
const _rawMultiplyInto = binding.multiplyInto;
const _rawDivideInto = binding.divideInto;
const _rawNegative = binding.negative;
const _rawAbs = binding.abs;
const _rawSqrt = binding.sqrt;
const _rawExp = binding.exp;
const _rawLog = binding.log;
const _rawNegativeInto = binding.negativeInto;
const _rawAbsInto = binding.absInto;
const _rawSqrtInto = binding.sqrtInto;
const _rawExpInto = binding.expInto;
const _rawLogInto = binding.logInto;
const _rawKernelFma = binding.kernelFma;
const _rawStableBinaryKernels = {
    add: binding.add,
    subtract: binding.subtract,
    multiply: binding.multiply,
    divide: binding.divide,
    power: binding.power,
    equal: binding.equal,
    notEqual: binding.notEqual,
    less: binding.less,
    lessEqual: binding.lessEqual,
    greater: binding.greater,
    greaterEqual: binding.greaterEqual,
    dot: binding.dot,
    matmul: binding.matmul,
};
const _rawStableScalarRightKernels = {
    add: binding.addScalar,
    subtract: binding.subtractScalar,
    multiply: binding.multiplyScalar,
    divide: binding.divideScalar,
    power: binding.powerScalar,
};
const _rawStableScalarLeftKernels = {
    add: binding.addScalarLeft,
    subtract: binding.subtractScalarLeft,
    multiply: binding.multiplyScalarLeft,
    divide: binding.divideScalarLeft,
    power: binding.powerScalarLeft,
};
const _rawKernelFftInto = binding.kernelFftInto;
const _rawKernelFftRealInto = binding.kernelFftRealInto;
const _rawKernelRfftInto = binding.kernelRfftInto;
const _rawBinaryUfuncDispatchCandidate = (binding.binaryUfunc ?? binding.binaryUfuncDispatch ?? null);
const _rawBinaryUfuncDispatch = typeof _rawBinaryUfuncDispatchCandidate === 'function'
    ? _rawBinaryUfuncDispatchCandidate
    : null;
const _rawSumAllScalar = binding.sumAllScalar;
const _rawMeanAllScalar = binding.meanAllScalar;
const _rawMinAllScalar = binding.minAllScalar;
const _rawMaxAllScalar = binding.maxAllScalar;
const ARENA_RESULT_FUNCTIONS = [
    // Creation
    'zeros', 'ones', 'empty', 'fromFloat32Array', 'fromFloat64Array', 'fromInt32Array', 'array', 'linspace', 'full',
    'eye', 'diag', 'tril', 'triu',
    // Ufuncs / comparisons
    'addScalar', 'subtractScalar', 'multiplyScalar', 'divideScalar', 'power', 'powerScalar',
    'negative', 'abs', 'sqrt', 'exp', 'log',
    'equal', 'notEqual', 'less', 'lessEqual', 'greater', 'greaterEqual',
    // Linalg / where / clip
    'dot', 'matmul', 'where', 'clipArray',
    // Sort / concat
    'sort', 'argsort', 'searchsorted',
    'concatenate', 'stack', 'vstack', 'hstack', 'split', 'splitEqual',
    // Linalg namespace functions
    'linalgSolve', 'linalgInv', 'linalgSvd', 'linalgQr', 'linalgCholesky', 'linalgLstsq', 'linalgPinv', 'linalgEigvalsComplex',
    // 5.1 native hot-path kernels
    'kernelQuantileAll', 'kernelQuantileAxis', 'kernelHistogramFromEdges',
    'kernelRavelMultiIndex', 'kernelUnravelIndex', 'kernelVecdot',
    'kernelFma',
    'kernelRandomRand', 'kernelRandomRandn', 'kernelRandomRandint',
    'kernelRandomExponential', 'kernelRandomStandardT', 'kernelRandomMultivariateNormal',
    // FFT kernels
    'kernelFft', 'kernelFftRealInto', 'kernelIfft', 'kernelRfft', 'kernelIrfft',
    // Trig / transcendental / rounding kernels
    'kernelSin', 'kernelCos', 'kernelTan',
    'kernelAsin', 'kernelAcos', 'kernelAtan',
    'kernelSinh', 'kernelCosh', 'kernelTanh',
    'kernelAsinh', 'kernelAcosh', 'kernelAtanh',
    'kernelExp2', 'kernelLog2', 'kernelLog10', 'kernelLog1p', 'kernelExpm1',
    'kernelFloor', 'kernelCeil', 'kernelRound', 'kernelTrunc',
    'kernelSign', 'kernelSquare', 'kernelReciprocal', 'kernelCbrt',
];
const ARENA_RESULT_METHODS = [
    'reshape', 'copy', 'clip', 'astype',
    'transposeAxes', 'swapAxes', 'moveAxis', 'broadcastTo',
    'sliceAxis', 'indexAxis', 'getItem', 'getItemSpecs',
    'booleanMask', 'take', 'flatten',
    'sumAxis', 'meanAxis', 'minAxis', 'maxAxis', 'argminAxis', 'argmaxAxis', 'prodAxis',
    'nansumAxis', 'nanmeanAxis', 'nanminAxis', 'nanmaxAxis',
    'varAxis', 'stdAxis', 'cumsum', 'cumprod',
];
// Methods that accept NdArray arguments but aren't arena-tracked — still need arg promotion.
const NDARRAY_ARG_METHODS = [
    'sharesMemory', 'mayShareMemory',
    'setSliceArray', 'setBooleanMaskScalar', 'setItem',
    'addInPlace', 'subtractInPlace', 'multiplyInPlace', 'divideInPlace',
];
// These internal writers accept a destination array, but promoting a Lite
// destination would write into a detached native copy rather than the caller's
// buffer. Wrap only for consistent error normalization.
const DIRECT_OUTPUT_METHODS = ['cumsumInto', 'cumprodInto'];
// ---------------------------------------------------------------------------
// P1-C: JS-side metadata caching
//
// Shape, strides, dtype, ndim, size, and nbytes are immutable for a given
// NdArray instance (mutations change data values, not array metadata).
// Caching them on the JS side eliminates ~0.57 µs FFI cost per repeated
// access — critical for tight loops like `for (let i = 0; i < a.shape[0]; i++)`.
// ---------------------------------------------------------------------------
const _shapeCache = new WeakMap();
const _stridesCache = new WeakMap();
const _dtypeCache = new WeakMap();
const _ndimCache = new WeakMap();
const _sizeCache = new WeakMap();
const _nbytesCache = new WeakMap();
const _itemSizeCache = new WeakMap();
const _isViewCache = new WeakMap();
const _isCContiguousCache = new WeakMap();
const _isFContiguousCache = new WeakMap();
const buildNestedList = (flat, shape, depth, offset) => {
    const dimSize = shape[depth];
    if (depth === shape.length - 1) {
        return flat.slice(offset, offset + dimSize);
    }
    const innerSize = shape.slice(depth + 1).reduce((a, b) => a * b, 1);
    const out = [];
    for (let i = 0; i < dimSize; i++) {
        out.push(buildNestedList(flat, shape, depth + 1, offset + i * innerSize));
    }
    return out;
};
const tolistFromNdArrayLike = (a) => {
    const shape = a.shape;
    let prefix = 1;
    let nestedSlots = 0;
    for (const dimension of shape) {
        if (prefix === 0)
            break;
        if (dimension > Math.floor(allocation_guards_js_1.MAX_JS_NUMBER_STAGING_ELEMENTS / prefix)) {
            throw new Error('tolist: nested output exceeds ndarx\'s temporary per-array limit');
        }
        prefix *= dimension;
        if (nestedSlots > allocation_guards_js_1.MAX_JS_NUMBER_STAGING_ELEMENTS - prefix) {
            throw new Error('tolist: nested output exceeds ndarx\'s temporary per-array limit');
        }
        nestedSlots += prefix;
    }
    const flat = a.tolistFlat();
    if (shape.length === 0)
        return flat.length > 0 ? flat[0] : 0;
    return buildNestedList(flat, shape, 0, 0);
};
const NdArrayProto = binding.NdArray?.prototype;
const installMetadataPrototypeExtensions = () => {
    if (NdArrayProto) {
        const getMetadata = (obj) => {
            const maybe = obj;
            if (typeof maybe.metadata !== 'function')
                return undefined;
            try {
                return maybe.metadata();
            }
            catch {
                return undefined;
            }
        };
        const primeMetadataCache = (obj) => {
            if (_shapeCache.has(obj)
                && _stridesCache.has(obj)
                && _dtypeCache.has(obj)
                && _ndimCache.has(obj)
                && _sizeCache.has(obj)
                && _nbytesCache.has(obj)
                && _itemSizeCache.has(obj)
                && _isViewCache.has(obj)
                && _isCContiguousCache.has(obj)
                && _isFContiguousCache.has(obj)) {
                return true;
            }
            const metadata = getMetadata(obj);
            if (!metadata)
                return false;
            _shapeCache.set(obj, freezeNumberArray(metadata.shape));
            _stridesCache.set(obj, freezeNumberArray(metadata.strides));
            _dtypeCache.set(obj, metadata.dtype);
            _ndimCache.set(obj, metadata.ndim);
            _sizeCache.set(obj, metadata.size);
            _nbytesCache.set(obj, metadata.nbytes);
            _itemSizeCache.set(obj, metadata.itemSize);
            _isViewCache.set(obj, metadata.isView);
            _isCContiguousCache.set(obj, metadata.isCContiguous);
            _isFContiguousCache.set(obj, metadata.isFContiguous);
            return true;
        };
        const freezeNumberArray = (value) => Object.freeze(Array.from(value));
        const patchGetter = (name, cache, transform) => {
            const desc = Object.getOwnPropertyDescriptor(NdArrayProto, name);
            if (desc?.get) {
                const origGet = desc.get;
                Object.defineProperty(NdArrayProto, name, {
                    get() {
                        let v = cache.get(this);
                        if (v === undefined) {
                            if (!primeMetadataCache(this)) {
                                v = origGet.call(this);
                                if (transform)
                                    v = transform(v);
                                cache.set(this, v);
                            }
                            else {
                                v = cache.get(this);
                            }
                        }
                        return v;
                    },
                    configurable: true,
                    enumerable: desc.enumerable,
                });
            }
        };
        patchGetter('shape', _shapeCache, freezeNumberArray);
        patchGetter('strides', _stridesCache, freezeNumberArray);
        patchGetter('dtype', _dtypeCache);
        patchGetter('ndim', _ndimCache);
        patchGetter('size', _sizeCache);
        patchGetter('nbytes', _nbytesCache);
        patchGetter('itemSize', _itemSizeCache);
        patchGetter('isView', _isViewCache);
        patchGetter('isCContiguous', _isCContiguousCache);
        patchGetter('isFContiguous', _isFContiguousCache);
        if (typeof NdArrayProto.tolist !== 'function') {
            Object.defineProperty(NdArrayProto, 'tolist', {
                enumerable: false,
                configurable: true,
                writable: true,
                value: function tolist() {
                    return tolistFromNdArrayLike(this);
                },
            });
        }
    }
};
// ---------------------------------------------------------------------------
// P2-F / P2-G: convenience fancy indexing + unified assignment
//
// Adds:
//   - getItem(number[])                   -> fancy indexing on axis 0
//   - getItem([rows, cols]) for 2-D       -> paired "choose" indexing
//   - setItem(index, value)               -> scalar/array assignment wrapper
// ---------------------------------------------------------------------------
const installIndexingPrototypeExtensions = () => {
    if (NdArrayProto) {
        const proto = NdArrayProto;
        const origGetItem = proto.getItem;
        if (typeof origGetItem === 'function') {
            proto.getItem = function patchedGetItem(index) {
                // Existing behavior: string-based indexing handled by native binding.
                if (typeof index === 'string') {
                    return origGetItem.call(this, index);
                }
                // 1-D fancy indexing along axis 0: a.getItem([0, 2, 4])
                if (isNumberArray(index)) {
                    const result = this.take.call(this, index, 0);
                    if (arena_js_1.activeArenaDepth === 0)
                        return result;
                    return trackArenaResultIn(result, (0, arena_js_1.currentArena)());
                }
                // 2-D paired fancy indexing: m.getItem([[0,1], [2,0]])
                if (Array.isArray(index)
                    && index.length === 2
                    && isNumberArray(index[0])
                    && isNumberArray(index[1])) {
                    const rows = index[0];
                    const cols = index[1];
                    if (rows.length !== cols.length) {
                        throw new Error(`paired fancy indices must have the same length, got ${rows.length} and ${cols.length}`);
                    }
                    const shape = this.shape;
                    if (shape.length !== 2) {
                        throw new Error(`paired fancy indexing requires a 2-D array, got ${shape.length}-D`);
                    }
                    if (typeof this.getItemPaired2d === 'function') {
                        const result = this.getItemPaired2d
                            .call(this, rows, cols);
                        if (arena_js_1.activeArenaDepth === 0)
                            return result;
                        return trackArenaResultIn(result, (0, arena_js_1.currentArena)());
                    }
                    const gathered = new Array(rows.length);
                    for (let i = 0; i < rows.length; i++) {
                        const r = normalizeFancyIndex(rows[i], shape[0]);
                        const c = normalizeFancyIndex(cols[i], shape[1]);
                        gathered[i] = this.item.call(this, [r, c]);
                    }
                    const arr = binding.array(gathered, [gathered.length], this.dtype);
                    if (arena_js_1.activeArenaDepth === 0)
                        return arr;
                    return trackArenaResultIn(arr, (0, arena_js_1.currentArena)());
                }
                throw new Error('unsupported getItem index type');
            };
        }
        if (typeof proto.setItem !== 'function') {
            Object.defineProperty(proto, 'setItem', {
                enumerable: false,
                configurable: true,
                writable: true,
                value: function setItem(index, value) {
                    // String/basic indexing assignment wrappers.
                    if (typeof index === 'string') {
                        if (typeof value === 'number') {
                            this.setSliceScalar.call(this, index, value);
                            return;
                        }
                        if (isNdArrayInstance(value)) {
                            this.setSliceArray.call(this, index, value);
                            return;
                        }
                        if (isNumberArray(value)) {
                            const src = binding.array(value, [value.length], this.dtype);
                            this.setSliceArray.call(this, index, src);
                            return;
                        }
                        throw new Error('setItem(string, value): value must be number, NdArray, or number[]');
                    }
                    // 1-D fancy assignment: a.setItem([0,2,4], values)
                    if (isNumberArray(index)) {
                        const shape = this.shape;
                        if (shape.length !== 1) {
                            throw new Error(`setItem(number[]) currently supports only 1-D arrays, got ${shape.length}-D`);
                        }
                        const dst = index.map((v) => normalizeFancyIndex(v, shape[0]));
                        const vals = [];
                        if (typeof value === 'number') {
                            for (let i = 0; i < dst.length; i++)
                                vals.push(value);
                        }
                        else if (isNumberArray(value)) {
                            if (value.length !== 1 && value.length !== dst.length) {
                                throw new Error(`value length ${value.length} does not match target length ${dst.length}`);
                            }
                            for (let i = 0; i < dst.length; i++)
                                vals.push(value.length === 1 ? value[0] : value[i]);
                        }
                        else if (isNdArrayInstance(value)) {
                            const src = asNumberArray(value.toF64Array());
                            if (src.length !== 1 && src.length !== dst.length) {
                                throw new Error(`value size ${src.length} does not match target length ${dst.length}`);
                            }
                            for (let i = 0; i < dst.length; i++)
                                vals.push(src.length === 1 ? src[0] : src[i]);
                        }
                        else {
                            throw new Error('setItem(number[], value): value must be number, NdArray, or number[]');
                        }
                        for (let i = 0; i < dst.length; i++) {
                            this.setItemScalar.call(this, [dst[i]], vals[i]);
                        }
                        return;
                    }
                    // 2-D paired fancy assignment: m.setItem([[rows], [cols]], values)
                    if (Array.isArray(index)
                        && index.length === 2
                        && isNumberArray(index[0])
                        && isNumberArray(index[1])) {
                        const rows = index[0];
                        const cols = index[1];
                        if (rows.length !== cols.length) {
                            throw new Error(`paired fancy indices must have the same length, got ${rows.length} and ${cols.length}`);
                        }
                        const shape = this.shape;
                        if (shape.length !== 2) {
                            throw new Error(`paired fancy assignment requires a 2-D array, got ${shape.length}-D`);
                        }
                        const vals = [];
                        if (typeof value === 'number') {
                            for (let i = 0; i < rows.length; i++)
                                vals.push(value);
                        }
                        else if (isNumberArray(value)) {
                            if (value.length !== 1 && value.length !== rows.length) {
                                throw new Error(`value length ${value.length} does not match target length ${rows.length}`);
                            }
                            for (let i = 0; i < rows.length; i++)
                                vals.push(value.length === 1 ? value[0] : value[i]);
                        }
                        else if (isNdArrayInstance(value)) {
                            const src = asNumberArray(value.toF64Array());
                            if (src.length !== 1 && src.length !== rows.length) {
                                throw new Error(`value size ${src.length} does not match target length ${rows.length}`);
                            }
                            for (let i = 0; i < rows.length; i++)
                                vals.push(src.length === 1 ? src[0] : src[i]);
                        }
                        else {
                            throw new Error('setItem([[rows],[cols]], value): value must be number, NdArray, or number[]');
                        }
                        if (typeof this.setItemPaired2d === 'function') {
                            this.setItemPaired2d
                                .call(this, rows, cols, vals);
                            return;
                        }
                        for (let i = 0; i < rows.length; i++) {
                            const r = normalizeFancyIndex(rows[i], shape[0]);
                            const c = normalizeFancyIndex(cols[i], shape[1]);
                            this.setItemScalar.call(this, [r, c], vals[i]);
                        }
                        return;
                    }
                    throw new Error('unsupported setItem index type');
                },
            });
        }
    }
};
let experimentalPrototypeExtensionsInstalled = false;
/** Install broad prototype conveniences only for `ndarx/experimental`. */
const installExperimentalPrototypeExtensions = () => {
    if (experimentalPrototypeExtensionsInstalled)
        return;
    experimentalPrototypeExtensionsInstalled = true;
    for (const name of ARENA_RESULT_METHODS)
        wrapPrototypeMethod(name);
    wrapPrototypeGetter('T');
    for (const name of NDARRAY_ARG_METHODS)
        wrapPrototypeMethod(name);
    for (const name of DIRECT_OUTPUT_METHODS)
        wrapPrototypeMethod(name, false);
    for (const name of ['item', 'setItemScalar'])
        wrapPrototypeMethod(name);
    installMetadataPrototypeExtensions();
    installIndexingPrototypeExtensions();
    // Re-run the idempotent wrapper over conveniences installed above.
    for (const name of [
        'reshape', 'copy', 'astype', 'getItem', 'booleanMask', 'take', 'flatten',
        'broadcastTo', 'sharesMemory', 'mayShareMemory', 'tolist',
    ]) {
        wrapPrototypeMethod(name);
    }
};
exports.installExperimentalPrototypeExtensions = installExperimentalPrototypeExtensions;
/** Which binding tier is active: 'native' or 'wasm'. */
exports.tier = bindingTier;
/** Which wasm flavor was loaded when tier==='wasm' (null on native tier). */
exports.wasmTierFlavor = bindingWasmFlavor;
const detectPlatformTarget = () => {
    if (process.platform === 'darwin')
        return `darwin-${process.arch}`;
    if (process.platform === 'win32')
        return `win32-${process.arch}-msvc`;
    if (process.platform === 'linux') {
        let hasGlibc = false;
        try {
            const report = process.report?.getReport();
            hasGlibc = Boolean(report?.header?.glibcVersionRuntime);
        }
        catch {
            // If Node cannot produce a report, use the conservative musl label. The
            // selected backend remains authoritative and this value is diagnostic.
        }
        return `linux-${process.arch}-${hasGlibc ? 'gnu' : 'musl'}`;
    }
    return `${process.platform}-${process.arch}`;
};
const fallbackReason = () => {
    if (bindingTier !== 'wasm')
        return null;
    if (forceWasm)
        return 'forced-wasm';
    const message = nativeLoadError?.message.toLowerCase() ?? '';
    if (/cannot find module|expected ndarx-|no native ndarx package/.test(message)) {
        return 'native-package-missing';
    }
    if (/invalid win32|wrong elf|exec format|module version|not a valid/.test(message)) {
        return 'native-binary-incompatible';
    }
    return 'native-load-failed';
};
const platformTarget = detectPlatformTarget();
const supportedPlatformTarget = /^(darwin-(arm64|x64)|linux-(arm64|x64)-(gnu|musl)|win32-x64-msvc)$/.test(platformTarget);
const packageMetadata = require((0, path_1.join)(_projectRoot, 'package.json'));
const fullGitSha = (value) => (typeof value === 'string' && /^[a-f0-9]{40}$/i.test(value)
    ? value.toLowerCase()
    : null);
const readBindingBuildIdentity = () => {
    const candidate = binding.__ndarxBuildIdentity;
    try {
        return fullGitSha(typeof candidate === 'function'
            ? candidate.call(binding)
            : candidate);
    }
    catch {
        return null;
    }
};
const bindingBuildIdentity = readBindingBuildIdentity();
const javascriptBuildIdentity = fullGitSha(build_identity_js_1.generatedBuildIdentity.sourceRevision);
/** Internal artifact metadata for benchmark/report tooling; not a root API export. */
exports.loaderArtifactProvenance = Object.freeze({
    bindingBuildIdentity,
    javascriptBuildIdentity,
    bindingMatchesJavaScript: bindingBuildIdentity !== null
        && bindingBuildIdentity === javascriptBuildIdentity,
});
/** Sanitized, immutable metadata for public runtime diagnostics. */
exports.loaderRuntimeMetadata = Object.freeze({
    packageVersion: typeof packageMetadata.version === 'string' ? packageMetadata.version : 'unknown',
    backend: bindingTier,
    wasmFlavor: bindingWasmFlavor,
    platformTarget,
    platformPackage: bindingTier === 'native' && supportedPlatformTarget
        ? `ndarx-${platformTarget}`
        : null,
    buildIdentity: bindingBuildIdentity,
    nativeFallbackReason: fallbackReason(),
});
// ---------------------------------------------------------------------------
// Universal NdArrayLite → native promotion for raw binding exports.
// Every exported native function auto-promotes NdArrayLite args so callers
// never hit "Failed to recover NdArray type from napi value".
// ---------------------------------------------------------------------------
function _promoteArg(a) {
    if ((0, ndarray_lite_js_1.isNdArrayLite)(a))
        return (0, ndarray_lite_js_1.promote)(a);
    if (Array.isArray(a)) {
        let hasLite = false;
        for (let i = 0; i < a.length; i++) {
            if ((0, ndarray_lite_js_1.isNdArrayLite)(a[i])) {
                hasLite = true;
                break;
            }
        }
        const promoted = hasLite ? a.map((x) => (0, ndarray_lite_js_1.promote)(x)) : a;
        // wasm-bindgen converts `NdArray[]` parameters through owned class values,
        // which consumes the JavaScript wrappers in the supplied list. Pass copies
        // so concatenate/stack-style facade calls never invalidate caller inputs.
        if (bindingTier === 'wasm' && promoted.some(isNdArrayInstance)) {
            return promoted.map((x) => {
                if ((0, exports.isTrustedNdArray)(x))
                    return (0, exports.invokeStableBackendMethod)(x, 'copy');
                return isNdArrayInstance(x) ? x.copy() : x;
            });
        }
        return promoted;
    }
    return a;
}
const _wrappedBinding = {};
const ARENA_RESULT_FUNCTION_SET = new Set(ARENA_RESULT_FUNCTIONS);
for (const key of Object.keys(binding)) {
    const val = binding[key];
    if (typeof val === 'function' && key !== 'NdArray') {
        _wrappedBinding[key] = function (...args) {
            try {
                for (let i = 0; i < args.length; i++)
                    args[i] = _promoteArg(args[i]);
                const result = trustNdArrayResults(intrinsicApply(val, this, args));
                if (!ARENA_RESULT_FUNCTION_SET.has(key) || arena_js_1.activeArenaDepth === 0)
                    return result;
                return trackArenaResultIn(result, (0, arena_js_1.currentArena)());
            }
            catch (error) {
                throw (0, errors_js_1.normalizeNdarxError)(error);
            }
        };
    }
    else {
        _wrappedBinding[key] = val;
    }
}
exports.NdArray = binding.NdArray;
const arrayFactoryBindings = _wrappedBinding;
const requireOptionalBinding = (name, binding) => {
    if (typeof binding === 'function')
        return binding;
    return ((..._args) => {
        throw new Error(`raw capability ${name} is unavailable on the active ${bindingTier} adapter`);
    });
};
const emptyBinding = requireOptionalBinding('empty', arrayFactoryBindings.empty);
const empty = (shape, dtype) => emptyBinding((0, allocation_guards_js_1.validateShapeVector)(shape, 'empty shape'), dtype ?? null);
exports.empty = empty;
const validateTypedArrayAttachment = Uint8Array.prototype.values;
const typedArrayByteOffset = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), 'byteOffset')?.get;
function typedArrayFactory(Storage, importArray) {
    const name = `from${Storage.name}`;
    return (data, shape) => {
        const normalizedShape = (0, allocation_guards_js_1.validateShapeVector)(shape, `${name} shape`);
        const expected = (0, allocation_guards_js_1.checkedArrayByteSize)(normalizedShape, Storage.BYTES_PER_ELEMENT, `${name} output`);
        if ((0, allocation_guards_js_1.intrinsicTypedArrayName)(data) !== Storage.name) {
            throw new TypeError(`${name} expects a ${Storage.name}`);
        }
        // This also rejects detached and out-of-bounds views with apparent length 0.
        intrinsicApply(validateTypedArrayAttachment, data, []);
        const length = (0, allocation_guards_js_1.intrinsicTypedArrayLength)(data);
        if (length !== expected) {
            throw new RangeError(`[NDARX_E_VALUE] ${name}: data length ${length} does not match shape size ${expected}`);
        }
        // wasm-bindgen reads .length. Give both adapters a fixed view with no
        // caller properties and copy only shared storage before entering Rust.
        if (!typedArrayByteOffset)
            throw new TypeError('TypedArray byteOffset getter is unavailable');
        const buffer = (0, allocation_guards_js_1.intrinsicTypedArrayBuffer)(data);
        const view = new Storage(buffer, intrinsicApply(typedArrayByteOffset, data, []), length);
        return importArray((0, allocation_guards_js_1.isSharedArrayBuffer)(buffer) ? new Storage(view) : view, normalizedShape);
    };
}
exports.fromFloat64Array = typedArrayFactory(Float64Array, arrayFactoryBindings.fromFloat64Array);
exports.fromFloat32Array = typedArrayFactory(Float32Array, arrayFactoryBindings.fromFloat32Array);
exports.fromInt32Array = typedArrayFactory(Int32Array, arrayFactoryBindings.fromInt32Array);
// Route Lite promotion through the validated factory, including SAB snapshots.
(0, ndarray_lite_js_1.__setNativePromoter)((data, shape) => (0, exports.fromFloat64Array)(data, shape));
const array = (data, shape, dtype) => {
    (0, allocation_guards_js_1.checkedJsNumberStagingSize)([data.length], 'array input');
    const normalizedShape = (0, allocation_guards_js_1.validateShapeVector)(shape, 'array shape');
    const expected = (0, allocation_guards_js_1.checkedShapeProduct)(normalizedShape, 'array shape');
    if (data.length !== expected) {
        throw new Error(`array: data length ${data.length} does not match shape size ${expected}`);
    }
    return arrayFactoryBindings.array(data, normalizedShape, dtype ?? null);
};
exports.array = array;
exports.linspace = arrayFactoryBindings.linspace;
const wrappedBindingCapabilities = _wrappedBinding;
// The wrapped binding surface only accepts backend arrays. Keep this one
// assertion at the promotion boundary instead of repeating it at every call
// site; callers are promoted before the native/Wasm boundary, which remains
// responsible for rejecting values that are not array-compatible.
const promoteBindingArg = (value) => (0, ndarray_lite_js_1.promote)(value);
exports.zerosBinding = wrappedBindingCapabilities.zeros, exports.onesBinding = wrappedBindingCapabilities.ones, exports.arangeBinding = wrappedBindingCapabilities.arange, exports.fullBinding = wrappedBindingCapabilities.full, exports.eyeBinding = wrappedBindingCapabilities.eye, exports.diagBinding = wrappedBindingCapabilities.diag, exports.trilBinding = wrappedBindingCapabilities.tril, exports.triuBinding = wrappedBindingCapabilities.triu, exports.addBinding = wrappedBindingCapabilities.add, exports.addScalarBinding = wrappedBindingCapabilities.addScalar, exports.subtractBinding = wrappedBindingCapabilities.subtract, exports.subtractScalarBinding = wrappedBindingCapabilities.subtractScalar, exports.multiplyBinding = wrappedBindingCapabilities.multiply, exports.multiplyScalarBinding = wrappedBindingCapabilities.multiplyScalar, exports.divideBinding = wrappedBindingCapabilities.divide, exports.divideScalarBinding = wrappedBindingCapabilities.divideScalar, exports.powerScalarBinding = wrappedBindingCapabilities.powerScalar, 
// Unary ufuncs
exports.negative = wrappedBindingCapabilities.negative, exports.abs = wrappedBindingCapabilities.abs, exports.sqrt = wrappedBindingCapabilities.sqrt, exports.expBinding = wrappedBindingCapabilities.exp, exports.logBinding = wrappedBindingCapabilities.log, exports.negativeIntoBinding = wrappedBindingCapabilities.negativeInto, exports.absIntoBinding = wrappedBindingCapabilities.absInto, exports.sqrtIntoBinding = wrappedBindingCapabilities.sqrtInto, exports.expInto = wrappedBindingCapabilities.expInto, exports.logInto = wrappedBindingCapabilities.logInto, 
// Comparison ufuncs
// Linear algebra (basic)
exports.linalgBackendConfig = wrappedBindingCapabilities.linalgBackendConfig, exports.sortBinding = wrappedBindingCapabilities.sort, exports.argsortBinding = wrappedBindingCapabilities.argsort, exports.searchsortedBinding = wrappedBindingCapabilities.searchsorted, 
// Concatenation & stacking (P2-E)
exports.concatenate = wrappedBindingCapabilities.concatenate, exports.stack = wrappedBindingCapabilities.stack, exports.vstack = wrappedBindingCapabilities.vstack, exports.hstack = wrappedBindingCapabilities.hstack, exports.splitBinding = wrappedBindingCapabilities.split, exports.splitEqualBinding = wrappedBindingCapabilities.splitEqual, exports.linalgSolveBinding = wrappedBindingCapabilities.linalgSolve, exports.linalgInvBinding = wrappedBindingCapabilities.linalgInv, exports.linalgDetBinding = wrappedBindingCapabilities.linalgDet, exports.linalgNormBinding = wrappedBindingCapabilities.linalgNorm, exports.linalgSvdBinding = wrappedBindingCapabilities.linalgSvd, exports.linalgQrBinding = wrappedBindingCapabilities.linalgQr, exports.linalgCholeskyBinding = wrappedBindingCapabilities.linalgCholesky, exports.linalgLstsqBinding = wrappedBindingCapabilities.linalgLstsq, exports.linalgMatrixRankBinding = wrappedBindingCapabilities.linalgMatrixRank, exports.linalgPinvBinding = wrappedBindingCapabilities.linalgPinv, exports.linalgEigvalsComplexBinding = wrappedBindingCapabilities.linalgEigvalsComplex, 
// 5.1 native hot-path kernels (optional on wasm tier)
exports.kernelQuantileAll = wrappedBindingCapabilities.kernelQuantileAll, exports.kernelQuantileAxis = wrappedBindingCapabilities.kernelQuantileAxis, exports.kernelHistogramFromEdges = wrappedBindingCapabilities.kernelHistogramFromEdges, exports.kernelRavelMultiIndex = wrappedBindingCapabilities.kernelRavelMultiIndex, exports.kernelUnravelIndex = wrappedBindingCapabilities.kernelUnravelIndex, exports.kernelVdot = wrappedBindingCapabilities.kernelVdot, exports.kernelVecdot = wrappedBindingCapabilities.kernelVecdot, exports.kernelFma = wrappedBindingCapabilities.kernelFma, exports.kernelRandomRand = wrappedBindingCapabilities.kernelRandomRand, exports.kernelRandomRandn = wrappedBindingCapabilities.kernelRandomRandn, exports.kernelRandomRandint = wrappedBindingCapabilities.kernelRandomRandint, exports.kernelRandomExponential = wrappedBindingCapabilities.kernelRandomExponential, exports.kernelRandomStandardT = wrappedBindingCapabilities.kernelRandomStandardT, exports.kernelRandomMultivariateNormal = wrappedBindingCapabilities.kernelRandomMultivariateNormal, 
// FFT kernels
exports.kernelFft = wrappedBindingCapabilities.kernelFft, exports.kernelFftInto = wrappedBindingCapabilities.kernelFftInto, exports.kernelFftRealInto = wrappedBindingCapabilities.kernelFftRealInto, exports.kernelIfft = wrappedBindingCapabilities.kernelIfft, exports.kernelIfftInto = wrappedBindingCapabilities.kernelIfftInto, exports.kernelRfft = wrappedBindingCapabilities.kernelRfft, exports.kernelRfftInto = wrappedBindingCapabilities.kernelRfftInto, exports.kernelIrfft = wrappedBindingCapabilities.kernelIrfft, 
// Trig / transcendental / rounding kernels
exports.kernelSin = wrappedBindingCapabilities.kernelSin, exports.kernelCos = wrappedBindingCapabilities.kernelCos, exports.kernelTan = wrappedBindingCapabilities.kernelTan, exports.kernelAsin = wrappedBindingCapabilities.kernelAsin, exports.kernelAcos = wrappedBindingCapabilities.kernelAcos, exports.kernelAtan = wrappedBindingCapabilities.kernelAtan, exports.kernelSinh = wrappedBindingCapabilities.kernelSinh, exports.kernelCosh = wrappedBindingCapabilities.kernelCosh, exports.kernelTanh = wrappedBindingCapabilities.kernelTanh, exports.kernelAsinh = wrappedBindingCapabilities.kernelAsinh, exports.kernelAcosh = wrappedBindingCapabilities.kernelAcosh, exports.kernelAtanh = wrappedBindingCapabilities.kernelAtanh, exports.kernelExp2 = wrappedBindingCapabilities.kernelExp2, exports.kernelLog2 = wrappedBindingCapabilities.kernelLog2, exports.kernelLog10 = wrappedBindingCapabilities.kernelLog10, exports.kernelLog1p = wrappedBindingCapabilities.kernelLog1p, exports.kernelExpm1 = wrappedBindingCapabilities.kernelExpm1, exports.kernelFloor = wrappedBindingCapabilities.kernelFloor, exports.kernelCeil = wrappedBindingCapabilities.kernelCeil, exports.kernelRound = wrappedBindingCapabilities.kernelRound, exports.kernelTrunc = wrappedBindingCapabilities.kernelTrunc, exports.kernelSign = wrappedBindingCapabilities.kernelSign, exports.kernelSquare = wrappedBindingCapabilities.kernelSquare, exports.kernelReciprocal = wrappedBindingCapabilities.kernelReciprocal, exports.kernelCbrt = wrappedBindingCapabilities.kernelCbrt, exports.whereBinding = wrappedBindingCapabilities.where, exports.clipArrayBinding = wrappedBindingCapabilities.clipArray, exports.sumAllScalarBinding = wrappedBindingCapabilities.sumAllScalar, exports.meanAllScalarBinding = wrappedBindingCapabilities.meanAllScalar, exports.minAllScalarBinding = wrappedBindingCapabilities.minAllScalar, exports.maxAllScalarBinding = wrappedBindingCapabilities.maxAllScalar;
// These raw operations are intentionally optional across native and Wasm
// adapters. Preserve the experimental export shape while making a missing
// capability deterministic and actionable instead of a late TypeError.
exports.eye = requireOptionalBinding('eye', exports.eyeBinding);
exports.diag = requireOptionalBinding('diag', exports.diagBinding);
exports.tril = requireOptionalBinding('tril', exports.trilBinding);
exports.triu = requireOptionalBinding('triu', exports.triuBinding);
exports.addScalar = requireOptionalBinding('addScalar', exports.addScalarBinding);
exports.subtractScalar = requireOptionalBinding('subtractScalar', exports.subtractScalarBinding);
exports.multiplyScalar = requireOptionalBinding('multiplyScalar', exports.multiplyScalarBinding);
exports.divideScalar = requireOptionalBinding('divideScalar', exports.divideScalarBinding);
exports.powerScalar = requireOptionalBinding('powerScalar', exports.powerScalarBinding);
exports.negativeInto = requireOptionalBinding('negativeInto', exports.negativeIntoBinding);
exports.absInto = requireOptionalBinding('absInto', exports.absIntoBinding);
exports.sqrtInto = requireOptionalBinding('sqrtInto', exports.sqrtIntoBinding);
exports.sort = requireOptionalBinding('sort', exports.sortBinding);
exports.argsort = requireOptionalBinding('argsort', exports.argsortBinding);
exports.searchsorted = requireOptionalBinding('searchsorted', exports.searchsortedBinding);
exports.split = requireOptionalBinding('split', exports.splitBinding);
exports.splitEqual = requireOptionalBinding('splitEqual', exports.splitEqualBinding);
exports.linalgSolve = requireOptionalBinding('linalgSolve', exports.linalgSolveBinding);
exports.linalgInv = requireOptionalBinding('linalgInv', exports.linalgInvBinding);
exports.linalgDet = requireOptionalBinding('linalgDet', exports.linalgDetBinding);
exports.linalgNorm = requireOptionalBinding('linalgNorm', exports.linalgNormBinding);
exports.linalgSvd = requireOptionalBinding('linalgSvd', exports.linalgSvdBinding);
exports.linalgQr = requireOptionalBinding('linalgQr', exports.linalgQrBinding);
exports.linalgCholesky = requireOptionalBinding('linalgCholesky', exports.linalgCholeskyBinding);
exports.linalgLstsq = requireOptionalBinding('linalgLstsq', exports.linalgLstsqBinding);
exports.linalgMatrixRank = requireOptionalBinding('linalgMatrixRank', exports.linalgMatrixRankBinding);
exports.linalgPinv = requireOptionalBinding('linalgPinv', exports.linalgPinvBinding);
exports.linalgEigvalsComplex = requireOptionalBinding('linalgEigvalsComplex', exports.linalgEigvalsComplexBinding);
exports.where_ = requireOptionalBinding('where', exports.whereBinding);
exports.clipArray = requireOptionalBinding('clipArray', exports.clipArrayBinding);
const supportedKernelBindings = _wrappedBinding;
/** Tier-1 kernels with an explicit backend-independent binding contract. */
exports.power = supportedKernelBindings.power;
exports.equal = supportedKernelBindings.equal;
exports.notEqual = supportedKernelBindings.notEqual;
exports.less = supportedKernelBindings.less;
exports.lessEqual = supportedKernelBindings.lessEqual;
exports.greater = supportedKernelBindings.greater;
exports.greaterEqual = supportedKernelBindings.greaterEqual;
exports.dot = supportedKernelBindings.dot;
exports.matmul = supportedKernelBindings.matmul;
const trackIfArenaActive = (value) => {
    if (arena_js_1.activeArenaDepth === 0)
        return value;
    return trackArenaResultIn(value, (0, arena_js_1.currentArena)());
};
/** @internal Invoke a captured binary kernel after the stable facade validates its operands. */
const invokeStableBinaryKernel = (name, left, right) => {
    const trustedLeft = requireTrustedBackendReceiver(left);
    const trustedRight = requireTrustedBackendReceiver(right);
    const result = trustNdArrayResults(intrinsicApply(_rawStableBinaryKernels[name], binding, [trustedLeft, trustedRight]));
    return trackIfArenaActive(result);
};
exports.invokeStableBinaryKernel = invokeStableBinaryKernel;
/** @internal Invoke a captured scalar binary kernel after the stable facade validates its operands. */
const invokeStableScalarBinaryKernel = (name, scalar, array, scalarOnLeft) => {
    const trustedArray = requireTrustedBackendReceiver(array);
    const kernel = scalarOnLeft
        ? _rawStableScalarLeftKernels[name]
        : _rawStableScalarRightKernels[name];
    if (typeof kernel !== 'function') {
        throw new Error(`The active ndarx backend does not provide the ${name} scalar kernel`);
    }
    const result = trustNdArrayResults(intrinsicApply(kernel, binding, scalarOnLeft ? [scalar, trustedArray] : [trustedArray, scalar]));
    return trackIfArenaActive(result);
};
exports.invokeStableScalarBinaryKernel = invokeStableScalarBinaryKernel;
// JS fast-path *Into functions: avoid triple NdArrayLite→native promotion
function _sameLiteShape(left, right) {
    return left.shape.length === right.shape.length
        && left.shape.every((dimension, index) => dimension === right.shape[index]);
}
function _tryBinaryIntoLite(a, b, out, fn) {
    if (!(0, ndarray_lite_js_1.isNdArrayLite)(a) || !(0, ndarray_lite_js_1.isNdArrayLite)(b) || !(0, ndarray_lite_js_1.isNdArrayLite)(out))
        return false;
    const al = a, bl = b, ol = out;
    if (!al.isCContiguous || !bl.isCContiguous || !ol.isCContiguous)
        return false;
    if (!_sameLiteShape(al, bl) || !_sameLiteShape(al, ol))
        return false;
    // A direct loop is only safe when output storage cannot overlap either input.
    // Aliased or overlapping views must go through the core snapshot-safe path.
    if ((0, ndarray_lite_js_1.liteStorageOverlaps)(al, ol) || (0, ndarray_lite_js_1.liteStorageOverlaps)(bl, ol))
        return false;
    const ad = al.data, bd = bl.data, od = ol.data;
    const aOff = al.offset, bOff = bl.offset, oOff = ol.offset;
    const n = al.size;
    for (let i = 0; i < n; i++)
        od[oOff + i] = fn(ad[aOff + i], bd[bOff + i]);
    return true;
}
function _runBinaryIntoFallback(a, b, out, op) {
    // Compute before writing so aliased inputs/out and broadcasted views retain
    // NumPy-style snapshot semantics on backends without native *Into kernels.
    const computed = op(promoteBindingArg(a), promoteBindingArg(b));
    if (!(0, ndarray_lite_js_1.isNdArrayLite)(out) && !isNdArrayInstance(out)) {
        throw new TypeError('out must be an NdArray');
    }
    out.setSliceArray('...', computed);
}
const addInto = (a, b, out) => {
    if (_tryBinaryIntoLite(a, b, out, (x, y) => x + y))
        return;
    if ((0, ndarray_lite_js_1.isNdArrayLite)(out)) {
        _runBinaryIntoFallback(a, b, out, exports.addBinding);
        return;
    }
    if (typeof _rawAddInto === 'function') {
        _rawAddInto(promoteBindingArg(a), promoteBindingArg(b), promoteBindingArg(out));
        return;
    }
    _runBinaryIntoFallback(a, b, out, exports.addBinding);
};
exports.addInto = addInto;
const subtractInto = (a, b, out) => {
    if (_tryBinaryIntoLite(a, b, out, (x, y) => x - y))
        return;
    if ((0, ndarray_lite_js_1.isNdArrayLite)(out)) {
        _runBinaryIntoFallback(a, b, out, exports.subtractBinding);
        return;
    }
    if (typeof _rawSubtractInto === 'function') {
        _rawSubtractInto(promoteBindingArg(a), promoteBindingArg(b), promoteBindingArg(out));
        return;
    }
    _runBinaryIntoFallback(a, b, out, exports.subtractBinding);
};
exports.subtractInto = subtractInto;
const multiplyInto = (a, b, out) => {
    if (_tryBinaryIntoLite(a, b, out, (x, y) => x * y))
        return;
    if ((0, ndarray_lite_js_1.isNdArrayLite)(out)) {
        _runBinaryIntoFallback(a, b, out, exports.multiplyBinding);
        return;
    }
    if (typeof _rawMultiplyInto === 'function') {
        _rawMultiplyInto(promoteBindingArg(a), promoteBindingArg(b), promoteBindingArg(out));
        return;
    }
    _runBinaryIntoFallback(a, b, out, exports.multiplyBinding);
};
exports.multiplyInto = multiplyInto;
const divideInto = (a, b, out) => {
    if (_tryBinaryIntoLite(a, b, out, (x, y) => x / y))
        return;
    if ((0, ndarray_lite_js_1.isNdArrayLite)(out)) {
        _runBinaryIntoFallback(a, b, out, exports.divideBinding);
        return;
    }
    if (typeof _rawDivideInto === 'function') {
        _rawDivideInto(promoteBindingArg(a), promoteBindingArg(b), promoteBindingArg(out));
        return;
    }
    _runBinaryIntoFallback(a, b, out, exports.divideBinding);
};
exports.divideInto = divideInto;
const arange = (start, stop, step, dtype) => (0, exports.arangeBinding)(start, stop ?? null, step ?? null, dtype ?? null);
exports.arange = arange;
const zeros = (shape, dtype) => (0, exports.zerosBinding)((0, allocation_guards_js_1.validateShapeVector)(shape, 'zeros shape'), dtype ?? null);
exports.zeros = zeros;
const ones = (shape, dtype) => (0, exports.onesBinding)((0, allocation_guards_js_1.validateShapeVector)(shape, 'ones shape'), dtype ?? null);
exports.ones = ones;
const full = (shape, fillValue, dtype) => (0, exports.fullBinding)((0, allocation_guards_js_1.validateShapeVector)(shape, 'full shape'), fillValue, dtype ?? null);
exports.full = full;
const add = (a, b) => trackIfArenaActive((0, exports.addBinding)(promoteBindingArg(a), promoteBindingArg(b)));
exports.add = add;
const subtract = (a, b) => trackIfArenaActive((0, exports.subtractBinding)(promoteBindingArg(a), promoteBindingArg(b)));
exports.subtract = subtract;
const multiply = (a, b) => trackIfArenaActive((0, exports.multiplyBinding)(promoteBindingArg(a), promoteBindingArg(b)));
exports.multiply = multiply;
const divide = (a, b) => trackIfArenaActive((0, exports.divideBinding)(promoteBindingArg(a), promoteBindingArg(b)));
exports.divide = divide;
const sumAllScalar = (a) => typeof exports.sumAllScalarBinding === 'function' ? (0, exports.sumAllScalarBinding)(promoteBindingArg(a)) : a.sumAll();
exports.sumAllScalar = sumAllScalar;
const meanAllScalar = (a) => typeof exports.meanAllScalarBinding === 'function' ? (0, exports.meanAllScalarBinding)(promoteBindingArg(a)) : a.meanAll();
exports.meanAllScalar = meanAllScalar;
const minAllScalar = (a) => typeof exports.minAllScalarBinding === 'function' ? (0, exports.minAllScalarBinding)(promoteBindingArg(a)) : a.minAll();
exports.minAllScalar = minAllScalar;
const maxAllScalar = (a) => typeof exports.maxAllScalarBinding === 'function' ? (0, exports.maxAllScalarBinding)(promoteBindingArg(a)) : a.maxAll();
exports.maxAllScalar = maxAllScalar;
// Internal raw exports for hot paths that handle arena tracking separately.
// These bypass the auto-promotion wrapper — callers must promote NdArrayLite themselves.
exports.__rawAdd = _rawAddBinding;
exports.__rawSubtract = _rawSubtractBinding;
exports.__rawMultiply = _rawMultiplyBinding;
exports.__rawDivide = _rawDivideBinding;
exports.__rawZeros = _rawZerosBinding;
exports.__rawFromFloat64Array = _rawFromFloat64Array;
exports.__rawAddInto = _rawAddInto;
exports.__rawSubtractInto = _rawSubtractInto;
exports.__rawMultiplyInto = _rawMultiplyInto;
exports.__rawDivideInto = _rawDivideInto;
exports.__rawNegative = _rawNegative;
exports.__rawAbs = _rawAbs;
exports.__rawSqrt = _rawSqrt;
exports.__rawExp = _rawExp;
exports.__rawLog = _rawLog;
exports.__rawNegativeInto = _rawNegativeInto;
exports.__rawAbsInto = _rawAbsInto;
exports.__rawSqrtInto = _rawSqrtInto;
exports.__rawExpInto = _rawExpInto;
exports.__rawLogInto = _rawLogInto;
exports.__rawKernelFma = _rawKernelFma;
exports.__rawKernelFftInto = _rawKernelFftInto;
exports.__rawKernelFftRealInto = _rawKernelFftRealInto;
exports.__rawKernelRfftInto = _rawKernelRfftInto;
exports.__rawBinaryUfuncDispatch = _rawBinaryUfuncDispatch;
exports.__rawSumAllScalar = _rawSumAllScalar;
exports.__rawMeanAllScalar = _rawMeanAllScalar;
exports.__rawMinAllScalar = _rawMinAllScalar;
exports.__rawMaxAllScalar = _rawMaxAllScalar;
const exp = (a) => {
    if (typeof exports.expBinding !== 'function') {
        return unaryFallbackCompute(a, 'exp');
    }
    try {
        return (0, exports.expBinding)(promoteBindingArg(a));
    }
    catch (error) {
        if (isWasmUnreachableTrap(error)) {
            return unaryFallbackCompute(a, 'exp');
        }
        throw error;
    }
};
exports.exp = exp;
const log = (a) => {
    if (typeof exports.logBinding !== 'function') {
        return unaryFallbackCompute(a, 'log');
    }
    try {
        return (0, exports.logBinding)(promoteBindingArg(a));
    }
    catch (error) {
        if (isWasmUnreachableTrap(error)) {
            return unaryFallbackCompute(a, 'log');
        }
        throw error;
    }
};
exports.log = log;
/** Alias for clipArray to match NumPy's np.clip naming. */
exports.clip = exports.clipArray;
//# sourceMappingURL=loader.js.map