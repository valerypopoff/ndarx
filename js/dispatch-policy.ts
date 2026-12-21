// Centralized dispatch policy for internal JS-vs-Rust decisions.
//
// NdArrayLite is intentionally quarantined from the public API. It exposed a
// size-dependent concrete class, mutable metadata/storage, and semantics that
// differed from the active native/Wasm backend. Keep the implementation for
// isolated internal experiments, but do not let a public threshold return it.

export const PUBLIC_LITE_RESULTS_ENABLED = false as const;

// --- Binary ufunc thresholds ---
export const LITE_BINARY_UFUNC_MAX_ELEMENTS = -1;
// Per-op override remains in js/ufunc.ts for multiply (kept at 0 after 2026-02-20
// elementwise benchmark run: 1K multiply stayed below historical JS-lite targets).

// --- Unary ufunc thresholds ---
export const LITE_UNARY_CHEAP_MAX_ELEMENTS = -1;
export const LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS = -1;

// --- Creation thresholds ---
export const LITE_CREATION_MAX_ELEMENTS = -1;

// --- Concatenation thresholds ---
export const LITE_CONCAT_MAX_ELEMENTS = -1;
export const LITE_CONCAT_MAX_ARRAYS = 0;

export function shouldCreateLite(totalElements: number, dtype?: string | null): boolean {
  return PUBLIC_LITE_RESULTS_ENABLED
    && (dtype == null || dtype === 'float64')
    && totalElements >= 0
    && totalElements <= LITE_CREATION_MAX_ELEMENTS;
}
