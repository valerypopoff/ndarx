"use strict";
/**
 * Compatibility namespace for miscellaneous helpers.
 *
 * The characterized iteration/broadcast/runtime slice lives in `p2-misc.ts`.
 * This adapter combines focused owners with the remaining `p2-core.ts` long
 * tail until each helper has its own characterized domain and tests.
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
exports.bartlett = exports.polynomial = exports.is_busday = exports.busday_count = exports.busday_offset = exports.datetime_as_string = exports.char = exports.delete = exports.frompyfunc = exports.meshgrid = exports.real_if_close = exports.angle = exports.unwrap = exports.array_api = exports.from_dlpack = exports.to_dlpack = exports.exceptions = exports.DTypePromotionError = exports.AxisError = exports.NumpyError = exports.uintp = exports.intp = exports.can_cast = exports.result_type = exports.promote_types = exports.iinfo = exports.finfo = exports.lookfor = exports.source = exports.info = exports.apply_over_axes = exports.piecewise = exports.interp = exports.correlate = exports.convolve = exports.select = exports.vectorize = exports.applyAlongAxis = exports.nanToNum = exports.unstack = exports.dsplit = exports.hsplit = exports.vsplit = exports.rowStack = exports.columnStack = exports.dstack = exports.block = exports.lexsort = exports.argpartition = exports.partition = void 0;
exports.testing = exports.unpackbits = exports.packbits = exports.errstate = exports.geterr = exports.seterr = exports.emath = exports.kaiser = exports.blackman = exports.hamming = exports.hanning = void 0;
__exportStar(require("./p2-misc.js"), exports);
var p2_stats_js_1 = require("./p2-stats.js");
Object.defineProperty(exports, "partition", { enumerable: true, get: function () { return p2_stats_js_1.partition; } });
Object.defineProperty(exports, "argpartition", { enumerable: true, get: function () { return p2_stats_js_1.argpartition; } });
Object.defineProperty(exports, "lexsort", { enumerable: true, get: function () { return p2_stats_js_1.lexsort; } });
var p2_stack_js_1 = require("./p2-stack.js");
Object.defineProperty(exports, "block", { enumerable: true, get: function () { return p2_stack_js_1.block; } });
Object.defineProperty(exports, "dstack", { enumerable: true, get: function () { return p2_stack_js_1.dstack; } });
Object.defineProperty(exports, "columnStack", { enumerable: true, get: function () { return p2_stack_js_1.columnStack; } });
Object.defineProperty(exports, "rowStack", { enumerable: true, get: function () { return p2_stack_js_1.rowStack; } });
Object.defineProperty(exports, "vsplit", { enumerable: true, get: function () { return p2_stack_js_1.vsplit; } });
Object.defineProperty(exports, "hsplit", { enumerable: true, get: function () { return p2_stack_js_1.hsplit; } });
Object.defineProperty(exports, "dsplit", { enumerable: true, get: function () { return p2_stack_js_1.dsplit; } });
Object.defineProperty(exports, "unstack", { enumerable: true, get: function () { return p2_stack_js_1.unstack; } });
var p2_core_js_1 = require("./p2-core.js");
Object.defineProperty(exports, "nanToNum", { enumerable: true, get: function () { return p2_core_js_1.nanToNum; } });
Object.defineProperty(exports, "applyAlongAxis", { enumerable: true, get: function () { return p2_core_js_1.applyAlongAxis; } });
Object.defineProperty(exports, "vectorize", { enumerable: true, get: function () { return p2_core_js_1.vectorize; } });
Object.defineProperty(exports, "select", { enumerable: true, get: function () { return p2_core_js_1.select; } });
Object.defineProperty(exports, "convolve", { enumerable: true, get: function () { return p2_core_js_1.convolve; } });
Object.defineProperty(exports, "correlate", { enumerable: true, get: function () { return p2_core_js_1.correlate; } });
Object.defineProperty(exports, "interp", { enumerable: true, get: function () { return p2_core_js_1.interp; } });
Object.defineProperty(exports, "piecewise", { enumerable: true, get: function () { return p2_core_js_1.piecewise; } });
Object.defineProperty(exports, "apply_over_axes", { enumerable: true, get: function () { return p2_core_js_1.apply_over_axes; } });
Object.defineProperty(exports, "info", { enumerable: true, get: function () { return p2_core_js_1.info; } });
Object.defineProperty(exports, "source", { enumerable: true, get: function () { return p2_core_js_1.source; } });
Object.defineProperty(exports, "lookfor", { enumerable: true, get: function () { return p2_core_js_1.lookfor; } });
Object.defineProperty(exports, "finfo", { enumerable: true, get: function () { return p2_core_js_1.finfo; } });
Object.defineProperty(exports, "iinfo", { enumerable: true, get: function () { return p2_core_js_1.iinfo; } });
Object.defineProperty(exports, "promote_types", { enumerable: true, get: function () { return p2_core_js_1.promote_types; } });
Object.defineProperty(exports, "result_type", { enumerable: true, get: function () { return p2_core_js_1.result_type; } });
Object.defineProperty(exports, "can_cast", { enumerable: true, get: function () { return p2_core_js_1.can_cast; } });
Object.defineProperty(exports, "intp", { enumerable: true, get: function () { return p2_core_js_1.intp; } });
Object.defineProperty(exports, "uintp", { enumerable: true, get: function () { return p2_core_js_1.uintp; } });
Object.defineProperty(exports, "NumpyError", { enumerable: true, get: function () { return p2_core_js_1.NumpyError; } });
Object.defineProperty(exports, "AxisError", { enumerable: true, get: function () { return p2_core_js_1.AxisError; } });
Object.defineProperty(exports, "DTypePromotionError", { enumerable: true, get: function () { return p2_core_js_1.DTypePromotionError; } });
Object.defineProperty(exports, "exceptions", { enumerable: true, get: function () { return p2_core_js_1.exceptions; } });
Object.defineProperty(exports, "to_dlpack", { enumerable: true, get: function () { return p2_core_js_1.to_dlpack; } });
Object.defineProperty(exports, "from_dlpack", { enumerable: true, get: function () { return p2_core_js_1.from_dlpack; } });
Object.defineProperty(exports, "array_api", { enumerable: true, get: function () { return p2_core_js_1.array_api; } });
Object.defineProperty(exports, "unwrap", { enumerable: true, get: function () { return p2_core_js_1.unwrap; } });
Object.defineProperty(exports, "angle", { enumerable: true, get: function () { return p2_core_js_1.angle; } });
Object.defineProperty(exports, "real_if_close", { enumerable: true, get: function () { return p2_core_js_1.real_if_close; } });
Object.defineProperty(exports, "meshgrid", { enumerable: true, get: function () { return p2_core_js_1.meshgrid; } });
Object.defineProperty(exports, "frompyfunc", { enumerable: true, get: function () { return p2_core_js_1.frompyfunc; } });
Object.defineProperty(exports, "delete", { enumerable: true, get: function () { return p2_core_js_1.delete_; } });
Object.defineProperty(exports, "char", { enumerable: true, get: function () { return p2_core_js_1.char; } });
Object.defineProperty(exports, "datetime_as_string", { enumerable: true, get: function () { return p2_core_js_1.datetime_as_string; } });
Object.defineProperty(exports, "busday_offset", { enumerable: true, get: function () { return p2_core_js_1.busday_offset; } });
Object.defineProperty(exports, "busday_count", { enumerable: true, get: function () { return p2_core_js_1.busday_count; } });
Object.defineProperty(exports, "is_busday", { enumerable: true, get: function () { return p2_core_js_1.is_busday; } });
Object.defineProperty(exports, "polynomial", { enumerable: true, get: function () { return p2_core_js_1.polynomial; } });
Object.defineProperty(exports, "bartlett", { enumerable: true, get: function () { return p2_core_js_1.bartlett; } });
Object.defineProperty(exports, "hanning", { enumerable: true, get: function () { return p2_core_js_1.hanning; } });
Object.defineProperty(exports, "hamming", { enumerable: true, get: function () { return p2_core_js_1.hamming; } });
Object.defineProperty(exports, "blackman", { enumerable: true, get: function () { return p2_core_js_1.blackman; } });
Object.defineProperty(exports, "kaiser", { enumerable: true, get: function () { return p2_core_js_1.kaiser; } });
Object.defineProperty(exports, "emath", { enumerable: true, get: function () { return p2_core_js_1.emath; } });
Object.defineProperty(exports, "seterr", { enumerable: true, get: function () { return p2_core_js_1.seterr; } });
Object.defineProperty(exports, "geterr", { enumerable: true, get: function () { return p2_core_js_1.geterr; } });
Object.defineProperty(exports, "errstate", { enumerable: true, get: function () { return p2_core_js_1.errstate; } });
Object.defineProperty(exports, "packbits", { enumerable: true, get: function () { return p2_core_js_1.packbits; } });
Object.defineProperty(exports, "unpackbits", { enumerable: true, get: function () { return p2_core_js_1.unpackbits; } });
Object.defineProperty(exports, "testing", { enumerable: true, get: function () { return p2_core_js_1.testing; } });
//# sourceMappingURL=p2-misc-compat.js.map