"use strict";
/**
 * Experimental linear-algebra domain.
 *
 * This module owns the characterized linalg and einsum helpers. p2-core keeps
 * compatibility re-exports so historical deep imports retain their identity.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.linalg = void 0;
exports.lu = lu;
exports.eig = eig;
exports.trace = trace;
exports.outer = outer;
exports.cross = cross;
exports.kron = kron;
exports.tensordot = tensordot;
exports.multiDot = multiDot;
exports.cond = cond;
exports.eigh = eigh;
exports.eigvals = eigvals;
exports.eigvalsh = eigvalsh;
exports.vdot = vdot;
exports.inner = inner;
exports.vecdot = vecdot;
exports.matvec = matvec;
exports.vecmat = vecmat;
exports.einsum_path = einsum_path;
exports.slogdet = slogdet;
exports.matrix_power = matrix_power;
exports.tensorinv = tensorinv;
exports.tensorsolve = tensorsolve;
exports.matrix_norm = matrix_norm;
exports.vector_norm = vector_norm;
exports.svdvals = svdvals;
exports.einsum = einsum;
exports.linalgDiagonal = linalgDiagonal;
const experimental_dtype_policy_js_1 = require("./experimental-dtype-policy.js");
const api_js_1 = require("./api.js");
const p2_internal_js_1 = require("./p2-internal.js");
const loader_js_1 = require("./loader.js");
const p2_indexing_js_1 = require("./p2-indexing.js");
const p2_linalg_internal_js_1 = require("./p2-linalg-internal.js");
function resultType(...args) {
    if (args.length === 0)
        throw new Error('result_type requires at least one argument');
    const dtypes = args.map((a) => (typeof a === 'string' ? a : String(a.dtype)));
    let result = dtypes[0];
    for (let i = 1; i < dtypes.length; i++)
        result = (0, experimental_dtype_policy_js_1.promoteTypes)(result, dtypes[i]);
    return result;
}
function castArrayToDtype(a, dtype) {
    if (String(a.dtype) === dtype)
        return a;
    return a.astype(dtype);
}
function minMaxValues(values) {
    if (values.length === 0)
        return [0, 0];
    let min = values[0];
    let max = values[0];
    for (let i = 1; i < values.length; i++) {
        const value = values[i];
        if (value < min)
            min = value;
        if (value > max)
            max = value;
    }
    return [min, max];
}
// Linear algebra completeness: lu, eig
// ---------------------------------------------------------------------------
function squareMatrixData(a) {
    if (a.ndim !== 2)
        throw new Error(`expected 2-D matrix, got ${a.ndim}-D`);
    const [n, m] = a.shape;
    if (n !== m)
        throw new Error(`expected square matrix, got shape (${n}, ${m})`);
    return { n, data: (0, p2_internal_js_1.flatData)(a) };
}
function lu(a) {
    const { n, data } = squareMatrixData(a);
    const u = data.slice();
    const l = new Array(n * n).fill(0);
    const p = new Array(n * n).fill(0);
    for (let i = 0; i < n; i++)
        p[i * n + i] = 1;
    for (let k = 0; k < n; k++) {
        let pivot = k;
        let maxAbs = Math.abs(u[k * n + k]);
        for (let i = k + 1; i < n; i++) {
            const v = Math.abs(u[i * n + k]);
            if (v > maxAbs) {
                maxAbs = v;
                pivot = i;
            }
        }
        if (pivot !== k) {
            for (let j = 0; j < n; j++) {
                [u[k * n + j], u[pivot * n + j]] = [u[pivot * n + j], u[k * n + j]];
                [p[k * n + j], p[pivot * n + j]] = [p[pivot * n + j], p[k * n + j]];
            }
            for (let j = 0; j < k; j++) {
                [l[k * n + j], l[pivot * n + j]] = [l[pivot * n + j], l[k * n + j]];
            }
        }
        const pivotVal = u[k * n + k];
        if (pivotVal !== 0) {
            for (let i = k + 1; i < n; i++) {
                const factor = u[i * n + k] / pivotVal;
                l[i * n + k] = factor;
                for (let j = k; j < n; j++) {
                    u[i * n + j] -= factor * u[k * n + j];
                }
            }
        }
        l[k * n + k] = 1;
    }
    return {
        p: (0, p2_internal_js_1.makeArray)(p, [n, n], 'float64'),
        l: (0, p2_internal_js_1.makeArray)(l, [n, n], 'float64'),
        u: (0, p2_internal_js_1.makeArray)(u, [n, n], 'float64'),
    };
}
function eig(a) {
    const { n, data } = squareMatrixData(a);
    const mat = data.slice();
    const values = typeof loader_js_1.linalgEigvalsComplex === 'function'
        ? (() => {
            const [valuesRealRaw, valuesImagRaw] = (0, loader_js_1.linalgEigvalsComplex)((0, p2_internal_js_1.makeArray)(mat, [n, n], 'float64'));
            const valuesReal = (0, p2_internal_js_1.flatData)(valuesRealRaw);
            const valuesImag = (0, p2_internal_js_1.flatData)(valuesImagRaw);
            if (valuesReal.length !== n || valuesImag.length !== n) {
                throw new Error('linalg.eig invariant violated: complex eigenvalue output length mismatch');
            }
            return { valuesReal, valuesImag };
        })()
        : (0, p2_linalg_internal_js_1.estimateEigenvaluesFallback)(mat, n);
    const { valuesReal, valuesImag } = values;
    const cAbs2 = (re, im) => re * re + im * im;
    const solveEigenvector = (lambdaRe, lambdaIm) => {
        const mr = new Array(n * n);
        const mi = new Array(n * n).fill(0);
        for (let r = 0; r < n; r++) {
            for (let c = 0; c < n; c++) {
                const idx = r * n + c;
                mr[idx] = mat[idx] - (r === c ? lambdaRe : 0);
            }
            mi[r * n + r] = -lambdaIm;
        }
        // Convert complex system Mv=0 into a real block system:
        // [Mr -Mi; Mi Mr] [Re(v); Im(v)] = 0
        const dim = 2 * n;
        const block = new Array(dim * dim).fill(0);
        for (let r = 0; r < n; r++) {
            for (let c = 0; c < n; c++) {
                const idx = r * n + c;
                const b00 = r * dim + c;
                const b01 = r * dim + (c + n);
                const b10 = (r + n) * dim + c;
                const b11 = (r + n) * dim + (c + n);
                block[b00] = mr[idx];
                block[b01] = -mi[idx];
                block[b10] = mi[idx];
                block[b11] = mr[idx];
            }
        }
        const [, , vh] = api_js_1.linalg.svd((0, p2_internal_js_1.makeArray)(block, [dim, dim], 'float64'));
        const vhFlat = (0, p2_internal_js_1.flatData)(vh);
        const smallestRow = dim - 1;
        const vr = new Array(n);
        const vi = new Array(n);
        for (let i = 0; i < n; i++) {
            vr[i] = vhFlat[smallestRow * dim + i];
            vi[i] = vhFlat[smallestRow * dim + (i + n)];
        }
        let norm = 0;
        for (let i = 0; i < n; i++)
            norm += cAbs2(vr[i], vi[i]);
        norm = Math.sqrt(norm);
        if (!(norm > 0)) {
            vr.fill(0);
            vi.fill(0);
            vr[0] = 1;
            norm = 1;
        }
        if (norm > 0) {
            for (let i = 0; i < n; i++) {
                vr[i] /= norm;
                vi[i] /= norm;
            }
        }
        // Fix eigenvector phase to make the dominant component real and >= 0.
        // This stabilizes `vectorsReal` aliases for real-eigenvalue cases.
        let pivot = 0;
        let pivotAbs2 = cAbs2(vr[0], vi[0]);
        for (let i = 1; i < n; i++) {
            const mag2 = cAbs2(vr[i], vi[i]);
            if (mag2 > pivotAbs2) {
                pivot = i;
                pivotAbs2 = mag2;
            }
        }
        if (pivotAbs2 > 0) {
            const pr = vr[pivot];
            const pi = vi[pivot];
            const invMag = 1 / Math.sqrt(pivotAbs2);
            for (let i = 0; i < n; i++) {
                const re = vr[i];
                const im = vi[i];
                vr[i] = (re * pr + im * pi) * invMag;
                vi[i] = (im * pr - re * pi) * invMag;
            }
        }
        return { re: vr, im: vi };
    };
    const vectorsReal = new Array(n * n).fill(0);
    const vectorsImag = new Array(n * n).fill(0);
    for (let j = 0; j < n; j++) {
        const vec = solveEigenvector(valuesReal[j], valuesImag[j]);
        for (let i = 0; i < n; i++) {
            vectorsReal[i * n + j] = vec.re[i];
            vectorsImag[i * n + j] = vec.im[i];
        }
    }
    const valuesRealArr = (0, p2_internal_js_1.makeArray)(valuesReal, [n], 'float64');
    const valuesImagArr = (0, p2_internal_js_1.makeArray)(valuesImag, [n], 'float64');
    const vectorsRealArr = (0, p2_internal_js_1.makeArray)(vectorsReal, [n, n], 'float64');
    const vectorsImagArr = (0, p2_internal_js_1.makeArray)(vectorsImag, [n, n], 'float64');
    return {
        values: valuesRealArr,
        vectors: vectorsRealArr,
        valuesReal: valuesRealArr,
        valuesImag: valuesImagArr,
        vectorsReal: vectorsRealArr,
        vectorsImag: vectorsImagArr,
    };
}
function trace(a, offset = 0) {
    if (a.ndim !== 2)
        throw new Error(`trace requires a 2-D array, got ${a.ndim}-D`);
    const [rows, cols] = a.shape;
    let sum = 0;
    for (let i = 0; i < rows && i + offset < cols; i++) {
        const col = i + offset;
        if (col >= 0 && col < cols)
            sum += a.item([i, col]);
    }
    return sum;
}
function outer(a, b) {
    const dtype = resultType(a, b);
    const aFlat = (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)(castArrayToDtype(a, dtype)));
    const bFlat = (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)(castArrayToDtype(b, dtype)));
    const m = aFlat.length;
    const n = bFlat.length;
    const out = new Array(m * n);
    for (let i = 0; i < m; i++) {
        for (let j = 0; j < n; j++) {
            out[i * n + j] = aFlat[i] * bFlat[j];
        }
    }
    return (0, p2_internal_js_1.makeArray)(out, [m, n], dtype);
}
function cross(a, b) {
    const dtype = resultType(a, b);
    const aa = castArrayToDtype(a, dtype);
    const bb = castArrayToDtype(b, dtype);
    const aFlat = (0, p2_internal_js_1.flatData)(aa);
    const bFlat = (0, p2_internal_js_1.flatData)(bb);
    if (aFlat.length === 3 && bFlat.length === 3) {
        return (0, p2_internal_js_1.makeArray)([
            aFlat[1] * bFlat[2] - aFlat[2] * bFlat[1],
            aFlat[2] * bFlat[0] - aFlat[0] * bFlat[2],
            aFlat[0] * bFlat[1] - aFlat[1] * bFlat[0],
        ], [3], dtype);
    }
    if (aFlat.length === 2 && bFlat.length === 2) {
        return (0, p2_internal_js_1.makeArray)([aFlat[0] * bFlat[1] - aFlat[1] * bFlat[0]], [], dtype);
    }
    throw new Error('cross product requires 2-D or 3-D vectors');
}
function kron(a, b) {
    if (a.ndim !== 2 || b.ndim !== 2)
        throw new Error('kron requires 2-D arrays');
    const dtype = resultType(a, b);
    const aa = castArrayToDtype(a, dtype);
    const bb = castArrayToDtype(b, dtype);
    const [am, an] = aa.shape;
    const [bm, bn] = bb.shape;
    const outRows = am * bm;
    const outCols = an * bn;
    const out = new Array(outRows * outCols);
    for (let i = 0; i < am; i++) {
        for (let j = 0; j < an; j++) {
            const aVal = aa.item([i, j]);
            for (let k = 0; k < bm; k++) {
                for (let l = 0; l < bn; l++) {
                    out[(i * bm + k) * outCols + (j * bn + l)] = aVal * bb.item([k, l]);
                }
            }
        }
    }
    return (0, p2_internal_js_1.makeArray)(out, [outRows, outCols], dtype);
}
function tensordot(a, b, axes = 2) {
    let axesA;
    let axesB;
    if (typeof axes === 'number') {
        axesA = Array.from({ length: axes }, (_, i) => a.ndim - axes + i);
        axesB = Array.from({ length: axes }, (_, i) => i);
    }
    else {
        axesA = axes[0];
        axesB = axes[1];
    }
    if (axesA.length !== axesB.length)
        throw new Error('tensordot axes must have matching lengths');
    // Build einsum-like contraction
    const allLabels = 'abcdefghijklmnopqrstuvwxyz';
    let labelIdx = 0;
    const aLabels = new Array(a.ndim);
    const bLabels = new Array(b.ndim);
    // Assign labels for contracted axes
    const contractLabels = [];
    for (let i = 0; i < axesA.length; i++) {
        const label = allLabels[labelIdx++];
        contractLabels.push(label);
        aLabels[(0, p2_internal_js_1.normalizeAxis)(axesA[i], a.ndim)] = label;
        bLabels[(0, p2_internal_js_1.normalizeAxis)(axesB[i], b.ndim)] = label;
    }
    // Assign labels for free axes
    const outLabelsA = [];
    for (let i = 0; i < a.ndim; i++) {
        if (!aLabels[i]) {
            aLabels[i] = allLabels[labelIdx++];
            outLabelsA.push(aLabels[i]);
        }
    }
    const outLabelsB = [];
    for (let i = 0; i < b.ndim; i++) {
        if (!bLabels[i]) {
            bLabels[i] = allLabels[labelIdx++];
            outLabelsB.push(bLabels[i]);
        }
    }
    const eq = `${aLabels.join('')},${bLabels.join('')}->${outLabelsA.join('')}${outLabelsB.join('')}`;
    return einsum(eq, a, b);
}
function multiDot(arrays) {
    if (arrays.length === 0)
        throw new Error('multiDot requires at least one array');
    if (arrays.length === 1)
        return arrays[0];
    let result = arrays[0];
    for (let i = 1; i < arrays.length; i++) {
        result = (0, loader_js_1.matmul)((0, p2_internal_js_1.toActiveBackend)(result), (0, p2_internal_js_1.toActiveBackend)(arrays[i]));
    }
    return result;
}
function cond(a, p) {
    if (a.ndim !== 2)
        throw new Error('cond requires a 2-D array');
    const [u, s, vh] = api_js_1.linalg.svd(a);
    void u;
    void vh;
    const sData = (0, p2_internal_js_1.flatData)(s);
    if (sData.length === 0)
        return Number.POSITIVE_INFINITY;
    const [sMin, sMax] = minMaxValues(sData);
    if (sMin === 0)
        return Number.POSITIVE_INFINITY;
    if (p === undefined || p === 2)
        return sMax / sMin;
    // For other norms, fall back to norm(A) * norm(inv(A))
    const normA = api_js_1.linalg.norm(a, p === 'fro' ? 'fro' : String(p));
    const invA = api_js_1.linalg.inv(a);
    const normInvA = api_js_1.linalg.norm(invA, p === 'fro' ? 'fro' : String(p));
    return normA * normInvA;
}
function eigh(a) {
    // For real symmetric matrices, eig gives real eigenvalues/vectors
    const result = eig(a);
    return { values: result.valuesReal, vectors: result.vectorsReal };
}
function eigvals(a) {
    const result = eig(a);
    return { real: result.valuesReal, imag: result.valuesImag };
}
function eigvalsh(a) {
    const result = eig(a);
    return result.valuesReal;
}
function vdot(a, b) {
    if (typeof loader_js_1.kernelVdot === 'function') {
        return (0, loader_js_1.kernelVdot)((0, p2_internal_js_1.toActiveBackend)(a), (0, p2_internal_js_1.toActiveBackend)(b));
    }
    const av = (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)(a));
    const bv = (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)(b));
    if (av.length !== bv.length) {
        throw new Error(`vdot requires vectors of the same length, got ${av.length} and ${bv.length}`);
    }
    let acc = 0;
    for (let i = 0; i < av.length; i++)
        acc += av[i] * bv[i];
    return acc;
}
function inner(a, b) {
    if (a.ndim === 0 || b.ndim === 0)
        return (0, p2_internal_js_1.makeArray)([a.item([]) * b.item([])], [], 'float64');
    if (a.shape[a.ndim - 1] !== b.shape[b.ndim - 1]) {
        throw new Error('inner: last dimensions must match');
    }
    return tensordot(a, b, [[a.ndim - 1], [b.ndim - 1]]);
}
function vecdot(a, b, axis = -1) {
    if (typeof loader_js_1.kernelVecdot === 'function') {
        const out = (0, loader_js_1.kernelVecdot)((0, p2_internal_js_1.toActiveBackend)(a), (0, p2_internal_js_1.toActiveBackend)(b), axis);
        return out.ndim === 0 ? out.item([]) : out;
    }
    const axA = (0, p2_internal_js_1.normalizeAxis)(axis, a.ndim);
    const axB = (0, p2_internal_js_1.normalizeAxis)(axis, b.ndim);
    if (a.shape[axA] !== b.shape[axB]) {
        throw new Error(`vecdot: axis dimensions must match, got ${a.shape[axA]} and ${b.shape[axB]}`);
    }
    const ma = (0, p2_indexing_js_1.moveaxis)(a, axA, -1);
    const mb = (0, p2_indexing_js_1.moveaxis)(b, axB, -1);
    const sa = Array.from(ma.shape);
    const sb = Array.from(mb.shape);
    const tail = sa[sa.length - 1];
    const pa = sa.slice(0, -1);
    const pb = sb.slice(0, -1);
    if (pa.length !== pb.length || pa.some((d, i) => d !== pb[i])) {
        throw new Error('vecdot currently requires broadcast-equal non-contracted dimensions');
    }
    const outer = (0, p2_internal_js_1.product)(pa);
    const av = (0, p2_internal_js_1.flatData)(ma);
    const bv = (0, p2_internal_js_1.flatData)(mb);
    const out = new Array(outer);
    for (let o = 0; o < outer; o++) {
        let acc = 0;
        const base = o * tail;
        for (let i = 0; i < tail; i++)
            acc += av[base + i] * bv[base + i];
        out[o] = acc;
    }
    if (pa.length === 0)
        return out[0];
    return (0, p2_internal_js_1.makeArray)(out, pa, 'float64');
}
function matvec(a, b) {
    return (0, loader_js_1.matmul)((0, p2_internal_js_1.toActiveBackend)(a), (0, p2_internal_js_1.toActiveBackend)(b));
}
function vecmat(a, b) {
    return (0, loader_js_1.matmul)((0, p2_internal_js_1.toActiveBackend)(a), (0, p2_internal_js_1.toActiveBackend)(b));
}
function einsum_path(equation, ...operands) {
    const path = ['einsum_path', ...operands.map((_, i) => String(i))];
    const summary = `einsum_path(${equation}): greedy path over ${operands.length} operands`;
    return [path, summary];
}
function slogdet(a) {
    const detVal = api_js_1.linalg.det(a);
    if (Number.isNaN(detVal))
        return { sign: Number.NaN, logabsdet: Number.NaN };
    if (detVal === 0)
        return { sign: 0, logabsdet: Number.NEGATIVE_INFINITY };
    return { sign: detVal > 0 ? 1 : -1, logabsdet: Math.log(Math.abs(detVal)) };
}
function matrix_power(a, n) {
    if (!Number.isInteger(n))
        throw new Error(`matrix_power exponent must be integer, got ${n}`);
    if (a.ndim !== 2 || a.shape[0] !== a.shape[1]) {
        throw new Error('matrix_power requires a square 2-D array');
    }
    const size = a.shape[0];
    if (n === 0) {
        const out = new Array(size * size).fill(0);
        for (let i = 0; i < size; i++)
            out[i * size + i] = 1;
        return (0, p2_internal_js_1.makeArray)(out, [size, size], 'float64');
    }
    if (n < 0)
        return matrix_power(api_js_1.linalg.inv(a), -n);
    let base = a;
    let exp = n;
    let result = matrix_power(a, 0);
    while (exp > 0) {
        if ((exp & 1) === 1)
            result = (0, loader_js_1.matmul)((0, p2_internal_js_1.toActiveBackend)(result), (0, p2_internal_js_1.toActiveBackend)(base));
        exp >>= 1;
        if (exp > 0)
            base = (0, loader_js_1.matmul)((0, p2_internal_js_1.toActiveBackend)(base), (0, p2_internal_js_1.toActiveBackend)(base));
    }
    return result;
}
function tensorinv(a, ind = 2) {
    if (!Number.isInteger(ind))
        throw new Error(`tensorinv: ind must be an integer, got ${ind}`);
    const rank = a.ndim;
    const split = ind < 0 ? ind + rank : ind;
    if (split <= 0 || split >= rank)
        throw new Error(`tensorinv: ind must be in (0, ndim), got ${ind}`);
    const left = Array.from(a.shape.slice(0, split));
    const right = Array.from(a.shape.slice(split));
    const leftSize = (0, p2_internal_js_1.product)(left);
    const rightSize = (0, p2_internal_js_1.product)(right);
    if (leftSize !== rightSize) {
        throw new Error(`tensorinv: product of first axes (${leftSize}) must equal product of remaining axes (${rightSize})`);
    }
    const inv = api_js_1.linalg.inv(a.reshape([leftSize, rightSize]));
    return inv.reshape([...right, ...left]);
}
function tensorsolve(a, b, axes) {
    const base = axes && axes.length > 0 ? (0, p2_internal_js_1.transposeWithAxes)(a, axes) : a;
    if (base.ndim < 2)
        throw new Error('tensorsolve requires an array with ndim >= 2');
    const bShape = Array.from(b.shape);
    const bSize = (0, p2_internal_js_1.product)(bShape);
    let split = 0;
    let leftSize = 1;
    for (let i = 0; i <= base.ndim; i++) {
        if (leftSize === bSize) {
            split = i;
            break;
        }
        if (i < base.ndim)
            leftSize *= base.shape[i];
    }
    if (leftSize !== bSize || split <= 0 || split >= base.ndim) {
        throw new Error('tensorsolve could not infer a valid split matching b shape');
    }
    const rightShape = Array.from(base.shape.slice(split));
    const rightSize = (0, p2_internal_js_1.product)(rightShape);
    if (leftSize !== rightSize) {
        throw new Error('tensorsolve requires square reshaped system');
    }
    const a2 = base.reshape([leftSize, rightSize]);
    const b2 = b.reshape([leftSize]);
    const x = api_js_1.linalg.solve(a2, b2);
    return x.reshape(rightShape);
}
function matrix_norm(x, ord = 'fro') {
    return api_js_1.linalg.norm(x, String(ord));
}
function vector_norm(x, ord = 2) {
    return api_js_1.linalg.norm((0, p2_indexing_js_1.ravel)(x), String(ord));
}
function svdvals(a) {
    const [, s] = api_js_1.linalg.svd(a);
    return s;
}
exports.linalg = {
    ...api_js_1.linalg,
    eig,
    lu,
    trace,
    outer,
    cross,
    kron,
    tensordot,
    multiDot,
    cond,
    eigh,
    eigvals,
    eigvalsh,
    slogdet,
    matrix_power,
    tensorinv,
    tensorsolve,
    matrix_norm,
    vector_norm,
    svdvals,
    diagonal: linalgDiagonal,
};
// ---------------------------------------------------------------------------
// Einsum (general explicit-index implementation)
// ---------------------------------------------------------------------------
function forEachIndex(shape, fn) {
    const total = (0, p2_internal_js_1.product)(shape);
    for (let i = 0; i < total; i++)
        fn((0, p2_internal_js_1.unflattenIndex)(i, shape));
}
function parseEinsumTerm(term) {
    const before = [];
    const after = [];
    let hasEllipsis = false;
    let i = 0;
    while (i < term.length) {
        if (term.slice(i, i + 3) === '...') {
            if (hasEllipsis) {
                throw new Error(`invalid einsum term '${term}': multiple ellipsis are not allowed`);
            }
            hasEllipsis = true;
            i += 3;
            continue;
        }
        const label = term[i];
        if (!/[A-Za-z]/.test(label)) {
            throw new Error(`invalid einsum label '${label}' in term '${term}'`);
        }
        if (hasEllipsis)
            after.push(label);
        else
            before.push(label);
        i += 1;
    }
    return { before, after, hasEllipsis };
}
function applyLabelDimBroadcast(labelDim, label, dim) {
    const prev = labelDim.get(label);
    if (prev === undefined) {
        labelDim.set(label, dim);
        return;
    }
    if (prev === dim)
        return;
    if (prev === 1) {
        labelDim.set(label, dim);
        return;
    }
    if (dim === 1)
        return;
    throw new Error(`dimension mismatch for label '${label}': ${prev} vs ${dim}`);
}
function einsum(equation, ...operands) {
    const parts = equation.split('->');
    if (parts.length > 2)
        throw new Error(`invalid einsum equation: ${equation}`);
    const inputTerms = parts[0].split(',').map((s) => s.trim()).filter((s) => s.length > 0);
    if (inputTerms.length !== operands.length) {
        throw new Error(`equation expects ${inputTerms.length} operands, got ${operands.length}`);
    }
    const parsedTerms = inputTerms.map(parseEinsumTerm);
    const ellipsisDimsPerOperand = parsedTerms.map((parsed, opi) => {
        const explicit = parsed.before.length + parsed.after.length;
        const ndim = operands[opi].shape.length;
        const dims = ndim - explicit;
        if (dims < 0) {
            throw new Error(`operand ${opi} has ndim=${ndim} but equation term '${inputTerms[opi]}' has ${explicit} explicit labels`);
        }
        if (!parsed.hasEllipsis && dims !== 0) {
            throw new Error(`operand ${opi} has ndim=${ndim} but equation term '${inputTerms[opi]}' has ${explicit} labels`);
        }
        return dims;
    });
    const ellipsisLen = ellipsisDimsPerOperand.reduce((mx, cur) => Math.max(mx, cur), 0);
    const ellipsisLabels = Array.from({ length: ellipsisLen }, (_, i) => `@ellipsis${i}`);
    const operandAxisLabels = [];
    const labelDim = new Map();
    const labelCount = new Map();
    for (let opi = 0; opi < operands.length; opi++) {
        const parsed = parsedTerms[opi];
        const shape = Array.from(operands[opi].shape);
        const ellipsisDims = ellipsisDimsPerOperand[opi];
        const axisLabels = new Array(shape.length);
        const localDims = new Map();
        let axis = 0;
        for (const label of parsed.before) {
            axisLabels[axis] = label;
            axis += 1;
        }
        if (parsed.hasEllipsis) {
            const offset = ellipsisLen - ellipsisDims;
            for (let i = 0; i < ellipsisDims; i++) {
                axisLabels[axis] = ellipsisLabels[offset + i];
                axis += 1;
            }
        }
        for (const label of parsed.after) {
            axisLabels[axis] = label;
            axis += 1;
        }
        operandAxisLabels.push(axisLabels);
        for (let i = 0; i < axisLabels.length; i++) {
            const label = axisLabels[i];
            const dim = shape[i];
            const local = localDims.get(label);
            if (local !== undefined && local !== dim) {
                throw new Error(`repeated label '${label}' must have identical dimensions, got ${local} and ${dim}`);
            }
            localDims.set(label, dim);
            labelCount.set(label, (labelCount.get(label) ?? 0) + 1);
            applyLabelDimBroadcast(labelDim, label, dim);
        }
    }
    const outLabels = (() => {
        if (parts[1] === undefined) {
            return [
                ...ellipsisLabels,
                ...Array.from(labelCount.entries())
                    .filter(([label, count]) => count === 1 && !label.startsWith('@ellipsis'))
                    .map(([label]) => label)
                    .sort(),
            ];
        }
        const parsedOut = parseEinsumTerm(parts[1].trim());
        const labels = [
            ...parsedOut.before,
            ...(parsedOut.hasEllipsis ? ellipsisLabels : []),
            ...parsedOut.after,
        ];
        const seen = new Set();
        for (const label of labels) {
            if (seen.has(label))
                throw new Error(`output term has duplicate label '${label}'`);
            if (!labelDim.has(label)) {
                throw new Error(`output label '${label}' does not appear in any input`);
            }
            seen.add(label);
        }
        return labels;
    })();
    const allLabels = Array.from(labelDim.keys());
    const contracted = allLabels.filter((l) => !outLabels.includes(l));
    const outShape = outLabels.map((l) => labelDim.get(l) ?? 1);
    const contractedShape = contracted.map((l) => labelDim.get(l) ?? 1);
    const outData = new Array((0, p2_internal_js_1.product)(outShape));
    forEachIndex(outShape, (outIdx) => {
        const env = new Map();
        for (let i = 0; i < outLabels.length; i++)
            env.set(outLabels[i], outIdx[i]);
        let accum = 0;
        forEachIndex(contractedShape, (ctrIdx) => {
            for (let i = 0; i < contracted.length; i++)
                env.set(contracted[i], ctrIdx[i]);
            let term = 1;
            for (let opi = 0; opi < operands.length; opi++) {
                const shape = operands[opi].shape;
                const labels = operandAxisLabels[opi];
                const idx = labels.map((label, axis) => {
                    const dim = shape[axis];
                    const raw = env.get(label) ?? 0;
                    return dim === 1 ? 0 : raw;
                });
                term *= operands[opi].item(idx);
            }
            accum += term;
        });
        outData[(0, p2_internal_js_1.flatIndex)(outIdx, outShape)] = accum;
    });
    return (0, p2_internal_js_1.makeArray)(outData, outShape, 'float64');
}
// ---------------------------------------------------------------------------
// Linalg diagonal compatibility helper.
function linalgDiagonal(a, offset = 0) {
    if (a.ndim !== 2)
        throw new Error(`linalg.diagonal requires a 2-D array, got ${a.ndim}-D`);
    const [rows, cols] = a.shape;
    const out = [];
    for (let i = 0; i < rows; i++) {
        const j = i + offset;
        if (j >= 0 && j < cols)
            out.push(a.item([i, j]));
    }
    return (0, p2_internal_js_1.makeArray)(out, [out.length], a.dtype);
}
//# sourceMappingURL=p2-linalg.js.map