"use strict";
/**
 * Phase 2 API-completeness utilities implemented at the JS layer.
 *
 * These APIs are intentionally NumPy-like. They compose existing native
 * primitives and keep behavior deterministic across native and wasm tiers.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ogrid = exports.ix_ = exports.indices = exports.geomspace = exports.logspace = exports.atleast_3d = exports.atleast_2d = exports.atleast_1d = exports.requireArray = exports.asfortranarray = exports.ascontiguousarray = exports.asarray_chkfinite = exports.asanyarray = exports.asarray = exports.triu_indices_from = exports.triu_indices = exports.tril_indices_from = exports.tril_indices = exports.diag_indices_from = exports.diag_indices = exports.unravel_index = exports.ravel_multi_index = exports.compress = exports.extract = exports.flatnonzero = exports.argwhere = exports.nonzero = exports.take = exports.putAlongAxis = exports.takeAlongAxis = exports.roll = exports.rot90 = exports.flipud = exports.fliplr = exports.flip = exports.copyto = exports.broadcastArrays = exports.broadcastTo = exports.moveaxis = exports.swapaxes = exports.expandDims = exports.squeeze = exports.ravel = exports.matrix_transpose = exports.rollaxis = exports.permute_dims = exports.transpose = exports.default_rng = exports.Generator = exports.random = void 0;
exports.histogram2d = exports.digitize = exports.bincount = exports.averageWithAxis = exports.nanargmaxWithAxis = exports.nanargminWithAxis = exports.ptpWithAxis = exports.countNonzeroWithAxis = exports.allWithAxis = exports.anyWithAxis = exports.all = exports.any = exports.ptp = exports.countNonzero = exports.average = exports.nanargmax = exports.nanargmin = exports.corrcoef = exports.cov = exports.histogram_bin_edges = exports.histogram = exports.nancumprod = exports.nancumsum = exports.nanprod = exports.nanstd = exports.nanvar = exports.nanmedian = exports.nanpercentile = exports.nanquantile = exports.percentile = exports.quantile = exports.uniqueWithIndices = exports.unique = exports.Broadcast = exports.Nditer = exports.show_runtime = exports.getbufsize = exports.setbufsize = exports.i0 = exports.broadcast = exports.broadcast_shapes = exports.nested_iters = exports.ndenumerate = exports.ndindex = exports.nditer = exports.iterable = exports.flatiter = exports.FlatIter = exports.vander = exports.mgrid = void 0;
exports.remainder = exports.mod = exports.signbit = exports.sign = exports.isinf = exports.isnan = exports.isfinite = exports.tanh = exports.cosh = exports.sinh = exports.arctan2 = exports.arctan = exports.arccos = exports.arcsin = exports.tan = exports.cos = exports.sin = exports.divmod = exports.modf = exports.float_power = exports.floor_divide = exports.lcm = exports.gcd = exports.spacing = exports.nextafter = exports.ldexp = exports.frexp = exports.logaddexp2 = exports.logaddexp = exports.copysign = exports.sinc = exports.rint = exports.fix = exports.trunc = exports.atanh = exports.acosh = exports.asinh = exports.arctanh = exports.arccosh = exports.arcsinh = exports.exp2 = exports.reciprocal = exports.positive = exports.expm1 = exports.log1p = exports.log10 = exports.log2 = exports.square = exports.sortComplex = exports.histogramdd = void 0;
exports.tensordot = exports.kron = exports.cross = exports.outer = exports.trace = exports.eig = exports.lu = exports.linalg = exports.unstack = exports.dsplit = exports.hsplit = exports.vsplit = exports.rowStack = exports.columnStack = exports.dstack = exports.block = exports.lexsort = exports.argpartition = exports.partition = exports.setxor1d = exports.setdiff1d = exports.union1d = exports.intersect1d = exports.in1d = exports.isin = exports.rightShift = exports.leftShift = exports.bitwiseInvert = exports.bitwiseXor = exports.bitwiseOr = exports.bitwiseAnd = exports.allclose = exports.isclose = exports.logicalNot = exports.logicalXor = exports.logicalOr = exports.logicalAnd = exports.conjugate = exports.conj = exports.imag = exports.real = exports.heaviside = exports.fmin = exports.fmax = exports.minimum = exports.maximum = exports.round = exports.ceil = exports.floor = exports.fmod = void 0;
exports.memmap = exports.genfromtxt = exports.loadtxt = exports.savetxt = exports.fromregex = exports.loadz = exports.npzfile = exports.fromfunction = exports.fromiter = exports.fromstring = exports.savez_compressed = exports.savez = exports.load = exports.save = exports.ihfft = exports.hfft = exports.irfftn = exports.rfftn = exports.ifftn = exports.fftn = exports.ifft2 = exports.fft2 = exports.ifftshift = exports.fftshift = exports.rfftfreq = exports.fftfreq = exports.irfft = exports.rfft = exports.ifft = exports.fft = exports.linalgDiagonal = exports.einsum = exports.svdvals = exports.vector_norm = exports.matrix_norm = exports.tensorsolve = exports.tensorinv = exports.matrix_power = exports.slogdet = exports.einsum_path = exports.vecmat = exports.matvec = exports.vecdot = exports.inner = exports.vdot = exports.eigvalsh = exports.eigvals = exports.eigh = exports.cond = exports.multiDot = void 0;
exports.array_api = exports.exceptions = exports.DTypePromotionError = exports.AxisError = exports.NumpyError = exports.testing = exports.errstate = exports.emath = exports.polynomial = exports.char = exports.uintp = exports.intp = exports.NpzFile = void 0;
exports.diagflat = diagflat;
exports.tri = tri;
exports.tile = tile;
exports.repeat = repeat;
exports.append = append;
exports.delete_ = delete_;
exports.delete = delete_;
exports.insert = insert;
exports.resize = resize;
exports.trim_zeros = trim_zeros;
exports.pad = pad;
exports.choose = choose;
exports.place = place;
exports.put = put;
exports.putmask = putmask;
exports.fill_diagonal = fill_diagonal;
exports.mask_indices = mask_indices;
exports.nanToNum = nanToNum;
exports.applyAlongAxis = applyAlongAxis;
exports.vectorize = vectorize;
exports.select = select;
exports.convolve = convolve;
exports.correlate = correlate;
exports.interp = interp;
exports.finfo = finfo;
exports.iinfo = iinfo;
exports.promote_types = promote_types;
exports.result_type = result_type;
exports.can_cast = can_cast;
exports.datetime_as_string = datetime_as_string;
exports.busday_offset = busday_offset;
exports.busday_count = busday_count;
exports.is_busday = is_busday;
exports.bartlett = bartlett;
exports.hanning = hanning;
exports.hamming = hamming;
exports.blackman = blackman;
exports.kaiser = kaiser;
exports.seterr = seterr;
exports.geterr = geterr;
exports.packbits = packbits;
exports.unpackbits = unpackbits;
exports.to_dlpack = to_dlpack;
exports.from_dlpack = from_dlpack;
exports.unwrap = unwrap;
exports.angle = angle;
exports.real_if_close = real_if_close;
exports.meshgrid = meshgrid;
exports.apply_over_axes = apply_over_axes;
exports.frompyfunc = frompyfunc;
exports.piecewise = piecewise;
exports.info = info;
exports.source = source;
exports.lookfor = lookfor;
const experimental_dtype_policy_js_1 = require("./experimental-dtype-policy.js");
const node_fs_1 = require("node:fs");
const p2_ufunc_internal_js_1 = require("./p2-ufunc-internal.js");
const p2_internal_js_1 = require("./p2-internal.js");
const allocation_guards_js_1 = require("./allocation-guards.js");
const loader_js_1 = require("./loader.js");
const p2_indexing_js_1 = require("./p2-indexing.js");
const p2_linalg_internal_js_1 = require("./p2-linalg-internal.js");
const p2_misc_internal_js_1 = require("./p2-misc-internal.js");
var p2_random_js_1 = require("./p2-random.js");
Object.defineProperty(exports, "random", { enumerable: true, get: function () { return p2_random_js_1.random; } });
Object.defineProperty(exports, "Generator", { enumerable: true, get: function () { return p2_random_js_1.Generator; } });
Object.defineProperty(exports, "default_rng", { enumerable: true, get: function () { return p2_random_js_1.default_rng; } });
var p2_indexing_js_2 = require("./p2-indexing.js");
Object.defineProperty(exports, "transpose", { enumerable: true, get: function () { return p2_indexing_js_2.transpose; } });
Object.defineProperty(exports, "permute_dims", { enumerable: true, get: function () { return p2_indexing_js_2.permute_dims; } });
Object.defineProperty(exports, "rollaxis", { enumerable: true, get: function () { return p2_indexing_js_2.rollaxis; } });
Object.defineProperty(exports, "matrix_transpose", { enumerable: true, get: function () { return p2_indexing_js_2.matrix_transpose; } });
Object.defineProperty(exports, "ravel", { enumerable: true, get: function () { return p2_indexing_js_2.ravel; } });
Object.defineProperty(exports, "squeeze", { enumerable: true, get: function () { return p2_indexing_js_2.squeeze; } });
Object.defineProperty(exports, "expandDims", { enumerable: true, get: function () { return p2_indexing_js_2.expandDims; } });
Object.defineProperty(exports, "swapaxes", { enumerable: true, get: function () { return p2_indexing_js_2.swapaxes; } });
Object.defineProperty(exports, "moveaxis", { enumerable: true, get: function () { return p2_indexing_js_2.moveaxis; } });
Object.defineProperty(exports, "broadcastTo", { enumerable: true, get: function () { return p2_indexing_js_2.broadcastTo; } });
Object.defineProperty(exports, "broadcastArrays", { enumerable: true, get: function () { return p2_indexing_js_2.broadcastArrays; } });
Object.defineProperty(exports, "copyto", { enumerable: true, get: function () { return p2_indexing_js_2.copyto; } });
Object.defineProperty(exports, "flip", { enumerable: true, get: function () { return p2_indexing_js_2.flip; } });
Object.defineProperty(exports, "fliplr", { enumerable: true, get: function () { return p2_indexing_js_2.fliplr; } });
Object.defineProperty(exports, "flipud", { enumerable: true, get: function () { return p2_indexing_js_2.flipud; } });
Object.defineProperty(exports, "rot90", { enumerable: true, get: function () { return p2_indexing_js_2.rot90; } });
Object.defineProperty(exports, "roll", { enumerable: true, get: function () { return p2_indexing_js_2.roll; } });
Object.defineProperty(exports, "takeAlongAxis", { enumerable: true, get: function () { return p2_indexing_js_2.takeAlongAxis; } });
Object.defineProperty(exports, "putAlongAxis", { enumerable: true, get: function () { return p2_indexing_js_2.putAlongAxis; } });
Object.defineProperty(exports, "take", { enumerable: true, get: function () { return p2_indexing_js_2.take; } });
Object.defineProperty(exports, "nonzero", { enumerable: true, get: function () { return p2_indexing_js_2.nonzero; } });
Object.defineProperty(exports, "argwhere", { enumerable: true, get: function () { return p2_indexing_js_2.argwhere; } });
Object.defineProperty(exports, "flatnonzero", { enumerable: true, get: function () { return p2_indexing_js_2.flatnonzero; } });
Object.defineProperty(exports, "extract", { enumerable: true, get: function () { return p2_indexing_js_2.extract; } });
Object.defineProperty(exports, "compress", { enumerable: true, get: function () { return p2_indexing_js_2.compress; } });
Object.defineProperty(exports, "ravel_multi_index", { enumerable: true, get: function () { return p2_indexing_js_2.ravel_multi_index; } });
Object.defineProperty(exports, "unravel_index", { enumerable: true, get: function () { return p2_indexing_js_2.unravel_index; } });
Object.defineProperty(exports, "diag_indices", { enumerable: true, get: function () { return p2_indexing_js_2.diag_indices; } });
Object.defineProperty(exports, "diag_indices_from", { enumerable: true, get: function () { return p2_indexing_js_2.diag_indices_from; } });
Object.defineProperty(exports, "tril_indices", { enumerable: true, get: function () { return p2_indexing_js_2.tril_indices; } });
Object.defineProperty(exports, "tril_indices_from", { enumerable: true, get: function () { return p2_indexing_js_2.tril_indices_from; } });
Object.defineProperty(exports, "triu_indices", { enumerable: true, get: function () { return p2_indexing_js_2.triu_indices; } });
Object.defineProperty(exports, "triu_indices_from", { enumerable: true, get: function () { return p2_indexing_js_2.triu_indices_from; } });
var p2_array_js_1 = require("./p2-array.js");
Object.defineProperty(exports, "asarray", { enumerable: true, get: function () { return p2_array_js_1.asarray; } });
Object.defineProperty(exports, "asanyarray", { enumerable: true, get: function () { return p2_array_js_1.asanyarray; } });
Object.defineProperty(exports, "asarray_chkfinite", { enumerable: true, get: function () { return p2_array_js_1.asarray_chkfinite; } });
Object.defineProperty(exports, "ascontiguousarray", { enumerable: true, get: function () { return p2_array_js_1.ascontiguousarray; } });
Object.defineProperty(exports, "asfortranarray", { enumerable: true, get: function () { return p2_array_js_1.asfortranarray; } });
Object.defineProperty(exports, "requireArray", { enumerable: true, get: function () { return p2_array_js_1.requireArray; } });
Object.defineProperty(exports, "atleast_1d", { enumerable: true, get: function () { return p2_array_js_1.atleast_1d; } });
Object.defineProperty(exports, "atleast_2d", { enumerable: true, get: function () { return p2_array_js_1.atleast_2d; } });
Object.defineProperty(exports, "atleast_3d", { enumerable: true, get: function () { return p2_array_js_1.atleast_3d; } });
Object.defineProperty(exports, "logspace", { enumerable: true, get: function () { return p2_array_js_1.logspace; } });
Object.defineProperty(exports, "geomspace", { enumerable: true, get: function () { return p2_array_js_1.geomspace; } });
Object.defineProperty(exports, "indices", { enumerable: true, get: function () { return p2_array_js_1.indices; } });
Object.defineProperty(exports, "ix_", { enumerable: true, get: function () { return p2_array_js_1.ix_; } });
Object.defineProperty(exports, "ogrid", { enumerable: true, get: function () { return p2_array_js_1.ogrid; } });
Object.defineProperty(exports, "mgrid", { enumerable: true, get: function () { return p2_array_js_1.mgrid; } });
Object.defineProperty(exports, "vander", { enumerable: true, get: function () { return p2_array_js_1.vander; } });
function binaryTofileBuffer(a) {
    const data = (0, p2_internal_js_1.flatData)(a);
    const dtype = String(a.dtype);
    switch (dtype) {
        case 'float64': {
            const view = new Float64Array(data);
            return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
        }
        case 'float32': {
            const view = new Float32Array(data);
            return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
        }
        case 'int32': {
            const view = new Int32Array(data.map((v) => Math.trunc(v)));
            return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
        }
        case 'int16': {
            const view = new Int16Array(data.map((v) => Math.trunc(v)));
            return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
        }
        case 'int8': {
            const view = new Int8Array(data.map((v) => Math.trunc(v)));
            return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
        }
        case 'uint32': {
            const view = new Uint32Array(data.map((v) => Math.trunc(v)));
            return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
        }
        case 'uint16': {
            const view = new Uint16Array(data.map((v) => Math.trunc(v)));
            return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
        }
        case 'uint8': {
            const view = new Uint8Array(data.map((v) => Math.trunc(v)));
            return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
        }
        case 'bool': {
            const view = new Uint8Array(data.map((v) => (v !== 0 ? 1 : 0)));
            return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
        }
        default:
            throw new Error(`tofile(binary) does not support dtype '${dtype}'. Use text mode via { sep: ' ' } for this dtype.`);
    }
}
function installNdArrayInteropMethods() {
    const proto = loader_js_1.NdArray.prototype;
    if (!proto)
        return;
    if (typeof proto.tofile !== 'function') {
        Object.defineProperty(proto, 'tofile', {
            enumerable: false,
            configurable: true,
            writable: true,
            value: function tofile(path, opts = {}) {
                const sep = opts.sep ?? '';
                if (sep.length > 0) {
                    (0, node_fs_1.writeFileSync)(path, (0, p2_internal_js_1.flatData)(this).join(sep));
                    return;
                }
                (0, node_fs_1.writeFileSync)(path, binaryTofileBuffer(this));
            },
        });
    }
    if (typeof proto.__dlpack__ !== 'function') {
        Object.defineProperty(proto, '__dlpack__', {
            enumerable: false,
            configurable: true,
            writable: true,
            value: function __dlpack__() {
                return to_dlpack(this);
            },
        });
    }
    if (typeof proto.__dlpack_device__ !== 'function') {
        Object.defineProperty(proto, '__dlpack_device__', {
            enumerable: false,
            configurable: true,
            writable: true,
            value: function __dlpack_device__() {
                return [1, 0];
            },
        });
    }
}
installNdArrayInteropMethods();
var p2_misc_js_1 = require("./p2-misc.js");
Object.defineProperty(exports, "FlatIter", { enumerable: true, get: function () { return p2_misc_js_1.FlatIter; } });
Object.defineProperty(exports, "flatiter", { enumerable: true, get: function () { return p2_misc_js_1.flatiter; } });
Object.defineProperty(exports, "iterable", { enumerable: true, get: function () { return p2_misc_js_1.iterable; } });
Object.defineProperty(exports, "nditer", { enumerable: true, get: function () { return p2_misc_js_1.nditer; } });
Object.defineProperty(exports, "ndindex", { enumerable: true, get: function () { return p2_misc_js_1.ndindex; } });
Object.defineProperty(exports, "ndenumerate", { enumerable: true, get: function () { return p2_misc_js_1.ndenumerate; } });
Object.defineProperty(exports, "nested_iters", { enumerable: true, get: function () { return p2_misc_js_1.nested_iters; } });
Object.defineProperty(exports, "broadcast_shapes", { enumerable: true, get: function () { return p2_misc_js_1.broadcast_shapes; } });
Object.defineProperty(exports, "broadcast", { enumerable: true, get: function () { return p2_misc_js_1.broadcast; } });
Object.defineProperty(exports, "i0", { enumerable: true, get: function () { return p2_misc_js_1.i0; } });
Object.defineProperty(exports, "setbufsize", { enumerable: true, get: function () { return p2_misc_js_1.setbufsize; } });
Object.defineProperty(exports, "getbufsize", { enumerable: true, get: function () { return p2_misc_js_1.getbufsize; } });
Object.defineProperty(exports, "show_runtime", { enumerable: true, get: function () { return p2_misc_js_1.show_runtime; } });
Object.defineProperty(exports, "Nditer", { enumerable: true, get: function () { return p2_misc_js_1.Nditer; } });
Object.defineProperty(exports, "Broadcast", { enumerable: true, get: function () { return p2_misc_js_1.Broadcast; } });
// ---------------------------------------------------------------------------
// Sort/search completeness: unique
// ---------------------------------------------------------------------------
// Statistics domain
// ---------------------------------------------------------------------------
var p2_stats_js_1 = require("./p2-stats.js");
Object.defineProperty(exports, "unique", { enumerable: true, get: function () { return p2_stats_js_1.unique; } });
Object.defineProperty(exports, "uniqueWithIndices", { enumerable: true, get: function () { return p2_stats_js_1.uniqueWithIndices; } });
Object.defineProperty(exports, "quantile", { enumerable: true, get: function () { return p2_stats_js_1.quantile; } });
Object.defineProperty(exports, "percentile", { enumerable: true, get: function () { return p2_stats_js_1.percentile; } });
Object.defineProperty(exports, "nanquantile", { enumerable: true, get: function () { return p2_stats_js_1.nanquantile; } });
Object.defineProperty(exports, "nanpercentile", { enumerable: true, get: function () { return p2_stats_js_1.nanpercentile; } });
Object.defineProperty(exports, "nanmedian", { enumerable: true, get: function () { return p2_stats_js_1.nanmedian; } });
Object.defineProperty(exports, "nanvar", { enumerable: true, get: function () { return p2_stats_js_1.nanvar; } });
Object.defineProperty(exports, "nanstd", { enumerable: true, get: function () { return p2_stats_js_1.nanstd; } });
Object.defineProperty(exports, "nanprod", { enumerable: true, get: function () { return p2_stats_js_1.nanprod; } });
Object.defineProperty(exports, "nancumsum", { enumerable: true, get: function () { return p2_stats_js_1.nancumsum; } });
Object.defineProperty(exports, "nancumprod", { enumerable: true, get: function () { return p2_stats_js_1.nancumprod; } });
Object.defineProperty(exports, "histogram", { enumerable: true, get: function () { return p2_stats_js_1.histogram; } });
Object.defineProperty(exports, "histogram_bin_edges", { enumerable: true, get: function () { return p2_stats_js_1.histogram_bin_edges; } });
Object.defineProperty(exports, "cov", { enumerable: true, get: function () { return p2_stats_js_1.cov; } });
Object.defineProperty(exports, "corrcoef", { enumerable: true, get: function () { return p2_stats_js_1.corrcoef; } });
Object.defineProperty(exports, "nanargmin", { enumerable: true, get: function () { return p2_stats_js_1.nanargmin; } });
Object.defineProperty(exports, "nanargmax", { enumerable: true, get: function () { return p2_stats_js_1.nanargmax; } });
Object.defineProperty(exports, "average", { enumerable: true, get: function () { return p2_stats_js_1.average; } });
Object.defineProperty(exports, "countNonzero", { enumerable: true, get: function () { return p2_stats_js_1.countNonzero; } });
Object.defineProperty(exports, "ptp", { enumerable: true, get: function () { return p2_stats_js_1.ptp; } });
Object.defineProperty(exports, "any", { enumerable: true, get: function () { return p2_stats_js_1.any; } });
Object.defineProperty(exports, "all", { enumerable: true, get: function () { return p2_stats_js_1.all; } });
Object.defineProperty(exports, "anyWithAxis", { enumerable: true, get: function () { return p2_stats_js_1.anyWithAxis; } });
Object.defineProperty(exports, "allWithAxis", { enumerable: true, get: function () { return p2_stats_js_1.allWithAxis; } });
Object.defineProperty(exports, "countNonzeroWithAxis", { enumerable: true, get: function () { return p2_stats_js_1.countNonzeroWithAxis; } });
Object.defineProperty(exports, "ptpWithAxis", { enumerable: true, get: function () { return p2_stats_js_1.ptpWithAxis; } });
Object.defineProperty(exports, "nanargminWithAxis", { enumerable: true, get: function () { return p2_stats_js_1.nanargminWithAxis; } });
Object.defineProperty(exports, "nanargmaxWithAxis", { enumerable: true, get: function () { return p2_stats_js_1.nanargmaxWithAxis; } });
Object.defineProperty(exports, "averageWithAxis", { enumerable: true, get: function () { return p2_stats_js_1.averageWithAxis; } });
Object.defineProperty(exports, "bincount", { enumerable: true, get: function () { return p2_stats_js_1.bincount; } });
Object.defineProperty(exports, "digitize", { enumerable: true, get: function () { return p2_stats_js_1.digitize; } });
Object.defineProperty(exports, "histogram2d", { enumerable: true, get: function () { return p2_stats_js_1.histogram2d; } });
Object.defineProperty(exports, "histogramdd", { enumerable: true, get: function () { return p2_stats_js_1.histogramdd; } });
Object.defineProperty(exports, "sortComplex", { enumerable: true, get: function () { return p2_stats_js_1.sortComplex; } });
// ---------------------------------------------------------------------------
// Creation completeness
// ---------------------------------------------------------------------------
function diagflat(a, k = 0) {
    const flat = (0, p2_internal_js_1.flatData)(a);
    const v = (0, p2_internal_js_1.makeArray)(flat, [flat.length], a.dtype);
    return (0, loader_js_1.diag)((0, p2_internal_js_1.toActiveBackend)(v), k);
}
function tri(n, m, k = 0, dtype = 'float64') {
    const rows = n;
    const cols = m ?? n;
    if (!Number.isInteger(rows) || rows < 0 || !Number.isInteger(cols) || cols < 0) {
        throw new Error('tri expects non-negative integer dimensions');
    }
    const outSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)([rows, cols], 'tri output');
    const data = new Array(outSize);
    for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
            data[i * cols + j] = j <= i + k ? 1 : 0;
        }
    }
    return (0, p2_internal_js_1.makeArray)(data, [rows, cols], dtype);
}
function tile(a, reps) {
    const repsRaw = typeof reps === 'number' ? [reps] : reps.slice();
    if (repsRaw.some((r) => !Number.isInteger(r) || r < 0)) {
        throw new Error('tile reps must be non-negative integers');
    }
    const inShape = Array.from(a.shape);
    const ndim = Math.max(inShape.length, repsRaw.length);
    const shapeAligned = new Array(ndim - inShape.length).fill(1).concat(inShape);
    const repsAligned = new Array(ndim - repsRaw.length).fill(1).concat(repsRaw);
    const outShape = shapeAligned.map((d, i) => d * repsAligned[i]);
    const outSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(outShape, 'tile output');
    const src = (0, p2_internal_js_1.flatData)(a);
    const data = new Array(outSize);
    for (let flat = 0; flat < outSize; flat++) {
        const outIdx = (0, p2_internal_js_1.unflattenIndex)(flat, outShape);
        const inIdx = outIdx.map((v, i) => (shapeAligned[i] === 0 ? 0 : v % shapeAligned[i]));
        data[flat] = src[(0, p2_internal_js_1.flatIndex)(inIdx, shapeAligned)] ?? 0;
    }
    return (0, p2_internal_js_1.makeArray)(data, outShape, a.dtype);
}
function repeat(a, repeats, axis) {
    const shape = Array.from(a.shape);
    const src = (0, p2_internal_js_1.flatData)(a);
    const isScalarRepeat = typeof repeats === 'number';
    if (axis === undefined) {
        const flat = src;
        const repCounts = isScalarRepeat
            ? new Array(flat.length).fill(repeats)
            : repeats.slice();
        if (repCounts.length !== flat.length) {
            throw new Error(`repeat count length ${repCounts.length} does not match array size ${flat.length}`);
        }
        if (repCounts.some((r) => !Number.isSafeInteger(r) || r < 0)) {
            throw new Error('repeat counts must be non-negative integers');
        }
        const outLength = (0, p2_internal_js_1.checkedNonnegativeIntegerSum)(repCounts, 'repeat output');
        const out = new Array(outLength);
        let outputIndex = 0;
        for (let i = 0; i < flat.length; i++) {
            for (let r = 0; r < repCounts[i]; r++)
                out[outputIndex++] = flat[i];
        }
        return (0, p2_internal_js_1.makeArray)(out, [out.length], a.dtype);
    }
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, shape.length);
    const axisLen = shape[ax];
    const repCounts = isScalarRepeat
        ? new Array(axisLen).fill(repeats)
        : repeats.slice();
    if (repCounts.length !== axisLen) {
        throw new Error(`repeat count length ${repCounts.length} does not match axis length ${axisLen}`);
    }
    if (repCounts.some((r) => !Number.isSafeInteger(r) || r < 0)) {
        throw new Error('repeat counts must be non-negative integers');
    }
    const repeatedAxisLength = (0, p2_internal_js_1.checkedNonnegativeIntegerSum)(repCounts, 'repeat axis map');
    const mapOutToSrc = new Array(repeatedAxisLength);
    let mappedIndex = 0;
    for (let i = 0; i < axisLen; i++) {
        for (let r = 0; r < repCounts[i]; r++)
            mapOutToSrc[mappedIndex++] = i;
    }
    const outShape = shape.slice();
    outShape[ax] = mapOutToSrc.length;
    const outSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(outShape, 'repeat output');
    const out = new Array(outSize);
    for (let flat = 0; flat < outSize; flat++) {
        const outIdx = (0, p2_internal_js_1.unflattenIndex)(flat, outShape);
        const srcIdx = outIdx.slice();
        srcIdx[ax] = mapOutToSrc[outIdx[ax]];
        out[flat] = src[(0, p2_internal_js_1.flatIndex)(srcIdx, shape)] ?? 0;
    }
    return (0, p2_internal_js_1.makeArray)(out, outShape, a.dtype);
}
function normalizePadWidth(padWidth, ndim) {
    const ensureInt = (v, label) => {
        if (!Number.isSafeInteger(v) || v < 0 || v > allocation_guards_js_1.INT32_MAX) {
            throw new Error(`${label} must be a cross-backend non-negative safe integer`);
        }
        return v;
    };
    if (typeof padWidth === 'number') {
        const v = ensureInt(padWidth, 'pad_width');
        return Array.from({ length: ndim }, () => [v, v]);
    }
    if (Array.isArray(padWidth) && padWidth.length === 2 && !Array.isArray(padWidth[0])) {
        const before = ensureInt(Number(padWidth[0]), 'pad_width[0]');
        const after = ensureInt(Number(padWidth[1]), 'pad_width[1]');
        return Array.from({ length: ndim }, () => [before, after]);
    }
    if (!Array.isArray(padWidth) || padWidth.length !== ndim) {
        throw new Error(`pad_width must provide ${ndim} entries for ${ndim}-D input`);
    }
    return padWidth.map((entry, axis) => {
        if (typeof entry === 'number') {
            const v = ensureInt(entry, `pad_width[${axis}]`);
            return [v, v];
        }
        if (Array.isArray(entry) && entry.length === 2) {
            const before = ensureInt(Number(entry[0]), `pad_width[${axis}][0]`);
            const after = ensureInt(Number(entry[1]), `pad_width[${axis}][1]`);
            return [before, after];
        }
        throw new Error(`invalid pad_width entry at axis ${axis}`);
    });
}
function normalizeConstantValues(constantValues, ndim) {
    if (constantValues === undefined) {
        return Array.from({ length: ndim }, () => [0, 0]);
    }
    const pairs = normalizePadWidth(constantValues, ndim);
    return pairs.map(([a0, b0]) => [a0, b0]);
}
function normalizeFlatIndices(indices, len, mode) {
    return indices.map((raw) => {
        let idx = Math.trunc(raw);
        if (mode === 'wrap') {
            if (len === 0)
                throw new Error('cannot wrap indices for an empty array');
            idx = ((idx % len) + len) % len;
            return idx;
        }
        if (mode === 'clip') {
            if (len === 0)
                return 0;
            return Math.max(0, Math.min(len - 1, idx));
        }
        if (idx < 0)
            idx += len;
        if (idx < 0 || idx >= len)
            throw new Error(`index ${raw} is out of bounds for size ${len}`);
        return idx;
    });
}
function normalizeDeleteObj(obj, axisLen) {
    if (typeof obj === 'number') {
        return normalizeFlatIndices([obj], axisLen, 'raise');
    }
    if (Array.isArray(obj)) {
        return normalizeFlatIndices(obj.map((v) => Math.trunc(v)), axisLen, 'raise');
    }
    if ((0, p2_internal_js_1.isNdArrayLike)(obj)) {
        return normalizeFlatIndices((0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)(obj)).map((v) => Math.trunc(v)), axisLen, 'raise');
    }
    const startRaw = obj.start ?? 0;
    const stopRaw = obj.stop ?? axisLen;
    const stepRaw = obj.step ?? 1;
    if (!Number.isInteger(startRaw) || !Number.isInteger(stopRaw) || !Number.isInteger(stepRaw) || stepRaw === 0) {
        throw new Error('slice obj requires integer start/stop/step and non-zero step');
    }
    let start = startRaw;
    let stop = stopRaw;
    const step = stepRaw;
    if (start < 0)
        start += axisLen;
    if (stop < 0)
        stop += axisLen;
    if (step > 0) {
        start = Math.max(0, Math.min(axisLen, start));
        stop = Math.max(0, Math.min(axisLen, stop));
    }
    else {
        start = Math.max(-1, Math.min(axisLen - 1, start));
        stop = Math.max(-1, Math.min(axisLen - 1, stop));
    }
    const out = [];
    if (step > 0) {
        for (let i = start; i < stop; i += step)
            out.push(i);
    }
    else {
        for (let i = start; i > stop; i += step)
            out.push(i);
    }
    return out;
}
function castArrayToDtype(a, dtype) {
    if (String(a.dtype) === dtype)
        return a;
    return a.astype(dtype);
}
function inferInsertPositions(obj, axisLen) {
    const raw = typeof obj === 'number'
        ? [obj]
        : Array.isArray(obj)
            ? obj.slice()
            : (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)(obj));
    return raw.map((v) => {
        let idx = Math.trunc(v);
        if (idx < 0)
            idx += axisLen;
        if (idx < 0)
            idx = 0;
        if (idx > axisLen)
            idx = axisLen;
        return idx;
    });
}
function append(a, values, axis) {
    const valuesArr = (0, p2_internal_js_1.asNdArray)(values);
    const dtype = result_type(a, valuesArr);
    const aa = castArrayToDtype(a, dtype);
    const vv = castArrayToDtype(valuesArr, dtype);
    // Some binding tiers may consume input arrays for concatenate-like calls.
    // Operate on copies so append() never invalidates caller-owned arrays.
    const aaCopy = aa.copy();
    const vvCopy = vv.copy();
    if (axis === undefined) {
        return (0, loader_js_1.concatenate)((0, p2_internal_js_1.toActiveBackendAll)([(0, p2_indexing_js_1.ravel)(aaCopy), (0, p2_indexing_js_1.ravel)(vvCopy)]), 0);
    }
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, aaCopy.ndim);
    return (0, loader_js_1.concatenate)((0, p2_internal_js_1.toActiveBackendAll)([aaCopy, vvCopy]), ax);
}
function delete_(a, obj, axis) {
    const src = axis === undefined ? (0, p2_indexing_js_1.ravel)(a) : a;
    const ax = axis === undefined ? 0 : (0, p2_internal_js_1.normalizeAxis)(axis, src.ndim);
    const axisLen = src.shape[ax];
    const drops = new Set(normalizeDeleteObj(obj, axisLen));
    const keep = [];
    for (let i = 0; i < axisLen; i++)
        if (!drops.has(i))
            keep.push(i);
    return src.take(keep, ax);
}
function insert(a, obj, values, axis) {
    const src = axis === undefined ? (0, p2_indexing_js_1.ravel)(a) : a;
    const ax = axis === undefined ? 0 : (0, p2_internal_js_1.normalizeAxis)(axis, src.ndim);
    const axisLen = src.shape[ax];
    const objIsScalar = typeof obj === 'number';
    let positions = inferInsertPositions(obj, axisLen);
    const valsInput = (0, p2_internal_js_1.asNdArray)(values);
    if (objIsScalar && valsInput.ndim === src.ndim) {
        const axisVals = valsInput.shape[ax] ?? 0;
        if (axisVals > 1) {
            positions = new Array(axisVals).fill(positions[0] ?? 0);
        }
    }
    const insertCount = positions.length;
    if (insertCount === 0)
        return src.copy();
    const dtype = result_type(src, valsInput);
    const srcCast = castArrayToDtype(src, dtype);
    const srcShape = Array.from(srcCast.shape);
    const nonAxisShape = srcShape.slice(0, ax).concat(srcShape.slice(ax + 1));
    let vals;
    if (valsInput.ndim === 0) {
        const shape = srcShape.slice();
        shape[ax] = insertCount;
        const valuesSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shape, 'insert scalar values');
        vals = (0, p2_internal_js_1.makeArray)(new Array(valuesSize).fill(valsInput.item([])), shape, dtype);
    }
    else if (valsInput.ndim === srcCast.ndim - 1 && insertCount === 1) {
        const same = nonAxisShape.length === valsInput.shape.length
            && nonAxisShape.every((d, i) => d === valsInput.shape[i]);
        if (!same) {
            throw new Error(`values shape [${valsInput.shape}] is incompatible for insert into shape [${srcShape}]`);
        }
        const shape = srcShape.slice();
        shape[ax] = 1;
        vals = castArrayToDtype(valsInput.reshape(shape), dtype);
    }
    else {
        if (valsInput.ndim !== srcCast.ndim) {
            throw new Error(`values ndim ${valsInput.ndim} must be ${srcCast.ndim} for this insertion`);
        }
        const sameExceptAxis = nonAxisShape.every((d, i) => d === valsInput.shape[i < ax ? i : i + 1]);
        if (!sameExceptAxis) {
            throw new Error(`values shape [${valsInput.shape}] must match input shape [${srcShape}] except on axis ${ax}`);
        }
        const axisVals = valsInput.shape[ax];
        if (!(axisVals === insertCount || axisVals === 1)) {
            throw new Error(`values axis length ${axisVals} must be 1 or number of insertions (${insertCount})`);
        }
        vals = axisVals === insertCount
            ? castArrayToDtype(valsInput, dtype)
            : castArrayToDtype(repeat(valsInput, insertCount, ax), dtype);
    }
    const buckets = Array.from({ length: axisLen + 1 }, () => []);
    for (let i = 0; i < positions.length; i++)
        buckets[positions[i]].push(i);
    const parts = [];
    for (let boundary = 0; boundary <= axisLen; boundary++) {
        const ord = buckets[boundary];
        if (ord.length > 0) {
            parts.push(vals.take(ord, ax));
        }
        if (boundary < axisLen) {
            parts.push(srcCast.take([boundary], ax));
        }
    }
    return (0, loader_js_1.concatenate)((0, p2_internal_js_1.toActiveBackendAll)(parts), ax);
}
function resize(a, newShape) {
    const shape = (0, allocation_guards_js_1.validateShapeVector)(newShape, 'newShape');
    const outSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shape, 'resize output');
    const src = (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)(a));
    if (outSize === 0)
        return (0, p2_internal_js_1.makeArray)([], shape, a.dtype);
    if (src.length === 0)
        return (0, p2_internal_js_1.makeArray)(new Array(outSize).fill(0), shape, a.dtype);
    const out = new Array(outSize);
    for (let i = 0; i < outSize; i++)
        out[i] = src[i % src.length];
    return (0, p2_internal_js_1.makeArray)(out, shape, a.dtype);
}
function trim_zeros(filt, trim = 'fb') {
    if (!['f', 'b', 'fb', 'bf'].includes(trim))
        throw new Error("trim must be one of 'f', 'b', 'fb', 'bf'");
    const srcArr = Array.isArray(filt) ? (0, p2_internal_js_1.makeArray)(filt, [filt.length], 'float64') : (0, p2_indexing_js_1.ravel)(filt);
    const src = (0, p2_internal_js_1.flatData)(srcArr);
    let start = 0;
    let end = src.length;
    if (trim.includes('f')) {
        while (start < end && src[start] === 0)
            start += 1;
    }
    if (trim.includes('b')) {
        while (end > start && src[end - 1] === 0)
            end -= 1;
    }
    return (0, p2_internal_js_1.makeArray)(src.slice(start, end), [Math.max(0, end - start)], srcArr.dtype);
}
function pad(a, padWidth, mode = 'constant', kwargs = {}) {
    if (!['constant', 'edge', 'reflect'].includes(mode)) {
        throw new Error(`unsupported pad mode '${mode}'`);
    }
    const srcShape = Array.from(a.shape);
    const pads = normalizePadWidth(padWidth, srcShape.length);
    const outShape = (0, allocation_guards_js_1.validateShapeVector)(srcShape.map((d, i) => d + pads[i][0] + pads[i][1]), 'pad output shape');
    const outSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(outShape, 'pad output');
    const out = new Array(outSize);
    const src = (0, p2_internal_js_1.flatData)(a);
    const constVals = normalizeConstantValues(kwargs.constant_values, srcShape.length);
    for (let flat = 0; flat < outSize; flat++) {
        const outIdx = (0, p2_internal_js_1.unflattenIndex)(flat, outShape);
        const srcIdx = new Array(srcShape.length);
        let inBounds = true;
        for (let d = 0; d < srcShape.length; d++) {
            const raw = outIdx[d] - pads[d][0];
            const dim = srcShape[d];
            if (raw >= 0 && raw < dim) {
                srcIdx[d] = raw;
                continue;
            }
            if (mode === 'constant') {
                inBounds = false;
                break;
            }
            if (dim === 0)
                throw new Error(`${mode} mode cannot pad an empty axis (${d})`);
            if (mode === 'edge') {
                srcIdx[d] = Math.max(0, Math.min(dim - 1, raw));
            }
            else {
                if (dim === 1) {
                    srcIdx[d] = 0;
                }
                else {
                    let r = raw;
                    while (r < 0 || r >= dim) {
                        if (r < 0)
                            r = -r;
                        else
                            r = 2 * dim - 2 - r;
                    }
                    srcIdx[d] = r;
                }
            }
        }
        if (!inBounds) {
            let c = 0;
            for (let d = 0; d < srcShape.length; d++) {
                const raw = outIdx[d] - pads[d][0];
                if (raw < 0)
                    c = constVals[d][0];
                else if (raw >= srcShape[d])
                    c = constVals[d][1];
            }
            out[flat] = c;
        }
        else {
            out[flat] = src[(0, p2_internal_js_1.flatIndex)(srcIdx, srcShape)] ?? 0;
        }
    }
    return (0, p2_internal_js_1.makeArray)(out, outShape, a.dtype);
}
function choose(a, choices, mode = 'raise') {
    if (choices.length === 0)
        throw new Error('choose requires at least one choice array');
    let outShape = Array.from(a.shape);
    const choiceArrays = choices.map((c) => (0, p2_internal_js_1.asNdArray)(c));
    for (const c of choiceArrays)
        outShape = (0, p2_internal_js_1.computeBroadcastShape)(outShape, c.shape);
    const idxArr = (0, p2_indexing_js_1.broadcastTo)(a, outShape);
    const idx = (0, p2_internal_js_1.flatData)(idxArr).map((v) => Math.trunc(v));
    const dtype = choiceArrays.map((c) => String(c.dtype)).reduce((acc, dt) => promote_types(acc, dt));
    const prepared = choiceArrays.map((c) => (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.broadcastTo)(castArrayToDtype(c, dtype), outShape)));
    const out = new Array(idx.length);
    for (let i = 0; i < idx.length; i++) {
        let pick = idx[i];
        if (mode === 'wrap')
            pick = ((pick % prepared.length) + prepared.length) % prepared.length;
        else if (mode === 'clip')
            pick = Math.max(0, Math.min(prepared.length - 1, pick));
        else if (pick < 0 || pick >= prepared.length) {
            throw new Error(`invalid entry in choice array (${pick})`);
        }
        out[i] = prepared[pick][i] ?? 0;
    }
    return (0, p2_internal_js_1.makeArray)(out, outShape, dtype);
}
function place(arr, mask, vals) {
    const maskFlat = (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)(mask));
    const size = arr.size;
    if (maskFlat.length !== size)
        throw new Error(`mask size ${maskFlat.length} must match arr size ${size}`);
    const values = (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)((0, p2_internal_js_1.asNdArray)(vals)));
    if (values.length === 0)
        throw new Error('vals must not be empty');
    let vi = 0;
    const shape = Array.from(arr.shape);
    for (let flat = 0; flat < size; flat++) {
        if (maskFlat[flat] === 0)
            continue;
        const idx = (0, p2_internal_js_1.unflattenIndex)(flat, shape);
        arr.setItemScalar(idx, values[vi % values.length]);
        vi += 1;
    }
}
function put(arr, ind, v, mode = 'raise') {
    const rawIdx = Array.isArray(ind) ? ind.map((x) => Math.trunc(x)) : (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)(ind)).map((x) => Math.trunc(x));
    const idx = normalizeFlatIndices(rawIdx, arr.size, mode);
    const vals = (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)((0, p2_internal_js_1.asNdArray)(v)));
    if (vals.length === 0)
        throw new Error('v must not be empty');
    const shape = Array.from(arr.shape);
    for (let i = 0; i < idx.length; i++) {
        arr.setItemScalar((0, p2_internal_js_1.unflattenIndex)(idx[i], shape), vals[i % vals.length]);
    }
}
function putmask(arr, mask, values) {
    if (mask.size !== arr.size)
        throw new Error('mask and arr must have the same number of elements');
    const m = (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)(mask));
    const vals = (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)((0, p2_internal_js_1.asNdArray)(values)));
    if (vals.length === 0)
        throw new Error('values must not be empty');
    const shape = Array.from(arr.shape);
    for (let i = 0; i < m.length; i++) {
        if (m[i] === 0)
            continue;
        arr.setItemScalar((0, p2_internal_js_1.unflattenIndex)(i, shape), vals[i % vals.length]);
    }
}
function fill_diagonal(arr, val, wrap = false) {
    if (arr.ndim < 2)
        throw new Error('array must be at least 2-D');
    const shape = Array.from(arr.shape);
    let diagLen = 0;
    let indices = [];
    if (arr.ndim === 2) {
        const [rows, cols] = shape;
        diagLen = wrap ? rows : Math.min(rows, cols);
        indices = Array.from({ length: diagLen }, (_, i) => [i, i % cols]);
    }
    else {
        const n = shape[0];
        if (!shape.every((d) => d === n)) {
            throw new Error('all dimensions of input must be of equal length');
        }
        diagLen = n;
        indices = Array.from({ length: diagLen }, (_, i) => new Array(arr.ndim).fill(i));
    }
    const vals = (0, p2_internal_js_1.flatData)((0, p2_indexing_js_1.ravel)((0, p2_internal_js_1.asNdArray)(val)));
    if (vals.length === 0)
        throw new Error('val must not be empty');
    for (let i = 0; i < diagLen; i++)
        arr.setItemScalar(indices[i], vals[i % vals.length]);
}
function mask_indices(n, maskFunc, k = 0) {
    if (!Number.isInteger(n) || n < 0)
        throw new Error(`n must be a non-negative integer, got ${n}`);
    const probeSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)([n, n], 'mask_indices probe');
    const probe = (0, p2_internal_js_1.makeArray)(new Array(probeSize).fill(1), [n, n], 'bool');
    const mask = maskFunc(probe, k);
    if (!(0, p2_internal_js_1.isNdArrayLike)(mask) || mask.ndim !== 2 || mask.shape[0] !== n || mask.shape[1] !== n) {
        throw new Error(`mask_func must return an ndarray of shape [${n}, ${n}]`);
    }
    const rows = [];
    const cols = [];
    const data = (0, p2_internal_js_1.flatData)(mask);
    for (let i = 0; i < data.length; i++) {
        if (data[i] === 0)
            continue;
        const idx = (0, p2_internal_js_1.unflattenIndex)(i, [n, n]);
        rows.push(idx[0]);
        cols.push(idx[1]);
    }
    return [(0, p2_internal_js_1.makeArray)(rows, [rows.length], 'int32'), (0, p2_internal_js_1.makeArray)(cols, [cols.length], 'int32')];
}
// Ufunc domain
// ---------------------------------------------------------------------------
var p2_ufunc_js_1 = require("./p2-ufunc.js");
Object.defineProperty(exports, "square", { enumerable: true, get: function () { return p2_ufunc_js_1.square; } });
Object.defineProperty(exports, "log2", { enumerable: true, get: function () { return p2_ufunc_js_1.log2; } });
Object.defineProperty(exports, "log10", { enumerable: true, get: function () { return p2_ufunc_js_1.log10; } });
Object.defineProperty(exports, "log1p", { enumerable: true, get: function () { return p2_ufunc_js_1.log1p; } });
Object.defineProperty(exports, "expm1", { enumerable: true, get: function () { return p2_ufunc_js_1.expm1; } });
Object.defineProperty(exports, "positive", { enumerable: true, get: function () { return p2_ufunc_js_1.positive; } });
Object.defineProperty(exports, "reciprocal", { enumerable: true, get: function () { return p2_ufunc_js_1.reciprocal; } });
Object.defineProperty(exports, "exp2", { enumerable: true, get: function () { return p2_ufunc_js_1.exp2; } });
Object.defineProperty(exports, "arcsinh", { enumerable: true, get: function () { return p2_ufunc_js_1.arcsinh; } });
Object.defineProperty(exports, "arccosh", { enumerable: true, get: function () { return p2_ufunc_js_1.arccosh; } });
Object.defineProperty(exports, "arctanh", { enumerable: true, get: function () { return p2_ufunc_js_1.arctanh; } });
Object.defineProperty(exports, "asinh", { enumerable: true, get: function () { return p2_ufunc_js_1.asinh; } });
Object.defineProperty(exports, "acosh", { enumerable: true, get: function () { return p2_ufunc_js_1.acosh; } });
Object.defineProperty(exports, "atanh", { enumerable: true, get: function () { return p2_ufunc_js_1.atanh; } });
Object.defineProperty(exports, "trunc", { enumerable: true, get: function () { return p2_ufunc_js_1.trunc; } });
Object.defineProperty(exports, "fix", { enumerable: true, get: function () { return p2_ufunc_js_1.fix; } });
Object.defineProperty(exports, "rint", { enumerable: true, get: function () { return p2_ufunc_js_1.rint; } });
Object.defineProperty(exports, "sinc", { enumerable: true, get: function () { return p2_ufunc_js_1.sinc; } });
Object.defineProperty(exports, "copysign", { enumerable: true, get: function () { return p2_ufunc_js_1.copysign; } });
Object.defineProperty(exports, "logaddexp", { enumerable: true, get: function () { return p2_ufunc_js_1.logaddexp; } });
Object.defineProperty(exports, "logaddexp2", { enumerable: true, get: function () { return p2_ufunc_js_1.logaddexp2; } });
Object.defineProperty(exports, "frexp", { enumerable: true, get: function () { return p2_ufunc_js_1.frexp; } });
Object.defineProperty(exports, "ldexp", { enumerable: true, get: function () { return p2_ufunc_js_1.ldexp; } });
Object.defineProperty(exports, "nextafter", { enumerable: true, get: function () { return p2_ufunc_js_1.nextafter; } });
Object.defineProperty(exports, "spacing", { enumerable: true, get: function () { return p2_ufunc_js_1.spacing; } });
Object.defineProperty(exports, "gcd", { enumerable: true, get: function () { return p2_ufunc_js_1.gcd; } });
Object.defineProperty(exports, "lcm", { enumerable: true, get: function () { return p2_ufunc_js_1.lcm; } });
Object.defineProperty(exports, "floor_divide", { enumerable: true, get: function () { return p2_ufunc_js_1.floor_divide; } });
Object.defineProperty(exports, "float_power", { enumerable: true, get: function () { return p2_ufunc_js_1.float_power; } });
Object.defineProperty(exports, "modf", { enumerable: true, get: function () { return p2_ufunc_js_1.modf; } });
Object.defineProperty(exports, "divmod", { enumerable: true, get: function () { return p2_ufunc_js_1.divmod; } });
Object.defineProperty(exports, "sin", { enumerable: true, get: function () { return p2_ufunc_js_1.sin; } });
Object.defineProperty(exports, "cos", { enumerable: true, get: function () { return p2_ufunc_js_1.cos; } });
Object.defineProperty(exports, "tan", { enumerable: true, get: function () { return p2_ufunc_js_1.tan; } });
Object.defineProperty(exports, "arcsin", { enumerable: true, get: function () { return p2_ufunc_js_1.arcsin; } });
Object.defineProperty(exports, "arccos", { enumerable: true, get: function () { return p2_ufunc_js_1.arccos; } });
Object.defineProperty(exports, "arctan", { enumerable: true, get: function () { return p2_ufunc_js_1.arctan; } });
Object.defineProperty(exports, "arctan2", { enumerable: true, get: function () { return p2_ufunc_js_1.arctan2; } });
Object.defineProperty(exports, "sinh", { enumerable: true, get: function () { return p2_ufunc_js_1.sinh; } });
Object.defineProperty(exports, "cosh", { enumerable: true, get: function () { return p2_ufunc_js_1.cosh; } });
Object.defineProperty(exports, "tanh", { enumerable: true, get: function () { return p2_ufunc_js_1.tanh; } });
Object.defineProperty(exports, "isfinite", { enumerable: true, get: function () { return p2_ufunc_js_1.isfinite; } });
Object.defineProperty(exports, "isnan", { enumerable: true, get: function () { return p2_ufunc_js_1.isnan; } });
Object.defineProperty(exports, "isinf", { enumerable: true, get: function () { return p2_ufunc_js_1.isinf; } });
Object.defineProperty(exports, "sign", { enumerable: true, get: function () { return p2_ufunc_js_1.sign; } });
Object.defineProperty(exports, "signbit", { enumerable: true, get: function () { return p2_ufunc_js_1.signbit; } });
Object.defineProperty(exports, "mod", { enumerable: true, get: function () { return p2_ufunc_js_1.mod; } });
Object.defineProperty(exports, "remainder", { enumerable: true, get: function () { return p2_ufunc_js_1.remainder; } });
Object.defineProperty(exports, "fmod", { enumerable: true, get: function () { return p2_ufunc_js_1.fmod; } });
Object.defineProperty(exports, "floor", { enumerable: true, get: function () { return p2_ufunc_js_1.floor; } });
Object.defineProperty(exports, "ceil", { enumerable: true, get: function () { return p2_ufunc_js_1.ceil; } });
Object.defineProperty(exports, "round", { enumerable: true, get: function () { return p2_ufunc_js_1.round; } });
Object.defineProperty(exports, "maximum", { enumerable: true, get: function () { return p2_ufunc_js_1.maximum; } });
Object.defineProperty(exports, "minimum", { enumerable: true, get: function () { return p2_ufunc_js_1.minimum; } });
Object.defineProperty(exports, "fmax", { enumerable: true, get: function () { return p2_ufunc_js_1.fmax; } });
Object.defineProperty(exports, "fmin", { enumerable: true, get: function () { return p2_ufunc_js_1.fmin; } });
Object.defineProperty(exports, "heaviside", { enumerable: true, get: function () { return p2_ufunc_js_1.heaviside; } });
Object.defineProperty(exports, "real", { enumerable: true, get: function () { return p2_ufunc_js_1.real; } });
Object.defineProperty(exports, "imag", { enumerable: true, get: function () { return p2_ufunc_js_1.imag; } });
Object.defineProperty(exports, "conj", { enumerable: true, get: function () { return p2_ufunc_js_1.conj; } });
Object.defineProperty(exports, "conjugate", { enumerable: true, get: function () { return p2_ufunc_js_1.conjugate; } });
Object.defineProperty(exports, "logicalAnd", { enumerable: true, get: function () { return p2_ufunc_js_1.logicalAnd; } });
Object.defineProperty(exports, "logicalOr", { enumerable: true, get: function () { return p2_ufunc_js_1.logicalOr; } });
Object.defineProperty(exports, "logicalXor", { enumerable: true, get: function () { return p2_ufunc_js_1.logicalXor; } });
Object.defineProperty(exports, "logicalNot", { enumerable: true, get: function () { return p2_ufunc_js_1.logicalNot; } });
Object.defineProperty(exports, "isclose", { enumerable: true, get: function () { return p2_ufunc_js_1.isclose; } });
Object.defineProperty(exports, "allclose", { enumerable: true, get: function () { return p2_ufunc_js_1.allclose; } });
Object.defineProperty(exports, "bitwiseAnd", { enumerable: true, get: function () { return p2_ufunc_js_1.bitwiseAnd; } });
Object.defineProperty(exports, "bitwiseOr", { enumerable: true, get: function () { return p2_ufunc_js_1.bitwiseOr; } });
Object.defineProperty(exports, "bitwiseXor", { enumerable: true, get: function () { return p2_ufunc_js_1.bitwiseXor; } });
Object.defineProperty(exports, "bitwiseInvert", { enumerable: true, get: function () { return p2_ufunc_js_1.bitwiseInvert; } });
Object.defineProperty(exports, "leftShift", { enumerable: true, get: function () { return p2_ufunc_js_1.leftShift; } });
Object.defineProperty(exports, "rightShift", { enumerable: true, get: function () { return p2_ufunc_js_1.rightShift; } });
// Set routines
// ---------------------------------------------------------------------------
var p2_setops_js_1 = require("./p2-setops.js");
Object.defineProperty(exports, "isin", { enumerable: true, get: function () { return p2_setops_js_1.isin; } });
Object.defineProperty(exports, "in1d", { enumerable: true, get: function () { return p2_setops_js_1.in1d; } });
Object.defineProperty(exports, "intersect1d", { enumerable: true, get: function () { return p2_setops_js_1.intersect1d; } });
Object.defineProperty(exports, "union1d", { enumerable: true, get: function () { return p2_setops_js_1.union1d; } });
Object.defineProperty(exports, "setdiff1d", { enumerable: true, get: function () { return p2_setops_js_1.setdiff1d; } });
Object.defineProperty(exports, "setxor1d", { enumerable: true, get: function () { return p2_setops_js_1.setxor1d; } });
// The flattened experimental partitioning helpers share p2-stats' existing
// sorting owner; retain this barrel for historical deep imports.
var p2_stats_js_2 = require("./p2-stats.js");
Object.defineProperty(exports, "partition", { enumerable: true, get: function () { return p2_stats_js_2.partition; } });
Object.defineProperty(exports, "argpartition", { enumerable: true, get: function () { return p2_stats_js_2.argpartition; } });
Object.defineProperty(exports, "lexsort", { enumerable: true, get: function () { return p2_stats_js_2.lexsort; } });
// The experimental composition helpers share a focused owner; retain this
// barrel for historical deep imports.
var p2_stack_js_1 = require("./p2-stack.js");
Object.defineProperty(exports, "block", { enumerable: true, get: function () { return p2_stack_js_1.block; } });
Object.defineProperty(exports, "dstack", { enumerable: true, get: function () { return p2_stack_js_1.dstack; } });
Object.defineProperty(exports, "columnStack", { enumerable: true, get: function () { return p2_stack_js_1.columnStack; } });
Object.defineProperty(exports, "rowStack", { enumerable: true, get: function () { return p2_stack_js_1.rowStack; } });
Object.defineProperty(exports, "vsplit", { enumerable: true, get: function () { return p2_stack_js_1.vsplit; } });
Object.defineProperty(exports, "hsplit", { enumerable: true, get: function () { return p2_stack_js_1.hsplit; } });
Object.defineProperty(exports, "dsplit", { enumerable: true, get: function () { return p2_stack_js_1.dsplit; } });
Object.defineProperty(exports, "unstack", { enumerable: true, get: function () { return p2_stack_js_1.unstack; } });
// ---------------------------------------------------------------------------
// Miscellaneous helpers
// ---------------------------------------------------------------------------
function nanToNum(a, nan = 0, posinf, neginf) {
    const pinf = posinf ?? 1.7976931348623157e+308;
    const ninf = neginf ?? -1.7976931348623157e+308;
    return (0, p2_ufunc_internal_js_1.unaryMap)(a, (x) => {
        if (Number.isNaN(x))
            return nan;
        if (x === Number.POSITIVE_INFINITY)
            return pinf;
        if (x === Number.NEGATIVE_INFINITY)
            return ninf;
        return x;
    }, a.dtype);
}
function applyAlongAxis(func, axis, a) {
    const shape = Array.from(a.shape);
    const ax = (0, p2_internal_js_1.normalizeAxis)(axis, shape.length);
    const axLen = shape[ax];
    const outerShape = [...shape.slice(0, ax), ...shape.slice(ax + 1)];
    const outerSize = (0, p2_internal_js_1.product)(outerShape);
    const results = [];
    for (let outer = 0; outer < outerSize; outer++) {
        const outerIdx = (0, p2_internal_js_1.unflattenIndex)(outer, outerShape);
        const sliceData = new Array(axLen);
        for (let k = 0; k < axLen; k++) {
            const fullIdx = [...outerIdx.slice(0, ax), k, ...outerIdx.slice(ax)];
            sliceData[k] = a.item(fullIdx);
        }
        const sliceArr = (0, p2_internal_js_1.makeArray)(sliceData, [axLen], a.dtype);
        const res = func(sliceArr);
        if (typeof res === 'number') {
            results.push([res]);
        }
        else {
            results.push((0, p2_internal_js_1.flatData)(res));
        }
    }
    const innerLen = results[0]?.length ?? 0;
    if (innerLen === 1) {
        const out = results.map((r) => r[0]);
        return (0, p2_internal_js_1.makeArray)(out, outerShape.length > 0 ? outerShape : [out.length], 'float64');
    }
    const outShape = [...outerShape, innerLen];
    const out = results.flat();
    return (0, p2_internal_js_1.makeArray)(out, outShape, 'float64');
}
function vectorize(fn) {
    return (...args) => {
        if (args.length === 0)
            throw new Error('vectorize requires at least one argument');
        // Broadcast all inputs together
        let result = args[0];
        for (let i = 1; i < args.length; i++) {
            [result] = (0, p2_indexing_js_1.broadcastArrays)(result, args[i]);
        }
        // Simple: broadcast all to same shape
        const targetShape = result.shape;
        const bArgs = args.map((a) => (0, p2_indexing_js_1.broadcastTo)(a, Array.from(targetShape)));
        const flatArgs = bArgs.map(p2_internal_js_1.flatData);
        const size = (0, p2_internal_js_1.product)(Array.from(targetShape));
        const out = new Array(size);
        for (let i = 0; i < size; i++) {
            out[i] = fn(...flatArgs.map((f) => f[i]));
        }
        return (0, p2_internal_js_1.makeArray)(out, Array.from(targetShape), 'float64');
    };
}
function select(condlist, choicelist, defaultVal = 0) {
    if (condlist.length !== choicelist.length) {
        throw new Error('condlist and choicelist must be the same length');
    }
    if (condlist.length === 0)
        throw new Error('select requires at least one condition');
    const shape = Array.from(condlist[0].shape);
    const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shape, 'select output');
    const out = new Array(size).fill(defaultVal);
    const conds = condlist.map(p2_internal_js_1.flatData);
    const choices = choicelist.map(p2_internal_js_1.flatData);
    // Last condition has lowest priority (first match wins, like NumPy)
    for (let i = condlist.length - 1; i >= 0; i--) {
        for (let j = 0; j < size; j++) {
            if (conds[i][j] !== 0)
                out[j] = choices[i][j];
        }
    }
    return (0, p2_internal_js_1.makeArray)(out, shape, 'float64');
}
function convolve(a, v, mode = 'full') {
    const aData = (0, p2_internal_js_1.flatData)(a);
    const vData = (0, p2_internal_js_1.flatData)(v);
    const n = aData.length;
    const m = vData.length;
    const fullLen = n + m - 1;
    const full = new Array(fullLen).fill(0);
    for (let i = 0; i < n; i++) {
        for (let j = 0; j < m; j++) {
            full[i + j] += aData[i] * vData[j];
        }
    }
    if (mode === 'full')
        return (0, p2_internal_js_1.makeArray)(full, [fullLen], 'float64');
    if (mode === 'valid') {
        const validLen = Math.max(n, m) - Math.min(n, m) + 1;
        const start = Math.min(n, m) - 1;
        return (0, p2_internal_js_1.makeArray)(full.slice(start, start + validLen), [validLen], 'float64');
    }
    // 'same': output length = max(n, m)
    const sameLen = Math.max(n, m);
    const start = Math.floor((fullLen - sameLen) / 2);
    return (0, p2_internal_js_1.makeArray)(full.slice(start, start + sameLen), [sameLen], 'float64');
}
function correlate(a, v, mode = 'valid') {
    const vData = (0, p2_internal_js_1.flatData)(v);
    const reversed = (0, p2_internal_js_1.makeArray)(vData.slice().reverse(), Array.from(v.shape), v.dtype);
    return convolve(a, reversed, mode);
}
function interp(x, xp, fp) {
    const xData = (0, p2_internal_js_1.flatData)(x);
    const xpData = (0, p2_internal_js_1.flatData)(xp);
    const fpData = (0, p2_internal_js_1.flatData)(fp);
    if (xpData.length !== fpData.length)
        throw new Error('xp and fp must have the same length');
    const n = xpData.length;
    const out = xData.map((xi) => {
        if (xi <= xpData[0])
            return fpData[0];
        if (xi >= xpData[n - 1])
            return fpData[n - 1];
        // Binary search
        let lo = 0;
        let hi = n - 1;
        while (lo < hi - 1) {
            const mid = (lo + hi) >> 1;
            if (xpData[mid] <= xi)
                lo = mid;
            else
                hi = mid;
        }
        const t = (xi - xpData[lo]) / (xpData[hi] - xpData[lo]);
        return fpData[lo] + t * (fpData[hi] - fpData[lo]);
    });
    return (0, p2_internal_js_1.makeArray)(out, Array.from(x.shape), 'float64');
}
// ---------------------------------------------------------------------------
var p2_linalg_js_1 = require("./p2-linalg.js");
Object.defineProperty(exports, "linalg", { enumerable: true, get: function () { return p2_linalg_js_1.linalg; } });
Object.defineProperty(exports, "lu", { enumerable: true, get: function () { return p2_linalg_js_1.lu; } });
Object.defineProperty(exports, "eig", { enumerable: true, get: function () { return p2_linalg_js_1.eig; } });
Object.defineProperty(exports, "trace", { enumerable: true, get: function () { return p2_linalg_js_1.trace; } });
Object.defineProperty(exports, "outer", { enumerable: true, get: function () { return p2_linalg_js_1.outer; } });
Object.defineProperty(exports, "cross", { enumerable: true, get: function () { return p2_linalg_js_1.cross; } });
Object.defineProperty(exports, "kron", { enumerable: true, get: function () { return p2_linalg_js_1.kron; } });
Object.defineProperty(exports, "tensordot", { enumerable: true, get: function () { return p2_linalg_js_1.tensordot; } });
Object.defineProperty(exports, "multiDot", { enumerable: true, get: function () { return p2_linalg_js_1.multiDot; } });
Object.defineProperty(exports, "cond", { enumerable: true, get: function () { return p2_linalg_js_1.cond; } });
Object.defineProperty(exports, "eigh", { enumerable: true, get: function () { return p2_linalg_js_1.eigh; } });
Object.defineProperty(exports, "eigvals", { enumerable: true, get: function () { return p2_linalg_js_1.eigvals; } });
Object.defineProperty(exports, "eigvalsh", { enumerable: true, get: function () { return p2_linalg_js_1.eigvalsh; } });
Object.defineProperty(exports, "vdot", { enumerable: true, get: function () { return p2_linalg_js_1.vdot; } });
Object.defineProperty(exports, "inner", { enumerable: true, get: function () { return p2_linalg_js_1.inner; } });
Object.defineProperty(exports, "vecdot", { enumerable: true, get: function () { return p2_linalg_js_1.vecdot; } });
Object.defineProperty(exports, "matvec", { enumerable: true, get: function () { return p2_linalg_js_1.matvec; } });
Object.defineProperty(exports, "vecmat", { enumerable: true, get: function () { return p2_linalg_js_1.vecmat; } });
Object.defineProperty(exports, "einsum_path", { enumerable: true, get: function () { return p2_linalg_js_1.einsum_path; } });
Object.defineProperty(exports, "slogdet", { enumerable: true, get: function () { return p2_linalg_js_1.slogdet; } });
Object.defineProperty(exports, "matrix_power", { enumerable: true, get: function () { return p2_linalg_js_1.matrix_power; } });
Object.defineProperty(exports, "tensorinv", { enumerable: true, get: function () { return p2_linalg_js_1.tensorinv; } });
Object.defineProperty(exports, "tensorsolve", { enumerable: true, get: function () { return p2_linalg_js_1.tensorsolve; } });
Object.defineProperty(exports, "matrix_norm", { enumerable: true, get: function () { return p2_linalg_js_1.matrix_norm; } });
Object.defineProperty(exports, "vector_norm", { enumerable: true, get: function () { return p2_linalg_js_1.vector_norm; } });
Object.defineProperty(exports, "svdvals", { enumerable: true, get: function () { return p2_linalg_js_1.svdvals; } });
Object.defineProperty(exports, "einsum", { enumerable: true, get: function () { return p2_linalg_js_1.einsum; } });
Object.defineProperty(exports, "linalgDiagonal", { enumerable: true, get: function () { return p2_linalg_js_1.linalgDiagonal; } });
// FFT compatibility exports
var p2_fft_js_1 = require("./p2-fft.js");
Object.defineProperty(exports, "fft", { enumerable: true, get: function () { return p2_fft_js_1.fft; } });
Object.defineProperty(exports, "ifft", { enumerable: true, get: function () { return p2_fft_js_1.ifft; } });
Object.defineProperty(exports, "rfft", { enumerable: true, get: function () { return p2_fft_js_1.rfft; } });
Object.defineProperty(exports, "irfft", { enumerable: true, get: function () { return p2_fft_js_1.irfft; } });
Object.defineProperty(exports, "fftfreq", { enumerable: true, get: function () { return p2_fft_js_1.fftfreq; } });
Object.defineProperty(exports, "rfftfreq", { enumerable: true, get: function () { return p2_fft_js_1.rfftfreq; } });
Object.defineProperty(exports, "fftshift", { enumerable: true, get: function () { return p2_fft_js_1.fftshift; } });
Object.defineProperty(exports, "ifftshift", { enumerable: true, get: function () { return p2_fft_js_1.ifftshift; } });
Object.defineProperty(exports, "fft2", { enumerable: true, get: function () { return p2_fft_js_1.fft2; } });
Object.defineProperty(exports, "ifft2", { enumerable: true, get: function () { return p2_fft_js_1.ifft2; } });
Object.defineProperty(exports, "fftn", { enumerable: true, get: function () { return p2_fft_js_1.fftn; } });
Object.defineProperty(exports, "ifftn", { enumerable: true, get: function () { return p2_fft_js_1.ifftn; } });
Object.defineProperty(exports, "rfftn", { enumerable: true, get: function () { return p2_fft_js_1.rfftn; } });
Object.defineProperty(exports, "irfftn", { enumerable: true, get: function () { return p2_fft_js_1.irfftn; } });
Object.defineProperty(exports, "hfft", { enumerable: true, get: function () { return p2_fft_js_1.hfft; } });
Object.defineProperty(exports, "ihfft", { enumerable: true, get: function () { return p2_fft_js_1.ihfft; } });
// I/O compatibility exports
// ---------------------------------------------------------------------------
var p2_io_js_1 = require("./p2-io.js");
Object.defineProperty(exports, "save", { enumerable: true, get: function () { return p2_io_js_1.save; } });
Object.defineProperty(exports, "load", { enumerable: true, get: function () { return p2_io_js_1.load; } });
Object.defineProperty(exports, "savez", { enumerable: true, get: function () { return p2_io_js_1.savez; } });
Object.defineProperty(exports, "savez_compressed", { enumerable: true, get: function () { return p2_io_js_1.savez_compressed; } });
Object.defineProperty(exports, "fromstring", { enumerable: true, get: function () { return p2_io_js_1.fromstring; } });
Object.defineProperty(exports, "fromiter", { enumerable: true, get: function () { return p2_io_js_1.fromiter; } });
Object.defineProperty(exports, "fromfunction", { enumerable: true, get: function () { return p2_io_js_1.fromfunction; } });
Object.defineProperty(exports, "npzfile", { enumerable: true, get: function () { return p2_io_js_1.npzfile; } });
Object.defineProperty(exports, "loadz", { enumerable: true, get: function () { return p2_io_js_1.loadz; } });
Object.defineProperty(exports, "fromregex", { enumerable: true, get: function () { return p2_io_js_1.fromregex; } });
Object.defineProperty(exports, "savetxt", { enumerable: true, get: function () { return p2_io_js_1.savetxt; } });
Object.defineProperty(exports, "loadtxt", { enumerable: true, get: function () { return p2_io_js_1.loadtxt; } });
Object.defineProperty(exports, "genfromtxt", { enumerable: true, get: function () { return p2_io_js_1.genfromtxt; } });
Object.defineProperty(exports, "memmap", { enumerable: true, get: function () { return p2_io_js_1.memmap; } });
Object.defineProperty(exports, "NpzFile", { enumerable: true, get: function () { return p2_io_js_1.NpzFile; } });
const FINFO_DATA = {
    float16: {
        dtype: 'float16', bits: 16, eps: 9.765625e-4, max: 65504, min: -65504,
        smallest_normal: 6.103515625e-5, smallest_subnormal: 5.960464477539063e-8,
        machep: -10, maxexp: 16, minexp: -14, negep: -11, nexp: 5, nmant: 10,
        precision: 3, resolution: 1e-3, tiny: 6.103515625e-5,
    },
    float32: {
        dtype: 'float32', bits: 32, eps: 1.1920928955078125e-7, max: 3.4028235e+38, min: -3.4028235e+38,
        smallest_normal: 1.1754944e-38, smallest_subnormal: 1.4012985e-45,
        machep: -23, maxexp: 128, minexp: -126, negep: -24, nexp: 8, nmant: 23,
        precision: 6, resolution: 1e-6, tiny: 1.1754944e-38,
    },
    float64: {
        dtype: 'float64', bits: 64, eps: 2.220446049250313e-16, max: 1.7976931348623157e+308, min: -1.7976931348623157e+308,
        smallest_normal: 2.2250738585072014e-308, smallest_subnormal: 5e-324,
        machep: -52, maxexp: 1024, minexp: -1022, negep: -53, nexp: 11, nmant: 52,
        precision: 15, resolution: 1e-15, tiny: 2.2250738585072014e-308,
    },
};
const IINFO_DATA = {
    int8: { dtype: 'int8', bits: 8, min: -128, max: 127 },
    int16: { dtype: 'int16', bits: 16, min: -32768, max: 32767 },
    int32: { dtype: 'int32', bits: 32, min: -2147483648, max: 2147483647 },
    int64: { dtype: 'int64', bits: 64, min: -9223372036854775808, max: 9223372036854775807 },
    uint8: { dtype: 'uint8', bits: 8, min: 0, max: 255 },
    uint16: { dtype: 'uint16', bits: 16, min: 0, max: 65535 },
    uint32: { dtype: 'uint32', bits: 32, min: 0, max: 4294967295 },
    uint64: { dtype: 'uint64', bits: 64, min: 0, max: 18446744073709551615 },
    bool: { dtype: 'bool', bits: 1, min: 0, max: 1 },
};
function finfo(dtype) {
    const info = FINFO_DATA[dtype];
    if (!info)
        throw new Error(`finfo not available for dtype '${dtype}'`);
    return { ...info };
}
function iinfo(dtype) {
    const info = IINFO_DATA[dtype];
    if (!info)
        throw new Error(`iinfo not available for dtype '${dtype}'`);
    return { ...info };
}
function promote_types(type1, type2) {
    return (0, experimental_dtype_policy_js_1.promoteTypes)(type1, type2);
}
function result_type(...args) {
    if (args.length === 0)
        throw new Error('result_type requires at least one argument');
    const dtypes = args.map((a) => (typeof a === 'string' ? a : String(a.dtype)));
    let result = dtypes[0];
    for (let i = 1; i < dtypes.length; i++) {
        result = promote_types(result, dtypes[i]);
    }
    return result;
}
function can_cast(from, to, casting = 'safe') {
    return (0, p2_internal_js_1.canCast)(from, to, casting);
}
// Pointer-sized integer aliases
exports.intp = 'int32';
exports.uintp = 'uint32';
// ---------------------------------------------------------------------------
// Phase H: Reduction axis/keepdims extensions
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Phase H: Counting helpers — bincount, digitize, histogram2d, histogramdd
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Phase I: Sorting — sort_complex
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Phase I: Linalg — diagonal
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Phase J: Domain-specific modules
// ---------------------------------------------------------------------------
// -- np.char.* string routines (minimal coverage) --
exports.char = {
    add(a, b) {
        if (a.length !== b.length)
            throw new Error('char.add: arrays must have the same length');
        return a.map((s, i) => s + b[i]);
    },
    multiply(a, times) {
        return a.map((s) => s.repeat(times));
    },
    upper(a) { return a.map((s) => s.toUpperCase()); },
    lower(a) { return a.map((s) => s.toLowerCase()); },
    capitalize(a) { return a.map((s) => s.charAt(0).toUpperCase() + s.slice(1)); },
    strip(a) { return a.map((s) => s.trim()); },
    count(a, sub) { return a.map((s) => s.split(sub).length - 1); },
    startswith(a, prefix) { return a.map((s) => s.startsWith(prefix)); },
    endswith(a, suffix) { return a.map((s) => s.endsWith(suffix)); },
    find(a, sub) { return a.map((s) => s.indexOf(sub)); },
    replace(a, old, newStr) { return a.map((s) => s.split(old).join(newStr)); },
    isalpha(a) { return a.map((s) => /^[a-zA-Z]+$/.test(s)); },
    isdigit(a) { return a.map((s) => /^\d+$/.test(s)); },
    equal(a, b) {
        if (a.length !== b.length)
            throw new Error('char.equal: arrays must have the same length');
        return a.map((s, i) => s === b[i]);
    },
};
// -- Datetime stubs (JS has no native datetime64 dtype) --
function datetime_as_string(dt) {
    if (dt instanceof Date)
        return dt.toISOString();
    return String(dt);
}
function parseIsoDateOnly(input, fnName) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
    if (!m) {
        throw new Error(`${fnName}: expected YYYY-MM-DD date string, got '${input}'`);
    }
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year ||
        d.getUTCMonth() !== month - 1 ||
        d.getUTCDate() !== day) {
        throw new Error(`${fnName}: invalid calendar date '${input}'`);
    }
    return d;
}
function isBusinessDayUtc(date) {
    const day = date.getUTCDay();
    return day !== 0 && day !== 6;
}
function formatIsoDateOnly(date) {
    return date.toISOString().slice(0, 10);
}
function busday_offset(dates, offsets) {
    const d = parseIsoDateOnly(dates, 'busday_offset');
    let remaining = Math.abs(offsets);
    const dir = offsets >= 0 ? 1 : -1;
    while (remaining > 0) {
        d.setUTCDate(d.getUTCDate() + dir);
        if (isBusinessDayUtc(d))
            remaining--;
    }
    return formatIsoDateOnly(d);
}
function busday_count(begindates, enddates) {
    const start = parseIsoDateOnly(begindates, 'busday_count');
    const end = parseIsoDateOnly(enddates, 'busday_count');
    let count = 0;
    const d = new Date(start);
    const dir = end >= start ? 1 : -1;
    while ((dir > 0 ? d < end : d > end)) {
        if (isBusinessDayUtc(d))
            count += dir;
        d.setUTCDate(d.getUTCDate() + dir);
    }
    return count;
}
function is_busday(dates) {
    const d = parseIsoDateOnly(dates, 'is_busday');
    return isBusinessDayUtc(d);
}
// -- Polynomial functions --
exports.polynomial = {
    polyval(p, x) {
        return (0, p2_ufunc_internal_js_1.unaryMap)(x, (xi) => {
            let result = 0;
            for (let i = 0; i < p.length; i++)
                result = result * xi + p[i];
            return result;
        });
    },
    polyfit(x, y, deg) {
        if (!Number.isInteger(deg) || deg < 0) {
            throw new Error(`polyfit: deg must be a non-negative integer, got ${deg}`);
        }
        const xData = (0, p2_internal_js_1.flatData)(x);
        const yData = (0, p2_internal_js_1.flatData)(y);
        const n = xData.length;
        if (n !== yData.length)
            throw new Error('polyfit: x and y must have the same length');
        if (n === 0)
            throw new Error('polyfit: expected non-empty x and y');
        // Build Vandermonde matrix and solve via normal equations
        const cols = deg + 1;
        const A = new Array(n * cols);
        for (let i = 0; i < n; i++) {
            for (let j = 0; j < cols; j++) {
                A[i * cols + j] = Math.pow(xData[i], cols - 1 - j);
            }
        }
        // ATA * c = ATy
        const ATA = new Array(cols * cols).fill(0);
        const ATy = new Array(cols).fill(0);
        for (let i = 0; i < cols; i++) {
            for (let j = 0; j < cols; j++) {
                for (let k = 0; k < n; k++)
                    ATA[i * cols + j] += A[k * cols + i] * A[k * cols + j];
            }
            for (let k = 0; k < n; k++)
                ATy[i] += A[k * cols + i] * yData[k];
        }
        // Gaussian elimination
        const aug = new Array(cols * (cols + 1));
        for (let i = 0; i < cols; i++) {
            for (let j = 0; j < cols; j++)
                aug[i * (cols + 1) + j] = ATA[i * cols + j];
            aug[i * (cols + 1) + cols] = ATy[i];
        }
        for (let k = 0; k < cols; k++) {
            let maxRow = k;
            for (let i = k + 1; i < cols; i++) {
                if (Math.abs(aug[i * (cols + 1) + k]) > Math.abs(aug[maxRow * (cols + 1) + k]))
                    maxRow = i;
            }
            for (let j = 0; j <= cols; j++) {
                [aug[k * (cols + 1) + j], aug[maxRow * (cols + 1) + j]] = [aug[maxRow * (cols + 1) + j], aug[k * (cols + 1) + j]];
            }
            const pivot = aug[k * (cols + 1) + k];
            if (Math.abs(pivot) < 1e-15)
                continue;
            for (let i = k + 1; i < cols; i++) {
                const factor = aug[i * (cols + 1) + k] / pivot;
                for (let j = k; j <= cols; j++)
                    aug[i * (cols + 1) + j] -= factor * aug[k * (cols + 1) + j];
            }
        }
        const result = new Array(cols).fill(0);
        for (let i = cols - 1; i >= 0; i--) {
            let s = aug[i * (cols + 1) + cols];
            for (let j = i + 1; j < cols; j++)
                s -= aug[i * (cols + 1) + j] * result[j];
            const d = aug[i * (cols + 1) + i];
            result[i] = Math.abs(d) < 1e-15 ? 0 : s / d;
        }
        return result;
    },
    polyder(p, m = 1) {
        if (!Number.isInteger(m) || m < 0) {
            throw new Error(`polyder: m must be a non-negative integer, got ${m}`);
        }
        let c = p.slice();
        for (let iter = 0; iter < m; iter++) {
            if (c.length <= 1)
                return [0];
            const deg = c.length - 1;
            const d = new Array(deg);
            for (let i = 0; i < deg; i++)
                d[i] = c[i] * (deg - i);
            c = d;
        }
        return c;
    },
    polyint(p, m = 1, k = 0) {
        if (!Number.isInteger(m) || m < 0) {
            throw new Error(`polyint: m must be a non-negative integer, got ${m}`);
        }
        if (!Number.isFinite(k)) {
            throw new Error(`polyint: k must be finite, got ${k}`);
        }
        let c = p.slice();
        for (let iter = 0; iter < m; iter++) {
            const deg = c.length;
            const out = new Array(deg + 1);
            for (let i = 0; i < deg; i++)
                out[i] = c[i] / (deg - i);
            out[deg] = k;
            c = out;
        }
        return c;
    },
    roots(p) {
        if (p.length === 0)
            return [];
        if (p.some((v) => !Number.isFinite(v))) {
            throw new Error('roots: coefficients must be finite numbers');
        }
        let first = 0;
        while (first < p.length && p[first] === 0)
            first++;
        if (first >= p.length)
            return [];
        const coeffs = p.slice(first);
        // Find roots of polynomial using companion matrix eigenvalues (simple version)
        const n = coeffs.length - 1;
        if (n <= 0)
            return [];
        if (n === 1)
            return [-coeffs[1] / coeffs[0]];
        if (n === 2) {
            const disc = coeffs[1] * coeffs[1] - 4 * coeffs[0] * coeffs[2];
            if (disc >= 0) {
                const sq = Math.sqrt(disc);
                return [(-coeffs[1] + sq) / (2 * coeffs[0]), (-coeffs[1] - sq) / (2 * coeffs[0])];
            }
            return []; // complex roots not returned
        }
        // Companion matrix approach
        const mat = new Array(n * n).fill(0);
        for (let i = 0; i < n; i++)
            mat[i] = -coeffs[i + 1] / coeffs[0];
        for (let i = 1; i < n; i++)
            mat[i * n + i - 1] = 1;
        const result = (0, p2_linalg_internal_js_1.estimateEigenvaluesFallback)(mat, n);
        // Return only real eigenvalues
        const roots = [];
        for (let i = 0; i < n; i++) {
            if (Math.abs(result.valuesImag[i]) < 1e-10)
                roots.push(result.valuesReal[i]);
        }
        return roots.sort((a0, b0) => b0 - a0);
    },
};
function validateWindowLength(name, M) {
    if (!Number.isFinite(M) || !Number.isInteger(M)) {
        throw new Error(`${name}: M must be a finite integer, got ${M}`);
    }
    return M;
}
// -- Window functions --
function bartlett(M) {
    M = validateWindowLength('bartlett', M);
    if (M <= 0)
        return (0, p2_internal_js_1.makeArray)([], [0], 'float64');
    if (M === 1)
        return (0, p2_internal_js_1.makeArray)([1], [1], 'float64');
    const data = new Array(M);
    for (let i = 0; i < M; i++)
        data[i] = 1 - Math.abs(2 * i / (M - 1) - 1);
    return (0, p2_internal_js_1.makeArray)(data, [M], 'float64');
}
function hanning(M) {
    M = validateWindowLength('hanning', M);
    if (M <= 0)
        return (0, p2_internal_js_1.makeArray)([], [0], 'float64');
    if (M === 1)
        return (0, p2_internal_js_1.makeArray)([1], [1], 'float64');
    const data = new Array(M);
    for (let i = 0; i < M; i++)
        data[i] = 0.5 * (1 - Math.cos(2 * Math.PI * i / (M - 1)));
    return (0, p2_internal_js_1.makeArray)(data, [M], 'float64');
}
function hamming(M) {
    M = validateWindowLength('hamming', M);
    if (M <= 0)
        return (0, p2_internal_js_1.makeArray)([], [0], 'float64');
    if (M === 1)
        return (0, p2_internal_js_1.makeArray)([1], [1], 'float64');
    const data = new Array(M);
    for (let i = 0; i < M; i++)
        data[i] = 0.54 - 0.46 * Math.cos(2 * Math.PI * i / (M - 1));
    return (0, p2_internal_js_1.makeArray)(data, [M], 'float64');
}
function blackman(M) {
    M = validateWindowLength('blackman', M);
    if (M <= 0)
        return (0, p2_internal_js_1.makeArray)([], [0], 'float64');
    if (M === 1)
        return (0, p2_internal_js_1.makeArray)([1], [1], 'float64');
    const data = new Array(M);
    for (let i = 0; i < M; i++) {
        data[i] = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (M - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (M - 1));
    }
    return (0, p2_internal_js_1.makeArray)(data, [M], 'float64');
}
function kaiser(M, beta) {
    M = validateWindowLength('kaiser', M);
    if (!Number.isFinite(beta)) {
        throw new Error(`kaiser: beta must be finite, got ${beta}`);
    }
    if (M <= 0)
        return (0, p2_internal_js_1.makeArray)([], [0], 'float64');
    if (M === 1)
        return (0, p2_internal_js_1.makeArray)([1], [1], 'float64');
    const alpha = (M - 1) / 2;
    const denom = (0, p2_misc_internal_js_1.i0Scalar)(beta);
    const data = new Array(M);
    for (let i = 0; i < M; i++) {
        const arg = beta * Math.sqrt(1 - Math.pow((i - alpha) / alpha, 2));
        data[i] = (0, p2_misc_internal_js_1.i0Scalar)(arg) / denom;
    }
    return (0, p2_internal_js_1.makeArray)(data, [M], 'float64');
}
function isIntegerLikeNumber(x) {
    return Number.isFinite(x) && Math.trunc(x) === x;
}
exports.emath = {
    sqrt(x) {
        if (x >= 0)
            return Math.sqrt(x);
        return { re: 0, im: Math.sqrt(-x) };
    },
    log(x) {
        if (x > 0)
            return Math.log(x);
        if (x === 0)
            return -Infinity;
        return { re: Math.log(Math.abs(x)), im: Math.PI };
    },
    power(x, p) {
        if (x >= 0 || isIntegerLikeNumber(p))
            return Math.pow(x, p);
        const mag = Math.pow(-x, p);
        const theta = Math.PI * p;
        return { re: mag * Math.cos(theta), im: mag * Math.sin(theta) };
    },
    arccos(x) {
        if (x >= -1 && x <= 1)
            return Math.acos(x);
        if (x > 1)
            return { re: 0, im: -Math.acosh(x) };
        return { re: Math.PI, im: Math.acosh(-x) };
    },
    arcsin(x) {
        if (x >= -1 && x <= 1)
            return Math.asin(x);
        if (x > 1)
            return { re: Math.PI / 2, im: -Math.acosh(x) };
        return { re: -Math.PI / 2, im: Math.acosh(-x) };
    },
};
const ERR_KEYS = ['divide', 'over', 'under', 'invalid'];
const ERR_MODES = ['ignore', 'warn', 'raise', 'call', 'print', 'log'];
let _errSettings = { divide: 'warn', over: 'warn', under: 'ignore', invalid: 'warn' };
function seterr(opts) {
    const old = { ..._errSettings };
    for (const [k, v] of Object.entries(opts)) {
        if (!ERR_KEYS.includes(k)) {
            throw new Error(`seterr: unknown key '${k}'`);
        }
        if (v !== undefined && !ERR_MODES.includes(v)) {
            throw new Error(`seterr: invalid mode '${v}' for key '${k}'`);
        }
        if (v !== undefined)
            _errSettings[k] = v;
    }
    return old;
}
function geterr() {
    return { ..._errSettings };
}
class errstate {
    _opts;
    _old;
    constructor(_opts) {
        this._opts = _opts;
        this._old = null;
    }
    enter() {
        this._old = seterr(this._opts);
    }
    exit() {
        if (this._old !== null) {
            _errSettings = this._old;
            this._old = null;
        }
    }
}
exports.errstate = errstate;
// -- packbits / unpackbits --
function packbits(a) {
    const data = (0, p2_internal_js_1.flatData)(a);
    const n = Math.ceil(data.length / 8);
    const out = new Array(n).fill(0);
    for (let i = 0; i < data.length; i++) {
        if (data[i] !== 0)
            out[Math.floor(i / 8)] |= (1 << (7 - (i % 8)));
    }
    return (0, p2_internal_js_1.makeArray)(out, [n], 'uint8');
}
function unpackbits(a) {
    const data = (0, p2_internal_js_1.flatData)(a);
    const out = new Array(data.length * 8);
    for (let i = 0; i < data.length; i++) {
        if (!Number.isFinite(data[i])) {
            throw new Error(`unpackbits: expected finite byte values, got ${data[i]} at index ${i}`);
        }
        const byte = Math.trunc(data[i]) & 0xff;
        for (let b = 0; b < 8; b++) {
            out[i * 8 + b] = (byte >> (7 - b)) & 1;
        }
    }
    return (0, p2_internal_js_1.makeArray)(out, [out.length], 'uint8');
}
// -- np.testing.* assertions --
exports.testing = {
    assert_array_equal(actual, desired) {
        const a = (0, p2_internal_js_1.flatData)(actual);
        const d = (0, p2_internal_js_1.flatData)(desired);
        if (a.length !== d.length)
            throw new Error(`Arrays have different sizes: ${a.length} vs ${d.length}`);
        const sa = Array.from(actual.shape);
        const sd = Array.from(desired.shape);
        if (sa.length !== sd.length || sa.some((v, i) => v !== sd[i])) {
            throw new Error(`Shapes differ: [${sa}] vs [${sd}]`);
        }
        for (let i = 0; i < a.length; i++) {
            if (Number.isNaN(a[i]) && Number.isNaN(d[i]))
                continue;
            if (a[i] !== d[i])
                throw new Error(`Arrays not equal at index ${i}: ${a[i]} !== ${d[i]}`);
        }
    },
    assert_array_almost_equal(actual, desired, decimal = 6) {
        const a = (0, p2_internal_js_1.flatData)(actual);
        const d = (0, p2_internal_js_1.flatData)(desired);
        if (a.length !== d.length)
            throw new Error(`Arrays have different sizes: ${a.length} vs ${d.length}`);
        const sa = Array.from(actual.shape);
        const sd = Array.from(desired.shape);
        if (sa.length !== sd.length || sa.some((v, i) => v !== sd[i])) {
            throw new Error(`Shapes differ: [${sa}] vs [${sd}]`);
        }
        const tol = Math.pow(10, -decimal);
        for (let i = 0; i < a.length; i++) {
            if (Number.isNaN(a[i]) && Number.isNaN(d[i]))
                continue;
            if (Math.abs(a[i] - d[i]) > tol) {
                throw new Error(`Arrays not almost equal at index ${i}: ${a[i]} vs ${d[i]} (tol=${tol})`);
            }
        }
    },
    assert_allclose(actual, desired, rtol = 1e-7, atol = 0) {
        const a = (0, p2_internal_js_1.flatData)(actual);
        const d = (0, p2_internal_js_1.flatData)(desired);
        if (a.length !== d.length)
            throw new Error(`Arrays have different sizes: ${a.length} vs ${d.length}`);
        for (let i = 0; i < a.length; i++) {
            if (Number.isNaN(a[i]) && Number.isNaN(d[i]))
                continue;
            const diff = Math.abs(a[i] - d[i]);
            if (diff > atol + rtol * Math.abs(d[i])) {
                throw new Error(`Not close at index ${i}: ${a[i]} vs ${d[i]} (rtol=${rtol}, atol=${atol})`);
            }
        }
    },
    assert_equal(actual, desired) {
        if (actual !== desired)
            throw new Error(`Values not equal: ${String(actual)} !== ${String(desired)}`);
    },
};
// -- NumPy exceptions hierarchy --
class NumpyError extends Error {
    constructor(msg) { super(msg); this.name = 'NumpyError'; }
}
exports.NumpyError = NumpyError;
class AxisError extends NumpyError {
    constructor(axis, ndim) { super(`axis ${axis} is out of bounds for array of dimension ${ndim}`); this.name = 'AxisError'; }
}
exports.AxisError = AxisError;
class DTypePromotionError extends NumpyError {
    constructor(msg) { super(msg); this.name = 'DTypePromotionError'; }
}
exports.DTypePromotionError = DTypePromotionError;
exports.exceptions = {
    NumpyError,
    AxisError,
    DTypePromotionError,
};
function isDlpackCapsuleLike(value) {
    if (!value || typeof value !== 'object')
        return false;
    const v = value;
    return v.__ndarx_dlpack__ === true
        && v.version === 1
        && typeof v.dtype === 'string'
        && Array.isArray(v.shape)
        && Array.isArray(v.data);
}
function to_dlpack(a) {
    return {
        __ndarx_dlpack__: true,
        version: 1,
        dtype: String(a.dtype),
        shape: Array.from(a.shape),
        data: (0, p2_internal_js_1.flatData)(a),
        device: [1, 0],
    };
}
function from_dlpack(source) {
    if (isDlpackCapsuleLike(source)) {
        return (0, p2_internal_js_1.makeArray)(source.data, source.shape, source.dtype);
    }
    if (source && typeof source === 'object') {
        const maybeProtocol = source;
        if (typeof maybeProtocol.__dlpack__ === 'function') {
            return from_dlpack(maybeProtocol.__dlpack__());
        }
    }
    throw new Error('from_dlpack expected a DLPack-like capsule or object with __dlpack__()');
}
// -- Array API standard namespace (stub) --
exports.array_api = {
    __array_namespace_info__() {
        return {
            default_device: 'cpu',
            default_dtypes: { 'real floating': 'float64', 'complex floating': 'complex128', integral: 'int32', indexing: 'int32' },
            devices: ['cpu'],
        };
    },
    from_dlpack(source) {
        return from_dlpack(source);
    },
};
// -- Remaining partials --
// np.unwrap
function unwrap(p, discont = Math.PI) {
    const data = (0, p2_internal_js_1.flatData)(p).slice();
    for (let i = 1; i < data.length; i++) {
        let d = data[i] - data[i - 1];
        if (d > discont)
            d -= 2 * Math.PI * Math.ceil((d - discont) / (2 * Math.PI));
        else if (d < -discont)
            d += 2 * Math.PI * Math.ceil((-d - discont) / (2 * Math.PI));
        data[i] = data[i - 1] + d;
    }
    return (0, p2_internal_js_1.makeArray)(data, Array.from(p.shape), 'float64');
}
// np.angle
function angle(z) {
    const r = (0, p2_internal_js_1.flatData)(z.real);
    const im = (0, p2_internal_js_1.flatData)(z.imag);
    const out = new Array(r.length);
    for (let i = 0; i < r.length; i++)
        out[i] = Math.atan2(im[i], r[i]);
    return (0, p2_internal_js_1.makeArray)(out, Array.from(z.real.shape), 'float64');
}
// np.real_if_close
function real_if_close(a, tol = 100) {
    const im = (0, p2_internal_js_1.flatData)(a.imag);
    const threshold = tol * 2.220446049250313e-16; // eps * tol
    const allReal = im.every((v) => Math.abs(v) < threshold);
    if (allReal)
        return a.real;
    return a;
}
// np.meshgrid
function meshgrid(...xi) {
    if (xi.length === 0)
        return [];
    const vectorLengths = xi.map((a, index) => (0, allocation_guards_js_1.checkedShapeProduct)((0, allocation_guards_js_1.validateShapeVector)(a.shape, `meshgrid input ${index} shape`), `meshgrid input ${index}`));
    // NumPy default: indexing='xy' (Cartesian indexing).
    // For >=2 inputs, swap the first two output axes.
    const outShape = vectorLengths;
    if (outShape.length >= 2) {
        [outShape[0], outShape[1]] = [outShape[1], outShape[0]];
    }
    (0, allocation_guards_js_1.validateShapeVector)(outShape, 'meshgrid output shape');
    const outSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(outShape, 'meshgrid output');
    if (outSize === 0) {
        return xi.map(() => (0, p2_internal_js_1.makeArray)([], outShape, 'float64'));
    }
    const vectors = xi.map((a) => (0, p2_internal_js_1.flatData)(a));
    const results = [];
    for (let dim = 0; dim < xi.length; dim++) {
        const data = new Array(outSize);
        for (let flat = 0; flat < outSize; flat++) {
            const idx = (0, p2_internal_js_1.unflattenIndex)(flat, outShape);
            let srcAxis = dim;
            if (xi.length >= 2) {
                if (dim === 0)
                    srcAxis = 1;
                else if (dim === 1)
                    srcAxis = 0;
            }
            data[flat] = vectors[dim][idx[srcAxis]];
        }
        results.push((0, p2_internal_js_1.makeArray)(data, outShape, 'float64'));
    }
    return results;
}
// np.apply_over_axes
function apply_over_axes(func, a, axes) {
    let result = a;
    for (const axisRaw of axes) {
        const axis = (0, p2_internal_js_1.normalizeAxis)(axisRaw, result.ndim);
        const next = func(result, axis);
        if (next.ndim === result.ndim) {
            result = next;
            continue;
        }
        if (next.ndim === result.ndim - 1) {
            const expandedShape = Array.from(next.shape);
            expandedShape.splice(axis, 0, 1);
            result = next.reshape(expandedShape);
            continue;
        }
        throw new Error(`apply_over_axes: function must preserve ndim or reduce by one axis, got ${next.ndim} from ${result.ndim}`);
    }
    return result;
}
// np.frompyfunc replacement (wraps JS function)
function frompyfunc(fn, nin, _nout) {
    if (!Number.isInteger(nin) || nin < 0) {
        throw new Error(`frompyfunc: nin must be a non-negative integer, got ${nin}`);
    }
    if (!Number.isInteger(_nout) || _nout < 0) {
        throw new Error(`frompyfunc: nout must be a non-negative integer, got ${_nout}`);
    }
    if (_nout !== 1) {
        throw new Error(`frompyfunc: only nout=1 is supported, got ${_nout}`);
    }
    const vf = vectorize(fn);
    return (...args) => {
        if (args.length !== nin) {
            throw new Error(`frompyfunc: expected ${nin} arguments, got ${args.length}`);
        }
        return vf(...args);
    };
}
// np.piecewise
function piecewise(x, condlist, funclist, default_val = 0) {
    const src = (0, p2_internal_js_1.flatData)(x);
    if (condlist.length === 0)
        throw new Error('piecewise: condlist must be non-empty');
    if (funclist.length !== condlist.length) {
        throw new Error(`piecewise: condlist and funclist must have the same length (${condlist.length} !== ${funclist.length})`);
    }
    const out = new Array(src.length).fill(default_val);
    const conds = condlist.map((cond, idx) => {
        const data = (0, p2_internal_js_1.flatData)(cond);
        if (data.length !== src.length) {
            throw new Error(`piecewise: condition at index ${idx} has size ${data.length}, expected ${src.length}`);
        }
        return data;
    });
    for (let i = conds.length - 1; i >= 0; i--) {
        const fn = funclist[i];
        for (let j = 0; j < src.length; j++) {
            if (conds[i][j] !== 0)
                out[j] = fn(src[j]);
        }
    }
    return (0, p2_internal_js_1.makeArray)(out, Array.from(x.shape), 'float64');
}
// -- info / source / lookfor stubs --
function info(obj) {
    if (obj === undefined)
        return 'ndarx — NumPy-compatible N-dimensional array library for Node.js';
    return `Object: ${typeof obj}`;
}
function source(obj) {
    if (typeof obj === 'function')
        return obj.toString();
    return 'source() is not available for this object';
}
function lookfor(what) {
    return `Search for '${what}': use the ndarx documentation or API reference.`;
}
//# sourceMappingURL=p2-core.js.map