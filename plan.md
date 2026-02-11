# NumPy for Node — Master Plan (revised)

## North-star definition

1. **Semantic compatibility** with **NumPy 2.x** (results, dtype rules via NEP 50, broadcasting, indexing, view/copy behavior)
2. **Performance parity** for core operations (elementwise, reductions, matmul) on CPU via native Rust + BLAS/LAPACK, with SIMD and threading
3. **Node-native distribution** (zero Python dependency; prebuilt binaries via napi-rs cross-compilation)
4. **Alignment with the Python Array API Standard (2024.12)** — the cross-library interop spec that NumPy 2.x, PyTorch, JAX, and CuPy all converge on. Targeting it gives you a well-defined, testable surface and positions the library as a serious tool.

---

## Critical landscape analysis (read before building)

### stdlib-js — the elephant in the room

**stdlib-js** (`@stdlib/*`) is the most mature numerical JS library in existence. As of early 2025:

- Has an ndarray implementation with strides/offset/views
- Level 1–3 BLAS (JS + C + WebAssembly implementations), growing LAPACK (~30 routines)
- Fancy indexing via `Proxy` (`@stdlib/array-to-fancy`) — boolean masks, integer arrays, slice strings
- Complex64/Complex128 typed arrays
- Hundreds of special math functions (C implementations)
- Active GSoC participation, Quansight Labs backing, regular releases
- 2025 roadmap: FFT, WebGPU acceleration, more LAPACK, Jupyter protocol

**Implication:** You are not starting from a blank landscape. You must either:

1. **Build on top of stdlib** — use their ndarray/BLAS primitives and focus on the NumPy-compatible API layer + Rust acceleration for hot paths, **or**
2. **Compete directly** — which means your Rust core must be *strictly better* than stdlib's C/Wasm kernels AND you must replicate their years of math function work.

**Recommendation:** Study stdlib deeply before writing code. Reuse what makes sense (math functions, BLAS reference), but own your core ndarray engine in Rust for performance control.

### `@jayce789/numjs` — status unclear, investigate

Deep research found npm references describing this as a "Rust-powered numerical core" with a NumPy-inspired matrix API. **This contradicts earlier research** that found nothing. Quick investigation needed: check the npm page and GitHub repo for actual API coverage, dtype/memory model, and architecture. If it genuinely has a Rust core, it's a direct competitor worth studying. *(Updated per deep research report, Feb 2025)*

### Other emerging competitors to watch

- **`numpy-node`** (`@numpy-node/*`) — npm snippets suggest a TypeScript NumPy-like implementation with native C++ backend and BLAS/LAPACK. Verify repo, actual coverage, and maintenance status.
- **`jsndarray`** (kikoqiu) — described as "NumPy-like library powered by WebAssembly." If real, interesting as a Wasm-first competitor. Verify semantics.

> **Action:** Spend ≤2 hours checking these three projects. If any has a real Rust/native core with NumPy-compatible semantics, study their API decisions and performance claims. None of these appeared to have significant adoption (stars/downloads), so they are unlikely threats but worth awareness. *(Added per deep research report)*

### The original `numjs` / `@d4c/numjs`

Pure JS, built on SciJS `ndarray`. Useful only as API inspiration. Not a performance foundation.

### NumPy 2.0+ is the target, not legacy NumPy

NumPy 2.0 (June 2024) introduced breaking changes you **must** account for:

- **NEP 50**: Type promotion no longer inspects scalar *values* — `np.array([1], dtype=np.int8) + 300` now overflows instead of upcasting. Your promotion logic must follow the new rules.
- **NEP 52**: API cleanup — many functions moved/renamed (`np.string_` -> `np.bytes_`, etc.)
- **NEP 55**: New variable-width UTF-8 string dtype (StringDType).
- **Copy keyword changes**: `np.array(..., copy=False)` now raises instead of silently copying.

Target NumPy >=2.1 semantics. Don't waste time matching legacy quirks that NumPy itself has abandoned.

---

## Phase 0 — Architecture decision + project scaffold (1–2 weeks) DONE

### 0.0 Immediate pre-work (do before anything else)

> **Risk-driven:** These tasks address critical/high risks that become expensive to fix later.

1. **Check npm name availability.** `numpy`, `numpy-node`, `ndarray` are likely taken. Secure your name now. Consider scoped packages (`@yourorg/numpy`). *(Risk: npm name squatting)*
2. **Assess legal risk of using "NumPy" in the name.** NumPy is trademarked. Use a distinct name (e.g., `ndarx`, `numnode`, `ndrust`) and describe as "NumPy-compatible" instead. *(Risk: trademark takedown)*
3. **Spike: Rust `ndarray` crate feasibility (2–3 days).** Build a throwaway proof-of-concept that wraps `ndarray::ArrayD<f64>` behind napi-rs, exposes it to JS, and tests: (a) can you create a view from a slice and return it as the *same JS type*? (b) can you expose the underlying buffer as `ArrayBuffer`? (c) can you handle 0-d arrays? The Rust `ndarray` crate uses compile-time generic dimensionality (`Array2` vs `ArrayD`) and typed storage — this may fight NumPy's "everything is one ndarray type" model. **If the spike reveals major friction, plan to build your own ndarray struct on raw buffers instead.** *(Risk: Rust ndarray crate type system mismatch)*
4. **Spike: OpenBLAS on Windows CI (1 day).** Create a minimal napi-rs project that links `openblas-src` statically and builds on GitHub Actions Windows runner. If it fails (likely), evaluate alternatives: `intel-mkl-src` for Windows, dynamic linking, or shipping without BLAS on Windows initially. **Do not defer this discovery to Phase 4.** *(Risk: OpenBLAS Windows cross-compile failure)*

### 0.1 Decide: Rust via napi-rs (recommended)

**napi-rs** is the clear winner for Rust->Node bindings:

- Used in production by SWC, Parcel, LightningCSS, Rspack
- Cross-compilation to Windows/macOS/Linux x64/arm64 built-in (`@napi-rs/cli`)
- Node-API stable ABI — one binary works across Node 16–22+
- First-class TypeScript type generation

**Rust crates to build on:**

- `ndarray` (rust-ndarray) — N-dimensional array with BLAS integration, strided iteration, slicing — **pending spike result from 0.0.3**
- `ndarray-linalg` — LAPACK bindings for the ndarray crate
- `num-complex` — complex number types
- `rayon` — data parallelism for threading
- `simdeez` or `std::simd` (nightly) or `pulp` — portable SIMD
- `aligned-vec` — SIMD-aligned buffer allocations *(Risk: buffer alignment for AVX)*

### 0.2 Project structure

```
numpy-node/
├── crates/
│   └── core/              # Rust ndarray engine
│       ├── src/
│       │   ├── ndarray.rs     # memory model, shape/strides/offset, flags
│       │   ├── dtype.rs       # dtype enum + NEP 50 promotion table
│       │   ├── indexing.rs    # basic/advanced indexing, view/copy rules
│       │   ├── ufunc.rs       # elementwise kernel dispatch
│       │   ├── reduce.rs      # reduction engine (axis, keepdims, nan*)
│       │   ├── blas.rs        # BLAS/LAPACK dispatch
│       │   └── lib.rs
│       └── Cargo.toml
├── src/                   # napi-rs binding layer
│   └── lib.rs             # #[napi] exports
├── js/                    # JS/TS API layer
│   ├── index.ts           # np.* namespace
│   ├── ndarray.ts         # NdArray class (wraps native handle)
│   ├── indexing.ts         # Proxy-based fancy indexing + DSL
│   ├── dtypes.ts          # dtype constants + promotion helpers
│   └── ufunc.ts           # ufunc wrappers
├── tests/
│   ├── gold/              # Python NumPy reference scripts
│   ├── harness/           # cross-language test runner
│   └── spec/              # JS test specs
├── benchmarks/
├── package.json
├── Cargo.toml             # workspace root
└── tsconfig.json
```

### 0.3 Key architectural decisions to lock down now

| Decision | Recommendation | Rationale |
|---|---|---|
| **Binding tech** | napi-rs | Mature, cross-compile, TS types |
| **Rust ndarray crate** | **Evaluate in spike 0.0.3** — use if feasible, else build custom struct on raw buffers | Saves months *if* it works; but its type system may fight NumPy's runtime polymorphism |
| **BLAS provider** | OpenBLAS on Linux/macOS; **MKL or no-BLAS fallback on Windows** (per spike 0.0.4) | Windows OpenBLAS is unreliable; plan for it |
| **JS-side ndarray** | Thin wrapper holding native handle + **cached** `shape`/`strides`/`dtype` + Proxy for indexing | Cache metadata on JS side at creation time to avoid FFI round-trips for every property access *(Risk: External<T> getter overhead)* |
| **Memory ownership** | Rust owns all buffers; JS gets views via `ArrayBuffer`. For `np.array(TypedArray)`: **copy by default**; `np.from_typedarray()`: borrow with prevent-GC ref via napi-rs `Ref<T>` | Avoids GC unpredictability; borrowing is opt-in with documented lifecycle *(Risk: use-after-free on borrowed TypedArrays)* |
| **Threading** | Rayon in Rust; **threshold: parallelize only when nelements > 500_000**; configurable pool size | Higher threshold avoids blocking Node event loop for medium arrays *(Risk: Rayon stalling event loop)* |
| **Target NumPy version** | 2.1+ (NEP 50 promotion, clean API) | Future-proof; don't replicate deprecated behavior |
| **Binary size** | Per-platform optional npm packages (`@pkg/linux-x64-gnu`, etc.); **strip debug symbols + LTO in release**; consider dynamic OpenBLAS linking on Linux to reduce size | Static OpenBLAS adds 15–30 MB per platform *(Risk: npm package bloat)* |
| **Panic safety** | **All FFI-facing Rust functions return `Result<T, E>`**; `catch_unwind` as last-resort safety net; CI lint `clippy::unwrap_used` | Unhandled Rust panic kills the Node process *(Risk: critical — process crash)* |

**Residual risks (accepted):**

> - **Rust compile times** *(Medium)*: Full rebuilds are slow (especially with BLAS). Mitigate with incremental builds, split crates (core vs bindings), and testing Rust independently via `cargo test -p ndarx-core`.
> - **Two build systems (Cargo + npm) friction** *(Medium)*: Developers must manage both ecosystems. Mitigate with `just` task runner for unified commands, thorough `CONTRIBUTING.md`, and a Docker dev container for reproducible environments.
> - **OpenBLAS slower than MKL** *(Medium)*: OpenBLAS can be 2–3x slower than MKL for certain BLAS routines (especially on Intel CPUs). Document in benchmarks which BLAS backend is used; offer an `intel-mkl` feature flag for users who want peak performance.

---

## Phase 1 — Compatibility spec + gold test harness (2–3 weeks, parallel with Phase 0) DONE

### 1.0 DECISION REQUIRED: JS `number` scalar semantics

> **Risk-driven:** This is the single most impactful semantic gap between JS and Python. Decide before writing any dtype/promotion code.

**Problem:** JS has one numeric type (`number` = float64). Python distinguishes `int` and `float`. Under NEP 50:
- `np.array([1,2,3], dtype='int32') + 1` (Python `int`) → stays `int32`
- `np.array([1,2,3], dtype='int32') + 1.0` (Python `float`) → promotes to `float64`

In JS, `1 === 1.0`, so you cannot distinguish these cases.

**Recommended rule:** Treat plain JS `number` as a **"weak" scalar** that adopts the array's dtype category:
- If the array is integer-typed and the number is an exact integer (no fractional part), treat it as an integer scalar → result keeps array's dtype
- If the array is integer-typed and the number has a fractional part, treat it as float64 → promote to float64
- If the array is float-typed, treat the number as float64 always
- `BigInt` is always treated as int64 scalar
- Provide explicit wrappers `np.int32(1)`, `np.float64(1)` for disambiguation

**Document this prominently.** It is the one place where you *cannot* be 100% NumPy-compatible due to language constraints.

### 1.1 Compatibility spec — prioritized behavior list

**Tier 1 (must-have for v0.1):**

1. ndarray core: shape, strides (element-based), offset, C/F contiguous flags, owns_data
2. **0-d (scalar) arrays** — shape `()`, must work with every operation *(Risk: easy to forget, causes panics on empty shape/strides)*
3. Broadcasting: full NumPy broadcasting rules for all binary ops, **including 0-size dimensions**
4. Basic slicing -> views (`:`, ranges, steps, negative indices)
5. Integer indexing (dimension reduction)
6. Dtype system: `float64`, `float32`, `int32`, `uint8`, `bool`
7. NEP 50 type promotion (no value-based casting) + the JS `number` rule from 1.0 above
8. Array creation: `array`, `zeros`, `ones`, `empty`, `arange`, `linspace`, `full`
9. Elementwise ufuncs: `add`, `subtract`, `multiply`, `divide`, `power`, `sqrt`, `exp`, `log`, `abs`, `negative`
10. Reductions: `sum`, `mean`, `min`, `max`, `argmin`, `argmax` with `axis` + `keepdims`
11. Reshape (view when possible), transpose (always view), `.T`
12. `.base` property (exposes the buffer-sharing relationship for views) *(Risk: needed for view/copy testing)*

**Tier 2 (v0.2):**

13. `int64` dtype — **demoted from Tier 1** because JS `number` loses precision above 2^53; scalar access returns `BigInt`, which is not interchangeable with `number`. Document this surprising behavior. *(Risk: int64 precision loss)*
14. Ellipsis / newaxis
15. Boolean mask indexing (returns copy)
16. Integer array ("fancy") indexing (returns copy)
17. NaN-aware reductions: `nansum`, `nanmean`, `nanmin`, `nanmax`
18. `std`, `var`, `prod`, `cumsum`, `cumprod`
19. `concatenate`, `stack`, `split`, `tile`, `repeat`
20. `where`, `nonzero`, `clip`
21. `uint16`, `uint32`, `int8`, `int16`, `float16` (storage only for f16 is fine)
22. `out=` parameter for ufuncs and reductions
23. `astype` with casting rules (`safe`, `same_kind`, `unsafe`)

**Tier 3 (v0.3+):**

24. `complex64`, `complex128`
25. `dot`, `matmul`, `@` equivalent (via method)
26. `sort`, `argsort`, `searchsorted`
27. `einsum`
28. Basic `linalg`: `inv`, `solve`, `det`, `eig`, `svd`, `norm`, `qr`, `cholesky`
29. FFT: `fft`, `ifft`, `fft2`, `rfft`
30. Random: `Generator`-based API (NumPy 2.x style, not legacy `np.random.seed`)
31. Structured arrays / record arrays (low priority — niche usage)

> **Dependency check before starting Phase 3:** Trace the full dependency graph of Tier 1 features. If any Tier 1 item secretly requires Tier 2 internals (e.g., `sum` with `axis` needing the same strided-iteration engine as advanced indexing), pull it forward. *(Risk: tier scoping is wrong)*

### 1.2 Gold test harness

**Architecture:**

```
tests/gold/generate.py    — runs NumPy >=2.1, serializes results to .npy + metadata JSON
tests/gold/fixtures/      — generated .npy files + metadata (committed to repo)
tests/harness/compare.ts  — loads fixtures, runs your lib, asserts match
```

> **Fixture format:** Use NumPy's `.npy` binary format for array data (preserves exact bytes, dtype, shape, and order). Use a sidecar `.json` for metadata (test name, expected dtype string, expected shape, is_view flag, expected_error). **Do not use JSON for array data** — it cannot round-trip `inf`, `nan`, complex numbers, or int64 values >2^53. *(Risk: fixture serialization loses information)*

**What to compare per test case:**

- Output values (with configurable float tolerance — use `rtol=1e-7, atol=1e-14` matching NumPy's `allclose`)
- Output dtype (exact match)
- Output shape (exact match)
- View vs copy — test via **two methods**: (a) mutation propagation and (b) `.base` identity check (does the view's underlying buffer === the original's buffer?) *(Risk: mutation-only testing is fragile)*
- Error cases (same inputs should raise same category of error)

**Automation:**

- `npm run test:gold:generate` — runs Python script, regenerates `.npy` fixtures (requires Python + NumPy >=2.1)
- `npm run test:gold` — runs the JS comparison suite (no Python needed — uses committed fixtures)
- CI: only re-run Python generation when updating target NumPy version; always run JS comparison. *(Risk: Python dependency for CI)*

### 1.3 Property-based / fuzz testing

Use **fast-check** (JS) for:

- Random shapes + broadcasting validity
- Indexing with random slices (verify view/copy behavior)
- Type promotion with random dtype pairs (verify against promotion table)
- Reshape with random compatible shapes (verify view-when-possible)

> **Supplement with hand-crafted edge-case fixtures** for cases random generation rarely produces: 0-d arrays (shape `()`), empty arrays (shape with a 0 dimension), 0-stride broadcast arrays, max-dimension arrays (32-d), and single-element arrays. *(Risk: generators miss the hardest edge cases)*
>
> Run property tests in a **separate CI job** with limited iterations for PRs, full suite nightly. *(Risk: slow FFI-heavy property tests)*

**Residual risks (accepted):**

> - **NumPy 2.x undocumented edge cases** *(Medium)*: NumPy's documentation doesn't cover every corner case (e.g., promotion with 0-d arrays, empty array behavior). Gold tests from actual NumPy 2.1+ execution are the only reliable source of truth — trust observed behavior over docs when they conflict.
> - **Python dependency for CI** *(Low)*: Gold fixture generation requires Python + NumPy ≥2.1. Mitigated by committing `.npy` fixtures to the repo — Python is only needed when updating the target NumPy version, not for routine CI runs.

---

## Phase 2 — Study existing work (1 week HARD TIME-BOX, parallel with Phase 1) DONE

> **Risk-driven:** Time-box this to exactly 1 week. stdlib-js has hundreds of packages — you can spend months reading code. Produce a written summary document (`docs/research-notes.md`) by end of week. Then move on. *(Risk: analysis paralysis)*

### 2.1 Deep audit of stdlib-js ndarray

Study these packages specifically (and **only** these):

- `@stdlib/ndarray-ctor` — how they model shape/strides/offset/buffer
- `@stdlib/ndarray-slice` — how slicing works
- `@stdlib/ndarray-fancy` — Proxy-based indexing approach
- `@stdlib/array-to-fancy` — their fancy indexing DSL (`:3`, `1::2`, boolean masks)
- `@stdlib/blas/*` — their BLAS architecture (JS + C + Wasm triple-target)

**Extract learnings for:**

- Proxy-based indexing ergonomics (they've solved the syntax problem)
- Proxy `get` trap whitelisting — how they distinguish indexing strings from normal property access (`toString`, `Symbol.toPrimitive`, etc.) *(Risk: Proxy ambiguity)*
- Which BLAS routines matter most in practice
- Their C/Wasm build pipeline (potential reuse for your Wasm fallback tier)

### 2.2 Study SciJS `ndarray` + `cwise`

- `ndarray` — shape/stride/offset model, `.pick()`, `.step()`, `.transpose()`
- `cwise` — code-generated elementwise kernels (clever but JS-only)
- `ndarray-ops` — operation catalog

**Use for:** Understanding the design space for a JS ndarray API. Do not use as runtime dependency.

### 2.3 License audit

> **Risk-driven:** Before writing any code, record the license of every reference you study. Never copy-paste — only learn patterns and reimplement. stdlib-js is Apache-2.0; SciJS ndarray is MIT. Run a license audit tool (`license-checker`) before every release. *(Risk: license contamination)*

### 2.4 Anti-coupling guard

> When studying stdlib and SciJS, always cross-reference against **NumPy's actual API docs**, not their adaptations. The goal is to match NumPy's behavior, not stdlib's interpretation of it. *(Risk: unconscious API coupling to stdlib)*

### 2.5 Libraries to NOT use as your core

| Library | Why not |
|---|---|
| **TF.js** | Tensor semantics != NumPy semantics (no views, no strides, no advanced indexing, different promotion) |
| **numjs / @d4c/numjs** | Pure JS on SciJS ndarray; no native perf; incomplete NumPy semantics |
| **onnxruntime-node** | Inference engine, not a general ndarray library |

---

## Phase 3 — Build the native ndarray engine in Rust (the "NumPy heart") (6–10 weeks) DONE

This is the critical path. Everything else wraps this.

### 3.1 Memory model

```rust
pub struct NdArray {
    buffer: Arc<AlignedBuffer>,  // reference-counted, SIMD-aligned raw storage
    shape: Vec<usize>,           // empty Vec for 0-d arrays — handle this case everywhere
    strides: Vec<isize>,         // in BYTES (matches NumPy internal convention); isize for negative strides
    offset: usize,               // byte offset into buffer
    dtype: DType,
    flags: ArrayFlags,           // C_CONTIGUOUS, F_CONTIGUOUS, WRITEABLE, OWNDATA
}
```

**Critical details:**

- **DECISION: Strides are in bytes internally.** This matches NumPy's internal model and simplifies multi-dtype views. The JS API exposes **element strides** (bytes / dtype.itemsize). If you use the Rust `ndarray` crate internally (pending spike 0.0.3), note it uses element strides — **pick one convention for your internal code and convert at boundaries, never mix both.** *(Risk: byte-stride vs element-stride confusion)*
- **Buffer alignment:** Use `aligned-vec` crate or custom allocator to guarantee **32-byte alignment** for all buffer allocations. AVX2 requires 32-byte alignment; unaligned loads are slower, some intrinsics segfault. *(Risk: buffer alignment for SIMD)*
- `Arc<AlignedBuffer>` enables zero-copy views: slice, transpose, reshape-as-view all share the buffer.
- `ArrayFlags` must be recomputed on view creation (a transposed view is not C-contiguous).
- **0-d arrays:** `shape` and `strides` are empty `Vec`s. The buffer holds exactly one element. Every function that iterates over `shape`/`strides` must handle the empty case without panicking. **Add 0-d array tests for every operation from day one.** *(Risk: panics on empty shape/strides)*
- **JS<->Rust bridge:** Expose the underlying buffer as an `ArrayBuffer` so JS can read array data without copying. The Rust side owns the allocation; the JS side gets a typed view. (Use `SharedArrayBuffer` only if you need concurrent access from worker threads.)

**GC interaction:**

- The napi-rs `External<NdArray>` will prevent Rust from dropping the array while JS holds a reference.
- When the JS wrapper is GC'd, napi-rs invokes the Rust destructor -> `Arc` refcount decrements -> buffer freed when last view dies.
- This naturally handles view lifetime: views hold an `Arc` to the same buffer.

**Buffer pool / arena allocator for temporaries:**

> In expression chains like `np.add(np.multiply(a, b), c)`, intermediate results are allocated, used once, and dropped. This creates GC pressure and allocation overhead. **Implement a Rust-side buffer pool** that recycles `AlignedBuffer` allocations by size class. SciJS's `typedarray-pool` and `ndarray-scratch` demonstrate this pattern effectively. The pool should: (a) return a buffer of the requested size (or next-larger cached one), (b) reclaim buffers when their `Arc` refcount drops to zero, (c) cap total pooled memory to avoid unbounded growth. Start simple (per-thread `Vec<AlignedBuffer>` sorted by size) and optimize if profiling shows it matters. **Defer to Phase 4 if it complicates initial development.** *(Risk: without pooling, ufunc chains on medium arrays may be 2–5x slower than NumPy due to allocation overhead)*

**Mutation and `Arc`:**

> Do NOT rely on `Arc::strong_count() == 1` to enable in-place mutation optimizations. A temporary JS view can inflate the count unpredictably. Instead, use the `WRITEABLE` flag for explicit copy-on-write semantics. *(Risk: Arc prevents mutation optimization)*

### 3.2 DType system + NEP 50 promotion

**DType enum:**

```rust
pub enum DType {
    Bool,
    Int8, Int16, Int32, Int64,
    Uint8, Uint16, Uint32, Uint64,
    Float16,  // storage only; compute promotes to f32
    Float32, Float64,
    Complex64, Complex128,
}
```

**NEP 50 promotion table (the new rules, NumPy >=2.0):**

- Scalar + array: result dtype = array's dtype (no value inspection)
- Array + array: result dtype = `promote(a.dtype, b.dtype)` per the standard table
- JS `number` follows the **"weak scalar" rule from section 1.0** (integer-like numbers adopt integer array dtype; fractional numbers are float64)
- JS `BigInt` is always treated as int64 scalar
- **No value-based casting** — `int8_array + 300` wraps/overflows, does NOT upcast to int16

Implement the full promotion table as a 2D lookup matrix (`DType x DType -> DType`). Test every pair against NumPy 2.x.

**Kernel dispatch for dtype combinations:**

> With 14 dtypes, binary ops have up to 196 kernel variants. **Do not write 196 kernels.** Use Rust generics + monomorphization for a generic kernel, then specialize only the hot paths (`f64×f64`, `f32×f32`, `i32×i32`). *(Risk: combinatorial explosion of dtype kernel variants)*

**Complex number representation:**

> JS has no native complex type. Define a `Complex` class with `real` and `imag` properties. Internal storage uses interleaved `[real, imag, real, imag, ...]` layout matching NumPy's. *(Risk: complex number representation)*

**Casting rules (`safe`, `same_kind`, `unsafe`):** Implement for `astype()`. The rules are well-defined in NumPy docs.

### 3.3 Indexing engine

**The single hardest subsystem.** Get this right or nothing else matters.

**Implementation order (risk-adjusted — defer the hardest for last):**

1. **Basic slicing** -> view
   - `start:stop:step` with negative indices, negative step
   - Multiple dimensions: `a[1:3, :, ::2]`
   - Must compute new shape, strides, offset — no data copy

2. **Scalar integer indexing** -> dimension reduction
   - `a[2]` on a 3D array -> 2D view
   - Negative indices wrap

3. **Ellipsis (`...`)** -> expands to fill remaining dimensions with `:`

4. **`np.newaxis` (`None` in Python)** -> inserts length-1 dimension (view, stride=0)

5. **Boolean mask indexing** -> **always returns a copy** (flattened selection)
   - Mask shape must broadcast against indexed dimensions

6. **Integer array indexing (fancy indexing)** -> **always returns a copy**
   - Shape of result = shape of index arrays (after broadcasting index arrays together)

7. **Mixed basic + advanced indexing** — **implement LAST, after everything above is gold-tested**
   > This is the #1 most mis-implemented NumPy feature across all clones. When you mix slicing with fancy indexing (e.g., `a[0, [1,2], :, [3,4]]`), NumPy has non-obvious rules for where the advanced-indexed axes end up in the result shape. Extract **every example** from NumPy's indexing docs + source code into gold tests before writing a single line of implementation. *(Risk: CRITICAL — mixed advanced indexing rules are silently wrong)*

**Setitem (assignment through indexing):**

> Implement `set` / assignment **only after `get` is fully tested for all modes above.** Assignment must handle broadcasting of the RHS to the selected region, dtype casting of the RHS, and write-through to the correct strided memory. Errors here silently corrupt data. Test assignment with every indexing mode × broadcasting combo. *(Risk: setitem silently corrupts data)*

**JS API for indexing:**

```js
// Option A: Proxy-based (like stdlib-js) — most "Pythonic" feel
const a = np.array([[1,2,3],[4,5,6]]);
a[':, 1'];          // -> np.array([2, 5])  — via Proxy get trap
a['0, ::-1'];       // -> np.array([3, 2, 1])

// Option B: Method-based — no Proxy overhead, explicit
a.get(':', 1);                        // basic slicing
a.get(np.s`::2, 1:3`);               // template literal DSL
a.get(np.newaxis, '...');             // newaxis + ellipsis
a.get(booleanMask);                   // boolean indexing
a.get(indexArray);                    // fancy indexing

// Provide BOTH: Proxy for ergonomics, methods for hot paths
```

**Recommendation:** Implement **both** Proxy-based and method-based indexing. The Proxy approach (string-key parsing) is great for interactive/scripting use; the method-based approach avoids Proxy overhead in tight loops. Let the user choose.

> **Proxy performance note:** Every Proxy-based index access parses a string (regex/split). For tight loops doing `a[i]` millions of times, this overhead dominates. Document clearly that `.get(i)` is faster than `a[String(i)]` in loops. Consider caching parsed `Slice` objects for repeated patterns. *(Risk: string parsing on hot paths)*

### 3.4 Broadcasting engine

Implement NumPy's broadcasting rules exactly:

1. Shapes are right-aligned
2. Dimensions are compatible if equal or one of them is 1
3. Missing dimensions are treated as 1

This must work for:
- All binary ufuncs
- Assignment (`a[mask] = value`)
- Comparison ops
- `where(condition, x, y)`

Implement as a standalone function that computes the output shape + per-input stride adjustments (inserting 0-strides for broadcast dimensions). This is a pure logic function — test it exhaustively with property-based tests.

**Broadcast write-safety:**

> Broadcasting inserts 0-strides, meaning the same memory is "viewed" along that axis. If you accidentally write to a broadcast dimension, you corrupt the source. **Mark broadcast arrays as WRITEABLE=false**, or detect broadcast dimensions (stride=0) before any write operation and raise an error. *(Risk: writes to broadcast dimension corrupt source data)*

**Residual risks (accepted):**

> - **Proxy `get` trap ambiguity** *(Medium)*: JS engines call `get` traps for internal operations (`toString`, `Symbol.toPrimitive`, `Symbol.iterator`, etc.), not just user indexing. You must whitelist known property names and only route unknown string keys to the indexing parser. Study stdlib-js's `@stdlib/ndarray-fancy` trap whitelisting implementation (referenced in Phase 2.1) before building yours.
> - **`float16` is second-class in Rust** *(Medium)*: Rust has no native `f16` type. Use the `half` crate for storage/conversion, but all `float16` computation must promote to `f32` first and demote back. This adds overhead and means `float16` is a storage-only dtype for compute purposes — document this explicitly.

---

## Phase 4 — Fast kernels (5–8 weeks, partially parallel with Phase 3) DONE

### 4.1 Ufunc dispatch engine

**Architecture:**

```
ufunc_call(op, a, b, out?)
  -> broadcast shapes
  -> promote dtypes
  -> allocate output (or validate `out`)
  -> dispatch to kernel:
       if both contiguous + same dtype -> SIMD kernel (fastest)
       elif both contiguous, different dtype -> cast + SIMD
       else -> generic strided kernel (correct, slower)
```

**SIMD strategy (risk-adjusted — start simple, specialize later):**

1. **Phase 4a:** Write auto-vectorization-friendly scalar loops first — sequential, no branches, contiguous memory access. LLVM will auto-vectorize many of these. Profile to confirm.
2. **Phase 4b:** For bottlenecks where auto-vectorization fails, add explicit SIMD via `std::arch` (stable) or `pulp` crate.
3. **Portability:** x86 SSE2/AVX2 intrinsics don't exist on ARM. If using explicit SIMD, you need separate ARM NEON paths or a portable abstraction. Auto-vectorization avoids this problem. *(Risk: SIMD portability across x86 and ARM)*
4. **Runtime dispatch:** Auto-detect (cpuid) and dispatch to best available kernel at call time.

**Non-contiguous array optimization:**

> The generic strided kernel for non-contiguous arrays can be 10–50x slower than the contiguous fast path. If users frequently slice/transpose before computing, they'll see terrible performance. **Add a "make contiguous" copy step:** when an array is non-contiguous and `nelements > threshold`, copy it to a contiguous buffer before computation. The copy cost is amortized by the SIMD speedup. *(Risk: generic strided kernel is too slow)*

**Threading strategy:**

- Use `rayon` with a configurable thread pool (default: num_cpus - 1, capped at 8)
- Threshold: only parallelize when `nelements > 500_000` (raised from 100K to avoid event-loop stalling for medium arrays) *(Risk: Rayon stalling event loop)*
- **Critical:** Rayon threads must NOT block Node's event loop. napi-rs `AsyncTask` or `ThreadsafeFunction` handles this if you ever need async dispatch.
- For most ufuncs, synchronous dispatch on the calling thread is fine (BLAS already manages its own threads).

**Floating-point reproducibility:**

> SIMD and threading can change floating-point operation order, producing different results across runs or platforms. NumPy has the same issue. Document that results are accurate but not bit-for-bit reproducible. Consider offering `deterministic=true` flag that disables threading and uses ordered reductions (slower). *(Risk: floating-point reproducibility)*

### 4.2 Reduction engine

- Implement as strided iteration along the reduction axis
- Fast path: contiguous along reduction axis -> SIMD accumulate
- `keepdims`: reshape output to preserve rank (trivial reshape-as-view)
- NaN variants: separate kernels that skip NaN values (check via `f64::is_nan()`)
- **Summation accuracy:** Start with simple sequential summation. Add **pairwise summation** as an optimization for contiguous reductions once the basic engine works. Pairwise summation requires recursive splitting and is significantly more complex for strided non-contiguous reductions. *(Risk: pairwise summation is harder than it sounds)*
- **Multi-axis reduction:** `np.sum(a, axis=(0, 2))` — reduce axes in **descending order** to avoid axis-numbering shifts, or flatten the target axes first. Test thoroughly. *(Risk: multi-axis reduction axis numbering)*
- **Empty array reductions:** `np.sum([])` returns `0.0`; `np.min([])` raises ValueError; `np.prod([])` returns `1.0`. These identity-value rules are dtype-dependent. Build an explicit test matrix of empty reductions × dtypes × functions. *(Risk: empty array reduction identity values)*

### 4.3 BLAS/LAPACK integration

**Recommended stack (updated per spike 0.0.4 results):**

- **Linux/macOS:** `openblas-src` or `blas-src` crate (Rust) — links OpenBLAS statically
- **macOS alternative:** Accelerate framework (feature flag) — pre-installed, no binary bloat
- **Windows:** Use result of spike 0.0.4. If OpenBLAS fails: try `intel-mkl-src`, or ship without BLAS and fall back to `matrixmultiply` crate (pure Rust, decent performance for medium matrices). *(Risk: OpenBLAS Windows cross-compile failure — addressed in spike)*

**BLAS + Rayon thread conflict:**

> OpenBLAS spawns its own threads. If Rayon also spawns threads, a single `matmul` inside a Rayon parallel iterator can spawn `rayon_threads × openblas_threads` OS threads — massive oversubscription. **Set `OPENBLAS_NUM_THREADS=1`** (via env or runtime call) when calling BLAS from within Rayon tasks. Expose `np.set_num_threads()` for user control. *(Risk: BLAS thread pool conflicts with Rayon)*

**BLAS column-major pitfall:**

> BLAS `dgemm` expects Fortran-order (column-major) by default. It has `TRANSA`/`TRANSB` parameters for row-major, but getting the stride-to-leading-dimension translation right is fiddly. Bugs produce incorrect matmul results with no error. **Test matmul exhaustively** with C-contiguous, F-contiguous, strided (from slicing), and transposed inputs. Compare every result against NumPy. *(Risk: silent matmul errors from wrong leading dimension)*

**What to wire up first:**

| Function | BLAS routine | Priority |
|---|---|---|
| `np.dot(vec, vec)` | `ddot` / `sdot` | High |
| `np.matmul(A, B)` | `dgemm` / `sgemm` | High |
| `np.linalg.solve` | `dgesv` | Medium — defer to Phase 7 |
| `np.linalg.inv` | `dgetrf` + `dgetri` | Medium — defer to Phase 7 |
| `np.linalg.svd` | `dgesdd` | Medium — defer to Phase 7 |
| `np.linalg.eig` | `dgeev` | Lower — defer to Phase 7 |

> **LAPACK routines deferred to Phase 7.** LAPACK depends on BLAS + Fortran runtime. Cross-compiling LAPACK for all platforms (especially Windows + musl Linux) is painful. `ndarray-linalg` has a history of build issues. Don't let linalg block your v0.1 release. *(Risk: LAPACK linking is harder than BLAS)*

**Don't hand-roll GEMM.** A single OpenBLAS `dgemm` call will be 10-100x faster than any pure-Rust matrix multiply for large matrices.

---

## Phase 5 — JS/TS API layer: "feels like NumPy" (3–4 weeks, parallel with Phase 4) DONE

### 5.1 Namespace design

```js
import np from 'numpy-node';

// Array creation
const a = np.array([[1, 2, 3], [4, 5, 6]]);
const b = np.zeros([3, 4]);
const c = np.arange(0, 10, 0.5);
const d = np.linspace(0, 1, 100);
const e = np.ones_like(a);
const f = np.empty([2, 3], { dtype: 'float32' });

// Operations (free functions — match NumPy's module-level API)
const g = np.add(a, b);
const h = np.dot(a, b);
const i = np.sum(a, { axis: 0, keepdims: true });
const j = np.where(np.greater(a, 3), a, np.zeros_like(a));

// Methods on ndarray (mirror NumPy's ndarray methods)
a.reshape([3, 2]);
a.transpose();
a.T;                   // getter — returns transpose view
a.astype('float32');
a.sum({ axis: 1 });
a.copy();
a.tolist();            // -> nested JS arrays
a.toString();          // -> formatted string like NumPy's __repr__

// Indexing
a.get(0, ':');         // first row
a.get(':', -1);        // last column
a.set([0, ':'], 99);   // assignment
```

### 5.2 Keyword arguments via options objects

Python uses `kwargs`; JS uses options objects. Be consistent:

```js
np.sum(a, { axis: 0, keepdims: true, dtype: 'float64' });
np.sort(a, { axis: -1, kind: 'quicksort' });
np.astype(a, 'float32', { casting: 'safe', copy: false });
```

**Positional vs options convention (decide once, apply everywhere):**

> `np.sum(a, 0)` — is `0` the axis? Define a clear rule: **positional args for required params only** (the array itself), **options object for everything optional** (axis, keepdims, dtype, out). Match NumPy's positional arg order exactly where positional args exist. Never allow the same parameter both positionally and in options. *(Risk: positional vs options ambiguity)*

**Adoption feature: Python→JS codemod**

> No NumPy code is copy-pasteable into JS (`np.sum(a, axis=0)` vs `np.sum(a, { axis: 0 })`). Consider building an AST-transform tool (even a simple regex-based one) that converts Python NumPy snippets to your JS API. This would be a killer adoption feature and differentiate you from every other "NumPy for JS" project. *(Risk: API surface mismatch with Python syntax)*

### 5.3 TypeScript types

**First-class TypeScript support is non-negotiable for adoption.** napi-rs generates types automatically from `#[napi]` annotations, but you'll want to augment them:

```ts
interface NdArray {
  readonly shape: readonly number[];
  readonly strides: readonly number[];
  readonly dtype: DType;
  readonly ndim: number;
  readonly size: number;
  readonly T: NdArray;
  readonly base: NdArray | null;  // null if owns data; parent if view

  reshape(shape: number[]): NdArray;
  get(...indices: Index[]): NdArray | number;
  set(indices: Index[], value: NdArray | number): void;

  // Overloaded signatures to avoid NdArray|number union pain:
  sum(): number;                                                    // full reduction
  sum(opts: { axis: number; keepdims?: boolean; dtype?: DType }): NdArray;  // axis reduction
  // ... etc
}
```

> **Overloaded return types** are critical for TS ergonomics. `a.sum()` returns `number`; `a.sum({ axis: 0 })` returns `NdArray`. Without overloads, users must cast everywhere. This requires careful typing but is the expected TS pattern. *(Risk: `NdArray | number` return type is unergonomic)*
>
> Start with unparameterized `NdArray`; add generic dtype parameter (`NdArray<'float32'>`) in a later release if there's demand. *(Risk: generic dtype typing is complex)*

### 5.4 `out` parameter support

Implement for all ufuncs and reductions:

```js
const out = np.empty([3, 3]);
np.add(a, b, { out });    // writes result into `out`, returns `out`
```

This avoids allocation in hot loops — critical for performance parity with NumPy.

### 5.5 Error messages

Match NumPy's error messages as closely as possible. Users google NumPy errors; if your errors say the same thing, your lib is a drop-in.

```js
// NumPy: "operands could not be broadcast together with shapes (2,3) (4,5)"
// Yours: "operands could not be broadcast together with shapes (2,3) (4,5)"
```

**CRITICAL — Rust panic safety:**

> An unhandled `panic!` in Rust (index out of bounds, `.unwrap()` on `None`) **kills the entire Node process** — not catchable as a JS exception. All FFI-facing Rust functions **must** return `Result<T, E>` and convert errors to napi `Error` objects. Use `catch_unwind` as a last-resort safety net at the FFI boundary. Enforce via CI lint: `#![deny(clippy::unwrap_used)]` in all crate roots. *(Risk: CRITICAL — Rust panics crash Node)*

**Residual risks (accepted):**

> - **Method chaining** *(Low)*: Verify that every method returns `NdArray` where NumPy does (e.g., `reshape`, `transpose`, `astype`, `copy`). Inconsistent return types break chaining patterns like `a.reshape([3,2]).T.copy()` and frustrate users.

---

## Phase 6 — Packaging, distribution, CI/CD (2 weeks, start early) DONE

### 6.1 Prebuilt binaries via napi-rs

napi-rs has built-in cross-compilation support. Target matrix:

| OS | Arch | Notes |
|---|---|---|
| Linux | x64 (glibc), x64 (musl), arm64 (glibc) | Cover Ubuntu/Debian/Alpine/AWS Lambda |
| macOS | x64, arm64 (Apple Silicon) | Universal binary is also an option |
| Windows | x64 | arm64 optional (growing market) |

**glibc targeting:**

> If you build on Ubuntu 22.04 (glibc 2.35), the binary won't run on CentOS 7 (glibc 2.17) or older Debian. **Build Linux glibc binaries on an old glibc base** — use `zig cc` as a cross-compiler (targets glibc 2.17) or a `manylinux`-style Docker container. napi-rs's CI template usually handles this, but **verify the minimum glibc version** of your output binaries. *(Risk: glibc version mismatch on Linux)*

**CI pipeline (GitHub Actions):**

- Use `@napi-rs/cli`'s generated CI template
- Each target builds in its own matrix job
- Prebuilt `.node` binaries are published as npm optionalDependencies (one package per platform)
- Main package auto-detects platform at install time
- **Cost control:** Full 6-target build matrix takes 60–120 min. **Only run the full matrix on release tags and `main` branch merges**, not every PR. PRs build only the host platform. Use Rust target-dir caching to speed up incremental builds. *(Risk: CI build matrix is expensive)*

### 6.2 Fallback tiers

```
Tier 1: Prebuilt native addon (fastest — BLAS, SIMD, threading)
     | not available?
Tier 2: WebAssembly build (portable — ~2-5x slower than native, but no compilation needed)
```

> **Tier 3 (pure JS) has been removed.** Maintaining a third implementation in pure JS means every new feature needs a JS fallback, which dramatically slows development. Wasm runs everywhere that matters (Node 16+, all modern browsers, Cloudflare Workers, Deno Deploy, StackBlitz). Pure JS is only needed for extremely constrained environments that are not your target market. If someone needs pure JS numerical computing, stdlib-js already exists. *(Risk: pure JS tier is a maintenance burden — eliminated)*

**Tier 2 (Wasm) is important** — it covers environments where native addons can't run and eliminates "npm install failed to compile" issues.

Build the Wasm tier using `wasm-pack` + `wasm-bindgen` from the **same Rust core** crate. This is a major advantage of the Rust strategy — one codebase, two targets.

**Wasm BLAS limitation:**

> WebAssembly cannot call native OpenBLAS. Your Wasm tier must use a pure-Rust matmul fallback (`matrixmultiply` crate or `ndarray`'s built-in matmul). This will be **significantly slower** for large matrix operations. Document clearly: "For best linalg performance, use the native addon tier." *(Risk: Wasm tier cannot use BLAS)*

**Two tiers = two test surfaces:**

> Every feature must work correctly on both native and Wasm. Run the full gold test suite against **both tiers** in CI. This doubles test time but is non-negotiable for correctness. *(Risk: bugs hide in one tier but not the other)*

### 6.3 Benchmark suite

Compare against:
- **NumPy** (via subprocess) — the gold standard
- **stdlib-js** — the main JS competitor
- **TF.js** — for tensor ops only

Benchmarks to publish:
- Elementwise ops at various sizes (1K, 100K, 10M elements)
- Reductions (sum, mean) with axis
- Matrix multiply at various sizes (10x10 to 1000x1000)
- Broadcasting with various shape combos
- Slicing / view creation overhead
- Advanced indexing
- **Small array FFI overhead** — include cases where you're *slower* than pure JS (e.g., creating a 10-element array). Honesty builds credibility. *(Risk: benchmarks become marketing, not engineering)*

**Benchmark fairness:**

> NumPy in Anaconda uses MKL; in pip it uses OpenBLAS. The difference for matmul can be 2–3x. **Always document which NumPy BLAS backend was used** in benchmark comparisons. Ideally run benchmarks against both MKL-NumPy and OpenBLAS-NumPy. If you compare against MKL-NumPy with your OpenBLAS build, you'll look unfairly bad. *(Risk: unfair NumPy comparison)*

---

## Phase 7 — Advanced features (ongoing, post-v0.2)

### 7.1 `einsum`

- Parse the subscript string (e.g., `'ij,jk->ik'`) in Rust
- **Implement explicit mode first** (with `->` output specification), implicit mode later. *(Risk: subscript parsing edge cases)*
- For the common cases (matmul, batched matmul, traces, outer products), dispatch to optimized BLAS calls
- For arbitrary contractions: use a loop-based fallback (still in Rust, still fast)
- **Defer `optimize=True`** (dynamic programming for optimal contraction order) — this is its own research problem. Ship with left-to-right contraction first, add `opt_einsum`-style optimization later. *(Risk: optimization is a deep rabbit hole)*

### 7.2 FFT

- Use `rustfft` crate (pure Rust, well-optimized, supports f32/f64/complex)
- Expose: `fft`, `ifft`, `fft2`, `ifft2`, `rfft`, `irfft`, `fftfreq`, `fftshift`
- **Wrapping note:** `rustfft` works on `Complex<f64>` buffers. NumPy's `np.fft.fft` takes real input and returns complex output. You need a wrapper that handles real→complex conversion, output allocation, and normalization modes (`norm='ortho'` etc.). *(Risk: rustfft API doesn't match NumPy conventions)*
- **Multi-dimensional FFT:** `fft2`, `fftn` require FFT along multiple axes. For non-contiguous arrays, copy to contiguous first, apply batched 1D FFT per axis, copy back. *(Risk: multi-dimensional FFT on non-contiguous arrays)*

### 7.3 Full `linalg`

- Wire up LAPACK routines via `ndarray-linalg` or direct `lapack` crate
- `inv`, `solve`, `det`, `eig`, `eigh`, `svd`, `qr`, `cholesky`, `lstsq`, `norm`, `matrix_rank`, `pinv`
- **Build matrix testing:** Test LAPACK linking on all platform targets **before** committing to shipping linalg. `ndarray-linalg` has a history of build failures on Windows + musl Linux. *(Risk: LAPACK linking is harder than BLAS)*
- **Test invariants, not exact values:** Different LAPACK implementations (OpenBLAS vs MKL vs Accelerate) return different but equally valid eigenvectors, SVD factors, etc. Tests must verify invariants (e.g., `A ≈ U @ diag(S) @ Vt`) rather than exact factor values. *(Risk: numerical stability differences across LAPACK backends)*

### 7.4 Random number generation

- **Do NOT replicate NumPy's legacy `RandomState` API** — target the modern `Generator` API (NumPy >=1.17)
- Use `rand` crate (Rust) with PCG64 (same algorithm as NumPy's default)
- `np.random.default_rng(seed?)` -> returns a Generator object
- Distributions: use `rand_distr` crate (well-tested Rust implementations) rather than rolling your own. Validate with statistical tests (KS test, chi-squared). *(Risk: distribution implementation correctness)*
- Distributions to expose: `uniform`, `normal`, `integers`, `choice`, `shuffle`, `permutation`, `exponential`, `poisson`, `binomial`, etc.
- **STATE UPFRONT: Random streams are NOT bit-compatible with NumPy.** Same seed will produce different sequences due to different code paths, initialization, and dtype handling. Aim for statistical correctness, not identical streams. Document this prominently in the README/API docs — users will ask. *(Risk: users expect NumPy-identical random streams)*

### 7.5 String / structured dtypes (low priority)

- NumPy 2.0's `StringDType` (NEP 55) is variable-width UTF-8 — very different from legacy fixed-width `S` and `U` types
- Structured arrays (`dtype=[('x', 'f4'), ('y', 'f4')]`) are used in some scientific workflows but are niche
- Defer these unless user demand is strong

**Feature creep guard:**

> NumPy has decades of accumulated features: structured arrays, record arrays, masked arrays, matrix subclass, char arrays, etc. Each one has users who consider it essential. **Explicitly list what you will NOT implement** and maintain a public "compatibility matrix." Say no early and often. *(Risk: feature creep into NumPy's long tail)*

---

## Phase 8 — Ecosystem + adoption (ongoing)

### 8.1 Documentation

- **API reference** auto-generated from TypeScript types (use **TypeDoc**; require doc updates in PR checklist) *(Risk: docs fall behind implementation)*
- **"NumPy -> numpy-node" migration guide** — side-by-side code comparison for every common pattern. **Version the migration guide alongside releases** so it stays current as NumPy evolves (2.2, 2.3, ...). *(Risk: migration guide becomes stale)*
- **Cookbook** — common tasks (image manipulation, data preprocessing, linear algebra)
- **"What's NOT supported" page** — explicit compatibility matrix of implemented vs not-yet-implemented features

### 8.2 Interop

- `np.from_typedarray(Float64Array)` — **zero-copy borrow** of existing TypedArrays. **Document the lifecycle contract prominently:** if JS code modifies the TypedArray directly, the ndarray sees the changes (and vice versa). If the TypedArray is GC'd while the ndarray exists, behavior is undefined. This is an inherently unsafe operation — label it as such. *(Risk: zero-copy TypedArray wrapping is unsafe)*
- `np.to_typedarray(a)` — zero-copy export (if contiguous + compatible dtype)
- `np.from_buffer(Buffer)` — Node Buffer interop (same lifecycle caveats)
- `.npy` format: `np.save` / `np.load` equivalents. **Support only simple numeric dtypes in v1** — reject structured dtype `.npy` files with a clear error rather than silently mis-parsing them. *(Risk: .npy header parsing edge cases)*

### 8.3 Potential acceleration paths (future)

- **WebGPU** — for large matmul / convolution / FFT. **Treat as R&D, not production feature** — Node's WebGPU support (via Dawn) is behind a flag and unstable as of 2025. The API may change. *(Risk: WebGPU in Node is experimental)*
- **CUDA via cuBLAS** — for users with NVIDIA GPUs. **Must be a separate optional package** (`@yourpkg/cuda`), never a core dependency. Users without NVIDIA GPUs get nothing; the build matrix explodes. *(Risk: CUDA requires NVIDIA driver + toolkit)*

---

## Risks and mitigations (updated post-audit)

### Residual risks (accepted or deferred)

| Risk | Severity | Phase | Mitigation |
|---|---|---|---|
| **Scope creep** — NumPy's API surface is enormous (~1500 functions) | High | All | Strict tiered priority; v0.1 ships with Tier 1 only (~40 functions); public "not supported" page |
| **JS<->Rust FFI overhead on small arrays** | Medium | 0, 5 | Cache shape/strides/dtype on JS wrapper; document the crossover point in benchmarks |
| **stdlib-js ships the same thing first** | Medium | All | Differentiate on performance (native Rust >> JS/C/Wasm) and API fidelity to NumPy |
| **Memory leaks from Arc** | Medium | 3 | No cycles possible in ndarray→buffer graph; integration tests with memory profiling |
| **NumPy 2.x continues changing** | Medium | 1 | Pin to NumPy 2.1 for v1.0; track new releases |
| **NumPy 2.x undocumented edge cases** | Medium | 1 | Gold tests from actual NumPy 2.1+ execution are the only reliable source of truth |
| **Python dependency for CI** | Low | 1 | Fixtures committed to repo; Python only needed when updating target NumPy version |
| **Solo-developer bus factor** | Critical | All | Design for contributors from day one: clear module boundaries, good CONTRIBUTING.md, welcoming issues |
| **Adoption chicken-and-egg** | High | 8 | Target a specific use case for v0.1 (e.g., data preprocessing in Node backend); get 2–3 real users before expanding scope |
| **Floating-point reproducibility** | Medium | 4 | Document; offer optional `deterministic=true` flag |
| **Rust compile times** | Medium | 0 | Incremental builds, split crates (core vs bindings), test Rust independently via `cargo test` |
| **Two build systems (Cargo + npm) friction** | Medium | 0 | `just` task runner for unified commands, thorough CONTRIBUTING.md, Docker dev container |
| **OpenBLAS slower than MKL** | Medium | 0, 4 | Document in benchmarks which BLAS backend is used; offer `intel-mkl` feature flag |
| **Proxy `get` trap ambiguity** | Medium | 3 | Whitelist known property names; study stdlib-js's `@stdlib/ndarray-fancy` trap whitelisting |
| **`float16` is second-class in Rust** | Medium | 3 | `half` crate for storage; promote to f32 for all compute; document as storage-only dtype |
| **Allocation overhead in ufunc chains** | Medium | 4 | Buffer pool/arena allocator defined in 3.1; implement when profiling confirms overhead |
| **Generic dtype typing (`NdArray<'f32'>`)** | Medium | 5 | Deferred — start unparameterized, add if demand justifies |
| **Method chaining consistency** | Low | 5 | Verify every method returns `NdArray` where NumPy does |
| **Wasm tier cannot use BLAS** | High | 6 | `matrixmultiply` crate fallback; documented as slower for linalg |
| **npm package size** | Medium | 6 | LTO + strip symbols + per-platform optional packages |

> **Audit summary:** Of ~61 identified risks across all phases, ~45 have been addressed by concrete plan changes (spikes, reordering, eliminations, decision locks, testing requirements). ~16 remain as residual — these are either inherent to the project (bus factor, adoption), deferred by design (generic dtype typing, buffer pooling), or mitigated inline with documentation and testing.

---

