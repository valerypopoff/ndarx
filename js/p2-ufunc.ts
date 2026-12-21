/**
 * Experimental elementwise, logical, comparison, and bitwise operations.
 *
 * This module is a real domain owner. The p2-core file keeps only a
 * compatibility re-export so deep imports retain their historical identity.
 */

import type { DTypeLike } from './dtypes.js';
import { isNdArrayLite } from './ndarray-lite.js';
import { LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS } from './dispatch-policy.js';
import type { NdArrayLike } from './p2-internal.js';
import {
  flatData,
  isNdArrayLike,
  makeArray,
  makeF64Array,
  product,
  toActiveBackend,
} from './p2-internal.js';
import {
  kernelAcos,
  kernelAcosh,
  kernelAsin,
  kernelAsinh,
  kernelAtan,
  kernelAtanh,
  kernelCeil,
  kernelCos,
  kernelCosh,
  kernelExpm1,
  kernelExp2,
  kernelFloor,
  kernelLog10,
  kernelLog1p,
  kernelLog2,
  kernelReciprocal,
  kernelRound,
  kernelSign,
  kernelSin,
  kernelSinh,
  kernelSquare,
  kernelTan,
  kernelTanh,
  kernelTrunc,
} from './loader.js';
import { binaryMap, unaryMap } from './p2-ufunc-internal.js';

export type ComplexArray = {
  real: NdArrayLike;
  imag: NdArrayLike;
};

function tryFastUnaryF64(
  a: NdArrayLike,
  threshold: number,
  fn: (x: number) => number,
): NdArrayLike | null {
  // Only use JS fast path for NdArrayLite inputs (data already in JS heap).
  // Native arrays should always go to Rust kernels (SIMD, rayon parallel).
  if (!isNdArrayLite(a)) return null;
  if (a.dtype !== 'float64') return null;
  if (a.size > threshold) return null;
  const lite = a;
  const view = lite.toF64View();
  if (!view) return null; // non-contiguous
  const out = new Float64Array(view.length);
  for (let i = 0; i < view.length; i++) out[i] = fn(view[i]);
  return makeF64Array(out, a.shape);
}

/** Try a native unary kernel; fall back to JS-side unaryMap if kernel is unavailable (wasm tier). */
function nativeUnary(
  kernel: ((a: NdArrayLike) => NdArrayLike) | undefined,
  a: NdArrayLike,
  jsFallback: (x: number) => number,
  dtype: DTypeLike | string = a.dtype === 'float32' ? 'float32' : 'float64',
): NdArrayLike {
  if (kernel) {
    try { return kernel(toActiveBackend(a)) as NdArrayLike; } catch { /* fall through to JS */ }
  }
  return unaryMap(a, jsFallback, dtype);
}

function rintScalar(x: number): number {
  if (!Number.isFinite(x) || Number.isInteger(x)) return x;
  const f = Math.floor(x);
  const frac = x - f;
  let out: number;
  if (frac < 0.5) out = f;
  else if (frac > 0.5) out = f + 1;
  else out = f % 2 === 0 ? f : f + 1;
  if (out === 0 && x < 0) return -0;
  return out;
}

// JavaScript comparisons treat NaN as unordered and erase its sign. NumPy's
// sign-sensitive helpers still observe the IEEE-754 sign bit, so inspect it
// only for NaN inputs (the common finite path remains branch-only).
const ieee754BitsBuffer = new ArrayBuffer(8);
const ieee754BitsView = new DataView(ieee754BitsBuffer);

function hasNegativeSign(x: number): boolean {
  if (Object.is(x, -0) || x < 0) return true;
  if (!Number.isNaN(x)) return false;
  ieee754BitsView.setFloat64(0, x, false);
  return (ieee754BitsView.getUint8(0) & 0x80) !== 0;
}

function zeroTiePositiveUnlessBothNegative(x: number, y: number): number {
  return hasNegativeSign(x) && hasNegativeSign(y) ? -0 : 0;
}

function zeroTieNegativeIfEitherNegative(x: number, y: number): number {
  return hasNegativeSign(x) || hasNegativeSign(y) ? -0 : 0;
}

function frexpScalar(x: number): [number, number] {
  if (x === 0 || !Number.isFinite(x)) return [x, 0];
  const exponent = Math.floor(Math.log2(Math.abs(x))) + 1;
  return [x / Math.pow(2, exponent), exponent];
}

function nextafterScalar(x: number, y: number): number {
  if (Number.isNaN(x) || Number.isNaN(y)) return Number.NaN;
  if (x === y) return y;
  if (x === 0) return y > 0 ? Number.MIN_VALUE : -Number.MIN_VALUE;
  if (x === Number.POSITIVE_INFINITY) return y < x ? Number.MAX_VALUE : x;
  if (x === Number.NEGATIVE_INFINITY) return y > x ? -Number.MAX_VALUE : x;

  ieee754BitsView.setFloat64(0, x, false);
  let bits = ieee754BitsView.getBigUint64(0, false);

  if (x > 0) {
    bits += y > x ? 1n : -1n;
  } else {
    bits += y > x ? -1n : 1n;
  }

  ieee754BitsView.setBigUint64(0, bits, false);
  return ieee754BitsView.getFloat64(0, false);
}

function gcdScalar(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.NaN;
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

function modfScalar(x: number): [number, number] {
  if (Number.isNaN(x)) return [Number.NaN, Number.NaN];
  if (x === 0) return [x, x];
  if (!Number.isFinite(x)) return [Object.is(x, -Infinity) ? -0 : 0, x];
  const intPart = x < 0 ? Math.ceil(x) : Math.floor(x);
  const frac = x - intPart;
  return [frac === 0 && x < 0 ? -0 : frac, intPart];
}

function isComplexArrayLike(value: unknown): value is ComplexArray {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as Partial<ComplexArray>;
  return isNdArrayLike(candidate.real) && isNdArrayLike(candidate.imag);
}

export function square(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => x * x)
    ?? nativeUnary(kernelSquare, a, (x) => x * x, a.dtype);
}
export function log2(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.log2(x))
    ?? nativeUnary(kernelLog2, a, (x) => Math.log2(x));
}
export function log10(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.log10(x))
    ?? nativeUnary(kernelLog10, a, (x) => Math.log10(x));
}
export function log1p(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.log1p(x))
    ?? nativeUnary(kernelLog1p, a, (x) => Math.log1p(x));
}
export function expm1(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.expm1(x))
    ?? nativeUnary(kernelExpm1, a, (x) => Math.expm1(x));
}
export function positive(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => x, a.dtype); }
export function reciprocal(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => 1 / x)
    ?? nativeUnary(kernelReciprocal, a, (x) => 1 / x);
}
export function exp2(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.pow(2, x))
    ?? nativeUnary(kernelExp2, a, (x) => Math.pow(2, x));
}
export function arcsinh(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.asinh(x))
    ?? nativeUnary(kernelAsinh, a, (x) => Math.asinh(x));
}
export function arccosh(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.acosh(x))
    ?? nativeUnary(kernelAcosh, a, (x) => Math.acosh(x));
}
export function arctanh(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.atanh(x))
    ?? nativeUnary(kernelAtanh, a, (x) => Math.atanh(x));
}
export function asinh(a: NdArrayLike): NdArrayLike { return arcsinh(a); }
export function acosh(a: NdArrayLike): NdArrayLike { return arccosh(a); }
export function atanh(a: NdArrayLike): NdArrayLike { return arctanh(a); }
export function trunc(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.trunc(x))
    ?? nativeUnary(kernelTrunc, a, (x) => Math.trunc(x));
}
export function fix(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => (x < 0 ? Math.ceil(x) : Math.floor(x)), 'float64'); }
export function rint(a: NdArrayLike): NdArrayLike { return unaryMap(a, rintScalar, 'float64'); }
export function sinc(a: NdArrayLike): NdArrayLike {
  return unaryMap(a, (x) => {
    if (x === 0) return 1;
    const pix = Math.PI * x;
    return Math.sin(pix) / pix;
  }, 'float64');
}
export function copysign(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    const abs = Math.abs(x);
    return hasNegativeSign(y) ? -abs : abs;
  }, 'float64');
}
export function logaddexp(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    if (Number.isNaN(x) || Number.isNaN(y)) return Number.NaN;
    if (x === Number.POSITIVE_INFINITY || y === Number.POSITIVE_INFINITY) return Number.POSITIVE_INFINITY;
    if (x === Number.NEGATIVE_INFINITY) return y;
    if (y === Number.NEGATIVE_INFINITY) return x;
    const m = Math.max(x, y);
    return m + Math.log(Math.exp(x - m) + Math.exp(y - m));
  }, 'float64');
}
export function logaddexp2(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    if (Number.isNaN(x) || Number.isNaN(y)) return Number.NaN;
    if (x === Number.POSITIVE_INFINITY || y === Number.POSITIVE_INFINITY) return Number.POSITIVE_INFINITY;
    if (x === Number.NEGATIVE_INFINITY) return y;
    if (y === Number.NEGATIVE_INFINITY) return x;
    const m = Math.max(x, y);
    return m + Math.log2(Math.pow(2, x - m) + Math.pow(2, y - m));
  }, 'float64');
}
export function frexp(a: NdArrayLike): [NdArrayLike, NdArrayLike] {
  const src = flatData(a);
  const mantissa = new Array<number>(src.length);
  const exponent = new Array<number>(src.length);
  for (let i = 0; i < src.length; i++) {
    const [m, e] = frexpScalar(src[i]);
    mantissa[i] = m;
    exponent[i] = e;
  }
  return [
    makeArray(mantissa, Array.from(a.shape), 'float64'),
    makeArray(exponent, Array.from(a.shape), 'int32'),
  ];
}
export function ldexp(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => x * Math.pow(2, Math.trunc(y)), 'float64');
}
export function nextafter(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, nextafterScalar, 'float64');
}
export function spacing(a: NdArrayLike): NdArrayLike {
  return unaryMap(a, (x) => {
    if (Number.isNaN(x)) return Number.NaN;
    if (x === Number.POSITIVE_INFINITY || x === Number.NEGATIVE_INFINITY) return Number.NaN;
    return nextafterScalar(x, Number.POSITIVE_INFINITY) - x;
  }, 'float64');
}
export function gcd(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, gcdScalar, 'int32');
}
export function lcm(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    const gx = gcdScalar(x, y);
    if (!Number.isFinite(gx)) return Number.NaN;
    const ax = Math.abs(Math.trunc(x));
    const ay = Math.abs(Math.trunc(y));
    if (ax === 0 || ay === 0) return 0;
    return Math.abs((ax / gx) * ay);
  }, 'int32');
}
export function floor_divide(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (y === 0 ? Number.NaN : Math.floor(x / y)), 'float64');
}
export function float_power(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => Math.pow(x, y), 'float64');
}
export function modf(a: NdArrayLike): [NdArrayLike, NdArrayLike] {
  const src = flatData(a);
  const frac = new Array<number>(src.length);
  const integ = new Array<number>(src.length);
  for (let i = 0; i < src.length; i++) {
    const [f, n] = modfScalar(src[i]);
    frac[i] = f;
    integ[i] = n;
  }
  const shape = Array.from(a.shape);
  return [makeArray(frac, shape, 'float64'), makeArray(integ, shape, 'float64')];
}
export function divmod(a: NdArrayLike, b: NdArrayLike): [NdArrayLike, NdArrayLike] {
  const q = floor_divide(a, b);
  const r = mod(a, b);
  return [q, r];
}

export function sin(a: NdArrayLike): NdArrayLike {
  return (
    tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.sin(x))
    ?? nativeUnary(kernelSin, a, (x) => Math.sin(x))
  );
}
export function cos(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.cos(x))
    ?? nativeUnary(kernelCos, a, (x) => Math.cos(x));
}
export function tan(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.tan(x))
    ?? nativeUnary(kernelTan, a, (x) => Math.tan(x));
}
export function arcsin(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.asin(x))
    ?? nativeUnary(kernelAsin, a, (x) => Math.asin(x));
}
export function arccos(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.acos(x))
    ?? nativeUnary(kernelAcos, a, (x) => Math.acos(x));
}
export function arctan(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.atan(x))
    ?? nativeUnary(kernelAtan, a, (x) => Math.atan(x));
}
export function arctan2(y: NdArrayLike, x: NdArrayLike): NdArrayLike { return binaryMap(y, x, (a0, b0) => Math.atan2(a0, b0), 'float64'); }
export function sinh(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.sinh(x))
    ?? nativeUnary(kernelSinh, a, (x) => Math.sinh(x));
}
export function cosh(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.cosh(x))
    ?? nativeUnary(kernelCosh, a, (x) => Math.cosh(x));
}
export function tanh(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.tanh(x))
    ?? nativeUnary(kernelTanh, a, (x) => Math.tanh(x));
}

export function isfinite(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => (Number.isFinite(x) ? 1 : 0), 'bool'); }
export function isnan(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => (Number.isNaN(x) ? 1 : 0), 'bool'); }
export function isinf(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => (!Number.isFinite(x) && !Number.isNaN(x) ? 1 : 0), 'bool'); }
export function sign(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.sign(x))
    ?? nativeUnary(kernelSign, a, (x) => Math.sign(x));
}
export function signbit(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => (hasNegativeSign(x) ? 1 : 0), 'bool'); }

export function mod(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    if (y === 0) return Number.NaN;
    const r = x % y;
    // Python/NumPy remainder follows the divisor's sign, including exact
    // multiples whose JavaScript remainder happens to be a signed zero.
    if (r === 0) return y < 0 ? -0 : 0;
    return (r > 0) === (y > 0) ? r : r + y;
  }, 'float64');
}
export function remainder(a: NdArrayLike, b: NdArrayLike): NdArrayLike { return mod(a, b); }
export function fmod(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (y === 0 ? Number.NaN : x % y), 'float64');
}

export function floor(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.floor(x))
    ?? nativeUnary(kernelFloor, a, (x) => Math.floor(x));
}
export function ceil(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, (x) => Math.ceil(x))
    ?? nativeUnary(kernelCeil, a, (x) => Math.ceil(x));
}
export function round(a: NdArrayLike): NdArrayLike {
  return tryFastUnaryF64(a, LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS, rintScalar)
    ?? nativeUnary(kernelRound, a, rintScalar);
}

export function maximum(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    if (Number.isNaN(x) || Number.isNaN(y)) return Number.NaN;
    if (x === y && x === 0) return zeroTiePositiveUnlessBothNegative(x, y);
    return x >= y ? x : y;
  }, 'float64');
}
export function minimum(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    if (Number.isNaN(x) || Number.isNaN(y)) return Number.NaN;
    if (x === y && x === 0) return zeroTiePositiveUnlessBothNegative(x, y);
    return x <= y ? x : y;
  }, 'float64');
}
export function fmax(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    if (Number.isNaN(x)) return y;
    if (Number.isNaN(y)) return x;
    if (x === y && x === 0) return zeroTiePositiveUnlessBothNegative(x, y);
    return x >= y ? x : y;
  }, 'float64');
}
export function fmin(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    if (Number.isNaN(x)) return y;
    if (Number.isNaN(y)) return x;
    if (x === y && x === 0) return zeroTieNegativeIfEitherNegative(x, y);
    return x <= y ? x : y;
  }, 'float64');
}

export function heaviside(x1: NdArrayLike, x2: NdArrayLike): NdArrayLike {
  return binaryMap(x1, x2, (x, y) => (Number.isNaN(x) ? Number.NaN : (x < 0 ? 0 : (x > 0 ? 1 : y))), 'float64');
}

export function real(a: NdArrayLike | ComplexArray): NdArrayLike {
  if (isComplexArrayLike(a)) return a.real;
  return a;
}

export function imag(a: NdArrayLike | ComplexArray): NdArrayLike {
  if (isComplexArrayLike(a)) return a.imag;
  return makeArray(new Array<number>(Math.max(0, product(a.shape))).fill(0), Array.from(a.shape), 'float64');
}

export function conj(a: NdArrayLike | ComplexArray): NdArrayLike | ComplexArray {
  if (isComplexArrayLike(a)) {
    return {
      real: makeArray(flatData(a.real), Array.from(a.real.shape), a.real.dtype),
      imag: unaryMap(a.imag, (x) => -x, a.imag.dtype),
    };
  }
  return makeArray(flatData(a), Array.from(a.shape), a.dtype);
}

export function conjugate(a: NdArrayLike | ComplexArray): NdArrayLike | ComplexArray {
  return conj(a);
}

export function logicalAnd(a: NdArrayLike, b: NdArrayLike): NdArrayLike { return binaryMap(a, b, (x, y) => (x !== 0 && y !== 0 ? 1 : 0), 'bool'); }
export function logicalOr(a: NdArrayLike, b: NdArrayLike): NdArrayLike { return binaryMap(a, b, (x, y) => (x !== 0 || y !== 0 ? 1 : 0), 'bool'); }
export function logicalXor(a: NdArrayLike, b: NdArrayLike): NdArrayLike { return binaryMap(a, b, (x, y) => ((x !== 0) !== (y !== 0) ? 1 : 0), 'bool'); }
export function logicalNot(a: NdArrayLike): NdArrayLike { return unaryMap(a, (x) => (x === 0 ? 1 : 0), 'bool'); }

export function isclose(a: NdArrayLike, b: NdArrayLike, rtol = 1e-5, atol = 1e-8, equalNan = false): NdArrayLike {
  return binaryMap(a, b, (x, y) => {
    if (Number.isNaN(x) || Number.isNaN(y)) return equalNan && Number.isNaN(x) && Number.isNaN(y) ? 1 : 0;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return x === y ? 1 : 0;
    return Math.abs(x - y) <= atol + rtol * Math.abs(y) ? 1 : 0;
  }, 'bool');
}

export function allclose(a: NdArrayLike, b: NdArrayLike, rtol = 1e-5, atol = 1e-8, equalNan = false): boolean {
  const close = flatData(isclose(a, b, rtol, atol, equalNan));
  return close.every((v) => v !== 0);
}

// ---------------------------------------------------------------------------
// Bitwise operations
// ---------------------------------------------------------------------------

export function bitwiseAnd(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (x | 0) & (y | 0), 'int32');
}
export function bitwiseOr(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (x | 0) | (y | 0), 'int32');
}
export function bitwiseXor(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (x | 0) ^ (y | 0), 'int32');
}
export function bitwiseInvert(a: NdArrayLike): NdArrayLike {
  return unaryMap(a, (x) => ~(x | 0), 'int32');
}
export function leftShift(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (x | 0) << (y | 0), 'int32');
}
export function rightShift(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return binaryMap(a, b, (x, y) => (x | 0) >> (y | 0), 'int32');
}
