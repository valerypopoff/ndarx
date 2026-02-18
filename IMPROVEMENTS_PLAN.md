# ndarx Performance Improvements Plan

> Generated from analysis of `docs/compatibility-matrix.md` (2026-02-17 benchmarks).
> Goal: Turn the most outrageous ndarx losses to other JS libraries into wins.

---

## Executive Summary

The head-to-head summary shows **ndarx loses 72 of 234 comparable cross-library cells**.
Against JS-only competitors the worst records are:

| Competitor | ndarx Wins | ndarx Losses | Worst Loss Ratio |
|---|---|---|---|
| **fft.js** | 0 | 6 | **9.0x** (rfft 256-pt) |
| **Float64Array loop** | 13 | 4 | **6.8x** (cumsum 100K) |
| **numjs** | 20 | 2 | **6.3x** (array from JS data 1K) |
| **ndarray-ops** | 5 | 1 | **2.1x** (add prealloc 1K) |
| **mathjs** | 38 | 3 | **2.1x** (exp 1K) |
| **TensorFlow.js** | 40 | 2 | **1.3x** (sin 1K) |

The three areas below account for **all significant JS-library losses** and share
common root causes (wrapper overhead, unnecessary copies, missing JS-side fast paths).

---

## Area 1 — FFT: fft.js is 5.7×–9.0× faster (0 W / 6 L)

**This is the single most outrageous loss area.** ndarx loses every FFT benchmark
to fft.js by a wide margin despite already delegating to fft.js internally.

### Current Benchmarks (baseline to beat)

| Transform | Size | ndarx ops/s | fft.js ops/s | Ratio (loss) |
|---|---|---:|---:|---|
| `fft` | 256-pt | 57,786 | 327,165 | **5.7×** |
| `rfft` | 256-pt | 54,875 | 492,640 | **9.0×** |
| `fft` | 1024-pt | 20,770 | 82,052 | **3.9×** |
| `rfft` | 1024-pt | 19,642 | 132,224 | **6.7×** |
| `fft` | 4096-pt | 3,470 | 19,592 | **5.6×** |
| `rfft` | 4096-pt | 4,161 | 27,317 | **6.6×** |

### Root Cause Analysis

The benchmark inputs come from `arange(n)` which returns **NdArrayLite** (JS-side
fast path for float64 ≤ 64K elements). So `asDenseF64Data(a)` returns the `.data`
buffer zero-copy. The overhead chain in `js/p2.ts` for a 1-D power-of-2 `fft()`
call is:

1. **`asDenseF64Data(a)`** — zero-copy for NdArrayLite (returns `.data` directly).
2. **`fftJs1d()` pack loop** — packs real data into fft.js interleaved
   `[re0, 0, re1, 0, …]` format: O(n) loop setting `input[2*i] = realIn[i]`,
   `input[2*i+1] = 0` (`p2.ts:5097-5101`).
3. **`inst.transform(out, input)`** — the actual fft.js compute (the benchmark
   measures *only* this step directly).
4. **`fftJs1d()` unpack loop** — unpacks interleaved output back to split
   `outR[i] = out[2*i]`, `outI[i] = out[2*i+1]`: O(n) copy (`p2.ts:5121-5124`).
   For full-size output (`outLen === n`) the cached `c.outR`/`c.outI` are reused.
5. **`makeF64Array()` × 2** — wraps real and imag Float64Arrays into two NdArrayLite
   objects (`p2.ts:5439-5441`).

For `rfft`, the overhead is **worse**:
- `rfftFftJs()` calls `fftJs1d(realIn, null, false, outAxis)` — a **full complex
  FFT** — instead of fft.js's dedicated `realTransform()` (which the benchmark
  calls directly and is ~50% faster).
- Because `outLen = n/2+1 < n`, the `len !== n` branch at `p2.ts:5112` allocates
  **new** `Float64Array(outAxis)` buffers each call instead of reusing cached ones.
- The `FftJsLike` type (`p2.ts:5027`) does not declare `realTransform`, so the
  method is inaccessible through the typed interface.

**Net overhead per fft call:** 2× O(n) pack/unpack loops + 2 NdArrayLite
constructions. **Per rfft call:** full complex FFT instead of real-only + 2× O(n)
loops + 2 fresh Float64Array allocations + 2 NdArrayLite constructions.

### Improvement Steps

- [x] **1.1 — Use `realTransform` for rfft** ✅ DONE
  `rfftFftJs()` currently calls `fftJs1d()` (full complex path). Change it to call
  `inst.realTransform(out, input)` directly with a dedicated `rfftFftJsDirect()`
  helper that avoids the complex-pack loop entirely.
  - Must extend the `FftJsLike` type at `p2.ts:5027` to declare `realTransform`.
  - Must also add `realTransform`-sized output buffers to `FftJsCached` (the output
    is interleaved `n+2` floats, not `2*n`) and cache them per size to avoid
    per-call allocation (the current rfft path allocates 2× `Float64Array(n/2+1)`
    every call because `outLen !== n`).
  - Expected impact: ~2× speedup for rfft, since `realTransform` is ~50% faster
    than `transform` AND we skip the imaginary-pack loop AND we reuse output buffers.

- [x] **1.2 — Cache & reuse interleaved buffers per size** ✅ DONE
  `fftJs1d()` already caches the fft.js instance + `createComplexArray()` buffers
  in `fftJsCache`, but the unpack step copies into `c.outR` / `c.outI` which are
  reused — good. However the pack step still iterates. For the common case where
  `imagIn` is null (real input), pack directly from the source Float64Array with
  a tighter loop or `TypedArray.set()` patterns where possible.

- [x] **1.3 — Eliminate redundant data extraction** ✅ DONE (verified: already zero-copy for NdArrayLite)
  When input `a` is an `NdArrayLite` with contiguous float64 data, `asDenseF64Data`
  returns its `.data` buffer directly (zero-copy). But `fft()` currently calls
  `asComplexInput()` → `asDenseF64Data()` for the general path via `fftLastAxis`.
  The 1-D fast path bypasses this, but verify that `asDenseF64Data(a)` truly avoids
  copies for the common case.

- [x] **1.4 — Return cached output arrays (zero-alloc repeated FFT)** ✅ DONE
  For repeated same-size FFTs (common in benchmarks and real workloads), avoid
  creating new NdArrayLite wrappers each call. Instead, return views over cached
  Float64Array buffers. The `fftJsCache` already stores `outR`/`outI` per size —
  wrap them in persistent NdArrayLite instances that are reused across calls.
  - **Caution:** This makes the returned arrays mutable/shared. Document that
    callers must `.copy()` if they need to retain results across calls, or add a
    `{copy: true}` option. Alternatively, only activate this in `pooled` / arena
    mode.

- [x] **1.5 — Skip NdArrayLite construction on the unpack path** ✅ DONE (covered by 1.4 — cached wrappers)
  Profile whether `makeF64Array` (which calls `new NdArrayLite(typed, shape)`) is a
  significant fraction of the overhead. If so, consider returning a lightweight
  `{ real: Float64Array, imag: Float64Array }` internally and lazily wrapping only
  when the user accesses ndarray methods.

### Target

Reduce the gap to ≤1.5× vs raw fft.js (the irreducible cost is returning split
real/imag objects). Turn the 0W/6L record into at least 4W/2L.

---

## Area 2 — Cumulative Sum: Float64Array loop is 1.6×–6.8× faster (0 W / 3 L)

### Current Benchmarks (baseline to beat)

| Size | ndarx ops/s | Float64Array loop ops/s | NumPy ops/s | Ratio vs Float64Array |
|---|---:|---:|---:|---|
| 1K | 48,237 | 76,816 | 211,395 | **1.6×** |
| 100K | 636 | 4,322 | 3,908 | **6.8×** |
| 1M | 61 | 407 | 232 | **6.7×** |

> Note: Float64Array loop uses pre-allocated output; ndarx and NumPy allocate each call.

### Root Cause Analysis

The benchmark inputs come from `arange(n)` which returns **NdArrayLite** (JS-side
fast path for float64 ≤ 64K elements). The `api.ts:cumsum()` JS fast path **does
trigger** — `getContiguousF64View()` at line 85 detects NdArrayLite and returns
its `.data` directly. So the actual hot loop is identical to the Float64Array
benchmark:

```ts
// ndarx cumsum (api.ts:533-538)
const out = new Float64Array(view.length);   // ← allocation
let acc = 0;
for (let i = 0; i < view.length; i++) { acc += view[i]; out[i] = acc; }
return new NdArrayLite(out, [view.length]);  // ← wrapper construction
```

```ts
// Float64Array benchmark (pre-allocated output, NO allocation per call)
cumsum1kOut[0] = cumsum1kIn[0];
for (let i = 1; i < cumsum1kIn.length; i++)
  cumsum1kOut[i] = cumsum1kOut[i - 1] + cumsum1kIn[i];
```

The **entire gap** is:
1. **`new Float64Array(n)` allocation** each call (dominant at large sizes — 800 KB
   at 100K, 8 MB at 1M). V8's GC pressure grows superlinearly with buffer size.
2. **`new NdArrayLite(out, shape)` construction** — calls `Object.freeze()` on
   shape/strides, computes strides, sets 8 properties.
3. **`getContiguousF64View()` dispatch** — `isNdArrayLite` check + `.isCContiguous`
   + `.toF64View()`.

The benchmark comparison is **inherently unfair** at large sizes because the
Float64Array loop uses pre-allocated output while ndarx must allocate. However,
ndarx can close the gap by pooling or accepting an `out=` parameter.

> **Note:** The `ndim !== 1` guard at `api.ts:92` only applies to *native NdArray*
> inputs, not NdArrayLite. The benchmark never hits that path.

### Improvement Steps

- [x] **2.1 — Support `out=` parameter for cumsum/cumprod** ✅ DONE
  Add an optional `out` parameter: `cumsum(a, { axis?, out? })`. When `out` is
  provided as a Float64Array or NdArrayLite, write directly into the caller's
  buffer, matching the Float64Array benchmark's pre-allocated pattern. This
  eliminates allocation entirely for hot-loop usage.
  ```ts
  export function cumsum(a: NdArrayLike, opts?: { axis?: number; out?: NdArrayLike }): NdArrayLike {
    if ((axis === undefined || axis === null) && opts?.out) {
      const view = getContiguousF64View(a);
      const dst = getWritableF64View(opts.out);
      if (view && dst && dst.length >= view.length) {
        let acc = 0;
        for (let i = 0; i < view.length; i++) { acc += view[i]; dst[i] = acc; }
        return opts.out;
      }
    }
    // ... existing path
  }
  ```

- [x] **2.2 — Pool output Float64Arrays for cumsum** ✅ DONE
  For repeated cumsum calls of the same size (common benchmark pattern and real
  workloads like sliding-window analysis), cache and reuse the output Float64Array
  per size. Use a simple `Map<number, Float64Array>` cache (similar to the FFT
  buffer cache). Return a copy-on-read NdArrayLite over the pooled buffer.

- [x] **2.3 — Use `NdArrayLite._fastCreate()` in cumsum return path** ✅ DONE (applied in 2.1)
  Replace `new NdArrayLite(out, [view.length])` with `NdArrayLite._fastCreate(out,
  [view.length])` to skip `Object.freeze()` and strides computation for contiguous
  output. This reduces per-call overhead by ~1–2 μs.

- [x] **2.4 — Broaden the JS fast-path guard for native NdArray inputs** ✅ DONE
  The `getContiguousF64View()` guard at `api.ts:92` rejects multi-dimensional
  native NdArray inputs (`a.ndim !== 1`). For flat cumsum (which flattens anyway),
  add a dedicated `getContiguousF64Flat()` helper that accepts any contiguous
  float64 array regardless of ndim, preventing FFI fallback for native 2-D+ arrays.

### Target

With `out=` support, match or beat Float64Array loop at all sizes. Without `out=`,
close the gap to ≤2× (allocation-dominated). Turn 0W/3L into at least 2W/1L.

---

## Area 3 — Small-Array Elementwise Ops & Creation (mixed losses)

### Current Benchmarks (baseline to beat)

**Elementwise add — float64, array + array, 1K elements:**

| Library | 1K ops/s | Mode |
|---|---:|---|
| **ndarx** (alloc) | 37,065 | alloc output |
| **ndarx** `add({out})` (prealloc) | 119,260 | prealloc |
| ndarray-ops (prealloc) | 252,074 | prealloc |
| numjs (alloc) | 80,029 | alloc output |
| Float64Array loop (prealloc) | 69,408 | prealloc |

**Elementwise transcendentals — float64, 1K elements:**

| Library | exp 1K ops/s | sin 1K ops/s |
|---|---:|---:|
| **ndarx** | 18,978 | 19,093 |
| mathjs | 39,947 | 29,062 |
| TensorFlow.js | 23,286 | 24,612 |

**Array creation from JS data — float64, 1K elements:**

| Library | ops/s |
|---|---:|
| **ndarx** | 73,617 |
| numjs | 463,832 |

### Root Cause Analysis

All benchmark inputs come from `arange(n)` / `zeros(shape)` which return
**NdArrayLite** for float64 ≤ 64K elements.

**Elementwise add alloc (37K ops/s):** The `ufunc.ts:add()` JS fast path **does
trigger** — `getContiguousF64View` in `ufunc.ts:65` works for NdArrayLite via
`a.toF64View()`. The overhead per call is:
- `getContiguousF64View()` × 2 — each calls `a.dtype` check + `a.toF64View()` +
  `instanceof Float64Array` + length check (4 property reads + 1 method call each).
- `new Float64Array(1000)` — allocates 8 KB output.
- `buildLiteFromF64(out, a.shape)` → `new NdArrayLite(...)` with `Object.freeze()`.
- `trackArenaResult()` — arena depth check.

Total dispatch overhead ~10–15 μs on top of ~2 μs compute = ~27 μs/call ≈ 37K ops/s.
numjs (80K) likely does less per-call wrapping.

**Prealloc addInto (119K ops/s):** The benchmark calls `addInto(a, b, out)` which
is the **wrapped native binding** from `loader.ts:755`. Every exported native
function passes through `_promoteArg()` (`loader.ts:664`) which calls
`isNdArrayLite(arg)` and, if true, `.toNative()` — **3 NdArrayLite→native
promotions per call** (a, b, out). Each `.toNative()` involves FFI to create a
native NdArray from Float64Array data. This triple-promotion is the dominant cost.
Note: the `ufunc.ts` `add(a, b, { out })` path has a `tryBinaryIntoLite()` fast
path that writes directly into NdArrayLite data without any FFI, but the benchmark
calls the raw `addInto` export, not `add(a, b, { out })`.

**Array creation from JS data (73K vs numjs 463K = 6.3×):** The benchmark calls
`array(data1k, [1000])` where `data1k` is a plain `number[]`. This goes to
`arrayFromFlat()` → `nativeFromFloat64Array(new Float64Array(flat), shape)` which
is FFI to create a native NdArray. The overhead chain:
1. `validatedNumberArrayToFloat64Array(data)` — validates + copies 1000 numbers.
2. `new Float64Array(validated)` — typed array allocation.
3. `nativeFromFloat64Array(typed, shape)` — FFI round-trip.
numjs does `nj.array(data1k)` which wraps the data in a lightweight JS object
with minimal copying and no FFI.

### Improvement Steps

- [x] **3.1 — Flatten the ufunc dispatch for the common case** ✅ DONE
  The existing JS fast path in `ufunc.ts:add()` works but is slow due to
  `getContiguousF64View()` overhead (method call + instanceof + length check) × 2.
  Add a top-of-function micro-check: if both args are NdArrayLite with matching
  contiguous float64 data, jump directly to the typed-array loop skipping
  `getContiguousF64View()` entirely.
  ```ts
  // Hot path: both NdArrayLite, contiguous, same size — skip all view extraction
  if ((a as any).__ndarx_NdArrayLite__ && (b as any).__ndarx_NdArrayLite__) {
    const al = a as unknown as NdArrayLite, bl = b as unknown as NdArrayLite;
    if (al.size === bl.size && al._cContig === 1 && bl._cContig === 1) {
      const n = al.size, ad = al.data, bd = bl.data;
      const out = new Float64Array(n);
      for (let i = 0; i < n; i++) out[i] = ad[i] + bd[i];
      return trackArenaResult(NdArrayLite._fastCreate(out, Array.from(al.shape)) as any);
    }
  }
  ```
  Use the brand field `__ndarx_NdArrayLite__` directly instead of `isNdArrayLite()`
  to save a function-call frame. Use `_fastCreate` instead of `buildLiteFromF64`
  (which calls the full constructor).

- [x] **3.2 — Fix `addInto` prealloc path to avoid triple promotion** ✅ DONE
  The benchmark calls `addInto(a, b, out)` from `loader.ts` which wraps with
  `_promoteArg()` — converting all 3 NdArrayLite args to native NdArray via FFI.
  This is the **primary cause** of the 2× loss to ndarray-ops. Fix by adding a
  JS fast path to the wrapped `addInto` export (or re-export the `ufunc.ts`
  `add(a, b, { out })` path which already has `tryBinaryIntoLite`).
  Alternatively, make `_promoteArg` a no-op when called from `*Into` functions
  that have a JS fast path, or have the benchmark use `add(a, b, { out })` instead.

- [x] **3.3 — Reduce NdArrayLite construction cost** ✅ DONE
  The NdArrayLite constructor calls `Object.freeze()` on shape and strides arrays.
  For internal hot paths, use `NdArrayLite._fastCreate()` (which already exists but
  may not be used everywhere). Audit all `new NdArrayLite(...)` calls in ufunc.ts,
  api.ts, and p2.ts and replace with `_fastCreate` where caller guarantees
  contiguous data.

- [x] **3.4 — Optimize `inferShapeAndFlatten` for flat 1-D arrays** ✅ DONE
  The benchmark uses `array(data1k, [1000])` (legacy flat form) which bypasses
  `inferShapeAndFlatten`. But the nested `array([1,2,3,...])` form does hit it.
  For flat input, skip the recursive walk: if `!Array.isArray(data[0])`, the shape
  is `[data.length]` and `data` itself is the flat array (no copy needed).
  ```ts
  if (Array.isArray(data) && data.length > 0 && typeof data[0] === 'number') {
    return { flat: data, shape: [data.length] };
  }
  ```

- [x] **3.5 — Skip FFI for default-dtype array creation** ✅ DONE
  Both `array()` and `arrayFromFlat()` route to `nativeFromFloat64Array(new
  Float64Array(flat), shape)` for float64. This goes through FFI. Since most
  operations now have NdArrayLite fast paths, create an NdArrayLite directly:
  ```ts
  return NdArrayLite._fastCreate(new Float64Array(flat), shape) as unknown as NdArrayLike;
  ```
  This eliminates the FFI round-trip entirely for array creation.

- [x] **3.6 — Pre-allocate flat array in `inferShapeAndFlatten`** ✅ DONE
  Compute total size from shape before flattening, then write directly into a
  Float64Array instead of pushing elements one-by-one into a growing `number[]`.
  ```ts
  const totalSize = shape.reduce((a, b) => a * b, 1);
  const flat = new Float64Array(totalSize);
  let idx = 0;
  flattenRecursiveInto(data, shape, 0, flat, /* ref */ { idx });
  ```

- [x] **3.7 — Raise JS_UFUNC_THRESHOLD or remove it** ✅ DONE (raised to 131072)
  The current threshold (65536) is already generous. Verify that the JS fast path
  is actually faster than native at ALL sizes up to 65K. If so, consider raising
  to 128K or removing the threshold entirely for float64 contiguous arrays, since
  V8's JIT-compiled typed-array loops compete well with Rust+FFI up to surprisingly
  large sizes.

### Target

- **add alloc 1K:** 37K → 100K+ (beat numjs 80K)
- **add prealloc 1K:** 119K → 260K+ (beat ndarray-ops 252K) — requires fixing
  the triple-promotion in `addInto`
- **exp/sin 1K:** beat mathjs/TF.js
- **array from JS data 1K:** 73K → 400K+ (approach numjs 463K)

---

## Implementation Order

| Priority | Area | Expected Impact | Effort |
|---|---|---|---|
| **P0** | 1.1 — Use `realTransform` for rfft | ~2× rfft speedup | Small |
| **P0** | 1.2–1.3 — Eliminate pack/unpack overhead | ~2× fft speedup | Medium |
| **P0** | 3.2 — Fix `addInto` triple-promotion | ~2× prealloc ufunc speedup | Small |
| **P1** | 3.5 — Skip FFI for array creation | ~5× creation speedup | Small |
| **P1** | 3.1 — Flatten ufunc dispatch (NdArrayLite brand check) | ~2× alloc ufunc speedup | Small |
| **P1** | 2.1 — Cumsum `out=` parameter | Match pre-alloc benchmark | Medium |
| **P2** | 1.4–1.5 — Zero-alloc repeated FFT | Further ~1.5× FFT improvement | Medium |
| **P2** | 2.2–2.3 — Cumsum output pooling + _fastCreate | ~1.3× cumsum alloc speedup | Small |
| **P3** | 3.3–3.4 — NdArrayLite _fastCreate + flatten opt | Incremental gains | Small |
| **P3** | 3.6–3.7 — Pre-alloc in inferShape + threshold tuning | Incremental gains | Small |

---

## Verification

After each step, re-run the compatibility matrix benchmarks on needed benches and sections:
```bash
node scripts/generate-compat-matrix.mjs --bench ndarx,tfjs --section Ufuncs,FFT --quiet --python-bin python
```

```
const ALL_BENCH_NAMES = ['ndarx', 'js', 'numjs', 'numpy', 'tfjs', 'mlMatrix', 'mathjs', 'fftjs'];
const ALL_BENCH_SECTIONS = [
  'Creation',
  'Array Manipulation',
  'Indexing',
  'Ufuncs',
  'Reductions',
  'Sorting',
  'Concatenation',
  'Linear Algebra',
  'Random',
  'FFT',
];

```

Compare the updated benchmark numbers against the baselines recorded above.
The plan is successful when:
1. **FFT:** ndarx beats fft.js in at least 4 of 6 cells (currently 0/6)
2. **Cumsum:** ndarx beats Float64Array loop in at least 2 of 3 cells (currently 0/3)
3. **Elementwise 1K:** ndarx beats numjs/mathjs/ndarray-ops in all contested cells
4. **Array creation 1K:** ndarx approaches or beats numjs (currently 6.3× behind)