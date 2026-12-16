"use strict";
/**
 * Experimental elementwise, logical, comparison, and bitwise operations.
 *
 * This module is a real domain owner. The p2-core file keeps only a
 * compatibility re-export so deep imports retain their historical identity.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.square = square;
exports.log2 = log2;
exports.log10 = log10;
exports.log1p = log1p;
exports.expm1 = expm1;
exports.positive = positive;
exports.reciprocal = reciprocal;
exports.exp2 = exp2;
exports.arcsinh = arcsinh;
exports.arccosh = arccosh;
exports.arctanh = arctanh;
exports.asinh = asinh;
exports.acosh = acosh;
exports.atanh = atanh;
exports.trunc = trunc;
exports.fix = fix;
exports.rint = rint;
exports.sinc = sinc;
exports.copysign = copysign;
exports.logaddexp = logaddexp;
exports.logaddexp2 = logaddexp2;
exports.frexp = frexp;
exports.ldexp = ldexp;
exports.nextafter = nextafter;
exports.spacing = spacing;
exports.gcd = gcd;
exports.lcm = lcm;
exports.floor_divide = floor_divide;
exports.float_power = float_power;
exports.modf = modf;
exports.divmod = divmod;
exports.sin = sin;
exports.cos = cos;
exports.tan = tan;
exports.arcsin = arcsin;
exports.arccos = arccos;
exports.arctan = arctan;
exports.arctan2 = arctan2;
exports.sinh = sinh;
exports.cosh = cosh;
exports.tanh = tanh;
exports.isfinite = isfinite;
exports.isnan = isnan;
exports.isinf = isinf;
exports.sign = sign;
exports.signbit = signbit;
exports.mod = mod;
exports.remainder = remainder;
exports.fmod = fmod;
exports.floor = floor;
exports.ceil = ceil;
exports.round = round;
exports.maximum = maximum;
exports.minimum = minimum;
exports.fmax = fmax;
exports.fmin = fmin;
exports.heaviside = heaviside;
exports.real = real;
exports.imag = imag;
exports.conj = conj;
exports.conjugate = conjugate;
exports.logicalAnd = logicalAnd;
exports.logicalOr = logicalOr;
exports.logicalXor = logicalXor;
exports.logicalNot = logicalNot;
exports.isclose = isclose;
exports.allclose = allclose;
exports.bitwiseAnd = bitwiseAnd;
exports.bitwiseOr = bitwiseOr;
exports.bitwiseXor = bitwiseXor;
exports.bitwiseInvert = bitwiseInvert;
exports.leftShift = leftShift;
exports.rightShift = rightShift;
const ndarray_lite_js_1 = require("./ndarray-lite.js");
const dispatch_policy_js_1 = require("./dispatch-policy.js");
const p2_internal_js_1 = require("./p2-internal.js");
const loader_js_1 = require("./loader.js");
const p2_ufunc_internal_js_1 = require("./p2-ufunc-internal.js");
function tryFastUnaryF64(a, threshold, fn) {
    // Only use JS fast path for NdArrayLite inputs (data already in JS heap).
    // Native arrays should always go to Rust kernels (SIMD, rayon parallel).
    if (!(0, ndarray_lite_js_1.isNdArrayLite)(a))
        return null;
    if (a.dtype !== 'float64')
        return null;
    if (a.size > threshold)
        return null;
    const lite = a;
    const view = lite.toF64View();
    if (!view)
        return null; // non-contiguous
    const out = new Float64Array(view.length);
    for (let i = 0; i < view.length; i++)
        out[i] = fn(view[i]);
    return (0, p2_internal_js_1.makeF64Array)(out, a.shape);
}
/** Try a native unary kernel; fall back to JS-side unaryMap if kernel is unavailable (wasm tier). */
function nativeUnary(kernel, a, jsFallback, dtype = 'float64') {
    if (kernel) {
        try {
            return kernel((0, p2_internal_js_1.toActiveBackend)(a));
        }
        catch { /* fall through to JS */ }
    }
    return (0, p2_ufunc_internal_js_1.unaryMap)(a, jsFallback, dtype);
}
function rintScalar(x) {
    if (!Number.isFinite(x) || Number.isInteger(x))
        return x;
    const f = Math.floor(x);
    const frac = x - f;
    let out;
    if (frac < 0.5)
        out = f;
    else if (frac > 0.5)
        out = f + 1;
    else
        out = f % 2 === 0 ? f : f + 1;
    if (out === 0 && x < 0)
        return -0;
    return out;
}
// JavaScript comparisons treat NaN as unordered and erase its sign. NumPy's
// sign-sensitive helpers still observe the IEEE-754 sign bit, so inspect it
// only for NaN inputs (the common finite path remains branch-only).
const ieee754BitsBuffer = new ArrayBuffer(8);
const ieee754BitsView = new DataView(ieee754BitsBuffer);
function hasNegativeSign(x) {
    if (Object.is(x, -0) || x < 0)
        return true;
    if (!Number.isNaN(x))
        return false;
    ieee754BitsView.setFloat64(0, x, false);
    return (ieee754BitsView.getUint8(0) & 0x80) !== 0;
}
function zeroTiePositiveUnlessBothNegative(x, y) {
    return hasNegativeSign(x) && hasNegativeSign(y) ? -0 : 0;
}
function zeroTieNegativeIfEitherNegative(x, y) {
    return hasNegativeSign(x) || hasNegativeSign(y) ? -0 : 0;
}
function frexpScalar(x) {
    if (x === 0 || !Number.isFinite(x))
        return [x, 0];
    const exponent = Math.floor(Math.log2(Math.abs(x))) + 1;
    return [x / Math.pow(2, exponent), exponent];
}
function nextafterScalar(x, y) {
    if (Number.isNaN(x) || Number.isNaN(y))
        return Number.NaN;
    if (x === y)
        return y;
    if (x === 0)
        return y > 0 ? Number.MIN_VALUE : -Number.MIN_VALUE;
    if (x === Number.POSITIVE_INFINITY)
        return y < x ? Number.MAX_VALUE : x;
    if (x === Number.NEGATIVE_INFINITY)
        return y > x ? -Number.MAX_VALUE : x;
    ieee754BitsView.setFloat64(0, x, false);
    let bits = ieee754BitsView.getBigUint64(0, false);
    if (x > 0) {
        bits += y > x ? 1n : -1n;
    }
    else {
        bits += y > x ? -1n : 1n;
    }
    ieee754BitsView.setBigUint64(0, bits, false);
    return ieee754BitsView.getFloat64(0, false);
}
function gcdScalar(a, b) {
    if (!Number.isFinite(a) || !Number.isFinite(b))
        return Number.NaN;
    let x = Math.abs(Math.trunc(a));
    let y = Math.abs(Math.trunc(b));
    while (y !== 0) {
        const t = x % y;
        x = y;
        y = t;
    }
    return x;
}
function modfScalar(x) {
    if (Number.isNaN(x))
        return [Number.NaN, Number.NaN];
    if (x === 0)
        return [x, x];
    if (!Number.isFinite(x))
        return [Object.is(x, -Infinity) ? -0 : 0, x];
    const intPart = x < 0 ? Math.ceil(x) : Math.floor(x);
    const frac = x - intPart;
    return [frac === 0 && x < 0 ? -0 : frac, intPart];
}
function isComplexArrayLike(value) {
    if (value === null || typeof value !== 'object')
        return false;
    const candidate = value;
    return (0, p2_internal_js_1.isNdArrayLike)(candidate.real) && (0, p2_internal_js_1.isNdArrayLike)(candidate.imag);
}
function square(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => x * x)
        ?? nativeUnary(loader_js_1.kernelSquare, a, (x) => x * x, a.dtype);
}
function log2(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.log2(x))
        ?? nativeUnary(loader_js_1.kernelLog2, a, (x) => Math.log2(x));
}
function log10(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.log10(x))
        ?? nativeUnary(loader_js_1.kernelLog10, a, (x) => Math.log10(x));
}
function log1p(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.log1p(x))
        ?? nativeUnary(loader_js_1.kernelLog1p, a, (x) => Math.log1p(x));
}
function expm1(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.expm1(x))
        ?? nativeUnary(loader_js_1.kernelExpm1, a, (x) => Math.expm1(x));
}
function positive(a) { return (0, p2_ufunc_internal_js_1.unaryMap)(a, (x) => x, a.dtype); }
function reciprocal(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => 1 / x)
        ?? nativeUnary(loader_js_1.kernelReciprocal, a, (x) => 1 / x);
}
function exp2(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.pow(2, x))
        ?? nativeUnary(loader_js_1.kernelExp2, a, (x) => Math.pow(2, x));
}
function arcsinh(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.asinh(x))
        ?? nativeUnary(loader_js_1.kernelAsinh, a, (x) => Math.asinh(x));
}
function arccosh(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.acosh(x))
        ?? nativeUnary(loader_js_1.kernelAcosh, a, (x) => Math.acosh(x));
}
function arctanh(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.atanh(x))
        ?? nativeUnary(loader_js_1.kernelAtanh, a, (x) => Math.atanh(x));
}
function asinh(a) { return arcsinh(a); }
function acosh(a) { return arccosh(a); }
function atanh(a) { return arctanh(a); }
function trunc(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.trunc(x))
        ?? nativeUnary(loader_js_1.kernelTrunc, a, (x) => Math.trunc(x));
}
function fix(a) { return (0, p2_ufunc_internal_js_1.unaryMap)(a, (x) => (x < 0 ? Math.ceil(x) : Math.floor(x)), 'float64'); }
function rint(a) { return (0, p2_ufunc_internal_js_1.unaryMap)(a, rintScalar, 'float64'); }
function sinc(a) {
    return (0, p2_ufunc_internal_js_1.unaryMap)(a, (x) => {
        if (x === 0)
            return 1;
        const pix = Math.PI * x;
        return Math.sin(pix) / pix;
    }, 'float64');
}
function copysign(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => {
        const abs = Math.abs(x);
        return hasNegativeSign(y) ? -abs : abs;
    }, 'float64');
}
function logaddexp(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => {
        if (Number.isNaN(x) || Number.isNaN(y))
            return Number.NaN;
        if (x === Number.POSITIVE_INFINITY || y === Number.POSITIVE_INFINITY)
            return Number.POSITIVE_INFINITY;
        if (x === Number.NEGATIVE_INFINITY)
            return y;
        if (y === Number.NEGATIVE_INFINITY)
            return x;
        const m = Math.max(x, y);
        return m + Math.log(Math.exp(x - m) + Math.exp(y - m));
    }, 'float64');
}
function logaddexp2(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => {
        if (Number.isNaN(x) || Number.isNaN(y))
            return Number.NaN;
        if (x === Number.POSITIVE_INFINITY || y === Number.POSITIVE_INFINITY)
            return Number.POSITIVE_INFINITY;
        if (x === Number.NEGATIVE_INFINITY)
            return y;
        if (y === Number.NEGATIVE_INFINITY)
            return x;
        const m = Math.max(x, y);
        return m + Math.log2(Math.pow(2, x - m) + Math.pow(2, y - m));
    }, 'float64');
}
function frexp(a) {
    const src = (0, p2_internal_js_1.flatData)(a);
    const mantissa = new Array(src.length);
    const exponent = new Array(src.length);
    for (let i = 0; i < src.length; i++) {
        const [m, e] = frexpScalar(src[i]);
        mantissa[i] = m;
        exponent[i] = e;
    }
    return [
        (0, p2_internal_js_1.makeArray)(mantissa, Array.from(a.shape), 'float64'),
        (0, p2_internal_js_1.makeArray)(exponent, Array.from(a.shape), 'int32'),
    ];
}
function ldexp(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => x * Math.pow(2, Math.trunc(y)), 'float64');
}
function nextafter(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, nextafterScalar, 'float64');
}
function spacing(a) {
    return (0, p2_ufunc_internal_js_1.unaryMap)(a, (x) => {
        if (Number.isNaN(x))
            return Number.NaN;
        if (x === Number.POSITIVE_INFINITY || x === Number.NEGATIVE_INFINITY)
            return Number.NaN;
        return nextafterScalar(x, Number.POSITIVE_INFINITY) - x;
    }, 'float64');
}
function gcd(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, gcdScalar, 'int32');
}
function lcm(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => {
        const gx = gcdScalar(x, y);
        if (!Number.isFinite(gx))
            return Number.NaN;
        const ax = Math.abs(Math.trunc(x));
        const ay = Math.abs(Math.trunc(y));
        if (ax === 0 || ay === 0)
            return 0;
        return Math.abs((ax / gx) * ay);
    }, 'int32');
}
function floor_divide(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => (y === 0 ? Number.NaN : Math.floor(x / y)), 'float64');
}
function float_power(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => Math.pow(x, y), 'float64');
}
function modf(a) {
    const src = (0, p2_internal_js_1.flatData)(a);
    const frac = new Array(src.length);
    const integ = new Array(src.length);
    for (let i = 0; i < src.length; i++) {
        const [f, n] = modfScalar(src[i]);
        frac[i] = f;
        integ[i] = n;
    }
    const shape = Array.from(a.shape);
    return [(0, p2_internal_js_1.makeArray)(frac, shape, 'float64'), (0, p2_internal_js_1.makeArray)(integ, shape, 'float64')];
}
function divmod(a, b) {
    const q = floor_divide(a, b);
    const r = mod(a, b);
    return [q, r];
}
function sin(a) {
    return (tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.sin(x))
        ?? nativeUnary(loader_js_1.kernelSin, a, (x) => Math.sin(x)));
}
function cos(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.cos(x))
        ?? nativeUnary(loader_js_1.kernelCos, a, (x) => Math.cos(x));
}
function tan(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.tan(x))
        ?? nativeUnary(loader_js_1.kernelTan, a, (x) => Math.tan(x));
}
function arcsin(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.asin(x))
        ?? nativeUnary(loader_js_1.kernelAsin, a, (x) => Math.asin(x));
}
function arccos(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.acos(x))
        ?? nativeUnary(loader_js_1.kernelAcos, a, (x) => Math.acos(x));
}
function arctan(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.atan(x))
        ?? nativeUnary(loader_js_1.kernelAtan, a, (x) => Math.atan(x));
}
function arctan2(y, x) { return (0, p2_ufunc_internal_js_1.binaryMap)(y, x, (a0, b0) => Math.atan2(a0, b0), 'float64'); }
function sinh(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.sinh(x))
        ?? nativeUnary(loader_js_1.kernelSinh, a, (x) => Math.sinh(x));
}
function cosh(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.cosh(x))
        ?? nativeUnary(loader_js_1.kernelCosh, a, (x) => Math.cosh(x));
}
function tanh(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.tanh(x))
        ?? nativeUnary(loader_js_1.kernelTanh, a, (x) => Math.tanh(x));
}
function isfinite(a) { return (0, p2_ufunc_internal_js_1.unaryMap)(a, (x) => (Number.isFinite(x) ? 1 : 0), 'bool'); }
function isnan(a) { return (0, p2_ufunc_internal_js_1.unaryMap)(a, (x) => (Number.isNaN(x) ? 1 : 0), 'bool'); }
function isinf(a) { return (0, p2_ufunc_internal_js_1.unaryMap)(a, (x) => (!Number.isFinite(x) && !Number.isNaN(x) ? 1 : 0), 'bool'); }
function sign(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.sign(x))
        ?? nativeUnary(loader_js_1.kernelSign, a, (x) => Math.sign(x));
}
function signbit(a) { return (0, p2_ufunc_internal_js_1.unaryMap)(a, (x) => (hasNegativeSign(x) ? 1 : 0), 'bool'); }
function mod(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => {
        if (y === 0)
            return Number.NaN;
        const r = x % y;
        // Python/NumPy remainder follows the divisor's sign, including exact
        // multiples whose JavaScript remainder happens to be a signed zero.
        if (r === 0)
            return y < 0 ? -0 : 0;
        return (r > 0) === (y > 0) ? r : r + y;
    }, 'float64');
}
function remainder(a, b) { return mod(a, b); }
function fmod(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => (y === 0 ? Number.NaN : x % y), 'float64');
}
function floor(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.floor(x))
        ?? nativeUnary(loader_js_1.kernelFloor, a, (x) => Math.floor(x));
}
function ceil(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.ceil(x))
        ?? nativeUnary(loader_js_1.kernelCeil, a, (x) => Math.ceil(x));
}
function round(a) {
    return tryFastUnaryF64(a, dispatch_policy_js_1.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.round(x))
        ?? nativeUnary(loader_js_1.kernelRound, a, (x) => Math.round(x));
}
function maximum(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => {
        if (Number.isNaN(x) || Number.isNaN(y))
            return Number.NaN;
        if (x === y && x === 0)
            return zeroTiePositiveUnlessBothNegative(x, y);
        return x >= y ? x : y;
    }, 'float64');
}
function minimum(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => {
        if (Number.isNaN(x) || Number.isNaN(y))
            return Number.NaN;
        if (x === y && x === 0)
            return zeroTiePositiveUnlessBothNegative(x, y);
        return x <= y ? x : y;
    }, 'float64');
}
function fmax(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => {
        if (Number.isNaN(x))
            return y;
        if (Number.isNaN(y))
            return x;
        if (x === y && x === 0)
            return zeroTiePositiveUnlessBothNegative(x, y);
        return x >= y ? x : y;
    }, 'float64');
}
function fmin(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => {
        if (Number.isNaN(x))
            return y;
        if (Number.isNaN(y))
            return x;
        if (x === y && x === 0)
            return zeroTieNegativeIfEitherNegative(x, y);
        return x <= y ? x : y;
    }, 'float64');
}
function heaviside(x1, x2) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(x1, x2, (x, y) => (Number.isNaN(x) ? Number.NaN : (x < 0 ? 0 : (x > 0 ? 1 : y))), 'float64');
}
function real(a) {
    if (isComplexArrayLike(a))
        return a.real;
    return a;
}
function imag(a) {
    if (isComplexArrayLike(a))
        return a.imag;
    return (0, p2_internal_js_1.makeArray)(new Array(Math.max(0, (0, p2_internal_js_1.product)(a.shape))).fill(0), Array.from(a.shape), 'float64');
}
function conj(a) {
    if (isComplexArrayLike(a)) {
        return {
            real: (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.flatData)(a.real), Array.from(a.real.shape), a.real.dtype),
            imag: (0, p2_ufunc_internal_js_1.unaryMap)(a.imag, (x) => -x, a.imag.dtype),
        };
    }
    return (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.flatData)(a), Array.from(a.shape), a.dtype);
}
function conjugate(a) {
    return conj(a);
}
function logicalAnd(a, b) { return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => (x !== 0 && y !== 0 ? 1 : 0), 'bool'); }
function logicalOr(a, b) { return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => (x !== 0 || y !== 0 ? 1 : 0), 'bool'); }
function logicalXor(a, b) { return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => ((x !== 0) !== (y !== 0) ? 1 : 0), 'bool'); }
function logicalNot(a) { return (0, p2_ufunc_internal_js_1.unaryMap)(a, (x) => (x === 0 ? 1 : 0), 'bool'); }
function isclose(a, b, rtol = 1e-5, atol = 1e-8, equalNan = false) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => {
        if (Number.isNaN(x) || Number.isNaN(y))
            return equalNan && Number.isNaN(x) && Number.isNaN(y) ? 1 : 0;
        if (!Number.isFinite(x) || !Number.isFinite(y))
            return x === y ? 1 : 0;
        return Math.abs(x - y) <= atol + rtol * Math.abs(y) ? 1 : 0;
    }, 'bool');
}
function allclose(a, b, rtol = 1e-5, atol = 1e-8, equalNan = false) {
    const close = (0, p2_internal_js_1.flatData)(isclose(a, b, rtol, atol, equalNan));
    return close.every((v) => v !== 0);
}
// ---------------------------------------------------------------------------
// Bitwise operations
// ---------------------------------------------------------------------------
function bitwiseAnd(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => (x | 0) & (y | 0), 'int32');
}
function bitwiseOr(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => (x | 0) | (y | 0), 'int32');
}
function bitwiseXor(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => (x | 0) ^ (y | 0), 'int32');
}
function bitwiseInvert(a) {
    return (0, p2_ufunc_internal_js_1.unaryMap)(a, (x) => ~(x | 0), 'int32');
}
function leftShift(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => (x | 0) << (y | 0), 'int32');
}
function rightShift(a, b) {
    return (0, p2_ufunc_internal_js_1.binaryMap)(a, b, (x, y) => (x | 0) >> (y | 0), 'int32');
}
//# sourceMappingURL=p2-ufunc.js.map