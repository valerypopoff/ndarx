"use strict";
/**
 * Compatibility namespace for the experimental `p2Array` export.
 *
 * The construction/grid slice lives in `p2-array.ts`; deferred array helpers
 * remain implemented by `p2-core.ts` until their own domain extraction. Keep
 * this adapter thin so the real domain module never depends on the barrel.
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
exports.mask_indices = exports.fill_diagonal = exports.putmask = exports.put = exports.place = exports.choose = exports.pad = exports.trim_zeros = exports.resize = exports.insert = exports.delete_ = exports.append = exports.repeat = exports.tile = exports.tri = exports.diagflat = void 0;
__exportStar(require("./p2-array.js"), exports);
var p2_core_js_1 = require("./p2-core.js");
Object.defineProperty(exports, "diagflat", { enumerable: true, get: function () { return p2_core_js_1.diagflat; } });
Object.defineProperty(exports, "tri", { enumerable: true, get: function () { return p2_core_js_1.tri; } });
Object.defineProperty(exports, "tile", { enumerable: true, get: function () { return p2_core_js_1.tile; } });
Object.defineProperty(exports, "repeat", { enumerable: true, get: function () { return p2_core_js_1.repeat; } });
Object.defineProperty(exports, "append", { enumerable: true, get: function () { return p2_core_js_1.append; } });
Object.defineProperty(exports, "delete_", { enumerable: true, get: function () { return p2_core_js_1.delete_; } });
Object.defineProperty(exports, "insert", { enumerable: true, get: function () { return p2_core_js_1.insert; } });
Object.defineProperty(exports, "resize", { enumerable: true, get: function () { return p2_core_js_1.resize; } });
Object.defineProperty(exports, "trim_zeros", { enumerable: true, get: function () { return p2_core_js_1.trim_zeros; } });
Object.defineProperty(exports, "pad", { enumerable: true, get: function () { return p2_core_js_1.pad; } });
Object.defineProperty(exports, "choose", { enumerable: true, get: function () { return p2_core_js_1.choose; } });
Object.defineProperty(exports, "place", { enumerable: true, get: function () { return p2_core_js_1.place; } });
Object.defineProperty(exports, "put", { enumerable: true, get: function () { return p2_core_js_1.put; } });
Object.defineProperty(exports, "putmask", { enumerable: true, get: function () { return p2_core_js_1.putmask; } });
Object.defineProperty(exports, "fill_diagonal", { enumerable: true, get: function () { return p2_core_js_1.fill_diagonal; } });
Object.defineProperty(exports, "mask_indices", { enumerable: true, get: function () { return p2_core_js_1.mask_indices; } });
//# sourceMappingURL=p2-array-compat.js.map