// Centralized dispatch policy for lite-vs-native and JS-vs-Rust decisions.
// Keep all thresholds here so tuning is a single-file concern.

// --- Binary ufunc thresholds ---
export const LITE_BINARY_UFUNC_MAX_ELEMENTS = 131_072;
// Per-op override remains in js/ufunc.ts for multiply (kept at 0 after 2026-02-20
// elementwise benchmark run: 1K multiply stayed below historical JS-lite targets).

// --- Unary ufunc thresholds ---
export const LITE_UNARY_CHEAP_MAX_ELEMENTS = 131_072;
export const LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS = 131_072;

// --- Creation thresholds ---
export const LITE_CREATION_MAX_ELEMENTS = 65_536;

// --- Concatenation thresholds ---
export const LITE_CONCAT_MAX_ELEMENTS = 65_536;
export const LITE_CONCAT_MAX_ARRAYS = 4;

export function shouldCreateLite(totalElements: number, dtype?: string | null): boolean {
  return (dtype == null || dtype === 'float64') && totalElements <= LITE_CREATION_MAX_ELEMENTS;
}
