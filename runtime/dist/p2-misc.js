"use strict";
/**
 * Characterized miscellaneous iteration, broadcasting, and runtime helpers.
 *
 * This module is deliberately independent from the broad `p2-core` barrel.
 * The compatibility adapter (`p2-misc-compat.ts`) supplies the remaining
 * miscellaneous exports that have not yet been split into domain owners.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.Broadcast = exports.Nditer = exports.FlatIter = void 0;
exports.flatiter = flatiter;
exports.iterable = iterable;
exports.ndindex = ndindex;
exports.ndenumerate = ndenumerate;
exports.nditer = nditer;
exports.nested_iters = nested_iters;
exports.broadcast_shapes = broadcast_shapes;
exports.broadcast = broadcast;
exports.i0 = i0;
exports.setbufsize = setbufsize;
exports.getbufsize = getbufsize;
exports.show_runtime = show_runtime;
const p2_internal_js_1 = require("./p2-internal.js");
const allocation_guards_js_1 = require("./allocation-guards.js");
const loader_js_1 = require("./loader.js");
const p2_indexing_js_1 = require("./p2-indexing.js");
const p2_misc_internal_js_1 = require("./p2-misc-internal.js");
class FlatIter {
    data;
    cursor = 0;
    base;
    size;
    constructor(base) {
        this.base = base;
        this.data = (0, p2_internal_js_1.flatData)(base);
        this.size = this.data.length;
    }
    get index() {
        return this.cursor;
    }
    get coords() {
        if (this.size === 0)
            return [];
        const at = Math.min(this.cursor, this.size - 1);
        return (0, p2_internal_js_1.unflattenIndex)(at, Array.from(this.base.shape));
    }
    toArray() {
        return this.data.slice();
    }
    reset() {
        this.cursor = 0;
    }
    [Symbol.iterator]() {
        return this;
    }
    next() {
        if (this.cursor >= this.size) {
            return { done: true, value: undefined };
        }
        const value = this.data[this.cursor];
        this.cursor += 1;
        return { done: false, value };
    }
}
exports.FlatIter = FlatIter;
function installNdArrayFlatProperty() {
    const proto = loader_js_1.NdArray.prototype;
    if (!proto)
        return;
    const existing = Object.getOwnPropertyDescriptor(proto, 'flat');
    if (existing?.get || typeof existing?.value === 'function')
        return;
    Object.defineProperty(proto, 'flat', {
        enumerable: false,
        configurable: true,
        get() {
            return new FlatIter(this);
        },
    });
}
installNdArrayFlatProperty();
function flatiter(a) {
    return new FlatIter(a);
}
function iterable(x) {
    if (x === null || x === undefined)
        return false;
    return typeof x[Symbol.iterator] === 'function';
}
function normalizeNditerOrder(order) {
    const normalized = order ?? 'C';
    if (normalized !== 'C' && normalized !== 'F') {
        throw new Error(`nditer order must be 'C' or 'F', got '${normalized}'`);
    }
    return normalized;
}
function normalizeNditerOperands(arrays) {
    const out = Array.isArray(arrays) ? Array.from(arrays) : [arrays];
    if (out.length === 0)
        throw new Error('nditer requires at least one operand');
    return out;
}
function unflattenIndexByOrder(flat, shape, order) {
    if (order === 'C')
        return (0, p2_internal_js_1.unflattenIndex)(flat, shape);
    if (shape.length === 0)
        return [];
    const out = new Array(shape.length);
    let rem = flat;
    for (let i = 0; i < shape.length; i++) {
        const dim = shape[i];
        out[i] = dim === 0 ? 0 : rem % dim;
        rem = dim === 0 ? 0 : Math.floor(rem / dim);
    }
    return out;
}
function* ndindex(shape) {
    const dims = (0, allocation_guards_js_1.validateShapeVector)(shape, 'shape');
    const total = (0, p2_internal_js_1.product)(dims);
    for (let flat = 0; flat < total; flat++) {
        yield (0, p2_internal_js_1.unflattenIndex)(flat, dims);
    }
}
function* ndenumerate(a) {
    const shape = Array.from(a.shape);
    const data = (0, p2_internal_js_1.flatData)(a);
    for (let flat = 0; flat < data.length; flat++) {
        yield [(0, p2_internal_js_1.unflattenIndex)(flat, shape), data[flat]];
    }
}
class Nditer {
    shape;
    size;
    ndim;
    numiter;
    order;
    readonly = true;
    buffers;
    cursor = 0;
    currentValue;
    constructor(arrays, opts = {}) {
        if (opts.readonly === false) {
            throw new Error('nditer currently supports read-only iteration only');
        }
        const operands = normalizeNditerOperands(arrays);
        this.order = normalizeNditerOrder(opts.order);
        this.shape = broadcast_shapes(...operands.map((a) => Array.from(a.shape)));
        this.size = (0, p2_internal_js_1.product)(this.shape);
        this.ndim = this.shape.length;
        this.numiter = operands.length;
        const broadcasted = (0, p2_indexing_js_1.broadcastArrays)(...operands);
        this.buffers = broadcasted.map((a) => (0, p2_internal_js_1.flatData)(a));
    }
    get index() {
        return this.cursor;
    }
    get value() {
        return this.currentValue;
    }
    reset() {
        this.cursor = 0;
        this.currentValue = undefined;
    }
    [Symbol.iterator]() {
        return this;
    }
    valueAt(flat) {
        const cFlat = this.order === 'C'
            ? flat
            : (0, p2_internal_js_1.flatIndex)(unflattenIndexByOrder(flat, this.shape, 'F'), this.shape);
        const tuple = this.buffers.map((buf) => buf[cFlat]);
        return this.numiter === 1 ? tuple[0] : tuple;
    }
    next() {
        if (this.cursor >= this.size) {
            return { done: true, value: undefined };
        }
        const value = this.valueAt(this.cursor);
        this.currentValue = value;
        this.cursor += 1;
        return { done: false, value };
    }
    iternext() {
        return !this.next().done;
    }
}
exports.Nditer = Nditer;
function nditer(arrays, opts = {}) {
    return new Nditer(arrays, opts);
}
function nested_iters(arrays, opts = {}) {
    const operands = normalizeNditerOperands(arrays);
    const outer = new Nditer(operands, opts);
    const iters = operands.map((operand) => new Nditer([operand], opts));
    return {
        shape: outer.shape.slice(),
        order: outer.order,
        readonly: true,
        outer,
        iters,
    };
}
function broadcast_shapes(...shapes) {
    if (shapes.length === 0)
        return [];
    let out = (0, allocation_guards_js_1.validateShapeVector)(shapes[0], 'shape');
    for (let i = 1; i < shapes.length; i++) {
        out = (0, p2_internal_js_1.computeBroadcastShape)(out, (0, allocation_guards_js_1.validateShapeVector)(shapes[i], 'shape'));
    }
    return out;
}
class Broadcast {
    shape;
    size;
    ndim;
    nd;
    numiter;
    // Retain the existing runtime field for experimental compatibility. Although
    // TypeScript marks it private, JavaScript consumers can observe it.
    arrays;
    buffers;
    cursor = 0;
    constructor(...arrays) {
        if (arrays.length === 0)
            throw new Error('broadcast requires at least one array');
        this.shape = broadcast_shapes(...arrays.map((a) => Array.from(a.shape)));
        this.size = (0, p2_internal_js_1.product)(this.shape);
        this.ndim = this.shape.length;
        this.nd = this.ndim;
        this.numiter = arrays.length;
        this.arrays = (0, p2_indexing_js_1.broadcastArrays)(...arrays);
        this.buffers = this.arrays.map((a) => (0, p2_internal_js_1.flatData)(a));
    }
    get index() {
        return this.cursor;
    }
    reset() {
        this.cursor = 0;
    }
    [Symbol.iterator]() {
        return this;
    }
    next() {
        if (this.cursor >= this.size) {
            return { done: true, value: undefined };
        }
        const tuple = this.buffers.map((buf) => buf[this.cursor]);
        this.cursor += 1;
        return { done: false, value: tuple };
    }
}
exports.Broadcast = Broadcast;
function broadcast(...arrays) {
    return new Broadcast(...arrays);
}
const DEFAULT_UFUNC_BUFSIZE = 8192;
let ufuncBufferSize = DEFAULT_UFUNC_BUFSIZE;
function i0(a) {
    return (0, p2_internal_js_1.makeArray)((0, p2_internal_js_1.flatData)(a).map(p2_misc_internal_js_1.i0Scalar), a.shape, 'float64');
}
function setbufsize(size) {
    if (!Number.isFinite(size) || !Number.isInteger(size) || size <= 0) {
        throw new Error(`setbufsize: size must be a positive finite integer, got ${size}`);
    }
    const old = ufuncBufferSize;
    ufuncBufferSize = size;
    return old;
}
function getbufsize() {
    return ufuncBufferSize;
}
function show_runtime() {
    const tier = loader_js_1.tier;
    const wasmFlavor = loader_js_1.wasmTierFlavor;
    return {
        backend: {
            tier,
            wasmFlavor,
            binding: tier === 'native'
                ? 'napi-rs-native'
                : `wasm-${wasmFlavor ?? 'scalar'}`,
        },
        runtime: {
            engine: 'node',
            node: process.version,
            platform: process.platform,
            arch: process.arch,
            v8: process.versions.v8,
            napi: process.versions.napi,
            modules: process.versions.modules,
        },
    };
}
//# sourceMappingURL=p2-misc.js.map