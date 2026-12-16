"use strict";
/**
 * Ufunc (universal function) wrappers.
 *
 * Wraps native binary ufuncs and exposes NumPy-like `out=` behavior
 * via an options object.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.divide = exports.multiply = exports.subtract = exports.add = void 0;
exports.fma = fma;
exports.negative = negative;
exports.abs = abs;
exports.sqrt = sqrt;
exports.exp = exp;
exports.log = log;
const arena_js_1 = require("./arena.js");
const ndarray_lite_js_1 = require("./ndarray-lite.js");
const dispatch_policy_js_1 = require("./dispatch-policy.js");
const pool_cache_js_1 = require("./pool-cache.js");
const loader_js_1 = require("./loader.js");
// Op codes matching BinaryOp enum in src/lib.rs binaryUfunc exports.
const BINARY_OP_ADD = 0;
const BINARY_OP_SUBTRACT = 1;
const BINARY_OP_MULTIPLY = 2;
const BINARY_OP_DIVIDE = 3;
const pooledOutputs = new pool_cache_js_1.BoundedPoolCache(32);
// Generic native-array JS loop fallback is only worthwhile for very small arrays.
const GENERIC_BINARY_JS_MAX_ELEMENTS = 4_096;
let rootIndexOps = null;
function trackArenaResult(result) {
    if (arena_js_1.activeArenaDepth !== 0) {
        const arena = (0, arena_js_1.currentArena)();
        if (arena)
            arena.track(result);
    }
    return result;
}
function getContiguousF64View(a) {
    if (a.dtype !== 'float64' || typeof a.toF64View !== 'function') {
        return null;
    }
    const view = a.toF64View();
    if (!(view instanceof Float64Array) || view.length !== a.size) {
        return null;
    }
    return view;
}
const backendFromFloat64Array = loader_js_1.__rawFromFloat64Array;
function backendArrayFromF64(view, shape) {
    return backendFromFloat64Array(view, Array.from(shape));
}
function sameShape(a, b) {
    if (a.length !== b.length)
        return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i])
            return false;
    }
    return true;
}
function canUseFusedFmaNoOpts(a, b, c) {
    return a.dtype === 'float64'
        && b.dtype === 'float64'
        && c.dtype === 'float64'
        && sameShape(a.shape, b.shape)
        && sameShape(a.shape, c.shape);
}
function broadcast3Shapes(aShape, bShape, cShape) {
    const maxNdim = Math.max(aShape.length, bShape.length, cShape.length);
    const out = new Array(maxNdim);
    for (let i = 0; i < maxNdim; i++) {
        const ai = aShape[aShape.length - 1 - i] ?? 1;
        const bi = bShape[bShape.length - 1 - i] ?? 1;
        const ci = cShape[cShape.length - 1 - i] ?? 1;
        const dim = Math.max(ai, bi, ci);
        if ((ai !== 1 && ai !== dim) || (bi !== 1 && bi !== dim) || (ci !== 1 && ci !== dim)) {
            return null;
        }
        out[maxNdim - 1 - i] = dim;
    }
    return out;
}
function fmaPooledKeyFromComputed(out) {
    const dtype = out.dtype;
    const shape = toShapeArray(out.shape);
    if (!shape || typeof dtype !== 'string')
        return null;
    return `fma|${dtype}|${shape.join('x')}`;
}
function outMayShareMemory(out, input) {
    const probe = out.mayShareMemory;
    if (typeof probe !== 'function')
        return true;
    try {
        return Boolean(probe.call(out, input));
    }
    catch {
        return true;
    }
}
function fmaMayOverlapInputs(out, a, b, c) {
    return outMayShareMemory(out, a) || outMayShareMemory(out, b) || outMayShareMemory(out, c);
}
function ensureNativeArray(a) {
    const promoted = (0, ndarray_lite_js_1.promote)(a);
    if (promoted !== a)
        return promoted;
    const maybeToNative = a.toNative;
    if (typeof maybeToNative === 'function') {
        try {
            return maybeToNative.call(a);
        }
        catch {
            // Let the eventual backend call report an incompatible receiver.
        }
    }
    return a;
}
function isClassMismatchError(error) {
    if (!(error instanceof Error))
        return false;
    const msg = error.message ?? '';
    return /expected instance of NdArray/i.test(msg)
        || /Failed to recover `NdArray` type from napi value/i.test(msg);
}
function getRootIndexOps() {
    if (rootIndexOps)
        return rootIndexOps;
    try {
        // Reuse package-root module instance for cross-loader compatibility.
        // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
        rootIndexOps = require('../index.js');
        return rootIndexOps;
    }
    catch {
        return null;
    }
}
function makeContiguousStrides(shape) {
    const ndim = shape.length;
    const strides = new Array(ndim);
    let acc = 1;
    for (let i = ndim - 1; i >= 0; i--) {
        strides[i] = acc;
        acc *= shape[i];
    }
    return strides;
}
function scalarWriteOut(out, values) {
    if (out.size !== values.length) {
        throw new Error(`assignment size mismatch: out has ${out.size}, got ${values.length}`);
    }
    const setItemScalar = out.setItemScalar;
    if (typeof setItemScalar !== 'function') {
        throw new Error('opts.out must expose setItemScalar for fallback assignment');
    }
    const shape = Array.from(out.shape);
    if (shape.length === 0) {
        setItemScalar.call(out, [], values[0] ?? NaN);
        return;
    }
    const strides = makeContiguousStrides(shape);
    const idx = new Array(shape.length);
    for (let flat = 0; flat < values.length; flat++) {
        let rem = flat;
        for (let d = 0; d < shape.length; d++) {
            const s = strides[d];
            idx[d] = Math.floor(rem / s);
            rem -= idx[d] * s;
        }
        setItemScalar.call(out, idx, values[flat]);
    }
}
// Brand-check fast path for binary ops on two NdArrayLite (avoids getContiguousF64View overhead)
function tryFastBinaryLite(a, b, fn) {
    if (!(0, ndarray_lite_js_1.isNdArrayLite)(a) || !(0, ndarray_lite_js_1.isNdArrayLite)(b))
        return null;
    const al = a, bl = b;
    if (!sameShape(al.shape, bl.shape) || !al.isCContiguous || !bl.isCContiguous)
        return null;
    const n = al.size;
    const ad = al.toF64View();
    const bd = bl.toF64View();
    if (!ad || !bd)
        return null;
    const out = new Float64Array(n);
    fn(ad, bd, out, n);
    return backendArrayFromF64(out, al.shape);
}
function tryJSBinaryLoopGeneric(a, b, fn) {
    if (!sameShape(a.shape, b.shape))
        return null;
    const av = getContiguousF64View(a);
    const bv = getContiguousF64View(b);
    if (!av || !bv || av.length !== bv.length)
        return null;
    const n = av.length;
    const out = new Float64Array(n);
    fn(av, bv, out, n);
    return backendArrayFromF64(out, a.shape);
}
function tryJSBinaryFallback(a, b, jsFastFn) {
    const fast = tryFastBinaryLite(a, b, (ad, bd, out, n) => {
        for (let i = 0; i < n; i++)
            out[i] = jsFastFn(ad[i], bd[i]);
    });
    if (fast)
        return fast;
    const generic = tryJSBinaryLoopGeneric(a, b, (ad, bd, out, n) => {
        for (let i = 0; i < n; i++)
            out[i] = jsFastFn(ad[i], bd[i]);
    });
    return generic;
}
function toShapeArray(shape) {
    if (Array.isArray(shape))
        return shape.map((x) => Number(x));
    if (shape && typeof shape === 'object') {
        const len = Number(shape.length);
        if (Number.isInteger(len) && len >= 0) {
            const out = new Array(len);
            for (let i = 0; i < len; i++) {
                const v = Number(shape[i]);
                if (!Number.isFinite(v))
                    return null;
                out[i] = v;
            }
            return out;
        }
    }
    return null;
}
function pooledKey(op, a, b) {
    const dtypeA = a.dtype;
    const dtypeB = b.dtype;
    const shapeA = toShapeArray(a.shape);
    const shapeB = toShapeArray(b.shape);
    if (!shapeA || !shapeB || shapeA.length !== shapeB.length) {
        return null;
    }
    for (let i = 0; i < shapeA.length; i++) {
        if (shapeA[i] !== shapeB[i])
            return null;
    }
    if (typeof dtypeA !== 'string' || dtypeA !== dtypeB) {
        return null;
    }
    if (op === 'divide' && (dtypeA.includes('int') || dtypeA === 'bool')) {
        return null;
    }
    return `${op}|${dtypeA}|${shapeA.join('x')}`;
}
function unaryPooledKey(op, a) {
    const inputDType = a.dtype;
    const shape = toShapeArray(a.shape);
    if (!shape || typeof inputDType !== 'string') {
        return null;
    }
    const outDType = unaryPooledOutputDType(op, inputDType);
    if (!outDType)
        return null;
    return `u:${op}|in:${inputDType}|out:${outDType}|${shape.join('x')}`;
}
function unaryPooledOutputDType(op, inputDType) {
    switch (op) {
        case 'negative':
            return inputDType === 'bool' ? 'int8' : inputDType;
        case 'abs':
            return inputDType;
        case 'sqrt':
        case 'exp':
        case 'log':
            if (inputDType.startsWith('float') || inputDType.startsWith('complex')) {
                return inputDType;
            }
            return 'float64';
        default:
            return null;
    }
}
function getOrCreatePooledOut(op, a, b) {
    const key = pooledKey(op, a, b);
    if (!key)
        return null;
    const cached = pooledOutputs.get(key);
    if (cached)
        return cached;
    const shape = a.shape;
    const dtype = a.dtype;
    const out = (0, loader_js_1.__rawZeros)(shape, dtype);
    pooledOutputs.set(key, out);
    return out;
}
function getOrCreateUnaryPooledOut(op, a) {
    const key = unaryPooledKey(op, a);
    if (!key)
        return null;
    const cached = pooledOutputs.get(key);
    if (cached)
        return cached;
    const inputDType = a.dtype;
    if (typeof inputDType !== 'string')
        return null;
    const outDType = unaryPooledOutputDType(op, inputDType);
    if (!outDType)
        return null;
    const shape = a.shape;
    const out = (0, loader_js_1.__rawZeros)(shape, outDType);
    pooledOutputs.set(key, out);
    return out;
}
/** Try to compute a binary op into an NdArrayLite `out` using a JS loop. Returns true on success. */
function tryBinaryIntoLite(a, b, out, fn) {
    if (!(0, ndarray_lite_js_1.isNdArrayLite)(out))
        return false;
    if (!sameShape(a.shape, b.shape) || !sameShape(a.shape, out.shape))
        return false;
    const av = getContiguousF64View(a);
    const bv = getContiguousF64View(b);
    const lite = out;
    if (!av || !bv || av.length !== bv.length || !lite.isCContiguous || lite.size !== av.length)
        return false;
    if (((0, ndarray_lite_js_1.isNdArrayLite)(a) && (0, ndarray_lite_js_1.liteStorageOverlaps)(a, lite))
        || ((0, ndarray_lite_js_1.isNdArrayLite)(b) && (0, ndarray_lite_js_1.liteStorageOverlaps)(b, lite)))
        return false;
    const dst = lite.data;
    const off = lite.offset;
    for (let i = 0; i < av.length; i++)
        dst[off + i] = fn(av[i], bv[i]);
    return true;
}
function assignComputedIntoOut(out, computed) {
    const setter = out.setSliceArray;
    if (typeof setter !== 'function') {
        throw new Error('opts.out must be an NdArray-compatible object');
    }
    // Use full-slice assignment so this works even when a tier lacks native *Into exports.
    try {
        setter.call(out, '...', computed);
    }
    catch (error) {
        if (!isClassMismatchError(error))
            throw error;
        scalarWriteOut(out, Array.from(computed.toF64Array()));
    }
}
function makeBinaryUfunc(opName, opCode, op, opFallback, opInto, jsFastFn, jsFastThreshold = dispatch_policy_js_1.LITE_BINARY_UFUNC_MAX_ELEMENTS) {
    return function binaryUfunc(a, b, opts) {
        if (opts?.pooled && !opts.out) {
            const pooled = getOrCreatePooledOut(opName, a, b);
            if (pooled) {
                const na = ensureNativeArray(a);
                const nb = ensureNativeArray(b);
                if (typeof opInto === 'function')
                    opInto(na, nb, pooled);
                else {
                    try {
                        assignComputedIntoOut(pooled, op(na, nb));
                    }
                    catch {
                        const jsRecovered = tryJSBinaryFallback(a, b, jsFastFn);
                        if (jsRecovered)
                            assignComputedIntoOut(pooled, ensureNativeArray(jsRecovered));
                        else
                            assignComputedIntoOut(pooled, opFallback(na, nb));
                    }
                }
                return trackArenaResult(pooled);
            }
        }
        if (!opts?.out) {
            // JS fast path: NdArrayLite brand check - data is in JS heap, avoids FFI.
            if (jsFastThreshold > 0 && a.size <= jsFastThreshold) {
                const fast = tryFastBinaryLite(a, b, (ad, bd, out, n) => {
                    for (let i = 0; i < n; i++)
                        out[i] = jsFastFn(ad[i], bd[i]);
                });
                if (fast)
                    return trackArenaResult(fast);
                if (a.size <= GENERIC_BINARY_JS_MAX_ELEMENTS) {
                    const generic = tryJSBinaryLoopGeneric(a, b, (ad, bd, out, n) => {
                        for (let i = 0; i < n; i++)
                            out[i] = jsFastFn(ad[i], bd[i]);
                    });
                    if (generic)
                        return trackArenaResult(generic);
                }
            }
            // Native path: Rust parallel for medium/large arrays.
            const na = ensureNativeArray(a);
            const nb = ensureNativeArray(b);
            // Use unified dispatch when available (avoids per-op napi function lookup overhead).
            if (loader_js_1.__rawBinaryUfuncDispatch) {
                try {
                    return trackArenaResult((0, loader_js_1.__rawBinaryUfuncDispatch)(opCode, na, nb));
                }
                catch (error) {
                    if (isClassMismatchError(error)) {
                        const root = getRootIndexOps();
                        const fn = root?.[opName];
                        if (typeof fn === 'function')
                            return trackArenaResult(fn(a, b));
                    }
                    const jsRecovered = tryJSBinaryFallback(a, b, jsFastFn);
                    if (jsRecovered)
                        return trackArenaResult(jsRecovered);
                    return trackArenaResult(opFallback(na, nb));
                }
            }
            try {
                return trackArenaResult(op(na, nb));
            }
            catch (error) {
                if (isClassMismatchError(error)) {
                    const root = getRootIndexOps();
                    const fn = root?.[opName];
                    if (typeof fn === 'function')
                        return trackArenaResult(fn(a, b));
                }
                const jsRecovered = tryJSBinaryFallback(a, b, jsFastFn);
                if (jsRecovered)
                    return trackArenaResult(jsRecovered);
                return trackArenaResult(opFallback(na, nb));
            }
        }
        if (tryBinaryIntoLite(a, b, opts.out, jsFastFn))
            return opts.out;
        if ((0, ndarray_lite_js_1.isNdArrayLite)(opts.out)) {
            // `toNative()` is an ownership boundary: it returns a detached native
            // copy, so an into-kernel cannot provide write-through semantics for a
            // Lite output. Compute first (which also preserves input/output alias
            // safety), then let the Lite setter copy the result back explicitly.
            assignComputedIntoOut(opts.out, binaryUfunc(a, b));
            return opts.out;
        }
        const nOut = ensureNativeArray(opts.out);
        if (typeof opInto === 'function') {
            opInto(ensureNativeArray(a), ensureNativeArray(b), nOut);
        }
        else {
            try {
                assignComputedIntoOut(nOut, op(ensureNativeArray(a), ensureNativeArray(b)));
            }
            catch (error) {
                if (isClassMismatchError(error)) {
                    const root = getRootIndexOps();
                    const fn = root?.[opName];
                    if (typeof fn === 'function') {
                        assignComputedIntoOut(nOut, fn(a, b));
                        return opts.out;
                    }
                }
                const jsRecovered = tryJSBinaryFallback(a, b, jsFastFn);
                if (jsRecovered)
                    assignComputedIntoOut(nOut, ensureNativeArray(jsRecovered));
                else
                    assignComputedIntoOut(nOut, opFallback(ensureNativeArray(a), ensureNativeArray(b)));
            }
        }
        return opts.out;
    };
}
/** Elementwise addition. Supports `opts.out` for in-place output. */
exports.add = makeBinaryUfunc('add', BINARY_OP_ADD, loader_js_1.__rawAdd, loader_js_1.add, loader_js_1.__rawAddInto, (x, y) => x + y);
/** Elementwise subtraction. Supports `opts.out` for in-place output. */
exports.subtract = makeBinaryUfunc('subtract', BINARY_OP_SUBTRACT, loader_js_1.__rawSubtract, loader_js_1.subtract, loader_js_1.__rawSubtractInto, (x, y) => x - y);
/** Elementwise multiplication. Supports `opts.out` for in-place output. */
exports.multiply = makeBinaryUfunc('multiply', BINARY_OP_MULTIPLY, loader_js_1.__rawMultiply, loader_js_1.multiply, loader_js_1.__rawMultiplyInto, (x, y) => x * y, 
// 1K-lite multiply regressed heavily; native path is consistently faster.
0);
/** Elementwise division. Supports `opts.out` for in-place output. */
exports.divide = makeBinaryUfunc('divide', BINARY_OP_DIVIDE, loader_js_1.__rawDivide, loader_js_1.divide, loader_js_1.__rawDivideInto, (x, y) => x / y);
/** Fused multiply-add: `a * b + c` computed in one native pass when eligible. */
function fma(a, b, c, opts) {
    if (opts?.pooled && !opts.out) {
        const probe = (0, exports.add)((0, exports.multiply)(a, b), c);
        const key = fmaPooledKeyFromComputed(probe);
        if (!key)
            return trackArenaResult(probe);
        const cached = pooledOutputs.get(key);
        if (!cached) {
            pooledOutputs.set(key, probe);
            return trackArenaResult(probe);
        }
        // Keep pooled identity stable while preserving dtype/broadcast semantics.
        try {
            assignComputedIntoOut(cached, (0, exports.add)((0, exports.multiply)(a, b), c));
        }
        catch (error) {
            if (!isClassMismatchError(error))
                throw error;
            const root = getRootIndexOps();
            const mul = root?.multiply;
            const addFn = root?.add;
            if (typeof mul === 'function' && typeof addFn === 'function') {
                assignComputedIntoOut(cached, addFn(mul(a, b), c));
            }
            else {
                throw error;
            }
        }
        return trackArenaResult(cached);
    }
    if (opts?.out) {
        const outShape = broadcast3Shapes(a.shape, b.shape, c.shape);
        if (!outShape) {
            throw new Error(`operands could not be broadcast together with shapes [${a.shape}] [${b.shape}] [${c.shape}]`);
        }
        if (!sameShape(opts.out.shape, outShape)) {
            throw new Error(`fma out shape mismatch: expected [${outShape}], got [${opts.out.shape}]`);
        }
        if (fmaMayOverlapInputs(opts.out, a, b, c)) {
            try {
                assignComputedIntoOut(opts.out, (0, exports.add)((0, exports.multiply)(a, b), c));
            }
            catch (error) {
                if (!isClassMismatchError(error))
                    throw error;
                const root = getRootIndexOps();
                const mul = root?.multiply;
                const addFn = root?.add;
                if (typeof mul === 'function' && typeof addFn === 'function') {
                    assignComputedIntoOut(opts.out, addFn(mul(a, b), c));
                }
                else {
                    throw error;
                }
            }
            return opts.out;
        }
        try {
            const tmp = (0, exports.multiply)(a, b);
            (0, exports.add)(tmp, c, { out: opts.out });
        }
        catch (error) {
            if (!isClassMismatchError(error))
                throw error;
            const root = getRootIndexOps();
            const mul = root?.multiply;
            const addFn = root?.add;
            if (typeof mul === 'function' && typeof addFn === 'function') {
                assignComputedIntoOut(opts.out, addFn(mul(a, b), c));
            }
            else {
                throw error;
            }
        }
        return opts.out;
    }
    // JS fast path: all three inputs are NdArrayLite, contiguous, same size
    if (a.size <= dispatch_policy_js_1.LITE_UNARY_CHEAP_MAX_ELEMENTS
        && (0, ndarray_lite_js_1.isNdArrayLite)(a)
        && (0, ndarray_lite_js_1.isNdArrayLite)(b)
        && (0, ndarray_lite_js_1.isNdArrayLite)(c)) {
        const al = a, bl = b, cl = c;
        if (al.isCContiguous && bl.isCContiguous && cl.isCContiguous
            && sameShape(al.shape, bl.shape) && sameShape(al.shape, cl.shape)) {
            const av = al.toF64View();
            const bv = bl.toF64View();
            const cv = cl.toF64View();
            if (av && bv && cv) {
                const n = al.size;
                const out = new Float64Array(n);
                for (let i = 0; i < n; i++)
                    out[i] = av[i] * bv[i] + cv[i];
                return trackArenaResult(backendArrayFromF64(out, al.shape));
            }
        }
    }
    // Native fused path is only semantics-safe for equal-shape float64 no-opts inputs.
    if (typeof loader_js_1.__rawKernelFma === 'function' && canUseFusedFmaNoOpts(a, b, c)) {
        try {
            return trackArenaResult((0, loader_js_1.__rawKernelFma)(ensureNativeArray(a), ensureNativeArray(b), ensureNativeArray(c)));
        }
        catch (error) {
            if (!isClassMismatchError(error))
                throw error;
        }
    }
    // Fallback keeps NumPy-style broadcast + dtype behavior parity.
    try {
        return (0, exports.add)((0, exports.multiply)(a, b), c);
    }
    catch (error) {
        if (!isClassMismatchError(error))
            throw error;
        const root = getRootIndexOps();
        const mul = root?.multiply;
        const addFn = root?.add;
        if (typeof mul === 'function' && typeof addFn === 'function') {
            return addFn(mul(a, b), c);
        }
        throw error;
    }
}
function unaryWithOptions(opName, op, opInto, a, opts, jsFastFn, jsFastThreshold = dispatch_policy_js_1.LITE_UNARY_CHEAP_MAX_ELEMENTS) {
    if (opts?.pooled && !opts.out) {
        const pooled = getOrCreateUnaryPooledOut(opName, a);
        if (pooled) {
            const na = ensureNativeArray(a);
            try {
                if (typeof opInto === 'function')
                    opInto(na, pooled);
                else
                    assignComputedIntoOut(pooled, op(na));
            }
            catch (error) {
                if (!isClassMismatchError(error))
                    throw error;
                const root = getRootIndexOps();
                const fn = root?.[opName];
                if (typeof fn !== 'function')
                    throw error;
                assignComputedIntoOut(pooled, fn(a));
            }
            return trackArenaResult(pooled);
        }
    }
    if (!opts?.out) {
        // JS fast path: only for NdArrayLite inputs where data is already in JS heap.
        // Native arrays should always go to Rust (parallel processing for medium/large).
        if (jsFastFn && a.size <= jsFastThreshold && (0, ndarray_lite_js_1.isNdArrayLite)(a)) {
            const al = a;
            if (al.isCContiguous) {
                const av = al.toF64View();
                if (av) {
                    const out = new Float64Array(av.length);
                    for (let i = 0; i < av.length; i++)
                        out[i] = jsFastFn(av[i]);
                    return trackArenaResult(backendArrayFromF64(out, a.shape));
                }
            }
        }
        try {
            return trackArenaResult(op(ensureNativeArray(a)));
        }
        catch (error) {
            if (!isClassMismatchError(error))
                throw error;
            const root = getRootIndexOps();
            const fn = root?.[opName];
            if (typeof fn === 'function')
                return trackArenaResult(fn(a));
            throw error;
        }
    }
    // Fast path: opts.out is NdArrayLite with contiguous float64 data — use JS loop.
    // Only when input is also NdArrayLite (avoids stealing native data to JS heap).
    if (jsFastFn && (0, ndarray_lite_js_1.isNdArrayLite)(opts.out) && (0, ndarray_lite_js_1.isNdArrayLite)(a)) {
        const al = a;
        const lite = opts.out;
        if (al.isCContiguous && lite.isCContiguous && lite.size === al.size
            && !(0, ndarray_lite_js_1.liteStorageOverlaps)(al, lite)) {
            const av = al.toF64View();
            if (av) {
                const dst = lite.data;
                const off = lite.offset;
                for (let i = 0; i < av.length; i++)
                    dst[off + i] = jsFastFn(av[i]);
                return opts.out;
            }
        }
    }
    if ((0, ndarray_lite_js_1.isNdArrayLite)(opts.out)) {
        // Native conversion produces a detached copy. Preserve `out` semantics by
        // computing independently and copying the completed values back to Lite.
        assignComputedIntoOut(opts.out, unaryWithOptions(opName, op, opInto, a, undefined, jsFastFn, jsFastThreshold));
        return opts.out;
    }
    const nOut = opts.out;
    try {
        if (typeof opInto === 'function') {
            opInto(ensureNativeArray(a), ensureNativeArray(nOut));
        }
        else {
            assignComputedIntoOut(nOut, op(ensureNativeArray(a)));
        }
    }
    catch (error) {
        if (!isClassMismatchError(error))
            throw error;
        const root = getRootIndexOps();
        const fn = root?.[opName];
        if (typeof fn !== 'function')
            throw error;
        assignComputedIntoOut(nOut, fn(a));
    }
    return opts.out;
}
/** Elementwise negation. Supports `opts.out` for in-place output. */
function negative(a, opts) {
    return unaryWithOptions('negative', loader_js_1.__rawNegative, loader_js_1.__rawNegativeInto, a, opts, (x) => -x);
}
/** Elementwise absolute value. Supports `opts.out` for in-place output. */
function abs(a, opts) {
    return unaryWithOptions('abs', loader_js_1.__rawAbs, loader_js_1.__rawAbsInto, a, opts, (x) => Math.abs(x));
}
/** Elementwise square root. Supports `opts.out` for in-place output. */
function sqrt(a, opts) {
    return unaryWithOptions('sqrt', loader_js_1.__rawSqrt, loader_js_1.__rawSqrtInto, a, opts, (x) => Math.sqrt(x), dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS);
}
/** Elementwise exponential. Supports `opts.out` for in-place output. */
function exp(a, opts) {
    return unaryWithOptions('exp', (loader_js_1.tier === 'wasm' ? loader_js_1.exp : loader_js_1.__rawExp), loader_js_1.__rawExpInto, a, opts, (x) => Math.exp(x), dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS);
}
/** Elementwise natural logarithm. Supports `opts.out` for in-place output. */
function log(a, opts) {
    return unaryWithOptions('log', (loader_js_1.tier === 'wasm' ? loader_js_1.log : loader_js_1.__rawLog), loader_js_1.__rawLogInto, a, opts, (x) => Math.log(x), dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS);
}
//# sourceMappingURL=ufunc.js.map