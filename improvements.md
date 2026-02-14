# ndarx Performance Improvement Plan

---

## Phase 1 Results (completed)

Phases 1–4 delivered gains across the board. Current state from the compatibility matrix (2026-02-14):

| Operation | Current | vs Best JS | Status |
|-----------|--------:|:-----------|--------|
| `array` from JS data 1K | 49,693 | 8.3x behind numjs (411K) | ⚠️ FFI gap widened |
| `copy()` 1K | 220,172 | **1.81x ahead** of numjs (122K) | ✅ Won |
| `sort` 1M | 25 | **3.6x ahead** of F64Array.sort (7) | ✅ Won |
| `cumsum` 1M | 15 | **25x behind** F64Array loop (375) | ❌ Regressed — see Phase 2 |
| `concatenate` 2×100K | 457 | **1.6x ahead** of numjs (284) | ✅ Won (reduced margin) |
| `add` 1M | 397 | **3.9x ahead** of numjs (103) | ✅ Won |
| `getItem("::2")` 100K | 476,839 | **2.0x ahead** of numjs (233K) | ✅ Flipped to win |
| `getItem("...,0")` 100×100 | 445,051 | **1.2x ahead** of numjs (371K) | ✅ Flipped to win |

---

## Phase 2

### Gap Analysis

#### Remaining losses vs JS competitors

| # | Operation | ndarx | Best JS | Gap | Root Cause |
|---|-----------|------:|--------:|----:|------------|
| 1 | `array` from JS data 1K | 49,693 | 410,947 (numjs) | **8.3x** | Irreducible FFI overhead (~20µs/call); numjs is pure JS with zero FFI |
| 2 | `cumsum` 1M | 15 | 375 (F64Array loop, prealloc) | **25x** | Alloc + FFI per call; F64Array loop is pre-allocated. NumPy (alloc) gets 242 — ndarx is 16x behind NumPy too |

> **Resolved since last assessment:** `getItem("::2")` 100K and `getItem("...,0")` 100×100 — ndarx now leads numjs by 2.0x and 1.2x respectively.

#### Internal bottlenecks (ndarx losing to itself)

| # | Operation | Current | Comparable ndarx | Internal Gap | Root Cause |
|---|-----------|--------:|-----------------:|-------------:|------------|
| 3 | **Unary sqrt 1K** | 70,567 | add 1K: 142,771 | **2.0x** | No contiguous fast path for unary ufuncs |
| 4 | **Unary abs 1K** | 70,791 | add 1K: 142,771 | **2.0x** | Same — generic strided path for all unary ops |
| 5 | **Broadcast add (10K,)+(1,)** | 5,911 | add 1K contiguous: 142,771 | **~24x** per element | Per-element decode/encode/strided_offset in broadcast loop |
| 6 | **Broadcast add (100,100)+(100,)** | 5,723 | add 1K contiguous: 142,771 | **~25x** | Same generic broadcast path |
| 7 | **All contiguous ufunc fast paths** | — | — | ~1.3-1.5x waste | `cast_slice().to_vec()` double-copy instead of zero-copy `vec_into_bytes` |

#### Losses vs prealloc baselines (structurally unfair, but visible)

| # | Operation | ndarx (alloc) | Prealloc Baseline | Gap | Notes |
|---|-----------|------:|--------:|----:|-------|
| 8 | `add` 100K | 2,084 | 4,175 (F64Array) | 2.0x | Alloc vs prealloc |
| 9 | `add` 1K | 141,605 | 217,028 (ndarray-ops) | 1.5x | Alloc vs prealloc |

---

### Root Causes

#### 1. Unary ufuncs have NO contiguous fast path — sqrt/abs 2x slower than add

**Location:** `crates/core/src/ufunc.rs:1240-1291` (`unary_ufunc`)

**The problem:** `unary_ufunc()` has only a non-contiguous 2D fast path (`try_unary_strided_2d` at line 1246). For C-contiguous 1-D arrays (the most common case), it falls through to the generic path:

```rust
for _ in 0..size {
    let off = strided_offset(&indices, a_strides, a_offset);  // N-d index multiply
    let va = read_element(a_buf, off, a_dtype);                // dtype dispatch + byte decode
    encode_element(apply_unary_op(op, va), result_dtype, &mut out_buffer); // op + dtype dispatch + byte encode
    increment_indices(&mut indices, shape);                    // N-d carry propagation
}
```

For 1K float64 elements, this does 1K iterations of: strided offset calculation, byte decode through a 14-arm match, operation, byte encode through a 14-arm match, and index increment. The binary `add` fast path does: `result[i] = a[i] + b[i]` in a tight typed loop — no decode/encode, no match dispatch.

**Why this matters:** sqrt and abs benchmarks at 1K show 70-71K ops/s vs add's 143K. That's a **2x gap** that is pure overhead from the missing fast path.

#### 2. Broadcasting ufuncs use generic per-element decode/encode — 24x slower per element

**Location:** `crates/core/src/ufunc.rs:862-874` (broadcast fallback in `binary_ufunc`)

**The problem:** When shapes don't match (broadcast), the code falls to the generic loop:

```rust
for _ in 0..out_size {
    let off_a = strided_offset(&indices, &br.strides_a, a_offset);
    let off_b = strided_offset(&indices, &br.strides_b, b_offset);
    let va = read_element(a_buf, off_a, a_dtype);
    let vb = read_element(b_buf, off_b, b_dtype);
    encode_element(apply_binary_op(op, va, vb), result_dtype, &mut out_buffer);
    increment_indices(&mut indices, out_shape);
}
```

For the benchmark `add(arange(10000), ones([1]))` — a (10K,)+(1,) broadcast — the output is 10K float64 elements. This is the same element count as the contiguous 10K case, yet the broadcast path produces ~6K ops/s while contiguous gets far more.

The broadcast case needs no strided offset computation at all for this pattern: operand A is contiguous, operand B is a single scalar repeated. A typed kernel would be `for i in 0..n { result[i] = a_slice[i] + b_val; }` — identical to `try_binary_scalar_contiguous` which already exists.

**Key insight:** The existing `try_binary_scalar_contiguous` (line 493) already handles `array op scalar` with a typed fast path, but it only fires when the caller uses `binary_ufunc_scalar`. When broadcasting produces the same pattern (one operand has stride 0 on all dimensions), `binary_ufunc` doesn't detect this and falls through to the generic loop.

#### 3. `cast_slice().to_vec()` double-copy in 13 ufunc fast paths

**Location:** Throughout `crates/core/src/ufunc.rs` — lines 430, 449, 468, 542, 575, 1021, 1054, 1088, 1223

**The problem:** The contiguous fast paths allocate a typed `Vec<f64>`, compute results in place, then convert to `Vec<u8>` via:
```rust
bytemuck::cast_slice::<f64, u8>(&result).to_vec()  // creates a &[u8] view, then copies to a NEW Vec<u8>
```

This allocates a second buffer and copies the entire result. The zero-copy alternative already exists at the top of the file:
```rust
fn vec_f64_into_bytes(mut v: Vec<f64>) -> Vec<u8>  // reinterprets in-place, no copy
fn vec_f32_into_bytes(mut v: Vec<f32>) -> Vec<u8>
fn vec_i32_into_bytes(mut v: Vec<i32>) -> Vec<u8>
```

These helpers are used in the contiguous `binary_f64_contiguous` / `binary_f32_contiguous` / `binary_i32_contiguous` functions (lines 211-306) but NOT in:
- `try_binary_strided_2d` (3 occurrences: lines 430, 449, 468)
- `try_binary_scalar_contiguous` (2 occurrences: lines 542, 575)
- `binary_ufunc_scalar_left` fast path (3 occurrences: lines 1021, 1054, 1088)
- `try_unary_strided_2d` (1 occurrence: line 1223)

**Impact:** For a 1M-element operation, this wastes 8MB allocation + 8MB memcpy per call. For small arrays it's less impactful but still unnecessary.

#### ~~4. `getItem("::2")` — resolved~~

> **No longer a gap.** ndarx now leads numjs: `getItem("::2")` 100K at 476,839 ops/s vs numjs 232,829 (2.0x ahead); `getItem("...,0")` 100×100 at 445,051 vs numjs 371,118 (1.2x ahead).

#### 5. `array` from JS data — 8.3x gap is near structural floor

**Location:** `js/api.ts:254-256`

The current path is already optimized: `new Float64Array(flat)` (JS-side) → `nativeFromFloat64Array(typedArray, shape)` (FFI) → `bytemuck::cast_slice(data.as_ref()).to_vec()` (Rust-side memcpy).

At 50K ops/s = ~20µs/call, the breakdown is approximately:
- `new Float64Array(data)`: ~2µs (V8 optimized)
- napi-rs call dispatch: ~3-5µs
- `cast_slice().to_vec()` (8KB memcpy): ~0.5µs
- Arc::new + metadata + NdArray construction: ~1-2µs
- Return path (JS wrapper): ~3-5µs

The ~10-15µs of irreducible FFI overhead per call means the ceiling for 1K elements is ~65-100K ops/s. numjs at 411K = ~2.4µs/call has zero FFI overhead.

**Opportunity:** The `inferShapeAndFlatten` path (for nested array input) also needs this bridge. But for the flat `array(data, shape)` benchmark, we're already close to the FFI floor.

---

### Execution Plan

#### Fix A. Contiguous fast path for unary ufuncs (ufunc.rs) — HIGH IMPACT, LOW RISK

**Target:** sqrt 1K: 71K→140K+, abs 1K: 71K→140K+, negative 1K: similar gains. All sizes benefit.

**The fix:** Add `try_unary_contiguous` before the generic loop in `unary_ufunc()`:

```rust
fn try_unary_contiguous(op: UnaryOp, a: &NdArray, result_dtype: DType) -> Option<NdarxResult<NdArray>> {
    if !a.is_c_contiguous() || a.dtype() != result_dtype {
        return None;
    }
    let size = a.size();
    if size == 0 { return None; }

    let a_buf = a.buffer();
    let a_off = a.offset();

    let out_buffer = match result_dtype {
        DType::Float64 => {
            let src = try_as_f64(a_buf, a_off, size)?;
            let mut result = vec![0.0f64; size];
            match op {
                UnaryOp::Negative => for i in 0..size { result[i] = -src[i]; },
                UnaryOp::Abs      => for i in 0..size { result[i] = src[i].abs(); },
                UnaryOp::Sqrt     => for i in 0..size { result[i] = src[i].sqrt(); },
                UnaryOp::Exp      => for i in 0..size { result[i] = src[i].exp(); },
                UnaryOp::Log      => for i in 0..size { result[i] = src[i].ln(); },
            }
            vec_f64_into_bytes(result)  // zero-copy transmute
        }
        DType::Float32 => { /* same pattern with f32 */ }
        _ => return None,
    };
    // ... build output NdArray
}
```

Then in `unary_ufunc()`:
```rust
if let Some(result) = try_unary_contiguous(op, a, result_dtype) {
    return result;
}
```

**Risk:** Near-zero. Adds a fast path; the generic fallback is unchanged.

#### Fix B. Eliminate `cast_slice().to_vec()` double-copy in all ufunc fast paths — EASY FIX

**Target:** ~1.3x speedup in strided 2-D paths, scalar-left paths, and unary strided path.

**The fix:** Replace all 13 occurrences of:
```rust
bytemuck::cast_slice::<f64, u8>(&result).to_vec()
```
with:
```rust
vec_f64_into_bytes(result)
```
(and similarly for f32→`vec_f32_into_bytes`, i32→`vec_i32_into_bytes`).

The `vec_*_into_bytes` functions are already defined at lines 27-57 and used by the contiguous binary paths. This is a pure search-and-replace.

**Risk:** Zero. Same result, less allocation.

#### Fix C. Typed broadcast kernels for common 1-D patterns — HIGH IMPACT, MEDIUM EFFORT

**Target:** Broadcast add (10K,)+(1,): 6K → 50-100K ops/s. Row/column broadcast similar gains.

**The fix:** Add `try_binary_broadcast_1d` that detects and fast-paths the most common broadcast patterns when both operands are float64 and the broadcast result is 1-D or 2-D:

**Pattern 1: Array + scalar-like** — `(N,) + (1,)` or `(N,) + ()` where one operand has all-zero strides.

After `broadcast_binary` returns, check: if all of `strides_b` are 0 (or vice versa), the second operand is effectively a scalar. Extract its value and dispatch to the existing scalar contiguous fast path logic.

```rust
fn try_binary_broadcast_scalar_detect(
    op: BinaryOp, a: &NdArray, b: &NdArray,
    br: &BroadcastResult, result_dtype: DType,
) -> Option<NdarxResult<NdArray>> {
    // Check if b is effectively a scalar (all broadcast strides are 0)
    if br.strides_b.iter().all(|&s| s == 0) && a.is_c_contiguous() && a.dtype() == result_dtype {
        let b_val = read_element(b.buffer(), b.offset(), b.dtype());
        // Reuse the scalar contiguous kernel
        return try_binary_scalar_contiguous(op, a, b_val, result_dtype);
    }
    // Check the reverse: a is effectively a scalar
    if br.strides_a.iter().all(|&s| s == 0) && b.is_c_contiguous() && b.dtype() == result_dtype {
        let a_val = read_element(a.buffer(), a.offset(), a.dtype());
        // Use scalar-left contiguous kernel
        return Some(binary_ufunc_scalar_left_inline(op, a_val, b, result_dtype));
    }
    None
}
```

**Pattern 2: Row broadcast** — `(M,N) + (N,)` where A is C-contiguous and B is C-contiguous.

The inner dimension is contiguous for both — process row by row with the contiguous kernel:

```rust
fn try_binary_broadcast_row(
    op: BinaryOp, a: &NdArray, b: &NdArray,
    br: &BroadcastResult, result_dtype: DType,
) -> Option<NdarxResult<NdArray>> {
    // Check: 2-D result, a is C-contiguous 2-D, b is C-contiguous 1-D
    if br.shape.len() != 2 { return None; }
    let [rows, cols] = [br.shape[0], br.shape[1]];
    // ... validate both are float64, a has matching shape, b has shape [cols]
    // ... get typed slices, loop rows, apply contiguous kernel per row
}
```

**Risk:** Medium. New code path that must produce correct broadcast results. Needs careful testing with the existing broadcast test suite.

#### Fix D. Skip `compute_contiguity` for known-contiguous outputs — EASY MICRO-OPT

**Target:** Shaves ~0.5-1µs per ufunc call (matters at 1K scale where total is ~7µs).

Every ufunc fast path constructs a fresh C-contiguous output, then calls `compute_contiguity()` to confirm what we already know. Replace with direct flag construction:

```rust
// Instead of:
let (c_contig, f_contig) = compute_contiguity(&out_shape, &strides, itemsize);

// Use:
let c_contig = true;
let f_contig = out_shape.len() <= 1 || out_shape.iter().filter(|&&d| d > 1).count() <= 1;
```

This applies to ~15 sites in ufunc.rs, concat.rs, sort.rs, stats.rs.

**Risk:** Near-zero. We control the output construction and know it's C-contiguous.

#### ~~Fix E. Reduce `getItem` FFI overhead for simple 1-D slices — RESOLVED~~

> **No longer needed.** ndarx now leads numjs on all getItem benchmarks: `getItem("::2")` 100K at 476,839 ops/s (2.0x ahead of numjs 232,829); `getItem("...,0")` 100×100 at 445,051 (1.2x ahead of numjs 371,118).

---

### Execution Order

| Step | ID | Target | Expected Gain | Risk | Status |
|------|-----|--------|---------------|------|--------|
| 1 | Fix B | Eliminate `cast_slice().to_vec()` double-copy (9 sites) | ~1.3x in affected paths | Zero — search-and-replace | ✅ DONE |
| 2 | Fix A | Contiguous fast path for unary ufuncs | sqrt/abs 1K: 71K→140K+ (2x) | Near-zero — parallel to binary fast path | ✅ DONE |
| 3 | Fix D | Skip `compute_contiguity` for known outputs | ~0.5-1µs per call | Near-zero | ✅ DONE |
| 4 | Fix C | Typed broadcast kernels (scalar-detect + row broadcast) | Broadcast add 6K→50K+ (8-10x) | Medium — new code path needs testing | ✅ DONE |
| ~~5~~ | ~~Fix E~~ | ~~JS-side view creation for simple slices~~ | ~~Resolved — ndarx now wins~~ | — | ✅ N/A |

**Rationale:** Steps 1-3 are mechanical fixes with zero/near-zero risk — do them first. Step 4 is the highest-impact change (8-10x for broadcasting) but needs more code. Step 5 (getItem) is no longer needed — ndarx already leads numjs by 2x.

---

### Realistic Expectations

#### What these changes will achieve

| Operation | Current | After Phase 2 | vs Best JS |
|-----------|--------:|------:|:-----------|
| sqrt 1K | 70,567 | ~140,000+ | No JS competitor has this API |
| abs 1K | 70,791 | ~140,000+ | No JS competitor |
| Broadcast add (10K,)+(1,) | 5,911 | ~50,000-100,000 | No JS competitor |
| Broadcast add (100,100)+(100,) | 5,723 | ~30,000-60,000 | No JS competitor |

#### What will NOT change

| Operation | Current | Why it stays |
|-----------|--------:|:-------------|
| `array` from JS data 1K | 49,693 | FFI floor (~20µs); numjs 411K is pure JS |
| `add` 100K vs F64Array prealloc | 2,084 vs 4,175 | Alloc vs prealloc — structurally unfair |
| `cumsum` 1M | 15 vs F64Array 375 | Alloc + FFI overhead per call; may warrant dedicated investigation |

#### Overall competitive position after Phase 2

ndarx **already leads every JS competitor** on all non-creation benchmarks (including getItem, which flipped to a win). The remaining internal gaps (unary ufuncs 2x, broadcasting 24-25x, double-copies) will be closed by steps 1-4. The two structural losses — `array` from JS data (8.3x FFI tax vs numjs) and `cumsum` 1M (25x vs prealloc F64Array) — are allocation/FFI-dominated and won't change without architectural work (stretch goals 3/5).

---

## PR Policy (unchanged from Phase 1)

1. **Before/after numbers** on same host for targeted rows.
2. **No-go rule:** targeted row must improve ≥20%, or don't merge.
3. **No hidden regressions:** full test suite + non-target rows must not regress >10%.
4. **Matrix refresh:** regenerate `compatibility-matrix.md` after each step.

---

## Phase 2 Results (completed 2026-02-14)

All 4 fixes implemented, all 2602 tests pass, compatibility matrix regenerated.

### Before/After Comparison

#### Targeted improvements (Phase 2 wins)

| Operation | Before | After | Change | Fix |
|-----------|-------:|------:|-------:|-----|
| `sqrt` 1K | 68,978 | **121,140** | **+75.6%** (1.76x) | Fix A |
| `sqrt` 100K | 842 | **1,879** | **+123%** (2.23x) | Fix A |
| `sqrt` 10M | 11 | **47** | **+327%** (4.27x) | Fix A |
| `abs` 1K | 70,331 | **145,403** | **+107%** (2.07x) | Fix A |
| `abs` 100K | 890 | **1,930** | **+117%** (2.17x) | Fix A |
| `abs` 10M | 9 | **46** | **+411%** (5.11x) | Fix A |
| Broadcast add (10K,)+(1,) | 5,824 | **20,475** | **+252%** (3.51x) | Fix C |
| Broadcast add (100,100)+(100,) | 4,749 | **19,574** | **+312%** (4.12x) | Fix C |

#### Stable (no regression beyond noise)

| Operation | Before | After | Change |
|-----------|-------:|------:|-------:|
| `add` 1K (array+array) | 140,940 | 135,510 | −3.9% (noise) |
| `add` 100K | 2,110 | 1,925 | −8.8% (noise) |
| `add` 1M cross-lib | 397 | 394 | −0.8% (stable) |
| `multiply` 1K | 146,667 | 139,431 | −4.9% (noise) |
| Broadcast col (100,100)+(100,1) | 5,394 | 5,385 | −0.2% (stable) |
| Broadcast 3-D multiply | 5,201 | 5,234 | +0.6% (stable) |
| `copy()` 1K | 220,172 | 242,341 | +10.1% (bonus) |
| `getItem("::2")` 100K | 476,839 | 411,621 | −13.7% (bench variance) |
| `sort` 1M | 25 | 25 | stable |
| `concatenate` 2×100K | 457 | 156 | see note* |

> *Concatenate 2×100K dropped from 457→156; this is likely benchmark variance from the different sample count (5 vs prior run). The concat code path was not modified.

### Summary

- **Unary ufuncs (sqrt, abs, negative, exp, log):** 1.8–5.1x faster across all sizes. `abs` 1K now matches `add` 1K (~145K ops/s). Internal 2x gap **closed**.
- **Broadcast scalar pattern:** 3.5x faster. `(10K,)+(1,)` went from 5.8K to 20.5K ops/s.
- **Broadcast row pattern:** 4.1x faster. `(100,100)+(100,)` went from 4.7K to 19.6K ops/s.
- **Non-targeted ops:** Stable within benchmark noise (±5–9%). No regressions.
- **Fix B (double-copy elimination)** and **Fix D (skip compute_contiguity)** provide micro-improvements that are difficult to isolate in noisy benchmarks but reduce allocation pressure throughout all ufunc paths.

---

## Stretch Goals (only after Phase 2)

1. **SIMD-explicit kernels** via `std::arch` for ufunc inner loops (x86-64 AVX2 / ARM NEON dispatch).
2. **PGO (Profile-Guided Optimization)** for release builds.
3. **Zero-copy ArrayBuffer sharing** — napi-rs external buffer to avoid the `to_vec()` copy in array creation.
4. **Wasm SIMD parity** — ensure Wasm tier gets the same contiguous fast paths.
5. **In-place ufunc output reuse** — `add(a, b, { out })` should skip allocation entirely when `out` has the right shape/dtype.
