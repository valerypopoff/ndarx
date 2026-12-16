"use strict";
/**
 * Experimental compatibility surface.
 *
 * APIs in this module can change or disappear without the supported alpha
 * deprecation process. Importing this entry point intentionally installs the
 * broad prototype compatibility layer, including private non-DLPack analogues.
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.divideInto = exports.diag = exports.clipArray = exports.clip = exports.arange = exports.addScalar = exports.addInto = exports.NdArray = exports.isIntegerLike = exports.isDType = exports.dtypes = exports.linalg = exports.transpose = exports.toTypedArray = exports.toBuffer = exports.frombuffer = exports.take = exports.show_runtime = exports.require = exports.broadcastTo = exports.ascontiguousarray = exports.subtract = exports.sqrt = exports.negative = exports.multiply = exports.log = exports.exp = exports.divide = exports.add = exports.abs = exports.vstack = exports.variance = exports.tolist = exports.sum = exports.std = exports.stack = exports.prod = exports.nansum = exports.nanmin = exports.nanmean = exports.nanmax = exports.min = exports.mean = exports.max = exports.hstack = exports.concatenate = exports.argmin = exports.argmax = exports.arrayFromFlat = exports.array = void 0;
exports.zeros = exports.where_ = exports.wasmTierFlavor = exports.tier = exports.triu = exports.tril = exports.sumAllScalar = exports.subtractScalar = exports.subtractInto = exports.splitEqual = exports.split = exports.powerScalar = exports.power = exports.ones = exports.notEqual = exports.multiplyScalar = exports.multiplyInto = exports.minAllScalar = exports.meanAllScalar = exports.maxAllScalar = exports.matmul = exports.linalgBackendConfig = exports.linspace = exports.lessEqual = exports.less = exports.greaterEqual = exports.greater = exports.full = exports.fromInt32Array = exports.fromFloat64Array = exports.eye = exports.equal = exports.empty = exports.dot = exports.divideScalar = void 0;
const loader_js_1 = require("./loader.js");
(0, loader_js_1.installExperimentalPrototypeExtensions)();
__exportStar(require("./index.js"), exports);
// Explicit broad re-exports resolve names that also exist on the supported
// facade. Experimental consumers intentionally receive the wider signatures.
var api_js_1 = require("./api.js");
Object.defineProperty(exports, "array", { enumerable: true, get: function () { return api_js_1.array; } });
Object.defineProperty(exports, "arrayFromFlat", { enumerable: true, get: function () { return api_js_1.arrayFromFlat; } });
Object.defineProperty(exports, "argmax", { enumerable: true, get: function () { return api_js_1.argmax; } });
Object.defineProperty(exports, "argmin", { enumerable: true, get: function () { return api_js_1.argmin; } });
Object.defineProperty(exports, "concatenate", { enumerable: true, get: function () { return api_js_1.concatenate; } });
Object.defineProperty(exports, "hstack", { enumerable: true, get: function () { return api_js_1.hstack; } });
Object.defineProperty(exports, "max", { enumerable: true, get: function () { return api_js_1.max; } });
Object.defineProperty(exports, "mean", { enumerable: true, get: function () { return api_js_1.mean; } });
Object.defineProperty(exports, "min", { enumerable: true, get: function () { return api_js_1.min; } });
Object.defineProperty(exports, "nanmax", { enumerable: true, get: function () { return api_js_1.nanmax; } });
Object.defineProperty(exports, "nanmean", { enumerable: true, get: function () { return api_js_1.nanmean; } });
Object.defineProperty(exports, "nanmin", { enumerable: true, get: function () { return api_js_1.nanmin; } });
Object.defineProperty(exports, "nansum", { enumerable: true, get: function () { return api_js_1.nansum; } });
Object.defineProperty(exports, "prod", { enumerable: true, get: function () { return api_js_1.prod; } });
Object.defineProperty(exports, "stack", { enumerable: true, get: function () { return api_js_1.stack; } });
Object.defineProperty(exports, "std", { enumerable: true, get: function () { return api_js_1.std; } });
Object.defineProperty(exports, "sum", { enumerable: true, get: function () { return api_js_1.sum; } });
Object.defineProperty(exports, "tolist", { enumerable: true, get: function () { return api_js_1.tolist; } });
Object.defineProperty(exports, "variance", { enumerable: true, get: function () { return api_js_1.variance; } });
Object.defineProperty(exports, "vstack", { enumerable: true, get: function () { return api_js_1.vstack; } });
var ufunc_js_1 = require("./ufunc.js");
Object.defineProperty(exports, "abs", { enumerable: true, get: function () { return ufunc_js_1.abs; } });
Object.defineProperty(exports, "add", { enumerable: true, get: function () { return ufunc_js_1.add; } });
Object.defineProperty(exports, "divide", { enumerable: true, get: function () { return ufunc_js_1.divide; } });
Object.defineProperty(exports, "exp", { enumerable: true, get: function () { return ufunc_js_1.exp; } });
Object.defineProperty(exports, "log", { enumerable: true, get: function () { return ufunc_js_1.log; } });
Object.defineProperty(exports, "multiply", { enumerable: true, get: function () { return ufunc_js_1.multiply; } });
Object.defineProperty(exports, "negative", { enumerable: true, get: function () { return ufunc_js_1.negative; } });
Object.defineProperty(exports, "sqrt", { enumerable: true, get: function () { return ufunc_js_1.sqrt; } });
Object.defineProperty(exports, "subtract", { enumerable: true, get: function () { return ufunc_js_1.subtract; } });
var p2_js_1 = require("./p2.js");
Object.defineProperty(exports, "ascontiguousarray", { enumerable: true, get: function () { return p2_js_1.ascontiguousarray; } });
Object.defineProperty(exports, "broadcastTo", { enumerable: true, get: function () { return p2_js_1.broadcastTo; } });
Object.defineProperty(exports, "require", { enumerable: true, get: function () { return p2_js_1.requireArray; } });
Object.defineProperty(exports, "show_runtime", { enumerable: true, get: function () { return p2_js_1.show_runtime; } });
Object.defineProperty(exports, "take", { enumerable: true, get: function () { return p2_js_1.take; } });
var interop_js_1 = require("./interop.js");
Object.defineProperty(exports, "frombuffer", { enumerable: true, get: function () { return interop_js_1.frombuffer; } });
Object.defineProperty(exports, "toBuffer", { enumerable: true, get: function () { return interop_js_1.toBuffer; } });
Object.defineProperty(exports, "toTypedArray", { enumerable: true, get: function () { return interop_js_1.toTypedArray; } });
__exportStar(require("./api.js"), exports);
__exportStar(require("./ufunc.js"), exports);
__exportStar(require("./p2.js"), exports);
var api_js_2 = require("./api.js");
Object.defineProperty(exports, "transpose", { enumerable: true, get: function () { return api_js_2.transpose; } });
var p2_js_2 = require("./p2.js");
Object.defineProperty(exports, "linalg", { enumerable: true, get: function () { return p2_js_2.linalg; } });
__exportStar(require("./arena.js"), exports);
__exportStar(require("./chunked.js"), exports);
__exportStar(require("./interop.js"), exports);
__exportStar(require("./indexing.js"), exports);
__exportStar(require("./constants.js"), exports);
var dtypes_js_1 = require("./dtypes.js");
Object.defineProperty(exports, "dtypes", { enumerable: true, get: function () { return dtypes_js_1.dtypes; } });
Object.defineProperty(exports, "isDType", { enumerable: true, get: function () { return dtypes_js_1.isDType; } });
Object.defineProperty(exports, "isIntegerLike", { enumerable: true, get: function () { return dtypes_js_1.isIntegerLike; } });
var loader_js_2 = require("./loader.js");
Object.defineProperty(exports, "NdArray", { enumerable: true, get: function () { return loader_js_2.NdArray; } });
Object.defineProperty(exports, "addInto", { enumerable: true, get: function () { return loader_js_2.addInto; } });
Object.defineProperty(exports, "addScalar", { enumerable: true, get: function () { return loader_js_2.addScalar; } });
Object.defineProperty(exports, "arange", { enumerable: true, get: function () { return loader_js_2.arange; } });
Object.defineProperty(exports, "clip", { enumerable: true, get: function () { return loader_js_2.clip; } });
Object.defineProperty(exports, "clipArray", { enumerable: true, get: function () { return loader_js_2.clipArray; } });
Object.defineProperty(exports, "diag", { enumerable: true, get: function () { return loader_js_2.diag; } });
Object.defineProperty(exports, "divideInto", { enumerable: true, get: function () { return loader_js_2.divideInto; } });
Object.defineProperty(exports, "divideScalar", { enumerable: true, get: function () { return loader_js_2.divideScalar; } });
Object.defineProperty(exports, "dot", { enumerable: true, get: function () { return loader_js_2.dot; } });
Object.defineProperty(exports, "empty", { enumerable: true, get: function () { return loader_js_2.empty; } });
Object.defineProperty(exports, "equal", { enumerable: true, get: function () { return loader_js_2.equal; } });
Object.defineProperty(exports, "eye", { enumerable: true, get: function () { return loader_js_2.eye; } });
Object.defineProperty(exports, "fromFloat64Array", { enumerable: true, get: function () { return loader_js_2.fromFloat64Array; } });
Object.defineProperty(exports, "fromInt32Array", { enumerable: true, get: function () { return loader_js_2.fromInt32Array; } });
Object.defineProperty(exports, "full", { enumerable: true, get: function () { return loader_js_2.full; } });
Object.defineProperty(exports, "greater", { enumerable: true, get: function () { return loader_js_2.greater; } });
Object.defineProperty(exports, "greaterEqual", { enumerable: true, get: function () { return loader_js_2.greaterEqual; } });
Object.defineProperty(exports, "less", { enumerable: true, get: function () { return loader_js_2.less; } });
Object.defineProperty(exports, "lessEqual", { enumerable: true, get: function () { return loader_js_2.lessEqual; } });
Object.defineProperty(exports, "linspace", { enumerable: true, get: function () { return loader_js_2.linspace; } });
Object.defineProperty(exports, "linalgBackendConfig", { enumerable: true, get: function () { return loader_js_2.linalgBackendConfig; } });
Object.defineProperty(exports, "matmul", { enumerable: true, get: function () { return loader_js_2.matmul; } });
Object.defineProperty(exports, "maxAllScalar", { enumerable: true, get: function () { return loader_js_2.maxAllScalar; } });
Object.defineProperty(exports, "meanAllScalar", { enumerable: true, get: function () { return loader_js_2.meanAllScalar; } });
Object.defineProperty(exports, "minAllScalar", { enumerable: true, get: function () { return loader_js_2.minAllScalar; } });
Object.defineProperty(exports, "multiplyInto", { enumerable: true, get: function () { return loader_js_2.multiplyInto; } });
Object.defineProperty(exports, "multiplyScalar", { enumerable: true, get: function () { return loader_js_2.multiplyScalar; } });
Object.defineProperty(exports, "notEqual", { enumerable: true, get: function () { return loader_js_2.notEqual; } });
Object.defineProperty(exports, "ones", { enumerable: true, get: function () { return loader_js_2.ones; } });
Object.defineProperty(exports, "power", { enumerable: true, get: function () { return loader_js_2.power; } });
Object.defineProperty(exports, "powerScalar", { enumerable: true, get: function () { return loader_js_2.powerScalar; } });
Object.defineProperty(exports, "split", { enumerable: true, get: function () { return loader_js_2.split; } });
Object.defineProperty(exports, "splitEqual", { enumerable: true, get: function () { return loader_js_2.splitEqual; } });
Object.defineProperty(exports, "subtractInto", { enumerable: true, get: function () { return loader_js_2.subtractInto; } });
Object.defineProperty(exports, "subtractScalar", { enumerable: true, get: function () { return loader_js_2.subtractScalar; } });
Object.defineProperty(exports, "sumAllScalar", { enumerable: true, get: function () { return loader_js_2.sumAllScalar; } });
Object.defineProperty(exports, "tril", { enumerable: true, get: function () { return loader_js_2.tril; } });
Object.defineProperty(exports, "triu", { enumerable: true, get: function () { return loader_js_2.triu; } });
Object.defineProperty(exports, "tier", { enumerable: true, get: function () { return loader_js_2.tier; } });
Object.defineProperty(exports, "wasmTierFlavor", { enumerable: true, get: function () { return loader_js_2.wasmTierFlavor; } });
Object.defineProperty(exports, "where_", { enumerable: true, get: function () { return loader_js_2.where_; } });
Object.defineProperty(exports, "zeros", { enumerable: true, get: function () { return loader_js_2.zeros; } });
//# sourceMappingURL=experimental.js.map