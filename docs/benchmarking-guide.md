# ndarx Benchmarking Guide

> Infrastructure for running benchmarks, regression tracking, and performance improvement history.
>
> For cross-library performance comparisons and per-category throughput numbers,
> see [`docs/compatibility-matrix.md`](compatibility-matrix.md).

---

## How to Run Benchmarks Locally

### 1) Build release native addon

```bash
npm install
npm run build:rs
```

### 2) Run vitest benchmarks (recommended: per file, one-shot)

```bash
npx vitest bench benchmarks/broadcasting.bench.ts --run
npx vitest bench benchmarks/dtype-overhead.bench.ts --run
npx vitest bench benchmarks/elementwise.bench.ts --run
npx vitest bench benchmarks/indexing.bench.ts --run
npx vitest bench benchmarks/linalg.bench.ts --run
npx vitest bench benchmarks/reduction-parallel.bench.ts --run
npx vitest bench benchmarks/reductions.bench.ts --run
npx vitest bench benchmarks/strided.bench.ts --run
npx vitest bench benchmarks/vs-alternatives.bench.ts --run
```

### 3) Run creation/view fallback benchmark

```bash
node --expose-gc benchmarks/creation-views.microbench.mjs
```

### 4) Run NumPy baseline and memory checks

```bash
python benchmarks/numpy-baseline.py
node --expose-gc benchmarks/memory-check.mjs
```

### 5) Optional full-suite command

```bash
npx vitest bench benchmarks/ --run
```

Note: `creation-views.bench.ts` was stabilized for full-suite runs by bounding bench runtime and capping heavy cases to 256K elements.

### 6) Regression guard

```bash
# Save a local baseline (first run or after intentional perf changes)
node benchmarks/regression.mjs --save

# Compare current performance against baseline (fails on >10% regression)
node benchmarks/regression.mjs --threshold 10
```

### 7) Wasm slowdown report

```bash
npm run bench:wasm:report
# Outputs: benchmarks/reports/wasm-slowdown.md, benchmarks/reports/wasm-slowdown.json
```

> **Note:** Do not compile `.bench.ts` files to `.bench.js`. Vitest imports `.ts` directly; pre-compiled CJS artifacts cause `Vitest cannot be imported in a CommonJS module` errors.

---

## Benchmark Suite Overview

Benchmarks live in `benchmarks/` using Vitest bench (`.bench.ts`) or standalone Node.js scripts (`.mjs`):

| File | Covers |
|------|--------|
| `dtype-overhead.bench.ts` | elementwise add, addScalar, multiply for int32 vs float64 at 1K/100K/10M |
| `strided.bench.ts` | ufuncs on C-contiguous, F-contiguous (transpose), and strided-slice inputs at 1M |
| `reduction-parallel.bench.ts` | sumAll/meanAll/minAll/maxAll at 1M/10M/100M; throughput scaling |
| `p1-milestone-4-2.bench.ts` | P1 APIs: NaN reductions, new linalg helpers, FFT shift/Hermitian helpers, random distributions/generator methods |
| `vs-alternatives.bench.ts` | ndarx vs ndarray-ops vs numjs vs plain Float64Array: add, sum, matmul |
| `numpy-baseline.py` | NumPy (Python) reference numbers for add, sum, matmul — same sizes as vs-alternatives |
| `memory-check.mjs` | memory usage scenarios: creation overhead, computation chains, view overhead |

`creation-views.microbench.mjs` remains available as a controlled fallback microbench (fixed iterations + forced GC between cases).

### Known Performance Gaps

- **Wasm tier:** ~2-5x slower than native due to Wasm overhead and lack of BLAS. Use `npm run bench:wasm:report` to track ratios.

---

## Performance Guardrails & CI Automation

**Benchmark regression script (`benchmarks/regression.mjs`)**
- Added `--baseline <path>` option (default: `benchmarks/baseline.json`).
- Baseline comparison checks metadata compatibility (platform, arch, node major, tier) before diffing performance.
- On metadata mismatch, regression comparison is skipped with a clear refresh command instead of reporting false regressions.

**CI perf-guard job** (`.github/workflows/ci.yml`)
- Runs `node benchmarks/regression.mjs --threshold 10 --baseline benchmarks/baseline.ci.native.linux-x64-node20.json --strict-baseline`.
- `--strict-baseline` fails fast on metadata mismatch instead of silently skipping checks.

**Weekly benchmark workflow** (`.github/workflows/bench-regression.yml`)
- Runs the full vitest bench suite, regression check, and Wasm slowdown report.
- Uploads baseline and Wasm report artifacts for historical tracking.

---

## Memory Usage (`node --expose-gc benchmarks/memory-check.mjs`)

| Scenario | RSS delta | Notes |
|---|---:|---|
| 10K `zeros([100])` (refs not held) | +13,324 KB | ~1.3 MB per 1K arrays |
| 10K `zeros([100])` (refs held) | +12,604 KB | Similar pattern |
| 100 chained `add` on 1M | +1,563,236 KB | Peak growth from lazy finalizers |
| 1000 reshape views (held) | -1,008 KB | Noise-level delta (effectively ~0) |
| 1000 transpose views (held) | +12 KB | Metadata-only overhead |
| 1000 sliceAxis views (held) | +400 KB | Small metadata overhead |

---

## Regression Baseline Snapshot (2026-02-13)

Baseline refreshed on `2026-02-13T14:42:33.046Z` with:
- `add_1M`: `226.0 ops/s`
- `sumAll_10M`: `290.8 ops/s`
- `matmul_256x256`: `748.5 ops/s`
- `shape_access_cached`: `15,660,827.0 ops/s`
- `arange_1M`: `265.0 ops/s`
- `index_take_1K_100K`: `3,746.0 ops/s`

Verification run on `2026-02-13` (native tier, threshold `10%`):
- `add_1M`: `218.5 ops/s` (`-3.3%`, within gate)
- `sumAll_10M`: `299.2 ops/s` (`+2.9%`, within gate)
- `matmul_256x256`: `711.2 ops/s` (`-5.0%`, within gate)
- `shape_access_cached`: `14,315,525.7 ops/s` (`-8.6%`, within gate)
- `arange_1M`: `267.0 ops/s` (`+0.8%`, within gate)
- `index_take_1K_100K`: `4,112.4 ops/s` (`+9.8%`, within gate)

---

## Performance Initiatives & Improvements

### P0: Fix Slower-Than-Pure-JS Regressions

**P0-A: In-place / out-parameter ufunc API**
- Added out-parameter free functions: `addInto`, `subtractInto`, `multiplyInto`, `divideInto`.
- Added in-place NdArray methods: `addInPlace`, `subtractInPlace`, `multiplyInPlace`, `divideInPlace`, plus scalar variants.
- Aliasing safety: when `a` and `b` share the same buffer, `b` is copied before mutation.

**P0-B: SIMD-vectorized reductions (contiguous fast path)**
- For C-contiguous `float64`, `float32`, `int32`, `int64`, reduction ops bypass the generic strided loop and operate on typed slices.
- NaN semantics preserved (including `nansum` returning `+0.0` for all-NaN inputs).

**P0-C: Native integer dispatch in ufuncs**
- For C-contiguous same-dtype arrays, binary ufuncs operate on typed slices instead of f64 encode/decode.
- Supported types: `float64`, `float32`, `int32`.

**P0-D: 5.2 kernel specialization matrix (native 5.1 kernels)**
- Implemented shared kernel input dispatch in `src/lib.rs` via `collect_kernel_input_f64`.
- Matrix behavior:
  - C-contiguous fast path for `float64` / `float32` / `int32`
  - Strided / F-contiguous specialized traversal for the same dtype set
  - Small-array fallback (`size <= 32`) to generic decode path to avoid setup overhead
  - Graceful fallback to generic decode for unsupported dtype/layout/offset patterns
- Routed kernels:
  - `kernelQuantileAll`, `kernelQuantileAxis`
  - `kernelHistogramFromEdges`
  - `kernelVdot`, `kernelVecdot`
  - `kernelRandomMultivariateNormal` mean decode path

### P1: Performance Leadership

**P1-A: Parallel matmul ([blas.rs](crates/core/src/blas.rs))**
- `dgemm_auto()` parallelizes by output rows when FLOPs > 1M; batch matmul parallelizes by batch dimension.
- 512x512 improvement: **8.96 ms -> 4.87 ms (1.84x)**; within **2.4x** of NumPy+OpenBLAS.

**P1-B: Parallel + contiguous axis reductions ([reduce.rs](crates/core/src/reduce.rs))**
- Added `reduce_all_contiguous_parallel()`, `reduce_axis_contiguous()`, `reduce_axis0_2d_f64()`.
- 10M improvement: **10.6 ms -> 3.24 ms (3.3x)**; 100M: **110 ms -> 30.3 ms (3.6x)**.

**P1-C: JS-side metadata caching ([loader.ts](js/loader.ts))**
- WeakMap caches for `shape`, `strides`, `dtype`, `ndim`, `size`, `nbytes`.
- Repeated property access overhead effectively removed (~0.57 us -> ~0 us).

### Phase C: Performance & Memory Leadership

**Strided 2-D binary ufunc fast path ([ufunc.rs](crates/core/src/ufunc.rs))**
- Handles non-C-contiguous same-shape 2-D arrays (transposed/strided) for `float64`, `float32`, `int32`.

**Strided 2-D unary ufunc fast path ([ufunc.rs](crates/core/src/ufunc.rs))**
- Handles non-contiguous 2-D `float64` arrays for unary ops (`Negative`, `Abs`, `Sqrt`, `Exp`, `Log`).

**Strided 2-D axis reduction fast path ([reduce.rs](crates/core/src/reduce.rs))**
- `reduce_axis2d_strided_f64()` handles non-C-contiguous `float64` axis reductions (including NaN-aware ops).

**Benchmark stabilization ([creation-views.bench.ts](benchmarks/creation-views.bench.ts))**
- `safeBench` caps time and warmup; large allocations use fixed iterations to prevent OOM.

**Wasm slowdown report**
- `npm run bench:wasm:report` generates markdown and JSON slowdown reports.

**Regression KPI expansion**
- Added `index_take_1K_100K` to the tracked KPI set (fancy indexing).
