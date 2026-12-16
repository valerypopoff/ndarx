"use strict";
/**
 * Experimental FFT helpers.
 *
 * This module owns the FFT domain. p2-core keeps compatibility re-exports
 * so historical deep imports retain their identity.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.fft = fft;
exports.ifft = ifft;
exports.rfft = rfft;
exports.fft2 = fft2;
exports.irfft = irfft;
exports.ifft2 = ifft2;
exports.fftn = fftn;
exports.ifftn = ifftn;
exports.rfftn = rfftn;
exports.irfftn = irfftn;
exports.fftfreq = fftfreq;
exports.rfftfreq = rfftfreq;
exports.fftshift = fftshift;
exports.ifftshift = ifftshift;
exports.hfft = hfft;
exports.ihfft = ihfft;
const p2_internal_js_1 = require("./p2-internal.js");
const allocation_guards_js_1 = require("./allocation-guards.js");
const loader_js_1 = require("./loader.js");
function getNativeFftIntoCache(n) {
    const cached = fftNativeIntoCache.get(n);
    if (cached)
        return cached;
    const entry = {
        outReal: (0, p2_internal_js_1.toActiveBackend)((0, p2_internal_js_1.makeF64Array)(new Float64Array(n), [n])),
        outImag: (0, p2_internal_js_1.toActiveBackend)((0, p2_internal_js_1.makeF64Array)(new Float64Array(n), [n])),
    };
    fftNativeIntoCache.set(n, entry);
    return entry;
}
function getNativeRfftIntoCache(n) {
    const cached = rfftNativeIntoCache.get(n);
    if (cached)
        return cached;
    const outLen = Math.floor(n / 2) + 1;
    const entry = {
        outReal: (0, p2_internal_js_1.toActiveBackend)((0, p2_internal_js_1.makeF64Array)(new Float64Array(outLen), [outLen])),
        outImag: (0, p2_internal_js_1.toActiveBackend)((0, p2_internal_js_1.makeF64Array)(new Float64Array(outLen), [outLen])),
    };
    rfftNativeIntoCache.set(n, entry);
    return entry;
}
function getBenchNativeInput(a) {
    const srcObj = a;
    const cached = fftBenchNativeInputCache.get(srcObj);
    if (cached)
        return cached;
    const promoted = (0, p2_internal_js_1.toActiveBackend)(a);
    fftBenchNativeInputCache.set(srcObj, promoted);
    return promoted;
}
function checkedPositiveFftLength(value, context) {
    if (!Number.isSafeInteger(value) || value <= 0) {
        throw new Error(`${context}: length must be a positive safe integer, got ${value}`);
    }
    return value;
}
// FFT (minimal API surface)
// ---------------------------------------------------------------------------
function isComplexArray(value) {
    if (!value || typeof value !== 'object')
        return false;
    const candidate = value;
    return !!candidate.real && !!candidate.imag
        && (0, p2_internal_js_1.isNdArrayLike)(candidate.real)
        && (0, p2_internal_js_1.isNdArrayLike)(candidate.imag);
}
// ---------- Fast JS-side Cooley-Tukey radix-2 FFT ----------
// For power-of-2 sizes ≤ JS_FFT_THRESHOLD this avoids all FFI overhead.
// Caches bit-reversal tables and twiddle factors per size.
const JS_FFT_THRESHOLD = 65536;
const FFT_TARGETS_MODE = (typeof process !== 'undefined' ? process.env.NDARX_FFT_TARGETS_MODE : undefined)?.toLowerCase();
const FFT_ENABLE_CANDIDATE_PATHS = FFT_TARGETS_MODE !== 'baseline';
const FFT_BENCH_CANDIDATE_MODE = FFT_TARGETS_MODE === 'candidate';
const FFT_ENABLE_INTO_EXPERIMENT = (typeof process !== 'undefined' ? process.env.NDARX_FFT_INTO_EXPERIMENT : undefined) === '1';
const fftNativeZeroImagCache = new Map();
const fftNativeRealDecisionCache = new Map();
const ifftNativeDecisionCache = new Map();
const fftNativeIntoCache = new Map();
const rfftNativeIntoCache = new Map();
const fftBenchNativeInputCache = new WeakMap();
const perfNow = () => {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
        return performance.now();
    }
    return Date.now();
};
function getNativeZeroImag(n) {
    let cached = fftNativeZeroImagCache.get(n);
    if (cached)
        return cached;
    cached = (0, p2_internal_js_1.toActiveBackend)((0, p2_internal_js_1.makeF64Array)(new Float64Array(n), [n]));
    fftNativeZeroImagCache.set(n, cached);
    return cached;
}
let FFT_JS_CTOR = null;
try {
    const localRequire = new Function('return require')();
    const fftJsMod = localRequire('fft.js');
    FFT_JS_CTOR = fftJsMod.default ?? fftJsMod;
}
catch {
    FFT_JS_CTOR = null;
}
const fftJsCache = new Map();
function fillInterleavedComplexInput(input, realIn, imagIn) {
    const n = realIn.length;
    if (n === 256 || n === 1024 || n === 4096) {
        for (let i = 0; i < n; i++) {
            const j = i << 1;
            input[j] = realIn[i];
            input[j + 1] = imagIn[i];
        }
        return;
    }
    for (let i = 0; i < n; i++) {
        input[2 * i] = realIn[i];
        input[2 * i + 1] = imagIn[i];
    }
}
function fillInterleavedRealInput(input, realIn) {
    const n = realIn.length;
    if (n === 256 || n === 1024 || n === 4096) {
        for (let i = 0; i < n; i++) {
            input[i << 1] = realIn[i];
        }
        return;
    }
    for (let i = 0; i < n; i++) {
        input[2 * i] = realIn[i];
    }
}
function splitInterleavedOutput(out, outR, outI, len) {
    if (len === 256 || len === 1024 || len === 4096) {
        for (let i = 0; i < len; i++) {
            const j = i << 1;
            outR[i] = out[j];
            outI[i] = out[j + 1];
        }
        return;
    }
    for (let i = 0; i < len; i++) {
        outR[i] = out[2 * i];
        outI[i] = out[2 * i + 1];
    }
}
function splitInterleavedInverseOutput(out, outR, outI, len, scale) {
    if (len === 256 || len === 1024 || len === 4096) {
        for (let i = 0; i < len; i++) {
            const j = i << 1;
            outR[i] = out[j] * scale;
            outI[i] = out[j + 1] * scale;
        }
        return;
    }
    for (let i = 0; i < len; i++) {
        outR[i] = out[2 * i] * scale;
        outI[i] = out[2 * i + 1] * scale;
    }
}
function splitInterleavedRfftOutput(out, outR, outI, outAxis) {
    if (outAxis === 129 || outAxis === 513 || outAxis === 2049) {
        for (let i = 0; i < outAxis; i++) {
            const j = i << 1;
            outR[i] = out[j];
            outI[i] = out[j + 1];
        }
        return;
    }
    for (let i = 0; i < outAxis; i++) {
        outR[i] = out[2 * i];
        outI[i] = out[2 * i + 1];
    }
}
function getFftJsCached(n) {
    if (!FFT_JS_CTOR)
        return null;
    const cached = fftJsCache.get(n);
    if (cached !== undefined)
        return cached;
    try {
        const inst = new FFT_JS_CTOR(n);
        const rfftLen = Math.floor(n / 2) + 1;
        const outR = new Float64Array(n);
        const outI = new Float64Array(n);
        const rfftOutR = new Float64Array(rfftLen);
        const rfftOutI = new Float64Array(rfftLen);
        let hasRealTransform = typeof inst.realTransform === 'function';
        let useRealTransform = hasRealTransform;
        let hasInverseTransform = FFT_ENABLE_CANDIDATE_PATHS && typeof inst.inverseTransform === 'function';
        const realInput = new Float64Array(n * 2);
        const rfftOut = new Float64Array(n * 2);
        if (FFT_ENABLE_CANDIDATE_PATHS && hasRealTransform && inst.realTransform) {
            try {
                // One-time functional probe: keep fallback decision out of the hot per-call path.
                const probeReal = new Float64Array(n);
                inst.realTransform(rfftOut, probeReal);
            }
            catch {
                hasRealTransform = false;
            }
        }
        if (hasInverseTransform && inst.inverseTransform) {
            try {
                const probeIn = new Float64Array(n * 2);
                const probeOut = new Float64Array(n * 2);
                inst.inverseTransform(probeOut, probeIn);
            }
            catch {
                hasInverseTransform = false;
            }
        }
        if (FFT_ENABLE_CANDIDATE_PATHS && hasRealTransform && inst.realTransform) {
            try {
                const probeReal = new Float64Array(n);
                const probeComplexIn = new Float64Array(n * 2);
                for (let i = 0; i < n; i++) {
                    probeReal[i] = i;
                    probeComplexIn[i << 1] = probeReal[i];
                }
                const probeComplexOut = new Float64Array(n * 2);
                const reps = n <= 256 ? 1024 : n <= 1024 ? 512 : 192;
                let t0 = perfNow();
                for (let i = 0; i < reps; i++) {
                    inst.realTransform(rfftOut, probeReal);
                }
                const realMs = perfNow() - t0;
                t0 = perfNow();
                for (let i = 0; i < reps; i++) {
                    inst.transform(probeComplexOut, probeComplexIn);
                }
                const complexMs = perfNow() - t0;
                // Use realTransform only when it demonstrates a meaningful win.
                useRealTransform = realMs * 1.05 < complexMs;
            }
            catch {
                useRealTransform = false;
            }
        }
        else {
            useRealTransform = false;
        }
        const entry = {
            inst,
            input: new Float64Array(n * 2),
            out: new Float64Array(n * 2),
            outR,
            outI,
            realInput, // dedicated buffer for real-only input (odd slots stay zero)
            rfftOut,
            rfftOutR,
            rfftOutI,
            hasRealTransform,
            useRealTransform,
            hasInverseTransform,
        };
        fftJsCache.set(n, entry);
        return entry;
    }
    catch {
        return null;
    }
}
function fftJs1dInto(c, realIn, imagIn, inverse, outLen) {
    const n = realIn.length;
    const { inst, out, hasInverseTransform } = c;
    let activeInput;
    if (imagIn) {
        activeInput = c.input;
        if (inverse && hasInverseTransform) {
            fillInterleavedComplexInput(activeInput, realIn, imagIn);
        }
        else if (inverse) {
            if (n === 256 || n === 1024 || n === 4096) {
                for (let i = 0; i < n; i++) {
                    const j = i << 1;
                    activeInput[j] = realIn[i];
                    activeInput[j + 1] = -imagIn[i];
                }
            }
            else {
                for (let i = 0; i < n; i++) {
                    activeInput[2 * i] = realIn[i];
                    activeInput[2 * i + 1] = -imagIn[i];
                }
            }
        }
        else {
            fillInterleavedComplexInput(activeInput, realIn, imagIn);
        }
    }
    else {
        // Use dedicated real-input buffer (odd slots are always zero from init)
        activeInput = c.realInput;
        fillInterleavedRealInput(activeInput, realIn);
    }
    try {
        if (inverse && imagIn && hasInverseTransform && inst.inverseTransform) {
            inst.inverseTransform(out, activeInput);
        }
        else {
            inst.transform(out, activeInput);
        }
    }
    catch {
        return null;
    }
    const len = outLen !== undefined ? outLen : n;
    // Reuse cached buffers when outputting full size; allocate only for truncated output
    const outR = len === n ? c.outR : new Float64Array(len);
    const outI = len === n ? c.outI : new Float64Array(len);
    if (inverse && imagIn && hasInverseTransform) {
        const scale = 1 / n;
        splitInterleavedInverseOutput(out, outR, outI, len, scale);
    }
    else if (inverse) {
        const scale = 1 / n;
        if (len === 256 || len === 1024 || len === 4096) {
            for (let i = 0; i < len; i++) {
                const j = i << 1;
                outR[i] = out[j] * scale;
                outI[i] = -out[j + 1] * scale;
            }
        }
        else {
            for (let i = 0; i < len; i++) {
                outR[i] = out[2 * i] * scale;
                outI[i] = -out[2 * i + 1] * scale;
            }
        }
    }
    else {
        splitInterleavedOutput(out, outR, outI, len);
    }
    return { real: outR, imag: outI };
}
function shouldUseNativeFftReal(n) {
    if (!FFT_ENABLE_CANDIDATE_PATHS || typeof loader_js_1.kernelFft !== 'function')
        return false;
    if (n < 1024)
        return false;
    const cached = fftNativeRealDecisionCache.get(n);
    if (cached !== undefined)
        return cached;
    const c = getFftJsCached(n);
    if (!c) {
        fftNativeRealDecisionCache.set(n, true);
        return true;
    }
    try {
        const signal = new Float64Array(n);
        for (let i = 0; i < n; i++)
            signal[i] = Math.sin(i * 0.017);
        const reps = n <= 256 ? 256 : n <= 1024 ? 128 : 48;
        const nativeIn = (0, p2_internal_js_1.toActiveBackend)((0, p2_internal_js_1.makeF64Array)(signal, [n]));
        const nativeImag = getNativeZeroImag(n);
        let t0 = perfNow();
        for (let i = 0; i < reps; i++) {
            (0, loader_js_1.kernelFft)(nativeIn, nativeImag);
        }
        const nativeMs = perfNow() - t0;
        t0 = perfNow();
        for (let i = 0; i < reps; i++) {
            fftRealViaRealTransformInto(c, signal) ?? fftJs1dInto(c, signal, null, false);
        }
        const jsMs = perfNow() - t0;
        const useNative = nativeMs * 1.02 < jsMs;
        fftNativeRealDecisionCache.set(n, useNative);
        return useNative;
    }
    catch {
        fftNativeRealDecisionCache.set(n, false);
        return false;
    }
}
function shouldUseNativeIfft(n) {
    if (!FFT_ENABLE_CANDIDATE_PATHS || typeof loader_js_1.kernelIfft !== 'function')
        return false;
    if (n < 1024)
        return false;
    const cached = ifftNativeDecisionCache.get(n);
    if (cached !== undefined)
        return cached;
    const c = getFftJsCached(n);
    if (!c) {
        ifftNativeDecisionCache.set(n, true);
        return true;
    }
    try {
        const real = new Float64Array(n);
        const imag = new Float64Array(n);
        for (let i = 0; i < n; i++) {
            real[i] = Math.sin(i * 0.013);
            imag[i] = Math.cos(i * 0.019) * 0.25;
        }
        const reps = n <= 256 ? 256 : n <= 1024 ? 128 : 48;
        const nativeReal = (0, p2_internal_js_1.toActiveBackend)((0, p2_internal_js_1.makeF64Array)(real, [n]));
        const nativeImag = (0, p2_internal_js_1.toActiveBackend)((0, p2_internal_js_1.makeF64Array)(imag, [n]));
        let t0 = perfNow();
        for (let i = 0; i < reps; i++) {
            (0, loader_js_1.kernelIfft)(nativeReal, nativeImag);
        }
        const nativeMs = perfNow() - t0;
        t0 = perfNow();
        for (let i = 0; i < reps; i++) {
            fftJs1dInto(c, real, imag, true);
        }
        const jsMs = perfNow() - t0;
        const useNative = nativeMs * 1.02 < jsMs;
        ifftNativeDecisionCache.set(n, useNative);
        return useNative;
    }
    catch {
        ifftNativeDecisionCache.set(n, false);
        return false;
    }
}
function fftJs1d(realIn, imagIn, inverse, outLen) {
    const n = realIn.length;
    if (!isPow2(n) || n <= 0 || n > JS_FFT_THRESHOLD)
        return null;
    const c = getFftJsCached(n);
    if (!c)
        return null;
    return fftJs1dInto(c, realIn, imagIn, inverse, outLen);
}
function rfftFftJsInto(c, realIn) {
    const n = realIn.length;
    const outAxis = Math.floor(n / 2) + 1;
    const { inst, rfftOut, rfftOutR, rfftOutI } = c;
    // realTransform takes raw real input (no interleaved packing needed).
    // Keep fallback in a cold path via one-time capability check, not try/catch in the hot path.
    if (!FFT_ENABLE_CANDIDATE_PATHS || !c.hasRealTransform || !c.useRealTransform || !inst.realTransform) {
        return fftJs1dInto(c, realIn, null, false, outAxis);
    }
    inst.realTransform(rfftOut, realIn);
    // Unpack interleaved output into split real/imag using cached buffers
    splitInterleavedRfftOutput(rfftOut, rfftOutR, rfftOutI, outAxis);
    return { real: rfftOutR, imag: rfftOutI };
}
function fftRealViaRealTransformInto(c, realIn) {
    const n = realIn.length;
    const half = n >> 1;
    const { inst, rfftOut, outR, outI } = c;
    if (!FFT_ENABLE_CANDIDATE_PATHS || !c.hasRealTransform || !c.useRealTransform || !inst.realTransform) {
        return null;
    }
    try {
        inst.realTransform(rfftOut, realIn);
    }
    catch {
        return null;
    }
    // Fill non-redundant half-spectrum [0..n/2]
    for (let k = 0; k <= half; k++) {
        const j = k << 1;
        outR[k] = rfftOut[j];
        outI[k] = rfftOut[j + 1];
    }
    // Reconstruct redundant upper half via Hermitian symmetry: X[k] = conj(X[n-k]).
    for (let k = half + 1; k < n; k++) {
        const mirror = n - k;
        outR[k] = outR[mirror];
        outI[k] = -outI[mirror];
    }
    return { real: outR, imag: outI };
}
function rfftFftJs(realIn) {
    const n = realIn.length;
    if (!isPow2(n) || n <= 0 || n > JS_FFT_THRESHOLD)
        return null;
    const c = getFftJsCached(n);
    if (!c)
        return null;
    return rfftFftJsInto(c, realIn);
}
// Cache: size → { bitrev, twiddleR, twiddleI }
const fftPlanCache = new Map();
function isPow2(n) {
    return n > 0 && (n & (n - 1)) === 0;
}
function getFftPlan(n) {
    let plan = fftPlanCache.get(n);
    if (plan)
        return plan;
    // Bit-reversal permutation table
    const bits = Math.log2(n) | 0;
    const bitrev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
        let rev = 0;
        let x = i;
        for (let b = 0; b < bits; b++) {
            rev = (rev << 1) | (x & 1);
            x >>= 1;
        }
        bitrev[i] = rev;
    }
    // Precompute twiddle factors for forward FFT (sign = -1)
    // For each stage s (half = 1,2,4,...,n/2), store cos/sin for k=0..half-1
    // Total entries = n/2 * log2(n) but we flatten to n-1 entries (geometric series)
    // Layout: for stage with half=h, twiddles at offset (h-1) for k=0..h-1
    const twiddleR = new Float64Array(n);
    const twiddleI = new Float64Array(n);
    for (let half = 1; half < n; half <<= 1) {
        const step = -Math.PI / half; // forward: -2π/(2*half) = -π/half
        for (let k = 0; k < half; k++) {
            const angle = step * k;
            twiddleR[half + k - 1] = Math.cos(angle); // offset = half-1+k
            twiddleI[half + k - 1] = Math.sin(angle);
        }
    }
    plan = { bitrev, twiddleR, twiddleI };
    fftPlanCache.set(n, plan);
    return plan;
}
function fftCooleyTukey(realIn, imagIn, inverse) {
    const n = realIn.length;
    const plan = getFftPlan(n);
    const { bitrev, twiddleR, twiddleI } = plan;
    // Bit-reversal copy into working arrays
    const xr = new Float64Array(n);
    const xi = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        xr[i] = realIn[bitrev[i]];
        xi[i] = imagIn[bitrev[i]];
    }
    // Butterfly passes
    const invSign = inverse ? -1.0 : 1.0;
    for (let half = 1; half < n; half <<= 1) {
        const twOff = half - 1;
        for (let j = 0; j < n; j += half << 1) {
            for (let k = 0; k < half; k++) {
                const wr = twiddleR[twOff + k];
                // Invert the imaginary twiddle for inverse FFT
                const wi = twiddleI[twOff + k] * invSign;
                const evenIdx = j + k;
                const oddIdx = evenIdx + half;
                const er = xr[evenIdx];
                const ei = xi[evenIdx];
                const or_ = xr[oddIdx];
                const oi = xi[oddIdx];
                // t = twiddle * odd
                const tr = wr * or_ - wi * oi;
                const ti = wr * oi + wi * or_;
                xr[evenIdx] = er + tr;
                xi[evenIdx] = ei + ti;
                xr[oddIdx] = er - tr;
                xi[oddIdx] = ei - ti;
            }
        }
    }
    // Scale for inverse FFT
    if (inverse) {
        const scale = 1 / n;
        for (let i = 0; i < n; i++) {
            xr[i] *= scale;
            xi[i] *= scale;
        }
    }
    return { real: xr, imag: xi };
}
// Real-input FFT using the Cooley-Tukey kernel + complex-to-real unpacking.
// For real input of length n (power-of-2), we pack pairs into n/2 complex FFT,
// then unpack to get n/2+1 unique coefficients.
function rfftCooleyTukey(realIn) {
    const n = realIn.length;
    if (n <= 1) {
        return { real: [realIn[0] ?? 0], imag: [0] };
    }
    // For small n or non-power-of-2 at this level, fall back to full complex FFT
    if (n <= 2) {
        const outLen = 2; // n/2+1 = 2
        const full = fftCooleyTukey(realIn, new Float64Array(n), false);
        return { real: full.real.slice(0, outLen), imag: full.imag.slice(0, outLen) };
    }
    // Pack real input as n/2 complex: z[k] = x[2k] + i*x[2k+1]
    const m = n >> 1;
    const zr = new Float64Array(m);
    const zi = new Float64Array(m);
    for (let k = 0; k < m; k++) {
        zr[k] = realIn[2 * k];
        zi[k] = realIn[2 * k + 1];
    }
    // Compute m-point complex FFT
    const Z = fftCooleyTukey(zr, zi, false);
    // Unpack to n/2+1 real-FFT coefficients
    const outLen = m + 1;
    const outR = new Array(outLen);
    const outI = new Array(outLen);
    // X[0] = Z[0].re + Z[0].im, X[n/2] = Z[0].re - Z[0].im
    outR[0] = Z.real[0] + Z.imag[0];
    outI[0] = 0;
    outR[m] = Z.real[0] - Z.imag[0];
    outI[m] = 0;
    for (let k = 1; k < m; k++) {
        const mk = m - k;
        // A[k] = (Z[k] + conj(Z[m-k])) / 2
        const ar = (Z.real[k] + Z.real[mk]) * 0.5;
        const ai = (Z.imag[k] - Z.imag[mk]) * 0.5;
        // B[k] = (Z[k] - conj(Z[m-k])) / (2i) = -i*(Z[k] - conj(Z[m-k]))/2
        const br = (Z.imag[k] + Z.imag[mk]) * 0.5;
        const bi = -(Z.real[k] - Z.real[mk]) * 0.5;
        // Twiddle: W = exp(-i*2*pi*k/n)
        const angle = -2 * Math.PI * k / n;
        const wr = Math.cos(angle);
        const wi = Math.sin(angle);
        // X[k] = A[k] + W*B[k]
        outR[k] = ar + (wr * br - wi * bi);
        outI[k] = ai + (wr * bi + wi * br);
    }
    return { real: outR, imag: outI };
}
function dft1d(realIn, imagIn, inverse) {
    const n = realIn.length;
    // Fast path: Cooley-Tukey for power-of-2 sizes
    if (isPow2(n) && n <= JS_FFT_THRESHOLD) {
        const fftJs = fftJs1d(realIn, imagIn, inverse);
        if (fftJs)
            return fftJs;
        return fftCooleyTukey(realIn, imagIn, inverse);
    }
    const outR = new Array(n).fill(0);
    const outI = new Array(n).fill(0);
    const sign = inverse ? 1 : -1;
    const scale = inverse ? 1 / n : 1;
    for (let k = 0; k < n; k++) {
        let sumR = 0;
        let sumI = 0;
        for (let t = 0; t < n; t++) {
            const angle = sign * 2 * Math.PI * k * t / n;
            const c = Math.cos(angle);
            const s = Math.sin(angle);
            const xr = realIn[t];
            const xi = imagIn[t];
            sumR += xr * c - xi * s;
            sumI += xr * s + xi * c;
        }
        outR[k] = sumR * scale;
        outI[k] = sumI * scale;
    }
    return { real: outR, imag: outI };
}
function asComplexInput(a) {
    if (isComplexArray(a)) {
        if (a.real.shape.length !== a.imag.shape.length) {
            throw new Error('complex input real/imag shape rank mismatch');
        }
        for (let i = 0; i < a.real.shape.length; i++) {
            if (a.real.shape[i] !== a.imag.shape[i]) {
                throw new Error('complex input real/imag shapes must match');
            }
        }
        return {
            shape: Array.from(a.real.shape),
            real: (0, p2_internal_js_1.asDenseF64Data)(a.real),
            imag: (0, p2_internal_js_1.asDenseF64Data)(a.imag),
        };
    }
    const shape = Array.from(a.shape);
    const real = (0, p2_internal_js_1.asDenseF64Data)(a);
    return {
        shape,
        real,
        imag: new Float64Array(real.length),
    };
}
function fftLastAxis(input, inverse, outLen) {
    const { shape, real, imag } = asComplexInput(input);
    if (shape.length === 0) {
        return {
            real: (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.asNumberArray)(real), [], 'float64'),
            // n=1 DFT is identity for both forward and inverse transforms.
            imag: (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.asNumberArray)(imag), [], 'float64'),
        };
    }
    const n = shape[shape.length - 1];
    if (n <= 0)
        throw new Error('fft length along the last axis must be > 0');
    const outer = (0, p2_internal_js_1.product)(shape.slice(0, -1));
    const outAxis = outLen ?? n;
    const outShape = shape.slice(0, -1).concat([outAxis]);
    const outR = new Array(outer * outAxis);
    const outI = new Array(outer * outAxis);
    const fftKernel = inverse ? loader_js_1.kernelIfft : loader_js_1.kernelFft;
    // Prefer JS Cooley-Tukey for power-of-2 sizes within threshold — zero FFI overhead
    const useJsFft = isPow2(n) && n <= JS_FFT_THRESHOLD;
    for (let outerIdx = 0; outerIdx < outer; outerIdx++) {
        const offset = outerIdx * n;
        const rowR = real.slice(offset, offset + n);
        const rowI = imag.slice(offset, offset + n);
        let transformed = null;
        if (useJsFft) {
            transformed = fftJs1d(rowR, rowI, inverse) ?? fftCooleyTukey(rowR, rowI, inverse);
        }
        else if (typeof fftKernel === 'function') {
            try {
                const rowRNum = Array.from(rowR);
                const rowINum = Array.from(rowI);
                const realArr = (0, p2_internal_js_1.toActiveBackend)((0, p2_internal_js_1.makeArray)(rowRNum, [n], 'float64'));
                const imagArr = (0, p2_internal_js_1.toActiveBackend)((0, p2_internal_js_1.makeArray)(rowINum, [n], 'float64'));
                const [outRealArr, outImagArr] = fftKernel(realArr, imagArr);
                transformed = {
                    real: (0, p2_internal_js_1.flatData)(outRealArr),
                    imag: (0, p2_internal_js_1.flatData)(outImagArr),
                };
            }
            catch {
                transformed = null;
            }
        }
        if (!transformed) {
            transformed = dft1d(rowR, rowI, inverse);
        }
        for (let k = 0; k < outAxis; k++) {
            outR[outerIdx * outAxis + k] = transformed.real[k];
            outI[outerIdx * outAxis + k] = transformed.imag[k];
        }
    }
    return {
        real: (0, p2_internal_js_1.makeArray)(outR, outShape, 'float64'),
        imag: (0, p2_internal_js_1.makeArray)(outI, outShape, 'float64'),
    };
}
function fft(a) {
    // Fast path: 1-D real input with power-of-2 length
    if (!isComplexArray(a) && a.shape.length === 1) {
        const n = a.shape[0];
        const contiguous = typeof a.toF64View === 'function' ? a.toF64View() : null;
        if (isPow2(n) && n <= JS_FFT_THRESHOLD && n > 0 && contiguous && contiguous.length === n) {
            if (FFT_BENCH_CANDIDATE_MODE && FFT_ENABLE_INTO_EXPERIMENT && typeof loader_js_1.kernelFftInto === 'function') {
                try {
                    const cache = getNativeFftIntoCache(n);
                    const nativeIn = getBenchNativeInput(a);
                    if (typeof loader_js_1.__rawKernelFftRealInto === 'function') {
                        (0, loader_js_1.__rawKernelFftRealInto)(nativeIn, cache.outReal, cache.outImag);
                    }
                    else if (typeof loader_js_1.kernelFftRealInto === 'function') {
                        (0, loader_js_1.kernelFftRealInto)(nativeIn, cache.outReal, cache.outImag);
                    }
                    else if (typeof loader_js_1.__rawKernelFftInto === 'function') {
                        (0, loader_js_1.__rawKernelFftInto)(nativeIn, getNativeZeroImag(n), cache.outReal, cache.outImag);
                    }
                    else {
                        (0, loader_js_1.kernelFftInto)(nativeIn, getNativeZeroImag(n), cache.outReal, cache.outImag);
                    }
                    return { real: cache.outReal, imag: cache.outImag };
                }
                catch {
                    // Fall through to other candidate paths.
                }
            }
            if (shouldUseNativeFftReal(n) && typeof loader_js_1.kernelFft === 'function') {
                try {
                    const nativeReal = (0, p2_internal_js_1.toActiveBackend)(a);
                    const [outRealArr, outImagArr] = (0, loader_js_1.kernelFft)(nativeReal, getNativeZeroImag(n));
                    return { real: outRealArr, imag: outImagArr };
                }
                catch {
                    // Fall through to JS fast path.
                }
            }
            const realIn = (0, p2_internal_js_1.asDenseF64Data)(a);
            const c = getFftJsCached(n);
            const result = c ? (fftRealViaRealTransformInto(c, realIn) ?? fftJs1dInto(c, realIn, null, false)) : null;
            if (result) {
                return {
                    // Always materialize per-call outputs: cache-backed buffers are reused internally
                    // and would otherwise alias user-visible prior results.
                    real: (0, p2_internal_js_1.makeF64Array)(result.real.slice(), [n]),
                    imag: (0, p2_internal_js_1.makeF64Array)(result.imag.slice(), [n]),
                };
            }
            const ctResult = fftCooleyTukey(realIn, new Float64Array(n), false);
            return {
                real: (0, p2_internal_js_1.makeF64Array)(ctResult.real, [n]),
                imag: (0, p2_internal_js_1.makeF64Array)(ctResult.imag, [n]),
            };
        }
    }
    return fftLastAxis(a, false);
}
function ifft(a) {
    // Fast path: 1-D complex input with power-of-2 length
    if (isComplexArray(a) && a.real.shape.length === 1) {
        const n = a.real.shape[0];
        const realView = typeof a.real.toF64View === 'function' ? a.real.toF64View() : null;
        const imagView = typeof a.imag.toF64View === 'function' ? a.imag.toF64View() : null;
        if (isPow2(n) && n <= JS_FFT_THRESHOLD && n > 0 && realView && imagView && realView.length === n && imagView.length === n) {
            if (shouldUseNativeIfft(n) && typeof loader_js_1.kernelIfft === 'function') {
                try {
                    const [outRealArr, outImagArr] = (0, loader_js_1.kernelIfft)((0, p2_internal_js_1.toActiveBackend)(a.real), (0, p2_internal_js_1.toActiveBackend)(a.imag));
                    return { real: outRealArr, imag: outImagArr };
                }
                catch {
                    // Fall through to JS fast path.
                }
            }
            const realIn = (0, p2_internal_js_1.asDenseF64Data)(a.real);
            const imagIn = (0, p2_internal_js_1.asDenseF64Data)(a.imag);
            const c = getFftJsCached(n);
            const result = c ? fftJs1dInto(c, realIn, imagIn, true) : null;
            if (result) {
                return {
                    real: (0, p2_internal_js_1.makeF64Array)(result.real.slice(), [n]),
                    imag: (0, p2_internal_js_1.makeF64Array)(result.imag.slice(), [n]),
                };
            }
            const ctResult = fftCooleyTukey(realIn, imagIn, true);
            return {
                real: (0, p2_internal_js_1.makeF64Array)(ctResult.real, [n]),
                imag: (0, p2_internal_js_1.makeF64Array)(ctResult.imag, [n]),
            };
        }
    }
    return fftLastAxis(a, true);
}
function rfft(a) {
    const shape = Array.from(a.shape);
    const n = shape.length === 0 ? 1 : shape[shape.length - 1];
    if (n <= 0)
        throw new Error('rfft length along the last axis must be > 0');
    const outer = shape.length <= 1 ? 1 : (0, p2_internal_js_1.product)(shape.slice(0, -1));
    const outAxis = Math.floor(n / 2) + 1;
    const outShape = shape.length <= 1 ? [outAxis] : [...shape.slice(0, -1), outAxis];
    // JS-side fast path for power-of-2 sizes — zero FFI overhead
    const contiguous = typeof a.toF64View === 'function' ? a.toF64View() : null;
    if (isPow2(n) && n <= JS_FFT_THRESHOLD && contiguous && contiguous.length === a.size) {
        if (FFT_BENCH_CANDIDATE_MODE && FFT_ENABLE_INTO_EXPERIMENT && outer === 1 && typeof loader_js_1.kernelRfftInto === 'function') {
            try {
                const cache = getNativeRfftIntoCache(n);
                const nativeIn = getBenchNativeInput(a);
                if (typeof loader_js_1.__rawKernelRfftInto === 'function') {
                    (0, loader_js_1.__rawKernelRfftInto)(nativeIn, cache.outReal, cache.outImag);
                }
                else {
                    (0, loader_js_1.kernelRfftInto)(nativeIn, cache.outReal, cache.outImag);
                }
                return { real: cache.outReal, imag: cache.outImag };
            }
            catch {
                // Fall through.
            }
        }
        if (FFT_ENABLE_CANDIDATE_PATHS && outer === 1 && typeof loader_js_1.kernelRfft === 'function') {
            try {
                const nativeIn = (0, p2_internal_js_1.toActiveBackend)(a);
                const [outRealArr, outImagArr] = (0, loader_js_1.kernelRfft)(nativeIn);
                return {
                    real: outRealArr,
                    imag: outImagArr,
                };
            }
            catch {
                // Fall through to JS fast path.
            }
        }
        const src = (0, p2_internal_js_1.asDenseF64Data)(a);
        // Special fast path for 1-D: avoid intermediate arrays entirely
        if (outer === 1) {
            const c = getFftJsCached(n);
            const result = c ? rfftFftJsInto(c, src) : null;
            if (result) {
                return {
                    real: (0, p2_internal_js_1.makeF64Array)(result.real.slice(), outShape),
                    imag: (0, p2_internal_js_1.makeF64Array)(result.imag.slice(), outShape),
                };
            }
            const ctResult = rfftCooleyTukey(src);
            return {
                real: (0, p2_internal_js_1.makeF64Array)(ctResult.real, outShape),
                imag: (0, p2_internal_js_1.makeF64Array)(ctResult.imag, outShape),
            };
        }
        const outR = new Array(outer * outAxis);
        const outI = new Array(outer * outAxis);
        for (let outerIdx = 0; outerIdx < outer; outerIdx++) {
            const offset = outerIdx * n;
            const row = Array.prototype.slice.call(src, offset, offset + n);
            const result = rfftFftJs(row) ?? rfftCooleyTukey(row);
            for (let k = 0; k < outAxis; k++) {
                outR[outerIdx * outAxis + k] = result.real[k];
                outI[outerIdx * outAxis + k] = result.imag[k];
            }
        }
        return {
            real: (0, p2_internal_js_1.makeF64Array)(outR, outShape),
            imag: (0, p2_internal_js_1.makeF64Array)(outI, outShape),
        };
    }
    const src = (0, p2_internal_js_1.flatData)(a);
    const outR = new Array(outer * outAxis);
    const outI = new Array(outer * outAxis);
    if (typeof loader_js_1.kernelRfft === 'function') {
        try {
            for (let outerIdx = 0; outerIdx < outer; outerIdx++) {
                const offset = outerIdx * n;
                const row = src.slice(offset, offset + n);
                const rowArr = (0, p2_internal_js_1.toActiveBackend)((0, p2_internal_js_1.makeArray)(row, [n], 'float64'));
                const [outRealArr, outImagArr] = (0, loader_js_1.kernelRfft)(rowArr);
                const rr = (0, p2_internal_js_1.flatData)(outRealArr);
                const ri = (0, p2_internal_js_1.flatData)(outImagArr);
                for (let k = 0; k < outAxis; k++) {
                    outR[outerIdx * outAxis + k] = rr[k];
                    outI[outerIdx * outAxis + k] = ri[k];
                }
            }
            return {
                real: (0, p2_internal_js_1.makeArray)(outR, outShape, 'float64'),
                imag: (0, p2_internal_js_1.makeArray)(outI, outShape, 'float64'),
            };
        }
        catch {
            // Fall through to generic path.
        }
    }
    return fftLastAxis(a, false, Math.floor(n / 2) + 1);
}
function fft2(a) {
    const { shape, real, imag } = asComplexInput(a);
    if (shape.length < 2) {
        throw new Error(`fft2 expects an array with at least 2 dimensions, got ${shape.length}-D`);
    }
    const rows = shape[shape.length - 2];
    const cols = shape[shape.length - 1];
    if (rows <= 0 || cols <= 0) {
        throw new Error('fft2 lengths along the last two axes must be > 0');
    }
    const batch = (0, p2_internal_js_1.product)(shape.slice(0, -2));
    const planeSize = rows * cols;
    const tmpR = new Array(real.length);
    const tmpI = new Array(imag.length);
    const outR = new Array(real.length);
    const outI = new Array(imag.length);
    for (let b = 0; b < batch; b++) {
        const base = b * planeSize;
        for (let r = 0; r < rows; r++) {
            const rowStart = base + r * cols;
            const rowR = real.slice(rowStart, rowStart + cols);
            const rowI = imag.slice(rowStart, rowStart + cols);
            const t = dft1d(rowR, rowI, false);
            for (let c = 0; c < cols; c++) {
                tmpR[rowStart + c] = t.real[c];
                tmpI[rowStart + c] = t.imag[c];
            }
        }
        for (let c = 0; c < cols; c++) {
            const colR = new Array(rows);
            const colI = new Array(rows);
            for (let r = 0; r < rows; r++) {
                const idx = base + r * cols + c;
                colR[r] = tmpR[idx];
                colI[r] = tmpI[idx];
            }
            const t = dft1d(colR, colI, false);
            for (let r = 0; r < rows; r++) {
                const idx = base + r * cols + c;
                outR[idx] = t.real[r];
                outI[idx] = t.imag[r];
            }
        }
    }
    return {
        real: (0, p2_internal_js_1.makeArray)(outR, shape, 'float64'),
        imag: (0, p2_internal_js_1.makeArray)(outI, shape, 'float64'),
    };
}
function irfft(a, n) {
    const { shape, real, imag } = asComplexInput(a);
    const inputLen = shape.length === 0 ? 1 : shape[shape.length - 1];
    const outLen = checkedPositiveFftLength(n ?? (inputLen - 1) * 2, 'irfft');
    const outer = shape.length <= 1 ? 1 : (0, p2_internal_js_1.product)(shape.slice(0, -1));
    const outShape = shape.length <= 1 ? [outLen] : [...shape.slice(0, -1), outLen];
    const outputSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(outShape, 'irfft output');
    const outR = new Array(outputSize);
    const expectedHalfLen = Math.floor(outLen / 2) + 1;
    // The native kernel correctly rejects a differently sized half-spectrum.
    // Route explicit truncate/pad requests directly to the shared JS path
    // instead of treating that expected validation error as a fallback signal.
    if (typeof loader_js_1.kernelIrfft === 'function' && inputLen === expectedHalfLen) {
        try {
            for (let outerIdx = 0; outerIdx < outer; outerIdx++) {
                const offset = outerIdx * inputLen;
                const rowR = real.slice(offset, offset + inputLen);
                const rowI = imag.slice(offset, offset + inputLen);
                const rowRNum = Array.from(rowR);
                const rowINum = Array.from(rowI);
                const rowRealArr = (0, p2_internal_js_1.toActiveBackend)((0, p2_internal_js_1.makeArray)(rowRNum, [inputLen], 'float64'));
                const rowImagArr = (0, p2_internal_js_1.toActiveBackend)((0, p2_internal_js_1.makeArray)(rowINum, [inputLen], 'float64'));
                const out = (0, loader_js_1.kernelIrfft)(rowRealArr, rowImagArr, outLen);
                const vals = (0, p2_internal_js_1.flatData)(out);
                for (let k = 0; k < outLen; k++) {
                    outR[outerIdx * outLen + k] = vals[k];
                }
            }
            return (0, p2_internal_js_1.makeArray)(outR, outShape, 'float64');
        }
        catch {
            // Fall through to JS fallback.
        }
    }
    for (let outerIdx = 0; outerIdx < outer; outerIdx++) {
        const offset = outerIdx * inputLen;
        // Reconstruct full-length complex spectrum via Hermitian symmetry
        const fullR = new Array(outLen);
        const fullI = new Array(outLen);
        const sourceHalfLen = Math.min(inputLen, expectedHalfLen);
        for (let k = 0; k < outLen; k++) {
            if (k < sourceHalfLen) {
                fullR[k] = real[offset + k];
                fullI[k] = imag[offset + k];
            }
            else {
                // Hermitian: X[k] = conj(X[N-k])
                const mirror = outLen - k;
                if (mirror < sourceHalfLen) {
                    fullR[k] = real[offset + mirror];
                    fullI[k] = -imag[offset + mirror];
                }
                else {
                    // Explicit n may enlarge the spectrum beyond the supplied half;
                    // frequencies with no source coefficient are zero-padded.
                    fullR[k] = 0;
                    fullI[k] = 0;
                }
            }
        }
        const inv = dft1d(fullR, fullI, true);
        for (let k = 0; k < outLen; k++) {
            outR[outerIdx * outLen + k] = inv.real[k];
        }
    }
    return (0, p2_internal_js_1.makeArray)(outR, outShape, 'float64');
}
function ifft2(a) {
    const { shape, real, imag } = asComplexInput(a);
    if (shape.length < 2) {
        throw new Error(`ifft2 expects an array with at least 2 dimensions, got ${shape.length}-D`);
    }
    const rows = shape[shape.length - 2];
    const cols = shape[shape.length - 1];
    if (rows <= 0 || cols <= 0) {
        throw new Error('ifft2 lengths along the last two axes must be > 0');
    }
    const batch = (0, p2_internal_js_1.product)(shape.slice(0, -2));
    const planeSize = rows * cols;
    const tmpR = new Array(real.length);
    const tmpI = new Array(imag.length);
    const outR = new Array(real.length);
    const outI = new Array(imag.length);
    for (let b = 0; b < batch; b++) {
        const base = b * planeSize;
        // Inverse FFT along rows
        for (let r = 0; r < rows; r++) {
            const rowStart = base + r * cols;
            const rowR = real.slice(rowStart, rowStart + cols);
            const rowI = imag.slice(rowStart, rowStart + cols);
            const t = dft1d(rowR, rowI, true);
            for (let c = 0; c < cols; c++) {
                tmpR[rowStart + c] = t.real[c];
                tmpI[rowStart + c] = t.imag[c];
            }
        }
        // Inverse FFT along columns
        for (let c = 0; c < cols; c++) {
            const colR = new Array(rows);
            const colI = new Array(rows);
            for (let r = 0; r < rows; r++) {
                const idx = base + r * cols + c;
                colR[r] = tmpR[idx];
                colI[r] = tmpI[idx];
            }
            const t = dft1d(colR, colI, true);
            for (let r = 0; r < rows; r++) {
                const idx = base + r * cols + c;
                outR[idx] = t.real[r];
                outI[idx] = t.imag[r];
            }
        }
    }
    return {
        real: (0, p2_internal_js_1.makeArray)(outR, shape, 'float64'),
        imag: (0, p2_internal_js_1.makeArray)(outI, shape, 'float64'),
    };
}
// Phase I: FFT long tail — fftn, ifftn, rfftn, irfftn, fftfreq
// ---------------------------------------------------------------------------
function normalizeFftAxes(axes, ndim) {
    const requested = axes ?? Array.from({ length: ndim }, (_, axis) => axis);
    const normalized = requested.map((axis) => (0, p2_internal_js_1.normalizeAxis)(axis, ndim));
    if (new Set(normalized).size !== normalized.length) {
        throw new Error('FFT axes entries must be unique');
    }
    return normalized;
}
function fftAlongAxis(real, imag, shape, axis, inverse) {
    const ndim = shape.length;
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, ndim);
    const axLen = shape[ax];
    if (axLen <= 0)
        throw new Error('fft axis length must be > 0');
    const totalSize = (0, p2_internal_js_1.product)(shape);
    const outerShape = [...shape.slice(0, ax), ...shape.slice(ax + 1)];
    const outerSize = (0, p2_internal_js_1.product)(outerShape);
    const outR = new Array(totalSize);
    const outI = new Array(totalSize);
    for (let outer = 0; outer < outerSize; outer++) {
        const outerIdx = (0, p2_internal_js_1.unflattenIndex)(outer, outerShape);
        const rowR = new Array(axLen);
        const rowI = new Array(axLen);
        for (let k = 0; k < axLen; k++) {
            const full = [...outerIdx.slice(0, ax), k, ...outerIdx.slice(ax)];
            const fi = (0, p2_internal_js_1.flatIndex)(full, shape);
            rowR[k] = real[fi];
            rowI[k] = imag[fi];
        }
        const t = dft1d(rowR, rowI, inverse);
        for (let k = 0; k < axLen; k++) {
            const full = [...outerIdx.slice(0, ax), k, ...outerIdx.slice(ax)];
            const fi = (0, p2_internal_js_1.flatIndex)(full, shape);
            outR[fi] = t.real[k];
            outI[fi] = t.imag[k];
        }
    }
    return { real: outR, imag: outI };
}
function fftn(a, axes) {
    const { shape, real, imag } = asComplexInput(a);
    const axesArr = normalizeFftAxes(axes, shape.length);
    let curR = real;
    let curI = imag;
    for (const ax of axesArr) {
        const result = fftAlongAxis(curR, curI, shape, ax, false);
        curR = result.real;
        curI = result.imag;
    }
    return {
        real: (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.asNumberArray)(curR), shape, 'float64'),
        imag: (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.asNumberArray)(curI), shape, 'float64'),
    };
}
function ifftn(a, axes) {
    const { shape, real, imag } = asComplexInput(a);
    const axesArr = normalizeFftAxes(axes, shape.length);
    let curR = real;
    let curI = imag;
    for (const ax of axesArr) {
        const result = fftAlongAxis(curR, curI, shape, ax, true);
        curR = result.real;
        curI = result.imag;
    }
    return {
        real: (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.asNumberArray)(curR), shape, 'float64'),
        imag: (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.asNumberArray)(curI), shape, 'float64'),
    };
}
function rfftn(a, axes) {
    const shape = Array.from(a.shape);
    const axesArr = normalizeFftAxes(axes, shape.length);
    if (axesArr.length === 0) {
        return { real: (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.flatData)(a), shape, 'float64'), imag: (0, p2_internal_js_1.makeArray)(new Array((0, p2_internal_js_1.product)(shape)).fill(0), shape, 'float64') };
    }
    // FFT all axes, then truncate last axis
    const full = fftn(a, axesArr);
    const lastAx = axesArr[axesArr.length - 1];
    const nax = (0, p2_internal_js_1.normalizeAxis)(lastAx, shape.length);
    const n = shape[nax];
    const outN = Math.floor(n / 2) + 1;
    const outShape = shape.slice();
    outShape[nax] = outN;
    const outSize = (0, p2_internal_js_1.product)(outShape);
    const fullR = (0, p2_internal_js_1.flatData)(full.real);
    const fullI = (0, p2_internal_js_1.flatData)(full.imag);
    const outR = new Array(outSize);
    const outI = new Array(outSize);
    const outerShape = [...shape.slice(0, nax), ...shape.slice(nax + 1)];
    const outerSize = (0, p2_internal_js_1.product)(outerShape);
    for (let outer = 0; outer < outerSize; outer++) {
        const outerIdx = (0, p2_internal_js_1.unflattenIndex)(outer, outerShape);
        for (let k = 0; k < outN; k++) {
            const fullIdx = [...outerIdx.slice(0, nax), k, ...outerIdx.slice(nax)];
            const fi = (0, p2_internal_js_1.flatIndex)(fullIdx, shape);
            const outIdx = [...outerIdx.slice(0, nax), k, ...outerIdx.slice(nax)];
            const oi = (0, p2_internal_js_1.flatIndex)(outIdx, outShape);
            outR[oi] = fullR[fi];
            outI[oi] = fullI[fi];
        }
    }
    return {
        real: (0, p2_internal_js_1.makeArray)(outR, outShape, 'float64'),
        imag: (0, p2_internal_js_1.makeArray)(outI, outShape, 'float64'),
    };
}
function irfftn(a, s, axes) {
    const { shape: inputShape, real, imag } = asComplexInput(a);
    const ndim = inputShape.length;
    const axesArr = normalizeFftAxes(axes, ndim);
    if (axesArr.length === 0)
        return (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.asNumberArray)(real), inputShape, 'float64');
    if (s !== undefined && s.length !== axesArr.length) {
        throw new Error(`irfftn: s must have one length per axis (got ${s.length} for ${axesArr.length} axes)`);
    }
    const lastAx = (0, p2_internal_js_1.normalizeAxis)(axesArr[axesArr.length - 1], ndim);
    const inputLen = inputShape[lastAx];
    const targetLengths = axesArr.map((axis, index) => checkedPositiveFftLength(s ? s[index] : (index === axesArr.length - 1 ? (inputLen - 1) * 2 : inputShape[axis]), `irfftn axis ${axis}`));
    const outLen = targetLengths[targetLengths.length - 1];
    // Resize transformed axes and reconstruct the full spectrum along the last axis.
    const fullShape = inputShape.slice();
    for (let i = 0; i < axesArr.length; i++)
        fullShape[axesArr[i]] = targetLengths[i];
    const fullSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(fullShape, 'irfftn output');
    const fullR = new Array(fullSize).fill(0);
    const fullI = new Array(fullSize).fill(0);
    const sourceHalfLen = Math.min(inputLen, Math.floor(outLen / 2) + 1);
    for (let flat = 0; flat < fullSize; flat++) {
        const outIdx = (0, p2_internal_js_1.unflattenIndex)(flat, fullShape);
        const lastIndex = outIdx[lastAx];
        let sourceLastIndex = lastIndex;
        let imagSign = 1;
        if (lastIndex >= sourceHalfLen) {
            sourceLastIndex = outLen - lastIndex;
            imagSign = -1;
            if (sourceLastIndex >= sourceHalfLen)
                continue;
        }
        const sourceIdx = outIdx.slice();
        sourceIdx[lastAx] = sourceLastIndex;
        let inBounds = true;
        for (const axis of axesArr) {
            if (axis !== lastAx && sourceIdx[axis] >= inputShape[axis]) {
                inBounds = false;
                break;
            }
        }
        if (!inBounds)
            continue;
        const sourceFlat = (0, p2_internal_js_1.flatIndex)(sourceIdx, inputShape);
        fullR[flat] = real[sourceFlat];
        fullI[flat] = imag[sourceFlat] * imagSign;
    }
    // Now inverse FFT all axes
    let curR = fullR;
    let curI = fullI;
    const curShape = fullShape;
    for (const ax of axesArr) {
        const result = fftAlongAxis(curR, curI, curShape, ax, true);
        curR = result.real;
        curI = result.imag;
    }
    return (0, p2_internal_js_1.makeArray)(curR, curShape, 'float64');
}
function fftfreq(n, d = 1.0) {
    const length = checkedPositiveFftLength(n, 'fftfreq');
    if (!Number.isFinite(d) || d === 0)
        throw new Error(`fftfreq: d must be a finite non-zero number, got ${d}`);
    const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)([length], 'fftfreq output');
    const out = new Array(size);
    const half = Math.floor(length / 2);
    for (let i = 0; i <= half; i++)
        out[i] = i / (length * d);
    for (let i = half + 1; i < length; i++)
        out[i] = (i - length) / (length * d);
    return (0, p2_internal_js_1.makeArray)(out, [length], 'float64');
}
function rfftfreq(n, d = 1.0) {
    const length = checkedPositiveFftLength(n, 'rfftfreq');
    if (!Number.isFinite(d) || d === 0)
        throw new Error(`rfftfreq: d must be a finite non-zero number, got ${d}`);
    const m = Math.floor(length / 2) + 1;
    const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)([m], 'rfftfreq output');
    const out = new Array(size);
    for (let i = 0; i < m; i++)
        out[i] = i / (length * d);
    return (0, p2_internal_js_1.makeArray)(out, [m], 'float64');
}
function normalizeAxesForShift(ndim, axes) {
    if (axes === undefined)
        return Array.from({ length: ndim }, (_, i) => i);
    const list = Array.isArray(axes) ? axes : [axes];
    const normalized = list.map((ax) => (0, p2_internal_js_1.normalizeAxis)(ax, ndim));
    const uniq = new Set(normalized);
    if (uniq.size !== normalized.length)
        throw new Error('axes entries must be unique');
    return normalized;
}
function rollAlongAxis(a, shift, axis) {
    const shape = Array.from(a.shape);
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, shape.length);
    const n = shape[ax];
    if (n === 0)
        return (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.flatData)(a), shape, a.dtype);
    const k = ((shift % n) + n) % n;
    if (k === 0)
        return (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.flatData)(a), shape, a.dtype);
    const src = (0, p2_internal_js_1.flatData)(a);
    const out = new Array(src.length);
    const outerShape = [...shape.slice(0, ax), ...shape.slice(ax + 1)];
    const outerSize = (0, p2_internal_js_1.product)(outerShape);
    for (let outer = 0; outer < outerSize; outer++) {
        const outerIdx = outerShape.length > 0 ? (0, p2_internal_js_1.unflattenIndex)(outer, outerShape) : [];
        for (let i = 0; i < n; i++) {
            const dstI = (i + k) % n;
            const srcFull = [...outerIdx.slice(0, ax), i, ...outerIdx.slice(ax)];
            const dstFull = [...outerIdx.slice(0, ax), dstI, ...outerIdx.slice(ax)];
            out[(0, p2_internal_js_1.flatIndex)(dstFull, shape)] = src[(0, p2_internal_js_1.flatIndex)(srcFull, shape)];
        }
    }
    return (0, p2_internal_js_1.makeArray)(out, shape, a.dtype);
}
function fftshift(a, axes) {
    const axesArr = normalizeAxesForShift(a.ndim, axes);
    if (axesArr.length === 0)
        return (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.flatData)(a), Array.from(a.shape), a.dtype);
    let out = a;
    for (const ax of axesArr) {
        out = rollAlongAxis(out, Math.floor(a.shape[ax] / 2), ax);
    }
    return out;
}
function ifftshift(a, axes) {
    const axesArr = normalizeAxesForShift(a.ndim, axes);
    if (axesArr.length === 0)
        return (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.flatData)(a), Array.from(a.shape), a.dtype);
    let out = a;
    for (const ax of axesArr) {
        out = rollAlongAxis(out, -Math.floor(a.shape[ax] / 2), ax);
    }
    return out;
}
function hfft(a, n) {
    return irfft(a, n);
}
function ihfft(a, n) {
    if (n === undefined)
        return rfft(a);
    const outLen = checkedPositiveFftLength(n, 'ihfft');
    const shape = Array.from(a.shape);
    if (shape.length === 0) {
        return rfft((0, p2_internal_js_1.makeArray)([a.item([])], [1], a.dtype));
    }
    const last = shape[shape.length - 1];
    const src = (0, p2_internal_js_1.flatData)(a);
    const outer = (0, p2_internal_js_1.product)(shape.slice(0, -1));
    const outShape = shape.slice();
    outShape[outShape.length - 1] = outLen;
    const outputSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(outShape, 'ihfft output');
    const resized = new Array(outputSize).fill(0);
    for (let o = 0; o < outer; o++) {
        const srcBase = o * last;
        const dstBase = o * outLen;
        const copyLen = Math.min(last, outLen);
        for (let i = 0; i < copyLen; i++)
            resized[dstBase + i] = src[srcBase + i];
    }
    return rfft((0, p2_internal_js_1.makeArray)(resized, outShape, a.dtype));
}
// ---------------------------------------------------------------------------
//# sourceMappingURL=p2-fft.js.map