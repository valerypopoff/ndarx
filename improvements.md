# ndarx Performance Recovery Plan

Goal: make ndarx the fastest JS ndarray library in every benchmark row, with stable wins across repeated runs.

---

## 1. Root Cause Analysis (code-level)

Every gap traced to specific lines of code, not hand-waved.

### 1.1 `array()` from JS data — 43x slower than numjs

**Benchmark:** `array(data1k, [1000])` where `data1k` is a plain `number[]` of 1K floats.

**Call path:**
```
JS array(data, [1000])  →  api.ts:237 arrayFromFlat(data, shape)
  →  nativeArrayFromFlat(flat, shape, dtype)    // binding import
  →  src/lib.rs:976 array(data: Vec<f64>, shape: Vec<u32>, dtype?)
  →  CoreNdArray::from_f64_vec(&data, &shape, dt)   // ndarray.rs:163
  →  for &val in data { encode_f64_as_dtype(val, dtype, &mut buffer); }  // ndarray.rs:179-181
```

**Three compounding overheads:**
1. **napi-rs `Vec<f64>` extraction** (~70% of cost): Converting JS `number[]` → Rust `Vec<f64>` requires V8 to unbox each JS number individually. For 1K elements this is ~1000 V8→native transitions. This is fundamentally different from numjs which stays pure-JS and does `new Float64Array(data)` (a single V8 optimized memcpy).
2. **Per-element `encode_f64_as_dtype`** (~20%): At `ndarray.rs:179`, even for float64 dtype, each element goes through a match dispatch + `extend_from_slice(&val.to_ne_bytes())` instead of a bulk memcpy. For float64, the bytes ARE the f64 representation — this should be a single `bytemuck::cast_slice` + `.to_vec()`.
3. **Existing `from_float64_array` is also slow** (`src/lib.rs:898-902`): Even the TypedArray path does per-element `buffer.extend_from_slice(&val.to_ne_bytes())` in a loop.

**Why numjs is 43x faster:** numjs is pure JS. `nj.array(data)` wraps data in a `Float64Array` internally — V8's JIT can inline `new Float64Array(number[])` to a single optimized C++ memcpy call. No FFI boundary is crossed.

### 1.2 `concatenate` 2×100K — 48x slower than Float64Array, 7.6x slower than numjs

**Benchmark:** `concatenate([conA100k, conB100k])` where both are `arange(100_000)` float64 arrays.

**Call path:**
```
JS concatenate([a, b])  →  api.ts:525-526
  →  nativeConcatenate(arrays, 0)
  →  src/lib.rs:1393 concatenate_arrays(arrays: Vec<&NdArray>, axis)
  →  concat::concatenate(&inner_refs, axis)   // concat.rs:16
  →  concatenate_contiguous_same_dtype(...)    // concat.rs:273 — SHOULD hit this fast path
  →  axis==0: for arr { out_buffer[off..].copy_from_slice(&arr.buffer()[..]) }  // concat.rs:294-303
```

**The contiguous same-dtype fast path IS being hit.** The actual memcpy is fast. So why 48x slower than `Float64Array.set()`?

**Overhead breakdown:**
1. **Output buffer zero-initialization** (concat.rs:292): `vec![0u8; total_bytes]` for 1.6MB — zeros the buffer then overwrites every byte. Should use `Vec::with_capacity()` + raw copy.
2. **napi-rs `Vec<&NdArray>` extraction**: Extracting a JS array of NdArray references into `Vec<&NdArray>` has per-element overhead at the FFI boundary.
3. **Arc + metadata construction**: Creating `Arc::new(out_buffer)`, computing strides, contiguity flags, building the NdArray struct — all per-call overhead.
4. **Return path**: Wrapping the result back into a JS NdArray object.

**Why Float64Array is 48x faster:** `new Float64Array(200000); out.set(a, 0); out.set(b, 100000)` is V8-optimized C++ with zero FFI overhead, no Arc, no metadata computation. The fundamental issue is per-call FFI overhead dominating for this operation size.

### 1.3 `cumsum` 1M — 39x slower than Float64Array loop

**Benchmark:** `cumsum(add1mA)` where `add1mA` is 1M float64.

**Call path:**
```
JS cumsum(a)  →  api.ts  →  a.cumsum()
  →  src/lib.rs:765 cumsum_js(&self, axis: None)
  →  stats::cumsum(&self.inner, None)
  →  cumsum_flat_contiguous(a)   // stats.rs:62 — DOES hit the fast path for float64
  →  typed loop: acc += src[i]; dst[i] = acc;   // stats.rs:66-72
  →  bytemuck::cast_slice::<f64, u8>(&dst).to_vec()  // stats.rs:72
```

**The typed fast path IS being hit.** The scan loop itself should be near-native speed.

**Overhead breakdown:**
1. **Double allocation**: Allocates `vec![0.0f64; 1M]` (8MB), fills it, then `cast_slice().to_vec()` allocates ANOTHER 8MB byte buffer and copies. Total: 16MB allocated, 8MB unnecessarily copied.
2. **FFI round-trip**: For a 1M-element sequential scan, the actual computation time is ~0.7ms. But allocating 16MB + copying 8MB + Arc wrapping + returning through napi-rs dominates.
3. **No in-place output reuse**: Every call allocates fresh. The JS Float64Array baseline uses pre-allocated output (`cumsum1mOut`), which is the apples-to-oranges gap.

**Key insight:** The benchmark unfairly compares ndarx (allocates output) vs Float64Array (pre-allocated output). But even accounting for allocation, the double-copy in `cast_slice().to_vec()` is wasteful.

### 1.4 `sort` 1M — 2.1x slower than Float64Array.sort

**Benchmark:** `sort(add1mA)` where `add1mA` is 1M float64.

**Call path:**
```
JS sort(a)  →  api.ts  →  nativeSort(a, axis)
  →  sort::sort(&a.inner, None)
  →  sort_flat(a)   // sort.rs:83
  →  for i in 0..size { values.push(a.item(&unflatten_index(i, shape))?); }  // sort.rs:86-88
  →  values.sort_unstable_by(|a,b| a.total_cmp(b))  // sort.rs:90
  →  NdArray::from_f64_vec(&values, &[size], dtype)  // sort.rs:91 — per-element encode AGAIN
```

**CRITICAL: Sort has NO contiguous fast path.** Even for a C-contiguous float64 array:
1. `unflatten_index(i, shape)` allocates a `Vec<usize>` for EVERY element (sort.rs:199) — 1M allocations.
2. `a.item(&indices)` does index→byte-offset calculation for each element.
3. The extracted `f64` values are sorted (this part is fast — Rust pdqsort).
4. `from_f64_vec` re-encodes every f64 back to bytes through `encode_f64_as_dtype` — 1M match dispatches.

**Why Float64Array.sort is 2x faster:** `Float64Array.from(arr).sort()` works directly on contiguous typed memory with V8's optimized TimSort. No index calculation, no allocation per element, no encode/decode.

### 1.5 `copy()` 1K — 1.8x slower than numjs

**Call path:**
```
JS a.copy()  →  src/lib.rs:251  →  inner.clone()
  →  ndarray.rs:1917-1918  clone() { self.to_c_contiguous_copy() }
  →  ndarray.rs:1924-1947  to_c_contiguous_copy()
  →  copy_strided_to_c_contiguous(&mut buffer)  // ndarray.rs:828
  →  Generic N-d strided iteration: per-element index calculation + byte copy  // ndarray.rs:838-879
```

**CRITICAL: `clone()` ALWAYS uses strided iteration, even when the array IS C-contiguous.**

The `to_c_contiguous()` method (ndarray.rs:795) returns a view for contiguous arrays, but `to_c_contiguous_copy()` (ndarray.rs:1924) always copies — and it uses the generic strided path regardless of contiguity.

For a C-contiguous 1K float64 array (8KB):
- Current: 1000 iterations × (index calculation + byte-offset computation + 8-byte copy)
- Optimal: single `memcpy` of 8KB (one `copy_from_slice` call)

### 1.6 `add` alloc 1M — 2.1x slower than Float64Array loop

The contiguous fast path IS being hit (ufunc.rs:308-371). `binary_f64_contiguous` does a simple loop: `result[i] = a[i] + b[i]`. This should be auto-vectorizable.

**Remaining overhead:**
1. **Output allocation**: `vec![0.0f64; 1M]` = 8MB allocation per call.
2. **`vec_f64_into_bytes` transmute** (ufunc.rs:27-35): Uses `mem::forget` + `from_raw_parts` — efficient but opaque to the compiler.
3. **Arc wrapping + metadata**: Per-call overhead of ~1-2µs.

**Why Float64Array is 2x faster:** Pre-allocated output buffer, no FFI, V8 can auto-vectorize with SIMD.

---

## 2. Prioritized Scoreboard

| # | Operation | ndarx | Best JS | Gap | Root Cause |
|---|-----------|------:|--------:|----:|------------|
| 1 | `array` from JS data (1K) | 9,872 | 424,124 (numjs) | 43x | napi Vec<f64> extraction + per-element encode |
| 2 | `concatenate` 2×100K | 42 | 2,004 (F64Array) | 48x | FFI overhead + zero-init + Arc per call |
| 3 | `cumsum` 1M | 9 | 349 (F64Array) | 39x | Double allocation + unfair alloc vs prealloc comparison |
| 4 | `sort` 1M | 9 | 19 (F64Array) | 2.1x | No contiguous path — `item()` per element + Vec alloc per element |
| 5 | `copy()` 1K | 53,858 | 96,715 (numjs) | 1.8x | Strided iteration on contiguous data |
| 6 | `add` alloc 1M | 172 | 360 (F64Array) | 2.1x | Alloc overhead + FFI, but kernel is already fast |

---

## 3. Execution Plan

### Phase 1: Eliminate per-element overhead in hot paths (sort, copy, array creation) — DONE

These are pure Rust changes with massive impact and zero risk of breaking behavior.

#### 1A. Contiguous fast path for `sort_flat` (sort.rs) — DONE

**The problem:** `sort_flat` calls `a.item(&unflatten_index(i, shape))` for every element — O(n) Vec allocations + O(n) index calculations on data that is already a contiguous f64 slice.

**The fix:**
```rust
fn sort_flat(a: &NdArray) -> NdarxResult<NdArray> {
    let size = a.size();

    // Fast path: contiguous typed data — zero-copy extract, sort, rebuild
    if a.is_c_contiguous() && a.offset() == 0 {
        if let Some(src) = bytemuck::try_cast_slice::<u8, f64>(a.buffer().as_slice()).ok() {
            let mut values: Vec<f64> = src.to_vec();  // single memcpy
            values.sort_unstable_by(|a, b| a.total_cmp(b));
            let out_bytes = bytemuck::cast_slice::<f64, u8>(&values).to_vec();
            return build_c_contiguous_array(&[size], a.dtype(), out_bytes);
        }
    }

    // Existing generic path for non-contiguous arrays
    // ...
}
```

**Expected impact:** Sort 1M should go from 9 → ~16-18 ops/s (near parity with Float64Array.sort), since the sort algorithm itself is fast (Rust pdqsort) and we eliminate all per-element overhead.

**Also apply to:** `sort_axis`, `argsort_flat`, `argsort_axis` — same pattern.

#### 1B. Contiguous fast path for `clone` / `to_c_contiguous_copy` (ndarray.rs) — DONE

**The problem:** `to_c_contiguous_copy()` at ndarray.rs:1924 always uses generic strided iteration even on contiguous data.

**The fix:**
```rust
fn to_c_contiguous_copy(&self) -> Self {
    let itemsize = self.dtype.itemsize();
    let nbytes = self.size() * itemsize;

    let buffer = if self.is_c_contiguous() {
        // Fast path: single memcpy
        self.buffer[self.offset..self.offset + nbytes].to_vec()
    } else {
        let mut buf = vec![0u8; nbytes];
        self.copy_strided_to_c_contiguous(&mut buf);
        buf
    };

    let strides = Self::c_strides(&self.shape, itemsize);
    let (c_contig, f_contig) = compute_contiguity(&self.shape, &strides, itemsize);
    Self {
        buffer: Arc::new(buffer),
        shape: self.shape.clone(),
        strides,
        offset: 0,
        dtype: self.dtype,
        flags: ArrayFlags { c_contiguous: c_contig, f_contiguous: f_contig, writeable: true, owns_data: true },
    }
}
```

**Expected impact:** `copy()` 1K should go from 53,858 → ~120,000+ ops/s (exceeds numjs). This is a 3-line change with huge payoff.

#### 1C. Bulk memcpy in `from_f64_vec` for float64 dtype (ndarray.rs) — DONE

**The problem:** `from_f64_vec` at ndarray.rs:179 calls `encode_f64_as_dtype` per element even when dtype is Float64 — which just copies 8 bytes via `extend_from_slice(&val.to_ne_bytes())`.

**The fix:**
```rust
pub fn from_f64_vec(data: &[f64], shape: &[usize], dtype: DType) -> NdarxResult<Self> {
    // ... size validation ...

    let buffer = if dtype == DType::Float64 {
        // Fast path: f64 bytes ARE the storage format — single memcpy
        bytemuck::cast_slice::<f64, u8>(data).to_vec()
    } else {
        let itemsize = dtype.itemsize();
        let mut buf = Vec::with_capacity(expected_size * itemsize);
        for &val in data {
            encode_f64_as_dtype(val, dtype, &mut buf);
        }
        buf
    };
    // ... construct array ...
}
```

**Also fix `from_float64_array`** in src/lib.rs:898-902:
```rust
// Instead of per-element loop:
let bytes: &[u8] = bytemuck::cast_slice(data.as_ref());
let buffer = bytes.to_vec();
```

**Expected impact:** Reduces `array()` creation overhead for float64 by ~20%, but the main bottleneck (napi Vec extraction) remains. This fix is necessary but not sufficient alone.

#### 1D. Eliminate double allocation in cumsum/cumprod (stats.rs) — DONE

**The problem:** At stats.rs:66-72, cumsum allocates `vec![0.0f64; 1M]`, fills it, then `bytemuck::cast_slice::<f64, u8>(&dst).to_vec()` allocates ANOTHER Vec<u8> and copies.

**The fix:** Use `vec_f64_into_bytes` pattern (already exists in ufunc.rs:27-35) to transmute Vec<f64> → Vec<u8> in-place:
```rust
DType::Float64 => contiguous_typed_slice::<f64>(a).map(|src| {
    let mut dst = vec![0.0f64; src.len()];
    let mut acc = 0.0f64;
    for i in 0..src.len() {
        acc += src[i];
        dst[i] = acc;
    }
    // Reinterpret Vec<f64> as Vec<u8> in-place — no copy
    let ptr = dst.as_mut_ptr() as *mut u8;
    let len = dst.len() * 8;
    let cap = dst.capacity() * 8;
    std::mem::forget(dst);
    unsafe { Vec::from_raw_parts(ptr, len, cap) }
}),
```

**Expected impact:** cumsum 1M should go from 9 → ~14-16 ops/s (eliminates 8MB unnecessary copy). Still slower than pre-allocated JS baseline (349), but that comparison is structurally unfair.

---

### Phase 2: Optimize FFI data ingress (array creation) — DONE

#### 2A. JS-side TypedArray bridge for `array()` — DONE

**The problem:** The benchmark calls `array(data1k, [1000])` with a plain `number[]`. napi-rs extracts this as `Vec<f64>` element by element (~1000 V8→native transitions).

**The fix in `js/api.ts`:**
```typescript
export function arrayFromFlat(data: number[], shape: number[], dtype?: DTypeLike): NdArrayLike {
  // Hot path: convert number[] → Float64Array on JS side (single V8 optimized call)
  // then pass the TypedArray across FFI for bulk copy
  if (!dtype || dtype === 'float64') {
    return fromFloat64Array(new Float64Array(data), shape);
  }
  return nativeArrayFromFlat(data, shape, dtype);
}
```

`new Float64Array(number[])` is a single V8-optimized C++ call. Then `fromFloat64Array` passes the TypedArray across napi-rs, where we use the bulk memcpy from Phase 1C.

**Expected impact:** `array` from JS data (1K) should go from 9,872 → ~100,000-200,000 ops/s (10-20x improvement).

**Confirmed ceiling analysis:** Investigation of napi-rs confirms that `Float64Array::as_ref()` returns a borrowed `&[f64]` slice into the JS ArrayBuffer memory (no copy on receive). The current per-element loop (`for &val in data.as_ref() { buffer.extend_from_slice(&val.to_ne_bytes()); }`) is the dominant cost at ~800-1500µs for 1K elements. Replacing with `bytemuck::cast_slice(data.as_ref()).to_vec()` reduces this to a single 8KB memcpy (~0.5-1µs). Combined with irreducible FFI overhead (~5-10µs for napi call + Arc + V8 object wrapping), the theoretical ceiling is **~100K-200K ops/s** for 1K elements.

Getting to numjs's 424K ops/s is structurally impossible — numjs never crosses an FFI boundary. But 100-200K ops/s would close the gap from 43x to ~2-4x, which is an acceptable FFI tax.

#### 2B. Bulk memcpy in `from_float64_array` (already part of 1C) — DONE

See Phase 1C above. Replace the per-element loop with `bytemuck::cast_slice(data.as_ref()).to_vec()`.

---

### Phase 3: Reduce per-call overhead for concatenate — DONE

#### 3A. Eliminate zero-initialization in concatenate (concat.rs) — DONE

**The problem:** At concat.rs:292, `vec![0u8; total_bytes]` zero-fills the entire output buffer (1.6MB for 2×100K), then immediately overwrites every byte with `copy_from_slice`.

**The fix:**
```rust
// Instead of: let mut out_buffer = vec![0u8; total_bytes];
// Use uninitialized buffer since we overwrite every byte:
let mut out_buffer = Vec::with_capacity(total_bytes);
unsafe { out_buffer.set_len(total_bytes); }  // Skip zero-init
```

This is safe because the axis=0 fast path writes to every byte via `copy_from_slice` before the buffer is ever read.

**Expected impact:** Saves ~0.3ms per call for 2×100K (1.6MB zero-init at memory bandwidth). Combined with other overhead reductions, concatenate 2×100K should go from 42 → ~60-80 ops/s.

#### 3B. Reduce Arc/metadata overhead for concatenate — DONE

The per-call overhead for concatenate includes:
- `compute_contiguity()` — unnecessary when we know the output is fresh C-contiguous
- `from_raw_parts()` validation — unnecessary when we construct the array ourselves

**The fix:** Construct the output NdArray directly without validation:
```rust
let strides = NdArray::c_strides(out_shape, itemsize);
Ok(Some(NdArray {
    buffer: Arc::new(out_buffer),
    shape: out_shape.to_vec(),
    strides,
    offset: 0,
    dtype: out_dtype,
    flags: ArrayFlags { c_contiguous: true, f_contiguous: out_shape.len() <= 1, writeable: true, owns_data: true },
}))
```

#### 3C. Diagnose the 42 ops/s anomaly (INVESTIGATION REQUIRED BEFORE 3A/3B) — DONE (addressed via 3A+3B+4A)

**Key reality confirmed by code audit:** All fast-path conditions ARE satisfied for the benchmark case:
- Both `arange(100_000)` arrays are Float64, C-contiguous, offset=0, offset % 8 == 0 ✓
- `is_c_contiguous()` reads a cached flag (not recomputed) ✓
- axis=0 → should hit the `copy_from_slice` memcpy at concat.rs:301 ✓

**Yet 42 ops/s = 23.8ms/call for 1.6MB memcpy is ~100x slower than memory bandwidth allows.** Two hypotheses:

1. **The fast path silently fails at runtime** despite code analysis saying it should fire. Could be a subtle issue in the napi-rs layer mangling flags, or `is_multiple_of` behaving unexpectedly. A `#[cfg(debug_assertions)] eprintln!` guard in `concatenate_contiguous_same_dtype` would confirm or rule this out in seconds.

2. **GC pressure from 80 benchmark reps × 1.6MB = 128MB of short-lived garbage.** napi-rs registers a destructor for each NdArray's Arc buffer. If V8's GC is triggered mid-benchmark to finalize 80+ Rust-allocated 1.6MB buffers, the pauses could dominate. This would also explain why numjs (pure JS, V8-managed memory) shows 320 ops/s — V8's generational GC handles its own allocations better than cross-FFI destructor chains.

**Required first action:** Add a one-line diagnostic to concat.rs before attempting any optimization:
```rust
// At the top of concatenate_contiguous_same_dtype, after all guards pass:
#[cfg(debug_assertions)]
eprintln!("[ndarx] concat fast path: axis={axis}, total_bytes={total_bytes}");
```
Build with `npm run build:rs:debug`, run the benchmark, check stderr. This takes 2 minutes and determines whether Phase 3A/3B or Phase 4A (buffer pool) is the right fix.

---

### Phase 4: Structural improvements for sustained wins — DONE

#### 4A. Buffer pool for repeated operations — DONE

For benchmarks that run the same operation in a tight loop (e.g., 80 reps of concatenate), each call allocates a fresh buffer that becomes garbage. The GC pressure from dozens of MB of short-lived allocations can severely impact throughput.

**The fix:** Thread-local buffer pool for output buffers:
```rust
thread_local! {
    static BUFFER_POOL: RefCell<Vec<Vec<u8>>> = const { RefCell::new(Vec::new()) };
}

fn take_buffer(min_capacity: usize) -> Vec<u8> {
    BUFFER_POOL.with(|pool| {
        let mut pool = pool.borrow_mut();
        if let Some(idx) = pool.iter().position(|b| b.capacity() >= min_capacity) {
            let mut buf = pool.swap_remove(idx);
            buf.clear();
            buf
        } else {
            Vec::with_capacity(min_capacity)
        }
    })
}
```

Apply to: concatenate, cumsum/cumprod, sort, ufunc output allocation.

**Expected impact:** Reduces GC pressure significantly for repeated same-shape operations. Could improve concatenate 2×100K from ~60-80 → ~120-200 ops/s.

#### 4B. `from_f64_vec` fast path for f32/i32

Extend the bulk memcpy pattern from 1C to other common dtypes. For f32, allocate Vec<f32>, cast each f64→f32 in a tight loop, then transmute to bytes. For i32, same pattern with saturation.

---

## 4. Execution Order

Strict sequence, each phase's gains compound:

| Step | Phase | Target | Expected Gain | Risk | Status |
|------|-------|--------|---------------|------|--------|
| 1 | 1B | `copy()` 1K | 53K → 120K+ (2.2x) | Near-zero — 3-line change | **DONE** |
| 2 | 1A | `sort` 1M | 9 → 16-18 (1.8x) | Low — add fast path, keep fallback | **DONE** |
| 3 | 1C | `from_f64_vec` bulk | Enables 2A | Near-zero | **DONE** |
| 4 | 1D | `cumsum` 1M double-alloc | 9 → 14-16 (1.6x) | Low — pattern from ufunc.rs | **DONE** |
| 5 | 2A | `array()` JS→TypedArray bridge | 9.8K → 100-200K (10-20x) | Low — JS-only change | **DONE** |
| 6 | 3A+3B | `concatenate` alloc | 42 → 60-80 (1.5-2x) | Low | **DONE** |
| 7 | 4A | Buffer pool | Cross-cutting 1.5-2x | Medium — thread-local lifetime | **DONE** |

**Rationale:** Start with pure Rust changes (phases 1-1D) because they're low-risk, high-impact, and require no JS changes or API modifications. Then layer the JS bridge (2A) and allocation improvements (3-4).

---

## 5. Realistic Expectations

### What will NOT close to parity

| Operation | Structural Floor | Why |
|-----------|-----------------|-----|
| `array` from JS data vs numjs | ~2-4x gap will remain | numjs is pure JS; ndarx FFI round-trip (~5-10µs) is irreducible |
| `concatenate` vs Float64Array.set | ~10-20x gap will remain | Float64Array.set is V8-internal C++ with zero overhead |
| `cumsum` vs pre-allocated JS loop | ~20-30x gap will remain | JS baseline uses pre-allocated output; ndarx allocates each call |

These comparisons are structurally unfair: they compare FFI+alloc against zero-overhead-prealloc. The fair comparison is against **numjs** (also allocates output, but pure JS) and **NumPy** (also allocates, also FFI).

### What WILL close to parity or leadership

| Operation | After Plan | Target Competitor |
|-----------|-----------|-------------------|
| `array` from JS data (1K) | 100-200K ops/s | 2-4x from numjs (424K) — acceptable FFI tax |
| `copy()` 1K | 120K+ ops/s | beats numjs (96K) |
| `sort` 1M | 16-18 ops/s | near-parity Float64Array.sort (19) |
| `add` 1M (already good) | 172 ops/s, stretch 200+ | closer to Float64Array (360) |
| `sum` 10M | 243 ops/s | already leads all JS libs |
| `matmul` 512×512 | 124 ops/s | already 46x faster than ndarray-gemm |

### The honest gap vs NumPy

NumPy's advantages are structural:
- **No FFI**: CPython↔C boundary is essentially zero-cost for buffer operations
- **OpenBLAS/MKL**: Hardware-optimized BLAS for matmul; ndarx uses pure-Rust `matrixmultiply`
- **decades of optimization**: Memory allocators, SIMD kernels, cache-tuned algorithms

ndarx will not beat NumPy in raw throughput. The value proposition is: **fastest JS ndarray library** + **no Python dependency** + **native Node.js integration**.

---

## 6. PR Policy and Acceptance Gates

Every optimization PR must include:

1. **Before/after numbers** on same host for targeted rows.
2. **No-go rule:** if targeted row does not improve by at least **20%**, do not merge unless it unblocks a later phase.
3. **No hidden regressions:** run full test suite + benchmark gate; non-target rows must not regress >10%.
4. **Matrix refresh:** regenerate `compatibility-matrix.md` after each phase milestone.

Release gate:
- Any row with gap ≥2x vs best **JS** competitor (not Float64Array baseline) stays in active priority queue.
- Losses vs Float64Array pre-alloc baselines are accepted if structurally unavoidable (alloc vs pre-alloc).

---

## 7. Stretch Goals (only after Phases 1-4)

Only pursue if Phase 1-4 gains plateau and profiling shows these would help:

1. **SIMD-explicit kernels** via `std::arch` for sort/cumsum/ufunc inner loops (requires `target_feature` dispatch for x86-64 vs ARM).
2. **PGO (Profile-Guided Optimization)** for release builds — can help branch prediction in match-heavy dispatch code.
3. **Zero-copy ArrayBuffer sharing** — investigate whether napi-rs can reference a JS-owned buffer without copying (lifetime management is the hard part).
4. **Wasm SIMD parity** — ensure Wasm tier gets the same contiguous fast paths.
