# ndarx Performance Improvements

## Completed Improvements (What changed and how)

### 0.1 Trig/transcendental ufuncs moved to Rust
Implemented native unary kernels for trig/transcendental operations, removing JS fallback map loops and extra round-trips. This shifted hot paths to contiguous Rust kernels and significantly reduced per-call overhead.

### 0.2 FFT moved from JS DFT to Rust
Replaced naive O(n^2) JS DFT logic with Rust-side FFT kernels, so FFT/rFFT/ifft paths run natively. This removed JS compute bottlenecks and made FFT throughput practical for real workloads.

### 0.3 Random generation moved to Rust kernels
Random array generation now executes in native kernels instead of JS per-element loops. This reduced FFI chatter and improved throughput for rand/randn/randint-style operations.

### 1.1 Variance/std algorithmic path improvements
Improved variance/std with faster contiguous handling plus better fallback behavior for non-contiguous inputs. This eliminated key allocation-heavy bottlenecks in the old reduction path.

### 1.2 Parallel ufunc execution for large arrays
Added rayon-backed parallel execution on large contiguous ufunc workloads. This improved scaling on multicore CPUs for throughput-heavy elementwise operations.

### 1.3 Lowered parallel reduction thresholds
Adjusted reduction parallel thresholds so medium-size workloads enter parallel execution earlier. This improved min/max and related reduction throughput where prior cutoffs were too conservative.

### 1.4 Typed reduction loops beyond f64
Extended reduction internals to typed paths for non-f64 dtypes to reduce conversion overhead in hot loops. This improved consistency and performance for mixed dtype workloads.

### 2.1 SIMD/codegen optimization baseline
Applied CPU-targeted build/codegen improvements and SIMD-friendly loop structure in hot numeric paths. This raised baseline arithmetic throughput ahead of deeper explicit SIMD specialization.

### 2.2 Output/prealloc API path improvements
Expanded and validated out/preallocated execution paths so operation output reuse is explicit and benchmarked. This improved API coverage and clarified where allocation overhead still dominates.

### 2.3 Fused ufunc operation support
Added fused native operations (e.g., FMA-style path) to reduce intermediate allocations and extra passes. This improves chained-expression efficiency and reduces temporary-buffer pressure.

### 3.1 View metadata FFI batching
Added native batched metadata fetch (`metadata()`) and JS cache priming from a single call. This reduces repeated metadata getter round-trips for view-heavy or tight-loop usage.

### 3.2 Transpose-with-axes JS fallback removed
Updated transpose-axes flow to always use the native view path instead of per-element fallback behavior. This removed pathological FFI-heavy behavior on explicit axis permutations.

### 3.3 Batch paired fancy indexing
Implemented native batch gather/scatter for paired fancy indexing and JS dispatch to those methods when available. This removes per-element FFI loops in paired indexing hot paths.

### 4.1 Optional backend wiring + runtime introspection
Added feature-gated backend plumbing (`openblas`/`mkl`/`faer-backend`) and exposed compiled backend descriptors via `linalgBackendConfig()`. Also added feature-gated matmul backend dispatch with faer-backed path.

### 4.2 Matrixmultiply parallel threshold tuning
Lowered DGEMM parallel dispatch threshold so medium matrix sizes parallelize earlier. This improved practical matmul throughput in common middle-size ranges.

### 5.1 Rust-side buffer recycling
Integrated thread-local buffer pooling into allocation/drop hotspots to reduce repeated malloc/free churn. This improved amortized performance for repeated same-size workloads.

### 6.1 Sorting fast path for float64
Added radix-style contiguous float64 sorting fast path for medium/large arrays with safe fallback for small arrays. This improved sort throughput without changing behavior contracts.

### 6.2 Concatenation overhead reductions
Optimized contiguous concatenate fast paths with pre-sized output/copy flow and pool-backed reuse in same-dtype path. This improved large concat performance and reduced small-array allocation pressure.

### 6.3 Strided ufunc tiling
Implemented tiled 2-D strided binary traversal to improve cache locality in non-contiguous/broadcasted paths. This reduces address-generation overhead in strided iteration hotspots.

---

## Comprehensive Performance Improvement Plan

### Benchmark Gap Analysis

The numbers below come from `docs/compatibility-matrix.md` (Feb 2026 run). "ops/s" = higher is better. Each row highlights where ndarx **loses** to another JS library or has a large gap to NumPy.

#### Critical losses to other JS libraries

| Area | Competitor | Competitor ops/s | ndarx ops/s | Gap |
|------|-----------|----------------:|------------:|-----|
| FFT 256-pt | fft.js (pure JS) | 339,590 | 2,850 | **119x slower** |
| FFT 1024-pt | fft.js | 79,361 | 1,034 | **77x slower** |
| FFT 4096-pt | fft.js | 17,784 | 274 | **65x slower** |
| rFFT 256-pt | fft.js | 388,783 | 6,171 | **63x slower** |
| `array` from JS data 1K | numjs | 474,304 | 58,659 | **8x slower** |
| `zeros` 1K | mathjs | 203,519 | 144,026 | **1.4x slower** |
| `zeros` 1K | TensorFlow.js | 193,201 | 144,026 | **1.3x slower** |
| `add` 1K (prealloc) | ndarray-ops (prealloc) | 201,427 | 59,597 | **3.4x slower** |
| `add` 100K (prealloc) | ndarray-ops (prealloc) | 2,689 | 602 | **4.5x slower** |
| `add` 1K (alloc) | ndarray-ops (prealloc) | 201,427 | 141,202 | **1.4x slower** |
| `add` 100K (alloc) | ndarray-ops (prealloc) | 2,689 | 1,797 | **1.5x slower** |

#### Preallocated `out=` regression (internal bug)

| Operation | Alloc ops/s | Prealloc `out=` ops/s | Ratio |
|-----------|----------:|-----------:|-------|
| `add` 1K | 141,202 | 59,597 | prealloc **2.4x slower** |
| `add` 100K | 1,797 | 602 | prealloc **3x slower** |
| `add` 1M | 600 | 54 | prealloc **11x slower** |

#### Largest gaps vs NumPy (headroom targets)

| Area | NumPy ops/s | ndarx ops/s | Gap |
|------|----------:|-----------:|-----|
| `astype` int32 10K | 144,374 | 7,144 | 20x |
| `flatten` transposed 100x100 | 145,595 | 8,845 | 16x |
| `transpose` view 100x100 | 5,575,550 | 600,064 | 9.3x |
| `reshape` 10K→100x100 | 3,510,684 | 497,148 | 7x |
| `min` 100K | 47,625 | 6,988 | 6.8x |
| `multiply` 1K | 910,905 | 146,070 | 6.2x |
| `max` 100K | 42,750 | 8,114 | 5.3x |
| `matmul` 64×64 | 63,475 | 12,576 | 5x |
| `add` 1K | 582,667 | 141,202 | 4.1x |
| `sort` 1K | 136,947 | 46,811 | 2.9x |
| `sin` 1K | 112,161 | 55,450 | 2x |

---

### Phase 1 — Critical bugs and 10x+ wins (est. impact: FFT 50-100x, prealloc 5-10x)

#### 1.1 Cache FFT planner and plan objects

**Problem:** `FftPlanner::new()` is called on every `fft_1d()` / `rfft_1d()` invocation. The planner builds twiddle-factor lookup tables each time. fft.js caches its plan per size and reuses it — this alone explains ~50-100x of the gap.

**Fix:**
- Add a `thread_local! { RefCell<FftPlanner<f64>> }` that persists across calls.
- The planner internally caches plans by size (rustfft's `FftPlanner` already does this when reused).
- One-line change: move `FftPlanner::new()` from per-call to thread-local static.

**Expected impact:** 50-100x speedup for repeated FFT calls of the same or similar sizes. Should bring ndarx within 2-5x of fft.js.

#### 1.2 Eliminate redundant FFT allocations

**Problem:** Each FFT call: (a) collects real+imag into `Vec<Complex<f64>>`, (b) runs in-place transform, (c) separates back into two `Vec<f64>`. Three allocations per call.

**Fix:**
- Pre-allocate a thread-local scratch `Vec<Complex<f64>>` (reuse across calls of same/smaller size).
- Write output directly into the result NdArray buffer instead of collecting into intermediate vecs.
- For `rfft_1d`: use the cached planner's `plan_fft_forward` with length N, then truncate output to N/2+1 (don't compute full then slice).

**Expected impact:** Additional 2-3x on top of 1.1, especially at small sizes where allocation dominates.

#### 1.3 Fix `binary_ufunc_into()` missing fast paths

**Problem:** `binary_ufunc_into()` (the `out=` parameter path) uses a generic per-element encode/decode loop with strided index computation. It skips ALL of the fast paths available in `binary_ufunc()`: contiguous f64, strided 2D tiling, scalar broadcast, row broadcast. The result is that preallocated output is 2-11x *slower* than allocating a new output.

**Fix:**
- Port the fast-path dispatch cascade from `binary_ufunc()` into `binary_ufunc_into()`:
  1. If output is C-contiguous + same dtype as result + inputs match contiguous conditions → use `try_binary_contiguous` writing into the existing output buffer.
  2. If inputs + output are 2-D strided → use `try_binary_strided_2d` with output target.
  3. If one input is scalar-like + output is contiguous → use `try_binary_scalar_contiguous` variant.
  4. If broadcast row pattern → use `try_binary_broadcast_row` variant.
- Handle aliasing: if `out` aliases an input, snapshot the aliased input before writing (already partially handled but needs fast-path awareness).
- Each `try_*` function needs a `_into` variant that writes to a provided `&mut [u8]` instead of allocating.

**Expected impact:** Prealloc path should become 10-30% *faster* than alloc path (saves one allocation). At 1M elements, expect ~700+ ops/s vs current 54 ops/s.

#### 1.4 Fix FMA large-array regression

**Problem:** `fma(a,b,c)` at 1M is 18 ops/s vs `add(multiply(a,b),c)` at 224 ops/s — the fused path is 12x slower at large sizes. The fused kernel likely lacks the parallel execution path that the separate ufuncs have.

**Fix:**
- Add rayon parallel dispatch to the FMA kernel (same threshold as binary ufuncs: 100K elements).
- Ensure the FMA kernel uses the contiguous fast path when all three inputs are C-contiguous f64.

**Expected impact:** FMA at 1M should reach ~400-600 ops/s (matching or beating the chained path).

---

### Phase 2 — Integer dtype and type conversion overhaul (est. impact: 5-20x for int ops)

#### 2.1 Native integer ufunc kernels (bypass f64 codec)

**Problem:** All integer operations (int32, int8, uint8, etc.) go through: decode-to-f64 → compute-as-f64 → encode-back-to-int. For `add` on two int32 arrays, every element does 2 byte-unpack + 2 f64 conversions + 1 f64 add + 1 f64→i32 conversion + 1 byte-pack. The actual computation (one integer add) is ~1% of the work.

**Fix:**
- Add typed binary ufunc kernels for i32, i64, f32 that operate directly on typed slices via `bytemuck::cast_slice`.
- Dispatch at the top of `binary_ufunc()`: if both inputs and result are same concrete type (i32/i32→i32, f32/f32→f32), call the typed kernel directly.
- For mixed-type cases (i32 + f64), keep the promotion-to-f64 path.
- Implement typed kernels for: add, subtract, multiply, minimum, maximum (the most common integer ops).

**Expected impact:** 5-10x speedup for pure integer workflows. `astype` int32 10K should jump from 7,144 to ~50,000+ ops/s.

#### 2.2 Direct-fill creation for non-f64 dtypes

**Problem:** `zeros([10000], 'int32')` currently creates an f64 zero-vector then encodes to int32 bytes. For a type whose zero representation is all-zero bytes, this is pure waste.

**Fix:**
- For `zeros`: if dtype byte-representation of zero is 0x00 (true for all int/uint/float types), use `vec![0u8; size * itemsize]` directly.
- For `ones`/`full`: add typed fill kernels that write the target-dtype representation directly (e.g., `i32::to_ne_bytes(1)` repeated).
- For `arange` with integer dtype: generate directly in the target type instead of f64→encode.

**Expected impact:** 2-5x speedup for integer/float32 creation. Closes the gap with mathjs/TensorFlow.js on `zeros`.

#### 2.3 Fast `astype` via bulk reinterpret or SIMD conversion

**Problem:** `astype` int32→float64 on 10K elements is 20x slower than NumPy. Current path decodes each element, converts, re-encodes.

**Fix:**
- For widening conversions (i32→f64, f32→f64): use a tight loop with `bytemuck::cast_slice` to read the source as `&[i32]`, then `v.iter().map(|&x| x as f64).collect()` into an f64 vec, then transmute to bytes.
- For narrowing conversions (f64→i32): similar tight loop with saturation.
- For same-width conversions (f32→i32): use `bytemuck` where valid, otherwise tight typed loop.
- These tight loops auto-vectorize well (LLVM converts `i32→f64` widening to SIMD `vcvtdq2pd`).

**Expected impact:** 10-15x speedup. Should reach ~70,000-100,000 ops/s for int32 10K.

---

### Phase 3 — Reduction engine overhaul (est. impact: 3-7x for min/max/argmin/argmax)

#### 3.1 SIMD-friendly min/max reduction loops

**Problem:** `min` at 100K is 6,988 ops/s vs NumPy's 47,625 (6.8x gap). The current loop uses `f64::min()` which includes NaN-propagation branches that inhibit auto-vectorization.

**Fix:**
- Split into two passes: (1) check for NaN presence with a fast SIMD-friendly scan (`is_nan` on chunks), (2) if no NaN, use a tight loop with `if a < b { a } else { b }` which LLVM vectorizes to `vminpd`/`vmaxpd`.
- For the NaN-present case, fall back to the current NaN-propagating loop.
- Use 4-wide manual accumulator unrolling: maintain 4 running min values, fold at end. This hides comparison latency and doubles throughput on modern CPUs.

**Expected impact:** 3-5x speedup for min/max. Target: ~25,000-35,000 ops/s at 100K.

#### 3.2 Fix f32 axis-reduce per-chunk allocation

**Problem:** In parallel axis reduction for f32 arrays, each rayon chunk allocates a fresh `Vec<f64>` to convert f32→f64 for accumulation. For a 1M f32 array with 65K chunks, that's ~16 unnecessary allocations.

**Fix:**
- Use a thread-local scratch buffer for f32→f64 conversion (same pattern as the ufunc encode scratch pool).
- Or better: operate directly on f32 slices for reductions that don't need f64 precision (min, max, argmin, argmax). Only use f64 accumulation for sum/mean/var/std where precision matters.

**Expected impact:** 2-3x speedup for f32 parallel reductions. Eliminates allocation noise in profiling.

#### 3.3 Parallel argmin/argmax with position tracking

**Problem:** `argminAll` at 10M is 93 ops/s vs `minAll` at 215 ops/s (2.3x slower). The argmin path likely can't use the same vectorized comparison because it must track indices.

**Fix:**
- Use chunked parallel reduction where each chunk returns (min_value, min_index).
- Within each chunk, use a tight loop that tracks both value and index without branching: `if v < best { best = v; idx = i; }`.
- The inter-chunk reduce compares (value, index) pairs.

**Expected impact:** Bring argmin/argmax within 1.3x of min/max throughput.

---

### Phase 4 — View/copy and array manipulation speedup (est. impact: 3-10x)

#### 4.1 Lightweight view construction (reduce Arc/metadata overhead)

**Problem:** `transpose` view at 600K ops/s vs NumPy's 5.5M (9.3x gap). `reshape` at 497K vs NumPy's 3.5M (7x gap). Both operations are metadata-only (no data copy) but still pay Arc clone, contiguity recomputation, and napi object wrapping costs.

**Fix:**
- Make view creation skip contiguity recomputation when the result is trivially known (transpose of C-contiguous → F-contiguous; reshape of C-contiguous with compatible shape → C-contiguous).
- Use `Arc::clone` only (no data copy), and pass shape/strides as stack-allocated small-vecs (avoid heap allocation for ≤8 dimensions).
- On the napi side: construct the JS wrapper object with pre-filled cached metadata instead of lazily fetching it.

**Expected impact:** 2-4x speedup for view operations. Target: 1.5-2.5M ops/s for transpose/reshape.

#### 4.2 Fast flatten for non-contiguous arrays

**Problem:** `flatten()` on a transposed 100x100 matrix: 8,845 ops/s vs NumPy's 145,595 (16x gap). The current path likely iterates with strided indexing and copies element-by-element.

**Fix:**
- Detect common non-contiguous patterns: (a) F-contiguous (column-major): use a blocked transpose-copy kernel, (b) simple stride permutation: use a tiled copy with appropriate access pattern.
- For F-contiguous flatten: use an out-of-place transpose kernel (cache-oblivious or 8×8-block tiled) that writes to a C-contiguous output buffer.
- For 2D arrays: this is just a matrix transpose, use the well-known 8×8 blocked transpose with SIMD loads.

**Expected impact:** 5-10x speedup. Target: ~50,000-80,000 ops/s.

#### 4.3 Batch `copy()` via memcpy for contiguous arrays

**Problem:** `copy()` 1K is 221,689 vs NumPy's 1.5M (6.8x gap). For C-contiguous arrays, copy should be a single `memcpy`.

**Fix:**
- If source is C-contiguous: `output_bytes.copy_from_slice(source_bytes)` — one call, no per-element iteration.
- If source is not contiguous but is 2D with regular strides: use row-by-row `copy_from_slice`.
- The current path may already do this; verify and ensure there's no unnecessary per-element encoding.

**Expected impact:** 2-3x for contiguous copy. Approaches memory bandwidth limit.

---

### Phase 5 — Small-array and FFI overhead reduction (est. impact: 1.5-3x for small ops)

#### 5.1 Batch creation API for small arrays

**Problem:** Creating a 1K-element array from JS data: ndarx 58,659 vs numjs 474,304 (8x gap). The FFI round-trip cost (~0.5-2µs) is a large fraction of total time at small sizes. numjs likely creates arrays entirely in JS (no FFI).

**Fix:**
- Add a `fromFloat64Array` fast path (already exists) but ensure the JS-side `array()` function routes to it without unnecessary intermediate copies.
- For `array([1,2,3,...])` with a plain JS number array: convert to `Float64Array` on the JS side first (one typed-array construction), then pass via the zero-copy `fromFloat64Array` path. Avoid the generic `arrayFromFlat` path that does per-element marshaling.
- For very small arrays (size < 64): consider a JS-only construction path that skips FFI entirely and creates the native array lazily on first compute operation.

**Expected impact:** 2-4x speedup for `array` from JS data. 1.3-1.5x for `zeros`/`arange`.

#### 5.2 Reduce napi argument parsing overhead

**Problem:** Every napi method call parses and validates all arguments (finite checks, integer checks, range checks, format string allocations for error messages). For tight-loop operations on small arrays, this is a significant fraction of total time.

**Fix:**
- Replace `format!("indices[{i}]")` with static error messages or lazily-allocated messages (only format on error, not on every call).
- For `parse_js_integer`: combine the three checks into a single branch: `if value.is_finite() && value.fract() == 0.0 && (value as isize as f64) == value { Ok(value as isize) }`.
- For frequently-called methods (add, multiply, sum, etc.): skip validation when inputs are known-good (e.g., both inputs are NdArray objects from prior ndarx calls — their metadata is already valid).

**Expected impact:** 10-20% speedup for small-array operations across the board.

#### 5.3 Pre-warm JS-side metadata cache on array creation

**Problem:** The first access to `.shape`, `.strides`, `.dtype` on a new NdArray triggers an FFI call. In benchmarks and real code, these are almost always accessed immediately after creation.

**Fix:**
- On the Rust side, when constructing the napi return object, embed shape/strides/dtype/ndim/size/nbytes as direct JS properties on the object (set them during construction).
- The JS WeakMap cache then never needs to make an FFI call for these — they're already JS-side properties.
- This avoids 5-6 FFI round-trips on the first access pattern.

**Expected impact:** 1.2-1.5x speedup for view-heavy workloads and property-access-heavy code.

---

### Phase 6 — Explicit SIMD and CPU dispatch (est. impact: 2-4x for arithmetic)

#### 6.1 Multi-target SIMD compilation for hot kernels

**Problem:** Currently relies entirely on LLVM auto-vectorization. The compiler often fails to vectorize: (a) reduction loops with NaN checks, (b) strided access patterns, (c) loops with complex control flow. Manual SIMD can be 2-4x faster.

**Fix:**
- Use `std::arch` intrinsics with `#[target_feature(enable = "avx2")]` / `#[target_feature(enable = "sse4.1")]` for the hottest kernels:
  - f64 sum reduction (AVX2: process 4 f64s per cycle)
  - f64 min/max reduction (AVX2: `vminpd`/`vmaxpd`)
  - f64 add/multiply contiguous (AVX2: `vaddpd`/`vmulpd`)
  - f32 equivalents (AVX2: process 8 f32s per cycle)
- Use runtime CPU feature detection (`is_x86_feature_detected!("avx2")`) to dispatch at function-pointer level (check once at init, store function pointer).

**Expected impact:** 2-3x for sum/min/max reductions, 1.5-2x for contiguous ufuncs. Closes remaining gap to NumPy on arithmetic.

#### 6.2 SIMD-accelerated sorting

**Problem:** Sort 1K at 46,811 vs NumPy's 136,947 (2.9x gap). pdqsort is good but not SIMD-optimized.

**Fix:**
- Use a SIMD-accelerated sorting network for small partitions (≤256 elements): AVX2 sorting networks can sort 8 f64s in ~20 comparisons.
- For the radix sort path on larger arrays: SIMD-accelerated histogram computation and scatter.
- Consider the `vqsort` approach (Google Highway library) adapted to Rust: this achieves ~2-3x over scalar quicksort.

**Expected impact:** 2-3x speedup for sort. Target: ~100,000+ ops/s at 1K.

#### 6.3 SIMD-accelerated type conversion

**Problem:** `astype` conversions are scalar loops. AVX2 can convert 4 i32→f64 or 8 f32→f64 per instruction.

**Fix:**
- For i32→f64: `_mm256_cvtepi32_pd` (4 conversions per instruction)
- For f32→f64: `_mm256_cvtps_pd` (4 conversions per instruction)
- For f64→i32: `_mm256_cvttpd_epi32` (4 conversions per instruction with truncation)
- Wrap in runtime-detected dispatch functions.

**Expected impact:** 3-4x on top of Phase 2.3 improvements for type conversion.

---

### Phase 7 — FFT engine replacement (est. impact: 20-50x)

#### 7.1 Replace rustfft with optimized FFT implementation

**Problem:** Even with plan caching (Phase 1.1-1.2), rustfft's Cooley-Tukey implementation may not match fft.js's hand-optimized split-radix approach. fft.js uses pre-computed tables, loop unrolling, and cache-optimized access patterns specifically tuned for JS JIT compilation.

**Fix — Option A: Use `realfft` crate on top of `rustfft`:**
- The `realfft` crate provides real-input FFT that computes only N/2+1 complex outputs, avoiding the full complex→complex path.
- Combined with plan caching, this halves computation for `rfft`.

**Fix — Option B: Port fft.js's algorithm to Rust:**
- fft.js uses a split-radix FFT with pre-computed twiddle tables stored as flat arrays.
- Port this directly to Rust with typed arrays — the algorithm is inherently SIMD-friendly.
- Pre-compute and cache twiddle tables per size.

**Fix — Option C: Use `rustfft` with careful optimization:**
- Cache the `FftPlanner` AND the individual `Arc<dyn Fft<f64>>` plan objects in a `HashMap<usize, Arc<dyn Fft>>`.
- Pre-allocate the `scratch` buffer that `rustfft` needs (it allocates one per `process()` call if not provided).
- Use `realfft` crate for real-input transforms.

**Expected impact:** With all FFT fixes combined (Phase 1 + Phase 7), target 10,000-50,000 ops/s at 256-pt (vs current 2,850). Goal: within 3-5x of fft.js.

---

### Phase 8 — Memory and allocation architecture (est. impact: 1.5-3x broad)

#### 8.1 Smarter buffer pool with size-class bucketing

**Problem:** Current pool does linear search over up to 8 buffers. Small allocations (<4KB) are never pooled. No size-class awareness.

**Fix:**
- Implement size-class bucketing: 4KB, 8KB, 16KB, 32KB, 64KB, 128KB, 256KB, 512KB, 1MB, large.
- Each bucket holds up to 4 buffers.
- `take_buffer(size)` → find the smallest bucket ≥ size, pop from it. O(1).
- `return_buffer(buf)` → push to the appropriate bucket. O(1).
- Lower the pooling threshold from 4KB to 256 bytes (covers small-array reuse).

**Expected impact:** Reduces allocation noise across all operations. 10-20% broad improvement.

#### 8.2 Arena-scoped allocation with bulk free

**Problem:** In user code that creates many temporary arrays (e.g., `result = add(multiply(a, b), c)`), each intermediate allocates and drops. Even with pooling, the pool churn adds overhead.

**Fix:**
- Add a Rust-side arena allocator that can be activated for a scope of operations.
- All temporary arrays within the scope allocate from the arena.
- On scope exit, the entire arena is freed in one operation (or recycled).
- Wire this to the existing JS-side Arena API so `withArena(() => { ... })` activates both JS tracking AND Rust-side arena allocation.

**Expected impact:** 2-3x speedup for chained-expression workloads (the common case in numerical code).

#### 8.3 Zero-copy JS TypedArray wrapping (deferred, high-effort)

**Problem:** Every `toF64Array()` call decodes the entire array into a new Float64Array. For read-only consumers, this is wasteful.

**Fix (requires careful design):**
- Use napi-rs's `External<Vec<u8>>` or `Buffer` to share the Rust-side buffer directly with JS as a `Float64Array` view.
- The NdArray must be kept alive (prevent GC) while the TypedArray view exists.
- Use reference counting: the TypedArray view holds an Arc to the NdArray's data buffer.
- On the JS side, wrap with `Object.freeze` or a Proxy to prevent mutation of shared views.

**Expected impact:** Eliminates copy cost for data export. Critical for interop with WebGL, Canvas, etc.

---

### Phase 9 — BLAS and linear algebra (est. impact: 2-5x for matmul)

#### 9.1 Integrate BLIS or OpenBLAS as default BLAS backend

**Problem:** `matmul` 64×64 at 12,576 vs NumPy's 63,475 (5x gap). NumPy uses OpenBLAS/MKL with hand-tuned assembly kernels. `matrixmultiply` is pure Rust and ~4-5x slower for small-medium matrices.

**Fix:**
- Ship a vendored BLIS or OpenBLAS built into the native addon.
- BLIS is preferable: smaller footprint, easier to cross-compile, BSD-licensed, has excellent cache-blocking and AVX2/AVX-512 microkernels.
- Use BLIS's `bli_dgemm` for f64 matmul, `bli_sgemm` for f32.
- Keep `matrixmultiply` as the fallback when the BLAS feature is disabled.

**Expected impact:** 3-5x speedup for matmul at all sizes. Approaches NumPy's performance.

#### 9.2 Parallel decomposition dispatch

**Problem:** `solve` 128×128 at 3,550 vs NumPy's 6,101 (1.7x gap). `det` 128×128 at 3,221 vs NumPy's 7,663 (2.4x gap).

**Fix:**
- Route decompositions (LU, QR, SVD, Cholesky) through LAPACK when available (BLIS includes LAPACK, or use `lapack` crate).
- For the pure-Rust path: use `faer` crate which has competitive multi-threaded decomposition performance.
- Enable `faer-backend` feature by default if it provides better performance than nalgebra for the common cases.

**Expected impact:** 1.5-2.5x for decomposition operations.

---

### Phase 10 — Broadcasting and strided operation improvements (est. impact: 2-5x)

#### 10.1 Column broadcast fast path

**Problem:** Column broadcast `(100,100) + (100,1)` at 4,791 ops/s — much slower than row broadcast at 17,136 ops/s (3.6x gap). Column broadcast is a common pattern (adding a bias column, normalizing columns).

**Fix:**
- Add a dedicated column broadcast kernel: iterate over columns, broadcast the scalar to each row element.
- For C-contiguous output: inner loop is contiguous writes with repeated reads from the broadcast column.
- This is essentially a strided-1 loop that should auto-vectorize well.

**Expected impact:** 3-4x speedup for column broadcast. Target: ~15,000-18,000 ops/s.

#### 10.2 3-D+ broadcast with dimension collapsing

**Problem:** 3-D broadcast `(10,1,100) × (1,10,1)` at 3,853 ops/s — the generic strided iteration path.

**Fix:**
- Before entering the generic loop, attempt to "collapse" contiguous dimensions: if consecutive dimensions have contiguous strides in both inputs and output, merge them into a single larger dimension.
- Example: `(10,1,100) × (1,10,1)` can't be collapsed, but many real patterns like `(batch, M, N) + (1, M, N)` collapse to `(batch) + (1)` on the outer dim with `(M*N)` contiguous inner.
- After collapsing, the effective loop nest is simpler and can hit existing fast paths (row broadcast, contiguous, etc.).

**Expected impact:** 2-5x for multi-dimensional broadcast patterns that collapse to simpler forms.

#### 10.3 Unary ufunc `out=` support

**Problem:** Similar to binary ufuncs, unary operations (sqrt, abs, exp, sin, etc.) likely lack an optimized `out=` path.

**Fix:**
- Add `unary_ufunc_into()` with the same fast-path dispatch as `unary_ufunc()`.
- This enables `sqrt(a, { out: b })` to write directly into a preallocated buffer.

**Expected impact:** Eliminates allocation for unary ufuncs in compute pipelines.

---

### Priority Order and Dependencies

```
PHASE 1 (Critical — do first, no dependencies)
  1.1 Cache FFT planner             [standalone, ~1 hour]
  1.2 Eliminate FFT allocations      [after 1.1, ~2 hours]
  1.3 Fix binary_ufunc_into()        [standalone, ~4 hours]
  1.4 Fix FMA parallel dispatch      [standalone, ~1 hour]

PHASE 2 (High — integer dtype overhaul)
  2.1 Native integer ufunc kernels   [standalone, ~6 hours]
  2.2 Direct-fill creation           [standalone, ~2 hours]
  2.3 Fast astype via SIMD loops     [standalone, ~3 hours]

PHASE 3 (High — reductions)
  3.1 SIMD-friendly min/max          [standalone, ~3 hours]
  3.2 Fix f32 axis-reduce alloc      [standalone, ~1 hour]
  3.3 Parallel argmin/argmax         [standalone, ~2 hours]

PHASE 4 (Medium — view/copy)
  4.1 Lightweight view construction  [standalone, ~3 hours]
  4.2 Fast flatten for non-contig    [standalone, ~4 hours]
  4.3 Batch copy via memcpy          [standalone, ~1 hour]

PHASE 5 (Medium — FFI overhead)
  5.1 Batch creation API             [standalone, ~3 hours]
  5.2 Reduce parsing overhead        [standalone, ~2 hours]
  5.3 Pre-warm metadata cache        [standalone, ~2 hours]

PHASE 6 (Medium — explicit SIMD)
  6.1 Multi-target SIMD kernels      [standalone, ~8 hours]
  6.2 SIMD-accelerated sorting       [after 6.1, ~4 hours]
  6.3 SIMD type conversion           [after 6.1, ~2 hours]

PHASE 7 (Medium — FFT engine)
  7.1 Replace/optimize FFT engine    [after 1.1+1.2, ~6 hours]

PHASE 8 (Medium — memory)
  8.1 Size-class buffer pool         [standalone, ~3 hours]
  8.2 Arena-scoped allocation        [after 8.1, ~6 hours]
  8.3 Zero-copy TypedArray           [standalone, ~10 hours]

PHASE 9 (Lower — BLAS)
  9.1 BLIS/OpenBLAS integration      [standalone, ~8 hours]
  9.2 Parallel decompositions        [after 9.1, ~4 hours]

PHASE 10 (Lower — broadcast)
  10.1 Column broadcast fast path    [standalone, ~2 hours]
  10.2 3-D+ dimension collapsing     [standalone, ~4 hours]
  10.3 Unary ufunc out= support      [after 1.3, ~3 hours]
```

### Projected Impact Summary

| Phase | Primary Target | Current Gap | Expected After |
|-------|---------------|-------------|----------------|
| Phase 1 | FFT, prealloc, FMA | 65-119x (FFT), 2-11x (prealloc) | 3-5x (FFT), prealloc faster than alloc |
| Phase 2 | Integer ops, astype, creation | 8-20x | 1.5-3x |
| Phase 3 | min/max/argmin reductions | 5-7x vs NumPy | 1.5-2.5x vs NumPy |
| Phase 4 | Views, flatten, copy | 7-16x vs NumPy | 2-4x vs NumPy |
| Phase 5 | Small-array overhead | 1.3-8x vs JS libs | 1-2x vs JS libs |
| Phase 6 | Arithmetic throughput | 2-6x vs NumPy | 1.2-2x vs NumPy |
| Phase 7 | FFT (further) | 3-5x after Phase 1 | 1.5-3x vs fft.js |
| Phase 8 | Allocation overhead | Broad 10-30% tax | Broad 5-10% tax |
| Phase 9 | Matmul, decompositions | 2-5x vs NumPy | 1-1.5x vs NumPy |
| Phase 10 | Broadcasting patterns | 3-5x internal gap | ~1x internal parity |

### Top-Line Goals

After all phases, ndarx should:
- **Beat every JS competitor** in every benchmark category (currently loses on FFT, creation, elementwise add)
- **Come within 2x of NumPy** on arithmetic, reductions, and matmul (currently 5-20x gap)
- **Match or beat NumPy** on operations where Rust's advantages dominate: sort, decompositions, creation
- Have **preallocated `out=` paths that are consistently faster** than allocating paths (currently broken)
- Be the **undisputed fastest numerical computing library** for Node.js

---

## What Needs Improvement Later (Deferred)

1. **8.3 Zero-copy JS TypedArray wrapping:** requires a new storage ownership model (JS GC-safe pinning + shared/borrowed backing), not a small incremental patch.
2. **OpenBLAS on Windows setup:** openblas feature needs vcpkg-based system installation/config (`VCPKG_ROOT`, integrated toolchain) before it can build reliably.
3. **Decomposition backend execution dispatch:** backend descriptors are exposed, but deeper runtime backend substitution for all decomposition kernels remains a follow-up.
4. **GPU/WebGPU compute backend:** for truly massive arrays, offloading to GPU compute shaders via WebGPU could provide 10-100x for matmul and large ufuncs.
5. **Lazy evaluation / expression templates:** defer computation until result is needed, fusing multiple operations into a single kernel pass (e.g., `sqrt(add(a, b))` → single fused kernel). Would eliminate all intermediate allocations in expression chains.
