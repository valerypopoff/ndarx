# ndarx Refactor Plan

Comprehensive refactoring plan targeting maintainability, code quality, reliability, and code reduction — with zero regressions in functionality or performance.

**Baseline snapshot (2026-02-20):** 453/467 implemented, 140W/47L cross-library head-to-head, 1563 test definitions, full gold+crossval green.

---

## Guiding Principles

1. **No regressions.** Every phase gates on `npm run test:ci` + `npm run test:gold` + `npm run test:crossval` green, and compatibility-matrix re-generation showing no W→L flips.
2. **Measure before and after.** Run `npm run bench` on affected sections before each phase; confirm no statistically significant slowdowns (>5% on any metric).
3. **One concern per commit.** Each sub-step is a single, reviewable commit. Revert is trivial.
4. **Delete, don't deprecate.** When code is consolidated, remove the old copies entirely — no compatibility shims.

---

## Phase 1: Centralize Duplicate Rust Helpers (~-250 LOC)

### Problem
Four identical `vec_*_into_bytes` functions are duplicated across `ndarray.rs`, `ufunc.rs`, and `pool.rs`. Three copies of `decode_element`/`encode_element` exist in `ufunc.rs`, `blas.rs`, and `reduce.rs` with identical logic but module-specific error helpers. `try_as_f64` is duplicated in `reduce.rs` and `blas.rs`. This means dtype additions or bug fixes require editing 4-6 locations.

### Inventory of duplicates

| Function | Location 1 | Location 2 | Location 3 | Identical? |
|---|---|---|---|---|
| `vec_f64_into_bytes` | pool.rs:383 (pub) | — | — | Only one copy (already shared) |
| `vec_f32_into_bytes` | ndarray.rs:39 | ufunc.rs:187 | — | Yes, byte-identical |
| `vec_i32_into_bytes` | ndarray.rs:49 | ufunc.rs:198 | — | Yes, byte-identical |
| `vec_i64_into_bytes` | ufunc.rs:176 | — | — | Only one copy (private) |
| `decode_element` | ufunc.rs:1637 | blas.rs:213 | reduce.rs:1462 | Same semantics, different error helper names |
| `encode_element` | ufunc.rs:1703 | blas.rs:277 | reduce.rs:1531 | Yes, functionally identical (all use wrapping) |
| `try_as_f64` | reduce.rs:20 | blas.rs:191 | — | Yes, byte-identical |

**NOT duplicated (stays in place):**
- `encode_f64_as_dtype` (ndarray.rs:11) — uses **truncating casts** (`val as i32`), different from `encode_element`'s wrapping semantics
- `try_byte_region` (ndarray.rs:59) — only one copy
- `ndarray.rs:decode_element_as_f64` — instance method with `Result<f64>` return, different API

### Step-by-step

**Step 1a: Create `crates/core/src/codec.rs` (~100 LOC)**

1. Create file `crates/core/src/codec.rs`
2. Move/write these functions into it:
   - `pub fn decode_element(bytes: &[u8], dtype: DType) -> f64` — unify the three copies; replace module-specific error helpers (`ufunc_expect_prefix`, `blas_expect_prefix`, `expect_prefix`/`expect_byte`) with a single generic `codec_expect` helper that takes an `&str` prefix for error messages
   - `pub fn encode_element(val: f64, dtype: DType, out: &mut Vec<u8>)` — copy from any of the three (they're functionally identical)
   - `pub fn try_as_f64(buf: &[u8], offset: usize, count: usize) -> Option<&[f64]>` — copy from reduce.rs:20 or blas.rs:191
3. Add `pub mod codec;` to `crates/core/src/lib.rs` (after the `concat` entry, line ~7)

**Step 1b: Update `ufunc.rs` imports**

1. Delete `decode_element` function (lines ~1627-1700) and its `ufunc_expect_prefix` helper
2. Delete `encode_element` function (lines ~1703-1750)
3. Add `use crate::codec::{decode_element, encode_element};` to the top of `ufunc.rs`
4. Verify all call sites compile: `decode_element(...)` and `encode_element(...)` calls stay unchanged

**Step 1c: Update `blas.rs` imports**

1. Delete `decode_element` function (lines ~205-275) and its `blas_expect_prefix` helper
2. Delete `encode_element` function (lines ~277-325)
3. Delete `try_as_f64` function (line ~191)
4. Add `use crate::codec::{decode_element, encode_element, try_as_f64};` to the top of `blas.rs`

**Step 1d: Update `reduce.rs` imports**

1. Delete `decode_element` function (lines ~1455-1530) and its `expect_prefix`/`expect_byte` helpers
2. Delete `encode_element` function (lines ~1531-1575)
3. Delete `try_as_f64` function (line ~20)
4. Add `use crate::codec::{decode_element, encode_element, try_as_f64};` to the top of `reduce.rs`

**Step 1e: Consolidate `vec_*_into_bytes` into `pool.rs`**

1. In `pool.rs`, add these functions (move from ndarray.rs/ufunc.rs):
   - `pub fn vec_f32_into_bytes(v: Vec<f32>) -> Vec<u8>` — copy from ndarray.rs:39 (identical to ufunc.rs:187)
   - `pub fn vec_i32_into_bytes(v: Vec<i32>) -> Vec<u8>` — copy from ndarray.rs:49 (identical to ufunc.rs:198)
   - `pub fn vec_i64_into_bytes(v: Vec<i64>) -> Vec<u8>` — move from ufunc.rs:176
2. In `ndarray.rs`: delete `vec_f32_into_bytes` (line 39) and `vec_i32_into_bytes` (line 49); add `use crate::pool::{vec_f32_into_bytes, vec_i32_into_bytes};`
3. In `ufunc.rs`: delete `vec_f32_into_bytes` (line 187), `vec_i32_into_bytes` (line 198), `vec_i64_into_bytes` (line 176); add `use crate::pool::{vec_f32_into_bytes, vec_i32_into_bytes, vec_i64_into_bytes};`

**Estimated impact:** ~-250 lines of genuinely duplicated Rust code. Zero behavioral change.

### Validation
- `cargo test -p ndarx-core`
- `cargo clippy --workspace -- -D warnings`
- `npm run test:ci`

---

## Phase 2: Centralize Parallel Thresholds (~-20 LOC, +maintainability)

### Problem
Nine threshold constants are scattered across four files with no shared documentation. Tuning parallelism requires editing multiple files and understanding the implicit relationships between thresholds.

### Inventory of all constants

| Constant (actual name in code) | File | Line | Value | Purpose |
|---|---|---|---|---|
| `PARALLEL_UFUNC_MIN_ELEMS_CHEAP` | ufunc.rs | 25 | 32_768 | Threshold for cheap ufuncs (add/sub/mul/div) |
| `PARALLEL_UFUNC_MIN_ELEMS_HEAVY` | ufunc.rs | 27 | 500_000 | Threshold for heavy ufuncs (sin/cos/sqrt) |
| `PARALLEL_UFUNC_CHUNK_ELEMS` | ufunc.rs | 29 | 65_536 | Rayon chunk size for ufunc parallelism |
| `PARALLEL_REDUCE_ALL_MIN_ELEMS` | reduce.rs | 833 | 100_000 | Threshold for sum/mean/prod/nansum reductions |
| `PARALLEL_REDUCE_CHUNK_ELEMS` | reduce.rs | 835 | 65_536 | Rayon chunk size for reduction parallelism |
| `PARALLEL_REDUCE_ALL_ARGMINMAX_MIN_ELEMS` | reduce.rs | 837 | 500_000 | Threshold for argmin/argmax reductions |
| `PARALLEL_REDUCE_ALL_MINMAX_MIN_ELEMS` | reduce.rs | 839 | 200_000 | Threshold for min/max reductions |
| `PARALLEL_DGEMM_MIN_FLOPS` | blas.rs | 30 | 256_000 | FLOP threshold for parallel GEMM |
| `PARALLEL_LINALG_CONVERT_MIN_ELEMS` | linalg.rs | 13 | 64 * 1024 | Threshold for parallel matrix conversion |

### Step-by-step

**Step 2a: Create `crates/core/src/tuning.rs` (~35 LOC)**

1. Create file `crates/core/src/tuning.rs`
2. Write all 9 constants with their **actual names** from the code:
   ```rust
   //! Parallel dispatch thresholds.
   //!
   //! All values tuned for ~0.5-2µs FFI + rayon spawn overhead on x64.
   //! Centralised here so tuning is a single-file concern.

   // --- Ufunc thresholds ---
   pub const PARALLEL_UFUNC_MIN_ELEMS_CHEAP: usize = 32_768;
   pub const PARALLEL_UFUNC_MIN_ELEMS_HEAVY: usize = 500_000;
   pub const PARALLEL_UFUNC_CHUNK_ELEMS: usize = 65_536;

   // --- Reduction thresholds ---
   pub const PARALLEL_REDUCE_ALL_MIN_ELEMS: usize = 100_000;
   pub const PARALLEL_REDUCE_CHUNK_ELEMS: usize = 65_536;
   pub const PARALLEL_REDUCE_ALL_ARGMINMAX_MIN_ELEMS: usize = 500_000;
   pub const PARALLEL_REDUCE_ALL_MINMAX_MIN_ELEMS: usize = 200_000;

   // --- BLAS thresholds ---
   pub const PARALLEL_DGEMM_MIN_FLOPS: usize = 256_000;

   // --- Linalg thresholds ---
   pub const PARALLEL_LINALG_CONVERT_MIN_ELEMS: usize = 64 * 1024;
   ```
3. Add `pub mod tuning;` to `crates/core/src/lib.rs` (after `ufunc` entry, line ~20)

**Step 2b: Update `ufunc.rs`**

1. Delete lines 24-29 (the 3 constant definitions)
2. Add: `use crate::tuning::{PARALLEL_UFUNC_MIN_ELEMS_CHEAP, PARALLEL_UFUNC_MIN_ELEMS_HEAVY, PARALLEL_UFUNC_CHUNK_ELEMS};`
3. All usage sites reference the same names — zero code changes needed

**Step 2c: Update `reduce.rs`**

1. Delete lines 833-839 (the 4 constant definitions)
2. Add: `use crate::tuning::{PARALLEL_REDUCE_ALL_MIN_ELEMS, PARALLEL_REDUCE_CHUNK_ELEMS, PARALLEL_REDUCE_ALL_ARGMINMAX_MIN_ELEMS, PARALLEL_REDUCE_ALL_MINMAX_MIN_ELEMS};`

**Step 2d: Update `blas.rs`**

1. Delete line 30 (the constant definition)
2. Add: `use crate::tuning::PARALLEL_DGEMM_MIN_FLOPS;`

**Step 2e: Update `linalg.rs`**

1. Delete lines 12-13 (the constant definition with its `#[cfg]`)
2. Add: `#[cfg(feature = "parallel")] use crate::tuning::PARALLEL_LINALG_CONVERT_MIN_ELEMS;`

**Note:** All constants in the source files are gated with `#[cfg(feature = "parallel")]`. In `tuning.rs`, either gate the entire module with `#![cfg(feature = "parallel")]` or gate each constant individually. The module-level gate is cleaner.

### Validation
- `cargo test -p ndarx-core` — thresholds are unchanged, behavior is identical.
- `cargo clippy --workspace -- -D warnings`

---
## Phase 3: Consolidate TypeScript Fast-Path Helpers (~-40 LOC) **DONE**

### Implementation
The fast-path helpers in `js/api.ts` were consolidated into a single parameterized path:
- `getF64View(a, mode)` now routes to mode-specific checks (`'read-1d'`, `'flat'`, `'write'`) and removes duplicated guard logic.
- Existing behavior for `NdArrayLite` and native `NdArray` inputs is preserved.
- `js/ufunc.ts` keeps its own `getContiguousF64View` helper because its call-site constraints differ (binary ufunc hot path).

### Validation
- `npm run test:ci`
- `npm run bench` on affected API paths

---

## Phase 4: Extract Reduction Dispatch Pattern (~-40 LOC, +consistency) **SKIPPED**

### Analysis
`crates/core/src/reduce.rs` already has explicit fast-path dispatch boundaries (`reduce_all_contiguous`, `reduce_axis_contiguous`, `reduce_axis0_2d_f64`, `reduce_axis2d_strided_f64`).

Generalizing this via higher-order dispatch introduced more cost than value:
1. Heavier monomorphization / compile-time complexity.
2. Reduced readability for fast-path invariants (SIMD/unrolling/NaN semantics).
3. Awkward closure signatures around slice/stride handling.

Result: keep explicit dispatch in `reduce.rs`.

---

## Phase 5: Factor Binary Ufunc Boilerplate (~-80 LOC in ufunc.ts) **DONE**

### Implementation
`add`, `subtract`, `multiply`, and `divide` now use a shared `makeBinaryUfunc` factory in `js/ufunc.ts`.
The factory centralizes:
- `opts.out` behavior
- pooled output reuse
- JS lite fast path
- native fallback / `*Into` dispatch

Native functions are still passed as typed references, preserving static safety.

### Validation
- `npm run test:ci`
- `npm run bench -- --filter ufunc`

---

## Phase 6: Deduplicate Cumsum/Cumprod (~-30 LOC in api.ts) **DONE**

### Implementation
`cumsum` and `cumprod` now share a private `cumulativeOp` helper in `js/api.ts`, with operation-specific parameters for:
- initial accumulator
- accumulation function
- pool cache
- native method selection

### Validation
- `npm run test:ci`
- `npm run bench` on cumulative operations

---

## Phase 7: Extract `astype` Converters in Rust (~-40 LOC, +clarity) **DONE**

### Implementation
`crates/core/src/ndarray.rs` now keeps `astype` dispatch concise and moves per-conversion logic into dedicated helpers (e.g. `convert_i32_to_f64`, `convert_f32_to_f64`, `convert_f64_to_i32`, etc.).

This reduced inline match complexity while preserving conversion semantics and existing fast paths.

### Validation
- `cargo test -p ndarx-core`
- `cargo clippy --workspace -- -D warnings`

---

## Phase 8: Clean Up `cfg` Duplication in Linalg (~-40 LOC) **DONE**

### Implementation
`solve` and `det` in `crates/core/src/linalg.rs` were unified into single public entry points, with backend-specific helper seams selected via `#[cfg]`.

The duplicated faer/nalgebra outer validation and output-shaping logic was removed.

### Validation
- `cargo test -p ndarx-core`
- `npm run bench -- --filter linalg`

---

## Phase 9: Split `p2.ts` into Domain Modules (~same LOC, +navigability) **DONE**

### Implementation
`js/p2.ts` is now a thin barrel over `js/p2-core.ts`, with domain-focused exports in `js/p2-*.ts` modules (`p2-array`, `p2-indexing`, `p2-stats`, `p2-linalg`, `p2-ufunc`, `p2-fft`, `p2-random`, `p2-io`, `p2-setops`, `p2-misc`).

### Validation
- `npm run test:ci`

---

## Phase 10: Strengthen NdArrayLite Internals (~same LOC, +reliability) **DONE**

### Implementation
`js/ndarray-lite.ts` now centralizes repeated hot-path logic into private helpers:
- `normalizeTakeIndex` for axis-index normalization
- `reduceOutShape` for `keepdims` output-shape construction
- `shouldReplaceBest` for min/max + argmin/argmax comparisons

These changes reduced duplicated edge-case logic while preserving behavior.

---

## Non-Regression Guardrails

Every phase must pass this checklist before merging:

| Check | Command | Criterion |
|---|---|---|
| Rust unit tests | `cargo test -p ndarx-core` | All pass |
| Rust lint | `cargo clippy --workspace -- -D warnings` | Zero warnings |
| Rust format | `cargo fmt --all -- --check` | Clean |
| JS spec tests | `npm run test:ci` | All pass (2619+) |
| Gold fixtures | `npm run test:gold` | All pass |
| Cross-validation | `npm run test:crossval` | All pass |
| Benchmark guard | `npm run bench` (affected sections) | No metric drops >5% |
| Compat matrix | `node scripts/generate-compat-matrix.mjs --fst` | W/L counts stable or improved |

---

## Execution Order and Dependencies

```
Phase 1  (Rust helpers)       ─── independent
Phase 2  (thresholds)         ─── independent
Phase 3  (TS fast-paths)      ─── independent
Phase 4  (reduction dispatch) ─── after Phase 3 (uses `ensureNativeApi`/`getF64View` in `api.ts`)
Phase 5  (binary ufunc)       ─── independent (ufunc.ts helper stays in place)
Phase 6  (cumsum/cumprod)     ─── after Phase 3 (uses `getF64View` in `api.ts`)
Phase 7  (astype converters)  ─── independent (ndarray.rs only)
Phase 8  (linalg cfg)         ─── independent (linalg.rs only)
Phase 9  (p2.ts split)        ─── independent (file reorganization only)
Phase 10 (NdArrayLite)        ─── independent
```

Phases 1, 2, 3, 5, 7, 8, 9, and 10 have no dependencies and can be executed in parallel.

---

## Expected Outcomes

| Metric | Before | After |
|---|---|---|
| Duplicate `vec_*_into_bytes` functions | 4 copies across 3 files | All in pool.rs |
| Duplicate `decode/encode_element` | 3 copies across 3 files | 1 in codec.rs |
| Parallel threshold constants | 9 across 4 files | 9 in tuning.rs |
| TS fast-path helpers in api.ts | 3 similar + 2 ensure fns | 1 parameterized + 2 ensure fns in `api.ts` |
| Reduction boilerplate in api.ts | ~75 LOC (11 fns × ~5 lines) | ~30 LOC (11 × ~1 line + 15 dispatcher) |
| Binary ufunc boilerplate in ufunc.ts | ~112 LOC (4 × 28 lines) | ~30 LOC (factory + 4 × 1 line) |
| Cumsum/cumprod duplication | ~70 LOC (2 × 35 lines) | ~40 LOC (shared fn + 2 × 3 lines) |
| astype() match body | ~70 LOC inline | ~8 LOC match + 6 standalone converters |
| p2.ts file size | 7,723 LOC | ~15 LOC barrel + 9 domain files + 1 helpers file |
| Linalg cfg-duplicated functions | 4 definitions (2 solve + 2 det) | 2 (1 each) + trait impls |
| Net lines removed | — | ~400-500 |
| Test count | 1563 definitions | 1563 definitions (unchanged) |
| Cross-library W/L | 140W/47L | 140W/47L (unchanged) |
| Functionality | 453/467 implemented | 453/467 implemented (unchanged) |
