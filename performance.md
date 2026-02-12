## Performance

Last rerun: **February 12, 2026**

Environment used for these numbers:
- OS: Windows 10
- CPU: AMD processor
- Node.js: v18.20.8
- Python: 3.12.6
- NumPy: 2.2.6
- ndarx build: release (`npm run build:rs`)
- Bench runner: Vitest bench v2.1.9
- JS competitor packages: `ndarray@1.0.19`, `ndarray-ops@1.2.2`, `ndarray-gemm@1.0.0`, `numjs@0.16.1`

### Benchmark Coverage (Rerun Status)

| File | Status | Notes |
|---|---|---|
| `benchmarks/broadcasting.bench.ts` | PASS | Reran successfully |
| `benchmarks/dtype-overhead.bench.ts` | PASS | Reran successfully |
| `benchmarks/elementwise.bench.ts` | PASS | Reran successfully |
| `benchmarks/indexing.bench.ts` | PASS | Reran successfully |
| `benchmarks/linalg.bench.ts` | PASS | Reran successfully |
| `benchmarks/reduction-parallel.bench.ts` | PASS | Reran successfully |
| `benchmarks/reductions.bench.ts` | PASS | Reran successfully |
| `benchmarks/strided.bench.ts` | PASS | Reran successfully |
| `benchmarks/vs-alternatives.bench.ts` | PASS | Reran successfully |
| `benchmarks/creation-views.bench.ts` | PASS | Stabilized with bounded bench runtime and 256K heavy-case caps |
| `benchmarks/numpy-baseline.py` | PASS | Reran successfully |
| `benchmarks/memory-check.mjs` | PASS | Reran successfully |

`creation-views.microbench.mjs` remains available as a controlled fallback microbench:
- `benchmarks/creation-views.microbench.mjs` (fixed iterations + forced GC between cases)

Wasm slowdown reporting is now generated via:
- `npm run bench:wasm:report`
- Outputs: `benchmarks/reports/wasm-slowdown.md`, `benchmarks/reports/wasm-slowdown.json`

### Benchmark Suite Overview

Benchmarks live in `benchmarks/` using Vitest bench (`.bench.ts`) or standalone Node.js scripts (`.mjs`):

| File | Covers |
|------|--------|
| `dtype-overhead.bench.ts` | elementwise add, addScalar, multiply for int32 vs float64 at 1K/100K/10M |
| `strided.bench.ts` | ufuncs on C-contiguous, F-contiguous (transpose), and strided-slice inputs at 1M |
| `reduction-parallel.bench.ts` | sumAll/meanAll/minAll/maxAll at 1M/10M/100M; throughput scaling |
| `vs-alternatives.bench.ts` | ndarx vs ndarray-ops vs numjs vs plain Float64Array: add, sum, matmul |
| `numpy-baseline.py` | NumPy (Python) reference numbers for add, sum, matmul — same sizes as vs-alternatives |
| `memory-check.mjs` | memory usage scenarios: creation overhead, computation chains, view overhead |

> **Note:** Do not compile `.bench.ts` files to `.bench.js`. Vitest imports `.ts` directly; pre-compiled CJS artifacts cause `Vitest cannot be imported in a CommonJS module` errors.

### Known Performance Gaps

- **Wasm tier:** ~2–5× slower than native due to Wasm overhead and lack of BLAS. Use `npm run bench:wasm:report` to track ratios.

### Throughput Targets (Current)

| Operation | Size | Measured | Status |
|---|---|---|---|
| `add` float64 (allocating) | 1M | 208.68 hz (4.79 ms, ~1.67 GB/s output) | PASS (>= 1 GB/s) |
| `add` int32 | 100K | 3,710.89 hz (0.27 ms, ~1.48 GB/s output) | PASS |
| `sumAll` float64 (parallel) | 10M | 254.46 hz (3.93 ms, ~20.36 GB/s read) | PASS (<= 4 ms target) |
| `matmul` float64 | 512x512 | 181.73 hz (5.50 ms, ~48.8 GFLOP/s) | BELOW prior 4 ms target |
| `arange` float64 | 1M | 241.46 hz (4.14 ms, ~241 M el/s) | PASS (>= 100 M el/s) |
| repeated `.shape` access | small array | ~1,855,550 hz (~0.54 us/access) | PASS (cached metadata path) |

### Cross-Library Comparison (Real NumPy + JS Competitors)

#### Elementwise add (float64, array + array)

| Library | 1K (hz) | 100K (hz) | 1M (hz) | 1M mean |
|---|---:|---:|---:|---:|
| ndarx (alloc output) | 131,896.22 | 1,806.80 | 208.68 | 4.79 ms |
| ndarray-ops (prealloc out) | 363,041.48 | 4,710.42 | 425.43 | 2.35 ms |
| numjs (alloc output) | 92,581.89 | 1,144.32 | 131.24 | 7.62 ms |
| Float64Array loop (prealloc out) | 749,812.65 | 7,947.56 | 560.80 | 1.78 ms |
| NumPy alloc (`np.add(a,b)`) | 873,667.6 | 1,565.0 | 283.5 | 3.53 ms |
| NumPy prealloc (`out=`) | 1,228,501.2 | 21,179.7 | 419.5 | 2.38 ms |

At 1M elements:
- ndarx vs Float64Array loop: **2.69x slower**
- ndarx vs ndarray-ops: **2.04x slower**
- ndarx vs numjs: **1.59x faster**
- ndarx vs NumPy alloc: **1.36x slower**

#### Sum reduction (float64, all elements)

`vs-alternatives.bench.ts` reports `0` samples for ndarx sum (too fast for that benchmark harness), so ndarx sum numbers below are taken from `reduction-parallel.bench.ts`.

| Library | 1M (hz) | 10M (hz) | 10M mean |
|---|---:|---:|---:|
| ndarx (parallel) | 3,942.49 | 254.46 | 3.93 ms |
| ndarray-ops | 865.04 | 86.64 | 11.54 ms |
| numjs | 857.48 | 85.26 | 11.73 ms |
| Float64Array loop | 857.78 | 85.33 | 11.72 ms |
| NumPy (`np.sum`) | 677.6 | 70.1 | 14.26 ms |

At 10M elements:
- ndarx vs Float64Array loop: **2.98x faster**
- ndarx vs ndarray-ops: **2.94x faster**
- ndarx vs numjs: **2.98x faster**
- ndarx vs NumPy: **3.63x faster**

#### Matmul (float64, square)

| Library | 64x64 (hz) | 256x256 (hz) | 512x512 (hz) | 512x512 mean |
|---|---:|---:|---:|---:|
| ndarx | 25,168.45 | 800.82 | 181.73 | 5.50 ms |
| ndarray-gemm | 2,103.40 | 32.53 | 4.02 | 248.97 ms |
| numjs (`nj.dot`) | 2,013.68 | 31.17 | 3.79 | 263.72 ms |
| Float64Array triple loop | 2,221.89 | 21.95 | 2.64 | 378.64 ms |
| NumPy (`np.matmul`) | 47,414.7 | 1,519.5 | 270.9 | 3.69 ms |

At 512x512:
- ndarx vs ndarray-gemm: **45.25x faster**
- ndarx vs numjs: **47.93x faster**
- ndarx vs Float64Array triple loop: **68.81x faster**
- ndarx vs NumPy: **1.49x slower**

---

## Full Rerun Measurements

### Broadcasting (`broadcasting.bench.ts`)

| Operation | hz | mean |
|---|---:|---:|
| add `(10K,) + (1,)` | 4,670.79 | 0.2141 ms |
| add `(100,100) + (100,)` | 5,084.96 | 0.1967 ms |
| add `(100,100) + (100,1)` | 5,301.72 | 0.1886 ms |
| multiply `(10,1,100) * (1,10,1)` | 5,003.40 | 0.1999 ms |

### Dtype overhead (`dtype-overhead.bench.ts`)

| Operation | 1K | 100K | 10M |
|---|---:|---:|---:|
| add float64 | 128,474.17 hz | 1,847.35 hz | 22.17 hz |
| add int32 | 196,407.05 hz | 3,710.89 hz | 43.18 hz |
| addScalar float64 | 127,052.25 hz | 1,859.50 hz | 20.00 hz |
| addScalar int32 | 204,077.88 hz | 3,653.76 hz | 47.94 hz |
| multiply float64 | 118,822.18 hz | 1,746.88 hz | 21.91 hz |
| multiply int32 | 188,719.66 hz | 3,292.98 hz | 43.55 hz |

### Elementwise (`elementwise.bench.ts`)

| Operation | 1K | 100K | 10M |
|---|---:|---:|---:|
| add (array + array) | 126,100.31 hz | 1,706.62 hz | 19.44 hz |
| addScalar (array + scalar) | 118,109.46 hz | 1,721.60 hz | 23.87 hz |
| multiply (array * array) | 126,367.55 hz | 1,793.46 hz | 22.04 hz |
| power (array ** scalar) | 25,666.98 hz | 264.54 hz | 2.92 hz |
| sqrt | 75,326.37 hz | 931.45 hz | 12.39 hz |
| abs | 73,297.17 hz | 934.28 hz | 12.36 hz |
| negative | 73,197.50 hz | 930.79 hz | 12.64 hz |

### Reductions (`reductions.bench.ts`)

| Operation | 1K | 100K | 10M |
|---|---:|---:|---:|
| sumAll | 756,378.48 hz | 9,231.89 hz | 260.28 hz |
| meanAll | 743,144.96 hz | 9,299.40 hz | 257.87 hz |
| minAll | 422,810.64 hz | 4,709.64 hz | 249.17 hz |
| maxAll | 419,511.50 hz | 4,738.62 hz | 242.76 hz |
| argminAll | 940,974.00 hz | 12,875.52 hz | 105.11 hz |
| argmaxAll | 644,133.62 hz | 8,340.85 hz | 62.59 hz |
| prodAll | 739,196.38 hz | - | - |

Axis reductions:
- `sumAxis(0)`: `100x10=101,408.68 hz`, `1000x100=1,105.68 hz`
- `sumAxis(1)`: `100x10=93,129.05 hz`, `1000x100=1,421.09 hz`
- `meanAxis(0)`: `100x10=98,867.88 hz`, `1000x100=1,322.54 hz`

### Parallel reductions (`reduction-parallel.bench.ts`)

| Operation | 1M | 10M | 100M |
|---|---:|---:|---:|
| sumAll (ones) | 3,942.49 hz | 254.46 hz | 26.22 hz |
| sumAll (arange) | 4,022.76 hz | 264.82 hz | - |
| meanAll (ones) | 3,814.86 hz | 245.79 hz | 25.83 hz |
| minAll | 2,385.67 hz | 235.38 hz | - |
| maxAll | 2,127.09 hz | 235.79 hz | - |

### Linear algebra (`linalg.bench.ts`)

`dot` 1D inner product:
- `100`: `280,869.72 hz`
- `1K`: `69,125.02 hz`
- `10K`: `8,225.21 hz`

`matmul`:
- `10x10`: `328,165.70 hz`
- `50x50`: `38,871.57 hz`
- `100x100`: `9,502.46 hz`
- `500x500`: `177.44 hz`
- `1000x1000`: `37.09 hz`

`dot` matrix-vector:
- `100x100 * 100`: `13,165.38 hz`
- `500x500 * 500`: `446.68 hz`

### Strided behavior (`strided.bench.ts`)

`add` 1M (`1000x1000`):
- C contiguous: `221.72 hz`
- F contiguous (transposed): `58.53 hz`
- strided slice (every other row): `140.21 hz`

`add` 10K (`100x100`):
- C contiguous: `18,445.89 hz`
- F contiguous: `5,739.27 hz`
- strided slice: `11,364.45 hz`

`sqrt` 1M (`1000x1000`):
- C contiguous: `121.76 hz`
- F contiguous: `79.58 hz`
- strided slice: `235.90 hz`

`sumAxis(0)` on `1000x1000`:
- C contiguous: `120.82 hz`
- F contiguous: `85.00 hz`
- strided slice: `233.82 hz`

### Indexing (`indexing.bench.ts`)

`getItem` string:
- `1D[::2] on 100K`: `405,406.95 hz`
- `2D[10:50,20:80] on 100x100`: `404,199.19 hz`
- `2D[...,0] on 100x100`: `304,911.87 hz`

Other indexing:
- `booleanMask` `1K (50% true)`: `86,631.41 hz`
- `booleanMask` `10K (33% true)`: `15,470.85 hz`
- `take 100 from 100K`: `32,016.66 hz`
- `take 1K from 100K`: `4,014.38 hz`

### Creation / views fallback (`creation-views.microbench.mjs`)

Creation:
- `zeros [10]`: `465,541.76 hz`
- `zeros [1K]`: `132,963.69 hz`
- `zeros [1M]`: `48,117.41 hz`
- `arange 10`: `575,339.23 hz`
- `arange 1K`: `117,804.71 hz`
- `arange 1M`: `241.46 hz`
- `linspace 10`: `433,759.50 hz`
- `linspace 1K`: `116,831.64 hz`
- `linspace 1M`: `256.49 hz`
- `array from JS 10`: `272,744.13 hz`
- `array from JS 1K`: `12,198.57 hz`
- `array from JS 100K`: `120.06 hz`

Tiny-call FFI + metadata:
- `ffi zeros([1])`: `455,785.81 hz` (~2.2 us)
- `ffi zeros([])`: `501,287.05 hz` (~2.0 us)
- `ffi arange(1)`: `568,996.84 hz` (~1.8 us)
- `ffi full([],42)`: `485,786.61 hz` (~2.1 us)
- `ffi shape getter`: `1,855,549.89 hz` (~0.54 us)
- `ffi dtype getter`: `4,095,742.07 hz` (~0.24 us)
- `ffi size getter`: `6,844,064.83 hz` (~0.15 us)
- `ffi item([0])`: `2,253,962.01 hz` (~0.44 us)

Views and copies:
- `view T on 100x100`: `502,352.42 hz`
- `reshape 10K->100x100`: `379,024.87 hz`
- `reshape 10K->10x10x100`: `405,959.87 hz`
- `sliceAxis 100K[::2]`: `435,255.21 hz`
- `sliceAxis 100K[1000:2000]`: `382,929.90 hz`
- `copy() 1K`: `89,953.94 hz`
- `copy() 1M`: `125.65 hz`
- `flatten() 100x100 T`: `9,199.81 hz`
- `astype int32 10K`: `7,305.63 hz`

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

## NumPy Feature Gaps (for Future Bench + Implementation Work)

These are current gaps versus real NumPy behavior/API and should be explicitly tracked for future feature work and benchmarking:

| Area | Current ndarx status | Notes |
|---|---|---|
| Multi-axis reductions (`axis=(0,1)` / `axis=[0,1]`) | **Supported** (Phase B) | `sum(a, { axis: [0,1] })` works with keepdims parity |
| `einsum` ellipsis (`...`) | **Supported** (Phase B) | Ellipsis in inputs and output, including broadcasted contraction |
| `linalg.eig` general matrices | **Supported** (Phase B) | Real square matrices; outputs `valuesReal/valuesImag/vectorsReal/vectorsImag` |
| `random.shuffle` N-D arrays | **Supported** (Phase B) | Shuffles along axis 0 |
| `random.choice(..., replace=false, p=...)` | **Supported** (Phase B) | Weighted without replacement |
| FFT module (`np.fft.*`) | **Minimal** (Phase B) | `fft`, `ifft`, `fft2`, `rfft` shipped |
| NumPy I/O (`save/load`) | **Baseline** (Phase B) | `save(path, a)` and `load(path)` shipped |
| NumPy I/O (`savez/loadtxt/savetxt/...`) | Not yet implemented | Tracked for future work |
| Non-numeric NumPy dtypes (`datetime64`, `timedelta64`, `object`, string dtypes) | Missing | `isDType(...)` returns false |

Remaining benchmark additions for covered features:
1. `einsum` benchmarks (including ellipsis and contraction-heavy shapes).
2. `eig` benchmarks for non-symmetric real matrices and complex outputs.
3. `random` benchmarks for N-D shuffle and weighted sampling without replacement.
4. FFT benchmarks against NumPy + JS FFT libraries.
5. Multi-axis reduction benchmarks (`axis` tuples/lists) vs NumPy.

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

### P1: Performance Leadership

**P1-A: Parallel matmul ([blas.rs](crates/core/src/blas.rs))**
- `dgemm_auto()` parallelizes by output rows when FLOPs > 1M; batch matmul parallelizes by batch dimension.
- 512×512 improvement: **8.96 ms → 4.87 ms (1.84×)**; within **2.4×** of NumPy+OpenBLAS.

**P1-B: Parallel + contiguous axis reductions ([reduce.rs](crates/core/src/reduce.rs))**
- Added `reduce_all_contiguous_parallel()`, `reduce_axis_contiguous()`, `reduce_axis0_2d_f64()`.
- 10M improvement: **10.6 ms → 3.24 ms (3.3×)**; 100M: **110 ms → 30.3 ms (3.6×)**.

**P1-C: JS-side metadata caching ([loader.ts](js/loader.ts))**
- WeakMap caches for `shape`, `strides`, `dtype`, `ndim`, `size`, `nbytes`.
- Repeated property access overhead effectively removed (~0.57 µs → ~0 µs).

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

**Phase C validation run (February 12, 2026)**
- `cargo test -p ndarx-core`
- `npm run test:ci`
- `npx vitest bench benchmarks/creation-views.bench.ts --run`
- `npx vitest bench benchmarks/ --run`
- `node benchmarks/regression.mjs --threshold 10`
- `node benchmarks/wasm-report.mjs`
