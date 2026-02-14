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

## What Needs Improvement Later

1. **5.2 Zero-copy JS TypedArray wrapping (deferred):** requires a new storage ownership model (JS GC-safe pinning + shared/borrowed backing), not a small incremental patch.
2. **OpenBLAS on Windows setup:** openblas feature needs vcpkg-based system installation/config (`VCPKG_ROOT`, integrated toolchain) before it can build reliably.
3. **Decomposition backend execution dispatch:** backend descriptors are exposed, but deeper runtime backend substitution for all decomposition kernels remains a follow-up.
4. **Small-array overhead reduction:** FFI and object/Arc overhead still dominate some tiny operations; additional batching/inlining paths are needed.
5. **Further SIMD specialization:** explicit multi-target intrinsics and runtime CPU dispatch can still improve arithmetic/reduction headroom.
