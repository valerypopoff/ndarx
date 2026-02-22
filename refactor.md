# ndarx Refactor Plan

Architectural refactoring to make the codebase modular, locally improvable, and resilient to silent performance regressions. Every phase targets a specific structural problem; local improvements to individual operations become safe and easy after this refactor.

**Baseline snapshot (pre-refactor-2):** Previous refactor complete (Phases 1-10), all tests green, multiply workaround in place (threshold 0). Head-to-head: 164W/70L, 453/467 implemented, 2619 tests.

---

## Historical Context (from changes.md)

Key lessons from prior improvement rounds that inform this plan:

1. **Brand-check fast path is critical** (change #26 step 1a): Adding `__ndarx_NdArrayLite__` brand checks to skip `getContiguousF64View()` overhead drove a **+382.8%** ufunc 1K improvement. Any Phase 3 refactoring must preserve this fast path — the brand check is ~100x cheaper than the generic view check.

2. **JS-lite fast paths have a ceiling** (changes #18, #19): Small-size JS paths for creation and ufuncs underperformed targets. `multiply` 1K reached only 66K ops/s vs >=250K target. `zeros` 1K: 128K vs >=300K. The FFI + NdArray construction cost floor is real — JS-lite helps most when it *avoids* crossing FFI entirely, not when it must promote afterward.

3. **Reduction dispatch was intentionally kept explicit** (change #27, refactor.md Phase 4 SKIPPED): The previous refactor evaluated and rejected generic reduction dispatch due to "readability/complexity/perf tradeoffs." Phase 5 of this plan takes a different approach (macro code-gen, not higher-order dispatch) but must be evaluated against this prior decision.

4. **Pool LRU is explicitly marked as future work** (change #22): "Full long-horizon pool architecture (LRU + finalization-driven return) remains future work." Phase 4 addresses this directly.

5. **Open regressions from prior work** that are not addressed in this structural refactor but should be tracked:
   - transpose view: -18.7% (change #26 Phase 5)
   - FFT 1024: -11.1%, rfft 256: -21.3% (change #26 Phase 4)
   - concat 2x100K: -18.0% (change #26)
   - linalg 512x512: -13.9% (change #26)
   - sort 1K: mixed results across iterations (52K → 38K → 66K)

---

## Guiding Principles

1. **No regressions.** Every phase gates on `npm run test:ci` + `npm run test:gold` + `npm run test:crossval` green.
2. **Measure before and after.** `npm run bench` on affected code paths. No >5% slowdowns on any metric.
3. **One concern per commit.** Each sub-step is a single, reviewable commit.
4. **Decouple representation from execution.** Whether an array is NdArrayLite or native should never implicitly determine which kernel runs.
5. **Centralize policy, distribute mechanism.** Threshold decisions live in one place; individual kernels are self-contained and independently tunable.

---

## Problem Summary

The codebase has 6 structural issues that create friction for local performance work:

| # | Problem | Impact |
|---|---------|--------|
| 1 | JS-side dispatch thresholds scattered across 4 files | Tuning one op risks breaking another; no single source of truth |
| 2 | Representation choice (lite vs native) entangled with execution choice (JS loop vs Rust kernel) | Constructor returns NdArrayLite → silently changes which kernel runs downstream |
| 3 | Four redundant lite→native promotion helpers doing the same thing | Inconsistent promotion semantics; hard to add caching/batching |
| 4 | Unbounded pooled output caches grow forever | Memory leak in long-running programs with varied array shapes |
| 5 | Typed reduction functions duplicated across 4 dtypes (~300 LOC) | Bug fixes/optimizations must be applied 4 times |
| 6 | codec.rs panics on malformed input instead of returning Result | Thread crash on corrupted data at library boundary |

Additionally, several "quick wins" are documented below that become trivial once the structural work is done.

---

## Phase 1: Centralize JS-Side Dispatch Policy (~+60 LOC new file, ~-30 LOC net)

### Problem

Six threshold constants are scattered across 4 files, each controlling different aspects of the lite-vs-native decision:

| Constant | File | Value | Purpose |
|----------|------|-------|---------|
| `JS_UFUNC_THRESHOLD_CHEAP` | ufunc.ts:53 | 131,072 | Binary ufunc JS-lite cutoff |
| `JS_UFUNC_THRESHOLD_TRANSCENDENTAL` | ufunc.ts:54, p2-core.ts:629 | 131,072 | Unary transcendental JS-lite cutoff |
| `JS_CREATION_THRESHOLD_ELEMENTS` | api.ts:311 | 65,536 | arrayFromFlat lite creation cutoff |
| `JS_CREATION_THRESHOLD_BYTES` | loader.ts:915 | 524,288 | zeros/ones/arange lite creation cutoff |
| `JS_CONCAT_THRESHOLD_ELEMENTS` | api.ts:67 | 65,536 | Concatenation JS fast-path cutoff |
| `JS_CONCAT_MAX_ARRAYS` | api.ts:68 | 4 | Max arrays for JS concat fast path |

The `JS_UFUNC_THRESHOLD_TRANSCENDENTAL` constant is duplicated verbatim in two files. The creation thresholds use different units (elements vs bytes). Tuning requires editing multiple files with no guarantee of consistency.

### Step-by-step

**Step 1a (DONE): Create `js/dispatch-policy.ts` (~60 LOC)**

Create a single file that owns all JS-side dispatch thresholds:

```typescript
// js/dispatch-policy.ts
// Centralized dispatch policy for lite-vs-native and JS-vs-Rust decisions.
// All thresholds in one file so tuning is a single-file concern.

// --- Binary ufunc thresholds ---
export const LITE_BINARY_UFUNC_MAX_ELEMENTS = 131_072;

// --- Unary ufunc thresholds ---
export const LITE_UNARY_CHEAP_MAX_ELEMENTS = 131_072;
export const LITE_UNARY_TRANSCENDENTAL_MAX_ELEMENTS = 131_072;

// --- Creation thresholds ---
export const LITE_CREATION_MAX_ELEMENTS = 65_536;

// --- Concatenation thresholds ---
export const LITE_CONCAT_MAX_ELEMENTS = 65_536;
export const LITE_CONCAT_MAX_ARRAYS = 4;
```

Also export a `shouldCreateLite(totalElements, dtype)` helper:
```typescript
export function shouldCreateLite(totalElements: number, dtype?: string | null): boolean {
  return (dtype == null || dtype === 'float64') && totalElements <= LITE_CREATION_MAX_ELEMENTS;
}
```

**Step 1b (DONE): Update ufunc.ts** — Replace local constants with imports from `dispatch-policy.ts`. Delete lines 53-54.

**Step 1c (DONE): Update api.ts** — Replace `JS_CONCAT_THRESHOLD_ELEMENTS`, `JS_CONCAT_MAX_ARRAYS`, `JS_CREATION_THRESHOLD_ELEMENTS` with imports. Delete lines 67-68, 311.

**Step 1d (DONE): Update loader.ts** — Replace `JS_CREATION_THRESHOLD_BYTES` and `shouldUseF64CreationFastPath` with `shouldCreateLite` import. Unify the two creation threshold variants (elements vs bytes) into one elements-based threshold. Delete lines 915, 928-936.

**Step 1e (DONE): Update p2-core.ts** — Replace duplicated `JS_UFUNC_THRESHOLD_TRANSCENDENTAL` with import. Delete line 629.

### Per-op threshold overrides

The `makeBinaryUfunc` factory already accepts a per-op threshold override (multiply passes `0`). This pattern stays. The centralized constants are *defaults*; individual ops override when benchmarks justify it.

### Validation
- `npm run test:ci && npm run test:gold && npm run test:crossval`
- `npm run bench` — confirm no threshold behavior changed

---

## Phase 2: Unify Lite-to-Native Promotion (~-40 LOC)

### Problem

Four nearly identical "ensure native" functions exist across 3 files:

| Function | File | Line | Behavior |
|----------|------|------|----------|
| `ensureNativeApi(a)` | api.ts:70 | Calls `isNdArrayLite` → `toNative()` |
| `ensureNativeAllApi(arrays)` | api.ts:75 | Same, batched for arrays |
| `ensureNativeUfunc(a)` | ufunc.ts:98 | Calls `isNdArrayLite` → `toNative()` |
| `ensureNativeOut(out)` | ufunc.ts:192 | Calls `isNdArrayLite` → `toNative()` |
| `ensureNativeLoader(a)` | loader.ts:985 | Calls `isNdArrayLite` → `toNative()` |

All do exactly the same thing. If we change promotion semantics (e.g., add batch promotion, zero-copy for aligned buffers), we'd need to update 5 call sites across 3 files.

### Step-by-step

**Step 2a (DONE): Add `promote()` and `promoteAll()` to `ndarray-lite.ts`**

```typescript
/** Promote a value to native NdArray if it's NdArrayLite, otherwise pass through. */
export function promote<T>(a: T): T {
  if (isNdArrayLite(a)) return (a as unknown as NdArrayLite).toNative() as unknown as T;
  return a;
}

/** Promote all NdArrayLite elements in an array to native. */
export function promoteAll<T>(arrays: T[]): T[] {
  let needsCopy = false;
  for (let i = 0; i < arrays.length; i++) {
    if (isNdArrayLite(arrays[i])) { needsCopy = true; break; }
  }
  if (!needsCopy) return arrays;
  return arrays.map(promote);
}
```

**Step 2b (DONE): Replace all 5 helpers** across api.ts, ufunc.ts, and loader.ts with `promote()` / `promoteAll()` imports from ndarray-lite.ts. Delete the local helper functions.

### Why `ndarray-lite.ts`?

Promotion is fundamentally an NdArrayLite concern (it's the lite object that knows how to become native). Co-locating `promote()` with `toNative()` keeps the promotion contract in one place. If we later add zero-copy promotion for aligned buffers, or batch promotion, there's one function to change.

### Validation
- `npm run test:ci`
- `npm run bench` — promotion is unchanged; this is a pure code-motion refactor

---

## Phase 3: Decouple Representation from Execution in Ufuncs (~+20 LOC, ~-5 LOC)

### Problem

Currently, the ufunc dispatch logic in `makeBinaryUfunc` conflates two decisions:

1. **"Is the input NdArrayLite?"** (representation check)
2. **"Should I run the JS loop or the Rust kernel?"** (execution check)

The `tryFastBinaryLite` function (ufunc.ts:82-96) checks `__ndarx_NdArrayLite__` brand AND contiguity AND size in one pass. If any check fails, the entire input falls through to native — even if the data is already in JS heap and a JS loop would be faster.

This coupling caused the multiply regression: multiply's JS loop was slow, so we set threshold to 0, which forces *all* multiplies through native — including 8-element arrays where FFI overhead dominates.

### Historical constraint

The brand check (`__ndarx_NdArrayLite__`) was introduced in change #26 step 1a and is the primary driver of the +382.8% ufunc 1K improvement. It is ~100x cheaper than `getContiguousF64View()` (single property read vs dtype/view/length checks). **The brand check must be preserved as the primary fast path.** This phase adds a secondary fallback, not a replacement.

### Goal

Add a two-tier dispatch:
1. **Tier 1 (fast):** Brand check — same as today, near-zero overhead for NdArrayLite inputs.
2. **Tier 2 (fallback):** `getContiguousF64View` — catches native contiguous float64 arrays that could still benefit from JS loops at small sizes, without the FFI round-trip.

### Step-by-step

**Step 3a (DONE): Add `tryJSBinaryLoopGeneric` as a secondary fallback**

Keep `tryFastBinaryLite` unchanged. Add a new function that fires only when the brand check fails:

```typescript
function tryJSBinaryLoopGeneric(
  a: INdArray, b: INdArray,
  fn: (ad: Float64Array, bd: Float64Array, out: Float64Array, n: number) => void,
): NativeArray | null {
  // Slower path: uses getContiguousF64View (dtype + view + length checks).
  // Only reached when brand check fails (input is native, not NdArrayLite).
  const av = getContiguousF64View(a);
  const bv = getContiguousF64View(b);
  if (!av || !bv || av.length !== bv.length) return null;
  const n = av.length;
  const out = new Float64Array(n);
  fn(av, bv, out, n);
  return fastLiteFromF64(out, a.shape);
}
```

**Step 3b (DONE): Update `makeBinaryUfunc` dispatch order to two-tier**

```typescript
if (!opts?.out) {
  if (jsFastThreshold > 0 && a.size <= jsFastThreshold) {
    // Tier 1: brand check (near-zero cost, handles NdArrayLite).
    const fast = tryFastBinaryLite(a, b, loopFn);
    if (fast) return trackArenaResult(fast);
    // Tier 2: generic view check (handles native contiguous float64).
    const gen = tryJSBinaryLoopGeneric(a, b, loopFn);
    if (gen) return trackArenaResult(gen);
  }
  // Native path: Rust parallel for medium/large arrays.
  return trackArenaResult(op(promote(a), promote(b)));
}
```

This preserves all existing fast-path behavior. The only new code path is for native contiguous float64 arrays at small sizes — today these always cross FFI twice (promote + Rust kernel), but the JS loop may be cheaper for very small arrays.

**Step 3c (DONE): Benchmark the generic fallback**

The Tier 2 path is only useful if small native float64 arrays appear in practice (e.g., from slicing a larger native array). Benchmark at sizes 8, 64, 512:
- If `getContiguousF64View` overhead dominates at these sizes, gate Tier 2 behind a lower threshold (e.g., 1024) or remove it.
- The brand-check Tier 1 remains the primary path regardless.

**Step 3d (DONE): Revisit multiply threshold**

History (change #19): multiply 1K JS-lite path reached 66K ops/s vs target >=250K. The JS `x * y` loop itself is fast but result construction + `_fastCreate` overhead dominated. With Phase 7's lite output pooling (if implemented), re-benchmark:
- If pooled multiply loop at 1K is competitive, raise threshold from 0 to crossover point.
- If still behind, keep at 0. **Document benchmark numbers in dispatch-policy.ts as a comment.**

### Validation
- `npm run bench -- --filter elementwise` before and after
- Specifically verify: no regression on ufunc 1K (must stay near 178K+ ops/s baseline from change #26)
- `npm run test:ci`

---

## Phase 4: Bound and Unify Pooled Output Caches (~+40 LOC, ~-20 LOC)

### Problem

Three separate unbounded caches exist:

| Cache | File | Key format | Eviction |
|-------|------|------------|----------|
| `pooledOutputs` | ufunc.ts:56 | `op\|dtype\|shape` | Never |
| `cumsumPoolCache` | api.ts:595 | element count | Never |
| `cumprodPoolCache` | api.ts:596 | element count | Never |

In long-running programs with varying array shapes (e.g., batch processing with dynamic batch sizes), these Maps grow without bound. Each entry holds a native NdArray allocation that is never freed.

### Step-by-step

**Step 4a (DONE): Create `js/pool-cache.ts` (~40 LOC)**

Implement a simple bounded LRU cache:

```typescript
export class BoundedPoolCache<K, V> {
  private map = new Map<K, V>();
  constructor(private maxSize: number) {}

  get(key: K): V | undefined { return this.map.get(key); }

  set(key: K, value: V): void {
    if (this.map.size >= this.maxSize && !this.map.has(key)) {
      // Evict oldest entry (Map iteration order = insertion order)
      const first = this.map.keys().next().value;
      if (first !== undefined) this.map.delete(first);
    }
    this.map.set(key, value);
  }
}
```

Default max size: 32 entries. This bounds memory to ~32 allocations per cache (typically < 10 MB total even for large arrays).

**Step 4b (DONE): Replace `pooledOutputs` Map in ufunc.ts** with `new BoundedPoolCache<string, NativeArray>(32)`.

**Step 4c (DONE): Replace `cumsumPoolCache` and `cumprodPoolCache`** in api.ts with `BoundedPoolCache` instances.

### Validation
- `npm run test:ci`
- `npm run bench -- --filter ufunc` — pooled paths should be unaffected (cache hit rate stays high for fixed-shape workloads)

---

## Phase 5: Macro-ify Typed Reduction Dispatch in Rust (~-200 LOC)

### Problem

`reduce.rs` contains four nearly identical functions:

| Function | Lines | Handles |
|----------|-------|---------|
| `reduce_typed_slice_f64` | 575-646 (72 LOC) | Float64 |
| `reduce_typed_slice_f32` | 648-755 (108 LOC) | Float32 |
| `reduce_typed_slice_i32` | 757-822 (66 LOC) | Int32 |
| `reduce_typed_slice_i64` | 824-889 (66 LOC) | Int64 |

Total: ~312 lines of nearly identical match-on-ReduceOp logic. The only differences:
- Accumulator type (f64 vs f32 vs i64 vs i128)
- NaN handling (present for f64/f32, absent for integers)
- Type casts (e.g., `v as i64` vs `v as i128`)

A bug fix or new reduction op requires editing all 4 functions identically.

### Prior decision context

The first refactor (refactor.md Phase 4) evaluated and **rejected** generic reduction dispatch extraction. The reason was "heavier monomorphization/compile-time complexity, reduced readability for fast-path invariants, awkward closure signatures." That decision was correct — a higher-order function or trait-based approach would have obscured the SIMD specializations.

**This proposal is different:** it uses a `macro_rules!` code-generation macro, not higher-order dispatch. The macro stamps out the same explicit match arms that exist today, with per-type customization via macro parameters. The expanded code is identical to what's there now — no trait indirection, no closures, no dynamic dispatch. The benefit is purely maintenance: when adding a new ReduceOp or fixing NaN semantics, you edit one macro body instead of four copy-pasted functions.

**Risk mitigation:** If the macro proves harder to read/debug than the copy-paste, this phase can be reverted. The macro is entirely internal to `reduce.rs` and has zero API surface.

### Step-by-step

**Step 5a (DONE): Create `reduce_typed_slice!` macro**

```rust
macro_rules! reduce_typed_slice {
    ($op:expr, $slice:expr, float => $acc_ty:ty) => { ... };
    ($op:expr, $slice:expr, int => $acc_ty:ty, $wide_ty:ty) => { ... };
}
```

Two arms:
- `float` arm: Includes NaN-propagating/NaN-ignoring logic. Used for f64, f32.
- `int` arm: No NaN handling, wider accumulator for Sum/Mean. Used for i32, i64.

**Step 5b (DONE): Replace the 4 functions** with macro invocations:

```rust
fn reduce_typed_slice_f64(op: ReduceOp, slice: &[f64]) -> NdarxResult<f64> {
    reduce_typed_slice!(op, slice, float => f64)
}
fn reduce_typed_slice_f32(op: ReduceOp, slice: &[f32]) -> NdarxResult<f64> {
    reduce_typed_slice!(op, slice, float => f32)
}
fn reduce_typed_slice_i32(op: ReduceOp, slice: &[i32]) -> NdarxResult<f64> {
    reduce_typed_slice!(op, slice, int => i32, i64)
}
fn reduce_typed_slice_i64(op: ReduceOp, slice: &[i64]) -> NdarxResult<f64> {
    reduce_typed_slice!(op, slice, int => i64, i128)
}
```

**Step 5c (DONE): Preserve SIMD specializations via callback parameters**

The macro MUST still call `sum_f64()` (AVX2-optimized) for `ReduceOp::Sum` on f64, not a generic accumulator loop. Pass specialized functions as macro arguments:

```rust
// f64 invocation passes SIMD-optimized implementations:
reduce_typed_slice!(op, slice, float => f64,
    sum_fn = sum_f64,
    nansum_fn = nansum_f64_unrolled,
    min_fn = min_f64_nan_propagating,
    max_fn = max_f64_nan_propagating
)

// f32 invocation uses generic scalar loops:
reduce_typed_slice!(op, slice, float => f32,
    sum_fn = generic_sum,
    nansum_fn = generic_nansum,
    min_fn = generic_min_nan,
    max_fn = generic_max_nan
)
```

This keeps the SIMD specialization explicit and visible at the call site — no trait indirection.

### Validation
- `cargo test -p ndarx-core -- reduction`
- `cargo clippy --workspace -- -D warnings`
- `npm run bench -- --filter reduction` — SIMD paths must still fire; no regression on f64
- Manually verify macro expansion (via `cargo expand`) produces equivalent code to current functions

---

## Phase 6: Make `codec.rs` Non-Panicking (~+20 LOC, ~-5 LOC)

### Problem

`codec_expect` (codec.rs:6) and `codec_expect_chunk` (codec.rs:13) call `panic!()` on malformed input. This is used in hot paths throughout ufunc.rs, blas.rs, and reduce.rs. If a buffer is corrupted or truncated (possible at FFI boundaries, especially with Wasm tier), the entire Node.js process crashes.

### Step-by-step

**Step 6a (DONE): Add `decode_element_safe` returning `NdarxResult<f64>`**

```rust
pub fn decode_element_safe(bytes: &[u8], dtype: DType) -> NdarxResult<f64> {
    let need = dtype.itemsize();
    if bytes.len() < need {
        return Err(NdarxError::InvalidArgument(
            format!("decode: {} requires {} bytes, got {}", dtype_label(dtype), need, bytes.len())
        ));
    }
    Ok(decode_element(bytes, dtype))
}
```

Keep the existing `decode_element` (panicking) as `#[inline]` for hot paths where the caller has already validated the buffer length. The safe variant is for FFI boundaries and user-facing code.

**Step 6b (DONE): Use `decode_element_safe` at FFI boundaries**

Update `src/lib.rs` functions that decode user-provided data (e.g., `getItem`, `setItem`, `tolist_flat_js`) to use the safe variant. Internal hot paths (ufunc loops, reduction loops) keep the fast panicking variant — their callers guarantee buffer validity via length checks at entry.

**Step 6c (DONE): Add `try_from_ne_bytes` helpers for chunk conversion**

Replace manual `to_2`/`to_4`/`to_8` with `TryFrom`:

```rust
fn to_4_safe(chunk: &[u8]) -> NdarxResult<[u8; 4]> {
    chunk.try_into().map_err(|_| NdarxError::InvalidArgument("insufficient bytes".into()))
}
```

### Validation
- `cargo test -p ndarx-core`
- Add unit tests for truncated/empty buffers → should return `Err`, not panic

---

## Phase 7: Optimize `toNative()` Promotion Path (~+15 LOC)

### Problem

`NdArrayLite.toNative()` (ndarray-lite.ts:1336-1348) always copies data into a contiguous buffer, even when the backing Float64Array is already contiguous at offset 0. The current code handles this case but still calls `nativeFromFloat64Array`, which crosses FFI and may copy again on the Rust side.

More importantly, the JS-lite output path in `tryFastBinaryLite` (ufunc.ts:93) allocates a *new* `Float64Array(n)` every call. For small-array hot loops (e.g., physics simulations updating 3-element vectors), this creates GC pressure.

### Step-by-step

**Step 7a (DONE): Avoid double-copy in `toNative()` for native-backed views**

In `toNative()`, when the backing buffer is already contiguous and offset is 0, pass the Float64Array directly to `nativeFromFloat64Array` which can use external backing (zero-copy on native tier). Verify this works by checking that `nativeFromFloat64Array` uses `Float64Array::with_external_data` in src/lib.rs.

**Step 7b (DONE): Add lite output pooling to `tryJSBinaryLoop`**

For the JS binary loop path, maintain a small thread-local pool of Float64Arrays keyed by size:

```typescript
const liteOutputPool = new Map<number, Float64Array>();
const LITE_OUTPUT_POOL_MAX = 16;

function takeLiteOutput(n: number): Float64Array {
  const cached = liteOutputPool.get(n);
  if (cached) { liteOutputPool.delete(n); return cached; }
  return new Float64Array(n);
}
```

This avoids repeated allocation in tight loops where the same sizes appear. Combined with `_fastCreate`, the lite path becomes allocation-free for repeated same-shape operations.

**Step 7c (DONE): Cache F-contiguity in NdArrayLite**

Add `_fContig` field alongside `_cContig` (both default to `-1`). The `isFContiguous` getter currently recomputes every call.

### Validation
- `npm run bench -- --filter elementwise` at sizes 8, 64, 1K
- Memory benchmark: `node --expose-gc benchmarks/memory-check.mjs`

---

## Phase 8: Strengthen Pool Alignment in Rust (~+10 LOC)

### Problem

`pool.rs` uses `debug_assert!` for alignment checks (lines 269-272). In release builds, if a buffer is returned from the pool with wrong alignment, subsequent `unsafe { sub.align_to::<f64>() }` calls in codec.rs and elsewhere can produce incorrect results silently.

### Step-by-step

**Step 8a (DONE): Promote alignment checks to runtime assertions**

Replace `debug_assert!` with a runtime check in `take_f64_buffer`:

```rust
let ptr = buf.as_ptr() as usize;
if ptr % std::mem::align_of::<f64>() != 0 {
    // Alignment violated — allocate fresh buffer instead of using pooled one.
    // This should never happen with Vec<u8> from std, but guards against
    // custom allocators or corrupted pool state.
    return vec![0.0f64; count];
}
```

This is not a panic — it gracefully falls back to a fresh allocation. The cost is one integer modulo per pool take, which is negligible vs the allocation it replaces.

**Step 8b (DONE): Add alignment invariant to `push_into_global_pool`**

When returning a buffer to the pool, verify alignment before accepting it. Reject misaligned buffers (drop them instead of pooling).

### Validation
- `cargo test -p ndarx-core`
- `npm run bench` — pool operations unchanged

---

## Phase 9: Add NdArrayLite Fast Paths for NaN-Aware Reductions (~+60 LOC)

### Problem

`nansumAxis`, `nanmeanAxis`, `nanminAxis`, `nanmaxAxis` on NdArrayLite (ndarray-lite.ts:1115-1153) always delegate to native via `toNative()`. For small arrays (e.g., 100 elements), the FFI round-trip (~16µs) dominates the actual computation (~0.1µs).

Meanwhile, the non-NaN variants (`sumAxis`, `meanAxis`, `minAxis`, `maxAxis`) have JS implementations in NdArrayLite. The NaN-aware versions are structurally identical except they skip NaN values.

### Step-by-step

**Step 9a (DONE): Add `nansumAll()`, `nanmeanAll()`, `nanminAll()`, `nanmaxAll()` to NdArrayLite**

These follow the existing pattern of `sumAll()`/`meanAll()`/etc but skip NaN values:

```typescript
nansumAll(): number {
  const src = this.toF64TypedArray();
  let acc = 0;
  for (let i = 0; i < src.length; i++) {
    const v = src[i];
    if (v === v) acc += v; // NaN !== NaN
  }
  return acc;
}
```

**Step 9b (DONE): Add single-axis NaN-aware reductions** (`nansumAxis`, `nanmeanAxis`, etc.) following the existing `reduceAxisSingle` pattern.

**Step 9c (DONE): Wire into the NdArrayLite dispatch** so these methods are called before falling through to `toNative()`.

### Validation
- `npm run test:ci` (crossval already tests nan-aware reductions)
- `npm run bench` at sizes 8, 100, 1K

---

## Phase 10: Document Per-Op Tuning Protocol

### Problem

When someone wants to improve a specific operation (e.g., make `power` faster for 1K arrays), there's no documented procedure for:
1. Which files to touch
2. How to benchmark before/after
3. How to set the JS-lite threshold
4. How to verify no regressions in other ops

### Step-by-step

**Step 10a (DONE): Add `TUNING.md` at project root**

Content:
- Per-op tuning checklist (benchmark → modify → benchmark → test)
- How to add a new fast path (JS-lite, SIMD, or parallel)
- Threshold decision tree: "If JS loop at size N takes X µs and FFI + Rust takes Y µs, set threshold to the crossover point"
- How to add a per-op threshold override in `dispatch-policy.ts`
- How to validate with `npm run bench -- --filter <op>` + `npm run test:crossval`

**Step 10b (DONE): Add benchmark regression check to CI**

Add a script that runs `npm run bench` and compares against a stored baseline. Warn (don't fail) if any metric degrades >10%. Store baselines as JSON in `benchmarks/baselines/`.

### Validation
- Documentation review only (no code changes affect behavior)

---

## Quick Wins (Enabled by Structural Phases Above)

These become trivial to implement once the structural refactoring is done. Each is independent and can be done in any order.

### QW-1: Eliminate redundant `Array.from(shape)` calls

**Problem:** `Array.from(shape)` appears ~15 times in hot paths (constructors, `_fastCreate`, API functions). When `shape` is already a plain `number[]`, this creates an unnecessary copy.

**Fix:** Add a `toShapeArray` utility that returns the input unchanged if it's already a mutable `number[]`, and only copies for frozen/typed arrays.

**Estimated impact:** ~0.1µs saved per array creation. Adds up in tight loops.

### QW-2: Re-evaluate multiply threshold (conditional on Phase 7)

**Problem:** Multiply's threshold is 0 (always native) due to a regression. Prior attempt (change #19) showed multiply 1K JS-lite at 66K ops/s vs >=250K target — the JS `x * y` loop itself is fast but `Float64Array` allocation + `_fastCreate` construction dominated.

**Fix:** Only attempt after Phase 7 (lite output pooling) lands. Benchmark multiply at 8, 64, 512, 1K, 4K with pooled output reuse. If pooled path is competitive, raise threshold to crossover. If still behind, keep at 0 and close this item — the ceiling is well-understood.

### QW-3: Add `varAxis`/`stdAxis` JS fast path in NdArrayLite

**Problem:** `varAxis` and `stdAxis` always delegate to native. For single-axis reductions on small arrays, a JS implementation (using existing `meanAll` + loop) would avoid FFI.

**Fix:** ~30 LOC per method in ndarray-lite.ts.

### QW-4: Relax 4-array concat limit (low confidence)

**Problem:** `JS_CONCAT_MAX_ARRAYS = 4` forces native even for 5 tiny arrays.

**Historical note:** Change #21 showed the JS concat fast path "remained slower than expected; guard overhead and construction cost dominated." The 2x1K case later improved to 213K ops/s (change #26) via other improvements, but the concat JS path itself has a low ceiling.

**Fix:** After Phase 1, try `LITE_CONCAT_MAX_ARRAYS = 8` in dispatch-policy.ts. Benchmark at 5-8 arrays with 100 elements each. If no improvement, revert — the limit may be correct.

### QW-5: Add SIMD paths for `sqrt`, `abs` in Rust unary ops

**Problem:** `apply_unary_op_f64_slice` in ufunc.rs uses SIMD for sin/cos/exp/log/tan but scalar loops for sqrt/abs.

**Fix:** Add `f64x4` paths for Sqrt (`_mm256_sqrt_pd`) and Abs (bitmask AND). These are single-instruction operations that should be ~4x faster with SIMD.

### QW-6: Pool `to_f64_vec()` allocations in `src/lib.rs`

**Problem:** FFT kernels and some linalg functions call `self.inner.to_f64_vec()` which always allocates. For repeated FFT calls on same-size arrays, this creates GC pressure.

**Fix:** Use `pool::take_f64_buffer` for these allocations and return them to the pool after use.

---

## Execution Order and Dependencies

```
Phase 1  (JS dispatch policy)     ─── independent, do first
Phase 2  (unified promotion)      ─── independent
Phase 3  (decouple repr/exec)     ─── after Phase 1 (uses centralized thresholds)
Phase 4  (bounded pool caches)    ─── independent
Phase 5  (macro reductions)       ─── independent (Rust only)
Phase 6  (non-panicking codec)    ─── independent (Rust only)
Phase 7  (toNative optimization)  ─── after Phase 2 (uses unified promote())
Phase 8  (pool alignment)         ─── independent (Rust only)
Phase 9  (NaN-aware lite paths)   ─── independent
Phase 10 (tuning docs)            ─── after Phase 1 (references dispatch-policy.ts)

Quick wins: after Phases 1+3+7 are complete
```

Recommended order: **1 → 2 → 3 → 7** (critical path for performance), then **5 → 6 → 8** (Rust quality), then **4 → 9 → 10** (polish).

```
     Phase 1 (thresholds)
         │
    ┌────┴────┐
    │         │
Phase 2    Phase 3 (needs Phase 1)
    │         │
    └────┬────┘
         │
      Phase 7 (needs Phase 2)
         │
      Quick Wins
```

Phases 4, 5, 6, 8, 9, 10 can proceed in parallel with any of the above.

---

## Open Regressions (Not Addressed by This Refactor)

These regressions from prior improvement rounds (documented in changes.md #26) are performance issues in specific kernels, not structural problems. They should be tracked separately and addressed with targeted per-op fixes after the structural refactor is complete.

| Metric | Regression | Source | Root Cause |
|--------|-----------|--------|------------|
| transpose view | -18.7% (4,408K → 3,583K) | change #26 Phase 5 | View metadata path overhead from `_fastCreate`/strides changes |
| FFT 1024 | -11.1% (20,770 → 18,469) | change #26 Phase 4 | fft.js backend crossover / pack-unpack overhead |
| rfft 256 | -21.3% (54,875 → 43,197) | change #26 Phase 4 | Same FFT backend issue |
| concat 2x100K | -18.0% (2,525 → 2,070) | change #26 | Likely promotion overhead for large arrays |
| linalg 512x512 | -13.9% (230 → 198) | change #26 | Unknown; may be backend routing change |
| sort 1K | Unstable (52K → 38K → 66K) | changes #24-25 | Dispatch guard flapping between JS/native |

These are good candidates for the per-op tuning protocol documented in Phase 10.

---

## Non-Regression Guardrails

Every phase must pass this checklist before merging:

| Check | Command | Criterion |
|-------|---------|-----------|
| Rust unit tests | `cargo test -p ndarx-core` | All pass |
| Rust lint | `cargo clippy --workspace -- -D warnings` | Zero warnings |
| Rust format | `cargo fmt --all -- --check` | Clean |
| JS spec tests | `npm run test:ci` | All pass |
| Gold fixtures | `npm run test:gold` | All pass |
| Cross-validation | `npm run test:crossval` | All pass |
| Benchmark guard | `npm run bench` (affected sections) | No metric drops >5% |

---

## Expected Outcomes

| Metric | Before | After |
|--------|--------|-------|
| JS threshold constants | 6 across 4 files | 6 in dispatch-policy.ts |
| Promotion helpers | 5 across 3 files | 1 in ndarray-lite.ts |
| Typed reduction duplication | ~312 LOC across 4 functions | ~80 LOC (macro + 4 invocations) |
| Pooled cache eviction | Never (unbounded) | LRU, max 32 entries per cache |
| codec.rs panic surface | All decode paths | Only hot inner loops (pre-validated) |
| Multiply threshold | 0 (forced workaround) | Benchmark-driven (may stay 0 if construction cost dominates) |
| Files to touch for per-op tuning | 2-4 | 1 (dispatch-policy.ts) + the op file |
| NaN-aware lite fast paths | 0 | 4 (nansum/nanmean/nanmin/nanmax) |
