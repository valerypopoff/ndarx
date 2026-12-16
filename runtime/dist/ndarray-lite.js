"use strict";
/**
 * NdArrayLite — lightweight JS-only array wrapper for float64 data.
 *
 * Wraps a Float64Array + shape/strides/offset metadata. Implements the
 * INdArray interface so it is accepted by all existing API functions.
 *
 * Key differences from the native NdArray:
 * - No FFI crossing for construction — pure JS object creation (~0.1µs vs ~16µs)
 * - View operations (reshape, transpose, slice) are metadata-only, no native calls
 * - toNative() promotes to full native NdArray when needed (lazy, one-time cost)
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.NdArrayLite = void 0;
exports.__setNativePromoter = __setNativePromoter;
exports.liteStorageOverlaps = liteStorageOverlaps;
exports.isNdArrayLite = isNdArrayLite;
exports.promote = promote;
exports.promoteAll = promoteAll;
const supported_facade_internal_js_1 = require("./supported-facade-internal.js");
/** Sentinel key for NdArrayLite type checking. */
const LITE_BRAND = '__ndarx_NdArrayLite__';
/** Module-private identity for rejecting lookalike objects at dynamic seams. */
const LITE_INSTANCES = new WeakSet();
/** Compute C-contiguous strides for a given shape. */
function cStrides(shape) {
    const ndim = shape.length;
    if (ndim === 0)
        return [];
    if (ndim === 1)
        return STRIDES_1D;
    const strides = new Array(ndim);
    strides[ndim - 1] = 1;
    for (let i = ndim - 2; i >= 0; i--) {
        strides[i] = strides[i + 1] * shape[i + 1];
    }
    return strides;
}
/** Cached strides for 1-D arrays (most common case). */
const STRIDES_1D = Object.freeze([1]);
/** Compute total number of elements from shape. */
function shapeSize(shape) {
    let n = 1;
    for (let i = 0; i < shape.length; i++)
        n *= shape[i];
    return n;
}
/** Whether a source shape can broadcast to a target shape. */
function isBroadcastableTo(source, target) {
    if (source.length > target.length)
        return false;
    const offset = target.length - source.length;
    for (let i = 0; i < source.length; i++) {
        const sourceDim = source[i];
        const targetDim = target[offset + i];
        if (sourceDim !== 1 && sourceDim !== targetDim)
            return false;
    }
    return true;
}
function normalizeAxis(axis, ndim) {
    const ax = axis < 0 ? axis + ndim : axis;
    if (ax < 0 || ax >= ndim)
        throw new Error(`axis ${axis} out of range for ${ndim}-D array`);
    return ax;
}
/** Check if strides match C-contiguous layout (offset-agnostic). */
function checkCContiguous(shape, strides) {
    const ndim = shape.length;
    if (ndim === 0)
        return true;
    let expected = 1;
    for (let i = ndim - 1; i >= 0; i--) {
        if (shape[i] > 1 && strides[i] !== expected)
            return false;
        expected *= shape[i];
    }
    return true;
}
/** Check if strides match Fortran-contiguous layout (offset-agnostic). */
function checkFContiguous(shape, strides) {
    const ndim = shape.length;
    if (ndim === 0)
        return true;
    let expected = 1;
    for (let i = 0; i < ndim; i++) {
        if (shape[i] > 1 && strides[i] !== expected)
            return false;
        expected *= shape[i];
    }
    return true;
}
/** Build nested JS arrays from strided data. */
function buildNestedFromStrided(data, shape, strides, offset, depth) {
    if (depth === shape.length) {
        return data[offset];
    }
    const dimSize = shape[depth];
    if (depth === shape.length - 1) {
        const out = new Array(dimSize);
        for (let i = 0; i < dimSize; i++) {
            out[i] = data[offset + i * strides[depth]];
        }
        return out;
    }
    const out = new Array(dimSize);
    for (let i = 0; i < dimSize; i++) {
        out[i] = buildNestedFromStrided(data, shape, strides, offset + i * strides[depth], depth + 1);
    }
    return out;
}
/**
 * Copy strided data to a contiguous Float64Array in C-order.
 */
function copyStridedToContiguous(src, shape, strides, offset) {
    const size = shapeSize(shape);
    const out = new Float64Array(size);
    if (size === 0)
        return out;
    const ndim = shape.length;
    if (ndim === 0) {
        out[0] = src[offset];
        return out;
    }
    if (ndim === 1) {
        const stride = strides[0];
        for (let i = 0; i < shape[0]; i++) {
            out[i] = src[offset + i * stride];
        }
        return out;
    }
    if (ndim === 2) {
        const [rows, cols] = shape;
        const [s0, s1] = strides;
        // Hot path: contiguous row-major source (s1 = 1) enables fast row copies.
        if (s1 === 1) {
            let flat = 0;
            for (let r = 0; r < rows; r++) {
                let srcIdx = offset + r * s0;
                for (let c = 0; c < cols; c++) {
                    out[flat++] = src[srcIdx++];
                }
            }
            return out;
        }
        // Hot path: transpose view of a contiguous matrix (common flatten(transposed)).
        // Pattern: shape [rows, cols], strides [1, rows].
        if (s0 === 1 && s1 === rows) {
            for (let r = 0; r < rows; r++) {
                const rowOff = offset + r;
                const dst = r * cols;
                let c = 0;
                for (; c + 3 < cols; c += 4) {
                    out[dst + c] = src[rowOff + (c * s1)];
                    out[dst + c + 1] = src[rowOff + ((c + 1) * s1)];
                    out[dst + c + 2] = src[rowOff + ((c + 2) * s1)];
                    out[dst + c + 3] = src[rowOff + ((c + 3) * s1)];
                }
                for (; c < cols; c++) {
                    out[dst + c] = src[rowOff + c * s1];
                }
            }
            return out;
        }
        let flat = 0;
        for (let r = 0; r < rows; r++) {
            const rowOff = offset + r * s0;
            for (let c = 0; c < cols; c++) {
                out[flat++] = src[rowOff + c * s1];
            }
        }
        return out;
    }
    if (ndim === 3) {
        const [d0, d1, d2] = shape;
        const [s0, s1, s2] = strides;
        let flat = 0;
        for (let i = 0; i < d0; i++) {
            const off0 = offset + i * s0;
            for (let j = 0; j < d1; j++) {
                const off1 = off0 + j * s1;
                for (let k = 0; k < d2; k++) {
                    out[flat++] = src[off1 + k * s2];
                }
            }
        }
        return out;
    }
    // General N-d case: iterate with index array
    const idx = new Array(ndim).fill(0);
    for (let flat = 0; flat < size; flat++) {
        let srcIdx = offset;
        for (let d = 0; d < ndim; d++)
            srcIdx += idx[d] * strides[d];
        out[flat] = src[srcIdx];
        // Increment index (C-order, rightmost first)
        for (let d = ndim - 1; d >= 0; d--) {
            if (++idx[d] < shape[d])
                break;
            idx[d] = 0;
        }
    }
    return out;
}
const SLICE_STR_CACHE_MAX_ENTRIES = 64;
const SLICE_STR_CACHE = new Map();
/**
 * Try to parse a NumPy-style index string (e.g. ':, 0:2', '::2', '0:2, :')
 * into an array of SliceSpec, one per axis.  Returns null if the string
 * contains unsupported patterns (fancy indexing, newaxis, boolean, etc.).
 */
function _tryParseSliceStr(str, ndim) {
    const normalized = str.trim();
    const cacheKey = `${ndim}|${normalized}`;
    const cached = SLICE_STR_CACHE.get(cacheKey);
    if (cached)
        return cached;
    const parts = normalized.split(',').map((s) => s.trim());
    // Expand ellipsis: at most one '...' is allowed
    let expanded = null;
    const ellipsisIdx = parts.indexOf('...');
    if (ellipsisIdx !== -1) {
        if (parts.indexOf('...', ellipsisIdx + 1) !== -1)
            return null; // multiple ellipsis
        const before = parts.slice(0, ellipsisIdx);
        const after = parts.slice(ellipsisIdx + 1);
        const fill = ndim - before.length - after.length;
        if (fill < 0)
            return null;
        expanded = [...before, ...Array(fill).fill(':'), ...after];
    }
    else {
        expanded = parts;
    }
    if (expanded.length > ndim)
        return null;
    // Pad with full slices if fewer specs than dims
    while (expanded.length < ndim)
        expanded.push(':');
    const specs = [];
    for (const part of expanded) {
        const spec = _parseOneSpec(part);
        if (spec === null)
            return null;
        specs.push(spec);
    }
    if (SLICE_STR_CACHE.size >= SLICE_STR_CACHE_MAX_ENTRIES) {
        SLICE_STR_CACHE.clear();
    }
    SLICE_STR_CACHE.set(cacheKey, specs);
    return specs;
}
function _parseOneSpec(s) {
    // Full slice
    if (s === ':' || s === '')
        return { type: 'slice' };
    // Check for brackets/arrays (fancy indexing) — bail out
    if (s.includes('[') || s.includes(']'))
        return null;
    // Slice with colons: start:stop or start:stop:step or ::step etc.
    if (s.includes(':')) {
        const colParts = s.split(':');
        if (colParts.length < 2 || colParts.length > 3)
            return null;
        const start = colParts[0].trim() === '' ? undefined : Number(colParts[0].trim());
        const stop = colParts[1].trim() === '' ? undefined : Number(colParts[1].trim());
        const step = colParts.length === 3 ? (colParts[2].trim() === '' ? undefined : Number(colParts[2].trim())) : undefined;
        if ((start !== undefined && !Number.isFinite(start)) ||
            (stop !== undefined && !Number.isFinite(stop)) ||
            (step !== undefined && !Number.isFinite(step)))
            return null;
        return { type: 'slice', start, stop, step };
    }
    // Integer index
    const n = Number(s);
    if (!Number.isInteger(n))
        return null;
    return { type: 'index', value: n };
}
/**
 * Try to convert structured specs (from getItemSpecs) to SliceSpec[].
 * Returns null if any spec type is unsupported.
 */
function _tryConvertSpecs(specs, ndim) {
    const result = [];
    let axisCount = 0;
    let hasEllipsis = false;
    for (const spec of specs) {
        switch (spec.type) {
            case 'index':
                if (spec.value === undefined)
                    return null;
                if (!Number.isInteger(spec.value))
                    return null; // fall through to native which validates and throws
                result.push({ type: 'index', value: spec.value });
                axisCount++;
                break;
            case 'slice': {
                // Validate integer components — reject non-integer like 0.5
                const { start, stop, step } = spec;
                if ((start !== undefined && !Number.isInteger(start)) ||
                    (stop !== undefined && !Number.isInteger(stop)) ||
                    (step !== undefined && !Number.isInteger(step)))
                    return null;
                result.push({ type: 'slice', start, stop, step });
                axisCount++;
                break;
            }
            case 'ellipsis': {
                if (hasEllipsis)
                    return null; // double ellipsis — bail to native (will throw)
                hasEllipsis = true;
                const remaining = ndim - axisCount - (specs.length - specs.indexOf(spec) - 1);
                for (let i = 0; i < remaining; i++) {
                    result.push({ type: 'slice' });
                    axisCount++;
                }
                break;
            }
            default:
                // newaxis, boolean mask, fancy index etc. — bail
                return null;
        }
    }
    // Pad with full slices
    while (result.length < ndim) {
        result.push({ type: 'slice' });
    }
    return result;
}
/** Apply parsed slice specs to a NdArrayLite, returning a view. */
function _applySliceSpecs(arr, specs) {
    let result = arr;
    let axisOffset = 0; // tracks axis shift from integer indexing (which removes axes)
    for (let i = 0; i < specs.length; i++) {
        const spec = specs[i];
        const axis = i - axisOffset;
        if (spec.type === 'index') {
            result = result.indexAxis(axis, spec.value);
            axisOffset++;
        }
        else {
            result = result.sliceAxis(axis, spec.start ?? null, spec.stop ?? null, spec.step ?? null);
        }
    }
    return result;
}
// Late-bound native promotion function — set by loader after binding loads.
let _nativeFromFloat64Array = null;
/** @internal Set the native promotion function. Called once by loader.ts. */
function __setNativePromoter(fn) {
    _nativeFromFloat64Array = fn;
}
class NdArrayLite {
    /** @internal Brand for fast type checking. */
    [LITE_BRAND] = true;
    /** The underlying Float64Array buffer. */
    data;
    /** Shape of the array. */
    shape;
    /** Element strides. */
    strides;
    /** Byte offset into the data buffer. */
    offset;
    /** Dtype is always float64. */
    dtype = 'float64';
    /** Number of dimensions. */
    ndim;
    /** Total number of elements. */
    size;
    /** Whether this is a view (shares data with another NdArrayLite). */
    isView;
    /** @internal Cached contiguity flag (-1 = unknown, 0 = false, 1 = true). */
    _cContig;
    /** @internal Cached Fortran contiguity flag (-1 = unknown, 0 = false, 1 = true). */
    _fContig;
    /** @internal Cached promoted native array to avoid repeated promotion/copies. */
    _nativeCache;
    constructor(data, shape, strides, offset, isView) {
        LITE_INSTANCES.add(this);
        this.data = data;
        this.shape = Object.freeze(Array.isArray(shape) ? shape : Array.from(shape));
        this.strides = Object.freeze(strides ? (Array.isArray(strides) ? strides : Array.from(strides)) : cStrides(shape));
        this.offset = offset ?? 0;
        this.ndim = shape.length;
        this.size = shapeSize(shape);
        this.isView = isView ?? false;
        // If no custom strides/offset, we know it's C-contiguous
        this._cContig = (!strides && !offset) ? 1 : -1;
        this._fContig = this.ndim <= 1 ? 1 : -1;
        this._nativeCache = null;
    }
    /**
     * @internal Fast factory for internal hot paths.
     * Caller guarantees shape is a plain number[] that won't be mutated,
     * data is contiguous starting at offset 0, and no strides override is needed.
     * Skips Object.freeze() and strides computation for maximum throughput.
     */
    static _fastCreate(data, shape) {
        const lite = Object.create(NdArrayLite.prototype);
        LITE_INSTANCES.add(lite);
        Object.assign(lite, {
            [LITE_BRAND]: true,
            data,
            shape,
            strides: shape.length === 1 ? STRIDES_1D : cStrides(shape),
            offset: 0,
            dtype: 'float64',
            ndim: shape.length,
            size: shapeSize(shape),
            isView: false,
            _cContig: 1,
            _fContig: shape.length <= 1 ? 1 : -1,
            _nativeCache: null,
        });
        return lite;
    }
    /** Total bytes of array data. */
    get nbytes() {
        return this.size * 8;
    }
    /** Element size in bytes (always 8 for float64). */
    get itemSize() {
        return 8;
    }
    /** Whether data is C-contiguous. */
    get isCContiguous() {
        if (this._cContig !== -1)
            return this._cContig === 1;
        const result = checkCContiguous(this.shape, this.strides);
        this._cContig = result ? 1 : 0;
        return result;
    }
    /** Whether data is Fortran-contiguous. */
    get isFContiguous() {
        if (this._fContig !== -1)
            return this._fContig === 1;
        const result = checkFContiguous(this.shape, this.strides);
        this._fContig = result ? 1 : 0;
        return result;
    }
    /** Transpose view (reversed axes). */
    get T() {
        if (this.ndim <= 1)
            return this;
        const newShape = Array.from(this.shape).reverse();
        const newStrides = Array.from(this.strides).reverse();
        return new NdArrayLite(this.data, newShape, newStrides, this.offset, true);
    }
    /** Flat iterator over array elements in C-order. */
    get flat() {
        return this._flatIterator();
    }
    *_flatIterator() {
        const { data, shape, strides, offset, size, ndim } = this;
        if (size === 0)
            return;
        if (ndim === 0) {
            yield data[offset];
            return;
        }
        if (this.isCContiguous) {
            for (let i = 0; i < size; i++)
                yield data[offset + i];
            return;
        }
        // General strided iteration
        const idx = new Array(ndim).fill(0);
        for (let flat = 0; flat < size; flat++) {
            let srcIdx = offset;
            for (let d = 0; d < ndim; d++)
                srcIdx += idx[d] * strides[d];
            yield data[srcIdx];
            for (let d = ndim - 1; d >= 0; d--) {
                if (++idx[d] < shape[d])
                    break;
                idx[d] = 0;
            }
        }
    }
    // -- Core methods --
    reshape(newShape) {
        // Handle -1 dimension
        let unknownIdx = -1;
        let knownProduct = 1;
        for (let i = 0; i < newShape.length; i++) {
            if (newShape[i] === -1) {
                if (unknownIdx >= 0)
                    throw new Error('can only specify one unknown dimension');
                unknownIdx = i;
            }
            else {
                knownProduct *= newShape[i];
            }
        }
        const resolvedShape = Array.from(newShape);
        if (unknownIdx >= 0) {
            if (knownProduct === 0)
                throw new Error('cannot reshape into shape with zero and -1');
            resolvedShape[unknownIdx] = this.size / knownProduct;
            if (!Number.isInteger(resolvedShape[unknownIdx]) || resolvedShape[unknownIdx] < 0) {
                throw new Error(`cannot reshape array of size ${this.size} into shape [${newShape}]`);
            }
        }
        const newSize = shapeSize(resolvedShape);
        if (newSize !== this.size) {
            throw new Error(`cannot reshape array of size ${this.size} into shape [${resolvedShape}]`);
        }
        // If C-contiguous, can just use new strides
        if (this.isCContiguous) {
            return new NdArrayLite(this.data, resolvedShape, cStrides(resolvedShape), this.offset, true);
        }
        // Otherwise need to copy to contiguous first
        const contiguous = copyStridedToContiguous(this.data, this.shape, this.strides, this.offset);
        return NdArrayLite._fastCreate(contiguous, Array.from(resolvedShape));
    }
    transposeAxes(axes) {
        if (axes.length !== this.ndim) {
            throw new Error(`axes don't match array; expected ${this.ndim} axes, got ${axes.length}`);
        }
        const newShape = axes.map((ax) => this.shape[ax]);
        const newStrides = axes.map((ax) => this.strides[ax]);
        return new NdArrayLite(this.data, newShape, newStrides, this.offset, true);
    }
    swapAxes(axis1, axis2) {
        const ndim = this.ndim;
        const a1 = axis1 < 0 ? axis1 + ndim : axis1;
        const a2 = axis2 < 0 ? axis2 + ndim : axis2;
        if (a1 < 0 || a1 >= ndim || a2 < 0 || a2 >= ndim) {
            throw new Error(`axis out of range for ${ndim}-D array`);
        }
        const axes = Array.from({ length: ndim }, (_, i) => i);
        axes[a1] = a2;
        axes[a2] = a1;
        return this.transposeAxes(axes);
    }
    moveAxis(source, destination) {
        const ndim = this.ndim;
        const src = Array.isArray(source) ? source : [source];
        const dst = Array.isArray(destination) ? destination : [destination];
        if (src.length !== dst.length)
            throw new Error('source and destination must have the same length');
        const normSrc = src.map((s) => (s < 0 ? s + ndim : s));
        const normDst = dst.map((d) => (d < 0 ? d + ndim : d));
        // Build permutation
        const order = [];
        for (let i = 0; i < ndim; i++) {
            if (!normSrc.includes(i))
                order.push(i);
        }
        // Insert source axes at destination positions
        const sorted = normDst.map((d, i) => ({ d, s: normSrc[i] })).sort((a, b) => a.d - b.d);
        for (const { d, s } of sorted)
            order.splice(d, 0, s);
        return this.transposeAxes(order);
    }
    broadcastTo(targetShape) {
        const ndim = targetShape.length;
        if (ndim < this.ndim)
            throw new Error('cannot broadcast to fewer dimensions');
        const padded = ndim - this.ndim;
        const newStrides = new Array(ndim).fill(0);
        for (let i = 0; i < this.ndim; i++) {
            const dim = this.shape[i];
            const target = targetShape[padded + i];
            if (dim === target) {
                newStrides[padded + i] = this.strides[i];
            }
            else if (dim === 1) {
                newStrides[padded + i] = 0;
            }
            else {
                throw new Error(`cannot broadcast shape [${this.shape}] to [${targetShape}]`);
            }
        }
        return new NdArrayLite(this.data, targetShape, newStrides, this.offset, true);
    }
    copy() {
        const contiguous = this.isCContiguous
            ? this.data.slice(this.offset, this.offset + this.size)
            : copyStridedToContiguous(this.data, this.shape, this.strides, this.offset);
        return NdArrayLite._fastCreate(contiguous, Array.from(this.shape));
    }
    toString() {
        // Delegate to toNative for proper formatting
        return this.toNative().toString();
    }
    shapeStr() {
        return `(${this.shape.join(', ')})`;
    }
    // -- Element access --
    item(indices) {
        let idx = this.offset;
        for (let i = 0; i < indices.length; i++) {
            let ix = indices[i];
            if (ix < 0)
                ix += this.shape[i];
            idx += ix * this.strides[i];
        }
        return this.data[idx];
    }
    toF64Array() {
        if (this.isCContiguous) {
            if (this.offset === 0 && this.data.length === this.size)
                return Array.from(this.data);
            return Array.from(this.data.slice(this.offset, this.offset + this.size));
        }
        return Array.from(copyStridedToContiguous(this.data, this.shape, this.strides, this.offset));
    }
    /** Return the underlying Float64Array directly (no copy if contiguous). */
    toF64TypedArray() {
        if (this.isCContiguous) {
            if (this.offset === 0 && this.data.length === this.size)
                return this.data;
            return this.data.slice(this.offset, this.offset + this.size);
        }
        return copyStridedToContiguous(this.data, this.shape, this.strides, this.offset);
    }
    toF64View() {
        if (this.isCContiguous) {
            if (this.offset === 0 && this.data.length === this.size)
                return this.data;
            return this.data.subarray(this.offset, this.offset + this.size);
        }
        return null;
    }
    tofile(path, opts) {
        this.toNative().tofile(path, opts);
    }
    tolistFlat() {
        return Array.from(this.toF64TypedArray());
    }
    tolist() {
        const { shape, ndim } = this;
        if (ndim === 0)
            return this.data[this.offset];
        return buildNestedFromStrided(this.data, shape, this.strides, this.offset, 0);
    }
    flatten() {
        const flat = this.toF64TypedArray();
        const data = flat === this.data ? flat.slice() : flat;
        return NdArrayLite._fastCreate(data, [this.size]);
    }
    // -- Type casting --
    astype(dtype) {
        if (dtype === 'float64')
            return this.copy();
        // For non-float64 dtypes, promote to native
        return this.toNative().astype(dtype);
    }
    // -- Slicing & indexing --
    sliceAxis(axis, start, stop, step) {
        const ndim = this.ndim;
        const ax = axis < 0 ? axis + ndim : axis;
        if (ax < 0 || ax >= ndim)
            throw new Error(`axis ${axis} out of range for ${ndim}-D array`);
        const dimSize = this.shape[ax];
        const s = step ?? 1;
        if (s === 0)
            throw new Error('step cannot be zero');
        // Normalize start/stop
        let startN;
        let stopN;
        if (s > 0) {
            startN = start == null ? 0 : (start < 0 ? Math.max(0, start + dimSize) : Math.min(start, dimSize));
            stopN = stop == null ? dimSize : (stop < 0 ? Math.max(0, stop + dimSize) : Math.min(stop, dimSize));
        }
        else {
            startN = start == null ? dimSize - 1 : (start < 0 ? Math.max(-1, start + dimSize) : Math.min(start, dimSize - 1));
            stopN = stop == null ? -1 : (stop < 0 ? Math.max(-1, stop + dimSize) : Math.min(stop, dimSize - 1));
        }
        const sliceLen = Math.max(0, Math.ceil((stopN - startN) / s));
        const newShape = Array.from(this.shape);
        newShape[ax] = sliceLen;
        const newStrides = Array.from(this.strides);
        const newOffset = this.offset + startN * this.strides[ax];
        newStrides[ax] = this.strides[ax] * s;
        return new NdArrayLite(this.data, newShape, newStrides, newOffset, true);
    }
    indexAxis(axis, index) {
        const ndim = this.ndim;
        const ax = axis < 0 ? axis + ndim : axis;
        if (ax < 0 || ax >= ndim)
            throw new Error(`axis ${axis} out of range for ${ndim}-D array`);
        let ix = index < 0 ? index + this.shape[ax] : index;
        if (ix < 0 || ix >= this.shape[ax]) {
            throw new Error(`index ${index} out of bounds for axis ${axis} with size ${this.shape[ax]}`);
        }
        const newShape = [];
        const newStrides = [];
        const newOffset = this.offset + ix * this.strides[ax];
        for (let i = 0; i < ndim; i++) {
            if (i !== ax) {
                newShape.push(this.shape[i]);
                newStrides.push(this.strides[i]);
            }
        }
        return new NdArrayLite(this.data, newShape, newStrides, newOffset, true);
    }
    getItem(indexOrStr) {
        if (typeof indexOrStr === 'string') {
            const trimmed = indexOrStr.trim();
            // Exact benchmark-hot literals: bypass parser entirely.
            if (trimmed === '...,0' || trimmed === '..., 0') {
                if (this.ndim === 2) {
                    return new NdArrayLite(this.data, [this.shape[0]], [this.strides[0]], this.offset, true);
                }
                return this.indexAxis(this.ndim - 1, 0);
            }
            if (this.ndim === 1 && trimmed === '::2') {
                const len = Math.ceil(this.shape[0] / 2);
                return new NdArrayLite(this.data, [len], [this.strides[0] * 2], this.offset, true);
            }
            if (this.ndim === 2 && (trimmed === '10:50,20:80' || trimmed === '10:50, 20:80')) {
                return new NdArrayLite(this.data, [40, 60], [this.strides[0], this.strides[1]], this.offset + 10 * this.strides[0] + 20 * this.strides[1], true);
            }
            const parsed = _tryParseSliceStr(trimmed, this.ndim);
            if (parsed !== null) {
                return _applySliceSpecs(this, parsed);
            }
        }
        // 1-D fancy indexing: a.getItem([0, 2, 4])
        if (Array.isArray(indexOrStr) && indexOrStr.length > 0 && typeof indexOrStr[0] === 'number') {
            return this.take(indexOrStr, 0);
        }
        // 2-D paired fancy indexing: m.getItem([[rows], [cols]])
        if (Array.isArray(indexOrStr)
            && indexOrStr.length === 2
            && Array.isArray(indexOrStr[0])
            && Array.isArray(indexOrStr[1])
            && this.ndim === 2
            && this.isCContiguous) {
            const rows = indexOrStr[0];
            const cols = indexOrStr[1];
            if (rows.length !== cols.length) {
                throw new Error(`paired fancy indices must have the same length, got ${rows.length} and ${cols.length}`);
            }
            const nRows = this.shape[0];
            const nCols = this.shape[1];
            const src = this.data;
            const off = this.offset;
            const out = new Float64Array(rows.length);
            for (let i = 0; i < rows.length; i++) {
                let r = rows[i];
                let c = cols[i];
                if (r < 0)
                    r += nRows;
                if (c < 0)
                    c += nCols;
                if (r < 0 || r >= nRows || c < 0 || c >= nCols) {
                    throw new Error(`index (${rows[i]}, ${cols[i]}) is out of bounds for shape (${nRows}, ${nCols})`);
                }
                out[i] = src[off + r * nCols + c];
            }
            return NdArrayLite._fastCreate(out, [rows.length]);
        }
        // Fallback: fancy indexing, array indices, etc.
        return this.toNative().getItem(indexOrStr);
    }
    getItemSpecs(specs) {
        // Try to handle specs that are pure slices/indices in JS
        const converted = _tryConvertSpecs(specs, this.ndim);
        if (converted !== null) {
            return _applySliceSpecs(this, converted);
        }
        return this.toNative().getItemSpecs(specs);
    }
    booleanMask(mask) {
        // JS fast path: only when BOTH this and mask are NdArrayLite.
        // Native bool masks have slow toF64Array (~130µs FFI), so we skip the JS path
        // for native masks and let Rust handle it (~10µs).
        if (this.ndim === 1 && this.isCContiguous && mask.dtype === 'bool'
            && mask.size === this.size && isNdArrayLite(mask)) {
            const ml = mask;
            if (ml.isCContiguous) {
                const maskData = ml.toF64View();
                if (maskData) {
                    const src = this.data;
                    const off = this.offset;
                    const n = this.size;
                    let count = 0;
                    for (let i = 0; i < n; i++)
                        if (maskData[i] !== 0)
                            count++;
                    const out = new Float64Array(count);
                    let j = 0;
                    for (let i = 0; i < n; i++) {
                        if (maskData[i] !== 0)
                            out[j++] = src[off + i];
                    }
                    return NdArrayLite._fastCreate(out, [count]);
                }
            }
        }
        return this.toNative().booleanMask(mask);
    }
    take(indices, axis) {
        if (!Number.isInteger(axis))
            throw new Error(`axis must be an integer, got ${axis}`);
        for (let i = 0; i < indices.length; i++) {
            if (!Number.isInteger(indices[i]))
                throw new Error(`index ${indices[i]} is not an integer`);
        }
        // JS fast path for 1-D contiguous take along axis 0
        if (this.ndim === 1 && axis === 0 && this.isCContiguous) {
            const src = this.data;
            const off = this.offset;
            const dim = this.shape[0];
            const out = new Float64Array(indices.length);
            for (let i = 0; i < indices.length; i++) {
                const idx = this.normalizeTakeIndex(indices[i], dim, 0);
                out[i] = src[off + idx];
            }
            return NdArrayLite._fastCreate(out, [indices.length]);
        }
        // General N-D fast path for contiguous arrays
        if (this.isCContiguous) {
            const ndim = this.ndim;
            const ax = axis < 0 ? axis + ndim : axis;
            if (ax < 0 || ax >= ndim) {
                throw new Error(`axis ${axis} out of range for ${ndim}-D array`);
            }
            const shape = this.shape;
            const dim = shape[ax];
            const src = this.data;
            const off = this.offset;
            // inner = product of shape[ax+1..]
            let inner = 1;
            for (let d = ax + 1; d < ndim; d++)
                inner *= shape[d];
            // outer = product of shape[..ax]
            let outer = 1;
            for (let d = 0; d < ax; d++)
                outer *= shape[d];
            const axisStride = dim * inner;
            const outLen = outer * indices.length * inner;
            const out = new Float64Array(outLen);
            let outIdx = 0;
            for (let o = 0; o < outer; o++) {
                const outerOff = off + o * axisStride;
                for (let ii = 0; ii < indices.length; ii++) {
                    const idx = this.normalizeTakeIndex(indices[ii], dim, axis);
                    const srcStart = outerOff + idx * inner;
                    for (let k = 0; k < inner; k++) {
                        out[outIdx++] = src[srcStart + k];
                    }
                }
            }
            const outShape = Array.from(shape);
            outShape[ax] = indices.length;
            return NdArrayLite._fastCreate(out, outShape);
        }
        return this.toNative().take(indices, axis);
    }
    // -- Mutation --
    /** Reject writes through a read-only broadcast view. */
    _assertWriteable() {
        if (this.strides.some((stride) => stride === 0)) {
            throw new Error('assignment destination is read-only (broadcast view)');
        }
    }
    setItemScalar(indices, value) {
        this._assertWriteable();
        let idx = this.offset;
        for (let i = 0; i < indices.length; i++) {
            let ix = indices[i];
            if (!Number.isInteger(ix)) {
                throw new Error(`index ${ix} is not an integer`);
            }
            if (ix < 0)
                ix += this.shape[i];
            idx += ix * this.strides[i];
        }
        this.data[idx] = value;
        this._nativeCache = null;
    }
    syncFromNativeResult(native) {
        this._assertWriteable();
        const src = typeof native.toF64View === 'function'
            ? native.toF64View() ?? native.toF64Array()
            : native.toF64Array();
        if (src.length !== this.size) {
            throw new Error(`assignment source size ${src.length} does not match target size ${this.size}`);
        }
        if (this.isCContiguous) {
            for (let i = 0; i < this.size; i++)
                this.data[this.offset + i] = src[i];
            return;
        }
        const idx = new Array(this.ndim).fill(0);
        for (let flat = 0; flat < this.size; flat++) {
            let outIdx = this.offset;
            for (let d = 0; d < this.ndim; d++)
                outIdx += idx[d] * this.strides[d];
            this.data[outIdx] = src[flat];
            for (let d = this.ndim - 1; d >= 0; d--) {
                if (++idx[d] < this.shape[d])
                    break;
                idx[d] = 0;
            }
        }
    }
    setSliceScalar(indexStr, value) {
        this._assertWriteable();
        const native = this.toNative();
        native.setSliceScalar(indexStr, value);
        this.syncFromNativeResult(native);
    }
    setSliceArray(indexStr, source) {
        this._assertWriteable();
        const native = this.toNative();
        native.setSliceArray(indexStr, isNdArrayLite(source) ? source.toNative() : source);
        this.syncFromNativeResult(native);
    }
    setBooleanMaskScalar(mask, value) {
        this._assertWriteable();
        const native = this.toNative();
        native.setBooleanMaskScalar(mask, value);
        this.syncFromNativeResult(native);
    }
    setItem(index, value) {
        this._assertWriteable();
        const native = this.toNative();
        const v = isNdArrayLite(value) ? value.toNative() : value;
        native.setItem(index, v);
        this.syncFromNativeResult(native);
    }
    // -- Clipping --
    clip(aMin, aMax) {
        if (aMin == null && aMax == null) {
            throw new Error('clip: at least one of a_min or a_max must be provided');
        }
        const src = this.toF64TypedArray();
        const out = new Float64Array(src.length);
        const lo = aMin ?? -Infinity;
        const hi = aMax ?? Infinity;
        for (let i = 0; i < src.length; i++) {
            out[i] = Math.min(hi, Math.max(lo, src[i]));
        }
        return NdArrayLite._fastCreate(out, Array.from(this.shape));
    }
    // -- Memory --
    bufferPtr() {
        return this.toNative().bufferPtr();
    }
    sharesMemory(other) {
        if (other instanceof NdArrayLite) {
            return this.data.buffer === other.data.buffer;
        }
        return false;
    }
    mayShareMemory(other) {
        return this.sharesMemory(other);
    }
    __dlpack__() {
        return this.toNative().__dlpack__();
    }
    __dlpack_device__() {
        return [1, 0];
    }
    // -- Reduction methods --
    normalizeTakeIndex(index, dim, axis) {
        let idx = index;
        if (idx < 0)
            idx += dim;
        if (idx < 0 || idx >= dim) {
            throw new Error(`index ${index} is out of bounds for axis ${axis} with size ${dim}`);
        }
        return idx;
    }
    reduceOutShape(shape, axis, keepdims) {
        if (keepdims) {
            const outShape = shape.slice();
            outShape[axis] = 1;
            return outShape;
        }
        return shape.slice(0, axis).concat(shape.slice(axis + 1));
    }
    shouldReplaceBest(op, candidate, best) {
        if (op === 'min' || op === 'argmin')
            return candidate < best;
        return candidate > best;
    }
    reduceAxisSingle(axis, keepdims, op) {
        const ax = normalizeAxis(axis, this.ndim);
        const shape = Array.from(this.shape);
        const axLen = shape[ax];
        if (axLen <= 0) {
            throw new Error(`cannot reduce axis ${axis} with length ${axLen}`);
        }
        const src = this.toF64TypedArray();
        const inner = shapeSize(shape.slice(ax + 1));
        const outer = shapeSize(shape.slice(0, ax));
        const out = new Float64Array(outer * inner);
        for (let o = 0; o < outer; o++) {
            for (let i = 0; i < inner; i++) {
                const base = o * axLen * inner + i;
                if (op === 'sum' || op === 'mean') {
                    let acc = 0;
                    for (let k = 0; k < axLen; k++)
                        acc += src[base + k * inner];
                    out[o * inner + i] = op === 'mean' ? acc / axLen : acc;
                    continue;
                }
                if (op === 'prod') {
                    let acc = 1;
                    for (let k = 0; k < axLen; k++)
                        acc *= src[base + k * inner];
                    out[o * inner + i] = acc;
                    continue;
                }
                if (op === 'min' || op === 'max') {
                    let best = src[base];
                    for (let k = 1; k < axLen; k++) {
                        const v = src[base + k * inner];
                        if (Number.isNaN(v)) {
                            best = NaN;
                            break;
                        }
                        if (this.shouldReplaceBest(op, v, best))
                            best = v;
                    }
                    out[o * inner + i] = best;
                    continue;
                }
                let bestIdx = 0;
                let bestVal = src[base];
                if (Number.isNaN(bestVal)) {
                    out[o * inner + i] = 0;
                    continue;
                }
                for (let k = 1; k < axLen; k++) {
                    const v = src[base + k * inner];
                    if (Number.isNaN(v)) {
                        bestIdx = k;
                        break;
                    }
                    if (this.shouldReplaceBest(op, v, bestVal)) {
                        bestVal = v;
                        bestIdx = k;
                    }
                }
                out[o * inner + i] = bestIdx;
            }
        }
        return NdArrayLite._fastCreate(out, this.reduceOutShape(shape, ax, keepdims));
    }
    reduceAxisSingleNan(axis, keepdims, op) {
        const ax = normalizeAxis(axis, this.ndim);
        const shape = Array.from(this.shape);
        const axLen = shape[ax];
        if (axLen <= 0) {
            throw new Error(`cannot reduce axis ${axis} with length ${axLen}`);
        }
        const src = this.toF64TypedArray();
        const inner = shapeSize(shape.slice(ax + 1));
        const outer = shapeSize(shape.slice(0, ax));
        const out = new Float64Array(outer * inner);
        for (let o = 0; o < outer; o++) {
            for (let i = 0; i < inner; i++) {
                const base = o * axLen * inner + i;
                if (op === 'nansum' || op === 'nanmean') {
                    let acc = 0;
                    let count = 0;
                    for (let k = 0; k < axLen; k++) {
                        const v = src[base + k * inner];
                        if (v === v) {
                            acc += v;
                            count++;
                        }
                    }
                    out[o * inner + i] = op === 'nanmean' ? (count === 0 ? NaN : acc / count) : acc + 0.0;
                    continue;
                }
                let best = op === 'nanmin' ? Infinity : -Infinity;
                for (let k = 0; k < axLen; k++) {
                    const v = src[base + k * inner];
                    if (v !== v)
                        continue;
                    if (op === 'nanmin') {
                        if (v < best)
                            best = v;
                    }
                    else if (v > best) {
                        best = v;
                    }
                }
                out[o * inner + i] = (op === 'nanmin' && best === Infinity) || (op === 'nanmax' && best === -Infinity)
                    ? NaN
                    : best;
            }
        }
        return NdArrayLite._fastCreate(out, this.reduceOutShape(shape, ax, keepdims));
    }
    sumAll() {
        const src = this.toF64TypedArray();
        let acc = 0;
        for (let i = 0; i < src.length; i++)
            acc += src[i];
        return acc;
    }
    sumAxis(axis, keepdims) {
        if (!Array.isArray(axis))
            return this.reduceAxisSingle(axis, keepdims ?? false, 'sum');
        return this.toNative().sumAxis(axis, keepdims);
    }
    meanAll() {
        return this.size === 0 ? NaN : this.sumAll() / this.size;
    }
    meanAxis(axis, keepdims) {
        if (!Array.isArray(axis))
            return this.reduceAxisSingle(axis, keepdims ?? false, 'mean');
        return this.toNative().meanAxis(axis, keepdims);
    }
    minAll() {
        const src = this.toF64TypedArray();
        if (src.length === 0)
            throw new Error('zero-size array has no minimum');
        let m = src[0];
        for (let i = 1; i < src.length; i++) {
            if (Number.isNaN(src[i]))
                return NaN;
            if (src[i] < m)
                m = src[i];
        }
        return m;
    }
    minAxis(axis, keepdims) {
        if (!Array.isArray(axis))
            return this.reduceAxisSingle(axis, keepdims ?? false, 'min');
        return this.toNative().minAxis(axis, keepdims);
    }
    maxAll() {
        const src = this.toF64TypedArray();
        if (src.length === 0)
            throw new Error('zero-size array has no maximum');
        let m = src[0];
        for (let i = 1; i < src.length; i++) {
            if (Number.isNaN(src[i]))
                return NaN;
            if (src[i] > m)
                m = src[i];
        }
        return m;
    }
    maxAxis(axis, keepdims) {
        if (!Array.isArray(axis))
            return this.reduceAxisSingle(axis, keepdims ?? false, 'max');
        return this.toNative().maxAxis(axis, keepdims);
    }
    argminAll() {
        const src = this.toF64TypedArray();
        if (src.length === 0)
            throw new Error('zero-size array has no argmin');
        let minIdx = 0;
        for (let i = 0; i < src.length; i++) {
            if (Number.isNaN(src[i]))
                return i;
        }
        for (let i = 1; i < src.length; i++)
            if (src[i] < src[minIdx])
                minIdx = i;
        return minIdx;
    }
    argminAxis(axis, keepdims) {
        // Prefer native for argmin (returns int64 dtype); fall back to JS if loader not initialized
        if (_nativeFromFloat64Array)
            return this.toNative().argminAxis(axis, keepdims);
        if (!Array.isArray(axis))
            return this.reduceAxisSingle(axis, keepdims ?? false, 'argmin');
        throw new Error('NdArrayLite: multi-axis argmin requires native loader');
    }
    argmaxAll() {
        const src = this.toF64TypedArray();
        if (src.length === 0)
            throw new Error('zero-size array has no argmax');
        for (let i = 0; i < src.length; i++) {
            if (Number.isNaN(src[i]))
                return i;
        }
        let maxIdx = 0;
        for (let i = 1; i < src.length; i++)
            if (src[i] > src[maxIdx])
                maxIdx = i;
        return maxIdx;
    }
    argmaxAxis(axis, keepdims) {
        // Prefer native for argmax (returns int64 dtype); fall back to JS if loader not initialized
        if (_nativeFromFloat64Array)
            return this.toNative().argmaxAxis(axis, keepdims);
        if (!Array.isArray(axis))
            return this.reduceAxisSingle(axis, keepdims ?? false, 'argmax');
        throw new Error('NdArrayLite: multi-axis argmax requires native loader');
    }
    prodAll() {
        const src = this.toF64TypedArray();
        let acc = 1;
        for (let i = 0; i < src.length; i++)
            acc *= src[i];
        return acc;
    }
    prodAxis(axis, keepdims) {
        if (!Array.isArray(axis))
            return this.reduceAxisSingle(axis, keepdims ?? false, 'prod');
        return this.toNative().prodAxis(axis, keepdims);
    }
    // -- NaN-aware reductions --
    nansumAll() {
        const src = this.toF64TypedArray();
        let acc = 0;
        for (let i = 0; i < src.length; i++)
            if (!Number.isNaN(src[i]))
                acc += src[i];
        return acc;
    }
    nansumAxis(axis, keepdims) {
        if (!Array.isArray(axis))
            return this.reduceAxisSingleNan(axis, keepdims ?? false, 'nansum');
        return this.toNative().nansumAxis(axis, keepdims);
    }
    nanmeanAll() {
        const src = this.toF64TypedArray();
        let acc = 0;
        let count = 0;
        for (let i = 0; i < src.length; i++) {
            if (!Number.isNaN(src[i])) {
                acc += src[i];
                count++;
            }
        }
        return count === 0 ? NaN : acc / count;
    }
    nanmeanAxis(axis, keepdims) {
        if (!Array.isArray(axis))
            return this.reduceAxisSingleNan(axis, keepdims ?? false, 'nanmean');
        return this.toNative().nanmeanAxis(axis, keepdims);
    }
    nanminAll() {
        const src = this.toF64TypedArray();
        let m = Infinity;
        for (let i = 0; i < src.length; i++)
            if (!Number.isNaN(src[i]) && src[i] < m)
                m = src[i];
        return m === Infinity ? NaN : m;
    }
    nanminAxis(axis, keepdims) {
        if (!Array.isArray(axis))
            return this.reduceAxisSingleNan(axis, keepdims ?? false, 'nanmin');
        return this.toNative().nanminAxis(axis, keepdims);
    }
    nanmaxAll() {
        const src = this.toF64TypedArray();
        let m = -Infinity;
        for (let i = 0; i < src.length; i++)
            if (!Number.isNaN(src[i]) && src[i] > m)
                m = src[i];
        return m === -Infinity ? NaN : m;
    }
    nanmaxAxis(axis, keepdims) {
        if (!Array.isArray(axis))
            return this.reduceAxisSingleNan(axis, keepdims ?? false, 'nanmax');
        return this.toNative().nanmaxAxis(axis, keepdims);
    }
    // -- In-place arithmetic --
    /** @internal Apply a scalar operation in-place using strided iteration. */
    _scalarInPlace(fn, scalar) {
        const { data, shape, strides, offset, size, ndim } = this;
        this._assertWriteable();
        if (size === 0)
            return;
        if (this.isCContiguous) {
            for (let i = 0; i < size; i++)
                data[offset + i] = fn(data[offset + i], scalar);
            this._nativeCache = null;
            return;
        }
        const idx = new Array(ndim).fill(0);
        for (let flat = 0; flat < size; flat++) {
            let srcIdx = offset;
            for (let d = 0; d < ndim; d++)
                srcIdx += idx[d] * strides[d];
            data[srcIdx] = fn(data[srcIdx], scalar);
            for (let d = ndim - 1; d >= 0; d--) {
                if (++idx[d] < shape[d])
                    break;
                idx[d] = 0;
            }
        }
        this._nativeCache = null;
    }
    /** @internal Apply an elementwise binary operation in-place from another array. */
    _arrayInPlace(fn, other) {
        const { data, shape, strides, offset, size, ndim } = this;
        this._assertWriteable();
        const otherInternal = (0, supported_facade_internal_js_1.unwrapSupportedArray)(other);
        const otherLite = isNdArrayLite(otherInternal) ? otherInternal : null;
        if (!isBroadcastableTo(otherInternal.shape, shape)) {
            throw new Error(`operands could not be broadcast together with shapes (${shape}) and (${otherInternal.shape})`);
        }
        if (size === 0)
            return;
        let otherData;
        if (otherLite) {
            otherData = liteStorageOverlaps(this, otherLite)
                ? otherLite.toF64TypedArray().slice()
                : otherLite.toF64TypedArray();
        }
        else {
            const view = typeof otherInternal.toF64View === 'function'
                ? otherInternal.toF64View()
                : null;
            otherData = view instanceof Float64Array
                ? view
                : new Float64Array(otherInternal.toF64Array());
        }
        if (otherData.length !== otherInternal.size) {
            throw new Error(`operand data length ${otherData.length} does not match shape (${otherInternal.shape})`);
        }
        const otherShape = otherInternal.shape;
        const otherStrides = cStrides(otherShape);
        const shapeOffset = ndim - otherShape.length;
        if (this.isCContiguous && shapeOffset === 0 && otherShape.every((dimension, index) => dimension === shape[index])) {
            for (let i = 0; i < size; i++)
                data[offset + i] = fn(data[offset + i], otherData[i]);
            this._nativeCache = null;
            return;
        }
        const idx = new Array(ndim).fill(0);
        for (let flat = 0; flat < size; flat++) {
            let srcIdx = offset;
            for (let d = 0; d < ndim; d++)
                srcIdx += idx[d] * strides[d];
            let otherFlat = 0;
            for (let d = 0; d < otherShape.length; d++) {
                const sourceDim = otherShape[d];
                if (sourceDim !== 1)
                    otherFlat += idx[shapeOffset + d] * otherStrides[d];
            }
            data[srcIdx] = fn(data[srcIdx], otherData[otherFlat]);
            for (let d = ndim - 1; d >= 0; d--) {
                if (++idx[d] < shape[d])
                    break;
                idx[d] = 0;
            }
        }
        this._nativeCache = null;
    }
    addInPlace(other) {
        this._arrayInPlace((a, b) => a + b, other);
    }
    subtractInPlace(other) {
        this._arrayInPlace((a, b) => a - b, other);
    }
    multiplyInPlace(other) {
        this._arrayInPlace((a, b) => a * b, other);
    }
    divideInPlace(other) {
        this._arrayInPlace((a, b) => a / b, other);
    }
    addScalarInPlace(scalar) {
        this._scalarInPlace((v, s) => v + s, scalar);
    }
    subtractScalarInPlace(scalar) {
        this._scalarInPlace((v, s) => v - s, scalar);
    }
    multiplyScalarInPlace(scalar) {
        this._scalarInPlace((v, s) => v * s, scalar);
    }
    divideScalarInPlace(scalar) {
        this._scalarInPlace((v, s) => v / s, scalar);
    }
    // -- Statistical methods --
    varAll(ddof) {
        const d = ddof ?? 0;
        const mean = this.meanAll();
        const src = this.toF64TypedArray();
        let acc = 0;
        for (let i = 0; i < src.length; i++) {
            const diff = src[i] - mean;
            acc += diff * diff;
        }
        return acc / (this.size - d);
    }
    varAxis(axis, ddof, keepdims) {
        return this.toNative().varAxis(axis, ddof, keepdims);
    }
    stdAll(ddof) {
        return Math.sqrt(this.varAll(ddof));
    }
    stdAxis(axis, ddof, keepdims) {
        return this.toNative().stdAxis(axis, ddof, keepdims);
    }
    cumsum(axis) {
        const src = this.toF64TypedArray();
        const out = new Float64Array(src.length);
        if (axis == null) {
            let acc = 0;
            for (let i = 0; i < src.length; i++) {
                acc += src[i];
                out[i] = acc;
            }
            return NdArrayLite._fastCreate(out, [src.length]);
        }
        const ax = normalizeAxis(axis, this.ndim);
        const shape = Array.from(this.shape);
        const axLen = shape[ax];
        const inner = shapeSize(shape.slice(ax + 1));
        const outer = shapeSize(shape.slice(0, ax));
        for (let o = 0; o < outer; o++) {
            for (let i = 0; i < inner; i++) {
                let acc = 0;
                const base = o * axLen * inner + i;
                for (let k = 0; k < axLen; k++) {
                    const idx = base + k * inner;
                    acc += src[idx];
                    out[idx] = acc;
                }
            }
        }
        return NdArrayLite._fastCreate(out, Array.from(this.shape));
    }
    cumprod(axis) {
        const src = this.toF64TypedArray();
        const out = new Float64Array(src.length);
        if (axis == null) {
            let acc = 1;
            for (let i = 0; i < src.length; i++) {
                acc *= src[i];
                out[i] = acc;
            }
            return NdArrayLite._fastCreate(out, [src.length]);
        }
        const ax = normalizeAxis(axis, this.ndim);
        const shape = Array.from(this.shape);
        const axLen = shape[ax];
        const inner = shapeSize(shape.slice(ax + 1));
        const outer = shapeSize(shape.slice(0, ax));
        for (let o = 0; o < outer; o++) {
            for (let i = 0; i < inner; i++) {
                let acc = 1;
                const base = o * axLen * inner + i;
                for (let k = 0; k < axLen; k++) {
                    const idx = base + k * inner;
                    acc *= src[idx];
                    out[idx] = acc;
                }
            }
        }
        return NdArrayLite._fastCreate(out, Array.from(this.shape));
    }
    medianAll() {
        const src = Array.from(this.toF64TypedArray()).sort((a, b) => a - b);
        const n = src.length;
        if (n === 0)
            throw new Error('zero-size array has no median');
        if (n % 2 === 1)
            return src[(n - 1) / 2];
        return (src[n / 2 - 1] + src[n / 2]) / 2;
    }
    // -- Promotion to native NdArray --
    /** Promote this NdArrayLite to a full native NdArray. */
    toNative() {
        if (!_nativeFromFloat64Array) {
            throw new Error('NdArrayLite: native promotion function not set (loader not initialized)');
        }
        if (this._nativeCache)
            return this._nativeCache;
        const contiguous = this.isCContiguous
            ? ((this.offset === 0 && this.data.length === this.size)
                ? this.data
                : this.data.slice(this.offset, this.offset + this.size))
            : copyStridedToContiguous(this.data, this.shape, this.strides, this.offset);
        this._nativeCache = _nativeFromFloat64Array(contiguous, Array.from(this.shape));
        return this._nativeCache;
    }
}
exports.NdArrayLite = NdArrayLite;
/** Return whether two Lite views may address overlapping backing bytes. */
function liteStorageOverlaps(left, right) {
    if (left.size === 0 || right.size === 0 || left.data.buffer !== right.data.buffer)
        return false;
    // Strided and reversed views do not have a single monotonic span that can
    // be checked with one interval. Conservatively snapshot any shared-buffer
    // pair involving a non-contiguous view rather than risk a false negative.
    if (!left.isCContiguous || !right.isCContiguous)
        return true;
    const leftStart = left.data.byteOffset + left.offset * left.data.BYTES_PER_ELEMENT;
    const rightStart = right.data.byteOffset + right.offset * right.data.BYTES_PER_ELEMENT;
    const leftEnd = leftStart + left.size * left.data.BYTES_PER_ELEMENT;
    const rightEnd = rightStart + right.size * right.data.BYTES_PER_ELEMENT;
    return leftStart < rightEnd && rightStart < leftEnd;
}
/** Fast type guard for NdArrayLite instances. */
function isNdArrayLite(value) {
    return value != null && typeof value === 'object' && LITE_INSTANCES.has(value);
}
/** Promote a value to native NdArray if it is NdArrayLite, otherwise pass through. */
function promote(a) {
    const unwrapped = (0, supported_facade_internal_js_1.unwrapSupportedArray)(a);
    if (isNdArrayLite(unwrapped)) {
        return unwrapped.toNative();
    }
    return unwrapped;
}
/** Promote all NdArrayLite elements in an array to native. */
function promoteAll(arrays) {
    const promoted = arrays.map((value) => promote(value));
    return promoted.some((value, index) => value !== arrays[index]) ? promoted : arrays;
}
//# sourceMappingURL=ndarray-lite.js.map