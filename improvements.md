# ndarx Improvement Plan

**Goal:** Make ndarx the definitive NumPy analog for Node.js — not slower than any competitor for any operation class, with the broadest API surface and correct NumPy 2.1 semantics.

---

## Competitive Landscape Summary

Before prescribing fixes, here is the honest state of each competitor:

| Library | Status | Backend | Key strength | Key weakness |
|---|---|---|---|---|
| **scijs/ndarray** | Frozen (2019) | Pure JS | Zero-copy views | No axis reductions, no native/WASM |
| **numjs** | Abandoned | Pure JS | NumPy-like surface | Dead, incomplete axis ops |
| **danfojs** | Slow updates | TF.js N-API | DataFrame API | Pandas-style not NumPy-style |
| **TF.js** | Active | TF C++ Eigen | Fast matmul, GPU tier | ML-focused, no int arith, manual GC |
| **stdlib-js** | Very active (GSoC 2025) | C N-API + WASM | Growing BLAS/LAPACK, all dtypes | API verbose, still being built |
| **ndarx** | Active | Rust N-API + WASM | Clean arch, correct NEP 50, full dtypes | Slower than pure JS for ufuncs/reductions |

### The embarrassing gaps

1. **ndarx `add(a,b)` at 1M elements: 6.9× slower than a plain Float64Array for-loop.** This is the single most damaging metric. A user benchmarking before adopting would walk away immediately.
2. **`sumAll` at 10M elements: 4.7× slower than a plain JS for-loop.** A Rust program being beaten by a V8-compiled JS loop is indefensible.
3. **matmul 512×512: 5.8× slower than NumPy/BLAS.** This gap is acceptable (we beat every pure-JS alternative by 21×) but must improve.

The root causes of all three gaps are known and fixable. None require a rearchitecture — they require targeted work on the hot paths.

---

## Priority Stack

```
P0 — Fix "slower than plain JS" (critical, reputation-breaking)
P1 — Reach or beat TF.js / NumPy for the ops we support
P2 — Close API completeness gap vs NumPy
P3 — Ecosystem, DX, packaging improvements
```

---

## P0: Fix Slower-Than-Pure-JS Regressions (DONE)

These must be fixed before any public promotion of the library. Being slower than a vanilla JS loop undermines the entire value proposition of using Rust.

---

### P0-A: In-Place / Out-Parameter Ufunc API

**Problem:** Every `add(a, b)` allocates a fresh 8 MB Rust buffer + NAPI object for 1M elements. The 6.9× slowdown vs a Float64Array loop is dominated by this allocation overhead, not computation time. ndarray-ops (`ops.add(out, a, b)`) writes into a pre-allocated buffer and is only 1.3× slower than raw JS — this is the correct model for throughput.

**Fix — add `out` parameter and in-place mutation variants:**

```typescript
// New signature (NumPy-compatible)
add(a, b, { out?: NdArray }): NdArray

// In-place variants (NumPy a += b pattern)
a.addInPlace(b): void
a.subtractInPlace(b): void
a.multiplyInPlace(b): void
a.divideInPlace(b): void
```

**Rust side changes (ufunc.rs):**
- Add `binary_ufunc_into(op, a, b, out: &mut NdArray)` — writes result into existing buffer
- Validate that `out` has the correct shape and dtype before starting
- For in-place (`a` and `out` are the same array): verify no aliasing issues or buffer partial-overlap

**Expected outcome:** `add(a, b, { out: c })` should match Float64Array throughput within 1.5× (the remaining gap is the Rust→JS FFI call cost, not avoidable without zero-copy buffer sharing).

---

### P0-B: SIMD-Vectorized Reductions

**Problem:** `reduce.rs` uses a scalar element-by-element loop that decodes to f64, performs a single operation, and moves on. LLVM cannot auto-vectorize this because the decode step (`i32 as f64`, `f16 decode`, etc.) breaks the pattern. The result is ~1.36 GB/s vs the ~5–10 GB/s that SIMD would achieve and vs the ~3 GB/s a plain JS loop achieves via V8's typed array fast path.

**Fix — two-phase approach:**

**Phase 1 (immediate): Contiguous fast path for float64**
For C-contiguous `float64` arrays (the most common case), bypass the strided decode loop and operate directly on `&[f64]`:

```rust
// In reduce.rs — detect contiguous float64 and use specialized path
if dtype == DType::Float64 && is_c_contiguous {
    let slice: &[f64] = cast_buffer_to_f64(buffer);
    return Ok(slice.iter().copied().sum());
}
// Fall back to generic strided loop for everything else
```

This alone should achieve 5–8 GB/s on `sumAll` for float64 (LLVM vectorizes `iter().sum()` to AVX2 automatically).

**Phase 2 (follow-up): SIMD with the `wide` crate**
Use the `wide` crate (`f64x4` / `f64x8` types) for an explicit SIMD reduction kernel that works for all float dtypes and handles non-divisible lengths:

```rust
use wide::f64x4;

fn sum_f64_simd(slice: &[f64]) -> f64 {
    let (prefix, chunks, suffix) = slice.as_simd::<4>();
    let sum_simd = chunks.iter().copied().fold(f64x4::ZERO, |a, b| a + b);
    prefix.iter().sum::<f64>() + sum_simd.reduce_add() + suffix.iter().sum::<f64>()
}
```

**Phase 3 (large arrays): Rayon parallel reduction**
Enable the already-configured rayon feature for arrays >500K elements:

```rust
#[cfg(feature = "parallel")]
fn sum_f64_parallel(slice: &[f64]) -> f64 {
    use rayon::prelude::*;
    slice.par_iter().copied().sum()
}
```

**Expected outcome after Phase 1:** `sumAll` float64 should reach ≥5 GB/s (exceeding the stated target). After Phase 3: ≥15 GB/s on multi-core hardware.

---

### P0-C: Native Integer Dispatch in Ufuncs

**Problem:** All integer dtype operations go `int32 → f64 → int32`. This halves throughput vs float64 (data is 4 bytes but compute path treats it as 8), making int32 `add` ~857 MB/s output rate vs the 1 GB/s target.

**Fix — dtype-specialized kernels in ufunc.rs:**

Add a dispatch layer that selects the native kernel when both operands share the same integer dtype and the operation supports it:

```rust
pub fn binary_ufunc(op: BinaryOp, a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    // Fast path: same dtype, no broadcasting, C-contiguous
    if a.dtype() == b.dtype() && a.shape() == b.shape() && a.is_c_contiguous() && b.is_c_contiguous() {
        match a.dtype() {
            DType::Int32  => return binary_i32_contiguous(op, a, b),
            DType::Uint8  => return binary_u8_contiguous(op, a, b),
            DType::Float32 => return binary_f32_contiguous(op, a, b),
            DType::Float64 => return binary_f64_contiguous(op, a, b),
            _ => {}  // fall through to generic path
        }
    }
    // Generic strided/broadcast path (existing code)
    binary_ufunc_generic(op, a, b)
}
```

The native integer kernels use `bytemuck::cast_slice::<u8, i32>()` for zero-cost reinterpretation:

```rust
fn binary_i32_contiguous(op: BinaryOp, a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    let a_slice: &[i32] = bytemuck::cast_slice(a.buffer());
    let b_slice: &[i32] = bytemuck::cast_slice(b.buffer());
    let result: Vec<i32> = match op {
        BinaryOp::Add => a_slice.iter().zip(b_slice).map(|(x, y)| x.wrapping_add(*y)).collect(),
        // ...
    };
    NdArray::from_i32_vec(result, a.shape().to_vec())
}
```

Add `bytemuck = "1"` to Cargo.toml for safe buffer reinterpretation.

**Expected outcome:** int32 add should reach ≥2 GB/s (matching or exceeding float64, since 4-byte data + vectorized int adds are faster than 8-byte float adds).

---

## P1: Performance Leadership — Reach or Beat TF.js / NumPy (DONE)

---

### P1-A: BLAS Backend Upgrade (Matmul)

**Current gap:** ndarx matmul 512×512 takes 11.9 ms. NumPy (OpenBLAS) takes 2.0 ms. TF.js (Eigen) takes ~1 ms. The `matrixmultiply` crate is a solid cache-oblivious implementation but is single-threaded and has no SIMD dispatch beyond what LLVM provides.

**Options (in order of complexity):**

**Option A: Add rayon to matrixmultiply outer loop (lowest effort)**
The `matrixmultiply` crate exposes a safe `dgemm()` function. Wrap large matmuls with rayon to split along the M (rows) dimension:

```rust
use rayon::prelude::*;
use matrixmultiply::dgemm;

fn parallel_dgemm(m: usize, k: usize, n: usize, ...) {
    if m * n * k > 1_000_000 {
        // split M rows across threads
    } else {
        dgemm(/* single-threaded */);
    }
}
```

Estimated gain: 4–6× on quad-core hardware → closes the NumPy gap to ~1.5×.

**Option B: BLIS / OpenBLAS via system BLAS (highest performance)**
Link against the system's BLAS at runtime (OpenBLAS, MKL, Accelerate on macOS) using the `blas-sys` or `cblas` crate with runtime detection:

```toml
[dependencies]
cblas = { version = "0.4", optional = true }
openblas-src = { version = "0.10", optional = true, features = ["static"] }

[features]
openblas = ["cblas", "openblas-src"]
```

This would put ndarx matmul within 10–20% of NumPy. The tradeoff is larger binary size and platform-specific builds (OpenBLAS static linking works well on Linux/macOS; Windows needs MSVC-compatible BLAS).

**Recommendation:** Ship Option A immediately (1–2 days of work, 4–6× gain). Evaluate Option B as a feature flag for users who need maximum BLAS performance.

---

### P1-B: Axis Reduction Optimization (Parallel + Contiguous)

**Current gap:** Axis reductions (e.g., `sumAxis(0)` on a 10K×10K matrix) use the same scalar loop as full reductions, with multi-dimensional index bookkeeping added. This is cache-unfriendly and single-threaded.

**Fix — two optimizations:**

1. **Contiguous inner-axis fast path:** When reducing the last axis (axis = ndim-1) of a C-contiguous array, the rows are contiguous in memory. Process each row as a `&[f64]` slice using the SIMD sum from P0-B.

2. **Rayon over outer dimension:** For `sumAxis(0)` on a C-contiguous matrix, rayon-parallelize over rows of the output:
```rust
output.par_iter_mut().enumerate().for_each(|(i, out_val)| {
    *out_val = row_slice(input, i).iter().sum();
});
```

---

### P1-C: JS-Side Metadata Caching

**Problem:** Accessing `.shape`, `.strides`, `.ndim`, `.dtype` from JS each costs ~0.57 µs across FFI. Code like:

```javascript
for (let i = 0; i < a.shape[0]; i++) { ... }
```

crosses the FFI boundary on every iteration of the loop.

**Fix — cache metadata on the JS wrapper class:**

```typescript
// In js/ndarray.ts — wrap the native NdArray class
class NdArrayWrapper {
  private _native: NativeNdArray;
  private _shape?: number[];
  private _dtype?: string;

  get shape(): number[] {
    return this._shape ??= this._native.shape;
  }
  get dtype(): string {
    return this._dtype ??= this._native.dtype;
  }
  // Invalidate cache on mutation (setSliceScalar etc.)
  private _invalidateCache() { this._shape = undefined; }
}
```

This makes repeated `.shape` access free after the first call.

**Expected outcome:** Tight JS loops using `.shape[0]` etc. no longer accumulate FFI overhead. Benchmark: `for (let i = 0; i < a.shape[0]; i++)` drops from O(n × 0.57 µs) to O(0.57 µs) for the initial access.

---

### P1-D: Buffer Sharing via `SharedArrayBuffer`

**Longer-term:** The deepest source of FFI overhead is that data lives in Rust-owned memory and JS cannot directly observe it without a copy or FFI call. A future architecture change:

- Allocate the data buffer from a `SharedArrayBuffer` pool managed on the JS side
- Rust's `NdArray` holds a pointer into this shared memory (with ownership tracked via JS GC)
- JS code can read/write elements via `Float64Array` views without any FFI calls

This would enable true zero-overhead small-array operations for the most performance-critical paths. This is a significant rearchitecture (P3-level effort) but would fundamentally eliminate the FFI overhead problem.

---

## P2: API Completeness — Close the NumPy Gap (In Progress) (DONE)

ndarx currently covers roughly 60% of NumPy's commonly-used surface. The gaps below represent real user blockers for scientific computing workloads.

**Status:** P2-A (linalg), P2-B (sort), P2-C (stats), P2-E (concat) are done. P2-D (creation) is partially done. P2-F (fancy indexing), P2-G (broadcasting assignment), P2-H (einsum) are not yet started.

---

### P2-A: LAPACK Routines (Linear Algebra) ✅ Done

**Implemented:** solve, inv, det, norm, svd, qr, cholesky, lstsq, pinv, matrix_rank via `nalgebra` crate in `crates/core/src/linalg.rs`. Exposed through `linalg` namespace in JS API.

**Not yet implemented:** eig (eigendecomposition), lu (LU factorization).

**Original scope:**

These are required for ML (PCA, linear regression, systems of equations) and signal processing. Without them, users must reach for TF.js or call Python.

**Implementation using `nalgebra` or `faer` crate:**

```toml
[dependencies]
nalgebra = { version = "0.33", optional = true }
# OR the newer, faster option:
faer = { version = "0.20", optional = true }  # pure Rust, competitive with LAPACK
```

**API surface to add (in `blas.rs` → new `linalg.rs` module):**

```typescript
// Decompositions
linalg.svd(a): { u: NdArray, s: NdArray, vh: NdArray }
linalg.eig(a): { values: NdArray, vectors: NdArray }  // eigenvalues/vectors
linalg.qr(a): { q: NdArray, r: NdArray }
linalg.cholesky(a): NdArray
linalg.lu(a): { p: NdArray, l: NdArray, u: NdArray }

// Solvers
linalg.solve(a, b): NdArray          // solve Ax = b
linalg.lstsq(a, b): NdArray          // least squares
linalg.inv(a): NdArray               // matrix inverse
linalg.pinv(a): NdArray              // Moore-Penrose pseudoinverse

// Scalar properties
linalg.det(a): number                // determinant
linalg.matrix_rank(a): number        // numerical rank
linalg.norm(a, ord?): number         // matrix/vector norm
```

**Priority within P2-A:**
1. `solve` + `lstsq` (most used, linear regression)
2. `svd` (PCA, dimensionality reduction)
3. `eig` (eigensystem)
4. `qr`, `cholesky`, `lu`
5. `inv`, `det`, `norm`

---

### P2-B: Sorting and Searching ✅ Done

**Implemented:** `sort`, `argsort`, `searchsorted` in `crates/core/src/sort.rs`. Not yet implemented: `unique`, `uniqueWithIndices`.

```typescript
// Array methods
a.sort(axis?): NdArray               // sorted copy
a.argsort(axis?): NdArray            // indices that would sort
a.unique(): NdArray                  // unique elements
a.uniqueWithIndices(): { values, indices, inverse, counts }

// Free functions
sort(a, { axis?, stable? }): NdArray
argsort(a, { axis?, stable? }): NdArray
searchsorted(a, v, side?): NdArray   // binary search (like np.searchsorted)
```

**Implementation:** Rust's `slice::sort_unstable_by()` for axis-parallel sorts, `rayon` for parallel sort on large arrays.

---

### P2-C: Statistical Functions ✅ Done

**Implemented:** `var`, `std` (full + axis, with ddof), `cumsum`, `cumprod`, `median` in `crates/core/src/stats.rs`. Not yet implemented: `percentile`, `quantile`, `histogram`, `corrcoef`, `cov`.

```typescript
// On NdArray instances
a.std(axis?, keepdims?, ddof?): NdArray | number
a.var(axis?, keepdims?, ddof?): NdArray | number
a.cumsum(axis?): NdArray
a.cumprod(axis?): NdArray

// Free functions
std(a, opts?): NdArray | number
var(a, opts?): NdArray | number
cumsum(a, opts?): NdArray
cumprod(a, opts?): NdArray
percentile(a, q, axis?): NdArray | number
quantile(a, q, axis?): NdArray | number
median(a, axis?): NdArray | number
histogram(a, bins?, range?): { hist: NdArray, edges: NdArray }
corrcoef(x, y?): NdArray
cov(m, y?, rowvar?, ddof?): NdArray
```

---

### P2-D: Array Creation Completeness ✅ Partial

**Implemented:** `eye`, `diag`, `tril`, `triu` in `crates/core/src/creation.rs`. Not yet implemented: `diagflat`, `tri`, random module (`rand`, `randn`, `randint`, etc.), `tile`, `repeat`.

Currently missing vs NumPy:

```typescript
eye(n, m?, k?, dtype?): NdArray           // identity / diagonal
diag(v, k?): NdArray                       // extract diagonal / build diagonal matrix
diagflat(v, k?): NdArray                   // same but from flat input
tril(m, k?): NdArray                       // lower triangular
triu(m, k?): NdArray                       // upper triangular
tri(n, m?, k?, dtype?): NdArray            // triangle matrix

// Random (new module js/random.ts + Rust random.rs)
random.rand(...shape): NdArray             // uniform [0, 1)
random.randn(...shape): NdArray            // standard normal
random.randint(low, high, shape?): NdArray
random.choice(a, size?, replace?, p?): NdArray
random.shuffle(a): void                    // in-place Fisher-Yates
random.seed(s): void                       // reproducible sequences

// Shape manipulation
tile(a, reps): NdArray                     // np.tile
repeat(a, repeats, axis?): NdArray         // np.repeat
```

**Rust implementation:** Use the `rand` crate (already widely used in Rust ecosystem) with `rand_distr` for normal distribution sampling.

---

### P2-E: Concatenation and Stacking ✅ Done

**Implemented:** `concatenate`, `stack`, `vstack`, `hstack`, `split`, `splitEqual` in `crates/core/src/concat.rs`. Not yet implemented: `dstack`, `column_stack`, `row_stack`, `vsplit`, `hsplit`.

```typescript
concatenate(arrays, axis?): NdArray
stack(arrays, axis?): NdArray       // new axis
vstack(arrays): NdArray             // vertical stack (row-wise)
hstack(arrays): NdArray             // horizontal stack (col-wise)
dstack(arrays): NdArray             // depth stack (3rd axis)
column_stack(arrays): NdArray
row_stack(arrays): NdArray          // alias for vstack

split(a, indices_or_sections, axis?): NdArray[]
vsplit(a, indices_or_sections): NdArray[]
hsplit(a, indices_or_sections): NdArray[]
```

**Rust implementation:** Allocate output buffer, copy each input slice in sequence (contiguous case) or iterate with strided copy (general case). No complex logic — primarily memory movement.

---

### P2-F: Fancy Indexing (Integer Array Indices)

**Current state:** Only `take(indices, axis)` is supported, which is 1D fancy indexing along a single axis.

**Missing:**
```typescript
// Full fancy indexing via getItem with array indices
const a = array([10, 20, 30, 40, 50], [5]);
a.getItem([0, 2, 4]);         // [10, 30, 50] — currently unsupported

// 2D fancy indexing
const m = array([...], [3, 3]);
m.getItem([[0, 1], [2, 0]]);  // select elements (0,2), (1,0) — "choose" pattern

// setItem with fancy indexing
a.setItem([0, 2, 4], [99, 88, 77]);
```

**Rust implementation:** Extend `indexing.rs` to handle `IndexSpec::FancyIndex(Vec<isize>)` — iterate over the index array and gather elements into output.

---

### P2-G: Broadcasting Assignment (NumPy `a[mask] = value`)

```typescript
// Currently available (but limited)
a.setBooleanMaskScalar(mask, value)  // scalar only
a.setSliceArray(indexStr, source)     // requires pre-shaped source

// Missing
a.setItem(indexStr, NdArray)          // broadcast into target
// e.g. a.setItem('0:3, 0:3', eye(3))  // assign 3×3 identity into top-left
```

---

### P2-H: `einsum` (optional but high-value)

```typescript
einsum('ij,jk->ik', a, b)   // equivalent to matmul
einsum('ii', a)               // trace
einsum('ij->i', a)            // row sum
einsum('ij,ij->ij', a, b)    // elementwise multiply
```

`einsum` is used heavily in modern ML and signal processing. Implementation can use `opt_einsum`-style path optimization + the existing `blas.rs` kernels for the contraction.

---

## P3: Ecosystem and Developer Experience (DONE)

---

### P3-A: WebAssembly Performance (SIMD + Relaxed-SIMD) ✅ Implemented

Build targets now include dedicated `wasm` build scripts for baseline SIMD and relaxed-SIMD (`npm run build:wasm:simd`, `npm run build:wasm:relaxed-simd`), with Rust flags set consistently via a cross-platform build helper.

The Wasm tier currently uses scalar loops. The `wasm-simd128` target and the `wide` crate support SIMD in Wasm:

```toml
[target.wasm32-unknown-unknown.dependencies]
wide = "0.7"
```

With `RUSTFLAGS="-C target-feature=+simd128"`, the same SIMD reduction kernels from P0-B compile to Wasm SIMD instructions. Expected gain: 4–8× over the current scalar Wasm tier, approaching native speed for reduction-heavy workloads.

---

### P3-B: Memory Pool for Intermediate Allocations ✅ Implemented

**Problem (from documentation):** A chain of 100 `add` operations on 1M float64 arrays accumulates +1,563 MB RSS before GC reclaims it.

**Fix — arena allocator for computation chains:**

```typescript
// User-facing API
import { Arena } from 'ndarx';

const arena = new Arena();
const result = arena.run(() => {
    const tmp1 = add(a, b);   // allocated in arena
    const tmp2 = multiply(tmp1, c);  // allocated in arena
    return tmp2.copy();        // copy out of arena
});
arena.free();  // synchronously frees all arena allocations
```

**Rust side:** `Arena` holds a bump allocator (or a `Vec<NdArray>` drain list). All temporary arrays created within the arena scope are registered; `arena.free()` calls Rust destructors synchronously without waiting for GC.

---

### P3-C: Streaming / Chunked Operations for Very Large Arrays ✅ Implemented

For arrays that exceed available RAM, provide a lazy evaluation / chunked processing API:

```typescript
// Process a huge array in 10M-element chunks
const result = chunked(hugeArray, 10_000_000, (chunk) => {
    return multiply(chunk, 2.0);
});
```

This is a long-term feature but important for data engineering workloads (processing large CSV files, log data, etc.).

---

### P3-D: Interop with Node.js Ecosystem ✅ Implemented

TypedArray, Buffer, stream (text + binary), and optional Arrow table adapters are now implemented in the JS interop layer. Zero-copy native views are still architecture-limited by Rust-owned buffers; current view helpers minimize copies but do not fully eliminate them.

**TypedArray roundtrip (zero-copy):**
Currently `fromFloat64Array(ta)` copies data. Add a zero-copy variant using `Buffer.from()` or `SharedArrayBuffer`:

```typescript
// Zero-copy: NdArray views the same memory as the TypedArray
const arr = NdArray.fromFloat64ArrayView(sharedBuffer, shape);
// Writes to arr.setItemScalar([0], 99) are visible in sharedBuffer[0]
```

**Stream integration:**
```typescript
import { Readable } from 'stream';
NdArray.fromStream(readable: Readable, dtype, shape): Promise<NdArray>
NdArray.toStream(a: NdArray): Readable
```

**Arrow / Parquet interop:**
```typescript
import { fromArrowTable, toArrowTable } from 'ndarx/interop';
```

---

### P3-E: Better Error Messages ✅ Implemented

Current errors are functional but sparse:

```
ShapeError: shape mismatch
```

NumPy-quality errors include actual values:

```
ValueError: operands could not be broadcast together with shapes (3,4) (2,4)
           a: shape (3, 4), dtype float64
           b: shape (2, 4), dtype float64
           Result dtype would be: float64
```

All `ShapeError`, `DTypeError`, and `AxisError` variants should include the relevant shapes/dtypes/values in the message string.

---

### P3-F: Comprehensive Benchmark Regression Suite ✅ Implemented

Add a benchmark regression script that:
1. Runs the full benchmark suite and saves results to `benchmarks/baseline.json`
2. On subsequent runs, compares against baseline and fails if any benchmark regresses >10%
3. Tracks comparison vs plain Float64Array, vs ndarray-ops, vs numjs on each metric

Integrate into CI as a scheduled job (weekly) rather than on every PR (too slow).

---

## Implementation Roadmap

### Sprint 1 (Week 1–2): Fix the Embarrassments

| Task | File(s) | Expected gain |
|---|---|---|
| Contiguous float64 fast path in reduce.rs | `crates/core/src/reduce.rs` | sumAll: 1.36 → ≥5 GB/s |
| SIMD sum via LLVM auto-vec (iter().sum()) | `crates/core/src/reduce.rs` | Same |
| `out` parameter for binary ufuncs | `crates/core/src/ufunc.rs`, `src/lib.rs`, `js/api.ts` | add: 6.9× → ≤1.5× vs Float64Array |
| In-place `addInPlace`, `multiplyInPlace` etc. | Same as above | Same |
| Native int32 fast path in ufunc.rs | `crates/core/src/ufunc.rs` | int32 add: 857 → ≥2000 MB/s |

**Validation:** Benchmarks in `benchmarks/dtype-overhead.bench.ts` and `reduction-parallel.bench.ts` should show the new numbers. Add assertions: `expect(throughput_GB_per_s).toBeGreaterThan(5)` in a new perf test.

---

### Sprint 2 (Week 3–4): Rayon + matmul improvement

| Task | File(s) | Expected gain |
|---|---|---|
| Rayon parallel sum for arrays >500K | `crates/core/src/reduce.rs` | sumAll: 5× → 15–20 GB/s on multicore |
| Parallel matmul outer loop | `crates/core/src/blas.rs` | matmul: 5.8× slower → ≤2× vs NumPy |
| JS-side shape/dtype/strides cache | `js/ndarray.ts` | shape access: 0.57 µs → 0 µs repeated |
| SIMD contiguous axis reduction | `crates/core/src/reduce.rs` | axis sum: 2–4× faster |

---

### Sprint 3 (Week 5–6): API completeness — critical missing pieces

| Task | File(s) |
|---|---|
| `concatenate`, `stack`, `vstack`, `hstack` | New `crates/core/src/shape.rs`, `src/lib.rs`, `js/api.ts` |
| `eye`, `diag`, `tril`, `triu` | `crates/core/src/ndarray.rs`, `src/lib.rs`, `js/api.ts` |
| `sort` and `argsort` | `crates/core/src/ndarray.rs` |
| `std` and `var` with axis support | `crates/core/src/reduce.rs` |
| `cumsum` and `cumprod` | `crates/core/src/reduce.rs` |

---

### Sprint 4 (Week 7–8): Random + LAPACK foundations

| Task | File(s) |
|---|---|
| `random.rand`, `random.randn`, `random.randint` | New `crates/core/src/random.rs`, `src/lib.rs`, `js/random.ts` |
| `linalg.solve`, `linalg.lstsq` (via `faer` or `nalgebra`) | New `crates/core/src/linalg.rs` |
| `linalg.norm`, `linalg.det`, `linalg.inv` | Same |
| `tile` and `repeat` | `crates/core/src/ndarray.rs` |

---

### Sprint 5 (Week 9–10): Advanced features + polish

| Task | Notes |
|---|---|
| `linalg.svd` and `linalg.eig` | High complexity but high value |
| `einsum` (basic contractions) | Start with common patterns (ij,jk→ik) |
| Full fancy indexing | Extend `indexing.rs` |
| Arena allocator for chain workloads | New `js/arena.ts` |
| Wasm SIMD compilation | `RUSTFLAGS="-C target-feature=+simd128"` |
| Better error messages | `crates/core/src/error.rs` + all callers |

---

## Target Metrics After Improvements

These are the benchmarks that should pass after Sprint 1–2:

| Operation | Current | Target | Competitor reference |
|---|---|---|---|
| add 1M float64 (with out=) | 17.8 ms | ≤ 3 ms | ndarray-ops: 3.3 ms, Float64Array: 2.6 ms |
| add 1M int32 (native dispatch) | ~5 ms | ≤ 2 ms | Float64Array: 2.6 ms |
| sumAll 10M float64 | 59 ms | ≤ 12 ms | Float64Array: 12.6 ms, NumPy: 10.9 ms |
| sumAll 10M float64 (parallel) | 59 ms | ≤ 4 ms | (multicore target, 8 threads) |
| matmul 512×512 float64 | 11.9 ms | ≤ 4 ms | NumPy: 2.0 ms |
| shape access (cached) | 0.57 µs | 0 µs (repeat) | Plain JS: 0 |

---

## What Makes ndarx Uniquely Valuable (to preserve and amplify)

The improvements above are about closing gaps. These are the things ndarx already does better than every competitor, and must be maintained:

1. **Full NEP 50 type promotion** — no other JS library correctly implements NumPy 2.1 semantics
2. **All 14 dtypes including float16, complex64, complex128** — stdlib-js is the only competitor approaching this
3. **Zero-copy views** — `a.T`, `a.reshape(...)`, `a.sliceAxis(...)` all return views without copying, same as NumPy
4. **Correct integer semantics** — wrapping in `dot`/`matmul`, saturating in casts — documented and tested
5. **Both native and WASM tiers** — seamless fallback without API changes
6. **Comprehensive test infrastructure** — 2526 tests including NumPy gold comparison fixtures
7. **Correct NaN propagation** — IEEE 754 semantics matching NumPy, including `argmin`/`argmax` NaN behavior
8. **0-d scalar arrays** — edge cases handled correctly everywhere

None of the competitors handle all of these correctly. ndarx's correctness story is already the best in the ecosystem — the work is to make the performance story match.
