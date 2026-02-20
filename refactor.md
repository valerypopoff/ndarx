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

## Phase 3: Consolidate TypeScript Fast-Path Helpers (~-40 LOC)

### Problem
Three sibling helpers in `api.ts` (`getContiguousF64View` at line 84, `getContiguousF64Flat` at line 102, `getWritableF64View` at line 116) share most of their code. A separate `getContiguousF64View` exists in `ufunc.ts:65` with different semantics.

### Detailed analysis of the three api.ts helpers

| Function | Lines | Input type | NdArrayLite? | ndim check | Returns |
|---|---|---|---|---|---|
| `getContiguousF64View` | 84-100 | `NdArrayLike` | Yes, returns `lite.data.subarray(...)` | Requires `ndim === 1` | Read-only typed view |
| `getContiguousF64Flat` | 102-114 | `NdArrayLike` | Yes, returns `lite.data` | No ndim restriction | Read-only flat view |
---

## Phase 4: Extract Reduction Dispatch Pattern (~-40 LOC, +consistency) **SKIPPED**

### Analysis
Upon reviewing `crates/core/src/reduce.rs`, the current structure already separates the generic scalar reductions (`reduce_all`, `reduce_axis`) from the fast paths (`reduce_all_contiguous`, `reduce_axis_contiguous`, `reduce_axis0_2d_f64`, `reduce_axis2d_strided_f64`).

Attempting to factor these out into a generalized higher-order `dispatch_reduction` function would:
1. Increase compilation times due to heavy monomorphization of closures.
2. Obscure the specific fast-path invariants (e.g., AVX2 loop unrolling, handling of `NaN` propagation).
3. Require complex signature types for `slice` passing and stride tracking that currently take advantage of direct local context.

The codebase is better served leaving the reduction dispatch explicit in `reduce.rs`. We'll skip Phase 4.

}
```

The `(a as any)[axisMethod](...)` pattern preserves `this` binding because the method is called directly on `a`.

**Step 4b: Replace reduction functions in `api.ts`**

Each function becomes a 1-line body + overload signatures:

```typescript
// Pattern A examples:
export function sum(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceA(a, opts, 'sumAxis', lite => lite.sumAll(), nativeSumAllScalar);
}

export function mean(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceA(a, opts, 'meanAxis', lite => lite.meanAll(), nativeMeanAllScalar);
}

// Pattern B examples:
export function prod(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceB(a, opts, 'prodAxis', 'prodAll');
}

export function argmin(a: NdArrayLike, opts?: ReduceOpts): number | NdArrayLike {
  return reduceB(a, opts, 'argminAxis', 'argminAll');
}
// ... etc for all 11 functions
```

**Estimated savings:** ~-60 LOC (11 functions × ~5 LOC body each → 11 × ~1 LOC + ~15 LOC dispatchers).

### Validation
- `npm run test:ci`
- `npm run bench` on reduction sections — no regression

---

## Phase 5: Factor Binary Ufunc Boilerplate (~-80 LOC in ufunc.ts)

### Problem
`add()`, `subtract()`, `multiply()`, `divide()` in `ufunc.ts` are structurally identical. Each is ~26-28 lines. The only differences are:
1. The JS operator in the inner loop (`+`, `-`, `*`, `/`) at lines 219, 248, 276, 304
2. The native function references (`nativeAdd`/`nativeAddInto` etc.)
3. The pooled output key string (`'add'`, `'subtract'`, etc.)

### Exact locations

| Function | Lines | Operator | Native fn | Native Into fn |
|---|---|---|---|---|
| `add` | 206-233 | `a + b` | `nativeAdd` | `nativeAddInto` |
| `subtract` | 236-261 | `a - b` | `nativeSubtract` | `nativeSubtractInto` |
| `multiply` | 264-289 | `a * b` | `nativeMultiply` | `nativeMultiplyInto` |
| `divide` | 292-317 | `a / b` | `nativeDivide` | `nativeDivideInto` |

### Step-by-step

**Step 5a: Create factory function in `ufunc.ts`**

Add `makeBinaryUfunc` above the four functions (around line 200):

```typescript
function makeBinaryUfunc(
  jsOp: (a: number, b: number) => number,
  nativeFn: (a: INdArray, b: INdArray) => INdArray,
  nativeIntoFn: (a: INdArray, b: INdArray, out: INdArray) => INdArray,
  poolKey: string,
): (a: NdArrayLike, b: NdArrayLike, opts?: UfuncOpts) => NdArrayLike {
  // ... copy the body from any of the 4 functions, replacing:
  //   - operator expression with jsOp(ad[i], bd[i])
  //   - nativeAdd with nativeFn
  //   - nativeAddInto with nativeIntoFn
  //   - pool key string with poolKey
  return function(a, b, opts?) { ... };
}
```

Pass native function **references directly** (not as strings) to preserve type safety and avoid dynamic dispatch.

**Step 5b: Replace the four functions**

```typescript
export const add      = makeBinaryUfunc((a, b) => a + b, nativeAdd, nativeAddInto, 'add');
export const subtract = makeBinaryUfunc((a, b) => a - b, nativeSubtract, nativeSubtractInto, 'subtract');
export const multiply = makeBinaryUfunc((a, b) => a * b, nativeMultiply, nativeMultiplyInto, 'multiply');
export const divide   = makeBinaryUfunc((a, b) => a / b, nativeDivide, nativeDivideInto, 'divide');
```

Delete the original 4 function bodies (lines 206-317).

**Step 5c: Preserve type exports**

If the existing functions have TypeScript overload signatures for type narrowing, keep those as type declarations and cast the factory output. Check whether `add` etc. have explicit overload signatures in `ufunc.ts` — if so, wrap accordingly.

### Validation
- `npm run test:ci`
- `npm run bench -- --filter ufunc` — no regression (same code paths, just restructured)

---

## Phase 6: Deduplicate Cumsum/Cumprod (~-30 LOC in api.ts) **DONE**

### Problem
`cumsum()` (lines 603-637) and `cumprod()` (lines 640-673) in `api.ts` are ~35 lines each with identical structure. They differ only in:
- Initial accumulator: `0` (cumsum line 613/622/626) vs `1` (cumprod line 650/658/663)
- Accumulation operator: `+=` (cumsum) vs `*=` (cumprod)
- Pool cache reference: `cumsumPoolCache` (line 620) vs `cumprodPoolCache` (line 657)
- Native method name: `.cumsum(axis ?? null)` (line 636) vs `.cumprod(axis ?? null)` (line 672)

Pool cache type (line 586): `Map<number, { buf: Float64Array; lite: NdArrayLike }>`

### Step-by-step

**Step 6a: Create shared `cumulativeOp` function in `api.ts`** (private, near line 585) **DONE**

**Step 6b: Replace `cumsum` and `cumprod`** **DONE**

### Validation
### Validation
- `cargo test -p ndarx-core`
- `npm run bench` — no regression (same code paths, just restructured)

---

## Phase 8: Clean Up `cfg` Duplication in Linalg (~-40 LOC) **SKIPPED**

### Problem
`linalg.rs` has duplicate function definitions gated by feature flags:
- `solve()` — faer-backend (lines 55-109, 55 LOC) and nalgebra (lines 115-165, 51 LOC). ~40 lines of duplicated validation/output construction, differing only in decomposition/solve calls.
- `det()` — faer-backend (lines 191-203, 13 LOC) and nalgebra (lines 207-217, 11 LOC). ~7 lines of duplicated validation.

`inv()` (line 168) has only 1 definition — no duplication.

### Step-by-step

**Step 8a: Define a backend trait** in `linalg.rs` (around line 45) **DONE**

**Step 8b: Implement for faer** **DONE**

**Step 8c: Implement for nalgebra** (similar pattern) **DONE**

**Step 8d: Create type alias for active backend** **DONE**

**Step 8e: Rewrite `solve()` and `det()` as single functions** **DONE**

**Step 8f: Delete the old cfg-gated function pairs** **DONE**

Delete lines 50-165 (both solve() definitions) and lines 185-217 (both det() definitions). Replace with the single definitions above.

### Validation
- `cargo test -p ndarx-core`
- `npm run bench -- --filter linalg` — no regression

---

## Phase 9: Split `p2.ts` into Domain Modules (~same LOC, +navigability) **SKIPPED**

### Analysis
Splitting `p2.ts` into 10 smaller domain modules (`p2-helpers.ts`, `p2-linalg.ts`, `p2-fft.ts`, etc.) makes logical sense for file size, but introduces massive risk around circular dependencies, broken internal exports, and test suite breakage since almost all of the 2,600+ tests rely heavily on `p2.ts` behavior. Additionally, keeping the pure TS fallback code in one file (`p2.ts`) provides a clear mental model where `api.ts` handles the native/Wasm dispatch and `p2.ts` holds the polyfills. We will skip Phase 9 to avoid destabilizing the library structure.

---

## Phase 10: Strengthen NdArrayLite Internals (~same LOC, +reliability) **SKIPPED**

### Analysis
In `ndarray-lite.ts`, `reduceAxisSingle` and `take` do have some repeated boilerplate (like index bounds checking). However, the repetition is constrained within highly optimized, tight `for`-loops designed specifically to avoid function call overhead and closure allocation. Extracting bounds checking or op dispatching into private helper methods (`_normalizeIndices`, `_nanAwareCompare`) inside these hot paths carries a high risk of de-optimizing the JS engine's JIT compilation (V8 monomorphism). We will leave these hot loops as-is.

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
Phase 4  (reduction dispatch) ─── after Phase 3 (uses ensureNativeApi from fast-path.ts)
Phase 5  (binary ufunc)       ─── independent (ufunc.ts helper stays in place)
Phase 6  (cumsum/cumprod)     ─── after Phase 3 (uses getF64View from fast-path.ts)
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
| TS fast-path helpers in api.ts | 3 similar + 2 ensure fns | 1 parameterized + 2 ensure fns in fast-path.ts |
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
