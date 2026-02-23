# FFT Performance Plan

**Goal:** Close the 5–8x gap between ndarx FFT and fft.js. Target: ndarx `fft`/`rfft` within 1.5x of fft.js at all power-of-2 sizes ≤ 8192.

## Context

### Current state (2026-02-23 matrix)

| Transform | ndarx (ops/s) | fft.js (ops/s) | Gap |
|---|---:|---:|---:|
| `fft` 256-pt | 83,457 | 421,242 | **5.05x behind** |
| `fft` 1024-pt | 19,767 | 96,529 | **4.88x behind** |
| `fft` 4096-pt | 4,605 | 18,701 | **4.06x behind** |
| `rfft` 256-pt | 70,869 | 606,225 | **8.55x behind** |
| `rfft` 1024-pt | 19,534 | 127,875 | **6.55x behind** |
| `rfft` 4096-pt | 4,584 | 26,358 | **5.75x behind** |

ndarx also loses to NumPy at 1024-pt and 4096-pt despite using fft.js as a fast path.

### Why ndarx is slow despite using fft.js

The fft.js integration in `js/p2-fft.ts` (split from `js/p2.ts`) currently:

1. **Input extraction overhead** — `getContiguousF64View()` / `toF64View()` called every invocation even when the input is already a contiguous NdArrayLite float64 view. This involves shape checks, stride checks, and sometimes a copy.
2. **Output packing overhead** — After fft.js writes into `outR`/`outI` buffers, ndarx wraps them into two new NdArrayLite objects (`fftRealLite`/`fftImagLite`) with `_fastCreate`. The wrapping itself is cheap but the buffer-to-NdArrayLite round-trip happens every call even when cached buffers are reused.
3. **Instance caching is size-keyed but not warmed** — `FftJsCached` creates a new `FFT` instance on first call per size. Subsequent calls reuse it, but the first call per size pays full construction cost. In benchmarks with repeated same-size calls this is amortized, but the benchmark harness may not warm the cache before timing.
4. **`rfft` path uses `realTransform` with fallback** — The `rfftFftJs` function tries `inst.realTransform(...)` and falls back to the complex path on failure. The try/catch or conditional adds per-call overhead.
5. **Interleaved vs split buffer mismatch** — fft.js `transform()` expects interleaved `[re0, im0, re1, im1, ...]` input. ndarx stores real-only input as a flat float64 array. The current code copies real input into a pre-allocated interleaved buffer, zeroing imaginary slots. This zero-fill + interleave copy is O(N) per call.
6. **Output assembly** — After `transform()`, ndarx de-interleaves into separate `outR`/`outI` typed arrays. This is another O(N) pass.
7. **NdArrayLite wrapper allocation** — Even with `_fastCreate`, two NdArrayLite objects are created per FFT call for the `{ real, imag }` return value. The return object `{ real, imag }` itself is a fresh allocation.
8. **No zero-copy path for already-contiguous float64 NdArrayLite inputs** — The fast path checks `a.__ndarx_NdArrayLite__` but still calls `getContiguousF64View()` which has non-trivial overhead.

### What was tried previously

- **Entry 17 (changes.md):** Initial fft.js integration. Improved `fft` 256 from 14,146 → 27,070. Still far below targets.
- **Entry 23:** NdArrayLite rollout + dispatch hardening. `fft` 256: 27,070 → 75,540.
- **Entry 26 Phase 4:** Extended `FftJsCached` with reusable `outR`/`outI` buffers; added `outLen` path for `rfft`. `fft` 256: 57,786 → 69,266 (but some regressions at 1024/4096).
- **Entry 29:** `fft` 256 recovered to 83,490. Current best.

The pattern: each round of work reduces overhead incrementally but the fundamental O(N) interleave/de-interleave passes and per-call wrapping remain.

---

## Root cause

The dominant costs at small-to-medium sizes (256–4096) are **fixed per-call overheads**, not compute:

1. O(N) interleave copy (real → interleaved for fft.js `transform()`)
2. O(N) de-interleave copy (interleaved → split real/imag)
3. NdArrayLite wrapping of outputs (2 objects + 1 return object per call)
4. Input contiguity check + possible copy

At 256 elements, fft.js `transform()` itself takes ~2.4 µs. ndarx adds ~9.5 µs of overhead on top, making total ~12 µs vs fft.js's ~2.4 µs.

---

## Plan

### Phase 1 — Eliminate the interleave/de-interleave copies for `fft`

**Target:** `fft` 256-pt: 83K → ≥ 200K ops/s (2.4x improvement).

**Approach:** Use fft.js `transform(re, im)` split-buffer API instead of the interleaved API.

fft.js exposes two calling conventions:
- `fft.transform(out)` — interleaved, requires O(N) pre-interleave + post-de-interleave
- `fft.transform(re, im)` — split real/imag buffers, no interleave needed

ndarx input is already a flat real float64 array. With the split API:
- Pass the input directly as `re` (or a copy of it if mutation is not allowed)
- Pass a pre-allocated zero-filled `im` buffer
- Output is written in-place into `re`/`im`
- No de-interleave pass needed

**Steps:**

1a. **Audit `FftJsCached` in `js/p2-fft.ts`** — confirm which fft.js API variant is currently used and whether the split-buffer `transform(re, im)` path is available on the cached instance.

1b. **Switch `fftJs1d` to split-buffer path:**
   - Pre-allocate `reIn: Float64Array` and `imIn: Float64Array` (size N, zero-filled) per cached instance.
   - On each call: copy input into `reIn` (one O(N) pass, cache-friendly memcpy), zero `imIn` (or keep it zeroed between calls by zeroing only after use).
   - Call `inst.transform(reIn, imIn)` — fft.js writes output in-place.
   - Wrap `reIn`/`imIn` directly as NdArrayLite views — **zero additional copy**.
   - Return `{ real: NdArrayLite(reIn), imag: NdArrayLite(imIn) }` using `_fastCreate`.

   This eliminates the de-interleave pass entirely. Net: 1 copy (input → reIn) instead of 1 copy (interleave) + 1 copy (de-interleave).

1c. **Zero-copy input path for contiguous float64 NdArrayLite:** If the input is a contiguous float64 NdArrayLite (brand check + `isCContiguous`), use its underlying `Float64Array` directly as `reIn` — but only if fft.js is allowed to mutate it. Since ndarx `fft` returns a new array (not in-place), we can use the input buffer directly as `re` if we accept that fft.js will overwrite it. This is safe only if the caller does not reuse the input after the call. Since NumPy `fft` also does not guarantee input preservation, document this as an optimization and add an `opts.copy` escape hatch (default: `false` = allow mutation for performance).

   If mutation is not acceptable by default, fall back to the 1-copy path from 1b.

1d. **Benchmark and validate:** Run `vitest bench --run benchmarks/fft.bench.ts` and confirm `fft` 256-pt improvement. Run `npm run test:ci` to confirm correctness.

**Success criterion:** `fft` 256-pt ≥ 200K ops/s, no regressions in `fft` 1024/4096.

---

### Phase 2 — Eliminate the interleave/de-interleave copies for `rfft`

**Target:** `rfft` 256-pt: 70K → ≥ 300K ops/s (4.3x improvement).

**Approach:** Use fft.js `realTransform(re, im)` split-buffer API.

fft.js `realTransform` takes split `re`/`im` buffers and computes the real FFT in-place. Output is the first N/2+1 complex values in `re[0..N/2]` and `im[0..N/2]`.

2a. **Switch `rfftFftJs` to split-buffer `realTransform`:**
   - Pre-allocate `rfftReIn: Float64Array(N)` and `rfftImIn: Float64Array(N)` per cached instance.
   - Copy input into `rfftReIn`, zero `rfftImIn`.
   - Call `inst.realTransform(rfftReIn, rfftImIn)`.
   - Slice output: `rfftReIn.subarray(0, N/2+1)` and `rfftImIn.subarray(0, N/2+1)`.
   - Wrap as NdArrayLite views using `_fastCreate` — **zero copy for output**.

2b. **Remove the try/catch fallback** around `realTransform` — it was added defensively but adds per-call overhead. Confirm fft.js version supports `realTransform` and remove the fallback branch.

2c. **Benchmark and validate.** Run `vitest bench --run benchmarks/fft.bench.ts`.

**Success criterion:** `rfft` 256-pt ≥ 300K ops/s.

---

### Phase 3 — Eliminate NdArrayLite wrapper allocation per call

**Target:** Further reduce per-call overhead by 20–40% at small sizes.

**Approach:** Cache the NdArrayLite wrapper objects themselves, not just the underlying buffers.

Currently `_fastCreate(buffer, shape, ...)` allocates a new NdArrayLite object every call. At 256-pt, this is 2 NdArrayLite objects + 1 `{ real, imag }` plain object per call.

3a. **Persistent output wrappers per cached FFT instance:**
   - In `FftJsCached`, store `realLite` and `imagLite` as pre-created NdArrayLite wrappers pointing to `reIn`/`imIn`.
   - On each call, update their internal `_data` reference if the buffer is replaced (it won't be if we always reuse the same buffer).
   - Return a pre-allocated `{ real: this.realLite, imag: this.imagLite }` object.

   **Caveat:** This means the caller must not hold a reference to the returned `{ real, imag }` across subsequent FFT calls on the same size, since the buffers are mutated. This is the same semantics as NumPy's `out=` parameter. Document this as an opt-in `opts.pooled` mode (consistent with existing ndarx pooling conventions).

3b. **Default behavior (safe):** Return fresh NdArrayLite wrappers backed by a copy of the output buffers. This preserves current semantics.

3c. **`opts.pooled: true` (fast):** Return the cached wrappers directly. Add a note in the API docs that the returned arrays are invalidated on the next `fft`/`rfft` call of the same size.

3d. **Benchmark and validate.** Confirm `opts.pooled: true` path hits ≥ 350K ops/s at 256-pt.

---

### Phase 4 — Warm the fft.js instance cache at module load

**Target:** Eliminate first-call latency spike for common sizes.

**Approach:** Pre-construct `FFT` instances for sizes 256, 512, 1024, 2048, 4096, 8192 at module initialization time (lazy, on first import of the FFT module, not at ndarx top-level import).

4a. **Add `warmFftCache(sizes?: number[])` function** in `js/p2-fft.ts` that pre-constructs `FftJsCached` instances for the given sizes (default: `[256, 512, 1024, 2048, 4096]`).

4b. **Call `warmFftCache()` lazily** on first `fft`/`rfft` call (not at import time, to avoid startup cost for users who don't use FFT).

4c. **Expose `warmFftCache` as a public API** so users can pre-warm in their own initialization code.

---

### Phase 5 — `ifft` / `irfft` path parity

**Target:** Apply the same optimizations to inverse transforms.

5a. **`ifft`:** fft.js `inverseTransform(re, im)` uses split buffers. Apply the same split-buffer approach as Phase 1.

5b. **`irfft`:** fft.js does not expose a direct `inverseRealTransform`. The current path uses `ifft` + truncation. Investigate whether a direct irfft path can be constructed from fft.js primitives or whether the Rust rustfft fallback is better here.

5c. **Benchmark `ifft` 256/1024/4096** and confirm parity with `fft` improvements.

---

### Phase 6 — Larger sizes and non-power-of-2 (Rust rustfft path)

**Target:** Close the NumPy gap at 1024-pt and 4096-pt even for the Rust path.

At 1024-pt and 4096-pt, ndarx currently loses to NumPy (19,767 vs 48,115 at 1024-pt). After Phases 1–2, fft.js will handle these sizes. But for sizes > 8192 or non-power-of-2, the Rust rustfft path is used.

6a. **Profile the Rust FFI round-trip cost** for the rustfft path. Measure how much of the 1024-pt latency is FFI overhead vs actual FFT compute.

6b. **Zero-copy input to Rust:** For contiguous float64 input, pass a raw pointer to the Rust kernel instead of serializing through napi. This requires unsafe Rust + careful lifetime management but eliminates the O(N) serialize/deserialize cost.

6c. **Benchmark rustfft path at 8192-pt and 32768-pt** to establish the baseline for large-size work.

---

## Success criteria

| Transform | Current | Phase 1–2 target | Phase 3 target (pooled) | vs fft.js |
|---|---:|---:|---:|---:|
| `fft` 256-pt | 83,457 | ≥ 200,000 | ≥ 350,000 | ≤ 1.5x behind |
| `fft` 1024-pt | 19,767 | ≥ 60,000 | ≥ 90,000 | ≤ 1.1x behind |
| `fft` 4096-pt | 4,605 | ≥ 12,000 | ≥ 18,000 | ≤ 1.0x (parity) |
| `rfft` 256-pt | 70,869 | ≥ 300,000 | ≥ 450,000 | ≤ 1.5x behind |
| `rfft` 1024-pt | 19,534 | ≥ 80,000 | ≥ 120,000 | ≤ 1.1x behind |
| `rfft` 4096-pt | 4,584 | ≥ 18,000 | ≥ 26,000 | ≤ 1.0x (parity) |

**Guard rows (must not regress > 5%):**
- `add` 100K, `multiply` 100K, `sum` 1M, `reshape` 10K, all indexing metrics.

## Guardrails

- All phases: run `npm run test:ci` before and after each phase.
- Benchmark with `vitest bench --run benchmarks/fft.bench.ts` (non-watch, one-shot).
- Regenerate compatibility matrix after Phase 2 and Phase 3 to capture cross-library numbers.
- `opts.pooled` semantics must be tested for aliasing safety (same pattern as existing pooled ufunc tests).
- No changes to the public `fft(a)` / `rfft(a)` API signatures — all optimizations are internal or opt-in via existing `opts` pattern.
