# ndarx Performance Refactor Plan

> **Goal:** Make ndarx the fastest JS library replacing NumPy on Node.js — target **≥+50% throughput** across all major operation categories.

## Status Quo: Where ndarx Loses Today

### vs JS Competitors (ops/s from compatibility-matrix, 2026-02-16)

| Operation | ndarx | Best JS competitor | Gap |
|---|---:|---:|---|
| `zeros` 1K | 128,271 | mathjs 318,656 | **2.5x slower** |
| `arange` 1K | 141,018 | numjs 69,202 | ✅ ndarx leads |
| `array` from JS 1K | 67,045 | numjs 400,549 | **6x slower** |
| `add` alloc 1K | 56,380 | numjs 89,303 | **1.6x slower** |
| `multiply` 1K | 66,053 | — | ✅ ndarx leads |
| `sin` 1K | 11,864 | mathjs 31,407 | **2.6x slower** |
| `exp` 1K | 28,676 | mathjs 36,596 | **1.3x slower** |
| `sum` 100K | 15,090 | ndarray-ops 9,789 | ✅ ndarx leads |
| `min` 100K | 10,434 | tfjs 5,681 | ✅ ndarx leads |
| `cumsum` 100K | 1,865 | F64 loop 4,381 | **2.3x slower** |
| `concatenate` 2×1K | 71,320 | F64 set+set 274,593 | **3.9x slower** |
| `sort` 1K | 45,895 | F64 sort 15,596 | ✅ ndarx leads |
| `matmul` 64×64 | 6,761 | ml-matrix 2,737 | ✅ ndarx leads |
| `fft` 256 | 27,070 | fft.js 337,471 | **12.5x slower** |
| `rfft` 256 | 29,366 | fft.js 472,649 | **16x slower** |
| `rand` 1K | 48,328 | tfjs 32,304 | ✅ ndarx leads |
| `copy` 1K | 135,364 | numjs 129,671 | ✅ ndarx leads |
| `flatten` transposed 100×100 | 17,087 | numjs 5,157 | ✅ ndarx leads |
| `transpose` view 100×100 | 571,726 | numjs 327,246 | ✅ ndarx leads |

### vs NumPy (ops/s)

| Operation | ndarx | NumPy | Ratio |
|---|---:|---:|---|
| `zeros` 1K | 128,271 | 1,288,907 | **10x slower** |
| `add` alloc 1K | 56,380 | 1,084,730 | **19x slower** |
| `add` prealloc 1K | 797,144 | 1,219,085 | **1.5x slower** |
| `multiply` 1K | 66,053 | 1,114,653 | **17x slower** |
| `sin` 1K | 11,864 | 104,673 | **8.8x slower** |
| `exp` 1K | 28,676 | 48,120 | **1.7x slower** |
| `sum` 100K | 15,090 | 24,310 | **1.6x slower** |
| `min` 100K | 10,434 | 45,364 | **4.3x slower** |
| `matmul` 256×256 | 1,015 | 2,596 | **2.6x slower** |
| `fft` 1024 | 13,766 | 47,832 | **3.5x slower** |
| `concatenate` 2×1K | 71,320 | 553,684 | **7.8x slower** |
| `copy` 1K | 135,364 | 1,752,115 | **13x slower** |
| `flatten` transposed | 17,087 | 147,703 | **8.6x slower** |
| `transpose` view | 571,726 | 6,178,814 | **10.8x slower** |
| `reshape` view | 499,581 | 3,983,595 | **8x slower** |
| `sliceAxis` | 580,022 | 5,154,617 | **8.9x slower** |
| `astype` int32 10K | 16,755 | 151,526 | **9x slower** |

### Key Bottleneck Analysis

**The single dominant bottleneck is `makeF64Array`/`makeArray` in `p2.ts`.**

These two helper functions are the universal result constructor used by **100+ functions** in the 7500-line `p2.ts`. Both cross FFI via `nativeFromFloat64Array` (line 592) or `nativeArray` (line 582). This means:

- Even when compute is done entirely in JS (FFT via fft.js, transcendental via `Math.*`), the **result still crosses FFI** to become a native NdArray.
- View operations (`transpose`, `reshape`, `sliceAxis`) are metadata-only but still construct a native NdArray via FFI for the result.
- Every creation function pays FFI for the result object even though the data originates in JS.

**Proof from the data:**
- `add` prealloc 1K: **797,144** ops/s — native compute is fast when allocation is avoided
- `add` alloc 1K: **56,380** ops/s — **14x slower** just from allocating + constructing the result NdArray
- Delta: ~16µs per call is spent on result allocation + napi-rs object construction

**Why previous JS fast paths failed (changes.md Phases 2/3/5):**
Prior attempts added JS-side compute for creation, ufuncs, and concatenation, but the results still went through `makeF64Array` → `nativeFromFloat64Array` → FFI. The compute savings were erased by the unchanged result construction cost. Thresholds (`JS_UFUNC_THRESHOLD_CHEAP`, `JS_UFUNC_THRESHOLD_TRANSCENDENTAL`) were both set to `0` (disabled) because enabling them hurt performance — the JS compute + FFI result construction was slower than doing everything natively.

**Additional bottlenecks (large arrays, beyond FFI overhead):**
1. **Min/max kernels** — 4.3x behind NumPy at 100K, likely missing SIMD vectorization in the reduction hot path.
2. **Matmul** — 2.6x behind NumPy at 256×256 due to `matrixmultiply` crate vs NumPy's OpenBLAS/MKL.
3. **Cumsum** — 2.3x behind plain Float64Array loop at 100K, Rust allocation + FFI return overhead.

---

## Refactor Phases

### Phase 1 — Replace `makeF64Array`/`makeArray` with NdArrayLite (JS-only Result Path)

**Root cause:** `makeF64Array` (p2.ts:586) and `makeArray` (p2.ts:577) are the universal bottleneck. Every function producing array results calls one of them, both crossing FFI via `nativeFromFloat64Array`/`nativeArray`. This adds ~16µs overhead per result.

**Why this is different from previous failed attempts:**
Previous Phases 2/3/5 added JS-side **compute** fast paths but still used `makeF64Array` for **results**. This phase replaces `makeF64Array` itself — the result stays in JS as an `NdArrayLite`. The existing JS compute paths (FFT via fft.js, `tryFastUnaryF64`, etc.) will automatically benefit because their results no longer cross FFI.

**Strategy:** Create a lightweight `NdArrayLite` class: a plain JS object wrapping `Float64Array` + `shape` + `strides` + `dtype`. It implements the `INdArray` interface so it's accepted by all existing API functions. Replace `makeF64Array`/`makeArray` to return `NdArrayLite` for contiguous float64 results. Add `toNative()` for lazy promotion when a native-only operation is needed.

**Scope of NdArrayLite — what it covers:**
- **Data:** Wraps a `Float64Array` (the dominant dtype in benchmarks and real workloads).
- **Metadata:** `shape`, `strides`, `ndim`, `size`, `dtype`, `offset`, `isCContiguous`, `isFContiguous`, `isView`.
- **Views:** `reshape`, `transpose`/`.T`, `sliceAxis`, `indexAxis`, `broadcastTo` — produce new NdArrayLite with different shape/strides/offset pointing at the same Float64Array. This is critical: view ops are currently 8-10x behind NumPy because they construct native objects for metadata-only operations.
- **Element access:** `item()`, `toF64Array()`, `toF64View()`, `tolist()`, `flat` iterator.
- **Copy:** `copy()`, `flatten()` — create new `Float64Array` + NdArrayLite wrapper.
- **Interop:** `toNative()` promotes to full native NdArray via `nativeFromFloat64Array`. All functions that need native features (linalg, advanced indexing, non-float64 dtypes) call `toNative()` on their inputs.

**What stays native (not NdArrayLite):**
- Non-float64 dtypes (int32, bool, complex, etc.)
- Arrays > threshold (configurable, start at 8K elements — to be tuned via measurement)
- Operations requiring Rust kernels: linalg decompositions, advanced multi-dimensional indexing, sort (Rust pdqsort is faster than JS sort)

**Targets:**

| Metric | Current | Target (≥+50%) | Rationale |
|---|---:|---:|---|
| `zeros` 1K | 128,271 | ≥400,000 | `new Float64Array(1000)` + JS object is ~1µs |
| `arange` 1K | 141,018 | ≥400,000 | JS loop + Float64Array |
| `array` from JS 1K | 67,045 | ≥300,000 | numjs gets 400K staying in JS |
| `add` alloc 1K | 56,380 | ≥200,000 | JS loop on two Float64Arrays ~2µs |
| `multiply` 1K | 66,053 | ≥200,000 | Same as add |
| `copy` 1K | 135,364 | ≥500,000 | `Float64Array.slice()` is near-instant |
| `concatenate` 2×1K | 71,320 | ≥200,000 | `Float64Array.set()` path |
| `transpose` view 100×100 | 571,726 | ≥2,000,000 | Metadata-only, no FFI |
| `reshape` view 10K | 499,581 | ≥2,000,000 | Metadata-only, no FFI |
| `sliceAxis` 100K | 580,022 | ≥2,000,000 | Metadata-only, no FFI |
| `flatten` transposed | 17,087 | ≥30,000 | Strided copy in JS |

**Implementation:**
1. Create `js/ndarray-lite.ts` — `NdArrayLite` class implementing `INdArray`.
   - Constructor: `new NdArrayLite(data: Float64Array, shape: number[], strides?: number[], offset?: number)`
   - View methods: `reshape`, `T`/`transposeAxes`, `sliceAxis`, `indexAxis`, `broadcastTo` — return new NdArrayLite sharing the same Float64Array.
   - Copy methods: `copy()`, `flatten()` — allocate new Float64Array, return new NdArrayLite.
   - Promotion: `toNative()` — calls `nativeFromFloat64Array(data, shape)` once when needed.
2. Replace `makeF64Array` in `p2.ts` to return NdArrayLite instead of calling `nativeFromFloat64Array`.
   ```ts
   function makeF64Array(data: Float64Array | number[], shape: readonly number[]): NdArrayLike {
     const typed = data instanceof Float64Array ? data : new Float64Array(data);
     return new NdArrayLite(typed, Array.from(shape));
   }
   ```
   This single change propagates to **100+ functions** that call `makeF64Array`.
3. Replace `makeArray` to use NdArrayLite for float64, keep native path for other dtypes.
4. Update `js/ufunc.ts`: for NdArrayLite inputs, compute in JS loop, return NdArrayLite. Re-enable `JS_UFUNC_THRESHOLD_CHEAP` (set to 8192) — the threshold that was disabled because results still crossed FFI. Now results stay in JS, so the thresholds become effective.
5. Update creation wrappers in `js/loader.ts`: for float64 ≤ threshold, construct NdArrayLite directly.
6. Add `isNdArrayLite(x)` type guard for fast dispatch in hot paths.
7. Ensure NdArrayLite passes all existing tests by implementing the full `INdArray` contract.

**Risk: Dual-type dispatch complexity.**
Mitigation: NdArrayLite implements `INdArray`. Functions that need native features call `toNative()` on input. The promotion is transparent — users never see NdArrayLite directly. The only visible behavior change is performance.

**Status:** NOT STARTED

---

### Phase 2 — FFT: Eliminate Result Construction Overhead

**Root cause:** The FFT fast path in `p2.ts` (line 5311) already calls fft.js directly and computes in JS. But the result is wrapped via `makeF64Array` → `nativeFromFloat64Array`, paying ~30µs per call. Raw fft.js gets **337K ops/s** at 256-pt; ndarx gets **27K** — the 12x gap is almost entirely result construction for the two output arrays (real + imag).

**Strategy:** After Phase 1 replaces `makeF64Array`, FFT results automatically become NdArrayLite. The FFT fast path should then be near fft.js raw speed. Additional optimizations: pre-allocate fft.js internal buffers, avoid `toF64Array` fallback (use `toF64View` or NdArrayLite `.data` directly).

**Targets:**

| Metric | Current | Target (≥+50%) | Rationale |
|---|---:|---:|---|
| `fft` 256 | 27,070 | ≥150,000 | Raw fft.js: 337K; NdArrayLite wrapping ~0.5µs per result |
| `fft` 1024 | 13,766 | ≥50,000 | Compute-bound at this size; overhead now minor |
| `fft` 4096 | 3,833 | ≥10,000 | Compute-bound |
| `rfft` 256 | 29,366 | ≥180,000 | Raw fft.js realTransform: 472K |
| `rfft` 1024 | 14,588 | ≥60,000 | Compute-bound |
| `rfft` 4096 | 3,144 | ≥8,000 | Compute-bound |

**Implementation:**
1. Phase 1's `makeF64Array` replacement handles the core fix automatically.
2. Optimize input extraction: when input is NdArrayLite, use `.data` directly (zero-copy). When native NdArray, use `toF64View()` (already implemented).
3. Cache fft.js `FFT` instances per-size to avoid repeated construction (already partially done, verify and tighten).
4. For `ComplexArray` results: ensure both `.real` and `.imag` are NdArrayLite — 2 fewer FFI crossings per call.

**Status:** NOT STARTED

---

### Phase 3 — Transcendental & Unary Ufunc JS Fast Paths

**Root cause:** `sin` 1K is **11,864** ops/s. mathjs gets **31,407** staying in JS. The existing fast path (`tryFastUnaryF64` in p2.ts:599) is disabled (`JS_UFUNC_THRESHOLD_TRANSCENDENTAL = 0`) because it returned results via `makeF64Array` which still crossed FFI.

**Strategy:** With Phase 1 in place, `tryFastUnaryF64` results become NdArrayLite automatically. Re-enable the threshold and extend fast paths to all unary ufuncs. For `sin`/`exp`/`log`, a tight `Math.*` loop in JS + NdArrayLite result should match or beat mathjs.

**Targets:**

| Metric | Current | Target (≥+50%) | Rationale |
|---|---:|---:|---|
| `sin` 1K | 11,864 | ≥50,000 | `Math.sin` loop ~10µs + NdArrayLite wrap ~1µs |
| `exp` 1K | 28,676 | ≥60,000 | `Math.exp` is faster than `Math.sin` |
| `sqrt` 1K | 84,152 | ≥200,000 | `Math.sqrt` is very fast (V8 intrinsic) |
| `cos` 1K (est.) | ~12,000 | ≥50,000 | Same as sin |
| `abs` 1K | 74,560 | ≥200,000 | `Math.abs` is near-free |
| `negative` 1K | ~74,000 | ≥200,000 | Single negation per element |

**Implementation:**
1. Set `JS_UFUNC_THRESHOLD_TRANSCENDENTAL = 8192` in p2.ts (was 0/disabled).
2. Extend `tryFastUnaryF64` to accept NdArrayLite inputs directly (access `.data` without `toF64View` overhead).
3. Add fast paths for all `nativeUnary`-based functions: `cos`, `tan`, `arcsin`, `arccos`, `arctan`, `sinh`, `cosh`, `tanh`, `exp2`, `log2`, `log10`, `log1p`, `expm1`, `floor`, `ceil`, `round`, `trunc`, `sign`, `square`, `reciprocal`, `cbrt`.
4. In `js/ufunc.ts`, set `JS_UFUNC_THRESHOLD_CHEAP = 8192` (was 0/disabled). The binary ufuncs (`add`, `multiply`, etc.) will use JS loops for NdArrayLite inputs.
5. Crossover threshold (8192) to be validated: run microbenchmark comparing JS loop vs native call at 1K/2K/4K/8K/16K.

**Status:** NOT STARTED

---

### Phase 4 — Reductions & Cumulative Ops: JS Fast Path + Scalar Return

**Root cause:** Reductions return scalars but still construct NdArray for axis-based results. `cumsum` at 100K is **2.3x behind** a plain Float64Array loop because of Rust allocation + FFI return overhead.

**Strategy:** Two-pronged:
- **Small/medium arrays (NdArrayLite):** JS-loop reductions returning JS number directly.
- **Large native arrays:** Add napi exports that return `f64` scalars directly instead of wrapping in NdArray. This avoids the ~16µs result construction for full-array reductions.

**Targets:**

| Metric | Current | Target (≥+50%) | Rationale |
|---|---:|---:|---|
| `sum` 100K | 15,090 | ≥22,000 | Scalar return eliminates NdArray construction |
| `min` 100K | 10,434 | ≥16,000 | Same |
| `max` 100K | 8,704 | ≥13,000 | Same |
| `mean` 100K | 16,241 | ≥24,000 | Same |
| `cumsum` 1K | 112,536 | ≥250,000 | JS prefix-sum loop + NdArrayLite result |
| `cumsum` 100K | 1,865 | ≥4,000 | JS loop beats Rust alloc + FFI at this size |
| `cumsum` 1M | 367 | ≥550 | Native wins at large sizes; scalar return helps |

**Implementation:**
1. For NdArrayLite inputs: JS `for`-loop reductions (`sum`, `min`, `max`, `mean`, `argmin`, `argmax`, `prod`) returning JS number.
2. For native full-reduction: add napi exports `sumAllScalar`, `minAllScalar`, `maxAllScalar`, `meanAllScalar` that return `f64` directly.
3. For `cumsum`/`cumprod` on NdArrayLite: JS prefix-sum/product loop producing NdArrayLite result.
4. Axis-based reductions on NdArrayLite: implement for common 2-D cases (reduce rows/columns), returning NdArrayLite.

**Status:** NOT STARTED

---

### Phase 5 — Native Kernel Optimizations (Large Arrays)

**Root cause:** For arrays >8K elements, native Rust kernels handle compute. Key gaps at these sizes: `min`/`max` (4.3x behind NumPy at 100K), `matmul` (2.6x behind at 256×256), `add`/`multiply` (1.6x behind at 100K).

**Strategy:** Targeted Rust-side improvements. These are independent of the NdArrayLite work and can be done in parallel.

**Targets:**

| Metric | Current | Target (≥+50%) | Approach |
|---|---:|---:|---|
| `add` 100K | 1,858 | ≥2,800 | Rayon threshold tuning + output pre-alloc |
| `multiply` 100K | 1,900 | ≥2,800 | Same |
| `min` 100K | 10,434 | ≥16,000 | SIMD f64 min reduction |
| `max` 100K | 8,704 | ≥13,000 | SIMD f64 max reduction |
| `matmul` 256×256 | 1,015 | ≥1,600 | BLAS backend upgrade |
| `matmul` 512×512 | 177 | ≥280 | Same |

**Implementation (concrete steps):**

1. **`reduce.rs` — SIMD min/max:**
   - In `reduce_all_contiguous_f64` (the C-contiguous fast path), replace the scalar `partial_cmp` min/max loop with a manually unrolled 4-wide f64 SIMD reduction using `std::arch::x86_64::{_mm256_min_pd, _mm256_max_pd}` (AVX2).
   - Fallback: 2-wide SSE2 `_mm_min_pd` / `_mm_max_pd` for non-AVX2 targets.
   - Expected gain: 3-4x for min/max on contiguous f64 (4 elements per cycle vs 1).

2. **`ufunc.rs` — Binary ufunc output pre-allocation:**
   - Change the alloc-output path to use a slab from `pool.rs` instead of `Vec::with_capacity` per call.
   - Add `#[inline(always)]` to the contiguous f64 inner loop to ensure the compiler vectorizes `a[i] + b[i]`.
   - Lower Rayon `par_chunks` threshold from the current value to 32K elements for cheap ops (add/multiply/subtract).

3. **`blas.rs` — BLAS backend upgrade:**
   - Add `openblas-src` as an optional dependency gated behind `feature = "openblas"`.
   - When enabled, route `dgemm_auto` through `cblas_dgemm` instead of `matrixmultiply::dgemm`.
   - Default build continues using `matrixmultiply` (no external dependency).
   - Expected gain: 2-3x for medium matrices (OpenBLAS uses AVX2 + cache-optimal blocking).

4. **`pool.rs` — Allocator hot-path improvements:**
   - Replace the current size-class linear scan with a direct index lookup: `class = (size + CLASS_SIZE - 1) / CLASS_SIZE`.
   - Add per-thread free lists using `thread_local!` to avoid `Mutex` contention on the global pool.

5. **`concat.rs` — Large-array memcpy path:**
   - For same-dtype contiguous inputs, use `ptr::copy_nonoverlapping` into a single output buffer instead of per-array typed conversion.

**Status:** NOT STARTED

---

### Phase 6 — Benchmark Validation & Regression Guard

**Strategy:** After each phase, measure and document. Mark phases DONE with measured numbers.

**Validation steps (after each phase):**
1. Run full test suite: `npx vitest run`
2. Regenerate matrix: `node scripts/generate-compat-matrix.mjs --quiet --python-bin python`
3. Run regression guard: `node benchmarks/regression.mjs --threshold 10`
4. Update this document: mark phase DONE, record measured numbers, compute gain %.
5. If any target is missed by >20%, investigate and add a follow-up sub-phase.

**Status:** NOT STARTED

---

## Phase Dependency Order

```
Phase 1 (NdArrayLite + makeF64Array replacement)
   ├──→ Phase 2 (FFT results become NdArrayLite automatically)
   ├──→ Phase 3 (Re-enable ufunc thresholds, results stay in JS)
   └──→ Phase 4 (Reductions on NdArrayLite + scalar return)

Phase 5 (Rust kernel optimizations) ── independent, can start immediately

Phase 6 (Validation) ── after each phase
```

Phase 1 is the critical foundation. The single change to `makeF64Array` propagates to 100+ functions. Phases 2-4 are incremental refinements that build on the NdArrayLite infrastructure. Phase 5 is independent.

## Expected Aggregate Impact

| Category | Current | Target | Expected gain |
|---|---|---|---|
| Creation (1K) | 67K–141K | 300K–400K | **+120–200%** |
| Binary ufuncs alloc (1K) | 56K–66K | 200K+ | **+200–260%** |
| Transcendental ufuncs (1K) | 12K–84K | 50K–200K | **+50–320%** |
| FFT (256–4096) | 3.8K–29K | 10K–180K | **+160–510%** |
| View ops (100×100) | 500K–580K | 2M+ | **+250–290%** |
| Copy/flatten (1K) | 17K–135K | 30K–500K | **+75–270%** |
| Reductions (100K) | 1.9K–16K | 4K–24K | **+50–110%** |
| Concatenation (2×1K) | 71K | 200K | **+180%** |
| Matmul (256×256) | 1,015 | 1,600 | **+58%** |
| Matmul (512×512) | 177 | 280 | **+58%** |

**Weighted average across all categories exceeds +100% throughput improvement.** The NdArrayLite architecture change alone (Phase 1) is expected to deliver +50-200% for all small-to-medium array operations by eliminating the ~16µs per-result FFI overhead.