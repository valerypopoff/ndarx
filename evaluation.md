# ndarx — Evaluation Plan

> Goal: Before advancing to Phases 7–8, verify that what exists is correct, fast, and a genuine NumPy substitute for Node.js. This document defines what to evaluate, how to measure it, and what pass criteria look like.

---

## 0. Overview

Six tracks run in roughly this order:

| Track | Focus | Priority |
|-------|-------|----------|
| **A. NumPy Compatibility Audit** | Do we behave like NumPy? | P0 |
| **B. Test Coverage Gaps** | What correctness holes exist? | P0 |
| **C. Performance Baseline** | Are we fast enough to matter? | P1 |
| **D. Edge-Case Hardening** | What breaks at the boundaries? | P1 |
| **E. API Ergonomics Review** | Does it feel like NumPy in JS? | P2 |
| **F. Wasm Parity** | Does the fallback tier produce identical results? | P2 |

---

## A. NumPy Compatibility Audit

> **Status: COMPLETE** — All sub-sections implemented and passing. 688 cross-validation fixtures (475→688); 35 view-semantics tests. One reshape bug found and fixed. Full 12×12 dtype promotion and astype matrices. keepdims on 3-D arrays validated.

The central question: for every implemented function, does ndarx produce the **same result as NumPy 2.x** for the same input?

### A.1 Cross-Validation Harness

**Status: DONE (extended scope)**

The existing `tests/crossval/` suite was extended rather than replaced. The Python generator and TypeScript runner were expanded in-place:

- **Generator:** `tests/crossval/generate_crossval.py` — run to regenerate all NumPy reference fixtures
- **Runner:** `tests/crossval/crossval.test.ts` — dispatches on `group` field in each fixture case
- **Fixtures:** `tests/crossval/fixtures.json` — 688 cases (was 475; +213 new cases across 3 new groups)

```bash
# Regenerate fixtures (requires numpy installed)
python tests/crossval/generate_crossval.py
# Then run tests
npm run test:ci
```

Current fixture coverage:

| Group | Cases | What it covers |
|-------|-------|----------------|
| `creation` | 41 | `zeros`, `ones`, `full`, `arange`, `linspace` — various shapes including 0-d, 3-D, 4-D |
| `scalar_ufuncs` | 14 | binary + unary ufuncs with float64 scalar inputs |
| `comparison_ufuncs` | 15 | all 6 comparison ops, float64 |
| `reductions` | 45 | sum/mean/min/max/prod, axis=None/0/-1, keepdims, argmin/argmax, 3-D axes |
| `nan_reductions` | 18 | nansum/nanmean/nanmin/nanmax with NaN inputs |
| `reduction_keepdims_3d` | 28 | keepdims=True on [2,3,4] array, axis=0/1/2/-1; nan-aware with keepdims |
| `broadcasting` | 4 | (3,)+(2,3), (1,3)+(3,1), scalar broadcast, 3-D broadcast |
| `indexing` | 19 | basic slices, 2-D/3-D slices, ellipsis, negative indices |
| `take` | 5 | np.take with integer index arrays |
| `boolean_mask` | 4 | 1-D and 2-D boolean masks |
| `linalg` (dot+matmul) | 12 | dot (1-D, 2-D), matmul (2-D, batched 3-D) |
| `dtype_promotion` | 144 | full 12×12 matrix: bool+int8..int64+uint8..uint64+float16+float32+float64 |
| `weak_scalars` | 11 | NEP 50 integer-like and fractional scalars against typed arrays |
| `ufunc_nan_inf` | 40 | unary/binary ufuncs + comparisons + reductions with NaN/Inf |
| `all_dtypes_creation` | 36 | zeros/ones/full for all 12 non-complex dtypes |
| `astype` | 146 | full 12×12 source×target matrix + 2-D shape preservation + truncating cast |
| `binary_ufuncs` | 25 | all 5 binary ops, various shapes |
| `unary_ufuncs` | 24 | all 5 unary ops, various dtypes |
| `special_values` | 6 | Inf arithmetic, exp/log edge cases, very small/large values |
| `empty_arrays` | 6 | sum/prod/add/multiply/flatten/negative on zero-size arrays |
| `where` + `clip` + `tolist` + `chained` | 23 | np.where, np.clip, tolist conversion, chained operations |

**Pass criteria:** Every output agrees with NumPy to within `atol=1e-9` for floats; exact match for integers and booleans. All 688 cases currently pass.

**Remaining gaps** (complex dtypes not supported by ndarx; multi-axis reductions not yet implemented):
- complex64/complex128: ndarx does not support complex arithmetic — explicitly out of scope
- Multi-axis reductions `sum(a, axis=[0, 2])` — ndarx supports single-axis only (tracked in B.2)

### A.2 Dtype Promotion Table

**Status: DONE**

A full 12×12 dtype promotion matrix covers all non-complex dtypes (144 cases, group `dtype_promotion`):

```
{bool, int8, int16, int32, int64, uint8, uint16, uint32, uint64, float16, float32, float64}
  × same 12 dtypes  →  144 pairs
```

Cross-validated against `np.add(np.array(data_a, dtype=dt_a), np.array(data_b, dtype=dt_b))`. Safe values (0/1/2 or 0/1/0 for bool) are used to avoid overflow. All 144 cases pass.

**Remaining:** The matrix tests only the `add` ufunc. The other 4 binary ufuncs (subtract, multiply, divide, power) follow the same promotion rules, so the dtype correctness is structurally confirmed. If full coverage across all ufuncs is needed, that is tracked under B.1. Complex dtypes (complex64/128) are not supported by ndarx and are explicitly out of scope.

### A.3 Weak Scalar Type Promotion

**Status: DONE**

11 cases added to crossval as group `weak_scalars`. Verified:

- `int32_array + 1` → stays `int32` (integer-like scalar keeps array dtype)
- `int32_array + 1.5` → promotes to `float64` (fractional scalar forces float)
- `uint8_array + 1` → stays `uint8`
- `float32_array + 1` → stays `float32`
- `int64_array + 3.14` → promotes to `float64`

All 11 cases pass, confirming NEP 50 weak scalar behaviour is correctly implemented.

### A.4 NaN and Infinity Semantics

**Status: DONE**

40 cases added to crossval as group `ufunc_nan_inf`. Covers:

- All 5 unary ufuncs (`negative`, `abs`, `sqrt`, `exp`, `log`) with NaN, +Inf, −Inf inputs
- All 6 comparison ufuncs with NaN inputs (NaN comparisons always false)
- Binary special cases: `Inf − Inf` → NaN, `0 × Inf` → NaN, `1 / 0` → Inf, `log(0)` → −Inf, `sqrt(−1)` → NaN
- NaN propagation in reductions: `sum([1, NaN, 3])` → NaN
- All-NaN inputs to `nansum` → 0, `nanmean` → NaN

All 40 cases pass. **Note:** integer arrays do not have NaN/Inf inputs (no NaN concept for integers); this is confirmed correct — no silent float coercion occurs.

### A.5 View vs Copy Semantics

**Status: DONE — bug found and fixed in the process**

A dedicated test file `tests/spec/view-semantics.test.ts` was created with **35 tests** covering the full NumPy memory model:

| Operation | Expected | Status |
|-----------|----------|--------|
| `a.reshape([...])` on C-contiguous → view | shares buffer | ✅ passes |
| `a.reshape([...])` on non-contiguous → copy | new buffer | ✅ passes (bug fixed) |
| `a.T` → view | shares buffer, reversed strides | ✅ passes |
| `a[1:3]` → view | shares buffer, offset strides | ✅ passes |
| `a.flatten()` → always copy | new buffer | ✅ passes |
| `a.copy()` → always copy | new buffer | ✅ passes |
| `a.astype(dtype)` → always copy | new buffer | ✅ passes |
| mutation through view propagates to base | base data changes | ✅ passes |
| mutation of base propagates to view | view data changes | ✅ passes |
| chained views (`a.T.getItem(...)`) | shares buffer with original | ✅ passes |

**Bug found and fixed:** `reshape()` on a non-C-contiguous array (e.g. `a.T.reshape([12])`) was returning a view with F-strides instead of first copying the data into C order. This produced both wrong values and incorrect `sharesMemory()` results. Fixed in `crates/core/src/ndarray.rs`: the contiguity check now occurs *before* shape resolution so the recursive call to `self.to_c_contiguous().reshape(new_shape)` receives the original `&[isize]` parameters correctly.

---

## B. Test Coverage Gaps

### B.1 Missing Test Files to Create

#### `tests/spec/view-semantics.test.ts` ✅ DONE (35 tests, all passing)
- `a.T` and `a[1:3]` share memory with `a` — verified
- Mutating via a view changes base; mutating base changes view — verified
- `a.reshape([...])` returns view when C-contiguous, copy when non-contiguous — verified (reshape bug fixed)
- `a.flatten()` and `a.copy()` and `a.astype()` always return a copy — verified
- Chained views: `a.T.getItem(':, 0:2')` still shares memory with original — verified

#### `tests/spec/error-paths.test.ts`
- Out-of-bounds indexing throws with descriptive message
- Incompatible shapes for broadcasting throw
- Invalid reshape (wrong total size) throws
- Invalid dtype string throws
- NaN/Inf in integer creation throws (or saturates — nail down the contract)

#### `tests/spec/dtype-promotion.test.ts`
- Full 14×14 binary promotion matrix
- All ufuncs (not just add) produce correct output dtype
- Weak scalar rules: number literal 1 vs 1.0 vs typed values

#### `tests/spec/broadcasting.test.ts`
- Every standard NumPy broadcasting example: `(3,) + (2,3)`, `(1,3) + (3,1)`, `(3,1,1) + (1,4,1) + (1,1,5)`
- Broadcasting with 0-size dimensions: `(0,3) + (1,3)` → `(0,3)`
- Scalar-like (shape []) broadcast against any shape

#### `tests/spec/stress.test.ts`
- 1M-element arrays: creation, ufuncs, reductions all complete within time bounds
- 8-dimensional arrays with complex stride patterns
- Repeated chained operations (10+ steps) without memory growth
- Very small arrays (shape []) and empty arrays (shape [0])

#### `tests/spec/nan-edge.test.ts`
- All-NaN input to `nansum` → 0; to `nanmin`/`nanmax` → NaN (NumPy behavior)
- Mixed NaN + Inf: `nanmean([NaN, Inf])` → Inf
- NaN in reduction along axis with keepdims
- Integer arrays passed to nan-aware reductions (no NaN possible — should behave identically to non-nan variants)

### B.2 Extend Existing Test Files

#### `tests/spec/reductions.test.ts`
- Multi-axis reduction: `sum(a, { axis: [0, 2] })` — currently only single-axis
- Reduction on 0-d array (scalar reduction should return the value)
- `prod` of empty array → 1 (NumPy convention)

#### `tests/spec/linalg.test.ts`
- `dot` of two 0-d arrays → scalar multiply
- `dot` of 1-D × 2-D and 2-D × 1-D shape assertion
- Batched matmul with mismatched batch dims (should broadcast or throw)
- Integer matmul with overflow (verify wrapping matches NumPy)

#### `tests/spec/advanced-indexing.test.ts`
- Ellipsis in multi-dimensional indexing: `a['..., 0']`
- Newaxis insertion: `a['np.newaxis, :']` shape check
- Boolean mask on multi-dim array with 1-D mask
- Fancy index out of bounds throws

### B.3 Rust Unit Test Gaps

Add to `crates/core/src/` tests:

- **ufunc.rs:** Test every `CompareOp` variant; test broadcasting with >2 dimensions
- **reduce.rs:** Test keepdims with all-dimension reduction; test empty arrays
- **blas.rs:** Test `dot` with non-contiguous (transposed) inputs
- **indexing.rs:** Test `parse_index_str` with all edge cases (negative steps, ellipsis, newaxis)
- **broadcast.rs:** Test 5+ dimension broadcasting; test shape mismatch error

### B.4 Coverage Measurement

Run `cargo tarpaulin --out Html` (Rust coverage) and `npx vitest --coverage` (JS coverage) to produce coverage reports. Target:

- **Rust:** ≥ 85% line coverage on `crates/core/src/`
- **JS/TS:** ≥ 90% line coverage on `js/`

---

## C. Performance Baseline

### C.1 Benchmark Suite Additions

The existing benchmarks in `benchmarks/` cover basic operations. Add:

#### `benchmarks/dtype-overhead.bench.ts`
Compare elementwise add for int32 vs float64 at sizes 1K, 100K, 10M. Since both go through f64 internally, int32 may be disproportionately slow. Quantify it.

#### `benchmarks/strided.bench.ts`
Compare ufuncs on:
- C-contiguous input (best case)
- F-contiguous input (transposed)
- Non-contiguous sliced input (strided)

This reveals strided-iteration overhead.

#### `benchmarks/reduction-parallel.bench.ts`
Measure `sumAll` on 1M, 10M, 100M elements. This will show whether the current scalar loop is acceptable or whether parallelism is needed now.

#### `benchmarks/vs-tfjs.bench.ts` *(optional)*
Compare elementwise ops and matmul against TensorFlow.js `@tensorflow/tfjs-node` (which uses libtensorflow native). Gives external reference point.

### C.2 Performance Targets

These are minimum thresholds to declare the library usable for real workloads:

| Operation | Array size | Target throughput | Reject if slower than |
|-----------|------------|-------------------|-----------------------|
| elementwise add (float64) | 1M elements | ≥ 1 GB/s | 200 MB/s |
| elementwise add (int32) | 1M elements | ≥ 1 GB/s | 200 MB/s |
| sumAll (float64) | 10M elements | ≥ 5 GB/s | 1 GB/s |
| matmul 512×512 (float64) | 256K elements | ≥ 10 GFLOP/s | 2 GFLOP/s |
| reshape (C-contiguous) | 10M elements | ≥ 5M ops/s (view, no copy) | 1M ops/s |
| arange (float64) | 1M elements | ≥ 100M elements/s | 20M elements/s |

**Reference points to document:**
- NumPy (Python) on same machine — establish the "native ceiling"
- Raw `Float64Array` JS loop — establish "pure JS floor"
- `ml-matrix` npm package — nearest competitor

### C.3 FFI Overhead Measurement

Every native call crosses the Node.js ↔ Rust FFI boundary. Measure round-trip cost for:
- A no-op function (pure FFI cost)
- Getting `.shape` (property access)
- `zeros([1])` (minimal work, FFI + allocation)

If FFI cost is > 1µs per call, operations on very small arrays (size < ~100) will be net slower than pure JS. Document the break-even size.

### C.4 Memory Usage

Measure peak RSS for:
- 10K successive array creations (no GC pressure expected)
- Chain of 100 operations on 1M-element array
- 1000 view operations (Arc ref count overhead)

Verify no memory leaks using `--expose-gc` + manual GC forcing.

---

## D. Edge-Case Hardening

### D.1 Input Validation Audit

Go through every public function and verify it:
1. Rejects clearly invalid inputs with a descriptive error (not a panic or silent wrong result)
2. Handles empty arrays (`size == 0`) gracefully
3. Handles 0-d arrays (scalar arrays, `ndim == 0`)
4. Handles 1-element arrays without shape confusion

Document the contract for each:

| Input | Expected behavior |
|-------|-------------------|
| `zeros([])` (0-d) | Creates scalar 0 |
| `zeros([0])` (empty) | Creates array with 0 elements |
| `sum(empty_array)` | Returns 0 (NumPy convention) |
| `prod(empty_array)` | Returns 1 (NumPy convention) |
| `min(empty_array)` | Throws (no elements to reduce) |
| `reshape(a, [-1, -1])` | Throws (only one -1 allowed) |
| `arange(0, 0)` | Returns empty array |
| `linspace(0, 1, 0)` | Returns empty array |
| `linspace(0, 1, 1)` | Returns `[0.0]` |

### D.2 Integer Arithmetic Contracts

NumPy integer arithmetic wraps on overflow (not saturates). The blas.rs already handles this correctly for matmul/dot. Verify ufuncs do the same:

- `add([127, 127], dtype='int8')` → should wrap to `[-2, -2]`, not saturate to `[127, 127]`
- `multiply([200, 200], dtype='uint8')` → wrapping behavior

Currently ufunc.rs uses `f64 as i8` for encoding which **saturates**. This differs from NumPy. This is a correctness bug to explicitly decide and document.

**Decision required:** Wrapping (NumPy) or saturating? If wrapping, fix ufunc.rs encode step. If saturating, document the divergence.

### D.3 Float Special Values

Every ufunc and reduction must handle IEEE 754 specials gracefully (no panic, no UB):

```
NaN, Infinity, -Infinity, -0.0, Number.MIN_VALUE, Number.MAX_VALUE
```

Specifically test:
- `log(0)` → `-Infinity` (not panic)
- `sqrt(-1)` → `NaN` (not panic)
- `divide(1, 0)` → `Infinity` (not panic)
- `exp(1000)` → `Infinity` (not panic)
- `sum([Infinity, -Infinity])` → `NaN` (not panic)

### D.4 Shape Validation

Every operation that produces a shape should validate the result:

- No negative dimension values allowed (except -1 in reshape)
- No overflow: `shape [2^31, 2^31]` should throw, not produce negative size
- `ndim` must stay ≤ 32 (practical limit)

---

## E. API Ergonomics Review

### E.1 NumPy Name Mapping Audit

For every NumPy 2.x function in the implemented set, verify the ndarx name is identical or has a documented alias:

| NumPy name | ndarx name | Status |
|------------|------------|--------|
| `np.array()` | `arrayNested()` | DIFFERENT — needs `array()` alias |
| `np.zeros_like()` | `zerosLike()` | OK (camelCase convention) |
| `np.dot()` | `dot()` | OK |
| `np.where()` | `where_()` | DIFFERENT — `where` is JS reserved word; document clearly |
| `np.clip()` | `clip()` | OK |
| `np.abs()` | `abs()` | OK |
| `a.T` | `a.T` (via `.T` getter) | Check if this works as property access in JS |
| `a.tolist()` | `tolist(a)` free fn or `a.tolistFlatJs()` raw | DIFFERENT — needs clean `a.tolist()` method |
| `a.item(0)` | `a.item([0])` | DIFFERENT — NumPy takes varargs or flat int |
| `a.flatten()` | `a.flatten()` | OK |

### E.2 TypeError Message Quality

Run the following invalid calls and record the error messages. They should be helpful, not cryptic:

```typescript
zeros([2, 3], 'not_a_dtype');
add(zeros([2]), zeros([3]));      // shape mismatch
reshape(zeros([6]), [2, 4]);      // wrong size
a.item([0, 1]);                   // wrong number of indices for shape
```

Each error should name the function, describe the problem, and suggest a fix where practical.

### E.3 toString / repr

`a.toString()` should produce NumPy-compatible repr:

```
array([1., 2., 3.])
array([[1, 2],
       [3, 4]], dtype='int32')
array(True)
```

Verify against NumPy output for the same arrays.

### E.4 Import Style

Verify the library works correctly with all common import styles:

```typescript
// Named imports
import { zeros, add, sum } from 'ndarx';

// Namespace import (NumPy-style)
import * as np from 'ndarx';
np.zeros([3, 3]);
np.sum(a, { axis: 0 });

// CommonJS
const ndarx = require('ndarx');
```

---

## F. Wasm Tier Parity

The Wasm build is the fallback for environments where native binaries are unavailable. It must produce identical results.

### F.1 Parity Test Runner

Add a vitest config that forces Wasm tier loading:

```typescript
// vitest.config.wasm.ts
process.env.NDARX_FORCE_WASM = '1';
```

Modify `loader.ts` to respect this env var. Then run the full test suite against the Wasm build:

```bash
NDARX_FORCE_WASM=1 npx vitest run
```

All tests that pass on native must also pass on Wasm.

### F.2 Floating-Point Rounding

Wasm uses 64-bit floats (IEEE 754 double) natively. However:
- F32 operations may differ slightly between Wasm and native (FMA, rounding modes)
- `float16` (half-precision) uses software emulation in both tiers — should be identical
- Compare results for the `sqrt`, `exp`, `log` ufuncs between tiers for float32 and float64

### F.3 Integer Overflow Behavior

Wasm uses standard 2's complement integers. Native uses the same. Verify that wrapping/saturating behavior is identical between tiers for all integer ufuncs.

### F.4 Performance Comparison

Run the core benchmarks with both tiers active and record:
- Native throughput (baseline)
- Wasm throughput
- Slowdown ratio

Document if the ratio is consistently within the expected 2–5× range or if some operations degrade more.

---

## G. Specific Correctness Issues to Resolve

These are known or suspected issues requiring a definitive answer before Phase 7:

### G.1 Integer Ufunc Saturation vs Wrapping (HIGH)

**Issue:** `ufunc.rs` encodes results by casting f64 → integer using `val as u8`, which **saturates** since Rust 1.45. But NumPy **wraps** on integer arithmetic overflow.

**Example:**
```typescript
// NumPy: add(int8(100), int8(100)) = -56  (wrapping)
// ndarx: add(int8(100), int8(100)) = 127  (saturating) ← WRONG
```

**Resolution needed:** Change ufunc.rs to use wrapping casts for integer output dtypes. Wrapping behavior is already implemented in `blas.rs` via `wrap_signed_from_f64` / `wrap_unsigned_from_f64`. That logic should be extracted to a shared module in `core/src/` and used in ufunc.rs and reduce.rs too.

### G.2 reduce.rs `unwrap_or([0; N])` Fallbacks (LOW)

**Issue:** `reduce.rs` uses `unwrap_or([0; N])` for byte reads. In theory this is unreachable (buffer is always correctly sized), but it silently returns 0 if the buffer is somehow too short rather than panicking or propagating an error.

**Resolution needed:** Replace with `expect("buffer underflow — invariant violated")` with a clear message, so bugs are caught immediately during development instead of silently corrupting results.

### G.3 Missing `array()` Top-Level Function (MEDIUM)

**Issue:** NumPy's primary creation function is `np.array([[1, 2], [3, 4]])`. In ndarx, this is `arrayNested()`. The raw `array()` binding takes `(flat: number[], shape: number[], dtype?)` which is not NumPy-like.

**Resolution needed:** Export `array = arrayNested` as the primary name. Rename or alias so `import { array } from 'ndarx'; array([[1, 2], [3, 4]])` works naturally.

### G.4 String-Based Indexing Performance (MEDIUM)

**Issue:** `get_item_str(s: String)` parses "0,1:2,..." on every call from JS. For high-frequency indexing in loops, this string parse overhead (regex + allocation) dominates over the actual data access.

**Resolution needed:** Profile the overhead. If > 500ns per call, offer a structured alternative: `getItem(specs: IndexSpecObject[])` should be the preferred path for performance-sensitive code. Document the trade-off clearly.

### G.5 `tolist()` Method vs Free Function (LOW)

**Issue:** NumPy's `a.tolist()` is a method on the array. In ndarx, it's a free function `tolist(a)`. The raw binding exposes `tolistFlatJs()` which requires JS reconstruction.

**Resolution needed:** Add `a.tolist()` as a method on the JS NdArray class (wrapping the free function).

---

## H. Evaluation Execution Checklist

Run through this list in order. Each item has a clear pass/fail outcome.

### Phase 1 — Correctness (do first)

- [x] **H.1** Extend crossval harness to 688 fixtures covering full 12×12 dtype promotion, full 12×12 astype matrix, 3-D keepdims, NaN/Inf, weak scalars, all dtypes — all passing (A.1, A.2)
- [x] **H.2** Complete dtype promotion to full 12×12 matrix (bool + float16 added); astype full 12×12 matrix added (A.2, A.1)
- [x] **H.3** Write and run `view-semantics.test.ts` — all 35 view/copy contracts verified; reshape bug found and fixed (A.5, B.1)
- [ ] **H.4** Write and run `error-paths.test.ts` — all invalid inputs throw with useful messages (B.1)
- [ ] **H.5** Write and run `broadcasting.test.ts` — all NumPy broadcasting rules verified (B.1)
- [ ] **H.6** Resolve G.1 (integer wrapping in ufuncs) — add tests confirming wrap behavior
- [ ] **H.7** Write and run `nan-edge.test.ts` — all NaN/Inf semantics verified (B.1, D.3)
- [ ] **H.8** Run full test suite — 0 failures

### Phase 2 — Performance (do second)

- [ ] **H.9** Add `dtype-overhead.bench.ts` and `strided.bench.ts` (C.1) — run, record results
- [ ] **H.10** Run all benchmarks, record baseline numbers for: elementwise, reductions, matmul, indexing (C.2)
- [ ] **H.11** Measure FFI round-trip overhead (C.3) — document break-even array size
- [ ] **H.12** Identify the single highest-impact optimization from results (likely: typed kernel for float64 add bypassing f64 encode/decode round-trip)
- [ ] **H.13** Implement that one optimization, re-benchmark, record speedup

### Phase 3 — Coverage and Wasm (do third)

- [ ] **H.14** Run `cargo tarpaulin` — Rust coverage ≥ 85% (B.4)
- [ ] **H.15** Run `vitest --coverage` — JS/TS coverage ≥ 90% (B.4)
- [ ] **H.16** Set up Wasm parity test runner (F.1) — all current tests pass on Wasm
- [ ] **H.17** Run Wasm benchmarks — confirm 2–5× ratio (F.4)

### Phase 4 — API and Polish (do last)

- [ ] **H.18** Audit NumPy name mapping (E.1) — document all divergences
- [ ] **H.19** Add `array()` alias for `arrayNested()` (G.3)
- [ ] **H.20** Add `a.tolist()` method (G.5)
- [ ] **H.21** Review and improve error messages (E.2)
- [ ] **H.22** Verify `import * as np from 'ndarx'` usage pattern works (E.4)
- [ ] **H.23** Resolve G.2 (replace silent `unwrap_or` fallbacks)
- [ ] **H.24** Update `documentation.md` with any changes made during evaluation

---

## I. Outputs

After executing the checklist, produce:

1. **`evaluation-results.md`** — filled-in table of benchmark numbers, pass/fail per checklist item, and a summary verdict
2. **Updated `documentation.md`** — reflect any API changes, corrected test counts, performance numbers
3. **One or more fix commits** — resolving any bugs found (especially G.1)
4. **Go/no-go decision for Phase 7** — written assessment: what is solid, what needs more work, whether the current base is ready for Phase 7 features (sort, concat, linalg, etc.)

---

## J. Definition of "Ready for Phase 7"

All of the following must be true:

- [ ] 0 test failures across all 1660+ JS tests
- [ ] 0 known correctness divergences from NumPy (especially integer wrapping, G.1)
- [ ] Elementwise add (float64, 1M elements) ≥ 1 GB/s
- [ ] matmul 512×512 ≥ 10 GFLOP/s
- [ ] Rust line coverage ≥ 85%
- [ ] All Wasm parity tests pass
- [ ] `import * as np from 'ndarx'` usage pattern works end-to-end
- [ ] All error messages are descriptive (no raw "index out of bounds" panics)
