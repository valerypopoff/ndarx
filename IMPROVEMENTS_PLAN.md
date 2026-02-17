# ndarx Performance Improvement Plan (Revised)

## Executive Summary

ndarx loses **77 benchmark cells** across the compatibility matrix, with **54 losses to NumPy alone** (vs 32 wins). After detailed code-path tracing and verification, the losses fall into three distinct categories requiring different fixes:

1. **Small arrays (≤8K elements):** JS fast paths and NdArrayLite already execute with **0 FFI calls**. The gap vs NumPy is partly inherent benchmark-framework asymmetry (Vitest ~3-5μs/iter overhead vs Python timeit ~0.1μs/iter). The achievable ceiling is ~1.4x of raw Float64Array loops. Improvements come from reducing NdArrayLite construction overhead and eliminating unnecessary checks.

2. **Medium arrays (8K–100K):** Creation returns native NdArray (exceeds 65536-byte JS threshold), but ufunc dispatch makes **wasted FFI calls** — e.g., `add` at 100K calls `toF64View()` on both inputs (2 FFI calls), discards the results when size > 8192, then calls `nativeAdd` (3rd FFI call). Fix: skip speculative `toF64View` for native inputs above threshold, or raise creation threshold so more inputs stay NdArrayLite.

3. **Broken fast paths:** `cumsum` 100K at 159 ops/s (6.3ms for an O(n) scan that should take ~50μs) indicates the Rust contiguous fast path may not be triggering. Similarly, `take` and `concatenate` have extreme loss ratios suggesting kernel-level issues.

This plan targets verified root causes with pragmatic fixes, not speculative architectural overhauls.

---

## Loss Analysis

### Head-to-head breakdown (from compatibility-matrix.md)

| Competitor | ndarx Wins | ndarx Losses | Ties |
|---|---:|---:|---:|
| NumPy | 32 | **54** | 0 |
| fft.js | 0 | **6** | 0 |
| Float64Array loop | 11 | **5** | 1 |
| numjs | 18 | **4** | 0 |
| mathjs | 37 | **4** | 0 |
| TensorFlow.js | 39 | **3** | 0 |
| ndarray-ops | 5 | **1** | 0 |

### Worst loss categories by magnitude (ndarx vs NumPy)

| Category | Operation | Size | ndarx | NumPy | Ratio |
|---|---|---:|---:|---:|---:|
| Indexing | `take` | 1K indices | 7,790 | 223,588 | **28.7x** |
| Indexing | paired fancy `getItem` | 1K picks | 6,249 | 197,763 | **31.6x** |
| Cumsum | `cumsum` | 100K | 159 | 4,322 | **27.2x** |
| Concatenation | `concatenate` | 2×1K | 24,925 | 639,892 | **25.7x** |
| Ufunc | `add` alloc | 1K | 50,414 | 1,115,662 | **22.1x** |
| Ufunc | `multiply` | 1K | 55,033 | 1,112,459 | **20.2x** |
| Ufunc | `fma` | 1K | 25,907 | 509,677 | **19.7x** |
| Matmul | `matmul` | 64×64 | 3,317 | 64,535 | **19.5x** |
| Cumsum | `cumsum` | 1M | 15 | 266 | **17.7x** |
| Views | `copy()` | 1K | 171,277 | 1,767,717 | **10.3x** |
| Concatenation | `concatenate` | 2×100K | 204 | 2,166 | **10.6x** |
| Views | `getItem("::2")` | 100K | 509,010 | 5,368,681 | **10.5x** |
| Sort | `sort` | 100K | 101 | 997 | **9.9x** |
| Views | `astype` | 10K | 18,009 | 166,473 | **9.2x** |
| Ufunc | `add` alloc | 100K | 2,962 | 25,447 | **8.6x** |
| Ufunc | `multiply` | 100K | 3,056 | 25,615 | **8.4x** |

### Losses to pure-JS competitors (most embarrassing)

| Competitor | Operation | Size | ndarx | Competitor | Ratio |
|---|---|---:|---:|---:|---:|
| Float64Array | `cumsum` | 100K | 159 | 4,176 | **26.3x** |
| Float64Array | `concatenate` | 2×1K | 24,925 | 235,590 | **9.5x** |
| numjs | `array` from JS | 1K | 76,654 | 474,041 | **6.2x** |
| fft.js | `rfft` | 256-pt | 51,613 | 448,088 | **8.7x** |
| ndarray-ops | `add` prealloc | 1K | 120,314 | 192,581 | **1.6x** |
| mathjs | `exp` | 1K | 18,738 | 42,443 | **2.3x** |

### Where ndarx already wins (protect these)

- **Large reductions**: `sum` 1M (8,082 vs NumPy 1,290 = 6.3x win), `min`/`max` 1M+ (1.6–2.5x wins)
- **Decompositions**: `svd` 64×64 (2,277 vs NumPy 795 = 2.9x win), `solve` 64×64 (29,721 vs 28,864)
- **All JS competitors** at medium-large sizes for ufuncs, reductions, linalg
- **Large FFT**: competitive at large sizes (wins vs NumPy at 1M+ ufuncs)

---

## Root Cause Analysis (Verified via Code-Path Tracing)

### Finding 1: add 1K is already 100% JS — 0 FFI calls

Verified call path for `add(arange(1000), arange(1000))`:
- `arange(1000)` → 8000 bytes ≤ `JS_CREATION_THRESHOLD_BYTES` (65536) → returns **NdArrayLite** (`loader.ts:868`)
- `add(a, b)` in `ufunc.ts` → `getContiguousF64View(a)` → `NdArrayLite.toF64View()` → pure JS `data.subarray()` — **no FFI**
- Both views succeed, length 1000 ≤ `JS_UFUNC_THRESHOLD_CHEAP` (8192) → JS loop executes
- Result: `new Float64Array(1000)` + JS add loop + `new NdArrayLite(out, shape)` — **0 FFI calls total**

Yet performance is only 50K ops/s (20μs). Raw Float64Array pre-alloc loop gets 70K ops/s (14.3μs). **The gap is only 1.4x** — mostly from `Float64Array` allocation + `NdArrayLite` construction + `trackArenaResult` + dispatch overhead.

**Implication:** The original Phase 1 ("Typed External Buffer Return from Rust") cannot help at 1K because Rust is never called. Targets of ≥150K ops/s are unrealistic when the raw JS baseline is 70K.

### Finding 2: add 100K makes 2 wasted FFI calls

Verified call path for `add(arange(100000), arange(100000))`:
- `arange(100000)` → 800,000 bytes > 65,536 → returns **native NdArray** (`loader.ts:872`)
- `add(a, b)` in `ufunc.ts`:
  1. `getContiguousF64View(a)` → calls native `a.toF64View()` = **FFI call #1** (NAPI method, clones Arc, creates Float64Array::with_external_data)
  2. `getContiguousF64View(b)` → calls native `b.toF64View()` = **FFI call #2**
  3. Both succeed but `100000 > JS_UFUNC_THRESHOLD_CHEAP (8192)` → views discarded
  4. Falls to `nativeAdd(ensureNativeUfunc(a), ensureNativeUfunc(b))` = **FFI call #3**
- **Result: 3 FFI calls where 1 would suffice.** The 2 speculative `toF64View` calls are pure waste for native inputs above the JS threshold.

### Finding 3: concat 2×1K JS fast path already exists and runs

Verified: `concatenate([arange(1000), arange(1000)])` — both inputs are NdArrayLite (8KB < 65536). The JS fast path in `api.ts:568-605` executes with `Float64Array.set()` and returns NdArrayLite. **0 FFI calls.** Yet only 25K ops/s vs Float64Array manual at 236K (9.5x gap). The gap is from dispatch overhead + `getContiguousF64View` checks + `Array.from(shape)` + `Object.freeze()` in NdArrayLite constructor.

**Implication:** The original Phase 4b ("JS-side NdArrayLite fast path for concat") already exists. The fix is to reduce construction overhead, not add a missing fast path.

### Finding 4: cumsum 100K — native path, likely fast-path miss

`cumsum(arange(100000))`: input is native NdArray (800KB > 65536). Calls `a.cumsum()` → Rust NAPI method → `stats.rs` `cumsum_flat_contiguous`. At 159 ops/s = 6.3ms, this is **125x slower than the expected ~50μs** for O(n) scan. The Rust contiguous fast path exists and looks correct (`stats.rs:128-257`), but 6.3ms strongly suggests it is NOT being hit, falling back to the generic per-element iteration path. NdArrayLite already has a JS cumsum implementation (`ndarray-lite.ts:1036-1065`) but it only runs for NdArrayLite inputs (which 100K is not).

### Finding 5: Benchmark framework asymmetry inflates NumPy ratios at small sizes

NumPy benchmarks use Python `time.perf_counter()` with tight batch loops (warmup=8, then batch of `reps` iterations measured together). Per-iteration overhead: ~0.05-0.1μs. JS Vitest bench: ~3-5μs per-iteration overhead. For operations taking <5μs compute, this means:
- NumPy apparent throughput inflated by up to 10-30x at small sizes
- The "22x loss" for add 1K is partly genuine overhead, partly measurement artifact
- This does NOT affect the cross-JS-library comparisons (all use same Vitest framework)

### What actually needs fixing (priority order)

1. **cumsum 100K fast-path miss** — 125x regression from expected; likely a bug, not architecture
2. **Wasted FFI calls** in ufunc.ts for medium-size native inputs — simple guard fix
3. **Raise NdArrayLite creation threshold** so more inputs (up to ~64K elements) stay in JS fast-path land
4. **NdArrayLite construction overhead** — `Object.freeze()`, `Array.from()`, `cStrides()` add up
5. **FFT wrapping overhead** — fft.js results go through native NdArray construction unnecessarily
6. **take/fancy-indexing kernel** — per-element generic path needs contiguous fast path

---

## Improvement Plan

### Phase 1: Quick Wins — Fix Wasted FFI + Cumsum Bug + Dispatch Guard
**Target: Eliminate verified bugs and waste; highest ROI with minimal code changes**

#### 1a: Eliminate wasted `toF64View` FFI calls in ufunc dispatch — ✅ DONE

**Problem (verified):** In `ufunc.ts`, `add`/`multiply`/etc. call `getContiguousF64View(a)` and `getContiguousF64View(b)` before checking size. For native NdArray inputs above `JS_UFUNC_THRESHOLD_CHEAP` (8192), this makes 2 FFI calls to `toF64View()` (each clones an Arc, creates Float64Array::with_external_data in `src/lib.rs:634-662`), then discards both views and calls `nativeAdd` — a 3rd FFI call. **2 of 3 FFI calls are wasted.**

**Fix:** Check `a.size` before calling `getContiguousF64View`. For native inputs, `a.size` is a cached NAPI getter. One-line guard:
```typescript
// In ufunc.ts add/multiply/subtract/divide, before getContiguousF64View:
if (a.size <= JS_UFUNC_THRESHOLD_CHEAP) {
  const av = getContiguousF64View(a);
  const bv = getContiguousF64View(b);
  if (av && bv && av.length === bv.length) { /* JS fast path */ }
}
```

**Files:** `js/ufunc.ts` — ~10 lines changed per ufunc function
**Expected impact:** `add` 100K: 2,962 → ~4,000-5,000 ops/s (eliminate 2 wasted FFI round-trips)

#### 1b: Diagnose and fix cumsum 100K fast-path miss — ✅ DONE

**Problem (verified):** `cumsum(arange(100000))` = 159 ops/s = 6.3ms. The Rust contiguous fast path in `stats.rs:128` is O(n) and should take ~50μs. This is **125x slower than expected**, strongly indicating the fast path is not being hit.

**Investigation steps:**
1. Add a temporary log/counter in `stats.rs` `cumsum_flat_contiguous` to confirm it's reached
2. Check if the benchmark input (from `arange(100000)` native) passes the contiguity/dtype checks
3. If not reached, trace which code path is actually taken and fix the guard conditions

**Fix:** Depends on investigation. Most likely scenarios:
- Input fails an `is_c_contiguous()` or dtype check → fix the guard
- The NAPI `cumsum` method doesn't call `cumsum_flat_contiguous` for the flat (axis=null) case → route it correctly

**Files:** `crates/core/src/stats.rs`, possibly `src/lib.rs` cumsum NAPI binding
**Expected impact:** cumsum 100K: 159 → ~2,000-4,000 ops/s (20-25x improvement)

#### 1c: Reduce NdArrayLite construction overhead for existing JS fast paths — ✅ DONE

**Problem (verified):** concat 2×1K and add 1K already use JS fast paths with 0 FFI, but NdArrayLite construction adds measurable overhead via `Object.freeze()`, `Array.from(shape)`, `cStrides()`.

**Fix:** Optimize hot NdArrayLite construction:
- Skip `Object.freeze()` on shape/strides for internal construction (use a fast internal constructor)
- Cache `cStrides` for common 1-D case (strides = `[1]`)
- Avoid `Array.from(shape)` when shape is already a plain array

**Files:** `js/ndarray-lite.ts` — modify constructor, add fast internal factory
**Expected impact:** concat 2×1K: 25K → ~40-60K ops/s; add 1K: 50K → ~60-65K ops/s

---

### Phase 2: Raise NdArrayLite Threshold + Fill Coverage Gaps — ✅ DONE
**Target: Keep more operations in the JS fast-path tier; avoid unnecessary native promotion**

**What already exists (verified):**
- NdArrayLite has JS implementations for: `cumsum`, `cumprod`, `reshape`, `transpose`, `flatten`, `copy`, `sliceAxis`, `getItem` (basic), `sort` (1-D), `sumAll`, `meanAll`, `minAll`, `maxAll`, `toF64View`, `toF64Array`
- Creation (`zeros`, `ones`, `arange`) returns NdArrayLite for float64 when ≤ `JS_CREATION_THRESHOLD_BYTES` (65536 = 8192 elements)
- Ufunc JS fast path handles contiguous float64 ≤ `JS_UFUNC_THRESHOLD_CHEAP` (8192 elements)
- Concat JS fast path handles axis-0 contiguous float64 ≤ `JS_CONCAT_THRESHOLD_ELEMENTS` (16384)

**Problem:** The 65536-byte creation threshold (8192 float64 elements) means `arange(10000)` already returns a native NdArray, forcing all subsequent operations through FFI. Many benchmark sizes (10K, 100K) exceed this threshold. If the threshold were raised, more inputs would stay as NdArrayLite and benefit from JS fast paths.

**Solution:**
1. **Raise `JS_CREATION_THRESHOLD_BYTES`** from 65536 to ~524288 (64K elements). This keeps `arange(N)` as NdArrayLite for N ≤ 65536, covering the 10K and most medium benchmarks. The ufunc JS threshold should also be raised to match.
2. **Raise `JS_UFUNC_THRESHOLD_CHEAP`** from 8192 to ~65536. With larger NdArrayLite inputs, the JS loop is still competitive up to ~64K elements where the V8 JIT optimizes typed array loops well.
3. **Audit NdArrayLite method coverage**: ensure all operations benchmarked in the compatibility matrix have NdArrayLite implementations that return NdArrayLite (not force `toNative()`).

**Risks:**
- Larger NdArrayLite threshold means more JS-loop compute vs native SIMD. For sizes 8K-64K, JS loops are ~2-3x slower than Rust AVX2 for the compute itself, but avoiding FFI overhead (~5-8μs) makes JS faster net at these sizes.
- Must benchmark the crossover point carefully to find the optimal threshold.

**Files:** `js/loader.ts` (thresholds), `js/ufunc.ts` (ufunc threshold), `js/api.ts` (concat threshold)
**Expected impact:**
- `add` 10K: would use JS fast path instead of FFI → ~2x improvement
- `cumsum` up to 64K: would use NdArrayLite JS path → ~20x improvement over native at that size
- More benchmark cells flip from native path (slow due to FFI) to JS path (fast)

---

### Phase 3: Kernel-Level Fixes for Extreme Loss Operations
**Target: Fix take, fancy indexing, and sort — operations with 10-30x losses suggesting kernel bugs**

#### 3a: Take / Fancy Indexing — contiguous f64 fast path — ✅ DONE

`take` at 7,790 ops/s for 1K indices from 100K source is 128μs/call. The current `ndarray.rs:take` uses `normalize_index` per element and copies via the generic N-D path. For the common contiguous float64 1-D case:

**Fix:** Add a typed fast path in `ndarray.rs:take`:
```rust
if self.is_c_contiguous() && self.dtype() == DType::Float64 && axis == 0 && self.ndim() == 1 {
    let src = try_as_f64(self.buffer(), self.offset(), self.size()).unwrap();
    let mut out = pool::take_f64_buffer_uninit(indices.len());
    for (i, &idx) in indices.iter().enumerate() {
        let ni = normalize_index(idx, src.len())?;
        out[i] = src[ni];
    }
    return Ok(/* wrap out */);
}
```

Also add NdArrayLite JS fast path for when both source and indices are NdArrayLite.

**Files:** `crates/core/src/ndarray.rs`, `js/ndarray-lite.ts`
**Expected impact:** take 1K: 7,790 → ~50-80K ops/s

#### 3b: Paired fancy indexing — ✅ DONE

Same root cause as take — generic per-element path. Fix by adding a contiguous 2-D fast path that gathers (row, col) pairs directly from the underlying buffer.

**Files:** `crates/core/src/ndarray.rs` (fancy indexing path)
**Expected impact:** paired fancy 1K: 6,249 → ~30-50K ops/s

#### 3c: Sort performance audit — ✅ DONE

`sort` 1K at 38K ops/s and 100K at 101 ops/s. NdArrayLite has a JS sort fast path (`ndarray-lite.ts`) that uses `Float64Array.sort()`. Verify it's being hit for 1K inputs. For 100K native inputs, the Rust sort kernel should be fast — investigate if there's a similar fast-path miss as cumsum.

**Files:** `js/api.ts` (sort dispatch), `crates/core/src/` (sort kernel)
**Expected impact:** sort 100K: 101 → ~500+ ops/s if fast path is fixed

---

### Phase 4: FFT Gap Closure (0W/6L vs fft.js) — ✅ DONE
**Target: Close the gap with fft.js from 4-9x to <2x**

ndarx already delegates to fft.js for power-of-2 sizes, but wraps the result through NdArray construction. The 4-9x gap is pure wrapping overhead.

**Fix:** Return fft.js results directly as NdArrayLite (two Float64Arrays for real/imag) without going through native NdArray construction:
1. In `js/p2.ts`, when fft.js is used, return `{ real: NdArrayLite, imag: NdArrayLite }` directly.
2. Skip the `fromFloat64Array` FFI call for output construction.

**Expected impact:**
- `fft` 256: 75K → ~200-300K ops/s
- `rfft` 256: 52K → ~250-400K ops/s
- Total fft.js losses: 6 → 0-2

---

### Phase 5: View/Copy Operation Overhead Reduction — ✅ DONE
**Target: 2–3x improvement on transpose/reshape/slice/copy at small sizes**

View operations (transpose, reshape, sliceAxis) are 6-10x slower than NumPy because creating a view still crosses FFI to construct an NdArray with adjusted strides.

**Fix:** For NdArrayLite inputs, perform view operations entirely in JS:
- `reshape`: just validate shape compatibility and create new NdArrayLite with same data + new shape/strides
- `transpose`: create new NdArrayLite with permuted strides
- `sliceAxis`: create new NdArrayLite with adjusted offset/shape/strides
- `copy()`: `Float64Array.slice()` → new NdArrayLite

These are already partially implemented in NdArrayLite but may not be hit in benchmarks if inputs come from native.

**Key change:** Ensure that `zeros`/`arange`/`array` creation returns NdArrayLite (Phase 2), so subsequent view operations stay in JS.

**Expected impact:**
- `transpose` 100×100: 688K → ~2-3M ops/s
- `reshape` 10K: 518K → ~2-3M ops/s
- `copy()` 1K: 171K → ~500K-1M ops/s

---

### Phase 6: Matmul via BLAS Binding (longer term) — ⏳ DEFERRED
**Target: Close the 5–20x gap with NumPy for matrix operations**

NumPy uses OpenBLAS/MKL for matmul. ndarx uses the `matrixmultiply` crate which is cache-oblivious but not BLAS-competitive for medium matrices.

**Fix (longer term):**
1. Add optional BLAS linkage (OpenBLAS) as a cargo feature
2. Route `matmul` through BLAS `dgemm` when available
3. Keep `matrixmultiply` as fallback for non-BLAS builds

This is lower priority since matmul at 64×64 still beats all JS competitors. Target this after Phases 1-5.

**Expected impact:**
- `matmul` 64×64: 3,317 → ~30-50K ops/s
- `matmul` 256×256: 590 → ~2-3K ops/s

---

## Implementation Order and Dependencies

```
Phase 1 (Quick Wins: FFI guard + cumsum bug + NdArrayLite overhead)
  ↓                    ← MUST DO FIRST, highest ROI, minimal code
Phase 2 (Raise thresholds)             ← Expands JS fast-path coverage
  ↓
Phase 3 (Kernel fixes: take/fancy/sort) ← Can parallel with Phase 2
Phase 4 (FFT gap closure)              ← Independent, can do anytime
  ↓
Phase 5 (View/Copy overhead)           ← Benefits from Phase 2 threshold raise
  ↓
Phase 6 (BLAS matmul)                  ← Lowest priority, largest change
```

## Success Criteria (Realistic Targets)

Targets below account for benchmark-framework asymmetry (Finding 5). Small-array targets are set relative to the raw Float64Array loop baseline (~70K ops/s at 1K), not the inflated NumPy numbers.

| Metric | Current | Target | Phase |
|---|---:|---:|---|
| Total losses | 77 | ≤ 55 | All |
| NumPy losses | 54 | ≤ 40 | All |
| `add` 1K (alloc) | 50,414 | ≥ 60,000 | Phase 1c |
| `add` 100K | 2,962 | ≥ 5,000 | Phase 1a |
| `cumsum` 100K | 159 | ≥ 2,000 | Phase 1b |
| `cumsum` 1M | 15 | ≥ 200 | Phase 1b |
| `concatenate` 2×1K | 24,925 | ≥ 50,000 | Phase 1c |
| `take` 1K indices | 7,790 | ≥ 50,000 | Phase 3a |
| `sort` 100K | 101 | ≥ 500 | Phase 3c |
| `fft` 256 | 74,651 | ≥ 200,000 | Phase 4 |
| `rfft` 256 | 51,613 | ≥ 250,000 | Phase 4 |
| fft.js losses | 6 | ≤ 2 | Phase 4 |
| Float64Array losses | 5 | ≤ 2 | Phases 1+2 |

## Regression Guards

- **Large array wins must be preserved**: sum/min/max at 1M+, SVD/solve 64×64+, all-JS-competitor wins at medium+ sizes
- **Run full `npm run test:ci` after each phase** to catch correctness regressions
- **Run `node scripts/generate-compat-matrix.mjs --fst` after each phase** to verify no loss count increase
- **NdArrayLite ↔ native interop must remain seamless**: any NdArrayLite can be passed to any native op via auto-promotion; any native result can be used anywhere

## What Was Already Tried (from changes.md) and Why This Plan Differs

| Prior Attempt | Why It Failed | This Plan's Approach |
|---|---|---|
| #18: JS creation fast paths | `fromFloat64Array` FFI still needed | Creation already returns NdArrayLite ≤8K elements; Phase 2 raises threshold to 64K |
| #19: JS ufunc fast paths | Result construction overhead; `toNative()` on next op | JS fast paths already work at ≤8K (verified). Fix: reduce NdArrayLite construction cost (1c), raise threshold (Phase 2) |
| #21: JS concat fast path | Guard overhead + NdArray construction dominated | Concat JS fast path already exists and runs (Finding 3). Fix: reduce NdArrayLite overhead (1c) |
| #23: NdArrayLite rollout | Partial coverage; many ops still force `toNative()` | Phase 2 raises thresholds so more operations stay in NdArrayLite. Phase 1a prevents wasted FFI for native inputs |

**Key insight from verification:** The JS fast paths are working correctly — the problem is (a) they only cover arrays ≤8K elements, (b) NdArrayLite construction overhead erodes their benefit, (c) some native kernels (cumsum, sort) have fast-path misses causing 100x+ regressions, and (d) ufunc dispatch wastes FFI calls on medium arrays. This plan fixes each verified root cause directly.