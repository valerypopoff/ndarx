/**
 * Ufunc (universal function) wrappers.
 *
 * Wraps native binary ufuncs and exposes NumPy-like `out=` behavior
 * via an options object.
 */

import type { INdArray } from './ndarray.js';
import type { DTypeLike } from './dtypes.js';
import { currentArena, activeArenaDepth } from './arena.js';
import {
  NdArrayLite,
  isNdArrayLite,
  promote,
  LITE_POOLED_OUTPUT_FLAG,
} from './ndarray-lite.js';
import {
  LITE_BINARY_UFUNC_MAX_ELEMENTS,
  LITE_UNARY_CHEAP_MAX_ELEMENTS,
  LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS,
} from './dispatch-policy.js';
import { BoundedPoolCache } from './pool-cache.js';
import {
  __rawAdd as nativeAdd,
  __rawSubtract as nativeSubtract,
  __rawMultiply as nativeMultiply,
  __rawDivide as nativeDivide,
  __rawNegative as nativeNegative,
  __rawAbs as nativeAbs,
  __rawSqrt as nativeSqrt,
  __rawExp as nativeExp,
  __rawLog as nativeLog,
  __rawZeros as nativeZeros,
  __rawBinaryUfuncDispatch as nativeBinaryUfuncDispatch,
  __rawKernelFma as nativeKernelFma,
  __rawAddInto as nativeAddInto,
  __rawSubtractInto as nativeSubtractInto,
  __rawMultiplyInto as nativeMultiplyInto,
  __rawDivideInto as nativeDivideInto,
  __rawNegativeInto as nativeNegativeInto,
  __rawAbsInto as nativeAbsInto,
  __rawSqrtInto as nativeSqrtInto,
  __rawExpInto as nativeExpInto,
  __rawLogInto as nativeLogInto,
} from './loader.js';

/** Options for ufunc operations. */
export interface UfuncOptions {
  /** Pre-allocated output array (NumPy-style `out=` semantics). */
  out?: INdArray;
  /** Reuse internal output buffers for no-GC hot loops (result object is reused). */
  pooled?: boolean;
  /** Override result dtype (reserved for future API-level wrappers). */
  dtype?: DTypeLike;
}

type NativeArray = INdArray & object;
type MaybeArena = ReturnType<typeof currentArena>;
type BinaryOpName = 'add' | 'subtract' | 'multiply' | 'divide';
type UnaryOpName = 'negative' | 'abs' | 'sqrt' | 'exp' | 'log';

// Op codes matching BinaryOp enum in src/lib.rs binaryUfunc exports.
const BINARY_OP_ADD = 0 as const;
const BINARY_OP_SUBTRACT = 1 as const;
const BINARY_OP_MULTIPLY = 2 as const;
const BINARY_OP_DIVIDE = 3 as const;
type BinaryOpCode =
  | typeof BINARY_OP_ADD
  | typeof BINARY_OP_SUBTRACT
  | typeof BINARY_OP_MULTIPLY
  | typeof BINARY_OP_DIVIDE;
type BinaryNative = (a: NativeArray, b: NativeArray) => NativeArray;
type BinaryIntoNative = (a: NativeArray, b: NativeArray, out: NativeArray) => void;
type UnaryNative = (a: NativeArray) => NativeArray;
type UnaryIntoNative = (a: NativeArray, out: NativeArray) => void;

const pooledOutputs = new BoundedPoolCache<string, NativeArray>(32);
// Generic native-array JS loop fallback is only worthwhile for very small arrays.
const GENERIC_BINARY_JS_MAX_ELEMENTS = 4_096;

function trackArenaResult(result: NativeArray): NativeArray {
  if (activeArenaDepth !== 0) {
    const arena: MaybeArena = currentArena();
    if (arena) arena.track(result);
  }
  return result;
}

function getContiguousF64View(a: INdArray): Float64Array | null {
  if (a.dtype !== 'float64' || typeof a.toF64View !== 'function') {
    return null;
  }
  const view = a.toF64View();
  if (!(view instanceof Float64Array) || view.length !== a.size) {
    return null;
  }
  return view;
}

function fastLiteFromF64(view: Float64Array, shape: readonly number[]): NativeArray {
  const out = NdArrayLite._fastCreate(view, Array.from(shape)) as unknown as NativeArray;
  // Preserve non-aliasing guarantees on toNative() for computed JS outputs.
  (out as Record<string, unknown>)[LITE_POOLED_OUTPUT_FLAG] = true;
  return out;
}

function sameShape(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

// Brand-check fast path for binary ops on two NdArrayLite (avoids getContiguousF64View overhead)
function tryFastBinaryLite(
  a: INdArray, b: INdArray,
  fn: (ad: Float64Array, bd: Float64Array, out: Float64Array, n: number) => void,
): NativeArray | null {
  if (!(a as any).__ndarx_NdArrayLite__ || !(b as any).__ndarx_NdArrayLite__) return null;
  const al = a as unknown as NdArrayLite, bl = b as unknown as NdArrayLite;
  if (!sameShape(al.shape, bl.shape) || !al.isCContiguous || !bl.isCContiguous) return null;
  const n = al.size;
  const ad = al.toF64View();
  const bd = bl.toF64View();
  if (!ad || !bd) return null;
  const out = new Float64Array(n);
  fn(ad, bd, out, n);
  return fastLiteFromF64(out, al.shape);
}

function tryJSBinaryLoopGeneric(
  a: INdArray,
  b: INdArray,
  fn: (ad: Float64Array, bd: Float64Array, out: Float64Array, n: number) => void,
): NativeArray | null {
  if (!sameShape(a.shape, b.shape)) return null;
  const av = getContiguousF64View(a);
  const bv = getContiguousF64View(b);
  if (!av || !bv || av.length !== bv.length) return null;
  const n = av.length;
  const out = new Float64Array(n);
  fn(av, bv, out, n);
  return fastLiteFromF64(out, a.shape);
}

function toShapeArray(shape: unknown): number[] | null {
  if (Array.isArray(shape)) return shape.map((x) => Number(x));
  if (shape && typeof shape === 'object') {
    const len = Number((shape as { length?: unknown }).length);
    if (Number.isInteger(len) && len >= 0) {
      const out = new Array<number>(len);
      for (let i = 0; i < len; i++) {
        const v = Number((shape as Record<number, unknown>)[i]);
        if (!Number.isFinite(v)) return null;
        out[i] = v;
      }
      return out;
    }
  }
  return null;
}

function pooledKey(op: BinaryOpName, a: NativeArray, b: NativeArray): string | null {
  const dtypeA = (a as { dtype?: unknown }).dtype;
  const dtypeB = (b as { dtype?: unknown }).dtype;
  const shapeA = toShapeArray((a as { shape?: unknown }).shape);
  const shapeB = toShapeArray((b as { shape?: unknown }).shape);
  if (!shapeA || !shapeB || shapeA.length !== shapeB.length) {
    return null;
  }
  for (let i = 0; i < shapeA.length; i++) {
    if (shapeA[i] !== shapeB[i]) return null;
  }
  if (typeof dtypeA !== 'string' || dtypeA !== dtypeB) {
    return null;
  }
  if (op === 'divide' && (dtypeA.includes('int') || dtypeA === 'bool')) {
    return null;
  }
  return `${op}|${dtypeA}|${shapeA.join('x')}`;
}

function unaryPooledKey(op: UnaryOpName, a: NativeArray): string | null {
  const inputDType = (a as { dtype?: unknown }).dtype;
  const shape = toShapeArray((a as { shape?: unknown }).shape);
  if (!shape || typeof inputDType !== 'string') {
    return null;
  }
  const outDType = unaryPooledOutputDType(op, inputDType);
  if (!outDType) return null;
  return `u:${op}|in:${inputDType}|out:${outDType}|${shape.join('x')}`;
}

function unaryPooledOutputDType(op: UnaryOpName, inputDType: string): string | null {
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

function getOrCreatePooledOut(op: BinaryOpName, a: NativeArray, b: NativeArray): NativeArray | null {
  const key = pooledKey(op, a, b);
  if (!key) return null;
  const cached = pooledOutputs.get(key);
  if (cached) return cached;

  const shape = (a as { shape: number[] }).shape;
  const dtype = (a as { dtype: string }).dtype;
  const out = nativeZeros(shape, dtype) as NativeArray;
  pooledOutputs.set(key, out);
  return out;
}

function getOrCreateUnaryPooledOut(op: UnaryOpName, a: NativeArray): NativeArray | null {
  const key = unaryPooledKey(op, a);
  if (!key) return null;
  const cached = pooledOutputs.get(key);
  if (cached) return cached;

  const inputDType = (a as { dtype?: unknown }).dtype;
  if (typeof inputDType !== 'string') return null;
  const outDType = unaryPooledOutputDType(op, inputDType);
  if (!outDType) return null;
  const shape = (a as { shape: number[] }).shape;
  const out = nativeZeros(shape, outDType) as NativeArray;
  pooledOutputs.set(key, out);
  return out;
}

/** Try to compute a binary op into an NdArrayLite `out` using a JS loop. Returns true on success. */
function tryBinaryIntoLite(
  a: INdArray, b: INdArray, out: INdArray,
  fn: (x: number, y: number) => number,
): boolean {
  if (!isNdArrayLite(out)) return false;
  if (!sameShape(a.shape, b.shape) || !sameShape(a.shape, out.shape)) return false;
  const av = getContiguousF64View(a);
  const bv = getContiguousF64View(b);
  const lite = out as unknown as NdArrayLite;
  if (!av || !bv || av.length !== bv.length || !lite.isCContiguous || lite.size !== av.length) return false;
  const dst = lite.data;
  const off = lite.offset;
  for (let i = 0; i < av.length; i++) dst[off + i] = fn(av[i], bv[i]);
  return true;
}

function assignComputedIntoOut(out: NativeArray, computed: NativeArray): void {
  const setter = (out as { setSliceArray?: unknown }).setSliceArray;
  if (typeof setter !== 'function') {
    throw new Error('opts.out must be an NdArray-compatible object');
  }
  // Use full-slice assignment so this works even when a tier lacks native *Into exports.
  (setter as (indexStr: string, source: NativeArray) => void).call(out, '...', computed);
}

function makeBinaryUfunc(
  opName: BinaryOpName,
  opCode: BinaryOpCode,
  op: BinaryNative,
  opInto: BinaryIntoNative | undefined,
  jsFastFn: (x: number, y: number) => number,
  jsFastThreshold = LITE_BINARY_UFUNC_MAX_ELEMENTS,
): (a: INdArray, b: INdArray, opts?: UfuncOptions) => INdArray {
  return function binaryUfunc(a: INdArray, b: INdArray, opts?: UfuncOptions): INdArray {
    if (opts?.pooled && !opts.out) {
      const pooled = getOrCreatePooledOut(opName, a as NativeArray, b as NativeArray);
      if (pooled) {
        const na = promote(a) as NativeArray;
        const nb = promote(b) as NativeArray;
        if (typeof opInto === 'function') opInto(na, nb, pooled);
        else assignComputedIntoOut(pooled, op(na, nb));
        return trackArenaResult(pooled);
      }
    }

    if (!opts?.out) {
      // JS fast path: NdArrayLite brand check - data is in JS heap, avoids FFI.
      if (jsFastThreshold > 0 && a.size <= jsFastThreshold) {
        const fast = tryFastBinaryLite(a, b, (ad, bd, out, n) => {
          for (let i = 0; i < n; i++) out[i] = jsFastFn(ad[i], bd[i]);
        });
        if (fast) return trackArenaResult(fast);
        if (a.size <= GENERIC_BINARY_JS_MAX_ELEMENTS) {
          const generic = tryJSBinaryLoopGeneric(a, b, (ad, bd, out, n) => {
            for (let i = 0; i < n; i++) out[i] = jsFastFn(ad[i], bd[i]);
          });
          if (generic) return trackArenaResult(generic);
        }
      }
      // Native path: Rust parallel for medium/large arrays.
      const na = promote(a) as NativeArray;
      const nb = promote(b) as NativeArray;
      // Use unified dispatch when available (avoids per-op napi function lookup overhead).
      if (nativeBinaryUfuncDispatch) {
        return trackArenaResult(
          nativeBinaryUfuncDispatch(opCode, na, nb) as NativeArray,
        );
      }
      return trackArenaResult(op(na, nb) as NativeArray);
    }

    if (tryBinaryIntoLite(a, b, opts.out, jsFastFn)) return opts.out;
    const nOut = promote(opts.out) as NativeArray;
    if (typeof opInto === 'function') {
      opInto(promote(a) as NativeArray, promote(b) as NativeArray, nOut);
    } else {
      assignComputedIntoOut(nOut, op(promote(a) as NativeArray, promote(b) as NativeArray));
    }
    return opts.out;
  };
}

/** Elementwise addition. Supports `opts.out` for in-place output. */
export const add = makeBinaryUfunc(
  'add',
  BINARY_OP_ADD,
  nativeAdd as BinaryNative,
  nativeAddInto as BinaryIntoNative | undefined,
  (x, y) => x + y,
);

/** Elementwise subtraction. Supports `opts.out` for in-place output. */
export const subtract = makeBinaryUfunc(
  'subtract',
  BINARY_OP_SUBTRACT,
  nativeSubtract as BinaryNative,
  nativeSubtractInto as BinaryIntoNative | undefined,
  (x, y) => x - y,
);

/** Elementwise multiplication. Supports `opts.out` for in-place output. */
export const multiply = makeBinaryUfunc(
  'multiply',
  BINARY_OP_MULTIPLY,
  nativeMultiply as BinaryNative,
  nativeMultiplyInto as BinaryIntoNative | undefined,
  (x, y) => x * y,
  // 1K-lite multiply regressed heavily; native path is consistently faster.
  0,
);

/** Elementwise division. Supports `opts.out` for in-place output. */
export const divide = makeBinaryUfunc(
  'divide',
  BINARY_OP_DIVIDE,
  nativeDivide as BinaryNative,
  nativeDivideInto as BinaryIntoNative | undefined,
  (x, y) => x / y,
);

/** Fused multiply-add: `a * b + c` computed in one native pass when available. */
export function fma(a: INdArray, b: INdArray, c: INdArray): INdArray {
  // JS fast path: all three inputs are NdArrayLite, contiguous, same size
  if (a.size <= LITE_UNARY_CHEAP_MAX_ELEMENTS
    && (a as any).__ndarx_NdArrayLite__
    && (b as any).__ndarx_NdArrayLite__
    && (c as any).__ndarx_NdArrayLite__) {
    const al = a as unknown as NdArrayLite, bl = b as unknown as NdArrayLite, cl = c as unknown as NdArrayLite;
    if (al.isCContiguous && bl.isCContiguous && cl.isCContiguous
      && sameShape(al.shape, bl.shape) && sameShape(al.shape, cl.shape)) {
      const av = al.toF64View();
      const bv = bl.toF64View();
      const cv = cl.toF64View();
      if (av && bv && cv) {
        const n = al.size;
        const out = new Float64Array(n);
        for (let i = 0; i < n; i++) out[i] = av[i] * bv[i] + cv[i];
        return trackArenaResult(fastLiteFromF64(out, al.shape));
      }
    }
  }
  // Native fused path: one kernel call, one output allocation.
  if (typeof nativeKernelFma === 'function') {
    return trackArenaResult(
      nativeKernelFma(
        promote(a) as NativeArray,
        promote(b) as NativeArray,
        promote(c) as NativeArray,
      ) as NativeArray,
    );
  }
  // Fallback when kernelFma is unavailable (e.g. some Wasm tiers).
  return add(multiply(a, b), c);
}

function unaryWithOptions(
  opName: UnaryOpName,
  op: UnaryNative,
  opInto: UnaryIntoNative | undefined,
  a: INdArray,
  opts?: UfuncOptions,
  jsFastFn?: (x: number) => number,
  jsFastThreshold = LITE_UNARY_CHEAP_MAX_ELEMENTS,
): INdArray {
  if (opts?.pooled && !opts.out) {
      const pooled = getOrCreateUnaryPooledOut(opName, a as NativeArray);
      if (pooled) {
        const na = promote(a) as NativeArray;
        if (typeof opInto === 'function') opInto(na, pooled);
        else assignComputedIntoOut(pooled, op(na));
        return trackArenaResult(pooled);
    }
  }

  if (!opts?.out) {
    // JS fast path: only for NdArrayLite inputs where data is already in JS heap.
    // Native arrays should always go to Rust (parallel processing for medium/large).
    if (jsFastFn && a.size <= jsFastThreshold && (a as any).__ndarx_NdArrayLite__) {
      const al = a as unknown as NdArrayLite;
      if (al.isCContiguous) {
        const av = al.toF64View();
        if (av) {
          const out = new Float64Array(av.length);
          for (let i = 0; i < av.length; i++) out[i] = jsFastFn(av[i]);
          return trackArenaResult(fastLiteFromF64(out, a.shape));
        }
      }
    }
    return trackArenaResult(op(promote(a) as NativeArray) as NativeArray);
  }

  // Fast path: opts.out is NdArrayLite with contiguous float64 data — use JS loop.
  // Only when input is also NdArrayLite (avoids stealing native data to JS heap).
  if (jsFastFn && isNdArrayLite(opts.out) && (a as any).__ndarx_NdArrayLite__) {
    const al = a as unknown as NdArrayLite;
    const lite = opts.out as unknown as NdArrayLite;
    if (al.isCContiguous && lite.isCContiguous && lite.size === al.size) {
      const av = al.toF64View();
      if (av) {
        const dst = lite.data;
        const off = lite.offset;
        for (let i = 0; i < av.length; i++) dst[off + i] = jsFastFn(av[i]);
        return opts.out;
      }
    }
  }

  const nOut = promote(opts.out) as NativeArray;
  if (typeof opInto === 'function') {
    opInto(promote(a) as NativeArray, nOut);
  } else {
    assignComputedIntoOut(nOut, op(promote(a) as NativeArray));
  }
  return opts.out;
}

/** Elementwise negation. Supports `opts.out` for in-place output. */
export function negative(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(
    'negative',
    nativeNegative as UnaryNative,
    nativeNegativeInto as UnaryIntoNative | undefined,
    a,
    opts,
    (x) => -x,
  );
}

/** Elementwise absolute value. Supports `opts.out` for in-place output. */
export function abs(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(
    'abs',
    nativeAbs as UnaryNative,
    nativeAbsInto as UnaryIntoNative | undefined,
    a,
    opts,
    (x) => Math.abs(x),
  );
}

/** Elementwise square root. Supports `opts.out` for in-place output. */
export function sqrt(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(
    'sqrt',
    nativeSqrt as UnaryNative,
    nativeSqrtInto as UnaryIntoNative | undefined,
    a,
    opts,
    (x) => Math.sqrt(x),
    LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS,
  );
}

/** Elementwise exponential. Supports `opts.out` for in-place output. */
export function exp(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(
    'exp',
    nativeExp as UnaryNative,
    nativeExpInto as UnaryIntoNative | undefined,
    a,
    opts,
    (x) => Math.exp(x),
    LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS,
  );
}

/** Elementwise natural logarithm. Supports `opts.out` for in-place output. */
export function log(a: INdArray, opts?: UfuncOptions): INdArray {
  return unaryWithOptions(
    'log',
    nativeLog as UnaryNative,
    nativeLogInto as UnaryIntoNative | undefined,
    a,
    opts,
    (x) => Math.log(x),
    LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS,
  );
}
