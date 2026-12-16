"use strict";
// Centralized dispatch policy for internal JS-vs-Rust decisions.
//
// NdArrayLite is intentionally quarantined from the public API. It exposed a
// size-dependent concrete class, mutable metadata/storage, and semantics that
// differed from the active native/Wasm backend. Keep the implementation for
// isolated internal experiments, but do not let a public threshold return it.
Object.defineProperty(exports, "__esModule", { value: true });
exports.LITE_CONCAT_MAX_ARRAYS = exports.LITE_CONCAT_MAX_ELEMENTS = exports.LITE_CREATION_MAX_ELEMENTS = exports.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS = exports.LITE_UNARY_CHEAP_MAX_ELEMENTS = exports.LITE_BINARY_UFUNC_MAX_ELEMENTS = exports.PUBLIC_LITE_RESULTS_ENABLED = void 0;
exports.shouldCreateLite = shouldCreateLite;
exports.PUBLIC_LITE_RESULTS_ENABLED = false;
// --- Binary ufunc thresholds ---
exports.LITE_BINARY_UFUNC_MAX_ELEMENTS = -1;
// Per-op override remains in js/ufunc.ts for multiply (kept at 0 after 2026-02-20
// elementwise benchmark run: 1K multiply stayed below historical JS-lite targets).
// --- Unary ufunc thresholds ---
exports.LITE_UNARY_CHEAP_MAX_ELEMENTS = -1;
exports.LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS = -1;
// --- Creation thresholds ---
exports.LITE_CREATION_MAX_ELEMENTS = -1;
// --- Concatenation thresholds ---
exports.LITE_CONCAT_MAX_ELEMENTS = -1;
exports.LITE_CONCAT_MAX_ARRAYS = 0;
function shouldCreateLite(totalElements, dtype) {
    return exports.PUBLIC_LITE_RESULTS_ENABLED
        && (dtype == null || dtype === 'float64')
        && totalElements >= 0
        && totalElements <= exports.LITE_CREATION_MAX_ELEMENTS;
}
//# sourceMappingURL=dispatch-policy.js.map