"use strict";
/**
 * Supported ndarx alpha facade.
 *
 * This entry point is intentionally narrow. NumPy-like long-tail helpers,
 * private analogues, placeholder protocols, and compatibility experiments are
 * available only from `ndarx/experimental`.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.subtract = exports.std = exports.stack = exports.sqrt = exports.prod = exports.power = exports.ones = exports.notEqual = exports.negative = exports.nansum = exports.nanmin = exports.nanmean = exports.nanmax = exports.multiply = exports.min = exports.mean = exports.max = exports.matmul = exports.log = exports.linspace = exports.lessEqual = exports.less = exports.hstack = exports.greaterEqual = exports.greater = exports.full = exports.frombuffer = exports.fromInt32Array = exports.fromFloat32Array = exports.fromFloat64Array = exports.exp = exports.equal = exports.dot = exports.divide = exports.concatenate = exports.broadcastTo = exports.ascontiguousarray = exports.argmin = exports.argmax = exports.arrayFromFlat = exports.array = exports.arange = exports.add = exports.abs = exports.NdArray = exports.show_runtime = exports.showRuntime = exports.NdarxError = exports.supportedDtypes = exports.isSupportedDType = void 0;
exports.zeros = exports.wasmTierFlavor = exports.vstack = exports.variance = exports.tolist = exports.toTypedArray = exports.toBuffer = exports.tier = exports.take = exports.sum = void 0;
var dtypes_js_1 = require("./dtypes.js");
Object.defineProperty(exports, "isSupportedDType", { enumerable: true, get: function () { return dtypes_js_1.isSupportedDType; } });
Object.defineProperty(exports, "supportedDtypes", { enumerable: true, get: function () { return dtypes_js_1.supportedDtypes; } });
var errors_js_1 = require("./errors.js");
Object.defineProperty(exports, "NdarxError", { enumerable: true, get: function () { return errors_js_1.NdarxError; } });
var diagnostics_js_1 = require("./diagnostics.js");
Object.defineProperty(exports, "showRuntime", { enumerable: true, get: function () { return diagnostics_js_1.showRuntime; } });
Object.defineProperty(exports, "show_runtime", { enumerable: true, get: function () { return diagnostics_js_1.show_runtime; } });
var stable_api_js_1 = require("./stable-api.js");
Object.defineProperty(exports, "NdArray", { enumerable: true, get: function () { return stable_api_js_1.NdArray; } });
Object.defineProperty(exports, "abs", { enumerable: true, get: function () { return stable_api_js_1.abs; } });
Object.defineProperty(exports, "add", { enumerable: true, get: function () { return stable_api_js_1.add; } });
Object.defineProperty(exports, "arange", { enumerable: true, get: function () { return stable_api_js_1.arange; } });
Object.defineProperty(exports, "array", { enumerable: true, get: function () { return stable_api_js_1.array; } });
Object.defineProperty(exports, "arrayFromFlat", { enumerable: true, get: function () { return stable_api_js_1.arrayFromFlat; } });
Object.defineProperty(exports, "argmax", { enumerable: true, get: function () { return stable_api_js_1.argmax; } });
Object.defineProperty(exports, "argmin", { enumerable: true, get: function () { return stable_api_js_1.argmin; } });
Object.defineProperty(exports, "ascontiguousarray", { enumerable: true, get: function () { return stable_api_js_1.ascontiguousarray; } });
Object.defineProperty(exports, "broadcastTo", { enumerable: true, get: function () { return stable_api_js_1.broadcastTo; } });
Object.defineProperty(exports, "concatenate", { enumerable: true, get: function () { return stable_api_js_1.concatenate; } });
Object.defineProperty(exports, "divide", { enumerable: true, get: function () { return stable_api_js_1.divide; } });
Object.defineProperty(exports, "dot", { enumerable: true, get: function () { return stable_api_js_1.dot; } });
Object.defineProperty(exports, "equal", { enumerable: true, get: function () { return stable_api_js_1.equal; } });
Object.defineProperty(exports, "exp", { enumerable: true, get: function () { return stable_api_js_1.exp; } });
Object.defineProperty(exports, "fromFloat64Array", { enumerable: true, get: function () { return stable_api_js_1.fromFloat64Array; } });
Object.defineProperty(exports, "fromFloat32Array", { enumerable: true, get: function () { return stable_api_js_1.fromFloat32Array; } });
Object.defineProperty(exports, "fromInt32Array", { enumerable: true, get: function () { return stable_api_js_1.fromInt32Array; } });
Object.defineProperty(exports, "frombuffer", { enumerable: true, get: function () { return stable_api_js_1.frombuffer; } });
Object.defineProperty(exports, "full", { enumerable: true, get: function () { return stable_api_js_1.full; } });
Object.defineProperty(exports, "greater", { enumerable: true, get: function () { return stable_api_js_1.greater; } });
Object.defineProperty(exports, "greaterEqual", { enumerable: true, get: function () { return stable_api_js_1.greaterEqual; } });
Object.defineProperty(exports, "hstack", { enumerable: true, get: function () { return stable_api_js_1.hstack; } });
Object.defineProperty(exports, "less", { enumerable: true, get: function () { return stable_api_js_1.less; } });
Object.defineProperty(exports, "lessEqual", { enumerable: true, get: function () { return stable_api_js_1.lessEqual; } });
Object.defineProperty(exports, "linspace", { enumerable: true, get: function () { return stable_api_js_1.linspace; } });
Object.defineProperty(exports, "log", { enumerable: true, get: function () { return stable_api_js_1.log; } });
Object.defineProperty(exports, "matmul", { enumerable: true, get: function () { return stable_api_js_1.matmul; } });
Object.defineProperty(exports, "max", { enumerable: true, get: function () { return stable_api_js_1.max; } });
Object.defineProperty(exports, "mean", { enumerable: true, get: function () { return stable_api_js_1.mean; } });
Object.defineProperty(exports, "min", { enumerable: true, get: function () { return stable_api_js_1.min; } });
Object.defineProperty(exports, "multiply", { enumerable: true, get: function () { return stable_api_js_1.multiply; } });
Object.defineProperty(exports, "nanmax", { enumerable: true, get: function () { return stable_api_js_1.nanmax; } });
Object.defineProperty(exports, "nanmean", { enumerable: true, get: function () { return stable_api_js_1.nanmean; } });
Object.defineProperty(exports, "nanmin", { enumerable: true, get: function () { return stable_api_js_1.nanmin; } });
Object.defineProperty(exports, "nansum", { enumerable: true, get: function () { return stable_api_js_1.nansum; } });
Object.defineProperty(exports, "negative", { enumerable: true, get: function () { return stable_api_js_1.negative; } });
Object.defineProperty(exports, "notEqual", { enumerable: true, get: function () { return stable_api_js_1.notEqual; } });
Object.defineProperty(exports, "ones", { enumerable: true, get: function () { return stable_api_js_1.ones; } });
Object.defineProperty(exports, "power", { enumerable: true, get: function () { return stable_api_js_1.power; } });
Object.defineProperty(exports, "prod", { enumerable: true, get: function () { return stable_api_js_1.prod; } });
Object.defineProperty(exports, "sqrt", { enumerable: true, get: function () { return stable_api_js_1.sqrt; } });
Object.defineProperty(exports, "stack", { enumerable: true, get: function () { return stable_api_js_1.stack; } });
Object.defineProperty(exports, "std", { enumerable: true, get: function () { return stable_api_js_1.std; } });
Object.defineProperty(exports, "subtract", { enumerable: true, get: function () { return stable_api_js_1.subtract; } });
Object.defineProperty(exports, "sum", { enumerable: true, get: function () { return stable_api_js_1.sum; } });
Object.defineProperty(exports, "take", { enumerable: true, get: function () { return stable_api_js_1.take; } });
Object.defineProperty(exports, "tier", { enumerable: true, get: function () { return stable_api_js_1.tier; } });
Object.defineProperty(exports, "toBuffer", { enumerable: true, get: function () { return stable_api_js_1.toBuffer; } });
Object.defineProperty(exports, "toTypedArray", { enumerable: true, get: function () { return stable_api_js_1.toTypedArray; } });
Object.defineProperty(exports, "tolist", { enumerable: true, get: function () { return stable_api_js_1.tolist; } });
Object.defineProperty(exports, "variance", { enumerable: true, get: function () { return stable_api_js_1.variance; } });
Object.defineProperty(exports, "vstack", { enumerable: true, get: function () { return stable_api_js_1.vstack; } });
Object.defineProperty(exports, "wasmTierFlavor", { enumerable: true, get: function () { return stable_api_js_1.wasmTierFlavor; } });
Object.defineProperty(exports, "zeros", { enumerable: true, get: function () { return stable_api_js_1.zeros; } });
//# sourceMappingURL=index.js.map