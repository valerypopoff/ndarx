"use strict";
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
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.p2Misc = exports.p2Setops = exports.p2Io = exports.p2Random = exports.p2Fft = exports.p2Ufunc = exports.p2Linalg = exports.p2Stats = exports.p2Indexing = exports.p2Array = void 0;
__exportStar(require("./p2-core.js"), exports);
// Domain-oriented namespace exports for navigability.
exports.p2Array = __importStar(require("./p2-array-compat.js"));
exports.p2Indexing = __importStar(require("./p2-indexing.js"));
exports.p2Stats = __importStar(require("./p2-stats.js"));
exports.p2Linalg = __importStar(require("./p2-linalg.js"));
exports.p2Ufunc = __importStar(require("./p2-ufunc.js"));
exports.p2Fft = __importStar(require("./p2-fft.js"));
exports.p2Random = __importStar(require("./p2-random.js"));
exports.p2Io = __importStar(require("./p2-io.js"));
exports.p2Setops = __importStar(require("./p2-setops.js"));
exports.p2Misc = __importStar(require("./p2-misc-compat.js"));
//# sourceMappingURL=p2.js.map