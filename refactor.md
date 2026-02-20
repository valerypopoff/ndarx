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
| `getWritableF64View` | 116-129 | `NdArrayLike` | Yes, returns `lite.data` | No ndim restriction | Writable underlying buffer |

**ufunc.ts:65 `getContiguousF64View`** takes `INdArray` (not `NdArrayLike`), has no NdArrayLite checks, allows N-D. It solves a different problem at a different layer and stays in `ufunc.ts`.

### Step-by-step

**Step 3a: Create `js/fast-path.ts`**

1. Create file `js/fast-path.ts`
2. Move `ensureNativeApi` (api.ts:70-73) into it as `export function ensureNativeApi(...)`
3. Move `ensureNativeAllApi` (api.ts:75-82) into it as `export function ensureNativeAllApi(...)`
4. Create a unified `getF64View` function that replaces the 3 helpers:
   ```typescript
   export type F64ViewMode = 'read-1d' | 'flat' | 'write';

   export function getF64View(
     a: NdArrayLike,
     mode: F64ViewMode,
   ): Float64Array | null {
     if (isNdArrayLite(a)) {
       const lite = a as unknown as NdArrayLite;
       if (mode === 'write') return lite.data;
       if (mode === 'read-1d') {
         if (lite.ndim !== 1) return null;
         return lite.data.subarray(lite.offset, lite.offset + lite.shape[0]);
       }
       // mode === 'flat'
       return lite.data;
     }
     if (a.dtype !== 'float64') return null;
     if (mode === 'read-1d' && a.ndim !== 1) return null;
     if (typeof a.toF64View !== 'function') return null;
     const view = a.toF64View();
     if (!view || view.length !== a.size) return null;
     return view;
   }
   ```
5. Add necessary imports: `NdArrayLike`, `NdArrayLite`, `isNdArrayLite`, `INdArray` from their sources

**Step 3b: Update `api.ts` imports**

1. Delete `ensureNativeApi` (lines 70-73)
2. Delete `ensureNativeAllApi` (lines 75-82)
3. Delete `getContiguousF64View` (lines 84-100)
4. Delete `getContiguousF64Flat` (lines 102-114)
5. Delete `getWritableF64View` (lines 116-129)
6. Add: `import { ensureNativeApi, ensureNativeAllApi, getF64View } from './fast-path.js';`
7. Update call sites in api.ts:
   - `getContiguousF64View(a)` → `getF64View(a, 'read-1d')`
   - `getContiguousF64Flat(a)` → `getF64View(a, 'flat')`
   - `getWritableF64View(a)` → `getF64View(a, 'write')`

**Step 3c: Do NOT touch `ufunc.ts:65`**

The `ufunc.ts` version of `getContiguousF64View` is intentionally different and stays in place.

### Validation
- `npm run build:ts` — compiles clean
- `npm run test:ci` — full suite green
- `npm run bench` on ufunc + reduction sections — no regression

---

## Phase 4: Extract Reduction Dispatch Pattern (~-60 LOC in api.ts)

### Problem
Reduction functions in `api.ts` follow two structural patterns:

**Pattern A** (sum, mean, min, max — lines 141-172): Three-branch dispatch — check `opts.axis`, then `isNdArrayLite` fast path, then native scalar fallback. Four functions, identical structure.

**Pattern B** (prod, argmin, argmax, nansum, nanmean, nanmin, nanmax — lines 177-230): Two-branch dispatch — check `opts.axis`, then call method directly. Seven functions, identical structure.

### Exact function inventory

| Function | Lines | Pattern | axis method | lite method | native scalar |
|---|---|---|---|---|---|
| `sum` | 141-145 | A | `sumAxis` | `sumAll()` | `nativeSumAllScalar` |
| `mean` | 150-154 | A | `meanAxis` | `meanAll()` | `nativeMeanAllScalar` |
| `min` | 159-163 | A | `minAxis` | `minAll()` | `nativeMinAllScalar` |
| `max` | 168-172 | A | `maxAxis` | `maxAll()` | `nativeMaxAllScalar` |
| `prod` | 177-180 | B | `prodAxis` | — | `prodAll()` |
| `argmin` | 185-188 | B | `argminAxis` | — | `argminAll()` |
| `argmax` | 193-196 | B | `argmaxAxis` | — | `argmaxAll()` |
| `nansum` | 203-206 | B | `nansumAxis` | — | `nansumAll()` |
| `nanmean` | 211-214 | B | `nanmeanAxis` | — | `nanmeanAll()` |
| `nanmin` | 219-222 | B | `nanminAxis` | — | `nanminAll()` |
| `nanmax` | 227-230 | B | `nanmaxAxis` | — | `nanmaxAll()` |

`variance` (570-575) and `std` (577-583) have a `ddof` parameter and use `StatsOptions` — they stay hand-written.

### Step-by-step

**Step 4a: Add dispatchers to `js/fast-path.ts`** (or keep in api.ts — either works; fast-path.ts groups all dispatch logic)

```typescript
/** Pattern A: axis → lite scalar → native scalar */
export function reduceA(
  a: NdArrayLike,
  opts: ReduceOpts | undefined,
  axisMethod: 'sumAxis' | 'meanAxis' | 'minAxis' | 'maxAxis',
  liteScalar: (lite: NdArrayLite) => number,
  nativeScalar: (a: NdArrayLike) => number,
): number | NdArrayLike {
  if (opts?.axis !== undefined) return (a as any)[axisMethod](opts.axis, opts.keepdims ?? false);
  if (isNdArrayLite(a)) return liteScalar(a as unknown as NdArrayLite);
  return nativeScalar(ensureNativeApi(a));
}

/** Pattern B: axis → direct method call */
export function reduceB(
  a: NdArrayLike,
  opts: ReduceOpts | undefined,
  axisMethod: string,
  scalarMethod: string,
): number | NdArrayLike {
  if (opts?.axis !== undefined) return (a as any)[axisMethod](opts.axis, opts.keepdims ?? false);
  return (a as any)[scalarMethod]();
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

## Phase 6: Deduplicate Cumsum/Cumprod (~-30 LOC in api.ts)

### Problem
`cumsum()` (lines 603-637) and `cumprod()` (lines 640-673) in `api.ts` are ~35 lines each with identical structure. They differ only in:
- Initial accumulator: `0` (cumsum line 613/622/626) vs `1` (cumprod line 650/658/663)
- Accumulation operator: `+=` (cumsum) vs `*=` (cumprod)
- Pool cache reference: `cumsumPoolCache` (line 620) vs `cumprodPoolCache` (line 657)
- Native method name: `.cumsum(axis ?? null)` (line 636) vs `.cumprod(axis ?? null)` (line 672)

Pool cache type (line 586): `Map<number, { buf: Float64Array; lite: NdArrayLike }>`

### Step-by-step

**Step 6a: Create shared `cumulativeOp` function in `api.ts`** (private, near line 585)

```typescript
function cumulativeOp(
  a: NdArrayLike,
  opts: { axis?: number; out?: NdArrayLike; pooled?: boolean } | undefined,
  identity: number,
  accumulate: (acc: number, val: number) => number,
  poolCache: Map<number, { buf: Float64Array; lite: NdArrayLike }>,
  nativeMethod: 'cumsum' | 'cumprod',
): NdArrayLike {
  const axis = opts?.axis;
  if (axis === undefined || axis === null) {
    // Flat path — 3 sub-branches for out/pooled/default
    const view = getF64View(a, 'flat');          // uses Phase 3 helper
    if (view !== null) {
      const len = view.length;
      // ... out= path: write into getF64View(opts.out, 'write')
      // ... pooled path: get/create from poolCache
      // ... default path: allocate new Float64Array
      // All three share: acc = identity; for (...) { acc = accumulate(acc, view[i]); result[i] = acc; }
    }
    // native fallback
    return (ensureNativeApi(a) as any)[nativeMethod](null);
  }
  // Axis path
  if (isNdArrayLite(a)) return (a as unknown as NdArrayLite)[nativeMethod](axis);
  return (ensureNativeApi(a) as any)[nativeMethod](axis);
}
```

**Step 6b: Replace `cumsum` and `cumprod`**

```typescript
export function cumsum(a: NdArrayLike, opts?: CumOpts): NdArrayLike {
  return cumulativeOp(a, opts, 0, (acc, v) => acc + v, cumsumPoolCache, 'cumsum');
}

export function cumprod(a: NdArrayLike, opts?: CumOpts): NdArrayLike {
  return cumulativeOp(a, opts, 1, (acc, v) => acc * v, cumprodPoolCache, 'cumprod');
}
```

Delete the original bodies (lines 603-673). Keep `cumsumPoolCache` and `cumprodPoolCache` declarations (lines ~586-590).

### Validation
- `npm run test:ci`
- `npm run bench -- --filter cumsum` — no regression

---

## Phase 7: Extract `astype()` Converters in Rust (~same LOC, +readability/testability)

### Problem
`ndarray.rs:astype()` (lines 1662-1793, ~132 LOC) has 6 hardcoded dtype conversion pairs inline in a match statement. Each converter arm is 5-12 lines of inline code. While the overall structure is sound, the inline conversion bodies make individual converters hard to test and review.

**Note:** The refactor plan previously proposed splitting `reduce_all()` and `binary_ufunc()` into strategy functions. These are **already implemented** — `reduce_all()` already dispatches to `reduce_all_contiguous()` (line 483) and `reduce_all_contiguous_parallel()` (line 901); `binary_ufunc()` already dispatches to 6 extracted `try_binary_*` helper functions (lines 949-1459). No work needed for those.

### Step-by-step

**Step 7a: Extract converter functions** in `ndarray.rs` (above `astype`, around line 1650)

Extract each match arm body into a standalone function:

```rust
#[inline]
fn convert_i32_to_f64(src: &[u8], offset: usize, size: usize) -> Option<Vec<u8>> {
    if let Some(in_vals) = try_as_i32_region(src, offset, size) {
        Some(vec_f64_into_bytes(cast_i32_to_f64_vec(in_vals)))
    } else {
        let in_bytes = try_byte_region(src, offset, size, 4);
        in_bytes.map(|v| {
            let mut out = vec![0.0f64; size];
            for (i, chunk) in v.chunks_exact(4).enumerate() {
                out[i] = bytes_to_i32(chunk) as f64;
            }
            vec_f64_into_bytes(out)
        })
    }
}

// Similar for: convert_f32_to_f64, convert_f64_to_i32, convert_f32_to_i32,
//              convert_i32_to_f32, convert_f64_to_f32
```

6 functions total, each 5-12 lines.

**Step 7b: Simplify the match in `astype()`**

```rust
let fast_buffer = match (self.dtype(), target) {
    (DType::Int32, DType::Float64)  => convert_i32_to_f64(src, offset, size),
    (DType::Float32, DType::Float64) => convert_f32_to_f64(src, offset, size),
    (DType::Float64, DType::Int32)  => convert_f64_to_i32(src, offset, size),
    (DType::Float32, DType::Int32)  => convert_f32_to_i32(src, offset, size),
    (DType::Int32, DType::Float32)  => convert_i32_to_f32(src, offset, size),
    (DType::Float64, DType::Float32) => convert_f64_to_f32(src, offset, size),
    _ => None,
};
```

This keeps compile-time dispatch (match) while making each converter independently testable. The match body drops from ~70 lines to ~8 lines.

**Step 7c: Add unit tests for individual converters** (optional but recommended)

In the `#[cfg(test)] mod tests` section of `ndarray.rs`, add focused tests for each converter function to catch edge cases (overflow, NaN, subnormals).

### Validation
- `cargo test -p ndarx-core`
- `npm run bench` — no regression (same code paths, just restructured)

---

## Phase 8: Clean Up `cfg` Duplication in Linalg (~-40 LOC)

### Problem
`linalg.rs` has duplicate function definitions gated by feature flags:
- `solve()` — faer-backend (lines 55-109, 55 LOC) and nalgebra (lines 115-165, 51 LOC). ~40 lines of duplicated validation/output construction, differing only in decomposition/solve calls.
- `det()` — faer-backend (lines 191-203, 13 LOC) and nalgebra (lines 207-217, 11 LOC). ~7 lines of duplicated validation.

`inv()` (line 168) has only 1 definition — no duplication.

### Step-by-step

**Step 8a: Define a backend trait** in `linalg.rs` (around line 45)

```rust
trait LinalgBackend {
    /// Solve Ax = b. `a_data` is row-major f64, `b_data` is row-major f64.
    /// Returns solution as row-major f64 vec.
    fn solve_1d(a_data: &[f64], b_data: &[f64], n: usize) -> NdarxResult<Vec<f64>>;
    fn solve_2d(a_data: &[f64], b_data: &[f64], n: usize, k: usize) -> NdarxResult<NdArray>;
    fn det_impl(data: &[f64], n: usize) -> NdarxResult<f64>;
}
```

**Step 8b: Implement for faer**

```rust
#[cfg(all(not(feature = "mkl"), not(feature = "openblas"), feature = "faer-backend"))]
struct FaerBackend;

#[cfg(all(not(feature = "mkl"), not(feature = "openblas"), feature = "faer-backend"))]
impl LinalgBackend for FaerBackend {
    fn solve_1d(a_data: &[f64], b_data: &[f64], n: usize) -> NdarxResult<Vec<f64>> {
        let a_mat = faer::mat::from_row_major_slice(a_data, n, n);
        let decomp = a_mat.partial_piv_lu();
        let rhs = faer::mat::from_row_major_slice(b_data, n, 1);
        let x = decomp.solve(&rhs);
        Ok((0..n).map(|i| x[(i, 0)]).collect())
    }
    fn solve_2d(a_data: &[f64], b_data: &[f64], n: usize, k: usize) -> NdarxResult<NdArray> {
        let a_mat = faer::mat::from_row_major_slice(a_data, n, n);
        let decomp = a_mat.partial_piv_lu();
        let rhs = faer::mat::from_row_major_slice(b_data, n, k);
        let x = decomp.solve(&rhs);
        let mut data = Vec::with_capacity(n * k);
        for i in 0..n { for j in 0..k { data.push(x[(i, j)]); } }
        NdArray::from_f64_vec(&data, &[n, k], DType::Float64)
    }
    fn det_impl(data: &[f64], n: usize) -> NdarxResult<f64> {
        let mat = faer::mat::from_row_major_slice(data, n, n);
        Ok(mat.determinant())
    }
}
```

**Step 8c: Implement for nalgebra** (similar pattern)

**Step 8d: Create type alias for active backend**

```rust
#[cfg(all(not(feature = "mkl"), not(feature = "openblas"), feature = "faer-backend"))]
type Backend = FaerBackend;

#[cfg(any(feature = "mkl", feature = "openblas", not(feature = "faer-backend")))]
type Backend = NalgebraBackend;
```

**Step 8e: Rewrite `solve()` and `det()` as single functions**

```rust
pub fn solve(a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    validate_2d(a, "solve")?;
    let (m, n) = (a.shape()[0], a.shape()[1]);
    if m != n {
        return Err(NdarxError::ValueError(format!(
            "solve requires a square matrix, got ({m}, {n})"
        )));
    }
    let a_data = to_row_major_f64_vec_2d(a)?;

    match b.ndim() {
        1 => {
            if b.shape()[0] != m {
                return Err(NdarxError::ValueError(format!(
                    "solve: b has {} elements, expected {m}", b.shape()[0]
                )));
            }
            let b_data = to_row_major_f64_vec_1d(b)?;
            let result = Backend::solve_1d(&a_data, &b_data, n)?;
            NdArray::from_f64_vec(&result, &[n], DType::Float64)
        }
        2 => {
            if b.shape()[0] != m {
                return Err(NdarxError::ValueError(format!(
                    "solve: b has {} rows, expected {m}", b.shape()[0]
                )));
            }
            let k = b.shape()[1];
            let b_data = to_row_major_f64_vec_2d(b)?;
            Backend::solve_2d(&a_data, &b_data, n, k)
        }
        _ => Err(NdarxError::ValueError("solve: b must be 1-D or 2-D".to_string())),
    }
}

pub fn det(a: &NdArray) -> NdarxResult<f64> {
    validate_2d(a, "det")?;
    let (m, n) = (a.shape()[0], a.shape()[1]);
    if m != n {
        return Err(NdarxError::ValueError(format!(
            "det requires a square matrix, got ({m}, {n})"
        )));
    }
    let data = to_row_major_f64_vec_2d(a)?;
    Backend::det_impl(&data, n)
}
```

**Step 8f: Delete the old cfg-gated function pairs**

Delete lines 50-165 (both solve() definitions) and lines 185-217 (both det() definitions). Replace with the single definitions above.

### Validation
- `cargo test -p ndarx-core`
- `npm run bench -- --filter linalg` — no regression

---

## Phase 9: Split `p2.ts` into Domain Modules (~same LOC, +navigability)

### Problem
`p2.ts` is 7,723 lines containing 9+ unrelated domains. Finding code requires extensive searching and every change to any domain touches a single massive file in version control.

### Domain inventory with verified line ranges

| Domain | Start line | End line | ~LOC | Key exports |
|---|---|---|---|---|
| Shared helpers | scattered | scattered | ~100 | flatData, makeArray, product, normalizeAxis, ensureNative, asNdArray, unaryMap, binaryMap |
| Set routines | 3267 | 3305 | ~39 | isin, intersect1d, union1d, setdiff1d, setxor1d |
| Miscellaneous | 3393 | 3574 | ~182 | convolve, correlate, interp, packbits, etc. |
| Linear algebra | 3677 | 4319 | ~643 | solve, inv, det, svd, eig, norm, etc. |
| Random | 4513 | 4995 | ~483 | random.seed, rand, randn, randint, choice, shuffle, Generator |
| FFT | 4996 | 5764 | ~770 | fft, ifft, rfft, irfft, fftfreq + fft.js integration |
| I/O | 5765-5824 + 6784-7238 | — | ~514 | save, load, savez, loadtxt, savetxt, genfromtxt |
| Polynomial | within 7239-7723 | — | varies | polynomial.* functions |
| String (char) | within 7239-7723 | — | varies | char.* string routines |
| Datetime | within 7239-7723 | — | varies | datetime_as_string, busday_* |

### Step-by-step

**Step 9a: Extract shared helpers into `js/p2-helpers.ts` (MUST be done first)**

1. Create `js/p2-helpers.ts`
2. Move these functions from `p2.ts` into it:
   - `flatData()` (line 45)
   - `asNdArray()` (line 125)
   - `ensureNative()` (line 132) — note: this is p2.ts's own `ensureNative`, different from api.ts's `ensureNativeApi`
   - `makeArray()` (line 620)
   - `normalizeAxis()` (line 911)
   - `product()` (line 3394)
   - `unaryMap()` (line 826)
   - `binaryMap()` (line 876)
3. Export all as named exports
4. Verify no circular dependencies: `p2-helpers.ts` should only import from `./ndarray.js`, `./loader.js`, etc. — not from `p2.ts`

**Step 9b: Split domains into separate files**

For each domain, in order (simplest first):

1. **`js/p2-set.ts`** (~39 LOC) — extract set routines (lines 3267-3305). Import from `./p2-helpers.js`. Export: `isin`, `intersect1d`, `union1d`, `setdiff1d`, `setxor1d`
2. **`js/p2-misc.ts`** (~182 LOC) — extract misc (lines 3393-3574). Export: `convolve`, `correlate`, `interp`, `packbits`, etc.
3. **`js/p2-linalg.ts`** (~643 LOC) — extract linalg wrappers (lines 3677-4319). Export: `linalg` namespace object
4. **`js/p2-random.ts`** (~483 LOC) — extract random module (lines 4513-4995). Export: `random` namespace object
5. **`js/p2-fft.ts`** (~770 LOC) — extract FFT (lines 4996-5764). Export: `fft` namespace object. Note: includes fft.js integration and plan caching
6. **`js/p2-io.ts`** (~514 LOC) — extract I/O (lines 5765-5824 + 6784-7238). Export: `save`, `load`, `savez`, `loadtxt`, `savetxt`, `genfromtxt`
7. **`js/p2-polynomial.ts`** — extract polynomial functions
8. **`js/p2-string.ts`** — extract char.* string routines
9. **`js/p2-datetime.ts`** — extract datetime functions

For each file:
- Add `import { flatData, makeArray, product, normalizeAxis, ensureNative, asNdArray, unaryMap, binaryMap } from './p2-helpers.js';` (only the helpers actually used)
- Copy the relevant code block from p2.ts
- Verify exports match what `p2.ts` currently exports

**Step 9c: Convert `p2.ts` to barrel re-export file**

Replace the entire 7,723-line body with:

```typescript
export * from './p2-helpers.js';
export * from './p2-set.js';
export * from './p2-misc.js';
export * from './p2-linalg.js';
export * from './p2-random.js';
export * from './p2-fft.js';
export * from './p2-io.js';
export * from './p2-polynomial.js';
export * from './p2-string.js';
export * from './p2-datetime.js';
```

**Why this works:** `js/index.ts` (lines 65-160) imports all names from `'./p2.js'`. Since `p2.ts` becomes a barrel file at the same path, `index.ts` requires **zero changes**.

**No existing file conflicts:** None of the proposed filenames exist in `js/` today.

### Validation
- `npm run build:ts` — compiles clean
- `npm run test:ci` — full suite green
- Diff `js/index.ts` — unchanged

---

## Phase 10: Strengthen NdArrayLite Internals (~same LOC, +reliability)

### Problem
In `js/ndarray-lite.ts`:
- `reduceAxisSingle()` (lines 877-950, ~73 LOC) is a monolithic conditional with duplicated NaN handling between min/max (lines 908-920) and argmin/argmax (lines 922-939) branches.
- `take()` (lines 733-794, ~62 LOC) has three paths with duplicated bounds-checking logic (normalization of negative indices + range check).

### Step-by-step

**Step 10a: Split `reduceAxisSingle` into operation-specific private methods**

Add these private methods to the `NdArrayLite` class:

```typescript
private _reduceAxisSum(axis: number, keepdims: boolean): NdArrayLite { ... }    // lines 896-901
private _reduceAxisProd(axis: number, keepdims: boolean): NdArrayLite { ... }   // lines 902-907
private _reduceAxisMinMax(axis: number, keepdims: boolean, op: 'min' | 'max'): NdArrayLite { ... }
  // Combines min (908-920) and max branches — same NaN-aware comparison logic
private _reduceAxisArgMinMax(axis: number, keepdims: boolean, op: 'argmin' | 'argmax'): NdArrayLite { ... }
  // Combines argmin (922-939) and argmax branches — same NaN-aware comparison logic
```

Extract shared NaN comparison into a private helper:

```typescript
/** Returns true if `candidate` should replace `current` for the given op. */
private _nanAwareCompare(current: number, candidate: number, op: 'min' | 'max'): boolean {
  if (candidate !== candidate) return !Number.isNaN(current);  // NaN propagation
  if (op === 'min') return candidate < current;
  return candidate > current;
}
```

`reduceAxisSingle` becomes a ~15-line switch:

```typescript
reduceAxisSingle(axis: number, keepdims: boolean, op: string): NdArrayLite {
  switch (op) {
    case 'sum': case 'mean': return this._reduceAxisSum(axis, keepdims);  // mean divides after
    case 'prod': return this._reduceAxisProd(axis, keepdims);
    case 'min': case 'max': return this._reduceAxisMinMax(axis, keepdims, op);
    case 'argmin': case 'argmax': return this._reduceAxisArgMinMax(axis, keepdims, op);
    default: throw new Error(`Unknown reduce op: ${op}`);
  }
}
```

**Step 10b: Extract shared bounds normalization for `take()`**

Add a private method:

```typescript
private _normalizeIndices(indices: number[] | Int32Array, axisLen: number): Int32Array {
  const result = new Int32Array(indices.length);
  for (let i = 0; i < indices.length; i++) {
    let idx = indices[i];
    if (idx < 0) idx += axisLen;
    if (idx < 0 || idx >= axisLen) {
      throw new Error(`index ${indices[i]} is out of bounds for axis with size ${axisLen}`);
    }
    result[i] = idx;
  }
  return result;
}
```

Use in both the 1-D fast path (lines 739-753) and the N-D path (lines 755-791):

```typescript
// 1-D path:
const normalized = this._normalizeIndices(indices, this.shape[0]);
// ... use normalized[i] directly

// N-D path:
const normalized = this._normalizeIndices(indices, this.shape[axis]);
// ... use normalized[i] directly
```

### Validation
- `npm run test:ci`
- `npm run bench -- --filter indexing` — no regression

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
