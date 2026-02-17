# ndarx Performance Refactor Plan

**Created:** 2026-02-18
**Goal:** Achieve ≥50% speed improvement in areas where ndarx currently loses to competitors.
**Baseline:** Benchmark data from `docs/compatibility-matrix.md` generated 2026-02-17.

---

## Current Loss Inventory

All numbers are ops/s from the compatibility matrix. **Bold** = ndarx value.

### A. Losses vs NumPy (54 total)

#### A1. Creation (small-array FFI overhead dominant)

| Benchmark | ndarx | NumPy | Ratio | Root Cause |
|-----------|------:|------:|------:|------------|
| `zeros` 1K | **148,378** | 1,232,976 | 0.12x | FFI + Rust alloc per call |
| `arange` 1K | **154,980** | 852,949 | 0.18x | FFI + Rust alloc per call |
| `linspace` 1K | **92,889** | 139,113 | 0.67x | FFI + compute |
| `array` from JS 1K | **67,519** | 24,724 | 2.73x | ✅ WIN — listed for context |

#### A2. Views & Copies (FFI round-trip for metadata-only ops)

| Benchmark | ndarx | NumPy | Ratio | Root Cause |
|-----------|------:|------:|------:|------------|
| `transpose` view 100×100 | **618,776** | 6,788,179 | 0.09x | FFI for pure metadata op |
| `reshape` 10K→100×100 | **436,828** | 3,687,718 | 0.12x | FFI for pure metadata op |
| `sliceAxis [::2]` 100K | **498,390** | 3,906,415 | 0.13x | FFI for pure metadata op |
| `copy()` 1K | **165,295** | 1,756,361 | 0.09x | FFI + alloc + memcpy |
| `flatten()` transposed 100×100 | **18,507** | 133,098 | 0.14x | Non-contiguous gather + alloc |
| `astype` int32 10K | **17,738** | 138,007 | 0.13x | Conversion loop + alloc |

#### A3. Indexing (FFI + per-element overhead for fancy indexing)

| Benchmark | ndarx | NumPy | Ratio | Root Cause |
|-----------|------:|------:|------:|------------|
| `getItem("::2")` 100K | **489,820** | 4,501,842 | 0.11x | FFI for view op |
| `getItem("10:50,20:80")` 100×100 | **492,474** | 3,064,252 | 0.16x | FFI for view op |
| `getItem("...,0")` 100×100 | **539,035** | 5,170,249 | 0.10x | FFI for view op |
| `booleanMask` 50% 1K | **71,328** | 255,050 | 0.28x | FFI + alloc + scan |
| `take` 1K from 100K | **4,866** | 230,388 | 0.02x | Per-element item() calls! |
| `getItemPaired2d` 1K picks | **4,967** | 196,551 | 0.03x | Per-element item() calls! |

#### A4. Ufuncs (FFI + alloc overhead at small sizes; kernel gap at large sizes)

| Benchmark | ndarx | NumPy | Ratio | Root Cause |
|-----------|------:|------:|------:|------------|
| `add` alloc 1K | **46,486** | 978,969 | 0.05x | FFI + alloc dominates |
| `add` prealloc 1K | **122,001** | 1,194,415 | 0.10x | FFI overhead |
| `add` alloc 100K | **2,658** | 24,971 | 0.11x | Alloc + kernel gap |
| `add` prealloc 100K | **7,880** | 25,421 | 0.31x | Kernel gap |
| `multiply` 1K | **52,351** | 994,025 | 0.05x | FFI + alloc |
| `multiply` 100K | **2,647** | 23,314 | 0.11x | Alloc + kernel gap |
| `sin` 1K | **24,196** | 110,591 | 0.22x | FFI + transcendental gap |
| `sin` 100K | **425** | 1,321 | 0.32x | SIMD transcendental gap |
| `exp` 1K | **21,761** | 45,312 | 0.48x | FFI + transcendental gap |
| `fma` 1K | **32,841** | 532,190 | 0.06x | FFI + 2 allocs (no fusion) |
| `fma` 100K | **600** | 1,194 | 0.50x | Kernel gap |
| `add` 1M (alloc) | **448** | 379 | 1.18x | ✅ WIN at large scale |
| `add` 1M (prealloc) | **672** | 856 | 0.78x | Memory bandwidth |
| `multiply` 1M | **452** | 322 | 1.40x | ✅ WIN at large scale |

#### A5. Reductions (parallel overhead at medium sizes; SIMD gap for min/max)

| Benchmark | ndarx | NumPy | Ratio | Root Cause |
|-----------|------:|------:|------:|------------|
| `sum` 100K | **17,456** | 28,367 | 0.62x | FFI + parallel overhead |
| `mean` 100K | **13,339** | 27,503 | 0.49x | FFI + division overhead |
| `min` 100K | **11,451** | 51,603 | 0.22x | SIMD min/max gap |
| `max` 100K | **12,843** | 51,670 | 0.25x | SIMD min/max gap |
| `std` 100K | **4,903** | 7,833 | 0.63x | Two-pass overhead |
| `var` 100K | **4,966** | 7,917 | 0.63x | Two-pass overhead |
| `cumsum` 1K | **49,087** | 226,027 | 0.22x | FFI + alloc per call |
| `sum` 1M | **4,916** | 1,172 | 4.19x | ✅ WIN (Rayon parallel) |
| `mean` 1M | **6,929** | 1,236 | 5.61x | ✅ WIN |
| `min` 1M | **3,716** | 3,039 | 1.22x | ✅ WIN |
| `max` 1M | **4,270** | 2,976 | 1.43x | ✅ WIN |

#### A6. Sorting

| Benchmark | ndarx | NumPy | Ratio | Root Cause |
|-----------|------:|------:|------:|------------|
| `sort` 1K | **51,961** | 145,448 | 0.36x | FFI + alloc for copy |
| `sort` 100K | **318** | 998 | 0.32x | pdqsort vs introsort gap |
| `sort` 1M | **30** | 61 | 0.49x | Cache/memory bandwidth |

#### A7. Concatenation

| Benchmark | ndarx | NumPy | Ratio | Root Cause |
|-----------|------:|------:|------:|------------|
| `concatenate` 2×1K | **175,750** | 596,208 | 0.29x | FFI + Rust alloc |
| `concatenate` 2×100K | **1,924** | 2,085 | 0.92x | Nearly parity at scale |

#### A8. Linear Algebra (matrixmultiply crate vs BLAS)

| Benchmark | ndarx | NumPy | Ratio | Root Cause |
|-----------|------:|------:|------:|------------|
| `matmul` 64×64 | **6,259** | 63,180 | 0.10x | No BLAS; cache-oblivious only |
| `matmul` 256×256 | **1,287** | 2,689 | 0.48x | No BLAS |
| `matmul` 512×512 | **174** | 506 | 0.34x | No BLAS |
| `inv` 64×64 | **7,457** | 12,572 | 0.59x | No LAPACK |

#### A9. Random

| Benchmark | ndarx | NumPy | Ratio | Root Cause |
|-----------|------:|------:|------:|------------|
| `rand` 1K | **59,855** | 133,041 | 0.45x | FFI + PRNG overhead |
| `rand` 100K | **1,756** | 1,520 | 1.16x | ✅ WIN at scale |

#### A10. FFT

| Benchmark | ndarx | NumPy | Ratio | Root Cause |
|-----------|------:|------:|------:|------------|
| `fft` 256 | **57,518** | 85,162 | 0.68x | Data marshalling overhead |
| `fft` 1024 | **21,383** | 44,972 | 0.48x | Data marshalling overhead |
| `fft` 4096 | **4,098** | 16,112 | 0.25x | Kernel gap + marshalling |
| `rfft` 256 | **63,164** | 108,282 | 0.58x | Data marshalling overhead |
| `rfft` 1024 | **19,709** | 65,600 | 0.30x | Kernel gap + marshalling |
| `rfft` 4096 | **5,393** | 22,078 | 0.24x | Kernel gap + marshalling |

### B. Losses vs JS Libraries (12 total)

#### B1. vs fft.js (6 losses — ndarx wraps fft.js but adds overhead)

| Benchmark | ndarx | fft.js | Ratio | Root Cause |
|-----------|------:|-------:|------:|------------|
| `fft` 256 | **57,518** | 343,073 | 0.17x | NdArray→F64→fft.js→NdArray overhead |
| `fft` 1024 | **21,383** | 79,860 | 0.27x | Same |
| `fft` 4096 | **4,098** | 19,282 | 0.21x | Same |
| `rfft` 256 | **63,164** | 489,731 | 0.13x | Same + split-complex construction |
| `rfft` 1024 | **19,709** | 124,957 | 0.16x | Same |
| `rfft` 4096 | **5,393** | 27,126 | 0.20x | Same |

#### B2. vs Float64Array loop (5 losses — raw JS has no FFI)

| Benchmark | ndarx | F64 loop | Ratio | Root Cause |
|-----------|------:|------:|------:|------------|
| `cumsum` 1K | **49,087** | 79,200 | 0.62x | FFI + alloc |
| `cumsum` 100K | **3,529** | 4,372 | 0.81x | Alloc overhead |
| `cumsum` 1M | **371** | 431 | 0.86x | Alloc overhead |
| `concatenate` 2×1K | **175,750** | 236,651 | 0.74x | FFI overhead |
| `concatenate` 2×100K | **1,924** | 2,385 | 0.81x | Alloc overhead |

#### B3. vs ndarray-ops (1 loss)

| Benchmark | ndarx | ndarray-ops | Ratio | Root Cause |
|-----------|------:|------:|------:|------------|
| `add` prealloc 1K | **122,001** | 271,167 | 0.45x | ndarray-ops uses pre-allocated typed arrays directly |

#### B4. vs mathjs (3 losses — mathjs is pure JS, no FFI)

| Benchmark | ndarx | mathjs | Ratio | Root Cause |
|-----------|------:|------:|------:|------------|
| `zeros` 1K | **148,378** | 275,547 | 0.54x | FFI overhead |
| `exp` 1K | **21,761** | 37,313 | 0.58x | FFI overhead |
| `sin` 1K | **24,196** | 26,960 | 0.90x | FFI overhead |

#### B5. vs numjs (2 losses)

| Benchmark | ndarx | numjs | Ratio | Root Cause |
|-----------|------:|------:|------:|------------|
| `array` from JS 1K | **67,519** | 460,289 | 0.15x | numjs wraps JS arrays directly |
| `copy()` 1K | **165,295** | 265,947 | 0.62x | numjs uses TypedArray.slice() |

#### B6. vs TensorFlow.js (1 loss)

| Benchmark | ndarx | tfjs | Ratio | Root Cause |
|-----------|------:|------:|------:|------------|
| `exp` 1K | **21,761** | 27,431 | 0.79x | Marginal |

---

## Root Cause Analysis

### The Dominant Bottleneck: FFI Round-Trip Cost

Across **all** loss categories, the single biggest factor is the JS↔Rust FFI boundary cost via NAPI-RS. Every ndarx operation pays:

1. **JS → NAPI argument marshalling** (~1–3µs): Convert JS values to Rust types
2. **Rust allocation** (~0.5–2µs): `Vec<u8>` for output buffer, even for small arrays
3. **NdArray construction** (~0.5–1µs): Wrap buffer + metadata in `CoreNdArray`
4. **NAPI → JS object wrapping** (~2–5µs): Construct the JS-visible `NdArray` wrapper
5. **GC pressure**: Short-lived output objects create garbage

**Total per-call overhead: ~5–12µs minimum.**

For a 1K-element `add` at ~1µs of actual compute, the overhead is 5–12× the useful work. This explains why:
- ndarx is **0.05×** NumPy at `add` 1K (overhead dominates)
- ndarx is **1.18×** NumPy at `add` 1M (compute dominates, overhead amortized)

NumPy's C extension boundary costs ~0.3–0.5µs per call — an order of magnitude less.

### Secondary Bottlenecks

| Bottleneck | Affected Areas | Severity |
|------------|---------------|----------|
| **No BLAS/LAPACK** | matmul, inv, solve, decompositions | 2–10× gap vs NumPy |
| **SIMD transcendental gap** | sin, cos, exp at all sizes | 2–4× gap |
| **SIMD min/max reduction gap** | min/max at 100K | 4× gap |
| **Fancy indexing is per-element** | take, paired fancy indexing | 20–40× gap |
| **FFT data marshalling** | fft/rfft at all sizes | 5–7× gap vs fft.js |
| **Sort algorithm gap** | sort at all sizes | 2–3× gap |
| **View ops cross FFI** | transpose, reshape, slice, getItem | 8–11× gap |

---

## Improvement Plan

### Phase 1: NdArrayLite as Default Return Type ✅ DONE
**Status: Fully implemented (changes.md #23)**

All sub-steps below are already shipped in the current codebase:

#### 1.1 View operations return NdArrayLite ✅ DONE
`NdArrayLite` in `js/ndarray-lite.ts` implements all view ops as pure-JS metadata operations:
- `.T` / `transposeAxes()` — stride reversal/permutation (line 339–416)
- `reshape()` — C-contiguous stride recalculation (line 377–408)
- `sliceAxis()` — offset + stride adjustment (line 552–581)
- `getItem()` — string-slice parsing + `_applySliceSpecs` (line 605–614)
- `indexAxis()` — dimension reduction (line 583–603)
- `swapAxes()` / `moveAxis()` / `broadcastTo()` — metadata-only (line 419–467)

#### 1.2 Creation functions return NdArrayLite for small float64 ✅ DONE
`js/loader.ts` lines 848–943:
- `zeros`, `ones`, `full`, `arange` all return `NdArrayLite` for float64 ≤ `JS_CREATION_THRESHOLD_BYTES` (65536 bytes = 8192 elements).

#### 1.3 `copy()` and `flatten()` fast paths ✅ DONE
`NdArrayLite.copy()` (line 469–474): uses `Float64Array.slice()` for contiguous, `copyStridedToContiguous` otherwise.
`NdArrayLite.flatten()` (line 536–540): same pattern.

#### 1.4 `astype()` JS fast path ✅ DONE
`NdArrayLite.astype()` (line 544–548): float64→float64 is `copy()`, non-float64 promotes to native.

#### 1.5 Auto-promotion safety net ✅ DONE
`js/loader.ts` lines 664–687: `_promoteArg` wraps every binding export to auto-promote NdArrayLite→native. Raw bindings (`__rawAdd` etc.) preserved for hot paths in `ufunc.ts` that handle promotion themselves.

**Remaining gap:** The benchmarks that motivated Phase 1 (view ops at 0.09–0.13× NumPy) are benchmarked against **native NdArray inputs**, not NdArrayLite inputs. The view operations are fast when the *source* is already NdArrayLite, but the benchmark creates arrays via native paths. The benchmarks need to be re-examined to confirm NdArrayLite is actually on the hot path for these numbers.

---

### Phase 2: JS-Side Small Ufunc Engine ✅ DONE
**Status: Fully implemented in `js/ufunc.ts`**

#### 2.1 Binary ufunc JS fast path ✅ DONE
`js/ufunc.ts` lines 199–206 (add), 261–268 (multiply), etc.:
- `getContiguousF64View()` extracts Float64Array from NdArrayLite or native
- JS loop `for (i) out[i] = av[i] + bv[i]` for size ≤ `JS_UFUNC_THRESHOLD_CHEAP` (8192)
- Result wrapped in `buildLiteFromF64()` → NdArrayLite, no FFI

#### 2.2 Binary ufunc prealloc JS fast path ✅ DONE
`tryBinaryIntoLite()` (line 158–171): writes directly into NdArrayLite `out.data`.

#### 2.3 Unary ufunc JS fast path ✅ DONE
`js/p2.ts` line 631–655: `tryFastUnaryF64()` handles `Math.sin`, `Math.exp`, etc. for contiguous float64 ≤ threshold.

#### 2.4 FMA / 2.5 Scalar broadcast — partial ⬜
FMA JS fast path not yet implemented. Scalar broadcast not yet implemented.
These are minor — FMA is niche and scalar broadcast has limited benchmark impact.

---

### Phase 3: Fancy Indexing Bulk Gather ✅ DONE
**Impact: 10–40× improvement on take/paired fancy indexing (3 loss cells)**
**Effort: Small–Medium (3–5 days)**
**Certainty: HIGH — the fix is mechanical, replacing per-element item() with bulk buffer read**

#### 3.1 Fix `get_item_paired_2d` in `src/lib.rs` ✅ DONE
**Root cause (verified):** `src/lib.rs` lines 454–475 calls `self.inner.item(&[r, c])` in a per-element loop. Each `item()` call decodes dtype, validates bounds, computes byte offset — massive overhead for 1K calls.

**Fix — direct buffer gather:**
```rust
// In src/lib.rs get_item_paired_2d():
let buf = self.inner.buffer();
let strides = self.inner.strides();  // byte strides
let offset = self.inner.offset();
let itemsize = self.inner.dtype().itemsize();

// Validate all indices first (one pass)
let mut norm_rows = Vec::with_capacity(rows.len());
let mut norm_cols = Vec::with_capacity(rows.len());
for i in 0..rows.len() {
    norm_rows.push(normalize_index(parse_js_integer_indexed(rows[i], "rows", i)?, shape[0])?);
    norm_cols.push(normalize_index(parse_js_integer_indexed(cols[i], "cols", i)?, shape[1])?);
}

// Bulk gather (one pass, direct byte-buffer access)
let mut out_buf = Vec::with_capacity(rows.len() * itemsize);
for i in 0..rows.len() {
    let byte_off = offset
        + norm_rows[i] as usize * strides[0] as usize
        + norm_cols[i] as usize * strides[1] as usize;
    out_buf.extend_from_slice(&buf[byte_off..byte_off + itemsize]);
}
```
This eliminates per-element `item()` overhead entirely. No algorithm change, just removing indirection.

**Expected wins:**
- `getItemPaired2d` 1K: 5.0K → ~80K+ ops/s (16×)

#### 3.2 Fix `take` in `crates/core/src/ndarray.rs` ✅ DONE
**Root cause (verified):** `ndarray.rs` lines 2199–2215 uses a general N-d index-mapping loop with `out_indices.clone()` and `byte_offset_for()` per element. For 1-D take on axis=0 of a contiguous array, this is massive overhead vs a simple gather.

**Fix — add contiguous-1D-axis0 fast path:**
```rust
// Fast path: contiguous source, take along axis 0
if self.is_c_contiguous() && axis == 0 && self.offset() == 0 {
    let inner_bytes = self.shape()[1..].iter().product::<usize>() * itemsize;
    let mut buffer = Vec::with_capacity(indices.len() * inner_bytes);
    for &idx in &norm_indices {
        let start = idx * inner_bytes;
        buffer.extend_from_slice(&self.buffer[start..start + inner_bytes]);
    }
    // Build output directly from buffer
}
```
Falls back to existing general path for non-contiguous or non-axis-0.

**Expected wins:**
- `take` 1K from 100K: 4.9K → ~100K+ ops/s (20×)

#### 3.3 `booleanMask` two-pass optimization ⬜
**Root cause:** The existing `boolean_mask` in core delegates to `CoreNdArray::boolean_mask`. The bottleneck is likely alloc + scan overhead rather than algorithmic.

**Fix — two-pass for contiguous float64:**
1. Count true elements (single pass over bool buffer — branchless popcount)
2. Pre-allocate exact output size
3. Gather matching elements (single pass)

For 1K elements this is marginal. **Deprioritize — only worth doing if the core implementation is doing something worse than two passes.**

**Expected wins:**
- `booleanMask` 50% 1K: 71K → ~120K+ ops/s (modest)

---

### Phase 4: Reduction Kernel Fixes ✅ DONE
**Impact: 2–4× improvement on min/max/mean reductions at 100K**
**Effort: Small (2–3 days)**
**Certainty: HIGH — the bugs are visible in the source code**

#### 4.1 Eliminate redundant NaN scan in SIMD min/max ✅ DONE
**Root cause (verified):** `crates/core/src/reduce.rs` lines 354–399 (`min_f64_nan_propagating_avx2`) ALREADY uses `_mm256_min_pd` — the old plan's claim that SIMD was missing was **wrong**. The actual bottleneck is the NaN epilogue:
```rust
// Line 396-398: FULL SECOND PASS over the entire slice!
if slice.iter().any(|v| v.is_nan()) {
    return f64::NAN;
}
```
This `.iter().any(is_nan)` traverses ALL 100K elements again after the SIMD loop. For a hot reduction, this **doubles** the work.

**Fix:** Track NaN during the SIMD loop itself. `_mm256_min_pd` propagates NaN on x86 when the second operand is NaN, but not the first. Use `_mm256_cmp_pd` with `_CMP_UNORD_Q` to detect NaN per-vector and set a flag:
```rust
let mut has_nan = false;
while i + 4 <= len {
    let v = _mm256_loadu_pd(slice.as_ptr().add(i));
    // Check for NaN: unordered compare (true if either is NaN)
    let nan_mask = _mm256_cmp_pd(v, v, _CMP_UNORD_Q);
    if _mm256_movemask_pd(nan_mask) != 0 { has_nan = true; }
    acc = _mm256_min_pd(acc, v);
    i += 4;
}
// ... horizontal reduce lanes ...
// Handle tail ...
if has_nan { return f64::NAN; }
```
Same fix for `max_f64_nan_propagating_avx2`, `min_f64_nan_propagating_sse2`, `max_f64_nan_propagating_sse2`, and the scalar fallbacks (replace `.iter().any()` with a flag set during the main loop).

**Expected wins:**
- `min` 100K: 11.4K → ~20K+ ops/s (near 2×)
- `max` 100K: 12.8K → ~22K+ ops/s (near 2×)

#### 4.2 Parallel reduction threshold tuning ✅ DONE
**Root cause:** `PARALLEL_UFUNC_MIN_ELEMS_CHEAP = 32768` in `ufunc.rs`. Reductions use the same thresholds. For sum/mean at 100K, Rayon overhead (~2–5µs) is small relative to compute, so parallelism helps. For min/max, the SIMD kernel is memory-bound so Rayon adds overhead without benefit at 100K.

**Fix:** Add `PARALLEL_REDUCE_MIN_ELEMS` constant separate from ufunc threshold. Profile at 50K, 100K, 500K to find the crossover. Likely 200K+ for min/max (memory-bound), 100K for sum/mean.

**Expected wins:** Modest (5–15%) for sum/mean at 100K if threshold is too high; avoids regression for min/max.

---

### Phase 5: FFT Remaining Overhead ✅ DONE
**Impact: 1.3–2× improvement on FFT allocations**
**Effort: Small (2–3 days)**
**Certainty: MEDIUM — the FFT fast paths are already quite good**

**Status check:** The FFT code already:
- Uses fft.js with instance caching (`p2.ts` `getFftJsCached`, line 5043–5061)
- Has JS Cooley-Tukey fallback for power-of-2 sizes (`fftCooleyTukey`, line 5133+)
- Returns NdArrayLite via `makeF64Array` (no FFI)
- Pre-allocates scratch buffers per instance

#### 5.1 Eliminate intermediate allocations in `fftJs1d` ✅ DONE
**Root cause:** `fftJs1d` (line 5063–5115) allocates two new `Float64Array(n)` for output on every call (lines 5099–5100: `outR`, `outI`), even though the fft.js output buffer is reusable.

**Fix:** Extend `FftJsCached` to include `outR: Float64Array` and `outI: Float64Array`:
```typescript
interface FftJsCached {
  inst: FftJsLike;
  input: Float64Array | number[];
  out: Float64Array | number[];
  outR: Float64Array;  // pre-allocated deinterleave buffer
  outI: Float64Array;  // pre-allocated deinterleave buffer
}
```
In `fftJs1d`, write into `c.outR` / `c.outI` instead of allocating. The caller (`fft()`) wraps in NdArrayLite which can share the buffer if marked as a view, avoiding `.slice()`.

**Expected wins:**
- `fft` 256: 57.5K → ~80K+ ops/s (modest — compute dominates at larger sizes)

#### 5.2 `rfftFftJs` avoid double slice ✅ DONE
`rfftFftJs` (line 5117–5126) calls `fftJs1d` then `.slice(0, outAxis)` on both real and imag. If we add an `outLen` parameter to `fftJs1d`, it can write only the first `outAxis` elements, avoiding the slice allocation.

---

### Phase 6: Sort & Concatenate FFI Bypass ✅ DONE
**Impact: 1.5–2× improvement on sort 1K, concatenate 1K**
**Effort: Small (1–2 days)**
**Certainty: HIGH — `Float64Array.sort()` is well-known to be fast**

#### 6.1 JS-side sort for NdArrayLite ✅ DONE
**Root cause:** The sort at 1K (0.36× NumPy) is dominated by FFI + allocation, NOT the sort algorithm. Rust already uses `sort_unstable_by(total_cmp)` which IS ipnsort (Rust ≥1.81) — the same class of algorithm as NumPy's introsort. The old plan's claim of "pdqsort vs introsort gap" was **wrong**.

**Fix:** In the sort wrapper, add a JS fast path:
```typescript
export function sort(a: NdArrayLike, axis?: number | null): NdArrayLike {
  // JS fast path: NdArrayLite, flat sort (axis=null or 1-D)
  if (isNdArrayLite(a) && (axis == null || a.ndim === 1)) {
    const lite = a as unknown as NdArrayLite;
    const src = lite.toF64TypedArray();
    const copy = src.slice();          // O(n) copy
    copy.sort();                        // V8's TimSort, ~O(n log n)
    return new NdArrayLite(copy, axis == null ? [copy.length] : Array.from(a.shape));
  }
  return nativeSort(ensureNative(a), axis ?? null);
}
```
`Float64Array.sort()` in V8 uses TimSort and avoids all FFI/NAPI overhead.

**NaN handling:** `Float64Array.sort()` sorts NaN to the end (same as NumPy/`total_cmp`). No semantic difference.

**Expected wins:**
- `sort` 1K: 52K → ~120K+ ops/s (NdArrayLite fast path)
- `sort` 100K/1M: no change (stays native — compute-bound, FFI amortized)

#### 6.2 Cumsum already done ✅
`NdArrayLite.cumsum()` (ndarray-lite.ts line 1036–1065) already computes cumsum in pure JS and returns NdArrayLite.

#### 6.3 Concatenate JS fast path for NdArrayLite ✅ DONE (was already implemented in api.ts)
**Root cause:** Current `concatenate` calls the native binding. For NdArrayLite inputs, this promotes to native (FFI cost) just to concatenate buffers.

**Fix:** In `js/p2.ts` `concatenate()`, add NdArrayLite fast path:
```typescript
// All inputs are contiguous float64 NdArrayLite, axis 0, 1-D:
const totalLen = inputs.reduce((s, a) => s + a.size, 0);
const out = new Float64Array(totalLen);
let offset = 0;
for (const a of inputs) {
  const src = (a as NdArrayLite).toF64View()!;
  out.set(src, offset);
  offset += src.length;
}
return new NdArrayLite(out, [totalLen]);
```
Only applies when all inputs are NdArrayLite, contiguous, float64, and axis=0.

**Expected wins:**
- `concatenate` 2×1K: 175K → ~350K+ ops/s

---

### Phase 7: Random Generation JS Fast Path ✅ DONE
**Impact: 1.5–2× improvement on small random arrays**
**Effort: Small (1–2 days)**
**Certainty: HIGH — `Math.random()` loop is known-fast for small sizes**

#### 7.1 JS-side `nextUniform()` + NdArrayLite for small arrays ✅ DONE
**Fix:** In the `rand` wrapper, for small float64 arrays (≤8192 elements):
```typescript
if (size <= 8192) {
  const out = new Float64Array(size);
  for (let i = 0; i < size; i++) out[i] = Math.random();
  return new NdArrayLite(out, Array.from(shape));
}
```
`Math.random()` in V8 uses xorshift128+ (~2ns/call). For 1K elements: ~2µs compute vs ~10µs FFI overhead.

**Note:** `Math.random()` is NOT cryptographically secure, same as NumPy's default PRNG. No semantic difference. Seeding is not supported (same limitation as the current native path).

**Expected wins:**
- `rand` 1K: 60K → ~100K+ ops/s

---

### ~~Phase 5 (OLD): BLAS/LAPACK Integration~~ — REMOVED
**Reason: High risk, low certainty (gambling)**

The original plan proposed linking OpenBLAS or MKL. This was removed because:
1. **Portability nightmare:** OpenBLAS/MKL binaries are platform-specific and dramatically increase package size (50–200MB per platform)
2. **Build complexity:** Requires Fortran toolchain or pre-built binaries, complicates CI for all 7 target triples
3. **npm distribution:** ndarx ships as npm packages; bundling BLAS breaks the lightweight value proposition
4. **Uncertain payoff:** The matmul gap (0.10–0.48× NumPy) is real, but the fix is disproportionately expensive vs the 4 affected benchmark cells
5. **Alternative:** The `matrixmultiply` crate already does cache-oblivious GEMM with AVX2 auto-vectorization. Further improvement requires BLAS or a custom AVX2 microkernel, which is a research project not a sure thing

If matmul performance becomes critical, consider a separate `@ndarx/blas` optional package that users can opt into. This is future work, not part of this plan.

---

## Phase Prioritization

| Phase | Impact | Cells | Effort | Certainty | Priority |
|-------|--------|-------|--------|-----------|----------|
| **Phase 1** (NdArrayLite) | ✅ DONE | — | — | — | — |
| **Phase 2** (JS ufuncs) | ✅ DONE | — | — | — | — |
| **Phase 3** (Fancy indexing gather) | ✅ DONE | — | — | — | — |
| **Phase 4** (Reduction NaN fix) | ✅ DONE | — | — | — | — |
| **Phase 5** (FFT alloc) | ✅ DONE | — | — | — | — |
| **Phase 6** (Sort/concat JS) | ✅ DONE | — | — | — | — |
| **Phase 7** (Random JS) | ✅ DONE | — | — | — | — |

**Recommended execution order:** Phase 3 → Phase 4 → Phase 6 → Phase 5 → Phase 7

Phase 3 has the highest impact (20–40× on the worst losses) with mechanical fixes. Phase 4 is a one-line fix class (remove redundant NaN scan). Phase 6 is trivial JS-side routing. Phase 5 is diminishing returns on an already-optimized FFT path. Phase 7 is a quick win.

**Total remaining effort: ~2 weeks.**

---

## Success Criteria

After full plan execution, re-run `node scripts/generate-compat-matrix.mjs --quiet --python-bin python` and compare:

| Metric | Current | Target |
|--------|---------|--------|
| Total ndarx losses | 72 | ≤55 |
| `take` 1K from 100K | 4.9K | ≥80K |
| `getItemPaired2d` 1K | 5.0K | ≥60K |
| `min` 100K | 11.4K | ≥20K |
| `max` 100K | 12.8K | ≥22K |
| `sort` 1K | 52K | ≥100K |
| `concatenate` 2×1K | 175K | ≥300K |

**Note on NumPy view-op losses:** The view/creation/ufunc losses vs NumPy at small sizes (0.05–0.13×) are fundamentally bounded by the NAPI FFI cost (~5–12µs per call). NdArrayLite eliminates this when the *source* is already NdArrayLite, but benchmarks that start from `ndarx.zeros()` now produce NdArrayLite and should see the improvement. If benchmarks still show losses, the issue is in the benchmark harness (measuring native-backed arrays, not NdArrayLite). This needs verification.

---

## Previous Improvement History (from changes.md)

Key lessons from past attempts:

1. **JS-side creation fast paths failed** (#18): NdArray construction still crossed FFI → **Fixed by NdArrayLite rollout (#23)**
2. **JS-side small ufunc fast paths failed** (#19): Same FFI construction cost → **Fixed by NdArrayLite + ufunc.ts JS loops**
3. **Cumsum zero-copy failed** (#20): Rust allocation overhead → **Fixed by NdArrayLite.cumsum() in JS**
4. **Concatenate JS fast path failed** (#21): Guard overhead + construction → **Partially addressed; full NdArrayLite-to-NdArrayLite path still needed (Phase 6.3)**
5. **FFT rewrite partial success** (#17): fft.js integration helped but data conversion overhead remains → **Mostly addressed; minor alloc optimization left (Phase 5)**
6. **NdArrayLite rollout** (#23): Infrastructure works; fft 256 improved 27K→75.5K → **Foundation complete**

**The recurring pattern: every failed optimization was blocked by FFI construction cost. NdArrayLite removed that blocker. The remaining wins are in Rust-side kernel fixes (Phase 3, 4) and JS-side routing for operations that still unnecessarily cross FFI (Phase 6, 7).**
