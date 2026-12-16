"use strict";
/**
 * Experimental random-generation domain.
 *
 * The implementation stays outside the supported root and owns the legacy
 * random module plus the Generator/default_rng adapter. p2-core re-exports
 * these names only as a deep-import compatibility barrel.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.Generator = exports.random = void 0;
exports.default_rng = default_rng;
const api_js_1 = require("./api.js");
const p2_internal_js_1 = require("./p2-internal.js");
const allocation_guards_js_1 = require("./allocation-guards.js");
const loader_js_1 = require("./loader.js");
const p2_indexing_js_1 = require("./p2-indexing.js");
// Random module
// ---------------------------------------------------------------------------
let rngState = 0x1a2b3c4d >>> 0;
let spareGaussian = null;
function nextU32() {
    rngState ^= (rngState << 13) >>> 0;
    rngState ^= rngState >>> 17;
    rngState ^= (rngState << 5) >>> 0;
    return rngState >>> 0;
}
function nextUniform() {
    return nextU32() / 0x1_0000_0000;
}
function nextNormal() {
    if (spareGaussian !== null) {
        const out = spareGaussian;
        spareGaussian = null;
        return out;
    }
    const u1 = Math.max(nextUniform(), Number.MIN_VALUE);
    const u2 = nextUniform();
    const r = Math.sqrt(-2 * Math.log(u1));
    const theta = 2 * Math.PI * u2;
    spareGaussian = r * Math.sin(theta);
    return r * Math.cos(theta);
}
function applyNativeRandomState(stateArr) {
    const state = (0, p2_internal_js_1.flatData)(stateArr);
    const nextSeed = Math.trunc(state[0]) >>> 0;
    rngState = nextSeed || 1;
    const spare = state[1];
    spareGaussian = Number.isNaN(spare) ? null : spare;
}
function parseShape(shape) {
    if (shape === undefined)
        return [];
    const out = typeof shape === 'number' ? [shape] : shape.slice();
    return (0, allocation_guards_js_1.validateShapeVector)(out, 'shape');
}
const INT32_MIN = -0x8000_0000;
function validateIntegerSamplingRange(low, highExclusive, dtype) {
    const ranges = {
        bool: [0, 1],
        int8: [-0x80, 0x7f],
        int16: [-0x8000, 0x7fff],
        int32: [INT32_MIN, allocation_guards_js_1.INT32_MAX],
        int64: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
        uint8: [0, 0xff],
        uint16: [0, 0xffff],
        uint32: [0, 0xffff_ffff],
        uint64: [0, Number.MAX_SAFE_INTEGER],
    };
    const range = ranges[dtype];
    if (range === undefined)
        return;
    const [minimum, maximum] = range;
    if (low < minimum || highExclusive > maximum + 1) {
        throw new Error(`integer sampling range [${low}, ${highExclusive}) is outside ${dtype}'s `
            + `representable range [${minimum}, ${maximum}]`);
    }
}
function assertFinite(value, name) {
    if (!Number.isFinite(value))
        throw new Error(`${name} must be finite, got ${value}`);
}
function drawCategorical(prob, next) {
    const total = prob.reduce((a, b) => a + b, 0);
    if (!(total > 0))
        throw new Error('probabilities must sum to a positive value');
    const t = next() * total;
    let acc = 0;
    for (let i = 0; i < prob.length; i++) {
        acc += prob[i];
        if (t <= acc)
            return i;
    }
    return prob.length - 1;
}
function validateProbabilities(prob, populationLen) {
    if (prob.length !== populationLen) {
        throw new Error(`probability vector length ${prob.length} does not match population ${populationLen}`);
    }
    for (let i = 0; i < prob.length; i++) {
        const p = prob[i];
        if (!Number.isFinite(p) || p < 0) {
            throw new Error(`probabilities must be finite and non-negative, got p[${i}]=${p}`);
        }
    }
    const total = prob.reduce((a, b) => a + b, 0);
    if (!(total > 0)) {
        throw new Error('probabilities must sum to a positive value');
    }
    return prob.slice();
}
// Marsaglia and Tsang's method for gamma variates
function gammaVariate(shape) {
    if (shape < 1) {
        // Boost: gamma(shape) = gamma(shape+1) * U^(1/shape)
        const g = gammaVariate(shape + 1);
        return g * Math.pow(Math.max(nextUniform(), Number.MIN_VALUE), 1 / shape);
    }
    const d = shape - 1 / 3;
    const c = 1 / Math.sqrt(9 * d);
    for (;;) {
        let x;
        let v;
        do {
            x = nextNormal();
            v = 1 + c * x;
        } while (v <= 0);
        v = v * v * v;
        const u = nextUniform();
        if (u < 1 - 0.0331 * (x * x) * (x * x))
            return d * v;
        if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v)))
            return d * v;
    }
}
function weightedSampleWithoutReplacement(prob, count, next) {
    const positive = prob.reduce((acc, p) => acc + (p > 0 ? 1 : 0), 0);
    if (count > positive) {
        throw new Error('cannot take a larger sample than the number of non-zero probabilities when replace=false');
    }
    const keys = prob.map((w, idx) => {
        if (w <= 0)
            return { idx, key: Number.POSITIVE_INFINITY };
        const u = Math.max(next(), Number.MIN_VALUE);
        return { idx, key: -Math.log(u) / w };
    });
    keys.sort((a, b) => a.key - b.key);
    return keys.slice(0, count).map((x) => x.idx);
}
exports.random = {
    seed(s) {
        rngState = ((0, p2_internal_js_1.parseInteger)(s, 'seed') >>> 0) || 1;
        spareGaussian = null;
    },
    rand(...shape) {
        const shp = parseShape(shape.length === 0 ? [] : shape);
        const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp, 'random.rand output');
        // Keep seeded JS generation for small arrays, then cross the active backend
        // boundary so random factories have the same public identity as all others.
        if (size <= 8192) {
            const out = new Float64Array(size);
            for (let i = 0; i < size; i++)
                out[i] = nextUniform();
            return (0, p2_internal_js_1.makeF64Array)(out, shp.length === 0 ? [] : shp);
        }
        if (typeof loader_js_1.kernelRandomRand === 'function') {
            const [data, state] = (0, loader_js_1.kernelRandomRand)(size, rngState, spareGaussian);
            applyNativeRandomState(state);
            return data.reshape(shp.length === 0 ? [] : shp);
        }
        const data = new Array(size);
        for (let i = 0; i < size; i++)
            data[i] = nextUniform();
        return (0, p2_internal_js_1.makeArray)(data, shp, 'float64');
    },
    randn(...shape) {
        const shp = parseShape(shape.length === 0 ? [] : shape);
        const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp, 'random.randn output');
        if (typeof loader_js_1.kernelRandomRandn === 'function') {
            const [data, state] = (0, loader_js_1.kernelRandomRandn)(size, rngState, spareGaussian);
            applyNativeRandomState(state);
            return data.reshape(shp.length === 0 ? [] : shp);
        }
        const data = new Array(size);
        for (let i = 0; i < size; i++)
            data[i] = nextNormal();
        return (0, p2_internal_js_1.makeArray)(data, shp, 'float64');
    },
    randint(low, high, shape) {
        let lo = (0, p2_internal_js_1.parseInteger)(low, 'low');
        let hi = high === undefined ? lo : (0, p2_internal_js_1.parseInteger)(high, 'high');
        if (high === undefined)
            lo = 0;
        if (!(hi > lo))
            throw new Error(`randint requires high > low, got low=${lo}, high=${hi}`);
        validateIntegerSamplingRange(lo, hi, 'int32');
        const shp = parseShape(shape);
        const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp, 'random.randint output');
        if (typeof loader_js_1.kernelRandomRandint === 'function') {
            const [data, state] = (0, loader_js_1.kernelRandomRandint)(lo, hi, size, rngState, spareGaussian);
            applyNativeRandomState(state);
            return data.reshape(shp.length === 0 ? [] : shp);
        }
        const data = new Array(size);
        const span = hi - lo;
        for (let i = 0; i < size; i++)
            data[i] = lo + Math.floor(nextUniform() * span);
        return (0, p2_internal_js_1.makeArray)(data, shp, 'int32');
    },
    choice(a, size, replace = true, p) {
        let population;
        let dtype = 'float64';
        if (typeof a === 'number') {
            if (!Number.isSafeInteger(a) || a <= 0)
                throw new Error('choice(a): integer a must be > 0');
            (0, allocation_guards_js_1.checkedJsNumberStagingSize)([a], 'random.choice population');
            population = new Array(a);
            for (let i = 0; i < a; i++)
                population[i] = i;
            dtype = 'int32';
        }
        else if ((0, p2_internal_js_1.isNdArrayLike)(a)) {
            population = (0, p2_internal_js_1.flatData)(a);
            dtype = a.dtype;
        }
        else {
            population = a.slice();
        }
        const shp = parseShape(size);
        const n = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp.length === 0 ? [1] : shp, 'random.choice output');
        if (population.length === 0 && n > 0) {
            throw new Error('a cannot be empty unless no samples are taken');
        }
        if (!replace && n > population.length) {
            throw new Error('cannot take a larger sample than population when replace=false');
        }
        const prob = p ? validateProbabilities(p, population.length) : undefined;
        const out = new Array(n);
        if (replace) {
            for (let i = 0; i < n; i++) {
                const idx = prob ? drawCategorical(prob, nextUniform) : Math.floor(nextUniform() * population.length);
                out[i] = population[idx];
            }
        }
        else {
            if (prob) {
                const picks = weightedSampleWithoutReplacement(prob, n, nextUniform);
                for (let i = 0; i < n; i++)
                    out[i] = population[picks[i]];
            }
            else {
                const pool = population.slice();
                for (let i = pool.length - 1; i > 0; i--) {
                    const j = Math.floor(nextUniform() * (i + 1));
                    [pool[i], pool[j]] = [pool[j], pool[i]];
                }
                for (let i = 0; i < n; i++)
                    out[i] = pool[i];
            }
        }
        return (0, p2_internal_js_1.makeArray)(out, shp.length === 0 ? [] : shp, dtype);
    },
    permutation(x) {
        if (typeof x === 'number') {
            const n = (0, p2_internal_js_1.parseInteger)(x, 'x');
            if (n < 0)
                throw new Error(`x must be non-negative, got ${x}`);
            (0, allocation_guards_js_1.checkedJsNumberStagingSize)([n], 'random.permutation output');
            const data = Array.from({ length: n }, (_, i) => i);
            // Fisher-Yates shuffle
            for (let i = data.length - 1; i > 0; i--) {
                const j = Math.floor(nextUniform() * (i + 1));
                [data[i], data[j]] = [data[j], data[i]];
            }
            return (0, p2_internal_js_1.makeArray)(data, [data.length], 'int32');
        }
        if (x.ndim === 0) {
            throw new Error('permutation requires an integer or an array with at least 1 dimension');
        }
        const n = x.shape[0];
        (0, allocation_guards_js_1.checkedJsNumberStagingSize)([n], 'random.permutation scratch');
        const perm = Array.from({ length: n }, (_, i) => i);
        for (let i = n - 1; i > 0; i--) {
            const j = Math.floor(nextUniform() * (i + 1));
            [perm[i], perm[j]] = [perm[j], perm[i]];
        }
        if (x.ndim === 1) {
            const out = new Array(n);
            for (let i = 0; i < n; i++)
                out[i] = x.item([perm[i]]);
            return (0, p2_internal_js_1.makeArray)(out, [n], x.dtype);
        }
        const out = x.copy();
        for (let i = 0; i < n; i++) {
            const src = x.getItem(`${perm[i]}, ...`).copy();
            out.setSliceArray(`${i}, ...`, src);
        }
        return out;
    },
    normal(loc = 0, scale = 1, shape) {
        assertFinite(loc, 'loc');
        assertFinite(scale, 'scale');
        if (scale < 0)
            throw new Error(`scale must be non-negative, got ${scale}`);
        const shp = parseShape(shape);
        const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp.length === 0 ? [1] : shp, 'random.normal output');
        const data = new Array(size);
        for (let i = 0; i < size; i++)
            data[i] = loc + scale * nextNormal();
        return (0, p2_internal_js_1.makeArray)(data, shp.length === 0 ? [] : shp, 'float64');
    },
    uniform(low = 0, high = 1, shape) {
        assertFinite(low, 'low');
        assertFinite(high, 'high');
        const shp = parseShape(shape);
        const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp.length === 0 ? [1] : shp, 'random.uniform output');
        const data = new Array(size);
        for (let i = 0; i < size; i++)
            data[i] = low + (high - low) * nextUniform();
        return (0, p2_internal_js_1.makeArray)(data, shp.length === 0 ? [] : shp, 'float64');
    },
    binomial(n, p, shape) {
        const nInt = (0, p2_internal_js_1.parseInteger)(n, 'n');
        if (nInt < 0)
            throw new Error(`n must be non-negative, got ${n}`);
        assertFinite(p, 'p');
        if (p < 0 || p > 1)
            throw new Error(`p must be in [0, 1], got ${p}`);
        const shp = parseShape(shape);
        const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp.length === 0 ? [1] : shp, 'random.binomial output');
        const data = new Array(size);
        for (let s = 0; s < size; s++) {
            let successes = 0;
            for (let t = 0; t < nInt; t++) {
                if (nextUniform() < p)
                    successes++;
            }
            data[s] = successes;
        }
        return (0, p2_internal_js_1.makeArray)(data, shp.length === 0 ? [] : shp, 'int32');
    },
    poisson(lam = 1, shape) {
        assertFinite(lam, 'lam');
        if (lam < 0)
            throw new Error(`lam must be non-negative, got ${lam}`);
        const shp = parseShape(shape);
        const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp.length === 0 ? [1] : shp, 'random.poisson output');
        const data = new Array(size);
        const L = Math.exp(-lam);
        for (let s = 0; s < size; s++) {
            let k = 0;
            let pVal = 1;
            do {
                k++;
                pVal *= nextUniform();
            } while (pVal > L);
            data[s] = k - 1;
        }
        return (0, p2_internal_js_1.makeArray)(data, shp.length === 0 ? [] : shp, 'int32');
    },
    beta(a, b, shape) {
        assertFinite(a, 'a');
        assertFinite(b, 'b');
        if (!(a > 0))
            throw new Error(`a must be positive, got ${a}`);
        if (!(b > 0))
            throw new Error(`b must be positive, got ${b}`);
        const shp = parseShape(shape);
        const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp.length === 0 ? [1] : shp, 'random.beta output');
        const data = new Array(size);
        // Simple gamma-based approach
        for (let s = 0; s < size; s++) {
            const x = gammaVariate(a);
            const y = gammaVariate(b);
            data[s] = x / (x + y);
        }
        return (0, p2_internal_js_1.makeArray)(data, shp.length === 0 ? [] : shp, 'float64');
    },
    gamma(shapePar, scale = 1, shape) {
        assertFinite(shapePar, 'shape');
        assertFinite(scale, 'scale');
        if (!(shapePar > 0))
            throw new Error(`shape must be positive, got ${shapePar}`);
        if (scale < 0)
            throw new Error(`scale must be non-negative, got ${scale}`);
        const shp = parseShape(shape);
        const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp.length === 0 ? [1] : shp, 'random.gamma output');
        const data = new Array(size);
        for (let s = 0; s < size; s++) {
            data[s] = gammaVariate(shapePar) * scale;
        }
        return (0, p2_internal_js_1.makeArray)(data, shp.length === 0 ? [] : shp, 'float64');
    },
    exponential(scale = 1, shape) {
        assertFinite(scale, 'scale');
        if (!(scale > 0))
            throw new Error(`scale must be positive, got ${scale}`);
        const shp = parseShape(shape);
        const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp.length === 0 ? [1] : shp, 'random.exponential output');
        if (typeof loader_js_1.kernelRandomExponential === 'function') {
            const [data, state] = (0, loader_js_1.kernelRandomExponential)(scale, size, rngState, spareGaussian);
            applyNativeRandomState(state);
            return data.reshape(shp.length === 0 ? [] : shp);
        }
        const data = new Array(size);
        for (let i = 0; i < size; i++) {
            const u = Math.max(nextUniform(), Number.MIN_VALUE);
            data[i] = -Math.log(u) * scale;
        }
        return (0, p2_internal_js_1.makeArray)(data, shp.length === 0 ? [] : shp, 'float64');
    },
    standard_t(df, shape) {
        assertFinite(df, 'df');
        if (!(df > 0))
            throw new Error(`df must be positive, got ${df}`);
        const shp = parseShape(shape);
        const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp.length === 0 ? [1] : shp, 'random.standard_t output');
        if (typeof loader_js_1.kernelRandomStandardT === 'function') {
            const [data, state] = (0, loader_js_1.kernelRandomStandardT)(df, size, rngState, spareGaussian);
            applyNativeRandomState(state);
            return data.reshape(shp.length === 0 ? [] : shp);
        }
        const data = new Array(size);
        for (let i = 0; i < size; i++) {
            const z = nextNormal();
            const chi2 = 2 * gammaVariate(df / 2);
            data[i] = z / Math.sqrt(chi2 / df);
        }
        return (0, p2_internal_js_1.makeArray)(data, shp.length === 0 ? [] : shp, 'float64');
    },
    multivariate_normal(mean, cov, size) {
        const meanArr = Array.isArray(mean) ? (0, p2_internal_js_1.makeArray)(mean, [mean.length], 'float64') : mean;
        const covArr = (0, p2_internal_js_1.isNdArrayLike)(cov) ? cov : (0, p2_internal_js_1.asNdArray)(cov, 'float64');
        if (meanArr.ndim !== 1)
            throw new Error('multivariate_normal: mean must be 1-D');
        if (covArr.ndim !== 2)
            throw new Error('multivariate_normal: cov must be 2-D');
        const d = meanArr.shape[0];
        if (covArr.shape[0] !== d || covArr.shape[1] !== d) {
            throw new Error(`multivariate_normal: cov shape must be [${d}, ${d}]`);
        }
        const shp = parseShape(size);
        const samples = (0, allocation_guards_js_1.checkedShapeProduct)(shp.length === 0 ? [1] : shp, 'random.multivariate_normal sample shape');
        const outShape = shp.length === 0 ? [d] : [...shp, d];
        (0, allocation_guards_js_1.checkedJsNumberStagingSize)(outShape, 'random.multivariate_normal output');
        if (typeof loader_js_1.kernelRandomMultivariateNormal === 'function') {
            const [nativeOut, state] = (0, loader_js_1.kernelRandomMultivariateNormal)((0, p2_internal_js_1.toActiveBackend)(meanArr), (0, p2_internal_js_1.toActiveBackend)(covArr), samples, rngState, spareGaussian);
            applyNativeRandomState(state);
            return nativeOut.reshape(outShape);
        }
        const out = new Array(samples * d);
        const L = api_js_1.linalg.cholesky(covArr);
        const lData = (0, p2_internal_js_1.flatData)(L);
        const mu = (0, p2_internal_js_1.flatData)(meanArr);
        for (let s = 0; s < samples; s++) {
            const z = new Array(d);
            for (let i = 0; i < d; i++)
                z[i] = nextNormal();
            for (let i = 0; i < d; i++) {
                let acc = 0;
                for (let j = 0; j <= i; j++)
                    acc += lData[i * d + j] * z[j];
                out[s * d + i] = mu[i] + acc;
            }
        }
        return (0, p2_internal_js_1.makeArray)(out, outShape, 'float64');
    },
    shuffle(a) {
        if (a.ndim === 0)
            throw new Error('random.shuffle requires an array with at least 1 dimension');
        const n = a.shape[0];
        if (a.ndim === 1) {
            for (let i = n - 1; i > 0; i--) {
                const j = Math.floor(nextUniform() * (i + 1));
                if (i === j)
                    continue;
                const vi = a.item([i]);
                const vj = a.item([j]);
                a.setItemScalar([i], vj);
                a.setItemScalar([j], vi);
            }
            return;
        }
        // NumPy semantics: shuffle along the first axis, preserving sub-array contents.
        for (let i = n - 1; i > 0; i--) {
            const j = Math.floor(nextUniform() * (i + 1));
            if (i === j)
                continue;
            const vi = a.getItem(`${i}, ...`).copy();
            const vj = a.getItem(`${j}, ...`).copy();
            a.setSliceArray(`${i}, ...`, vj);
            a.setSliceArray(`${j}, ...`, vi);
        }
    },
};
// Generator / default_rng adapter
// ---------------------------------------------------------------------------
class Generator {
    _state;
    _spare = null;
    constructor(seed) {
        const parsedSeed = seed === undefined ? undefined : (0, p2_internal_js_1.parseInteger)(seed, 'seed');
        this._state = parsedSeed !== undefined ? ((parsedSeed >>> 0) || 1) : (0x1a2b3c4d >>> 0);
    }
    _nextU32() {
        this._state ^= (this._state << 13) >>> 0;
        this._state ^= this._state >>> 17;
        this._state ^= (this._state << 5) >>> 0;
        return this._state >>> 0;
    }
    _nextUniform() {
        return this._nextU32() / 0x1_0000_0000;
    }
    _nextNormal() {
        if (this._spare !== null) {
            const out = this._spare;
            this._spare = null;
            return out;
        }
        const u1 = Math.max(this._nextUniform(), Number.MIN_VALUE);
        const u2 = this._nextUniform();
        const r = Math.sqrt(-2 * Math.log(u1));
        const theta = 2 * Math.PI * u2;
        this._spare = r * Math.sin(theta);
        return r * Math.cos(theta);
    }
    random(shape) {
        const shp = parseShape(shape);
        const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp.length === 0 ? [1] : shp, 'Generator.random output');
        const data = new Array(size);
        for (let i = 0; i < size; i++)
            data[i] = this._nextUniform();
        return (0, p2_internal_js_1.makeArray)(data, shp.length === 0 ? [] : shp, 'float64');
    }
    standard_normal(shape) {
        const shp = parseShape(shape);
        const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp.length === 0 ? [1] : shp, 'Generator.standard_normal output');
        const data = new Array(size);
        for (let i = 0; i < size; i++)
            data[i] = this._nextNormal();
        return (0, p2_internal_js_1.makeArray)(data, shp.length === 0 ? [] : shp, 'float64');
    }
    integers(low, high, size, opts = {}) {
        let lo = (0, p2_internal_js_1.parseInteger)(low, 'low');
        let hi = high === undefined ? lo : (0, p2_internal_js_1.parseInteger)(high, 'high');
        if (high === undefined)
            lo = 0;
        if (opts.endpoint)
            hi = (0, p2_internal_js_1.parseInteger)(hi + 1, 'inclusive high bound');
        if (!(hi > lo))
            throw new Error(`integers requires high > low, got low=${lo}, high=${hi}`);
        const dtype = opts.dtype ?? 'int32';
        validateIntegerSamplingRange(lo, hi, dtype);
        const shp = parseShape(size);
        const total = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp.length === 0 ? [1] : shp, 'Generator.integers output');
        const data = new Array(total);
        const span = hi - lo;
        for (let i = 0; i < total; i++)
            data[i] = lo + Math.floor(this._nextUniform() * span);
        return (0, p2_internal_js_1.makeArray)(data, shp.length === 0 ? [] : shp, dtype);
    }
    choice(a, size, replace = true, p, axis = 0, shuffle = true) {
        let population;
        let dtype = 'float64';
        if (typeof a === 'number') {
            if (!Number.isSafeInteger(a) || a <= 0)
                throw new Error('choice(a): integer a must be > 0');
            (0, allocation_guards_js_1.checkedJsNumberStagingSize)([a], 'Generator.choice population');
            population = Array.from({ length: a }, (_, i) => i);
            dtype = 'int32';
        }
        else if ((0, p2_internal_js_1.isNdArrayLike)(a)) {
            if (a.ndim === 0)
                throw new Error('choice requires non-scalar input when passing an array');
            const ax = (0, p2_internal_js_1.normalizeAxis)(axis, a.ndim);
            if (ax !== 0) {
                const moved = (0, p2_indexing_js_1.moveaxis)(a, ax, 0);
                const sampled = this.choice(moved, size, replace, p, 0, shuffle);
                return (0, p2_indexing_js_1.moveaxis)(sampled, 0, ax);
            }
            if (a.ndim === 1) {
                population = (0, p2_internal_js_1.flatData)(a);
                dtype = a.dtype;
            }
            else {
                const rowCount = a.shape[0];
                const sampleCount = (0, p2_internal_js_1.product)(Array.from(a.shape.slice(1)));
                const src = (0, p2_internal_js_1.flatData)(a);
                const rows = [];
                for (let r = 0; r < rowCount; r++) {
                    rows.push(src.slice(r * sampleCount, (r + 1) * sampleCount));
                }
                const picks = this.choice(rowCount, size, replace, p, 0, shuffle);
                const pickIdx = (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)(picks)).map((v) => Math.trunc(v));
                const outRows = pickIdx.map((idx) => rows[idx]);
                const outShape = (size === undefined ? [] : parseShape(size)).concat(Array.from(a.shape.slice(1)));
                const out = outRows.flat();
                return (0, p2_internal_js_1.makeArray)(out, outShape, a.dtype);
            }
        }
        else {
            population = a.slice();
        }
        const shp = parseShape(size);
        const n = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp.length === 0 ? [1] : shp, 'Generator.choice output');
        if (population.length === 0 && n > 0) {
            throw new Error('a cannot be empty unless no samples are taken');
        }
        if (!replace && n > population.length) {
            throw new Error('cannot take a larger sample than population when replace=false');
        }
        const prob = p ? validateProbabilities(p, population.length) : undefined;
        const next = () => this._nextUniform();
        const out = new Array(n);
        if (replace) {
            for (let i = 0; i < n; i++) {
                const idx = prob ? drawCategorical(prob, next) : Math.floor(next() * population.length);
                out[i] = population[idx];
            }
        }
        else if (prob) {
            const picks = weightedSampleWithoutReplacement(prob, n, next);
            for (let i = 0; i < n; i++)
                out[i] = population[picks[i]];
            if (shuffle) {
                for (let i = out.length - 1; i > 0; i--) {
                    const j = Math.floor(next() * (i + 1));
                    [out[i], out[j]] = [out[j], out[i]];
                }
            }
        }
        else {
            const pool = population.slice();
            for (let i = pool.length - 1; i > 0; i--) {
                const j = Math.floor(next() * (i + 1));
                [pool[i], pool[j]] = [pool[j], pool[i]];
            }
            for (let i = 0; i < n; i++)
                out[i] = pool[i];
            if (!shuffle)
                out.sort((x, y) => x - y);
        }
        return (0, p2_internal_js_1.makeArray)(out, shp.length === 0 ? [] : shp, dtype);
    }
    normal(loc = 0, scale = 1, size) {
        assertFinite(loc, 'loc');
        assertFinite(scale, 'scale');
        if (scale < 0)
            throw new Error(`scale must be non-negative, got ${scale}`);
        const shp = parseShape(size);
        const total = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp.length === 0 ? [1] : shp, 'Generator.normal output');
        const data = new Array(total);
        for (let i = 0; i < total; i++)
            data[i] = loc + scale * this._nextNormal();
        return (0, p2_internal_js_1.makeArray)(data, shp.length === 0 ? [] : shp, 'float64');
    }
    uniform(low = 0, high = 1, size) {
        assertFinite(low, 'low');
        assertFinite(high, 'high');
        const shp = parseShape(size);
        const total = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shp.length === 0 ? [1] : shp, 'Generator.uniform output');
        const data = new Array(total);
        for (let i = 0; i < total; i++)
            data[i] = low + (high - low) * this._nextUniform();
        return (0, p2_internal_js_1.makeArray)(data, shp.length === 0 ? [] : shp, 'float64');
    }
    bytes(length) {
        const n = (0, p2_internal_js_1.parseInteger)(length, 'length');
        if (n < 0)
            throw new Error(`length must be non-negative, got ${length}`);
        if (n > allocation_guards_js_1.MAX_ARRAY_BYTES) {
            throw new Error(`Generator.bytes output exceeds ndarx's temporary per-array limit of ${allocation_guards_js_1.MAX_ARRAY_BYTES} bytes`);
        }
        const out = new Uint8Array(n);
        for (let i = 0; i < n; i++)
            out[i] = this._nextU32() & 0xff;
        return out;
    }
    spawn(n) {
        const count = (0, p2_internal_js_1.parseInteger)(n, 'n');
        if (count < 0)
            throw new Error(`n must be non-negative, got ${n}`);
        (0, allocation_guards_js_1.checkedJsNumberStagingSize)([count], 'Generator.spawn output');
        const out = [];
        for (let i = 0; i < count; i++) {
            out.push(new Generator(this._nextU32()));
        }
        return out;
    }
    permuted(x, axis = 0) {
        if (x.ndim === 0)
            throw new Error('permuted requires an array with at least 1 dimension');
        const ax = (0, p2_internal_js_1.normalizeAxis)(axis, x.ndim);
        const src = ax === 0 ? x : (0, p2_indexing_js_1.moveaxis)(x, ax, 0);
        const rows = src.shape[0];
        const rowSize = (0, p2_internal_js_1.product)(Array.from(src.shape.slice(1)));
        const data = (0, p2_internal_js_1.flatData)(src);
        const order = Array.from({ length: rows }, (_, i) => i);
        for (let i = rows - 1; i > 0; i--) {
            const j = Math.floor(this._nextUniform() * (i + 1));
            [order[i], order[j]] = [order[j], order[i]];
        }
        const out = new Array(data.length);
        for (let r = 0; r < rows; r++) {
            const srcRow = order[r];
            for (let c = 0; c < rowSize; c++) {
                out[r * rowSize + c] = data[srcRow * rowSize + c];
            }
        }
        const permuted = (0, p2_internal_js_1.makeArray)(out, Array.from(src.shape), src.dtype);
        return ax === 0 ? permuted : (0, p2_indexing_js_1.moveaxis)(permuted, 0, ax);
    }
}
exports.Generator = Generator;
function default_rng(seed) {
    return new Generator(seed);
}
//# sourceMappingURL=p2-random.js.map